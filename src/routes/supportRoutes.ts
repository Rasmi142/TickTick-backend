import express from 'express';
import { submitSupportMessage, getMySupportMessages } from '../controllers/supportController';
import { authenticate } from '../middleware/auth';

const router = express.Router();

router.post('/', authenticate, submitSupportMessage);
router.get('/', authenticate, getMySupportMessages);

export default router;
