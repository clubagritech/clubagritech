import { askLLM } from "./llm.js";
import { speechToText, textToSpeech } from "./voice.js";
import { findCity, getWeather } from "./weather.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

// اللغات المدعومة (الافتراضي: العربية)
const LANGS = ["en", "ar", "fr"];

// رسالة الخطأ حسب اللغة
const UNAVAILABLE = {
  ar: "الخدمة غير متاحة حالياً، حاول لاحقاً.",
  en: "The service is currently unavailable, please try again later.",
  fr: "Le service est momentanément indisponible, réessayez plus tard.",
};

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS });
    }

    const url = new URL(request.url);
    const langParam = (url.searchParams.get("lang") || "").toLowerCase();
    const lang = LANGS.includes(langParam) ? langParam : "ar";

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

    // بدون q: قدّم صفحة الدردشة وملفاتها (public)
    if (!prompt) {
      return env.ASSETS.fetch(request);
    }

    try {
      // الموقع: من lat/lon فالرابط، ولا من اسم المدينة فالسؤال
      const lat = parseFloat(url.searchParams.get("lat"));
      const lon = parseFloat(url.searchParams.get("lon"));
      const place =
        Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : findCity(prompt);

      let weather = "";
      if (place) {
        try {
          weather = await getWeather(place);
        } catch (err) {
          console.error(err.message);
          weather = "بيانات الطقس ما متوفراش دابا. گولها للمستخدم إلا سول على الطقس، وما تخترعش أرقام.";
        }
      }

      const answer = await askLLM(env, prompt, lang, weather);
      return new Response(answer, {
        headers: { ...CORS, "Content-Type": "text/plain; charset=utf-8" },
      });
    } catch (err) {
      console.error(err.message);
      return new Response(UNAVAILABLE[lang], { status: 500, headers: CORS });
    }
  },
};
