import mongoose, { Document, Schema } from 'mongoose';

export interface ISupportMessage extends Document {
  userId?: mongoose.Types.ObjectId;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: 'open' | 'resolved';
  emailPreviewUrl?: string;
  createdAt: Date;
}

const SupportMessageSchema: Schema = new Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    name: { type: String, required: true },
    email: { type: String, required: true },
    subject: { type: String, required: true },
    message: { type: String, required: true },
    status: { type: String, enum: ['open', 'resolved'], default: 'open' },
    emailPreviewUrl: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export default mongoose.models.SupportMessage ||
  mongoose.model<ISupportMessage>('SupportMessage', SupportMessageSchema);
