import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import User from '../models/User.js';
import logger from '../utils/logger.js';

const DEV_EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
let warnedMissingSecret = false;

export const getJwtSecret = () => {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim()) {
    return process.env.JWT_SECRET.trim();
  }
  if (process.env.NODE_ENV === 'test') {
    return 'farmconnect_jest_test_secret_only';
  }
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL) {
    throw new Error('CRITICAL SECURITY ERROR: JWT_SECRET environment variable is not configured.');
  }
  if (!warnedMissingSecret) {
    warnedMissingSecret = true;
    logger.warn('JWT_SECRET is not set in environment; using ephemeral per-process secret for local development.');
  }
  return DEV_EPHEMERAL_SECRET;
};

export const signAuthToken = (user) => {
  return jwt.sign(
    {
      email: user.email,
      id: user._id.toString(),
      role: user.role,
      isAuthorized: user.isAuthorized !== false,
      tokenVersion: user.tokenVersion || 0
    },
    getJwtSecret(),
    { expiresIn: '24h' }
  );
};

export const authenticateUser = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      logger.warn(`Auth failed: No token provided from IP ${req.ip} for path ${req.originalUrl}`);
      return res.status(401).json({ message: 'Authentication failed. No token provided.' });
    }

    const token = authHeader.split(' ')[1];
    if (!token || token === 'null' || token === 'undefined') {
      logger.warn(`Auth failed: Token missing from IP ${req.ip} for path ${req.originalUrl}`);
      return res.status(401).json({ message: 'Authentication failed. Token missing.' });
    }

    // Always cryptographically verify every token regardless of length
    const decodedData = jwt.verify(token, getJwtSecret());
    if (!decodedData || !decodedData.id) {
      return res.status(401).json({ message: 'Authentication failed. Invalid token payload.' });
    }

    const user = await User.findById(decodedData.id).select(
      '_id email role isVerified isAuthorized accountStatus tokenVersion name'
    );
    if (!user) {
      logger.warn(`Auth failed: User ${decodedData.id} no longer exists`);
      return res.status(401).json({ message: 'Authentication failed. Account no longer exists.' });
    }

    if ((decodedData.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)) {
      logger.warn(`Auth failed: Revoked token used for user ${user._id}`);
      return res.status(401).json({ message: 'Session expired or logged out. Please sign in again.' });
    }

    if (user.isAuthorized === false || user.accountStatus === 'Suspended') {
      logger.warn(`Auth blocked: Suspended or unauthorized account ${user._id}`);
      return res.status(403).json({ message: 'Account is suspended or unauthorized. Please contact support.' });
    }

    if (user.isVerified === false && process.env.NODE_ENV !== 'test') {
      return res.status(403).json({
        message: 'Account not verified. Please verify your email OTP first.',
        unverified: true,
        email: user.email
      });
    }

    req.userId = user._id.toString();
    req.userEmail = user.email;
    req.userRole = user.role;
    req.userName = user.name;
    req.authUser = user;

    next();
  } catch (error) {
    logger.warn(`Auth failed: Invalid/Expired token from IP ${req.ip} - ${error.message}`);
    res.status(401).json({ message: 'Authentication failed. Invalid or expired token.' });
  }
};

export const optionalAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      if (token && token !== 'null' && token !== 'undefined') {
        const decoded = jwt.verify(token, getJwtSecret());
        if (decoded?.id) {
          req.userId = decoded.id;
        }
      }
    }
  } catch (_) {
    // Ignore invalid/expired token for optional auth endpoints such as logout
  }
  next();
};

export const authorizeAdmin = (req, res, next) => {
  if (req.userRole !== 'admin') {
    logger.warn(`RBAC Forbidden: User ${req.userId} (Role: ${req.userRole}) attempted Admin path ${req.originalUrl}`);
    return res.status(403).json({ message: 'Access denied. Admin permissions required.' });
  }
  next();
};

export const authorizeFarmer = (req, res, next) => {
  if (req.userRole !== 'farmer' && req.userRole !== 'admin') {
    logger.warn(`RBAC Forbidden: User ${req.userId} (Role: ${req.userRole}) attempted Farmer path ${req.originalUrl}`);
    return res.status(403).json({ message: 'Access denied. Farmer permissions required.' });
  }
  next();
};

export const authorizeBuyer = (req, res, next) => {
  if (req.userRole !== 'buyer' && req.userRole !== 'customer' && req.userRole !== 'admin') {
    logger.warn(`RBAC Forbidden: User ${req.userId} (Role: ${req.userRole}) attempted Buyer path ${req.originalUrl}`);
    return res.status(403).json({ message: 'Access denied. Buyer permissions required.' });
  }
  next();
};

export const authorizeDelivery = (req, res, next) => {
  if (req.userRole !== 'delivery' && req.userRole !== 'admin') {
    logger.warn(`RBAC Forbidden: User ${req.userId} (Role: ${req.userRole}) attempted Delivery path ${req.originalUrl}`);
    return res.status(403).json({ message: 'Access denied. Delivery partner permissions required.' });
  }
  next();
};

// Aliases for backwards compatibility
export const auth = authenticateUser;
export const adminAuth = (req, res, next) => {
  authenticateUser(req, res, () => {
    authorizeAdmin(req, res, next);
  });
};

export default authenticateUser;
