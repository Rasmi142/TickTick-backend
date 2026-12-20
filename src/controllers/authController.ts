import mongoose from 'mongoose';
import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import User from '../models/User';
import Category from '../models/Category';
import Team from '../models/Team';
import Task from '../models/Task';
import { AuthRequest } from '../middleware/auth';
import { isDbConnected, memoryStore } from '../services/memoryStore';
import { isAminaUser, seedStarterWorkspaceForUser } from '../services/seedService';
import { extractWorkspaceMode, getWorkspaceScope } from '../services/teamAccess';

const JWT_SECRET = process.env.JWT_SECRET || 'your_super_secret_key';

export const register = async (req: Request, res: Response) => {
  try {
    const { name, email, password } = req.body;

    if (!isDbConnected()) {
      const existingUser = memoryStore.users.find(u => u.email === email);
      if (existingUser) return res.status(400).json({ message: 'User already exists with this email' });

      const hashedPassword = await bcrypt.hash(password, 10);
      const role = memoryStore.users.length === 0 ? 'admin' : 'user';
      const id = memoryStore.generateId();
      const newUser = {
        _id: id,
        id,
        name,
        email,
        password: hashedPassword,
        role: role as 'admin' | 'user',
        isActive: true,
        avatarUrl: '',
        settings: { emailNotifications: true, pushNotifications: true, theme: 'dark' },
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      memoryStore.users.push(newUser);

      // Seed starter data ONLY if user is Amina Yusuf; all new users start empty
      if (isAminaUser(name, email)) {
        ['Personal', 'Work', 'Study', 'Urgent'].forEach(cat => {
          memoryStore.categories.push({
            _id: memoryStore.generateId(),
            categoryName: cat,
            userId: id,
            createdAt: new Date(),
          });
        });
      }

      const token = jwt.sign({ id: newUser._id, role: newUser.role }, JWT_SECRET, { expiresIn: '7d' });
      return res.status(201).json({
        token,
        user: {
          id: newUser._id,
          _id: newUser._id,
          name: newUser.name,
          email: newUser.email,
          role: newUser.role,
          isActive: newUser.isActive,
          avatarUrl: newUser.avatarUrl,
          settings: newUser.settings,
        },
      });
    }

    const normalizedEmail = String(email || '').trim().toLowerCase();
    const foundAccount = await User.findOne({ email: normalizedEmail });
    const isInvitedPlaceholder = Boolean(
      foundAccount && (foundAccount.needsPasswordSetup || foundAccount.password === 'invited-temp-password')
    );

    if (foundAccount && !isInvitedPlaceholder) {
      return res.status(400).json({ message: 'User already exists with this email' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    let savedUser: any;

    if (foundAccount && isInvitedPlaceholder) {
      // Activate invited placeholder account with user's chosen name & password
      foundAccount.name = String(name || foundAccount.name).trim();
      foundAccount.password = hashedPassword;
      foundAccount.needsPasswordSetup = false;
      foundAccount.isActive = true;
      await foundAccount.save();
      savedUser = foundAccount;
    } else {
      const userCount = await User.countDocuments();
      const role = userCount === 0 ? 'admin' : 'user';

      savedUser = new User({
        name: String(name || '').trim(),
        email: normalizedEmail,
        password: hashedPassword,
        role,
        isActive: true,
        needsPasswordSetup: false,
      });
      await savedUser.save();
    }

    // Auto-activate any pending team invitations matching this email
    try {
      await Team.updateMany(
        { 'members.email': normalizedEmail },
        { $set: { 'members.$[el].status': 'Active', 'members.$[el].name': savedUser.name, 'members.$[el].userId': savedUser._id } },
        { arrayFilters: [{ 'el.email': normalizedEmail }] }
      );
    } catch {}

    // Seed starter workspace ONLY for Amina Yusuf; newly registered users begin with an empty workspace
    if (isAminaUser(savedUser.name, savedUser.email)) {
      await seedStarterWorkspaceForUser(savedUser._id, savedUser.name, savedUser.email);
    }

    const token = jwt.sign({ id: savedUser._id, role: savedUser.role }, JWT_SECRET, { expiresIn: '7d' });

    res.status(201).json({
      token,
      user: {
        id: savedUser._id,
        _id: savedUser._id,
        name: savedUser.name,
        email: savedUser.email,
        role: savedUser.role,
        isActive: savedUser.isActive,
        avatarUrl: savedUser.avatarUrl,
        settings: savedUser.settings
      }
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error during registration', error });
  }
};

export const login = async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;

    if (!isDbConnected()) {
      const user = memoryStore.users.find(u => u.email === email);
      if (!user) return res.status(400).json({ message: 'Invalid email or password' });
      if (!user.isActive) return res.status(403).json({ message: 'Account has been suspended. Please contact administrator.' });

      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch) return res.status(400).json({ message: 'Invalid email or password' });

      const token = jwt.sign({ id: user._id, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
      return res.json({
        token,
        user: {
          id: user._id,
          _id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
          isActive: user.isActive,
          avatarUrl: user.avatarUrl,
          teamId: user.teamId,
          settings: user.settings,
        },
      });
    }

    const normalizedEmail = String(email || '').trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail }) || await User.findOne({ email });
    if (!user) return res.status(400).json({ message: 'Invalid email or password' });
    if (!user.isActive) return res.status(403).json({ message: 'Account has been suspended. Please contact administrator.' });
    if (user.needsPasswordSetup || user.password === 'invited-temp-password') {
      return res.status(400).json({
        message: 'This email was invited to a team. Please complete registration on the Sign Up page to set your password.',
        needsRegistration: true,
      });
    }

    const isMatch = await bcrypt.compare(password, user.password as string);
    if (!isMatch) return res.status(400).json({ message: 'Invalid email or password' });

    const token = jwt.sign({ id: user._id, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
    const scope = await getWorkspaceScope(String(user._id), extractWorkspaceMode(req));

    res.json({
      token,
      user: {
        id: user._id,
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        isActive: user.isActive,
        avatarUrl: user.avatarUrl,
        teamId: user.teamId,
        workspaceMode: scope.workspaceMode,
        workspaceRole: scope.myRole,
        hasExternalTeam: scope.hasExternalTeam,
        sharedTeamName: scope.sharedTeamName,
        sharedTeamRole: scope.sharedTeamRole,
        canEditWorkspace: scope.canEditWorkspace,
        canManageTeam: scope.canManageTeam,
        settings: user.settings
      }
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error during login', error });
  }
};

export const adminLogin = async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body || {};
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!normalizedEmail || !password) {
      return res.status(400).json({ message: 'Administrator email and password are required.' });
    }

    if (!isDbConnected()) {
      const user = memoryStore.users.find(
        (u) => u.email.toLowerCase() === normalizedEmail
      );
      if (!user || !(await bcrypt.compare(password, user.password))) {
        return res.status(400).json({ message: 'Invalid administrator credentials.' });
      }
      if (user.role !== 'admin') {
        return res.status(403).json({ message: 'Access denied. This portal is restricted to Administrators only.' });
      }
      if (!user.isActive) {
        return res.status(403).json({ message: 'Administrator account is suspended.' });
      }
      const token = jwt.sign({ id: user._id, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
      return res.json({
        token,
        user: {
          id: user._id,
          _id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
          isActive: user.isActive,
          avatarUrl: user.avatarUrl,
          settings: user.settings,
        },
      });
    }

    const user = (await User.findOne({ email: normalizedEmail })) || (await User.findOne({ email }));
    if (!user) return res.status(400).json({ message: 'Invalid administrator credentials.' });
    if (user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied. This login portal is strictly for Administrators only.' });
    }
    if (!user.isActive) {
      return res.status(403).json({ message: 'Administrator account is suspended.' });
    }

    const isMatch = await bcrypt.compare(password, user.password as string);
    if (!isMatch) return res.status(400).json({ message: 'Invalid administrator credentials.' });

    const token = jwt.sign({ id: user._id, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: {
        id: user._id,
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        isActive: user.isActive,
        avatarUrl: user.avatarUrl,
        settings: user.settings,
      },
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error during admin login', error });
  }
};

export const getProfile = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      const user = memoryStore.users.find(u => u._id === req.user.id);
      if (!user) return res.status(404).json({ message: 'User not found' });
      return res.json({
        id: user._id,
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        isActive: user.isActive,
        avatarUrl: user.avatarUrl,
        teamId: user.teamId,
        settings: user.settings,
      });
    }

    if (!req.user?.id || !mongoose.Types.ObjectId.isValid(req.user.id)) {
      return res.status(401).json({ message: 'Your session is invalid or expired. Please log in again.' });
    }

    const user = await User.findById(req.user.id).select('-password');
    if (!user) return res.status(404).json({ message: 'User not found' });
    const scope = await getWorkspaceScope(String(user._id), extractWorkspaceMode(req));
    res.json({
      id: user._id,
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      avatarUrl: user.avatarUrl,
      teamId: user.teamId,
      workspaceMode: scope.workspaceMode,
      workspaceRole: scope.myRole,
      hasExternalTeam: scope.hasExternalTeam,
      sharedTeamName: scope.sharedTeamName,
      sharedTeamRole: scope.sharedTeamRole,
      canEditWorkspace: scope.canEditWorkspace,
      canManageTeam: scope.canManageTeam,
      settings: user.settings
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching profile', error });
  }
};

export const updateProfile = async (req: AuthRequest, res: Response) => {
  try {
    const { name, email, password, avatarUrl, settings } = req.body || {};

    if (!isDbConnected()) {
      const user = memoryStore.users.find(u => u._id === req.user.id);
      if (!user) return res.status(404).json({ message: 'User not found' });
      const oldName = user.name;
      const oldEmail = user.email;
      if (name && String(name).trim()) user.name = String(name).trim();
      if (email && String(email).trim()) user.email = String(email).trim().toLowerCase();
      if (avatarUrl !== undefined) user.avatarUrl = avatarUrl;
      if (settings && typeof settings === 'object') user.settings = { ...(user.settings || {}), ...settings };
      if (password) user.password = await bcrypt.hash(String(password), 10);
      user.updatedAt = new Date();

      const oldFirst = (oldName || '').split(' ')[0];
      memoryStore.teams.forEach(t => {
        const defaultNames = [
          `${oldName}'s Team`,
          `${oldFirst}'s Team`,
          "Amina's Team",
          "Amina Yusuf's Team",
          'FlexTeam',
          'My Workspace',
          'My Team',
        ].map(n => n.toLowerCase());
        if (t.ownerId === user._id && defaultNames.includes((t.name || '').toLowerCase())) {
          t.name = `${user.name}'s Team`;
        }
        t.members = (t.members || []).map(m =>
          m.userId === user._id || (m.email || '').toLowerCase() === (oldEmail || '').toLowerCase()
            ? { ...m, email: user.email, name: user.name }
            : m
        );
      });

      return res.json({
        id: user._id,
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        isActive: user.isActive,
        avatarUrl: user.avatarUrl,
        teamId: user.teamId,
        settings: user.settings,
      });
    }

    if (!req.user?.id || !mongoose.Types.ObjectId.isValid(req.user.id)) {
      return res.status(401).json({ message: 'Your session is invalid or expired. Please log in again.' });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const oldName = user.name;
    const oldEmail = user.email;

    if (name && String(name).trim()) {
      user.name = String(name).trim();
    }

    if (email && String(email).trim()) {
      const normalizedEmail = String(email).trim().toLowerCase();
      if (normalizedEmail !== user.email.toLowerCase()) {
        const existingOwner = await User.findOne({ email: normalizedEmail, _id: { $ne: user._id } });
        if (existingOwner) {
          return res.status(400).json({ message: 'This email address is already registered to another account.' });
        }
      }
      user.email = normalizedEmail;
    }

    if (avatarUrl !== undefined) {
      user.avatarUrl = String(avatarUrl || '');
    }

    if (settings && typeof settings === 'object') {
      const existingSettings =
        typeof (user.settings as any)?.toObject === 'function'
          ? (user.settings as any).toObject()
          : (user.settings || {});
      user.settings = { ...existingSettings, ...settings };
    }

    if (password && String(password).trim()) {
      user.password = await bcrypt.hash(String(password), 10);
    }

    await user.save();

    // Sync updated user name & email across Teams and Task assignees dynamically
    try {
      const oldFirst = (oldName || '').split(' ')[0];
      const autoPatterns = [
        `${oldName}'s Team`,
        `${oldFirst}'s Team`,
        `${oldName}'s Team Workspace`,
        "Amina's Team",
        "Amina Yusuf's Team",
        "Amina Yusuf's Team Workspace",
        'FlexTeam',
        'My Workspace',
        'My Team',
      ].map(s => s.toLowerCase());

      const teams = await Team.find({
        $or: [
          { ownerId: user._id },
          { 'members.userId': user._id },
          { 'members.email': oldEmail.toLowerCase() },
        ],
      });

      for (const team of teams) {
        let modified = false;
        if (
          String(team.ownerId) === String(user._id) &&
          autoPatterns.includes((team.name || '').trim().toLowerCase())
        ) {
          team.name = `${user.name}'s Team`;
          modified = true;
        }
        team.members = team.members.map((m: any) => {
          if (
            String(m.userId) === String(user._id) ||
            (m.email || '').toLowerCase() === oldEmail.toLowerCase()
          ) {
            m.name = user.name;
            m.email = user.email;
            modified = true;
          }
          return m;
        });
        if (modified) await team.save();
      }

      await Task.updateMany(
        { 'assignees.email': oldEmail.toLowerCase() },
        { $set: { 'assignees.$[el].name': user.name, 'assignees.$[el].email': user.email } },
        { arrayFilters: [{ 'el.email': oldEmail.toLowerCase() }] }
      );
    } catch (syncErr) {
      console.warn('[updateProfile] workspace sync warning:', syncErr);
    }
    res.json({
      id: user._id,
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      avatarUrl: user.avatarUrl,
      teamId: user.teamId,
      settings: user.settings
    });
  } catch (error: any) {
    console.error('[updateProfile] error:', error?.message || error);
    if (error?.code === 11000) {
      return res.status(400).json({ message: 'This email address is already in use.' });
    }
    if (error?.name === 'ValidationError' || error?.name === 'CastError') {
      return res.status(400).json({ message: error.message || 'Invalid profile data submitted.' });
    }
    res.status(500).json({ message: error?.message || 'Server error updating profile' });
  }
};
