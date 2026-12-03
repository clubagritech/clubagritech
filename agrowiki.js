// agrowiki.js — يقرأ من Supabase (SONE DATA): pests, crops, usages

// قاموس عربي ← فرنسي (زيد عليه ما بغيتي)
const AR_FR = {
  "زيتون": "olive", "الزيتون": "olive", "زيتونة": "olive",
  "ذبان": "mouche", "ذبابة": "mouche", "دبان": "mouche", "ذباب": "mouche",
  "طماطم": "tomate", "مطيشة": "tomate",
  "بطاطس": "pomme de terre", "بطاطا": "pomme de terre",
  "حامض": "citron", "ليمون": "citron", "برتقال": "oranger",
  "نخيل": "palmier", "تمر": "palmier", "لوز": "amandier",
  "عنب": "vigne", "دالية": "vigne", "قمح": "blé", "شعير": "orge",
  "بصل": "oignon", "ثوم": "ail", "جزر": "carotte", "فراولة": "fraisier",
  "حفار": "foreur", "دودة": "ver", "حشرة": "insecte", "عنكبوت": "acarien",
  "من": "", "في": "", "ديال": "", "شنو": "", "هو": "", "هي": "",
  "كيفاش": "", "واش": "", "آش": "", "علاج": "", "نعالجو": "", "صورة": "",
};

const STOP = new Set([
  "the", "what", "how", "for", "and", "les", "des", "une", "est",
  "comment", "quoi", "pour", "dans", "sur", "avec",
]);

function keywords(text) {
  const out = [];
  for (const raw of text.split(/[\s،,.?!؟:;"'()]+/)) {
    let w = raw.trim().toLowerCase();
    if (w.length < 2) continue;
    const key = w in AR_FR ? w : w.replace(/^ال/, "");
    if (key in AR_FR) w = AR_FR[key];
    if (!w || STOP.has(w)) continue;
    out.push(w.replace(/[^\p{L}\p{N} ]/gu, ""));
  }
  return [...new Set(out.filter((w) => w.length > 2))].slice(0, 4);
}

function clean(obj) {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== null && v !== "")
  );
}

async function rest(env, path) {
  const base = env.AGROWIKI_API_URL.replace(/\/$/, "");
  const key = env.AGROWIKI_SECRET_KEY; // كتستعمل غير داخل الـ Worker
  const res = await fetch(`${base}/rest/v1/${path}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  if (!res.ok) {
    console.error("AgroWiki HTTP error:", res.status, path.split("?")[0]);
    return [];
  }
  const rows = await res.json();
  return Array.isArray(rows) ? rows : [];
}

function score(row, words) {
  const hay = [row.name_fr, row.name_ar, row.scientific_name]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return words.filter((w) => hay.includes(w)).length;
}

// الصورة: image_url فيه الرابط الكامل (Supabase Storage)
export function getImage(env, row) {
  const v = row?.image_url;
  return typeof v === "string" && /^https?:\/\//i.test(v.trim()) ? v.trim() : "";
}

export async function searchAgroWiki(env, text) {
  if (!env.AGROWIKI_API_URL || !env.AGROWIKI_SECRET_KEY || !text) return [];

  try {
    const words = keywords(text);
    if (!words.length) return [];

    const cond = words
      .flatMap((w) => {
        const e = encodeURIComponent(w);
        return [
          `name_fr.ilike.*${e}*`,
          `name_ar.ilike.*${e}*`,
          `scientific_name.ilike.*${e}*`,
        ];
      })
      .join(",");

    const [pests, crops] = await Promise.all([
      rest(
        env,
        `pests?select=id,name_fr,name_ar,scientific_name,description_fr,description_ar,symptoms_fr,symptoms_ar,control_notes,image_url&or=(${cond})&limit=20`
      ),
      rest(
        env,
        `crops?select=id,name_fr,name_ar,scientific_name,description_fr,description_ar,growing_season,notes,image_url&or=(${cond})&limit=20`
      ),
    ]);

    const top = (rows, type) =>
      rows
        .map((r) => ({ r, s: score(r, words) }))
        .sort((a, b) => b.s - a.s)
        .slice(0, 3)
        .map(({ r }) => ({ type, ...r }));

    const topPests = top(pests, "pest");
    const topCrops = top(crops, "crop");

    // المحاصيل المتضررة ونوع المعالجة لكل آفة
    const ids = topPests.map((p) => p.id);
    if (ids.length) {
      const usages = await rest(
        env,
        `usages?select=pest_id,crops(name_fr,name_ar),treatment_types(name_fr,name_ar)&pest_id=in.(${ids.join(",")})&limit=40`
      );
      for (const p of topPests) {
        const u = usages.filter((x) => x.pest_id === p.id);
        if (u.length) {
          p.affected_crops = [...new Set(u.map((x) => x.crops?.name_fr).filter(Boolean))];
          p.treatment_types = [...new Set(u.map((x) => x.treatment_types?.name_fr).filter(Boolean))];
        }
      }
    }

    return [...topPests, ...topCrops].map(clean);
  } catch (err) {
    console.error("AgroWiki fetch error:", err.message);
    return [];
  }
}
