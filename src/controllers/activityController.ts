import { Response } from 'express';
import ActivityLog from '../models/ActivityLog';
import { AuthRequest } from '../middleware/auth';
import { extractWorkspaceMode, getWorkspaceScope } from '../services/teamAccess';

export const getActivityLogs = async (req: AuthRequest, res: Response) => {
  try {
    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
    const logs = await ActivityLog.find({ userId: { $in: scope.readableUserIds } })
      .sort({ createdAt: -1 })
      .limit(50);
    res.json(logs);
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching activity logs', error });
  }
};

export const logActivity = async (req: AuthRequest, res: Response) => {
  try {
    const { action, details } = req.body;
    if (!action) return res.status(400).json({ message: 'Action is required' });

    const log = new ActivityLog({
      userId: req.user.id,
      action,
      details: details || ''
    });
    await log.save();
    res.status(201).json(log);
  } catch (error) {
    res.status(500).json({ message: 'Server error creating activity log', error });
  }
};
