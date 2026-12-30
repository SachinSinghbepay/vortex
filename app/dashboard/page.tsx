export const dynamic = "force-dynamic"

import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { db } from "@/lib/db"
import { DashboardClient } from "@/components/dashboard/dashboard-client"
import { getUserStreak } from "@/lib/streak"
import { getDailyQuote } from "@/lib/quotes"
import { getOpenTasks } from "@/lib/queries"
import { daysNeglected, isSkippedOn } from "@/lib/task-status"
import { cookies } from "next/headers"

type TaskRow = {
  id: string
  title: string
  priority: string
  completed: boolean
  recurrence: string
  startDate: Date | null
  dueDate: Date | null
  recurrenceEndDate: Date | null
  completedSections: string
  skippedDates: string
  customDates: string
  createdAt: Date
  updatedAt: Date
}

function isActiveToday(task: TaskRow, todayStr: string): boolean {
  if (task.recurrence === "NONE") {
    if (!task.dueDate) return false
    return toLocalDateStr(task.dueDate) === todayStr && !task.completed
  }

  const startStr = toLocalDateStr(task.startDate ?? task.createdAt)
  if (startStr > todayStr) return false

  if (task.recurrenceEndDate) {
    const endStr = toLocalDateStr(task.recurrenceEndDate)
    if (endStr < todayStr) return false
  }

  try {
    if ((JSON.parse(task.completedSections) as string[]).includes(todayStr)) return false
  } catch { /* empty */ }

  if (isSkippedOn(task.skippedDates, todayStr)) return false

  if (task.recurrence === "DAILY") return true

  if (task.recurrence === "EVERY_OTHER_DAY") {
    const startDate = new Date(startStr + "T12:00:00")
    const todayDate = new Date(todayStr + "T12:00:00")
    const diff = Math.round((todayDate.getTime() - startDate.getTime()) / 86400000)
    return diff % 2 === 0
  }

  if (task.recurrence === "CUSTOM_DATES") {
    try {
      return (JSON.parse(task.customDates) as string[]).includes(todayStr)
    } catch { return false }
  }

  return true
}

function toLocalDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

export default async function DashboardPage() {
  const session = await getServerSession(authOptions)
  const userId = session!.user.id
  const tz = (await cookies()).get("tz")?.value

  // Use user's local date from tz cookie — task dates are stored as local calendar strings
  const todayStr = tz
    ? (() => { try { return new Date().toLocaleDateString("en-CA", { timeZone: tz }) } catch { return toLocalDateStr(new Date()) } })()
    : toLocalDateStr(new Date())
  const today = new Date(todayStr + "T12:00:00")

  const fetchData = () => Promise.all([
    db.goal.findMany({
      where: { userId, status: "ACTIVE" },
      orderBy: { createdAt: "desc" },
      take: 4,
    }),
    db.task.findMany({
      where: { userId },
      select: {
        id: true, title: true, priority: true, completed: true,
        recurrence: true, startDate: true, dueDate: true,
        recurrenceEndDate: true, completedSections: true,
        skippedDates: true, customDates: true, createdAt: true, updatedAt: true,
      },
    }),
    db.focusLog.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 7,
    }),
    getUserStreak(userId, tz),
    getOpenTasks(userId, todayStr, { tz, orderBy: { createdAt: "asc" } }),
  ])

  // Retry once on Neon cold-start errors (DB was paused/sleeping)
  const [goals, allTasks, recentFocus, streak, openTasks] = await fetchData().catch(async (err) => {
    const msg = err instanceof Error ? err.message : ""
    if (msg.includes("Can't reach database") || msg.includes("connect")) {
      await new Promise((r) => setTimeout(r, 2000))
      return fetchData()
    }
    throw err
  })

  // Run goal count in parallel with data fetch (separate to avoid breaking tuple inference)
  const totalActiveGoals = await db.goal.count({ where: { userId, status: "ACTIVE" } })

  // Due today: recurring tasks active today + one-time tasks with dueDate=today
  const priorityOrder: Record<string, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 }
  const allDueToday = allTasks.filter((t) => isActiveToday(t, todayStr))
  const tasksDueToday = allDueToday
    .sort((a, b) => (priorityOrder[a.priority] ?? 2) - (priorityOrder[b.priority] ?? 2))
    .slice(0, 6)
    .map((t) => ({ id: t.id, title: t.title, priority: t.priority, completed: t.completed }))

  // Completion rate: tasks completed at least once (completedSections OR legacy completed=true)
  const completedCount = allTasks.filter((t) => {
    try {
      const dates = JSON.parse(t.completedSections) as unknown[]
      if (Array.isArray(dates) && dates.length > 0) return true
    } catch { /* empty */ }
    return t.completed
  }).length
  const completionRate = allTasks.length > 0 ? Math.round((completedCount / allTasks.length) * 100) : 0

  // Weekly activity: task completions per day for last 7 days (oldest→today)
  const weeklyActivityRaw = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today)
    d.setDate(d.getDate() - (6 - i))
    const dayStr = toLocalDateStr(d)
    let count = 0
    for (const t of allTasks) {
      try {
        const dates = JSON.parse(t.completedSections) as string[]
        if (Array.isArray(dates) && dates.includes(dayStr)) { count++; continue }
      } catch { /* empty */ }
      if (t.completed && toLocalDateStr(t.updatedAt) === dayStr) count++
    }
    return count
  })
  const maxActivity = Math.max(...weeklyActivityRaw, 1)
  const weeklyActivity = weeklyActivityRaw.map((v) => Math.round((v / maxActivity) * 100))

  const avgFocus =
    recentFocus.length > 0
      ? Math.round(recentFocus.reduce((s, l) => s + l.focus, 0) / recentFocus.length)
      : 0

  const quote = getDailyQuote()

  // Radar: every overdue one-time task, plus repeating tasks not done in 7+ days
  const procrastinatedTasks = openTasks
    .map((t) => ({ ...t, daysAvoided: daysNeglected(t, todayStr, tz) }))
    .filter((t) => t.daysAvoided >= (t.recurrence === "NONE" ? 1 : 7))
    .sort((a, b) => b.daysAvoided - a.daysAvoided)
    .map(({ id, title, priority, daysAvoided }) => ({ id, title, priority, daysAvoided }))

  return (
    <DashboardClient
      user={session!.user}
      goals={goals}
      tasksDueToday={tasksDueToday}
      streak={streak.streak}
      streakStatus={streak.status}
      quote={quote}
      procrastinatedTasks={procrastinatedTasks}
      weeklyActivity={weeklyActivity}
      stats={{
        activeGoals: totalActiveGoals,
        tasksDueToday: allDueToday.length,
        completionRate,
        focusScore: avgFocus,
      }}
    />
  )
}
