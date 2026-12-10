import mongoose from 'mongoose';

const otpSchema = new mongoose.Schema({
  email: { 
    type: String, 
    required: true, 
    lowercase: true, 
    trim: true, 
    index: true 
  },
  otpHash: { 
    type: String, 
    required: true 
  },
  purpose: { 
    type: String, 
    enum: ['registration', 'login', 'reset'], 
    default: 'registration' 
  },
  pendingUserData: {
    type: mongoose.Schema.Types.Mixed,
    default: null
  },
  attempts: { 
    type: Number, 
    default: 0 
  },
  maxAttempts: { 
    type: Number, 
    default: 5 
  },
  resendCooldownUntil: { 
    type: Date, 
    default: () => new Date(Date.now() + 60 * 1000) 
  },
  resendCount: {
    type: Number,
    default: 0
  },
  expiresAt: { 
    type: Date, 
    required: true 
  },
  sessionExpiresAt: {
    type: Date,
    default: () => new Date(Date.now() + 30 * 60 * 1000)
  },
  createdAt: { 
    type: Date, 
    default: Date.now 
  }
});

// TTL index preserves pendingUserData up to 30m so Resend OTP works after 5m OTP expiry
otpSchema.index({ sessionExpiresAt: 1 }, { expireAfterSeconds: 0 });

const OTP = mongoose.model('OTP', otpSchema);

export default OTP;
