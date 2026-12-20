import express from 'express';
import { getActivityLogs, logActivity } from '../controllers/activityController';
import { authenticate } from '../middleware/auth';

const router = express.Router();

router.use(authenticate);

router.get('/', getActivityLogs);
router.post('/', logActivity);

export default router;
