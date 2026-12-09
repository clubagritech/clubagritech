// TTS مجاني للدارجة عبر Hugging Face Space (HAMMALE/speecht5-darija)
// لا يحتاج مفتاحا ولا بطاقة. المدخل لاتيني فقط، لذلك نحول النص أولا.

import { askGroq } from "./providers/groq.js";

const SPACE = "https://hammale-speecht5-darija.hf.space";
// تأكد من الاسم الصحيح من رابط "Use via API" أسفل صفحة الـ Space
const API_NAME = "synthesize_speech";
const MAX_CHARS = 300; // نموذج صغير، النصوص الطويلة تتدهور

const TO_LATIN_PROMPT =
  "حوّل النص الدارجي المغربي التالي إلى كتابة لاتينية (Arabizi) كما يكتبها المغاربة: " +
  "3 للعين، 7 للحاء، 9 للقاف، 5 للخاء، gh للغين، ch للشين، و g للكاف المعقودة. " +
  "اكتب الحروف الصائتة (a, e, i, o, u) لتسهيل النطق. " +
  "أجب بالنص اللاتيني فقط، بلا شرح ولا علامات.";

function clean(text) {
  return String(text)
    .replace(/[*#_`>~]/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_CHARS);
}

async function toLatin(env, text) {
  // إذا كان النص لاتينيا أصلا لا نحتاج تحويلا
  if (!/[\u0600-\u06FF]/.test(text)) return text;
  const out = clean((await askGroq(env, text, TO_LATIN_PROMPT)) || "");
  if (!out) throw new Error("empty transliteration");
  return out;
}

// يقرأ نتيجة SSE من Gradio ويرجع رابط ملف الصوت
function parseAudioUrl(sseText) {
  const lines = sseText.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith("event: complete")) {
      const dataLine = lines[i + 1] || "";
      const payload = JSON.parse(dataLine.replace(/^data:\s*/, ""));
      const audio = payload[0];
      return audio?.url || null;
    }
    if (lines[i].startsWith("event: error")) {
      throw new Error("Space error: " + (lines[i + 1] || ""));
    }
  }
  return null;
}

export async function ttsHF(env, text, voice = "female", speed = 1.0) {
  const input = clean(text);
  if (!input) return new Response("no text", { status: 400 });

  const latin = await toLatin(env, input);

  // 1) إرسال الطلب
  const start = await fetch(`${SPACE}/gradio_api/call/${API_NAME}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data: [latin, voice, speed] }),
  });
  if (!start.ok) return new Response(`HF start ${start.status}`, { status: 502 });
  const { event_id } = await start.json();

  // 2) انتظار النتيجة
  const result = await fetch(`${SPACE}/gradio_api/call/${API_NAME}/${event_id}`);
  if (!result.ok) return new Response(`HF result ${result.status}`, { status: 502 });
  const audioUrl = parseAudioUrl(await result.text());
  if (!audioUrl) return new Response("no audio returned", { status: 502 });

  // 3) جلب الملف وإرجاعه
  const audio = await fetch(audioUrl);
  if (!audio.ok) return new Response(`HF audio ${audio.status}`, { status: 502 });

  return new Response(audio.body, {
    headers: {
      "Content-Type": audio.headers.get("Content-Type") || "audio/wav",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
