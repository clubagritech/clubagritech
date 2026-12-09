// TTS الدارجة عبر Space: HAMMALE/speecht5-darija (SpeechT5 مدرّب على DODa)
//
// علاش الصوت كان متقطع ومنخفض:
//  1) الموديل مدرّب على الدارجة بالحروف اللاتينية (salam, kifach nta?)، والنص العربي كيخرج مشوّش.
//  2) كيتدرّب على جمل قصيرة، والنص الطويل كيتقطع.
//  3) الصوت اللي كيخرج من SpeechT5 ضعيف فـ المستوى (amplitude صغير).
// الحل هنا: تحويل النص للاتينية، تقطيعو لجمل قصيرة، دمج الأجزاء، ورفع المستوى (normalize).

import { askGroq } from "./providers/groq.js";
import { askGemini } from "./providers/gemini.js";
import { askMistral } from "./providers/mistral.js";
import { askOpenRouter } from "./providers/openrouter.js";

const DEFAULT_SPACE = "https://hammale-speecht5-darija.hf.space";
const API_NAME = "synthesize_speech"; // اسم الدالة فـ app.py (api_name الافتراضي)
const MAX_CHARS_PER_CHUNK = 110;
const MAX_CHUNKS = 4;
const PAUSE_MS = 180; // وقفة بين الجمل
const FADE_MS = 10; // fade قصير فـ بداية ونهاية كل جزء (يحيد الطقطقة)
const TARGET_PEAK = 0.9; // مستوى الصوت النهائي
const MAX_GAIN = 6; // سقف التكبير باش ما يتكبرش الضجيج
const CALL_TIMEOUT_MS = 90000;

const TRANSLIT_SYSTEM = `You convert Moroccan Darija written in Arabic script into Moroccan Darija in Latin script (Arabizi), the way it appears in the DODa dataset, so a text-to-speech model can read it aloud.
Rules:
- Use 3 for ع, 7 for ح, 9 for ق, gh for غ, kh for خ, ch for ش, g for گ, 2 for ء.
- Write the short vowels (a, i, o, ou, e) so every word is pronounceable.
- Lowercase. Keep only simple punctuation: . , ? !
- Do not translate, do not add or remove words, do not use Markdown.
- Output only the converted text, nothing else.
Examples:
السلام، كيفاش نتا اليوم؟ => salam, kifach nta lyoum?
السقي بالگطرة مزيان للماطيشة => sski bgetra mzyan lmatisha`;

const PROVIDERS = [askGroq, askGemini, askMistral, askOpenRouter];

async function askAny(env, prompt, system) {
  let lastErr;
  for (const ask of PROVIDERS) {
    try {
      const out = await ask(env, prompt, system);
      if (out && out.trim()) return out.trim();
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("no provider for transliteration");
}

const hasArabic = (s) => /[\u0600-\u06FF]/.test(s);

function cleanLatin(s) {
  return s
    .replace(/[*_`#>"“”«»]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// تقطيع النص لجمل قصيرة (الموديل كيخدم مزيان مع جمل قصيرة)
function splitChunks(text) {
  const sentences = text
    .split(/(?<=[.!?؟…])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const pieces = [];
  for (const s of sentences) {
    if (s.length <= MAX_CHARS_PER_CHUNK) {
      pieces.push(s);
      continue;
    }
    let cur = "";
    for (const w of s.split(/\s+/)) {
      if ((cur + " " + w).trim().length > MAX_CHARS_PER_CHUNK) {
        if (cur) pieces.push(cur);
        cur = w;
      } else {
        cur = (cur + " " + w).trim();
      }
    }
    if (cur) pieces.push(cur);
  }

  const chunks = [];
  for (const p of pieces) {
    const last = chunks[chunks.length - 1];
    if (last && (last + " " + p).length <= MAX_CHARS_PER_CHUNK) {
      chunks[chunks.length - 1] = last + " " + p;
    } else {
      chunks.push(p);
    }
  }
  return chunks.slice(0, MAX_CHUNKS);
}

// قراءة جواب SSE ديال Gradio
function parseSSE(body) {
  let event = "";
  for (const line of body.split("\n")) {
    if (line.startsWith("event:")) {
      event = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      const raw = line.slice(5).trim();
      if (event === "complete") return JSON.parse(raw);
      if (event === "error") throw new Error("space error: " + raw);
    }
  }
  throw new Error("space returned no result");
}

function parseWav(buf) {
  const v = new DataView(buf);
  if (v.byteLength < 44 || v.getUint32(0, false) !== 0x52494646) {
    throw new Error("not a wav file");
  }
  let pos = 12;
  let fmt = null;
  let data = null;
  while (pos + 8 <= v.byteLength) {
    const id = v.getUint32(pos, false);
    const size = v.getUint32(pos + 4, true);
    if (id === 0x666d7420) {
      fmt = {
        format: v.getUint16(pos + 8, true),
        channels: v.getUint16(pos + 10, true),
        rate: v.getUint32(pos + 12, true),
        bits: v.getUint16(pos + 22, true),
      };
    } else if (id === 0x64617461) {
      data = { start: pos + 8, size: Math.min(size, v.byteLength - pos - 8) };
      break;
    }
    pos += 8 + size + (size % 2);
  }
  if (!fmt || !data) throw new Error("invalid wav");
  if (fmt.format !== 1 || fmt.bits !== 16 || fmt.channels !== 1) {
    throw new Error("unsupported wav format");
  }
  const n = Math.floor(data.size / 2);
  const samples = new Int16Array(n);
  for (let i = 0; i < n; i++) samples[i] = v.getInt16(data.start + i * 2, true);
  return { samples, rate: fmt.rate };
}

function toWav(pcm, rate) {
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  const w = (o, s) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  w(0, "RIFF");
  v.setUint32(4, 36 + pcm.length * 2, true);
  w(8, "WAVE");
  w(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, "data");
  v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, pcm[i], true);
  return buf;
}

// دمج الأجزاء + fade + وقفات + رفع مستوى الصوت
function mergeAndNormalize(parts) {
  const rate = parts[0].rate;
  const gap = Math.round((rate * PAUSE_MS) / 1000);
  const fade = Math.max(1, Math.round((rate * FADE_MS) / 1000));

  let total = 0;
  parts.forEach((p, i) => {
    total += p.samples.length + (i ? gap : 0);
  });

  const out = new Float32Array(total);
  let off = 0;
  let peak = 0;

  parts.forEach((p, i) => {
    if (i) off += gap;
    const s = p.samples;
    const n = s.length;
    for (let j = 0; j < n; j++) {
      const f = Math.min(1, j / fade, (n - 1 - j) / fade);
      const x = (s[j] / 32768) * f;
      out[off + j] = x;
      const a = x < 0 ? -x : x;
      if (a > peak) peak = a;
    }
    off += n;
  });

  const gain = peak > 0 ? Math.min(MAX_GAIN, TARGET_PEAK / peak) : 1;
  const pcm = new Int16Array(total);
  for (let i = 0; i < total; i++) {
    const y = Math.round(out[i] * gain * 32767);
    pcm[i] = y > 32767 ? 32767 : y < -32768 ? -32768 : y;
  }
  return toWav(pcm, rate);
}

async function synthChunk(env, text, voice) {
  const base = (env.TTS_SPACE_URL || DEFAULT_SPACE).replace(/\/$/, "");
  const auth = env.HF_TOKEN ? { Authorization: `Bearer ${env.HF_TOKEN}` } : {};

  // الخطوة 1: إرسال الطلب
  const start = await fetch(`${base}/gradio_api/call/${API_NAME}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...auth },
    body: JSON.stringify({ data: [text, voice, 1.0] }), // speed=1.0: بلا resample (كيخرب الصوت)
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  });
  if (!start.ok) throw new Error(`space start ${start.status}`);
  const { event_id } = await start.json();

  // الخطوة 2: انتظار النتيجة
  const stream = await fetch(`${base}/gradio_api/call/${API_NAME}/${event_id}`, {
    headers: auth,
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  });
  if (!stream.ok) throw new Error(`space result ${stream.status}`);
  const result = parseSSE(await stream.text());

  const file = result && result[0];
  if (!file) throw new Error((result && result[1]) || "space returned no audio");

  // الخطوة 3: تحميل ملف الصوت
  const fileUrl = file.url || `${base}/gradio_api/file=${file.path}`;
  const audio = await fetch(fileUrl, {
    headers: auth,
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  });
  if (!audio.ok) throw new Error(`space file ${audio.status}`);
  return parseWav(await audio.arrayBuffer());
}

// نفس الواجهة القديمة: كترجع Response (index.js كيستعمل res.ok / res.body / res.headers)
export async function ttsHF(env, text) {
  const voice = env.TTS_VOICE === "female" ? "female" : "male";

  // 1) النص العربي -> دارجة بالحروف اللاتينية (اللي الموديل مدرّب عليها)
  let latin = text;
  if (hasArabic(text)) {
    latin = cleanLatin(await askAny(env, text, TRANSLIT_SYSTEM));
  }
  if (!latin) throw new Error("empty text for TTS");

  // 2) جمل قصيرة -> تركيب الصوت
  const chunks = splitChunks(latin);
  const parts = await Promise.all(chunks.map((c) => synthChunk(env, c, voice)));

  // 3) دمج + رفع المستوى
  const wav = mergeAndNormalize(parts);

  return new Response(wav, {
    status: 200,
    headers: { "Content-Type": "audio/wav" },
  });
}
