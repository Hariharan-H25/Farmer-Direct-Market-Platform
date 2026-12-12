import './config/env.js';
import dns from 'node:dns';
try {
  dns.setServers(['8.8.8.8', '8.8.4.4']);
} catch (_) {}

import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import mongoSanitize from 'express-mongo-sanitize';
import compression from 'compression';
import morgan from 'morgan';
import jwt from 'jsonwebtoken';

import logger from './utils/logger.js';
import { setupSwagger } from './swagger.js';
import { getJwtSecret } from './middleware/auth.js';
import User from './models/User.js';
import {
  isEmailConfigured,
  verifyEmailTransport,
  validateEmailEnvironment
} from './services/emailService.js';

import healthRoutes from './routes/healthRoutes.js';
import authRoutes from './routes/authRoutes.js';
import productRoutes from './routes/productRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import orderRoutes from './routes/orderRoutes.js';
import aiRoutes from './routes/aiRoutes.js';
import weatherRoutes from './routes/weatherRoutes.js';
import marketRoutes from './routes/marketRoutes.js';
import farmerRoutes from './routes/farmerRoutes.js';
import deliveryRoutes from './routes/deliveryRoutes.js';
import mediaRoutes from './routes/mediaRoutes.js';
import categoryRoutes from './routes/categoryRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import supportRoutes from './routes/supportRoutes.js';

const app = express();
app.set('trust proxy', 1);

// Security & Performance Middleware
app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(compression());
app.use(mongoSanitize());

// Rate Limiting
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  message: { message: 'Too many requests from this IP, please try again after 15 minutes' },
  standardHeaders: true,
  legacyHeaders: false
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 500 : 30,
  message: { message: 'Too many authentication attempts, please try again after 15 minutes' },
  standardHeaders: true,
  legacyHeaders: false
});

app.use('/api/', apiLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/delivery-register', authLimiter);
app.use('/api/auth/verify-otp', authLimiter);
app.use('/api/auth/resend-otp', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);
app.use('/api/auth/reset-password', authLimiter);

// HTTP Request Logging
const morganFormat = process.env.NODE_ENV === 'production' ? 'combined' : 'dev';
app.use(morgan(morganFormat, { stream: logger.stream }));

// Body Parser
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ limit: '15mb', extended: true }));

// Strict CORS Origin Whitelisting (Exact matches only)
const defaultProdOrigins = ['https://farmer-direct-market-platform.vercel.app'];
const defaultDevOrigins = ['http://localhost:5173', 'http://localhost:3000', 'http://127.0.0.1:5173'];
const DEV_LOCAL_PORT_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1):(3000|4173|517\d)$/;
const envOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',')
      .map((o) => o.trim().replace(/\/$/, ''))
      .filter(Boolean)
  : [];

const allowedOrigins = new Set([
  ...defaultProdOrigins,
  ...(process.env.NODE_ENV !== 'production' ? defaultDevOrigins : []),
  ...envOrigins
]);

const corsOriginValidator = (origin, callback) => {
  if (!origin) return callback(null, true);
  const cleanOrigin = origin.trim().replace(/\/$/, '');
  const isLocalDevPort =
    process.env.NODE_ENV !== 'production' && DEV_LOCAL_PORT_ORIGIN_RE.test(cleanOrigin);
  if (allowedOrigins.has(cleanOrigin) || isLocalDevPort) {
    return callback(null, true);
  }
  logger.warn(`CORS blocked disallowed origin: ${origin}`);
  return callback(new Error('Origin not allowed by CORS'));
};

app.use(
  cors({
    origin: corsOriginValidator,
    credentials: true
  })
);

// Static legacy uploads
app.use('/uploads', express.static('uploads'));

// Socket.IO reference bound before routes so req.io always resolves to live IO locally
let activeIo = null;
const noopIo = { emit: () => {}, to: () => ({ emit: () => {} }) };
app.use((req, res, next) => {
  req.io = activeIo || noopIo;
  next();
});

// Root welcome route
app.get('/', (req, res) => {
  res.json({
    status: 'online',
    name: 'FarmConnect API',
    version: '2.1.0',
    platform: process.env.VERCEL ? 'Vercel Serverless' : 'Local Node.js',
    documentation: '/api-docs',
    health: '/api/health'
  });
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    db:
      mongoose.connection.readyState === 1
        ? 'connected'
        : mongoose.connection.readyState === 2
          ? 'connecting'
          : 'disconnected',
    emailConfigured: isEmailConfigured(),
    version: '2.1.0',
    platform: process.env.VERCEL ? 'Vercel Serverless' : 'Local Node.js'
  });
});

app.use('/health', healthRoutes);

try {
  setupSwagger(app);
} catch (swaggerErr) {
  logger.warn('Swagger initialization skipped: ' + swaggerErr.message);
}

// MongoDB connection caching for serverless cold starts
let cachedConnection = null;

const connectDB = async () => {
  if (cachedConnection && mongoose.connection.readyState === 1) {
    return cachedConnection;
  }
  const MONGO_URI = process.env.MONGO_URI;
  if (!MONGO_URI) {
    logger.error('MONGO_URI is not defined in environment variables');
    throw new Error('MONGO_URI environment variable is not set');
  }

  if (mongoose.connection.readyState === 2) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (mongoose.connection.readyState === 1) return mongoose.connection;
  }

  cachedConnection = await mongoose.connect(MONGO_URI, {
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 45000
  });
  return cachedConnection;
};

app.use('/api', async (req, res, next) => {
  const skipDb =
    req.path === '/health' ||
    req.path.startsWith('/market') ||
    req.path.startsWith('/weather') ||
    (req.path.startsWith('/ai') && req.path !== '/ai/recommendations');

  if (skipDb) return next();

  try {
    await connectDB();
    next();
  } catch (err) {
    logger.error('Database connection failed: ' + err.message);
    res.status(503).json({
      message: 'Database connection failed. Please try again.',
      error: process.env.NODE_ENV !== 'production' ? err.message : undefined
    });
  }
});

// Core & Feature API Routes
app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/weather', weatherRoutes);
app.use('/api/market', marketRoutes);
app.use('/api/farmers', farmerRoutes);
app.use('/api/delivery', deliveryRoutes);

// Global Error Handler
app.use((err, req, res, next) => {
  logger.error(`Server Error [${req.method} ${req.url}]: ${err.message}`, { stack: err.stack });
  const status = err.message === 'Origin not allowed by CORS' ? 403 : err.status || 500;
  res.status(status).json({
    message: err.message || 'Internal server error',
    ...(process.env.NODE_ENV !== 'production' && { stack: err.stack })
  });
});

let server = { close: (cb) => { if (cb) cb(); } };

if (!process.env.VERCEL && !process.env.AWS_LAMBDA_FUNCTION_NAME && process.env.NODE_ENV !== 'test') {
  import('http').then(({ default: http }) => {
    import('socket.io').then(({ Server }) => {
      server = http.createServer(app);
      const io = new Server(server, {
        cors: {
          origin: corsOriginValidator,
          methods: ['GET', 'POST', 'PATCH', 'DELETE', 'PUT'],
          credentials: true
        }
      });

      // Authenticate Socket.IO connections with JWT
      io.use(async (socket, next) => {
        try {
          const token = socket.handshake?.auth?.token;
          if (!token) {
            return next(new Error('Authentication required'));
          }
          const decoded = jwt.verify(token, getJwtSecret());
          const user = await User.findById(decoded.id).select('_id role tokenVersion accountStatus');
          if (!user || user.accountStatus === 'Suspended' || (decoded.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)) {
            return next(new Error('Unauthorized socket connection'));
          }
          socket.userId = user._id.toString();
          socket.userRole = user.role;
          next();
        } catch (err) {
          next(new Error('Invalid socket token'));
        }
      });

      io.on('connection', (socket) => {
        logger.info(`⚡ Socket.IO connected: ${socket.id} (${socket.userRole}:${socket.userId})`);
        socket.join(`user_${socket.userId}`);

        socket.on('join_user_room', (userId) => {
          if (userId && (userId === socket.userId || socket.userRole === 'admin')) {
            socket.join(`user_${userId}`);
          }
        });
        socket.on('join_farmer_room', (farmerId) => {
          if (farmerId && ((farmerId === socket.userId && socket.userRole === 'farmer') || socket.userRole === 'admin')) {
            socket.join(`farmer_${farmerId}`);
          }
        });
        socket.on('join_delivery_room', (deliveryId) => {
          if (deliveryId && ((deliveryId === socket.userId && socket.userRole === 'delivery') || socket.userRole === 'admin')) {
            socket.join(`delivery_${deliveryId}`);
          }
        });
        socket.on('disconnect', () => {
          logger.info(`🔥 Socket.IO disconnected: ${socket.id}`);
        });
      });

      activeIo = io;

      const PORT = process.env.PORT || 5000;
      const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/farmconnect_v2';

      mongoose
        .connect(MONGO_URI)
        .then(() => {
          logger.info('✅ MongoDB Connected (local)');
          server.listen(PORT, () => {
            logger.info(`🚀 FarmConnect Server running on port: ${PORT}`);
            logger.info(`📖 API Docs: http://localhost:${PORT}/api-docs`);

            const envAudit = validateEmailEnvironment();
            if (envAudit.warnings.length > 0) {
              logger.warn(`⚠️ Email env notice: ${envAudit.warnings.join('; ')}`);
            }
            verifyEmailTransport().then((smtpStatus) => {
              if (smtpStatus.ok) {
                logger.info('✉️ SMTP email transport verified cleanly.');
              } else {
                logger.warn(`⚠️ SMTP verification warning (${smtpStatus.error}): ${smtpStatus.message}`);
              }
            }).catch(() => {});
          });
        })
        .catch((error) => {
          logger.error(`❌ DB Connection Error: ${error.message}`);
        });
    });
  });
}

export { app, server };
export default app;
