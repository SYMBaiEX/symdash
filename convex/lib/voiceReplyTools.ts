import type { ToolSet } from "ai";
import { weatherTool } from "./weatherTool";
import { webSearchTool } from "./webSearchTool";

/**
 * Baseline toolset for voice replies from agents that AREN'T full company
 * agents (e.g. Jenni). Gives them live web search + weather so they can answer
 * factual questions aloud. Company agents summoned by voice get the FULL
 * buildAgentTools instead (web search + create_task / workflows / approvals).
 */
export const voiceReplyTools: ToolSet = {
  get_weather: weatherTool,
  web_search: webSearchTool,
};
