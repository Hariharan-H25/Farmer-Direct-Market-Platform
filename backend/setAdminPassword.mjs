import path from 'path';
import readline from 'readline';
import { fileURLToPath, pathToFileURL } from 'url';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import User from './models/User.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Updates an existing Admin account password using bcrypt cost 12
 * while preserving role, profile fields, and all other admin accounts.
 */
export const updateAdminPasswordInDb = async ({
  email = 'nhariharan757@gmail.com',
  newPassword,
  userModel = User
}) => {
  if (!email || typeof email !== 'string') {
    throw new Error('Admin email is required.');
  }
  if (typeof newPassword !== 'string' || newPassword.length < 6) {
    throw new Error('New password must be at least 6 characters long.');
  }

  const normalizedEmail = email.trim().toLowerCase();
  const adminUser = await userModel.findOne({ email: normalizedEmail });
  if (!adminUser) {
    throw new Error(`Admin account not found for ${normalizedEmail}.`);
  }
  if (adminUser.role !== 'admin') {
    throw new Error(`Refusing update: ${normalizedEmail} has role "${adminUser.role}", not "admin".`);
  }

  const hashedPassword = await bcrypt.hash(newPassword, 12);
  adminUser.password = hashedPassword;
  adminUser.isVerified = true;
  adminUser.isAuthorized = true;
  adminUser.accountStatus = 'Active';
  adminUser.tokenVersion = (adminUser.tokenVersion || 0) + 1;
  await adminUser.save();

  return {
    id: adminUser._id.toString(),
    email: adminUser.email,
    name: adminUser.name,
    role: adminUser.role,
    isVerified: adminUser.isVerified
  };
};

const promptHidden = (label) =>
  new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    stdout.write(label);

    if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
      const rl = readline.createInterface({ input: stdin, output: stdout, terminal: false });
      rl.once('line', (line) => {
        rl.close();
        resolve(line);
      });
      rl.once('error', reject);
      return;
    }

    let value = '';
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(Boolean(wasRaw));
      stdin.pause();
    };

    const onData = (ch) => {
      for (const char of ch) {
        if (char === '\r' || char === '\n') {
          cleanup();
          stdout.write('\n');
          resolve(value);
          return;
        }
        if (char === '\u0003') {
          cleanup();
          stdout.write('\nCancelled.\n');
          process.exit(1);
        }
        if (char === '\u007f' || char === '\b') {
          if (value.length > 0) {
            value = value.slice(0, -1);
            stdout.write('\b \b');
          }
          continue;
        }
        if (char >= ' ') {
          value += char;
          stdout.write('*');
        }
      }
    };

    stdin.on('data', onData);
  });

const runCli = async () => {
  dotenv.config({ path: path.join(__dirname, '.env') });

  const emailArgIdx = process.argv.indexOf('--email');
  const targetEmail =
    emailArgIdx !== -1 && process.argv[emailArgIdx + 1]
      ? process.argv[emailArgIdx + 1].trim().toLowerCase()
      : 'nhariharan757@gmail.com';

  const mongoUri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/farmconnect_v2';
  await mongoose.connect(mongoUri);

  try {
    const existing = await User.findOne({ email: targetEmail }).select('name email role isVerified');
    if (!existing || existing.role !== 'admin') {
      console.error(`Error: Verified admin account "${targetEmail}" was not found.`);
      process.exitCode = 1;
      return;
    }

    console.log(`Target Admin: ${existing.name} <${existing.email}> (role: ${existing.role})`);
    const password = await promptHidden('Enter new Admin password (min 6 chars, input masked): ');
    if (!password || password.length < 6) {
      console.error('Error: Password must be at least 6 characters.');
      process.exitCode = 1;
      return;
    }

    const confirm = await promptHidden('Confirm new Admin password: ');
    if (password !== confirm) {
      console.error('Error: Passwords do not match. No changes applied.');
      process.exitCode = 1;
      return;
    }

    const updated = await updateAdminPasswordInDb({ email: targetEmail, newPassword: password });
    console.log(`Admin password updated successfully with bcrypt (cost 12) for ${updated.email}.`);
    console.log('All existing profile fields, role, and other Admin accounts remain unchanged.');
  } finally {
    await mongoose.connection.close();
  }
};

const isDirectExecution = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirectExecution) {
  runCli().catch((err) => {
    console.error('Failed to update admin password:', err.message);
    process.exit(1);
  });
}
