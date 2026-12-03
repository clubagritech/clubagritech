// agrowiki.js
// جلب معلومات + صور من موسوعة AgroWiki (قاعدة بيانات زراعية مغربية)

const STOP = new Set([
  "ما", "هو", "هي", "من", "في", "على", "شنو", "واش", "آش", "كيفاش",
  "ممكن", "صورة", "ديال",
  "the", "what", "is", "de", "le", "la", "un", "une",
]);

// أعمدة الصورة المحتملة (حسب أول واحد كيلقاه)
const IMAGE_FIELDS = ["image_url", "image", "photo", "thumbnail", "img", "picture", "cover"];

// إلا كانت الصور مخزنة كمسار فقط (Supabase Storage)، حط اسم الـ bucket هنا
const STORAGE_BUCKET = ""; // مثال: "agrowiki"

export function getImage(env, row) {
  for (const f of IMAGE_FIELDS) {
    let v = row?.[f];
    if (Array.isArray(v)) v = v[0];
    if (typeof v === "string" && v.trim()) {
      v = v.trim();
      if (/^https?:\/\//i.test(v)) return v;
      if (STORAGE_BUCKET && env.AGROWIKI_API_URL) {
        const base = env.AGROWIKI_API_URL.replace(/\/$/, "");
        return `${base}/storage/v1/object/public/${STORAGE_BUCKET}/${v.replace(/^\//, "")}`;
      }
    }
  }
  return "";
}

async function query(env, path) {
  const base = env.AGROWIKI_API_URL.replace(/\/$/, "");
  const key = env.AGROWIKI_SECRET_KEY; // كتستعمل غير داخل الـ Worker

  const res = await fetch(`${base}/rest/v1/${path}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });

  if (!res.ok) {
    console.error("AgroWiki HTTP error:", res.status);
    return [];
  }

  const rows = await res.json();
  return Array.isArray(rows) ? rows : [];
}

export async function searchAgroWiki(env, text) {
  if (!env.AGROWIKI_API_URL || !env.AGROWIKI_SECRET_KEY || !text) return [];

  try {
    const words = text
      .split(/[\s،,.?!؟]+/)
      .filter((w) => w.length > 2 && !STOP.has(w.toLowerCase()))
      .slice(0, 4);

    let rows = [];
    if (words.length) {
      const cond = words
        .flatMap((w) => [
          `title.ilike.*${encodeURIComponent(w)}*`,
          `content.ilike.*${encodeURIComponent(w)}*`,
        ])
        .join(",");
      rows = await query(env, `articles?select=*&or=(${cond})&limit=5`);
    }

    // احتياطي: إلا ما لقى نتيجة، جيب مقالات فيها صورة
    if (!rows.length) {
      rows = await query(env, `articles?select=*&image_url=not.is.null&limit=3`);
    }

    return rows;
  } catch (err) {
    console.error("AgroWiki fetch error:", err.message);
    return [];
  }
}
