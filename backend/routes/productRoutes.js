import express from 'express';
import {
  getProducts,
  getProductById,
  createProduct,
  updateProduct,
  updateStock,
  deleteProduct,
  addReview,
  getFarmerProductReviews
} from '../controllers/productController.js';
import { authenticateUser, authorizeFarmer, authorizeBuyer, optionalAuth } from '../middleware/auth.js';
import { imageUpload, handleUploadMiddleware } from '../middleware/upload.js';

const router = express.Router();

router.get('/', optionalAuth, getProducts);
router.get('/farmer/reviews', authenticateUser, authorizeFarmer, getFarmerProductReviews);
router.get('/:id', optionalAuth, getProductById);

// Farmer / Admin product management routes
router.post(
  '/',
  authenticateUser,
  authorizeFarmer,
  handleUploadMiddleware(imageUpload.array('images', 5)),
  createProduct
);
router.put(
  '/:id',
  authenticateUser,
  authorizeFarmer,
  handleUploadMiddleware(imageUpload.array('images', 5)),
  updateProduct
);
router.patch('/:id/stock', authenticateUser, authorizeFarmer, updateStock);
router.delete('/:id', authenticateUser, authorizeFarmer, deleteProduct);

// Buyer product rating and review route
router.post('/:id/review', authenticateUser, authorizeBuyer, addReview);

export default router;
