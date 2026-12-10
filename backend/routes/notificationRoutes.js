import express from 'express';
import {
  getMyNotifications,
  markNotificationRead,
  markAllNotificationsRead
} from '../controllers/notificationController.js';
import { authenticateUser } from '../middleware/auth.js';

const router = express.Router();

router.get('/', authenticateUser, getMyNotifications);
router.patch('/read-all', authenticateUser, markAllNotificationsRead);
router.patch('/:id/read', authenticateUser, markNotificationRead);

export default router;
