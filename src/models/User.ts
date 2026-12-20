import mongoose, { Document, Schema } from 'mongoose';

export interface IReminderRule {
  id: string;
  label: string;
  time: string;
  days?: string[];
  specificDate?: string;
  type: 'daily' | 'overdue' | 'urgent' | 'due_today';
  channel: 'both' | 'email' | 'in_app';
  enabled: boolean;
  lastTriggeredSlot?: string;
}

export interface IUser extends Document {
  name: string;
  email: string;
  password?: string;
  role: 'user' | 'admin';
  isActive: boolean;
  needsPasswordSetup?: boolean;
  avatarUrl?: string;
  teamId?: mongoose.Types.ObjectId;
  settings?: {
    theme?: string;
    remindersEnabled?: boolean;
    emailNotifications?: boolean;
    dueLeadMinutes?: number;
    quietHoursEnabled?: boolean;
    quietHoursStart?: string;
    quietHoursEnd?: string;
    reminderTime?: string;
    reminderType?: string;
    dailyWorkloadLimitMinutes?: number;
    preferredEnergyPeak?: 'morning' | 'afternoon' | 'evening';
    reminders?: IReminderRule[];
  };
  createdAt: Date;
  updatedAt: Date;
}

const ReminderRuleSchema = new Schema(
  {
    id: { type: String, required: true },
    label: { type: String, required: true },
    time: { type: String, required: true },
    days: { type: [String], default: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] },
    specificDate: { type: String, default: '' },
    type: { type: String, enum: ['daily', 'overdue', 'urgent', 'due_today'], default: 'daily' },
    channel: { type: String, enum: ['both', 'email', 'in_app'], default: 'both' },
    enabled: { type: Boolean, default: true },
    lastTriggeredSlot: { type: String, default: '' },
  },
  { _id: false }
);

const UserSchema: Schema = new Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    role: { type: String, enum: ['user', 'admin'], default: 'user' },
    isActive: { type: Boolean, default: true },
    needsPasswordSetup: { type: Boolean, default: false },
    avatarUrl: { type: String, default: '' },
    teamId: { type: mongoose.Schema.Types.ObjectId, ref: 'Team' },
    settings: {
      theme: { type: String, default: 'dark' },
      remindersEnabled: { type: Boolean, default: true },
      emailNotifications: { type: Boolean, default: true },
      dueLeadMinutes: { type: Number, default: 60 },
      quietHoursEnabled: { type: Boolean, default: false },
      quietHoursStart: { type: String, default: '22:00' },
      quietHoursEnd: { type: String, default: '07:00' },
      reminderTime: { type: String, default: '09:00' },
      reminderType: { type: String, default: 'daily' },
      dailyWorkloadLimitMinutes: { type: Number, default: 240 },
      preferredEnergyPeak: { type: String, enum: ['morning', 'afternoon', 'evening'], default: 'morning' },
      reminders: {
        type: [ReminderRuleSchema],
        default: [
          {
            id: 'default-morning',
            label: 'Morning Task Digest',
            time: '09:00',
            days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
            specificDate: '',
            type: 'daily',
            channel: 'both',
            enabled: true,
            lastTriggeredSlot: '',
          },
        ],
      },
    },
  },
  { timestamps: true }
);

export default mongoose.models.User || mongoose.model<IUser>('User', UserSchema);
