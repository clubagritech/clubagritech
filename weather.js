// بيانات الطقس الفلاحي من NASA POWER (بيانات يومية سابقة، ماشي توقعات)
const API = "https://power.larc.nasa.gov/api/temporal/daily/point";

const PARAMS = {
  T2M_MAX: "الحرارة القصوى",
  T2M_MIN: "الحرارة الدنيا",
  RH2M: "رطوبة الهواء",
  PRECTOTCORR: "الشتا",
  WS2M: "سرعة الريح",
  ALLSKY_SFC_SW_DWN: "الإشعاع الشمسي",
  GWETROOT: "رطوبة التربة فمنطقة الجذور (من 0 إلى 1)",
};

// [خط العرض، خط الطول، الأسماء اللي يقدر يكتبها المستخدم]
const CITIES = [
  [32.88, -6.91, ["خريبكة", "خريبگة", "khouribga"]],
  [33.0, -7.62, ["سطات", "settat"]],
  [32.34, -6.35, ["بني ملال", "beni mellal", "béni mellal"]],
  [33.57, -7.59, ["الدار البيضاء", "كازا", "casablanca"]],
  [34.02, -6.84, ["الرباط", "rabat"]],
  [34.26, -6.58, ["القنيطرة", "kenitra", "kénitra"]],
  [33.89, -5.55, ["مكناس", "meknes", "meknès"]],
  [34.03, -5.0, ["فاس", "fes", "fès", "fez"]],
  [34.68, -1.91, ["وجدة", "oujda"]],
  [34.92, -2.32, ["بركان", "berkane"]],
  [35.17, -2.93, ["الناظور", "nador"]],
  [35.76, -5.83, ["طنجة", "tanger", "tangier"]],
  [35.19, -6.16, ["العرائش", "larache"]],
  [31.63, -8.0, ["مراكش", "marrakech"]],
  [32.3, -9.24, ["آسفي", "اسفي", "safi"]],
  [33.23, -8.5, ["الجديدة", "el jadida"]],
  [30.43, -9.6, ["أكادير", "اكادير", "agadir"]],
  [30.47, -8.88, ["تارودانت", "taroudant"]],
  [31.93, -4.42, ["الراشيدية", "errachidia"]],
  [30.92, -6.89, ["ورزازات", "ouarzazate"]],
];

// نقلبو على اسم مدينة فالسؤال (كلمة كاملة، مع حروف بحال و/ف/ب/ل)
export function findCity(text) {
  const t = text.toLowerCase();
  for (const [lat, lon, names] of CITIES) {
    for (const name of names) {
      const base = name.startsWith("ال") ? `(?:ال|لل)${name.slice(2)}` : name;
      const re = new RegExp(`(?<!\\p{L})[وفبل]{0,2}${base}(?!\\p{L})`, "u");
      if (re.test(t)) return { name: names[0], lat, lon };
    }
  }
  return null;
}

const ymd = (date) => date.toISOString().slice(0, 10).replaceAll("-", "");

export async function getWeather({ name, lat, lon }) {
  const now = Date.now();
  const query = new URLSearchParams({
    start: ymd(new Date(now - 20 * 86400000)),
    end: ymd(new Date(now)),
    latitude: lat,
    longitude: lon,
    community: "ag",
    parameters: Object.keys(PARAMS).join(","),
    format: "json",
  });

  const res = await fetch(`${API}?${query}`, {
    signal: AbortSignal.timeout(10000),
    cf: { cacheTtl: 21600, cacheEverything: true },
  });
  if (!res.ok) throw new Error(`NASA POWER ${res.status}: ${await res.text()}`);

  const data = await res.json();
  const fill = data.header?.fill_value ?? -999;
  const series = data.properties.parameter;

  // آخر 7 أيام اللي فيها بيانات (الأيام الأخيرة كتكون مازال فارغة)
  const days = Object.keys(series.T2M_MAX)
    .filter((day) => series.T2M_MAX[day] !== fill)
    .sort()
    .slice(-7);
  if (!days.length) throw new Error("NASA POWER: no data");

  const lines = days.map((day) => {
    const values = Object.entries(PARAMS)
      .filter(([key]) => series[key]?.[day] !== undefined && series[key][day] !== fill)
      .map(([key, label]) => `${label}: ${series[key][day]} ${data.parameters?.[key]?.units ?? ""}`.trim());
    return `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)} | ${values.join(" | ")}`;
  });

  return `بيانات NASA POWER لـ ${name || `${lat}, ${lon}`}:\n${lines.join("\n")}`;
}
