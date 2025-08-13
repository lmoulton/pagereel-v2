require('dotenv').config();
const express = require('express');
const puppeteer = require('puppeteer');
const sharp = require('sharp');
const ffmpeg = require('fluent-ffmpeg');
const path = require('path');
const fs = require('fs');
const cors = require('cors');
const crypto = require('crypto');

// Import database connection
const connectDB = require('./config/database');

// Import middleware
const { apiLimiter, scrapingLimiter, videoCreationLimiter } = require('./middleware/rateLimiter');
const { authenticate, checkVideoLimits, optionalAuth } = require('./middleware/auth');
const { validateScraping, validateVideoCreation } = require('./middleware/validation');

// Import models
const User = require('./models/User');
const Video = require('./models/Video');

const app = express();
const PORT = process.env.PORT || 3001;

// Connect to database
connectDB();

// CORS configuration for development
app.use(cors({
  origin: process.env.CLIENT_URL || 'http://localhost:3000',
  credentials: true
}));

app.use(express.json({ limit: '10mb' })); // Increase limit for large requests
app.use(express.static('public'));
app.use('/downloads', express.static('downloads', {
  maxAge: '1h', // Cache downloads for 1 hour
  setHeaders: (res, path) => {
    if (path.endsWith('.mp4')) {
      res.setHeader('Content-Type', 'video/mp4');
    }
  }
}));

// Apply general rate limiting to all routes
app.use(apiLimiter);

// Import routes
const authRoutes = require('./routes/auth');

// Use routes
app.use('/api/auth', authRoutes);

// Detailed status endpoint
app.get('/api/status', (req, res) => {
  res.json({ 
    status: 'ok', 
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV,
    puppeteer_path: process.env.PUPPETEER_EXECUTABLE_PATH
  });
});

// Health check for databases
app.get('/api/health', async (req, res) => {
  try {
    // Check database connection
    const dbStatus = require('mongoose').connection.readyState === 1 ? 'connected' : 'disconnected';
    
    res.json({
      status: 'healthy',
      database: dbStatus,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(500).json({
      status: 'unhealthy',
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

if (!fs.existsSync('temp')) {
  fs.mkdirSync('temp');
}
if (!fs.existsSync('downloads')) {
  fs.mkdirSync('downloads');
}

// Cleanup old video files to prevent disk space issues
function cleanupOldVideos() {
  try {
    const downloadsDir = path.join(__dirname, 'downloads');
    const files = fs.readdirSync(downloadsDir);
    const now = Date.now();
    const maxAge = 24 * 60 * 60 * 1000; // 24 hours in milliseconds
    
    let cleanedCount = 0;
    files.forEach(file => {
      if (file.endsWith('.mp4')) {
        const filePath = path.join(downloadsDir, file);
        const stats = fs.statSync(filePath);
        const age = now - stats.mtime.getTime();
        
        if (age > maxAge) {
          fs.unlinkSync(filePath);
          cleanedCount++;
          console.log(`Cleaned up old video: ${file}`);
        }
      }
    });
    
    if (cleanedCount > 0) {
      console.log(`Cleanup completed: removed ${cleanedCount} old video files`);
    }
  } catch (error) {
    console.warn('Error during video cleanup:', error.message);
  }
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

// Run cleanup on startup and then every 6 hours
cleanupOldVideos();
setInterval(cleanupOldVideos, 6 * 60 * 60 * 1000);

// Step 1: Scrape images only (now with authentication)
app.post('/api/scrape-images', scrapingLimiter, optionalAuth, validateScraping, async (req, res) => {
  const { url, cssClass, excludeClass } = req.body;
  
  try {
    console.log(`Scraping images from ${url}`);
    console.log(`Include selector: ${cssClass || 'all images'}`);