const jwt = require('jsonwebtoken');
const User = require('../models/User');

// Generate JWT token
const generateToken = (userId) => {
  return jwt.sign({ userId }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d'
  });
};

// Verify JWT token middleware
const authenticate = async (req, res, next) => {
  try {
    let token;
    
    // Check for token in Authorization header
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
      // Verify token
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      
      // Get user from token
      const user = await User.findById(decoded.userId).select('-password');
      
      if (!user) {
        return res.status(401).json({
          error: 'Access denied. User not found.',
          code: 'USER_NOT_FOUND'
        });
      }
      
      if (!user.isActive) {
        return res.status(401).json({
          error: 'Access denied. Account is inactive.',
          code: 'ACCOUNT_INACTIVE'
        });
      }
      
      // Add user to request object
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

// Check if user can create videos (usage limits)
const checkVideoLimits = async (req, res, next) => {
  try {
    const user = req.user;
    
    if (!user.canCreateVideo()) {
      return res.status(429).json({
        error: `Monthly video limit reached (${user.subscriptionLimits.videosPerMonth} videos). Upgrade to Pro for unlimited videos.`,
        code: 'LIMIT_REACHED',
        limits: user.subscriptionLimits,
        usage: {
          videosThisMonth: user.usage.videosThisMonth,
          maxVideos: user.subscriptionLimits.videosPerMonth
        }
      });
    }
    
    next();
  } catch (error) {
    console.error('Video limits check error:', error);
    res.status(500).json({
      error: 'Server error checking video limits',
      code: 'LIMITS_CHECK_ERROR'
    });
  }
};

// Check subscription tier
const requireSubscription = (requiredTier) => {
  return (req, res, next) => {
    const user = req.user;
    
    if (requiredTier === 'pro' && user.subscription.tier !== 'pro') {
      return res.status(403).json({
        error: 'This feature requires a Pro subscription.',
        code: 'PRO_REQUIRED',
        currentTier: user.subscription.tier
      });
    }
    
    next();
  };
};

// Optional authentication (doesn't fail if no token)
const optionalAuth = async (req, res, next) => {
  try {
    let token;
    
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    }
    
    if (token) {
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findById(decoded.userId).select('-password');
        
        if (user && user.isActive) {
          req.user = user;
        }
      } catch (jwtError) {
        // Invalid token, but continue without authentication
        console.warn('Invalid token in optional auth:', jwtError.message);
      }
    }
    
    next();
  } catch (error) {
    console.error('Optional auth error:', error);
    next(); // Continue even if there's an error
  }
};

module.exports = {
  generateToken,
  authenticate,
  checkVideoLimits,
  requireSubscription,
  optionalAuth
};