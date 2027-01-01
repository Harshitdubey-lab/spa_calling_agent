import React from "react";

export function DashboardCard({
  label,
  value,
  subtitle,
  icon,
}: {
  label: string;
  value: string | number;
  subtitle?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="bg-[#FAF7F1] rounded-3xl border border-[#E6D4B6] p-5 shadow-xs hover:shadow-md transition">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs uppercase tracking-wider font-medium text-[#78634D]">
          {label}
        </span>
        {icon && <span className="text-[#B79B62]">{icon}</span>}
      </div>
      <div className="font-serif text-3xl font-semibold text-[#173D32] mt-2">
        {value}
      </div>
      {subtitle && (
        <div className="text-xs text-[#78634D] mt-1">{subtitle}</div>
      )}
    </div>
  );
}
