import { io } from 'socket.io-client';
import { BACKEND_ORIGIN } from './api';

const getStoredToken = () => {
  try {
    const raw = localStorage.getItem('profile');
    return raw ? JSON.parse(raw)?.token || null : null;
  } catch {
    return null;
  }
};

// Vercel serverless functions do not support persistent WebSocket upgrades;
// only auto-connect to a Socket.IO-capable origin (local dev or dedicated Node host).
const socketOrigin =
  import.meta.env.VITE_SOCKET_URL ||
  (BACKEND_ORIGIN && !BACKEND_ORIGIN.includes('.vercel.app')
    ? BACKEND_ORIGIN
    : typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? 'http://localhost:5000'
      : '');

const socket = socketOrigin
  ? io(socketOrigin, {
      autoConnect: Boolean(getStoredToken()),
      auth: { token: getStoredToken() },
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 5
    })
  : {
      connected: false,
      on: () => {},
      off: () => {},
      emit: () => {},
      connect: () => {},
      disconnect: () => {}
    };

if (socketOrigin && typeof socket.on === 'function') {
  socket.on('connect', () => {
    console.log('⚡ Connected to authenticated WebSockets server:', socket.id);
  });

  if (typeof window !== 'undefined') {
    window.addEventListener('fc:login', (e) => {
      const token = e?.detail?.token || getStoredToken();
      if (token) {
        socket.auth = { token };
        if (socket.connected) socket.disconnect();
        socket.connect();
      }
    });

    window.addEventListener('fc:logout', () => {
      socket.auth = {};
      if (socket.connected) socket.disconnect();
    });
  }
}

export default socket;
