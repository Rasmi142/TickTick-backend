import express from 'express';
import {
  getTeamWorkspace,
  updateTeamName,
  getTeam,
  inviteMember,
  acceptInvite,
  updateMemberRole,
  removeMember,
} from '../controllers/teamController';
import { authenticate } from '../middleware/auth';

const router = express.Router();

router.use(authenticate);

router.get('/', getTeamWorkspace);
router.put('/', updateTeamName);
router.get('/members', getTeam);
router.post('/invite', inviteMember);
router.post('/accept', acceptInvite);
router.put('/members/:memberId', updateMemberRole);
router.delete('/members/:memberId', removeMember);

export default router;
