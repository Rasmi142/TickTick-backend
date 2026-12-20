import { Response } from 'express';
import SupportMessage from '../models/SupportMessage';
import Notification from '../models/Notification';
import { AuthRequest } from '../middleware/auth';
import { isDbConnected } from '../services/memoryStore';
import { sendContactEmail } from '../services/emailService';
import { emitUserNotification } from '../services/socketService';

export const submitSupportMessage = async (req: AuthRequest, res: Response) => {
  try {
    const { name, email, subject, message } = req.body;
    if (!name?.trim() || !email?.trim() || !subject?.trim() || !message?.trim()) {
      return res.status(400).json({ message: 'All fields (name, email, subject, message) are required' });
    }

    const emailResult = await sendContactEmail({
      name: name.trim(),
      email: email.trim(),
      subject: subject.trim(),
      message: message.trim(),
    });

    if (!isDbConnected()) {
      return res.status(201).json({
        success: true,
        message: 'Support message submitted & email dispatched successfully!',
        emailSent: emailResult.sent,
        previewUrl: emailResult.previewUrl || null,
      });
    }

    const ticket = await SupportMessage.create({
      userId: req.user?.id,
      name: name.trim(),
      email: email.trim(),
      subject: subject.trim(),
      message: message.trim(),
      emailPreviewUrl: typeof emailResult.previewUrl === 'string' ? emailResult.previewUrl : '',
    });

    if (req.user?.id) {
      const notif = await Notification.create({
        userId: req.user.id,
        message: `Support ticket received: "${subject.trim()}". Confirmation emailed!`,
        isRead: false,
      });
      emitUserNotification(req.user.id, { ...notif.toObject(), id: notif._id });
    }

    res.status(201).json({
      success: true,
      ticket,
      emailSent: emailResult.sent,
      previewUrl: emailResult.previewUrl || null,
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error submitting support message', error });
  }
};

export const getMySupportMessages = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) return res.json([]);
    const tickets = await SupportMessage.find({ userId: req.user.id }).sort({ createdAt: -1 });
    res.json(tickets);
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching support tickets', error });
  }
};
