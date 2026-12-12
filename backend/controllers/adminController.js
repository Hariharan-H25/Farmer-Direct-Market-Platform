import User from '../models/User.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import AuditLog from '../models/AuditLog.js';
import SupportTicket from '../models/SupportTicket.js';
import Category from '../models/Category.js';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import logger from '../utils/logger.js';
import { createNotification } from '../services/notificationService.js';

export const logAdminAction = async (req, action, targetType, targetId, details = {}) => {
  try {
    const actorUser = req.userId ? await User.findById(req.userId).select('name role') : null;
    await AuditLog.create({
      actor: req.userId || null,
      actorName: actorUser?.name || 'Administrator',
      actorRole: actorUser?.role || req.userRole || 'admin',
      action,
      targetType,
      targetId: targetId ? targetId.toString() : null,
      details,
      ipAddress: req.ip || req.headers['x-forwarded-for'] || ''
    });
  } catch (err) {
    logger.warn('Failed to record audit log: ' + err.message);
  }
};

export const getAllUsers = async (req, res) => {
  try {
    const { role, search, status } = req.query;
    const filter = {};

    if (role && role !== 'all') {
      filter.role = role === 'customer' ? { $in: ['buyer', 'customer'] } : role;
    }
    if (status && status !== 'all') {
      filter.accountStatus = status;
    }
    if (search && search.trim()) {
      const q = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 100);
      filter.$or = [
        { name: { $regex: q, $options: 'i' } },
        { email: { $regex: q, $options: 'i' } },
        { phone: { $regex: q, $options: 'i' } }
      ];
    }

    const users = await User.find(filter).select('-password -tokenVersion').sort({ createdAt: -1 });
    res.status(200).json(users);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const updateUserByAdmin = async (req, res) => {
  const { id } = req.params;
  const { name, phone, address, farmName, district, state, vehicleType, vehicleNumber, serviceZone, accountStatus } =
    req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid user ID.' });
  }

  try {
    const user = await User.findById(id);
    if (!user) return res.status(404).json({ message: 'User not found.' });

    if (name && name.trim()) user.name = name.trim();
    if (phone && phone.trim()) user.phone = phone.toString().replace(/\D/g, '').slice(-10) || user.phone;
    if (address !== undefined) user.address = String(address).trim();
    if (user.role === 'farmer' && farmName !== undefined) user.farmName = String(farmName).trim();

    if (district !== undefined || state !== undefined) {
      user.location = {
        ...user.location,
        district: district !== undefined ? String(district).trim() : user.location?.district,
        state: state !== undefined ? String(state).trim() : user.location?.state
      };
    }

    if (user.role === 'delivery') {
      user.deliveryDetails = {
        vehicleType: vehicleType ?? user.deliveryDetails?.vehicleType ?? 'Two-Wheeler',
        vehicleNumber: vehicleNumber ?? user.deliveryDetails?.vehicleNumber ?? '',
        serviceZone: serviceZone ?? user.deliveryDetails?.serviceZone ?? '',
        isAvailable: user.deliveryDetails?.isAvailable ?? true
      };
    }

    if (accountStatus && ['Active', 'Suspended'].includes(accountStatus)) {
      if (user._id.toString() === req.userId && accountStatus === 'Suspended') {
        return res.status(400).json({ message: 'Administrators cannot suspend their own account.' });
      }
      user.accountStatus = accountStatus;
      user.isAuthorized = accountStatus === 'Active';
      if (accountStatus === 'Suspended') {
        user.tokenVersion = (user.tokenVersion || 0) + 1;
      }
    }

    await user.save();

    await logAdminAction(req, 'UPDATE_USER', 'User', id, {
      name: user.name,
      role: user.role,
      accountStatus: user.accountStatus
    });

    const userObj = user.toObject();
    delete userObj.password;
    delete userObj.tokenVersion;
    res.status(200).json(userObj);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const verifyFarmer = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid user ID.' });
  }

  try {
    const user = await User.findById(id);
    if (!user) return res.status(404).json({ message: 'User not found.' });
    if (user.role !== 'farmer') {
      return res.status(400).json({ message: 'Only farmer accounts can receive farm verification.' });
    }

    user.isVerified = !user.isVerified;
    const updatedUser = await user.save();

    await logAdminAction(req, user.isVerified ? 'VERIFY_FARMER' : 'UNVERIFY_FARMER', 'Farmer', id, {
      farmerName: user.name,
      verified: user.isVerified
    });

    await createNotification({
      recipientId: id,
      title: user.isVerified ? 'Farm Verified!' : 'Verification Revoked',
      message: user.isVerified
        ? 'Your farm profile has been verified by FarmConnect administration.'
        : 'Your farm verification badge was revoked by administration.',
      type: 'system',
      relatedId: id,
      io: req.io,
      role: 'farmer'
    });

    if (req.io) {
      req.io.emit('admin_stats_updated');
    }

    const userObject = updatedUser.toObject();
    delete userObject.password;
    delete userObject.tokenVersion;
    res.status(200).json(userObject);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const toggleUserStatus = async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid user ID.' });
  }

  try {
    const user = await User.findById(id);
    if (!user) return res.status(404).json({ message: 'User not found.' });

    if (user.role === 'admin' && user._id.toString() === req.userId) {
      return res.status(400).json({ message: 'Administrators cannot suspend their own account.' });
    }

    user.accountStatus = status === 'Suspended' ? 'Suspended' : 'Active';
    user.isAuthorized = user.accountStatus === 'Active';
    if (user.accountStatus === 'Suspended') {
      user.tokenVersion = (user.tokenVersion || 0) + 1;
    }
    const updated = await user.save();

    await logAdminAction(req, user.accountStatus === 'Suspended' ? 'SUSPEND_USER' : 'ACTIVATE_USER', 'User', id, {
      userName: user.name,
      status: user.accountStatus
    });

    const sanitized = updated.toObject();
    delete sanitized.password;
    delete sanitized.tokenVersion;
    res.status(200).json({ message: `Account status updated to ${user.accountStatus}`, user: sanitized });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Delivery Personnel Management
export const getDeliveryPersonnel = async (req, res) => {
  try {
    const deliveryAgents = await User.find({ role: 'delivery' })
      .select('-password -tokenVersion')
      .sort({ createdAt: -1 });

    const agentsWithStats = await Promise.all(
      deliveryAgents.map(async (agent) => {
        const activeDeliveries = await Order.countDocuments({
          deliveryPerson: agent._id,
          deliveryStatus: { $in: ['Pickup Pending', 'Picked Up', 'Out for Delivery'] }
        });
        const completedDeliveries = await Order.countDocuments({
          deliveryPerson: agent._id,
          deliveryStatus: 'Delivered'
        });
        const agentObj = agent.toObject();
        agentObj.activeDeliveries = activeDeliveries;
        agentObj.completedDeliveries = completedDeliveries;
        return agentObj;
      })
    );

    const priorityWeight = (status) => (status === 'Pending' ? 0 : status === 'Active' ? 1 : 2);
    agentsWithStats.sort((a, b) => priorityWeight(a.accountStatus) - priorityWeight(b.accountStatus));

    res.status(200).json(agentsWithStats);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const reviewDeliveryApplication = async (req, res) => {
  const { id } = req.params;
  const { action, reason } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid delivery partner ID.' });
  }

  const cleanAction = String(action || '').trim().toLowerCase();
  if (!['approve', 'reject'].includes(cleanAction)) {
    return res.status(400).json({ message: 'Review action must be "approve" or "reject".' });
  }

  try {
    const agent = await User.findById(id);
    if (!agent) return res.status(404).json({ message: 'Delivery applicant not found.' });
    if (agent.role !== 'delivery') {
      return res.status(400).json({ message: 'Selected account is not a delivery partner.' });
    }

    const currentDetails =
      typeof agent.deliveryDetails?.toObject === 'function'
        ? agent.deliveryDetails.toObject()
        : { ...(agent.deliveryDetails || {}) };

    if (cleanAction === 'approve') {
      if (!agent.isVerified) {
        return res.status(400).json({ message: 'Delivery applicant has not verified their email address yet.' });
      }
      agent.accountStatus = 'Active';
      agent.isAuthorized = true;
      agent.deliveryDetails = {
        ...currentDetails,
        rejectionReason: ''
      };
    } else {
      agent.accountStatus = 'Suspended';
      agent.isAuthorized = false;
      agent.tokenVersion = (agent.tokenVersion || 0) + 1;
      agent.deliveryDetails = {
        ...currentDetails,
        rejectionReason: reason ? String(reason).trim().slice(0, 300) : 'Application declined by administrator.'
      };
    }

    await agent.save();

    await logAdminAction(
      req,
      cleanAction === 'approve' ? 'APPROVE_DELIVERY_PARTNER' : 'REJECT_DELIVERY_PARTNER',
      'Delivery',
      id,
      {
        name: agent.name,
        email: agent.email,
        accountStatus: agent.accountStatus,
        reason: agent.deliveryDetails?.rejectionReason || ''
      }
    );

    const sanitized = agent.toObject();
    delete sanitized.password;
    delete sanitized.tokenVersion;
    res.status(200).json({
      message:
        cleanAction === 'approve'
          ? `${agent.name} has been approved and activated as a delivery partner.`
          : `${agent.name}'s delivery partner application has been declined.`,
      user: sanitized
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const createDeliveryPersonnel = async (req, res) => {
  const { name, email, phone, password, city, state, vehicleType, vehicleNumber, serviceZone } = req.body;

  try {
    if (!name || !email || !password || !phone) {
      return res.status(400).json({ message: 'Name, email, phone, and password are required.' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters long.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(400).json({ message: 'An account already exists with this email.' });
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const newDeliveryPerson = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      phone: phone.toString().replace(/\D/g, '').slice(-10) || phone.trim(),
      password: hashedPassword,
      role: 'delivery',
      isVerified: true,
      isAuthorized: true,
      accountStatus: 'Active',
      location: { district: city || '', state: state || 'Tamil Nadu' },
      deliveryDetails: {
        vehicleType: vehicleType || 'Two-Wheeler',
        vehicleNumber: vehicleNumber || '',
        serviceZone: serviceZone || city || '',
        isAvailable: true
      }
    });

    await logAdminAction(req, 'CREATE_DELIVERY_PERSONNEL', 'Delivery', newDeliveryPerson._id, {
      name: newDeliveryPerson.name,
      email: newDeliveryPerson.email
    });

    const userObj = newDeliveryPerson.toObject();
    delete userObj.password;
    delete userObj.tokenVersion;
    res.status(201).json({ message: 'Delivery personnel created successfully.', user: userObj });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const assignDeliveryOrder = async (req, res) => {
  const { orderId, deliveryPersonId } = req.body;

  if (!mongoose.Types.ObjectId.isValid(orderId) || !mongoose.Types.ObjectId.isValid(deliveryPersonId)) {
    return res.status(400).json({ message: 'Valid Order ID and Delivery Partner ID are required.' });
  }

  try {
    const order = await Order.findById(orderId);
    if (!order) return res.status(404).json({ message: 'Order not found.' });

    if (['Delivered', 'Cancelled', 'Returned'].includes(order.deliveryStatus)) {
      return res.status(400).json({
        message: `Cannot assign delivery partner to an order with status "${order.deliveryStatus}".`
      });
    }

    const deliveryAgent = await User.findOne({
      _id: deliveryPersonId,
      role: 'delivery',
      accountStatus: 'Active',
      isAuthorized: true
    });
    if (!deliveryAgent) return res.status(404).json({ message: 'Active delivery partner not found.' });

    order.deliveryPerson = deliveryAgent._id;
    if (['Pending', 'Confirmed', 'Farmer Preparing', 'Processing', 'Packed'].includes(order.deliveryStatus)) {
      order.deliveryStatus = 'Pickup Pending';
    }

    order.statusHistory.push({
      status: order.deliveryStatus,
      note: `Admin assigned order to delivery partner ${deliveryAgent.name}.`,
      updatedAt: new Date(),
      updatedBy: req.userId
    });

    await order.save();

    await logAdminAction(req, 'ASSIGN_DELIVERY', 'Order', orderId, {
      deliveryAgentName: deliveryAgent.name,
      deliveryAgentId: deliveryPersonId
    });

    await createNotification({
      recipientId: deliveryAgent._id,
      title: 'New Delivery Assigned',
      message: `Order #${orderId.slice(-6).toUpperCase()} has been assigned to you for pickup.`,
      type: 'delivery',
      relatedId: orderId,
      io: req.io,
      role: 'delivery'
    });

    await createNotification({
      recipientId: order.customer,
      title: 'Delivery Partner Assigned',
      message: `${deliveryAgent.name} has been assigned to deliver order #${orderId.slice(-6).toUpperCase()}.`,
      type: 'delivery',
      relatedId: orderId,
      io: req.io,
      role: 'buyer'
    });

    const populated = await Order.findById(orderId)
      .populate('customer', 'name phone')
      .populate('deliveryPerson', 'name phone')
      .populate('items.product', 'name price image');

    if (req.io) {
      req.io.to(`delivery_${deliveryPersonId}`).emit('new_delivery_assigned', populated);
      req.io.to(`user_${order.customer}`).emit('order_status_updated', populated);
    }

    res.status(200).json({ message: 'Delivery assigned successfully.', order: populated });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Product Approval & Moderation
export const updateProductApproval = async (req, res) => {
  const { id } = req.params;
  const { approvalStatus, rejectionReason } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid Product ID.' });
  }
  if (!['Pending', 'Approved', 'Rejected'].includes(approvalStatus)) {
    return res.status(400).json({ message: 'Invalid approval status.' });
  }

  try {
    const product = await Product.findByIdAndUpdate(
      id,
      {
        $set: {
          approvalStatus,
          rejectionReason: approvalStatus === 'Rejected' ? String(rejectionReason || '').trim() : ''
        }
      },
      { new: true }
    ).populate('farmer', 'name farmName');

    if (!product) return res.status(404).json({ message: 'Product not found.' });

    await logAdminAction(req, 'PRODUCT_APPROVAL', 'Product', id, {
      productName: product.name,
      approvalStatus
    });

    if (product.farmer?._id) {
      await createNotification({
        recipientId: product.farmer._id,
        title: `Product ${approvalStatus}: ${product.name}`,
        message:
          approvalStatus === 'Approved'
            ? `Your listing "${product.name}" is approved and live in the marketplace.`
            : `Your listing "${product.name}" was marked ${approvalStatus}. ${rejectionReason || ''}`,
        type: 'system',
        relatedId: id,
        io: req.io,
        role: 'farmer'
      });
    }

    res.status(200).json(product);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Reviews Moderation
export const getAllReviews = async (req, res) => {
  try {
    const products = await Product.find({ 'reviews.0': { $exists: true } })
      .select('name category image reviews farmer')
      .populate('farmer', 'name farmName')
      .populate('reviews.user', 'name email');

    const reviews = [];
    products.forEach((p) => {
      p.reviews.forEach((rev) => {
        reviews.push({
          _id: rev._id,
          productId: p._id,
          productName: p.name,
          category: p.category,
          farmerName: p.farmer?.name || 'Admin Catalog',
          rating: rev.rating,
          comment: rev.comment,
          verifiedPurchase: rev.verifiedPurchase,
          date: rev.date,
          customer: rev.user
        });
      });
    });

    reviews.sort((a, b) => new Date(b.date) - new Date(a.date));
    res.status(200).json(reviews);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const deleteReviewByAdmin = async (req, res) => {
  const { productId, reviewId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(productId) || !mongoose.Types.ObjectId.isValid(reviewId)) {
    return res.status(404).json({ message: 'Invalid product or review ID.' });
  }

  try {
    const product = await Product.findById(productId);
    if (!product) return res.status(404).json({ message: 'Product not found.' });

    const beforeLen = product.reviews.length;
    product.reviews = product.reviews.filter((r) => r._id.toString() !== reviewId);
    if (product.reviews.length === beforeLen) {
      return res.status(404).json({ message: 'Review not found.' });
    }

    if (product.reviews.length === 0) {
      product.averageRating = 0;
    } else {
      const sum = product.reviews.reduce((acc, item) => acc + item.rating, 0);
      product.averageRating = Math.round((sum / product.reviews.length) * 10) / 10;
    }

    await product.save();

    await logAdminAction(req, 'DELETE_REVIEW', 'Review', reviewId, {
      productId,
      productName: product.name
    });

    res.status(200).json({ message: 'Review removed successfully.' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getAuditLogs = async (req, res) => {
  try {
    const logs = await AuditLog.find().sort({ createdAt: -1 }).limit(100);
    res.status(200).json(logs);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getAdminStats = async (req, res) => {
  try {
    const [
      totalUsers,
      totalFarmers,
      totalBuyers,
      totalDeliveryPersonnel,
      totalProducts,
      totalOrders,
      pendingOrders,
      deliveredOrders,
      cancelledOrders,
      openTickets,
      totalCategories
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ role: 'farmer' }),
      User.countDocuments({ role: { $in: ['buyer', 'customer'] } }),
      User.countDocuments({ role: 'delivery' }),
      Product.countDocuments(),
      Order.countDocuments(),
      Order.countDocuments({
        deliveryStatus: {
          $in: [
            'Pending',
            'Confirmed',
            'Farmer Preparing',
            'Processing',
            'Packed',
            'Pickup Pending',
            'Picked Up',
            'Shipped',
            'Out for Delivery'
          ]
        }
      }),
      Order.countDocuments({ deliveryStatus: 'Delivered' }),
      Order.countDocuments({ deliveryStatus: 'Cancelled' }),
      SupportTicket.countDocuments({ status: { $in: ['Open', 'In Progress'] } }),
      Category.countDocuments()
    ]);

    const revenueResult = await Order.aggregate([
      { $match: { deliveryStatus: { $nin: ['Cancelled', 'Returned'] } } },
      { $group: { _id: null, total: { $sum: '$totalAmount' } } }
    ]);
    const totalRevenue = revenueResult.length > 0 ? revenueResult[0].total : 0;

    const collectedResult = await Order.aggregate([
      { $match: { deliveryStatus: { $nin: ['Cancelled', 'Returned'] }, paymentStatus: 'Completed' } },
      { $group: { _id: null, total: { $sum: '$totalAmount' } } }
    ]);
    const collectedRevenue = collectedResult.length > 0 ? collectedResult[0].total : 0;

    const monthlySales = await Order.aggregate([
      { $match: { deliveryStatus: { $nin: ['Cancelled', 'Returned'] } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
          totalSales: { $sum: '$totalAmount' },
          orderCount: { $sum: 1 }
        }
      },
      { $sort: { _id: 1 } },
      { $limit: 12 }
    ]);

    const topProducts = await Order.aggregate([
      { $match: { deliveryStatus: { $ne: 'Cancelled' } } },
      { $unwind: '$items' },
      {
        $group: {
          _id: '$items.product',
          totalQuantity: { $sum: '$items.quantity' },
          totalRevenue: { $sum: { $multiply: ['$items.quantity', '$items.price'] } }
        }
      },
      { $sort: { totalQuantity: -1 } },
      { $limit: 5 },
      {
        $lookup: {
          from: 'products',
          localField: '_id',
          foreignField: '_id',
          as: 'productDetails'
        }
      },
      { $unwind: '$productDetails' }
    ]);

    const categoryBreakdown = await Product.aggregate([
      {
        $group: {
          _id: '$category',
          productCount: { $sum: 1 },
          totalStock: { $sum: '$quantity' }
        }
      },
      { $sort: { productCount: -1 } }
    ]);

    const reviewAgg = await Product.aggregate([
      { $unwind: '$reviews' },
      { $count: 'totalReviews' }
    ]);
    const totalReviews = reviewAgg[0]?.totalReviews || 0;

    res.status(200).json({
      totalUsers,
      totalFarmers,
      totalCustomers: totalBuyers,
      totalBuyers,
      totalDeliveryPersonnel,
      totalProducts,
      totalOrders,
      pendingOrders,
      deliveredOrders,
      cancelledOrders,
      openTickets,
      totalCategories,
      totalReviews,
      totalRevenue,
      collectedRevenue,
      monthlySales: monthlySales.map((m) => ({ month: m._id, sales: m.totalSales, count: m.orderCount })),
      topProducts: topProducts.map((p) => ({
        id: p._id,
        name: p.productDetails.name,
        category: p.productDetails.category,
        totalQuantity: p.totalQuantity,
        totalRevenue: p.totalRevenue
      })),
      categoryBreakdown: categoryBreakdown.map((c) => ({
        category: c._id,
        productCount: c.productCount,
        totalStock: c.totalStock
      }))
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getFarmerStats = async (req, res) => {
  try {
    const farmerProducts = await Product.find({ farmer: req.userId });
    const productCount = farmerProducts.length;
    const lowStockProducts = farmerProducts.filter((p) => p.quantity < 5);

    const farmerOrders = await Order.find({ 'items.farmer': req.userId }).populate(
      'items.product',
      'name price category'
    );

    let totalRevenue = 0;
    let pendingOrdersCount = 0;
    const productSalesMap = {};

    farmerOrders.forEach((order) => {
      if (
        [
          'Pending',
          'Confirmed',
          'Farmer Preparing',
          'Processing',
          'Packed',
          'Pickup Pending',
          'Picked Up',
          'Shipped',
          'Out for Delivery'
        ].includes(order.deliveryStatus)
      ) {
        pendingOrdersCount++;
      }

      if (
        order.deliveryStatus !== 'Cancelled' &&
        order.deliveryStatus !== 'Returned' &&
        order.paymentStatus !== 'Failed'
      ) {
        order.items.forEach((item) => {
          if (item.farmer && item.farmer.toString() === req.userId) {
            const itemRevenue = (item.price || 0) * (item.quantity || 0);
            totalRevenue += itemRevenue;

            const prodId = item.product?._id?.toString() || item.product?.toString();
            if (prodId) {
              if (!productSalesMap[prodId]) {
                productSalesMap[prodId] = {
                  name: item.product?.name || 'Product',
                  quantitySold: 0,
                  revenue: 0
                };
              }
              productSalesMap[prodId].quantitySold += item.quantity;
              productSalesMap[prodId].revenue += itemRevenue;
            }
          }
        });
      }
    });

    const totalReviews = farmerProducts.reduce((sum, p) => sum + (p.reviews?.length || 0), 0);

    res.status(200).json({
      productCount,
      totalOrdersCount: farmerOrders.length,
      pendingOrdersCount,
      totalRevenue,
      totalReviews,
      lowStockCount: lowStockProducts.length,
      lowStockProducts: lowStockProducts.map((p) => ({ id: p._id, name: p.name, quantity: p.quantity })),
      productPerformance: Object.values(productSalesMap)
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const deleteUser = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid user ID.' });
  }

  try {
    const user = await User.findById(id);
    if (!user) return res.status(404).json({ message: 'User not found.' });

    if (user._id.toString() === req.userId) {
      return res.status(400).json({ message: 'Administrators cannot delete their own account.' });
    }

    await User.findByIdAndDelete(id);

    await logAdminAction(req, 'DELETE_USER', 'User', id, {
      deletedUserName: user.name,
      deletedUserEmail: user.email,
      role: user.role
    });

    if (req.io) {
      req.io.emit('user_deleted', { id });
      req.io.emit('admin_stats_updated');
    }

    res.status(200).json({ message: 'User deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
