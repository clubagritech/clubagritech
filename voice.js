// الصوت: تحويل الكلام إلى نص (Groq Whisper) والنص إلى كلام (FreeTTS)

export async function speechToText(env, request) {
  const audio = await request.blob();
  if (!audio.size || audio.size > 4000000) throw new Error("STT: bad audio size");

  const form = new FormData();
  form.append("file", audio, audio.type.includes("mp4") ? "speech.mp4" : "speech.webm");
  form.append("model", "whisper-large-v3-turbo");
  form.append("language", "ar");

  const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { "Authorization": `Bearer ${env.groq_api_key}` },
    body: form,
  });
  if (!res.ok) throw new Error(`STT ${res.status}: ${await res.text()}`);
  return (await res.json()).text || "";
}

export async function textToSpeech(env, text) {
  const voice = /[؀-ۿ]/.test(text) ? "ar-MA-JamalNeural" : "fr-FR-DeniseNeural";
  const res = await fetch("https://freetts.org/api/v1/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": env.FREETTS_API_KEY },
    body: JSON.stringify({ text, voice }),
  });
  if (!res.ok) throw new Error(`TTS ${res.status}: ${await res.text()}`);
  const { file_id } = await res.json();

  const audio = await fetch(`https://freetts.org/api/audio/${file_id}`);
  if (!audio.ok) throw new Error(`Audio ${audio.status}`);
  return audio.body;
}
