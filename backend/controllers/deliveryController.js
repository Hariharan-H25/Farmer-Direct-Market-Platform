import mongoose from 'mongoose';
import Order from '../models/Order.js';
import User from '../models/User.js';
import logger from '../utils/logger.js';
import { saveUploadedImage } from '../middleware/upload.js';
import { createNotification } from '../services/notificationService.js';

const fetchOsrmRoadSummary = async (startLat, startLng, endLat, endLng) => {
  if (
    process.env.NODE_ENV === 'test' ||
    [startLat, startLng, endLat, endLng].some((v) => typeof v !== 'number' || !Number.isFinite(v))
  ) {
    return null;
  }

  const endpoints = [
    `https://router.project-osrm.org/route/v1/driving/${startLng},${startLat};${endLng},${endLat}?overview=false`,
    `https://routing.openstreetmap.de/routed-car/route/v1/driving/${startLng},${startLat};${endLng},${endLat}?overview=false`
  ];

  for (const url of endpoints) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) continue;
      const data = await res.json();
      if (data?.code === 'Ok' && Array.isArray(data.routes) && data.routes.length > 0) {
        const route = data.routes[0];
        if (typeof route.distance === 'number' && typeof route.duration === 'number') {
          return {
            distanceKm: Math.round((route.distance / 1000) * 10) / 10,
            durationMins: Math.max(1, Math.round(route.duration / 60))
          };
        }
      }
    } catch {
      clearTimeout(timer);
    }
  }
  return null;
};

const DELIVERY_TRANSITIONS = {
  'Pickup Pending': ['Picked Up'],
  'Picked Up': ['Out for Delivery'],
  'Out for Delivery': ['Delivered']
};

// 1. Get assigned deliveries & anonymized pickup queue (protects customer PII on unassigned orders)
export const getDeliveryOrders = async (req, res) => {
  try {
    const assignedOrders = await Order.find({
      deliveryPerson: req.userId
    })
      .sort({ createdAt: -1 })
      .populate('customer', 'name phone email')
      .populate('items.product', 'name price image unit')
      .populate('items.farmer', 'name farmName phone location address');

    const availableRaw = await Order.find({
      deliveryPerson: null,
      deliveryStatus: 'Pickup Pending'
    })
      .sort({ createdAt: -1 })
      .select('totalAmount deliveryFee deliveryStatus pickupLocation shippingAddress.city shippingAddress.district shippingAddress.pincode createdAt items')
      .populate('items.farmer', 'farmName location');

    // Return masked pickup summary without exposing customer PII before assignment
    const availablePickupOrders = availableRaw.map((ord) => ({
      _id: ord._id,
      deliveryStatus: ord.deliveryStatus,
      totalAmount: ord.totalAmount,
      deliveryFee: ord.deliveryFee,
      createdAt: ord.createdAt,
      itemCount: ord.items?.length || 0,
      pickupSummary: {
        farmName: ord.pickupLocation?.farmName || ord.items?.[0]?.farmer?.farmName || 'Local Farm',
        district: ord.pickupLocation?.district || ord.items?.[0]?.farmer?.location?.district || 'Tamil Nadu'
      },
      dropoffSummary: {
        city: ord.shippingAddress?.city || 'City',
        district: ord.shippingAddress?.district || '',
        pincode: ord.shippingAddress?.pincode || ''
      }
    }));

    res.status(200).json({
      assigned: assignedOrders,
      available: availablePickupOrders
    });
  } catch (error) {
    logger.error('Failed to get delivery orders: ' + error.message);
    res.status(500).json({ message: 'Failed to retrieve delivery orders.' });
  }
};

// 2. Accept an assigned or ready Pickup Pending order (atomic assignment prevents double-claim race)
export const acceptDeliveryOrder = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid Order ID.' });
  }

  try {
    const order = await Order.findOneAndUpdate(
      {
        _id: id,
        deliveryStatus: 'Pickup Pending',
        $or: [{ deliveryPerson: null }, { deliveryPerson: req.userId }]
      },
      {
        $set: { deliveryPerson: req.userId },
        $push: {
          statusHistory: {
            status: 'Pickup Pending',
            note: 'Delivery partner accepted pickup task.',
            updatedAt: new Date(),
            updatedBy: req.userId
          }
        }
      },
      { new: true }
    );

    if (!order) {
      const existing = await Order.findById(id);
      if (!existing) return res.status(404).json({ message: 'Order not found.' });
      if (existing.deliveryPerson && existing.deliveryPerson.toString() !== req.userId) {
        return res.status(409).json({ message: 'This order is already assigned to another delivery partner.' });
      }
      return res.status(400).json({
        message: `Order cannot be accepted in status "${existing.deliveryStatus}". Order must be ready for pickup.`
      });
    }

    const populatedOrder = await Order.findById(id)
      .populate('customer', 'name phone email')
      .populate('deliveryPerson', 'name phone')
      .populate('items.product', 'name price image unit')
      .populate('items.farmer', 'name farmName phone location address');

    await createNotification({
      recipientId: order.customer,
      title: 'Delivery Partner Confirmed',
      message: `${populatedOrder.deliveryPerson?.name || 'A delivery partner'} is heading to pick up order #${id.slice(-6).toUpperCase()}.`,
      type: 'delivery',
      relatedId: id,
      io: req.io,
      role: 'buyer'
    });

    if (req.io) {
      req.io.to(`user_${order.customer}`).emit('order_status_updated', populatedOrder);
    }

    res.status(200).json({ message: 'Order accepted successfully.', order: populatedOrder });
  } catch (error) {
    logger.error('Accept delivery order error: ' + error.message);
    res.status(500).json({ message: 'Failed to accept order.' });
  }
};

// 3. Reject an assigned delivery task (returns order to unassigned Pickup Pending queue and notifies admins)
export const rejectDeliveryOrder = async (req, res) => {
  const { id } = req.params;
  const { reason } = req.body || {};
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid Order ID.' });
  }

  try {
    const order = await Order.findById(id);
    if (!order) return res.status(404).json({ message: 'Order not found.' });

    if (req.userRole !== 'admin' && (!order.deliveryPerson || order.deliveryPerson.toString() !== req.userId)) {
      return res.status(403).json({ message: 'You can only reject deliveries assigned to you.' });
    }

    if (order.deliveryStatus !== 'Pickup Pending') {
      return res.status(400).json({
        message: `Cannot reject order after pickup (current status: "${order.deliveryStatus}").`
      });
    }

    const rejectReason = reason ? String(reason).trim() : 'Rejected by assigned delivery partner';
    order.deliveryPerson = null;
    order.rejectionReason = rejectReason;
    order.statusHistory.push({
      status: 'Pickup Pending',
      note: `Delivery partner declined assignment: ${rejectReason}`,
      updatedAt: new Date(),
      updatedBy: req.userId
    });
    await order.save();

    const admins = await User.find({ role: 'admin' }).select('_id');
    await Promise.all(
      admins.map((admin) =>
        createNotification({
          recipientId: admin._id,
          title: 'Delivery Assignment Declined',
          message: `Order #${id.slice(-6).toUpperCase()} was declined by ${req.userName || 'delivery partner'}: ${rejectReason}`,
          type: 'delivery',
          relatedId: id,
          io: req.io
        })
      )
    );

    res.status(200).json({ message: 'Assigned delivery rejected and returned to pickup pool.', order });
  } catch (error) {
    logger.error('Reject delivery order error: ' + error.message);
    res.status(500).json({ message: 'Failed to reject assigned delivery.' });
  }
};

// 4. Update delivery status sequentially (Pickup Pending -> Picked Up -> Out for Delivery -> Delivered)
export const updateDeliveryStatus = async (req, res) => {
  const { id } = req.params;
  const { status, note } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid Order ID.' });
  }

  const validTargets = ['Picked Up', 'Out for Delivery', 'Delivered'];
  if (!validTargets.includes(status)) {
    return res.status(400).json({
      message: `Invalid status transition: ${status}. Permitted: ${validTargets.join(', ')}`
    });
  }

  try {
    const order = await Order.findById(id);
    if (!order) return res.status(404).json({ message: 'Order not found.' });

    if (req.userRole !== 'admin' && (!order.deliveryPerson || order.deliveryPerson.toString() !== req.userId)) {
      return res.status(403).json({ message: 'You are not authorized to update this delivery task.' });
    }

    const allowedNext = DELIVERY_TRANSITIONS[order.deliveryStatus] || [];
    if (!allowedNext.includes(status)) {
      return res.status(400).json({
        message: `Invalid status transition from "${order.deliveryStatus}" to "${status}".`
      });
    }

    if (status === 'Delivered') {
      if (req.file) {
        const saved = await saveUploadedImage(req.file, { purpose: 'delivery_proof', uploadedBy: req.userId });
        order.deliveryProof = {
          image: saved.url,
          capturedAt: new Date(),
          uploadedBy: req.userId,
          note: note ? String(note).trim() : 'Delivered with photo proof',
          location: order.liveLocation?.lat ? { lat: order.liveLocation.lat, lng: order.liveLocation.lng } : undefined
        };
      } else if (!order.deliveryProof?.image && req.userRole !== 'admin') {
        return res.status(400).json({
          message: 'Delivery proof photo is required to mark an order as Delivered.'
        });
      }
      if (order.paymentMethod === 'COD') {
        order.paymentStatus = 'Completed';
      }
    }

    order.deliveryStatus = status;
    order.statusHistory.push({
      status,
      note: note || `Order status updated to ${status} by delivery partner.`,
      updatedAt: new Date(),
      updatedBy: req.userId
    });

    await order.save();

    const populatedOrder = await Order.findById(id)
      .populate('customer', 'name phone email')
      .populate('deliveryPerson', 'name phone')
      .populate('items.product', 'name price image unit')
      .populate('items.farmer', 'name farmName phone location address');

    await createNotification({
      recipientId: order.customer,
      title: `Delivery Update: ${status}`,
      message: `Order #${id.slice(-6).toUpperCase()} is now ${status}.`,
      type: 'delivery',
      relatedId: id,
      io: req.io,
      role: 'buyer'
    });

    if (req.io) {
      req.io.to(`user_${order.customer}`).emit('order_status_updated', populatedOrder);
      req.io.emit('admin_stats_updated');
    }

    res.status(200).json({ message: `Status updated to ${status}`, order: populatedOrder });
  } catch (error) {
    logger.error('Update delivery status error: ' + error.message);
    res.status(500).json({ message: error.message || 'Failed to update delivery status.' });
  }
};

// 5. Upload delivery proof photo and mark order Delivered
export const uploadDeliveryProof = async (req, res) => {
  const { id } = req.params;
  const { note, lat, lng } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid Order ID.' });
  }

  try {
    const order = await Order.findById(id);
    if (!order) return res.status(404).json({ message: 'Order not found.' });

    if (req.userRole !== 'admin' && (!order.deliveryPerson || order.deliveryPerson.toString() !== req.userId)) {
      return res.status(403).json({
        message: 'Access denied. Only the assigned delivery partner can upload delivery proof.'
      });
    }

    if (order.deliveryStatus !== 'Out for Delivery' && order.deliveryStatus !== 'Delivered') {
      return res.status(400).json({
        message: `Delivery proof can only be submitted when order is Out for Delivery (current: "${order.deliveryStatus}").`
      });
    }

    if (!req.file) {
      return res.status(400).json({ message: 'Delivery proof image is required.' });
    }

    const saved = await saveUploadedImage(req.file, {
      purpose: 'delivery_proof',
      uploadedBy: req.userId
    });

    const proofLat = lat !== undefined && !isNaN(Number(lat)) ? Number(lat) : order.liveLocation?.lat;
    const proofLng = lng !== undefined && !isNaN(Number(lng)) ? Number(lng) : order.liveLocation?.lng;

    order.deliveryProof = {
      image: saved.url,
      capturedAt: new Date(),
      uploadedBy: req.userId,
      note: note ? String(note).trim() : 'Delivered with camera proof verification',
      location:
        typeof proofLat === 'number' && typeof proofLng === 'number'
          ? { lat: proofLat, lng: proofLng }
          : undefined
    };

    if (order.deliveryStatus !== 'Delivered') {
      order.deliveryStatus = 'Delivered';
      if (order.paymentMethod === 'COD') {
        order.paymentStatus = 'Completed';
      }
      order.statusHistory.push({
        status: 'Delivered',
        note: order.deliveryProof.note,
        updatedAt: new Date(),
        updatedBy: req.userId
      });
    }

    await order.save();

    const populatedOrder = await Order.findById(id)
      .populate('customer', 'name phone email')
      .populate('deliveryPerson', 'name phone')
      .populate('items.product', 'name price image unit')
      .populate('items.farmer', 'name farmName phone location address');

    await createNotification({
      recipientId: order.customer,
      title: 'Order Delivered with Proof',
      message: `Order #${id.slice(-6).toUpperCase()} has been delivered! View delivery proof and rate your produce.`,
      type: 'delivery',
      relatedId: id,
      io: req.io,
      role: 'buyer'
    });

    if (req.io) {
      req.io.to(`user_${order.customer}`).emit('order_status_updated', populatedOrder);
      req.io.emit('admin_stats_updated');
    }

    res.status(200).json({
      message: 'Delivery proof uploaded and order marked as Delivered.',
      order: populatedOrder
    });
  } catch (error) {
    logger.error('Upload delivery proof error: ' + error.message);
    res.status(400).json({ message: error.message || 'Failed to upload delivery proof.' });
  }
};

// 6. Update live GPS location and compute ETA
export const updateLiveLocation = async (req, res) => {
  const { id } = req.params;
  const { lat, lng, speed, heading } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid Order ID.' });
  }

  if (
    typeof lat !== 'number' ||
    typeof lng !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return res.status(400).json({
      message: 'Valid numeric latitude (-90 to 90) and longitude (-180 to 180) are required.'
    });
  }

  try {
    const order = await Order.findById(id);
    if (!order) return res.status(404).json({ message: 'Order not found.' });

    if (req.userRole !== 'admin' && (!order.deliveryPerson || order.deliveryPerson.toString() !== req.userId)) {
      return res.status(403).json({
        message: 'Access denied. Only the assigned delivery partner can update location.'
      });
    }

    const activeDeliveryStatuses = ['Pickup Pending', 'Picked Up', 'Out for Delivery'];
    if (!activeDeliveryStatuses.includes(order.deliveryStatus)) {
      return res.status(400).json({
        message: `Location updates are only allowed for active deliveries. Current status is "${order.deliveryStatus}".`
      });
    }

    let destLat = null;
    let destLng = null;
    if (
      order.deliveryStatus === 'Pickup Pending' &&
      typeof order.pickupLocation?.lat === 'number' &&
      typeof order.pickupLocation?.lng === 'number'
    ) {
      destLat = order.pickupLocation.lat;
      destLng = order.pickupLocation.lng;
    } else if (
      typeof order.shippingAddress?.location?.lat === 'number' &&
      typeof order.shippingAddress?.location?.lng === 'number'
    ) {
      destLat = order.shippingAddress.location.lat;
      destLng = order.shippingAddress.location.lng;
    }

    const osrmRoute =
      destLat !== null && destLng !== null
        ? await fetchOsrmRoadSummary(lat, lng, destLat, destLng)
        : null;
    const estimatedArrivalMinutes = osrmRoute ? osrmRoute.durationMins : null;

    const safeSpeed = typeof speed === 'number' && Number.isFinite(speed) && speed >= 0 && speed <= 200 ? speed : 0;
    const safeHeading =
      typeof heading === 'number' && Number.isFinite(heading) && heading >= 0 && heading <= 360 ? heading : 0;

    order.liveLocation = {
      lat,
      lng,
      speed: safeSpeed,
      heading: safeHeading,
      updatedAt: new Date()
    };
    order.estimatedArrivalMinutes = estimatedArrivalMinutes ?? undefined;

    await order.save();

    const trackingPayload = {
      orderId: order._id,
      deliveryStatus: order.deliveryStatus,
      liveLocation: order.liveLocation,
      estimatedArrivalMinutes: order.estimatedArrivalMinutes ?? null,
      routeDistanceKm: osrmRoute?.distanceKm ?? null,
      etaSource: osrmRoute ? 'osrm' : 'unavailable',
      updatedAt: order.liveLocation.updatedAt.toISOString()
    };

    if (req.io) {
      req.io.to(`user_${order.customer}`).emit('delivery_location_update', trackingPayload);
    }

    res.status(200).json(trackingPayload);
  } catch (error) {
    logger.error('Update live location error: ' + error.message);
    res.status(500).json({ message: 'Failed to record location update.' });
  }
};

// 7. Get tracking details (strict ownership: customer, assigned delivery partner, item farmer, or admin)
export const getOrderTracking = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid Order ID.' });
  }

  try {
    const order = await Order.findById(id)
      .populate('customer', 'name phone')
      .populate('deliveryPerson', 'name phone')
      .populate('items.product', 'name price image unit')
      .populate('items.farmer', 'name farmName phone location address');

    if (!order) return res.status(404).json({ message: 'Order not found.' });

    const isCustomer = order.customer && order.customer._id.toString() === req.userId;
    const isDelivery = order.deliveryPerson && order.deliveryPerson._id.toString() === req.userId;
    const isFarmer = order.items.some((item) => (item.farmer?._id || item.farmer)?.toString() === req.userId);
    const isAdmin = req.userRole === 'admin';

    if (!isCustomer && !isDelivery && !isFarmer && !isAdmin) {
      return res.status(403).json({ message: 'Access denied. You do not have permission to track this order.' });
    }

    res.status(200).json({
      orderId: order._id,
      deliveryStatus: order.deliveryStatus,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      totalAmount: order.totalAmount,
      shippingAddress: order.shippingAddress,
      pickupLocation: order.pickupLocation,
      deliveryPerson: order.deliveryPerson
        ? {
            name: order.deliveryPerson.name,
            phone: order.deliveryPerson.phone
          }
        : null,
      liveLocation: order.liveLocation,
      estimatedArrivalMinutes: order.estimatedArrivalMinutes,
      deliveryProof: order.deliveryProof,
      statusHistory: order.statusHistory,
      items: order.items,
      createdAt: order.createdAt
    });
  } catch (error) {
    logger.error('Get order tracking error: ' + error.message);
    res.status(500).json({ message: 'Failed to fetch order tracking details.' });
  }
};
