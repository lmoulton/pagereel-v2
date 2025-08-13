const express = require('express');
const router = express.Router();

// Import controllers
const {
  register,
  login,
  getProfile,
  updateProfile,
  changePassword,
  requestPasswordReset,
  resetPassword,
  logout
} = require('../controllers/authController');

// Import middleware
const { authenticate } = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimiter');
const {
  validateRegistration,
  validateLogin,
  validatePasswordResetRequest,
  validatePasswordReset,
  validateProfileUpdate
} = require('../middleware/validation');

// Public routes (no authentication required)
router.post('/register', authLimiter, validateRegistration, register);
router.post('/login', authLimiter, validateLogin, login);
router.post('/forgot-password', authLimiter, validatePasswordResetRequest, requestPasswordReset);
router.post('/reset-password', authLimiter, validatePasswordReset, resetPassword);

// Protected routes (authentication required)
router.use(authenticate); // All routes below this will require authentication

router.get('/profile', getProfile);
router.put('/profile', validateProfileUpdate, updateProfile);
router.post('/change-password', changePassword);
router.post('/logout', logout);

module.exports = router;