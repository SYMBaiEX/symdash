import { createOpenAI } from "@ai-sdk/openai";
import { embed } from "ai";
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type ActionCtx,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { api, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { resolveApiKey } from "./lib/integrationAuth";
import { getGateway } from "./lib/ai";
import {
  requireCompanyRole,
  tryCompany,
  now,
} from "./lib/access";
import { viewerCanAccessChannel } from "./rooms";
import {
  chooseSemanticEmbeddingRoute,
  isCanonicalEmbedding,
  memoryRecallScore,
  normalizeSemanticText,
  semanticSourceHash,
  SEMANTIC_EMBEDDING_DIMENSIONS,
  SEMANTIC_EMBEDDING_MODEL,
  SEMANTIC_EMBEDDING_VERSION,
  type SemanticSourceType,
} from "@/lib/semantic-contract";
import { AI_TIMEOUTS, privateTelemetry } from "./lib/aiRuntime";

const sourceTypeValidator = v.union(
  v.literal("agentMemory"),
  v.literal("roomMessage"),
  v.literal("artifact"),
);
const MAX_SEARCH_RESULTS = 50;
const MAX_BACKFILL_PAGE = 50;
type EmbedSourceStatus =
  | "missing"
  | "current"
  | "unavailable"
  | "stored"
  | "changed";
type MessageSearchResult = {
  id: Id<"roomMessages">;
  roomId: Id<"chatRooms">;
  roomName: string;
  authorName: string;
  authorAvatarUrl: string | null;
  content: string;
  createdAt: number;
};
type ArtifactSearchResult = {
  id: Id<"artifacts">;
  kind: Doc<"artifacts">["kind"];
  title: string;
  preview: string | null;
  createdAt: number;
};

function sourceText(
  sourceType: SemanticSourceType,
  row: Doc<"agentMemory"> | Doc<"roomMessages"> | Doc<"artifacts">,
): string | null {
  if (sourceType === "agentMemory") {
    return normalizeSemanticText((row as Doc<"agentMemory">).content);
  }
  if (sourceType === "roomMessage") {
    const message = row as Doc<"roomMessages">;
    if (message.deletedAt != null) return null;
    return normalizeSemanticText(message.content);
  }
  const artifact = row as Doc<"artifacts">;
  if (artifact.deletedAt != null) return null;
  return normalizeSemanticText(
    [artifact.title, artifact.content, artifact.url].filter(Boolean).join("\n"),
  );
}

function semanticScopeKey(
  companyId: Id<"companies">,
  sourceType: SemanticSourceType,
): string {
  return `${companyId}:${sourceType}`;
}

async function getSource(
  ctx: QueryCtx | MutationCtx,
  sourceType: SemanticSourceType,
  sourceId: string,
) {
  if (sourceType === "agentMemory") {
    return await ctx.db.get(sourceId as Id<"agentMemory">);
  }
  if (sourceType === "roomMessage") {
    return await ctx.db.get(sourceId as Id<"roomMessages">);
  }
  return await ctx.db.get(sourceId as Id<"artifacts">);
}

async function embeddingForCompany(
  ctx: ActionCtx,
  companyId: Id<"companies">,
  value: string,
): Promise<number[] | null> {
  const runtime = await ctx.runQuery(internal.aiSettings.getRuntimeConfig, {
    companyId,
  });
  const openAiKey =
    runtime.provider === "openai"
      ? await resolveApiKey(ctx, companyId, "ai_openai", "OPENAI_API_KEY")
      : undefined;
  const hasGateway = Boolean(
    process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN,
  );
  const route = chooseSemanticEmbeddingRoute(
    runtime.provider,
    Boolean(openAiKey),
    hasGateway,
  );
  if (route === "unavailable") return null;

  const model =
    route === "direct-openai"
      ? createOpenAI({ apiKey: openAiKey! }).embeddingModel(
          "text-embedding-3-small",
        )
      : getGateway().embeddingModel(SEMANTIC_EMBEDDING_MODEL);
  const result = await embed({
    model,
    value,
    maxRetries: 1,
    abortSignal: AbortSignal.timeout(AI_TIMEOUTS.embedding.totalMs),
    telemetry: privateTelemetry(ctx, {
      functionId: "semantic_embedding",
      companyId,
    }),
    providerOptions: {
      openai: { dimensions: SEMANTIC_EMBEDDING_DIMENSIONS },
    },
  });
  return isCanonicalEmbedding(result.embedding) ? result.embedding : null;
}

export const loadSourceForEmbedding = internalQuery({
  args: {
    companyId: v.id("companies"),
    sourceType: sourceTypeValidator,
    sourceId: v.string(),
  },
  handler: async (ctx, args): Promise<{
    text: string;
    existing: {
      sourceHash: string;
      model: string;
      version: string;
    } | null;
  } | null> => {
    const row = await getSource(ctx, args.sourceType, args.sourceId);
    if (!row || row.companyId !== args.companyId) return null;
    const text = sourceText(args.sourceType, row);
    if (!text) return null;
    const existing = await ctx.db
      .query("semanticDocuments")
      .withIndex("by_source", (q) =>
        q.eq("sourceType", args.sourceType).eq("sourceId", args.sourceId),
      )
      .first();
    return {
      text,
      existing:
        existing && existing.companyId === args.companyId
          ? {
              sourceHash: existing.sourceHash,
              model: existing.model,
              version: existing.version,
            }
          : null,
    };
  },
});

export const saveEmbedding = internalMutation({
  args: {
    companyId: v.id("companies"),
    sourceType: sourceTypeValidator,
    sourceId: v.string(),
    sourceText: v.string(),
    sourceHash: v.string(),
    embedding: v.array(v.float64()),
  },
  handler: async (ctx, args): Promise<{ stored: boolean }> => {
    if (!isCanonicalEmbedding(args.embedding)) return { stored: false };
    const row = await getSource(ctx, args.sourceType, args.sourceId);
    const currentText =
      row && row.companyId === args.companyId
        ? sourceText(args.sourceType, row)
        : null;
    const existing = await ctx.db
      .query("semanticDocuments")
      .withIndex("by_source", (q) =>
        q.eq("sourceType", args.sourceType).eq("sourceId", args.sourceId),
      )
      .collect();
    // Re-check the source inside the write transaction. Deleted or edited rows
    // can never receive the vector produced for an earlier snapshot.
    if (!currentText || currentText !== args.sourceText) {
      for (const item of existing) await ctx.db.delete(item._id);
      return { stored: false };
    }
    const timestamp = now();
    const keep = existing[0];
    if (keep) {
      await ctx.db.patch(keep._id, {
        companyId: args.companyId,
        scopeKey: semanticScopeKey(args.companyId, args.sourceType),
        sourceHash: args.sourceHash,
        model: SEMANTIC_EMBEDDING_MODEL,
        version: SEMANTIC_EMBEDDING_VERSION,
        embedding: args.embedding,
        updatedAt: timestamp,
      });
      for (const duplicate of existing.slice(1)) {
        await ctx.db.delete(duplicate._id);
      }
    } else {
      await ctx.db.insert("semanticDocuments", {
        companyId: args.companyId,
        sourceType: args.sourceType,
        scopeKey: semanticScopeKey(args.companyId, args.sourceType),
        sourceId: args.sourceId,
        sourceHash: args.sourceHash,
        model: SEMANTIC_EMBEDDING_MODEL,
        version: SEMANTIC_EMBEDDING_VERSION,
        embedding: args.embedding,
        createdAt: timestamp,
        updatedAt: timestamp,
      });
    }
    return { stored: true };
  },
});

/** Best-effort single-source job. Missing provider config is a safe no-op. */
export const embedSource = internalAction({
  args: {
    companyId: v.id("companies"),
    sourceType: sourceTypeValidator,
    sourceId: v.string(),
  },
  handler: async (ctx, args): Promise<{ status: EmbedSourceStatus }> => {
    const source = await ctx.runQuery(internal.semantic.loadSourceForEmbedding, args);
    if (!source) return { status: "missing" as const };
    const hash = await semanticSourceHash(source.text);
    if (
      source.existing?.sourceHash === hash &&
      source.existing.model === SEMANTIC_EMBEDDING_MODEL &&
      source.existing.version === SEMANTIC_EMBEDDING_VERSION
    ) {
      return { status: "current" as const };
    }
    try {
      const embedding = await embeddingForCompany(ctx, args.companyId, source.text);
      if (!embedding) return { status: "unavailable" as const };
      const result = await ctx.runMutation(internal.semantic.saveEmbedding, {
        ...args,
        sourceText: source.text,
        sourceHash: hash,
        embedding,
      });
      return { status: result.stored ? ("stored" as const) : ("changed" as const) };
    } catch {
      return { status: "unavailable" as const };
    }
  },
});

export const hydrateMessageHits = internalQuery({
  args: {
    companyId: v.id("companies"),
    semanticIds: v.array(v.id("semanticDocuments")),
    roomId: v.optional(v.id("chatRooms")),
  },
  handler: async (ctx, args): Promise<MessageSearchResult[]> => {
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];
    const out = [];
    for (const semanticId of args.semanticIds) {
      const semantic = await ctx.db.get(semanticId);
      if (
        !semantic ||
        semantic.companyId !== args.companyId ||
        semantic.sourceType !== "roomMessage"
      ) continue;
      const message = await ctx.db.get(
        semantic.sourceId as Id<"roomMessages">,
      );
      if (
        !message ||
        message.companyId !== args.companyId ||
        message.deletedAt != null ||
        !message.content.trim() ||
        (args.roomId && message.roomId !== args.roomId)
      ) continue;
      const room = await ctx.db.get(message.roomId);
      if (
        !room ||
        room.status === "archived" ||
        !(await viewerCanAccessChannel(ctx, room))
      ) continue;
      let authorName = "System";
      if (message.authorAgentId) {
        authorName = (await ctx.db.get(message.authorAgentId))?.name ?? "Agent";
      } else if (message.authorUserId === access.userId) {
        authorName = "You";
      } else if (message.authorUserId) {
        const profile = await ctx.db
          .query("profiles")
          .withIndex("by_user", (q) => q.eq("userId", message.authorUserId!))
          .unique();
        const user = await ctx.db.get(message.authorUserId);
        authorName =
          profile?.displayName ||
          (user as { name?: string; email?: string } | null)?.name ||
          (user as { name?: string; email?: string } | null)?.email ||
          "User";
      }
      out.push({
        id: message._id,
        roomId: message.roomId,
        roomName: room.name,
        authorName,
        authorAvatarUrl: null,
        content: message.content,
        createdAt: message.createdAt,
      });
    }
    return out;
  },
});

/** Action auth bridge; prevents unauthorized callers from spending embeddings. */
export const canAccessCompany = internalQuery({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args): Promise<boolean> =>
    Boolean(await tryCompany(ctx, args.companyId)),
});

/** Hybrid search: lexical results remain authoritative fallback and are merged. */
export const searchMessages = action({
  args: {
    companyId: v.id("companies"),
    query: v.string(),
    roomId: v.optional(v.id("chatRooms")),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<MessageSearchResult[]> => {
    if (
      !(await ctx.runQuery(internal.semantic.canAccessCompany, {
        companyId: args.companyId,
      }))
    ) return [];
    const term = normalizeSemanticText(args.query);
    if (term.length < 2) return [];
    const limit = Math.max(1, Math.min(args.limit ?? 30, MAX_SEARCH_RESULTS));
    const lexical: MessageSearchResult[] = await ctx.runQuery(
      api.rooms.searchMessages,
      {
        ...args,
        query: term,
        limit,
      },
    );
    try {
      const vector = await embeddingForCompany(ctx, args.companyId, term);
      if (!vector) return lexical;
      const hits = await ctx.vectorSearch("semanticDocuments", "by_embedding", {
        vector,
        limit: Math.min(limit * 3, 100),
        filter: (q) =>
          q.eq(
            "scopeKey",
            semanticScopeKey(args.companyId, "roomMessage"),
          ),
      });
      const semantic = await ctx.runQuery(internal.semantic.hydrateMessageHits, {
        companyId: args.companyId,
        semanticIds: hits.map((hit) => hit._id),
        roomId: args.roomId,
      });
      const merged = new Map(lexical.map((row) => [String(row.id), row]));
      for (const row of semantic) merged.set(String(row.id), row);
      return [...merged.values()].slice(0, limit);
    } catch {
      return lexical;
    }
  },
});

export const hydrateMemoryHits = internalQuery({
  args: {
    companyId: v.id("companies"),
    agentId: v.id("agents"),
    hits: v.array(
      v.object({ semanticId: v.id("semanticDocuments"), score: v.number() }),
    ),
  },
  handler: async (
    ctx,
    args,
  ): Promise<Array<{ memory: Doc<"agentMemory">; semantic: number }>> => {
    const out = [];
    for (const hit of args.hits) {
      const semantic = await ctx.db.get(hit.semanticId);
      if (
        !semantic ||
        semantic.companyId !== args.companyId ||
        semantic.sourceType !== "agentMemory"
      ) continue;
      const memory = await ctx.db.get(semantic.sourceId as Id<"agentMemory">);
      if (
        !memory ||
        memory.companyId !== args.companyId ||
        !(
          (memory.scope === "agent" && memory.agentId === args.agentId) ||
          memory.scope === "company"
        )
      ) continue;
      out.push({ memory, semantic: hit.score });
    }
    return out;
  },
});

export const recallAgentMemory = internalAction({
  args: {
    companyId: v.id("companies"),
    agentId: v.id("agents"),
    query: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<string[]> => {
    const limit = Math.max(1, Math.min(args.limit ?? 6, 20));
    const fallback = await ctx.runQuery(internal.agentMemory.recallForAgent, {
      agentId: args.agentId,
      companyId: args.companyId,
      limit,
    });
    const term = normalizeSemanticText(args.query ?? "");
    if (!term) return fallback;
    try {
      const vector = await embeddingForCompany(ctx, args.companyId, term);
      if (!vector) return fallback;
      const hits = await ctx.vectorSearch("semanticDocuments", "by_embedding", {
        vector,
        limit: Math.min(limit * 5, 100),
        filter: (q) =>
          q.eq(
            "scopeKey",
            semanticScopeKey(args.companyId, "agentMemory"),
          ),
      });
      const hydrated = await ctx.runQuery(internal.semantic.hydrateMemoryHits, {
        companyId: args.companyId,
        agentId: args.agentId,
        hits: hits.map((hit) => ({
          semanticId: hit._id,
          score: hit._score,
        })),
      });
      const timestamp = Date.now();
      const ranked = hydrated
        .sort(
          (a, b) =>
            memoryRecallScore({
              semantic: b.semantic,
              importance: b.memory.importance,
              createdAt: b.memory.createdAt,
              now: timestamp,
            }) -
            memoryRecallScore({
              semantic: a.semantic,
              importance: a.memory.importance,
              createdAt: a.memory.createdAt,
              now: timestamp,
            }),
        )
        .slice(0, limit)
        .map((item) => item.memory.content);
      return ranked.length ? ranked : fallback;
    } catch {
      return fallback;
    }
  },
});

export const hydrateArtifactHits = internalQuery({
  args: {
    companyId: v.id("companies"),
    semanticIds: v.array(v.id("semanticDocuments")),
  },
  handler: async (ctx, args): Promise<ArtifactSearchResult[]> => {
    if (!(await tryCompany(ctx, args.companyId))) return [];
    const out = [];
    for (const semanticId of args.semanticIds) {
      const semantic = await ctx.db.get(semanticId);
      if (
        !semantic ||
        semantic.companyId !== args.companyId ||
        semantic.sourceType !== "artifact"
      ) continue;
      const artifact = await ctx.db.get(semantic.sourceId as Id<"artifacts">);
      if (
        !artifact ||
        artifact.companyId !== args.companyId ||
        artifact.deletedAt != null
      ) continue;
      out.push({
        id: artifact._id,
        kind: artifact.kind,
        title: artifact.title,
        preview: artifact.content?.slice(0, 240) ?? null,
        createdAt: artifact.createdAt,
      });
    }
    return out;
  },
});

/** Secure server surface for future artifact search UI; returns minimal DTOs. */
export const searchArtifacts = action({
  args: {
    companyId: v.id("companies"),
    query: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<ArtifactSearchResult[]> => {
    if (
      !(await ctx.runQuery(internal.semantic.canAccessCompany, {
        companyId: args.companyId,
      }))
    ) return [];
    const term = normalizeSemanticText(args.query);
    if (!term) return [];
    try {
      const vector = await embeddingForCompany(ctx, args.companyId, term);
      if (!vector) return [];
      const hits = await ctx.vectorSearch("semanticDocuments", "by_embedding", {
        vector,
        limit: Math.max(1, Math.min(args.limit ?? 20, MAX_SEARCH_RESULTS)),
        filter: (q) =>
          q.eq("scopeKey", semanticScopeKey(args.companyId, "artifact")),
      });
      return await ctx.runQuery(internal.semantic.hydrateArtifactHits, {
        companyId: args.companyId,
        semanticIds: hits.map((hit) => hit._id),
      });
    } catch {
      return [];
    }
  },
});

async function boundedCompanyPage(
  ctx: MutationCtx | QueryCtx,
  companyId: Id<"companies">,
  sourceType: SemanticSourceType,
  paginationOpts: { numItems: number; cursor: string | null },
) {
  const bounded = {
    ...paginationOpts,
    numItems: Math.max(1, Math.min(paginationOpts.numItems, MAX_BACKFILL_PAGE)),
  };
  if (sourceType === "agentMemory") {
    return await ctx.db
      .query("agentMemory")
      .withIndex("by_company", (q) => q.eq("companyId", companyId))
      .paginate(bounded);
  }
  if (sourceType === "roomMessage") {
    return await ctx.db
      .query("roomMessages")
      .withIndex("by_company", (q) => q.eq("companyId", companyId))
      .paginate(bounded);
  }
  return await ctx.db
    .query("artifacts")
    .withIndex("by_company", (q) => q.eq("companyId", companyId))
    .paginate(bounded);
}

/** Owner/admin-operated bounded page; callers explicitly continue by cursor. */
export const requestBackfill = mutation({
  args: {
    companyId: v.id("companies"),
    sourceType: sourceTypeValidator,
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    await requireCompanyRole(ctx, args.companyId, "admin");
    const page = await boundedCompanyPage(
      ctx,
      args.companyId,
      args.sourceType,
      args.paginationOpts,
    );
    let scheduled = 0;
    for (const row of page.page) {
      if (!sourceText(args.sourceType, row)) continue;
      await ctx.scheduler.runAfter(0, internal.semantic.embedSource, {
        companyId: args.companyId,
        sourceType: args.sourceType,
        sourceId: String(row._id),
      });
      scheduled += 1;
    }
    return {
      scheduled,
      scanned: page.page.length,
      continueCursor: page.continueCursor,
      isDone: page.isDone,
    };
  },
});

/** Bounded status sample for the same cursor page; never scans a full table. */
export const backfillStatus = query({
  args: {
    companyId: v.id("companies"),
    sourceType: sourceTypeValidator,
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    await requireCompanyRole(ctx, args.companyId, "admin");
    const page = await boundedCompanyPage(
      ctx,
      args.companyId,
      args.sourceType,
      args.paginationOpts,
    );
    let eligible = 0;
    let embedded = 0;
    for (const row of page.page) {
      if (!sourceText(args.sourceType, row)) continue;
      eligible += 1;
      const found = await ctx.db
        .query("semanticDocuments")
        .withIndex("by_source", (q) =>
          q.eq("sourceType", args.sourceType).eq("sourceId", String(row._id)),
        )
        .first();
      if (found?.version === SEMANTIC_EMBEDDING_VERSION) embedded += 1;
    }
    return {
      scanned: page.page.length,
      eligible,
      embedded,
      pending: eligible - embedded,
      continueCursor: page.continueCursor,
      isDone: page.isDone,
    };
  },
});
