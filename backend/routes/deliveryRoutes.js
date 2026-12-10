import express from 'express';
import {
  getDeliveryOrders,
  acceptDeliveryOrder,
  rejectDeliveryOrder,
  updateDeliveryStatus,
  uploadDeliveryProof,
  updateLiveLocation,
  getOrderTracking
} from '../controllers/deliveryController.js';
import { authenticateUser, authorizeDelivery } from '../middleware/auth.js';
import { imageUpload, handleUploadMiddleware } from '../middleware/upload.js';

const router = express.Router();

// Order tracking endpoint (customer, assigned delivery partner, item farmer, or admin)
router.get('/track/:id', authenticateUser, getOrderTracking);

// Delivery partner dashboard and assignment routes
router.get('/orders', authenticateUser, authorizeDelivery, getDeliveryOrders);
router.patch('/orders/:id/accept', authenticateUser, authorizeDelivery, acceptDeliveryOrder);
router.patch('/orders/:id/reject', authenticateUser, authorizeDelivery, rejectDeliveryOrder);
router.patch(
  '/orders/:id/status',
  authenticateUser,
  authorizeDelivery,
  handleUploadMiddleware(imageUpload.single('proofImage')),
  updateDeliveryStatus
);
router.post(
  '/orders/:id/proof',
  authenticateUser,
  authorizeDelivery,
  handleUploadMiddleware(imageUpload.single('proofImage')),
  uploadDeliveryProof
);
router.post('/orders/:id/location', authenticateUser, authorizeDelivery, updateLiveLocation);

export default router;
