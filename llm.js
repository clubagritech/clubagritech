import { askGroq } from "./providers/groq.js";
import { askGemini } from "./providers/gemini.js";
import { askMistral } from "./providers/mistral.js";
import { askOpenRouter } from "./providers/openrouter.js";
import { SYSTEM_PROMPT } from "./prompts/system.js";
import { buildRules } from "./prompts/rules.js";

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
const LANG_NAMES = { en: "English", ar: "العربية", fr: "français" };

// تعليمة استعمال موسوعة AgroWiki
const WIKI_RULE =
  "إذا وُجدت معطيات من موسوعة AgroWiki أدناه، اعتمد عليها كمصدر أول " +
  "واذكر أنها من AgroWiki. إذا لم تحتوِ على الجواب، قل ذلك بوضوح ولا تخترع معلومات.";

export async function askLLM(env, prompt, lang = "ar", weather = "", wiki = "") {
  const errors = [];
  const system =
    SYSTEM +
    `\n\nأجب دائماً بلغة المستخدم المختارة: ${LANG_NAMES[lang] || LANG_NAMES.ar}.` +
    (weather ? `\n\n${weather}` : "") +
    (wiki ? `\n\n${WIKI_RULE}\n\n${wiki}` : "");

  for (const provider of PROVIDERS) {
    try {
      return await provider.ask(env, prompt, system);
    } catch (err) {
      errors.push(`${provider.name}: ${err.message}`);
    }
  }

  throw new Error("كل المزودين فشلوا => " + errors.join(" | "));
}
