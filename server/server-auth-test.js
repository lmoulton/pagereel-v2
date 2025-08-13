require('dotenv').config();
const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const puppeteer = require('puppeteer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { spawn } = require('child_process');
const database = require('./database/connection');
const User = require('./models/User');

const app = express();
const PORT = process.env.PORT || 3001;

// Create directories
const downloadsDir = path.join(__dirname, 'public', 'downloads');
const tempDir = path.join(__dirname, 'temp');
if (!fs.existsSync(downloadsDir)) {
  fs.mkdirSync(downloadsDir, { recursive: true });
}
if (!fs.existsSync(tempDir)) {
  fs.mkdirSync(tempDir, { recursive: true });
}

// Generate unique filename for videos
function generateUniqueFilename() {
  const timestamp = Date.now();
  const randomBytes = crypto.randomBytes(4).toString('hex');
  return `reel_${timestamp}_${randomBytes}.mp4`;
}

// Generate unique directory name for temp processing
function generateUniqueTempDir() {
  const timestamp = Date.now();
  const randomBytes = crypto.randomBytes(4).toString('hex');
  return `${timestamp}_${randomBytes}`;
}

// CORS configuration for development
app.use(cors({
  origin: process.env.CLIENT_URL || 'http://localhost:3000',
  credentials: true
}));

app.use(express.json({ limit: '10mb' }));
app.use(express.static('public'));

// Serve video downloads with proper download headers
app.use('/downloads', express.static(downloadsDir, {
  setHeaders: (res, path) => {
    if (path.endsWith('.mp4')) {
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Disposition', `attachment; filename="${path.split('/').pop()}"`);
    }
  }
}));

// Database connection will be initialized on startup
// Fallback: In-memory storage when database is not available
const users = [];

// JWT helper functions
const generateToken = (userId) => {
  return jwt.sign({ userId }, process.env.JWT_SECRET || 'test-secret', {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d'
  });
};

const authenticate = async (req, res, next) => {
  try {
    let token;
    
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    }
    
    if (!token) {
      return res.status(401).json({
        error: 'Access denied. No token provided.',
        code: 'NO_TOKEN'
      });
    }
    
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'test-secret');
      let user;
      
      // Try database first, fallback to in-memory
      if (database.isConnected) {
        user = await User.findById(decoded.userId);
      } else {
        user = users.find(u => u._id === decoded.userId);
      }
      
      if (!user) {
        return res.status(401).json({
          error: 'Access denied. User not found.',
          code: 'USER_NOT_FOUND'
        });
      }
      
      req.user = user;
      next();
    } catch (jwtError) {
      return res.status(401).json({
        error: 'Access denied. Invalid token.',
        code: 'INVALID_TOKEN'
      });
    }
  } catch (error) {
    console.error('Authentication error:', error);
    res.status(500).json({
      error: 'Server error during authentication',
      code: 'AUTH_SERVER_ERROR'
    });
  }
};

// Auth routes
app.post('/api/auth/register', async (req, res) => {
  try {
    const { email, password, name } = req.body;
    
    if (database.isConnected) {
      // Database mode
      const existingUser = await User.findByEmail(email);
      if (existingUser) {
        return res.status(400).json({
          error: 'User with this email already exists',
          code: 'USER_EXISTS'
        });
      }
      
      const user = await User.create({ email, name, password, tier: 'free' });
      const token = generateToken(user.id);
      
      res.status(201).json({
        message: 'User registered successfully',
        token,
        user: user.toJSON()
      });
    } else {
      // Fallback mode
      const existingUser = users.find(u => u.email === email);
      if (existingUser) {
        return res.status(400).json({
          error: 'User with this email already exists',
          code: 'USER_EXISTS'
        });
      }
      
      const salt = await bcrypt.genSalt(12);
      const hashedPassword = await bcrypt.hash(password, salt);
      
      const user = {
        _id: Date.now().toString(),
        email,
        name,
        password: hashedPassword,
        subscription: {
          tier: 'free',
          status: 'active',
          stripeCustomerId: null,
          stripeSubscriptionId: null,
          currentPeriodEnd: null
        },
        usage: {
          videosThisMonth: 0,
          lastResetDate: new Date().toISOString()
        },
        subscriptionLimits: {
          videosPerMonth: 5,
          maxImagesPerVideo: 20,
          videoFormats: ['9:16'],
          priority: false
        },
        emailVerified: false,
        isActive: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      
      users.push(user);
      const token = generateToken(user._id);
      const userResponse = { ...user };
      delete userResponse.password;
      
      res.status(201).json({
        message: 'User registered successfully',
        token,
        user: userResponse
      });
    }
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({
      error: 'Server error during registration',
      code: 'REGISTRATION_ERROR'
    });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    
    if (database.isConnected) {
      // Database mode
      const user = await User.findByEmail(email);
      
      if (!user) {
        return res.status(401).json({
          error: 'Invalid email or password',
          code: 'INVALID_CREDENTIALS'
        });
      }
      
      const isValidPassword = await user.comparePassword(password);
      
      if (!isValidPassword) {
        return res.status(401).json({
          error: 'Invalid email or password',
          code: 'INVALID_CREDENTIALS'
        });
      }
      
      const token = generateToken(user.id);
      
      res.json({
        message: 'Login successful',
        token,
        user: user.toJSON()
      });
    } else {
      // Fallback mode
      const user = users.find(u => u.email === email);
      
      if (!user) {
        return res.status(401).json({
          error: 'Invalid email or password',
          code: 'INVALID_CREDENTIALS'
        });
      }
      
      const isValidPassword = await bcrypt.compare(password, user.password);
      
      if (!isValidPassword) {
        return res.status(401).json({
          error: 'Invalid email or password',
          code: 'INVALID_CREDENTIALS'
        });
      }
      
      const token = generateToken(user._id);
      const userResponse = { ...user };
      delete userResponse.password;
      
      res.json({
        message: 'Login successful',
        token,
        user: userResponse
      });
    }
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({
      error: 'Server error during login',
      code: 'LOGIN_ERROR'
    });
  }
});

app.get('/api/auth/profile', authenticate, async (req, res) => {
  try {
    const user = req.user;
    
    if (database.isConnected && user.toJSON) {
      // Database mode
      res.json({
        user: user.toJSON(),
        subscriptionLimits: user.subscription_limits
      });
    } else {
      // Fallback mode - remove password from user object
      const userResponse = { ...user };
      delete userResponse.password;
      res.json({
        user: userResponse,
        subscriptionLimits: user.subscriptionLimits
      });
    }
  } catch (error) {
    console.error('Get profile error:', error);
    res.status(500).json({
      error: 'Server error fetching profile',
      code: 'PROFILE_ERROR'
    });
  }
});

// Status endpoint
app.get('/api/status', async (req, res) => {
  try {
    const dbHealth = await database.healthCheck();
    res.json({ 
      status: 'ok', 
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      environment: process.env.NODE_ENV || 'development',
      database: dbHealth
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString()
  });
});

// Original scrape images endpoint (without auth for now)
app.post('/api/scrape-images', async (req, res) => {
  const { url, cssClass, excludeClass } = req.body;
  
  if (!url) {
    return res.status(400).json({ error: 'URL is required' });
  }

  // Validate URL format
  try {
    new URL(url);
  } catch {
    return res.status(400).json({ error: 'Invalid URL format' });
  }

  try {
    console.log(`Scraping images from ${url}`);
    console.log(`Include selector: ${cssClass || 'all images'}`);
    console.log(`Exclude selector: ${excludeClass || 'none'}`);
    
    const browser = await puppeteer.launch({ 
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
      headless: 'new',
      args: [
        '--no-sandbox', 
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--memory-pressure-off',
        '--js-flags=--max-old-space-size=256',
        '--single-process',
        '--no-zygote'
      ]
    });
    const page = await browser.newPage();
    
    await page.setViewport({ width: 1920, height: 1080 });
    await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
    
    // Scroll to trigger lazy-loaded images
    await page.evaluate(() => {
      return new Promise((resolve) => {
        let totalHeight = 0;
        const distance = 100;
        const timer = setInterval(() => {
          const scrollHeight = document.body.scrollHeight;
          window.scrollBy(0, distance);
          totalHeight += distance;
          
          if(totalHeight >= scrollHeight){
            clearInterval(timer);
            window.scrollTo(0, 0);
            resolve();
          }
        }, 100);
      });
    });
    
    await new Promise(resolve => setTimeout(resolve, 2000));

    // Validate CSS selector format
    if (cssClass) {
      try {
        await page.evaluate((testSel) => {
          document.querySelector(testSel);
          return true;
        }, cssClass);
      } catch (err) {
        throw new Error(`Invalid CSS selector "${cssClass}". Make sure to use valid CSS syntax (e.g., ".class-name" or "#id")`);
      }
    }
    
    const selector = cssClass ? `${cssClass} img` : 'img';
    
    if (cssClass) {
      const selectorExists = await page.evaluate((sel) => {
        return document.querySelectorAll(sel).length > 0;
      }, cssClass);
      
      if (!selectorExists) {
        throw new Error(`No elements found with selector "${cssClass}". Please check if the selector is correct or if the page has loaded properly.`);
      }
    }
    
    const images = await page.evaluate((sel, excludeSel) => {
      const imgs = document.querySelectorAll(sel);
      
      let excludedImgs = new Set();
      if (excludeSel) {
        const excludeSelectors = excludeSel.split(',').map(s => s.trim()).filter(s => s);
        
        excludeSelectors.forEach(selector => {
          try {
            const excludeElements = document.querySelectorAll(selector);
            excludeElements.forEach(elem => {
              if (elem.tagName === 'IMG') {
                excludedImgs.add(elem);
              }
              elem.querySelectorAll('img').forEach(img => {
                excludedImgs.add(img);
              });
            });
          } catch (err) {
            console.warn(`Invalid selector: ${selector}`);
          }
        });
      }
      
      return Array.from(imgs).map(img => {
        if (excludedImgs.has(img)) return null;
        
        const src = img.src || 
                   img.getAttribute('data-src') || 
                   img.getAttribute('data-lazy-src') ||
                   img.getAttribute('data-original') ||
                   img.getAttribute('data-srcset')?.split(',')[0]?.split(' ')[0];
        
        if (!src) return null;
        if (img.naturalWidth < 100 || img.naturalHeight < 100) return null;
        
        const blockedDomains = ['googleadservices', 'doubleclick', 'facebook.com/tr', 'analytics'];
        if (blockedDomains.some(domain => src.includes(domain))) return null;
        if (src.startsWith('data:image') && src.length < 1000) return null;
        
        return src.startsWith('//') ? `https:${src}` : 
               src.startsWith('/') ? `${new URL(window.location.href).origin}${src}` : src;
      }).filter(Boolean);
    }, selector, excludeClass);

    await browser.close();

    if (images.length === 0) {
      throw new Error('No valid images found on this page. Try adjusting your CSS selectors or check if the page contains images.');
    }

    console.log(`Found ${images.length} images`);
    
    res.json({
      success: true,
      images: images,
      imageCount: images.length
    });
  } catch (error) {
    console.error('Scraping error:', error);
    res.status(500).json({
      error: error.message || 'Server error during scraping'
    });
  }
});

// Real video creation endpoint
app.post('/api/create-video', async (req, res) => {
  // Set longer timeout for video processing
  req.setTimeout(300000); // 5 minutes
  res.setTimeout(300000);
  
  const { images, duration = 2, format = '9:16' } = req.body;
  
  if (!images || !Array.isArray(images) || images.length === 0) {
    return res.status(400).json({ error: 'Images array is required' });
  }

  // Format configurations
  const formatConfigs = {
    '9:16': { width: 1080, height: 1920 }, // Portrait - Instagram Reels, TikTok
    '1:1': { width: 1080, height: 1080 },  // Square - Instagram Posts, Facebook
    '16:9': { width: 1920, height: 1080 }  // Widescreen - YouTube, Twitter
  };
  const config = formatConfigs[format] || formatConfigs['9:16'];
  const { width, height } = config;

  const processTempDir = path.join(tempDir, generateUniqueTempDir());
  const videoFilename = generateUniqueFilename();
  const outputPath = path.join(downloadsDir, videoFilename);

  try {
    fs.mkdirSync(processTempDir, { recursive: true });
    
    console.log(`Creating video from ${images.length} images with duration: ${duration}s, format: ${format} (${width}x${height})`);
    
    // Download and save images to temp directory
    let successCount = 0;
    for (let i = 0; i < images.length; i++) {
      try {
        console.log(`Downloading image ${i + 1}/${images.length}: ${images[i]}`);
        const response = await fetch(images[i]);
        
        if (!response.ok) {
          console.warn(`Failed to fetch image ${i}: HTTP ${response.status}`);
          continue;
        }
        
        const buffer = await response.arrayBuffer();
        const imageBuffer = Buffer.from(buffer);
        
        // Detect image format from the first few bytes
        let extension = 'jpg';
        if (imageBuffer.length >= 12) {
          const header = imageBuffer.slice(0, 12);
          if (header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4E && header[3] === 0x47) {
            extension = 'png';
          } else if (header[0] === 0x52 && header[1] === 0x49 && header[2] === 0x46 && header[3] === 0x46 &&
                     header[8] === 0x57 && header[9] === 0x45 && header[10] === 0x42 && header[11] === 0x50) {
            extension = 'webp';
          } else if (header[0] === 0xFF && header[1] === 0xD8) {
            extension = 'jpg';
          }
        }
        
        const imagePath = path.join(processTempDir, `image_${String(successCount).padStart(3, '0')}.${extension}`);
        fs.writeFileSync(imagePath, imageBuffer);
        successCount++;
        
      } catch (err) {
        console.warn(`Error processing image ${i}:`, err.message);
        continue;
      }
    }

    if (successCount === 0) {
      throw new Error('No images could be processed');
    }

    console.log(`Successfully downloaded ${successCount} images, creating video...`);

    // Create video using FFmpeg with crossfade transitions
    const fadeDuration = 0.5; // 0.5 second crossfade
    const extendedDuration = duration + fadeDuration; // Extend each image to allow overlap
    
    // Create input list with extended durations for overlapping
    const inputListPath = path.join(processTempDir, 'input.txt');
    let inputList = '';
    
    for (let i = 0; i < successCount; i++) {
      const files = fs.readdirSync(processTempDir).filter(f => f.startsWith(`image_${String(i).padStart(3, '0')}`));
      if (files.length > 0) {
        inputList += `file '${files[0]}'\n`;
        // Only the last image gets normal duration, others get extended for overlap
        inputList += `duration ${i === successCount - 1 ? duration : extendedDuration}\n`;
      }
    }
    
    fs.writeFileSync(inputListPath, inputList);
    
    let ffmpegArgs;
    
    // Build a simpler crossfade using multiple inputs
    if (successCount > 1) {
      const inputs = [];
      const filterParts = [];
      
      // Add individual image inputs
      for (let i = 0; i < successCount; i++) {
        const files = fs.readdirSync(processTempDir).filter(f => f.startsWith(`image_${String(i).padStart(3, '0')}`));
        if (files.length > 0) {
          inputs.push('-loop', '1', '-t', `${extendedDuration}`, '-i', path.join(processTempDir, files[0]));
          // Scale and prepare each input
          filterParts.push(`[${i}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}[v${i}]`);
        }
      }
      
      // Create crossfade chain
      let filterComplex = filterParts.join(';') + ';';
      for (let i = 0; i < successCount - 1; i++) {
        const offset = duration * i;
        if (i === 0) {
          filterComplex += `[v${i}][v${i+1}]xfade=transition=fade:duration=${fadeDuration}:offset=${offset + duration - fadeDuration}[f${i}];`;
        } else {
          filterComplex += `[f${i-1}][v${i+1}]xfade=transition=fade:duration=${fadeDuration}:offset=${offset + duration - fadeDuration}[f${i}];`;
        }
      }
      filterComplex += `[f${successCount-2}]format=yuv420p[out]`;
      
      ffmpegArgs = [
        ...inputs,
        '-filter_complex', filterComplex,
        '-map', '[out]',
        '-c:v', 'libx264',
        '-pix_fmt', 'yuv420p',
        '-y',
        outputPath
      ];
    } else {
      // Single image - no crossfade needed
      ffmpegArgs = [
        '-f', 'concat',
        '-safe', '0',
        '-i', inputListPath,
        '-vf', `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`,
        '-c:v', 'libx264',
        '-pix_fmt', 'yuv420p',
        '-y',
        outputPath
      ];
    }

    console.log('Running FFmpeg with args:', ffmpegArgs);

    const ffmpeg = spawn('ffmpeg', ffmpegArgs);
    let stderr = '';

    ffmpeg.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    ffmpeg.on('close', async (code) => {
      // Clean up temp directory
      try {
        fs.rmSync(processTempDir, { recursive: true, force: true });
      } catch (cleanupErr) {
        console.warn('Error cleaning up temp directory:', cleanupErr.message);
      }

      if (code === 0) {
        console.log('Video created successfully:', videoFilename);
        
        // Record video creation in database if user is authenticated
        if (database.isConnected) {
          try {
            const authHeader = req.headers.authorization;
            if (authHeader && authHeader.startsWith('Bearer ')) {
              const token = authHeader.split(' ')[1];
              const decoded = jwt.verify(token, process.env.JWT_SECRET || 'test-secret');
              const user = await User.findById(decoded.userId);
              
              if (user) {
                await user.recordVideoCreation({
                  filename: videoFilename,
                  original_url: null,
                  image_count: successCount,
                  duration_per_image: duration,
                  format: format,
                  file_size_bytes: fs.statSync(outputPath).size,
                  css_selector: null,
                  exclude_selectors: null
                });
                console.log('Video creation recorded for user:', user.email);
              }
            }
          } catch (recordError) {
            console.error('Error recording video creation:', recordError);
            // Don't fail the request if recording fails
          }
        }
        
        res.json({
          success: true,
          videoUrl: `/downloads/${videoFilename}`,
          imageCount: successCount,
          duration: duration * successCount,
          format: format
        });
      } else {
        console.error('FFmpeg failed with code:', code);
        console.error('FFmpeg stderr:', stderr);
        res.status(500).json({
          error: 'Video creation failed',
          details: `FFmpeg exited with code ${code}`
        });
      }
    });

  } catch (error) {
    console.error('Video creation error:', error);
    // Clean up temp directory on error
    try {
      if (fs.existsSync(processTempDir)) {
        fs.rmSync(processTempDir, { recursive: true, force: true });
      }
    } catch (cleanupErr) {
      console.warn('Error cleaning up temp directory:', cleanupErr.message);
    }
    
    res.status(500).json({
      error: error.message || 'Server error during video creation'
    });
  }
});

// Initialize database and start server
async function startServer() {
  try {
    // Try to connect to database
    console.log('🔄 Initializing database connection...');
    const dbConnected = await database.connect();
    
    if (dbConnected) {
      console.log('✅ Database connected successfully!');
    } else {
      console.log('⚠️  Running without database - using fallback mode');
    }
    
    // Start the server
    const server = app.listen(PORT, () => {
      console.log(`🚀 Auth Test Server running on port ${PORT}`);
      console.log(`📱 Frontend URL: ${process.env.CLIENT_URL || 'http://localhost:3000'}`);
      console.log(`🔐 JWT Secret: ${process.env.JWT_SECRET || 'test-secret'}`);
      console.log('🗄️  Using PostgreSQL database for user storage');
      
      if (process.env.DATABASE_URL) {
        console.log('🗃️  Database URL configured');
      } else {
        console.warn('⚠️  DATABASE_URL not set - using default connection');
      }
    });
    
    // Graceful shutdown
    const gracefulShutdown = async (signal) => {
      console.log(`📡 Received ${signal}, shutting down gracefully...`);
      server.close(() => {
        console.log('🔄 HTTP server closed.');
        database.close().then(() => {
          console.log('✅ Database connections closed.');
          process.exit(0);
        });
      });
    };
    
    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));
    
  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

// Start the server
startServer();