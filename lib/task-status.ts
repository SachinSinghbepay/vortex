// Shared rules for whether a task still needs attention. Used by the dashboard, focus page and AI
// routes so they agree on which tasks are live.

type ScheduledTask = {
  completed: boolean
  recurrence: string
  recurrenceEndDate: Date | null
  customDates: string
}

/** Calendar date (YYYY-MM-DD) in the user's timezone, falling back to the server's. */
export function dateStrInTz(d: Date, tz?: string): string {
  try {
    return d.toLocaleDateString("en-CA", { timeZone: tz })
  } catch {
    return d.toLocaleDateString("en-CA")
  }
}

// Date pickers save UTC midnight, which means that calendar date in every timezone
function calendarDateStr(d: Date, tz?: string): string {
  const iso = d.toISOString()
  return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : dateStrInTz(d, tz)
}

/** True when a repeating task has no occurrences left, today included. */
export function hasEnded(task: ScheduledTask, todayStr: string, tz?: string): boolean {
  if (task.recurrence === "NONE") return false
  if (task.recurrenceEndDate && calendarDateStr(task.recurrenceEndDate, tz) < todayStr) return true
  if (task.recurrence === "CUSTOM_DATES") {
    try {
      return (JSON.parse(task.customDates) as string[]).every((d) => d < todayStr)
    } catch { /* unreadable dates: keep the task visible */ }
  }
  return false
}

/** Not completed, and not a repeating task whose schedule is over. */
export function isOpenTask(task: ScheduledTask, todayStr: string, tz?: string): boolean {
  return !task.completed && !hasEnded(task, todayStr, tz)
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000)

/**
 * Days a one-time task is past due, or a repeating task has gone undone. 0 when neither applies.
 * One-time tasks match the Overdue section of the Tasks page.
 */
export function daysNeglected(
  task: ScheduledTask & { startDate: Date | null; dueDate: Date | null; createdAt: Date; completedSections: string },
  todayStr: string,
  tz?: string
): number {
  if (!isOpenTask(task, todayStr, tz)) return 0

  let since: string
  if (task.recurrence === "NONE") {
    const due = task.dueDate ?? task.startDate
    if (!due) return 0
    since = calendarDateStr(due, tz)
  } else {
    since = calendarDateStr(task.startDate ?? task.createdAt, tz)
    try {
      // Entries are date strings; older rows may hold {start, end} ranges
      const done = JSON.parse(task.completedSections) as (string | { start: string })[]
      since = [since, ...done.map((d) => (typeof d === "string" ? d : d.start))].sort().at(-1)!
    } catch { /* never completed */ }
  }
  return Math.max(0, daysBetween(since, todayStr))
}

/** skippedDates holds {start, end} ranges; older rows may hold plain date strings. */
export function isSkippedOn(skippedDates: string, dateStr: string): boolean {
  try {
    const skipped = JSON.parse(skippedDates) as (string | { start: string; end: string })[]
    return skipped.some((s) => (typeof s === "string" ? s === dateStr : s.start <= dateStr && dateStr <= s.end))
  } catch {
    return false
  }
}
