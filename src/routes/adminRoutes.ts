import express from 'express';
import {
  getStats,
  getUsers,
  createUser,
  getUserById,
  updateUser,
  deleteUser,
  toggleUserStatus,
  bulkDeleteUsers,
  bulkToggleUserStatus,
  getSupportTickets,
  updateSupportTicketStatus,
  deleteSupportTicket,
  broadcastNotification,
  getAllNotifications,
  deleteNotification,
} from '../controllers/adminController';
import { authenticate, authorizeAdmin } from '../middleware/auth';

const router = express.Router();

router.use(authenticate, authorizeAdmin);

router.get('/stats', getStats);
router.get('/users', getUsers);
router.post('/users', createUser);
router.get('/users/:id', getUserById);
router.put('/users/:id', updateUser);
router.delete('/users/:id', deleteUser);
router.put('/users/:id/status', toggleUserStatus);
router.post('/users/bulk-delete', bulkDeleteUsers);
router.post('/users/bulk-status', bulkToggleUserStatus);

router.get('/support', getSupportTickets);
router.put('/support/:id', updateSupportTicketStatus);
router.delete('/support/:id', deleteSupportTicket);

router.get('/notifications', getAllNotifications);
router.post('/notifications', broadcastNotification);
router.delete('/notifications/:id', deleteNotification);

export default router;
