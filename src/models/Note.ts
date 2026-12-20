import mongoose, { Document, Schema } from 'mongoose';

export interface INote extends Document {
  userId: mongoose.Types.ObjectId;
  title: string;
  content: string;
  color: string;
  imageUrl?: string;
  isLocked: boolean;
  lockType?: 'pin' | 'biometric' | 'none';
  pin?: string;
  biometricCredentialId?: string;
  createdAt: Date;
  updatedAt: Date;
}

const NoteSchema: Schema = new Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, default: '' },
    content: { type: String, default: '' },
    color: { type: String, default: '#1a1f2e' },
    imageUrl: { type: String, default: '' },
    isLocked: { type: Boolean, default: false },
    lockType: { type: String, enum: ['pin', 'biometric', 'none'], default: 'none' },
    pin: { type: String, default: '' },
    biometricCredentialId: { type: String, default: '' },
  },
  { timestamps: true }
);

export default mongoose.models.Note || mongoose.model<INote>('Note', NoteSchema);
