import mongoose, { Document, Schema } from 'mongoose';

export interface ISubtask {
  id: string;
  title: string;
  isCompleted: boolean;
}

export interface ITask extends Document {
  title: string;
  description: string;
  deadline: Date;
  priority: 'low' | 'medium' | 'high';
  status: 'pending' | 'in-progress' | 'completed';
  userId: mongoose.Types.ObjectId;
  categoryId?: mongoose.Types.ObjectId;
  assignees: string[];
  tags: string[];
  attachments: string[];
  subtasks: ISubtask[];
  estimatedMinutes: number;
  energyLevel: 'high' | 'medium' | 'low';
  dependencies: string[];
  postponeCount: number;
  scheduledDate?: string;
  scheduledSlot?: string;
  focusMinutesLogged: number;
  completedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const SubtaskSchema = new Schema(
  {
    id: { type: String, required: true },
    title: { type: String, required: true },
    isCompleted: { type: Boolean, default: false },
  },
  { _id: false }
);

const TaskSchema: Schema = new Schema(
  {
    title: { type: String, required: true },
    description: { type: String, default: '' },
    deadline: { type: Date, required: true },
    priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    status: { type: String, enum: ['pending', 'in-progress', 'completed'], default: 'pending' },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category' },
    assignees: { type: [String], default: [] },
    tags: { type: [String], default: [] },
    attachments: { type: [String], default: [] },
    subtasks: { type: [SubtaskSchema], default: [] },
    estimatedMinutes: { type: Number, default: 30, min: 5, max: 600 },
    energyLevel: { type: String, enum: ['high', 'medium', 'low'], default: 'medium' },
    dependencies: { type: [String], default: [] },
    postponeCount: { type: Number, default: 0 },
    scheduledDate: { type: String, default: '' },
    scheduledSlot: { type: String, default: '' },
    focusMinutesLogged: { type: Number, default: 0 },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export default mongoose.models.Task || mongoose.model<ITask>('Task', TaskSchema);
