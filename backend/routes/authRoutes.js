import express from 'express';
import { body } from 'express-validator';
import {
  login,
  register,
  registerDeliveryPartner,
  verifyOTP,
  resendOTP,
  forgotPassword,
  resetPassword,
  logout,
  getProfile,
  updateProfile,
  getSavedAddresses,
  addSavedAddress,
  updateSavedAddress,
  deleteSavedAddress,
  getWishlist,
  addToWishlist,
  removeFromWishlist
} from '../controllers/authController.js';
import { authenticateUser, authorizeBuyer, optionalAuth } from '../middleware/auth.js';
import { imageUpload, handleUploadMiddleware } from '../middleware/upload.js';
import { validateRequest } from '../middleware/validate.js';

const router = express.Router();

router.post(
  '/login',
  validateRequest([
    body('email').isString().trim().notEmpty().withMessage('Email is required'),
    body('password').isString().notEmpty().withMessage('Password is required')
  ]),
  login
);

router.post(
  '/register',
  handleUploadMiddleware(imageUpload.single('produceImage')),
  register
);

router.post('/delivery-register', registerDeliveryPartner);

router.post(
  '/verify-otp',
  validateRequest([
    body('email').isString().trim().notEmpty().withMessage('Email is required'),
    body('otp').isString().trim().notEmpty().withMessage('OTP code is required')
  ]),
  verifyOTP
);

router.post(
  '/resend-otp',
  validateRequest([body('email').isString().trim().notEmpty().withMessage('Email is required')]),
  resendOTP
);

router.post(
  '/forgot-password',
  validateRequest([body('email').isString().trim().notEmpty().withMessage('Email is required')]),
  forgotPassword
);

router.post(
  '/reset-password',
  validateRequest([
    body('email').isString().trim().notEmpty().withMessage('Email is required'),
    body('otp').isString().trim().notEmpty().withMessage('OTP code is required'),
    body('newPassword').isString().isLength({ min: 6 }).withMessage('New password must be at least 6 characters')
  ]),
  resetPassword
);

router.post('/logout', optionalAuth, logout);

// Profile endpoints
router.get('/profile', authenticateUser, getProfile);
router.put(
  '/profile',
  authenticateUser,
  handleUploadMiddleware(imageUpload.single('profileImage')),
  updateProfile
);

// Saved Delivery Addresses (strict user ownership)
router.get('/addresses', authenticateUser, getSavedAddresses);
router.post('/addresses', authenticateUser, addSavedAddress);
router.put('/addresses/:addressId', authenticateUser, updateSavedAddress);
router.delete('/addresses/:addressId', authenticateUser, deleteSavedAddress);

// Wishlist endpoints
router.get('/wishlist', authenticateUser, getWishlist);
router.post('/wishlist/:productId', authenticateUser, authorizeBuyer, addToWishlist);
router.delete('/wishlist/:productId', authenticateUser, authorizeBuyer, removeFromWishlist);

export default router;
