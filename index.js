import { askLLM } from "./llm.js";
import { speechToText, textToSpeech } from "./voice.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS });
    }

    const url = new URL(request.url);

    // تحويل الكلام إلى نص
    if (url.pathname === "/stt" && request.method === "POST") {
      try {
        return new Response(await speechToText(env, request), { headers: CORS });
      } catch (err) {
        console.error(err.message);
        return new Response("تعذر التعرف على الكلام", { status: 502, headers: CORS });
      }
    }

    // تحويل النص إلى صوت
    if (url.pathname === "/tts") {
      const text = (url.searchParams.get("text") || "").trim().slice(0, 600);
      if (!text) return new Response("نص فارغ", { status: 400, headers: CORS });
      try {
        return new Response(await textToSpeech(env, text), {
          headers: { ...CORS, "Content-Type": "audio/mpeg" },
        });
      } catch (err) {
        console.error(err.message);
        return new Response("الصوت غير متاح حالياً", { status: 502, headers: CORS });
      }
    }

    const prompt = (url.searchParams.get("q") || "").slice(0, 500);

    // بدون q: قدّم صفحة الدردشة
    if (!prompt) {
      return env.ASSETS.fetch(request);
    }

    try {
      const answer = await askLLM(env, prompt);
      return new Response(answer, {
        headers: { ...CORS, "Content-Type": "text/plain; charset=utf-8" },
      });
    } catch (err) {
      console.error(err.message);
      return new Response("الخدمة غير متاحة حالياً، حاول لاحقاً.", { status: 500, headers: CORS });
    }
  },
};
