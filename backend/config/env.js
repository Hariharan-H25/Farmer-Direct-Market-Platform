import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

// Load backend/.env synchronously as the first ESM import before downstream services initialize
if (process.env.NODE_ENV === 'test') {
  if (!process.env.MONGO_URI) {
    process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/farmconnect_test';
  }
} else if (!process.env.VERCEL) {
  dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });
}
