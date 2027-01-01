"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Menu, AlertTriangle, CheckCircle2 } from "lucide-react";
import { Sidebar } from "./Sidebar";

interface MeState {
  user: { name: string; email: string; role: string };
  spa: { name: string; timezone: string; currency: string };
}

interface HealthState {
  providerModes?: {
    aiEngine?: string;
    gemini?: string;
    twilio?: string;
    anyMock?: boolean;
  };
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [me, setMe] = useState<MeState | null>(null);
  const [health, setHealth] = useState<HealthState | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;
    async function loadSession() {
      try {
        const [meRes, healthRes] = await Promise.all([
          fetch("/api/auth/me"),
          fetch("/api/health"),
        ]);
        if (meRes.status === 401) {
          router.replace("/login");
          return;
        }
        if (meRes.ok && active) {
          setMe(await meRes.json());
        }
        if (healthRes.ok && active) {
          setHealth(await healthRes.json());
        }
      } catch {
        router.replace("/login");
      } finally {
        if (active) setChecking(false);
      }
    }
    loadSession();
    return () => {
      active = false;
    };
  }, [router]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  }

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F5F1E8] text-[#78634D] text-sm font-serif">
        Preparing Sanctuary Management Console...
      </div>
    );
  }

  const anyMock = Boolean(health?.providerModes?.anyMock);
  const aiEngine = health?.providerModes?.aiEngine?.toUpperCase() || "MOCK";
  const twilioMode = health?.providerModes?.twilio || "MOCK";

  return (
    <div className="min-h-screen flex bg-[#F5F1E8] text-[#173D32]">
      <Sidebar
        spaName={me?.spa?.name}
        userName={me?.user?.name}
        userRole={me?.user?.role}
        timezone={me?.spa?.timezone}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        onLogout={handleLogout}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-[#FAF7F1]/90 backdrop-blur-md border-b border-[#E6D4B6] px-4 md:px-7 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="md:hidden p-2 rounded-full border border-[#E6D4B6] text-[#173D32]"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div>
              <div className="font-serif text-lg font-semibold text-[#173D32]">
                {me?.spa?.name || "Serenity Wellness & Ayurveda Spa"}
              </div>
              <div className="text-[11px] text-[#78634D]">
                AI Concierge: {aiEngine} · Telephony: {twilioMode}
              </div>
            </div>
          </div>

          <Link
            href="/dashboard/integrations"
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border transition ${
              anyMock
                ? "bg-[#E6D4B6]/60 border-[#B79B62] text-[#78634D]"
                : "bg-[#454D29]/10 border-[#454D29]/30 text-[#454D29]"
            }`}
          >
            {anyMock ? (
              <>
                <AlertTriangle className="w-3.5 h-3.5 text-[#B79B62]" />
                Demo / Partial Mock Mode
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-[#454D29]" />
                All Live Integrations Connected
              </>
            )}
          </Link>
        </header>

        <main className="flex-1 p-4 md:p-7 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
