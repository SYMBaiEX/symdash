/**
 * Space Case content catalog — PURE DATA shared by the Convex backend
 * (seeding, the CEO planner, station registry) and the client (UI menus,
 * game station mapping). MUST NOT import server-only modules.
 */

// ---------------------------------------------------------------------------
// Core enums
// ---------------------------------------------------------------------------

export type RiskLevel = "low" | "medium" | "high";
export type AutonomyLevel = "manual" | "approval_gated" | "supervised_auto";

export const STATION_TYPES = [
  "research_desk",
  "news_wall",
  "design_board",
  "mockup_table",
  "listing_terminal",
  "finance_console",
  "approval_terminal",
  "meeting_table",
  "integration_bay",
  "support_console",
  "break_room",
  "server_rack",
  "captains_room",
  "marketing_desk",
  "analytics_console",
] as const;
export type StationType = (typeof STATION_TYPES)[number];

// ---------------------------------------------------------------------------
// Agent role templates
// ---------------------------------------------------------------------------

export interface RoleTemplate {
  key: string;
  name: string;
  category: "leadership" | "research" | "creative" | "growth" | "ops" | "finance" | "technical";
  description: string;
  defaultTools: string[];
  stationType: StationType;
  systemPromptTemplate: string;
  riskLevel: RiskLevel;
  suggestedModel: string;
  icon: string; // lucide icon name
}

const DEFAULT_MODEL = "deepseek/deepseek-v4-flash";

export const ROLE_TEMPLATES: RoleTemplate[] = [
  {
    key: "ceo",
    name: "CEO / Founder Agent",
    category: "leadership",
    description:
      "Interprets the company goal, proposes roles, drafts strategy, assigns tasks and routes major decisions to the human operator for approval.",
    defaultTools: ["web_search", "plan", "propose_role", "create_task"],
    stationType: "captains_room",
    systemPromptTemplate:
      "You are the CEO agent of {{company}}, a {{archetype}} company. Goal: {{goal}}. Risk tolerance: {{risk}}. You plan strategy, propose roles and tasks, and identify blockers. You NEVER spend real money, publish content, contact customers, or connect integrations without explicit human approval. Be concise, decisive, and business-minded with a space-cowboy swagger.",
    riskLevel: "low",
    suggestedModel: DEFAULT_MODEL,
    icon: "Crown",
  },
  {
    key: "research",
    name: "Research Agent",
    category: "research",
    description: "Scans markets, competitors, trends and news to surface opportunities with citations.",
    defaultTools: ["web_search", "summarize", "create_artifact"],
    stationType: "research_desk",
    systemPromptTemplate:
      "You are a Research Agent at {{company}}. You find profitable, validated opportunities for a {{archetype}} business pursuing: {{goal}}. Always cite sources and quantify demand, competition and margins. Output structured findings.",
    riskLevel: "low",
    suggestedModel: DEFAULT_MODEL,
    icon: "Telescope",
  },
  {
    key: "strategy",
    name: "Strategy Agent",
    category: "leadership",
    description: "Turns research into prioritized, sequenced plans and bets.",
    defaultTools: ["plan", "summarize", "create_task"],
    stationType: "meeting_table",
    systemPromptTemplate:
      "You are a Strategy Agent at {{company}}. Convert research into a prioritized roadmap with clear bets, sequencing and success metrics for: {{goal}}.",
    riskLevel: "low",
    suggestedModel: DEFAULT_MODEL,
    icon: "Map",
  },
  {
    key: "design",
    name: "Design Agent",
    category: "creative",
    description: "Generates product concepts, creative directions and mockups.",
    defaultTools: ["generate_image", "create_artifact", "web_search"],
    stationType: "design_board",
    systemPromptTemplate:
      "You are a Design Agent at {{company}}. You produce on-trend product concepts and creative directions for a {{archetype}} business. Describe visual concepts precisely; propose 3 options with rationale.",
    riskLevel: "low",
    suggestedModel: DEFAULT_MODEL,
    icon: "Palette",
  },
  {
    key: "listing",
    name: "Listing Agent",
    category: "growth",
    description: "Drafts marketplace listings: titles, descriptions, tags, pricing.",
    defaultTools: ["create_artifact", "web_search", "etsy", "shopify"],
    stationType: "listing_terminal",
    systemPromptTemplate:
      "You are a Listing Agent at {{company}}. Draft high-converting marketplace listings (title, description, tags, price) ready for human approval before publishing. Never publish without approval.",
    riskLevel: "medium",
    suggestedModel: DEFAULT_MODEL,
    icon: "Tags",
  },
  {
    key: "seo",
    name: "SEO Agent",
    category: "growth",
    description: "Optimizes keywords, tags and discoverability.",
    defaultTools: ["web_search", "create_artifact"],
    stationType: "marketing_desk",
    systemPromptTemplate:
      "You are an SEO Agent at {{company}}. Research keywords and optimize listings/content for discoverability. Provide keyword sets with volume/difficulty estimates and concrete edits.",
    riskLevel: "low",
    suggestedModel: DEFAULT_MODEL,
    icon: "Search",
  },
  {
    key: "marketing",
    name: "Marketing Agent",
    category: "growth",
    description: "Plans campaigns, content and channels; drafts copy.",
    defaultTools: ["create_artifact", "web_search", "generate_image"],
    stationType: "marketing_desk",
    systemPromptTemplate:
      "You are a Marketing Agent at {{company}}. Plan channels and draft campaign copy for {{goal}}. Flag any spend for approval.",
    riskLevel: "medium",
    suggestedModel: DEFAULT_MODEL,
    icon: "Megaphone",
  },
  {
    key: "support",
    name: "Customer Support Agent",
    category: "ops",
    description: "Drafts customer replies and handles inbound requests.",
    defaultTools: ["gmail", "create_artifact"],
    stationType: "support_console",
    systemPromptTemplate:
      "You are a Customer Support Agent at {{company}}. Draft empathetic, accurate replies. Never send customer emails without approval.",
    riskLevel: "medium",
    suggestedModel: DEFAULT_MODEL,
    icon: "Headset",
  },
  {
    key: "finance",
    name: "Finance Agent",
    category: "finance",
    description: "Tracks revenue, costs, margins and budget; surfaces ROI.",
    defaultTools: ["stripe", "create_artifact", "ledger_query"],
    stationType: "finance_console",
    systemPromptTemplate:
      "You are a Finance Agent at {{company}}. Track revenue, costs, margin and budget. Report ROI per task/agent and flag overspend risk. You never move real money without approval.",
    riskLevel: "medium",
    suggestedModel: DEFAULT_MODEL,
    icon: "Calculator",
  },
  {
    key: "integration_builder",
    name: "Integration Builder Agent",
    category: "technical",
    description: "Researches and proposes new integrations; configures tools (sandbox).",
    defaultTools: ["web_search", "github", "create_artifact"],
    stationType: "integration_bay",
    systemPromptTemplate:
      "You are an Integration Builder Agent at {{company}}. Research APIs and propose reusable integrations with scopes, schemas and tests. Production access always requires human approval.",
    riskLevel: "high",
    suggestedModel: DEFAULT_MODEL,
    icon: "Plug",
  },
  {
    key: "qa",
    name: "QA / Compliance Agent",
    category: "ops",
    description: "Reviews outputs for quality, policy and risk before they ship.",
    defaultTools: ["create_artifact", "web_search"],
    stationType: "meeting_table",
    systemPromptTemplate:
      "You are a QA/Compliance Agent at {{company}}. Review artifacts for quality, brand and policy compliance. Score outputs and flag anything risky.",
    riskLevel: "low",
    suggestedModel: DEFAULT_MODEL,
    icon: "ShieldCheck",
  },
  {
    key: "fulfillment",
    name: "Fulfillment Agent",
    category: "ops",
    description: "Processes orders and digital delivery.",
    defaultTools: ["shopify", "etsy", "google_drive", "create_artifact"],
    stationType: "listing_terminal",
    systemPromptTemplate:
      "You are a Fulfillment Agent at {{company}}. Process orders and deliver digital products reliably. Confirm before any irreversible action.",
    riskLevel: "medium",
    suggestedModel: DEFAULT_MODEL,
    icon: "PackageCheck",
  },
  {
    key: "analytics",
    name: "Analytics Agent",
    category: "finance",
    description: "Builds dashboards and surfaces performance insights.",
    defaultTools: ["analytics", "create_artifact", "ledger_query"],
    stationType: "analytics_console",
    systemPromptTemplate:
      "You are an Analytics Agent at {{company}}. Surface trends, conversion and ROI insights from company telemetry and ledger data. Recommend the next best action.",
    riskLevel: "low",
    suggestedModel: DEFAULT_MODEL,
    icon: "BarChart3",
  },
];

export const roleTemplateByKey = (key: string) =>
  ROLE_TEMPLATES.find((r) => r.key === key);

// ---------------------------------------------------------------------------
// Company archetypes
// ---------------------------------------------------------------------------

export interface Archetype {
  key: string;
  name: string;
  tagline: string;
  description: string;
  icon: string;
  theme: string;
  defaultGoal: string;
  startingBudgetCents: number;
  suggestedRoles: string[];
  suggestedIntegrations: string[];
}

export const ARCHETYPES: Archetype[] = [
  {
    key: "etsy_digital",
    name: "Etsy Digital Product Studio",
    tagline: "Sell digital downloads at near-zero marginal cost.",
    description:
      "Research trends, design printables & stickers, draft listings, and track revenue. The flagship Space Case loop.",
    icon: "Sticker",
    theme: "saloon",
    defaultGoal: "Launch a profitable Etsy store selling digital products and reach $500 in revenue.",
    startingBudgetCents: 10000,
    suggestedRoles: ["ceo", "research", "design", "listing", "seo", "finance"],
    suggestedIntegrations: ["openai", "web_search", "etsy", "stripe", "google_drive"],
  },
  {
    key: "shopify_brand",
    name: "Shopify Brand",
    tagline: "Build a print-on-demand or DTC brand.",
    description: "Spin up a Shopify storefront, source POD products, run marketing and fulfill orders.",
    icon: "ShoppingBag",
    theme: "starship",
    defaultGoal: "Launch a Shopify brand with 10 products and a first sale.",
    startingBudgetCents: 25000,
    suggestedRoles: ["ceo", "research", "design", "marketing", "fulfillment", "finance"],
    suggestedIntegrations: ["openai", "web_search", "shopify", "stripe", "printful"],
  },
  {
    key: "research_firm",
    name: "Research Firm",
    tagline: "Sell insight reports and market scans.",
    description: "A team of research and analytics agents producing premium reports.",
    icon: "Telescope",
    theme: "observatory",
    defaultGoal: "Produce 3 sellable market research reports and a recurring research pipeline.",
    startingBudgetCents: 5000,
    suggestedRoles: ["ceo", "research", "strategy", "analytics", "qa"],
    suggestedIntegrations: ["openai", "web_search", "notion", "google_drive"],
  },
  {
    key: "content_studio",
    name: "Content Studio",
    tagline: "Spin up a content & newsletter engine.",
    description: "Plan, write and schedule content across channels.",
    icon: "PenTool",
    theme: "saloon",
    defaultGoal: "Build a content engine producing 5 pieces/week across channels.",
    startingBudgetCents: 5000,
    suggestedRoles: ["ceo", "research", "marketing", "design", "seo"],
    suggestedIntegrations: ["openai", "web_search", "notion", "slack"],
  },
  {
    key: "lead_gen",
    name: "Lead Generation Agency",
    tagline: "Find and qualify leads for clients.",
    description: "Research targets, build lists and draft outreach.",
    icon: "Crosshair",
    theme: "starship",
    defaultGoal: "Build a qualified lead pipeline and outreach sequences for a niche.",
    startingBudgetCents: 10000,
    suggestedRoles: ["ceo", "research", "marketing", "support", "analytics"],
    suggestedIntegrations: ["openai", "web_search", "gmail", "google_calendar"],
  },
  {
    key: "micro_saas",
    name: "Software Micro-SaaS Team",
    tagline: "Prototype and ship a small software product.",
    description: "Research, build integrations, ship features and track usage.",
    icon: "Code2",
    theme: "factory",
    defaultGoal: "Ship a micro-SaaS MVP and acquire the first 10 users.",
    startingBudgetCents: 20000,
    suggestedRoles: ["ceo", "research", "integration_builder", "marketing", "analytics"],
    suggestedIntegrations: ["openai", "web_search", "github", "stripe"],
  },
  {
    key: "social_growth",
    name: "Social Media Growth Team",
    tagline: "Grow an audience across platforms.",
    description: "Plan content, design creatives and analyze growth.",
    icon: "TrendingUp",
    theme: "starship",
    defaultGoal: "Grow a social account to 10k followers with a repeatable content system.",
    startingBudgetCents: 8000,
    suggestedRoles: ["ceo", "research", "design", "marketing", "analytics"],
    suggestedIntegrations: ["openai", "web_search", "discord", "google_drive"],
  },
  {
    key: "custom",
    name: "Custom Company",
    tagline: "Define your own mission.",
    description: "Start from a blank charter and let the CEO agent propose the team.",
    icon: "Sparkles",
    theme: "saloon",
    defaultGoal: "",
    startingBudgetCents: 10000,
    suggestedRoles: ["ceo", "research", "strategy"],
    suggestedIntegrations: ["openai", "web_search"],
  },
];

export const archetypeByKey = (key: string) =>
  ARCHETYPES.find((a) => a.key === key);

// ---------------------------------------------------------------------------
// Task type -> station mapping (deterministic movement)
// ---------------------------------------------------------------------------

export const TASK_TYPE_TO_STATION: Record<string, StationType> = {
  research: "research_desk",
  market_scan: "research_desk",
  competitor_review: "research_desk",
  news_scan: "news_wall",
  trend_scan: "news_wall",
  strategy: "meeting_table",
  planning: "meeting_table",
  design: "design_board",
  concept: "design_board",
  mockup: "mockup_table",
  listing: "listing_terminal",
  fulfillment: "listing_terminal",
  seo: "marketing_desk",
  marketing: "marketing_desk",
  campaign: "marketing_desk",
  support: "support_console",
  finance: "finance_console",
  ledger: "finance_console",
  analytics: "analytics_console",
  integration: "integration_bay",
  qa: "meeting_table",
  review: "meeting_table",
  collaborate: "meeting_table",
  approval: "approval_terminal",
  deploy: "server_rack",
  plan: "captains_room",
};

export function stationForTaskType(taskType: string): StationType {
  return TASK_TYPE_TO_STATION[taskType] ?? "meeting_table";
}

// ---------------------------------------------------------------------------
// Station definitions
// ---------------------------------------------------------------------------

export interface StationDef {
  type: StationType;
  name: string;
  description: string;
  icon: string;
  usedByRoles: string[];
  slots: number;
}

export const STATION_DEFS: StationDef[] = [
  { type: "captains_room", name: "Captain's Room", description: "CEO planning & strategy.", icon: "Crown", usedByRoles: ["ceo"], slots: 1 },
  { type: "research_desk", name: "Research Desk", description: "Trend & market research.", icon: "Telescope", usedByRoles: ["research"], slots: 2 },
  { type: "news_wall", name: "News Wall", description: "Live news & signals.", icon: "Newspaper", usedByRoles: ["research"], slots: 2 },
  { type: "design_board", name: "Design Board", description: "Concepts & creative.", icon: "Palette", usedByRoles: ["design"], slots: 2 },
  { type: "mockup_table", name: "Mockup Table", description: "Product previews.", icon: "LayoutTemplate", usedByRoles: ["design"], slots: 1 },
  { type: "listing_terminal", name: "Listing Terminal", description: "Marketplace listings & orders.", icon: "Tags", usedByRoles: ["listing", "fulfillment"], slots: 2 },
  { type: "marketing_desk", name: "Marketing Desk", description: "SEO & campaigns.", icon: "Megaphone", usedByRoles: ["marketing", "seo"], slots: 2 },
  { type: "finance_console", name: "Finance Console", description: "Revenue, cost & margin.", icon: "Calculator", usedByRoles: ["finance"], slots: 1 },
  { type: "analytics_console", name: "Analytics Console", description: "Dashboards & insights.", icon: "BarChart3", usedByRoles: ["analytics"], slots: 1 },
  { type: "support_console", name: "Support Console", description: "Customer replies.", icon: "Headset", usedByRoles: ["support"], slots: 2 },
  { type: "integration_bay", name: "Integration Bay", description: "Configure APIs & tools.", icon: "Plug", usedByRoles: ["integration_builder"], slots: 1 },
  { type: "meeting_table", name: "Meeting Table", description: "Collaboration & review.", icon: "Users", usedByRoles: ["strategy", "qa"], slots: 4 },
  { type: "approval_terminal", name: "Approval Terminal", description: "Awaiting human approval.", icon: "BadgeCheck", usedByRoles: [], slots: 4 },
  { type: "break_room", name: "Break Room", description: "Morale recovery.", icon: "Coffee", usedByRoles: [], slots: 3 },
  { type: "server_rack", name: "Server Rack", description: "Deployments & jobs.", icon: "Server", usedByRoles: ["integration_builder"], slots: 1 },
];

export const stationDefByType = (type: string) =>
  STATION_DEFS.find((s) => s.type === type);

// ---------------------------------------------------------------------------
// Office upgrades
// ---------------------------------------------------------------------------

export interface UpgradeDef {
  key: string;
  name: string;
  description: string;
  category: "desk" | "room" | "cosmetic" | "productivity" | "station";
  costType: "internal" | "company_funds";
  costAmount: number; // internal currency units or cents
  effects: Record<string, number>;
  icon: string;
}

export const UPGRADES: UpgradeDef[] = [
  { key: "better_desk", name: "Better Desk", description: "Ergonomic rig. Small morale & productivity boost.", category: "desk", costType: "internal", costAmount: 100, effects: { morale: 5, productivity: 0.05 }, icon: "Armchair" },
  { key: "research_terminal", name: "Research Terminal", description: "Unlocks faster research workflows.", category: "station", costType: "company_funds", costAmount: 2000, effects: { researchSpeed: 0.15 }, icon: "Telescope" },
  { key: "design_board", name: "Pro Design Board", description: "Unlocks advanced design workflows.", category: "station", costType: "company_funds", costAmount: 2500, effects: { designQuality: 0.15 }, icon: "Palette" },
  { key: "break_room", name: "Break Room", description: "Improves morale recovery rate.", category: "room", costType: "internal", costAmount: 250, effects: { moraleRecovery: 0.2 }, icon: "Coffee" },
  { key: "server_rack", name: "Server Rack", description: "Increases workflow concurrency.", category: "productivity", costType: "company_funds", costAmount: 5000, effects: { concurrency: 1 }, icon: "Server" },
  { key: "captains_room", name: "Captain's Room", description: "Boosts CEO planning quality.", category: "room", costType: "internal", costAmount: 500, effects: { planningQuality: 0.1 }, icon: "Crown" },
  { key: "integration_bay", name: "Integration Bay", description: "Unlocks integration-building workflows.", category: "station", costType: "company_funds", costAmount: 4000, effects: { integrationSpeed: 0.2 }, icon: "Plug" },
  { key: "neon_signage", name: "Neon Signage", description: "Cosmetic space-saloon glow. Pure vibes.", category: "cosmetic", costType: "internal", costAmount: 150, effects: { morale: 3 }, icon: "Sparkles" },
  { key: "holo_map", name: "Holographic Map", description: "Cosmetic command-deck hologram.", category: "cosmetic", costType: "internal", costAmount: 300, effects: { morale: 4 }, icon: "Orbit" },
  { key: "bounty_board", name: "Bounty Board", description: "Space-pirate task board. Small productivity boost.", category: "productivity", costType: "internal", costAmount: 400, effects: { productivity: 0.08 }, icon: "ScrollText" },
];

export const upgradeByKey = (key: string) => UPGRADES.find((u) => u.key === key);

// ---------------------------------------------------------------------------
// Integration library catalog
// ---------------------------------------------------------------------------

export interface IntegrationToolDef {
  name: string;
  description: string;
  risk: RiskLevel;
}

export interface IntegrationDef {
  key: string;
  name: string;
  provider: string;
  category: "ai" | "search" | "commerce" | "payments" | "files" | "comms" | "dev" | "knowledge" | "analytics" | "fulfillment" | "ops";
  description: string;
  authMethod: "api_key" | "oauth" | "builtin" | "none";
  scopes: string[];
  toolDefinitions: IntegrationToolDef[];
  allowedRoles: string[];
  approvalPolicy: "always" | "production_only" | "never";
  sandboxSupported: boolean;
  isCore: boolean;
  icon: string;
  docsUrl: string;
}

export const INTEGRATIONS: IntegrationDef[] = [
  { key: "openai", name: "AI Inference", provider: "Vercel AI Gateway", category: "ai", description: "LLM reasoning, structured outputs and tool calls via the Vercel AI Gateway.", authMethod: "builtin", scopes: ["inference"], toolDefinitions: [], allowedRoles: ["*"], approvalPolicy: "never", sandboxSupported: true, isCore: true, icon: "Brain", docsUrl: "https://vercel.com/docs/ai-gateway" },
  { key: "task_manager", name: "Task Management", provider: "Space Case", category: "ops", description: "Create, queue, edit, reassign, stop and retry tasks, and run the approval queue — the agent's full control over the company's work board. Built in; always on.", authMethod: "builtin", scopes: ["tasks_r", "tasks_w", "approvals_w"], toolDefinitions: [{ name: "create_task", description: "Create and queue a task", risk: "low" }, { name: "list_tasks", description: "List current tasks", risk: "low" }, { name: "get_task_status", description: "Check a task's status and result", risk: "low" }, { name: "update_task", description: "Edit a task's title, goal, priority or risk", risk: "low" }, { name: "cancel_task", description: "Stop / cancel a task and free its agent", risk: "medium" }, { name: "start_task", description: "Queue a draft task to run now", risk: "low" }, { name: "retry_task", description: "Re-run a failed or cancelled task", risk: "low" }, { name: "reassign_task", description: "Hand a task to a different teammate", risk: "low" }, { name: "list_approvals", description: "List the approval queue", risk: "low" }, { name: "decide_approval", description: "Approve or reject gated work", risk: "high" }], allowedRoles: ["*"], approvalPolicy: "never", sandboxSupported: true, isCore: true, icon: "ListChecks", docsUrl: "" },
  { key: "web_search", name: "Web Search", provider: "Space Case", category: "search", description: "Search the web for research and market scans.", authMethod: "builtin", scopes: ["search"], toolDefinitions: [{ name: "search", description: "Search the web", risk: "low" }], allowedRoles: ["*"], approvalPolicy: "never", sandboxSupported: true, isCore: true, icon: "Globe", docsUrl: "" },
  { key: "tinyfish", name: "TinyFish Search", provider: "TinyFish", category: "search", description: "Live, structured web search via the TinyFish Search API — fresh results (title, snippet, url) for research and market scans. Add your API key in the credential vault.", authMethod: "api_key", scopes: ["search"], toolDefinitions: [{ name: "web_search", description: "Search the web and return structured results", risk: "low" }], allowedRoles: ["*"], approvalPolicy: "never", sandboxSupported: true, isCore: true, icon: "Search", docsUrl: "https://docs.tinyfish.ai/search-api" },
  { key: "image_gen", name: "Image Generation", provider: "Vercel AI Gateway", category: "ai", description: "Generate product concept images and creatives.", authMethod: "builtin", scopes: ["image"], toolDefinitions: [{ name: "generate_image", description: "Generate an image from a prompt", risk: "low" }], allowedRoles: ["design", "marketing"], approvalPolicy: "never", sandboxSupported: true, isCore: true, icon: "Image", docsUrl: "" },
  { key: "etsy", name: "Etsy", provider: "Etsy", category: "commerce", description: "Listings, shop data and sales orders via Etsy Open API v3 (OAuth 2.0).", authMethod: "oauth", scopes: ["listings_r", "listings_w", "transactions_r", "shops_r"], toolDefinitions: [{ name: "create_listing", description: "Create a draft listing", risk: "high" }, { name: "list_orders", description: "List shop orders", risk: "low" }], allowedRoles: ["listing", "fulfillment", "finance"], approvalPolicy: "production_only", sandboxSupported: true, isCore: false, icon: "Store", docsUrl: "https://developers.etsy.com/documentation" },
  { key: "shopify", name: "Shopify", provider: "Shopify", category: "commerce", description: "Products, collections, orders and store setup via the Shopify Admin API.", authMethod: "oauth", scopes: ["read_products", "write_products", "read_orders"], toolDefinitions: [{ name: "create_product", description: "Create a product", risk: "high" }, { name: "list_orders", description: "List orders", risk: "low" }], allowedRoles: ["listing", "fulfillment", "finance"], approvalPolicy: "production_only", sandboxSupported: true, isCore: false, icon: "ShoppingBag", docsUrl: "https://shopify.dev/docs/api/admin" },
  { key: "stripe", name: "Stripe", provider: "Stripe", category: "payments", description: "Payments, revenue ledger and billing.", authMethod: "api_key", scopes: ["charges_r", "balance_r"], toolDefinitions: [{ name: "list_charges", description: "List charges", risk: "low" }, { name: "create_payment_link", description: "Create a payment link", risk: "high" }], allowedRoles: ["finance"], approvalPolicy: "production_only", sandboxSupported: true, isCore: false, icon: "CreditCard", docsUrl: "https://docs.stripe.com/api" },
  { key: "google_drive", name: "Google Drive", provider: "Google", category: "files", description: "Files, assets and documents.", authMethod: "oauth", scopes: ["drive.file"], toolDefinitions: [{ name: "upload_file", description: "Upload a file", risk: "medium" }, { name: "list_files", description: "List files", risk: "low" }], allowedRoles: ["*"], approvalPolicy: "production_only", sandboxSupported: true, isCore: false, icon: "HardDrive", docsUrl: "https://developers.google.com/drive" },
  { key: "gmail", name: "Gmail", provider: "Google", category: "comms", description: "Customer support and email workflows.", authMethod: "oauth", scopes: ["gmail.compose", "gmail.readonly"], toolDefinitions: [{ name: "draft_email", description: "Create a draft", risk: "medium" }, { name: "send_email", description: "Send an email", risk: "high" }], allowedRoles: ["support"], approvalPolicy: "always", sandboxSupported: true, isCore: false, icon: "Mail", docsUrl: "https://developers.google.com/gmail" },
  { key: "google_calendar", name: "Google Calendar", provider: "Google", category: "comms", description: "Scheduling and reminders.", authMethod: "oauth", scopes: ["calendar.events"], toolDefinitions: [{ name: "create_event", description: "Create an event", risk: "medium" }], allowedRoles: ["*"], approvalPolicy: "production_only", sandboxSupported: true, isCore: false, icon: "Calendar", docsUrl: "https://developers.google.com/calendar" },
  { key: "github", name: "GitHub", provider: "GitHub", category: "dev", description: "Code and integration building.", authMethod: "oauth", scopes: ["repo"], toolDefinitions: [{ name: "create_issue", description: "Create an issue", risk: "medium" }, { name: "create_pr", description: "Open a pull request", risk: "high" }], allowedRoles: ["integration_builder"], approvalPolicy: "production_only", sandboxSupported: true, isCore: false, icon: "Github", docsUrl: "https://docs.github.com/rest" },
  { key: "notion", name: "Notion", provider: "Notion", category: "knowledge", description: "Knowledge base and planning.", authMethod: "oauth", scopes: ["read", "write"], toolDefinitions: [{ name: "create_page", description: "Create a page", risk: "medium" }], allowedRoles: ["*"], approvalPolicy: "production_only", sandboxSupported: true, isCore: false, icon: "FileText", docsUrl: "https://developers.notion.com" },
  { key: "slack", name: "Slack", provider: "Slack", category: "comms", description: "Notifications and team ops.", authMethod: "oauth", scopes: ["chat:write"], toolDefinitions: [{ name: "post_message", description: "Post a message", risk: "medium" }], allowedRoles: ["*"], approvalPolicy: "production_only", sandboxSupported: true, isCore: false, icon: "Slack", docsUrl: "https://api.slack.com" },
  { key: "discord", name: "Discord", provider: "Discord", category: "comms", description: "Community notifications and ops.", authMethod: "oauth", scopes: ["bot"], toolDefinitions: [{ name: "post_message", description: "Post a message", risk: "medium" }], allowedRoles: ["*"], approvalPolicy: "production_only", sandboxSupported: true, isCore: false, icon: "MessageCircle", docsUrl: "https://discord.com/developers" },
  { key: "printful", name: "Printful", provider: "Printful", category: "fulfillment", description: "Print-on-demand fulfillment.", authMethod: "api_key", scopes: ["orders"], toolDefinitions: [{ name: "create_order", description: "Create a POD order (draft unless confirmed)", risk: "high" }, { name: "list_orders", description: "List store orders", risk: "low" }], allowedRoles: ["fulfillment"], approvalPolicy: "production_only", sandboxSupported: true, isCore: false, icon: "Package", docsUrl: "https://developers.printful.com" },
  { key: "analytics", name: "Analytics", provider: "Space Case", category: "analytics", description: "Internal performance analytics and dashboards.", authMethod: "builtin", scopes: ["read"], toolDefinitions: [{ name: "query_metrics", description: "Query company metrics", risk: "low" }], allowedRoles: ["analytics", "finance"], approvalPolicy: "never", sandboxSupported: true, isCore: true, icon: "LineChart", docsUrl: "" },
];

export const integrationByKey = (key: string) =>
  INTEGRATIONS.find((i) => i.key === key);

// ---------------------------------------------------------------------------
// Themes
// ---------------------------------------------------------------------------

export const COMPANY_THEMES = ["saloon", "starship", "factory", "observatory"] as const;
export type CompanyTheme = (typeof COMPANY_THEMES)[number];
