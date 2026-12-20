import mongoose from 'mongoose';

export const isDbConnected = (): boolean => mongoose.connection.readyState === 1;

export interface IMemUser {
  _id: string;
  id?: string;
  name: string;
  email: string;
  password: string;
  role: 'user' | 'admin';
  isActive: boolean;
  avatarUrl?: string;
  teamId?: string;
  settings?: any;
  createdAt: Date;
  updatedAt: Date;
}

export interface IMemCategory {
  _id: string;
  id?: string;
  categoryName: string;
  userId: string;
  createdAt: Date;
}

export interface IMemTask {
  _id: string;
  id?: string;
  title: string;
  description: string;
  deadline: Date;
  priority: 'low' | 'medium' | 'high';
  status: 'pending' | 'in-progress' | 'completed';
  userId: string;
  categoryId?: string;
  assignees: string[];
  tags: string[];
  attachments: string[];
  subtasks: { id: string; title: string; isCompleted: boolean }[];
  estimatedMinutes?: number;
  energyLevel?: 'high' | 'medium' | 'low';
  dependencies?: string[];
  postponeCount?: number;
  scheduledDate?: string;
  scheduledSlot?: string;
  focusMinutesLogged?: number;
  completedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IMemNote {
  _id: string;
  id?: string;
  title: string;
  content: string;
  color: string;
  isLocked: boolean;
  lockType?: 'pin' | 'biometric' | 'none';
  pin?: string;
  biometricCredentialId?: string;
  userId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface IMemTeam {
  _id: string;
  id?: string;
  name: string;
  ownerId: string;
  members: { userId: string; email?: string; role: string; addedAt: Date }[];
  createdAt: Date;
}

export interface IMemNotification {
  _id: string;
  id?: string;
  userId: string;
  message: string;
  type: string;
  isRead: boolean;
  taskId?: string;
  createdAt: Date;
}

class MemoryStore {
  users: IMemUser[] = [];
  categories: IMemCategory[] = [];
  tasks: IMemTask[] = [];
  notes: IMemNote[] = [];
  teams: IMemTeam[] = [];
  notifications: IMemNotification[] = [];

  generateId(): string {
    return new mongoose.Types.ObjectId().toString();
  }
}

export const memoryStore = new MemoryStore();
