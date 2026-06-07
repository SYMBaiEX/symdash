import type { ToolSet } from "ai";
import { weatherTool } from "./weatherTool";

/**
 * Minimal toolset for LEAN voice replies. Summoned agents answer aloud, so the
 * full 6-step task-management tool loop (create_task, approvals, …) is too slow
 * and too heavy. Voice gets a fast single-shot reply with just a couple of
 * read-only tools; for real task execution the user @mentions the agent in chat.
 */
export const voiceReplyTools: ToolSet = {
  get_weather: weatherTool,
};
