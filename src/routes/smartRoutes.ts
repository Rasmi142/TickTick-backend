import express from 'express';
import { authenticate } from '../middleware/auth';
import {
  parseSmartInput,
  captureSmartTasks,
  getSmartHub,
  updateSmartPreferences,
  smartRescheduleOverdue,
  breakdownTaskWithAI,
  logFocusSession,
} from '../controllers/smartController';

const router = express.Router();

router.use(authenticate);

router.post('/parse', parseSmartInput);
router.post('/capture', captureSmartTasks);
router.get('/hub', getSmartHub);
router.put('/preferences', updateSmartPreferences);
router.post('/reschedule', smartRescheduleOverdue);
router.post('/breakdown/:taskId', breakdownTaskWithAI);
router.post('/focus/:taskId', logFocusSession);

export default router;
