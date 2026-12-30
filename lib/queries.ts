import { unstable_cache } from "next/cache"
import type { Prisma } from "@prisma/client"
import { db } from "./db"
import { isOpenTask } from "./task-status"

const FIVE_MIN = 300

// ─── Goals ────────────────────────────────────────────────────────────────────

export const getGoals = (userId: string) =>
  unstable_cache(
    () => db.goal.findMany({ where: { userId }, orderBy: { createdAt: "desc" } }),
    ["goals", userId],
    { tags: [`goals-${userId}`], revalidate: FIVE_MIN }
  )()

export const getActiveGoals = (userId: string) =>
  unstable_cache(
    () => db.goal.findMany({
      where: { userId, status: "ACTIVE" },
      select: { id: true, title: true },
    }),
    ["active-goals", userId],
    { tags: [`goals-${userId}`], revalidate: FIVE_MIN }
  )()

export const getGoalAnalyses = (userId: string) =>
  unstable_cache(
    () => db.aIAnalysis.findMany({
      where: { userId, goalId: { not: null }, type: { in: ["GOAL_DECOMPOSITION", "STUDY_PLAN"] } },
      select: { goalId: true },
      distinct: ["goalId"],
    }),
    ["goal-analyses", userId],
    { tags: [`goals-${userId}`], revalidate: FIVE_MIN }
  )()

// ─── Tasks ────────────────────────────────────────────────────────────────────

export const getTasks = (userId: string) =>
  unstable_cache(
    () => db.task.findMany({
      where: { userId },
      include: { goal: { select: { id: true, title: true } } },
      orderBy: [{ completed: "asc" }, { createdAt: "desc" }],
    }),
    ["tasks", userId],
    { tags: [`tasks-${userId}`], revalidate: FIVE_MIN }
  )()

/** Live tasks only: unfinished, and not a repeating task whose schedule is over. Uncached. */
export async function getOpenTasks(
  userId: string,
  todayStr: string,
  { tz, where, orderBy = { createdAt: "desc" } }: {
    tz?: string
    where?: Prisma.TaskWhereInput
    orderBy?: Prisma.TaskOrderByWithRelationInput | Prisma.TaskOrderByWithRelationInput[]
  } = {}
) {
  const tasks = await db.task.findMany({ where: { ...where, userId, completed: false }, orderBy })
  return tasks.filter((t) => isOpenTask(t, todayStr, tz))
}

export const getActiveTasks = (userId: string, todayStr: string, tz?: string) =>
  unstable_cache(
    async () => (await getOpenTasks(userId, todayStr, { tz }))
      .slice(0, 20)
      .map(({ id, title }) => ({ id, title })),
    ["active-tasks", userId, todayStr, tz ?? ""],
    { tags: [`tasks-${userId}`], revalidate: FIVE_MIN }
  )()

export const getAllTasksAnalytics = (userId: string) =>
  unstable_cache(
    () => db.task.findMany({
      where: { userId },
      select: { id: true, completed: true, goalId: true, updatedAt: true, dueDate: true, createdAt: true, completedSections: true, completionLog: true },
      orderBy: { createdAt: "desc" },
    }),
    ["tasks-analytics", userId],
    { tags: [`tasks-${userId}`], revalidate: FIVE_MIN }
  )()

// ─── Focus ────────────────────────────────────────────────────────────────────

export const getFocusLogs = (userId: string) =>
  unstable_cache(
    () => {
      const weekAgo = new Date()
      weekAgo.setDate(weekAgo.getDate() - 7)
      return db.focusLog.findMany({
        where: { userId, createdAt: { gte: weekAgo } },
        orderBy: { createdAt: "desc" },
      })
    },
    ["focus-logs", userId],
    { tags: [`focus-${userId}`], revalidate: FIVE_MIN }
  )()

export const getFocusLogsAnalytics = (userId: string) =>
  unstable_cache(
    () => {
      const thirtyDaysAgo = new Date()
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)
      return db.focusLog.findMany({
        where: { userId, createdAt: { gte: thirtyDaysAgo } },
        orderBy: { createdAt: "desc" },
      })
    },
    ["focus-logs-analytics", userId],
    { tags: [`focus-${userId}`], revalidate: FIVE_MIN }
  )()

export const getAllGoalsAnalytics = (userId: string) =>
  unstable_cache(
    () => db.goal.findMany({
      where: { userId },
      select: { id: true, title: true, description: true, progress: true, status: true, type: true },
      orderBy: { createdAt: "desc" },
    }),
    ["goals-analytics", userId],
    { tags: [`goals-${userId}`], revalidate: FIVE_MIN }
  )()
