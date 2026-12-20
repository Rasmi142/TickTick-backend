import { Request } from 'express';
import Team from '../models/Team';
import User from '../models/User';

export type TeamRole = 'Owner' | 'Admin' | 'Editor' | 'Viewer';
export type WorkspaceMode = 'team' | 'personal';

export interface WorkspaceScope {
  userId: string;
  userEmail: string;
  userName: string;
  workspaceMode: WorkspaceMode;
  myRole: TeamRole;
  sharedTeamId: string | null;
  sharedTeamName: string | null;
  sharedTeamRole: TeamRole | null;
  hasExternalTeam: boolean;
  isReadOnlyViewer: boolean;
  canEditWorkspace: boolean;
  canManageTeam: boolean;
  readableUserIds: string[];
  editableUserIds: string[];
  assigneePatterns: (string | RegExp)[];
}

const escapeRegex = (val: string) => val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const extractWorkspaceMode = (req?: Request): WorkspaceMode => {
  const headerVal = String(req?.headers?.['x-workspace-mode'] || req?.query?.workspaceMode || '')
    .trim()
    .toLowerCase();
  return headerVal === 'personal' ? 'personal' : 'team';
};

export const getWorkspaceScope = async (
  userId: string,
  requestedMode: WorkspaceMode = 'team'
): Promise<WorkspaceScope> => {
  const currentUser = await User.findById(userId).select('email name');
  const userEmail = currentUser?.email?.trim().toLowerCase() || '';
  const userName = currentUser?.name?.trim() || '';

  const assigneePatterns: (string | RegExp)[] = [String(userId)];
  if (userEmail) assigneePatterns.push(new RegExp(`^${escapeRegex(userEmail)}$`, 'i'));
  if (userName) assigneePatterns.push(new RegExp(`^${escapeRegex(userName)}$`, 'i'));

  const queryConditions: any[] = [
    { ownerId: userId },
    { 'members.userId': userId },
  ];
  if (userEmail) {
    queryConditions.push({ 'members.email': userEmail });
  }

  const teams = await Team.find({ $or: queryConditions }).lean();

  const readableSet = new Set<string>([String(userId)]);
  const editableSet = new Set<string>([String(userId)]);

  let hasNonViewerTeamRole = false;
  let hasViewerOnlyTeamRole = false;
  let highestRole: TeamRole = 'Owner';
  let foundTeamParticipation = false;
  let hasExternalTeam = false;
  let sharedTeamId: string | null = null;
  let sharedTeamName: string | null = null;
  let sharedTeamRole: TeamRole | null = null;

  const roleRank: Record<TeamRole, number> = {
    Owner: 4,
    Admin: 3,
    Editor: 2,
    Viewer: 1,
  };

  for (const team of teams as any[]) {
    const isOwner = String(team.ownerId) === String(userId);
    const myMember = (team.members || []).find(
      (m: any) =>
        String(m.userId) === String(userId) ||
        (userEmail && (m.email || '').toLowerCase() === userEmail)
    );

    const isActiveParticipant = isOwner || myMember?.status === 'Active';
    if (!isActiveParticipant) continue;

    foundTeamParticipation = true;
    const roleHere: TeamRole = isOwner ? 'Owner' : (myMember?.role || 'Editor');

    if (!isOwner) {
      hasExternalTeam = true;
      sharedTeamId = String(team._id);
      sharedTeamName = team.name || 'Team Workspace';
      sharedTeamRole = roleHere;
    } else if (!sharedTeamId) {
      sharedTeamId = String(team._id);
      sharedTeamName = team.name || 'My Workspace';
      sharedTeamRole = 'Owner';
    }

    if (
      highestRole === 'Owner' && !isOwner
        ? true
        : roleRank[roleHere] > roleRank[highestRole]
    ) {
      highestRole = roleHere;
    }

    const teamUserIds: string[] = [String(team.ownerId)];
    for (const m of team.members || []) {
      if (m.status === 'Active' && m.userId) {
        teamUserIds.push(String(m.userId));
      }
    }

    teamUserIds.forEach((id) => readableSet.add(id));

    if (roleHere === 'Owner' || roleHere === 'Admin' || roleHere === 'Editor') {
      hasNonViewerTeamRole = true;
      teamUserIds.forEach((id) => editableSet.add(id));
    } else {
      hasViewerOnlyTeamRole = true;
    }
  }

  const effectiveTeamRole: TeamRole = foundTeamParticipation ? highestRole : 'Owner';
  const canManageTeam = effectiveTeamRole === 'Owner' || effectiveTeamRole === 'Admin';

  // In Personal Private Account mode, user ALWAYS sees only their own isolated data with full personal control
  if (requestedMode === 'personal') {
    return {
      userId: String(userId),
      userEmail,
      userName,
      workspaceMode: 'personal',
      myRole: 'Owner',
      sharedTeamId,
      sharedTeamName,
      sharedTeamRole,
      hasExternalTeam,
      isReadOnlyViewer: false,
      canEditWorkspace: true,
      canManageTeam,
      readableUserIds: [String(userId)],
      editableUserIds: [String(userId)],
      assigneePatterns,
    };
  }

  const isReadOnlyViewer = foundTeamParticipation && hasViewerOnlyTeamRole && !hasNonViewerTeamRole;
  const canEditWorkspace = !isReadOnlyViewer;

  return {
    userId: String(userId),
    userEmail,
    userName,
    workspaceMode: 'team',
    myRole: effectiveTeamRole,
    sharedTeamId,
    sharedTeamName,
    sharedTeamRole,
    hasExternalTeam,
    isReadOnlyViewer,
    canEditWorkspace,
    canManageTeam,
    readableUserIds: Array.from(readableSet),
    editableUserIds: isReadOnlyViewer ? [] : Array.from(editableSet),
    assigneePatterns,
  };
};
