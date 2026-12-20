import bcrypt from 'bcryptjs';
import User from '../models/User';
import Category from '../models/Category';
import Task from '../models/Task';
import Note from '../models/Note';
import Team from '../models/Team';
import Notification from '../models/Notification';
import ActivityLog from '../models/ActivityLog';

export const isAminaUser = (name?: string, email?: string): boolean => {
  const n = (name || '').trim().toLowerCase();
  const e = (email || '').trim().toLowerCase();
  return n.includes('amina yusuf') || n === 'amina' || e.startsWith('amina@') || e.startsWith('amina.');
};

export const seedStarterWorkspaceForUser = async (
  userId: any,
  userName: string,
  userEmail: string
) => {
  try {
    // Only seed data for Amina Yusuf
    if (!isAminaUser(userName, userEmail)) return;

    const categoryNames = ['Personal', 'Work', 'Study', 'Urgent'];
    const categoryMap: Record<string, any> = {};

    for (const name of categoryNames) {
      let cat = await Category.findOne({ categoryName: name, userId });
      if (!cat) {
        cat = await Category.create({ categoryName: name, userId });
      }
      categoryMap[name] = cat._id;
    }

    const existingTasksCount = await Task.countDocuments({ userId });
    if (existingTasksCount === 0) {
      const makeDate = (dayOffset: number, hour: number) => {
        const d = new Date();
        d.setDate(d.getDate() + dayOffset);
        d.setHours(hour, 0, 0, 0);
        return d;
      };

      const starterTasks = [
        {
          title: 'Calling Customer',
          description: 'Follow up with key enterprise leads and record feedback.',
          deadline: makeDate(0, 9),
          priority: 'high',
          status: 'in-progress',
          categoryId: categoryMap['Work'],
          tags: ['Client', 'Sales'],
          subtasks: [
            { id: 's1', title: 'Prepare call agenda', isCompleted: true },
            { id: 's2', title: 'Call lead client', isCompleted: true },
            { id: 's3', title: 'Send summary email', isCompleted: false },
          ],
          userId,
        },
        {
          title: 'Design Review',
          description: 'Inspect updated UI mockups and approve color system.',
          deadline: makeDate(1, 10),
          priority: 'medium',
          status: 'in-progress',
          categoryId: categoryMap['Work'],
          tags: ['UI/UX', 'Design'],
          subtasks: [
            { id: 's4', title: 'Review Figma tokens', isCompleted: true },
            { id: 's5', title: 'Verify mobile breakpoints', isCompleted: true },
            { id: 's6', title: 'Share review notes', isCompleted: false },
          ],
          userId,
        },
        {
          title: 'Design Meet',
          description: 'Weekly sync with frontend and product design team.',
          deadline: makeDate(2, 10),
          priority: 'high',
          status: 'pending',
          categoryId: categoryMap['Urgent'],
          tags: ['Meeting', 'Team'],
          subtasks: [
            { id: 's7', title: 'Share screen prototypes', isCompleted: false },
            { id: 's8', title: 'Assign sprint items', isCompleted: false },
          ],
          userId,
        },
        {
          title: 'Sprint Review',
          description: 'Review sprint velocity and showcase completed features.',
          deadline: makeDate(3, 11),
          priority: 'low',
          status: 'completed',
          categoryId: categoryMap['Work'],
          tags: ['Agile', 'Sprint'],
          subtasks: [
            { id: 's9', title: 'Collect demo metrics', isCompleted: true },
            { id: 's10', title: 'Present sprint retrospective', isCompleted: true },
          ],
          userId,
        },
        {
          title: 'Business Dinner',
          description: 'Meet stakeholders to finalize Q4 product deliverables.',
          deadline: makeDate(4, 19),
          priority: 'medium',
          status: 'pending',
          categoryId: categoryMap['Personal'],
          tags: ['Networking'],
          subtasks: [
            { id: 's11', title: 'Confirm venue reservation', isCompleted: true },
            { id: 's12', title: 'Prepare roadmap deck', isCompleted: false },
          ],
          userId,
        },
        {
          title: 'System Architecture Docs',
          description: 'Finalize database ER diagrams and API reference.',
          deadline: makeDate(-1, 14),
          priority: 'medium',
          status: 'completed',
          categoryId: categoryMap['Study'],
          tags: ['Docs', 'Capstone'],
          subtasks: [
            { id: 's13', title: 'Export ER diagram', isCompleted: true },
            { id: 's14', title: 'Proofread deliverable', isCompleted: true },
          ],
          userId,
        },
      ];

      await Task.insertMany(starterTasks);
    }

    const existingNotesCount = await Note.countDocuments({ userId });
    if (existingNotesCount === 0) {
      await Note.insertMany([
        {
          title: 'Capstone Presentation Checklist',
          content: 'Verify real-time Socket.IO alerts, PWA offline sync, Kanban drag & drop, and privacy-safe Admin Governance.',
          color: '#1e3a8a',
          isLocked: false,
          lockType: 'none',
          userId,
        },
        {
          title: 'Private Workspace Keys (PIN: 1234)',
          content: 'Confidential project environment keys and evaluation checklist.',
          color: '#4c1d95',
          isLocked: true,
          lockType: 'pin',
          pin: '1234',
          userId,
        },
      ]);
    }

    const existingTeam = await Team.findOne({
      $or: [{ ownerId: userId }, { 'members.userId': userId }],
    });
    if (!existingTeam) {
      const team = await Team.create({
        name: userName ? `${userName.split(' ')[0]}'s Team` : 'My Workspace',
        ownerId: userId,
        members: [
          {
            userId,
            name: userName || 'Amina Yusuf',
            email: userEmail,
            role: 'Owner',
            status: 'Active',
            joinedAt: new Date(),
          },
        ],
      });
      await User.findByIdAndUpdate(userId, { teamId: team._id }).catch(() => {});
    }

    const existingLogs = await ActivityLog.countDocuments({ userId });
    if (existingLogs === 0) {
      await ActivityLog.insertMany([
        {
          userId,
          action: 'Workspace Initialized',
          details: 'Created starter tasks, categories, notes, and team workspace for Amina Yusuf.',
        },
        {
          userId,
          action: 'Task Completed',
          details: 'Completed task: Sprint Review',
        },
      ]);
    }

    const existingNotifs = await Notification.countDocuments({ userId });
    if (existingNotifs === 0) {
      await Notification.create({
        userId,
        message: 'Welcome Amina Yusuf! Your TICKTICK workspace is ready.',
        isRead: false,
      });
    }
  } catch (err) {
    console.warn('[SeedService] Non-fatal workspace seed note:', err);
  }
};

export const ensureDatabaseSeeded = async () => {
  try {
    // Drop legacy global unique index on categories.categoryName so multiple users can have their own categories
    try {
      const indexes = await Category.collection.indexes();
      const legacyIdx = indexes.find((idx: any) => idx.name === 'categoryName_1');
      if (legacyIdx) {
        await Category.collection.dropIndex('categoryName_1');
        console.log('[SeedService] Dropped legacy global unique index categoryName_1 on categories');
      }
      await Category.syncIndexes();
    } catch (idxErr) {
      // Ignore if collection does not exist yet
    }

    // Normalize legacy invited placeholder accounts so invitees can register cleanly with their own password
    await User.updateMany(
      { password: 'invited-temp-password' },
      { $set: { needsPasswordSetup: true } }
    ).catch(() => {});

    // Ensure default Admin user exists for platform administration
    let admin = await User.findOne({ email: 'admin@ticktick.com' });
    if (!admin) {
      const hashedPassword = await bcrypt.hash('password123', 10);
      admin = await User.create({
        name: 'Admin User',
        email: 'admin@ticktick.com',
        password: hashedPassword,
        role: 'admin',
        isActive: true,
      });
      console.log('[SeedService] Seeded Admin account (admin@ticktick.com)');
    }

    const demoPasswordHash = await bcrypt.hash('password123', 10);

    // 1. Seed Standard Personal User (user@ticktick.com)
    let soloUser = await User.findOne({ email: 'user@ticktick.com' });
    if (!soloUser) {
      soloUser = await User.create({
        name: 'Test User',
        email: 'user@ticktick.com',
        password: demoPasswordHash,
        role: 'user',
        isActive: true,
        needsPasswordSetup: false,
      });
    }
    if ((await Category.countDocuments({ userId: soloUser._id })) === 0) {
      const personalCat = await Category.create({ categoryName: 'Personal', userId: soloUser._id });
      const studyCat = await Category.create({ categoryName: 'Study', userId: soloUser._id });
      const nextDay = (daysAhead: number, hour: number) => {
        const d = new Date();
        d.setDate(d.getDate() + daysAhead);
        d.setHours(hour, 0, 0, 0);
        return d;
      };
      await Task.insertMany([
        {
          title: 'Personal Weekly Plan',
          description: 'Review weekly goals and personal milestones.',
          deadline: nextDay(0, 10),
          priority: 'high',
          status: 'in-progress',
          categoryId: personalCat._id,
          tags: ['Planning'],
          subtasks: [
            { id: 'u1', title: 'List top 3 goals', isCompleted: true },
            { id: 'u2', title: 'Schedule study blocks', isCompleted: false },
          ],
          userId: soloUser._id,
        },
        {
          title: 'Read System Design Notes',
          description: 'Revise REST API architecture and RBAC rules.',
          deadline: nextDay(1, 15),
          priority: 'medium',
          status: 'pending',
          categoryId: studyCat._id,
          tags: ['Study'],
          userId: soloUser._id,
        },
      ]);
      await Note.create({
        title: 'Personal Quick Note',
        content: 'My standalone user workspace (not shared with any team).',
        color: '#14532d',
        isLocked: false,
        lockType: 'none',
        userId: soloUser._id,
      });
    }

    // 2. Seed Collaborative Team Workspace Accounts:
    //    - Team Owner: owner@ticktick.com (Full Access / Owner)
    //    - Team Member (Editor): member@ticktick.com (Edit Access)
    //    - Invited Member (Viewer): viewer@ticktick.com (View-Only Access)
    //    - Pending Invited Account: invited@ticktick.com (Ready for invite link signup)
    let teamOwner = await User.findOne({ email: 'owner@ticktick.com' });
    if (!teamOwner) {
      teamOwner = await User.create({
        name: 'Demo Owner',
        email: 'owner@ticktick.com',
        password: demoPasswordHash,
        role: 'user',
        isActive: true,
        needsPasswordSetup: false,
      });
    }

    let teamEditor = await User.findOne({ email: 'member@ticktick.com' });
    if (!teamEditor) {
      teamEditor = await User.create({
        name: 'Team Editor',
        email: 'member@ticktick.com',
        password: demoPasswordHash,
        role: 'user',
        isActive: true,
        needsPasswordSetup: false,
      });
    }

    let invitedViewer = await User.findOne({ email: 'viewer@ticktick.com' });
    if (!invitedViewer) {
      invitedViewer = await User.create({
        name: 'Invited Viewer',
        email: 'viewer@ticktick.com',
        password: demoPasswordHash,
        role: 'user',
        isActive: true,
        needsPasswordSetup: false,
      });
    }

    let pendingInvitee = await User.findOne({ email: 'invited@ticktick.com' });
    if (!pendingInvitee) {
      const placeholderHash = await bcrypt.hash('pending-invite-secret', 10);
      pendingInvitee = await User.create({
        name: 'Pending Invitee',
        email: 'invited@ticktick.com',
        password: placeholderHash,
        role: 'user',
        isActive: true,
        needsPasswordSetup: true,
      });
    }

    let demoTeam = await Team.findOne({ ownerId: teamOwner._id });
    if (!demoTeam) {
      demoTeam = await Team.create({
        name: 'TICKTICK Demo Team',
        ownerId: teamOwner._id,
        members: [
          {
            userId: teamOwner._id,
            name: teamOwner.name,
            email: teamOwner.email,
            role: 'Owner',
            status: 'Active',
            joinedAt: new Date(),
          },
          {
            userId: teamEditor._id,
            name: teamEditor.name,
            email: teamEditor.email,
            role: 'Editor',
            status: 'Active',
            joinedAt: new Date(),
          },
          {
            userId: invitedViewer._id,
            name: invitedViewer.name,
            email: invitedViewer.email,
            role: 'Viewer',
            status: 'Active',
            joinedAt: new Date(),
          },
          {
            userId: pendingInvitee._id,
            name: pendingInvitee.name,
            email: pendingInvitee.email,
            role: 'Editor',
            status: 'Pending',
            joinedAt: new Date(),
          },
        ],
      });
      await User.updateMany(
        { _id: { $in: [teamOwner._id, teamEditor._id, invitedViewer._id] } },
        { teamId: demoTeam._id }
      ).catch(() => {});
    }

    if ((await Task.countDocuments({ userId: teamOwner._id })) === 0) {
      const sprintCat = await Category.create({ categoryName: 'Sprint Tasks', userId: teamOwner._id });
      const reviewCat = await Category.create({ categoryName: 'Client Review', userId: teamOwner._id });
      const dt = (daysAhead: number, hour: number) => {
        const d = new Date();
        d.setDate(d.getDate() + daysAhead);
        d.setHours(hour, 0, 0, 0);
        return d;
      };
      await Task.insertMany([
        {
          title: 'Finalize Sprint Roadmap',
          description: 'Shared team milestone owned by Demo Owner and editable by Team Editor.',
          deadline: dt(0, 11),
          priority: 'high',
          status: 'in-progress',
          categoryId: sprintCat._id,
          assignees: ['Team Editor', 'Invited Viewer'],
          tags: ['Team', 'Sprint'],
          subtasks: [
            { id: 'tm1', title: 'Draft timeline', isCompleted: true },
            { id: 'tm2', title: 'Review with stakeholders', isCompleted: false },
          ],
          userId: teamOwner._id,
        },
        {
          title: 'Prepare Client Demo Slides',
          description: 'Review slide deck and verify live metrics.',
          deadline: dt(1, 14),
          priority: 'medium',
          status: 'pending',
          categoryId: reviewCat._id,
          assignees: ['Team Editor'],
          tags: ['Presentation'],
          userId: teamOwner._id,
        },
      ]);
      await Note.insertMany([
        {
          title: 'Shared Team Guidelines',
          content: 'Visible to all active team members. Editors can edit; Viewers are read-only.',
          color: '#1e3a8a',
          isLocked: false,
          lockType: 'none',
          userId: teamOwner._id,
        },
        {
          title: 'Owner Private Keys (PIN: 1234)',
          content: 'Locked owner note — hidden from invited members.',
          color: '#4c1d95',
          isLocked: true,
          lockType: 'pin',
          pin: '1234',
          userId: teamOwner._id,
        },
      ]);
    }

    // Seed each active invited test member's own Private Account data so switching Private <-> Team is crystal clear
    if ((await Task.countDocuments({ userId: teamEditor._id })) === 0) {
      const edCat = await Category.create({ categoryName: 'Editor Private', userId: teamEditor._id });
      await Task.create({
        title: "Team Editor's Private Task",
        description: 'Visible only inside Team Editor Private Account.',
        deadline: new Date(Date.now() + 86400000),
        priority: 'medium',
        status: 'pending',
        categoryId: edCat._id,
        tags: ['Private'],
        userId: teamEditor._id,
      });
    }

    if ((await Task.countDocuments({ userId: invitedViewer._id })) === 0) {
      const vwCat = await Category.create({ categoryName: 'Viewer Private', userId: invitedViewer._id });
      await Task.create({
        title: "Invited Viewer's Private Task",
        description: 'Viewer has full control here in My Private Account, and read-only view in Team Portal.',
        deadline: new Date(Date.now() + 86400000),
        priority: 'low',
        status: 'pending',
        categoryId: vwCat._id,
        tags: ['Private'],
        userId: invitedViewer._id,
      });
    }

    // Seed data ONLY for Amina Yusuf account(s)
    const aminaUsers = await User.find({
      $or: [
        { name: { $regex: /^amina(\s+yusuf)?$/i } },
        { email: { $regex: /^amina[@.]/i } },
      ],
    });

    for (const u of aminaUsers) {
      // Rename legacy seeded "FlexTeam" workspace to Amina's real team name
      await Team.updateMany({ ownerId: u._id, name: 'FlexTeam' }, { name: "Amina's Team" }).catch(() => {});
      const taskCount = await Task.countDocuments({ userId: u._id });
      if (taskCount === 0) {
        await seedStarterWorkspaceForUser(u._id, u.name, u.email);
        console.log(`[SeedService] Hydrated starter workspace strictly for Amina Yusuf (${u.email})`);
      }
    }
  } catch (err) {
    console.warn('[SeedService] Startup seed check warning:', err);
  }
};
