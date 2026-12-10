import mongoose from 'mongoose';
import Product from '../models/Product.js';
import Order from '../models/Order.js';
import { saveUploadedImage } from '../middleware/upload.js';
import { createNotification } from '../services/notificationService.js';

const isSafeImageUrl = (val) => {
  if (!val || typeof val !== 'string') return false;
  const trimmed = val.trim();
  return trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('/api/media/');
};

const escapeRegex = (str) => String(str || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 100);

export const getProducts = async (req, res) => {
  const { category, search, minPrice, maxPrice, farmer, location, sortBy, sort, page, limit, includeUnapproved } = req.query;
  try {
    const query = {};

    const isOwnerOrAdmin =
      req.userRole === 'admin' || (farmer && req.userId && farmer.toString() === req.userId.toString());

    if (!(includeUnapproved === 'true' && isOwnerOrAdmin)) {
      query.$or = [{ approvalStatus: 'Approved' }, { approvalStatus: { $exists: false } }];
    }

    if (category && category !== 'All') {
      query.category = category;
    }

    if (search && search.trim()) {
      const safeSearch = escapeRegex(search);
      const searchCond = [
        { name: { $regex: safeSearch, $options: 'i' } },
        { description: { $regex: safeSearch, $options: 'i' } },
        { brand: { $regex: safeSearch, $options: 'i' } },
        { category: { $regex: safeSearch, $options: 'i' } }
      ];
      if (query.$or) {
        query.$and = [{ $or: query.$or }, { $or: searchCond }];
        delete query.$or;
      } else {
        query.$or = searchCond;
      }
    }

    if (farmer && mongoose.Types.ObjectId.isValid(farmer)) {
      query.farmer = farmer;
    }

    if (location && location.trim()) {
      query.location = { $regex: escapeRegex(location), $options: 'i' };
    }

    if (minPrice !== undefined || maxPrice !== undefined) {
      const priceFilter = {};
      if (minPrice !== undefined && minPrice !== '' && !isNaN(Number(minPrice))) {
        priceFilter.$gte = Number(minPrice);
      }
      if (maxPrice !== undefined && maxPrice !== '' && !isNaN(Number(maxPrice))) {
        priceFilter.$lte = Number(maxPrice);
      }
      if (Object.keys(priceFilter).length > 0) {
        query.price = priceFilter;
      }
    }

    const effectiveSort = sortBy || sort;
    let sortOptions = { createdAt: -1 };
    if (effectiveSort === 'price_asc') sortOptions = { price: 1 };
    else if (effectiveSort === 'price_desc') sortOptions = { price: -1 };
    else if (effectiveSort === 'rating') sortOptions = { averageRating: -1 };
    else if (effectiveSort === 'newest') sortOptions = { createdAt: -1 };

    if (page !== undefined) {
      const pageNum = Math.max(1, parseInt(page, 10) || 1);
      const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 12));
      const skip = (pageNum - 1) * limitNum;

      const total = await Product.countDocuments(query);
      const products = await Product.find(query)
        .populate('farmer', 'name farmName location phone isVerified')
        .sort(sortOptions)
        .skip(skip)
        .limit(limitNum);

      return res.status(200).json({
        products,
        page: pageNum,
        pages: Math.ceil(total / limitNum),
        total
      });
    }

    let dbQuery = Product.find(query)
      .populate('farmer', 'name farmName location phone isVerified')
      .sort(sortOptions);

    if (limit !== undefined && !isNaN(parseInt(limit, 10))) {
      dbQuery = dbQuery.limit(Math.min(200, Math.max(1, parseInt(limit, 10))));
    }

    const products = await dbQuery;
    res.status(200).json(products);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getProductById = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'Invalid Product ID' });
  }

  try {
    const product = await Product.findById(id)
      .populate('farmer', 'name farmName location isVerified')
      .populate('reviews.user', 'name profileImage');
    if (!product) return res.status(404).json({ message: 'Product not found' });

    const isOwnerOrAdmin =
      req.userRole === 'admin' ||
      (product.farmer?._id && req.userId && product.farmer._id.toString() === req.userId.toString());

    if (product.approvalStatus && product.approvalStatus !== 'Approved' && !isOwnerOrAdmin) {
      return res.status(404).json({ message: 'Product not found' });
    }

    res.status(200).json(product);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const createProduct = async (req, res) => {
  const { name, description, category, price, originalPrice, discount, unit, quantity, brand, location, status } =
    req.body;

  try {
    if (!name || !String(name).trim()) {
      return res.status(400).json({ message: 'Product name is required.' });
    }
    if (!category || !String(category).trim()) {
      return res.status(400).json({ message: 'Product category is required.' });
    }

    const numPrice = Number(price);
    const numQuantity = Number(quantity);

    if (isNaN(numPrice) || numPrice <= 0) {
      return res.status(400).json({ message: 'Price must be a valid positive number greater than 0.' });
    }
    if (isNaN(numQuantity) || numQuantity < 0) {
      return res.status(400).json({ message: 'Quantity must be a valid non-negative number.' });
    }

    const imageList = [];
    if (req.files && req.files.length > 0) {
      for (const f of req.files) {
        const saved = await saveUploadedImage(f, { purpose: 'product', uploadedBy: req.userId });
        imageList.push(saved.url);
      }
    } else if (req.file) {
      const saved = await saveUploadedImage(req.file, { purpose: 'product', uploadedBy: req.userId });
      imageList.push(saved.url);
    } else if (isSafeImageUrl(req.body.image)) {
      imageList.push(req.body.image.trim());
    }

    const numDiscount = discount !== undefined && discount !== '' ? Math.min(95, Math.max(0, Number(discount))) : 0;
    const numOriginal =
      originalPrice !== undefined && originalPrice !== '' && !isNaN(Number(originalPrice))
        ? Number(originalPrice)
        : undefined;

    const computedStatus =
      numQuantity <= 0
        ? 'Out of Stock'
        : ['Available', 'Out of Stock', 'Seasonal'].includes(status)
          ? status
          : 'Available';

    const newProduct = new Product({
      name: String(name).trim(),
      description: description ? String(description).trim() : '',
      category: String(category).trim(),
      price: numPrice,
      originalPrice: numOriginal,
      discount: isNaN(numDiscount) ? 0 : numDiscount,
      unit: unit ? String(unit).trim() : 'kg',
      quantity: numQuantity,
      brand: brand ? String(brand).trim() : '',
      location: location ? String(location).trim() : '',
      farmer: req.userRole === 'admin' && !req.body.assignToSelf ? null : req.userId,
      image: imageList[0] || '',
      images: imageList,
      status: computedStatus,
      approvalStatus: 'Approved',
      createdAt: new Date()
    });

    // If farmer created it, always bind farmer = req.userId
    if (req.userRole === 'farmer') {
      newProduct.farmer = req.userId;
    } else if (req.userRole === 'admin' && req.body.farmer && mongoose.Types.ObjectId.isValid(req.body.farmer)) {
      newProduct.farmer = req.body.farmer;
    }

    await newProduct.save();
    const populated = await Product.findById(newProduct._id).populate('farmer', 'name farmName location');

    if (req.io) {
      req.io.emit('product_created', populated);
    }

    res.status(201).json(populated);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

export const updateProduct = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(404).json({ message: 'No product with that ID' });
  }

  try {
    const existingProduct = await Product.findById(id);
    if (!existingProduct) {
      return res.status(404).json({ message: 'Product not found' });
    }

    if (existingProduct.farmer && existingProduct.farmer.toString() !== req.userId && req.userRole !== 'admin') {
      return res.status(403).json({ message: 'Access denied. You do not own this product.' });
    }
    if (!existingProduct.farmer && req.userRole !== 'admin') {
      return res.status(403).json({ message: 'Access denied. Only administrators can edit platform catalog products.' });
    }

    // Strict whitelist of updatable product fields (prevents mass assignment of farmer/reviews)
    const updates = {};
    const { name, description, category, price, originalPrice, discount, unit, quantity, brand, location, status } =
      req.body;

    if (name !== undefined && String(name).trim()) updates.name = String(name).trim();
    if (description !== undefined) updates.description = String(description).trim();
    if (category !== undefined && String(category).trim()) updates.category = String(category).trim();
    if (unit !== undefined && String(unit).trim()) updates.unit = String(unit).trim();
    if (brand !== undefined) updates.brand = String(brand).trim();
    if (location !== undefined) updates.location = String(location).trim();

    if (price !== undefined && price !== '') {
      const numPrice = Number(price);
      if (isNaN(numPrice) || numPrice <= 0) {
        return res.status(400).json({ message: 'Price must be a positive number.' });
      }
      updates.price = numPrice;
    }

    if (originalPrice !== undefined && originalPrice !== '') {
      const numOriginal = Number(originalPrice);
      if (!isNaN(numOriginal) && numOriginal >= 0) updates.originalPrice = numOriginal;
    }

    if (discount !== undefined && discount !== '') {
      const numDiscount = Number(discount);
      if (!isNaN(numDiscount)) updates.discount = Math.min(95, Math.max(0, numDiscount));
    }

    if (quantity !== undefined && quantity !== '') {
      const numQty = Number(quantity);
      if (isNaN(numQty) || numQty < 0) {
        return res.status(400).json({ message: 'Quantity must be a non-negative number.' });
      }
      updates.quantity = numQty;
      updates.status =
        numQty <= 0
          ? 'Out of Stock'
          : ['Available', 'Out of Stock', 'Seasonal'].includes(status)
            ? status
            : 'Available';
    } else if (status && ['Available', 'Out of Stock', 'Seasonal'].includes(status)) {
      updates.status = status;
    }

    if (req.files && req.files.length > 0) {
      const newImages = [];
      for (const f of req.files) {
        const saved = await saveUploadedImage(f, { purpose: 'product', uploadedBy: req.userId });
        newImages.push(saved.url);
      }
      updates.images = newImages;
      updates.image = newImages[0];
    } else if (req.file) {
      const saved = await saveUploadedImage(req.file, { purpose: 'product', uploadedBy: req.userId });
      updates.images = [saved.url];
      updates.image = saved.url;
    } else if (isSafeImageUrl(req.body.image)) {
      updates.image = req.body.image.trim();
      updates.images = [req.body.image.trim()];
    }

    const updatedProduct = await Product.findByIdAndUpdate(id, { $set: updates }, { new: true })
      .populate('farmer', 'name farmName location');

    if (req.io) {
      req.io.emit('product_updated', updatedProduct);
    }

    res.status(200).json(updatedProduct);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const updateStock = async (req, res) => {
  const { id } = req.params;
  const { quantity } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) return res.status(404).json({ message: 'No product with that id' });

  try {
    const existingProduct = await Product.findById(id);
    if (!existingProduct) return res.status(404).json({ message: 'Product not found' });

    if (existingProduct.farmer && existingProduct.farmer.toString() !== req.userId && req.userRole !== 'admin') {
      return res.status(403).json({ message: 'Access denied. You do not own this product.' });
    }
    if (!existingProduct.farmer && req.userRole !== 'admin') {
      return res.status(403).json({ message: 'Access denied.' });
    }

    const qty = Number(quantity);
    if (isNaN(qty) || qty < 0) {
      return res.status(400).json({ message: 'Invalid quantity value.' });
    }

    const status = qty > 0 ? 'Available' : 'Out of Stock';

    const updatedProduct = await Product.findByIdAndUpdate(id, { quantity: qty, status }, { new: true })
      .populate('farmer', 'name farmName location');

    if (req.io) {
      req.io.emit('product_stock_updated', updatedProduct);
    }

    res.status(200).json(updatedProduct);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const deleteProduct = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) return res.status(404).json({ message: 'No product with that id' });

  try {
    const existingProduct = await Product.findById(id);
    if (!existingProduct) return res.status(404).json({ message: 'Product not found' });

    if (existingProduct.farmer && existingProduct.farmer.toString() !== req.userId && req.userRole !== 'admin') {
      return res.status(403).json({ message: 'Access denied. You do not own this product.' });
    }
    if (!existingProduct.farmer && req.userRole !== 'admin') {
      return res.status(403).json({ message: 'Access denied.' });
    }

    await Product.findByIdAndDelete(id);

    if (req.io) {
      req.io.emit('product_deleted', { id });
    }

    res.status(200).json({ message: 'Product deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const addReview = async (req, res) => {
  const { id } = req.params;
  const { rating, comment } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) return res.status(404).json({ message: 'Invalid Product ID' });

  const numRating = Number(rating);
  if (isNaN(numRating) || numRating < 1 || numRating > 5) {
    return res.status(400).json({ message: 'Rating must be a number between 1 and 5.' });
  }

  try {
    const product = await Product.findById(id);
    if (!product) return res.status(404).json({ message: 'Product not found' });

    // Require verified delivered purchase for buyers/customers
    const deliveredPurchase = await Order.findOne({
      customer: req.userId,
      deliveryStatus: 'Delivered',
      'items.product': id
    }).select('_id');

    if (!deliveredPurchase && req.userRole !== 'admin') {
      return res.status(403).json({
        message: 'You can submit a rating and review after your order containing this product has been delivered.'
      });
    }

    const cleanComment = comment ? String(comment).trim().slice(0, 1000) : '';
    const alreadyReviewed = product.reviews.find((r) => r.user && r.user.toString() === req.userId);

    if (alreadyReviewed) {
      alreadyReviewed.rating = numRating;
      alreadyReviewed.comment = cleanComment || alreadyReviewed.comment;
      alreadyReviewed.verifiedPurchase = Boolean(deliveredPurchase);
      alreadyReviewed.date = new Date();
    } else {
      product.reviews.push({
        user: req.userId,
        rating: numRating,
        comment: cleanComment,
        verifiedPurchase: Boolean(deliveredPurchase),
        date: new Date()
      });
    }

    const totalRating = product.reviews.reduce((acc, item) => item.rating + acc, 0);
    product.averageRating = Math.round((totalRating / product.reviews.length) * 10) / 10;

    await product.save();

    if (product.farmer) {
      await createNotification({
        recipientId: product.farmer,
        title: `New ${numRating}★ Review on ${product.name}`,
        message: cleanComment || `A customer rated ${product.name} ${numRating}/5 stars.`,
        type: 'system',
        relatedId: product._id.toString(),
        io: req.io,
        role: 'farmer'
      });
    }

    const updated = await Product.findById(id)
      .populate('farmer', 'name farmName location')
      .populate('reviews.user', 'name profileImage');

    if (req.io) {
      req.io.emit('product_review_added', updated);
    }

    res.status(200).json(updated);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getFarmerProductReviews = async (req, res) => {
  try {
    const products = await Product.find({ farmer: req.userId })
      .select('name image category averageRating reviews')
      .populate('reviews.user', 'name email');

    const reviews = [];
    products.forEach((p) => {
      (p.reviews || []).forEach((rev) => {
        reviews.push({
          _id: rev._id,
          productId: p._id,
          productName: p.name,
          productImage: p.image,
          category: p.category,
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
    res.status(500).json({ message: 'Failed to load farmer product reviews.' });
  }
};
