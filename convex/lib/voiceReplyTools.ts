import type { ToolSet } from "ai";
import { weatherTool } from "./weatherTool";
import { webSearchTool } from "./webSearchTool";
import { currentTimeTool, calculatorTool } from "./utilityTools";

/**
 * Baseline toolset for voice replies from agents that AREN'T full company
 * agents (e.g. Jenni). Gives them live web search + weather, the real current
 * time, and exact arithmetic so they can answer factual questions aloud without
 * guessing. Company agents summoned by voice get the FULL buildAgentTools
 * instead (web search + create_task / workflows / approvals). Jenni layers her
 * workspace-aware tools on top of this via `buildJenniTools`.
 */
export const voiceReplyTools: ToolSet = {
  get_weather: weatherTool,
  web_search: webSearchTool,
  get_current_time: currentTimeTool,
  calculator: calculatorTool,
};
