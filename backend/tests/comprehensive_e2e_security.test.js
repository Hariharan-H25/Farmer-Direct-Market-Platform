import net from 'node:net';
import request from 'supertest';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { app, server } from '../server.js';
import User from '../models/User.js';
import Product from '../models/Product.js';
import Order from '../models/Order.js';
import OTP from '../models/OTP.js';
import Category from '../models/Category.js';
import SupportTicket from '../models/SupportTicket.js';
import Media from '../models/Media.js';

// Minimal valid 1x1 transparent PNG buffer (magic bytes: 89 50 4E 47 0D 0A 1A 0A)
const VALID_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

/**
 * Starts a genuine local TCP SMTP listener speaking standard SMTP commands so
 * Nodemailer dispatches real SMTP emails over TCP without external mail creds.
 */
function startLocalSmtpServer() {
  const sentEmails = [];
  const rejectedRecipients = new Set();

  const smtpServer = net.createServer((socket) => {
    let buffer = '';
    let inData = false;
    let currentMail = { to: '', data: '' };
    let authStage = 0;

    socket.write('220 localhost ESMTP FarmConnectTest\r\n');

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');

      while (buffer.includes('\r\n')) {
        const idx = buffer.indexOf('\r\n');
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);

        if (inData) {
          if (line === '.') {
            inData = false;
            sentEmails.push({ ...currentMail });
            socket.write('250 2.0.0 Ok: queued\r\n');
          } else {
            currentMail.data += line + '\n';
          }
          continue;
        }

        if (authStage === 1) {
          authStage = 2;
          socket.write('334 UGFzc3dvcmQ6\r\n');
          continue;
        }
        if (authStage === 2) {
          authStage = 0;
          socket.write('235 2.7.0 Authentication successful\r\n');
          continue;
        }

        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO')) {
          socket.write('250-localhost Hello\r\n250 AUTH PLAIN LOGIN\r\n');
        } else if (upper.startsWith('HELO')) {
          socket.write('250 localhost Hello\r\n');
        } else if (upper.startsWith('AUTH LOGIN')) {
          authStage = 1;
          socket.write('334 VXNlcm5hbWU6\r\n');
        } else if (upper.startsWith('AUTH PLAIN')) {
          socket.write('235 2.7.0 Authentication successful\r\n');
        } else if (upper.startsWith('MAIL FROM:')) {
          currentMail = { to: '', data: '' };
          socket.write('250 2.1.0 Ok\r\n');
        } else if (upper.startsWith('RCPT TO:')) {
          const match = line.match(/<([^>]+)>/);
          const rcpt = (match ? match[1] : line.slice(8)).trim().toLowerCase();
          if (rejectedRecipients.has(rcpt)) {
            socket.write(`550 5.1.1 <${rcpt}>: Recipient address rejected: User unknown\r\n`);
          } else {
            currentMail.to = rcpt;
            socket.write('250 2.1.5 Ok\r\n');
          }
        } else if (upper === 'DATA') {
          inData = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (upper === 'RSET') {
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
        sentEmails,
        rejectedRecipients,
        close: () => new Promise((res) => smtpServer.close(res))
      });
    });
  });
}

function extractOtpFromEmail(emailData) {
  const bodyPart = emailData.includes('\n\n') ? emailData.split(/\n\n/).slice(1).join('\n\n') : emailData;
  const plainText = bodyPart.replace(/=\r?\n/g, '').replace(/<[^>]+>/g, ' ');
  const match = plainText.match(/\b(\d{6})\b/);
  return match ? match[1] : null;
}

describe('FarmConnect Comprehensive E2E, Nodemailer SMTP & Security Audit', () => {
  let smtp;
  const runTag = Date.now();
  const createdUserIds = [];
  const createdProductIds = [];
  const createdOrderIds = [];
  const createdCategoryIds = [];
  const createdTicketIds = [];

  const envBackup = {
    EMAIL_HOST: process.env.EMAIL_HOST,
    EMAIL_PORT: process.env.EMAIL_PORT,
    EMAIL_USER: process.env.EMAIL_USER,
    EMAIL_PASS: process.env.EMAIL_PASS,
    SENDGRID_API_KEY: process.env.SENDGRID_API_KEY,
    RESEND_API_KEY: process.env.RESEND_API_KEY
  };

  let adminToken, adminUser;
  let farmerAToken, farmerAUser, farmerBToken, farmerBUser;
  let customerAToken, customerAUser, customerBToken;
  let deliveryAToken, deliveryAUser, deliveryBToken;
  let createdProductId, secondProductId, placedOrderId, cancelledOrderId;

  beforeAll(async () => {
    if (mongoose.connection.readyState !== 1) {
      await mongoose.connect(process.env.MONGO_URI, {
        serverSelectionTimeoutMS: 15000,
        socketTimeoutMS: 45000
      });
    }

    smtp = await startLocalSmtpServer();
    delete process.env.SENDGRID_API_KEY;
    delete process.env.RESEND_API_KEY;
    process.env.EMAIL_HOST = '127.0.0.1';
    process.env.EMAIL_PORT = String(smtp.port);
    process.env.EMAIL_USER = 'smtp-test-user';
    process.env.EMAIL_PASS = 'smtp-test-pass';

    const pwHash = await bcrypt.hash('Password123!', 12);

    adminUser = await User.create({
      name: 'QA Admin',
      email: `qa_admin_${runTag}@gmail.com`,
      password: pwHash,
      phone: '9000000001',
      role: 'admin',
      isVerified: true,
      isAuthorized: true,
      accountStatus: 'Active'
    });
    createdUserIds.push(adminUser._id);

    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: adminUser.email, password: 'Password123!' });
    adminToken = adminLogin.body.token;
  }, 30000);

  afterAll(async () => {
    process.env.EMAIL_HOST = envBackup.EMAIL_HOST;
    process.env.EMAIL_PORT = envBackup.EMAIL_PORT;
    process.env.EMAIL_USER = envBackup.EMAIL_USER;
    process.env.EMAIL_PASS = envBackup.EMAIL_PASS;
    process.env.SENDGRID_API_KEY = envBackup.SENDGRID_API_KEY;
    process.env.RESEND_API_KEY = envBackup.RESEND_API_KEY;

    await SupportTicket.deleteMany({ _id: { $in: createdTicketIds } });
    await Order.deleteMany({ _id: { $in: createdOrderIds } });
    await Product.deleteMany({ _id: { $in: createdProductIds } });
    await Category.deleteMany({ _id: { $in: createdCategoryIds } });
    await Media.deleteMany({ uploadedBy: { $in: createdUserIds } });
    await User.deleteMany({ _id: { $in: createdUserIds } });
    await OTP.deleteMany({ email: new RegExp(`${runTag}`) });

    if (smtp) await smtp.close();
    await mongoose.connection.close();
    server.close();
  });

  describe('Phase 2: Authentication, Real SMTP OTP, Password Reset & Security', () => {
    const gmailCustomer = `qa.customer.${runTag}@gmail.com`;
    const bouncedGmail = `bounced.${runTag}@gmail.com`;

    it('rejects public registration for admin and delivery roles with 403', async () => {
      const resAdmin = await request(app).post('/api/auth/register').send({
        email: `eviladmin_${runTag}@gmail.com`,
        password: 'Password123!',
        firstName: 'Evil',
        role: 'admin'
      });
      expect(resAdmin.statusCode).toBe(403);

      const resDelivery = await request(app).post('/api/auth/register').send({
        email: `evildelivery_${runTag}@gmail.com`,
        password: 'Password123!',
        firstName: 'Evil',
        role: 'delivery'
      });
      expect(resDelivery.statusCode).toBe(403);
    });

    it('rejects malformed email formats and disposable domains', async () => {
      const badFormat = await request(app).post('/api/auth/register').send({
        email: 'not-an-email',
        password: 'Password123!',
        firstName: 'Bad'
      });
      expect(badFormat.statusCode).toBe(400);

      const disposable = await request(app).post('/api/auth/register').send({
        email: `spam_${runTag}@mailinator.com`,
        password: 'Password123!',
        firstName: 'Spam'
      });
      expect(disposable.statusCode).toBe(400);
    });

    it('rejects SMTP bounced addresses cleanly and cleans up orphaned OTP', async () => {
      smtp.rejectedRecipients.add(bouncedGmail);
      const res = await request(app).post('/api/auth/register').send({
        email: bouncedGmail,
        password: 'Password123!',
        firstName: 'Bounced',
        role: 'buyer',
        requireOtp: true
      });
      expect(res.statusCode).toBe(400);
      const orphanOtp = await OTP.findOne({ email: bouncedGmail });
      expect(orphanOtp).toBeNull();
    });

    it('accepts personal Gmail, sends actual OTP over SMTP, hashes OTP, enforces cooldown & max 5 wrong attempts & 5-min expiry', async () => {
      const regRes = await request(app).post('/api/auth/register').send({
        email: gmailCustomer,
        password: 'Password123!',
        firstName: 'Customer',
        lastName: 'Gmail',
        phone: '9876543210',
        role: 'buyer',
        requireOtp: true
      });
      expect(regRes.statusCode).toBe(201);
      expect(regRes.body.requiresOtp).toBe(true);
      expect(regRes.body.expiresInSeconds).toBe(300);
      expect(regRes.body).not.toHaveProperty('otp');
      expect(regRes.body).not.toHaveProperty('previewOtp');

      // Account must NOT exist before OTP verification
      const unverifiedUserInDb = await User.findOne({ email: gmailCustomer });
      expect(unverifiedUserInDb).toBeNull();

      // OTP record must exist, be hashed (not plaintext), and expire in <= 5 mins
      const otpDoc = await OTP.findOne({ email: gmailCustomer, purpose: 'registration' });
      expect(otpDoc).toBeTruthy();
      const ttlMs = new Date(otpDoc.expiresAt) - new Date(otpDoc.createdAt);
      expect(ttlMs).toBeGreaterThan(280 * 1000);
      expect(ttlMs).toBeLessThanOrEqual(305 * 1000);

      // Resend OTP before 60s must be blocked with 429 cooldown
      const cooldownRes = await request(app).post('/api/auth/resend-otp').send({ email: gmailCustomer });
      expect(cooldownRes.statusCode).toBe(429);
      expect(cooldownRes.body.waitSeconds).toBeGreaterThan(0);

      // Extract real OTP sent over Nodemailer SMTP
      const sentMsg = smtp.sentEmails.find((m) => m.to === gmailCustomer);
      expect(sentMsg).toBeTruthy();
      const realOtp = extractOtpFromEmail(sentMsg.data);
      expect(realOtp).toMatch(/^\d{6}$/);
      expect(otpDoc.otpHash).not.toBe(realOtp);

      // Test 5 wrong attempts lockout
      const wrongOtp = realOtp === '111111' ? '222222' : '111111';
      for (let i = 1; i <= 4; i++) {
        const failRes = await request(app)
          .post('/api/auth/verify-otp')
          .send({ email: gmailCustomer, otp: wrongOtp });
        expect(failRes.statusCode).toBe(400);
      }
      const fifthFail = await request(app)
        .post('/api/auth/verify-otp')
        .send({ email: gmailCustomer, otp: wrongOtp });
      expect(fifthFail.statusCode).toBe(429);

      // Bypass cooldown in DB strictly to re-issue OTP & test 5-min expiry check
      await request(app).post('/api/auth/register').send({
        email: gmailCustomer,
        password: 'Password123!',
        firstName: 'Customer',
        lastName: 'Gmail',
        phone: '9876543210',
        role: 'buyer',
        requireOtp: true
      });
      await OTP.updateOne(
        { email: gmailCustomer, purpose: 'registration' },
        { $set: { expiresAt: new Date(Date.now() - 1000) } }
      );
      const expiredRes = await request(app)
        .post('/api/auth/verify-otp')
        .send({ email: gmailCustomer, otp: '123456' });
      expect(expiredRes.statusCode).toBe(400);
      expect(expiredRes.body.message.toLowerCase()).toContain('expired');

      // Re-register cleanly and verify with actual SMTP OTP
      const mailCountBefore = smtp.sentEmails.length;
      const freshReg = await request(app).post('/api/auth/register').send({
        email: gmailCustomer,
        password: 'Password123!',
        firstName: 'Customer',
        lastName: 'Gmail',
        phone: '9876543210',
        role: 'buyer',
        requireOtp: true
      });
      expect(freshReg.statusCode).toBe(201);
      const freshMail = smtp.sentEmails.slice(mailCountBefore).find((m) => m.to === gmailCustomer);
      const freshOtp = extractOtpFromEmail(freshMail.data);

      const verifyRes = await request(app)
        .post('/api/auth/verify-otp')
        .send({ email: gmailCustomer, otp: freshOtp });
      expect(verifyRes.statusCode).toBe(200);
      expect(verifyRes.body.token).toBeTruthy();
      expect(verifyRes.body.result.isVerified).toBe(true);
      expect(verifyRes.body.result).not.toHaveProperty('password');

      customerAUser = verifyRes.body.result;
      customerAToken = verifyRes.body.token;
      createdUserIds.push(customerAUser._id);

      // Duplicate registration must now be prevented
      const dupRes = await request(app).post('/api/auth/register').send({
        email: gmailCustomer,
        password: 'Password123!',
        firstName: 'Customer',
        requireOtp: true
      });
      expect(dupRes.statusCode).toBe(400);
    });

    it('blocks login for unverified user accounts', async () => {
      const unverifiedPw = await bcrypt.hash('Password123!', 12);
      const unverified = await User.create({
        name: 'Unverified Farmer',
        email: `unverified_${runTag}@gmail.com`,
        password: unverifiedPw,
        phone: '9800000098',
        role: 'farmer',
        isVerified: false,
        isAuthorized: true
      });
      createdUserIds.push(unverified._id);

      const loginAttempt = await request(app)
        .post('/api/auth/login')
        .send({ email: unverified.email, password: 'Password123!' });
      expect(loginAttempt.statusCode).toBe(403);
      expect(loginAttempt.body.unverified).toBe(true);
    });

    it('supports forgot-password via real SMTP OTP, hides email existence on unknown accounts, revokes prior JWTs, and rejects old password', async () => {
      // Non-existent account returns generic 200 without revealing registration status or sending mail
      const beforeUnknownCount = smtp.sentEmails.length;
      const unknownEmail = `nonexistent_${runTag}@gmail.com`;
      const unknownFp = await request(app).post('/api/auth/forgot-password').send({ email: unknownEmail });
      expect(unknownFp.statusCode).toBe(200);
      expect(unknownFp.body.message).toMatch(/if an active verified account exists/i);
      expect(smtp.sentEmails.length).toBe(beforeUnknownCount);

      const unknownResend = await request(app)
        .post('/api/auth/resend-otp')
        .send({ email: unknownEmail, purpose: 'reset' });
      expect(unknownResend.statusCode).toBe(200);
      expect(smtp.sentEmails.length).toBe(beforeUnknownCount);

      const mailIdx = smtp.sentEmails.length;
      const fpRes = await request(app).post('/api/auth/forgot-password').send({ email: gmailCustomer });
      expect(fpRes.statusCode).toBe(200);

      const resetMail = smtp.sentEmails.slice(mailIdx).find((m) => m.to === gmailCustomer);
      const resetOtp = extractOtpFromEmail(resetMail.data);
      expect(resetOtp).toMatch(/^\d{6}$/);

      const oldToken = customerAToken;
      const resetRes = await request(app).post('/api/auth/reset-password').send({
        email: gmailCustomer,
        otp: resetOtp,
        newPassword: 'NewStrongPassword456!'
      });
      expect(resetRes.statusCode).toBe(200);

      // Old JWT issued prior to password reset must be revoked via tokenVersion
      const oldTokenCheck = await request(app)
        .get('/api/auth/profile')
        .set('Authorization', `Bearer ${oldToken}`);
      expect(oldTokenCheck.statusCode).toBe(401);

      // Login with previous password must fail
      const oldPwLogin = await request(app).post('/api/auth/login').send({
        email: gmailCustomer,
        password: 'Password123!'
      });
      expect(oldPwLogin.statusCode).toBe(400);

      // Login with new password succeeds
      const newLogin = await request(app).post('/api/auth/login').send({
        email: gmailCustomer,
        password: 'NewStrongPassword456!'
      });
      expect(newLogin.statusCode).toBe(200);
      expect(newLogin.body.result).not.toHaveProperty('password');
      customerAToken = newLogin.body.token;
    });

    it('rejects forged/unsigned JWTs (<500 and >500 chars) and revokes token on logout', async () => {
      const fakeShort = jwt.sign({ id: adminUser._id, role: 'admin' }, 'wrong_secret_key');
      const fakeLong = jwt.sign(
        { id: adminUser._id, role: 'admin', pad: 'x'.repeat(600) },
        'wrong_secret_key'
      );

      expect(fakeShort.length).toBeLessThan(500);
      expect(fakeLong.length).toBeGreaterThan(500);

      const resShort = await request(app)
        .get('/api/admin/stats')
        .set('Authorization', `Bearer ${fakeShort}`);
      expect(resShort.statusCode).toBe(401);

      const resLong = await request(app)
        .get('/api/admin/stats')
        .set('Authorization', `Bearer ${fakeLong}`);
      expect(resLong.statusCode).toBe(401);

      // Unauthorized CORS origins must not get reflected, while local Vite fallback ports (e.g. 5174) work in non-production
      const corsRes = await request(app)
        .get('/health')
        .set('Origin', 'https://evil-attacker.example.com');
      expect(corsRes.headers['access-control-allow-origin']).toBeUndefined();

      const spoofedLocalCors = await request(app)
        .get('/health')
        .set('Origin', 'http://localhost.evil.com:5174');
      expect(spoofedLocalCors.headers['access-control-allow-origin']).toBeUndefined();

      const devFallbackCors = await request(app)
        .get('/health')
        .set('Origin', 'http://localhost:5174');
      expect(devFallbackCors.headers['access-control-allow-origin']).toBe('http://localhost:5174');

      // Test logout token revocation on disposable user token
      const tempPw = await bcrypt.hash('Password123!', 12);
      const tempUser = await User.create({
        name: 'Logout Test',
        email: `logout_${runTag}@gmail.com`,
        password: tempPw,
        phone: '9800000099',
        role: 'buyer',
        isVerified: true,
        isAuthorized: true
      });
      createdUserIds.push(tempUser._id);
      const tempLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: tempUser.email, password: 'Password123!' });
      const tempToken = tempLogin.body.token;

      const logoutRes = await request(app)
        .post('/api/auth/logout')
        .set('Authorization', `Bearer ${tempToken}`);
      expect(logoutRes.statusCode).toBe(200);

      const afterLogout = await request(app)
        .get('/api/auth/profile')
        .set('Authorization', `Bearer ${tempToken}`);
      expect(afterLogout.statusCode).toBe(401);
    });

    it('prevents role privilege escalation through profile update', async () => {
      const res = await request(app)
        .put('/api/auth/profile')
        .set('Authorization', `Bearer ${customerAToken}`)
        .send({ name: 'Customer Gmail Updated', role: 'admin', isVerified: false });
      expect(res.statusCode).toBe(200);
      expect(res.body.role).toBe('buyer');
      expect(res.body.name).toBe('Customer Gmail Updated');
    });
  });

  describe('Phase 3-8: Full 4-Portal Workflow, Uploads, Orders, Proof & RBAC', () => {
    it('provisions second buyer, two farmers, two delivery agents, and verifies farmer via admin', async () => {
      const pw = await bcrypt.hash('Password123!', 12);
      const [custB, fA, fB] = await User.create([
        { name: 'Customer B', email: `custb_${runTag}@gmail.com`, password: pw, role: 'buyer', phone: '9800000002', isVerified: true, isAuthorized: true, accountStatus: 'Active' },
        { name: 'Farmer A', email: `farmera_${runTag}@gmail.com`, password: pw, role: 'farmer', farmName: 'Green Acres', phone: '9800000003', location: { district: 'Erode', state: 'Tamil Nadu' }, isVerified: true, isAuthorized: true, accountStatus: 'Active' },
        { name: 'Farmer B', email: `farmerb_${runTag}@gmail.com`, password: pw, role: 'farmer', farmName: 'Blue Valley', phone: '9800000004', location: { district: 'Coimbatore', state: 'Tamil Nadu' }, isVerified: true, isAuthorized: true, accountStatus: 'Active' }
      ]);
      farmerAUser = fA;
      farmerBUser = fB;
      createdUserIds.push(custB._id, fA._id, fB._id);

      const [logCB, logFA, logFB] = await Promise.all([
        request(app).post('/api/auth/login').send({ email: custB.email, password: 'Password123!' }),
        request(app).post('/api/auth/login').send({ email: fA.email, password: 'Password123!' }),
        request(app).post('/api/auth/login').send({ email: fB.email, password: 'Password123!' })
      ]);
      customerBToken = logCB.body.token;
      farmerAToken = logFA.body.token;
      farmerBToken = logFB.body.token;

      // Admin creates delivery personnel
      const delARes = await request(app)
        .post('/api/admin/delivery-personnel')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Delivery A', email: `deliva_${runTag}@gmail.com`, phone: '9800000005', password: 'Password123!', vehicleType: 'Van', vehicleNumber: 'TN33AA1111' });
      expect(delARes.statusCode).toBe(201);
      deliveryAUser = delARes.body.user;
      createdUserIds.push(deliveryAUser._id);

      const delBRes = await request(app)
        .post('/api/admin/delivery-personnel')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Delivery B', email: `delivb_${runTag}@gmail.com`, phone: '9800000006', password: 'Password123!' });
      expect(delBRes.statusCode).toBe(201);
      createdUserIds.push(delBRes.body.user._id);

      const [logDA, logDB] = await Promise.all([
        request(app).post('/api/auth/login').send({ email: `deliva_${runTag}@gmail.com`, password: 'Password123!' }),
        request(app).post('/api/auth/login').send({ email: `delivb_${runTag}@gmail.com`, password: 'Password123!' })
      ]);
      deliveryAToken = logDA.body.token;
      deliveryBToken = logDB.body.token;
    });

    it('manages categories, validates real image magic bytes, prevents IDOR on farmer products', async () => {
      // Admin creates category
      const catRes = await request(app)
        .post('/api/admin/categories')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: `Heritage Grains ${runTag}`, description: 'Traditional grains' });
      expect(catRes.statusCode).toBe(201);
      createdCategoryIds.push(catRes.body._id);

      // Farmer A uploads malicious fake PNG (XSS text with .png extension) -> must fail 400
      const maliciousRes = await request(app)
        .post('/api/products')
        .set('Authorization', `Bearer ${farmerAToken}`)
        .field('name', 'Bad Payload')
        .field('category', 'Vegetables')
        .field('price', '50')
        .field('quantity', '10')
        .attach('images', Buffer.from('<script>alert(1)</script>'), { filename: 'evil.png', contentType: 'image/png' });
      expect(maliciousRes.statusCode).toBe(400);

      // Farmer A uploads real PNG product image -> stored in MongoDB Media
      const goodProdRes = await request(app)
        .post('/api/products')
        .set('Authorization', `Bearer ${farmerAToken}`)
        .field('name', `Heirloom Tomatoes ${runTag}`)
        .field('category', 'Vegetables')
        .field('price', '100')
        .field('quantity', '20')
        .field('unit', 'kg')
        .field('location', 'Erode, TN')
        .attach('images', VALID_PNG_BUFFER, { filename: 'tomato.png', contentType: 'image/png' });

      expect(goodProdRes.statusCode).toBe(201);
      expect(goodProdRes.body.image).toMatch(/^\/api\/media\//);
      createdProductId = goodProdRes.body._id;
      createdProductIds.push(createdProductId);

      // Media endpoint returns actual PNG bytes
      const mediaRes = await request(app).get(goodProdRes.body.image);
      expect(mediaRes.statusCode).toBe(200);
      expect(mediaRes.headers['content-type']).toMatch(/image\/png/);

      // Second product for cancellation rollback check
      const prod2Res = await request(app)
        .post('/api/products')
        .set('Authorization', `Bearer ${farmerAToken}`)
        .send({ name: `Organic Tur Dal ${runTag}`, category: 'Grains', price: 150, quantity: 10, unit: 'kg', location: 'Erode, TN' });
      expect(prod2Res.statusCode).toBe(201);
      secondProductId = prod2Res.body._id;
      createdProductIds.push(secondProductId);

      // Farmer B cannot edit/restock/delete Farmer A's product
      const idorEdit = await request(app)
        .put(`/api/products/${createdProductId}`)
        .set('Authorization', `Bearer ${farmerBToken}`)
        .send({ price: 1 });
      expect(idorEdit.statusCode).toBe(403);

      const idorDelete = await request(app)
        .delete(`/api/products/${createdProductId}`)
        .set('Authorization', `Bearer ${farmerBToken}`);
      expect(idorDelete.statusCode).toBe(403);
    });

    it('enforces wishlist, idempotent orders, server-computed totals, stock deduction, cancel rollback, and signed Razorpay sandbox payment', async () => {
      // Wishlist add/get
      const wishAdd = await request(app)
        .post(`/api/auth/wishlist/${createdProductId}`)
        .set('Authorization', `Bearer ${customerAToken}`);
      expect(wishAdd.statusCode).toBe(200);
      expect(wishAdd.body.some((p) => (p._id || p) === createdProductId)).toBe(true);

      const idempKey = `idem_${runTag}`;
      const tamperedOrderPayload = {
        idempotencyKey: idempKey,
        items: [{ product: createdProductId, quantity: 2 }], // real subtotal = 200 -> + ₹50 delivery fee = 250
        totalAmount: 1, // Attempted price tampering
        paymentMethod: 'Online',
        paymentStatus: 'Completed', // Attempted fake payment confirmation
        shippingAddress: {
          recipientName: 'Customer A',
          mobileNumber: '9876543210',
          houseFlat: '42A',
          streetArea: 'Gandhi Road',
          city: 'Erode',
          district: 'Erode',
          state: 'Tamil Nadu',
          pincode: '638001'
        }
      };

      const orderRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customerAToken}`)
        .send(tamperedOrderPayload);
      expect(orderRes.statusCode).toBe(201);
      expect(orderRes.body.totalAmount).toBe(250);
      expect(orderRes.body.paymentStatus).toBe('Pending');
      placedOrderId = orderRes.body._id;
      createdOrderIds.push(placedOrderId);

      // Duplicate request with identical idempotencyKey returns original order without deducting stock twice
      const dupOrderRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customerAToken}`)
        .send(tamperedOrderPayload);
      expect(dupOrderRes.statusCode).toBe(200);
      expect(dupOrderRes.body._id).toBe(placedOrderId);

      const prodAfterOrder = await Product.findById(createdProductId);
      expect(prodAfterOrder.quantity).toBe(18);

      // Customer B cannot inspect Customer A's order
      const idorOrder = await request(app)
        .get(`/api/orders/${placedOrderId}`)
        .set('Authorization', `Bearer ${customerBToken}`);
      expect(idorOrder.statusCode).toBe(403);

      // Razorpay Sandbox order + signature verification
      const rzOrder = await request(app)
        .post('/api/orders/razorpay-order')
        .set('Authorization', `Bearer ${customerAToken}`)
        .send({ amount: 1, order_id: placedOrderId });
      expect(rzOrder.statusCode).toBe(200);
      expect(rzOrder.body.amount).toBe(25000); // Server used order.totalAmount * 100 paise!

      // Tampered signature must fail with 400
      const badPay = await request(app)
        .post('/api/orders/verify-payment')
        .set('Authorization', `Bearer ${customerAToken}`)
        .send({
          razorpay_order_id: rzOrder.body.id,
          razorpay_payment_id: rzOrder.body.sandboxPaymentId,
          razorpay_signature: 'invalid_forged_sig',
          order_id: placedOrderId
        });
      expect(badPay.statusCode).toBe(400);

      // Authentic server signature succeeds
      const goodPay = await request(app)
        .post('/api/orders/verify-payment')
        .set('Authorization', `Bearer ${customerAToken}`)
        .send({
          razorpay_order_id: rzOrder.body.id,
          razorpay_payment_id: rzOrder.body.sandboxPaymentId,
          razorpay_signature: rzOrder.body.sandboxSignature,
          order_id: placedOrderId
        });
      expect(goodPay.statusCode).toBe(200);

      // Test order cancellation & stock restoration
      const order2Res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${customerAToken}`)
        .send({
          items: [{ product: secondProductId, quantity: 4 }],
          paymentMethod: 'COD',
          shippingAddress: tamperedOrderPayload.shippingAddress
        });
      expect(order2Res.statusCode).toBe(201);
      cancelledOrderId = order2Res.body._id;
      createdOrderIds.push(cancelledOrderId);
      expect((await Product.findById(secondProductId)).quantity).toBe(6);

      const cancelRes = await request(app)
        .patch(`/api/orders/${cancelledOrderId}/cancel`)
        .set('Authorization', `Bearer ${customerAToken}`)
        .send({ reason: 'Changed mind' });
      expect(cancelRes.statusCode).toBe(200);
      expect(cancelRes.body.deliveryStatus).toBe('Cancelled');
      expect((await Product.findById(secondProductId)).quantity).toBe(10);
    });

    it('enforces farmer-delivery-proof-review-support-admin lifecycle without privilege bypass', async () => {
      // Customer cannot review before order is delivered
      const prematureReview = await request(app)
        .post(`/api/products/${createdProductId}/review`)
        .set('Authorization', `Bearer ${customerAToken}`)
        .send({ rating: 5, comment: 'Too early' });
      expect(prematureReview.statusCode).toBe(403);

      // Farmer B (unrelated) cannot update Farmer A's order
      const farmerBUpdate = await request(app)
        .patch(`/api/orders/${placedOrderId}/status`)
        .set('Authorization', `Bearer ${farmerBToken}`)
        .send({ deliveryStatus: 'Farmer Preparing' });
      expect(farmerBUpdate.statusCode).toBe(403);

      // Invalid transition Pending -> Delivered blocked for Farmer
      const invalidJump = await request(app)
        .patch(`/api/orders/${placedOrderId}/status`)
        .set('Authorization', `Bearer ${farmerAToken}`)
        .send({ deliveryStatus: 'Delivered' });
      expect(invalidJump.statusCode).toBe(400);

      // Farmer prepares & marks ready for pickup
      const prep = await request(app)
        .patch(`/api/orders/${placedOrderId}/status`)
        .set('Authorization', `Bearer ${farmerAToken}`)
        .send({ deliveryStatus: 'Farmer Preparing' });
      expect(prep.statusCode).toBe(200);

      const ready = await request(app)
        .patch(`/api/orders/${placedOrderId}/status`)
        .set('Authorization', `Bearer ${farmerAToken}`)
        .send({ deliveryStatus: 'Pickup Pending' });
      expect(ready.statusCode).toBe(200);

      // Delivery boy sees masked PII in available pickups
      const availRes = await request(app)
        .get('/api/delivery/orders')
        .set('Authorization', `Bearer ${deliveryAToken}`);
      expect(availRes.statusCode).toBe(200);
      const maskedItem = availRes.body.available.find((o) => o._id === placedOrderId);
      expect(maskedItem).toBeTruthy();
      expect(maskedItem.dropoffSummary).toBeDefined();
      expect(maskedItem.shippingAddress).toBeUndefined();

      // Delivery A accepts, tests decline, then re-accepts
      const accept1 = await request(app)
        .patch(`/api/delivery/orders/${placedOrderId}/accept`)
        .set('Authorization', `Bearer ${deliveryAToken}`);
      expect(accept1.statusCode).toBe(200);

      const reject1 = await request(app)
        .patch(`/api/delivery/orders/${placedOrderId}/reject`)
        .set('Authorization', `Bearer ${deliveryAToken}`)
        .send({ reason: 'Tire puncture' });
      expect(reject1.statusCode).toBe(200);

      const accept2 = await request(app)
        .patch(`/api/delivery/orders/${placedOrderId}/accept`)
        .set('Authorization', `Bearer ${deliveryAToken}`);
      expect(accept2.statusCode).toBe(200);

      // Other delivery partner (Delivery B) cannot tamper with Delivery A's assigned order
      const delivBStolen = await request(app)
        .patch(`/api/delivery/orders/${placedOrderId}/status`)
        .set('Authorization', `Bearer ${deliveryBToken}`)
        .send({ status: 'Picked Up' });
      expect(delivBStolen.statusCode).toBe(403);

      // Delivery A sequential transitions: Picked Up -> Out for Delivery
      const picked = await request(app)
        .patch(`/api/delivery/orders/${placedOrderId}/status`)
        .set('Authorization', `Bearer ${deliveryAToken}`)
        .send({ status: 'Picked Up' });
      expect(picked.statusCode).toBe(200);

      const out = await request(app)
        .patch(`/api/delivery/orders/${placedOrderId}/status`)
        .set('Authorization', `Bearer ${deliveryAToken}`)
        .send({ status: 'Out for Delivery' });
      expect(out.statusCode).toBe(200);

      // Marking Delivered without proof photo must fail (400)
      const noProofDeliver = await request(app)
        .patch(`/api/delivery/orders/${placedOrderId}/status`)
        .set('Authorization', `Bearer ${deliveryAToken}`)
        .send({ status: 'Delivered' });
      expect(noProofDeliver.statusCode).toBe(400);

      // Uploading valid PNG proof photo marks order Delivered & records proof timestamp
      const proofRes = await request(app)
        .post(`/api/delivery/orders/${placedOrderId}/proof`)
        .set('Authorization', `Bearer ${deliveryAToken}`)
        .field('note', 'Delivered directly at gate')
        .field('lat', '11.3410')
        .field('lng', '77.7172')
        .attach('proofImage', VALID_PNG_BUFFER, { filename: 'proof.png', contentType: 'image/png' });
      expect(proofRes.statusCode).toBe(200);
      expect(proofRes.body.order.deliveryStatus).toBe('Delivered');
      expect(proofRes.body.order.deliveryProof?.image).toMatch(/^\/api\/media\//);
      expect(proofRes.body.order.deliveryProof?.capturedAt).toBeTruthy();

      // Now Customer A submits verified purchase review
      const revRes = await request(app)
        .post(`/api/products/${createdProductId}/review`)
        .set('Authorization', `Bearer ${customerAToken}`)
        .send({ rating: 5, comment: 'Crisp and fresh harvest!' });
      expect(revRes.statusCode).toBe(200);
      expect(revRes.body.averageRating).toBe(5);

      // Customer submits support ticket & Admin replies
      const tkRes = await request(app)
        .post('/api/support')
        .set('Authorization', `Bearer ${customerAToken}`)
        .send({ subject: `Packaging Feedback ${runTag}`, category: 'Order Issue', orderId: placedOrderId, message: 'Great box!' });
      expect(tkRes.statusCode).toBe(201);
      createdTicketIds.push(tkRes.body._id);

      const tkReply = await request(app)
        .patch(`/api/admin/tickets/${tkRes.body._id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'Resolved', adminReply: 'Thank you for your feedback!' });
      expect(tkReply.statusCode).toBe(200);
      expect(tkReply.body.status).toBe('Resolved');

      // Admin stats & Farmer stats return genuine DB metrics
      const [adminStats, farmerStats] = await Promise.all([
        request(app).get('/api/admin/stats').set('Authorization', `Bearer ${adminToken}`),
        request(app).get('/api/admin/farmer-stats').set('Authorization', `Bearer ${farmerAToken}`)
      ]);
      expect(adminStats.statusCode).toBe(200);
      expect(adminStats.body.totalProducts).toBeGreaterThanOrEqual(2);
      expect(adminStats.body.totalReviews).toBeGreaterThanOrEqual(1);
      expect(farmerStats.statusCode).toBe(200);
      expect(farmerStats.body.totalRevenue).toBeGreaterThanOrEqual(200);
    });
  });
});
