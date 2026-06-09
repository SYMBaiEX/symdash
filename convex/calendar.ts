import {
  query,
  mutation,
  action,
  internalQuery,
  internalMutation,
  internalAction,
} from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { getViewerId, requireViewer, now } from "./lib/access";
import { encryptSecret, decryptSecret } from "./lib/crypto";

/**
 * Per-user calendar integration — Outlook (Microsoft Graph) + Google Calendar.
 *
 * OAuth runs through Convex's `.site` domain (one redirect URI per provider,
 * independent of frontend origin):  `${CONVEX_SITE_URL}/calendar/callback`.
 * Flow: client calls `getAuthUrl` (authed) → we stash a short-lived state row
 * carrying the user + return origin and hand back the provider consent URL →
 * provider redirects to the `/calendar/callback` httpAction (convex/http.ts) →
 * we exchange the code, store the connection, kick a sync, and redirect back.
 *
 * TOKEN SECURITY: calendarConnections.accessToken / refreshToken are stored
 * AES-256-GCM encrypted (lib/crypto + CREDENTIAL_KEY env) — the same vault
 * scheme as integration credentials. Encryption/decryption happens in the
 * ACTION layer (crypto.subtle needs the action runtime; mutations only ever
 * see ciphertext). Legacy rows written before encryption hold plaintext:
 * decryptToken falls back to the stored value when decryption fails, and the
 * next token write (refresh) re-encrypts opportunistically.
 *
 * Dormant until credentials are set (returns `{ configured:false }`):
 *   GOOGLE_CALENDAR_CLIENT_ID / GOOGLE_CALENDAR_CLIENT_SECRET
 *   MICROSOFT_CALENDAR_CLIENT_ID / MICROSOFT_CALENDAR_CLIENT_SECRET
 */

// ---------------------------------------------------------------------------
// Token encryption (action-context only — see TOKEN SECURITY note above)
// ---------------------------------------------------------------------------

/**
 * Encrypt a token for storage. Falls back to the plaintext when encryption is
 * unavailable (CREDENTIAL_KEY unset) so calendar OAuth keeps working on
 * deployments that haven't configured the vault key yet — matching the
 * pre-encryption behavior rather than hard-failing the whole flow.
 */
async function encryptToken(plain: string): Promise<string> {
  try {
    return await encryptSecret(plain);
  } catch {
    return plain;
  }
}

/**
 * Decrypt a stored token. Legacy rows (and deployments without
 * CREDENTIAL_KEY) hold plaintext, which fails AES-GCM decryption — in that
 * case the stored value IS the token, so return it as-is.
 */
async function decryptToken(stored: string): Promise<string> {
  try {
    return await decryptSecret(stored);
  } catch {
    return stored;
  }
}

const providerValidator = v.union(v.literal("microsoft"), v.literal("google"));
type Provider = "microsoft" | "google";

const SYNC_PAST_MS = 7 * 24 * 60 * 60 * 1000; // 1 week back
const SYNC_FUTURE_MS = 60 * 24 * 60 * 60 * 1000; // ~2 months ahead

// ---------------------------------------------------------------------------
// Provider config
// ---------------------------------------------------------------------------

function creds(provider: Provider): { clientId?: string; clientSecret?: string } {
  if (provider === "microsoft") {
    return {
      clientId: process.env.MICROSOFT_CALENDAR_CLIENT_ID,
      clientSecret: process.env.MICROSOFT_CALENDAR_CLIENT_SECRET,
    };
  }
  return {
    clientId: process.env.GOOGLE_CALENDAR_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CALENDAR_CLIENT_SECRET,
  };
}

function redirectUri(): string {
  const site = process.env.CONVEX_SITE_URL ?? "";
  return `${site}/calendar/callback`;
}

const SCOPES: Record<Provider, string> = {
  microsoft: "openid email profile offline_access Calendars.Read",
  google:
    "openid email profile https://www.googleapis.com/auth/calendar.readonly",
};

const AUTH_URL: Record<Provider, string> = {
  microsoft: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
  google: "https://accounts.google.com/o/oauth2/v2/auth",
};

const TOKEN_URL: Record<Provider, string> = {
  microsoft: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
  google: "https://oauth2.googleapis.com/token",
};

function buildAuthUrl(provider: Provider, clientId: string, state: string): string {
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirectUri(),
    scope: SCOPES[provider],
    state,
  });
  if (provider === "google") {
    params.set("access_type", "offline");
    params.set("prompt", "consent");
  } else {
    params.set("response_mode", "query");
  }
  return `${AUTH_URL[provider]}?${params.toString()}`;
}

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  id_token?: string;
  error?: string;
  error_description?: string;
};

async function exchangeCode(provider: Provider, code: string): Promise<TokenResponse | null> {
  const { clientId, clientSecret } = creds(provider);
  if (!clientId || !clientSecret) return null;
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    grant_type: "authorization_code",
    redirect_uri: redirectUri(),
  });
  if (provider === "microsoft") body.set("scope", SCOPES.microsoft);
  const res = await fetch(TOKEN_URL[provider], {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const json = (await res.json()) as TokenResponse;
  return res.ok ? json : null;
}

async function refreshAccessToken(
  provider: Provider,
  refreshToken: string,
): Promise<TokenResponse | null> {
  const { clientId, clientSecret } = creds(provider);
  if (!clientId || !clientSecret) return null;
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  if (provider === "microsoft") body.set("scope", SCOPES.microsoft);
  const res = await fetch(TOKEN_URL[provider], {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const json = (await res.json()) as TokenResponse;
  return res.ok ? json : null;
}

async function fetchAccountEmail(provider: Provider, accessToken: string): Promise<string | null> {
  try {
    if (provider === "microsoft") {
      const res = await fetch("https://graph.microsoft.com/v1.0/me", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) return null;
      const me = (await res.json()) as { mail?: string; userPrincipalName?: string };
      return me.mail ?? me.userPrincipalName ?? null;
    }
    const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return null;
    const me = (await res.json()) as { email?: string };
    return me.email ?? null;
  } catch {
    return null;
  }
}

type NormalizedEvent = {
  externalId: string;
  title: string;
  description?: string;
  location?: string;
  startTime: number;
  endTime: number;
  isAllDay: boolean;
  url?: string;
};

async function fetchEvents(
  provider: Provider,
  accessToken: string,
): Promise<NormalizedEvent[]> {
  const fromIso = new Date(now() - SYNC_PAST_MS).toISOString();
  const toIso = new Date(now() + SYNC_FUTURE_MS).toISOString();

  if (provider === "microsoft") {
    const url =
      `https://graph.microsoft.com/v1.0/me/calendarView?startDateTime=${encodeURIComponent(fromIso)}` +
      `&endDateTime=${encodeURIComponent(toIso)}&$top=100&$orderby=start/dateTime`;
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Prefer: 'outlook.timezone="UTC"',
      },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      value?: Array<{
        id: string;
        subject?: string;
        bodyPreview?: string;
        location?: { displayName?: string };
        start?: { dateTime?: string };
        end?: { dateTime?: string };
        isAllDay?: boolean;
        webLink?: string;
      }>;
    };
    return (data.value ?? []).map((e) => ({
      externalId: e.id,
      title: e.subject || "(no title)",
      description: e.bodyPreview || undefined,
      location: e.location?.displayName || undefined,
      // Graph returns UTC dateTime (Prefer header) without a 'Z' suffix.
      startTime: e.start?.dateTime ? Date.parse(`${e.start.dateTime}Z`) : now(),
      endTime: e.end?.dateTime ? Date.parse(`${e.end.dateTime}Z`) : now(),
      isAllDay: !!e.isAllDay,
      url: e.webLink || undefined,
    }));
  }

  const url =
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${encodeURIComponent(fromIso)}` +
    `&timeMax=${encodeURIComponent(toIso)}&singleEvents=true&orderBy=startTime&maxResults=100`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    items?: Array<{
      id: string;
      summary?: string;
      description?: string;
      location?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
      htmlLink?: string;
    }>;
  };
  return (data.items ?? []).map((e) => {
    const allDay = !e.start?.dateTime;
    const start = e.start?.dateTime ?? e.start?.date;
    const end = e.end?.dateTime ?? e.end?.date;
    return {
      externalId: e.id,
      title: e.summary || "(no title)",
      description: e.description || undefined,
      location: e.location || undefined,
      startTime: start ? Date.parse(start) : now(),
      endTime: end ? Date.parse(end) : now(),
      isAllDay: allDay,
      url: e.htmlLink || undefined,
    };
  });
}

// ---------------------------------------------------------------------------
// Public API (client-facing)
// ---------------------------------------------------------------------------

/** Build a provider consent URL for the viewer (returns configured:false if no creds). */
export const getAuthUrl = action({
  args: { provider: providerValidator, returnOrigin: v.string() },
  handler: async (
    ctx,
    args,
  ): Promise<{ configured: false } | { configured: true; url: string }> => {
    const { clientId } = creds(args.provider);
    if (!clientId) return { configured: false };
    const userId = await ctx.runQuery(internal.calendar.viewerId, {});
    if (!userId) throw new Error("Not signed in");
    const state = `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, "");
    await ctx.runMutation(internal.calendar.createState, {
      state,
      userId,
      provider: args.provider,
      returnOrigin: args.returnOrigin,
    });
    return { configured: true, url: buildAuthUrl(args.provider, clientId, state) };
  },
});

/** The viewer's calendar connections (tokens masked). */
export const getConnections = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getViewerId(ctx);
    if (!userId) return [];
    const rows = await ctx.db
      .query("calendarConnections")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    return rows.map((r) => ({
      id: r._id,
      provider: r.provider,
      status: r.status,
      accountEmail: r.accountEmail ?? null,
      lastSyncAt: r.lastSyncAt ?? null,
      lastError: r.lastError ?? null,
    }));
  },
});

/** Which providers are configured (so the UI shows/hides connect buttons). */
export const configuredProviders = query({
  args: {},
  handler: async () => ({
    microsoft: !!process.env.MICROSOFT_CALENDAR_CLIENT_ID,
    google: !!process.env.GOOGLE_CALENDAR_CLIENT_ID,
  }),
});

/** The viewer's events within a time range, earliest first. */
export const getEvents = query({
  args: { fromMs: v.number(), toMs: v.number() },
  handler: async (ctx, args) => {
    const userId = await getViewerId(ctx);
    if (!userId) return [];
    const rows = await ctx.db
      .query("calendarEvents")
      .withIndex("by_user_start", (q) =>
        q.eq("userId", userId).gte("startTime", args.fromMs).lte("startTime", args.toMs),
      )
      .collect();
    return rows
      .map((e) => ({
        id: e._id,
        provider: e.provider,
        title: e.title,
        description: e.description ?? null,
        location: e.location ?? null,
        startTime: e.startTime,
        endTime: e.endTime,
        isAllDay: e.isAllDay,
        url: e.url ?? null,
      }))
      .sort((a, b) => a.startTime - b.startTime);
  },
});

/** Disconnect a calendar (deletes the connection + its synced events). */
export const disconnect = mutation({
  args: { connectionId: v.id("calendarConnections") },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const conn = await ctx.db.get(args.connectionId);
    if (!conn || String(conn.userId) !== String(userId)) return { ok: false };
    const events = await ctx.db
      .query("calendarEvents")
      .withIndex("by_connection", (q) => q.eq("connectionId", args.connectionId))
      .collect();
    for (const e of events) await ctx.db.delete(e._id);
    await ctx.db.delete(args.connectionId);
    return { ok: true };
  },
});

/** Manually trigger a sync for one of the viewer's connections. */
export const syncNow = action({
  args: { connectionId: v.id("calendarConnections") },
  handler: async (ctx, args) => {
    const userId = await ctx.runQuery(internal.calendar.viewerId, {});
    if (!userId) return { ok: false };
    const conn = await ctx.runQuery(internal.calendar.getConnectionInternal, {
      connectionId: args.connectionId,
    });
    if (!conn || String(conn.userId) !== String(userId)) return { ok: false };
    await ctx.runAction(internal.calendar.runSync, { connectionId: args.connectionId });
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// Internal (OAuth callback + sync machinery)
// ---------------------------------------------------------------------------

export const viewerId = internalQuery({
  args: {},
  handler: async (ctx) => await getViewerId(ctx),
});

export const createState = internalMutation({
  args: {
    state: v.string(),
    userId: v.id("users"),
    provider: providerValidator,
    returnOrigin: v.string(),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("calendarOAuthStates", {
      state: args.state,
      userId: args.userId,
      provider: args.provider,
      returnOrigin: args.returnOrigin,
      createdAt: now(),
    });
  },
});

/** Look up + delete an OAuth state (single-use). 15-minute validity. */
export const consumeState = internalMutation({
  args: { state: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("calendarOAuthStates")
      .withIndex("by_state", (q) => q.eq("state", args.state))
      .unique();
    if (!row) return null;
    await ctx.db.delete(row._id);
    if (now() - row.createdAt > 15 * 60 * 1000) return null; // expired
    return {
      userId: row.userId,
      provider: row.provider,
      returnOrigin: row.returnOrigin,
    };
  },
});

export const getConnectionInternal = internalQuery({
  args: { connectionId: v.id("calendarConnections") },
  handler: async (ctx, args) => await ctx.db.get(args.connectionId),
});

/**
 * Upsert a connection for (user, provider) after a successful token exchange.
 * `accessToken` / `refreshToken` MUST already be encrypted by the calling
 * action (completeOAuth) — mutations never see plaintext tokens.
 */
export const storeConnection = internalMutation({
  args: {
    userId: v.id("users"),
    provider: providerValidator,
    accountEmail: v.optional(v.string()),
    accessToken: v.string(),
    refreshToken: v.optional(v.string()),
    scope: v.optional(v.string()),
    expiresAt: v.number(),
  },
  handler: async (ctx, args): Promise<Id<"calendarConnections">> => {
    const ts = now();
    const existing = await ctx.db
      .query("calendarConnections")
      .withIndex("by_user_provider", (q) =>
        q.eq("userId", args.userId).eq("provider", args.provider),
      )
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, {
        accountEmail: args.accountEmail ?? existing.accountEmail,
        accessToken: args.accessToken,
        // keep a prior refresh token if the provider didn't return a new one
        refreshToken: args.refreshToken ?? existing.refreshToken,
        scope: args.scope ?? existing.scope,
        expiresAt: args.expiresAt,
        status: "connected",
        lastError: undefined,
        updatedAt: ts,
      });
      return existing._id;
    }
    return await ctx.db.insert("calendarConnections", {
      userId: args.userId,
      provider: args.provider,
      status: "connected",
      accountEmail: args.accountEmail,
      accessToken: args.accessToken,
      refreshToken: args.refreshToken,
      scope: args.scope,
      expiresAt: args.expiresAt,
      createdAt: ts,
      updatedAt: ts,
    });
  },
});

/**
 * Persist refreshed tokens. `accessToken` / `refreshToken` MUST already be
 * encrypted by the calling action (runSync) — mutations never see plaintext.
 */
export const setConnectionTokens = internalMutation({
  args: {
    connectionId: v.id("calendarConnections"),
    accessToken: v.string(),
    refreshToken: v.optional(v.string()),
    expiresAt: v.number(),
  },
  handler: async (ctx, args) => {
    const conn = await ctx.db.get(args.connectionId);
    if (!conn) return;
    await ctx.db.patch(args.connectionId, {
      accessToken: args.accessToken,
      refreshToken: args.refreshToken ?? conn.refreshToken,
      expiresAt: args.expiresAt,
      status: "connected",
      updatedAt: now(),
    });
  },
});

export const markSync = internalMutation({
  args: {
    connectionId: v.id("calendarConnections"),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.connectionId, {
      lastSyncAt: now(),
      lastError: args.error,
      status: args.error ? "error" : "connected",
      updatedAt: now(),
    });
  },
});

export const upsertEvents = internalMutation({
  args: {
    connectionId: v.id("calendarConnections"),
    userId: v.id("users"),
    provider: providerValidator,
    events: v.array(
      v.object({
        externalId: v.string(),
        title: v.string(),
        description: v.optional(v.string()),
        location: v.optional(v.string()),
        startTime: v.number(),
        endTime: v.number(),
        isAllDay: v.boolean(),
        url: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const ts = now();
    for (const e of args.events) {
      if (!Number.isFinite(e.startTime)) continue;
      const existing = await ctx.db
        .query("calendarEvents")
        .withIndex("by_connection_external", (q) =>
          q.eq("connectionId", args.connectionId).eq("externalId", e.externalId),
        )
        .unique();
      const row = {
        userId: args.userId,
        connectionId: args.connectionId,
        provider: args.provider,
        externalId: e.externalId,
        title: e.title,
        description: e.description,
        location: e.location,
        startTime: e.startTime,
        endTime: Number.isFinite(e.endTime) ? e.endTime : e.startTime,
        isAllDay: e.isAllDay,
        url: e.url,
        syncedAt: ts,
      };
      if (existing) await ctx.db.patch(existing._id, row);
      else await ctx.db.insert("calendarEvents", row);
    }
  },
});

/** Refresh the token if needed, fetch events, and upsert them. */
export const runSync = internalAction({
  args: { connectionId: v.id("calendarConnections") },
  handler: async (ctx, args) => {
    const conn = await ctx.runQuery(internal.calendar.getConnectionInternal, {
      connectionId: args.connectionId,
    });
    if (!conn) return;
    const provider = conn.provider as Provider;
    // Stored tokens are ciphertext (legacy rows may be plaintext — decryptToken
    // falls back transparently).
    let accessToken = await decryptToken(conn.accessToken);
    const refreshToken = conn.refreshToken
      ? await decryptToken(conn.refreshToken)
      : undefined;

    // Refresh if expired (or about to).
    if (now() > conn.expiresAt - 60_000 && refreshToken) {
      const refreshed = await refreshAccessToken(provider, refreshToken);
      if (refreshed?.access_token) {
        accessToken = refreshed.access_token;
        await ctx.runMutation(internal.calendar.setConnectionTokens, {
          connectionId: args.connectionId,
          accessToken: await encryptToken(refreshed.access_token),
          // Always write the refresh token back encrypted — when the provider
          // doesn't rotate it, this opportunistically re-encrypts a legacy
          // plaintext value.
          refreshToken: await encryptToken(
            refreshed.refresh_token ?? refreshToken,
          ),
          expiresAt: now() + (refreshed.expires_in ?? 3600) * 1000,
        });
      } else {
        await ctx.runMutation(internal.calendar.markSync, {
          connectionId: args.connectionId,
          error: "Token refresh failed — reconnect needed.",
        });
        return;
      }
    }

    try {
      const events = await fetchEvents(provider, accessToken);
      await ctx.runMutation(internal.calendar.upsertEvents, {
        connectionId: args.connectionId,
        userId: conn.userId,
        provider,
        events,
      });
      await ctx.runMutation(internal.calendar.markSync, {
        connectionId: args.connectionId,
      });
    } catch (err) {
      await ctx.runMutation(internal.calendar.markSync, {
        connectionId: args.connectionId,
        error: err instanceof Error ? err.message : "Sync failed",
      });
    }
  },
});

/** Called by the OAuth callback httpAction after it decodes the state. */
export const completeOAuth = internalAction({
  args: { provider: providerValidator, code: v.string(), userId: v.id("users") },
  handler: async (ctx, args): Promise<{ ok: boolean }> => {
    const tokens = await exchangeCode(args.provider, args.code);
    if (!tokens?.access_token) return { ok: false };
    const email = await fetchAccountEmail(args.provider, tokens.access_token);
    // Encrypt tokens HERE (action context) — the mutation stores ciphertext.
    const connectionId = await ctx.runMutation(internal.calendar.storeConnection, {
      userId: args.userId,
      provider: args.provider,
      accountEmail: email ?? undefined,
      accessToken: await encryptToken(tokens.access_token),
      refreshToken: tokens.refresh_token
        ? await encryptToken(tokens.refresh_token)
        : undefined,
      scope: tokens.scope,
      expiresAt: now() + (tokens.expires_in ?? 3600) * 1000,
    });
    await ctx.scheduler.runAfter(0, internal.calendar.runSync, { connectionId });
    return { ok: true };
  },
});
