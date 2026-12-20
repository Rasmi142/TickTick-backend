import { Response } from 'express';
import Category from '../models/Category';
import { AuthRequest } from '../middleware/auth';
import { isDbConnected, memoryStore } from '../services/memoryStore';
import { extractWorkspaceMode, getWorkspaceScope } from '../services/teamAccess';

export const createCategory = async (req: AuthRequest, res: Response) => {
  try {
    const { categoryName } = req.body;
    if (!categoryName || !categoryName.trim()) {
      return res.status(400).json({ message: 'Category name is required' });
    }

    if (!isDbConnected()) {
      const existing = memoryStore.categories.find(
        c => c.categoryName.toLowerCase() === categoryName.trim().toLowerCase() && c.userId === req.user.id
      );
      if (existing) return res.status(400).json({ message: 'Category already exists' });

      const id = memoryStore.generateId();
      const newCat = {
        _id: id,
        id,
        categoryName: categoryName.trim(),
        userId: req.user.id,
        createdAt: new Date(),
      };
      memoryStore.categories.push(newCat);
      return res.status(201).json(newCat);
    }

    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
    if (scope.isReadOnlyViewer) {
      return res.status(403).json({ message: 'View-only (Viewer) members cannot create categories in this workspace.' });
    }

    const existing = await Category.findOne({
      categoryName: categoryName.trim(),
      userId: { $in: scope.readableUserIds },
    });
    if (existing) return res.status(400).json({ message: 'Category already exists' });

    const category = new Category({ 
      categoryName: categoryName.trim(),
      userId: req.user.id 
    });
    await category.save();
    
    res.status(201).json({
      id: category._id,
      _id: category._id,
      categoryName: category.categoryName,
      userId: category.userId
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error creating category', error });
  }
};

export const getCategories = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      const list = memoryStore.categories
        .filter(c => c.userId === req.user.id)
        .map(c => ({ id: c._id, _id: c._id, categoryName: c.categoryName, userId: c.userId }));
      return res.json(list);
    }

    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
    const categories = await Category.find({ userId: { $in: scope.readableUserIds } }).sort({ createdAt: 1 });
    const formatted = categories.map(c => ({
      id: c._id,
      _id: c._id,
      categoryName: c.categoryName,
      userId: c.userId
    }));
    res.json(formatted);
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching categories', error });
  }
};

export const updateCategory = async (req: AuthRequest, res: Response) => {
  try {
    const { categoryName } = req.body;

    if (!isDbConnected()) {
      const cat = memoryStore.categories.find(c => c._id === req.params.id && c.userId === req.user.id);
      if (!cat) return res.status(404).json({ message: 'Category not found' });
      cat.categoryName = categoryName;
      return res.json({ id: cat._id, _id: cat._id, categoryName: cat.categoryName, userId: cat.userId });
    }

    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
    if (scope.isReadOnlyViewer) {
      return res.status(403).json({ message: 'View-only (Viewer) members cannot edit categories in this workspace.' });
    }

    const category = await Category.findOneAndUpdate(
      { _id: req.params.id, userId: { $in: scope.editableUserIds } },
      { categoryName },
      { new: true }
    );
    if (!category) return res.status(404).json({ message: 'Category not found' });
    res.json({
      id: category._id,
      _id: category._id,
      categoryName: category.categoryName,
      userId: category.userId
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error updating category', error });
  }
};

export const deleteCategory = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      const idx = memoryStore.categories.findIndex(c => c._id === req.params.id && c.userId === req.user.id);
      if (idx === -1) return res.status(404).json({ message: 'Category not found' });
      memoryStore.categories.splice(idx, 1);
      return res.json({ message: 'Category deleted successfully' });
    }

    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
    if (scope.isReadOnlyViewer) {
      return res.status(403).json({ message: 'View-only (Viewer) members cannot delete categories in this workspace.' });
    }

    const category = await Category.findOneAndDelete({
      _id: req.params.id,
      userId: { $in: scope.editableUserIds },
    });
    if (!category) return res.status(404).json({ message: 'Category not found' });
    res.json({ message: 'Category deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: 'Server error deleting category', error });
  }
};
