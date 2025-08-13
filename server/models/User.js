const database = require('../database/connection');
const bcrypt = require('bcryptjs');

class User {
  constructor(userData) {
    this.id = userData.id;
    this.email = userData.email;
    this.name = userData.name;
    this.password_hash = userData.password_hash;
    this.email_verified = userData.email_verified;
    this.is_active = userData.is_active;
    this.created_at = userData.created_at;
    this.updated_at = userData.updated_at;
    
    // Subscription data (populated separately)
    this.subscription = null;
    this.subscription_limits = null;
    this.usage = null;
  }

  // Static method to create a new user
  static async create({ email, name, password, tier = 'free' }) {
    try {
      // Hash the password
      const salt = await bcrypt.genSalt(12);
      const password_hash = await bcrypt.hash(password, salt);

      // Start transaction to create user and related records
      const queries = [
        // Insert user
        {
          text: `INSERT INTO users (email, name, password_hash, email_verified, is_active) 
                 VALUES ($1, $2, $3, $4, $5) RETURNING *`,
          params: [email, name, password_hash, false, true]
        }
      ];

      const results = await database.transaction(queries);
      const newUser = results[0].rows[0];

      // Create subscription record
      await database.query(
        `INSERT INTO subscriptions (user_id, tier, status) VALUES ($1, $2, $3)`,
        [newUser.id, tier, 'active']
      );

      // Create subscription limits based on tier
      const tierDefaults = await database.query(
        'SELECT * FROM subscription_tier_defaults WHERE tier = $1',
        [tier]
      );

      if (tierDefaults.rows.length > 0) {
        const defaults = tierDefaults.rows[0];
        await database.query(
          `INSERT INTO subscription_limits 
           (user_id, videos_per_month, max_images_per_video, video_formats, priority_processing) 
           VALUES ($1, $2, $3, $4, $5)`,
          [
            newUser.id, 
            defaults.videos_per_month, 
            defaults.max_images_per_video, 
            defaults.video_formats, 
            defaults.priority_processing
          ]
        );
      }

      // Initialize usage tracking for current month
      const currentDate = new Date();
      await database.query(
        `INSERT INTO usage_tracking (user_id, month, year, videos_created, total_images_processed)
         VALUES ($1, $2, $3, $4, $5)`,
        [newUser.id, currentDate.getMonth() + 1, currentDate.getFullYear(), 0, 0]
      );

      return await User.findById(newUser.id);
    } catch (error) {
      console.error('Error creating user:', error);
      throw error;
    }
  }

  // Find user by ID with all related data
  static async findById(userId) {
    try {
      const userResult = await database.query(
        'SELECT * FROM users WHERE id = $1 AND is_active = true',
        [userId]
      );

      if (userResult.rows.length === 0) {
        return null;
      }

      const user = new User(userResult.rows[0]);
      await user.loadSubscriptionData();
      return user;
    } catch (error) {
      console.error('Error finding user by ID:', error);
      throw error;
    }
  }

  // Find user by email
  static async findByEmail(email) {
    try {
      const userResult = await database.query(
        'SELECT * FROM users WHERE email = $1 AND is_active = true',
        [email]
      );

      if (userResult.rows.length === 0) {
        return null;
      }

      const user = new User(userResult.rows[0]);
      await user.loadSubscriptionData();
      return user;
    } catch (error) {
      console.error('Error finding user by email:', error);
      throw error;
    }
  }

  // Load subscription, limits, and usage data
  async loadSubscriptionData() {
    try {
      // Load subscription
      const subscriptionResult = await database.query(
        'SELECT * FROM subscriptions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1',
        [this.id]
      );

      this.subscription = subscriptionResult.rows[0] || null;

      // Load subscription limits
      const limitsResult = await database.query(
        'SELECT * FROM subscription_limits WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1',
        [this.id]
      );

      this.subscription_limits = limitsResult.rows[0] || null;

      // Load current month usage
      const currentDate = new Date();
      const usageResult = await database.query(
        'SELECT * FROM usage_tracking WHERE user_id = $1 AND month = $2 AND year = $3',
        [this.id, currentDate.getMonth() + 1, currentDate.getFullYear()]
      );

      this.usage = usageResult.rows[0] || null;

      // If no usage record for current month, create one
      if (!this.usage) {
        await database.query(
          `INSERT INTO usage_tracking (user_id, month, year, videos_created, total_images_processed)
           VALUES ($1, $2, $3, 0, 0)`,
          [this.id, currentDate.getMonth() + 1, currentDate.getFullYear()]
        );
        
        // Reload usage data
        const newUsageResult = await database.query(
          'SELECT * FROM usage_tracking WHERE user_id = $1 AND month = $2 AND year = $3',
          [this.id, currentDate.getMonth() + 1, currentDate.getFullYear()]
        );
        this.usage = newUsageResult.rows[0];
      }
    } catch (error) {
      console.error('Error loading subscription data:', error);
      throw error;
    }
  }

  // Verify password (method for compatibility with existing code)
  async comparePassword(password) {
    return await bcrypt.compare(password, this.password_hash);
  }

  // Verify password (alternative method name)
  async verifyPassword(password) {
    return await bcrypt.compare(password, this.password_hash);
  }

  // Check if user can create video based on subscription limits
  canCreateVideo() {
    if (!this.subscription_limits || !this.usage) {
      return false;
    }

    // Check if unlimited (-1) or within monthly limit
    return this.subscription_limits.videos_per_month === -1 || 
           this.usage.videos_created < this.subscription_limits.videos_per_month;
  }

  // Increment video usage (method for compatibility)
  async incrementVideoUsage(imageCount = 0) {
    try {
      const currentDate = new Date();
      await database.query(
        `UPDATE usage_tracking 
         SET videos_created = videos_created + 1, 
             total_images_processed = total_images_processed + $1,
             updated_at = CURRENT_TIMESTAMP
         WHERE user_id = $2 AND month = $3 AND year = $4`,
        [imageCount, this.id, currentDate.getMonth() + 1, currentDate.getFullYear()]
      );
      
      // Reload usage data
      await this.loadSubscriptionData();
    } catch (error) {
      console.error('Error incrementing video usage:', error);
      throw error;
    }
  }

  // Record video creation
  async recordVideoCreation({ filename, original_url, image_count, duration_per_image, format, file_size_bytes, css_selector, exclude_selectors }) {
    try {
      await database.query(
        `INSERT INTO videos 
         (user_id, filename, original_url, image_count, duration_per_image, format, file_size_bytes, css_selector, exclude_selectors)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [this.id, filename, original_url, image_count, duration_per_image, format, file_size_bytes, css_selector, exclude_selectors]
      );

      // Increment usage counter
      await this.incrementVideoUsage(image_count);
    } catch (error) {
      console.error('Error recording video creation:', error);
      throw error;
    }
  }

  // Update user profile
  async updateProfile(updates) {
    try {
      const allowedUpdates = ['name', 'email'];
      const updateFields = [];
      const updateValues = [];
      let paramCounter = 1;

      for (const [key, value] of Object.entries(updates)) {
        if (allowedUpdates.includes(key)) {
          updateFields.push(`${key} = $${paramCounter}`);
          updateValues.push(value);
          paramCounter++;
        }
      }

      if (updateFields.length === 0) {
        throw new Error('No valid fields to update');
      }

      updateValues.push(this.id);
      const query = `
        UPDATE users 
        SET ${updateFields.join(', ')}, updated_at = CURRENT_TIMESTAMP
        WHERE id = $${paramCounter}
        RETURNING *
      `;

      const result = await database.query(query, updateValues);
      
      if (result.rows.length > 0) {
        // Update current instance
        Object.assign(this, result.rows[0]);
      }

      return result.rows[0];
    } catch (error) {
      console.error('Error updating user profile:', error);
      throw error;
    }
  }

  // Get user stats
  async getStats() {
    try {
      const videoStats = await database.query(
        `SELECT 
           COUNT(*) as total_videos,
           SUM(image_count) as total_images_processed,
           AVG(image_count) as avg_images_per_video
         FROM videos 
         WHERE user_id = $1`,
        [this.id]
      );

      const currentMonthStats = await database.query(
        `SELECT videos_created, total_images_processed
         FROM usage_tracking 
         WHERE user_id = $1 AND month = $2 AND year = $3`,
        [this.id, new Date().getMonth() + 1, new Date().getFullYear()]
      );

      return {
        allTime: videoStats.rows[0],
        currentMonth: currentMonthStats.rows[0] || { videos_created: 0, total_images_processed: 0 }
      };
    } catch (error) {
      console.error('Error getting user stats:', error);
      throw error;
    }
  }

  // Save method for compatibility with Mongoose-like interface
  async save() {
    try {
      const result = await database.query(
        `UPDATE users 
         SET name = $1, email = $2, updated_at = CURRENT_TIMESTAMP
         WHERE id = $3
         RETURNING *`,
        [this.name, this.email, this.id]
      );
      
      if (result.rows.length > 0) {
        Object.assign(this, result.rows[0]);
      }
      
      return this;
    } catch (error) {
      console.error('Error saving user:', error);
      throw error;
    }
  }

  // Convert to JSON (excluding sensitive data)
  toJSON() {
    return {
      _id: this.id, // Keep _id for compatibility with existing frontend
      email: this.email,
      name: this.name,
      emailVerified: this.email_verified,
      isActive: this.is_active,
      createdAt: this.created_at,
      updatedAt: this.updated_at,
      subscription: this.subscription ? {
        tier: this.subscription.tier,
        status: this.subscription.status,
        stripeCustomerId: this.subscription.stripe_customer_id,
        stripeSubscriptionId: this.subscription.stripe_subscription_id,
        currentPeriodEnd: this.subscription.current_period_end
      } : null,
      usage: this.usage ? {
        videosThisMonth: this.usage.videos_created,
        lastResetDate: this.usage.last_reset_date
      } : null,
      subscriptionLimits: this.subscription_limits ? {
        videosPerMonth: this.subscription_limits.videos_per_month,
        maxImagesPerVideo: this.subscription_limits.max_images_per_video,
        videoFormats: this.subscription_limits.video_formats,
        priority: this.subscription_limits.priority_processing
      } : null
    };
  }
}

module.exports = User;