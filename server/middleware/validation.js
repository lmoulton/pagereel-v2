const { body, validationResult } = require('express-validator');

// Handle validation errors
const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  
  if (!errors.isEmpty()) {
    const extractedErrors = errors.array().map(err => ({
      field: err.path,
      message: err.msg,
      value: err.value
    }));
    
    return res.status(400).json({
      error: 'Validation failed',
      code: 'VALIDATION_ERROR',
      details: extractedErrors
    });
  }
  
  next();
};

// User registration validation
const validateRegistration = [
  body('email')
    .isEmail()
    .normalizeEmail()
    .withMessage('Please provide a valid email address'),
  
  body('password')
    .isLength({ min: 6 })
    .withMessage('Password must be at least 6 characters long')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
    .withMessage('Password must contain at least one uppercase letter, one lowercase letter, and one number'),
  
  body('name')
    .trim()
    .isLength({ min: 1, max: 50 })
    .withMessage('Name must be between 1 and 50 characters'),
  
  handleValidationErrors
];

// User login validation
const validateLogin = [
  body('email')
    .isEmail()
    .normalizeEmail()
    .withMessage('Please provide a valid email address'),
  
  body('password')
    .notEmpty()
    .withMessage('Password is required'),
  
  handleValidationErrors
];

// Password reset request validation
const validatePasswordResetRequest = [
  body('email')
    .isEmail()
    .normalizeEmail()
    .withMessage('Please provide a valid email address'),
  
  handleValidationErrors
];

// Password reset validation
const validatePasswordReset = [
  body('token')
    .notEmpty()
    .withMessage('Reset token is required'),
  
  body('password')
    .isLength({ min: 6 })
    .withMessage('Password must be at least 6 characters long')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
    .withMessage('Password must contain at least one uppercase letter, one lowercase letter, and one number'),
  
  handleValidationErrors
];

// Image scraping validation
const validateScraping = [
  body('url')
    .isURL({
      protocols: ['http', 'https'],
      require_protocol: true
    })
    .withMessage('Please provide a valid URL'),
  
  body('cssClass')
    .optional()
    .trim()
    .isLength({ max: 200 })
    .withMessage('CSS class selector cannot exceed 200 characters'),
  
  body('excludeClass')
    .optional()
    .trim()
    .isLength({ max: 500 })
    .withMessage('Exclude class selectors cannot exceed 500 characters'),
  
  handleValidationErrors
];

// Video creation validation
const validateVideoCreation = [
  body('images')
    .isArray({ min: 1, max: 50 })
    .withMessage('Images array must contain between 1 and 50 images'),
  
  body('images.*')
    .isURL({
      protocols: ['http', 'https'],
      require_protocol: true
    })
    .withMessage('Each image must be a valid URL'),
  
  body('duration')
    .optional()
    .isInt({ min: 1, max: 5 })
    .withMessage('Duration must be between 1 and 5 seconds'),
  
  body('format')
    .optional()
    .isIn(['9:16', '1:1', '16:9'])
    .withMessage('Format must be one of: 9:16, 1:1, 16:9'),
  
  handleValidationErrors
];

// Profile update validation
const validateProfileUpdate = [
  body('name')
    .optional()
    .trim()
    .isLength({ min: 1, max: 50 })
    .withMessage('Name must be between 1 and 50 characters'),
  
  body('email')
    .optional()
    .isEmail()
    .normalizeEmail()
    .withMessage('Please provide a valid email address'),
  
  handleValidationErrors
];

module.exports = {
  validateRegistration,
  validateLogin,
  validatePasswordResetRequest,
  validatePasswordReset,
  validateScraping,
  validateVideoCreation,
  validateProfileUpdate,
  handleValidationErrors
};