import express from 'express';
import {
  getReminderPreferences,
  saveReminderPreferences,
  addReminderRule,
  updateReminderRule,
  deleteReminderRule,
  sendReminderNow,
} from '../controllers/reminderController';
import { authenticate } from '../middleware/auth';

const router = express.Router();

router.use(authenticate);

router.get('/', getReminderPreferences);
router.post('/', addReminderRule);
router.put('/preferences', saveReminderPreferences);
router.post('/send-now', sendReminderNow);
router.put('/:id', updateReminderRule);
router.delete('/:id', deleteReminderRule);

export default router;
