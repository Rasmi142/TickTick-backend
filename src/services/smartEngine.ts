export interface ParsedSmartTask {
  title: string;
  description: string;
  deadline: string;
  priority: 'low' | 'medium' | 'high';
  estimatedMinutes: number;
  energyLevel: 'high' | 'medium' | 'low';
  suggestedCategory: string;
  categoryId?: string;
  tags: string[];
  subtasks: { id: string; title: string; isCompleted: boolean }[];
  reason: string;
}

const WEEKDAY_INDEX: Record<string, number> = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

const extractTags = (text: string): string[] => {
  const hashMatches = text.match(/#[a-zA-Z0-9_-]+/g) || [];
  const tags = hashMatches.map((h) => h.slice(1).toLowerCase());
  const lower = text.toLowerCase();
  if (lower.includes('client') || lower.includes('customer') || lower.includes('meeting')) tags.push('client');
  if (lower.includes('exam') || lower.includes('study') || lower.includes('research') || lower.includes('chapter')) tags.push('academic');
  if (lower.includes('bug') || lower.includes('api') || lower.includes('code') || lower.includes('deploy')) tags.push('dev');
  return Array.from(new Set(tags)).slice(0, 4);
};

const extractDurationMinutes = (text: string): number => {
  const hrMinMatch = text.match(/\b(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/i);
  if (hrMinMatch) return Math.min(480, Math.max(15, Math.round(parseFloat(hrMinMatch[1]) * 60)));

  const minMatch = text.match(/\b(\d+)\s*(?:m|min|mins|minute|minutes)\b/i);
  if (minMatch) return Math.min(480, Math.max(5, parseInt(minMatch[1], 10)));

  const lower = text.toLowerCase();
  if (/(call|email|reply|message|pay|buy|book|check|ping|remind)/i.test(lower)) return 15;
  if (/(write|build|design|develop|research|report|presentation|chapter|architecture|project)/i.test(lower)) return 90;
  if (/(meeting|review|sync|plan|prepare)/i.test(lower)) return 45;
  return 30;
};

const extractPriority = (text: string): 'low' | 'medium' | 'high' => {
  const lower = text.toLowerCase();
  if (/(urgent|asap|critical|immediately|must|important|high priority|!high|p1|exam|deadline|submit)/i.test(lower)) {
    return 'high';
  }
  if (/(low priority|!low|whenever|someday|later|optional|minor|p3)/i.test(lower)) {
    return 'low';
  }
  return 'medium';
};

const extractEnergy = (text: string, estimatedMinutes: number): 'high' | 'medium' | 'low' => {
  const lower = text.toLowerCase();
  if (/(architect|write|code|build|design|study|research|analyze|debug|report|chapter)/i.test(lower) || estimatedMinutes >= 75) {
    return 'high';
  }
  if (/(call|email|reply|pay|buy|grocery|errand|clean|book|submit|upload|check)/i.test(lower) || estimatedMinutes <= 20) {
    return 'low';
  }
  return 'medium';
};

const extractDeadlineDate = (text: string): { date: Date; label: string } => {
  const now = new Date();
  const target = new Date(now);
  let matchedDate = false;
  let label = 'Tomorrow 6:00 PM (default)';

  const lower = text.toLowerCase();

  if (/\btoday\b|\btonight\b|\bthis evening\b/i.test(lower)) {
    matchedDate = true;
    label = 'Today';
    if (/\btonight\b|\bevening\b/i.test(lower)) target.setHours(20, 0, 0, 0);
    else target.setHours(18, 0, 0, 0);
  } else if (/\btomorrow\b|\btmrw\b/i.test(lower)) {
    target.setDate(target.getDate() + 1);
    target.setHours(17, 0, 0, 0);
    matchedDate = true;
    label = 'Tomorrow';
  } else if (/\bin\s+(\d+)\s+days?\b/i.test(lower)) {
    const m = lower.match(/\bin\s+(\d+)\s+days?\b/i)!;
    target.setDate(target.getDate() + parseInt(m[1], 10));
    target.setHours(17, 0, 0, 0);
    matchedDate = true;
    label = `In ${m[1]} day(s)`;
  } else if (/\bnext week\b/i.test(lower)) {
    target.setDate(target.getDate() + 7);
    target.setHours(12, 0, 0, 0);
    matchedDate = true;
    label = 'Next week';
  } else {
    const isoMatch = lower.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    if (isoMatch) {
      const parsed = new Date(`${isoMatch[1]}T17:00:00`);
      if (!isNaN(parsed.getTime())) {
        target.setTime(parsed.getTime());
        matchedDate = true;
        label = isoMatch[1];
      }
    } else {
      for (const [dayName, dayIdx] of Object.entries(WEEKDAY_INDEX)) {
        const re = new RegExp(`\\b(?:by\\s+|next\\s+|on\\s+)?${dayName}\\b`, 'i');
        if (re.test(lower)) {
          const diff = (dayIdx - now.getDay() + 7) % 7 || 7;
          target.setDate(target.getDate() + diff);
          target.setHours(17, 0, 0, 0);
          matchedDate = true;
          label = dayName.charAt(0).toUpperCase() + dayName.slice(1);
          break;
        }
      }
    }
  }

  if (!matchedDate) {
    target.setDate(target.getDate() + 1);
    target.setHours(18, 0, 0, 0);
  }

  // Extract explicit clock time (e.g. "at 5pm", "5:30 pm", "14:00")
  const timeMatch = lower.match(/\b(?:at\s+|by\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i) ||
    lower.match(/\b(?:at\s+|by\s+)(\d{1,2}):(\d{2})\b/i);
  if (timeMatch) {
    let h = parseInt(timeMatch[1], 10);
    const min = timeMatch[2] ? parseInt(timeMatch[2], 10) : 0;
    const ampm = timeMatch[3]?.toLowerCase();
    if (ampm === 'pm' && h < 12) h += 12;
    if (ampm === 'am' && h === 12) h = 0;
    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
      target.setHours(h, min, 0, 0);
      label += ` at ${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    }
  }

  return { date: target, label };
};

const matchCategory = (text: string, categories: any[]): { name: string; id?: string } => {
  const lower = text.toLowerCase();
  const findCat = (names: string[]) =>
    categories.find((c) => names.some((n) => (c.categoryName || c.name || '').toLowerCase().includes(n)));

  let matched: any = null;
  if (/(urgent|asap|critical|emergency|blocker)/i.test(lower)) {
    matched = findCat(['urgent', 'priority']);
  } else if (/(study|exam|chapter|research|thesis|assignment|capstone|lecture|learn)/i.test(lower)) {
    matched = findCat(['study', 'academic', 'learning']);
  } else if (/(client|customer|meeting|sprint|report|work|office|deploy|review|presentation|slides)/i.test(lower)) {
    matched = findCat(['work', 'sprint', 'client', 'business']);
  } else if (/(buy|grocery|dinner|gym|doctor|home|call mom|family|personal)/i.test(lower)) {
    matched = findCat(['personal', 'home', 'life']);
  }

  if (!matched) {
    matched = categories.find((c) => lower.includes((c.categoryName || c.name || '').toLowerCase()));
  }

  if (matched) {
    return { name: matched.categoryName || matched.name, id: String(matched._id || matched.id) };
  }
  if (/(study|exam|research|chapter|thesis)/i.test(lower)) return { name: 'Study' };
  if (/(client|meeting|sprint|work|report|code|build)/i.test(lower)) return { name: 'Work' };
  if (/(urgent|asap)/i.test(lower)) return { name: 'Urgent' };
  return { name: categories[0]?.categoryName || 'Personal', id: categories[0]?._id ? String(categories[0]._id) : undefined };
};

const cleanTaskTitle = (raw: string): string => {
  let cleaned = raw
    .replace(/^[-*•\d.)]+\s*/, '')
    .replace(/#[a-zA-Z0-9_-]+/g, '')
    .replace(/\b(high priority|low priority|urgent|asap|!high|!low|p1|p2|p3)\b/gi, '')
    .replace(/\b(today|tonight|tomorrow|tmrw|next week|in \d+ days?)\b/gi, '')
    .replace(/\b(at|by|on)\s+(?:\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2}|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun)\b/gi, '')
    .replace(/\b\d+(?:\.\d+)?\s*(?:h|hr|hrs|hour|hours|m|min|mins|minute|minutes)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,:-]+|[\s,:-]+$/g, '');

  if (!cleaned) cleaned = raw.trim();
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
};

export const generateTaskBreakdown = (title: string, description = '', categoryName = ''): { id: string; title: string; isCompleted: boolean }[] => {
  const combined = `${title} ${description} ${categoryName}`.toLowerCase();
  const makeSteps = (steps: string[]) =>
    steps.map((s, idx) => ({
      id: `ai-step-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
      title: s,
      isCompleted: false,
    }));

  if (/(report|write|chapter|thesis|docs|documentation|essay|paper)/i.test(combined)) {
    return makeSteps([
      `Outline core sections for "${title}"`,
      'Gather references, data points, and examples',
      'Write first full draft in focused 25-min block',
      'Proofread, format, and finalize submission copy',
    ]);
  }
  if (/(build|develop|code|api|feature|bug|fix|deploy|app|component)/i.test(combined)) {
    return makeSteps([
      `Clarify requirements & edge cases for "${title}"`,
      'Implement core logic / module changes',
      'Write tests & verify type safety / build',
      'Review diff and mark task complete',
    ]);
  }
  if (/(presentation|slides|demo|pitch|meeting|call|review)/i.test(combined)) {
    return makeSteps([
      'List 3 key talking points and outcome goals',
      'Prepare visuals / agenda notes',
      'Rehearse flow and check timing',
      'Run session and send follow-up summary',
    ]);
  }
  if (/(study|exam|learn|revise|quiz|course)/i.test(combined)) {
    return makeSteps([
      'Skim syllabus & highlight weak topics',
      'Do a 25-min deep active-recall study block',
      'Solve practice problems without notes',
      'Summarize tricky formulas / rules',
    ]);
  }

  return makeSteps([
    `Define the exact "done" checklist for "${title}"`,
    'Complete the quick 10-minute starter step',
    'Finish main execution block',
    'Double-check details and close task',
  ]);
};

export const parseBrainDumpToTasks = (rawText: string, categories: any[] = []): ParsedSmartTask[] => {
  const normalized = String(rawText || '').trim();
  if (!normalized) return [];

  // Split multi-line brain dumps, bullets, semicolons, or " and then " chains
  const segments = normalized
    .split(/\r?\n+|;+|\band then\b/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);

  return segments.slice(0, 15).map((segment) => {
    const priority = extractPriority(segment);
    const estimatedMinutes = extractDurationMinutes(segment);
    const energyLevel = extractEnergy(segment, estimatedMinutes);
    const { date, label } = extractDeadlineDate(segment);
    const cat = matchCategory(segment, categories);
    const tags = extractTags(segment);
    const title = cleanTaskTitle(segment);

    const isComplex =
      estimatedMinutes >= 60 ||
      /(report|presentation|project|chapter|build|research|study|launch|plan|design)/i.test(segment);

    return {
      title,
      description: `Captured via Smart Input (${label}, ~${estimatedMinutes}m, ${energyLevel} energy).`,
      deadline: date.toISOString(),
      priority,
      estimatedMinutes,
      energyLevel,
      suggestedCategory: cat.name,
      categoryId: cat.id,
      tags,
      subtasks: isComplex ? generateTaskBreakdown(title, '', cat.name).slice(0, 4) : [],
      reason: `Priority: ${priority.toUpperCase()} • Est: ${estimatedMinutes}m • Category: ${cat.name} • Due: ${label}`,
    };
  });
};

export const analyzeSmartWorkspace = (tasks: any[], userSettings: any = {}) => {
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const dailyLimit = Number(userSettings?.dailyWorkloadLimitMinutes || 240);
  const preferredPeak = userSettings?.preferredEnergyPeak || 'morning';
  const currentHour = now.getHours();
  const currentPeriod = currentHour < 12 ? 'morning' : currentHour < 17 ? 'afternoon' : 'evening';

  const activeTasks = tasks.filter((t) => t.status !== 'completed');
  const completedTasks = tasks.filter((t) => t.status === 'completed');

  const taskLookup = new Map<string, any>();
  tasks.forEach((t) => {
    taskLookup.set(String(t._id || t.id), t);
    taskLookup.set(String(t.title || '').trim().toLowerCase(), t);
  });

  // Evaluate each active task for priority score, risk, dependencies & procrastination
  const scoredTasks = activeTasks.map((t) => {
    const due = t.deadline ? new Date(t.deadline) : new Date(now.getTime() + 86400000);
    const hoursLeft = (due.getTime() - now.getTime()) / (1000 * 60 * 60);
    const estMins = Number(t.estimatedMinutes || 30);
    const postponeCount = Number(t.postponeCount || 0);
    const energy = (t.energyLevel || 'medium') as 'high' | 'medium' | 'low';

    // Dependency check
    const rawDeps: string[] = Array.isArray(t.dependencies) ? t.dependencies : [];
    const unresolvedDeps = rawDeps.filter((d) => {
      const match = taskLookup.get(String(d).trim()) || taskLookup.get(String(d).trim().toLowerCase());
      return match && match.status !== 'completed';
    });
    const isBlocked = unresolvedDeps.length > 0;

    let score = 0;
    const reasons: string[] = [];

    if (hoursLeft < 0) {
      score += 55;
      reasons.push(`Overdue by ${Math.max(1, Math.round(Math.abs(hoursLeft)))}h`);
    } else if (hoursLeft <= 6) {
      score += 48;
      reasons.push(`Due in ${Math.max(1, Math.round(hoursLeft))}h`);
    } else if (hoursLeft <= 24) {
      score += 36;
      reasons.push('Due within 24 hours');
    } else if (hoursLeft <= 72) {
      score += 20;
      reasons.push('Due within 3 days');
    } else {
      score += 8;
    }

    if (t.priority === 'high') {
      score += 28;
      reasons.push('High importance');
    } else if (t.priority === 'medium') {
      score += 14;
    } else {
      score += 5;
    }

    if (t.status === 'in-progress') {
      score += 10;
      reasons.push('Already in progress');
    }

    if (postponeCount >= 2) {
      score += 12;
      reasons.push(`Postponed ${postponeCount}x — quick restart recommended`);
    }

    if (currentPeriod === preferredPeak && energy === 'high') {
      score += 8;
      reasons.push(`Matches your ${preferredPeak} high-energy window`);
    } else if (currentPeriod !== preferredPeak && energy === 'low') {
      score += 5;
      reasons.push('Good light-energy fit right now');
    }

    if (isBlocked) {
      score -= 35;
      reasons.push(`Waiting on ${unresolvedDeps.length} prerequisite task(s)`);
    }

    // Deadline risk analysis
    let riskLevel: 'overdue' | 'critical' | 'at_risk' | 'blocked' | 'on_track' = 'on_track';
    if (hoursLeft < 0) riskLevel = 'overdue';
    else if (isBlocked) riskLevel = 'blocked';
    else if (hoursLeft < Math.max(2, estMins / 60)) riskLevel = 'critical';
    else if (hoursLeft < 24 && t.status === 'pending') riskLevel = 'at_risk';

    // Impact-Effort Quadrant
    const isImportant = t.priority === 'high' || hoursLeft <= 24;
    const isQuick = estMins <= 45;
    const quadrant = isImportant && isQuick
      ? 'Quick Win (Do First)'
      : isImportant && !isQuick
      ? 'Deep Focus (Schedule Peak)'
      : !isImportant && isQuick
      ? 'Light Batch'
      : 'Defer / Break Down';

    return {
      taskId: String(t._id || t.id),
      title: t.title,
      priority: t.priority,
      status: t.status,
      deadline: due.toISOString(),
      estimatedMinutes: estMins,
      energyLevel: energy,
      postponeCount,
      focusMinutesLogged: Number(t.focusMinutesLogged || 0),
      subtasksCount: Array.isArray(t.subtasks) ? t.subtasks.length : 0,
      completedSubtasksCount: Array.isArray(t.subtasks) ? t.subtasks.filter((s: any) => s.isCompleted).length : 0,
      isBlocked,
      unresolvedDeps,
      riskLevel,
      quadrant,
      score: Math.max(0, Math.round(score)),
      whyImportant: reasons.join(' • ') || 'Balanced schedule item',
    };
  });

  scoredTasks.sort((a, b) => b.score - a.score);

  const nextBestAction = scoredTasks.find((s) => !s.isBlocked) || scoredTasks[0] || null;
  const atRiskTasks = scoredTasks.filter((s) => ['overdue', 'critical', 'at_risk'].includes(s.riskLevel));
  const procrastinatedTasks = scoredTasks.filter(
    (s) => s.postponeCount >= 2 || (s.riskLevel === 'overdue' && s.completedSubtasksCount === 0)
  );

  // Adaptive Daily Planner: pack unblocked tasks up to dailyLimit, reserving slots matching energy
  const slotDefinitions =
    preferredPeak === 'morning'
      ? [
          { slot: '09:00 - 10:30', period: 'morning', energyFit: 'high' },
          { slot: '10:45 - 12:00', period: 'morning', energyFit: 'high' },
          { slot: '14:00 - 15:00', period: 'afternoon', energyFit: 'medium' },
          { slot: '15:30 - 16:30', period: 'afternoon', energyFit: 'low' },
          { slot: '17:00 - 18:00', period: 'evening', energyFit: 'low' },
        ]
      : preferredPeak === 'afternoon'
      ? [
          { slot: '09:30 - 10:30', period: 'morning', energyFit: 'low' },
          { slot: '11:00 - 12:00', period: 'morning', energyFit: 'medium' },
          { slot: '13:30 - 15:00', period: 'afternoon', energyFit: 'high' },
          { slot: '15:15 - 16:45', period: 'afternoon', energyFit: 'high' },
          { slot: '17:30 - 18:15', period: 'evening', energyFit: 'low' },
        ]
      : [
          { slot: '10:00 - 11:00', period: 'morning', energyFit: 'low' },
          { slot: '14:00 - 15:00', period: 'afternoon', energyFit: 'medium' },
          { slot: '16:00 - 17:00', period: 'afternoon', energyFit: 'medium' },
          { slot: '18:30 - 20:00', period: 'evening', energyFit: 'high' },
          { slot: '20:15 - 21:30', period: 'evening', energyFit: 'high' },
        ];

  const todayPlan: any[] = [];
  const deferredToFuture: any[] = [];
  let plannedMinutesToday = 0;

  const plannable = scoredTasks.filter((s) => !s.isBlocked);
  for (const item of plannable) {
    if (plannedMinutesToday + item.estimatedMinutes <= dailyLimit && todayPlan.length < slotDefinitions.length) {
      // Find best open slot matching energy first
      const preferredIdx = slotDefinitions.findIndex(
        (sl, idx) => !todayPlan.some((p) => p.slotIndex === idx) && sl.energyFit === item.energyLevel
      );
      const fallbackIdx = slotDefinitions.findIndex(
        (_sl, idx) => !todayPlan.some((p) => p.slotIndex === idx)
      );
      const chosenIdx = preferredIdx !== -1 ? preferredIdx : fallbackIdx;
      if (chosenIdx !== -1) {
        todayPlan.push({
          ...item,
          slotIndex: chosenIdx,
          scheduledDate: todayStr,
          scheduledSlot: slotDefinitions[chosenIdx].slot,
          energyMatch: slotDefinitions[chosenIdx].energyFit === item.energyLevel,
        });
        plannedMinutesToday += item.estimatedMinutes;
        continue;
      }
    }
    deferredToFuture.push(item);
  }

  // Workload Guardian: check total due today + overdue burden vs dailyLimit
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);
  const dueOrOverdueToday = scoredTasks.filter((s) => new Date(s.deadline) <= endOfToday);
  const totalDueMinutesToday = dueOrOverdueToday.reduce((sum, s) => sum + s.estimatedMinutes, 0);
  const isOverloaded = totalDueMinutesToday > dailyLimit;
  const overloadRatio = dailyLimit > 0 ? Math.round((totalDueMinutesToday / dailyLimit) * 100) : 0;

  // Weekly Learning Engine & Recovery Mode
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const completedLast7 = completedTasks.filter(
    (t) => new Date(t.completedAt || t.updatedAt || t.createdAt) >= sevenDaysAgo
  );
  const createdLast7 = tasks.filter((t) => new Date(t.createdAt) >= sevenDaysAgo);
  const weeklyFocusMinutes = tasks.reduce((sum, t) => sum + Number(t.focusMinutesLogged || 0), 0);
  const avgDailyCompletedMins = Math.round(
    completedLast7.reduce((sum, t) => sum + Number(t.estimatedMinutes || 30), 0) / 7
  );
  const recommendedLimitMinutes = Math.max(120, Math.min(360, avgDailyCompletedMins > 0 ? Math.round((avgDailyCompletedMins * 1.25) / 15) * 15 : 240));
  const completionRate =
    createdLast7.length > 0
      ? Math.round((completedLast7.length / Math.max(1, createdLast7.length)) * 100)
      : completedTasks.length > 0
      ? Math.round((completedTasks.length / tasks.length) * 100)
      : 0;

  const overdueCount = atRiskTasks.filter((s) => s.riskLevel === 'overdue').length;
  const recoveryModeActive = overdueCount > 0 || isOverloaded;

  const patternNotes: string[] = [];
  if (isOverloaded) {
    patternNotes.push(
      `Workload Guardian: You have ${totalDueMinutesToday}m of overdue/due tasks today vs your realistic ${dailyLimit}m limit (${overloadRatio}% capacity). Focus on top ${todayPlan.length} items and Smart-Reschedule the rest.`
    );
  }
  if (procrastinatedTasks.length > 0) {
    patternNotes.push(
      `Procrastination Detector: ${procrastinatedTasks.length} task(s) show repeated postponements or stalled starts. Try "Break Down into Steps" to create an easy 10-minute entry point.`
    );
  }
  if (avgDailyCompletedMins > 0 && dailyLimit > avgDailyCompletedMins * 1.6) {
    patternNotes.push(
      `Weekly Learning: Your completed output averages ~${avgDailyCompletedMins}m/day. Lowering your daily workload cap near ${recommendedLimitMinutes}m will raise completion consistency.`
    );
  }
  if (patternNotes.length === 0) {
    patternNotes.push('Healthy pacing: Your planned workload matches your sustainable daily focus capacity.');
  }

  return {
    generatedAt: now.toISOString(),
    settings: {
      dailyWorkloadLimitMinutes: dailyLimit,
      preferredEnergyPeak: preferredPeak,
      currentPeriod,
    },
    nextBestAction,
    prioritizedTasks: scoredTasks,
    atRiskTasks,
    procrastinatedTasks,
    adaptivePlanner: {
      date: todayStr,
      plannedMinutesToday,
      dailyLimitMinutes: dailyLimit,
      todayPlan,
      deferredCount: deferredToFuture.length,
    },
    workloadGuardian: {
      isOverloaded,
      totalDueMinutesToday,
      dailyLimitMinutes: dailyLimit,
      overloadRatio,
      warning: isOverloaded
        ? `Overbooked by ${totalDueMinutesToday - dailyLimit} minutes today. Use Smart Rescheduler to protect your focus.`
        : 'Workload is balanced and achievable today.',
    },
    weeklyInsights: {
      completedLast7Count: completedLast7.length,
      totalActiveCount: activeTasks.length,
      overdueCount,
      completionRate,
      weeklyFocusMinutes,
      avgDailyCompletedMinutes: avgDailyCompletedMins,
      recommendedLimitMinutes,
      recoveryModeActive,
      restartMessage: recoveryModeActive
        ? 'Plans slip when real life happens — no guilt. Click "Daily Recovery Reschedule" to distribute missed work realistically across this week.'
        : 'You are in flow! Pick your Next Best Action and start a distraction-free focus session.',
      patternNotes,
    },
  };
};
