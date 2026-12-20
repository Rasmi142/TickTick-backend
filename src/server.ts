import dns from 'dns';
import http from 'http';
import dotenv from 'dotenv';
import express, { Express } from 'express';
import cors from 'cors';
import mongoose from 'mongoose';

// Some networks block SRV lookups on the system DNS; public resolvers fix Atlas connectivity.
dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);
import healthRoutes from './routes/healthRoutes';
import authRoutes from './routes/authRoutes';
import taskRoutes from './routes/taskRoutes';
import categoryRoutes from './routes/categoryRoutes';
import noteRoutes from './routes/noteRoutes';
import teamRoutes from './routes/teamRoutes';
import activityRoutes from './routes/activityRoutes';
import notificationRoutes from './routes/notificationRoutes';
import adminRoutes from './routes/adminRoutes';
import supportRoutes from './routes/supportRoutes';
import reminderRoutes from './routes/reminderRoutes';
import smartRoutes from './routes/smartRoutes';
import { startReminderService } from './services/reminderService';
import { initSocket } from './services/socketService';
import { ensureDatabaseSeeded } from './services/seedService';
import { getAllowedCorsOrigins, getAppEnv, getFrontendBaseUrl } from './config/env';

dotenv.config();

const app: Express = express();
const PORT = process.env.PORT || 5000;

app.use(
  cors({
    origin: getAllowedCorsOrigins(),
    credentials: true,
    exposedHeaders: ['X-Invite-Link', 'X-Invite-Preview'],
  })
);
app.use(express.json({ limit: '10mb' }));

// Routes
app.use('/api/health', healthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/notes', noteRoutes);
app.use('/api/team', teamRoutes);
app.use('/api/activity', activityRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/reminders', reminderRoutes);
app.use('/api/smart', smartRoutes);

// Database connection
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/ticktick';

// Create HTTP server & attach Socket.IO
const httpServer = http.createServer(app);
initSocket(httpServer);

const startServer = async () => {
  try {
    await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 4000 });
    console.log('Connected to MongoDB successfully');
    await ensureDatabaseSeeded();
  } catch (err: any) {
    console.warn(`[MongoDB] Note: Could not connect to MongoDB cluster (${err.message}).`);
    console.warn('[MongoDB] Running Express in resilient mode with real-time alerts & Reminder Service active.');
  }

  startReminderService();
  httpServer.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
};

startServer();
