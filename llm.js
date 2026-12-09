import { askGroq } from "./providers/groq.js";
import { askGemini } from "./providers/gemini.js";
import { askMistral } from "./providers/mistral.js";
import { askOpenRouter } from "./providers/openrouter.js";
import { SYSTEM_PROMPT, CREATOR_PROMPT } from "./prompts/system.js";
import { buildRules } from "./prompts/rules.js";
import { DARIJA_STYLE } from "./darija.js";

// ترتيب المزودين: الأول هو الأساسي، والباقي احتياطي
const PROVIDERS = [
  { name: "groq", ask: askGroq },
  { name: "gemini", ask: askGemini },
  { name: "mistral", ask: askMistral },
  { name: "openrouter", ask: askOpenRouter },
];

// التعليمات النهائية التي تُرسل مع كل طلب
const SYSTEM = `${SYSTEM_PROMPT.trim()}\n\nالقواعد:\n${buildRules()}`;

// لغات الواجهة المدعومة
const LANG_NAMES = {
  en: "English",
  ar: "الدارجة المغربية (بالحروف العربية)",
  fr: "français",
};

// قاعدة استعمال موسوعة AgroWiki (تُطبَّق دائماً)
const WIKI_RULE =
  "ممنوع منعاً باتاً اختراع أسماء مبيدات أو جرعات أو مواعيد معالجة. " +
  "لا تعطِ اسم مبيد أو جرعة إلا إذا ورد حرفياً في معطيات AgroWiki أدناه. " +
  "إذا لم توجد المعلومة، قل ذلك بوضوح وانصح بسؤال تقني زراعي أو الرجوع إلى نشرة منتج مرخَّص من ONSSA. " +
  "اذكر أن المعلومة من AgroWiki عندما تعتمد عليها. " +
  "لا تكتب أي رابط صورة بنفسك ولا تقل إنك لا تستطيع عرض الصور: النظام يضيف صور AgroWiki تلقائياً.";

const NO_WIKI = "(لا توجد معطيات من AgroWiki لهذا السؤال.)";

// وضع المصمم: يتحقق الـ Worker من الكود السري (CREATOR_CODE) ولا يُكتب الكود فـ أي prompt.
// كيرجع السؤال بلا الكود + واش الوضع مفعّل.
function detectCreator(env, prompt) {
  const code = env.CREATOR_CODE;
  if (!code || typeof prompt !== "string" || !prompt.includes(code)) {
    return { isCreator: false, cleanPrompt: prompt };
  }
  const cleanPrompt = prompt.split(code).join("").trim() || "سلام";
  return { isCreator: true, cleanPrompt };
}

export async function askLLM(env, prompt, lang = "ar", weather = "", wiki = "") {
  const errors = [];

  // الدارجة هي الافتراضية: عربية أو لغة غير معروفة
  const isAr = lang === "ar" || !LANG_NAMES[lang];

  // التحقق من وضع المصمم (الكود كيتحيد من السؤال قبل ما يوصل للنموذج)
  const { isCreator, cleanPrompt } = detectCreator(env, prompt);

  const system =
    SYSTEM +
    `\n\nأجب دائماً بلغة المستخدم المختارة: ${LANG_NAMES[lang] || LANG_NAMES.ar}.` +
    (isAr ? `\n\n${DARIJA_STYLE}` : "") +
    (weather ? `\n\n${weather}` : "") +
    `\n\n${WIKI_RULE}\n\n${wiki || NO_WIKI}` +
    (isCreator ? CREATOR_PROMPT : "");

  for (const provider of PROVIDERS) {
    try {
      return await provider.ask(env, cleanPrompt, system);
    } catch (err) {
      errors.push(`${provider.name}: ${err.message}`);
    }
  }

  throw new Error("كل المزودين فشلوا => " + errors.join(" | "));
}
