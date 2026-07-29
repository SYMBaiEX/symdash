import {
  RealtimeAgent,
  RealtimeKitTransport,
  TextComponent,
  DeepgramSTT,
  ElevenLabsTTS,
} from "@cloudflare/realtime-agents";

/**
 * SYMDash — Realtime Voice Agent Worker.
 *
 * A "speak-only" voice bot. The SYMDash app + Convex own everything smart:
 * wake-word detection ("hey <agent>"), the agent's brain (room AI loop), the
 * Siri overlay, and the chat reply. When a reply is finalized, Convex
 * (`voiceAgents.speakViaWorker`) mints a RealtimeKit participant token for
 * `agent:<id>` and POSTs `/speak` here. This Worker joins the meeting once (a
 * Durable Object keyed by meetingId) and SPEAKS the text.
 *
 * COMPATIBILITY: Keep this worker on `@cloudflare/realtime-agents` 0.0.6 and
 * its transitively pinned RealtimeKit v1 transport. The browser app uses
 * `@cloudflare/realtimekit` v2, but these are separate clients for the same
 * meeting protocol; do not unify their SDK versions until realtime-agents
 * publishes v2 transport support.
 *
 * NOTE on TTS: the published `@cloudflare/realtime-agents` (0.0.6) ships only
 * DeepgramSTT + ElevenLabsTTS — there is no Workers AI TTS component yet. So
 * this Worker speaks via ElevenLabs and transcribes via Deepgram. Swap to the
 * Workers AI components once they're published. STT is wired only because the
 * pipeline expects the full transport→STT→text→TTS→transport chain; transcripts
 * are intentionally ignored (the app already does STT for captions + wake words).
 *
 * Endpoints (all require `meetingId` query param):
 *   POST /speak    { agentToken, text, agentId, agentName, persistent? }  (X-Worker-Secret)
 *   POST /deinit                                                          (X-Worker-Secret)
 *   *    /agentsInternal/*  → forwarded to the DO (SDK-internal channel)
 */

export interface Env {
  VOICE_AGENT: DurableObjectNamespace<VoiceAgent>;
  /** RealtimeKit (Cloudflare Realtime) account id. */
  RTK_ACCOUNT_ID: string;
  /** RealtimeKit API token (secret). */
  RTK_API_TOKEN: string;
  /** Shared secret gating /speak + /deinit (must match Convex VOICE_AGENT_WORKER_SECRET). */
  WORKER_SHARED_SECRET: string;
  /** Deepgram API key (STT). */
  DEEPGRAM_API_KEY: string;
  /** ElevenLabs API key (TTS). */
  ELEVENLABS_API_KEY: string;
  /** Optional ElevenLabs voice id. */
  ELEVENLABS_VOICE_ID?: string;
}

interface SpeakPayload {
  meetingId: string;
  workerHost: string;
  agentToken: string;
  text: string;
  agentId: string;
  agentName: string;
  persistent?: boolean;
  /** Per-agent ElevenLabs voice id; falls back to env then DEFAULT_VOICE_ID. */
  voiceId?: string;
}

/**
 * Default ElevenLabs voice ("Rachel", a stock voice on every account). Used when
 * neither the agent nor the env sets a voice, so an agent ALWAYS has a voice and
 * TTS never silently produces nothing.
 */
const DEFAULT_VOICE_ID = "21m00Tcm4TlvDq8ikWAM";

/**
 * Processor that never auto-replies. The agent brain lives in Convex; we only
 * push finished replies in via `speak()` (inherited from TextComponent).
 */
class SpeakProcessor extends TextComponent {
  onTranscript(
    _text: string,
    _reply: (text: string | ReadableStream<Uint8Array>) => void,
  ): void {
    // Intentionally ignore live transcripts — replies are pushed from Convex.
  }
}

export class VoiceAgent extends RealtimeAgent<Env> {
  private joined = false;
  private processor: SpeakProcessor | null = null;
  private transport: RealtimeKitTransport | null = null;
  /** Voice the current pipeline was built with (per-meeting DO is shared). */
  private currentVoiceId: string | null = null;

  /** Join the meeting (once) and speak `text`. Invoked via Durable Object RPC. */
  async speak(p: SpeakPayload): Promise<{ ok: boolean }> {
    // Always resolve a voice: per-agent → env → hardcoded default.
    const wantVoice =
      p.voiceId || this.env.ELEVENLABS_VOICE_ID || DEFAULT_VOICE_ID;
    try {
      // The TTS voice is bound when the pipeline is built, and this DO is shared
      // per meeting. If a DIFFERENT-voiced agent is summoned into the same call,
      // tear down + rebuild so it speaks in ITS voice. Same-voice follow-ups
      // (conversational mode) skip this and reuse the live pipeline.
      if (this.joined && wantVoice !== this.currentVoiceId) {
        await this.deinit();
      }
      if (!this.joined) {
        this.processor = new SpeakProcessor();
        this.transport = new RealtimeKitTransport(p.meetingId, p.agentToken);
        await this.initPipeline(
          [
            this.transport,
            new DeepgramSTT(this.env.DEEPGRAM_API_KEY),
            this.processor,
            new ElevenLabsTTS(this.env.ELEVENLABS_API_KEY, {
              voice_id: wantVoice,
            }),
            this.transport,
          ],
          p.meetingId,
          p.workerHost,
          this.env.RTK_ACCOUNT_ID,
          this.env.RTK_API_TOKEN,
        );
        await this.transport.meeting.join();
        this.joined = true;
        this.currentVoiceId = wantVoice;
      }
      await this.processor?.speak(p.text);
      return { ok: true };
    } catch (e) {
      console.error("[voice-agent] speak failed:", e instanceof Error ? e.stack : e);
      this.joined = false;
      this.currentVoiceId = null;
      this.processor = null;
      this.transport = null;
      return { ok: false };
    }
  }

  /** Leave the meeting + tear down the pipeline. */
  async deinit(): Promise<void> {
    try {
      await this.transport?.meeting?.leave();
    } catch {
      /* already gone */
    }
    try {
      await this.deinitPipeline();
    } catch {
      /* already gone */
    }
    this.joined = false;
    this.currentVoiceId = null;
    this.processor = null;
    this.transport = null;
  }
}

function authorized(request: Request, env: Env): boolean {
  return request.headers.get("X-Worker-Secret") === env.WORKER_SHARED_SECRET;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const meetingId = url.searchParams.get("meetingId");
    if (!meetingId) {
      return new Response("missing meetingId", { status: 400 });
    }

    const stub = env.VOICE_AGENT.get(env.VOICE_AGENT.idFromName(meetingId));

    // SDK-internal Worker <-> Durable Object channel — must be forwarded.
    if (url.pathname.startsWith("/agentsInternal")) {
      return stub.fetch(request);
    }

    if (url.pathname === "/speak" && request.method === "POST") {
      if (!authorized(request, env)) {
        return new Response("unauthorized", { status: 401 });
      }
      const body = (await request.json()) as Omit<
        SpeakPayload,
        "meetingId" | "workerHost"
      >;
      const res = await stub.speak({
        ...body,
        meetingId,
        workerHost: url.host,
      });
      return Response.json(res);
    }

    if (url.pathname === "/deinit" && request.method === "POST") {
      if (!authorized(request, env)) {
        return new Response("unauthorized", { status: 401 });
      }
      await stub.deinit();
      return new Response(null, { status: 200 });
    }

    return new Response("not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
