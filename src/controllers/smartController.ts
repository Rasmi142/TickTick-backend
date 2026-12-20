import { Response } from 'express';
import Task from '../models/Task';
import Category from '../models/Category';
import User from '../models/User';
import Notification from '../models/Notification';
import ActivityLog from '../models/ActivityLog';
import { AuthRequest } from '../middleware/auth';
import { isDbConnected, memoryStore } from '../services/memoryStore';
import { emitUserNotification } from '../services/socketService';
import { extractWorkspaceMode, getWorkspaceScope } from '../services/teamAccess';
import {
  analyzeSmartWorkspace,
  generateTaskBreakdown,
  parseBrainDumpToTasks,
} from '../services/smartEngine';

export const parseSmartInput = async (req: AuthRequest, res: Response) => {
  try {
    const { text } = req.body || {};
    if (!text || !String(text).trim()) {
      return res.status(400).json({ message: 'Please enter a task sentence or brain dump text to parse.' });
    }

    let categories: any[] = [];
    if (!isDbConnected()) {
      categories = memoryStore.categories.filter((c) => c.userId === req.user.id);
    } else {
      const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
      categories = await Category.find({ userId: { $in: scope.readableUserIds } }).lean();
    }

    const parsedTasks = parseBrainDumpToTasks(String(text), categories);
    res.json({ parsedTasks });
  } catch (error) {
    res.status(500).json({ message: 'Server error parsing smart task input', error });
  }
};

export const captureSmartTasks = async (req: AuthRequest, res: Response) => {
  try {
    const { text, tasks: preParsed } = req.body || {};

    if (!isDbConnected()) {
      const categories = memoryStore.categories.filter((c) => c.userId === req.user.id);
      const parsed = Array.isArray(preParsed) && preParsed.length > 0
        ? preParsed
        : parseBrainDumpToTasks(String(text || ''), categories);

      const createdList: any[] = [];
      for (const item of parsed) {
        const id = memoryStore.generateId();
        const t = {
          _id: id,
          id,
          title: item.title,
          description: item.description || '',
          deadline: item.deadline ? new Date(item.deadline) : new Date(Date.now() + 86400000),
          priority: item.priority || 'medium',
          status: 'pending' as const,
          categoryId: item.categoryId || undefined,
          assignees: [],
          tags: item.tags || [],
          attachments: [],
          subtasks: item.subtasks || [],
          estimatedMinutes: item.estimatedMinutes || 30,
          energyLevel: item.energyLevel || 'medium',
          userId: req.user.id,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        memoryStore.tasks.push(t);
        createdList.push(t);
      }
      return res.status(201).json({ created: createdList, count: createdList.length });
    }

    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
    if (scope.isReadOnlyViewer) {
      return res.status(403).json({ message: 'View-only (Viewer) members cannot capture tasks into this workspace.' });
    }

    const categories = await Category.find({ userId: { $in: scope.readableUserIds } });
    const parsed = Array.isArray(preParsed) && preParsed.length > 0
      ? preParsed
      : parseBrainDumpToTasks(String(text || ''), categories);

    if (parsed.length === 0) {
      return res.status(400).json({ message: 'No actionable tasks detected from input.' });
    }

    const createdTasks: any[] = [];
    for (const item of parsed) {
      let categoryId = item.categoryId;
      if (!categoryId && item.suggestedCategory) {
        let cat = await Category.findOne({
          categoryName: new RegExp(`^${String(item.suggestedCategory).trim()}$`, 'i'),
          userId: req.user.id,
        });
        if (!cat) {
          cat = await Category.create({ categoryName: String(item.suggestedCategory).trim(), userId: req.user.id });
        }
        categoryId = String(cat._id);
      }

      const task = await Task.create({
        title: String(item.title || '').trim(),
        description: item.description || '',
        deadline: item.deadline ? new Date(item.deadline) : new Date(Date.now() + 86400000),
        priority: ['low', 'medium', 'high'].includes(item.priority) ? item.priority : 'medium',
        status: 'pending',
        categoryId: categoryId || undefined,
        tags: Array.isArray(item.tags) ? item.tags : [],
        subtasks: Array.isArray(item.subtasks) ? item.subtasks : [],
        estimatedMinutes: Number(item.estimatedMinutes || 30),
        energyLevel: ['high', 'medium', 'low'].includes(item.energyLevel) ? item.energyLevel : 'medium',
        userId: req.user.id,
      });

      const populated = await Task.findById(task._id).populate('categoryId');
      if (populated) createdTasks.push({ ...populated.toObject(), id: populated._id });
    }

    try {
      await ActivityLog.create({
        userId: req.user.id,
        action: 'Smart Task Capture',
        details: `Captured ${createdTasks.length} smart task(s).`,
      });
      const notif = await Notification.create({
        userId: req.user.id,
        message: `Smart Capture added ${createdTasks.length} task(s) to your planner!`,
        isRead: false,
      });
      emitUserNotification(req.user.id, { ...notif.toObject(), id: notif._id });
    } catch {}

    res.status(201).json({ created: createdTasks, count: createdTasks.length });
  } catch (error) {
    res.status(500).json({ message: 'Server error capturing smart tasks', error });
  }
};

export const getSmartHub = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      const u = memoryStore.users.find((x) => x._id === req.user.id);
      const tasks = memoryStore.tasks.filter((t) => t.userId === req.user.id);
      return res.json(analyzeSmartWorkspace(tasks, u?.settings));
    }

    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
    const taskFilter: any =
      scope.workspaceMode === 'personal'
        ? { userId: req.user.id }
        : {
            $or: [
              { userId: { $in: scope.readableUserIds } },
              { assignees: { $in: scope.assigneePatterns } },
            ],
          };

    const [user, tasks] = await Promise.all([
      User.findById(req.user.id).select('settings'),
      Task.find(taskFilter).populate('categoryId').lean(),
    ]);

    const analysis = analyzeSmartWorkspace(tasks, user?.settings || {});
    res.json(analysis);
  } catch (error) {
    res.status(500).json({ message: 'Server error computing smart insights', error });
  }
};

export const updateSmartPreferences = async (req: AuthRequest, res: Response) => {
  try {
    const { dailyWorkloadLimitMinutes, preferredEnergyPeak } = req.body || {};

    if (!isDbConnected()) {
      const u = memoryStore.users.find((x) => x._id === req.user.id);
      if (u) {
        u.settings = {
          ...(u.settings || {}),
          ...(dailyWorkloadLimitMinutes ? { dailyWorkloadLimitMinutes: Number(dailyWorkloadLimitMinutes) } : {}),
          ...(preferredEnergyPeak ? { preferredEnergyPeak } : {}),
        };
      }
      return res.json({ settings: u?.settings });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const existingSettings =
      typeof (user.settings as any)?.toObject === 'function'
        ? (user.settings as any).toObject()
        : (user.settings || {});

    user.settings = {
      ...existingSettings,
      ...(dailyWorkloadLimitMinutes
        ? { dailyWorkloadLimitMinutes: Math.max(60, Math.min(720, Number(dailyWorkloadLimitMinutes))) }
        : {}),
      ...(preferredEnergyPeak && ['morning', 'afternoon', 'evening'].includes(preferredEnergyPeak)
        ? { preferredEnergyPeak }
        : {}),
    };
    await user.save();

    res.json({
      dailyWorkloadLimitMinutes: user.settings?.dailyWorkloadLimitMinutes ?? 240,
      preferredEnergyPeak: user.settings?.preferredEnergyPeak || 'morning',
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error updating smart planner settings', error });
  }
};

export const smartRescheduleOverdue = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      const now = new Date();
      const overdue = memoryStore.tasks.filter(
        (t) => t.userId === req.user.id && t.status !== 'completed' && new Date(t.deadline) < now
      );
      let dayOffset = 0;
      overdue.forEach((t, idx) => {
        if (idx > 0 && idx % 3 === 0) dayOffset++;
        const nextDue = new Date();
        nextDue.setDate(nextDue.getDate() + dayOffset);
        nextDue.setHours(10 + (idx % 3) * 2, 0, 0, 0);
        t.deadline = nextDue;
        t.postponeCount = (t.postponeCount || 0) + 1;
      });
      return res.json({ rescheduledCount: overdue.length, message: `Replanned ${overdue.length} task(s) cleanly.` });
    }

    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
    if (scope.isReadOnlyViewer) {
      return res.status(403).json({ message: 'View-only (Viewer) members cannot reschedule workspace tasks.' });
    }

    const [user, tasks] = await Promise.all([
      User.findById(req.user.id).select('settings'),
      Task.find({
        ...(scope.workspaceMode === 'personal'
          ? { userId: req.user.id }
          : { userId: { $in: scope.editableUserIds } }),
        status: { $ne: 'completed' },
      }),
    ]);

    const dailyLimit = Number(user?.settings?.dailyWorkloadLimitMinutes || 240);
    const analysis = analyzeSmartWorkspace(tasks, user?.settings || {});

    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    const dayBuckets = new Map<number, number>();
    dayBuckets.set(0, 0);

    // Reserve capacity already planned today that is NOT overdue
    for (const item of analysis.adaptivePlanner.todayPlan) {
      if (new Date(item.deadline) >= now) {
        dayBuckets.set(0, (dayBuckets.get(0) || 0) + item.estimatedMinutes);
      }
    }

    const tasksToReplan = analysis.prioritizedTasks.filter(
      (s) => new Date(s.deadline) < now || (analysis.workloadGuardian.isOverloaded && !analysis.adaptivePlanner.todayPlan.some((p) => p.taskId === s.taskId))
    );

    const updatedSummary: { id: string; title: string; newDeadline: string }[] = [];

    for (const item of tasksToReplan) {
      let assignedOffset = 0;
      while (assignedOffset < 7) {
        const used = dayBuckets.get(assignedOffset) || 0;
        if (used + item.estimatedMinutes <= dailyLimit || assignedOffset === 6) {
          dayBuckets.set(assignedOffset, used + item.estimatedMinutes);
          break;
        }
        assignedOffset++;
      }

      const targetDate = new Date();
      targetDate.setDate(targetDate.getDate() + assignedOffset);
      const slotHour = assignedOffset === 0 ? Math.max(now.getHours() + 1, 10) : 10 + (updatedSummary.length % 4) * 2;
      targetDate.setHours(Math.min(20, slotHour), 0, 0, 0);

      const dateStr = `${targetDate.getFullYear()}-${String(targetDate.getMonth() + 1).padStart(2, '0')}-${String(targetDate.getDate()).padStart(2, '0')}`;
      await Task.findByIdAndUpdate(item.taskId, {
        deadline: targetDate,
        scheduledDate: dateStr,
        $inc: { postponeCount: 1 },
      });

      updatedSummary.push({ id: item.taskId, title: item.title, newDeadline: targetDate.toISOString() });
    }

    if (updatedSummary.length > 0) {
      const notif = await Notification.create({
        userId: req.user.id,
        message: `Daily Recovery Rescheduler balanced ${updatedSummary.length} task(s) within your ${dailyLimit}m/day cap.`,
        isRead: false,
      });
      emitUserNotification(req.user.id, { ...notif.toObject(), id: notif._id });
    }

    res.json({
      rescheduledCount: updatedSummary.length,
      todayDate: todayStr,
      dailyLimitMinutes: dailyLimit,
      updatedTasks: updatedSummary,
      message:
        updatedSummary.length > 0
          ? `Fresh start ready! Balanced ${updatedSummary.length} task(s) across upcoming days without overloading today.`
          : 'Your schedule is already balanced within daily workload limits.',
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error rescheduling tasks', error });
  }
};

export const breakdownTaskWithAI = async (req: AuthRequest, res: Response) => {
  try {
    const taskId = String(req.params.taskId);

    if (!isDbConnected()) {
      const task = memoryStore.tasks.find((t) => t._id === taskId && t.userId === req.user.id);
      if (!task) return res.status(404).json({ message: 'Task not found' });
      const steps = generateTaskBreakdown(task.title, task.description);
      task.subtasks = [...(task.subtasks || []), ...steps];
      return res.json({ ...task, id: task._id });
    }

    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
    if (scope.isReadOnlyViewer) {
      return res.status(403).json({ message: 'View-only (Viewer) members cannot modify tasks.' });
    }

    const task = await Task.findOne(
      scope.workspaceMode === 'personal'
        ? { _id: taskId, userId: req.user.id }
        : {
            _id: taskId,
            $or: [
              { userId: { $in: scope.editableUserIds } },
              { assignees: { $in: scope.assigneePatterns } },
            ],
          }
    ).populate('categoryId');

    if (!task) return res.status(404).json({ message: 'Task not found' });

    const catName = typeof task.categoryId === 'object' ? (task.categoryId as any)?.categoryName : '';
    const generatedSteps = generateTaskBreakdown(task.title, task.description, catName);
    const merged = [...(task.subtasks || []), ...generatedSteps];
    task.subtasks = merged as any;
    await task.save();

    res.json({ ...task.toObject(), id: task._id });
  } catch (error) {
    res.status(500).json({ message: 'Server error breaking down task', error });
  }
};

export const logFocusSession = async (req: AuthRequest, res: Response) => {
  try {
    const taskId = String(req.params.taskId);
    const { minutes = 25, completeTask = false } = req.body || {};
    const addMins = Math.max(1, Math.min(240, Number(minutes)));

    if (!isDbConnected()) {
      const task = memoryStore.tasks.find((t) => t._id === taskId && t.userId === req.user.id);
      if (!task) return res.status(404).json({ message: 'Task not found' });
      task.focusMinutesLogged = (task.focusMinutesLogged || 0) + addMins;
      if (completeTask) {
        task.status = 'completed';
        task.completedAt = new Date();
      }
      return res.json({ ...task, id: task._id });
    }

    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
    if (scope.isReadOnlyViewer) {
      return res.status(403).json({ message: 'View-only (Viewer) members cannot log focus modifications on team tasks.' });
    }

    const task = await Task.findOne(
      scope.workspaceMode === 'personal'
        ? { _id: taskId, userId: req.user.id }
        : {
            _id: taskId,
            $or: [
              { userId: { $in: scope.editableUserIds } },
              { assignees: { $in: scope.assigneePatterns } },
            ],
          }
    );
    if (!task) return res.status(404).json({ message: 'Task not found' });

    task.focusMinutesLogged = (task.focusMinutesLogged || 0) + addMins;
    if (completeTask) {
      task.status = 'completed';
      task.completedAt = new Date();
    } else if (task.status === 'pending') {
      task.status = 'in-progress';
    }
    await task.save();

    try {
      const notif = await Notification.create({
        userId: req.user.id,
        message: completeTask
          ? `Focus complete (${addMins}m)! "${task.title}" marked Completed!`
          : `Logged ${addMins}m deep focus on "${task.title}".`,
        taskId: task._id,
        isRead: false,
      });
      emitUserNotification(req.user.id, { ...notif.toObject(), id: notif._id });
    } catch {}

    res.json({ ...task.toObject(), id: task._id });
  } catch (error) {
    res.status(500).json({ message: 'Server error logging focus session', error });
  }
};
