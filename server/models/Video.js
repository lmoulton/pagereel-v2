const mongoose = require('mongoose');

const videoSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  filename: {
    type: String,
    required: true
  },
  originalUrl: {
    type: String,
    required: true
  },
  format: {
    type: String,
    enum: ['9:16', '1:1', '16:9'],
    required: true
  },
  duration: {
    type: Number,
    required: true,
    min: 1,
    max: 5
  },
  imageCount: {
    type: Number,
    required: true
  },
  imageUrls: [{
    type: String,
    required: true
  }],
  cssSelectors: {
    include: {
      type: String,
      default: null
    },
    exclude: {
      type: String,
      default: null
    }
  },
  status: {
    type: String,
    enum: ['processing', 'completed', 'failed'],
    default: 'processing'
  },
  fileSize: {
    type: Number,
    default: null
  },
  downloadCount: {
    type: Number,
    default: 0
  },
  isPublic: {
    type: Boolean,
    default: false
  },
  expiresAt: {
    type: Date,
    default: () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) // 7 days from creation
  }
}, {
  timestamps: true
});

// Index for user videos
videoSchema.index({ userId: 1, createdAt: -1 });

// Index for cleanup of expired videos
videoSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Virtual for video URL
videoSchema.virtual('videoUrl').get(function() {
  return `/downloads/${this.filename}`;
});

// Track download
videoSchema.methods.incrementDownload = async function() {
  this.downloadCount += 1;
  return this.save();
};

const Video = mongoose.model('Video', videoSchema);

module.exports = Video;