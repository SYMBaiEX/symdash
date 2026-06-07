import {
  RealtimeAgent,
  RealtimeKitTransport,
  TextComponent,
  WorkersAIFluxSTT,
  WorkersAITTS,
} from "@cloudflare/realtime-agents";

/**
 * Space Case — Realtime Voice Agent Worker.
 *
 * A "speak-only" voice bot. The Space Case app + Convex own everything smart:
 * wake-word detection ("hey <agent>"), the agent's brain (the room AI loop),
 * the Siri overlay, and the chat reply. When a reply is finalized, Convex
 * (`voiceAgents.speakViaWorker`) mints a RealtimeKit participant token for
 * `agent:<id>` and POSTs `/speak` here. This Worker joins the meeting once (as a
 * Durable Object keyed by meetingId) and SPEAKS the text via Workers AI TTS.
 *
 * STT (WorkersAIFluxSTT) is wired into the pipeline because the SDK pipeline
 * expects a full transport→STT→text→TTS→transport chain, but transcripts are
 * intentionally ignored here (the app already does STT for captions + wake
 * words) — see SpeakProcessor.onTranscript.
 *
 * Endpoints (all require `meetingId` query param):
 *   POST /speak    { agentToken, text, agentId, agentName, persistent? }  (X-Worker-Secret)
 *   POST /deinit                                                          (X-Worker-Secret)
 *   *    /agentsInternal/*  → forwarded to the DO (SDK-internal channel)
 */

export interface Env {
  AI: Ai;
  VOICE_AGENT: DurableObjectNamespace<VoiceAgent>;
  /** RealtimeKit (Cloudflare Realtime) account id. */
  RTK_ACCOUNT_ID: string;
  /** RealtimeKit API token (secret). */
  RTK_API_TOKEN: string;
  /** Shared secret gating /speak + /deinit (must match Convex VOICE_AGENT_WORKER_SECRET). */
  WORKER_SHARED_SECRET: string;
}

interface SpeakPayload {
  meetingId: string;
  workerHost: string;
  agentToken: string;
  text: string;
  agentId: string;
  agentName: string;
  persistent?: boolean;
}

/**
 * Processor that never auto-replies. The agent brain lives in Convex; we only
 * push finished replies in via `speak()` (inherited from TextComponent).
 */
class SpeakProcessor extends TextComponent {
  async onTranscript(
    _text: string,
    _reply: (text: string) => void,
  ): Promise<void> {
    // Intentionally ignore live transcripts — replies are pushed from Convex.
  }
}

export class VoiceAgent extends RealtimeAgent<Env> {
  private joined = false;
  private processor: SpeakProcessor | null = null;
  private transport: RealtimeKitTransport | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  /** Join the meeting (once) and speak `text`. Invoked via Durable Object RPC. */
  async speak(p: SpeakPayload): Promise<{ ok: boolean }> {
    try {
      if (!this.joined) {
        this.processor = new SpeakProcessor();
        this.transport = new RealtimeKitTransport(p.meetingId, p.agentToken);
        await this.initPipeline(
          [
            this.transport,
            new WorkersAIFluxSTT(this.env.AI),
            this.processor,
            new WorkersAITTS(this.env.AI),
            this.transport,
          ],
          p.meetingId,
          p.workerHost,
          this.env.RTK_ACCOUNT_ID,
          this.env.RTK_API_TOKEN,
        );
        const { meeting } = this.transport;
        // Leave + clean up when the call ends so the DO doesn't linger.
        try {
          meeting.self.on("roomLeft", () => {
            void this.deinit();
          });
        } catch {
          /* event name may vary across SDK versions — best effort */
        }
        await meeting.join();
        this.joined = true;
      }
      this.processor?.speak(p.text);
      return { ok: true };
    } catch {
      // Reset so a later /speak can retry a fresh join.
      this.joined = false;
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
