import mongoose from 'mongoose';

const mediaSchema = new mongoose.Schema({
  filename: { type: String, required: true },
  contentType: {
    type: String,
    required: true,
    enum: ['image/jpeg', 'image/png', 'image/webp']
  },
  size: { type: Number, required: true },
  data: { type: Buffer, required: true },
  purpose: {
    type: String,
    enum: ['product', 'profile', 'delivery_proof', 'crop_diagnosis', 'other'],
    default: 'other'
  },
  uploadedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  }
}, { timestamps: true });

const Media = mongoose.model('Media', mediaSchema);

export default Media;
