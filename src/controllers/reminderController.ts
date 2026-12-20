import { Response } from 'express';
import User, { IReminderRule } from '../models/User';
import Task from '../models/Task';
import Notification from '../models/Notification';
import { AuthRequest } from '../middleware/auth';
import { isDbConnected, memoryStore } from '../services/memoryStore';
import { sendTaskReminderEmail } from '../services/emailService';
import { emitUserNotification } from '../services/socketService';
import { runReminderCheck } from '../services/reminderService';

const DEFAULT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const normalizeRuleType = (type: string): 'daily' | 'overdue' | 'urgent' | 'due_today' => {
  if (type === 'high' || type === 'urgent') return 'urgent';
  if (type === 'overdue') return 'overdue';
  if (type === 'due_today') return 'due_today';
  return 'daily';
};

const DEFAULT_RULES: IReminderRule[] = [
  {
    id: 'default-morning',
    label: 'Morning Task Digest',
    time: '09:00',
    days: DEFAULT_DAYS,
    specificDate: '',
    type: 'daily',
    channel: 'both',
    enabled: true,
  },
];

const getUserPrefsPayload = (settings: any = {}) => ({
  remindersEnabled: settings?.remindersEnabled ?? true,
  emailNotifications: settings?.emailNotifications ?? true,
  dueLeadMinutes: settings?.dueLeadMinutes ?? 60,
  quietHoursEnabled: settings?.quietHoursEnabled ?? false,
  quietHoursStart: settings?.quietHoursStart || '22:00',
  quietHoursEnd: settings?.quietHoursEnd || '07:00',
  reminderTime: settings?.reminderTime || '09:00',
  reminderType: settings?.reminderType || 'daily',
  reminders: Array.isArray(settings?.reminders) && settings.reminders.length > 0
    ? settings.reminders
    : DEFAULT_RULES,
});

export const getReminderPreferences = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      const u = memoryStore.users.find(u => u._id === req.user.id);
      return res.json(getUserPrefsPayload(u?.settings));
    }

    const user = await User.findById(req.user.id).select('settings email name');
    if (!user) return res.status(404).json({ message: 'User not found' });

    res.json(getUserPrefsPayload(user.settings));
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching reminder preferences', error });
  }
};

export const saveReminderPreferences = async (req: AuthRequest, res: Response) => {
  try {
    const {
      remindersEnabled,
      emailNotifications,
      dueLeadMinutes,
      quietHoursEnabled,
      quietHoursStart,
      quietHoursEnd,
      reminderTime,
      reminderType,
    } = req.body;

    if (!isDbConnected()) {
      const u = memoryStore.users.find(u => u._id === req.user.id);
      if (u) {
        u.settings = {
          ...(u.settings || {}),
          ...(remindersEnabled !== undefined ? { remindersEnabled } : {}),
          ...(emailNotifications !== undefined ? { emailNotifications } : {}),
          ...(dueLeadMinutes !== undefined ? { dueLeadMinutes } : {}),
          ...(quietHoursEnabled !== undefined ? { quietHoursEnabled } : {}),
          ...(quietHoursStart !== undefined ? { quietHoursStart } : {}),
          ...(quietHoursEnd !== undefined ? { quietHoursEnd } : {}),
          ...(reminderTime !== undefined ? { reminderTime } : {}),
          ...(reminderType !== undefined ? { reminderType } : {}),
        };
      }
      const payload = getUserPrefsPayload(u?.settings);
      const id = memoryStore.generateId();
      const notif = {
        _id: id,
        id,
        userId: req.user.id,
        message: payload.remindersEnabled
          ? 'Reminders active: alert settings updated.'
          : 'All reminders paused (turned OFF).',
        type: 'reminder',
        isRead: false,
        createdAt: new Date(),
      };
      memoryStore.notifications.unshift(notif);
      emitUserNotification(req.user.id, notif);
      return res.json({ ...payload, notification: notif });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    user.settings = {
      ...(user.settings || {}),
      ...(remindersEnabled !== undefined ? { remindersEnabled } : {}),
      ...(emailNotifications !== undefined ? { emailNotifications } : {}),
      ...(dueLeadMinutes !== undefined ? { dueLeadMinutes } : {}),
      ...(quietHoursEnabled !== undefined ? { quietHoursEnabled } : {}),
      ...(quietHoursStart !== undefined ? { quietHoursStart } : {}),
      ...(quietHoursEnd !== undefined ? { quietHoursEnd } : {}),
      ...(reminderTime !== undefined ? { reminderTime } : {}),
      ...(reminderType !== undefined ? { reminderType } : {}),
    } as any;
    await user.save();

    const payload = getUserPrefsPayload(user.settings);
    const notif = await Notification.create({
      userId: req.user.id,
      message: payload.remindersEnabled
        ? 'Reminders updated and active.'
        : 'All task reminders have been paused (OFF).',
      isRead: false,
    });
    const formattedNotif = { ...notif.toObject(), id: notif._id };
    emitUserNotification(req.user.id, formattedNotif);

    res.json({ ...payload, notification: formattedNotif });
  } catch (error) {
    res.status(500).json({ message: 'Server error updating reminder preferences', error });
  }
};

export const addReminderRule = async (req: AuthRequest, res: Response) => {
  try {
    const {
      label,
      time = '09:00',
      days = DEFAULT_DAYS,
      specificDate = '',
      type = 'daily',
      channel = 'both',
      enabled = true,
    } = req.body;
    if (!label?.trim()) {
      return res.status(400).json({ message: 'Reminder label is required' });
    }

    const newRule: IReminderRule = {
      id: `rem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: label.trim(),
      time,
      days: Array.isArray(days) && days.length > 0 ? days : DEFAULT_DAYS,
      specificDate: typeof specificDate === 'string' ? specificDate.trim() : '',
      type: normalizeRuleType(type),
      channel,
      enabled: Boolean(enabled),
      lastTriggeredSlot: '',
    };

    if (!isDbConnected()) {
      const u = memoryStore.users.find(u => u._id === req.user.id);
      if (u) {
        const current = getUserPrefsPayload(u.settings).reminders;
        u.settings = { ...(u.settings || {}), reminders: [...current, newRule] };
      }
      return res.status(201).json(getUserPrefsPayload(u?.settings));
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const current = getUserPrefsPayload(user.settings).reminders;
    user.settings = {
      ...(user.settings || {}),
      reminders: [...current, newRule],
    } as any;
    await user.save();
    // Immediately evaluate scheduled alarms in case the user just armed one for the current minute
    setImmediate(() => { runReminderCheck(); });

    res.status(201).json(getUserPrefsPayload(user.settings));
  } catch (error) {
    res.status(500).json({ message: 'Server error adding reminder rule', error });
  }
};

export const updateReminderRule = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const rawUpdates = req.body || {};
    const updates = {
      ...rawUpdates,
      ...(rawUpdates.type ? { type: normalizeRuleType(rawUpdates.type) } : {}),
      // Reset lastTriggeredSlot whenever alarm timing/day/enabled is updated so re-armed alarms ring cleanly
      ...(rawUpdates.time || rawUpdates.days || rawUpdates.specificDate !== undefined || rawUpdates.enabled === true
        ? { lastTriggeredSlot: '' }
        : {}),
    };

    if (!isDbConnected()) {
      const u = memoryStore.users.find(u => u._id === req.user.id);
      if (!u) return res.status(404).json({ message: 'User not found' });
      const current = getUserPrefsPayload(u.settings).reminders;
      u.settings = {
        ...(u.settings || {}),
        reminders: current.map((r: IReminderRule) => (r.id === id ? { ...r, ...updates } : r)),
      };
      return res.json(getUserPrefsPayload(u.settings));
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const current = getUserPrefsPayload(user.settings).reminders;
    user.settings = {
      ...(user.settings || {}),
      reminders: current.map((r: IReminderRule) => (r.id === id ? { ...r, ...updates } : r)),
    } as any;
    await user.save();
    setImmediate(() => { runReminderCheck(); });

    res.json(getUserPrefsPayload(user.settings));
  } catch (error) {
    res.status(500).json({ message: 'Server error updating reminder rule', error });
  }
};

export const deleteReminderRule = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;

    if (!isDbConnected()) {
      const u = memoryStore.users.find(u => u._id === req.user.id);
      if (!u) return res.status(404).json({ message: 'User not found' });
      const current = getUserPrefsPayload(u.settings).reminders;
      u.settings = {
        ...(u.settings || {}),
        reminders: current.filter((r: IReminderRule) => r.id !== id),
      };
      return res.json(getUserPrefsPayload(u.settings));
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const current = getUserPrefsPayload(user.settings).reminders;
    user.settings = {
      ...(user.settings || {}),
      reminders: current.filter((r: IReminderRule) => r.id !== id),
    } as any;
    await user.save();
    setImmediate(() => { runReminderCheck(); });

    res.json(getUserPrefsPayload(user.settings));
  } catch (error) {
    res.status(500).json({ message: 'Server error deleting reminder rule', error });
  }
};

export const sendReminderNow = async (req: AuthRequest, res: Response) => {
  try {
    const { reminderType = 'daily', reminderLabel = 'Instant Task Summary', channel = 'both' } = req.body || {};

    if (!isDbConnected()) {
      const u = memoryStore.users.find(u => u._id === req.user.id);
      const userTasks = memoryStore.tasks.filter(t => t.userId === req.user.id && t.status !== 'completed');
      const emailResult = channel !== 'in_app'
        ? await sendTaskReminderEmail({
            to: u?.email || 'user@ticktick.com',
            userName: u?.name || 'User',
            tasks: userTasks.length > 0 ? userTasks : [{ title: 'All tasks are completed!', deadline: new Date(), priority: 'low', status: 'completed' }],
            reminderLabel,
          })
        : { sent: false, provider: 'in-app-only' };

      const id = memoryStore.generateId();
      const notif = {
        _id: id,
        id,
        userId: req.user.id,
        message: `${reminderLabel}: ${userTasks.length} pending tasks${channel !== 'email' ? ' synced' : ''}.`,
        type: 'reminder',
        isRead: false,
        createdAt: new Date(),
      };
      memoryStore.notifications.unshift(notif);
      emitUserNotification(req.user.id, notif);
      return res.status(201).json({ success: true, emailResult, notification: notif });
    }

    const user = await User.findById(req.user.id).select('name email settings');
    if (!user) return res.status(404).json({ message: 'User not found' });

    const normalizedType = normalizeRuleType(reminderType);
    const query: any = { userId: req.user.id, status: { $ne: 'completed' } };
    if (normalizedType === 'overdue') {
      query.deadline = { $lt: new Date() };
    } else if (normalizedType === 'urgent') {
      query.priority = 'high';
    } else if (normalizedType === 'due_today') {
      const start = new Date(); start.setHours(0, 0, 0, 0);
      const end = new Date(); end.setHours(23, 59, 59, 999);
      query.deadline = { $gte: start, $lte: end };
    }

    const pendingTasks = await Task.find(query).sort({ deadline: 1 }).limit(15);

    const tasksForMail = pendingTasks.length > 0
      ? pendingTasks.map(t => ({ title: t.title, deadline: t.deadline, priority: t.priority, status: t.status }))
      : [{ title: 'No matching pending tasks!', deadline: new Date(), priority: 'low', status: 'completed' }];

    const emailResult = channel !== 'in_app'
      ? await sendTaskReminderEmail({
          to: user.email,
          userName: user.name,
          tasks: tasksForMail,
          reminderLabel,
        })
      : { sent: false, provider: 'in-app-only' };

    const notifMsg = `${reminderLabel} (${pendingTasks.length} matching tasks) — ${
      channel !== 'in_app' ? `emailed to ${user.email}` : 'in-app alert'
    }`;

    const notif = await Notification.create({
      userId: req.user.id,
      message: notifMsg,
      isRead: false,
    });

    const formattedNotif = { ...notif.toObject(), id: notif._id };
    emitUserNotification(req.user.id, formattedNotif);

    res.status(201).json({
      success: true,
      emailResult,
      notification: formattedNotif,
      taskCount: pendingTasks.length,
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error dispatching reminder', error });
  }
};
