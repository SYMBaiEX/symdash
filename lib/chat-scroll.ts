export const CHAT_STICKY_THRESHOLD_PX = 160;

export interface ChatScrollMetrics {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}

export function chatDistanceFromBottom({
  scrollHeight,
  scrollTop,
  clientHeight,
}: ChatScrollMetrics): number {
  return Math.max(0, scrollHeight - scrollTop - clientHeight);
}

export function isChatNearBottom(
  metrics: ChatScrollMetrics,
  threshold = CHAT_STICKY_THRESHOLD_PX,
): boolean {
  return chatDistanceFromBottom(metrics) <= threshold;
}
