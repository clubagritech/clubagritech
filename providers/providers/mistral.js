export async function askMistral(env, prompt, system) {
  const key = env["mistral.ai-api-keys"];
  if (!key) throw new Error("Mistral key missing");

  const messages = [];
  if (system) messages.push({ role: "system", content: system });
  messages.push({ role: "user", content: prompt });

  const res = await fetch("https://api.mistral.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + key,
    },
    body: JSON.stringify({
      model: "mistral-small-latest",
      messages,
      temperature: 0.4,
    }),
  });

  if (!res.ok) throw new Error("Mistral " + res.status + ": " + (await res.text()));
  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() || "";
}
