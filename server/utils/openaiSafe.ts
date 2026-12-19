// server/utils/openaiSafe.ts
import OpenAI from "openai";
import { AI_MODELS, getAITextPolicy, type AITextWorkload } from "../lib/aiModelPolicy";

const DEFAULT_TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS ?? 25000);
const MAX_RETRIES = Number(process.env.LLM_MAX_RETRIES ?? 2);

let _openai: OpenAI | null = null;
function getOpenAI(): OpenAI {
  if (!_openai) {
    if (!process.env.OPENAI_API_KEY) {
      throw new Error("OPENAI_API_KEY is required");
    }
    _openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  }
  return _openai;
}

export const openai = {
  get chat() { return getOpenAI().chat; },
  get images() { return getOpenAI().images; },
};

function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }

export async function chatJson(opts: {
  system: string; user: string; workload: AITextWorkload; temperature?: number;
  timeoutMs?: number; maxRetries?: number;
}): Promise<any> {
  const policy = getAITextPolicy(opts.workload);
  let lastErr: any;
  const retries = opts.maxRetries ?? MAX_RETRIES;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort("timeout"), opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    try {
      const res = await openai.chat.completions.create({
        model: policy.model,
        reasoning_effort: policy.reasoningEffort as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming["reasoning_effort"],
        ...(policy.reasoningEffort === "none"
          ? { temperature: opts.temperature ?? 0.2 }
          : {}),
        messages: [
          { role: "system", content: opts.system },
          { role: "user", content: opts.user },
        ],
        response_format: { type: "json_object" },
      }, { signal: ac.signal, ...(opts.maxRetries === undefined ? {} : { maxRetries: 0 }) });
      clearTimeout(t);
      const content = res.choices[0]?.message?.content ?? "{}";
      return JSON.parse(content);
    } catch (e: any) {
      clearTimeout(t);
      lastErr = e;
      // backoff: 500ms, 1500ms, ...
      if (attempt < retries) await sleep(500 * (attempt + 1) + Math.random() * 200);
    }
  }
  throw lastErr ?? new Error("LLM failed");
}

const IMAGE_TIMEOUT_MS = Number(process.env.IMAGE_TIMEOUT_MS ?? 90000);

function b64ToDataUrl(b64: string): string {
  return `data:image/png;base64,${b64}`;
}

export async function genImage(prompt: string, size: "1024x1024" | "1024x1536" | "1536x1024" = "1024x1024"): Promise<string | undefined> {
  if (process.env.DISABLE_IMAGE_GEN === "true") return undefined;
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort("image-timeout"), IMAGE_TIMEOUT_MS);
  try {
    const res = await (openai.images.generate as any)(
      { model: AI_MODELS.imageGeneration, prompt, size, n: 1 },
      { signal: ac.signal }
    );
    clearTimeout(t);
    const item = res.data?.[0];
    if (item?.url) return item.url;
    if (item?.b64_json) return b64ToDataUrl(item.b64_json);
    return undefined;
  } catch (e: any) {
    clearTimeout(t);
    if (e?.name === "AbortError" || String(e).includes("image-timeout")) {
      console.warn(`[genImage] timed out after ${IMAGE_TIMEOUT_MS}ms for: "${prompt.slice(0, 60)}"`);
    } else {
      console.error("image gen failed:", e);
    }
    return undefined;
  }
}

// Fast image generation for card previews at 1024×1024.
// Does NOT touch the permanent storage path.
export async function genImageFast(prompt: string): Promise<string | undefined> {
  if (process.env.DISABLE_IMAGE_GEN === "true") return undefined;
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort("image-timeout"), IMAGE_TIMEOUT_MS);
  try {
    const res = await (openai.images.generate as any)(
      { model: AI_MODELS.imageGeneration, prompt, size: "1024x1024", n: 1 },
      { signal: ac.signal }
    );
    clearTimeout(t);
    const item = res.data?.[0];
    if (item?.url) return item.url;
    if (item?.b64_json) return b64ToDataUrl(item.b64_json);
    return undefined;
  } catch (e: any) {
    clearTimeout(t);
    if (e?.name === "AbortError" || String(e).includes("image-timeout")) {
      console.warn(`[genImageFast] timed out after ${IMAGE_TIMEOUT_MS}ms for: "${prompt.slice(0, 60)}"`);
    } else {
      console.error("genImageFast failed:", e);
    }
    return undefined;
  }
}