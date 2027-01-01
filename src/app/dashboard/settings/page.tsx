"use client";

import React, { useEffect, useState } from "react";
import { Send } from "lucide-react";

interface SpaProfile {
  name: string;
  address: string;
  phone: string;
  email: string;
  ownerEmail: string;
  timezone: string;
  currency: string;
  cancellationPolicy: string;
  escalationPhone: string | null;
  preferredGreeting: string;
  agentLanguage: string;
  agentVoice: string;
  agentSpeakingStyle: string;
  rawAudioRecordingEnabled: boolean;
  dataRetentionDays: number;
  outboundEnabled: boolean;
}

export default function SettingsPage() {
  const [spa, setSpa] = useState<SpaProfile | null>(null);
  const [savedMsg, setSavedMsg] = useState("");

  // Test call simulator state
  const [simCallId, setSimCallId] = useState<string | null>(null);
  const [simInput, setSimInput] = useState("");
  const [simMessages, setSimMessages] = useState<
    Array<{ role: string; text: string }>
  >([]);
  const [simBusy, setSimBusy] = useState(false);

  async function load() {
    const res = await fetch("/api/spa/profile");
    if (res.ok) {
      const data = await res.json();
      setSpa(data.spa);
      if (data.spa && simMessages.length === 0) {
        setSimMessages([
          { role: "assistant", text: data.spa.preferredGreeting },
        ]);
      }
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!spa) return;
    setSavedMsg("");
    const res = await fetch("/api/spa/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: spa.name,
        address: spa.address,
        phone: spa.phone,
        email: spa.email,
        ownerEmail: spa.ownerEmail,
        timezone: spa.timezone,
        currency: spa.currency,
        cancellationPolicy: spa.cancellationPolicy,
        escalationPhone: spa.escalationPhone || "",
        preferredGreeting: spa.preferredGreeting,
        agentLanguage: spa.agentLanguage,
        agentVoice: spa.agentVoice,
        agentSpeakingStyle: spa.agentSpeakingStyle,
        rawAudioRecordingEnabled: spa.rawAudioRecordingEnabled,
        dataRetentionDays: Number(spa.dataRetentionDays),
        outboundEnabled: spa.outboundEnabled,
      }),
    });
    if (res.ok) {
      setSavedMsg("Settings saved. Active for all upcoming calls.");
    }
  }

  async function sendSimulatorTurn(e: React.FormEvent) {
    e.preventDefault();
    if (!simInput.trim() || simBusy) return;
    const text = simInput.trim();
    setSimInput("");
    setSimMessages((prev) => [...prev, { role: "user", text }]);
    setSimBusy(true);

    const res = await fetch("/api/spa/simulator/turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        callId: simCallId || undefined,
        callerPhone: "+919820005566",
        message: text,
      }),
    });

    if (res.ok) {
      const data = await res.json();
      setSimCallId(data.callId);
      setSimMessages((prev) => [
        ...prev,
        { role: "assistant", text: data.reply },
      ]);
    }
    setSimBusy(false);
  }

  async function endSimulatedCall() {
    if (!simCallId) return;
    const res = await fetch("/api/spa/simulator/end", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callId: simCallId }),
    });
    if (res.ok) {
      setSimMessages((prev) => [
        ...prev,
        {
          role: "system",
          text: "Call completed. Structured summary saved and owner notification queued.",
        },
      ]);
      setSimCallId(null);
    }
  }

  if (!spa) return <div className="text-sm text-stone-500">Loading settings...</div>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#173D32]">
          AI Agent Settings &amp; Test Concierge
        </h1>
        <p className="text-sm text-[#78634D]">
          Configure spa business details, AI greeting, voice, escalation rules, and test Hindi/English/Hinglish conversations locally.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleSave}
          className="bg-white rounded-xl border border-stone-200 p-5 space-y-4"
        >
          <h2 className="font-semibold text-stone-900">
            Receptionist & Business Configuration
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">
                Spa Name
              </label>
              <input
                value={spa.name}
                onChange={(e) => setSpa({ ...spa, name: e.target.value })}
                className="w-full px-3 py-1.5 border border-stone-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">
                Time Zone
              </label>
              <input
                value={spa.timezone}
                onChange={(e) => setSpa({ ...spa, timezone: e.target.value })}
                className="w-full px-3 py-1.5 border border-stone-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">
                Owner Summary Email
              </label>
              <input
                type="email"
                value={spa.ownerEmail}
                onChange={(e) => setSpa({ ...spa, ownerEmail: e.target.value })}
                className="w-full px-3 py-1.5 border border-stone-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">
                Staff Escalation Phone
              </label>
              <input
                value={spa.escalationPhone || ""}
                onChange={(e) =>
                  setSpa({ ...spa, escalationPhone: e.target.value })
                }
                className="w-full px-3 py-1.5 border border-stone-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">
                Default Language
              </label>
              <select
                value={spa.agentLanguage}
                onChange={(e) =>
                  setSpa({ ...spa, agentLanguage: e.target.value })
                }
                className="w-full px-3 py-1.5 border border-stone-300 rounded-lg bg-white"
              >
                <option value="hinglish">Hinglish (Hindi + English)</option>
                <option value="hindi">Hindi</option>
                <option value="english">English</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">
                Gemini Live Voice
              </label>
              <select
                value={spa.agentVoice}
                onChange={(e) => setSpa({ ...spa, agentVoice: e.target.value })}
                className="w-full px-3 py-1.5 border border-stone-300 rounded-lg bg-white"
              >
                <option value="coral">Aoede (Warm Female)</option>
                <option value="alloy">Puck (Friendly)</option>
                <option value="sage">Kore (Calm)</option>
                <option value="verse">Charon (Deep)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-600 mb-1">
              Preferred Opening Greeting
            </label>
            <textarea
              rows={3}
              value={spa.preferredGreeting}
              onChange={(e) =>
                setSpa({ ...spa, preferredGreeting: e.target.value })
              }
              className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-600 mb-1">
              Cancellation Policy
            </label>
            <textarea
              rows={2}
              value={spa.cancellationPolicy}
              onChange={(e) =>
                setSpa({ ...spa, cancellationPolicy: e.target.value })
              }
              className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
            />
          </div>

          <div className="flex flex-col gap-2 text-xs text-stone-700">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={spa.rawAudioRecordingEnabled}
                onChange={(e) =>
                  setSpa({
                    ...spa,
                    rawAudioRecordingEnabled: e.target.checked,
                  })
                }
              />
              Enable caller recording disclosure notice (raw audio off by default)
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={spa.outboundEnabled}
                onChange={(e) =>
                  setSpa({ ...spa, outboundEnabled: e.target.checked })
                }
              />
              Enable staff-approved outbound reminder calls (respects quiet hours & opt-out)
            </label>
          </div>

          {savedMsg && (
            <div className="text-xs text-emerald-700 font-medium">{savedMsg}</div>
          )}

          <button
            type="submit"
            className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-sm font-medium"
          >
            Save Configuration
          </button>
        </form>

        {/* Local Test Conversation Simulator */}
        <div className="bg-white rounded-xl border border-stone-200 p-5 flex flex-col h-[560px]">
          <div className="flex items-center justify-between border-b border-stone-100 pb-3 mb-3">
            <div>
              <h2 className="font-semibold text-stone-900">
                Test Conversation Simulator
              </h2>
              <p className="text-xs text-stone-500">
                Try: &quot;Kal 5 baje full body massage book karna hai&quot;
              </p>
            </div>
            {simCallId && (
              <button
                onClick={endSimulatedCall}
                className="px-3 py-1 bg-amber-600 text-white rounded-lg text-xs font-medium"
              >
                End Call & Summarize
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto space-y-3 pr-1">
            {simMessages.map((m, i) => (
              <div
                key={i}
                className={`p-3 rounded-lg text-sm max-w-[85%] ${
                  m.role === "user"
                    ? "ml-auto bg-emerald-700 text-white"
                    : m.role === "system"
                      ? "mx-auto bg-amber-50 text-amber-800 text-xs border border-amber-200"
                      : "bg-stone-100 text-stone-800"
                }`}
              >
                {m.text}
              </div>
            ))}
          </div>

          <form onSubmit={sendSimulatorTurn} className="pt-3 flex gap-2">
            <input
              value={simInput}
              onChange={(e) => setSimInput(e.target.value)}
              placeholder="Type customer message in Hindi, English, or Hinglish..."
              className="flex-1 px-3 py-2 border border-stone-300 rounded-lg text-sm"
            />
            <button
              type="submit"
              disabled={simBusy}
              className="px-4 py-2 bg-emerald-700 text-white rounded-lg text-sm font-medium inline-flex items-center gap-1"
            >
              <Send className="w-4 h-4" />
              Send
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
