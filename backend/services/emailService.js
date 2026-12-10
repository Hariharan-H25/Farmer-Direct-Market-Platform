import nodemailer from 'nodemailer';
import dns from 'node:dns/promises';

const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;

// Common disposable email domains to block spam/bot accounts while allowing personal Gmail/Outlook/Yahoo/etc.
const BLOCKED_DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'guerrillamail.com',
  'guerrillamailblock.com',
  'sharklasers.com',
  'tempmail.com',
  'temp-mail.org',
  'tempmailo.com',
  '10minutemail.com',
  'throwawaymail.com',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
  'trashmail.com',
  'dispostable.com',
  'fakeinbox.com',
  'getnada.com',
  'maildrop.cc',
  'burnermail.io',
  'emailondeck.com',
  'mintemail.com',
  'moakt.com'
]);

const PLACEHOLDER_SECRET_PATTERNS = [
  /^your[_-]/i,
  /^replace[_-]?with/i,
  /^placeholder/i,
  /^changeme/i,
  /^example/i,
  /^enter[_-]/i,
  /^re_?your_/i,
  /^sg\.your_/i,
  /^<[^>]+>$/,
  /@example\.(com|org|net)$/i,
  /^(?:123456789|12345678|123456|00000000|password|app[_-]?password|google[_-]?app[_-]?password|sample|dummy)$/i
];

export const isPlaceholderCredential = (value) => {
  if (!value || typeof value !== 'string') return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  if (
    lower === 'your_email@gmail.com' ||
    lower === 'your_gmail@gmail.com' ||
    lower === 'your_app_password' ||
    lower === 'your_16_char_app_password' ||
    lower === 'no-reply@farmconnect.com' ||
    lower.includes('your_email@') ||
    lower.includes('your_gmail@')
  ) {
    return true;
  }
  return PLACEHOLDER_SECRET_PATTERNS.some((re) => re.test(trimmed));
};

export const isValidGmailAppPassword = (rawPass) => {
  if (!rawPass || typeof rawPass !== 'string' || isPlaceholderCredential(rawPass)) return false;
  const normalized = normalizeSmtpPassword(rawPass, true);
  return /^[a-z0-9]{16}$/i.test(normalized);
};

export const validateEmailEnvironment = () => {
  const emailHost = process.env.EMAIL_HOST ? process.env.EMAIL_HOST.trim() : '';
  const emailService = process.env.EMAIL_SERVICE ? process.env.EMAIL_SERVICE.trim() : '';
  const emailUser = process.env.EMAIL_USER ? process.env.EMAIL_USER.trim() : '';
  const rawPass = process.env.EMAIL_PASS || '';
  const emailFrom = process.env.EMAIL_FROM ? process.env.EMAIL_FROM.trim() : '';
  const gmailMode = isGmailTransportConfig(emailHost, emailService);

  const missing = [];
  const warnings = [];

  if (!emailUser || isPlaceholderCredential(emailUser)) missing.push('EMAIL_USER');
  if (!rawPass || isPlaceholderCredential(rawPass)) missing.push('EMAIL_PASS');

  if (gmailMode) {
    if (!emailService) warnings.push('EMAIL_SERVICE should be set to "gmail"');
    if (!emailHost) warnings.push('EMAIL_HOST should be set to "smtp.gmail.com"');
    if (rawPass && !isPlaceholderCredential(rawPass) && !isValidGmailAppPassword(rawPass)) {
      warnings.push('EMAIL_PASS does not match a 16-character Google App Password format (requires 2-Step Verification App Password, not normal Gmail password)');
    }
  }
  if (!emailFrom || isPlaceholderCredential(emailFrom)) {
    warnings.push('EMAIL_FROM is unset or placeholder; defaulting to verified EMAIL_USER');
  }

  return {
    configured: isEmailConfigured(),
    gmailMode,
    missing,
    warnings
  };
};

export const isGmailTransportConfig = (host = '', service = '') => {
  const cleanHost = String(host || '').trim().toLowerCase();
  const cleanService = String(service || '').trim().toLowerCase();
  if (cleanHost) {
    return cleanHost === 'smtp.gmail.com' || cleanHost.endsWith('.gmail.com');
  }
  return cleanService === 'gmail';
};

export const normalizeSmtpPassword = (rawPass, isGmail = false) => {
  if (!rawPass || typeof rawPass !== 'string') return '';
  const trimmed = rawPass.trim();
  // Google displays 16-character App Passwords in 4-character space-separated groups
  return isGmail ? trimmed.replace(/\s+/g, '') : trimmed;
};

export const resolveSmtpSecure = (port, rawSecure = process.env.EMAIL_SECURE) => {
  if (typeof rawSecure === 'string') {
    const val = rawSecure.trim().toLowerCase();
    if (val === 'true' || val === '1') return true;
    if (val === 'false' || val === '0') return false;
  } else if (typeof rawSecure === 'boolean') {
    return rawSecure;
  }
  return Number(port) === 465;
};

const getSmtpTimeoutOptions = () => ({
  connectionTimeout: Number(process.env.EMAIL_CONNECTION_TIMEOUT_MS) || 10000,
  greetingTimeout: Number(process.env.EMAIL_GREETING_TIMEOUT_MS) || 10000,
  socketTimeout: Number(process.env.EMAIL_SOCKET_TIMEOUT_MS) || 15000
});

/**
 * Validates email syntax and checks domain MX records (does NOT assume mailbox exists from MX alone).
 */
export const validateEmailAndDomain = async (rawEmail) => {
  if (!rawEmail || typeof rawEmail !== 'string') {
    return { valid: false, message: 'Email address is required.' };
  }

  const email = rawEmail.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_REGEX.test(email)) {
    return { valid: false, message: 'Please enter a valid email address format (e.g., name@gmail.com).' };
  }

  const domain = email.split('@')[1];
  if (!domain || domain.includes('..') || domain.startsWith('-') || domain.endsWith('-')) {
    return { valid: false, message: 'Email domain format is invalid.' };
  }

  if (BLOCKED_DISPOSABLE_DOMAINS.has(domain)) {
    return { valid: false, message: 'Disposable email addresses are not allowed. Please use a valid personal or business email.' };
  }

  // Skip live DNS MX lookup in automated unit test environment for example.com / test.com
  if (process.env.NODE_ENV === 'test') {
    return { valid: true, email, domain };
  }

  try {
    const mxRecords = await Promise.race([
      dns.resolveMx(domain),
      new Promise((_, reject) => setTimeout(() => reject(new Error('DNS_TIMEOUT')), 3000))
    ]);

    if (!mxRecords || mxRecords.length === 0) {
      return { valid: false, message: `The email domain "${domain}" cannot receive emails (no MX records found).` };
    }
  } catch (err) {
    if (err.code === 'ENOTFOUND' || err.code === 'ENODATA' || err.code === 'ESERVFAIL') {
      return { valid: false, message: `Email domain "${domain}" does not exist or cannot receive mail.` };
    }
    // On transient DNS timeout, let SMTP verification be the authoritative check
  }

  return { valid: true, email, domain };
};

// Configure transporter using env variables (never hardcodes secrets)
export const createTransporter = () => {
  const timeoutOpts = getSmtpTimeoutOptions();

  // 1. SendGrid SMTP
  if (!isPlaceholderCredential(process.env.SENDGRID_API_KEY)) {
    return nodemailer.createTransport({
      host: 'smtp.sendgrid.net',
      port: 587,
      secure: false,
      auth: {
        user: 'apikey',
        pass: process.env.SENDGRID_API_KEY.trim()
      },
      ...timeoutOpts
    });
  }

  // 2. Resend SMTP
  if (!isPlaceholderCredential(process.env.RESEND_API_KEY)) {
    return nodemailer.createTransport({
      host: 'smtp.resend.com',
      port: 465,
      secure: true,
      auth: {
        user: 'resend',
        pass: process.env.RESEND_API_KEY.trim()
      },
      ...timeoutOpts
    });
  }

  const emailUser = !isPlaceholderCredential(process.env.EMAIL_USER) ? process.env.EMAIL_USER.trim() : '';
  const rawPass = !isPlaceholderCredential(process.env.EMAIL_PASS) ? process.env.EMAIL_PASS : '';
  const emailHost = process.env.EMAIL_HOST ? process.env.EMAIL_HOST.trim() : '';
  const emailService = process.env.EMAIL_SERVICE ? process.env.EMAIL_SERVICE.trim() : '';

  // 3. Explicit SMTP Host (supports Gmail smtp.gmail.com and custom local/cloud SMTP)
  if (emailHost && emailUser && rawPass) {
    const port = Number(process.env.EMAIL_PORT) || 587;
    const secure = resolveSmtpSecure(port, process.env.EMAIL_SECURE);
    const gmailMode = isGmailTransportConfig(emailHost, emailService);
    const normalizedPass = normalizeSmtpPassword(rawPass, gmailMode);
    if (!normalizedPass) return null;

    const isLocalHost = emailHost === '127.0.0.1' || emailHost === 'localhost';
    return nodemailer.createTransport({
      host: emailHost,
      port,
      secure,
      ...(gmailMode && !secure ? { requireTLS: true } : {}),
      auth: {
        user: emailUser,
        pass: normalizedPass
      },
      ...(isLocalHost ? { tls: { rejectUnauthorized: false } } : { tls: { minVersion: 'TLSv1.2' } }),
      ...timeoutOpts
    });
  }

  // 4. Gmail or service-based SMTP (defaults to Gmail when EMAIL_USER & EMAIL_PASS are valid)
  if (emailUser && rawPass) {
    const chosenService = emailService || 'gmail';
    const gmailMode = isGmailTransportConfig('', chosenService) || emailUser.toLowerCase().endsWith('@gmail.com');
    const normalizedPass = normalizeSmtpPassword(rawPass, gmailMode);
    if (!normalizedPass) return null;

    return nodemailer.createTransport({
      service: chosenService,
      auth: {
        user: emailUser,
        pass: normalizedPass
      },
      tls: { minVersion: 'TLSv1.2' },
      ...timeoutOpts
    });
  }

  return null;
};

const resolveFromAddress = (displayName = 'FarmConnect Security') => {
  const configuredFrom = process.env.EMAIL_FROM ? process.env.EMAIL_FROM.trim() : '';
  if (configuredFrom && !isPlaceholderCredential(configuredFrom)) {
    return configuredFrom;
  }
  const configuredUser =
    process.env.EMAIL_USER && !isPlaceholderCredential(process.env.EMAIL_USER)
      ? process.env.EMAIL_USER.trim()
      : 'no-reply@farmconnect.com';
  return `"${displayName}" <${configuredUser}>`;
};

export const isEmailConfigured = () => Boolean(createTransporter());

export const verifyEmailTransport = async () => {
  const transporter = createTransporter();
  if (!transporter) {
    return {
      ok: false,
      error: 'PROVIDER_NOT_CONFIGURED',
      message: 'Email delivery is not configured on the server. Set EMAIL_USER and EMAIL_PASS in backend/.env.'
    };
  }
  try {
    await transporter.verify();
    return { ok: true, message: 'SMTP transport connection verified.' };
  } catch (err) {
    return {
      ok: false,
      error: err.code === 'EAUTH' ? 'EMAIL_AUTH_FAILED' : 'SMTP_VERIFY_FAILED',
      message: `SMTP connection failed: ${err.message}`
    };
  }
};

const dispatchMail = async (mailOptions) => {
  const transporter = createTransporter();
  if (!transporter) {
    return {
      success: false,
      error: 'PROVIDER_NOT_CONFIGURED',
      message: 'Email delivery is not configured on the server. Please set EMAIL_USER and EMAIL_PASS (or SENDGRID_API_KEY / RESEND_API_KEY).'
    };
  }

  try {
    const info = await transporter.sendMail(mailOptions);

    if (Array.isArray(info.rejected) && info.rejected.length > 0) {
      return {
        success: false,
        error: 'RECIPIENT_REJECTED',
        message: `Email address was rejected by the mail server (${info.rejected.join(', ')}). Please verify the email exists.`
      };
    }

    if (Array.isArray(info.accepted) && info.accepted.length === 0) {
      return {
        success: false,
        error: 'DELIVERY_FAILED',
        message: 'Mail server did not accept the recipient address for delivery.'
      };
    }

    return { success: true, messageId: info.messageId, response: info.response };
  } catch (error) {
    const msg = error.message || '';
    const isBounce = error.responseCode === 550 || error.responseCode === 553 || /user unknown|no such user|recipient|mailbox/i.test(msg);
    const isAuthError =
      error.code === 'EAUTH' ||
      error.responseCode === 535 ||
      /invalid login|username and password not accepted|authentication failed/i.test(msg);
    const isConnTimeout = /ETIMEDOUT|ECONNREFUSED|ECONNRESET|timeout/i.test(`${error.code || ''} ${msg}`);

    return {
      success: false,
      error: isBounce ? 'BOUNCED_EMAIL' : isAuthError ? 'EMAIL_AUTH_FAILED' : isConnTimeout ? 'SMTP_CONNECTION_FAILED' : 'DELIVERY_FAILED',
      message: isBounce
        ? 'Email delivery bounced: the recipient mailbox could not be reached or does not exist.'
        : isAuthError
          ? 'Email server authentication failed. Verify EMAIL_USER and your 16-character Gmail App Password (ensure Google 2-Step Verification is enabled).'
          : isConnTimeout
            ? 'Email server connection timed out. Verify EMAIL_HOST, EMAIL_PORT, and EMAIL_SECURE settings.'
            : `Failed to deliver email: ${msg}`
    };
  }
};

export const sendOrderEmail = async (toEmail, subject, contentHtml) => {
  try {
    if (!toEmail) return;
    const result = await dispatchMail({
      from: resolveFromAddress('FarmConnect Marketplace'),
      to: toEmail,
      subject,
      html: contentHtml
    });
    if (result.success) {
      console.log(`✉️ Order notification email sent to ${toEmail} (MessageId: ${result.messageId})`);
    } else {
      console.warn(`[Email Service Notice] ${result.message}`);
    }
  } catch (error) {
    console.error(`❌ Order email delivery error: ${error.message}`);
  }
};

export const sendOrderConfirmationEmail = async (order, customerEmail) => {
  if (!customerEmail) return;

  const itemsList = order.items.map(item =>
    `<li><strong>${item.product?.name || 'Product'}</strong> - Qty: ${item.quantity} × ₹${item.price} = ₹${item.quantity * item.price}</li>`
  ).join('');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 24px; color: #1a202c; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
      <h2 style="color: #0F5A32; margin-top: 0;">🎉 Order Confirmation - FarmConnect</h2>
      <p>Thank you for buying directly from verified Indian farmers!</p>
      <div style="background: #f7fafc; padding: 16px; border-radius: 8px; margin: 16px 0;">
        <p style="margin: 4px 0;"><strong>Order ID:</strong> #${order._id}</p>
        <p style="margin: 4px 0;"><strong>Total Amount:</strong> ₹${order.totalAmount}</p>
        <p style="margin: 4px 0;"><strong>Payment Method:</strong> ${order.paymentMethod}</p>
        <p style="margin: 4px 0;"><strong>Delivery Status:</strong> ${order.deliveryStatus || 'Pending'}</p>
      </div>
      <h3>Items Ordered:</h3>
      <ul style="padding-left: 20px; line-height: 1.6;">${itemsList}</ul>
      <p style="margin-top: 24px; font-size: 12px; color: #718096; border-top: 1px solid #edf2f7; padding-top: 12px;">
        FarmConnect Platform &bull; Empowering Local Agriculture
      </p>
    </div>
  `;

  await sendOrderEmail(customerEmail, `FarmConnect Order Confirmation #${order._id}`, html);
};

export const sendOrderStatusUpdateEmail = async (order, customerEmail, newStatus) => {
  if (!customerEmail) return;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 24px; color: #1a202c; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
      <h2 style="color: #0F5A32; margin-top: 0;">📦 Order Status Update - #${order._id}</h2>
      <p>Your order status has been updated to: <strong style="color: #059669; font-size: 16px;">${newStatus}</strong></p>
      <p><strong>Total Amount:</strong> ₹${order.totalAmount}</p>
      <p style="margin-top: 16px;">You can track real-time delivery status and route directly in your FarmConnect orders dashboard.</p>
      <p style="margin-top: 24px; font-size: 12px; color: #718096; border-top: 1px solid #edf2f7; padding-top: 12px;">
        FarmConnect Platform &bull; Connecting Farmers Directly to Consumers
      </p>
    </div>
  `;

  await sendOrderEmail(customerEmail, `FarmConnect Order Update: ${newStatus} (#${order._id})`, html);
};

export const sendVerificationOTPEmail = async (toEmail, otp, recipientName = 'User') => {
  if (!toEmail) {
    return { success: false, error: 'MISSING_RECIPIENT', message: 'Recipient email address is required.' };
  }

  const safeName = String(recipientName).replace(/[<>]/g, '');
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; padding: 32px 24px; color: #1f2937; max-width: 560px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e5e7eb; border-radius: 16px;">
      <div style="text-align: center; margin-bottom: 24px;">
        <h1 style="color: #0F5A32; font-size: 26px; font-weight: 800; margin: 0; letter-spacing: -0.5px;">Farm<span style="color: #1f2937;">Connect</span></h1>
        <p style="color: #6b7280; font-size: 13px; margin: 4px 0 0 0;">Direct Farmer-to-Consumer Marketplace</p>
      </div>

      <div style="background: linear-gradient(135deg, #f0fdf4 0%, #ecfdf5 100%); border: 1px solid #bbf7d0; border-radius: 12px; padding: 24px 20px; text-align: center; margin-bottom: 24px;">
        <p style="font-size: 14px; color: #166534; font-weight: 600; margin: 0 0 8px 0;">Hello ${safeName},</p>
        <p style="font-size: 13px; color: #374151; margin: 0 0 16px 0;">Your FarmConnect registration verification code is:</p>
        <div style="display: inline-block; background: #ffffff; border: 2px dashed #0F5A32; border-radius: 12px; padding: 12px 36px; letter-spacing: 8px; font-size: 32px; font-weight: 800; color: #0F5A32; font-family: monospace;">
          ${otp}
        </div>
        <p style="font-size: 12px; color: #6b7280; margin: 16px 0 0 0;">This code expires in <strong>5 minutes</strong> (max 5 attempts). Never share this code with anyone.</p>
      </div>

      <div style="font-size: 12px; color: #9ca3af; text-align: center; line-height: 1.5; border-top: 1px solid #f3f4f6; padding-top: 16px;">
        <p style="margin: 0;">If you did not request this verification code, please ignore this email.</p>
        <p style="margin: 4px 0 0 0;">&copy; ${new Date().getFullYear()} FarmConnect India &bull; Empowering Local Agriculture</p>
      </div>
    </div>
  `;

  return dispatchMail({
    from: resolveFromAddress('FarmConnect Security'),
    to: toEmail,
    subject: 'Your FarmConnect Verification Code (Expires in 5 Minutes)',
    html
  });
};

export const sendPasswordResetOTPEmail = async (toEmail, otp, recipientName = 'User') => {
  if (!toEmail) {
    return { success: false, error: 'MISSING_RECIPIENT', message: 'Recipient email address is required.' };
  }

  const safeName = String(recipientName).replace(/[<>]/g, '');
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; padding: 32px 24px; color: #1f2937; max-width: 560px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e5e7eb; border-radius: 16px;">
      <div style="text-align: center; margin-bottom: 24px;">
        <h1 style="color: #0F5A32; font-size: 26px; font-weight: 800; margin: 0;">Farm<span style="color: #1f2937;">Connect</span></h1>
        <p style="color: #6b7280; font-size: 13px; margin: 4px 0 0 0;">Password Reset Request</p>
      </div>
      <div style="background: #fff7ed; border: 1px solid #fed7aa; border-radius: 12px; padding: 24px 20px; text-align: center; margin-bottom: 24px;">
        <p style="font-size: 14px; color: #9a3412; font-weight: 600; margin: 0 0 8px 0;">Hello ${safeName},</p>
        <p style="font-size: 13px; color: #374151; margin: 0 0 16px 0;">Use the verification code below to reset your FarmConnect password:</p>
        <div style="display: inline-block; background: #ffffff; border: 2px dashed #ea580c; border-radius: 12px; padding: 12px 36px; letter-spacing: 8px; font-size: 32px; font-weight: 800; color: #ea580c; font-family: monospace;">
          ${otp}
        </div>
        <p style="font-size: 12px; color: #6b7280; margin: 16px 0 0 0;">Valid for <strong>5 minutes</strong>. If you did not request a password reset, ignore this email and keep your account secure.</p>
      </div>
    </div>
  `;

  return dispatchMail({
    from: resolveFromAddress('FarmConnect Security'),
    to: toEmail,
    subject: 'FarmConnect Password Reset Verification Code',
    html
  });
};
