import { internalMutation } from "./_generated/server";

/**
 * Retired MCP OAuth records are no longer accepted by the website plugin.
 * Keep this bounded cleanup until the legacy rows expire, then the tables can
 * be removed in a separately validated data migration.
 */
export const cleanupExpired = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();

    const embedCodes = await ctx.db
      .query("mcpEmbedCodes")
      .withIndex("by_expires_at", (q) => q.lte("expiresAt", now))
      .take(100);
    for (const row of embedCodes) await ctx.db.delete(row._id);

    const codes = await ctx.db
      .query("mcpOAuthCodes")
      .withIndex("by_expires_at", (q) => q.lte("expiresAt", now))
      .take(100);
    for (const row of codes) await ctx.db.delete(row._id);

    const sessions = await ctx.db
      .query("mcpOAuthSessions")
      .withIndex("by_refresh_expiry", (q) => q.lte("refreshExpiresAt", now))
      .take(50);
    for (const session of sessions) {
      const tokens = await ctx.db
        .query("mcpOAuthRefreshTokens")
        .withIndex("by_session", (q) => q.eq("sessionId", session._id))
        .take(100);
      for (const token of tokens) await ctx.db.delete(token._id);
      await ctx.db.delete(session._id);
    }

    const oldTokens = await ctx.db
      .query("mcpOAuthRefreshTokens")
      .withIndex("by_created_at", (q) =>
        q.lt("createdAt", now - 60 * 24 * 60 * 60 * 1000),
      )
      .take(100);
    for (const token of oldTokens) {
      const session = await ctx.db.get(token.sessionId);
      if (!session || session.revokedAt || session.refreshExpiresAt <= now) {
        await ctx.db.delete(token._id);
      }
    }
  },
});
