import { Response } from 'express';
import Task from '../models/Task';
import Notification from '../models/Notification';
import ActivityLog from '../models/ActivityLog';
import { AuthRequest } from '../middleware/auth';
import { isDbConnected, memoryStore } from '../services/memoryStore';
import { emitUserNotification } from '../services/socketService';
import { extractWorkspaceMode, getWorkspaceScope } from '../services/teamAccess';

export const createTask = async (req: AuthRequest, res: Response) => {
  try {
    const { 
      title, 
      description, 
      deadline, 
      priority, 
      status, 
      categoryId, 
      assignees, 
      tags, 
      attachments, 
      subtasks,
      estimatedMinutes,
      energyLevel,
      dependencies,
      scheduledDate,
      scheduledSlot,
    } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ message: 'Task title is required' });
    }

    if (!isDbConnected()) {
      const id = memoryStore.generateId();
      const newTask = {
        _id: id,
        id,
        title: title.trim(),
        description: description || '',
        deadline: deadline ? new Date(deadline) : new Date(Date.now() + 86400000),
        priority: priority || 'medium',
        status: status || 'pending',
        categoryId: categoryId || undefined,
        assignees: Array.isArray(assignees) ? assignees : [],
        tags: Array.isArray(tags) ? tags : [],
        attachments: Array.isArray(attachments) ? attachments : [],
        subtasks: Array.isArray(subtasks) ? subtasks : [],
        userId: req.user.id,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      memoryStore.tasks.push(newTask);
      const createdNotif = {
        _id: memoryStore.generateId(),
        userId: req.user.id,
        message: `New task created: "${newTask.title}"`,
        type: 'task',
        taskId: newTask._id,
        isRead: false,
        createdAt: new Date(),
      };
      memoryStore.notifications.unshift(createdNotif);
      emitUserNotification(req.user.id, createdNotif);
      return res.status(201).json(newTask);
    }

    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
    if (scope.isReadOnlyViewer) {
      return res.status(403).json({ message: 'View-only (Viewer) members cannot create tasks in this workspace.' });
    }

    const task = new Task({
      title: title.trim(),
      description: description || '',
      deadline: deadline ? new Date(deadline) : new Date(Date.now() + 86400000),
      priority: priority || 'medium',
      status: status || 'pending',
      categoryId: categoryId || undefined,
      assignees: Array.isArray(assignees) ? assignees : [],
      tags: Array.isArray(tags) ? tags : [],
      attachments: Array.isArray(attachments) ? attachments : [],
      subtasks: Array.isArray(subtasks) ? subtasks : [],
      estimatedMinutes: typeof estimatedMinutes === 'number' ? estimatedMinutes : 30,
      energyLevel: ['high', 'medium', 'low'].includes(energyLevel) ? energyLevel : 'medium',
      dependencies: Array.isArray(dependencies) ? dependencies : [],
      scheduledDate: typeof scheduledDate === 'string' ? scheduledDate : '',
      scheduledSlot: typeof scheduledSlot === 'string' ? scheduledSlot : '',
      userId: req.user.id
    });

    await task.save();
    const populated = await Task.findById(task._id).populate('categoryId');

    try {
      await ActivityLog.create({
        userId: req.user.id,
        action: 'Task Created',
        details: `Created task: "${task.title}"`,
      });
      const notif = await Notification.create({
        userId: req.user.id,
        message: `New task created: "${task.title}"`,
        taskId: task._id,
        isRead: false,
      });
      emitUserNotification(req.user.id, { ...notif.toObject(), id: notif._id });
    } catch (e) {}

    res.status(201).json({
      ...populated.toObject(),
      id: populated._id
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error creating task', error });
  }
};

export const getTasks = async (req: AuthRequest, res: Response) => {
  try {
    const { status, priority, categoryId, search, sortBy } = req.query;

    if (!isDbConnected()) {
      let filtered = memoryStore.tasks.filter(t => t.userId === req.user.id);
      if (status && status !== 'all') {
        filtered = filtered.filter(t => t.status === status);
      }
      if (priority && priority !== 'all') {
        filtered = filtered.filter(t => t.priority === priority);
      }
      if (categoryId && categoryId !== 'all') {
        filtered = filtered.filter(t => t.categoryId === categoryId);
      }
      if (search && typeof search === 'string' && search.trim()) {
        const queryStr = search.trim().toLowerCase();
        filtered = filtered.filter(t => t.title.toLowerCase().includes(queryStr));
      }
      if (sortBy === 'created') {
        filtered.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      } else {
        filtered.sort((a, b) => a.deadline.getTime() - b.deadline.getTime());
      }
      return res.json(filtered.map(t => ({ ...t, id: t._id })));
    }

    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));

    const query: any =
      scope.workspaceMode === 'personal'
        ? { userId: req.user.id }
        : {
            $or: [
              { userId: { $in: scope.readableUserIds } },
              { assignees: { $in: scope.assigneePatterns } },
            ],
          };

    if (status && status !== 'all') {
      query.status = status;
    }
    if (priority && priority !== 'all') {
      query.priority = priority;
    }
    if (categoryId && categoryId !== 'all') {
      query.categoryId = categoryId;
    }
    if (search && typeof search === 'string' && search.trim()) {
      query.title = { $regex: search.trim(), $options: 'i' };
    }

    let sortOption: any = { deadline: 1 };
    if (sortBy === 'created') {
      sortOption = { createdAt: -1 };
    } else if (sortBy === 'deadline-desc') {
      sortOption = { deadline: -1 };
    }

    const tasks = await Task.find(query).populate('categoryId').sort(sortOption);

    const formatted = tasks.map(t => ({
      ...t.toObject(),
      id: t._id
    }));

    res.json(formatted);
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching tasks', error });
  }
};

export const getTaskById = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      const task = memoryStore.tasks.find(t => t._id === req.params.id && t.userId === req.user.id);
      if (!task) return res.status(404).json({ message: 'Task not found' });
      return res.json({ ...task, id: task._id });
    }

    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
    const task = await Task.findOne(
      scope.workspaceMode === 'personal'
        ? { _id: req.params.id, userId: req.user.id }
        : {
            _id: req.params.id,
            $or: [
              { userId: { $in: scope.readableUserIds } },
              { assignees: { $in: scope.assigneePatterns } },
            ],
          }
    ).populate('categoryId');
    if (!task) return res.status(404).json({ message: 'Task not found' });
    res.json({
      ...task.toObject(),
      id: task._id
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching task', error });
  }
};

export const updateTask = async (req: AuthRequest, res: Response) => {
  try {
    const updates = { ...req.body };
    if (updates.deadline) {
      updates.deadline = new Date(updates.deadline);
    }

    if (!isDbConnected()) {
      const task = memoryStore.tasks.find(t => t._id === req.params.id && t.userId === req.user.id);
      if (!task) return res.status(404).json({ message: 'Task not found' });
      const prevStatus = task.status;
      Object.assign(task, updates, { updatedAt: new Date() });
      if (updates.status === 'completed' && prevStatus !== 'completed') {
        const doneNotif = {
          _id: memoryStore.generateId(),
          userId: req.user.id,
          message: `Task completed: "${task.title}"! Great job!`,
          type: 'task',
          taskId: task._id,
          isRead: false,
          createdAt: new Date(),
        };
        memoryStore.notifications.unshift(doneNotif);
        emitUserNotification(req.user.id, doneNotif);
      }
      return res.json({ ...task, id: task._id });
    }

    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
    if (scope.isReadOnlyViewer) {
      return res.status(403).json({ message: 'View-only (Viewer) members cannot edit tasks in this workspace.' });
    }

    const existingTask = await Task.findOne(
      scope.workspaceMode === 'personal'
        ? { _id: req.params.id, userId: req.user.id }
        : {
            _id: req.params.id,
            $or: [
              { userId: { $in: scope.editableUserIds } },
              { assignees: { $in: scope.assigneePatterns } },
            ],
          }
    );
    if (!existingTask) return res.status(404).json({ message: 'Task not found' });

    if (
      updates.deadline &&
      existingTask.deadline &&
      existingTask.status !== 'completed' &&
      new Date(updates.deadline).getTime() > new Date(existingTask.deadline).getTime() + 60000
    ) {
      updates.postponeCount = (existingTask.postponeCount || 0) + 1;
    }

    if (updates.status === 'completed' && existingTask.status !== 'completed') {
      updates.completedAt = new Date();
    } else if (updates.status && updates.status !== 'completed') {
      updates.completedAt = null;
    }

    const task = await Task.findByIdAndUpdate(
      existingTask._id,
      updates,
      { new: true }
    ).populate('categoryId');

    if (!task) return res.status(404).json({ message: 'Task not found' });
    if (updates.status === 'completed') {
      try {
        await ActivityLog.create({
          userId: req.user.id,
          action: 'Task Completed',
          details: `Completed task: "${task.title}"`,
        });
        const notif = await Notification.create({
          userId: req.user.id,
          message: `Task completed: "${task.title}"! Great job!`,
          taskId: task._id,
          isRead: false,
        });
        emitUserNotification(req.user.id, { ...notif.toObject(), id: notif._id });
      } catch (e) {}
    }
    res.json({
      ...task.toObject(),
      id: task._id
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error updating task', error });
  }
};

export const deleteTask = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      const idx = memoryStore.tasks.findIndex(t => t._id === req.params.id && t.userId === req.user.id);
      if (idx === -1) return res.status(404).json({ message: 'Task not found' });
      memoryStore.tasks.splice(idx, 1);
      return res.json({ message: 'Task deleted successfully' });
    }

    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
    if (scope.isReadOnlyViewer) {
      return res.status(403).json({ message: 'View-only (Viewer) members cannot delete tasks in this workspace.' });
    }

    const task = await Task.findOneAndDelete({
      _id: req.params.id,
      userId: { $in: scope.editableUserIds },
    });
    if (!task) return res.status(404).json({ message: 'Task not found' });
    res.json({ message: 'Task deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: 'Server error deleting task', error });
  }
};
