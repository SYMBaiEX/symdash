import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import type { SemanticSourceType } from "@/lib/semantic-contract";

/** Schedule one bounded embedding job after the source transaction commits. */
export async function scheduleSemanticEmbedding(
  ctx: MutationCtx,
  companyId: Id<"companies">,
  sourceType: SemanticSourceType,
  sourceId: string,
): Promise<void> {
  await ctx.scheduler.runAfter(0, internal.semantic.embedSource, {
    companyId,
    sourceType,
    sourceId,
  });
}

/** Remove stale vector material in the same transaction as a source delete. */
export async function removeSemanticEmbedding(
  ctx: MutationCtx,
  sourceType: SemanticSourceType,
  sourceId: string,
): Promise<void> {
  const rows = await ctx.db
    .query("semanticDocuments")
    .withIndex("by_source", (q) =>
      q.eq("sourceType", sourceType).eq("sourceId", sourceId),
    )
    .collect();
  for (const row of rows) await ctx.db.delete(row._id);
}
