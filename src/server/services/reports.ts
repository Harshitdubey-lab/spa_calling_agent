import { BookingStatus, CallStatus, TaskStatus } from "@prisma/client";
import { getPrisma } from "../db/prisma";

export async function getOverviewMetrics(spaId: string) {
  const prisma = getPrisma();
  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);

  const [
    totalCalls,
    answeredCalls,
    bookingsMade,
    unresolvedCallbacks,
    recentCalls,
    todayCalls,
    recentBookings,
  ] = await Promise.all([
    prisma.call.count({ where: { spaId } }),
    prisma.call.count({
      where: {
        spaId,
        status: { in: [CallStatus.COMPLETED, CallStatus.TRANSFERRED] },
      },
    }),
    prisma.booking.count({
      where: {
        spaId,
        status: { in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED, BookingStatus.COMPLETED] },
      },
    }),
    prisma.callbackTask.count({
      where: { spaId, status: { in: [TaskStatus.OPEN, TaskStatus.IN_PROGRESS] } },
    }),
    prisma.call.findMany({
      where: { spaId, startedAt: { gte: sevenDaysAgo } },
      select: { startedAt: true, status: true },
      orderBy: { startedAt: "asc" },
    }),
    prisma.call.count({
      where: { spaId, startedAt: { gte: startOfToday } },
    }),
    prisma.booking.findMany({
      where: { spaId, createdAt: { gte: sevenDaysAgo } },
      select: { createdAt: true, status: true },
    }),
  ]);

  const dailyTrendsMap = new Map<
    string,
    { date: string; calls: number; bookings: number }
  >();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().slice(0, 10);
    dailyTrendsMap.set(key, { date: key, calls: 0, bookings: 0 });
  }
  for (const c of recentCalls) {
    const key = c.startedAt.toISOString().slice(0, 10);
    const bucket = dailyTrendsMap.get(key);
    if (bucket) bucket.calls += 1;
  }
  for (const b of recentBookings) {
    const key = b.createdAt.toISOString().slice(0, 10);
    const bucket = dailyTrendsMap.get(key);
    if (bucket) bucket.bookings += 1;
  }

  return {
    totalCalls,
    answeredCalls,
    todayCalls,
    bookingsMade,
    unresolvedQueries: unresolvedCallbacks,
    callbackTasks: unresolvedCallbacks,
    conversionRate:
      totalCalls > 0 ? Math.round((bookingsMade / totalCalls) * 100) : 0,
    dailyTrends: Array.from(dailyTrendsMap.values()),
  };
}

export async function generatePeriodReport(
  spaId: string,
  period: "daily" | "weekly" = "weekly"
) {
  const prisma = getPrisma();
  const days = period === "daily" ? 1 : 7;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const [calls, summaries, bookings, callbacks] = await Promise.all([
    prisma.call.findMany({
      where: { spaId, startedAt: { gte: since } },
      orderBy: { startedAt: "desc" },
    }),
    prisma.callSummary.findMany({
      where: { spaId, callDate: { gte: since } },
      orderBy: { callDate: "desc" },
    }),
    prisma.booking.findMany({
      where: { spaId, createdAt: { gte: since } },
    }),
    prisma.callbackTask.findMany({
      where: { spaId, createdAt: { gte: since } },
    }),
  ]);

  const queryFreq = new Map<string, number>();
  for (const s of summaries) {
    const key = s.mainQuery.slice(0, 80);
    queryFreq.set(key, (queryFreq.get(key) || 0) + 1);
  }

  const commonQueries = Array.from(queryFreq.entries())
    .map(([query, count]) => ({ query, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const confirmedCount = bookings.filter(
    (b) => b.status === BookingStatus.CONFIRMED || b.status === BookingStatus.RESCHEDULED
  ).length;

  const unresolvedCalls = summaries.filter((s) => s.callbackRequired);

  return {
    period,
    since: since.toISOString(),
    totals: {
      calls: calls.length,
      bookings: confirmedCount,
      bookingConversionPct:
        calls.length > 0 ? Math.round((confirmedCount / calls.length) * 100) : 0,
      unresolvedCount: unresolvedCalls.length,
      callbacksCreated: callbacks.length,
    },
    commonQueries,
    unresolvedCalls,
    summaries,
  };
}

export function summariesToCsv(
  summaries: Array<{
    callId: string;
    callerPhone: string;
    customerName: string;
    callDate: Date;
    durationSeconds: number;
    language: string;
    mainQuery: string;
    bookingStatus: string;
    priceQuoted: string;
    callbackRequired: boolean;
    shortSummary: string;
  }>
): string {
  const esc = (v: unknown) => {
    const s = String(v ?? "").replace(/"/g, '""');
    return `"${s}"`;
  };
  const header = [
    "Call ID",
    "Caller Phone",
    "Customer Name",
    "Call Date",
    "Duration (s)",
    "Language",
    "Main Query",
    "Booking Status",
    "Price Quoted",
    "Callback Required",
    "Summary",
  ].join(",");

  const rows = summaries.map((s) =>
    [
      s.callId,
      s.callerPhone,
      s.customerName,
      s.callDate.toISOString(),
      s.durationSeconds,
      s.language,
      s.mainQuery,
      s.bookingStatus,
      s.priceQuoted,
      s.callbackRequired ? "Yes" : "No",
      s.shortSummary,
    ]
      .map(esc)
      .join(",")
  );
  return [header, ...rows].join("\n");
}
