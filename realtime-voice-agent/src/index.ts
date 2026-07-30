import {
  createElevenLabsSpeech,
  DEFAULT_ELEVENLABS_VOICE_ID,
  ELEVENLABS_FAST_MODEL,
} from "@symdash/realtime/server";

/**
 * SYMDash speech asset runtime.
 *
 * The old SDK-specific bot participant has intentionally been removed. This
 * worker now does one job: turn an approved agent response into one audio asset.
 * Convex stores that asset and publishes a shared start timestamp so every
 * client hears the same response in sync.
 *
 * Endpoints:
 *   GET  /health
 *   POST /v1/speech { text, voiceId?, modelId? } (X-Worker-Secret)
 */

export interface Env {
  /** Must match Convex VOICE_AGENT_WORKER_SECRET. */
  WORKER_SHARED_SECRET: string;
  ELEVENLABS_API_KEY: string;
  ELEVENLABS_VOICE_ID?: string;
  ELEVENLABS_MODEL_ID?: string;
}

interface SpeechPayload {
  text: string;
  voiceId?: string;
  modelId?: string;
}

function authorized(request: Request, env: Env): boolean {
  return request.headers.get("X-Worker-Secret") === env.WORKER_SHARED_SECRET;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      return Response.json({
        ok: true,
        service: "symdash-realtime-speech",
        model: env.ELEVENLABS_MODEL_ID || ELEVENLABS_FAST_MODEL,
      });
    }
    if (url.pathname === "/v1/speech" && request.method === "POST") {
      if (!authorized(request, env)) {
        return new Response("unauthorized", { status: 401 });
      }
      const body = (await request.json()) as SpeechPayload;
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!text || text.length > 8_000) {
        return new Response("text must be between 1 and 8000 characters", {
          status: 400,
        });
      }
      const upstream = await createElevenLabsSpeech({
        apiKey: env.ELEVENLABS_API_KEY,
        text,
        voiceId:
          body.voiceId ||
          env.ELEVENLABS_VOICE_ID ||
          DEFAULT_ELEVENLABS_VOICE_ID,
        modelId:
          body.modelId || env.ELEVENLABS_MODEL_ID || ELEVENLABS_FAST_MODEL,
      });
      return new Response(upstream.body, {
        status: 200,
        headers: {
          "Content-Type": upstream.headers.get("Content-Type") || "audio/mpeg",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    return new Response("not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
