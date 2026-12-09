import { askLLM } from "./llm.js";
import { speechToText, textToSpeech } from "./voice.js";
import { ttsHF } from "./tts-hf.js";
import { findCity, getWeather } from "./weather.js";
import { getVegetation } from "./vegetation.js";
import { searchAgroWiki, getImage } from "./agrowiki.js";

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

// مدة بقاء وضع المؤسسين مفعّل بعد إرسال الكود (ثواني)
const CREATOR_SESSION_SECONDS = 2 * 60 * 60;

// تحويل نتائج AgroWiki إلى نص يفهمه النموذج
function formatWiki(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return "";
  return (
    "معطيات من موسوعة AgroWiki:\n" +
    JSON.stringify(rows).slice(0, 3000)
  );
}

// =========================================
// وضع المؤسسين: كوكي موقّع (HMAC) باش الوضع يبقى مفعّل
// بلا ما الكود يتعاود يتبعت فـ الرابط
// =========================================
async function hmacHex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return [...new Uint8Array(sig)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function makeCreatorToken(env) {
  const exp = String(Date.now() + CREATOR_SESSION_SECONDS * 1000);
  return `${exp}.${await hmacHex(env.CREATOR_CODE, exp)}`;
}

async function verifyCreatorToken(env, token) {
  if (!env.CREATOR_CODE || !token) return false;
  const [exp, sig] = token.split(".");
  if (!exp || !sig || !(Number(exp) > Date.now())) return false;
  const expected = await hmacHex(env.CREATOR_CODE, exp);
  if (sig.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) {
    diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

function getCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return "";
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS });
    }

    const url = new URL(request.url);

    const langParam = (url.searchParams.get("lang") || "").toLowerCase();
    const lang = LANGS.includes(langParam) ? langParam : "ar";

    // =========================================
    // 1. MODIS VEGETATION API
    // =========================================
    if (url.pathname === "/vegetation" && request.method === "GET") {
      const lat = Number(url.searchParams.get("lat"));
      const lon = Number(url.searchParams.get("lon"));

      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lon) ||
        lat < -90 ||
        lat > 90 ||
        lon < -180 ||
        lon > 180
      ) {
        return Response.json(
          { error: "Invalid coordinates" },
          { status: 400, headers: CORS }
        );
      }

      try {
        const vegetation = await getVegetation({ lat, lon, env });

        return Response.json(vegetation, {
          headers: {
            ...CORS,
            "Content-Type": "application/json; charset=utf-8",
          },
        });
      } catch (err) {
        console.error("MODIS error:", err.message);

        return Response.json(
          {
            error: "Vegetation data unavailable",
            source: "NASA MODIS MOD13Q1 V061",
          },
          { status: 502, headers: CORS }
        );
      }
    }

    // =========================================
    // 2. SPEECH TO TEXT
    // =========================================
    if (url.pathname === "/stt" && request.method === "POST") {
      try {
        return new Response(await speechToText(env, request), {
          headers: {
            ...CORS,
            "Content-Type": "text/plain; charset=utf-8",
          },
        });
      } catch (err) {
        console.error("STT error:", err.message);

        return new Response("تعذر التعرف على الكلام", {
          status: 502,
          headers: CORS,
        });
      }
    }

    // =========================================
    // 3. TEXT TO SPEECH
    //    الدارجة (ar): Hugging Face أولا، ثم الاحتياطي (voice.js)
    //    باقي اللغات: voice.js مباشرة
    // =========================================
    if (url.pathname === "/tts" && request.method === "GET") {
      const text = (url.searchParams.get("text") || "")
        // إزالة صور Markdown التي يضيفها الوكيل حتى لا تُقرأ بالصوت
        .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
        .trim()
        .slice(0, 600);

      if (!text) {
        return new Response("نص فارغ", {
          status: 400,
          headers: CORS,
        });
      }

      // المحاولة 1: صوت الدارجة المجاني
      if (lang === "ar") {
        try {
          const res = await ttsHF(env, text);

          if (res.ok) {
            return new Response(res.body, {
              headers: {
                ...CORS,
                "Content-Type": res.headers.get("Content-Type") || "audio/wav",
                "Cache-Control": "public, max-age=86400",
              },
            });
          }

          console.error("HF TTS status:", res.status);
        } catch (err) {
          console.error("HF TTS error:", err.message);
        }
      }

      // المحاولة 2: الاحتياطي (الصوت القديم)
      try {
        return new Response(await textToSpeech(env, text), {
          headers: {
            ...CORS,
            "Content-Type": "audio/mpeg",
          },
        });
      } catch (err) {
        console.error("TTS error:", err.message);

        return new Response("الصوت غير متاح حالياً", {
          status: 502,
          headers: CORS,
        });
      }
    }

    // =========================================
    // 4. MAIN AI CHAT
    // =========================================
    const rawPrompt = (url.searchParams.get("q") || "").slice(0, 500);

    // بدون سؤال: عرض الواجهة وملفات public
    if (!rawPrompt) {
      return env.ASSETS.fetch(request);
    }

    try {
      // وضع المؤسسين:
      //  "first"  = الكود وصل فـ هاد الرسالة (تحية + شكر)
      //  "active" = الكوكي الموقّع صحيح (كمل الحوار بلا تحية)
      const code = env.CREATOR_CODE;
      const codeSent = Boolean(code) && rawPrompt.includes(code);
      const cookieOk =
        !codeSent &&
        (await verifyCreatorToken(env, getCookie(request, "creator")));
      const creator = codeSent ? "first" : cookieOk ? "active" : null;

      // السؤال بلا الكود، وهو اللي كيمشي للطقس و AgroWiki والنموذج
      const prompt = codeSent
        ? rawPrompt.split(code).join(" ").trim() || "سلام"
        : rawPrompt;

      // تحديد الموقع من الإحداثيات أو اسم المدينة
      const lat = Number(url.searchParams.get("lat"));
      const lon = Number(url.searchParams.get("lon"));

      const validCoordinates =
        Number.isFinite(lat) &&
        Number.isFinite(lon) &&
        lat >= -90 &&
        lat <= 90 &&
        lon >= -180 &&
        lon <= 180;

      const place = validCoordinates ? { lat, lon } : findCity(prompt);

      // =========================================
      // 5. WEATHER ENGINE
      // =========================================
      let weather = "";

      if (place) {
        try {
          weather = await getWeather(place);
        } catch (err) {
          console.error("Weather error:", err.message);

          weather =
            "بيانات الطقس غير متوفرة حالياً. لا تخترع أرقاماً أو توقعات جوية.";
        }
      }

      // =========================================
      // 6. AGROWIKI (الموسوعة الزراعية المغربية)
      // =========================================
      let wiki = "";
      let images = [];

      try {
        const rows = await searchAgroWiki(env, prompt);
        wiki = formatWiki(rows);
        images = [
          ...new Set(rows.map((r) => getImage(env, r)).filter(Boolean)),
        ].slice(0, 3);
      } catch (err) {
        console.error("AgroWiki error:", err.message);
      }

      // =========================================
      // 7. LLM ENGINE
      // =========================================
      let answer = await askLLM(env, prompt, lang, weather, wiki, creator);

      // إضافة صور AgroWiki في آخر الجواب
      if (images.length) {
        answer += "\n\n" + images.map((u) => `![AgroWiki](${u})`).join("\n");
      }

      const headers = {
        ...CORS,
        "Content-Type": "text/plain; charset=utf-8",
      };

      if (creator) headers["Cache-Control"] = "no-store";

      // الكود تحقق: نفعّلو الوضع بكوكي موقّع (HttpOnly) لمدة ساعتين
      if (codeSent) {
        const token = await makeCreatorToken(env);
        headers["Set-Cookie"] =
          `creator=${token}; Max-Age=${CREATOR_SESSION_SECONDS}; Path=/; HttpOnly; Secure; SameSite=Strict`;
      }

      return new Response(answer, { headers });
    } catch (err) {
      console.error("Main AI error:", err.message);

      return new Response(UNAVAILABLE[lang], {
        status: 500,
        headers: CORS,
      });
    }
  },
};
