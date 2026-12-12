import express from 'express';
import {
  getAllUsers,
  updateUserByAdmin,
  verifyFarmer,
  toggleUserStatus,
  getDeliveryPersonnel,
  createDeliveryPersonnel,
  reviewDeliveryApplication,
  assignDeliveryOrder,
  updateProductApproval,
  getAllReviews,
  deleteReviewByAdmin,
  getAuditLogs,
  getAdminStats,
  getFarmerStats,
  deleteUser
} from '../controllers/adminController.js';
import { createCategory, updateCategory, deleteCategory } from '../controllers/categoryController.js';
import { getAllTickets, replyToTicket } from '../controllers/supportController.js';
import { updateOrderStatus } from '../controllers/orderController.js';
import { authenticateUser, authorizeAdmin, authorizeFarmer } from '../middleware/auth.js';

const router = express.Router();

// Farmer analytics route
router.get('/farmer-stats', authenticateUser, authorizeFarmer, getFarmerStats);

// Admin-only user & farmer management
router.get('/users', authenticateUser, authorizeAdmin, getAllUsers);
router.put('/users/:id', authenticateUser, authorizeAdmin, updateUserByAdmin);
router.patch('/users/:id/status', authenticateUser, authorizeAdmin, toggleUserStatus);
router.patch('/verify/:id', authenticateUser, authorizeAdmin, verifyFarmer);
router.delete('/users/:id', authenticateUser, authorizeAdmin, deleteUser);

// Stats & Audit Logs
router.get('/stats', authenticateUser, authorizeAdmin, getAdminStats);
router.get('/audit-logs', authenticateUser, authorizeAdmin, getAuditLogs);

// Delivery Fleet & Order Management
router.get('/delivery-personnel', authenticateUser, authorizeAdmin, getDeliveryPersonnel);
router.post('/delivery-personnel', authenticateUser, authorizeAdmin, createDeliveryPersonnel);
router.patch('/delivery-personnel/:id/review', authenticateUser, authorizeAdmin, reviewDeliveryApplication);
router.post('/assign-delivery', authenticateUser, authorizeAdmin, assignDeliveryOrder);
router.patch('/orders/:id/status', authenticateUser, authorizeAdmin, updateOrderStatus);

// Product Approval & Categories
router.patch('/products/:id/approval', authenticateUser, authorizeAdmin, updateProductApproval);
router.post('/categories', authenticateUser, authorizeAdmin, createCategory);
router.put('/categories/:id', authenticateUser, authorizeAdmin, updateCategory);
router.delete('/categories/:id', authenticateUser, authorizeAdmin, deleteCategory);

// Reviews & Support Moderation
router.get('/reviews', authenticateUser, authorizeAdmin, getAllReviews);
router.delete('/reviews/:productId/:reviewId', authenticateUser, authorizeAdmin, deleteReviewByAdmin);
router.get('/tickets', authenticateUser, authorizeAdmin, getAllTickets);
router.patch('/tickets/:id', authenticateUser, authorizeAdmin, replyToTicket);

export default router;
