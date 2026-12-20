import Task from '../models/Task';
import Notification from '../models/Notification';
import User from '../models/User';
import { isDbConnected, memoryStore } from './memoryStore';
import { emitUserNotification } from './socketService';
import { sendTaskReminderEmail } from './emailService';

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const firedAlarmSlots = new Map<string, number>();

const formatLocalDate = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const isWithinQuietHours = (settings: any): boolean => {
  if (!settings?.quietHoursEnabled || !settings?.quietHoursStart || !settings?.quietHoursEnd) {
    return false;
  }
  const now = new Date();
  const currentMins = now.getHours() * 60 + now.getMinutes();
  const [sh, sm] = String(settings.quietHoursStart).split(':').map(Number);
  const [eh, em] = String(settings.quietHoursEnd).split(':').map(Number);
  const startMins = sh * 60 + sm;
  const endMins = eh * 60 + em;

  if (startMins <= endMins) {
    return currentMins >= startMins && currentMins <= endMins;
  }
  return currentMins >= startMins || currentMins <= endMins;
};

const doesRuleMatchNow = (
  rule: any,
  now: Date,
  todayStr: string,
  todayDay: string,
  allowedTimes: string[]
): boolean => {
  if (!rule || rule.enabled === false) return false;
  if (!allowedTimes.includes(rule.time)) return false;

  if (rule.specificDate && String(rule.specificDate).trim()) {
    return String(rule.specificDate).trim() === todayStr;
  }

  if (Array.isArray(rule.days) && rule.days.length > 0) {
    return rule.days.includes(todayDay);
  }

  return true;
};

export const runReminderCheck = async () => {
  try {
    const now = new Date();
    const prevMin = new Date(now.getTime() - 60000);
    const todayStr = formatLocalDate(now);
    const todayDay = WEEKDAY_NAMES[now.getDay()];
    const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const prevHHMM = `${String(prevMin.getHours()).padStart(2, '0')}:${String(prevMin.getMinutes()).padStart(2, '0')}`;
    const allowedTimes = formatLocalDate(prevMin) === todayStr && prevHHMM !== currentHHMM
      ? [currentHHMM, prevHHMM]
      : [currentHHMM];

      // Prune old slots (>2h old) from memory cache
      const cutoff = now.getTime() - 2 * 60 * 60 * 1000;
      for (const [k, ts] of firedAlarmSlots.entries()) {
        if (ts < cutoff) firedAlarmSlots.delete(k);
      }

      if (!isDbConnected()) {
        const dueTasks = memoryStore.tasks.filter(
          (t) => t.status !== 'completed' && t.deadline
        );
        for (const task of dueTasks) {
          const owner = memoryStore.users.find((u) => u._id === task.userId);
          if (owner?.settings?.remindersEnabled === false) continue;
          if (isWithinQuietHours(owner?.settings)) continue;

          const leadMs = (owner?.settings?.dueLeadMinutes ?? 60) * 60 * 1000;
          const threshold = new Date(now.getTime() + leadMs);
          const taskDue = new Date(task.deadline);
          if (taskDue <= threshold) {
            const alreadyNotified = memoryStore.notifications.some(
              (n) =>
                n.userId === task.userId &&
                n.taskId === task._id &&
                n.createdAt.getTime() >= now.getTime() - 24 * 60 * 60 * 1000
            );
            if (!alreadyNotified) {
              const notif = {
                _id: memoryStore.generateId(),
                userId: task.userId,
                message: `Due Reminder: "${task.title}" is due soon (${taskDue.toISOString().split('T')[0]})!`,
                type: 'reminder',
                taskId: task._id,
                isRead: false,
                createdAt: new Date(),
              };
              memoryStore.notifications.push(notif);
              emitUserNotification(task.userId, notif);
            }
          }
        }

        // Custom alarm rules in memoryStore
        for (const u of memoryStore.users) {
          if (u.settings?.remindersEnabled === false || isWithinQuietHours(u.settings)) continue;
          const rules = Array.isArray(u.settings?.reminders) ? u.settings.reminders : [];
          for (const rule of rules) {
            if (!doesRuleMatchNow(rule, now, todayStr, todayDay, allowedTimes)) continue;
            const ruleSlot = `${todayStr}T${rule.time}`;
            const memKey = `${u._id}:${rule.id}:${ruleSlot}`;
            if (firedAlarmSlots.has(memKey) || rule.lastTriggeredSlot === ruleSlot) continue;

            firedAlarmSlots.set(memKey, now.getTime());
            rule.lastTriggeredSlot = ruleSlot;

            const userTasks = memoryStore.tasks.filter((t) => t.userId === u._id && t.status !== 'completed');
            const notif = {
              _id: memoryStore.generateId(),
              userId: u._id,
              message: `Alarm "${rule.label}" (${rule.time}): ${userTasks.length} pending task(s).`,
              type: 'reminder',
              isRead: false,
              createdAt: new Date(),
            };
            memoryStore.notifications.unshift(notif);
            emitUserNotification(u._id, notif);
          }
        }
        return;
      }

      // 1. Check upcoming deadlines honoring user's master switch & lead time
      const dueTasks = await Task.find({
        status: { $ne: 'completed' },
        deadline: { $exists: true, $ne: null },
      }).limit(50);

      for (const task of dueTasks) {
        if (!task.deadline) continue;
        const owner = await User.findById(task.userId).select('email name settings');
        if (!owner || owner.settings?.remindersEnabled === false) continue;
        if (isWithinQuietHours(owner.settings)) continue;

        const leadMinutes = owner.settings?.dueLeadMinutes ?? 60;
        const leadThreshold = new Date(now.getTime() + leadMinutes * 60 * 1000);
        const taskDue = new Date(task.deadline);

        if (taskDue <= leadThreshold) {
          const escapedTitle = task.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const alreadyNotified = await Notification.findOne({
            userId: task.userId,
            message: new RegExp(escapedTitle),
            createdAt: { $gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
          });

          if (!alreadyNotified) {
            const created = await Notification.create({
              userId: task.userId,
              message: `Due Reminder: "${task.title}" is due soon (${task.deadline.toISOString().split('T')[0]})!`,
              taskId: task._id,
              isRead: false,
            });
            emitUserNotification(String(task.userId), {
              ...created.toObject(),
              id: created._id,
            });

            if (owner.settings?.emailNotifications !== false) {
              await sendTaskReminderEmail({
                to: owner.email,
                userName: owner.name,
                tasks: [{ title: task.title, deadline: task.deadline, priority: task.priority, status: task.status }],
                reminderLabel: 'Upcoming Deadline',
              });
            }
          }
        }
      }

      // 2. Check scheduled alarms & specific-day/date rules matching current local HH:MM
      const activeUsers = await User.find({ 'settings.remindersEnabled': { $ne: false } }).select('name email settings');
      for (const u of activeUsers) {
        if (isWithinQuietHours(u.settings)) continue;
        const rules = Array.isArray(u.settings?.reminders) ? u.settings.reminders : [];
        let userRulesUpdated = false;

        for (const rule of rules) {
          if (!doesRuleMatchNow(rule, now, todayStr, todayDay, allowedTimes)) continue;

          const ruleSlot = `${todayStr}T${rule.time}`;
          const memKey = `${u._id}:${rule.id}:${ruleSlot}`;
          if (firedAlarmSlots.has(memKey) || rule.lastTriggeredSlot === ruleSlot) continue;

          firedAlarmSlots.set(memKey, now.getTime());
          rule.lastTriggeredSlot = ruleSlot;
          userRulesUpdated = true;

          const startOfToday = new Date(now);
          startOfToday.setHours(0, 0, 0, 0);

          const q: any = { userId: u._id, status: { $ne: 'completed' } };
          if (rule.type === 'overdue') q.deadline = { $lt: now };
          if (rule.type === 'urgent' || (rule.type as any) === 'high') q.priority = 'high';
          if (rule.type === 'due_today') {
            const eod = new Date(now);
            eod.setHours(23, 59, 59, 999);
            q.deadline = { $gte: startOfToday, $lte: eod };
          }

          const matchingTasks = await Task.find(q).sort({ deadline: 1 }).limit(10);

          if (rule.channel === 'both' || rule.channel === 'in_app') {
            const notif = await Notification.create({
              userId: u._id,
              message:
                matchingTasks.length > 0
                  ? `Alarm "${rule.label}" (${rule.time}): ${matchingTasks.length} matching task(s) need attention.`
                  : `Alarm "${rule.label}" (${rule.time}): Scheduled check-in — all tasks clear!`,
              isRead: false,
            });
            emitUserNotification(String(u._id), { ...notif.toObject(), id: notif._id });
          }

          if ((rule.channel === 'both' || rule.channel === 'email') && u.settings?.emailNotifications !== false) {
            const mailTasks =
              matchingTasks.length > 0
                ? matchingTasks.map((t) => ({
                    title: t.title,
                    deadline: t.deadline,
                    priority: t.priority,
                    status: t.status,
                  }))
                : [{ title: `Scheduled alarm "${rule.label}" (${rule.time}) — 0 pending tasks`, deadline: now, priority: 'low', status: 'completed' }];

            await sendTaskReminderEmail({
              to: u.email,
              userName: u.name,
              tasks: mailTasks,
              reminderLabel: `${rule.label} (${rule.time})`,
            });
          }
        }

        if (userRulesUpdated) {
          await User.updateOne(
            { _id: u._id },
            { $set: { 'settings.reminders': u.settings?.reminders } }
          ).catch(() => {});
        }
      }
    } catch {
      // Ignore transient errors cleanly
    }
};

export const startReminderService = () => {
  console.log('[ReminderService] Multi-schedule alarm & due-date reminder engine initialized (15s tick).');

  const initialTimer = setTimeout(() => { runReminderCheck(); }, 3000);
  const interval = setInterval(() => { runReminderCheck(); }, 15000);

  return () => {
    clearTimeout(initialTimer);
    clearInterval(interval);
  };
};
