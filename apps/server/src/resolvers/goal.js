/* eslint-disable no-underscore-dangle */
/* eslint-disable max-len */
/* eslint-disable no-param-reassign */
const {
  GraphQLID,
  GraphQLString,
  GraphQLBoolean,
  GraphQLList,
  GraphQLNonNull,
} = require('graphql');
const moment = require('moment');

const {
  GoalModel,
  GoalType,
  GoalItemType,
  GoalMilestoneType,
  PriorityGoalsType,
} = require('../schema/GoalSchema');
const { GoalItemInput } = require('../schema/AiSchema');
const { encryption, ENCRYPTION_FIELDS } = require('../utils/encryption');
const { UserModel } = require('../schema/UserSchema');
const getEmailfromSession = require('../utils/getEmailfromSession');
const validateGroupUser = require('../utils/validateGroupUser');
const getGoalMilestone = require('../utils/getGoalMilestone');
const { ensurePriorityTag } = require('../utils/derivePriorityTag');
const { updateStimulusEarnedPoint, removeStimulusEarnedPoint } = require('../utils/stimulusPoints');
const sortTimes = require('../utils/sortTimes');
const { RoutineItemModel } = require('../schema/RoutineItemSchema');
const { RoutineModel } = require('../schema/RoutineSchema');
const { buildStimuliForRoutineItem } = require('./routine');
const { threshold } = require('../utils/getProgressReport');
const { deriveGoalItemStatus } = require('../utils/goalItemStatus');
const { signalAgentDelivery } = require('../utils/agentRunWrites');
const { collectPeriodCriteria, buildMilestoneDays, evaluateAutoComplete } = require('../utils/goalCompletionCriteria');

/** searchGoals: the periods it can narrow to, and the most items one call returns. */
const SEARCH_PERIODS = ['day', 'week', 'month', 'year'];
const SEARCH_LIMIT_MAX = 500;

const getDaysArray = (year, month) => {
  let firstMonday = '';
  const threeFridays = [];
  const monthIndex = month; // 0..11 instead of 1..12
  const names = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const date = new Date(year, monthIndex, 1);
  const result = [];
  while (threeFridays.length <= 2) {
    if (!firstMonday && names[date.getDay()] === 'mon') {
      firstMonday = `${date.getDate()}-${month}-${year}`;
    }

    if (firstMonday && !['sun', 'sat'].includes(names[date.getDay()])) {
      result.push(`${date.getDate()}-${month + 1}-${year}`);
    }

    if (firstMonday && names[date.getDay()] === 'fri' && threeFridays.length <= 2) {
      threeFridays.push(`${date.getDate()}-${month + 1}-${year}`);
    }
    date.setDate(date.getDate() + 1);
  }
  return { result, threeFridays };
};

/**
 * The day's routine, creating it if this is the first thing to touch that date.
 *
 * Must be atomic. This runs when a goal is completed before the routine exists
 * (a new day), concurrently with the dashboard's own `addRoutine` call. A plain
 * `new RoutineModel(...).save()` here produced a SECOND document for the same
 * (email, date): `routineDate()` is a `findOne`, so it then returned an
 * arbitrary one of the two and a tick written to the other silently vanished.
 *
 * `$setOnInsert` + `upsert` means the loser of the race reads the winner's
 * document instead of inserting its own. The unique index on
 * {email, date} (see schema/RoutineSchema.js) is the backstop.
 *
 * NOTE: only `args.date` is used. `args` also carries goal fields (id, period,
 * taskRef…) when called from completeGoalItem — those must never reach the
 * Routine document, so the fields are listed explicitly rather than spread.
 */
async function findTodayandSort(args, email) {
  const todaysRoutine = await RoutineModel.findOne({ date: args.date, email }).exec();
  if (todaysRoutine && todaysRoutine.tasklist) {
    sortTimes(todaysRoutine.tasklist);
    return todaysRoutine;
  }
  const tasklist = await RoutineItemModel.find({ email });
  sortTimes(tasklist);
  tasklist.forEach((task) => {
    task.stimuli = buildStimuliForRoutineItem(task._id, tasklist);
  });

  try {
    await RoutineModel.findOneAndUpdate(
      { date: args.date, email },
      { $setOnInsert: { date: args.date, email, tasklist } },
      { upsert: true },
    ).exec();
  } catch (e) {
    // E11000 duplicate key: another request inserted the document between our
    // findOne and this upsert. That is the success case — read it below.
    if (!e || e.code !== 11000) throw e;
  }

  const created = await RoutineModel.findOne({ date: args.date, email }).exec();
  if (created && created.tasklist) sortTimes(created.tasklist);
  return created;
}

function periodGoalDates(period, date) {
  if (period === 'week') {
    const weekNo = moment(date, 'DD-MM-YYYY').weeks();
    return moment(date, 'DD-MM-YYYY').weeks(weekNo).weekday(5).format('DD-MM-YYYY');
  }
  if (period === 'month') {
    return moment(date, 'DD-MM-YYYY').endOf('month').format('DD-MM-YYYY');
  }
  if (period === 'year') {
    return moment(date, 'DD-MM-YYYY').endOf('year').format('DD-MM-YYYY');
  }
  return date;
}

/**
 * All child-period document dates that roll up into `currentPeriod` for the
 * given date. A week goal's children are the 7 day docs of that week; a month
 * goal's are the week docs (keyed by each week's Friday); a year goal's are the
 * 12 month-end docs. Progress/streak counting must scan the WHOLE range —
 * scoping to a single date (as callers used to) capped week progress at 1 and
 * is the recurring "streak broken" bug.
 */
function periodChildDates(currentPeriod, date) {
  const m = moment(date, 'DD-MM-YYYY');
  if (currentPeriod === 'week') {
    // The week goal streak runs Sunday → Saturday. Anchor explicitly with
    // day() (0=Sun..6=Sat, locale-independent) instead of weekday(), which
    // flips to Monday-start under many moment locales.
    const sunday = m.clone().subtract(m.day(), 'days');
    return Array.from({ length: 7 }, (unused, i) => sunday.clone().add(i, 'days').format('DD-MM-YYYY'));
  }
  if (currentPeriod === 'month') {
    // Week docs are keyed by their Friday (periodGoalDates('week') → weekday(5)).
    const end = m.clone().endOf('month');
    const fridays = new Set();
    const cur = m.clone().startOf('month');
    while (cur.isSameOrBefore(end, 'day')) {
      fridays.add(cur.clone().weekday(5).format('DD-MM-YYYY'));
      cur.add(1, 'week');
    }
    fridays.add(end.clone().weekday(5).format('DD-MM-YYYY'));
    return Array.from(fridays);
  }
  if (currentPeriod === 'year') {
    return Array.from({ length: 12 }, (unused, i) => m.clone().month(i).endOf('month').format('DD-MM-YYYY'));
  }
  return [date];
}

function enlistGDays(gRoutineTasks, cleanGoals) {
  const gRoutineTasksMonth = Array.from(gRoutineTasks.values()).filter((gtask) => gtask.period === 'month');

  if (gRoutineTasksMonth.length) {
    const cleanMonthGoals = cleanGoals.filter((goal) => goal.period === 'week');

    gRoutineTasksMonth.forEach((monthTask) => {
      cleanMonthGoals.forEach((goal) => {
        goal.goalItems.forEach((goalItem) => {
          if (monthTask.id === goalItem.goalRef && goalItem.isComplete && goalItem.taskRef) {
            gRoutineTasks.set(`${goal.period}_${monthTask.updatePeriod}_${goal.date}_${goalItem.taskRef}`, {
              id: String(goalItem.id),
              updatePeriod: monthTask.updatePeriod,
              period: goal.period,
              date: goal.date,
              taskRef: goalItem.taskRef,
            });
          }
        });
      });
    });
  }

  const gRoutineTasksWeek = Array.from(gRoutineTasks.values()).filter((gtask) => gtask.period === 'week');

  if (gRoutineTasksMonth.length) {
    const cleanMonthGoals = cleanGoals.filter((goal) => goal.period === 'day');

    gRoutineTasksWeek.forEach((weekTask) => {
      cleanMonthGoals.forEach((goal) => {
        goal.goalItems.forEach((goalItem) => {
          if (weekTask.id === goalItem.goalRef && goalItem.isComplete) {
            gRoutineTasks.set(`${goal.period}_${weekTask.updatePeriod}_${goal.date}_${goalItem.taskRef}`, {
              id: String(goalItem.id),
              updatePeriod: weekTask.updatePeriod,
              period: goal.period,
              date: goal.date,
              taskRef: goalItem.taskRef,
            });
          }
        });
      });
    });
  }

  const toSanitizeGTasks = Array.from(gRoutineTasks.keys());

  toSanitizeGTasks.forEach((gTaskId) => {
    if (!gTaskId.startsWith('day_')) {
      gRoutineTasks.delete(gTaskId);
    }
  });
}

function updateGTasksMap(gRoutineTasks, tempGRoutineTasks) {
  if (gRoutineTasks) {
    tempGRoutineTasks.forEach((tempGRoutineTask) => {
      gRoutineTasks.set(`${tempGRoutineTask.period}_${tempGRoutineTask.updatePeriod}_${tempGRoutineTask.date}_${tempGRoutineTask.taskRef}`, {
        id: tempGRoutineTask.id,
        updatePeriod: tempGRoutineTask.updatePeriod,
        period: tempGRoutineTask.period,
        date: tempGRoutineTask.date,
        taskRef: tempGRoutineTask.taskRef,
      });
    });
  }
}

async function autoCheckTaskPeriod({
  currentPeriod, stepDownPeriod, cleanGoals, completionThreshold, date, email, gRoutineTasks = null,
}) {
  const periodGoals = await GoalModel.find({ period: currentPeriod, date: periodGoalDates(currentPeriod, date), email }).exec();

  // Fetch the child-period docs for the FULL current period so progress counts
  // every completed child across the week/month/year — not just the single date
  // the calling resolver happened to fetch. Owning this query here is the
  // permanent fix: no caller can starve the streak by scoping too narrowly.
  const childDates = periodChildDates(currentPeriod, date);
  const childPeriodGoals = await GoalModel.find({
    period: stepDownPeriod, date: { $in: childDates }, email,
  }).exec();

  const updatePromises = [];
  periodGoals.forEach((periodGoal) => {
    periodGoal.goalItems.forEach((periodGoalItem) => {
      periodGoalItem.progress = 0;

      const dayCleanGoals = childPeriodGoals.filter((g) => g.goalItems && g.goalItems.length);

      // Everything the user hung off this goal inside the period. The goal
      // ticks once `completionThreshold` of them are met (evaluateAutoComplete).
      const criteria = collectPeriodCriteria(dayCleanGoals, periodGoalItem.id);

      // The figure the dashboard renders for "how close am I?". Derived from the
      // same criteria the auto-complete rule uses, so the count can never
      // disagree with the tick. GraphQL-only, like `progress` — neither is a
      // path on GoalItemSchema, so neither is ever persisted.
      periodGoalItem.milestonesTotal = criteria.length;
      periodGoalItem.milestonesComplete = criteria.filter((criterion) => criterion.isComplete).length;

      // The same criteria laid out against the period's own calendar, one entry
      // per child date, so the streak widget can show WHERE a week broke rather
      // than only how many wins it holds. GraphQL-only, like the tallies above.
      periodGoalItem.milestoneDays = buildMilestoneDays(childDates, criteria, date);

      // One number for one goal (D-02): progress is the count of child dates
      // whose every criterion was ticked (late ticks count) — what milestoneDays
      // marks 'complete', and what the cascade's counter and dots render.
      periodGoalItem.progress = periodGoalItem.milestoneDays
        .filter((day) => day.status === 'complete').length;

      if (dayCleanGoals && dayCleanGoals.length) {
        const tempGRoutineTasks = [];
        dayCleanGoals.forEach((dayCleanGoal) => {
          const matchedDayGoal = dayCleanGoal
            .goalItems
            .find((dayGoalItem) => String(periodGoalItem.id) === String(dayGoalItem.goalRef) && dayGoalItem.isComplete);

          if (matchedDayGoal && matchedDayGoal.goalRef) {
            tempGRoutineTasks.push({
              id: String(matchedDayGoal.id),
              updatePeriod: currentPeriod,
              period: stepDownPeriod,
              date: dayCleanGoal.date,
              taskRef: matchedDayGoal.taskRef,
            });
          }
        });

        // Judged once, on the whole period. Inside the loop above it was judged
        // against `progress`, which counts one win per child DOCUMENT, so a
        // parent whose milestones share a child document — five week milestones
        // in one week doc — could never clear the threshold however many of them
        // were met, while the tallies above reported 5 of 5.
        const autoComplete = evaluateAutoComplete({
          criteria,
          completionThreshold,
          stepDownPeriod,
          date: periodGoal.date,
        });

        if (autoComplete.isComplete && !periodGoalItem.isComplete) {
          // Mirror completion into cleanGoals so a caller that re-uses it
          // (completeGoalItem's month→year backtrack) sees the parent as
          // done. Guarded: a caller may not include the parent doc.
          const cleanGoalsParent = cleanGoals
            .find((cleanGoal) => String(cleanGoal.id) === String(periodGoal.id));
          const cleanGoalsGoalItem = cleanGoalsParent && cleanGoalsParent.goalItems
            .find((cleanGoalItem) => String(cleanGoalItem.id) === String(periodGoalItem.id));

          periodGoalItem.isComplete = true;
          periodGoalItem.completionNote = autoComplete.note;
          if (cleanGoalsGoalItem) cleanGoalsGoalItem.isComplete = true;

          updatePromises.push(GoalModel.findOneAndUpdate(
            {
              date: periodGoal.date,
              period: periodGoal.period,
              email,
              'goalItems._id': periodGoalItem.id,
            },
            { $set: { 'goalItems.$.isComplete': true, 'goalItems.$.completionNote': autoComplete.note } },
            { new: true },
          ).exec());

          // backtrack all associated task
          updateGTasksMap(gRoutineTasks, tempGRoutineTasks);
        }
      }
    });
  });

  await Promise.all(updatePromises);

  // console.log('periodGoals', periodGoals);
  return periodGoals;
}

/**
 * OWNER RULE: a day goal is ALWAYS linked to the week goal of its routine.
 *
 * `autoCheckTaskPeriod` only counts a day goal toward a week goal when
 * `dayItem.goalRef === weekItem.id`, but most creation paths (Goals quick-add,
 * Home add-task, Priority, AI, MCP) never send a goalRef — so their day goals
 * never counted, while the Goals screen predicted progress by routine. The link
 * is therefore made here, server-side, so every path gets it.
 *
 * Week/date math is the server's own: a day's week Goal doc is
 * `periodGoalDates('week', day)` (the Friday of its Sunday→Saturday week), and a
 * week doc's day docs are `periodChildDates('week', weekDate)` — exactly the
 * pair `autoCheckTaskPeriod` reads with, so a link made here is a link counted.
 *
 * "The week goal of the routine" is the FIRST week item with the same taskRef
 * (document order), which is also what the client's `itemForRoutine` picks.
 */
async function findRoutineWeekGoalItem(email, dayDate, taskRef) {
  const weekGoals = await GoalModel.find({
    email, period: 'week', date: periodGoalDates('week', dayDate),
  }).exec();
  let found = null;
  (weekGoals || []).some((weekGoal) => {
    found = (weekGoal.goalItems || [])
      .find((item) => item.taskRef && String(item.taskRef) === String(taskRef)) || null;
    return !!found;
  });
  return found;
}

/**
 * Direction 1 — a new day goal. Returns the goalRef/isMilestone to store.
 * An explicit goalRef always wins; no routine or no week goal → left unlinked.
 * `isMilestone` comes along because a goalRef without it is refused by the
 * create mutations and is what the Goals tree nests under the week goal.
 */
async function resolveDayGoalLink(email, {
  period, date, taskRef, goalRef, isMilestone,
}) {
  if (period !== 'day' || !taskRef || goalRef) return { goalRef, isMilestone };
  try {
    const weekItem = await findRoutineWeekGoalItem(email, date, taskRef);
    // eslint-disable-next-line no-underscore-dangle
    const weekItemId = weekItem && (weekItem._id || weekItem.id);
    if (weekItemId) return { goalRef: String(weekItemId), isMilestone: true };
  } catch (e) {
    // The create is the user's action; a failed link must not lose it.
    console.error('Day goal → week goal link lookup failed:', e && e.message);
  }
  return { goalRef, isMilestone };
}

/**
 * Direction 2 — a new week goal. Links that week's existing UNLINKED day goals
 * of the same routine to it. Bounded to this user, this week's seven day docs
 * and this taskRef; an item that already has a goalRef is never touched. Only
 * runs when the new item IS the routine's week goal (the first one for that
 * taskRef), so both directions always agree on which week item a day joins.
 */
async function linkDayGoalsToWeekGoal(email, weekGoalDoc, weekItem) {
  if (!weekGoalDoc || !weekItem || !weekItem.taskRef) return;
  try {
    const taskRef = String(weekItem.taskRef);
    // eslint-disable-next-line no-underscore-dangle
    const weekItemId = String(weekItem._id || weekItem.id);
    const first = (weekGoalDoc.goalItems || [])
      .find((item) => item.taskRef && String(item.taskRef) === taskRef);
    // eslint-disable-next-line no-underscore-dangle
    if (!first || String(first._id || first.id) !== weekItemId) return;

    const unlinked = { $in: [null, ''] };
    await GoalModel.updateMany(
      {
        email,
        period: 'day',
        date: { $in: periodChildDates('week', weekGoalDoc.date) },
        goalItems: { $elemMatch: { taskRef, goalRef: unlinked } },
      },
      { $set: { 'goalItems.$[dayItem].goalRef': weekItemId, 'goalItems.$[dayItem].isMilestone': true } },
      { arrayFilters: [{ 'dayItem.taskRef': taskRef, 'dayItem.goalRef': unlinked }] },
    ).exec();
  } catch (e) {
    console.error('Week goal → day goals link failed:', e && e.message);
  }
}

function weekOfMonth(d) {
  const addFirstWeek = moment(d, 'DD-MM-YYYY').startOf('month').weekday() < 2 ? 1 : 0;
  return moment(d, 'DD-MM-YYYY').week() - moment(d, 'DD-MM-YYYY').startOf('month').week() + addFirstWeek;
}

async function setUserTag(email, tags) {
  // Filter out empty or null tags
  const validTags = tags.filter((tag) => tag && tag.trim());

  if (validTags.length > 0) {
    try {
      // Use $addToSet to add all tags at once, preventing duplicates
      await UserModel.updateOne(
        { email },
        { $addToSet: { tags: { $each: validTags } } },
      );
    } catch (error) {
      // Handle duplicate key error gracefully
      if (error.code === 11000) {
        console.warn(`Duplicate key error for user ${email} with tags:`, validTags);
        console.warn('This might be due to a unique index on the tags field. Attempting individual tag insertion...');

        // Fallback: try adding tags one by one using Promise.all to avoid for-of loop
        const tagPromises = validTags.map(async (tag) => {
          try {
            await UserModel.updateOne(
              { email },
              { $addToSet: { tags: tag } },
            );
          } catch (individualError) {
            if (individualError.code === 11000) {
              console.warn(`Tag "${tag}" already exists for user ${email}, skipping...`);
            } else {
              console.error(`Error adding tag "${tag}" for user ${email}:`, individualError);
            }
          }
        });

        await Promise.all(tagPromises);
      } else {
        console.error('Error setting user tags:', error);
        throw error;
      }
    }
  }
}

/**
 * Move a goal item to another date and/or period, applying `updates` on the way.
 *
 * Goal items are subdocuments of the Goal document for their (email, date,
 * period), so rescheduling one is a pull from the old document and a push into
 * the new one. The subdocument keeps its `_id`: milestone links (`goalRef`),
 * sub-tasks and the client's entity cache are all keyed on the goal item id, so
 * a moved item must stay the same entity.
 *
 * `$push` does not run the schema's pre-save hook, and the source item comes
 * back decrypted from the read middleware, so the encrypted fields are
 * re-encrypted here the way GoalSchema would have done on save.
 *
 * @returns {Object} the moved goal item, read back from its new document
 */
async function moveGoalItem({
  email, id, sourceGoal, date, period, updates,
}) {
  const sourceItem = sourceGoal.goalItems.find((item) => item.id === id);
  // An argument the caller left out must not wipe the stored value, matching
  // the in-place `$set` path (Mongoose drops undefined paths from an update).
  const changes = Object.entries(updates)
    .filter(([, value]) => value !== undefined)
    .reduce((acc, [key, value]) => ({ ...acc, [key]: value }), {});
  const movedItem = {
    ...(sourceItem.toObject ? sourceItem.toObject() : sourceItem),
    ...changes,
    // First move records where the item started; later moves keep that origin.
    originalDate: sourceItem.originalDate || sourceGoal.date,
  };

  // Same rule addGoalItem applies: a day item sitting away from its original
  // date is a rescheduled one. A finished item keeps the status it earned.
  if (period === 'day' && !movedItem.isComplete && movedItem.originalDate !== date) {
    movedItem.status = 'rescheduled';
  }

  const storedItem = encryption.encryptObject(movedItem, ENCRYPTION_FIELDS.goalItem);
  storedItem.subTasks = encryption.encryptArray(movedItem.subTasks || [], ENCRYPTION_FIELDS.subTask);

  // Upsert: the target day may have no goal document yet.
  await GoalModel.findOneAndUpdate(
    { date, period, email },
    { $push: { goalItems: storedItem } },
    { upsert: true, new: true },
  ).exec();

  await GoalModel.findOneAndUpdate(
    { date: sourceGoal.date, period: sourceGoal.period, email },
    { $pull: { goalItems: { _id: id } } },
    { new: true },
  ).exec();

  const targetGoal = await GoalModel.findOne({ date, period, email }).exec();

  return targetGoal.goalItems.find((item) => item.id === id);
}

/**
 * Every goal item transitively hanging off `rootId` through `goalRef`, paired
 * with the period/date of the Goal document it lives in.
 *
 * A milestone only ever points UP, at its parent's id, so deleting the parent
 * with a bare `$pull` left the children in place holding a reference that no
 * longer resolves. `getGoalMilestone` then listed them at their own period,
 * outside the tree they were planned in, and the day counters kept counting
 * them — the "Total Day Tasks stays at 7" report.
 *
 * Walks the links a level at a time so a whole AI plan (month -> week -> day)
 * comes out in one pass; `seen` also stops a self-referencing link looping.
 */
async function collectGoalItemDescendants(rootId, email) {
  const descendants = [];
  const seen = new Set([String(rootId)]);
  let frontier = [String(rootId)];

  while (frontier.length) {
    // eslint-disable-next-line no-await-in-loop
    const goals = await GoalModel.find({
      email,
      'goalItems.goalRef': { $in: frontier },
    }).exec();

    const nextFrontier = [];
    goals.forEach((goal) => {
      (goal.goalItems || []).forEach((goalItem) => {
        const parentId = goalItem.goalRef ? String(goalItem.goalRef) : '';
        if (!frontier.includes(parentId) || seen.has(String(goalItem.id))) return;

        seen.add(String(goalItem.id));
        descendants.push({ goalItem, period: goal.period, date: goal.date });
        nextFrontier.push(String(goalItem.id));
      });
    });
    frontier = nextFrontier;
  }

  return descendants;
}

/**
 * Give back the K a completed day goal item earned on its routine task.
 *
 * Deleting the item without this leaves the credit behind and the card keeps
 * counting a goal item that no longer exists (a routine reading 1/2 with an
 * empty goal list). Mirrors what un-checking the item does.
 */
async function refundGoalItemStimulus(goalItem, date, email) {
  if (!goalItem || !goalItem.isComplete || !goalItem.taskRef) return;

  const routine = await RoutineModel.findOne({ date, email }).exec();
  const task = routine && routine.tasklist
    ? routine.tasklist.find((t) => t._id.toString() === goalItem.taskRef.toString())
    : null;
  if (!task) return;

  task.stimuli = removeStimulusEarnedPoint('K', task);
  await RoutineModel.findOneAndUpdate(
    { date, email, 'tasklist._id': goalItem.taskRef },
    { $set: { 'tasklist.$.stimuli': task.stimuli } },
    { new: true },
  ).exec();
}

const query = {
  goals: {
    type: GraphQLList(GoalType),
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);

      const goals = await GoalModel.find({ email }).exec();

      return goals.filter((goal) => goal.goalItems.length);
    },
  },
  goalsOptimized: {
    type: GraphQLList(GoalType),
    args: {
      currentMonth: { type: GraphQLString },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);
      const today = moment();
      const currentYear = today.year();

      // Get current month - currentMonth is in DD-MM-YYYY format (last day of month)
      let targetMonth;
      if (args.currentMonth) {
        // Parse DD-MM-YYYY and get the month
        const parsedDate = moment(args.currentMonth, 'DD-MM-YYYY');
        targetMonth = parsedDate;
      } else {
        targetMonth = today;
      }

      // Generate all dates in the target month
      const monthStart = targetMonth.clone().startOf('month');
      const monthEnd = targetMonth.clone().endOf('month');
      const datesInMonth = [];
      const current = monthStart.clone();
      while (current.isSameOrBefore(monthEnd)) {
        datesInMonth.push(current.format('DD-MM-YYYY'));
        current.add(1, 'day');
      }

      // Calculate all week Fridays that overlap with this month
      // A week overlaps with the month if any of its days (Mon-Sun) fall within the month
      const weekFridays = [];
      const firstWeekOfMonth = monthStart.clone().week();
      const lastWeekOfMonth = monthEnd.clone().week();
      const targetYear = monthStart.year();

      // Handle year boundary (e.g., week 1 of next year in December, or week 52/53 in January)
      if (lastWeekOfMonth < firstWeekOfMonth) {
        // Month spans year boundary (e.g., December to January)
        // Get weeks from firstWeekOfMonth to last week of year
        const weeksInYear = monthStart.clone().weeksInYear();
        for (let week = firstWeekOfMonth; week <= weeksInYear; week += 1) {
          // Use a date from the target year as base for week calculation
          const friday = moment([targetYear, 5, 15]).week(week).weekday(5);
          weekFridays.push(friday.format('DD-MM-YYYY'));
        }
        // Get weeks from 1 to lastWeekOfMonth of next year
        for (let week = 1; week <= lastWeekOfMonth; week += 1) {
          const friday = moment([targetYear + 1, 5, 15]).week(week).weekday(5);
          weekFridays.push(friday.format('DD-MM-YYYY'));
        }
      } else {
        // Normal case: all weeks within same year
        // Check if January has weeks from previous year (week 52/53)
        if (monthStart.month() === 0 && firstWeekOfMonth > 50) {
          // January starts in last week of previous year
          const prevYear = targetYear - 1;
          const weeksInPrevYear = moment([prevYear, 5, 15]).weeksInYear();
          for (let week = firstWeekOfMonth; week <= weeksInPrevYear; week += 1) {
            const friday = moment([prevYear, 5, 15]).week(week).weekday(5);
            weekFridays.push(friday.format('DD-MM-YYYY'));
          }
          // Then weeks 1 to lastWeekOfMonth of current year
          for (let week = 1; week <= lastWeekOfMonth; week += 1) {
            const friday = moment([targetYear, 5, 15]).week(week).weekday(5);
            weekFridays.push(friday.format('DD-MM-YYYY'));
          }
        } else {
          // Standard case: all weeks in same year
          for (let week = firstWeekOfMonth; week <= lastWeekOfMonth; week += 1) {
            // Use a date from the target year as base for week calculation
            const friday = moment([targetYear, 5, 15]).week(week).weekday(5);
            weekFridays.push(friday.format('DD-MM-YYYY'));
          }
        }
      }

      // Generate upcoming dates from today to end of month
      const todayMoment = today.clone().startOf('day');
      const upcomingDates = datesInMonth.filter((date) => {
        const dateMoment = moment(date, 'DD-MM-YYYY');
        return dateMoment.isSameOrAfter(todayMoment);
      });

      console.log('[goalsOptimized] Debug:', {
        email,
        currentMonthParam: args.currentMonth,
        today: today.format('DD-MM-YYYY'),
        monthStart: monthStart.format('DD-MM-YYYY'),
        monthEnd: monthEnd.format('DD-MM-YYYY'),
        datesInMonthCount: datesInMonth.length,
        upcomingDatesCount: upcomingDates.length,
        weekFridays,
      });

      // Check what day goals exist in database for this user
      const allDayGoals = await GoalModel.find({
        email,
        period: 'day',
      }).limit(10).exec();

      console.log('[goalsOptimized] All day goals in DB (first 10):', {
        count: allDayGoals.length,
        dates: allDayGoals.map((g) => g.date),
        matchingUpcoming: allDayGoals.filter((g) => upcomingDates.includes(g.date)).map((g) => g.date),
      });

      // Build query for upcoming and current month goals
      const goals = await GoalModel.find({
        email,
        $or: [
          // Lifetime goals (date: 01-01-1970)
          { period: 'lifetime', date: '01-01-1970' },
          // Current year goals (date: 31-12-YYYY)
          { period: 'year', date: `31-12-${currentYear}` },
          // Month goals ending with last day of target month
          { period: 'month', date: monthEnd.format('DD-MM-YYYY') },
          // Week goals (Fridays of weeks that overlap with the month)
          { period: 'week', date: { $in: weekFridays } },
          // Day goals (all days in the month, including past)
          { period: 'day', date: { $in: datesInMonth } },
        ],
      }).exec();

      console.log('[goalsOptimized] Results:', {
        totalGoals: goals.length,
        goalsByPeriod: goals.reduce((acc, g) => {
          acc[g.period] = (acc[g.period] || 0) + 1;
          return acc;
        }, {}),
        dayGoalDates: goals.filter((g) => g.period === 'day').map((g) => g.date),
        weekGoalDates: goals.filter((g) => g.period === 'week').map((g) => g.date),
      });

      return goals.filter((goal) => goal.goalItems && goal.goalItems.length);
    },
  },
  goalsPast: {
    type: GraphQLList(GoalType),
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);
      const today = moment().startOf('day');

      // Generate past dates (last 365 days)
      const pastDates = [];
      for (let i = 1; i <= 365; i += 1) {
        pastDates.push(today.clone().subtract(i, 'days').format('DD-MM-YYYY'));
      }

      // Get past day goals only
      const goals = await GoalModel.find({
        email,
        period: 'day',
        date: { $in: pastDates },
      }).sort({ date: -1 }).exec();

      return goals.filter((goal) => goal.goalItems && goal.goalItems.length);
    },
  },
  goalsForMonth: {
    type: GraphQLList(GoalType),
    args: {
      month: { type: GraphQLNonNull(GraphQLString) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);
      // month is in DD-MM-YYYY format (last day of month)
      const targetMonth = moment(args.month, 'DD-MM-YYYY');

      // Generate all dates in the target month
      const monthStart = targetMonth.clone().startOf('month');
      const monthEnd = targetMonth.clone().endOf('month');
      const datesInMonth = [];
      const current = monthStart.clone();
      while (current.isSameOrBefore(monthEnd)) {
        datesInMonth.push(current.format('DD-MM-YYYY'));
        current.add(1, 'day');
      }

      // Get goals for specific month (month, week, day periods)
      const goals = await GoalModel.find({
        email,
        $or: [
          // Month goals ending with last day of month
          { period: 'month', date: monthEnd.format('DD-MM-YYYY') },
          // Week goals (Fridays within the month)
          { period: 'week', date: { $in: datesInMonth } },
          // Day goals within the month
          { period: 'day', date: { $in: datesInMonth } },
        ],
      }).exec();

      return goals.filter((goal) => goal.goalItems && goal.goalItems.length);
    },
  },
  dailyGoals: {
    type: GraphQLList(GoalType),
    args: {
      date: { type: GraphQLNonNull(GraphQLString) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);
      const goals = await GoalModel.find({ email }).exec();

      const cleanGoals = goals.filter((goal) => goal.goalItems && goal.goalItems.length);

      const dayGoals = await GoalModel.find({ period: 'day', date: args.date, email }).exec();

      const weekGoals = await autoCheckTaskPeriod({
        currentPeriod: 'week', stepDownPeriod: 'day', cleanGoals, completionThreshold: threshold.weekDays, date: args.date, email,
      });

      const monthGoals = await autoCheckTaskPeriod({
        currentPeriod: 'month', stepDownPeriod: 'week', cleanGoals, completionThreshold: threshold.monthWeeks, date: args.date, email,
      });

      const yearGoals = await autoCheckTaskPeriod({
        currentPeriod: 'year', stepDownPeriod: 'month', cleanGoals, completionThreshold: threshold.yearMonths, date: args.date, email,
      });

      return [
        ...dayGoals,
        ...weekGoals,
        ...monthGoals,
        ...yearGoals,
      ];
    },
  },
  optimizedDailyGoals: {
    type: GraphQLList(GoalType),
    args: {
      date: { type: GraphQLNonNull(GraphQLString) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);

      // Only fetch goals for relevant periods instead of all goals
      const relevantDates = [
        args.date,
        periodGoalDates('week', args.date),
        periodGoalDates('month', args.date),
        periodGoalDates('year', args.date),
      ];

      const goals = await GoalModel.find({
        email,
        period: { $in: ['day', 'week', 'month', 'year'] },
        date: { $in: relevantDates },
      }).exec();

      const cleanGoals = goals.filter((goal) => goal.goalItems && goal.goalItems.length);

      // Run all independent queries in parallel
      const [dayGoals, weekGoals, monthGoals, yearGoals] = await Promise.all([
        GoalModel.find({ period: 'day', date: args.date, email }).exec(),
        autoCheckTaskPeriod({
          currentPeriod: 'week', stepDownPeriod: 'day', cleanGoals, completionThreshold: threshold.weekDays, date: args.date, email,
        }),
        autoCheckTaskPeriod({
          currentPeriod: 'month', stepDownPeriod: 'week', cleanGoals, completionThreshold: threshold.monthWeeks, date: args.date, email,
        }),
        autoCheckTaskPeriod({
          currentPeriod: 'year', stepDownPeriod: 'month', cleanGoals, completionThreshold: threshold.yearMonths, date: args.date, email,
        }),
      ]);

      return [
        ...dayGoals,
        ...weekGoals,
        ...monthGoals,
        ...yearGoals,
      ];
    },
  },
  monthTaskGoals: {
    type: GraphQLList(GoalType),
    args: {
      date: { type: GraphQLNonNull(GraphQLString) },
      taskRef: { type: GraphQLNonNull(GraphQLString) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);
      const month = moment(args.date, 'DD-MM-YYYY').month();
      const year = moment(args.date, 'DD-MM-YYYY').year();
      const { threeFridays } = getDaysArray(year, month);
      const goals = await GoalModel
        .find(
          { email, 'goalItems.taskRef': args.taskRef },
        )
        .exec();
      const getMappedGoals = (gls) => gls && gls.map((goal) => {
        if (goal.goalItems && goal.goalItems.length) {
          goal.goalItems = goal.goalItems.filter((goalItem) => goalItem.taskRef === args.taskRef);
          return goal;
        }
        return null;
      });
      const mappedGoals = getMappedGoals(goals);
      const cleanGoals = mappedGoals.filter((goal) => goal.goalItems && goal.goalItems.length);

      const dayGoals = cleanGoals.filter((gl) => gl.period === 'day' && month === moment(gl.date, 'DD-MM-YYYY').month());

      const weekGoals01 = getMappedGoals(await autoCheckTaskPeriod({
        currentPeriod: 'week', stepDownPeriod: 'day', cleanGoals, completionThreshold: threshold.weekDays, date: threeFridays[0], email,
      }));
      const weekGoals02 = getMappedGoals(await autoCheckTaskPeriod({
        currentPeriod: 'week', stepDownPeriod: 'day', cleanGoals, completionThreshold: threshold.weekDays, date: threeFridays[1], email,
      }));
      const weekGoals03 = getMappedGoals(await autoCheckTaskPeriod({
        currentPeriod: 'week', stepDownPeriod: 'day', cleanGoals, completionThreshold: threshold.weekDays, date: threeFridays[2], email,
      }));

      const monthGoals = getMappedGoals(await autoCheckTaskPeriod({
        currentPeriod: 'month', stepDownPeriod: 'week', cleanGoals, completionThreshold: threshold.monthWeeks, date: args.date, email,
      }));

      // console.log('result', result);
      // console.log('week goals', cleanGoals.filter((gl) => gl.period === 'week'));
      // console.log('threeFridays', threeFridays);

      return [
        // ...cleanGoals,
        ...dayGoals,
        ...weekGoals01,
        ...weekGoals02,
        ...weekGoals03,
        ...monthGoals,
      ];
    },
  },
  agendaGoals: {
    type: GraphQLList(GoalType),
    args: {
      date: { type: GraphQLNonNull(GraphQLString) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);
      const goals = await GoalModel.find({ email }).exec();

      const cleanGoals = goals.filter((goal) => goal.goalItems && goal.goalItems.length);

      const dayGoals = await GoalModel.find({ period: 'day', date: args.date, email }).exec();

      const weekGoals = await autoCheckTaskPeriod({
        currentPeriod: 'week', stepDownPeriod: 'day', cleanGoals, completionThreshold: threshold.weekDays, date: args.date, email,
      });

      const monthGoals = await autoCheckTaskPeriod({
        currentPeriod: 'month', stepDownPeriod: 'week', cleanGoals, completionThreshold: threshold.monthWeeks, date: args.date, email,
      });

      const yearGoals = await autoCheckTaskPeriod({
        currentPeriod: 'year', stepDownPeriod: 'month', cleanGoals, completionThreshold: threshold.yearMonths, date: args.date, email,
      });

      const lifetimeGoals = await GoalModel.find({ period: 'lifetime', email }).exec();

      return [
        ...dayGoals,
        ...weekGoals,
        ...monthGoals,
        ...yearGoals,
        ...lifetimeGoals,
      ];
    },
  },
  goalMilestones: {
    type: GoalMilestoneType,
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);

      const goals = await GoalModel.find({ email }).exec();
      const jsonGoals = JSON.stringify(goals, null, 2);

      return getGoalMilestone(JSON.parse(jsonGoals));
    },
  },
  goalsByGroupEmail: {
    type: GraphQLList(GoalType),
    args: {
      email: { type: GraphQLNonNull(GraphQLString) },
      groupId: { type: GraphQLNonNull(GraphQLString) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);

      await validateGroupUser(UserModel, email, args.groupId);
      await validateGroupUser(UserModel, args.email, args.groupId);

      return GoalModel
        .find({ email: args.email })
        .sort({ date: -1 })
        .limit(7)
        .exec();
    },
  },
  priorityGoals: {
    type: PriorityGoalsType,
    args: {
      date: { type: GraphQLNonNull(GraphQLString) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);

      const goal = await GoalModel.findOne({
        date: args.date,
        period: 'day',
        email,
      }).exec();

      const result = {
        goalId: null,
        date: args.date,
        period: 'day',
        do: [],
        plan: [],
        delegate: [],
        automate: [],
      };

      if (!goal || !goal.goalItems) return result;

      // eslint-disable-next-line no-underscore-dangle
      result.goalId = goal._id;

      goal.goalItems.forEach((item) => {
        const itemObj = item.toObject ? item.toObject() : item;
        // eslint-disable-next-line no-underscore-dangle
        const enriched = {
          ...itemObj, id: itemObj._id || itemObj.id, date: args.date, period: 'day',
        };

        if (itemObj.tags && itemObj.tags.includes('priority:do')) {
          result.do.push(enriched);
        } else if (itemObj.tags && itemObj.tags.includes('priority:plan')) {
          result.plan.push(enriched);
        } else if (itemObj.tags && itemObj.tags.includes('priority:delegate')) {
          result.delegate.push(enriched);
        } else if (itemObj.tags && itemObj.tags.includes('priority:automate')) {
          result.automate.push(enriched);
        }
      });

      return result;
    },
  },
  goalsByTag: {
    type: new GraphQLList(GoalType),
    args: {
      tag: { type: GraphQLNonNull(GraphQLString) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);

      const goals = await GoalModel.find({
        email,
        'goalItems.tags': args.tag,
      }).exec();

      // Filter the goals to only include goalItems that match the tag
      const filteredGoals = goals.map((goal) => ({
        ...goal.toObject(),
        goalItems: goal.goalItems.filter((item) => item.tags && item.tags.includes(args.tag)),
      })).filter((goal) => goal.goalItems.length > 0); // Only return goals that have matching items

      return filteredGoals;
    },
  },
  goalsByGoalRef: {
    type: new GraphQLList(GoalType),
    args: {
      goalRef: { type: GraphQLNonNull(GraphQLString) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);

      const goals = await GoalModel.find({
        email,
        'goalItems.goalRef': args.goalRef,
      }).exec();

      // Return the COMPLETE goalItems list for each matching Goal — do not
      // filter it here.
      //
      // These Goal ids are the same ids `optimizedDailyGoals` and `agendaGoals`
      // return, so Apollo normalizes them into the SAME cache entity. Returning
      // a filtered `goalItems` array replaced the normalized list and silently
      // dropped every sibling item from the dashboard: a day Goal with 14 items
      // collapsed to the 2 that matched the goalRef, and the current-task card
      // rendered "No goal or activity logged." until the next refetch healed it
      // (the reported flicker) — or until the app was closed inside that window,
      // at which point cache-persist wrote the truncated list to IndexedDB and
      // it survived restarts ("they dont show until refresh").
      //
      // See containers/ARCHITECTURE.md §3 principle #2: never return a partial
      // list field for a normalized entity. Consumers
      // (RelatedTasksTimelineContainer, QuickGoalCreationContainer,
      // AiSearchModalContainer) filter by goalRef client-side.
      //
      // `toObject()` drops the mongoose `id` virtual, so map `_id` back onto
      // `id` — without it every Goal resolves id:null and Apollo normalizes all
      // of them into a single cached entity.
      //
      // The NESTED goalItems need the same treatment, and for a sharper reason:
      // `toObject()` nulls the virtual all the way down, and the related-goals
      // timeline dedupes items by id. With every id null the first item claimed
      // the slot and every later one was discarded as its duplicate, so a week
      // of logged entries rendered as "Related Goals (1)".
      return goals
        .map((goal) => ({
          ...goal.toObject(),
          // eslint-disable-next-line no-underscore-dangle
          id: goal._id,
          // Array.from first: mapping a mongoose DocumentArray yields another
          // DocumentArray, which re-casts each plain object through the schema.
          goalItems: Array.from(goal.goalItems || []).map((item) => ({
            ...(item.toObject ? item.toObject() : item),
            // eslint-disable-next-line no-underscore-dangle
            id: item._id || item.id,
          })),
        }))
        .filter((goal) => goal.goalItems.length > 0);
    },
  },
  // The milestones that deleting `id` would take with it, so the confirmation
  // dialog can name them before anything is destroyed. Transitive: deleting a
  // month goal also removes the week goals under it and their days.
  goalItemMilestones: {
    type: new GraphQLList(GoalItemType),
    args: {
      id: { type: GraphQLNonNull(GraphQLID) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);

      const descendants = await collectGoalItemDescendants(args.id, email);

      // Own id only — these are the real GoalItem entities, so the dialog reads
      // the same records the delete will remove.
      return descendants.map(({ goalItem }) => ({
        ...goalItem.toObject(),
        id: goalItem.id,
      }));
    },
  },
  goal: {
    type: GoalType,
    args: {
      id: { type: GraphQLNonNull(GraphQLString) },
    },
    resolve: (root, args, context) => {
      const email = getEmailfromSession(context);

      return GoalModel.findOne({ id: args.id, email }).exec();
    },
  },
  goalItem: {
    type: GoalItemType,
    args: {
      id: { type: GraphQLNonNull(GraphQLID) },
      date: { type: GraphQLNonNull(GraphQLString) },
      period: { type: GraphQLNonNull(GraphQLString) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);

      const goal = await GoalModel.findOne(
        {
          date: args.date,
          period: args.period,
          email,
          'goalItems._id': args.id,
        },
        { 'goalItems.$': 1 },
      ).exec();

      return goal.goalItems[0];
    },
  },
  goalItemById: {
    type: GoalItemType,
    args: {
      id: { type: GraphQLNonNull(GraphQLID) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);

      const goal = await GoalModel.findOne(
        {
          email,
          'goalItems._id': args.id,
        },
        { 'goalItems.$': 1 },
      ).exec();

      if (!goal || !goal.goalItems || goal.goalItems.length === 0) {
        throw new Error('Goal item not found');
      }

      return goal.goalItems[0];
    },
  },
  goalDatePeriod: {
    type: GoalType,
    args: {
      date: { type: GraphQLNonNull(GraphQLString) },
      period: { type: GraphQLNonNull(GraphQLString) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);

      return GoalModel.findOne({ date: args.date, period: args.period || 'day', email }).exec();
    },
  },
  currentYearGoals: {
    type: new GraphQLList(GoalType),
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);
      const currentYear = moment().year();

      const goals = await GoalModel.find({
        email,
        period: 'year',
        date: {
          $regex: new RegExp(`-${currentYear}$`),
        },
      }).exec();

      return goals.filter((goal) => goal.goalItems && goal.goalItems.length);
    },
  },
  currentYearGoal: {
    type: GoalItemType,
    args: {
      id: { type: GraphQLNonNull(GraphQLID) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);

      // Find the Goal document that contains this goalItem
      const goal = await GoalModel.findOne({
        email,
        'goalItems._id': args.id,
      }).exec();

      if (!goal) return null;

      // Find and return the specific goalItem
      const goalItem = goal.goalItems.find((item) => item._id.toString() === args.id.toString());

      if (!goalItem) return null;

      // Return goalItem with period and date from parent Goal
      return {
        ...goalItem.toObject(),
        id: goalItem._id,
        period: goal.period,
        date: goal.date,
        email: goal.email,
      };
    },
  },
  searchGoals: {
    type: new GraphQLList(GoalType),
    args: {
      query: { type: GraphQLNonNull(GraphQLString) },
      limit: { type: GraphQLString },
      taskRef: { type: GraphQLString },
      tags: { type: GraphQLString },
      // 'day' | 'week' | 'month' | 'year'. Filtered before the limit, so a
      // period's matches are not crowded out by another period's.
      period: { type: GraphQLString },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);
      const searchQuery = args.query.toLowerCase().trim();
      const asked = parseInt(args.limit, 10);
      const limit = Number.isFinite(asked) && asked > 0 ? Math.min(asked, SEARCH_LIMIT_MAX) : 50;

      if (!searchQuery || searchQuery.length < 2) {
        return [];
      }

      const filter = { email };
      if (SEARCH_PERIODS.includes(args.period)) filter.period = args.period;

      // Fetch the user's goals — post-find middleware auto-decrypts
      // body/contribution. Newest first, so when the limit cuts the list it
      // keeps what was written lately rather than the oldest goals.
      const goals = await GoalModel.find(filter).sort({ _id: -1 }).exec();

      // Track seen goalItem IDs to deduplicate
      const seenIds = new Set();

      // Filter in-memory after decryption
      const matchedGoals = goals
        .map((goal) => {
          const matchingItems = goal.goalItems.filter((item) => {
            // Deduplicate by goalItem._id
            const itemId = item._id.toString();
            if (seenIds.has(itemId)) return false;

            const bodyMatch = item.body && item.body.toLowerCase().includes(searchQuery);
            const contributionMatch = item.contribution
              && item.contribution.toLowerCase().includes(searchQuery);
            if (!bodyMatch && !contributionMatch) return false;

            // Filter by taskRef if provided
            if (args.taskRef && item.taskRef !== args.taskRef) return false;

            // Filter by tags if provided
            if (args.tags && !(item.tags && item.tags.includes(args.tags))) return false;

            seenIds.add(itemId);
            return true;
          });

          if (matchingItems.length === 0) return null;

          return {
            ...goal.toObject(),
            id: goal._id,
            goalItems: matchingItems,
          };
        })
        .filter(Boolean);

      // Flatten to count total items and apply limit
      let totalItems = 0;
      const limitedGoals = [];
      for (let i = 0; i < matchedGoals.length && totalItems < limit; i++) {
        const goal = matchedGoals[i];
        const remainingSlots = limit - totalItems;
        const items = goal.goalItems.slice(0, remainingSlots);
        limitedGoals.push({ ...goal, goalItems: items });
        totalItems += items.length;
      }

      return limitedGoals;
    },
  },
};

const mutation = {
  addBulkGoalItems: {
    type: GraphQLList(GoalItemType),
    args: {
      goals: { type: GraphQLNonNull(GraphQLList(GoalItemInput)) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);
      const { goals } = args;

      try {
        // Set user tags for all goals
        const allTags = goals.reduce((acc, goal) => [...acc, ...(goal.tags || [])], []);
        await setUserTag(email, allTags);

        // Process each goal item
        const goalPromises = goals.map(async (goalInput) => {
          const {
            date,
            period,
            body,
            deadline,
            contribution,
            reward,
            isComplete,
            isMilestone,
            taskRef,
            goalRef,
            tags = [],
            status,
            originalDate,
          } = goalInput;

          // Determine initial status if not provided
          let finalStatus = status || 'todo';
          if (period === 'day') {
            if (originalDate && originalDate !== date) {
              finalStatus = 'rescheduled';
            } else if (!status) {
              finalStatus = 'todo';
            }
          }

          const link = await resolveDayGoalLink(email, {
            period, date, taskRef, goalRef, isMilestone,
          });

          const goalItemToAdd = {
            body,
            deadline,
            contribution,
            reward,
            isComplete,
            isMilestone: link.isMilestone,
            taskRef,
            goalRef: link.goalRef,
            tags: ensurePriorityTag(tags, { period, date, body }),
            status: finalStatus,
            createdAt: new Date(),
            originalDate,
          };

          // Add completedAt if the task is being created as complete
          if (isComplete) {
            goalItemToAdd.completedAt = new Date();
            goalItemToAdd.status = 'done';
          }

          const goalToAdd = {
            date,
            email,
            period,
            goalItems: [goalItemToAdd],
          };

          const goalEntry = await GoalModel.findOne({ date, period: period || 'day', email }).exec();

          if (goalEntry && goalEntry.date) {
            await GoalModel.findOneAndUpdate(
              { email, date, period },
              { $set: { goalItems: [...goalEntry.goalItems, goalToAdd.goalItems[0]] } },
              { new: true },
            ).exec();
          } else {
            const goal = new GoalModel(goalToAdd);
            await goal.save();
          }

          const updatedGoal = await GoalModel.findOne({
            date,
            period,
            email,
          }).exec();

          const added = updatedGoal.goalItems[updatedGoal.goalItems.length - 1];
          if (period === 'week') await linkDayGoalsToWeekGoal(email, updatedGoal, added);

          return added;
        });

        const createdGoals = await Promise.all(goalPromises);
        return createdGoals;
      } catch (error) {
        console.error('Bulk goal creation error:', error);
        throw new Error('Failed to create bulk goals');
      }
    },
  },
  addGoalItem: {
    type: GoalItemType,
    args: {
      date: { type: GraphQLNonNull(GraphQLString) },
      period: { type: GraphQLNonNull(GraphQLString) },
      body: { type: GraphQLString },
      deadline: { type: GraphQLString },
      contribution: { type: GraphQLString },
      reward: { type: GraphQLString },
      isComplete: { type: GraphQLBoolean },
      isMilestone: { type: GraphQLBoolean },
      taskRef: { type: GraphQLString },
      goalRef: { type: GraphQLString },
      tags: { type: GraphQLList(GraphQLString) },
      originalDate: { type: GraphQLString },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);

      const {
        date,
        period,
        body,
        deadline,
        contribution,
        reward,
        isComplete,
        isMilestone,
        taskRef,
        goalRef,
        tags = [],
        originalDate,
      } = args;

      // Validation: if goalRef is passed, isMilestone must be true
      if (goalRef && !isMilestone) {
        throw new Error('When goalRef is provided, isMilestone must be true');
      }

      await setUserTag(email, tags);

      const link = await resolveDayGoalLink(email, {
        period, date, taskRef, goalRef, isMilestone,
      });

      // Determine initial status based on task context
      let status = 'todo'; // default status

      if (period === 'day') {
        // For day tasks, calculate status based on context
        if (originalDate && originalDate !== date) {
          status = 'rescheduled';
        } else {
          // For now, we'll set a basic status. The frontend will handle more complex logic
          // with current task context. We can enhance this later with task timing logic.
          status = 'todo';
        }
      }

      const goalItemToAdd = {
        body,
        deadline,
        contribution,
        reward,
        isComplete,
        isMilestone: link.isMilestone,
        taskRef,
        goalRef: link.goalRef,
        // Fallback for non-UI callers: stamp a priority:* tag if none supplied.
        tags: ensurePriorityTag(tags, { period, date, body }),
        status,
        createdAt: new Date(),
        originalDate,
      };

      // Add completedAt if the task is being created as complete
      if (isComplete) {
        goalItemToAdd.completedAt = new Date();
        goalItemToAdd.status = 'done';
      }

      const goalToAdd = {
        date,
        email,
        period,
        goalItems: [goalItemToAdd],
      };

      const goalEntry = await GoalModel.findOne({ date: args.date, period: args.period || 'day', email }).exec();

      if (goalEntry && goalEntry.date) {
        await GoalModel.findOneAndUpdate(
          { email, date: args.date, period: args.period },
          { $set: { goalItems: [...goalEntry.goalItems, goalToAdd.goalItems[0]] } },
          { new: true },
        ).exec();
      } else {
        const goal = new GoalModel(goalToAdd);
        await goal.save();
      }

      const goal = await GoalModel.findOne(
        {
          date: args.date,
          period: args.period,
          email,
        },
      ).exec();

      const added = goal.goalItems[goal.goalItems.length - 1];
      if (period === 'week') await linkDayGoalsToWeekGoal(email, goal, added);

      return added;
    },
  },
  bulkAddGoalItems: {
    type: new GraphQLList(GoalItemType),
    args: {
      goalItems: {
        type: new GraphQLNonNull(new GraphQLList(GoalItemInput)),
      },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);
      const { goalItems } = args;

      const addOne = async (goalItemData) => {
        const {
          date,
          period,
          body,
          deadline,
          contribution,
          reward,
          isComplete,
          isMilestone,
          taskRef,
          goalRef,
          tags = [],
        } = goalItemData;

        // Validation: if goalRef is passed, isMilestone must be true
        if (goalRef && !isMilestone) {
          throw new Error(`When goalRef is provided, isMilestone must be true for item: ${body || 'Unknown'}`);
        }

        await setUserTag(email, tags);

        const link = await resolveDayGoalLink(email, {
          period, date, taskRef, goalRef, isMilestone,
        });

        const goalToAdd = {
          date,
          email,
          period,
          goalItems: [
            {
              body,
              deadline,
              contribution,
              reward,
              isComplete,
              isMilestone: link.isMilestone,
              taskRef,
              goalRef: link.goalRef,
              tags: ensurePriorityTag(tags, { period, date, body }),
            },
          ],
        };

        const goalEntry = await GoalModel.findOne({
          date,
          period: period || 'day',
          email,
        }).exec();

        if (goalEntry && goalEntry.date) {
          await GoalModel.findOneAndUpdate(
            { email, date, period },
            { $set: { goalItems: [...goalEntry.goalItems, goalToAdd.goalItems[0]] } },
            { new: true },
          ).exec();
        } else {
          const goal = new GoalModel(goalToAdd);
          await goal.save();
        }

        const updatedGoal = await GoalModel.findOne({
          date,
          period,
          email,
        }).exec();

        const addedGoalItem = updatedGoal
          && updatedGoal.goalItems[updatedGoal.goalItems.length - 1];

        // Never report a save that didn't happen — the caller closes its
        // modal on success, so a swallowed item disappears without a trace.
        if (!addedGoalItem) {
          throw new Error(`Failed to save goal item "${body || 'Unknown'}" for ${period} ${date}`);
        }

        if (period === 'week') await linkDayGoalsToWeekGoal(email, updatedGoal, addedGoalItem);

        return addedGoalItem;
      };

      // Items sharing a date + period live in the same Goal document, and
      // adding one is a read-append-write. Run those in parallel and every
      // item but the last is lost (or forked into a duplicate Goal document
      // that no read path returns). Group by document, write each group in
      // order, keep separate documents parallel.
      const buckets = new Map();
      goalItems.forEach((goalItemData, index) => {
        const key = `${goalItemData.date}|${goalItemData.period || 'day'}`;
        if (!buckets.has(key)) {
          buckets.set(key, []);
        }
        buckets.get(key).push({ goalItemData, index });
      });

      const addedGoalItems = [];
      const writeBuckets = (bucketList) => Promise.all(
        bucketList.map((bucket) => bucket.reduce(
          (previous, { goalItemData, index }) => previous.then(async () => {
            addedGoalItems[index] = await addOne(goalItemData);
          }),
          Promise.resolve(),
        )),
      );

      // Day goals link to their routine's week goal on create, so a plan that
      // carries both writes its week (and longer) goals first — written in
      // parallel, a day item could read the week doc before its goal landed.
      const isDayBucket = (bucket) => (bucket[0].goalItemData.period || 'day') === 'day';
      const allBuckets = Array.from(buckets.values());
      await writeBuckets(allBuckets.filter((bucket) => !isDayBucket(bucket)));
      await writeBuckets(allBuckets.filter(isDayBucket));

      return addedGoalItems;
    },
  },
  updateGoalItem: {
    type: GoalItemType,
    args: {
      id: { type: GraphQLNonNull(GraphQLID) },
      date: { type: GraphQLNonNull(GraphQLString) },
      period: { type: GraphQLNonNull(GraphQLString) },
      body: { type: GraphQLString },
      deadline: { type: GraphQLString },
      contribution: { type: GraphQLString },
      reward: { type: GraphQLString },
      isMilestone: { type: GraphQLBoolean },
      taskRef: { type: GraphQLString },
      goalRef: { type: GraphQLString },
      tags: { type: GraphQLList(GraphQLString) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);

      const {
        id,
        date,
        period,
        body,
        deadline,
        contribution,
        reward,
        isMilestone,
        taskRef,
        goalRef,
        tags = [],
      } = args;

      await setUserTag(email, tags);

      // A goal item lives inside the Goal document for ITS date and period, so
      // the (date, period) the caller is saving to is not necessarily where the
      // item is now: an edit that reschedules it has to move the subdocument
      // between documents. Find it by id first, then decide.
      const sourceGoal = await GoalModel.findOne({
        email,
        'goalItems._id': id,
      }).exec();

      if (!sourceGoal) {
        throw new Error('Goal item not found');
      }

      // Switching the dialog's period tab rewrites the date on its own: to ''
      // for a dated period, to the '01-01-1970' lifetime stand-in for "no
      // date" (see the lifetime bucket in goalsOptimized). Filing the item
      // under either one hides it from every read path that asks for a day,
      // so an undated target is refused rather than moved to.
      if (!date || (date === '01-01-1970' && sourceGoal.period !== 'lifetime')) {
        throw new Error('This task needs a date. Pick one before saving.');
      }

      // A milestone hangs off a goal of the period above it — a day item's
      // goalRef names a week goal (utils/getGoalMilestone) — so carrying the
      // link into another period unroots it: the parent loses the milestone
      // and the item resurfaces at the top of its new period. Refuse, so the
      // switch cannot drop the link without the user clearing it first.
      const sourceItem = sourceGoal.goalItems.find((aGoalItem) => aGoalItem.id === id);

      if (sourceGoal.period !== period && (goalRef || sourceItem.goalRef)) {
        throw new Error('This task is a milestone of a goal. Clear its goal task before changing the period.');
      }

      if (sourceGoal.date !== date || sourceGoal.period !== period) {
        return moveGoalItem({
          email,
          id,
          sourceGoal,
          date,
          period,
          updates: {
            body, deadline, contribution, reward, isMilestone, taskRef, goalRef, tags,
          },
        });
      }

      await GoalModel.findOneAndUpdate(
        {
          date,
          period,
          email,
          'goalItems._id': id,
        },
        {
          $set: {
            'goalItems.$.body': body,
            'goalItems.$.deadline': deadline,
            'goalItems.$.contribution': contribution,
            'goalItems.$.reward': reward,
            'goalItems.$.isMilestone': isMilestone,
            'goalItems.$.taskRef': taskRef,
            'goalItems.$.goalRef': goalRef,
            'goalItems.$.tags': tags,
          },
        },
        { new: true },
      ).exec();

      const goal = await GoalModel.findOne(
        {
          date: args.date,
          period: args.period,
          email,
        },
      ).exec();
      const item = goal.goalItems.find((aGoalItem) => aGoalItem.id === id);

      // Every edit sends both fields back, so only a new value is news.
      if (contribution !== undefined && contribution !== sourceItem.contribution) {
        await signalAgentDelivery(context, {
          email, goal, item, field: 'contribution',
        });
      }
      if (reward !== undefined && reward !== sourceItem.reward) {
        await signalAgentDelivery(context, {
          email, goal, item, field: 'reward',
        });
      }

      return item;
    },
  },
  updateGoalItemContribution: {
    type: GoalItemType,
    args: {
      id: { type: GraphQLNonNull(GraphQLID) },
      contribution: { type: GraphQLString },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);
      const { id, contribution } = args;

      await GoalModel.findOneAndUpdate(
        {
          email,
          'goalItems._id': id,
        },
        {
          $set: {
            'goalItems.$.contribution': contribution,
          },
        },
        { new: true },
      ).exec();

      const goal = await GoalModel.findOne({
        email,
        'goalItems._id': id,
      }).exec();

      const item = goal.goalItems.find((aGoalItem) => aGoalItem.id === id);

      await signalAgentDelivery(context, {
        email, goal, item, field: 'contribution',
      });

      return item;
    },
  },
  updateGoalItemReward: {
    type: GoalItemType,
    args: {
      id: { type: GraphQLNonNull(GraphQLID) },
      reward: { type: GraphQLString },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);
      const { id, reward } = args;

      await GoalModel.findOneAndUpdate(
        {
          email,
          'goalItems._id': id,
        },
        {
          $set: {
            'goalItems.$.reward': reward,
          },
        },
        { new: true },
      ).exec();

      const goal = await GoalModel.findOne({
        email,
        'goalItems._id': id,
      }).exec();

      const item = goal.goalItems.find((aGoalItem) => aGoalItem.id === id);

      await signalAgentDelivery(context, {
        email, goal, item, field: 'reward',
      });

      return item;
    },
  },
  deleteGoal: {
    type: GoalType,
    args: {
      id: { type: GraphQLNonNull(GraphQLID) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);

      return GoalModel.findOneAndRemove({ _id: args.id, email }).exec();
    },
  },
  deleteGoalItem: {
    type: GoalItemType,
    args: {
      id: { type: GraphQLNonNull(GraphQLID) },
      date: { type: GraphQLNonNull(GraphQLString) },
      period: { type: GraphQLNonNull(GraphQLString) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);

      const goal = await GoalModel.findOne({
        date: args.date,
        period: args.period,
        email,
      }).exec();
      const deletedItem = goal && goal.goalItems
        ? goal.goalItems.find((aGoalItem) => aGoalItem.id === args.id)
        : null;

      // Read the children BEFORE the parent goes, while the links still resolve.
      const descendants = await collectGoalItemDescendants(args.id, email);

      await GoalModel.findOneAndUpdate(
        {
          date: args.date,
          period: args.period,
          email,
        },
        { $pull: { goalItems: { _id: args.id } } },
      ).exec();

      // Cascade. A milestone is only reachable through its parent's id, so
      // pulling the parent alone left the children alive but unreachable from
      // the goal tree, still counted by the day totals and the calendar, and
      // removable only one day at a time from Home. The confirmation dialog
      // tells the user these go too — this is what makes that true.
      await Promise.all(descendants.map(({ goalItem, period, date }) => GoalModel.findOneAndUpdate(
        { date, period, email },
        { $pull: { goalItems: { _id: goalItem.id } } },
      ).exec()));

      // Completing a day item credits K on its routine task; the bare $pull
      // left that credit behind, so the card kept counting a goal item that no
      // longer exists (a routine reading 1/2 with an empty goal list). Refund
      // it exactly the way un-checking the item does — for the item itself and
      // for every day milestone the cascade just took with it.
      if (args.period === 'day') {
        await refundGoalItemStimulus(deletedItem, args.date, email);
      }

      await Promise.all(descendants
        .filter(({ period }) => period === 'day')
        .map(({ goalItem, date }) => refundGoalItemStimulus(goalItem, date, email)));

      return args;
    },
  },
  completeGoalItem: {
    type: GoalItemType,
    args: {
      id: { type: GraphQLNonNull(GraphQLID) },
      taskRef: { type: GraphQLNonNull(GraphQLString) },
      date: { type: GraphQLNonNull(GraphQLString) },
      period: { type: GraphQLNonNull(GraphQLString) },
      isComplete: { type: GraphQLNonNull(GraphQLBoolean) },
      isMilestone: { type: GraphQLNonNull(GraphQLBoolean) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);

      // Only update routine stimuli if taskRef is provided
      let routine = null;
      if (args.period === 'day' && args.taskRef) {
        routine = await findTodayandSort(args, email);
        // eslint-disable-next-line no-underscore-dangle
        const task = routine?.tasklist?.find((t) => t._id.toString() === args.taskRef.toString());
        if (task) {
          // Redeemed tasks earn K/G like normal ticks — redeeming restores the
          // task to a full tick, and its earnings settle overnight.
          if (args.isComplete && args.period === 'day') {
            task.stimuli = updateStimulusEarnedPoint('K', task);
            if (args.isMilestone) {
              task.stimuli = updateStimulusEarnedPoint('G', task, args.period);
            }
          } else {
            task.stimuli = removeStimulusEarnedPoint('K', task);
          }

          await RoutineModel.findOneAndUpdate(
            { date: args.date, email, 'tasklist._id': args.taskRef },
            { $set: { 'tasklist.$.stimuli': task.stimuli } },
            { new: true },
          ).exec();
        }
      }

      // Prepare the update object
      const updateFields = {
        'goalItems.$.isComplete': args.isComplete,
      };

      let resolvedStatus = args.isComplete ? 'done' : 'todo';
      const resolvedCompletedAt = args.isComplete ? new Date() : null;

      // Add status and timestamp updates for day period tasks
      if (args.period === 'day') {
        if (args.isComplete) {
          updateFields['goalItems.$.completedAt'] = resolvedCompletedAt;

          // Determine correct status using task timing context.
          // The rule lives in utils/goalItemStatus so it can be unit-tested: it
          // closes the window at the next DISTINCT start time (tasks sharing a
          // time used to get a zero-width window and always graded 'missed')
          // and grades in the USER's timezone rather than the server's.
          if (routine && routine.tasklist && args.taskRef) {
            const user = await UserModel.findOne({ email }).exec();
            resolvedStatus = deriveGoalItemStatus({
              tasklist: routine.tasklist,
              taskRef: args.taskRef,
              completedAt: resolvedCompletedAt,
              timezone: user && user.timezone,
              routineDate: args.date,
            });
          }
          updateFields['goalItems.$.status'] = resolvedStatus;
        } else {
          updateFields['goalItems.$.completedAt'] = null;
          updateFields['goalItems.$.status'] = 'todo'; // Reset to default when unchecked
        }
      }

      await GoalModel.findOneAndUpdate(
        {
          date: args.date,
          period: args.period,
          email,
          'goalItems._id': args.id,
        },
        { $set: updateFields },
        { new: true },
      ).exec();

      if (args.isComplete && moment(args.date, 'DD-MM-YYYY').weekday() >= (threshold.weekDays - 1)) {
        const goals = await GoalModel.find({ email }).exec();

        const cleanGoals = goals.filter((goal) => goal.goalItems && goal.goalItems.length);
        const gRoutineTasks = new Map();
        gRoutineTasks.set(`day_week_${args.date}_${args.taskRef}`, {
          id: args.id,
          updatePeriod: 'week',
          period: args.period,
          date: args.date,
          taskRef: args.taskRef,
        });
        // console.log('Work on my week', email);

        await autoCheckTaskPeriod({
          currentPeriod: 'week',
          stepDownPeriod: 'day',
          cleanGoals,
          completionThreshold: threshold.weekDays,
          date: args.date,
          email,
          gRoutineTasks,
        });

        if (weekOfMonth(args.date) >= (threshold.monthWeeks - 1)) {
          // console.log('Work on my month', email);
          await autoCheckTaskPeriod({
            currentPeriod: 'month',
            stepDownPeriod: 'week',
            cleanGoals,
            completionThreshold: threshold.monthWeeks,
            date: args.date,
            email,
            gRoutineTasks,
          });
          if (moment(args.date, 'DD-MM-YYYY').month() >= (threshold.yearMonths - 1)) {
            // console.log('Work on my year', email);
            await autoCheckTaskPeriod({
              currentPeriod: 'year',
              stepDownPeriod: 'month',
              cleanGoals,
              completionThreshold: threshold.yearMonths,
              date: args.date,
              email,
              gRoutineTasks,
            });
          }
        }

        enlistGDays(gRoutineTasks, cleanGoals);

        if (args.period === 'day') {
          Array.from(gRoutineTasks.values()).forEach(async (gTask) => {
            // Fire-and-forget: an uncaught rejection here takes down the whole
            // server process, so skip what can't be updated and log the rest.
            try {
              const currentDate = await RoutineModel.findOne({ date: gTask.date, email }).exec();
              const task = currentDate
                && currentDate.tasklist.find((t) => t._id.toString() === gTask.taskRef.toString());
              // The goal can point at a routine task that isn't on that day's routine.
              if (!task || !Array.isArray(task.stimuli) || !task.stimuli.some((st) => st.name === 'G')) {
                return;
              }
              task.stimuli = updateStimulusEarnedPoint('G', task, gTask.updatePeriod);
              await RoutineModel.findOneAndUpdate(
                { date: gTask.date, email, 'tasklist._id': gTask.taskRef },
                { $set: { 'tasklist.$.stimuli': task.stimuli } },
                { new: true },
              ).exec();
            } catch (err) {
              console.error('[completeGoalItem] G stimulus update failed', gTask.taskRef, err.message);
            }
          });
        }
      }
      return {
        ...args,
        status: resolvedStatus,
        completedAt: resolvedCompletedAt,
      };
    },
  },
  autosaveGoalContribution: {
    type: GoalItemType,
    args: {
      id: { type: GraphQLNonNull(GraphQLID) },
      date: { type: GraphQLNonNull(GraphQLString) },
      period: { type: GraphQLNonNull(GraphQLString) },
      contribution: { type: GraphQLString },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);

      const {
        id,
        date,
        period,
        contribution,
      } = args;

      // Update only the contribution field for performance
      await GoalModel.findOneAndUpdate(
        {
          date,
          period,
          email,
          'goalItems._id': id,
        },
        {
          $set: {
            'goalItems.$.contribution': contribution,
          },
        },
        { new: true },
      ).exec();

      const goal = await GoalModel.findOne(
        {
          date: args.date,
          period: args.period,
          email,
        },
      ).exec();

      const item = goal.goalItems.find((aGoalItem) => aGoalItem.id === id);

      await signalAgentDelivery(context, {
        email, goal, item, field: 'contribution',
      });

      return item;
    },
  },
  markGoalItemReady: {
    type: GoalItemType,
    args: {
      id: { type: GraphQLNonNull(GraphQLID) },
      date: { type: GraphQLNonNull(GraphQLString) },
      period: { type: GraphQLNonNull(GraphQLString) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);

      await GoalModel.findOneAndUpdate(
        {
          date: args.date,
          period: args.period,
          email,
          'goalItems._id': args.id,
        },
        { $set: { 'goalItems.$.status': 'ready' } },
        { new: true },
      ).exec();

      const goal = await GoalModel.findOne(
        { date: args.date, period: args.period, email },
      ).exec();

      return goal && goal.goalItems
        ? goal.goalItems.find((item) => item.id === args.id)
        : null;
    },
  },
  /**
   * Record that an item was not done, without destroying it.
   *
   * Completing or deleting were the only ways to clear an item off a day, so a
   * missed day was either a lie or a lost record. `missed` is already in the
   * GoalItemSchema status enum — autoCheckTaskPeriod, collectPeriodCriteria and
   * buildMilestoneDays all count off `isComplete`, which this deliberately does
   * not touch, so a marked item still reads as outstanding everywhere.
   */
  markGoalItemMissed: {
    type: GoalItemType,
    args: {
      id: { type: GraphQLNonNull(GraphQLID) },
      isMissed: { type: GraphQLNonNull(GraphQLBoolean) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);
      const { id, isMissed } = args;

      // Addressed by id alone, the way updateGoalItemReward is: the caller's
      // idea of the item's date can be stale after a move, and a miss that
      // silently matched no document would be a miss the user thinks they
      // recorded.
      const goal = await GoalModel.findOneAndUpdate(
        {
          email,
          'goalItems._id': id,
        },
        {
          $set: {
            // Unmarking returns the item to the schema default, the same state
            // completeGoalItem restores when a tick is undone.
            'goalItems.$.status': isMissed ? 'missed' : 'todo',
          },
        },
        { new: true },
      ).exec();

      if (!goal) {
        throw new Error('Goal item not found');
      }

      return goal.goalItems.find((aGoalItem) => aGoalItem.id === id);
    },
  },
  rescheduleGoalItem: {
    type: GoalItemType,
    args: {
      id: { type: GraphQLNonNull(GraphQLID) },
      oldDate: { type: GraphQLNonNull(GraphQLString) },
      newDate: { type: GraphQLNonNull(GraphQLString) },
      period: { type: GraphQLNonNull(GraphQLString) },
    },
    resolve: async (root, args, context) => {
      const email = getEmailfromSession(context);

      const {
        id,
        oldDate,
        newDate,
        period,
      } = args;

      // First, get the goal item from the old date
      const oldGoal = await GoalModel.findOne({
        date: oldDate,
        period,
        email,
        'goalItems._id': id,
      }).exec();

      if (!oldGoal) {
        throw new Error('Goal item not found');
      }

      const goalItem = oldGoal.goalItems.find((item) => item._id.toString() === id.toString());

      if (!goalItem) {
        throw new Error('Goal item not found in old goal');
      }

      // Set the original date if not already set (for tracking first reschedule)
      const originalDate = goalItem.originalDate || oldDate;

      // Create a new goal item for the new date with rescheduled status
      const rescheduledGoalItem = {
        ...goalItem.toObject(),
        status: 'rescheduled',
        originalDate,
      };

      // Remove _id so MongoDB can generate a new one
      delete rescheduledGoalItem._id;

      // Check if goal exists for new date
      const newGoal = await GoalModel.findOne({
        date: newDate,
        period,
        email,
      }).exec();

      if (newGoal) {
        // Add to existing goal
        await GoalModel.findOneAndUpdate(
          { date: newDate, period, email },
          { $push: { goalItems: rescheduledGoalItem } },
          { new: true },
        ).exec();
      } else {
        // Create new goal
        const newGoalDocument = new GoalModel({
          date: newDate,
          email,
          period,
          goalItems: [rescheduledGoalItem],
        });
        await newGoalDocument.save();
      }

      // Remove from old goal
      await GoalModel.findOneAndUpdate(
        { date: oldDate, period, email },
        { $pull: { goalItems: { _id: id } } },
        { new: true },
      ).exec();

      // Return the newly created goal item
      const updatedNewGoal = await GoalModel.findOne({
        date: newDate,
        period,
        email,
      }).exec();

      return updatedNewGoal.goalItems[updatedNewGoal.goalItems.length - 1];
    },
  },
};

module.exports = {
  query, mutation, autoCheckTaskPeriod, periodChildDates,
};
