const express = require('express');
const puppeteer = require('puppeteer');
const sharp = require('sharp');
const ffmpeg = require('fluent-ffmpeg');
const path = require('path');
const fs = require('fs');
const cors = require('cors');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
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

// Detailed status endpoint
app.get('/status', (req, res) => {
  res.json({ 
    status: 'ok', 
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV,
    puppeteer_path: process.env.PUPPETEER_EXECUTABLE_PATH,
    url: 'https://pagereel-production.up.railway.app'
  });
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

// Step 1: Scrape images only
app.post('/scrape-images', async (req, res) => {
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
        
        try {
          return new URL(src, window.location.href).href;
        } catch {
          return null;
        }
      }).filter(Boolean);
    }, selector, excludeClass);

    await browser.close();
    
    if (global.gc) {
      global.gc();
    }

    if (images.length === 0) {
      let errorMessage = 'No images found. ';
      if (cssClass) {
        errorMessage += `The selector "${cssClass}" didn't match any images. Try a different selector or leave it empty to capture all images.`;
      } else if (excludeClass) {
        errorMessage += `All images were excluded by "${excludeClass}". Try different exclusion selectors.`;
      } else {
        errorMessage += 'The page may not contain any images, or they may not have loaded properly.';
      }
      throw new Error(errorMessage);
    }

    console.log(`Found ${images.length} images`);

    // Limit the number of images
    const MAX_IMAGES = 40;
    if (images.length > MAX_IMAGES) {
      console.log(`Limiting to ${MAX_IMAGES} images to prevent memory issues (found ${images.length})`);
      images.splice(MAX_IMAGES);
    }

    res.json({ 
      success: true, 
      images: images,
      imageCount: images.length
    });

  } catch (error) {
    console.error('Error:', error);
    
    let statusCode = 500;
    let errorMessage = error.message;
    
    if (error.message.includes('No images found') || 
        error.message.includes('No elements found') || 
        error.message.includes('Invalid CSS selector')) {
      statusCode = 400;
    } else if (error.message.includes('Unexpected token')) {
      errorMessage = 'Invalid response from the webpage. The URL might be blocking automated access.';
      statusCode = 403;
    } else if (error.message.includes('net::ERR_')) {
      errorMessage = 'Could not reach the website. Please check the URL and try again.';
      statusCode = 404;
    }
    
    res.status(statusCode).json({ 
      error: errorMessage,
      details: process.env.NODE_ENV !== 'production' ? error.stack : undefined
    });
  }
});

// Step 2: Create video from selected images
app.post('/create-video', async (req, res) => {
  req.setTimeout(300000); // 5 minutes
  res.setTimeout(300000);
  
  const { images, duration = 2, format = '9:16' } = req.body;
  
  if (!images || !Array.isArray(images) || images.length === 0) {
    return res.status(400).json({ error: 'Images array is required' });
  }

  // Format configurations
  const formatConfigs = {
    '9:16': { width: 1080, height: 1920, aspectRatio: 1080 / 1920 }, // Portrait - Instagram Reels, TikTok
    '1:1': { width: 1080, height: 1080, aspectRatio: 1080 / 1080 },  // Square - Instagram Posts, Facebook
    '16:9': { width: 1920, height: 1080, aspectRatio: 1920 / 1080 }  // Widescreen - YouTube, Twitter
  };

  const config = formatConfigs[format] || formatConfigs['9:16'];
  const { width, height, aspectRatio } = config;

  const tempDir = path.join(__dirname, 'temp', generateUniqueTempDir());
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    console.log(`Creating video from ${images.length} selected images with duration: ${duration} seconds, format: ${format} (${width}x${height})`);
    
    let successCount = 0;
    for (let i = 0; i < images.length; i++) {
      try {
        console.log(`Processing image ${i + 1}/${images.length}: ${images[i]}`);
        const response = await fetch(images[i]);
        
        if (!response.ok) {
          console.warn(`Failed to fetch image ${i}: HTTP ${response.status}`);
          continue;
        }
        
        const buffer = await response.arrayBuffer();
        const imageBuffer = Buffer.from(buffer);
        
        if (global.gc) {
          global.gc();
        }
        
        const processed = sharp(imageBuffer);
        const metadata = await processed.metadata();
        
        if (metadata.format === 'svg') {
          console.warn(`Skipping SVG image ${i}: SVG format not supported for video`);
          continue;
        }
        
        const targetAspect = aspectRatio;
        const imageAspect = metadata.width / metadata.height;
        
        let processedImage;
        
        if (imageAspect > targetAspect) {
          console.log(`Image ${i + 1} is landscape (${metadata.width}x${metadata.height}), cropping to fill ${format} frame`);
          
          const scaleFactor = height / metadata.height;
          const scaledWidth = metadata.width * scaleFactor;
          
          if (scaledWidth >= width) {
            processedImage = processed
              .resize(Math.round(scaledWidth), height)
              .extract({
                left: Math.round((scaledWidth - width) / 2),
                top: 0,
                width: width,
                height: height
              });
          } else {
            const widthScaleFactor = width / metadata.width;
            const scaledHeight = metadata.height * widthScaleFactor;
            
            processedImage = processed
              .resize(width, Math.round(scaledHeight))
              .extract({
                left: 0,
                top: Math.round((scaledHeight - height) / 2),
                width: width,
                height: height
              });
          }
        } else {
          console.log(`Image ${i + 1} is portrait/square (${metadata.width}x${metadata.height}), using cover fit for ${format} frame`);
          
          processedImage = processed
            .resize(width, height, {
              fit: 'cover',
              position: 'center'
            });
        }
        
        await processedImage
          .jpeg({ quality: 90 })
          .toFile(path.join(tempDir, `image_${String(successCount).padStart(3, '0')}.jpg`));
        
        successCount++;
        console.log(`Successfully processed image ${i + 1}`);
      } catch (err) {
        console.warn(`Skipping image ${i + 1}: ${err.message}`);
      }
    }
    
    console.log(`Successfully processed ${successCount} out of ${images.length} images`);

    const processedImages = fs.readdirSync(tempDir).filter(f => f.endsWith('.jpg'));
    
    if (processedImages.length === 0) {
      throw new Error('No images could be processed');
    }

    const outputFilename = generateUniqueFilename();
    const outputPath = path.join(__dirname, 'downloads', outputFilename);

    const imageDuration = parseFloat(duration) || 2.0;
    const fadeDuration = 0.5;
    const imageCount = processedImages.length;
    
    console.log(`FFmpeg setup: imageDuration=${imageDuration}, fadeDuration=${fadeDuration}, imageCount=${imageCount}`);
    
    let filterComplex = '';
    
    if (imageCount === 1) {
      filterComplex = `[0:v]scale=${width}:${height},setsar=1[outv]`;
    } else {
      filterComplex = `[0:v]scale=${width}:${height},setsar=1[v0];`;
      
      for (let i = 1; i < imageCount; i++) {
        filterComplex += `[${i}:v]scale=${width}:${height},setsar=1[v${i}];`;
      }
      
      let prevOutput = 'v0';
      for (let i = 1; i < imageCount; i++) {
        const offset = (imageDuration - fadeDuration) * i;
        const output = i === imageCount - 1 ? 'outv' : `cf${i}`;
        filterComplex += `[${prevOutput}][v${i}]xfade=transition=fade:duration=${fadeDuration}:offset=${offset}[${output}];`;
        prevOutput = output;
      }
      
      filterComplex = filterComplex.slice(0, -1);
    }
    
    await new Promise((resolve, reject) => {
      const cmd = ffmpeg();
      
      for (let i = 0; i < imageCount; i++) {
        cmd.input(path.join(tempDir, `image_${String(i).padStart(3, '0')}.jpg`))
           .inputOptions(['-loop 1', '-t', String(imageDuration)]);
      }
      
      cmd
        .complexFilter(filterComplex)
        .outputOptions([
          '-map [outv]',
          '-c:v libx264',
          '-pix_fmt yuv420p',
          '-r 30',
          '-preset ultrafast',
          '-crf 28',
          '-threads 1'
        ])
        .output(outputPath)
        .on('end', resolve)
        .on('error', reject)
        .run();
    });

    fs.rmSync(tempDir, { recursive: true, force: true });
    
    if (global.gc) {
      global.gc();
    }

    res.json({ 
      success: true, 
      videoUrl: `/downloads/${outputFilename}`,
      imageCount: processedImages.length
    });

  } catch (error) {
    console.error('Error:', error);
    
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
    
    res.status(500).json({ 
      error: error.message,
      details: process.env.NODE_ENV !== 'production' ? error.stack : undefined
    });
  }
});

// Legacy endpoint (keep for backward compatibility)
app.post('/scrape-and-create-video', async (req, res) => {
  // Set longer timeout for video processing
  req.setTimeout(300000); // 5 minutes
  res.setTimeout(300000);
  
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

  const tempDir = path.join(__dirname, 'temp', generateUniqueTempDir());
  fs.mkdirSync(tempDir, { recursive: true });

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
        // Memory optimization flags
        '--memory-pressure-off',
        '--js-flags=--max-old-space-size=256',
        '--single-process',
        '--no-zygote'
      ]
    });
    const page = await browser.newPage();
    
    // Set viewport to ensure responsive images load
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
    
    // Wait a bit for images to load after scrolling
    await new Promise(resolve => setTimeout(resolve, 2000));

    // Validate CSS selector format
    if (cssClass) {
      try {
        // Test if selector is valid by trying to use it
        await page.evaluate((testSel) => {
          document.querySelector(testSel);
          return true;
        }, cssClass);
      } catch (err) {
        throw new Error(`Invalid CSS selector "${cssClass}". Make sure to use valid CSS syntax (e.g., ".class-name" or "#id")`);
      }
    }
    
    const selector = cssClass ? `${cssClass} img` : 'img';
    
    // First, check if the selector exists at all (without img)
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
      
      // Get all excluded images if exclude selector is provided
      let excludedImgs = new Set();
      if (excludeSel) {
        // Split by comma to handle multiple selectors
        const excludeSelectors = excludeSel.split(',').map(s => s.trim()).filter(s => s);
        
        excludeSelectors.forEach(selector => {
          try {
            const excludeElements = document.querySelectorAll(selector);
            excludeElements.forEach(elem => {
              // If the element is an image, exclude it
              if (elem.tagName === 'IMG') {
                excludedImgs.add(elem);
              }
              // Also exclude any images inside the excluded element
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
        // Skip if this image is in the exclusion set
        if (excludedImgs.has(img)) return null;
        
        // Try multiple attributes for image sources
        const src = img.src || 
                   img.getAttribute('data-src') || 
                   img.getAttribute('data-lazy-src') ||
                   img.getAttribute('data-original') ||
                   img.getAttribute('data-srcset')?.split(',')[0]?.split(' ')[0];
        
        if (!src) return null;
        
        // Filter out tiny images (likely icons/tracking pixels)
        if (img.naturalWidth < 100 || img.naturalHeight < 100) return null;
        
        // Filter out common tracking/ad domains
        const blockedDomains = ['googleadservices', 'doubleclick', 'facebook.com/tr', 'analytics'];
        if (blockedDomains.some(domain => src.includes(domain))) return null;
        
        // Filter out base64 encoded images that are too small
        if (src.startsWith('data:image') && src.length < 1000) return null;
        
        try {
          return new URL(src, window.location.href).href;
        } catch {
          return null;
        }
      }).filter(Boolean);
    }, selector, excludeClass);

    await browser.close();
    
    // Force garbage collection after browser closes to free memory
    if (global.gc) {
      global.gc();
    }

    if (images.length === 0) {
      let errorMessage = 'No images found. ';
      if (cssClass) {
        errorMessage += `The selector "${cssClass}" didn't match any images. Try a different selector or leave it empty to capture all images.`;
      } else if (excludeClass) {
        errorMessage += `All images were excluded by "${excludeClass}". Try different exclusion selectors.`;
      } else {
        errorMessage += 'The page may not contain any images, or they may not have loaded properly.';
      }
      throw new Error(errorMessage);
    }

    console.log(`Found ${images.length} images`);

    // Limit the number of images to prevent memory issues
    const MAX_IMAGES = 40;
    if (images.length > MAX_IMAGES) {
      console.log(`Limiting to ${MAX_IMAGES} images to prevent memory issues (found ${images.length})`);
      images = images.slice(0, MAX_IMAGES);
    }
    
    let successCount = 0;
    for (let i = 0; i < images.length; i++) {
      try {
        console.log(`Processing image ${i + 1}/${images.length}: ${images[i]}`);
        const response = await fetch(images[i]);
        
        if (!response.ok) {
          console.warn(`Failed to fetch image ${i}: HTTP ${response.status}`);
          continue;
        }
        
        const buffer = await response.arrayBuffer();
        const imageBuffer = Buffer.from(buffer);
        
        // Force garbage collection after processing each image (if available)
        if (global.gc) {
          global.gc();
        }
        
        // Try to process the image, Sharp will auto-detect format
        const processed = sharp(imageBuffer);
        const metadata = await processed.metadata();
        
        // Skip SVG files as they need special handling
        if (metadata.format === 'svg') {
          console.warn(`Skipping SVG image ${i}: SVG format not supported for video`);
          continue;
        }
        
        // Calculate aspect ratios
        const targetAspect = 1080 / 1920; // 9:16 portrait
        const imageAspect = metadata.width / metadata.height;
        
        let processedImage;
        
        if (imageAspect > targetAspect) {
          // Landscape image - crop to fill portrait frame
          console.log(`Image ${i + 1} is landscape (${metadata.width}x${metadata.height}), cropping to fill portrait`);
          
          // Calculate dimensions to fill the portrait frame
          // We want to fill the full 1080x1920, so we'll crop the landscape image
          const scaleFactor = 1920 / metadata.height;
          const scaledWidth = metadata.width * scaleFactor;
          
          if (scaledWidth >= 1080) {
            // Image is wide enough when scaled to full height - crop horizontally
            processedImage = processed
              .resize(Math.round(scaledWidth), 1920)
              .extract({
                left: Math.round((scaledWidth - 1080) / 2),
                top: 0,
                width: 1080,
                height: 1920
              });
          } else {
            // Image needs to be scaled by width instead
            const widthScaleFactor = 1080 / metadata.width;
            const scaledHeight = metadata.height * widthScaleFactor;
            
            processedImage = processed
              .resize(1080, Math.round(scaledHeight))
              .extract({
                left: 0,
                top: Math.round((scaledHeight - 1920) / 2),
                width: 1080,
                height: 1920
              });
          }
        } else {
          // Portrait or square image - use cover fit to fill frame
          console.log(`Image ${i + 1} is portrait/square (${metadata.width}x${metadata.height}), using cover fit`);
          
          processedImage = processed
            .resize(1080, 1920, {
              fit: 'cover',
              position: 'center'
            });
        }
        
        await processedImage
          .jpeg({ quality: 90 })
          .toFile(path.join(tempDir, `image_${String(successCount).padStart(3, '0')}.jpg`));
        
        successCount++;
        console.log(`Successfully processed image ${i + 1}`);
      } catch (err) {
        console.warn(`Skipping image ${i + 1}: ${err.message}`);
        // Continue processing other images instead of failing
      }
    }
    
    console.log(`Successfully processed ${successCount} out of ${images.length} images`);

    const processedImages = fs.readdirSync(tempDir).filter(f => f.endsWith('.jpg'));
    
    if (processedImages.length === 0) {
      throw new Error('No images could be processed');
    }

    const outputFilename = generateUniqueFilename();
    const outputPath = path.join(__dirname, 'downloads', outputFilename);

    // Create video with crossfade transitions between images
    // We need to use a more complex filter to achieve smooth crossfades
    const imageDuration = 2.0; // seconds per image (including transition) - fixed for legacy endpoint
    const fadeDuration = 0.5; // crossfade duration
    const imageCount = processedImages.length;
    
    // Build complex filter for crossfade transitions
    let filterComplex = '';
    let inputs = '';
    
    // Create input for each image with proper duration
    for (let i = 0; i < imageCount; i++) {
      inputs += `-loop 1 -t ${imageDuration} -i ${path.join(tempDir, `image_${String(i).padStart(3, '0')}.jpg`)} `;
    }
    
    // Build filter complex for crossfades (legacy endpoint uses 9:16 format)
    const legacyWidth = 1080;
    const legacyHeight = 1920;
    if (imageCount === 1) {
      // Single image, just set duration
      filterComplex = `[0:v]scale=${legacyWidth}:${legacyHeight},setsar=1[outv]`;
    } else {
      // Multiple images with crossfade
      filterComplex = `[0:v]scale=${legacyWidth}:${legacyHeight},setsar=1[v0];`;
      
      for (let i = 1; i < imageCount; i++) {
        filterComplex += `[${i}:v]scale=${legacyWidth}:${legacyHeight},setsar=1[v${i}];`;
      }
      
      // Create crossfade chain
      let prevOutput = 'v0';
      for (let i = 1; i < imageCount; i++) {
        const offset = (imageDuration - fadeDuration) * i;
        const output = i === imageCount - 1 ? 'outv' : `cf${i}`;
        filterComplex += `[${prevOutput}][v${i}]xfade=transition=fade:duration=${fadeDuration}:offset=${offset}[${output}];`;
        prevOutput = output;
      }
      
      // Remove trailing semicolon
      filterComplex = filterComplex.slice(0, -1);
    }
    
    await new Promise((resolve, reject) => {
      const cmd = ffmpeg();
      
      // Add all image inputs
      for (let i = 0; i < imageCount; i++) {
        cmd.input(path.join(tempDir, `image_${String(i).padStart(3, '0')}.jpg`))
           .inputOptions(['-loop 1', '-t', String(imageDuration)]);
      }
      
      cmd
        .complexFilter(filterComplex)
        .outputOptions([
          '-map [outv]',
          '-c:v libx264',
          '-pix_fmt yuv420p',
          '-r 30',
          '-preset ultrafast',  // Changed from slow to ultrafast to reduce memory usage
          '-crf 28',  // Slightly lower quality to reduce processing
          '-threads 1'  // Limit threads to reduce memory usage
        ])
        .output(outputPath)
        .on('end', resolve)
        .on('error', reject)
        .run();
    });

    fs.rmSync(tempDir, { recursive: true, force: true });
    
    // Final garbage collection after processing
    if (global.gc) {
      global.gc();
    }

    res.json({ 
      success: true, 
      videoUrl: `/downloads/${outputFilename}`,
      imageCount: processedImages.length
    });

  } catch (error) {
    console.error('Error:', error);
    
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
    
    // Provide more specific error messages
    let statusCode = 500;
    let errorMessage = error.message;
    
    if (error.message.includes('No images found') || 
        error.message.includes('No elements found') || 
        error.message.includes('Invalid CSS selector')) {
      statusCode = 400; // Bad request
    } else if (error.message.includes('Unexpected token')) {
      errorMessage = 'Invalid response from the webpage. The URL might be blocking automated access.';
      statusCode = 403;
    } else if (error.message.includes('net::ERR_')) {
      errorMessage = 'Could not reach the website. Please check the URL and try again.';
      statusCode = 404;
    }
    
    res.status(statusCode).json({ 
      error: errorMessage,
      details: process.env.NODE_ENV !== 'production' ? error.stack : undefined
    });
  }
});

// Test Puppeteer on startup and provide fallback
async function testPuppeteer() {
  try {
    console.log('Testing Puppeteer...');
    console.log('Chromium path:', process.env.PUPPETEER_EXECUTABLE_PATH);
    
    const browser = await puppeteer.launch({ 
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
      headless: 'new',
      args: [
        '--no-sandbox', 
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        // Memory optimization flags
        '--memory-pressure-off',
        '--js-flags=--max-old-space-size=256',
        '--single-process',
        '--no-zygote'
      ]
    });
    console.log('Puppeteer test successful');
    await browser.close();
    return true;
  } catch (error) {
    console.error('Puppeteer test failed:', error.message);
    return false;
  }
}

// Add process error handlers
process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('SIGTERM', () => {
  console.log('Received SIGTERM, shutting down gracefully');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('Received SIGINT, shutting down gracefully');
  process.exit(0);
});

// Add request logging to see what Railway is requesting
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path} - ${req.headers['user-agent'] || 'unknown'}`);
  next();
});

// Multiple health check endpoints for Railway
app.get('/healthz', (req, res) => {
  console.log('Health check hit: /healthz');
  res.status(200).send('ok');
});

app.get('/health', (req, res) => {
  console.log('Health check hit: /health');
  res.status(200).send('OK');
});

// Root route that responds immediately
app.get('/', (req, res) => {
  console.log('Root route hit');
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Static files are already served at the top of the file

// IMPORTANT: Bind to port immediately, then do heavy init
const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`[boot] listening on ${PORT}`);
  console.log('✅ Port bound - Railway should see this as healthy');
  
  // Kick off heavy init AFTER binding
  initHeavyStuff().catch(err => {
    console.error('Init error:', err);
    // Don't crash the server; degrade gracefully
  });
});

// Heavy initialization moved to separate async function
async function initHeavyStuff() {
  console.log('Starting heavy initialization...');
  
  try {
    console.log('Environment:', process.env.NODE_ENV || 'production');
    console.log('Puppeteer executable path:', process.env.PUPPETEER_EXECUTABLE_PATH);
    
    // Test Puppeteer
    const puppeteerWorking = await testPuppeteer();
    if (!puppeteerWorking) {
      console.warn('WARNING: Puppeteer not working - web scraping will fail');
    } else {
      console.log('🎉 Post2Clip is fully ready!');
    }
  } catch (error) {
    console.error('Error during heavy init:', error);
    // Server stays running even if init fails
  }
}

server.on('error', (err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});