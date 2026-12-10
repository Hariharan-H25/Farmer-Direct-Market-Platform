import Order from '../models/Order.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import mongoose from 'mongoose';
import crypto from 'crypto';
import { sendOrderConfirmationEmail, sendOrderStatusUpdateEmail } from '../services/emailService.js';
import { createNotification } from '../services/notificationService.js';
import { geocodeAddress } from '../utils/geocoder.js';
import { getJwtSecret } from '../middleware/auth.js';

const EPHEMERAL_SANDBOX_KEY = crypto.randomBytes(32).toString('hex');

const getRazorpaySecrets = () => {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() || '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || '';
  const isConfigured = Boolean(
    keyId &&
    keySecret &&
    !keyId.includes('xxxx') &&
    !keySecret.includes('xxxx') &&
    !keySecret.includes('farmconnect2026')
  );
  // Derive sandbox signing key from server JWT secret in non-live test mode without hardcoding literals
  const sandboxSecret =
    process.env.JWT_SECRET?.trim()
      ? crypto.createHmac('sha256', getJwtSecret()).update('farmconnect_sandbox_pay').digest('hex')
      : EPHEMERAL_SANDBOX_KEY;

  return { keyId, keySecret, isConfigured, sandboxSecret };
};

const VALID_ALL_STATUSES = [
  'Pending',
  'Confirmed',
  'Farmer Preparing',
  'Processing',
  'Packed',
  'Pickup Pending',
  'Picked Up',
  'Shipped',
  'Out for Delivery',
  'Delivered',
  'Cancelled',
  'Returned'
];

const FARMER_ALLOWED_TRANSITIONS = {
  Pending: ['Confirmed', 'Farmer Preparing', 'Cancelled'],
  Confirmed: ['Farmer Preparing', 'Packed', 'Pickup Pending', 'Cancelled'],
  'Farmer Preparing': ['Packed', 'Pickup Pending', 'Cancelled'],
  Processing: ['Packed', 'Pickup Pending', 'Cancelled'],
  Packed: ['Pickup Pending', 'Cancelled']
};

export const createOrder = async (req, res) => {
  const { items, shippingAddress, paymentMethod, idempotencyKey } = req.body;

  if (!items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ message: 'Order must contain at least one product item.' });
  }

  // Prevent duplicate orders when idempotency key is provided
  if (idempotencyKey && typeof idempotencyKey === 'string') {
    const existingDuplicate = await Order.findOne({
      customer: req.userId,
      idempotencyKey: idempotencyKey.trim()
    })
      .populate('customer', 'name email phone')
      .populate('items.product', 'name price image images brand unit')
      .populate('items.farmer', 'name farmName email phone');

    if (existingDuplicate) {
      return res.status(200).json(existingDuplicate);
    }
  }

  // Address Ownership Verification
  const clientAddressId = req.body.addressId || shippingAddress?.addressId || shippingAddress?._id;
  if (clientAddressId && mongoose.Types.ObjectId.isValid(clientAddressId)) {
    const customerUser = await User.findById(req.userId);
    const ownsAddress = customerUser?.savedAddresses?.some(
      (a) => a._id.toString() === clientAddressId.toString()
    );
    if (!ownsAddress) {
      return res.status(403).json({
        message: 'Security violation: Selected address does not belong to your account.'
      });
    }
  }

  if (!shippingAddress || !shippingAddress.city || !shippingAddress.pincode) {
    return res.status(400).json({
      message: 'Valid shipping address with city and 6-digit PIN code is required.'
    });
  }

  const deductedItems = [];
  const formattedItems = [];
  let calculatedTotal = 0;

  try {
    for (const item of items) {
      if (!item.product || !mongoose.Types.ObjectId.isValid(item.product)) {
        throw new Error('Invalid product item in order.');
      }

      const reqQuantity = parseInt(item.quantity, 10);
      if (isNaN(reqQuantity) || reqQuantity < 1) {
        throw new Error('Item quantity must be at least 1.');
      }

      const updatedProduct = await Product.findOneAndUpdate(
        { _id: item.product, quantity: { $gte: reqQuantity } },
        { $inc: { quantity: -reqQuantity } },
        { new: true }
      );

      if (!updatedProduct) {
        const prod = await Product.findById(item.product);
        const name = prod ? prod.name : 'Selected Product';
        const available = prod ? prod.quantity : 0;
        throw new Error(`Insufficient stock for '${name}'. Available: ${available}, Requested: ${reqQuantity}`);
      }

      deductedItems.push({ productId: updatedProduct._id, quantity: reqQuantity });

      if (updatedProduct.quantity === 0) {
        await Product.findByIdAndUpdate(updatedProduct._id, { status: 'Out of Stock' });
      }

      const itemTotal = updatedProduct.price * reqQuantity;
      calculatedTotal += itemTotal;

      formattedItems.push({
        product: updatedProduct._id,
        quantity: reqQuantity,
        price: updatedProduct.price,
        farmer: updatedProduct.farmer
      });

      if (updatedProduct.quantity < 5 && updatedProduct.farmer) {
        await createNotification({
          recipientId: updatedProduct.farmer,
          title: 'Low Stock Alert',
          message: `Only ${updatedProduct.quantity} ${updatedProduct.unit} left for ${updatedProduct.name}.`,
          type: 'stock',
          relatedId: updatedProduct._id.toString(),
          io: req.io,
          role: 'farmer'
        });

        if (req.io) {
          req.io.to(`farmer_${updatedProduct.farmer.toString()}`).emit('low_stock_alert', {
            productId: updatedProduct._id,
            name: updatedProduct.name,
            quantity: updatedProduct.quantity
          });
        }
      }
    }

    // Strictly compute total on server (never trust client-submitted totalAmount or paymentStatus)
    const calculatedDeliveryFee = calculatedTotal >= 500 ? 0 : 50;
    const finalOrderAmount = calculatedTotal + calculatedDeliveryFee;

    let pickupLocation = {
      farmName: 'FarmConnect Agri Hub',
      farmerName: 'FarmConnect Fulfillment',
      phone: '1800-3000-2434',
      address: 'Agri Hub, Erode, Tamil Nadu',
      district: 'Erode',
      state: 'Tamil Nadu',
      lat: 11.341,
      lng: 77.7172
    };

    const primaryFarmerId = formattedItems.find((i) => i.farmer)?.farmer;
    if (primaryFarmerId) {
      const farmerUser = await User.findById(primaryFarmerId).select('name farmName phone address location');
      if (farmerUser) {
        const farmerCoords = await geocodeAddress({
          location: farmerUser.location?.coordinates,
          district: farmerUser.location?.district,
          state: farmerUser.location?.state,
          address: farmerUser.address
        });

        pickupLocation = {
          farmName: farmerUser.farmName || `${farmerUser.name}'s Farm`,
          farmerName: farmerUser.name || 'Farmer',
          phone: farmerUser.phone || 'N/A',
          address:
            farmerUser.address ||
            `${farmerUser.location?.district || 'Erode'}, ${farmerUser.location?.state || 'Tamil Nadu'}`,
          district: farmerUser.location?.district || 'Erode',
          state: farmerUser.location?.state || 'Tamil Nadu',
          lat: farmerCoords.lat,
          lng: farmerCoords.lng
        };
      }
    }

    const customerCoords = await geocodeAddress({
      location: shippingAddress?.location,
      city: shippingAddress?.city,
      district: shippingAddress?.district,
      state: shippingAddress?.state,
      pincode: shippingAddress?.pincode,
      address:
        shippingAddress?.address ||
        `${shippingAddress?.houseFlat || ''} ${shippingAddress?.streetArea || ''}`.trim()
    });

    const formattedShippingAddress = {
      recipientName: shippingAddress?.recipientName || req.userName || 'Customer',
      mobileNumber: shippingAddress?.mobileNumber || shippingAddress?.phone || '9876543210',
      houseFlat: shippingAddress?.houseFlat || '',
      streetArea: shippingAddress?.streetArea || '',
      city: shippingAddress?.city || 'City',
      district: shippingAddress?.district || '',
      state: shippingAddress?.state || 'Tamil Nadu',
      pincode: shippingAddress?.pincode || '638001',
      landmark: shippingAddress?.landmark || '',
      deliveryInstructions: shippingAddress?.deliveryInstructions || '',
      location: {
        lat: customerCoords.lat,
        lng: customerCoords.lng
      },
      address:
        shippingAddress?.address ||
        `${shippingAddress?.houseFlat || ''} ${shippingAddress?.streetArea || ''}`.trim() ||
        'Customer Address',
      phone: shippingAddress?.phone || shippingAddress?.mobileNumber || '9876543210'
    };

    const normalizedMethod = String(paymentMethod || 'COD').trim().toLowerCase();
    const safePaymentMethod =
      normalizedMethod === 'online' ||
      normalizedMethod === 'online payment' ||
      normalizedMethod === 'razorpay'
        ? 'Online'
        : 'COD';

    const newOrder = new Order({
      customer: req.userId,
      items: formattedItems,
      totalAmount: finalOrderAmount,
      deliveryFee: calculatedDeliveryFee,
      shippingAddress: formattedShippingAddress,
      pickupLocation,
      paymentMethod: safePaymentMethod,
      paymentStatus: 'Pending', // Online payments become Completed only after signature verification
      idempotencyKey: idempotencyKey ? String(idempotencyKey).trim() : undefined,
      deliveryStatus: 'Pending',
      statusHistory: [
        {
          status: 'Pending',
          note: 'Order placed by customer.',
          updatedAt: new Date(),
          updatedBy: req.userId
        }
      ],
      createdAt: new Date()
    });

    await newOrder.save();

    const populatedOrder = await Order.findById(newOrder._id)
      .populate('customer', 'name email phone')
      .populate('deliveryPerson', 'name phone')
      .populate('items.product', 'name price image images brand unit')
      .populate('items.farmer', 'name farmName email phone');

    // Notify unique farmers about incoming order
    const farmerIds = [
      ...new Set(formattedItems.map((i) => i.farmer?.toString()).filter(Boolean))
    ];
    await Promise.all(
      farmerIds.map((fId) =>
        createNotification({
          recipientId: fId,
          title: 'New Order Received!',
          message: `Order #${newOrder._id.toString().slice(-6).toUpperCase()} placed by ${populatedOrder.customer?.name || 'Customer'}.`,
          type: 'order',
          relatedId: newOrder._id.toString(),
          io: req.io,
          role: 'farmer'
        })
      )
    );

    if (req.io) {
      req.io.to(`user_${req.userId}`).emit('order_placed', populatedOrder);
      farmerIds.forEach((fId) => req.io.to(`farmer_${fId}`).emit('order_placed', populatedOrder));
      req.io.emit('admin_stats_updated');
    }

    if (populatedOrder.customer?.email) {
      sendOrderConfirmationEmail(populatedOrder, populatedOrder.customer.email).catch(console.error);
    }

    res.status(201).json(populatedOrder);
  } catch (error) {
    for (const roll of deductedItems) {
      await Product.findByIdAndUpdate(roll.productId, {
        $inc: { quantity: roll.quantity },
        $set: { status: 'Available' }
      });
    }
    res.status(400).json({ message: error.message });
  }
};

export const getBuyerOrders = async (req, res) => {
  try {
    const orders = await Order.find({ customer: req.userId })
      .populate('customer', 'name email phone')
      .populate('deliveryPerson', 'name phone')
      .populate('items.product', 'name price image images brand unit')
      .populate('items.farmer', 'name farmName location phone')
      .sort({ createdAt: -1 });

    res.status(200).json(orders);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getFarmerOrders = async (req, res) => {
  try {
    const orders = await Order.find({ 'items.farmer': req.userId })
      .populate('customer', 'name email phone')
      .populate('deliveryPerson', 'name phone')
      .populate('items.product', 'name price image images unit')
      .sort({ createdAt: -1 });

    res.status(200).json(orders);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const fetchAllOrders = async (req, res) => {
  try {
    const orders = await Order.find()
      .populate('customer', 'name email phone')
      .populate('deliveryPerson', 'name phone')
      .populate('items.product', 'name price image images unit')
      .populate('items.farmer', 'name farmName location')
      .sort({ createdAt: -1 });

    res.status(200).json(orders);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getOrderById = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid Order ID' });
  }

  try {
    const order = await Order.findById(id)
      .populate('customer', 'name email phone address')
      .populate('deliveryPerson', 'name phone')
      .populate('items.product', 'name price image images unit brand')
      .populate('items.farmer', 'name farmName location phone email');

    if (!order) return res.status(404).json({ message: 'Order not found.' });

    const isCustomer =
      order.customer && (order.customer._id?.toString() === req.userId || order.customer.toString() === req.userId);
    const isDelivery =
      order.deliveryPerson &&
      (order.deliveryPerson._id?.toString() === req.userId || order.deliveryPerson.toString() === req.userId);
    const isFarmer =
      order.items && order.items.some((item) => (item.farmer?._id || item.farmer)?.toString() === req.userId);
    const isAdmin = req.userRole === 'admin';

    if (!isCustomer && !isDelivery && !isFarmer && !isAdmin) {
      return res.status(403).json({ message: 'Access denied. You do not have permission to view this order.' });
    }

    res.status(200).json(order);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const updateOrderStatus = async (req, res) => {
  const { id } = req.params;
  const { deliveryStatus, paymentStatus, reason } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid Order ID' });
  }

  if (deliveryStatus && !VALID_ALL_STATUSES.includes(deliveryStatus)) {
    return res.status(400).json({ message: 'Invalid delivery status value.' });
  }

  try {
    const order = await Order.findById(id);
    if (!order) return res.status(404).json({ message: 'Order not found.' });

    const isAdmin = req.userRole === 'admin';
    const isOwningFarmer = order.items.some((item) => item.farmer && item.farmer.toString() === req.userId);

    if (!isAdmin && !isOwningFarmer) {
      return res.status(403).json({
        message: 'Access denied. You can only update orders containing your products.'
      });
    }

    if (deliveryStatus) {
      if (!isAdmin) {
        const allowedNext = FARMER_ALLOWED_TRANSITIONS[order.deliveryStatus] || [];
        if (!allowedNext.includes(deliveryStatus)) {
          return res.status(400).json({
            message: `Invalid status transition from "${order.deliveryStatus}" to "${deliveryStatus}".`
          });
        }
      }

      // Restore stock if order is cancelled
      if (deliveryStatus === 'Cancelled' && order.deliveryStatus !== 'Cancelled') {
        for (const item of order.items) {
          if (item.product) {
            await Product.findByIdAndUpdate(item.product, {
              $inc: { quantity: item.quantity },
              $set: { status: 'Available' }
            });
          }
        }
        order.cancelledBy = req.userId;
        order.cancellationReason = reason || (isAdmin ? 'Cancelled by administrator' : 'Rejected by farmer');
        if (order.paymentMethod === 'Online' && order.paymentStatus === 'Completed') {
          order.paymentStatus = 'Refund Pending';
          order.refundDetails = {
            status: 'Pending',
            amount: order.totalAmount,
            reason: order.cancellationReason
          };
        }
      } else if (
        deliveryStatus === 'Returned' &&
        order.paymentMethod === 'Online' &&
        order.paymentStatus === 'Completed'
      ) {
        order.paymentStatus = 'Refund Pending';
        order.refundDetails = {
          status: 'Pending',
          amount: order.totalAmount,
          reason: reason || 'Order returned'
        };
      }

      order.deliveryStatus = deliveryStatus;
      order.statusHistory.push({
        status: deliveryStatus,
        note: reason || `Order updated to ${deliveryStatus} by ${isAdmin ? 'Admin' : 'Farmer'}.`,
        updatedAt: new Date(),
        updatedBy: req.userId
      });
    }

    if (
      paymentStatus &&
      isAdmin &&
      ['Pending', 'Completed', 'Failed', 'Refund Pending', 'Refunded'].includes(paymentStatus)
    ) {
      order.paymentStatus = paymentStatus;
      if (paymentStatus === 'Refunded') {
        order.refundDetails = {
          ...(order.refundDetails?.toObject?.() || order.refundDetails || {}),
          status: 'Processed',
          amount: order.refundDetails?.amount || order.totalAmount,
          refundedAt: order.refundDetails?.refundedAt || new Date(),
          processedBy: req.userId
        };
      }
    }

    await order.save();

    const updatedOrder = await Order.findById(id)
      .populate('customer', 'name email phone')
      .populate('deliveryPerson', 'name phone')
      .populate('items.product', 'name price image images unit');

    if (deliveryStatus) {
      await createNotification({
        recipientId: order.customer,
        title: `Order #${order._id.toString().slice(-6).toUpperCase()} ${deliveryStatus}`,
        message: `Your order status is now "${deliveryStatus}".`,
        type: 'order',
        relatedId: order._id.toString(),
        io: req.io,
        role: 'buyer'
      });
    }

    if (req.io) {
      req.io.to(`user_${order.customer.toString()}`).emit('order_status_updated', updatedOrder);
      req.io.emit('admin_stats_updated');
    }

    if (updatedOrder.customer?.email && deliveryStatus) {
      sendOrderStatusUpdateEmail(updatedOrder, updatedOrder.customer.email, deliveryStatus).catch(console.error);
    }

    res.status(200).json(updatedOrder);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const cancelOrder = async (req, res) => {
  const { id } = req.params;
  const { reason } = req.body || {};
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid Order ID' });
  }

  try {
    const order = await Order.findById(id);
    if (!order) return res.status(404).json({ message: 'Order not found.' });

    const isCustomer = order.customer.toString() === req.userId;
    const isAdmin = req.userRole === 'admin';
    const isOwningFarmer =
      req.userRole === 'farmer' && order.items.some((i) => i.farmer && i.farmer.toString() === req.userId);

    if (!isCustomer && !isAdmin && !isOwningFarmer) {
      return res.status(403).json({ message: 'Access denied. You can only cancel authorized orders.' });
    }

    const nonCancellable = ['Picked Up', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled', 'Returned'];
    if (nonCancellable.includes(order.deliveryStatus)) {
      return res.status(400).json({
        message: `Order cannot be cancelled at stage: ${order.deliveryStatus}`
      });
    }

    for (const item of order.items) {
      if (item.product) {
        await Product.findByIdAndUpdate(item.product, {
          $inc: { quantity: item.quantity },
          $set: { status: 'Available' }
        });
      }
    }

    order.deliveryStatus = 'Cancelled';
    order.cancelledBy = req.userId;
    order.cancellationReason = reason ? String(reason).trim() : 'Cancelled by request';
    if (order.paymentMethod === 'Online' && order.paymentStatus === 'Completed') {
      order.paymentStatus = 'Refund Pending';
      order.refundDetails = {
        status: 'Pending',
        amount: order.totalAmount,
        reason: order.cancellationReason
      };
    }
    order.statusHistory.push({
      status: 'Cancelled',
      note:
        order.paymentStatus === 'Refund Pending'
          ? `${order.cancellationReason} (Refund Pending for ₹${order.totalAmount})`
          : order.cancellationReason,
      updatedAt: new Date(),
      updatedBy: req.userId
    });
    await order.save();

    const updatedOrder = await Order.findById(id)
      .populate('customer', 'name email')
      .populate('deliveryPerson', 'name phone')
      .populate('items.product', 'name price image');

    if (req.io) {
      req.io.to(`user_${order.customer.toString()}`).emit('order_status_updated', updatedOrder);
      req.io.emit('admin_stats_updated');
    }

    res.status(200).json(updatedOrder);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const requestReturn = async (req, res) => {
  const { id } = req.params;
  const { returnReason } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid Order ID' });
  }

  try {
    const order = await Order.findById(id);
    if (!order) return res.status(404).json({ message: 'Order not found.' });

    if (order.customer.toString() !== req.userId && req.userRole !== 'admin') {
      return res.status(403).json({ message: 'Access denied.' });
    }

    if (order.deliveryStatus !== 'Delivered') {
      return res.status(400).json({
        message: 'Return requests can only be initiated for delivered orders.'
      });
    }

    order.deliveryStatus = 'Returned';
    order.returnReason = returnReason ? String(returnReason).trim() : 'Return requested by buyer';
    if (order.paymentMethod === 'Online' && order.paymentStatus === 'Completed') {
      order.paymentStatus = 'Refund Pending';
      order.refundDetails = {
        status: 'Pending',
        amount: order.totalAmount,
        reason: order.returnReason
      };
    }
    order.statusHistory.push({
      status: 'Returned',
      note:
        order.paymentStatus === 'Refund Pending'
          ? `${order.returnReason} (Refund Pending for ₹${order.totalAmount})`
          : order.returnReason,
      updatedAt: new Date(),
      updatedBy: req.userId
    });

    await order.save();
    const updatedOrder = await Order.findById(id)
      .populate('customer', 'name email phone')
      .populate('items.product', 'name price image');

    if (req.io) {
      req.io.to(`user_${order.customer.toString()}`).emit('order_status_updated', updatedOrder);
      req.io.emit('admin_stats_updated');
    }

    res.status(200).json(updatedOrder);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ─── Payment Gateway: Razorpay Live/Test + Signed Sandbox & UPI QR ──
export const createRazorpayOrder = async (req, res) => {
  const { amount, currency = 'INR', receipt, order_id } = req.body;

  let serverAmount = Number(amount);
  let targetOrder = null;
  if (order_id && mongoose.Types.ObjectId.isValid(order_id)) {
    const existingOrder = await Order.findById(order_id);
    if (!existingOrder) {
      return res.status(404).json({ message: 'Order not found.' });
    }
    if (existingOrder.customer.toString() !== req.userId && req.userRole !== 'admin') {
      return res.status(403).json({ message: 'Access denied.' });
    }
    if (existingOrder.paymentStatus === 'Completed') {
      return res.status(409).json({ message: 'Payment has already been completed for this order.' });
    }
    if (existingOrder.deliveryStatus === 'Cancelled') {
      return res.status(400).json({ message: 'Cannot pay for a cancelled order.' });
    }
    targetOrder = existingOrder;
    serverAmount = existingOrder.totalAmount;
  }

  if (!serverAmount || isNaN(serverAmount) || serverAmount <= 0) {
    return res.status(400).json({ message: 'Invalid order amount.' });
  }

  const { keyId, keySecret, isConfigured, sandboxSecret } = getRazorpaySecrets();
  const merchantUpi = process.env.MERCHANT_UPI_ID?.trim() || '';
  const upiUri = merchantUpi
    ? `upi://pay?pa=${encodeURIComponent(merchantUpi)}&pn=FarmConnect&am=${serverAmount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(
        `Order ${targetOrder?._id?.toString().slice(-6).toUpperCase() || 'Payment'}`
      )}`
    : '';

  if (isConfigured) {
    try {
      const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const response = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          amount: Math.round(serverAmount * 100),
          currency,
          receipt: receipt || `rcpt_${Date.now()}`
        })
      });

      if (!response.ok) {
        const errPayload = await response.text();
        return res.status(502).json({
          message: 'Failed to create Razorpay payment order.',
          error: process.env.NODE_ENV !== 'production' ? errPayload : undefined
        });
      }

      const orderData = await response.json();
      if (targetOrder) {
        targetOrder.razorpayOrderId = orderData.id;
        await targetOrder.save();
      }
      return res.status(200).json({
        id: orderData.id,
        amount: orderData.amount,
        currency: orderData.currency,
        key: keyId,
        mode: keyId.startsWith('rzp_test_') ? 'razorpay_test' : 'live',
        upiUri: upiUri || undefined
      });
    } catch (err) {
      return res.status(502).json({
        message: 'Razorpay payment service unavailable. Please try again.',
        error: process.env.NODE_ENV !== 'production' ? err.message : undefined
      });
    }
  }

  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_SANDBOX_PAYMENTS !== 'true') {
    return res.status(503).json({
      message: 'Online payment gateway is not configured on the server. Please configure RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.'
    });
  }

  // Test sandbox order with server-signed verification token (prevents client spoofing)
  const sandboxOrderId = `order_sbx_${crypto.randomBytes(8).toString('hex')}`;
  const sandboxPaymentId = `pay_sbx_${crypto.randomBytes(8).toString('hex')}`;
  const sandboxSignature = crypto
    .createHmac('sha256', sandboxSecret)
    .update(`${sandboxOrderId}|${sandboxPaymentId}`)
    .digest('hex');

  if (targetOrder) {
    targetOrder.razorpayOrderId = sandboxOrderId;
    await targetOrder.save();
  }

  res.status(200).json({
    id: sandboxOrderId,
    amount: Math.round(serverAmount * 100),
    currency,
    key: keyId || 'rzp_test_sandbox',
    mode: 'test_sandbox',
    sandboxPaymentId,
    sandboxSignature,
    upiUri: upiUri || undefined,
    receipt: receipt || `rcpt_${Date.now()}`
  });
};

export const verifyRazorpayPayment = async (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, order_id } = req.body;
  const { keySecret, isConfigured, sandboxSecret } = getRazorpaySecrets();

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({
      success: false,
      message: 'Missing Razorpay payment identifiers or signature.'
    });
  }

  const signingSecret = isConfigured && !String(razorpay_order_id).startsWith('order_sbx_') ? keySecret : sandboxSecret;
  const generatedSignature = crypto
    .createHmac('sha256', signingSecret)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest('hex');

  const sigBufA = Buffer.from(generatedSignature, 'utf8');
  const sigBufB = Buffer.from(String(razorpay_signature), 'utf8');
  if (sigBufA.length !== sigBufB.length || !crypto.timingSafeEqual(sigBufA, sigBufB)) {
    return res.status(400).json({
      success: false,
      message: 'Payment signature verification failed.'
    });
  }

  // Prevent replay of the same payment ID across different orders
  const duplicatePaymentOrder = await Order.findOne({
    razorpayPaymentId: razorpay_payment_id,
    ...(order_id && mongoose.Types.ObjectId.isValid(order_id) ? { _id: { $ne: order_id } } : {})
  }).select('_id');
  if (duplicatePaymentOrder) {
    return res.status(409).json({
      success: false,
      message: 'This payment reference has already been applied to another order.'
    });
  }

  if (order_id && mongoose.Types.ObjectId.isValid(order_id)) {
    const order = await Order.findById(order_id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }
    if (order.customer.toString() !== req.userId && req.userRole !== 'admin') {
      return res.status(403).json({ success: false, message: 'Access denied for this order.' });
    }
    if (order.deliveryStatus === 'Cancelled') {
      return res.status(400).json({ success: false, message: 'Cannot confirm payment for a cancelled order.' });
    }
    if (order.paymentStatus === 'Completed') {
      return res.status(409).json({
        success: false,
        message: 'Payment has already been verified for this order.'
      });
    }

    order.paymentMethod = 'Online';
    order.paymentStatus = 'Completed';
    order.razorpayOrderId = razorpay_order_id;
    order.razorpayPaymentId = razorpay_payment_id;
    order.razorpaySignature = razorpay_signature;
    order.statusHistory.push({
      status: order.deliveryStatus,
      note: `Online payment verified (${razorpay_payment_id}).`,
      updatedAt: new Date(),
      updatedBy: req.userId
    });
    await order.save();

    if (req.io) {
      req.io.to(`user_${order.customer.toString()}`).emit('order_status_updated', order);
      req.io.emit('admin_stats_updated');
    }
  }

  res.status(200).json({
    success: true,
    message: 'Payment verified successfully',
    paymentId: razorpay_payment_id,
    orderId: razorpay_order_id
  });
};

export const markPaymentFailed = async (req, res) => {
  const { id } = req.params;
  const { reason } = req.body || {};

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid Order ID.' });
  }

  try {
    const order = await Order.findById(id);
    if (!order) return res.status(404).json({ message: 'Order not found.' });

    if (order.customer.toString() !== req.userId && req.userRole !== 'admin') {
      return res.status(403).json({ message: 'Access denied.' });
    }
    if (order.paymentStatus === 'Completed') {
      return res.status(409).json({ message: 'Payment is already completed for this order.' });
    }

    order.paymentStatus = 'Failed';
    order.statusHistory.push({
      status: order.deliveryStatus,
      note: reason ? `Payment failed: ${String(reason).trim()}` : 'Online payment failed or was cancelled by customer.',
      updatedAt: new Date(),
      updatedBy: req.userId
    });
    await order.save();

    res.status(200).json(order);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const processOrderRefund = async (req, res) => {
  const { id } = req.params;
  const { reason, amount } = req.body || {};

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid Order ID.' });
  }

  try {
    const order = await Order.findById(id);
    if (!order) return res.status(404).json({ message: 'Order not found.' });

    if (req.userRole !== 'admin') {
      return res.status(403).json({ message: 'Only administrators can process order refunds.' });
    }
    if (order.paymentStatus === 'Refunded') {
      return res.status(409).json({ message: 'Refund has already been processed for this order.' });
    }
    if (!['Completed', 'Refund Pending'].includes(order.paymentStatus)) {
      return res.status(400).json({
        message: `Cannot refund an order whose payment status is "${order.paymentStatus}".`
      });
    }

    const refundAmount = amount !== undefined && !isNaN(Number(amount)) && Number(amount) > 0
      ? Math.min(order.totalAmount, Number(amount))
      : order.totalAmount;
    const refundReason = reason ? String(reason).trim() : order.cancellationReason || order.returnReason || 'Refund processed by administrator';

    let refundId = `rfnd_sbx_${crypto.randomBytes(8).toString('hex')}`;
    const { keyId, keySecret, isConfigured } = getRazorpaySecrets();

    if (isConfigured && order.razorpayPaymentId && !String(order.razorpayPaymentId).startsWith('pay_sbx_')) {
      const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const rzpResp = await fetch(
        `https://api.razorpay.com/v1/payments/${encodeURIComponent(order.razorpayPaymentId)}/refund`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authHeader}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            amount: Math.round(refundAmount * 100),
            notes: { orderId: order._id.toString(), reason: refundReason }
          })
        }
      );
      if (!rzpResp.ok) {
        const errData = await rzpResp.json().catch(() => ({}));
        return res.status(502).json({
          message: errData?.error?.description || 'Razorpay refund API rejected the refund request.'
        });
      }
      const rzpData = await rzpResp.json();
      refundId = rzpData.id || refundId;
    }

    order.paymentStatus = 'Refunded';
    order.refundDetails = {
      status: 'Processed',
      amount: refundAmount,
      refundId,
      reason: refundReason,
      refundedAt: new Date(),
      processedBy: req.userId
    };
    order.statusHistory.push({
      status: order.deliveryStatus,
      note: `Refund processed for ₹${refundAmount} (Ref: ${refundId}).`,
      updatedAt: new Date(),
      updatedBy: req.userId
    });
    await order.save();

    await createNotification({
      recipientId: order.customer,
      title: `Refund Processed (#${order._id.toString().slice(-8).toUpperCase()})`,
      message: `A refund of ₹${refundAmount} has been processed (Ref: ${refundId}).`,
      type: 'order',
      relatedId: order._id.toString(),
      io: req.io,
      role: 'buyer'
    });

    if (req.io) {
      req.io.emit('admin_stats_updated');
    }

    res.status(200).json(order);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ─── Export / Reporting: Sales CSV & Printable Invoices ───────────
export const exportOrdersCSV = async (req, res) => {
  try {
    const query = {};
    if (req.userRole === 'farmer') {
      query['items.farmer'] = req.userId;
    } else if (req.userRole !== 'admin') {
      return res.status(403).json({
        message: 'Access denied. Only Admins and Farmers can export sales reports.'
      });
    }

    const orders = await Order.find(query)
      .populate('customer', 'name email phone')
      .populate('items.product', 'name price unit')
      .sort({ createdAt: -1 });

    const header = [
      'Order ID',
      'Date',
      'Customer Name',
      'Customer Email',
      'Customer Phone',
      'Items Purchased',
      'Amount (INR)',
      'Payment Method',
      'Payment Status',
      'Delivery Status',
      'Shipping Address'
    ];

    const rows = orders.map((order) => {
      const relevantItems =
        req.userRole === 'farmer'
          ? order.items.filter((i) => i.farmer && i.farmer.toString() === req.userId)
          : order.items;
      const amount =
        req.userRole === 'farmer'
          ? relevantItems.reduce((sum, i) => sum + i.price * i.quantity, 0)
          : order.totalAmount;

      return [
        order._id.toString(),
        new Date(order.createdAt).toLocaleDateString('en-IN'),
        `"${(order.customer?.name || 'Customer').replace(/"/g, '""')}"`,
        order.customer?.email || 'N/A',
        order.customer?.phone || order.shippingAddress?.phone || 'N/A',
        `"${relevantItems.map((i) => `${i.product?.name || 'Produce'} (x${i.quantity})`).join('; ').replace(/"/g, '""')}"`,
        amount,
        order.paymentMethod,
        order.paymentStatus,
        order.deliveryStatus,
        `"${(order.shippingAddress?.address ? `${order.shippingAddress.address}, ${order.shippingAddress.city || ''}` : 'Local').replace(/"/g, '""')}"`
      ];
    });

    const csvContent = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="FarmConnect_Sales_Report_${Date.now()}.csv"`);
    res.status(200).send(csvContent);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getOrderInvoice = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid Order ID.' });
  }

  try {
    const order = await Order.findById(id)
      .populate('customer', 'name email phone')
      .populate('items.product', 'name price unit category')
      .populate('items.farmer', 'name farmName phone location');

    if (!order) return res.status(404).json({ message: 'Order not found.' });

    const isCustomer =
      order.customer && (order.customer._id?.toString() === req.userId || order.customer.toString() === req.userId);
    const isFarmer =
      order.items && order.items.some((item) => (item.farmer?._id || item.farmer)?.toString() === req.userId);
    const isAdmin = req.userRole === 'admin';

    if (!isCustomer && !isFarmer && !isAdmin) {
      return res.status(403).json({ message: 'Access denied. You are not authorized to view this invoice.' });
    }

    const subtotal = order.items.reduce((s, i) => s + i.price * i.quantity, 0);
    const deliveryFee = order.deliveryFee ?? (subtotal >= 500 ? 0 : 50);

    const invoiceData = {
      invoiceNumber: `INV-${order._id.toString().slice(-8).toUpperCase()}`,
      invoiceDate: order.createdAt,
      platform: {
        name: 'FarmConnect Direct Market',
        address: 'Tamil Nadu, India',
        gstin: '33AAAAA0000A1Z5 (Farmer Direct Trade)',
        email: 'support@farmconnect.com',
        phone: '1800-3000-2434'
      },
      customer: {
        name: order.customer?.name || 'Customer',
        email: order.customer?.email || '',
        phone: order.customer?.phone || order.shippingAddress?.phone || '',
        shippingAddress: order.shippingAddress
      },
      items: order.items.map((item) => ({
        name: item.product?.name || 'Product',
        category: item.product?.category || 'Produce',
        unit: item.product?.unit || 'kg',
        quantity: item.quantity,
        price: item.price,
        unitPrice: item.price,
        total: item.price * item.quantity,
        farmerName: item.farmer?.name || item.farmer?.farmName || 'Direct Farmer'
      })),
      summary: {
        subtotal,
        deliveryFee,
        totalAmount: order.totalAmount,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        deliveryStatus: order.deliveryStatus,
        paymentId: order.razorpayPaymentId || 'N/A'
      }
    };

    res.status(200).json(invoiceData);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
