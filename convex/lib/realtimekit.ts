/**
 * Real-time transcription languages accepted by RealtimeKit's Nova-3 backend.
 * `multi` is the provider's automatic multilingual detection mode.
 */
export const REALTIMEKIT_CAPTION_LANGUAGES = [
  "multi",
  "en",
  "en-US",
  "en-AU",
  "en-GB",
  "en-IN",
  "en-NZ",
  "es",
  "es-419",
  "fr",
  "fr-CA",
  "de",
  "de-CH",
  "hi",
  "ru",
  "pt",
  "pt-BR",
  "pt-PT",
  "ja",
  "it",
  "nl",
] as const;

export type RealtimeKitCaptionLanguage =
  (typeof REALTIMEKIT_CAPTION_LANGUAGES)[number];

const CAPTION_LANGUAGE_SET = new Set<string>(REALTIMEKIT_CAPTION_LANGUAGES);

/**
 * Resolve the server-only meeting caption language. Invalid deployment config
 * safely falls back to RealtimeKit's multilingual auto-detection instead of
 * creating a meeting with an unsupported transcription setting.
 */
export function realtimeKitCaptionLanguage(
  configuredLanguage: string | undefined,
): RealtimeKitCaptionLanguage {
  const value = configuredLanguage?.trim();
  return value && CAPTION_LANGUAGE_SET.has(value)
    ? (value as RealtimeKitCaptionLanguage)
    : "multi";
}
