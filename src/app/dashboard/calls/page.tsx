"use client";

import React, { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";

interface CallRecord {
  id: string;
  callSid: string;
  callerPhone: string | null;
  status: string;
  language: string | null;
  startedAt: string;
  durationSeconds: number | null;
  handoffStatus: string;
  isSimulated: boolean;
  transcript: Array<{ role: string; text: string; timestamp: string }> | null;
  summary: {
    customerName: string;
    mainQuery: string;
    bookingStatus: string;
    priceQuoted: string;
    callbackRequired: boolean;
    shortSummary: string;
  } | null;
  notifications: Array<{
    id: string;
    channel: string;
    status: string;
    attempts: number;
    lastError: string | null;
  }>;
}

export default function CallsPage() {
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [selected, setSelected] = useState<CallRecord | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  async function loadCalls() {
    const params = new URLSearchParams();
    if (search) params.set("q", search);
    if (statusFilter) params.set("status", statusFilter);
    const res = await fetch(`/api/calls?${params.toString()}`);
    if (res.ok) {
      const data = await res.json();
      setCalls(data.calls || []);
      if (!selected && data.calls?.length > 0) {
        setSelected(data.calls[0]);
      }
    }
  }

  useEffect(() => {
    loadCalls();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#173D32]">
            Call History &amp; Summaries
          </h1>
          <p className="text-sm text-[#78634D]">
            Search calls, review AI-generated summaries, transcripts, and Gmail/email delivery status.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-[#78634D] absolute left-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && loadCalls()}
              placeholder="Search phone, name, query..."
              className="pl-9 pr-3 py-2 border border-[#E6D4B6] rounded-full text-sm bg-white"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3.5 py-2 border border-[#E6D4B6] rounded-full text-sm bg-white"
          >
            <option value="">All Statuses</option>
            <option value="COMPLETED">Completed</option>
            <option value="TRANSFERRED">Transferred</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="FAILED">Failed</option>
          </select>
          <button
            onClick={loadCalls}
            className="px-4 py-2 bg-[#454D29] hover:bg-[#173D32] text-[#F5F1E8] rounded-full text-xs uppercase tracking-wider font-semibold"
          >
            Filter
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <div className="lg:col-span-2 bg-[#FAF7F1] rounded-3xl border border-[#E6D4B6] divide-y divide-[#E6D4B6]/60 max-h-[650px] overflow-y-auto">
          {calls.length === 0 ? (
            <div className="p-6 text-sm text-[#78634D]">No calls recorded yet.</div>
          ) : (
            calls.map((c) => (
              <button
                key={c.id}
                onClick={() => setSelected(c)}
                className={`w-full text-left p-4 hover:bg-[#E6D4B6]/30 transition ${
                  selected?.id === c.id ? "bg-[#E6D4B6]/50" : ""
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-sm text-stone-900">
                    {c.summary?.customerName && c.summary.customerName !== "unknown"
                      ? c.summary.customerName
                      : c.callerPhone || c.callSid}
                  </span>
                  <StatusBadge status={c.status} />
                </div>
                <div className="text-xs text-stone-500 mt-1 line-clamp-2">
                  {c.summary?.mainQuery || "Call transcript pending summary"}
                </div>
                <div className="flex items-center gap-2 mt-2 text-[11px] text-stone-400">
                  <span>{new Date(c.startedAt).toLocaleString()}</span>
                  {c.language && <span>· {c.language}</span>}
                  {c.isSimulated && <span>· Simulated</span>}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-3 bg-white rounded-xl border border-stone-200 p-5">
          {!selected ? (
            <p className="text-sm text-stone-500">Select a call to view details.</p>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
                <div>
                  <h2 className="font-semibold text-stone-900">
                    {selected.summary?.customerName || "Unknown Caller"}
                  </h2>
                  <p className="text-xs text-stone-500">
                    Phone: {selected.callerPhone || "unknown"} · Call SID:{" "}
                    {selected.callSid} · Duration: {selected.durationSeconds || 0}s
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={selected.status} />
                  <StatusBadge status={`Handoff: ${selected.handoffStatus}`} />
                </div>
              </div>

              {selected.summary && (
                <div className="bg-stone-50 rounded-lg p-4 border border-stone-200 space-y-2 text-sm">
                  <div className="font-medium text-stone-900">
                    Structured Summary
                  </div>
                  <p className="text-stone-700">{selected.summary.shortSummary}</p>
                  <div className="grid grid-cols-2 gap-2 text-xs text-stone-600 pt-1">
                    <div>Booking: {selected.summary.bookingStatus}</div>
                    <div>Price Quoted: {selected.summary.priceQuoted}</div>
                    <div>Language: {selected.language || "unknown"}</div>
                    <div>
                      Callback Required:{" "}
                      {selected.summary.callbackRequired ? "Yes" : "No"}
                    </div>
                  </div>
                </div>
              )}

              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-stone-500 mb-2">
                  Owner Summary Delivery Status
                </div>
                {selected.notifications.length === 0 ? (
                  <p className="text-xs text-stone-500">No notifications queued yet.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {selected.notifications.map((n) => (
                      <div
                        key={n.id}
                        className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-stone-200 text-xs"
                      >
                        <span className="font-medium">{n.channel}</span>
                        <StatusBadge status={n.status} />
                        <span className="text-stone-400">
                          ({n.attempts} attempts)
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-stone-500 mb-2">
                  Permitted Transcript
                </div>
                <div className="space-y-2 max-h-72 overflow-y-auto border border-stone-200 rounded-lg p-3 bg-stone-50/50">
                  {!selected.transcript || selected.transcript.length === 0 ? (
                    <p className="text-xs text-stone-500">No transcript lines stored.</p>
                  ) : (
                    selected.transcript.map((t, i) => (
                      <div key={i} className="text-xs">
                        <span className="font-semibold uppercase text-emerald-800 mr-2">
                          {t.role}:
                        </span>
                        <span className="text-stone-800">{t.text}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
