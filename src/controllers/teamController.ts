import { Response } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import Team, { ITeamMember } from '../models/Team';
import User from '../models/User';
import Notification from '../models/Notification';
import { AuthRequest } from '../middleware/auth';
import { isDbConnected, memoryStore } from '../services/memoryStore';
import { sendTeamInviteEmail } from '../services/emailService';
import { emitUserNotification } from '../services/socketService';
import { extractWorkspaceMode, getWorkspaceScope } from '../services/teamAccess';
import { getFrontendBaseUrl } from '../config/env';

const formatMembers = (members: any[]) =>
  (members || []).map((m: any) => {
    const plain = typeof m.toObject === 'function' ? m.toObject() : m;
    const id = plain.userId ? String(plain.userId) : String(plain._id || plain.id || '');
    const displayName = plain.name || (plain.email ? plain.email.split('@')[0] : 'Member');
    return {
      ...plain,
      id,
      _id: plain._id || id,
      name: displayName,
      avatar: plain.avatar || displayName.charAt(0).toUpperCase(),
      status: plain.status || 'Active',
      joinedAt: plain.joinedAt ? new Date(plain.joinedAt).toLocaleDateString() : new Date().toLocaleDateString(),
    };
  });

const LEGACY_TEAM_NAMES = new Set([
  'flexteam',
  "amina's team",
  "amina yusuf's team",
  "amina yusuf's team workspace",
]);

const syncTeamWithLiveUser = async (team: any, userId: string, currentUser: { name?: string; email?: string } | null) => {
  if (!team || !currentUser?.name) return;
  let changed = false;

  const isLegacyOwnerName = LEGACY_TEAM_NAMES.has((team.name || '').trim().toLowerCase());
  const userIsStillAmina = currentUser.name.trim().toLowerCase().startsWith('amina');
  if (String(team.ownerId) === String(userId) && isLegacyOwnerName && !userIsStillAmina) {
    team.name = `${currentUser.name.trim()}'s Team`;
    changed = true;
  }

  team.members = (team.members || []).map((m: any) => {
    if (String(m.userId) === String(userId)) {
      if (m.name !== currentUser.name || (currentUser.email && m.email !== currentUser.email)) {
        m.name = currentUser.name;
        if (currentUser.email) m.email = currentUser.email;
        changed = true;
      }
    }
    return m;
  });

  if (changed && typeof team.save === 'function') {
    await team.save();
  }
};

export const getTeamWorkspace = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      const u = memoryStore.users.find(u => u._id === req.user.id) || null;
      let team = memoryStore.teams.find(
        t => t.ownerId === req.user.id || t.members.some(m => m.userId === req.user.id)
      );
      if (!team) {
        const teamId = memoryStore.generateId();
        team = {
          _id: teamId,
          id: teamId,
          name: u?.name ? `${u.name}'s Team` : 'My Workspace',
          ownerId: req.user.id,
          members: [{
            userId: req.user.id,
            email: u?.email || '',
            role: 'Owner',
            addedAt: new Date(),
          }],
          createdAt: new Date(),
        };
        memoryStore.teams.push(team);
      } else {
        await syncTeamWithLiveUser(team, req.user.id, u);
      }
      return res.json({
        teamId: team._id,
        teamName: team.name,
        ownerId: team.ownerId,
        members: formatMembers(team.members),
      });
    }

    const currentUser = await User.findById(req.user.id).select('name email');
    let team = await Team.findOne({
      $or: [{ ownerId: req.user.id }, { 'members.userId': req.user.id }]
    });

    if (!team) {
      const defaultTeamName = currentUser?.name ? `${currentUser.name}'s Team` : 'My Workspace';
      team = new Team({
        name: defaultTeamName,
        ownerId: req.user.id,
        members: [{
          userId: req.user.id,
          name: currentUser?.name || 'Owner',
          email: currentUser?.email || `${req.user.id}@workspace.local`,
          role: 'Owner',
          status: 'Active',
          joinedAt: new Date()
        }]
      });
      await team.save();
    } else {
      await syncTeamWithLiveUser(team, req.user.id, currentUser);
    }

    const scope = await getWorkspaceScope(req.user.id, extractWorkspaceMode(req));
    res.json({
      teamId: team._id,
      teamName: team.name,
      ownerId: team.ownerId,
      myRole: scope.myRole,
      sharedTeamRole: scope.sharedTeamRole,
      hasExternalTeam: scope.hasExternalTeam,
      workspaceMode: scope.workspaceMode,
      canEditWorkspace: scope.canEditWorkspace,
      canManageTeam: scope.canManageTeam,
      members: formatMembers(team.members),
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching team workspace', error });
  }
};

export const updateTeamName = async (req: AuthRequest, res: Response) => {
  try {
    const { teamName } = req.body;
    if (!teamName?.trim()) return res.status(400).json({ message: 'Team name is required' });

    if (!isDbConnected()) {
      const team = memoryStore.teams.find(t => t.ownerId === req.user.id);
      if (!team) return res.status(404).json({ message: 'Team not found' });
      team.name = teamName.trim();
      return res.json({ teamId: team._id, teamName: team.name, members: formatMembers(team.members) });
    }

    const scope = await getWorkspaceScope(req.user.id);
    if (!scope.canManageTeam) {
      return res.status(403).json({ message: 'Only Team Owners or Admins can rename the workspace.' });
    }

    const team = await Team.findOneAndUpdate(
      { $or: [{ ownerId: req.user.id }, { 'members.userId': req.user.id }] },
      { name: teamName.trim() },
      { new: true }
    );
    if (!team) return res.status(404).json({ message: 'Team not found' });

    res.json({ teamId: team._id, teamName: team.name, members: formatMembers(team.members) });
  } catch (error) {
    res.status(500).json({ message: 'Server error updating team name', error });
  }
};

export const getTeam = async (req: AuthRequest, res: Response) => {
  try {
    if (!isDbConnected()) {
      let team = memoryStore.teams.find(
        t => t.ownerId === req.user.id || t.members.some(m => m.userId === req.user.id)
      );
      if (!team) {
        const u = memoryStore.users.find(u => u._id === req.user.id);
        const teamId = memoryStore.generateId();
        team = {
          _id: teamId,
          id: teamId,
          name: u?.name ? `${u.name.split(' ')[0]}'s Team` : 'My Workspace',
          ownerId: req.user.id,
          members: [{
            userId: req.user.id,
            email: u?.email || '',
            role: 'Owner',
            addedAt: new Date(),
          }],
          createdAt: new Date(),
        };
        memoryStore.teams.push(team);
      }
      return res.json(formatMembers(team.members));
    }

    const currentUser = await User.findById(req.user.id).select('name email');
    let team = await Team.findOne({
      $or: [{ ownerId: req.user.id }, { 'members.userId': req.user.id }]
    });

    if (!team) {
      team = new Team({
        name: currentUser?.name ? `${currentUser.name}'s Team` : 'My Workspace',
        ownerId: req.user.id,
        members: [{
          userId: req.user.id,
          name: currentUser?.name || 'Owner',
          email: currentUser?.email || `${req.user.id}@workspace.local`,
          role: 'Owner',
          status: 'Active',
          joinedAt: new Date()
        }]
      });
      await team.save();
    } else {
      await syncTeamWithLiveUser(team, req.user.id, currentUser);
    }

    res.json(formatMembers(team.members));
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching team', error });
  }
};

export const inviteMember = async (req: AuthRequest, res: Response) => {
  try {
    const { email, role = 'Editor' } = req.body;
    if (!email?.trim()) return res.status(400).json({ message: 'Email is required' });
    const normalizedEmail = email.trim().toLowerCase();

    if (!isDbConnected()) {
      let team = memoryStore.teams.find(
        t => t.ownerId === req.user.id || t.members.some(m => m.userId === req.user.id)
      );
      const inviter = memoryStore.users.find(u => u._id === req.user.id);
      if (!team) {
        const teamId = memoryStore.generateId();
        team = {
          _id: teamId,
          id: teamId,
          name: inviter?.name ? `${inviter.name.split(' ')[0]}'s Team` : 'My Team',
          ownerId: req.user.id,
          members: [{ userId: req.user.id, email: inviter?.email || 'owner@ticktick.com', role: 'Owner', addedAt: new Date() }],
          createdAt: new Date(),
        };
        memoryStore.teams.push(team);
      }

      const existing = team.members.find(m => m.email?.toLowerCase() === normalizedEmail);
      if (existing) return res.status(400).json({ message: 'User is already a member of this team' });

      const newMember = {
        userId: memoryStore.generateId(),
        email: normalizedEmail,
        role,
        addedAt: new Date(),
      };
      team.members.push(newMember);

      const inviteLink = `${getFrontendBaseUrl()}/team?acceptInvite=${team._id}&email=${encodeURIComponent(normalizedEmail)}`;
      const emailResult = await sendTeamInviteEmail({
        to: normalizedEmail,
        inviterName: inviter?.name || 'A teammate',
        teamName: team.name,
        role,
        inviteLink,
      });

      res.setHeader('X-Invite-Link', inviteLink);
      if (emailResult.previewUrl) res.setHeader('X-Invite-Preview', String(emailResult.previewUrl));
      return res.json(formatMembers(team.members));
    }

    const scope = await getWorkspaceScope(req.user.id);
    if (!scope.canManageTeam) {
      return res.status(403).json({ message: 'Only Team Owners or Admins can invite team members.' });
    }

    const inviter = await User.findById(req.user.id);
    let team = await Team.findOne({
      $or: [{ ownerId: req.user.id }, { 'members.userId': req.user.id }]
    });

    if (!team) {
      team = new Team({
        name: inviter?.name ? `${inviter.name.split(' ')[0]}'s Team` : 'My Workspace',
        ownerId: req.user.id,
        members: [{
          userId: req.user.id,
          name: inviter?.name || 'Owner',
          email: inviter?.email || '',
          role: 'Owner',
          status: 'Active',
          joinedAt: new Date()
        }]
      });
      await team.save();
    }

    const alreadyMember = team.members.some((m: ITeamMember) => m.email.toLowerCase() === normalizedEmail);
    if (alreadyMember) {
      return res.status(400).json({ message: 'User is already a member of this team' });
    }

    let targetUser = await User.findOne({ email: normalizedEmail });
    const fallbackName = normalizedEmail.split('@')[0];
    let userId = targetUser?._id;

    if (!targetUser) {
      const placeholderSecret = crypto.randomBytes(16).toString('hex');
      const hashedSecret = await bcrypt.hash(placeholderSecret, 10);
      const newUser = new User({
        name: fallbackName,
        email: normalizedEmail,
        password: hashedSecret,
        role: 'user',
        isActive: true,
        needsPasswordSetup: true,
      });
      await newUser.save();
      userId = newUser._id;
    }

    team.members.push({
      userId,
      name: targetUser?.name || fallbackName,
      email: normalizedEmail,
      role: role as any,
      status: 'Pending',
      joinedAt: new Date()
    });

    await team.save();

    const inviteLink = `${getFrontendBaseUrl()}/team?acceptInvite=${team._id}&email=${encodeURIComponent(normalizedEmail)}`;
    const emailResult = await sendTeamInviteEmail({
      to: normalizedEmail,
      inviterName: inviter?.name || 'A teammate',
      teamName: team.name,
      role,
      inviteLink,
    });

    try {
      const notif = await Notification.create({
        userId: req.user.id,
        message: `Team invitation sent to ${normalizedEmail} (${role}).`,
        isRead: false,
      });
      emitUserNotification(req.user.id, { ...notif.toObject(), id: notif._id });

      if (targetUser) {
        const inviteNotif = await Notification.create({
          userId: targetUser._id,
          message: `${inviter?.name || 'A teammate'} invited you to join "${team.name}".`,
          isRead: false,
        });
        emitUserNotification(String(targetUser._id), { ...inviteNotif.toObject(), id: inviteNotif._id });
      }
    } catch {}

    res.setHeader('Access-Control-Expose-Headers', 'X-Invite-Link, X-Invite-Preview');
    res.setHeader('X-Invite-Link', inviteLink);
    if (emailResult.previewUrl) res.setHeader('X-Invite-Preview', String(emailResult.previewUrl));

    res.json(formatMembers(team.members));
  } catch (error) {
    res.status(500).json({ message: 'Server error inviting member', error });
  }
};

export const acceptInvite = async (req: AuthRequest, res: Response) => {
  try {
    const { teamId } = req.body;
    const currentUser = await User.findById(req.user.id).select('email name');
    if (!currentUser) return res.status(404).json({ message: 'User not found' });

    const team = await Team.findOne({
      ...(teamId ? { _id: teamId } : {}),
      $or: [
        { 'members.userId': req.user.id },
        { 'members.email': currentUser.email.toLowerCase() },
      ],
    });
    if (!team) return res.status(404).json({ message: 'Team invitation not found' });

    let changed = false;
    team.members = team.members.map((m: ITeamMember) => {
      if (
        String(m.userId) === String(req.user.id) ||
        m.email.toLowerCase() === currentUser.email.toLowerCase()
      ) {
        m.status = 'Active';
        changed = true;
      }
      return m;
    });
    if (changed) await team.save();

    res.json({
      accepted: true,
      teamId: team._id,
      teamName: team.name,
      members: formatMembers(team.members),
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error accepting invitation', error });
  }
};

export const updateMemberRole = async (req: AuthRequest, res: Response) => {
  try {
    const { role } = req.body;
    const targetId = req.params.memberId || req.params.id;

    if (!isDbConnected()) {
      let team = memoryStore.teams.find(t => t.ownerId === req.user.id);
      if (!team) return res.status(404).json({ message: 'Team not found' });
      const member = team.members.find(m => m.userId === targetId);
      if (member) member.role = role;
      return res.json(formatMembers(team.members));
    }

    const scope = await getWorkspaceScope(req.user.id);
    if (!scope.canManageTeam) {
      return res.status(403).json({ message: 'Only Team Owners or Admins can change member roles.' });
    }

    const team = await Team.findOne({
      $or: [{ ownerId: req.user.id }, { 'members.userId': req.user.id }]
    });

    if (!team) return res.status(404).json({ message: 'Team not found' });

    const member = team.members.find((m: ITeamMember) => m.userId.toString() === targetId || (m as any)._id?.toString() === targetId);
    if (!member) return res.status(404).json({ message: 'Member not found' });

    member.role = role;
    await team.save();
    res.json(formatMembers(team.members));
  } catch (error) {
    res.status(500).json({ message: 'Server error updating member', error });
  }
};

export const updateMember = updateMemberRole;

export const removeMember = async (req: AuthRequest, res: Response) => {
  try {
    const targetId = req.params.memberId || req.params.id;

    if (!isDbConnected()) {
      let team = memoryStore.teams.find(t => t.ownerId === req.user.id);
      if (!team) return res.status(404).json({ message: 'Team not found' });
      team.members = team.members.filter(m => m.userId !== targetId);
      return res.json(formatMembers(team.members));
    }

    const scope = await getWorkspaceScope(req.user.id);
    if (!scope.canManageTeam) {
      return res.status(403).json({ message: 'Only Team Owners or Admins can remove team members.' });
    }

    const team = await Team.findOne({
      $or: [{ ownerId: req.user.id }, { 'members.userId': req.user.id }]
    });

    if (!team) return res.status(404).json({ message: 'Team not found' });

    team.members = team.members.filter((m: ITeamMember) => m.userId.toString() !== targetId && (m as any)._id?.toString() !== targetId);
    await team.save();
    res.json(formatMembers(team.members));
  } catch (error) {
    res.status(500).json({ message: 'Server error removing member', error });
  }
};
