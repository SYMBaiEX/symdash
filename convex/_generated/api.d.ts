/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as agentBuilder from "../agentBuilder.js";
import type * as agentMemory from "../agentMemory.js";
import type * as agentTools from "../agentTools.js";
import type * as agents from "../agents.js";
import type * as ai from "../ai.js";
import type * as aiSettings from "../aiSettings.js";
import type * as analytics from "../analytics.js";
import type * as apns from "../apns.js";
import type * as apnsNode from "../apnsNode.js";
import type * as approvals from "../approvals.js";
import type * as artifacts from "../artifacts.js";
import type * as auth from "../auth.js";
import type * as authEmail from "../authEmail.js";
import type * as automod from "../automod.js";
import type * as calendar from "../calendar.js";
import type * as chat from "../chat.js";
import type * as companies from "../companies.js";
import type * as credentials from "../credentials.js";
import type * as crons from "../crons.js";
import type * as digests from "../digests.js";
import type * as directMessages from "../directMessages.js";
import type * as dmGroups from "../dmGroups.js";
import type * as economy from "../economy.js";
import type * as embeds from "../embeds.js";
import type * as emoji from "../emoji.js";
import type * as evals from "../evals.js";
import type * as forums from "../forums.js";
import type * as friends from "../friends.js";
import type * as gifs from "../gifs.js";
import type * as http from "../http.js";
import type * as integrations from "../integrations.js";
import type * as invites from "../invites.js";
import type * as jenni from "../jenni.js";
import type * as ledger from "../ledger.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_agentContext from "../lib/agentContext.js";
import type * as lib_ai from "../lib/ai.js";
import type * as lib_aiRuntime from "../lib/aiRuntime.js";
import type * as lib_crypto from "../lib/crypto.js";
import type * as lib_email from "../lib/email.js";
import type * as lib_integrationAuth from "../lib/integrationAuth.js";
import type * as lib_integrationOAuth from "../lib/integrationOAuth.js";
import type * as lib_jenniTools from "../lib/jenniTools.js";
import type * as lib_messages from "../lib/messages.js";
import type * as lib_permissions from "../lib/permissions.js";
import type * as lib_planFallback from "../lib/planFallback.js";
import type * as lib_rateLimit from "../lib/rateLimit.js";
import type * as lib_realtimekit from "../lib/realtimekit.js";
import type * as lib_richMessage from "../lib/richMessage.js";
import type * as lib_scoring from "../lib/scoring.js";
import type * as lib_semanticScheduling from "../lib/semanticScheduling.js";
import type * as lib_ssrfGuard from "../lib/ssrfGuard.js";
import type * as lib_utilityTools from "../lib/utilityTools.js";
import type * as lib_voiceReplyTools from "../lib/voiceReplyTools.js";
import type * as lib_weatherTool from "../lib/weatherTool.js";
import type * as lib_webSearchTool from "../lib/webSearchTool.js";
import type * as lib_wfActions from "../lib/wfActions.js";
import type * as lib_wfCron from "../lib/wfCron.js";
import type * as lib_wfExpressions from "../lib/wfExpressions.js";
import type * as lib_wfHttp from "../lib/wfHttp.js";
import type * as lib_wfTransform from "../lib/wfTransform.js";
import type * as lib_worldgen from "../lib/worldgen.js";
import type * as mcpOAuth from "../mcpOAuth.js";
import type * as members from "../members.js";
import type * as nav from "../nav.js";
import type * as notifications from "../notifications.js";
import type * as push from "../push.js";
import type * as pushNode from "../pushNode.js";
import type * as reports from "../reports.js";
import type * as roles from "../roles.js";
import type * as rooms from "../rooms.js";
import type * as runtime from "../runtime.js";
import type * as scheduledEvents from "../scheduledEvents.js";
import type * as seed from "../seed.js";
import type * as semantic from "../semantic.js";
import type * as taskWorkflow from "../taskWorkflow.js";
import type * as tasks from "../tasks.js";
import type * as telemetry from "../telemetry.js";
import type * as threads from "../threads.js";
import type * as typing from "../typing.js";
import type * as uploads from "../uploads.js";
import type * as users from "../users.js";
import type * as voice from "../voice.js";
import type * as voiceAgents from "../voiceAgents.js";
import type * as voiceData from "../voiceData.js";
import type * as workflows from "../workflows.js";
import type * as workosAuth from "../workosAuth.js";
import type * as workspaces from "../workspaces.js";
import type * as world from "../world.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  agentBuilder: typeof agentBuilder;
  agentMemory: typeof agentMemory;
  agentTools: typeof agentTools;
  agents: typeof agents;
  ai: typeof ai;
  aiSettings: typeof aiSettings;
  analytics: typeof analytics;
  apns: typeof apns;
  apnsNode: typeof apnsNode;
  approvals: typeof approvals;
  artifacts: typeof artifacts;
  auth: typeof auth;
  authEmail: typeof authEmail;
  automod: typeof automod;
  calendar: typeof calendar;
  chat: typeof chat;
  companies: typeof companies;
  credentials: typeof credentials;
  crons: typeof crons;
  digests: typeof digests;
  directMessages: typeof directMessages;
  dmGroups: typeof dmGroups;
  economy: typeof economy;
  embeds: typeof embeds;
  emoji: typeof emoji;
  evals: typeof evals;
  forums: typeof forums;
  friends: typeof friends;
  gifs: typeof gifs;
  http: typeof http;
  integrations: typeof integrations;
  invites: typeof invites;
  jenni: typeof jenni;
  ledger: typeof ledger;
  "lib/access": typeof lib_access;
  "lib/agentContext": typeof lib_agentContext;
  "lib/ai": typeof lib_ai;
  "lib/aiRuntime": typeof lib_aiRuntime;
  "lib/crypto": typeof lib_crypto;
  "lib/email": typeof lib_email;
  "lib/integrationAuth": typeof lib_integrationAuth;
  "lib/integrationOAuth": typeof lib_integrationOAuth;
  "lib/jenniTools": typeof lib_jenniTools;
  "lib/messages": typeof lib_messages;
  "lib/permissions": typeof lib_permissions;
  "lib/planFallback": typeof lib_planFallback;
  "lib/rateLimit": typeof lib_rateLimit;
  "lib/realtimekit": typeof lib_realtimekit;
  "lib/richMessage": typeof lib_richMessage;
  "lib/scoring": typeof lib_scoring;
  "lib/semanticScheduling": typeof lib_semanticScheduling;
  "lib/ssrfGuard": typeof lib_ssrfGuard;
  "lib/utilityTools": typeof lib_utilityTools;
  "lib/voiceReplyTools": typeof lib_voiceReplyTools;
  "lib/weatherTool": typeof lib_weatherTool;
  "lib/webSearchTool": typeof lib_webSearchTool;
  "lib/wfActions": typeof lib_wfActions;
  "lib/wfCron": typeof lib_wfCron;
  "lib/wfExpressions": typeof lib_wfExpressions;
  "lib/wfHttp": typeof lib_wfHttp;
  "lib/wfTransform": typeof lib_wfTransform;
  "lib/worldgen": typeof lib_worldgen;
  mcpOAuth: typeof mcpOAuth;
  members: typeof members;
  nav: typeof nav;
  notifications: typeof notifications;
  push: typeof push;
  pushNode: typeof pushNode;
  reports: typeof reports;
  roles: typeof roles;
  rooms: typeof rooms;
  runtime: typeof runtime;
  scheduledEvents: typeof scheduledEvents;
  seed: typeof seed;
  semantic: typeof semantic;
  taskWorkflow: typeof taskWorkflow;
  tasks: typeof tasks;
  telemetry: typeof telemetry;
  threads: typeof threads;
  typing: typeof typing;
  uploads: typeof uploads;
  users: typeof users;
  voice: typeof voice;
  voiceAgents: typeof voiceAgents;
  voiceData: typeof voiceData;
  workflows: typeof workflows;
  workosAuth: typeof workosAuth;
  workspaces: typeof workspaces;
  world: typeof world;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
  workflow: import("@convex-dev/workflow/_generated/component.js").ComponentApi<"workflow">;
};
