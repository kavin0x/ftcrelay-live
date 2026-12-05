const FLAGS: { tag: string; re: RegExp }[] = [
  { tag: "self-harm", re: /\b(kill myself|suicide)\b/i },
  { tag: "off-platform", re: /\b(whatsapp|telegram|snapchat)\b/i },
  { tag: "payment", re: /\b(venmo|cash ?app|paypal me)\b/i },
];

/** Flags only. A person decides. This never suspends an account by itself. */
export function safetyFlags(text: string): string[] {
  return FLAGS.filter((flag) => flag.re.test(text)).map((flag) => flag.tag);
}

export function summarizeLocally(transcript: string): { summary: string; actions: string[] } {
  const lines = transcript
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  const summary = lines.slice(0, 3).join(" ").slice(0, 600);
  const actions = lines.filter((line) => /^[-*]|\b(todo|action|next)\b/i.test(line)).slice(0, 8);
  return { summary: summary || "No transcript text yet.", actions };
}

export function draftProfile(bullets: string[]): { headline: string; bio: string } {
  const clean = bullets.map((b) => b.trim()).filter(Boolean).slice(0, 8);
  const headline = (clean[0] ?? "FTC mentor").slice(0, 80);
  const bio = clean.map((b) => b.replace(/^[*-]\s*/, "")).join(". ");
  return { headline, bio: bio.slice(0, 2000) };
}

export async function summarizeSession(transcript: string): Promise<{ summary: string; actions: string[]; source: "model" | "local" }> {
  const local = summarizeLocally(transcript);
  const url = process.env.AI_GATEWAY_URL?.trim();
  const key = process.env.AI_GATEWAY_API_KEY?.trim();
  if (!url || !key) return { ...local, source: "local" };
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.AI_MODEL?.trim() || "openai/gpt-4.1-mini",
        messages: [
          {
            role: "user",
            content: `Summarize this FTC mentoring transcript for both people. Reply with JSON {"summary": string, "actions": string[]}. Label nothing as fact you cannot see.\n${transcript.slice(0, 12_000)}`,
          },
        ],
      }),
    });
    if (!res.ok) return { ...local, source: "local" };
    const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = json.choices?.[0]?.message?.content ?? "";
    const parsed = JSON.parse(content) as { summary?: string; actions?: string[] };
    if (!parsed.summary) return { ...local, source: "local" };
    return {
      summary: String(parsed.summary).slice(0, 2000),
      actions: Array.isArray(parsed.actions) ? parsed.actions.map((a) => String(a)).slice(0, 8) : [],
      source: "model",
    };
  } catch {
    return { ...local, source: "local" };
  }
}
