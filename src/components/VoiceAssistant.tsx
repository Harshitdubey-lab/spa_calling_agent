"use client";

import React, { useEffect, useState } from "react";
import { Phone, PhoneOff, ShieldCheck, AlertCircle, Clock } from "lucide-react";
import { CallSummary, type CallSummaryData } from "./CallSummary";
import { StatusBadge } from "./StatusBadge";

interface DialerStatusContext {
  telephonyMode: "LIVE" | "MOCK";
  aiEngine: "gemini" | "mock";
  isTrialMode: boolean;
  allowPaidCalling: boolean;
  fromNumber: string;
  fromNumberValid: boolean;
  fromNumberError: string | null;
  verifiedNumbers: string[];
  ownerEmail: string;
  recentCalls: Array<{
    id: string;
    callSid: string;
    toNumber: string | null;
    status: "ringing" | "connected" | "completed" | "failed";
    startedAt: string;
    durationSeconds: number | null;
    summary: CallSummaryData | null;
    notifications: Array<{ channel: string; status: string; lastError: string | null }>;
  }>;
}

interface ActiveCallState {
  callId: string;
  callSid: string;
  toNumber: string;
  status: "ringing" | "connected" | "completed" | "failed";
  transcript?: Array<{ role: string; text: string; timestamp?: string }>;
  summary?: CallSummaryData | null;
  notifications?: Array<{ channel: string; status: string; lastError: string | null }>;
}

export function VoiceAssistant() {
  const [ctx, setCtx] = useState<DialerStatusContext | null>(null);
  const [phoneNumber, setPhoneNumber] = useState("");
  const [error, setError] = useState("");
  const [calling, setCalling] = useState(false);
  const [activeCall, setActiveCall] = useState<ActiveCallState | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  async function loadStatus() {
    const res = await fetch("/api/dialer/status");
    if (res.ok) {
      setCtx(await res.json());
    }
  }

  useEffect(() => {
    loadStatus();
  }, []);

  const isActiveLive = Boolean(
    activeCall &&
      (activeCall.status === "ringing" || activeCall.status === "connected")
  );

  // Duration timer during active call
  useEffect(() => {
    if (!isActiveLive) return;
    const t = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [isActiveLive]);

  // Poll live status + transcript while active
  useEffect(() => {
    if (!activeCall || !isActiveLive) return;
    const timer = setInterval(async () => {
      const res = await fetch(`/api/dialer/calls/${activeCall.callId}`);
      if (res.ok) {
        const data = await res.json();
        setActiveCall({
          callId: data.callId,
          callSid: data.callSid,
          toNumber: data.toNumber,
          status: data.status,
          transcript: data.transcript || [],
          summary: data.summary,
          notifications: data.notifications,
        });
        if (data.status === "completed" || data.status === "failed") {
          loadStatus();
        }
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [activeCall, isActiveLive]);

  async function handleCallNow(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    const cleaned = phoneNumber.replace(/[\s()-]/g, "").trim();
    if (!/^\+[1-9]\d{6,14}$/.test(cleaned)) {
      setError(
        "Enter a valid E.164 phone number with country code (e.g. +919876543210)."
      );
      return;
    }

    setCalling(true);
    setElapsedSec(0);
    try {
      const res = await fetch("/api/dialer/call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phoneNumber: cleaned }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Unable to initiate call.");
        setCalling(false);
        return;
      }
      setActiveCall({
        callId: data.callId,
        callSid: data.callSid,
        toNumber: data.toNumber,
        status: data.status,
        transcript: [],
      });
      loadStatus();
    } catch {
      setError("Network error while dialing.");
    } finally {
      setCalling(false);
    }
  }

  async function handleHangUp() {
    if (!activeCall) return;
    setError("");
    const res = await fetch("/api/dialer/hangup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callId: activeCall.callId }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to hang up.");
      return;
    }
    setActiveCall((prev) =>
      prev
        ? {
            ...prev,
            status: "completed",
            summary: data.summary,
          }
        : null
    );
    loadStatus();
  }

  const formatTimer = (sec: number) =>
    `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;

  return (
    <div className="space-y-6">
      {/* Connection & Trial Protection Bar */}
      {ctx && (
        <div className="bg-[#FAF7F1] rounded-3xl border border-[#E6D4B6] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 text-[#173D32]">
            <ShieldCheck className="w-4 h-4 text-[#454D29] shrink-0" />
            <span>
              Twilio: <strong>{ctx.telephonyMode}</strong> · AI:{" "}
              <strong>{ctx.aiEngine.toUpperCase()}</strong> ·{" "}
              {ctx.isTrialMode
                ? "Trial Mode (Verified Numbers Only, 10-min cap)"
                : ctx.allowPaidCalling
                  ? "Paid Calling Approved"
                  : "Paid Calling Blocked (ALLOW_PAID_CALLING=false)"}
            </span>
          </div>
          <div className="text-[#78634D]">
            Owner Summary Email: <strong>{ctx.ownerEmail}</strong>
          </div>
        </div>
      )}

      {ctx && !ctx.fromNumberValid && (
        <div className="rounded-3xl bg-[#E6D4B6]/50 border border-[#B79B62] p-4 text-xs text-[#173D32] flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-[#78634D] shrink-0 mt-0.5" />
          <div>
            <strong>Twilio Caller ID Notice:</strong> {ctx.fromNumberError}
          </div>
        </div>
      )}

      {/* Main Voice Assistant Card with Subtle Waveform */}
      <div className="bg-[#FAF7F1] rounded-3xl border border-[#E6D4B6] p-6 sm:p-8 shadow-sm space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E6D4B6]/70 pb-5">
          <div className="flex items-center gap-4">
            {/* Subtle Animated Audio Waveform */}
            <div
              className="flex items-center gap-1 h-10 px-3 rounded-2xl bg-[#173D32] text-[#E6D4B6]"
              aria-hidden="true"
            >
              {[0.5, 0.9, 0.6, 1, 0.7, 0.85, 0.45].map((h, i) => (
                <span
                  key={i}
                  style={{
                    height: `${Math.round(h * 24)}px`,
                    animationDelay: `${i * 0.12}s`,
                  }}
                  className={`w-1 rounded-full bg-[#E6D4B6] ${
                    isActiveLive ? "animate-wave-bar" : "opacity-45"
                  }`}
                />
              ))}
            </div>
            <div>
              <h2 className="font-serif text-2xl font-semibold text-[#173D32]">
                Manual AI Voice Concierge
              </h2>
              <p className="text-xs text-[#78634D]">
                Calls only the E.164 number you enter below when you click Call Now.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {activeCall && <StatusBadge status={activeCall.status} />}
            <span className="inline-flex items-center gap-1.5 text-xs font-mono text-[#78634D]">
              <Clock className="w-3.5 h-3.5 text-[#B79B62]" />
              {formatTimer(elapsedSec)}
            </span>
          </div>
        </div>

        <form
          onSubmit={handleCallNow}
          className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end"
        >
          <div className="flex-1">
            <label className="block text-xs uppercase tracking-wider text-[#78634D] mb-1.5">
              Destination Phone Number (Country Code + Number)
            </label>
            <input
              type="tel"
              required
              disabled={isActiveLive}
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="+919876543210"
              className="w-full px-4 py-3 rounded-full bg-white border border-[#E6D4B6] text-sm font-mono text-[#173D32] focus:outline-none focus:ring-2 focus:ring-[#454D29]"
            />
          </div>

          <button
            type="submit"
            disabled={calling || isActiveLive}
            className="inline-flex items-center justify-center gap-2 px-7 py-3 rounded-full bg-[#454D29] hover:bg-[#173D32] disabled:opacity-50 text-[#F5F1E8] text-xs font-semibold uppercase tracking-wider transition"
          >
            <Phone className="w-4 h-4" />
            {calling ? "Connecting..." : "Call Now"}
          </button>

          <button
            type="button"
            disabled={!isActiveLive}
            onClick={handleHangUp}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-red-700 hover:bg-red-800 disabled:opacity-40 text-white text-xs font-semibold uppercase tracking-wider transition"
          >
            <PhoneOff className="w-4 h-4" />
            Hang Up
          </button>
        </form>

        {ctx?.isTrialMode && ctx.verifiedNumbers.length > 0 && (
          <div className="text-xs text-[#78634D] flex flex-wrap items-center gap-2">
            <span>Verified Trial Numbers:</span>
            {ctx.verifiedNumbers.map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => setPhoneNumber(num)}
                className="px-3 py-1 rounded-full bg-[#F5F1E8] hover:bg-[#E6D4B6]/60 border border-[#E6D4B6] font-mono text-[#173D32]"
              >
                {num}
              </button>
            ))}
          </div>
        )}

        {error && (
          <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}

        {/* Transcript + Summary Grid */}
        {activeCall && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
            <div className="bg-white rounded-2xl border border-[#E6D4B6] p-4 space-y-2">
              <div className="text-xs uppercase tracking-wider text-[#78634D] font-semibold">
                Live Transcript ({activeCall.toNumber})
              </div>
              <div className="h-44 overflow-y-auto space-y-2 text-xs">
                {!activeCall.transcript || activeCall.transcript.length === 0 ? (
                  <p className="text-[#78634D]">
                    Waiting for speech turns on CallSid {activeCall.callSid}...
                  </p>
                ) : (
                  activeCall.transcript.map((t, i) => (
                    <div key={i}>
                      <span className="font-semibold uppercase text-[#454D29] mr-1.5">
                        {t.role}:
                      </span>
                      <span className="text-[#173D32]">{t.text}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {activeCall.summary ? (
              <CallSummary
                summary={activeCall.summary}
                notifications={activeCall.notifications}
              />
            ) : (
              <div className="bg-white rounded-2xl border border-[#E6D4B6] p-4 flex items-center justify-center text-xs text-[#78634D]">
                Structured summary &amp; booking result will appear here when the call completes.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Recent Manual Calls */}
      <div className="bg-[#FAF7F1] rounded-3xl border border-[#E6D4B6] p-6 space-y-4">
        <h3 className="font-serif text-xl font-semibold text-[#173D32]">
          Recent Manual Dialer Sessions
        </h3>
        {!ctx || ctx.recentCalls.length === 0 ? (
          <p className="text-sm text-[#78634D]">No manual calls placed yet.</p>
        ) : (
          <div className="space-y-3">
            {ctx.recentCalls.map((c) => (
              <div
                key={c.id}
                className="p-4 rounded-2xl bg-white border border-[#E6D4B6]/80 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono font-semibold text-sm text-[#173D32]">
                      {c.toNumber}
                    </span>
                    <StatusBadge status={c.status} />
                  </div>
                  <span className="text-xs text-[#78634D]">
                    {new Date(c.startedAt).toLocaleString()} ·{" "}
                    {c.durationSeconds ?? 0}s
                  </span>
                </div>
                {c.summary && (
                  <CallSummary
                    summary={c.summary}
                    notifications={c.notifications}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
