import React from "react";

const TONES: Record<string, string> = {
  CONFIRMED: "bg-[#454D29]/15 text-[#454D29] border-[#454D29]/30",
  COMPLETED: "bg-[#454D29]/15 text-[#454D29] border-[#454D29]/30",
  SENT: "bg-[#454D29]/15 text-[#454D29] border-[#454D29]/30",
  SYNCED: "bg-[#454D29]/15 text-[#454D29] border-[#454D29]/30",
  PUBLISHED: "bg-[#454D29]/15 text-[#454D29] border-[#454D29]/30",
  CONNECTED: "bg-[#173D32]/15 text-[#173D32] border-[#173D32]/30",
  LIVE: "bg-[#454D29]/15 text-[#454D29] border-[#454D29]/30",
  RINGING: "bg-[#E6D4B6] text-[#78634D] border-[#B79B62]",
  RESCHEDULED: "bg-[#E6D4B6] text-[#78634D] border-[#B79B62]",
  PENDING: "bg-[#E6D4B6] text-[#78634D] border-[#B79B62]",
  DRAFT: "bg-[#E6D4B6] text-[#78634D] border-[#B79B62]",
  OPEN: "bg-[#E6D4B6] text-[#78634D] border-[#B79B62]",
  MOCK: "bg-[#F5F1E8] text-[#78634D] border-[#B79B62]/60",
  TRANSFERRED: "bg-[#173D32]/10 text-[#173D32] border-[#173D32]/30",
  CANCELLED: "bg-stone-100 text-stone-600 border-stone-200",
  FAILED: "bg-red-50 text-red-700 border-red-200",
  ERROR: "bg-red-50 text-red-700 border-red-200",
  HIGH: "bg-amber-50 text-amber-800 border-amber-200",
  URGENT: "bg-red-50 text-red-700 border-red-200",
};

export function StatusBadge({ status }: { status: string }) {
  const key = status.toUpperCase();
  const cls = TONES[key] || "bg-[#F5F1E8] text-[#78634D] border-[#E6D4B6]";
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold uppercase tracking-wide border ${cls}`}
    >
      {status}
    </span>
  );
}
