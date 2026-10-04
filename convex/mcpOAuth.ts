import { internalMutation, mutation, query } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { getViewerId, requireViewer } from "./lib/access";

const ACCESS_TTL = 60 * 60 * 1000;
const REFRESH_TTL = 30 * 24 * 60 * 60 * 1000;
const CODE_TTL = 10 * 60 * 1000;
const EMBED_CODE_TTL = 60 * 1000;
const READ_SCOPE = "symdash:read";
const WRITE_SCOPE = "symdash:write";
const APP_SCOPE = "symdash:app";

function issuer(): string {
  const value = process.env.MCP_OAUTH_ISSUER ?? process.env.SITE_URL;
  if (!value) throw new Error("MCP_OAUTH_ISSUER is not configured");
  return new URL(value).origin;
}

function allowedClient(clientId: string): boolean {
  try {
    const url = new URL(clientId);
    return (
      url.origin === "https://chatgpt.com" &&
      url.href === clientId &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.pathname === "/oauth/client.json" ||
        /^\/oauth\/[A-Za-z0-9_-]{1,128}\/client\.json$/.test(url.pathname) ||
        url.pathname === "/oauth/codex/client.json" ||
        /^\/oauth\/codex\/[A-Za-z0-9_-]{1,128}\/client\.json$/.test(url.pathname))
    );
  } catch {
    return false;
  }
}

function allowedRedirect(redirectUri: string): boolean {
  try {
    const url = new URL(redirectUri);
    const isChatGPTRedirect =
      url.origin === "https://chatgpt.com" &&
      url.href === redirectUri &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.pathname === "/connector_platform_oauth_redirect" ||
        /^\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/.test(url.pathname));
    const isCodexLoopback =
      url.protocol === "http:" &&
      ["127.0.0.1", "localhost"].includes(url.hostname) &&
      (!url.port || (Number(url.port) >= 1024 && Number(url.port) <= 65535)) &&
      url.href === redirectUri &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      /^\/callback(?:\/[A-Za-z0-9_-]{1,128})?$/.test(url.pathname);
    return isChatGPTRedirect || isCodexLoopback;
  } catch {
    return false;
  }
}

function allowedOAuthPair(clientId: string, redirectUri: string): boolean {
  if (!allowedClient(clientId) || !allowedRedirect(redirectUri)) return false;
  const clientPath = new URL(clientId).pathname;
  const redirectPath = new URL(redirectUri).pathname;
  if (clientPath.startsWith("/oauth/codex/")) {
    if (new URL(redirectUri).protocol !== "http:") return false;
    if (clientPath === "/oauth/codex/client.json") return redirectPath === "/callback";
    const clientCallbackId = clientPath.match(/^\/oauth\/codex\/([A-Za-z0-9_-]{1,128})\/client\.json$/)?.[1];
    const redirectCallbackId = redirectPath.match(/^\/callback\/([A-Za-z0-9_-]{1,128})$/)?.[1];
    return Boolean(clientCallbackId && redirectCallbackId && clientCallbackId === redirectCallbackId);
  }
  if (redirectPath.startsWith("/callback")) return false;
  if (
    clientPath === "/oauth/client.json" &&
    redirectPath === "/connector_platform_oauth_redirect"
  ) {
    return true;
  }
  const clientCallbackId = clientPath.match(/^\/oauth\/([A-Za-z0-9_-]{1,128})\/client\.json$/)?.[1];
  const redirectCallbackId = redirectPath.match(/^\/connector\/oauth\/([A-Za-z0-9_-]{1,128})$/)?.[1];
  return Boolean(clientCallbackId && redirectCallbackId && clientCallbackId === redirectCallbackId);
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomToken(): string {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

async function hash(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return encodeBase64Url(new Uint8Array(digest));
}

async function revokeSessionImpl(ctx: MutationCtx, sessionId: Id<"mcpOAuthSessions">, time: number) {
  const session = await ctx.db.get(sessionId);
  if (session && !session.revokedAt) {
    await ctx.db.patch(sessionId, { revokedAt: time });
  }
}

const tokenResult = v.union(
  v.object({
    access_token: v.string(),
    token_type: v.literal("Bearer"),
    expires_in: v.number(),
    refresh_token: v.string(),
    scope: v.string(),
  }),
  v.null(),
);

/** Called by the signed-in consent page. Only the current viewer gets a code. */
export const createAuthorizationCode = mutation({
  args: {
    clientId: v.string(),
    redirectUri: v.string(),
    resource: v.string(),
    scopes: v.array(v.union(v.literal(READ_SCOPE), v.literal(WRITE_SCOPE), v.literal(APP_SCOPE))),
    codeChallenge: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    if (!allowedOAuthPair(args.clientId, args.redirectUri)) {
      throw new Error("Unsupported OAuth client or redirect URI");
    }
    if (args.resource !== issuer()) throw new Error("Invalid resource");
    if (!args.scopes.includes(READ_SCOPE)) throw new Error("Read scope is required");
    if (!/^[A-Za-z0-9_-]{43}$/.test(args.codeChallenge)) {
      throw new Error("Invalid PKCE challenge");
    }
    const code = randomToken();
    const timestamp = Date.now();
    await ctx.db.insert("mcpOAuthCodes", {
      codeHash: await hash(code),
      userId,
      clientId: args.clientId,
      redirectUri: args.redirectUri,
      resource: args.resource,
      scopes: [...new Set(args.scopes)],
      codeChallenge: args.codeChallenge,
      createdAt: timestamp,
      expiresAt: timestamp + CODE_TTL,
    });
    const profile = await ctx.db.query("profiles").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
    if (profile && !profile.mcpProfileId) {
      await ctx.db.patch(profile._id, { mcpProfileId: crypto.randomUUID() });
    } else if (!profile) {
      await ctx.db.insert("profiles", { userId, mcpProfileId: crypto.randomUUID() });
    }
    return code;
  },
});

/** Create a one-time, short-lived handoff for the authenticated app frame. */
export const createEmbedCode = mutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    const userId = await requireViewer(ctx);
    const code = randomToken();
    const timestamp = Date.now();
    await ctx.db.insert("mcpEmbedCodes", {
      codeHash: await hash(code),
      userId,
      createdAt: timestamp,
      expiresAt: timestamp + EMBED_CODE_TTL,
    });
    return code;
  },
});

/** Atomically consume an embedded-client handoff code. */
export const consumeEmbedCode = mutation({
  args: { code: v.string() },
  returns: v.union(v.id("users"), v.null()),
  handler: async (ctx, args) => {
    if (!/^[A-Za-z0-9_-]{43}$/.test(args.code)) return null;
    const codeHash = await hash(args.code);
    const grant = await ctx.db
      .query("mcpEmbedCodes")
      .withIndex("by_code_hash", (q) => q.eq("codeHash", codeHash))
      .unique();
    if (!grant || grant.expiresAt <= Date.now()) {
      if (grant) await ctx.db.delete(grant._id);
      return null;
    }
    await ctx.db.delete(grant._id);
    const profile = await ctx.db
      .query("profiles")
      .withIndex("by_user", (q) => q.eq("userId", grant.userId))
      .unique();
    if (!profile || profile.bannedAt) return null;
    return grant.userId;
  },
});

/** Authorization-code exchange. PKCE and client/redirect/resource are checked atomically. */
export const exchangeAuthorizationCode = mutation({
  args: {
    code: v.string(),
    codeVerifier: v.string(),
    clientId: v.string(),
    redirectUri: v.string(),
    resource: v.string(),
  },
  returns: tokenResult,
  handler: async (ctx, args) => {
    if (!allowedClient(args.clientId) || !allowedRedirect(args.redirectUri)) return null;
    if (args.resource !== issuer()) return null;
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(args.codeVerifier)) return null;
    const codeHash = await hash(args.code);
    const code = await ctx.db.query("mcpOAuthCodes").withIndex("by_code_hash", (q) => q.eq("codeHash", codeHash)).unique();
    if (!code) return null;
    const verifierHash = await hash(args.codeVerifier);
    if (
      code.expiresAt <= Date.now() ||
      code.clientId !== args.clientId ||
      code.redirectUri !== args.redirectUri ||
      code.resource !== args.resource ||
      verifierHash !== code.codeChallenge
    ) {
      return null;
    }
    await ctx.db.delete(code._id);
    const accessToken = randomToken();
    const refreshToken = randomToken();
    const timestamp = Date.now();
    const sessionId = await ctx.db.insert("mcpOAuthSessions", {
      userId: code.userId,
      clientId: code.clientId,
      redirectUri: code.redirectUri,
      resource: code.resource,
      scopes: code.scopes,
      accessTokenHash: await hash(accessToken),
      accessExpiresAt: timestamp + ACCESS_TTL,
      refreshExpiresAt: timestamp + REFRESH_TTL,
      createdAt: timestamp,
    });
    await ctx.db.insert("mcpOAuthRefreshTokens", {
      sessionId,
      tokenHash: await hash(refreshToken),
      state: "active",
      createdAt: timestamp,
    });
    return {
      access_token: accessToken,
      token_type: "Bearer" as const,
      expires_in: ACCESS_TTL / 1000,
      refresh_token: refreshToken,
      scope: code.scopes.join(" "),
    };
  },
});

/** Rotates refresh tokens. Reuse of a rotated token revokes its whole session. */
export const refreshAccessToken = mutation({
  args: { refreshToken: v.string(), clientId: v.string(), resource: v.string() },
  returns: tokenResult,
  handler: async (ctx, args) => {
    if (!allowedClient(args.clientId) || args.resource !== issuer()) return null;
    const tokenHash = await hash(args.refreshToken);
    const tokenRow = await ctx.db.query("mcpOAuthRefreshTokens").withIndex("by_token_hash", (q) => q.eq("tokenHash", tokenHash)).unique();
    if (!tokenRow) return null;
    const timestamp = Date.now();
    const session = await ctx.db.get(tokenRow.sessionId);
    if (!session) return null;
    if (tokenRow.state === "rotated") {
      await revokeSessionImpl(ctx, session._id, timestamp);
      return null;
    }
    if (
      session.revokedAt ||
      session.refreshExpiresAt <= timestamp ||
      session.clientId !== args.clientId ||
      session.resource !== args.resource
    ) return null;
    const accessToken = randomToken();
    const refreshToken = randomToken();
    await ctx.db.patch(tokenRow._id, { state: "rotated" });
    await ctx.db.insert("mcpOAuthRefreshTokens", {
      sessionId: session._id,
      tokenHash: await hash(refreshToken),
      state: "active",
      createdAt: timestamp,
    });
    await ctx.db.patch(session._id, {
      accessTokenHash: await hash(accessToken),
      accessExpiresAt: timestamp + ACCESS_TTL,
      refreshExpiresAt: timestamp + REFRESH_TTL,
    });
    return {
      access_token: accessToken,
      token_type: "Bearer" as const,
      expires_in: ACCESS_TTL / 1000,
      refresh_token: refreshToken,
      scope: session.scopes.join(" "),
    };
  },
});

/** Revoke an access token or refresh token, including tokens already rotated. */
export const revokeOAuthToken = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const tokenHash = await hash(args.token);
    const timestamp = Date.now();
    const access = await ctx.db.query("mcpOAuthSessions").withIndex("by_access_hash", (q) => q.eq("accessTokenHash", tokenHash)).unique();
    if (access) return await revokeSessionImpl(ctx, access._id, timestamp);
    const refresh = await ctx.db.query("mcpOAuthRefreshTokens").withIndex("by_token_hash", (q) => q.eq("tokenHash", tokenHash)).unique();
    if (refresh) await revokeSessionImpl(ctx, refresh.sessionId, timestamp);
  },
});

/** Token lookup for the MCP resource server. Returns no credential material. */
export const lookupAccessToken = query({
  args: { accessToken: v.string(), resource: v.string() },
  handler: async (ctx, args) => {
    if (args.resource !== issuer()) return null;
    const tokenHash = await hash(args.accessToken);
    const session = await ctx.db.query("mcpOAuthSessions").withIndex("by_access_hash", (q) => q.eq("accessTokenHash", tokenHash)).unique();
    if (!session || session.revokedAt || session.accessExpiresAt <= Date.now() || session.resource !== args.resource) return null;
    const profile = await ctx.db.query("profiles").withIndex("by_user", (q) => q.eq("userId", session.userId)).unique();
    if (!profile || profile.bannedAt) return null;
    return { userId: session.userId, sessionId: session._id, scopes: session.scopes };
  },
});

/** Current user's ChatGPT connections for the Account settings panel. */
export const listSessions = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireViewer(ctx);
    const sessions = await ctx.db.query("mcpOAuthSessions").withIndex("by_user", (q) => q.eq("userId", userId)).order("desc").take(50);
    return sessions
      .filter((session) => !session.revokedAt && session.refreshExpiresAt > Date.now())
      .map((session) => ({
        id: session._id,
        connectedAt: session.createdAt,
        scopes: session.scopes,
      }));
  },
});

/** Search existing public SYMDash handles and names without importing member lists or exposing emails. */
export const searchMembers = query({
  args: { query: v.string() },
  handler: async (ctx, args) => {
    const viewerId = await getViewerId(ctx);
    const term = args.query.trim().replace(/^@/, "").toLowerCase();
    if (!viewerId || term.length < 2) return [];

    const profiles = new Map<string, Doc<"profiles">>();
    const byHandle = await ctx.db
      .query("profiles")
      .withIndex("by_username", (q) => q.gte("username", term).lt("username", term + "￿"))
      .take(20);
    for (const profile of byHandle) {
      if (profile.username) profiles.set(String(profile.userId), profile);
    }

    if (profiles.size < 20) {
      const byName = await ctx.db
        .query("profiles")
        .withSearchIndex("search_displayName", (q) => q.search("displayName", term))
        .take(20);
      for (const profile of byName) {
        if (profiles.size >= 20) break;
        if (profile.username) profiles.set(String(profile.userId), profile);
      }
    }

    const members = await Promise.all(
      [...profiles.values()]
        .filter((profile) => profile.userId !== viewerId && !profile.bannedAt)
        .slice(0, 20)
        .map(async (profile) => {
          const user = await ctx.db.get(profile.userId);
          return {
            id: String(profile.userId),
            handle: profile.username!,
            displayName:
              profile.displayName?.trim() ||
              (user as { name?: string } | null)?.name ||
              "SYMDash member",
          };
        }),
    );
    return members.sort((a, b) => a.displayName.localeCompare(b.displayName));
  },
});

export const revokeSession = mutation({
  args: { sessionId: v.id("mcpOAuthSessions") },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const session = await ctx.db.get(args.sessionId);
    if (!session || session.userId !== userId || session.revokedAt) return { revoked: false };
    await ctx.db.patch(session._id, { revokedAt: Date.now() });
    return { revoked: true };
  },
});

/** Periodically delete expired grants and token history after a session is no longer valid. */
export const cleanupExpired = internalMutation({
  args: {},
  handler: async (ctx) => {
    const timestamp = Date.now();
    const expiredEmbedCodes = await ctx.db
      .query("mcpEmbedCodes")
      .withIndex("by_expires_at", (q) => q.lte("expiresAt", timestamp))
      .take(100);
    for (const code of expiredEmbedCodes) await ctx.db.delete(code._id);

    const expiredCodes = await ctx.db
      .query("mcpOAuthCodes")
      .withIndex("by_expires_at", (q) => q.lte("expiresAt", timestamp))
      .take(100);
    for (const code of expiredCodes) await ctx.db.delete(code._id);

    const expiredSessions = await ctx.db
      .query("mcpOAuthSessions")
      .withIndex("by_refresh_expiry", (q) => q.lte("refreshExpiresAt", timestamp))
      .take(50);
    for (const session of expiredSessions) {
      const history = await ctx.db
        .query("mcpOAuthRefreshTokens")
        .withIndex("by_session", (q) => q.eq("sessionId", session._id))
        .take(100);
      for (const token of history) await ctx.db.delete(token._id);
      await ctx.db.delete(session._id);
    }

    const oldRefreshHistory = await ctx.db
      .query("mcpOAuthRefreshTokens")
      .withIndex("by_created_at", (q) => q.lt("createdAt", timestamp - 60 * 24 * 60 * 60 * 1000))
      .take(100);
    for (const token of oldRefreshHistory) {
      const session = await ctx.db.get(token.sessionId);
      if (!session || session.revokedAt || session.refreshExpiresAt <= timestamp) {
        await ctx.db.delete(token._id);
      }
    }
  },
});
