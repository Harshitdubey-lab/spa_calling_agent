// G.711 mu-law <-> Linear PCM16 codec and 8kHz / 16kHz / 24kHz resamplers
// Used to bridge Twilio Media Streams (8kHz audio/pcmu) with Gemini Live API (16kHz in / 24kHz out).

const ULAW_BIAS = 0x84;
const ULAW_CLIP = 32635;

const ULAW_EXP_LUT = [
  0, 0, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3,
  4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4,
  5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5,
  5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5,
  6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6,
  6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6,
  6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6,
  6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6,
  7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7,
  7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7,
  7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7,
  7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7,
  7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7,
  7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7,
  7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7,
  7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7,
];

export function ulawByteToPcm16(uVal: number): number {
  const flipped = ~uVal & 0xff;
  const sign = flipped & 0x80;
  const exponent = (flipped >> 4) & 0x07;
  const mantissa = flipped & 0x0f;
  let sample = ((mantissa << 3) + ULAW_BIAS) << exponent;
  sample -= ULAW_BIAS;
  return sign !== 0 ? -sample : sample;
}

export function pcm16ToUlawByte(pcmVal: number): number {
  let sample = Math.max(-32768, Math.min(32767, pcmVal | 0));
  const sign = sample < 0 ? 0x80 : 0;
  if (sample < 0) sample = -sample;
  if (sample > ULAW_CLIP) sample = ULAW_CLIP;
  sample += ULAW_BIAS;
  const exponent = ULAW_EXP_LUT[(sample >> 7) & 0xff];
  const mantissa = (sample >> (exponent + 3)) & 0x0f;
  return ~(sign | (exponent << 4) | mantissa) & 0xff;
}

export function ulaw8kBase64ToPcm16kBase64(ulawB64: string): string {
  const ulawBytes = Buffer.from(ulawB64, "base64");
  if (ulawBytes.length === 0) return "";

  const pcm8k = new Int16Array(ulawBytes.length);
  for (let i = 0; i < ulawBytes.length; i++) {
    pcm8k[i] = ulawByteToPcm16(ulawBytes[i]);
  }

  // Linearly interpolate 8 kHz -> 16 kHz (2x)
  const pcm16k = Buffer.allocUnsafe(ulawBytes.length * 2 * 2);
  for (let i = 0; i < pcm8k.length; i++) {
    const curr = pcm8k[i];
    const next = i + 1 < pcm8k.length ? pcm8k[i + 1] : curr;
    const mid = Math.round((curr + next) / 2);
    pcm16k.writeInt16LE(curr, i * 4);
    pcm16k.writeInt16LE(mid, i * 4 + 2);
  }

  return pcm16k.toString("base64");
}

export function pcm24kBase64ToUlaw8kBase64(pcm24kB64: string): string {
  const pcmBuf = Buffer.from(pcm24kB64, "base64");
  const sampleCount = Math.floor(pcmBuf.length / 2);
  if (sampleCount === 0) return "";

  // Downsample 24 kHz -> 8 kHz (3:1 with 3-sample averaging filter)
  const outLen = Math.max(1, Math.floor(sampleCount / 3));
  const ulawOut = Buffer.allocUnsafe(outLen);

  for (let i = 0; i < outLen; i++) {
    const idx = i * 3;
    const s0 = pcmBuf.readInt16LE(idx * 2);
    const s1 = idx + 1 < sampleCount ? pcmBuf.readInt16LE((idx + 1) * 2) : s0;
    const s2 = idx + 2 < sampleCount ? pcmBuf.readInt16LE((idx + 2) * 2) : s1;
    const avg = Math.round((s0 + s1 + s2) / 3);
    ulawOut[i] = pcm16ToUlawByte(avg);
  }

  return ulawOut.toString("base64");
}
