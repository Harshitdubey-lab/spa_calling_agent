"use client";

import React, { useEffect, useState } from "react";
import { Download } from "lucide-react";

interface ReportData {
  period: "daily" | "weekly";
  totals: {
    calls: number;
    bookings: number;
    bookingConversionPct: number;
    unresolvedCount: number;
    callbacksCreated: number;
  };
  commonQueries: Array<{ query: string; count: number }>;
  unresolvedCalls: Array<{
    callId: string;
    callerPhone: string;
    customerName: string;
    mainQuery: string;
    recommendedAction: string;
  }>;
}

export default function ReportsPage() {
  const [period, setPeriod] = useState<"daily" | "weekly">("weekly");
  const [report, setReport] = useState<ReportData | null>(null);

  useEffect(() => {
    fetch(`/api/reports?period=${period}`)
      .then((r) => r.json())
      .then((d) => setReport(d));
  }, [period]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#173D32]">
            Analytics &amp; Reports
          </h1>
          <p className="text-sm text-[#78634D]">
            Daily and weekly conversion metrics, common customer questions, and CSV export.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-stone-300 bg-white p-0.5 text-sm">
            <button
              onClick={() => setPeriod("daily")}
              className={`px-3 py-1 rounded-md ${
                period === "daily"
                  ? "bg-emerald-700 text-white"
                  : "text-stone-600"
              }`}
            >
              Daily
            </button>
            <button
              onClick={() => setPeriod("weekly")}
              className={`px-3 py-1 rounded-md ${
                period === "weekly"
                  ? "bg-emerald-700 text-white"
                  : "text-stone-600"
              }`}
            >
              Weekly
            </button>
          </div>
          <a
            href={`/api/reports?period=${period}&format=csv`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-700 text-white rounded-lg text-sm font-medium"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </a>
        </div>
      </div>

      {report && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="bg-white rounded-xl border border-stone-200 p-4">
              <div className="text-xs text-stone-500">Calls</div>
              <div className="text-2xl font-bold">{report.totals.calls}</div>
            </div>
            <div className="bg-white rounded-xl border border-stone-200 p-4">
              <div className="text-xs text-stone-500">Bookings</div>
              <div className="text-2xl font-bold">{report.totals.bookings}</div>
            </div>
            <div className="bg-white rounded-xl border border-stone-200 p-4">
              <div className="text-xs text-stone-500">Conversion</div>
              <div className="text-2xl font-bold">
                {report.totals.bookingConversionPct}%
              </div>
            </div>
            <div className="bg-white rounded-xl border border-stone-200 p-4">
              <div className="text-xs text-stone-500">Unresolved Calls</div>
              <div className="text-2xl font-bold">
                {report.totals.unresolvedCount}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-stone-200 p-4">
              <div className="text-xs text-stone-500">Callbacks Created</div>
              <div className="text-2xl font-bold">
                {report.totals.callbacksCreated}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="bg-white rounded-xl border border-stone-200 p-5">
              <h2 className="font-semibold text-stone-900 mb-3">
                Common Customer Queries
              </h2>
              {report.commonQueries.length === 0 ? (
                <p className="text-sm text-stone-500">No query data yet.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {report.commonQueries.map((q, i) => (
                    <li
                      key={i}
                      className="flex items-center justify-between border-b border-stone-100 pb-1.5"
                    >
                      <span className="text-stone-700 truncate pr-3">
                        {q.query}
                      </span>
                      <span className="font-semibold text-emerald-700">
                        {q.count}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="bg-white rounded-xl border border-stone-200 p-5">
              <h2 className="font-semibold text-stone-900 mb-3">
                Unresolved Calls Requiring Follow-up
              </h2>
              {report.unresolvedCalls.length === 0 ? (
                <p className="text-sm text-stone-500">
                  No unresolved calls in this period.
                </p>
              ) : (
                <div className="space-y-2 text-xs">
                  {report.unresolvedCalls.map((u) => (
                    <div
                      key={u.callId}
                      className="p-3 rounded-lg bg-amber-50/70 border border-amber-200"
                    >
                      <div className="font-medium text-stone-900">
                        {u.customerName} ({u.callerPhone})
                      </div>
                      <div className="text-stone-600 mt-0.5">{u.mainQuery}</div>
                      <div className="text-amber-800 mt-1">
                        Next: {u.recommendedAction}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
