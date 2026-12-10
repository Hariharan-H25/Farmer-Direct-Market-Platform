import { jest } from '@jest/globals';
import net from 'net';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import mongoose from 'mongoose';
import { app, server } from '../server.js';
import User from '../models/User.js';
import Product from '../models/Product.js';
import Order from '../models/Order.js';
import OTP from '../models/OTP.js';
import { updateAdminPasswordInDb } from '../setAdminPassword.mjs';
import {
  createTransporter,
  isPlaceholderCredential,
  isValidGmailAppPassword,
  normalizeSmtpPassword,
  resolveSmtpSecure,
  validateEmailEnvironment
} from '../services/emailService.js';

function startLocalSmtpServer() {
  const capturedEmails = [];
  const sockets = new Set();

  const smtpServer = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));

    let inData = false;
    let inAuth = null;
    let buffer = '';
    let dataLines = [];
    let currentRcpt = [];

    socket.write('220 localhost ESMTP TestServer\r\n');

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let idx;
      while ((idx = buffer.indexOf('\r\n')) !== -1) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);

        if (inData) {
          if (line === '.') {
            inData = false;
            capturedEmails.push({
              to: [...currentRcpt],
              raw: dataLines.join('\r\n'),
            });
            dataLines = [];
            socket.write('250 2.0.0 Ok: queued\r\n');
          } else {
            dataLines.push(line.startsWith('..') ? line.slice(1) : line);
          }
          continue;
        }

        if (inAuth === 'USER') {
          inAuth = 'PASS';
          socket.write('334 UGFzc3dvcmQ6\r\n');
          continue;
        }
        if (inAuth === 'PASS') {
          inAuth = null;
          socket.write('235 2.7.0 Authentication successful\r\n');
          continue;
        }

        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO')) {
          socket.write('250-localhost\r\n250-AUTH PLAIN LOGIN\r\n250 OK\r\n');
        } else if (upper.startsWith('HELO')) {
          socket.write('250 localhost\r\n');
        } else if (upper.startsWith('AUTH PLAIN')) {
          const parts = line.split(' ');
          if (parts.length >= 3) {
            socket.write('235 2.7.0 Authentication successful\r\n');
          } else {
            inAuth = 'PASS';
            socket.write('334 \r\n');
          }
        } else if (upper.startsWith('AUTH LOGIN')) {
          inAuth = 'USER';
          socket.write('334 VXNlcm5hbWU6\r\n');
        } else if (upper.startsWith('MAIL FROM:')) {
          currentRcpt = [];
          socket.write('250 2.1.0 Ok\r\n');
        } else if (upper.startsWith('RCPT TO:')) {
          currentRcpt.push(line.slice(8).trim());
          socket.write('250 2.1.5 Ok\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          dataLines = [];
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (upper === 'RSET') {
          currentRcpt = [];
          socket.write('250 2.0.0 Ok\r\n');
        } else if (upper === 'NOOP') {
          socket.write('250 2.0.0 Ok\r\n');
        } else if (upper === 'QUIT') {
          socket.write('221 2.0.0 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 Ok\r\n');
        }
      }
    });
  });

  return new Promise((resolve) => {
    smtpServer.listen(0, '127.0.0.1', () => {
      const addr = smtpServer.address();
      resolve({
        port: addr.port,
        capturedEmails,
        close: () =>
          new Promise((resClose) => {
            for (const s of sockets) s.destroy();
            smtpServer.close(() => resClose());
          }),
      });
    });
  });
}

function extractOtpFromRawEmail(raw) {
  const unfolded = raw.replace(/=\r\n/g, '');
  const match =
    unfolded.match(/letter-spacing:[^>]*>\s*(\d{6})\s*</i) ||
    unfolded.match(/OTP(?:\s+code)?\s*(?:is|:)\s*(\d{6})/i) ||
    unfolded.match(/\b(\d{6})\b/);
  return match ? match[1] : null;
}

describe('Audit Regression Fixes', () => {
  let smtp;
  const savedEnv = {};
  const createdUserEmails = [];
  const createdProductIds = [];
  const createdOrderIds = [];
  const runId = Date.now();

  beforeAll(async () => {
    ['EMAIL_HOST', 'EMAIL_PORT', 'EMAIL_SECURE', 'EMAIL_USER', 'EMAIL_PASS', 'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'JWT_SECRET'].forEach((k) => {
      savedEnv[k] = process.env[k];
    });

    smtp = await startLocalSmtpServer();
    process.env.EMAIL_HOST = '127.0.0.1';
    process.env.EMAIL_PORT = String(smtp.port);
    process.env.EMAIL_SECURE = 'false';
    process.env.EMAIL_USER = 'test@localhost';
    process.env.EMAIL_PASS = 'testpass';
    process.env.JWT_SECRET = 'audit_regression_test_jwt_secret_123456';
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;

    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/farmconnect_test');
    }
  });

  afterAll(async () => {
    try {
      if (createdOrderIds.length > 0) {
        await Order.deleteMany({ _id: { $in: createdOrderIds } });
      }
      if (createdProductIds.length > 0) {
        await Product.deleteMany({ _id: { $in: createdProductIds } });
      }
      if (createdUserEmails.length > 0) {
        await User.deleteMany({ email: { $in: createdUserEmails } });
        await OTP.deleteMany({ email: { $in: createdUserEmails } });
      }
    } finally {
      Object.entries(savedEnv).forEach(([k, v]) => {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      });
      if (smtp) await smtp.close();
      await mongoose.connection.close();
      if (server && server.listening) {
        await new Promise((res) => server.close(res));
      }
    }
  });

  test('Portal role isolation and Pending accountStatus enforcement on login', async () => {
    const custEmail = `audit-cust-${runId}@gmail.com`;
    const farmerEmail = `audit-farmer-${runId}@gmail.com`;
    const deliveryEmail = `audit-delivery-${runId}@gmail.com`;
    const adminEmail = `audit-admin-${runId}@gmail.com`;
    const pendingEmail = `audit-pending-${runId}@gmail.com`;
    createdUserEmails.push(custEmail, farmerEmail, deliveryEmail, adminEmail, pendingEmail);

    const password = 'Password123!';

    const custRes = await request(app).post('/api/auth/register').send({
      firstName: 'Audit',
      lastName: 'Customer',
      email: custEmail,
      password,
      phone: '9876501111',
      role: 'customer',
    });
    expect(custRes.status).toBe(201);

    const farmerRes = await request(app).post('/api/auth/register').send({
      firstName: 'Audit',
      lastName: 'Farmer',
      email: farmerEmail,
      password,
      phone: '9876502222',
      role: 'farmer',
      farmName: 'Audit Farm',
      district: 'Coimbatore',
      state: 'Tamil Nadu',
    });
    expect(farmerRes.status).toBe(201);

    // Promote/create delivery, admin, and pending farmer accounts
    const delReg = await request(app).post('/api/auth/register').send({
      firstName: 'Audit',
      lastName: 'Delivery',
      email: deliveryEmail,
      password,
      phone: '9876503333',
      role: 'customer',
    });
    expect(delReg.status).toBe(201);
    await User.updateOne({ email: deliveryEmail }, { role: 'delivery' });

    const admReg = await request(app).post('/api/auth/register').send({
      firstName: 'Audit',
      lastName: 'Admin',
      email: adminEmail,
      password,
      phone: '9876504444',
      role: 'customer',
    });
    expect(admReg.status).toBe(201);
    await User.updateOne({ email: adminEmail }, { role: 'admin' });

    const pendReg = await request(app).post('/api/auth/register').send({
      firstName: 'Audit',
      lastName: 'Pending',
      email: pendingEmail,
      password,
      phone: '9876505555',
      role: 'farmer',
      farmName: 'Pending Farm',
      district: 'Salem',
      state: 'Tamil Nadu',
    });
    expect(pendReg.status).toBe(201);
    await User.updateOne({ email: pendingEmail }, { accountStatus: 'Pending' });

    // Customer cannot enter farmer/delivery/admin portals
    const custOnFarmer = await request(app).post('/api/auth/login').send({
      email: custEmail,
      password,
      portal: 'farmer',
    });
    expect(custOnFarmer.status).toBe(403);
    expect(custOnFarmer.body.roleMismatch).toBe(true);

    const custOnAdmin = await request(app).post('/api/auth/login').send({
      email: custEmail,
      password,
      portal: 'admin',
    });
    expect(custOnAdmin.status).toBe(403);
    expect(custOnAdmin.body.roleMismatch).toBe(true);

    const farmerOnCustomer = await request(app).post('/api/auth/login').send({
      email: farmerEmail,
      password,
      portal: 'customer',
    });
    expect(farmerOnCustomer.status).toBe(403);
    expect(farmerOnCustomer.body.roleMismatch).toBe(true);

    const deliveryOnFarmer = await request(app).post('/api/auth/login').send({
      email: deliveryEmail,
      password,
      portal: 'farmer',
    });
    expect(deliveryOnFarmer.status).toBe(403);
    expect(deliveryOnFarmer.body.roleMismatch).toBe(true);

    // Matching portals succeed
    const okCust = await request(app).post('/api/auth/login').send({ email: custEmail, password, portal: 'customer' });
    expect(okCust.status).toBe(200);
    expect(okCust.body.token).toBeTruthy();

    const okFarmer = await request(app).post('/api/auth/login').send({ email: farmerEmail, password, portal: 'farmer' });
    expect(okFarmer.status).toBe(200);

    const okDelivery = await request(app).post('/api/auth/login').send({ email: deliveryEmail, password, portal: 'delivery' });
    expect(okDelivery.status).toBe(200);

    const okAdmin = await request(app).post('/api/auth/login').send({ email: adminEmail, password, portal: 'admin' });
    expect(okAdmin.status).toBe(200);

    // Pending account cannot login
    const pendLogin = await request(app).post('/api/auth/login').send({ email: pendingEmail, password, portal: 'farmer' });
    expect(pendLogin.status).toBe(403);
    expect(pendLogin.body.message).toMatch(/pending/i);
  });

  test('Expired OTP preserves pendingUserData for immediate resend and caps resends at 5', async () => {
    const otpEmail = `audit-otp-${runId}@gmail.com`;
    const limitEmail = `audit-otplimit-${runId}@gmail.com`;
    createdUserEmails.push(otpEmail, limitEmail);

    const countBefore = smtp.capturedEmails.length;
    const regRes = await request(app).post('/api/auth/register').send({
      firstName: 'Otp',
      lastName: 'Recovery',
      email: otpEmail,
      password: 'Password123!',
      phone: '9876506666',
      role: 'customer',
      requireOtp: true,
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.requiresOtp).toBe(true);

    // Account should NOT exist yet before OTP verification
    const preUser = await User.findOne({ email: otpEmail });
    expect(preUser).toBeNull();

    expect(smtp.capturedEmails.length).toBeGreaterThan(countBefore);
    const otp1 = extractOtpFromRawEmail(smtp.capturedEmails[smtp.capturedEmails.length - 1].raw);
    expect(otp1).toMatch(/^\d{6}$/);

    // Expire OTP1
    await OTP.updateOne({ email: otpEmail }, { expiresAt: new Date(Date.now() - 5000) });

    const expiredVerify = await request(app).post('/api/auth/verify-otp').send({
      email: otpEmail,
      otp: otp1,
    });
    expect(expiredVerify.status).toBe(400);
    expect(expiredVerify.body.message).toMatch(/expired/i);

    const otpDocAfterExpire = await OTP.findOne({ email: otpEmail });
    expect(otpDocAfterExpire).not.toBeNull();
    expect(otpDocAfterExpire.otpHash).toBe('EXPIRED');
    expect(otpDocAfterExpire.pendingUserData).toBeTruthy();

    // Resend should succeed immediately (cooldown reset on EXPIRED)
    const beforeResend = smtp.capturedEmails.length;
    const resendRes = await request(app).post('/api/auth/resend-otp').send({
      email: otpEmail,
      purpose: 'registration',
    });
    expect(resendRes.status).toBe(200);
    expect(smtp.capturedEmails.length).toBeGreaterThan(beforeResend);
    const otp2 = extractOtpFromRawEmail(smtp.capturedEmails[smtp.capturedEmails.length - 1].raw);
    expect(otp2).toMatch(/^\d{6}$/);

    // Verify new OTP creates verified user
    const okVerify = await request(app).post('/api/auth/verify-otp').send({
      email: otpEmail,
      otp: otp2,
    });
    expect([200, 201]).toContain(okVerify.status);
    expect(okVerify.body.token).toBeTruthy();

    const verifiedUser = await User.findOne({ email: otpEmail });
    expect(verifiedUser).not.toBeNull();
    expect(verifiedUser.isVerified).toBe(true);

    // Verify MAX_OTP_RESENDS = 5
    const regLimit = await request(app).post('/api/auth/register').send({
      firstName: 'Otp',
      lastName: 'Limiter',
      email: limitEmail,
      password: 'Password123!',
      phone: '9876507777',
      role: 'customer',
      requireOtp: true,
    });
    expect(regLimit.status).toBe(201);

    for (let i = 1; i <= 5; i++) {
      await OTP.updateOne({ email: limitEmail }, { resendCooldownUntil: new Date(Date.now() - 1000) });
      const r = await request(app).post('/api/auth/resend-otp').send({
        email: limitEmail,
        purpose: 'registration',
      });
      expect(r.status).toBe(200);
    }

    await OTP.updateOne({ email: limitEmail }, { resendCooldownUntil: new Date(Date.now() - 1000) });
    const sixth = await request(app).post('/api/auth/resend-otp').send({
      email: limitEmail,
      purpose: 'registration',
    });
    expect(sixth.status).toBe(429);
    expect(sixth.body.message).toMatch(/maximum/i);
  });

  test('Razorpay payment verification idempotency, failure recovery, duplicate payment ID block, and Admin stats exclude Returned orders', async () => {
    const custEmail = `audit-pay-cust-${runId}@gmail.com`;
    const farmerEmail = `audit-pay-farmer-${runId}@gmail.com`;
    const adminEmail = `audit-pay-admin-${runId}@gmail.com`;
    createdUserEmails.push(custEmail, farmerEmail, adminEmail);
    const password = 'Password123!';

    const custReg = await request(app).post('/api/auth/register').send({
      firstName: 'Pay',
      lastName: 'Buyer',
      email: custEmail,
      password,
      phone: '9876508881',
      role: 'customer',
    });
    const custToken = custReg.body.token;

    const farmerReg = await request(app).post('/api/auth/register').send({
      firstName: 'Pay',
      lastName: 'Farmer',
      email: farmerEmail,
      password,
      phone: '9876508882',
      role: 'farmer',
      farmName: 'Pay Farm',
      district: 'Erode',
      state: 'Tamil Nadu',
    });
    const farmerToken = farmerReg.body.token;

    const admReg = await request(app).post('/api/auth/register').send({
      firstName: 'Pay',
      lastName: 'Admin',
      email: adminEmail,
      password,
      phone: '9876508883',
      role: 'customer',
    });
    await User.updateOne({ email: adminEmail }, { role: 'admin' });
    const admLogin = await request(app).post('/api/auth/login').send({
      email: adminEmail,
      password,
      portal: 'admin',
    });
    const adminToken = admLogin.body.token;

    const prodRes = await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({
        name: `Audit Tomatoes ${runId}`,
        category: 'Vegetables',
        price: 100,
        quantity: 50,
        unit: 'kg',
        description: 'Fresh test tomatoes',
      });
    expect(prodRes.status).toBe(201);
    const product = prodRes.body.product || prodRes.body;
    createdProductIds.push(product._id);

    // Baseline admin stats
    const baseStatsRes = await request(app)
      .get('/api/admin/stats')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(baseStatsRes.status).toBe(200);
    const baseRevenue = baseStatsRes.body.totalRevenue;

    // Create Order 1 (Online Payment)
    const o1Res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        items: [{ product: product._id, quantity: 2 }],
        shippingAddress: {
          recipientName: 'Pay Buyer',
          mobileNumber: '9876508881',
          address: '10 Test Street',
          city: 'Erode',
          state: 'Tamil Nadu',
          pincode: '638001',
        },
        paymentMethod: 'Online Payment',
      });
    expect(o1Res.status).toBe(201);
    const order1 = o1Res.body.order || o1Res.body;
    createdOrderIds.push(order1._id);

    // Create Order 2 (Online Payment)
    const o2Res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        items: [{ product: product._id, quantity: 3 }],
        shippingAddress: {
          recipientName: 'Pay Buyer',
          mobileNumber: '9876508881',
          address: '20 Test Street',
          city: 'Erode',
          state: 'Tamil Nadu',
          pincode: '638001',
        },
        paymentMethod: 'Online Payment',
      });
    expect(o2Res.status).toBe(201);
    const order2 = o2Res.body.order || o2Res.body;
    createdOrderIds.push(order2._id);

    // Simulate failure on Order 1
    const failRes = await request(app)
      .post(`/api/orders/${order1._id}/payment-failed`)
      .set('Authorization', `Bearer ${custToken}`)
      .send({ reason: 'User cancelled UPI test' });
    expect(failRes.status).toBe(200);
    expect(failRes.body.paymentStatus).toBe('Failed');

    // Retry razorpay-order on Order 1 works
    const rzp1 = await request(app)
      .post('/api/orders/razorpay-order')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ amount: order1.totalAmount, order_id: order1._id });
    expect(rzp1.status).toBe(200);
    expect(rzp1.body.mode).toBe('test_sandbox');
    expect(rzp1.body.sandboxSignature).toBeTruthy();

    // Verify Order 1
    const ver1 = await request(app)
      .post('/api/orders/verify-payment')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        order_id: order1._id,
        razorpay_order_id: rzp1.body.id,
        razorpay_payment_id: rzp1.body.sandboxPaymentId,
        razorpay_signature: rzp1.body.sandboxSignature,
      });
    expect(ver1.status).toBe(200);
    expect(ver1.body.success).toBe(true);
    expect(ver1.body.paymentId).toBe(rzp1.body.sandboxPaymentId);
    const verifiedOrder1 = await Order.findById(order1._id);
    expect(verifiedOrder1.paymentStatus).toBe('Completed');

    // Duplicate payment verification on already Completed Order 1 -> 409
    const dupVer1 = await request(app)
      .post('/api/orders/verify-payment')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        order_id: order1._id,
        razorpay_order_id: rzp1.body.id,
        razorpay_payment_id: rzp1.body.sandboxPaymentId,
        razorpay_signature: rzp1.body.sandboxSignature,
      });
    expect(dupVer1.status).toBe(409);

    // Re-creating Razorpay order on Completed Order 1 -> 409
    const dupRzpOrder = await request(app)
      .post('/api/orders/razorpay-order')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ amount: order1.totalAmount, order_id: order1._id });
    expect(dupRzpOrder.status).toBe(409);

    // Payment failed on already Completed Order 1 -> 409
    const failAfterPaid = await request(app)
      .post(`/api/orders/${order1._id}/payment-failed`)
      .set('Authorization', `Bearer ${custToken}`)
      .send({ reason: 'Late webhook' });
    expect(failAfterPaid.status).toBe(409);

    // Duplicate razorpayPaymentId replay on Order 2 -> 409
    const rzp2 = await request(app)
      .post('/api/orders/razorpay-order')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ amount: order2.totalAmount, order_id: order2._id });
    expect(rzp2.status).toBe(200);

    const sandboxSecret = crypto
      .createHmac('sha256', process.env.JWT_SECRET)
      .update('farmconnect_sandbox_pay')
      .digest('hex');
    const replaySig = crypto
      .createHmac('sha256', sandboxSecret)
      .update(`${rzp2.body.id}|${rzp1.body.sandboxPaymentId}`)
      .digest('hex');

    const replayRes = await request(app)
      .post('/api/orders/verify-payment')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        order_id: order2._id,
        razorpay_order_id: rzp2.body.id,
        razorpay_payment_id: rzp1.body.sandboxPaymentId,
        razorpay_signature: replaySig,
      });
    expect(replayRes.status).toBe(409);

    // Mark Order 2 as Returned and verify Admin stats excludes Returned order2.totalAmount
    await Order.updateOne({ _id: order2._id }, { deliveryStatus: 'Returned' });
    const afterStatsRes = await request(app)
      .get('/api/admin/stats')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(afterStatsRes.status).toBe(200);
    expect(afterStatsRes.body.totalRevenue).toBe(baseRevenue + order1.totalAmount);
    expect(typeof afterStatsRes.body.collectedRevenue).toBe('number');
    expect(afterStatsRes.body.collectedRevenue).toBeGreaterThanOrEqual(order1.totalAmount);
  });

  test('emailService rejects placeholder credentials, handles EMAIL_SECURE, strips Gmail App Password spaces, and configures timeouts', () => {
    expect(isPlaceholderCredential('')).toBe(true);
    expect(isPlaceholderCredential('your_email@gmail.com')).toBe(true);
    expect(isPlaceholderCredential('your_16_char_app_password')).toBe(true);
    expect(isPlaceholderCredential('replace_with_real_secret')).toBe(true);
    expect(isPlaceholderCredential('123456789')).toBe(true);
    expect(isPlaceholderCredential('password')).toBe(true);
    expect(isPlaceholderCredential('app_password')).toBe(true);
    expect(isPlaceholderCredential('realuser@gmail.com')).toBe(false);

    expect(isValidGmailAppPassword('abcd efgh ijkl mnop')).toBe(true);
    expect(isValidGmailAppPassword('123456789')).toBe(false);
    expect(isValidGmailAppPassword('too_short')).toBe(false);

    expect(normalizeSmtpPassword('abcd efgh ijkl mnop', true)).toBe('abcdefghijklmnop');
    expect(normalizeSmtpPassword('  custom pass  ', false)).toBe('custom pass');

    const prevHost = process.env.EMAIL_HOST;
    const prevPort = process.env.EMAIL_PORT;
    const prevSecure = process.env.EMAIL_SECURE;
    const prevService = process.env.EMAIL_SERVICE;
    const prevUser = process.env.EMAIL_USER;
    const prevPass = process.env.EMAIL_PASS;

    try {
      expect(resolveSmtpSecure(587, 'true')).toBe(true);
      expect(resolveSmtpSecure(465, 'false')).toBe(false);
      delete process.env.EMAIL_SECURE;
      expect(resolveSmtpSecure(465, undefined)).toBe(true);
      expect(resolveSmtpSecure(587, undefined)).toBe(false);

      process.env.EMAIL_SERVICE = 'gmail';
      process.env.EMAIL_HOST = 'smtp.gmail.com';
      process.env.EMAIL_PORT = '587';
      process.env.EMAIL_SECURE = 'false';
      process.env.EMAIL_USER = 'your_gmail@gmail.com';
      process.env.EMAIL_PASS = '123456789';
      expect(createTransporter()).toBeNull();
      const badEnvAudit = validateEmailEnvironment();
      expect(badEnvAudit.configured).toBe(false);
      expect(badEnvAudit.missing).toContain('EMAIL_USER');
      expect(badEnvAudit.missing).toContain('EMAIL_PASS');

      process.env.EMAIL_USER = 'farmconnect.sender@gmail.com';
      process.env.EMAIL_PASS = 'abcd efgh ijkl mnop';
      const gmailTransporter = createTransporter();
      expect(gmailTransporter).not.toBeNull();
      expect(gmailTransporter.options.host).toBe('smtp.gmail.com');
      expect(gmailTransporter.options.port).toBe(587);
      expect(gmailTransporter.options.secure).toBe(false);
      expect(gmailTransporter.options.requireTLS).toBe(true);
      expect(gmailTransporter.options.tls?.minVersion).toBe('TLSv1.2');
      expect(gmailTransporter.options.auth.pass).toBe('abcdefghijklmnop');
      expect(gmailTransporter.options.connectionTimeout).toBe(10000);
      expect(gmailTransporter.options.greetingTimeout).toBe(10000);
      expect(gmailTransporter.options.socketTimeout).toBe(15000);

      process.env.EMAIL_SECURE = 'true';
      const secureTransporter = createTransporter();
      expect(secureTransporter.options.secure).toBe(true);
    } finally {
      if (prevHost === undefined) delete process.env.EMAIL_HOST;
      else process.env.EMAIL_HOST = prevHost;
      if (prevPort === undefined) delete process.env.EMAIL_PORT;
      else process.env.EMAIL_PORT = prevPort;
      if (prevSecure === undefined) delete process.env.EMAIL_SECURE;
      else process.env.EMAIL_SECURE = prevSecure;
      if (prevService === undefined) delete process.env.EMAIL_SERVICE;
      else process.env.EMAIL_SERVICE = prevService;
      if (prevUser === undefined) delete process.env.EMAIL_USER;
      else process.env.EMAIL_USER = prevUser;
      if (prevPass === undefined) delete process.env.EMAIL_PASS;
      else process.env.EMAIL_PASS = prevPass;
    }
  });

  test('updateAdminPasswordInDb hashes with bcrypt cost 12, preserves other admins/profile, and verifies Admin login', async () => {
    const primaryAdminEmail = `audit-primary-adm-${runId}@gmail.com`;
    const secondaryAdminEmail = `audit-second-adm-${runId}@gmail.com`;
    const nonAdminEmail = `audit-nonadm-${runId}@gmail.com`;
    createdUserEmails.push(primaryAdminEmail, secondaryAdminEmail, nonAdminEmail);

    const oldPass = 'OldAdminPass#1';
    const newPass = 'NewAdminPass#2';

    const pReg = await request(app).post('/api/auth/register').send({
      firstName: 'Primary',
      lastName: 'Admin',
      email: primaryAdminEmail,
      password: oldPass,
      phone: '9876511111',
      role: 'customer',
    });
    expect(pReg.status).toBe(201);
    await User.updateOne({ email: primaryAdminEmail }, { role: 'admin', name: 'Hariharan Admin Test' });

    const sReg = await request(app).post('/api/auth/register').send({
      firstName: 'Secondary',
      lastName: 'Admin',
      email: secondaryAdminEmail,
      password: oldPass,
      phone: '9876511112',
      role: 'customer',
    });
    expect(sReg.status).toBe(201);
    await User.updateOne({ email: secondaryAdminEmail }, { role: 'admin' });

    const uReg = await request(app).post('/api/auth/register').send({
      firstName: 'Regular',
      lastName: 'User',
      email: nonAdminEmail,
      password: oldPass,
      phone: '9876511113',
      role: 'customer',
    });
    expect(uReg.status).toBe(201);

    // Reject non-admin target
    await expect(updateAdminPasswordInDb({ email: nonAdminEmail, newPassword: newPass })).rejects.toThrow(/not "admin"/i);

    const secondaryBefore = await User.findOne({ email: secondaryAdminEmail }).lean();

    const updated = await updateAdminPasswordInDb({ email: primaryAdminEmail, newPassword: newPass });
    expect(updated.email).toBe(primaryAdminEmail);
    expect(updated.role).toBe('admin');

    const primaryDoc = await User.findOne({ email: primaryAdminEmail });
    expect(bcrypt.getRounds(primaryDoc.password)).toBe(12);
    expect(primaryDoc.name).toBe('Hariharan Admin Test');

    // Second admin untouched
    const secondaryAfter = await User.findOne({ email: secondaryAdminEmail }).lean();
    expect(secondaryAfter.password).toBe(secondaryBefore.password);
    expect(secondaryAfter.role).toBe('admin');

    // Old password rejected; new password succeeds on admin portal and accesses stats
    const oldLogin = await request(app).post('/api/auth/login').send({
      email: primaryAdminEmail,
      password: oldPass,
      portal: 'admin',
    });
    expect(oldLogin.status).toBe(400);

    const newLogin = await request(app).post('/api/auth/login').send({
      email: primaryAdminEmail,
      password: newPass,
      portal: 'admin',
    });
    expect(newLogin.status).toBe(200);
    expect(newLogin.body.token).toBeTruthy();

    const adminStats = await request(app)
      .get('/api/admin/stats')
      .set('Authorization', `Bearer ${newLogin.body.token}`);
    expect(adminStats.status).toBe(200);
  });

  test('Farmer registration sends OTP via SMTP, activates farmer on verification, and permits Farmer login', async () => {
    const farmerOtpEmail = `audit-farmer-otp-${runId}@gmail.com`;
    createdUserEmails.push(farmerOtpEmail);

    const beforeCount = smtp.capturedEmails.length;
    const reg = await request(app).post('/api/auth/register').send({
      firstName: 'Kaveri',
      lastName: 'Grower',
      email: farmerOtpEmail,
      password: 'FarmerPass#123',
      phone: '9876512222',
      role: 'farmer',
      farmName: 'Kaveri Delta Farm',
      district: 'Thanjavur',
      state: 'Tamil Nadu',
      requireOtp: true,
    });
    expect(reg.status).toBe(201);
    expect(reg.body.requiresOtp).toBe(true);
    expect(reg.body.role).toBe('farmer');
    expect(await User.findOne({ email: farmerOtpEmail })).toBeNull();

    expect(smtp.capturedEmails.length).toBeGreaterThan(beforeCount);
    const otp = extractOtpFromRawEmail(smtp.capturedEmails[smtp.capturedEmails.length - 1].raw);
    expect(otp).toMatch(/^\d{6}$/);

    const verify = await request(app).post('/api/auth/verify-otp').send({
      email: farmerOtpEmail,
      otp,
    });
    expect(verify.status).toBe(200);
    expect(verify.body.result.role).toBe('farmer');
    expect(verify.body.result.farmName).toBe('Kaveri Delta Farm');

    const farmerLogin = await request(app).post('/api/auth/login').send({
      email: farmerOtpEmail,
      password: 'FarmerPass#123',
      portal: 'farmer',
    });
    expect(farmerLogin.status).toBe(200);
    expect(farmerLogin.body.result.role).toBe('farmer');
  });

  test('Paid Online cancellation transitions to Refund Pending, Admin processOrderRefund marks Refunded (409 duplicate), and Delivered unpaid Online order stays Pending while Delivered COD becomes Completed', async () => {
    const custEmail = `audit-refund-cust-${runId}@gmail.com`;
    const farmerEmail = `audit-refund-farm-${runId}@gmail.com`;
    const adminEmail = `audit-refund-admin-${runId}@gmail.com`;
    createdUserEmails.push(custEmail, farmerEmail, adminEmail);
    const password = 'Password123!';

    const custReg = await request(app).post('/api/auth/register').send({
      firstName: 'Refund',
      lastName: 'Buyer',
      email: custEmail,
      password,
      phone: '9876507701',
      role: 'customer',
    });
    const custToken = custReg.body.token;

    const farmerReg = await request(app).post('/api/auth/register').send({
      firstName: 'Refund',
      lastName: 'Grower',
      email: farmerEmail,
      password,
      phone: '9876507702',
      role: 'farmer',
      farmName: 'Refund Farm',
      district: 'Salem',
      state: 'Tamil Nadu',
    });
    const farmerToken = farmerReg.body.token;

    await request(app).post('/api/auth/register').send({
      firstName: 'Refund',
      lastName: 'Admin',
      email: adminEmail,
      password,
      phone: '9876507703',
      role: 'customer',
    });
    await User.updateOne({ email: adminEmail }, { role: 'admin' });
    const admLogin = await request(app).post('/api/auth/login').send({
      email: adminEmail,
      password,
      portal: 'admin',
    });
    const adminToken = admLogin.body.token;

    const prodRes = await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({
        name: `Audit Onions ${runId}`,
        category: 'Vegetables',
        price: 80,
        quantity: 40,
        unit: 'kg',
        description: 'Fresh test onions',
      });
    expect(prodRes.status).toBe(201);
    const product = prodRes.body.product || prodRes.body;
    createdProductIds.push(product._id);

    const addr = {
      recipientName: 'Refund Buyer',
      mobileNumber: '9876507701',
      address: '5 Market Road',
      city: 'Salem',
      state: 'Tamil Nadu',
      pincode: '636001',
    };

    // 1. Paid Online order -> Cancel -> Refund Pending -> Admin Refunded
    const onlineOrderRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ items: [{ product: product._id, quantity: 2 }], shippingAddress: addr, paymentMethod: 'Online Payment' });
    expect(onlineOrderRes.status).toBe(201);
    const paidOrder = onlineOrderRes.body.order || onlineOrderRes.body;
    createdOrderIds.push(paidOrder._id);

    const rzp = await request(app)
      .post('/api/orders/razorpay-order')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ amount: paidOrder.totalAmount, order_id: paidOrder._id });
    expect(rzp.status).toBe(200);

    const ver = await request(app)
      .post('/api/orders/verify-payment')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        order_id: paidOrder._id,
        razorpay_order_id: rzp.body.id,
        razorpay_payment_id: rzp.body.sandboxPaymentId,
        razorpay_signature: rzp.body.sandboxSignature,
      });
    expect(ver.status).toBe(200);

    const cancelRes = await request(app)
      .patch(`/api/orders/${paidOrder._id}/cancel`)
      .set('Authorization', `Bearer ${custToken}`)
      .send({ reason: 'Changed mind after payment' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.paymentStatus).toBe('Refund Pending');
    expect(cancelRes.body.refundDetails?.status).toBe('Pending');

    const nonAdminRefund = await request(app)
      .post(`/api/orders/${paidOrder._id}/refund`)
      .set('Authorization', `Bearer ${custToken}`)
      .send({ reason: 'Unauthorized attempt' });
    expect(nonAdminRefund.status).toBe(403);

    const refundRes = await request(app)
      .post(`/api/orders/${paidOrder._id}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Approved refund test' });
    expect(refundRes.status).toBe(200);
    expect(refundRes.body.paymentStatus).toBe('Refunded');
    expect(refundRes.body.refundDetails?.status).toBe('Processed');
    expect(refundRes.body.refundDetails?.refundId).toMatch(/^rfnd_/);

    const dupRefundRes = await request(app)
      .post(`/api/orders/${paidOrder._id}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(dupRefundRes.status).toBe(409);

    // 2. Unpaid Online order Delivered -> stays Pending (never auto-marked Completed)
    const unpaidOnlineRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ items: [{ product: product._id, quantity: 1 }], shippingAddress: addr, paymentMethod: 'Online Payment' });
    expect(unpaidOnlineRes.status).toBe(201);
    const unpaidOnline = unpaidOnlineRes.body.order || unpaidOnlineRes.body;
    createdOrderIds.push(unpaidOnline._id);

    for (const farmStatus of ['Confirmed', 'Pickup Pending']) {
      const fStep = await request(app)
        .patch(`/api/orders/${unpaidOnline._id}/status`)
        .set('Authorization', `Bearer ${farmerToken}`)
        .send({ deliveryStatus: farmStatus });
      expect(fStep.status).toBe(200);
    }

    for (const nextStatus of ['Picked Up', 'Out for Delivery', 'Delivered']) {
      const step = await request(app)
        .patch(`/api/delivery/orders/${unpaidOnline._id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: nextStatus });
      expect(step.status).toBe(200);
    }
    const checkUnpaid = await Order.findById(unpaidOnline._id);
    expect(checkUnpaid.deliveryStatus).toBe('Delivered');
    expect(checkUnpaid.paymentStatus).toBe('Pending');

    // 3. COD order Delivered -> auto-marks Completed
    const codRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ items: [{ product: product._id, quantity: 1 }], shippingAddress: addr, paymentMethod: 'COD' });
    expect(codRes.status).toBe(201);
    const codOrder = codRes.body.order || codRes.body;
    createdOrderIds.push(codOrder._id);

    for (const farmStatus of ['Confirmed', 'Pickup Pending']) {
      const fStep = await request(app)
        .patch(`/api/orders/${codOrder._id}/status`)
        .set('Authorization', `Bearer ${farmerToken}`)
        .send({ deliveryStatus: farmStatus });
      expect(fStep.status).toBe(200);
    }

    for (const nextStatus of ['Picked Up', 'Out for Delivery', 'Delivered']) {
      const step = await request(app)
        .patch(`/api/delivery/orders/${codOrder._id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: nextStatus });
      expect(step.status).toBe(200);
    }
    const checkCod = await Order.findById(codOrder._id);
    expect(checkCod.deliveryStatus).toBe('Delivered');
    expect(checkCod.paymentStatus).toBe('Completed');
  });

  test('Products ReDoS-safe regex search returns 200, product detail hides farmer PII & unapproved products, and notifications reject invalid ObjectId with 404', async () => {
    const custEmail = `audit-sec-cust-${runId}@gmail.com`;
    const farmerEmail = `audit-sec-farm-${runId}@gmail.com`;
    createdUserEmails.push(custEmail, farmerEmail);
    const password = 'Password123!';

    const custReg = await request(app).post('/api/auth/register').send({
      firstName: 'Sec',
      lastName: 'Buyer',
      email: custEmail,
      password,
      phone: '9876506601',
      role: 'customer',
    });
    const custToken = custReg.body.token;

    const farmerReg = await request(app).post('/api/auth/register').send({
      firstName: 'Sec',
      lastName: 'Grower',
      email: farmerEmail,
      password,
      phone: '9876506602',
      role: 'farmer',
      farmName: 'Sec Farm',
      district: 'Coimbatore',
      state: 'Tamil Nadu',
    });
    const farmerToken = farmerReg.body.token;

    const prodRes = await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({
        name: `Audit Turmeric ${runId}`,
        category: 'Spices',
        price: 150,
        quantity: 20,
        unit: 'kg',
        description: 'Pure turmeric',
      });
    expect(prodRes.status).toBe(201);
    const product = prodRes.body.product || prodRes.body;
    createdProductIds.push(product._id);

    // Malformed regex query must not throw 500 or cause ReDoS
    const redosRes = await request(app).get('/api/products?search=[(((');
    expect(redosRes.status).toBe(200);

    // Public GET /api/products/:id hides farmer.email and farmer.phone
    const pubDetail = await request(app).get(`/api/products/${product._id}`);
    expect(pubDetail.status).toBe(200);
    expect(pubDetail.body.farmer?.email).toBeUndefined();
    expect(pubDetail.body.farmer?.phone).toBeUndefined();

    // Unapproved product is hidden publicly (404) but visible to owning farmer (200)
    await Product.updateOne({ _id: product._id }, { approvalStatus: 'Pending' });
    const hiddenPub = await request(app).get(`/api/products/${product._id}`);
    expect(hiddenPub.status).toBe(404);
    const hiddenOther = await request(app)
      .get(`/api/products/${product._id}`)
      .set('Authorization', `Bearer ${custToken}`);
    expect(hiddenOther.status).toBe(404);
    const visibleOwner = await request(app)
      .get(`/api/products/${product._id}`)
      .set('Authorization', `Bearer ${farmerToken}`);
    expect(visibleOwner.status).toBe(200);

    // Invalid notification ObjectId returns 404
    const notifRes = await request(app)
      .patch('/api/notifications/notanid/read')
      .set('Authorization', `Bearer ${custToken}`);
    expect(notifRes.status).toBe(404);
  });
});
