// agrowiki.js
// جلب معلومات من موسوعة AgroWiki (قاعدة بيانات زراعية مغربية)

export async function searchAgroWiki(env, query) {
  const base = env.AGROWIKI_API_URL;
  const key = env.AGROWIKI_SECRET_KEY; // كتستعمل غير داخل الـ Worker

  if (!base || !key || !query) return [];

  try {
    const url =
      `${base.replace(/\/$/, "")}/rest/v1/articles` +
      `?select=*&title=ilike.*${encodeURIComponent(query)}*&limit=5`;

    const res = await fetch(url, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
    });

    if (!res.ok) {
      console.error("AgroWiki HTTP error:", res.status);
      return [];
    }

    const rows = await res.json();
    return Array.isArray(rows) ? rows : [];
  } catch (err) {
    console.error("AgroWiki fetch error:", err.message);
    return [];
  }
}
