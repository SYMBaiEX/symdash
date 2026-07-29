import type { NodeTypes } from "@xyflow/react";

import TriggerNode from "./TriggerNode";
import ActionNode from "./ActionNode";
import ConditionNode from "./ConditionNode";
import TransformNode from "./TransformNode";
import ApiRequestNode from "./ApiRequestNode";
import AuthNode from "./AuthNode";
import ApprovalNode from "./ApprovalNode";
import AgentDecisionNode from "./AgentDecisionNode";
import LlmPromptNode from "./LlmPromptNode";
import WebhookNode from "./WebhookNode";
import ScheduleNode from "./ScheduleNode";
import RetryNode from "./RetryNode";
import OutputNode from "./OutputNode";

/**
 * MODULE-LEVEL constant — stable identity across renders. React Flow v12
 * requires this; an inline object passed to <ReactFlow nodeTypes={...}> changes
 * identity every render, which remounts every node and logs a console warning.
 * Keys MUST equal the WorkflowNodeType strings (and the Convex `nodeArg` union).
 */
export const nodeTypes: NodeTypes = {
  trigger: TriggerNode,
  action: ActionNode,
  condition: ConditionNode,
  transform: TransformNode,
  api_request: ApiRequestNode,
  auth: AuthNode,
  approval: ApprovalNode,
  agent_decision: AgentDecisionNode,
  llm_prompt: LlmPromptNode,
  webhook: WebhookNode,
  schedule: ScheduleNode,
  retry: RetryNode,
  output: OutputNode,
};
