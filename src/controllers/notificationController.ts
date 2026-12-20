import { Response } from 'express';
import Notification from '../models/Notification';
import { AuthRequest } from '../middleware/auth';
import { isDbConnected, memoryStore } from '../services/memoryStore';
import { emitUserNotification } from '../services/socketService';

export const getNotifications = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      const list = memoryStore.notifications
        .filter(n => n.userId === req.user.id)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      return res.json(list.map(n => ({ ...n, id: n._id })));
    }

    const notifications = await Notification.find({ userId: req.user.id }).sort({ createdAt: -1 });
    const formatted = notifications.map(n => ({
      ...n.toObject(),
      id: n._id
    }));
    res.json(formatted);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error });
  }
};

export const createNotification = async (req: AuthRequest, res: Response) => {
  try {
    const { message, taskId, type = 'system' } = req.body;
    if (!message || !message.trim()) {
      return res.status(400).json({ message: 'Message is required' });
    }

    if (!isDbConnected()) {
      const notif = {
        _id: memoryStore.generateId(),
        id: '',
        userId: req.user.id,
        message: message.trim(),
        type,
        taskId: taskId || undefined,
        isRead: false,
        createdAt: new Date(),
      };
      notif.id = notif._id;
      memoryStore.notifications.unshift(notif);
      emitUserNotification(req.user.id, notif);
      return res.status(201).json(notif);
    }

    const created = await Notification.create({
      userId: req.user.id,
      message: message.trim(),
      taskId: taskId || undefined,
      isRead: false,
    });

    const formatted = { ...created.toObject(), id: created._id };
    emitUserNotification(req.user.id, formatted);
    res.status(201).json(formatted);
  } catch (error) {
    res.status(500).json({ message: 'Server error creating notification', error });
  }
};

export const sendTestNotification = async (req: AuthRequest, res: Response) => {
  try {
    const customMsg = req.body?.message || 'Real-time alert & sound chime is working!';

    if (!isDbConnected()) {
      const id = memoryStore.generateId();
      const notif = {
        _id: id,
        id,
        userId: req.user.id,
        message: customMsg,
        type: 'test',
        isRead: false,
        createdAt: new Date(),
      };
      memoryStore.notifications.unshift(notif);
      emitUserNotification(req.user.id, notif);
      return res.status(201).json(notif);
    }

    const created = await Notification.create({
      userId: req.user.id,
      message: customMsg,
      isRead: false,
    });
    const formatted = { ...created.toObject(), id: created._id };
    emitUserNotification(req.user.id, formatted);
    res.status(201).json(formatted);
  } catch (error) {
    res.status(500).json({ message: 'Server error dispatching test notification', error });
  }
};

export const markAsRead = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      const notif = memoryStore.notifications.find(n => n._id === req.params.id && n.userId === req.user.id);
      if (!notif) return res.status(404).json({ message: 'Notification not found' });
      notif.isRead = true;
      return res.json({ ...notif, id: notif._id });
    }

    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id },
      { isRead: true },
      { new: true }
    );
    if (!notification) return res.status(404).json({ message: 'Notification not found' });
    res.json({ ...notification.toObject(), id: notification._id });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error });
  }
};

export const markAllAsRead = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      memoryStore.notifications.forEach(n => {
        if (n.userId === req.user.id) n.isRead = true;
      });
      return res.json({ success: true });
    }

    await Notification.updateMany({ userId: req.user.id, isRead: false }, { isRead: true });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ message: 'Server error marking all as read', error });
  }
};

export const deleteNotification = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      const idx = memoryStore.notifications.findIndex(n => n._id === req.params.id && n.userId === req.user.id);
      if (idx === -1) return res.status(404).json({ message: 'Notification not found' });
      memoryStore.notifications.splice(idx, 1);
      return res.json({ success: true });
    }

    const deleted = await Notification.findOneAndDelete({ _id: req.params.id, userId: req.user.id });
    if (!deleted) return res.status(404).json({ message: 'Notification not found' });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ message: 'Server error deleting notification', error });
  }
};

export const clearAllNotifications = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      memoryStore.notifications = memoryStore.notifications.filter(n => n.userId !== req.user.id);
      return res.json({ success: true });
    }

    await Notification.deleteMany({ userId: req.user.id });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ message: 'Server error clearing all notifications', error });
  }
};
