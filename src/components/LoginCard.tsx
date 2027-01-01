"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Lock, Mail, User, Sparkles } from "lucide-react";
import { LotusLogo } from "./LotusLogo";

export function LoginCard({
  spaName = "Serenity Wellness & Ayurveda Spa",
}: {
  spaName?: string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("owner@serenityspa.example");
  const [password, setPassword] = useState("OwnerPass123!");
  const [name, setName] = useState("");
  const [newSpaName, setNewSpaName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [appleEnabled, setAppleEnabled] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch("/api/auth/providers")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setGoogleEnabled(Boolean(d.googleEnabled));
          setAppleEnabled(Boolean(d.appleEnabled));
        }
      })
      .catch(() => {});
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const endpoint =
        mode === "signin" ? "/api/auth/login" : "/api/auth/register";
      const body =
        mode === "signin"
          ? { email, password, rememberMe }
          : { name, spaName: newSpaName, email, password };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Authentication failed");
        setLoading(false);
        return;
      }
      router.push("/dashboard");
    } catch {
      setError("Network error while connecting to server.");
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-md rounded-[28px] bg-[#F5F1E8]/80 backdrop-blur-xl border border-[#E6D4B6]/80 shadow-2xl p-7 sm:p-9 text-[#173D32] animate-fade-in-up">
      {/* Lotus Logo & Brand Header */}
      <div className="text-center mb-6">
        <div className="w-16 h-16 mx-auto rounded-full bg-[#454D29]/10 border border-[#B79B62]/60 flex items-center justify-center text-[#454D29] mb-3">
          <LotusLogo className="w-9 h-9" />
        </div>
        <h1 className="font-serif text-3xl font-semibold text-[#173D32] tracking-wide">
          {spaName}
        </h1>
        <p className="text-xs uppercase tracking-[0.2em] text-[#78634D] mt-1">
          Wellness Sanctuary &amp; AI Concierge
        </p>
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-2 p-1 rounded-full bg-[#E6D4B6]/50 border border-[#E6D4B6] mb-5 text-xs font-semibold">
        <button
          type="button"
          onClick={() => {
            setMode("signin");
            setError("");
          }}
          className={`py-2 rounded-full transition ${
            mode === "signin"
              ? "bg-[#454D29] text-[#F5F1E8] shadow-xs"
              : "text-[#78634D] hover:text-[#173D32]"
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("signup");
            setEmail("");
            setPassword("");
            setError("");
          }}
          className={`py-2 rounded-full transition ${
            mode === "signup"
              ? "bg-[#454D29] text-[#F5F1E8] shadow-xs"
              : "text-[#78634D] hover:text-[#173D32]"
          }`}
        >
          Create Spa Account
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {mode === "signup" && (
          <>
            <div>
              <label className="block text-xs uppercase tracking-wider text-[#78634D] mb-1">
                Your Name
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-[#78634D] absolute left-4 top-3.5" />
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ananya Sharma"
                  className="w-full pl-11 pr-4 py-3 rounded-full bg-white/85 border border-[#E6D4B6] text-sm text-[#173D32] focus:outline-none focus:ring-2 focus:ring-[#454D29]"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs uppercase tracking-wider text-[#78634D] mb-1">
                Spa Name
              </label>
              <div className="relative">
                <Sparkles className="w-4 h-4 text-[#78634D] absolute left-4 top-3.5" />
                <input
                  required
                  value={newSpaName}
                  onChange={(e) => setNewSpaName(e.target.value)}
                  placeholder="Lotus Ayurveda Retreat"
                  className="w-full pl-11 pr-4 py-3 rounded-full bg-white/85 border border-[#E6D4B6] text-sm text-[#173D32] focus:outline-none focus:ring-2 focus:ring-[#454D29]"
                />
              </div>
            </div>
          </>
        )}

        <div>
          <label className="block text-xs uppercase tracking-wider text-[#78634D] mb-1">
            Email Address
          </label>
          <div className="relative">
            <Mail className="w-4 h-4 text-[#78634D] absolute left-4 top-3.5" />
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@serenityspa.example"
              className="w-full pl-11 pr-4 py-3 rounded-full bg-white/85 border border-[#E6D4B6] text-sm text-[#173D32] focus:outline-none focus:ring-2 focus:ring-[#454D29]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs uppercase tracking-wider text-[#78634D] mb-1">
            Password
          </label>
          <div className="relative">
            <Lock className="w-4 h-4 text-[#78634D] absolute left-4 top-3.5" />
            <input
              type={showPassword ? "text" : "password"}
              required
              minLength={mode === "signup" ? 8 : 6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full pl-11 pr-11 py-3 rounded-full bg-white/85 border border-[#E6D4B6] text-sm text-[#173D32] focus:outline-none focus:ring-2 focus:ring-[#454D29]"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-4 top-3.5 text-[#78634D] hover:text-[#173D32]"
            >
              {showPassword ? (
                <EyeOff className="w-4 h-4" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {mode === "signin" && (
          <div className="flex items-center justify-between text-xs text-[#78634D] px-1">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="accent-[#454D29] rounded"
              />
              Remember me
            </label>
            <button
              type="button"
              onClick={() => setForgotOpen((v) => !v)}
              className="hover:text-[#173D32] underline underline-offset-2"
            >
              Forgot password?
            </button>
          </div>
        )}

        {forgotOpen && (
          <div className="rounded-2xl bg-[#E6D4B6]/50 border border-[#B79B62]/50 p-3 text-xs text-[#173D32]">
            Password resets are managed securely by your Spa Owner or system
            administrator via server CLI (`prisma/seed.ts` or database admin).
          </div>
        )}

        {error && (
          <div className="rounded-2xl bg-red-50/95 border border-red-200 px-4 py-2.5 text-xs text-red-800">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full py-3.5 px-6 rounded-full bg-[#454D29] hover:bg-[#173D32] disabled:opacity-60 text-[#F5F1E8] font-semibold text-sm tracking-wider uppercase transition shadow-md"
        >
          {loading
            ? "Please wait..."
            : mode === "signin"
              ? "Sign In"
              : "Create Sanctuary Account"}
        </button>
      </form>

      {/* Only render OAuth sign-in buttons when actually configured */}
      {(googleEnabled || appleEnabled) && (
        <div className="mt-5 pt-4 border-t border-[#E6D4B6] space-y-2">
          {googleEnabled && (
            <a
              href="/api/integrations/google/connect?redirect=true"
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-full bg-white/90 border border-[#E6D4B6] text-xs font-medium text-[#173D32] hover:bg-white transition"
            >
              Continue with Google
            </a>
          )}
        </div>
      )}

      <div className="mt-5 pt-4 border-t border-[#E6D4B6]/70 text-[11px] text-[#78634D] text-center space-y-1">
        <p>
          Demo Owner: <span className="font-mono">owner@serenityspa.example</span>{" "}
          / <span className="font-mono">OwnerPass123!</span>
        </p>
      </div>
    </div>
  );
}
