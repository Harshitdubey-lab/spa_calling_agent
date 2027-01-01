"use client";

import React from "react";
import { VoiceAssistant } from "@/components/VoiceAssistant";

export default function ManualDialerPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#173D32]">
          AI Voice Assistant &amp; Manual Dialer
        </h1>
        <p className="text-sm text-[#78634D] mt-1">
          Initiate a supervised Gemini AI voice call to a verified destination number, view live transcripts, and deliver post-call owner summaries.
        </p>
      </div>

      <VoiceAssistant />
    </div>
  );
}
