import React from "react";
import { StatusBadge } from "./StatusBadge";

export interface CallSummaryData {
  callerPhone?: string;
  customerName?: string;
  language?: string;
  mainQuery?: string;
  bookingStatus?: string;
  appointmentTime?: string;
  priceQuoted?: string;
  callbackRequired?: boolean;
  recommendedAction?: string;
  shortSummary: string;
}

export function CallSummary({
  summary,
  notifications,
}: {
  summary: CallSummaryData;
  notifications?: Array<{ channel: string; status: string; lastError?: string | null }>;
}) {
  return (
    <div className="bg-[#FAF7F1] rounded-2xl border border-[#E6D4B6] p-4 space-y-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-serif text-lg font-semibold text-[#173D32]">
          Post-Call Summary
        </span>
        {summary.bookingStatus && <StatusBadge status={summary.bookingStatus} />}
      </div>

      <p className="text-[#173D32]/90 leading-relaxed text-xs sm:text-sm">
        {summary.shortSummary}
      </p>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-[#78634D] pt-1 border-t border-[#E6D4B6]/60">
        <div>
          <span className="block text-[10px] uppercase tracking-wider">Guest</span>
          <span className="font-medium text-[#173D32]">
            {summary.customerName || "unknown"}
          </span>
        </div>
        <div>
          <span className="block text-[10px] uppercase tracking-wider">Price</span>
          <span className="font-medium text-[#173D32]">
            {summary.priceQuoted || "unknown"}
          </span>
        </div>
        <div>
          <span className="block text-[10px] uppercase tracking-wider">Language</span>
          <span className="font-medium text-[#173D32]">
            {summary.language || "unknown"}
          </span>
        </div>
        <div>
          <span className="block text-[10px] uppercase tracking-wider">Follow-Up</span>
          <span className="font-medium text-[#173D32]">
            {summary.callbackRequired ? "Callback Needed" : "Resolved"}
          </span>
        </div>
      </div>

      {notifications && notifications.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {notifications.map((n, idx) => (
            <div key={idx} className="inline-flex items-center gap-1.5 text-xs">
              <span className="text-[#78634D]">{n.channel}:</span>
              <StatusBadge status={n.status} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
