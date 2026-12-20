import { Response } from 'express';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import User from '../models/User';
import Task from '../models/Task';
import Category from '../models/Category';
import Note from '../models/Note';
import Team from '../models/Team';
import Notification from '../models/Notification';
import SupportMessage from '../models/SupportMessage';
import { AuthRequest } from '../middleware/auth';
import { isDbConnected, memoryStore } from '../services/memoryStore';
import { emitBroadcastNotification, emitUserNotification } from '../services/socketService';

export const getStats = async (req: AuthRequest, res: Response) => {
  try {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    if (!isDbConnected()) {
      const totalUsers = memoryStore.users.length;
      const activeUsers = memoryStore.users.filter(u => u.isActive !== false).length;
      const suspendedUsers = totalUsers - activeUsers;
      const adminUsers = memoryStore.users.filter(u => u.role === 'admin').length;
      const recentUsers = memoryStore.users.filter(
        u => u.createdAt && new Date(u.createdAt) >= sevenDaysAgo
      ).length;
      return res.json({
        totalUsers,
        activeUsers,
        suspendedUsers,
        adminUsers,
        recentUsers,
        totalNotifications: memoryStore.notifications.length,
        openSupportCount: 0,
      });
    }

    const [
      totalUsers,
      activeUsers,
      suspendedUsers,
      adminUsers,
      recentUsers,
      totalNotifications,
      openSupportCount,
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ isActive: { $ne: false } }),
      User.countDocuments({ isActive: false }),
      User.countDocuments({ role: 'admin' }),
      User.countDocuments({ createdAt: { $gte: sevenDaysAgo } }),
      Notification.countDocuments(),
      SupportMessage.countDocuments({ status: 'open' }),
    ]);

    res.json({
      totalUsers,
      activeUsers,
      suspendedUsers,
      adminUsers,
      recentUsers,
      totalNotifications,
      openSupportCount,
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching admin stats', error });
  }
};

export const getUsers = async (req: AuthRequest, res: Response) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 10;
    const search = ((req.query.search as string) || '').trim();
    const status = ((req.query.status as string) || 'all').toLowerCase();
    const role = ((req.query.role as string) || 'all').toLowerCase();

    if (!isDbConnected()) {
      let filtered = memoryStore.users.map(u => ({
        _id: u._id,
        id: u._id,
        name: u.name,
        email: u.email,
        role: u.role,
        isActive: u.isActive,
        avatarUrl: u.avatarUrl,
        createdAt: u.createdAt,
        updatedAt: u.updatedAt,
      }));

      if (search) {
        const q = search.toLowerCase();
        filtered = filtered.filter(u => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
      }
      if (status === 'active') filtered = filtered.filter(u => u.isActive !== false);
      if (status === 'suspended') filtered = filtered.filter(u => u.isActive === false);
      if (role === 'admin' || role === 'user') filtered = filtered.filter(u => u.role === role);

      const total = filtered.length;
      const paginated = filtered.slice((page - 1) * limit, page * limit);
      return res.json({ data: paginated, total, page, limit });
    }

    const query: any = {};
    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
      ];
    }
    if (status === 'active') query.isActive = { $ne: false };
    if (status === 'suspended') query.isActive = false;
    if (role === 'admin' || role === 'user') query.role = role;

    const [total, users] = await Promise.all([
      User.countDocuments(query),
      User.find(query)
        .select('name email role isActive avatarUrl createdAt updatedAt')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
    ]);

    res.json({ data: users, total, page, limit });
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching users', error });
  }
};

export const createUser = async (req: AuthRequest, res: Response) => {
  try {
    const { name, email, password, role = 'user', isActive = true } = req.body || {};
    if (!name?.trim() || !email?.trim() || !password?.trim()) {
      return res.status(400).json({ message: 'Name, email, and password are required.' });
    }
    const normalizedEmail = String(email).trim().toLowerCase();
    const safeRole = role === 'admin' ? 'admin' : 'user';

    if (!isDbConnected()) {
      if (memoryStore.users.some(u => u.email.toLowerCase() === normalizedEmail)) {
        return res.status(400).json({ message: 'An account with this email already exists.' });
      }
      const hashedPassword = await bcrypt.hash(String(password), 10);
      const id = memoryStore.generateId();
      const created = {
        _id: id,
        id,
        name: name.trim(),
        email: normalizedEmail,
        password: hashedPassword,
        role: safeRole as 'admin' | 'user',
        isActive: Boolean(isActive),
        avatarUrl: '',
        settings: { theme: 'dark', emailNotifications: true, remindersEnabled: true },
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      memoryStore.users.unshift(created);
      const { password: _, ...safeUser } = created;
      return res.status(201).json(safeUser);
    }

    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(400).json({ message: 'An account with this email already exists.' });
    }

    const hashedPassword = await bcrypt.hash(String(password), 10);
    const created = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      role: safeRole,
      isActive: Boolean(isActive),
    });

    res.status(201).json({
      _id: created._id,
      id: created._id,
      name: created.name,
      email: created.email,
      role: created.role,
      isActive: created.isActive,
      avatarUrl: created.avatarUrl,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error creating user', error });
  }
};

export const getUserById = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      const u = memoryStore.users.find(u => u._id === req.params.id);
      if (!u) return res.status(404).json({ message: 'User not found' });
      return res.json({
        user: {
          _id: u._id,
          id: u._id,
          name: u.name,
          email: u.email,
          role: u.role,
          isActive: u.isActive,
          avatarUrl: u.avatarUrl || '',
          createdAt: u.createdAt,
          updatedAt: u.updatedAt,
          accountSettings: {
            theme: u.settings?.theme || 'dark',
            emailNotifications: u.settings?.emailNotifications ?? true,
            remindersEnabled: u.settings?.remindersEnabled ?? true,
          },
        },
      });
    }

    if (!mongoose.Types.ObjectId.isValid(String(req.params.id))) {
      return res.status(404).json({ message: 'User not found' });
    }

    const user = await User.findById(req.params.id).select(
      'name email role isActive avatarUrl createdAt updatedAt settings.theme settings.emailNotifications settings.remindersEnabled'
    );
    if (!user) return res.status(404).json({ message: 'User not found' });

    res.json({
      user: {
        _id: user._id,
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        isActive: user.isActive,
        avatarUrl: user.avatarUrl || '',
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
        accountSettings: {
          theme: user.settings?.theme || 'dark',
          emailNotifications: user.settings?.emailNotifications ?? true,
          remindersEnabled: user.settings?.remindersEnabled ?? true,
        },
      },
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching user details', error });
  }
};

export const updateUser = async (req: AuthRequest, res: Response) => {
  try {
    const { name, email, role, isActive, password } = req.body || {};
    const targetId = String(req.params.id);

    if (!isDbConnected()) {
      const user = memoryStore.users.find(u => u._id === targetId);
      if (!user) return res.status(404).json({ message: 'User not found' });
      if (targetId === req.user.id && (role === 'user' || isActive === false)) {
        return res.status(400).json({ message: 'Administrators cannot demote or suspend their own account.' });
      }
      if (name?.trim()) user.name = name.trim();
      if (email?.trim()) user.email = email.trim().toLowerCase();
      if (role === 'admin' || role === 'user') user.role = role;
      if (typeof isActive === 'boolean') user.isActive = isActive;
      if (password?.trim()) user.password = await bcrypt.hash(password.trim(), 10);
      user.updatedAt = new Date();
      return res.json({
        _id: user._id,
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        isActive: user.isActive,
        avatarUrl: user.avatarUrl,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      });
    }

    if (!mongoose.Types.ObjectId.isValid(targetId)) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (String(targetId) === String(req.user.id) && (role === 'user' || isActive === false)) {
      return res.status(400).json({ message: 'Administrators cannot demote or suspend their own account.' });
    }

    const user = await User.findById(targetId);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const oldName = user.name;
    const oldEmail = user.email;

    if (name?.trim()) user.name = name.trim();
    if (email?.trim()) {
      const normalizedEmail = email.trim().toLowerCase();
      if (normalizedEmail !== user.email.toLowerCase()) {
        const dup = await User.findOne({ email: normalizedEmail, _id: { $ne: user._id } });
        if (dup) return res.status(400).json({ message: 'Email is already assigned to another user.' });
      }
      user.email = normalizedEmail;
    }
    if (role === 'admin' || role === 'user') user.role = role;
    if (typeof isActive === 'boolean') user.isActive = isActive;
    if (password?.trim()) user.password = await bcrypt.hash(password.trim(), 10);

    await user.save();

    // Sync any owned Team member/name references cleanly if admin edited user's name/email
    if (oldName !== user.name || oldEmail !== user.email) {
      await Team.updateMany(
        { 'members.userId': user._id },
        { $set: { 'members.$[el].name': user.name, 'members.$[el].email': user.email } },
        { arrayFilters: [{ 'el.userId': user._id }] }
      ).catch(() => {});
    }

    res.json({
      _id: user._id,
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      avatarUrl: user.avatarUrl || '',
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error updating user account', error });
  }
};

export const toggleUserStatus = async (req: AuthRequest, res: Response) => {
  try {
    if (String(req.params.id) === String(req.user.id)) {
      return res.status(400).json({ message: 'Administrators cannot suspend their own account.' });
    }

    if (!isDbConnected()) {
      const user = memoryStore.users.find(u => u._id === req.params.id);
      if (!user) return res.status(404).json({ message: 'User not found' });
      user.isActive = !user.isActive;
      return res.json({ message: `User ${user.isActive ? 'activated' : 'deactivated'} successfully`, user });
    }

    const user = await User.findById(req.params.id).select('-password');
    if (!user) return res.status(404).json({ message: 'User not found' });

    user.isActive = !user.isActive;
    await user.save();
    res.json({ message: `User ${user.isActive ? 'activated' : 'deactivated'} successfully`, user });
  } catch (error) {
    res.status(500).json({ message: 'Server error toggling user status', error });
  }
};

export const deleteUser = async (req: AuthRequest, res: Response) => {
  try {
    if (String(req.params.id) === String(req.user.id)) {
      return res.status(400).json({ message: 'Administrators cannot delete their own account.' });
    }

    if (!isDbConnected()) {
      const idx = memoryStore.users.findIndex(u => u._id === req.params.id);
      if (idx === -1) return res.status(404).json({ message: 'User not found' });
      memoryStore.users.splice(idx, 1);
      memoryStore.tasks = memoryStore.tasks.filter(t => t.userId !== req.params.id);
      memoryStore.categories = memoryStore.categories.filter(c => c.userId !== req.params.id);
      memoryStore.notifications = memoryStore.notifications.filter(n => n.userId !== req.params.id);
      return res.json({ message: 'User account and associated data removed successfully' });
    }

    const user = await User.findByIdAndDelete(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    await Promise.all([
      Task.deleteMany({ userId: req.params.id }),
      Category.deleteMany({ userId: req.params.id }),
      Note.deleteMany({ userId: req.params.id }),
      Team.deleteMany({ ownerId: req.params.id }),
      Notification.deleteMany({ userId: req.params.id }),
    ]);

    res.json({ message: 'User account and associated data removed successfully' });
  } catch (error) {
    res.status(500).json({ message: 'Server error deleting user', error });
  }
};

export const bulkDeleteUsers = async (req: AuthRequest, res: Response) => {
  try {
    const { userIds } = req.body;
    if (!Array.isArray(userIds) || userIds.length === 0) {
      return res.status(400).json({ message: 'No user IDs provided' });
    }

    const safeIds = userIds.filter(id => String(id) !== String(req.user.id));

    if (!isDbConnected()) {
      memoryStore.users = memoryStore.users.filter(u => !safeIds.includes(u._id));
      memoryStore.tasks = memoryStore.tasks.filter(t => !safeIds.includes(t.userId));
      memoryStore.categories = memoryStore.categories.filter(c => !safeIds.includes(c.userId));
      memoryStore.notifications = memoryStore.notifications.filter(n => !safeIds.includes(n.userId));
      return res.json({ message: `${safeIds.length} users removed successfully` });
    }

    await Promise.all([
      User.deleteMany({ _id: { $in: safeIds } }),
      Task.deleteMany({ userId: { $in: safeIds } }),
      Category.deleteMany({ userId: { $in: safeIds } }),
      Note.deleteMany({ userId: { $in: safeIds } }),
      Team.deleteMany({ ownerId: { $in: safeIds } }),
      Notification.deleteMany({ userId: { $in: safeIds } }),
    ]);

    res.json({ message: `${safeIds.length} users removed successfully` });
  } catch (error) {
    res.status(500).json({ message: 'Server error during bulk delete', error });
  }
};

export const bulkToggleUserStatus = async (req: AuthRequest, res: Response) => {
  try {
    const { userIds, isActive } = req.body;
    if (!Array.isArray(userIds) || userIds.length === 0) {
      return res.status(400).json({ message: 'No user IDs provided' });
    }

    const safeIds = userIds.filter(id => String(id) !== String(req.user.id));

    if (!isDbConnected()) {
      memoryStore.users = memoryStore.users.map(u => {
        if (safeIds.includes(u._id)) u.isActive = Boolean(isActive);
        return u;
      });
      return res.json({ message: `Status updated for ${safeIds.length} users` });
    }

    await User.updateMany({ _id: { $in: safeIds } }, { isActive: Boolean(isActive) });
    res.json({ message: `Status updated for ${safeIds.length} users` });
  } catch (error) {
    res.status(500).json({ message: 'Server error during bulk status update', error });
  }
};

export const getSupportTickets = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) return res.json([]);
    const tickets = await SupportMessage.find().sort({ createdAt: -1 }).limit(100);
    res.json(tickets);
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching support tickets', error });
  }
};

export const updateSupportTicketStatus = async (req: AuthRequest, res: Response) => {
  try {
    const { status } = req.body || {};
    if (!['open', 'resolved'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }
    if (!isDbConnected()) return res.status(404).json({ message: 'Ticket not found' });

    const updated = await SupportMessage.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true }
    );
    if (!updated) return res.status(404).json({ message: 'Ticket not found' });
    res.json(updated);
  } catch (error) {
    res.status(500).json({ message: 'Server error updating ticket', error });
  }
};

export const deleteSupportTicket = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) return res.json({ message: 'Deleted' });
    await SupportMessage.findByIdAndDelete(req.params.id);
    res.json({ message: 'Support ticket deleted' });
  } catch (error) {
    res.status(500).json({ message: 'Server error deleting ticket', error });
  }
};

export const broadcastNotification = async (req: AuthRequest, res: Response) => {
  try {
    const { userId = 'all', message } = req.body;
    if (!message || !message.trim()) {
      return res.status(400).json({ message: 'Notification message is required' });
    }

    if (!isDbConnected()) {
      if (userId === 'all') {
        const createdList = memoryStore.users.map(u => {
          const notif = {
            _id: memoryStore.generateId(),
            userId: u._id,
            message: message.trim(),
            type: 'broadcast',
            isRead: false,
            createdAt: new Date(),
          };
          memoryStore.notifications.push(notif);
          return notif;
        });
        emitBroadcastNotification(createdList);
        return res.status(201).json({ message: `Broadcast alert sent to ${memoryStore.users.length} users` });
      } else {
        const notif = {
          _id: memoryStore.generateId(),
          userId,
          message: message.trim(),
          type: 'alert',
          isRead: false,
          createdAt: new Date(),
        };
        memoryStore.notifications.push(notif);
        emitUserNotification(userId, notif);
        return res.status(201).json(notif);
      }
    }

    if (userId === 'all') {
      const allUsers = await User.find({ isActive: true }).select('_id');
      const notifications = allUsers.map(u => ({
        userId: u._id,
        message: message.trim(),
        isRead: false,
      }));
      const inserted = await Notification.insertMany(notifications);
      emitBroadcastNotification(inserted.map((n: any) => ({ ...n.toObject(), id: n._id })));
      res.status(201).json({ message: `Broadcast alert sent to ${notifications.length} users` });
    } else {
      const notif = new Notification({
        userId,
        message: message.trim(),
        isRead: false,
      });
      await notif.save();
      emitUserNotification(userId, { ...notif.toObject(), id: notif._id });
      res.status(201).json(notif);
    }
  } catch (error) {
    res.status(500).json({ message: 'Server error broadcasting notification', error });
  }
};

export const getAllNotifications = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      return res.json(memoryStore.notifications);
    }
    const notifs = await Notification.find().sort({ createdAt: -1 }).limit(100);
    res.json(notifs);
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching notifications', error });
  }
};

export const deleteNotification = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      memoryStore.notifications = memoryStore.notifications.filter(n => n._id !== req.params.id);
      return res.json({ message: 'Notification removed successfully' });
    }
    await Notification.findByIdAndDelete(req.params.id);
    res.json({ message: 'Notification removed successfully' });
  } catch (error) {
    res.status(500).json({ message: 'Server error deleting notification', error });
  }
};
