import { Response } from 'express';
import Note from '../models/Note';
import { AuthRequest } from '../middleware/auth';
import { isDbConnected, memoryStore } from '../services/memoryStore';
import { extractWorkspaceMode, getWorkspaceScope } from '../services/teamAccess';

export const getNotes = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      const list = memoryStore.notes
        .filter(n => n.userId === req.user.id)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      return res.json(list.map(n => ({ ...n, id: n._id })));
    }

    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
    const notes = await Note.find({
      $or: [
        { userId: req.user.id },
        { userId: { $in: scope.readableUserIds }, isLocked: { $ne: true } },
      ],
    }).sort({ createdAt: -1 });
    const formatted = notes.map(n => ({
      ...n.toObject(),
      id: n._id
    }));
    res.json(formatted);
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching notes', error });
  }
};

export const getNoteById = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      const note = memoryStore.notes.find(n => n._id === req.params.id && n.userId === req.user.id);
      if (!note) return res.status(404).json({ message: 'Note not found' });
      return res.json({ ...note, id: note._id });
    }

    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
    const note = await Note.findOne({
      _id: req.params.id,
      $or: [
        { userId: req.user.id },
        { userId: { $in: scope.readableUserIds }, isLocked: { $ne: true } },
      ],
    });
    if (!note) return res.status(404).json({ message: 'Note not found' });
    res.json({
      ...note.toObject(),
      id: note._id
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching note', error });
  }
};

export const createNote = async (req: AuthRequest, res: Response) => {
  try {
    const { title, content, color, imageUrl, isLocked, lockType, pin, biometricCredentialId } = req.body;

    if (!isDbConnected()) {
      const id = memoryStore.generateId();
      const newNote = {
        _id: id,
        id,
        title: title || '',
        content: content || '',
        color: color || '#1a1f2e',
        imageUrl: imageUrl || '',
        isLocked: Boolean(isLocked),
        lockType: lockType || (isLocked ? 'pin' : 'none'),
        pin: pin || '',
        biometricCredentialId: biometricCredentialId || '',
        userId: req.user.id,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      memoryStore.notes.push(newNote);
      return res.status(201).json(newNote);
    }

    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
    if (scope.isReadOnlyViewer) {
      return res.status(403).json({ message: 'View-only (Viewer) members cannot create notes in this workspace.' });
    }

    const note = new Note({
      title: title || '',
      content: content || '',
      color: color || '#1a1f2e',
      imageUrl: imageUrl || '',
      isLocked: Boolean(isLocked),
      lockType: lockType || (isLocked ? 'pin' : 'none'),
      pin: pin || '',
      biometricCredentialId: biometricCredentialId || '',
      userId: req.user.id
    });
    await note.save();
    res.status(201).json({
      ...note.toObject(),
      id: note._id
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error creating note', error });
  }
};

export const updateNote = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      const note = memoryStore.notes.find(n => n._id === req.params.id && n.userId === req.user.id);
      if (!note) return res.status(404).json({ message: 'Note not found' });
      Object.assign(note, req.body, { updatedAt: new Date() });
      return res.json({ ...note, id: note._id });
    }

    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
    if (scope.isReadOnlyViewer) {
      return res.status(403).json({ message: 'View-only (Viewer) members cannot edit notes in this workspace.' });
    }

    const note = await Note.findOneAndUpdate(
      {
        _id: req.params.id,
        $or: [
          { userId: req.user.id },
          { userId: { $in: scope.editableUserIds }, isLocked: { $ne: true } },
        ],
      },
      req.body,
      { new: true }
    );
    if (!note) return res.status(404).json({ message: 'Note not found' });
    res.json({
      ...note.toObject(),
      id: note._id
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error updating note', error });
  }
};

export const deleteNote = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      const idx = memoryStore.notes.findIndex(n => n._id === req.params.id && n.userId === req.user.id);
      if (idx === -1) return res.status(404).json({ message: 'Note not found' });
      memoryStore.notes.splice(idx, 1);
      return res.json({ message: 'Note deleted successfully' });
    }

    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
    if (scope.isReadOnlyViewer) {
      return res.status(403).json({ message: 'View-only (Viewer) members cannot delete notes in this workspace.' });
    }

    const note = await Note.findOneAndDelete({
      _id: req.params.id,
      $or: [
        { userId: req.user.id },
        { userId: { $in: scope.editableUserIds }, isLocked: { $ne: true } },
      ],
    });
    if (!note) return res.status(404).json({ message: 'Note not found' });
    res.json({ message: 'Note deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: 'Server error deleting note', error });
  }
};
