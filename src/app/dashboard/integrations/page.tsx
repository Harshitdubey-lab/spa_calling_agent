"use client";

import React, { useEffect, useState } from "react";
import { StatusBadge } from "@/components/StatusBadge";

interface IntegrationRow {
  id: string;
  provider: string;
  status: string;
  lastVerifiedAt: string | null;
  lastError: string | null;
  configJson: Record<string, unknown> | null;
}

export default function IntegrationsPage() {
  const [modes, setModes] = useState<Record<string, unknown>>({});
  const [rows, setRows] = useState<IntegrationRow[]>([]);
  const [msg, setMsg] = useState("");

  async function load() {
    const res = await fetch("/api/integrations");
    if (res.ok) {
      const data = await res.json();
      setModes(data.providerModes || {});
      setRows(data.integrations || []);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function connectGoogle() {
    setMsg("");
    const res = await fetch("/api/integrations/google/connect");
    const data = await res.json();
    if (!res.ok) {
      setMsg(data.error || "Unable to start Google OAuth");
      return;
    }
    if (data.authUrl) {
      window.location.href = data.authUrl;
    }
  }

  const providers = [
    {
      key: "GEMINI",
      title: "Google Gemini Live API",
      desc: "Free-tier native audio bidirectional voice AI (gemini-2.5-flash-native-audio-preview) & Gemini Flash call summaries.",
      mode: String(modes.gemini || "MOCK"),
    },
    {
      key: "TWILIO",
      title: "Twilio Programmable Voice",
      desc: `Inbound/Manual Dialer Media Streams & staff handoff (${
        modes.twilioTrialMode ? "Trial Mode - Verified Numbers Only" : "Standard"
      }).`,
      mode: String(modes.twilio || "MOCK"),
    },
    {
      key: "GOOGLE_CALENDAR",
      title: "Google Calendar & Gmail OAuth",
      desc: "Single OAuth connection for Google Calendar appointment sync and Gmail API call summary emails.",
      mode: String(modes.googleCalendar || "MOCK"),
    },
    {
      key: "GMAIL",
      title: "Email Delivery (Gmail API OAuth)",
      desc: "Sends automated post-call summaries directly through your connected Google OAuth account.",
      mode: String(modes.gmail || "MOCK"),
    },
    {
      key: "WHATSAPP",
      title: "WhatsApp Business Cloud API (Optional)",
      desc: "Optional short call summaries and urgent alerts via Meta WhatsApp Cloud API.",
      mode: String(modes.whatsapp || "MOCK"),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#173D32]">
          Sanctuary Integrations
        </h1>
        <p className="text-sm text-[#78634D]">
          Free-tier &amp; cost-minimized provider connections. Missing credentials run safely in Mock Mode.
        </p>
      </div>

      {msg && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-2 text-sm text-amber-800">
          {msg}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {providers.map((p) => {
          const dbRow = rows.find((r) => r.provider === p.key);
          return (
            <div
              key={p.key}
              className="bg-white rounded-xl border border-stone-200 p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-semibold text-stone-900">{p.title}</h2>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={p.mode} />
                    {dbRow && <StatusBadge status={dbRow.status} />}
                  </div>
                </div>
                <p className="text-xs text-stone-500 mt-1.5">{p.desc}</p>
                {dbRow?.lastError && (
                  <p className="text-xs text-red-600 mt-2">{dbRow.lastError}</p>
                )}
              </div>

              {p.key === "GOOGLE_CALENDAR" && (
                <div>
                  <button
                    onClick={connectGoogle}
                    className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-medium"
                  >
                    Connect Google Calendar & Gmail OAuth
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
