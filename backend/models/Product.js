import mongoose from 'mongoose';

const productSchema = mongoose.Schema({
  name: { type: String, required: true },
  description: { type: String },
  category: { 
    type: String, 
    required: true,
    trim: true
  },
  price: { type: Number, required: true },
  originalPrice: { type: Number }, // for discount display
  discount: { type: Number, default: 0 }, // percentage discount
  unit: { type: String, default: 'kg' },
  quantity: { type: Number, required: true },
  image: { type: String },
  images: [{ type: String }],
  brand: { type: String },
  location: { type: String }, // e.g. 'Erode, TN'
  farmer: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User',
    required: false  // not required for admin-added agri inputs
  },
  status: { 
    type: String, 
    enum: ['Available', 'Out of Stock', 'Seasonal'], 
    default: 'Available' 
  },
  approvalStatus: {
    type: String,
    enum: ['Pending', 'Approved', 'Rejected'],
    default: 'Approved'
  },
  rejectionReason: { type: String, default: '' },
  reviews: [{
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String },
    verifiedPurchase: { type: Boolean, default: false },
    date: { type: Date, default: Date.now }
  }],
  averageRating: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now }
});

// Compound and text indexes for performance optimization
productSchema.index({ name: 'text', description: 'text', brand: 'text' });
productSchema.index({ category: 1, price: 1 });
productSchema.index({ farmer: 1 });
productSchema.index({ createdAt: -1 });

const Product = mongoose.model('Product', productSchema);

export default Product;
