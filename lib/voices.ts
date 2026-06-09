/**
 * Curated catalog of ElevenLabs stock ("pre-made") voices for the per-agent
 * voice picker. These voice ids are stable + available on every ElevenLabs
 * account, so they're safe defaults. The Worker (realtime-voice-agent) resolves
 * a per-agent voiceId → env ELEVENLABS_VOICE_ID → DEFAULT_VOICE_ID, so an agent
 * always has a voice even if none is picked here.
 *
 * Keep DEFAULT_VOICE_ID in sync with the Worker's DEFAULT_VOICE_ID.
 */

export type Voice = {
  /** ElevenLabs voice id (passed through to the TTS Worker). */
  id: string;
  /** Display name. */
  name: string;
  /** Short descriptor (gender · tone) shown in the picker. */
  descriptor: string;
};

/** Default voice ("Rachel") — used when an agent has none set. */
export const DEFAULT_VOICE_ID = "21m00Tcm4TlvDq8ikWAM";

export const VOICES: Voice[] = [
  // Female
  { id: "21m00Tcm4TlvDq8ikWAM", name: "Rachel", descriptor: "Female · calm narration" },
  { id: "9BWtsMINqrJLrRacOk9x", name: "Aria", descriptor: "Female · expressive" },
  { id: "EXAVITQu4vr4xnSDxMaL", name: "Sarah", descriptor: "Female · soft, warm" },
  { id: "XrExE9yKIg1WjnnlVkGX", name: "Matilda", descriptor: "Female · friendly" },
  { id: "Xb7hH8MSUJpSbSDYk0k2", name: "Alice", descriptor: "Female · British, clear" },
  { id: "XB0fDUnXU5powFXDhCwa", name: "Charlotte", descriptor: "Female · smooth" },
  { id: "pFZP5JQG7iQjIQuC4Bku", name: "Lily", descriptor: "Female · British, warm" },
  // Male
  { id: "pNInz6obpgDQGcFmaJgB", name: "Adam", descriptor: "Male · deep narration" },
  { id: "nPczCjzI2devNBz1zQrb", name: "Brian", descriptor: "Male · deep, American" },
  { id: "CwhRBWXzGAHq8TQ4Fs17", name: "Roger", descriptor: "Male · easy-going" },
  { id: "ErXwobaYiN019PkySvjV", name: "Antoni", descriptor: "Male · warm" },
  { id: "JBFqnCBsd6RMkjVDRZzb", name: "George", descriptor: "Male · warm British" },
  { id: "IKne3meq5aSn9XLyUdCD", name: "Charlie", descriptor: "Male · Australian, casual" },
  { id: "onwK4e9ZLuTAKqWW03F9", name: "Daniel", descriptor: "Male · British, news" },
  { id: "TX3LPaxmHKxFdv7VOQHJ", name: "Liam", descriptor: "Male · young, articulate" },
  { id: "N2lVS1w4EtoT3dr4eOWO", name: "Callum", descriptor: "Male · intense" },
];

const BY_ID = new Map(VOICES.map((v) => [v.id, v]));

/** Look up a voice by id (undefined if not in the catalog / custom id). */
export function voiceById(id: string | null | undefined): Voice | undefined {
  return id ? BY_ID.get(id) : undefined;
}

/** Human label for a voice id — falls back to "Default voice" when unset. */
export function voiceLabel(id: string | null | undefined): string {
  if (!id) return "Default voice (Rachel)";
  return BY_ID.get(id)?.name ?? "Custom voice";
}
