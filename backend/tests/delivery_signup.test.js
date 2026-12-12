import net from 'node:net';
import request from 'supertest';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { app, server } from '../server.js';
import User from '../models/User.js';
import OTP from '../models/OTP.js';

function startLocalSmtpServer() {
  const sentEmails = [];

  const smtpServer = net.createServer((socket) => {
    let buffer = '';
    let inData = false;
    let currentMail = { to: '', data: '' };
    let authStage = 0;

    socket.write('220 localhost ESMTP FarmConnectDeliveryTest\r\n');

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
          currentMail.to = (match ? match[1] : line.slice(8)).trim().toLowerCase();
          socket.write('250 2.1.5 Ok\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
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

describe('Delivery Partner Self-Signup, OTP Verification & Admin Approval Workflow', () => {
  let smtp;
  const runTag = Date.now();
  const createdUserIds = [];
  const createdEmails = [];

  const envBackup = {
    EMAIL_HOST: process.env.EMAIL_HOST,
    EMAIL_PORT: process.env.EMAIL_PORT,
    EMAIL_USER: process.env.EMAIL_USER,
    EMAIL_PASS: process.env.EMAIL_PASS,
    SENDGRID_API_KEY: process.env.SENDGRID_API_KEY,
    RESEND_API_KEY: process.env.RESEND_API_KEY
  };

  let adminToken;
  let customerToken;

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
    process.env.EMAIL_USER = 'smtp-delivery-test';
    process.env.EMAIL_PASS = 'smtp-delivery-pass';

    const pwHash = await bcrypt.hash('Password123!', 12);

    const adminUser = await User.create({
      name: 'Fleet Admin',
      email: `fleet_admin_${runTag}@gmail.com`,
      password: pwHash,
      phone: `981${String(runTag).slice(-7)}`,
      role: 'admin',
      isVerified: true,
      isAuthorized: true,
      accountStatus: 'Active'
    });
    createdUserIds.push(adminUser._id);

    const normalCustomer = await User.create({
      name: 'Fleet Customer',
      email: `fleet_cust_${runTag}@gmail.com`,
      password: pwHash,
      phone: `982${String(runTag).slice(-7)}`,
      role: 'buyer',
      isVerified: true,
      isAuthorized: true,
      accountStatus: 'Active'
    });
    createdUserIds.push(normalCustomer._id);

    const [adminRes, custRes] = await Promise.all([
      request(app).post('/api/auth/login').send({ email: adminUser.email, password: 'Password123!', portal: 'admin' }),
      request(app).post('/api/auth/login').send({ email: normalCustomer.email, password: 'Password123!', portal: 'customer' })
    ]);

    adminToken = adminRes.body.token;
    customerToken = custRes.body.token;
  }, 30000);

  afterAll(async () => {
    process.env.EMAIL_HOST = envBackup.EMAIL_HOST;
    process.env.EMAIL_PORT = envBackup.EMAIL_PORT;
    process.env.EMAIL_USER = envBackup.EMAIL_USER;
    process.env.EMAIL_PASS = envBackup.EMAIL_PASS;
    process.env.SENDGRID_API_KEY = envBackup.SENDGRID_API_KEY;
    process.env.RESEND_API_KEY = envBackup.RESEND_API_KEY;

    await User.deleteMany({
      $or: [{ _id: { $in: createdUserIds } }, { email: { $in: createdEmails } }]
    });
    await OTP.deleteMany({ email: { $in: createdEmails } });

    if (smtp) await smtp.close();
    await mongoose.connection.close();
    server.close();
  });

  it('keeps /api/auth/register closed for delivery role and blocks role escalation on /delivery-register', async () => {
    const pubRes = await request(app).post('/api/auth/register').send({
      firstName: 'Bypass',
      lastName: 'Driver',
      email: `bypass_${runTag}@gmail.com`,
      password: 'Password123!',
      role: 'delivery'
    });
    expect(pubRes.statusCode).toBe(403);

    const escRes = await request(app).post('/api/auth/delivery-register').send({
      firstName: 'Escalated',
      lastName: 'Admin',
      email: `escalate_${runTag}@gmail.com`,
      phone: `983${String(runTag).slice(-7)}`,
      address: '12 Anna Salai, Erode',
      district: 'Erode',
      vehicleType: 'Two-Wheeler',
      vehicleNumber: 'TN33AA1111',
      password: 'Password123!',
      confirmPassword: 'Password123!',
      role: 'admin'
    });
    expect(escRes.statusCode).toBe(403);
  });

  it('completes real Delivery Boy OTP signup -> Pending Admin Approval -> Admin Approve -> Delivery login', async () => {
    const email = `driver.approve.${runTag}@gmail.com`;
    const phone = `984${String(runTag).slice(-7)}`;
    createdEmails.push(email);

    // 1. Submit signup form with requireOtp so full email flow runs
    const signupRes = await request(app).post('/api/auth/delivery-register').send({
      firstName: 'Karthik',
      lastName: 'Raja',
      email,
      phone,
      address: '45 Mettur Road, Ward 12',
      district: 'Erode',
      state: 'Tamil Nadu',
      serviceZone: 'Erode Central',
      vehicleType: 'Two-Wheeler',
      vehicleNumber: 'tn33xy7890',
      password: 'DriverPass!1',
      confirmPassword: 'DriverPass!1',
      requireOtp: true
    });

    expect(signupRes.statusCode).toBe(201);
    expect(signupRes.body.requiresOtp).toBe(true);
    expect(signupRes.body.role).toBe('delivery');
    expect(signupRes.body.otp).toBeUndefined();

    // User document is NOT persisted before OTP verification completes
    const preOtpUser = await User.findOne({ email });
    expect(preOtpUser).toBeNull();

    // 2. Verify wrong OTP fails without creating account
    const badOtpRes = await request(app).post('/api/auth/verify-otp').send({
      email,
      otp: '000000'
    });
    expect(badOtpRes.statusCode).toBe(400);

    // 3. Extract real 6-digit OTP from local SMTP email & verify
    const mail = smtp.sentEmails.find((m) => m.to === email);
    expect(mail).toBeTruthy();
    const realOtp = extractOtpFromEmail(mail.data);
    expect(realOtp).toMatch(/^\d{6}$/);

    const verifyRes = await request(app).post('/api/auth/verify-otp').send({
      email,
      otp: realOtp
    });
    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.body.pendingApproval).toBe(true);
    expect(verifyRes.body.token).toBeUndefined();
    expect(verifyRes.body.result.role).toBe('delivery');
    expect(verifyRes.body.result.isVerified).toBe(true);
    expect(verifyRes.body.result.isAuthorized).toBe(false);
    expect(verifyRes.body.result.accountStatus).toBe('Pending');
    createdUserIds.push(verifyRes.body.result._id);

    // 4. Duplicate email or mobile registration must be rejected
    const dupPhoneRes = await request(app).post('/api/auth/delivery-register').send({
      firstName: 'Duplicate',
      lastName: 'Phone',
      email: `other.${runTag}@gmail.com`,
      phone,
      address: '90 Perundurai Road',
      district: 'Erode',
      vehicleType: 'Two-Wheeler',
      vehicleNumber: 'TN33ZZ9999',
      password: 'DriverPass!1',
      confirmPassword: 'DriverPass!1'
    });
    expect(dupPhoneRes.statusCode).toBe(400);

    // 5. Pending delivery partner cannot log in before Admin approval
    const pendingLogin = await request(app).post('/api/auth/login').send({
      email,
      password: 'DriverPass!1',
      portal: 'delivery'
    });
    expect(pendingLogin.statusCode).toBe(403);
    expect(pendingLogin.body.message).toMatch(/Pending Admin Approval/i);

    // 6. Non-admin customer cannot approve delivery partner
    const nonAdminReview = await request(app)
      .patch(`/api/admin/delivery-personnel/${verifyRes.body.result._id}/review`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ action: 'approve' });
    expect(nonAdminReview.statusCode).toBe(403);

    // 7. Admin approves the delivery application
    const approveRes = await request(app)
      .patch(`/api/admin/delivery-personnel/${verifyRes.body.result._id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'approve' });
    expect(approveRes.statusCode).toBe(200);
    expect(approveRes.body.user.accountStatus).toBe('Active');
    expect(approveRes.body.user.isAuthorized).toBe(true);

    // 8. Approved delivery partner can now log in & access /api/delivery/orders
    const loginRes = await request(app).post('/api/auth/login').send({
      email,
      password: 'DriverPass!1',
      portal: 'delivery'
    });
    expect(loginRes.statusCode).toBe(200);
    expect(loginRes.body.token).toBeTruthy();

    const fleetOrdersRes = await request(app)
      .get('/api/delivery/orders')
      .set('Authorization', `Bearer ${loginRes.body.token}`);
    expect(fleetOrdersRes.statusCode).toBe(200);
  });

  it('blocks login after Admin rejects a pending delivery application', async () => {
    const email = `driver.reject.${runTag}@gmail.com`;
    const phone = `985${String(runTag).slice(-7)}`;
    createdEmails.push(email);

    const regRes = await request(app).post('/api/auth/delivery-register').send({
      firstName: 'Rejected',
      lastName: 'Applicant',
      email,
      phone,
      address: '22 Gobichettipalayam Road',
      district: 'Erode',
      vehicleType: 'Bicycle / EV',
      vehicleNumber: '',
      password: 'DriverPass!2',
      confirmPassword: 'DriverPass!2'
    });
    expect(regRes.statusCode).toBe(201);
    expect(regRes.body.pendingApproval).toBe(true);
    expect(regRes.body.token).toBeUndefined();
    createdUserIds.push(regRes.body.result._id);

    const rejectRes = await request(app)
      .patch(`/api/admin/delivery-personnel/${regRes.body.result._id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'reject', reason: 'Unserviceable PIN code' });
    expect(rejectRes.statusCode).toBe(200);
    expect(rejectRes.body.user.accountStatus).toBe('Suspended');
    expect(rejectRes.body.user.isAuthorized).toBe(false);
    expect(rejectRes.body.user.deliveryDetails?.rejectionReason).toBe('Unserviceable PIN code');

    const blockedLogin = await request(app).post('/api/auth/login').send({
      email,
      password: 'DriverPass!2',
      portal: 'delivery'
    });
    expect(blockedLogin.statusCode).toBe(403);
  });
});
