import Notification from '../models/Notification.js';
import logger from '../utils/logger.js';

export const createNotification = async ({ recipientId, title, message, type = 'system', relatedId = '', io = null, role = null }) => {
  if (!recipientId) return null;
  try {
    const doc = await Notification.create({
      recipient: recipientId,
      title,
      message,
      type,
      relatedId: relatedId ? relatedId.toString() : ''
    });

    if (io) {
      io.to(`user_${recipientId.toString()}`).emit('notification_created', doc);
      if (role === 'farmer') {
        io.to(`farmer_${recipientId.toString()}`).emit('notification_created', doc);
      } else if (role === 'delivery') {
        io.to(`delivery_${recipientId.toString()}`).emit('notification_created', doc);
      }
    }

    return doc;
  } catch (err) {
    logger.warn('Failed to create notification: ' + err.message);
    return null;
  }
};
