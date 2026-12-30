import { getServerSession } from "next-auth"
import { cookies } from "next/headers"
import { authOptions } from "@/lib/auth"
import { getActiveTasks, getFocusLogs } from "@/lib/queries"
import { dateStrInTz } from "@/lib/task-status"
import { FocusClient } from "@/components/focus/focus-client"

export default async function FocusPage() {
  const session = await getServerSession(authOptions)
  const userId = session!.user.id
  const tz = (await cookies()).get("tz")?.value

  const [tasks, logs] = await Promise.all([
    getActiveTasks(userId, dateStrInTz(new Date(), tz), tz),
    getFocusLogs(userId),
  ])

  const serialized = logs.map((l) => ({ ...l, createdAt: new Date(l.createdAt).toISOString() }))

  const today = new Date()
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const weekLogs = serialized.filter((l) => new Date(l.createdAt) < todayStart)
  const weeklyMinutes = weekLogs.reduce((s, l) => s + l.duration, 0)

  return (
    <FocusClient
      tasks={tasks}
      recentLogs={serialized}
      weeklyMinutes={weeklyMinutes}
      weeklyCount={weekLogs.length}
    />
  )
}
