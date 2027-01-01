"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  PhoneCall,
  Calendar,
  Sparkles,
  BookOpen,
  Settings,
  Plug,
  BarChart3,
  LogOut,
  X,
  PhoneOutgoing,
  Mic,
  ExternalLink,
} from "lucide-react";
import { LotusLogo } from "./LotusLogo";

export const DASHBOARD_NAV_ITEMS = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/dashboard/dialer", label: "Voice Assistant & Dialer", icon: PhoneOutgoing },
  { href: "/dashboard/browser-demo", label: "Browser Mic Demo", icon: Mic },
  { href: "/dashboard/calls", label: "Call History", icon: PhoneCall },
  { href: "/dashboard/appointments", label: "Appointments", icon: Calendar },
  { href: "/dashboard/services", label: "Services & Packages", icon: Sparkles },
  { href: "/dashboard/knowledge", label: "Knowledge Base", icon: BookOpen },
  { href: "/dashboard/settings", label: "AI Agent Settings", icon: Settings },
  { href: "/dashboard/integrations", label: "Integrations", icon: Plug },
  { href: "/dashboard/reports", label: "Reports", icon: BarChart3 },
];

export function Sidebar({
  spaName,
  userName,
  userRole,
  timezone,
  mobileOpen,
  onCloseMobile,
  onLogout,
}: {
  spaName?: string;
  userName?: string;
  userRole?: string;
  timezone?: string;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onLogout: () => void;
}) {
  const pathname = usePathname();

  return (
    <aside
      className={`fixed inset-y-0 left-0 z-40 w-68 bg-[#173D32] text-[#F5F1E8] flex flex-col transition-transform duration-300 md:static md:translate-x-0 border-r border-[#454D29]/40 ${
        mobileOpen ? "translate-x-0" : "-translate-x-full"
      }`}
    >
      <div className="p-5 border-b border-[#F5F1E8]/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-full bg-[#F5F1E8]/10 border border-[#B79B62]/60 flex items-center justify-center shrink-0 text-[#E6D4B6]">
            <LotusLogo className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <div className="font-serif text-lg font-semibold leading-tight truncate">
              {spaName || "Serenity Spa"}
            </div>
            <div className="text-[11px] uppercase tracking-widest text-[#E6D4B6]/80">
              Concierge Console
            </div>
          </div>
        </div>
        <button
          type="button"
          className="md:hidden text-[#E6D4B6]"
          onClick={onCloseMobile}
          aria-label="Close sidebar"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {DASHBOARD_NAV_ITEMS.map((item) => {
          const active =
            item.href === "/dashboard"
              ? pathname === "/dashboard"
              : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onCloseMobile}
              className={`flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium transition ${
                active
                  ? "bg-[#454D29] text-[#F5F1E8] shadow-xs border border-[#B79B62]/30"
                  : "text-[#E6D4B6]/85 hover:bg-[#F5F1E8]/10 hover:text-[#F5F1E8]"
              }`}
            >
              <Icon className="w-4 h-4 shrink-0 text-[#B79B62]" />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="p-4 border-t border-[#F5F1E8]/10 text-xs space-y-2.5">
        <Link
          href="/"
          className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#F5F1E8]/10 text-[#E6D4B6] hover:bg-[#F5F1E8]/15 transition"
        >
          <span>View Public Website</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </Link>
        <div className="px-1">
          <div className="font-medium text-[#F5F1E8] truncate">{userName}</div>
          <div className="text-[#E6D4B6]/75">
            {userRole} · {timezone}
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="flex items-center gap-2 px-1 text-[#E6D4B6]/80 hover:text-[#F5F1E8] text-xs"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign out
        </button>
      </div>
    </aside>
  );
}
