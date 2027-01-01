"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  PhoneCall,
  Calendar,
  AlertCircle,
  Mic,
  PhoneOutgoing,
  PlusCircle,
  Sparkles,
  History,
  CheckCircle2,
} from "lucide-react";
import { CallSummary, type CallSummaryData } from "@/components/CallSummary";
import { DashboardCard } from "@/components/DashboardCard";
import { StatusBadge } from "@/components/StatusBadge";

interface OverviewData {
  totalCalls: number;
  answeredCalls: number;
  todayCalls: number;
  bookingsMade: number;
  unresolvedQueries: number;
  callbackTasks: number;
  conversionRate: number;
  dailyTrends: Array<{ date: string; calls: number; bookings: number }>;
}

interface UpcomingBooking {
  id: string;
  startTime: string;
  status: string;
  customer: { name: string; phone: string };
  service: { name: string } | null;
  package: { name: string } | null;
  staff: { name: string };
  room: { name: string };
}

interface RecentCall {
  id: string;
  startedAt: string;
  status: string;
  summary: CallSummaryData | null;
  notifications: Array<{ channel: string; status: string }>;
}

interface CallbackItem {
  id: string;
  callerPhone: string;
  customerName: string | null;
  reason: string;
  preferredTime: string | null;
  priority: string;
  status: string;
}

export default function OverviewPage() {
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [callbacks, setCallbacks] = useState<CallbackItem[]>([]);
  const [bookings, setBookings] = useState<UpcomingBooking[]>([]);
  const [recentCalls, setRecentCalls] = useState<RecentCall[]>([]);
  const [health, setHealth] = useState<{
    aiEngine?: string;
    gemini?: string;
    twilio?: string;
    twilioTrialMode?: boolean;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  async function loadData() {
    setLoading(true);
    const [ovRes, cbRes, bkRes, clRes, hlRes] = await Promise.all([
      fetch("/api/spa/overview"),
      fetch("/api/spa/callbacks"),
      fetch("/api/bookings"),
      fetch("/api/calls"),
      fetch("/api/health"),
    ]);
    if (ovRes.ok) {
      const d = await ovRes.json();
      setOverview(d.overview);
    }
    if (cbRes.ok) {
      const d = await cbRes.json();
      setCallbacks(d.callbacks || []);
    }
    if (bkRes.ok) {
      const d = await bkRes.json();
      setBookings((d.bookings || []).slice(0, 5));
    }
    if (clRes.ok) {
      const d = await clRes.json();
      setRecentCalls((d.calls || []).slice(0, 3));
    }
    if (hlRes.ok) {
      const d = await hlRes.json();
      setHealth(d.providerModes || null);
    }
    setLoading(false);
  }

  useEffect(() => {
    loadData();
  }, []);

  async function markCallbackDone(id: string) {
    await fetch(`/api/spa/callbacks/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "COMPLETED" }),
    });
    loadData();
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-3xl bg-[#E6D4B6]/40 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 rounded-3xl bg-[#E6D4B6]/35 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const maxTrend = Math.max(
    1,
    ...(overview?.dailyTrends.map((t) => Math.max(t.calls, t.bookings)) || [1])
  );

  return (
    <div className="space-y-7">
      {/* Welcome Banner + Connection Status */}
      <div className="rounded-3xl bg-gradient-to-r from-[#173D32] to-[#454D29] text-[#F5F1E8] p-6 sm:p-7 shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div>
          <p className="text-xs uppercase tracking-[0.22em] text-[#E6D4B6]">
            Sanctuary Operations Overview
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold mt-1">
            Welcome back to Your Spa Concierge
          </h1>
          <p className="text-sm text-[#E6D4B6]/90 mt-1">
            Monitor live AI voice interactions, guest reservations, and staff follow-ups.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5 text-xs">
          <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#F5F1E8]/15 border border-[#E6D4B6]/40">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#B79B62]" />
            Gemini: {health?.gemini || "MOCK"}
          </span>
          <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#F5F1E8]/15 border border-[#E6D4B6]/40">
            <PhoneCall className="w-3.5 h-3.5 text-[#B79B62]" />
            Twilio: {health?.twilio || "MOCK"}{" "}
            {health?.twilioTrialMode ? "(Trial)" : ""}
          </span>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="flex flex-wrap gap-2.5">
        {[
          { href: "/dashboard/browser-demo", label: "Test Voice Assistant", icon: Mic },
          { href: "/dashboard/dialer", label: "Manual Dialer", icon: PhoneOutgoing },
          { href: "/dashboard/appointments", label: "Add Appointment", icon: PlusCircle },
          { href: "/dashboard/services", label: "Manage Services", icon: Sparkles },
          { href: "/dashboard/calls", label: "View Call History", icon: History },
        ].map((action) => {
          const Icon = action.icon;
          return (
            <Link
              key={action.href}
              href={action.href}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#FAF7F1] hover:bg-[#E6D4B6]/60 border border-[#E6D4B6] text-xs font-semibold text-[#173D32] transition shadow-2xs"
            >
              <Icon className="w-3.5 h-3.5 text-[#454D29]" />
              {action.label}
            </Link>
          );
        })}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <DashboardCard
          label="Today's Calls"
          value={overview?.todayCalls ?? 0}
          subtitle={`${overview?.totalCalls ?? 0} total recorded`}
          icon={<PhoneCall className="w-5 h-5" />}
        />
        <DashboardCard
          label="Bookings Made"
          value={overview?.bookingsMade ?? 0}
          subtitle={`${overview?.conversionRate ?? 0}% conversion rate`}
          icon={<Calendar className="w-5 h-5" />}
        />
        <DashboardCard
          label="Answered Calls"
          value={overview?.answeredCalls ?? 0}
          subtitle="Completed or transferred"
          icon={<CheckCircle2 className="w-5 h-5" />}
        />
        <DashboardCard
          label="Unresolved Queries"
          value={overview?.unresolvedQueries ?? 0}
          subtitle="Open staff callbacks"
          icon={<AlertCircle className="w-5 h-5" />}
        />
      </div>

      {/* Upcoming Appointments & 7-Day Trends */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-[#FAF7F1] rounded-3xl border border-[#E6D4B6] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-2xl font-semibold text-[#173D32]">
              Upcoming Appointments
            </h2>
            <Link
              href="/dashboard/appointments"
              className="text-xs font-semibold text-[#454D29] hover:underline"
            >
              View Calendar →
            </Link>
          </div>
          {bookings.length === 0 ? (
            <p className="text-sm text-[#78634D]">No upcoming reservations.</p>
          ) : (
            <div className="space-y-3">
              {bookings.map((b) => (
                <div
                  key={b.id}
                  className="p-3.5 rounded-2xl bg-white border border-[#E6D4B6]/70 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="font-semibold text-sm text-[#173D32]">
                      {b.service?.name || b.package?.name || "Spa Ritual"}
                    </div>
                    <div className="text-xs text-[#78634D] mt-0.5">
                      {b.customer.name} · {b.staff.name} ({b.room.name})
                    </div>
                    <div className="text-[11px] text-[#78634D] mt-0.5">
                      {new Date(b.startTime).toLocaleString()}
                    </div>
                  </div>
                  <StatusBadge status={b.status} />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 bg-[#FAF7F1] rounded-3xl border border-[#E6D4B6] p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-serif text-2xl font-semibold text-[#173D32]">
              7-Day Call &amp; Booking Rhythm
            </h2>
            <div className="flex items-center gap-4 text-xs text-[#78634D]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#173D32] inline-block" />
                Calls
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#B79B62] inline-block" />
                Bookings
              </span>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-3 items-end h-44 pt-4">
            {overview?.dailyTrends.map((d) => (
              <div
                key={d.date}
                className="flex flex-col items-center gap-2 h-full justify-end"
              >
                <div className="flex items-end gap-1.5 h-32 w-full justify-center">
                  <div
                    title={`${d.calls} calls`}
                    style={{
                      height: `${Math.max(10, (d.calls / maxTrend) * 100)}%`,
                    }}
                    className="w-4 bg-[#173D32] rounded-t-md"
                  />
                  <div
                    title={`${d.bookings} bookings`}
                    style={{
                      height: `${Math.max(10, (d.bookings / maxTrend) * 100)}%`,
                    }}
                    className="w-4 bg-[#B79B62] rounded-t-md"
                  />
                </div>
                <span className="text-[11px] text-[#78634D]">
                  {d.date.slice(5)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Recent Call Summaries & Callback Tasks */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-2xl font-semibold text-[#173D32]">
              Recent Call Summaries
            </h2>
            <Link
              href="/dashboard/calls"
              className="text-xs font-semibold text-[#454D29] hover:underline"
            >
              All Calls →
            </Link>
          </div>
          {recentCalls.length === 0 ? (
            <div className="bg-[#FAF7F1] rounded-3xl border border-[#E6D4B6] p-6 text-sm text-[#78634D]">
              No calls recorded yet.
            </div>
          ) : (
            recentCalls.map((c) =>
              c.summary ? (
                <CallSummary
                  key={c.id}
                  summary={c.summary}
                  notifications={c.notifications}
                />
              ) : null
            )
          )}
        </div>

        <div className="lg:col-span-5 bg-[#FAF7F1] rounded-3xl border border-[#E6D4B6] p-6 space-y-4">
          <h2 className="font-serif text-2xl font-semibold text-[#173D32]">
            Staff Callback Tasks
          </h2>
          {callbacks.length === 0 ? (
            <p className="text-sm text-[#78634D]">No pending callbacks.</p>
          ) : (
            <div className="space-y-3">
              {callbacks.map((cb) => (
                <div
                  key={cb.id}
                  className="p-4 rounded-2xl bg-white border border-[#E6D4B6]/80 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-[#173D32]">
                      {cb.customerName || "Guest"} ({cb.callerPhone})
                    </span>
                    <div className="flex items-center gap-1.5">
                      <StatusBadge status={cb.priority} />
                      <StatusBadge status={cb.status} />
                    </div>
                  </div>
                  <p className="text-xs text-[#78634D]">{cb.reason}</p>
                  {cb.status !== "COMPLETED" && (
                    <button
                      type="button"
                      onClick={() => markCallbackDone(cb.id)}
                      className="px-3.5 py-1.5 rounded-full bg-[#454D29] hover:bg-[#173D32] text-[#F5F1E8] text-xs font-semibold"
                    >
                      Mark Resolved
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
