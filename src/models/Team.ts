import mongoose, { Document, Schema } from 'mongoose';

export interface ITeamMember {
  userId: mongoose.Types.ObjectId;
  name: string;
  email: string;
  role: 'Owner' | 'Admin' | 'Editor' | 'Viewer';
  status: 'Active' | 'Pending';
  joinedAt: Date;
}

export interface ITeam extends Document {
  name: string;
  ownerId: mongoose.Types.ObjectId;
  members: ITeamMember[];
  createdAt: Date;
  updatedAt: Date;
}

const TeamMemberSchema = new Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true },
    email: { type: String, required: true },
    role: { type: String, enum: ['Owner', 'Admin', 'Editor', 'Viewer'], default: 'Editor' },
    status: { type: String, enum: ['Active', 'Pending'], default: 'Active' },
    joinedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const TeamSchema: Schema = new Schema(
  {
    name: { type: String, required: true, default: 'My Workspace Team' },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    members: { type: [TeamMemberSchema], default: [] },
  },
  { timestamps: true }
);

export default mongoose.models.Team || mongoose.model<ITeam>('Team', TeamSchema);
