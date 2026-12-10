const DEFAULT_URL = "https://api.x.ai/v1/chat/completions";
const DEFAULT_MODEL = "grok-3-mini";
const REQUEST_TIMEOUT_MS = 45_000;

export function hrAiApiKey(): string | null {
  const key = (process.env.XAI_API_KEY || process.env.GROK_API_KEY || "").trim();
  return key || null;
}

export function hrAiModel(): string {
  return (process.env.XAI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
}

function hrAiEndpoint(): string {
  return (process.env.XAI_API_URL || DEFAULT_URL).trim() || DEFAULT_URL;
}

export type HrAiChatResult =
  | { ok: true; content: string }
  | { ok: false; error: string; offline?: boolean };

type ChatOptions = {
  system: string;
  user: string;
  json?: boolean;
  temperature?: number;
  fetchImpl?: typeof fetch;
};

/** Single chat completion against the same xAI/Grok stack as report comments. */
export async function hrAiChat(options: ChatOptions): Promise<HrAiChatResult> {
  const apiKey = hrAiApiKey();
  if (!apiKey) {
    return { ok: false, error: "AI is not configured on the server. Set XAI_API_KEY or GROK_API_KEY.", offline: true };
  }

  const fetchImpl = options.fetchImpl || fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetchImpl(hrAiEndpoint(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: hrAiModel(),
        temperature: options.temperature ?? 0.55,
        ...(options.json ? { response_format: { type: "json_object" } } : {}),
        messages: [
          { role: "system", content: options.system },
          { role: "user", content: options.user },
        ],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      return {
        ok: false,
        error: detail.slice(0, 240) || `AI request failed (${response.status}).`,
      };
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content?.trim() || "";
    if (!content) return { ok: false, error: "AI returned an empty reply." };
    return { ok: true, content };
  } catch (error) {
    const message = error instanceof Error ? error.message : "AI request failed.";
    if (/abort/i.test(message)) return { ok: false, error: "AI request timed out. Try again." };
    return { ok: false, error: message };
  } finally {
    clearTimeout(timer);
  }
}

export function parseJsonObject<T extends Record<string, unknown>>(raw: string): T | null {
  const trimmed = raw.trim();
  try {
    const direct = JSON.parse(trimmed) as T;
    if (direct && typeof direct === "object") return direct;
  } catch {
    /* fall through */
  }
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(trimmed.slice(start, end + 1)) as T;
    } catch {
      return null;
    }
  }
  return null;
}

export function clipText(value: string, max: number) {
  const clean = value.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(0, max - 1)).trim()}…`;
}

/** Keep TipTap-friendly HTML: headings, paragraphs, lists, basic emphasis. */
export function sanitizeHrHtml(html: string, max = 50_000) {
  const stripped = html
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/on\w+=(["']).*?\1/gi, "")
    .replace(/javascript:/gi, "")
    .trim();
  return stripped.slice(0, max);
}
