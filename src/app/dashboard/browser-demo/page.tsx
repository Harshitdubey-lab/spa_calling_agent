"use client";

import React, { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Send, Volume2 } from "lucide-react";

function float32ToPcm16kBase64(input: Float32Array, inputSampleRate: number): string {
  const ratio = inputSampleRate / 16000;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const buffer = new ArrayBuffer(outLength * 2);
  const view = new DataView(buffer);

  for (let i = 0; i < outLength; i++) {
    const srcIdx = Math.min(input.length - 1, Math.floor(i * ratio));
    const clamped = Math.max(-1, Math.min(1, input[srcIdx]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function pcm24kBase64ToFloat32(b64: string): Float32Array {
  const binary = atob(b64);
  const len = Math.floor(binary.length / 2);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

export default function BrowserDemoPage() {
  const [connected, setConnected] = useState(false);
  const [micActive, setMicActive] = useState(false);
  const [engineInfo, setEngineInfo] = useState("");
  const [textInput, setTextInput] = useState("");
  const [messages, setMessages] = useState<
    Array<{ role: string; text: string }>
  >([]);
  const [summaryText, setSummaryText] = useState("");
  const [notice, setNotice] = useState("");

  const wsRef = useRef<WebSocket | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextPlayTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);

  function stopPlayback() {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    activeSourcesRef.current = [];
    if (audioCtxRef.current) {
      nextPlayTimeRef.current = audioCtxRef.current.currentTime;
    }
  }

  function playPcm24kChunk(b64: string) {
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    const samples = pcm24kBase64ToFloat32(b64);
    if (samples.length === 0) return;

    const audioBuffer = ctx.createBuffer(1, samples.length, 24000);
    audioBuffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime + 0.02, nextPlayTimeRef.current);
    source.start(startAt);
    nextPlayTimeRef.current = startAt + audioBuffer.duration;
    activeSourcesRef.current.push(source);
    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter(
        (s) => s !== source
      );
    };
  }

  async function startDemo() {
    setNotice("");
    setSummaryText("");
    setMessages([]);

    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${window.location.host}/api/voice/browser-demo`);
    wsRef.current = ws;

    const audioCtx = new AudioContext();
    audioCtxRef.current = audioCtx;
    nextPlayTimeRef.current = audioCtx.currentTime;

    ws.onopen = async () => {
      setConnected(true);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        const source = audioCtx.createMediaStreamSource(stream);
        const processor = audioCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        processor.onaudioprocess = (ev) => {
          if (ws.readyState !== WebSocket.OPEN) return;
          const input = ev.inputBuffer.getChannelData(0);
          const b64 = float32ToPcm16kBase64(input, audioCtx.sampleRate);
          ws.send(JSON.stringify({ type: "audio", data: b64 }));
        };

        source.connect(processor);
        processor.connect(audioCtx.destination);
        setMicActive(true);
      } catch {
        setNotice(
          "Microphone permission unavailable or blocked. You can still test the Gemini Live / Mock session using the text box below."
        );
      }
    };

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === "session_ready") {
        setEngineInfo(`${msg.aiEngine.toUpperCase()} (${msg.model})`);
      } else if (msg.type === "audio" && msg.data) {
        playPcm24kChunk(msg.data);
      } else if (msg.type === "interrupted") {
        stopPlayback();
      } else if (msg.type === "transcript") {
        setMessages((prev) => [...prev, { role: msg.role, text: msg.text }]);
      } else if (msg.type === "tool") {
        setMessages((prev) => [
          ...prev,
          { role: "tool", text: `Executed ${msg.name}` },
        ]);
      } else if (msg.type === "notice" || msg.type === "error") {
        setNotice(msg.message);
      } else if (msg.type === "summary") {
        setSummaryText(msg.summary?.shortSummary || "Summary saved.");
      }
    };

    ws.onclose = () => {
      cleanupAudio();
      setConnected(false);
      setMicActive(false);
    };
  }

  function cleanupAudio() {
    stopPlayback();
    processorRef.current?.disconnect();
    processorRef.current = null;
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
  }

  function endDemo() {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "end" }));
    }
    cleanupAudio();
    setMicActive(false);
  }

  function sendTextTurn(e: React.FormEvent) {
    e.preventDefault();
    if (!textInput.trim() || !wsRef.current) return;
    wsRef.current.send(
      JSON.stringify({ type: "text", text: textInput.trim() })
    );
    setTextInput("");
  }

  useEffect(() => {
    return () => {
      wsRef.current?.close();
      cleanupAudio();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#173D32]">
          Browser Microphone Voice Demo
        </h1>
        <p className="text-sm text-[#78634D]">
          Speak directly into your computer microphone to test the Gemini Live AI receptionist in Hindi, English, or Hinglish—no Twilio or ngrok required.
        </p>
      </div>

      <div className="bg-[#FAF7F1] rounded-3xl border border-[#E6D4B6] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {!connected ? (
              <button
                onClick={startDemo}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-sm font-medium"
              >
                <Mic className="w-4 h-4" />
                Start Browser Voice Demo
              </button>
            ) : (
              <button
                onClick={endDemo}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-medium"
              >
                <MicOff className="w-4 h-4" />
                End Demo & Save Summary
              </button>
            )}

            {micActive && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
                <Volume2 className="w-3.5 h-3.5" />
                Microphone Streaming Live
              </span>
            )}
          </div>

          {engineInfo && (
            <span className="text-xs text-stone-500">
              Engine: <strong>{engineInfo}</strong>
            </span>
          )}
        </div>

        {notice && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-2 text-xs text-amber-900">
            {notice}
          </div>
        )}

        <div className="border border-stone-200 rounded-xl p-4 h-80 overflow-y-auto bg-stone-50 space-y-2">
          {messages.length === 0 ? (
            <p className="text-xs text-stone-500">
              Click &quot;Start Browser Voice Demo&quot; and say: &quot;Kal 5 baje Swedish massage book karna hai&quot; or &quot;What is the price of Hydra Glow Facial?&quot;
            </p>
          ) : (
            messages.map((m, i) => (
              <div
                key={i}
                className={`p-2.5 rounded-lg text-sm max-w-[85%] ${
                  m.role === "user"
                    ? "ml-auto bg-emerald-700 text-white"
                    : m.role === "tool"
                      ? "mx-auto bg-sky-50 text-sky-800 text-xs border border-sky-200"
                      : "bg-white border border-stone-200 text-stone-800"
                }`}
              >
                {m.text}
              </div>
            ))
          )}
        </div>

        {connected && (
          <form onSubmit={sendTextTurn} className="flex gap-2">
            <input
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="Optional: type a message into the active voice session..."
              className="flex-1 px-3 py-2 border border-stone-300 rounded-lg text-sm"
            />
            <button
              type="submit"
              className="px-4 py-2 bg-emerald-700 text-white rounded-lg text-sm font-medium inline-flex items-center gap-1"
            >
              <Send className="w-4 h-4" />
              Send
            </button>
          </form>
        )}

        {summaryText && (
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900">
            <strong>Call Summary Saved & Email Queued:</strong> {summaryText}
          </div>
        )}
      </div>
    </div>
  );
}
