import mongoose, { Document, Schema } from 'mongoose';

export interface ICategory extends Document {
  categoryName: string;
  userId: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const CategorySchema: Schema = new Schema(
  {
    categoryName: { type: String, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

// Compound index so a user cannot create duplicate categories, but different users can have categories with the same name (e.g. "Work")
CategorySchema.index({ categoryName: 1, userId: 1 }, { unique: true });

export default mongoose.models.Category || mongoose.model<ICategory>('Category', CategorySchema);
