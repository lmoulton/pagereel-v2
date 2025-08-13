require('dotenv').config();
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

// Database configuration
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

async function runMigrations() {
  const client = await pool.connect();
  
  try {
    console.log('🔄 Starting database migrations...');
    
    // Read and execute schema file
    const schemaPath = path.join(__dirname, 'schema.sql');
    const schema = fs.readFileSync(schemaPath, 'utf8');
    
    console.log('📝 Executing schema creation...');
    await client.query(schema);
    
    console.log('✅ Database schema created successfully!');
    
    // Check if any tables have data
    const userCount = await client.query('SELECT COUNT(*) FROM users');
    console.log(`📊 Current users in database: ${userCount.rows[0].count}`);
    
    const subscriptionCount = await client.query('SELECT COUNT(*) FROM subscriptions');
    console.log(`📊 Current subscriptions in database: ${subscriptionCount.rows[0].count}`);
    
  } catch (error) {
    console.error('❌ Migration failed:', error);
    throw error;
  } finally {
    client.release();
  }
}

async function testConnection() {
  try {
    console.log('🔍 Testing database connection...');
    const client = await pool.connect();
    const result = await client.query('SELECT NOW()');
    client.release();
    console.log('✅ Database connection successful!');
    console.log('⏰ Database time:', result.rows[0].now);
    return true;
  } catch (error) {
    console.error('❌ Database connection failed:', error.message);
    return false;
  }
}

async function seedDefaultData() {
  const client = await pool.connect();
  
  try {
    console.log('🌱 Seeding default data...');
    
    // Check if subscription tier defaults already exist
    const tierCheck = await client.query('SELECT COUNT(*) FROM subscription_tier_defaults');
    
    if (parseInt(tierCheck.rows[0].count) === 0) {
      console.log('📝 Inserting subscription tier defaults...');
      await client.query(`
        INSERT INTO subscription_tier_defaults (tier, videos_per_month, max_images_per_video, video_formats, priority_processing) VALUES
        ('free', 5, 20, ARRAY['9:16'], FALSE),
        ('pro', -1, 50, ARRAY['9:16', '1:1', '16:9'], TRUE),
        ('enterprise', -1, 100, ARRAY['9:16', '1:1', '16:9'], TRUE)
      `);
      console.log('✅ Default subscription tiers created!');
    } else {
      console.log('ℹ️  Subscription tier defaults already exist, skipping...');
    }
    
  } catch (error) {
    console.error('❌ Seeding failed:', error);
    throw error;
  } finally {
    client.release();
  }
}

// Main migration function
async function main() {
  try {
    // Test connection first
    const connected = await testConnection();
    if (!connected) {
      console.error('❌ Cannot proceed without database connection');
      process.exit(1);
    }
    
    // Run migrations
    await runMigrations();
    
    // Seed default data
    await seedDefaultData();
    
    console.log('🎉 All migrations completed successfully!');
    
  } catch (error) {
    console.error('💥 Migration process failed:', error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

// Run if called directly
if (require.main === module) {
  main();
}

module.exports = {
  runMigrations,
  testConnection,
  seedDefaultData,
  pool
};