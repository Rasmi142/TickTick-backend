import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'your_super_secret_key';

let io: Server | null = null;

export const initSocket = (httpServer: HttpServer): Server => {
  io = new Server(httpServer, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST', 'PUT', 'DELETE'],
    },
  });

  io.on('connection', (socket: Socket) => {
    // Authenticate via JWT handshake or explicit join event
    const token = socket.handshake.auth?.token;
    if (token && typeof token === 'string') {
      try {
        const cleanToken = token.replace('Bearer ', '');
        const decoded: any = jwt.verify(cleanToken, JWT_SECRET);
        if (decoded?.id) {
          socket.join(`user:${decoded.id}`);
          socket.emit('socket:ready', { userId: decoded.id });
        }
      } catch (e) {
        // Fallback if token is mock/offline token
        if (token.startsWith('mock-token-')) {
          const mockId = token.replace('mock-token-', '');
          socket.join(`user:${mockId}`);
          socket.emit('socket:ready', { userId: mockId });
        }
      }
    }

    socket.on('join', (userId: string) => {
      if (userId) {
        socket.join(`user:${userId}`);
        socket.emit('socket:ready', { userId });
      }
    });

    socket.on('disconnect', () => {
      // Client disconnected
    });
  });

  console.log('[Socket.IO] Real-time notification gateway initialized.');
  return io;
};

export const getIO = (): Server | null => io;

export const emitUserNotification = (userId: string, notification: any) => {
  if (!io || !userId) return;
  const payload = {
    ...notification,
    id: notification._id || notification.id,
    _id: notification._id || notification.id,
  };
  io.to(`user:${userId}`).emit('notification:new', payload);
};

export const emitBroadcastNotification = (notifications: any[]) => {
  if (!io || !Array.isArray(notifications)) return;
  notifications.forEach((n) => {
    emitUserNotification(String(n.userId), n);
  });
};
