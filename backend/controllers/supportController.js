import mongoose from 'mongoose';
import SupportTicket from '../models/SupportTicket.js';
import Order from '../models/Order.js';
import User from '../models/User.js';
import { createNotification } from '../services/notificationService.js';
import { logAdminAction } from './adminController.js';

export const createTicket = async (req, res) => {
  const { subject, category, message, orderId } = req.body;
  try {
    if (!subject || !subject.trim() || !message || !message.trim()) {
      return res.status(400).json({ message: 'Subject and message are required.' });
    }

    let validOrderId = null;
    if (orderId && mongoose.Types.ObjectId.isValid(orderId)) {
      const order = await Order.findById(orderId);
      if (!order) {
        return res.status(404).json({ message: 'Referenced order not found.' });
      }
      const isOwner =
        order.customer?.toString() === req.userId ||
        order.deliveryPerson?.toString() === req.userId ||
        order.items?.some((i) => i.farmer?.toString() === req.userId) ||
        req.userRole === 'admin';
      if (!isOwner) {
        return res.status(403).json({ message: 'You can only reference your own orders.' });
      }
      validOrderId = order._id;
    }

    const ticket = await SupportTicket.create({
      user: req.userId,
      userRole: req.userRole,
      order: validOrderId,
      subject: subject.trim(),
      category: ['Order Issue', 'Delivery Delay', 'Product Quality', 'Payment', 'Account', 'Other'].includes(category)
        ? category
        : 'Other',
      message: message.trim()
    });

    const admins = await User.find({ role: 'admin' }).select('_id');
    await Promise.all(
      admins.map((admin) =>
        createNotification({
          recipientId: admin._id,
          title: 'New Support Ticket',
          message: `${req.userName || 'User'} submitted "${ticket.subject}"`,
          type: 'support',
          relatedId: ticket._id.toString(),
          io: req.io
        })
      )
    );

    res.status(201).json(ticket);
  } catch (error) {
    res.status(500).json({ message: 'Failed to submit support ticket.' });
  }
};

export const getMyTickets = async (req, res) => {
  try {
    const tickets = await SupportTicket.find({ user: req.userId })
      .populate('order', 'totalAmount deliveryStatus createdAt')
      .sort({ createdAt: -1 });
    res.status(200).json(tickets);
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch support tickets.' });
  }
};

export const getAllTickets = async (req, res) => {
  try {
    const { status, search } = req.query;
    const filter = {};
    if (status && status !== 'all') filter.status = status;
    if (search && search.trim()) {
      const safeQ = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 100);
      filter.$or = [
        { subject: { $regex: safeQ, $options: 'i' } },
        { message: { $regex: safeQ, $options: 'i' } }
      ];
    }

    const tickets = await SupportTicket.find(filter)
      .populate('user', 'name email phone role')
      .populate('order', 'totalAmount deliveryStatus')
      .sort({ createdAt: -1 });

    res.status(200).json(tickets);
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch tickets.' });
  }
};

export const replyToTicket = async (req, res) => {
  const { id } = req.params;
  const { status, adminReply } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid ticket ID.' });
  }

  try {
    const ticket = await SupportTicket.findById(id);
    if (!ticket) return res.status(404).json({ message: 'Ticket not found.' });

    if (status && ['Open', 'In Progress', 'Resolved', 'Closed'].includes(status)) {
      ticket.status = status;
    }
    if (adminReply !== undefined && String(adminReply).trim()) {
      ticket.adminReply = String(adminReply).trim();
      ticket.repliedBy = req.userId;
      ticket.repliedAt = new Date();
      if (!status && ticket.status === 'Open') {
        ticket.status = 'In Progress';
      }
    }

    await ticket.save();

    await createNotification({
      recipientId: ticket.user,
      title: `Support Update: ${ticket.subject}`,
      message: ticket.adminReply || `Your ticket status is now ${ticket.status}.`,
      type: 'support',
      relatedId: ticket._id.toString(),
      io: req.io
    });

    await logAdminAction(req, 'REPLY_TICKET', 'Ticket', id, {
      status: ticket.status
    });

    const populated = await SupportTicket.findById(id)
      .populate('user', 'name email phone role')
      .populate('order', 'totalAmount deliveryStatus');

    res.status(200).json(populated);
  } catch (error) {
    res.status(500).json({ message: 'Failed to update support ticket.' });
  }
};
