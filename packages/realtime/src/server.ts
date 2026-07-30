export const DEFAULT_ELEVENLABS_VOICE_ID = "21m00Tcm4TlvDq8ikWAM";
export const ELEVENLABS_FAST_MODEL = "eleven_flash_v2_5";

interface CloudflareEnvelope<T> {
  success?: boolean;
  data?: T;
  result?: T;
  errors?: unknown;
}

export interface SymdashRealtimeApiOptions {
  accountId: string;
  appId: string;
  apiToken: string;
  apiBase?: string;
}

export interface CreateMeetingInput {
  title: string;
  body?: Record<string, unknown>;
}

export interface AddParticipantInput {
  meetingId: string;
  name: string;
  presetName: string;
  identity: string;
}

/** Server-side RealtimeKit REST client shared by every SYMDash runtime. */
export class SymdashRealtimeApi {
  private readonly base: string;
  private readonly headers: Record<string, string>;

  constructor(options: SymdashRealtimeApiOptions) {
    const root =
      options.apiBase ?? "https://api.cloudflare.com/client/v4";
    this.base = `${root.replace(/\/$/, "")}/accounts/${options.accountId}/realtime/kit/${options.appId}`;
    this.headers = {
      Authorization: `Bearer ${options.apiToken}`,
      "Content-Type": "application/json",
    };
  }

  async createMeeting(input: CreateMeetingInput): Promise<{ id: string }> {
    return this.request<{ id: string }>("/meetings", {
      method: "POST",
      body: JSON.stringify({ title: input.title, ...input.body }),
    });
  }

  async addParticipant(
    input: AddParticipantInput,
  ): Promise<{ token: string }> {
    return this.request<{ token: string }>(
      `/meetings/${encodeURIComponent(input.meetingId)}/participants`,
      {
        method: "POST",
        body: JSON.stringify({
          name: input.name,
          preset_name: input.presetName,
          custom_participant_id: input.identity,
        }),
      },
    );
  }

  private async request<T>(path: string, init: RequestInit): Promise<T> {
    const response = await fetch(`${this.base}${path}`, {
      ...init,
      headers: { ...this.headers, ...(init.headers ?? {}) },
    });
    if (!response.ok) {
      throw new Error(
        `RealtimeKit request failed (${response.status}): ${await response.text()}`,
      );
    }
    const envelope = (await response.json()) as CloudflareEnvelope<T>;
    if (envelope.success === false) {
      throw new Error(
        `RealtimeKit API error: ${JSON.stringify(envelope.errors)}`,
      );
    }
    return (envelope.data ?? envelope.result ?? envelope) as T;
  }
}

export function jwtExpiresAt(token: string): number | null {
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded =
      normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const exp = (JSON.parse(atob(padded)) as { exp?: number }).exp;
    return typeof exp === "number" ? exp * 1000 : null;
  } catch {
    return null;
  }
}

export function estimateSpeechDurationMs(text: string): number {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  return Math.min(30_000, Math.max(2_500, words * 330));
}

export interface ElevenLabsSpeechOptions {
  apiKey: string;
  text: string;
  voiceId?: string;
  modelId?: string;
  outputFormat?: string;
}

export async function createElevenLabsSpeech(
  options: ElevenLabsSpeechOptions,
): Promise<Response> {
  const voiceId = options.voiceId || DEFAULT_ELEVENLABS_VOICE_ID;
  const outputFormat = options.outputFormat ?? "mp3_44100_128";
  const response = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(
      voiceId,
    )}?output_format=${encodeURIComponent(outputFormat)}`,
    {
      method: "POST",
      headers: {
        Accept: "audio/mpeg",
        "Content-Type": "application/json",
        "xi-api-key": options.apiKey,
      },
      body: JSON.stringify({
        text: options.text,
        model_id: options.modelId ?? ELEVENLABS_FAST_MODEL,
      }),
    },
  );
  if (!response.ok) {
    throw new Error(
      `ElevenLabs speech failed (${response.status}): ${await response.text()}`,
    );
  }
  return response;
}

export interface SpeechWorkerRequest {
  workerUrl: string;
  secret: string;
  text: string;
  voiceId?: string;
  modelId?: string;
}

export async function requestSpeechAsset(
  input: SpeechWorkerRequest,
): Promise<Response> {
  const response = await fetch(
    `${input.workerUrl.replace(/\/$/, "")}/v1/speech`,
    {
      method: "POST",
      headers: {
        Accept: "audio/mpeg",
        "Content-Type": "application/json",
        "X-Worker-Secret": input.secret,
      },
      body: JSON.stringify({
        text: input.text,
        voiceId: input.voiceId,
        modelId: input.modelId,
      }),
    },
  );
  if (!response.ok) {
    throw new Error(
      `SYMDash speech worker failed (${response.status}): ${await response.text()}`,
    );
  }
  return response;
}
