import { z } from "zod";

export const GENERATIVE_UI_VERSION = "symdash.ui.v1" as const;

const shortText = z.string().trim().min(1).max(120);
const bodyText = z.string().trim().min(1).max(2_000);
const toneSchema = z
  .enum(["neutral", "accent", "info", "success", "warning", "danger"])
  .default("neutral");

const heroBlockSchema = z
  .object({
    type: z.literal("hero"),
    eyebrow: z.string().trim().max(60).optional(),
    title: z.string().trim().min(1).max(100),
    description: z.string().trim().max(500).optional(),
    badge: z.string().trim().max(40).optional(),
    tone: toneSchema.optional(),
  })
  .strict();

const metricSchema = z
  .object({
    label: shortText,
    value: z.string().trim().min(1).max(80),
    detail: z.string().trim().max(160).optional(),
    change: z.string().trim().max(40).optional(),
    direction: z.enum(["up", "down", "flat"]).optional(),
    tone: toneSchema.optional(),
  })
  .strict();

const metricsBlockSchema = z
  .object({
    type: z.literal("metrics"),
    title: z.string().trim().max(100).optional(),
    columns: z.number().int().min(1).max(4).optional(),
    items: z.array(metricSchema).min(1).max(8),
  })
  .strict();

const chartDatumSchema = z.record(
  z.string().trim().min(1).max(60),
  z.union([z.string().max(120), z.number().finite()]),
);

const chartSeriesSchema = z
  .object({
    key: z.string().trim().min(1).max(60),
    label: z.string().trim().min(1).max(80),
    tone: toneSchema.optional(),
  })
  .strict();

const chartBlockSchema = z
  .object({
    type: z.literal("chart"),
    title: z.string().trim().min(1).max(100),
    description: z.string().trim().max(240).optional(),
    chart: z.enum(["bar", "line", "area"]),
    xKey: z.string().trim().min(1).max(60),
    data: z.array(chartDatumSchema).min(1).max(40),
    series: z.array(chartSeriesSchema).min(1).max(4),
    showLegend: z.boolean().optional(),
  })
  .strict();

const tableColumnSchema = z
  .object({
    key: z.string().trim().min(1).max(60),
    label: z.string().trim().min(1).max(80),
    align: z.enum(["left", "center", "right"]).optional(),
  })
  .strict();

const tableBlockSchema = z
  .object({
    type: z.literal("table"),
    title: z.string().trim().max(100).optional(),
    description: z.string().trim().max(240).optional(),
    columns: z.array(tableColumnSchema).min(1).max(8),
    rows: z.array(chartDatumSchema).max(30),
  })
  .strict();

const listItemSchema = z
  .object({
    title: shortText,
    description: z.string().trim().max(300).optional(),
    meta: z.string().trim().max(80).optional(),
    status: z.enum(["pending", "active", "complete", "blocked"]).optional(),
  })
  .strict();

const listBlockSchema = z
  .object({
    type: z.literal("list"),
    title: z.string().trim().max(100).optional(),
    ordered: z.boolean().optional(),
    items: z.array(listItemSchema).min(1).max(16),
  })
  .strict();

const progressItemSchema = z
  .object({
    label: shortText,
    value: z.number().finite().min(0),
    max: z.number().finite().positive().default(100),
    detail: z.string().trim().max(120).optional(),
    tone: toneSchema.optional(),
  })
  .strict();

const progressBlockSchema = z
  .object({
    type: z.literal("progress"),
    title: z.string().trim().max(100).optional(),
    items: z.array(progressItemSchema).min(1).max(8),
  })
  .strict();

const timelineItemSchema = z
  .object({
    title: shortText,
    description: z.string().trim().max(300).optional(),
    time: z.string().trim().max(80).optional(),
    status: z.enum(["pending", "active", "complete", "blocked"]).optional(),
  })
  .strict();

const timelineBlockSchema = z
  .object({
    type: z.literal("timeline"),
    title: z.string().trim().max(100).optional(),
    items: z.array(timelineItemSchema).min(1).max(12),
  })
  .strict();

const calloutBlockSchema = z
  .object({
    type: z.literal("callout"),
    title: shortText,
    body: bodyText,
    tone: toneSchema.optional(),
  })
  .strict();

const markdownBlockSchema = z
  .object({
    type: z.literal("markdown"),
    title: z.string().trim().max(100).optional(),
    content: z.string().trim().min(1).max(8_000),
  })
  .strict();

const actionSchema = z
  .object({
    label: z.string().trim().min(1).max(60),
    href: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .describe("An https://, http://, mailto:, or app-relative / path"),
    variant: z.enum(["primary", "secondary", "ghost"]).optional(),
  })
  .strict();

const actionsBlockSchema = z
  .object({
    type: z.literal("actions"),
    title: z.string().trim().max(100).optional(),
    items: z.array(actionSchema).min(1).max(4),
  })
  .strict();

export const generativeUiBlockSchema = z.discriminatedUnion("type", [
  heroBlockSchema,
  metricsBlockSchema,
  chartBlockSchema,
  tableBlockSchema,
  listBlockSchema,
  progressBlockSchema,
  timelineBlockSchema,
  calloutBlockSchema,
  markdownBlockSchema,
  actionsBlockSchema,
]);

export const generativeUiDocumentSchema = z
  .object({
    version: z.literal(GENERATIVE_UI_VERSION),
    title: z.string().trim().min(1).max(100),
    subtitle: z.string().trim().max(300).optional(),
    layout: z.enum(["stack", "grid", "dashboard"]).default("stack"),
    blocks: z.array(generativeUiBlockSchema).min(1).max(24),
  })
  .strict();

/**
 * Provider-facing input boundary for generative UI.
 *
 * Some tool-capable models serialize a nested object as JSON text even when
 * the advertised tool schema calls for an object. Accept that transport shape
 * here and normalize it with parseGenerativeUiDocument before persistence.
 * The durable artifact format remains the validated symdash.ui.v1 object.
 */
export const generativeUiInputSchema = z.union([
  generativeUiDocumentSchema,
  z.string().trim().min(2).max(100_000),
]);

export type GenerativeUiDocument = z.infer<typeof generativeUiDocumentSchema>;
export type GenerativeUiBlock = z.infer<typeof generativeUiBlockSchema>;
export type GenerativeUiTone = z.infer<typeof toneSchema>;

const GENERATIVE_UI_DOCUMENT_GUIDE =
  "The UI document must use version " +
  "`symdash.ui.v1` and 1-24 allowlisted blocks. Available block types: hero, " +
  "metrics, chart (bar/line/area), table, list, progress, timeline, callout, " +
  "markdown, and actions. Prefer a compact hierarchy and truthful data. Actions " +
  "may only link to https/http/mailto or an app-relative path. Never place JSX, " +
  "HTML, JavaScript, CSS, or event handlers in a component artifact. Use markdown " +
  "for long prose, code for source code, and html only when the operator explicitly " +
  "needs a standalone programmable page.";

export const GENERATIVE_UI_AGENT_GUIDE =
  "Use create_artifact with kind `component` by default when the answer benefits " +
  "from visual structure: 3+ metrics, a comparison, chart, plan, timeline, status " +
  "report, or decision brief. Supply the complete document in `ui`. " +
  GENERATIVE_UI_DOCUMENT_GUIDE;

export const GENERATIVE_UI_TASK_GUIDE =
  "Prefer `artifactKind: component` and a complete `artifactUi` when a task " +
  "deliverable benefits from visual structure: 3+ metrics, a comparison, chart, " +
  "plan, timeline, status report, or decision brief. " +
  GENERATIVE_UI_DOCUMENT_GUIDE;

export function parseGenerativeUiDocument(
  value: string | unknown,
):
  | { success: true; data: GenerativeUiDocument }
  | { success: false; error: string } {
  let candidate = value;
  if (typeof value === "string") {
    try {
      candidate = JSON.parse(value);
    } catch {
      return { success: false, error: "The component artifact is not valid JSON." };
    }
  }

  const parsed = generativeUiDocumentSchema.safeParse(candidate);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "The component artifact is invalid.",
    };
  }
  return { success: true, data: parsed.data };
}

export function isSafeArtifactHref(href: string): boolean {
  const value = href.trim();
  if (value.startsWith("/") || value.startsWith("#") || value.startsWith("?")) {
    try {
      const base = new URL("https://symdash.invalid");
      return new URL(value, base).origin === base.origin;
    } catch {
      return false;
    }
  }
  try {
    const url = new URL(value);
    return ["https:", "http:", "mailto:"].includes(url.protocol);
  } catch {
    return false;
  }
}
