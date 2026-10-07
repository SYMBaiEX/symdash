import "server-only";

import { ConvexHttpClient } from "convex/browser";
import { cookies } from "next/headers";
import { getWorkOS, saveSession } from "@workos-inc/authkit-nextjs";
import type { AuthenticationResponse } from "@workos-inc/node";
import type { NextRequest } from "next/server";
import { api } from "@/convex/_generated/api";
import { isEmbeddedSiteRequest } from "@/lib/embedded-site";
import { isWorkOSAuthConfigured } from "@/lib/workos-config";

const MAX_AUTH_BODY_BYTES = 16_384;

export class AuthRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function readAuthJson(
  request: NextRequest,
): Promise<Record<string, unknown>> {
  if (request.headers.get("origin") !== request.nextUrl.origin) {
    throw new AuthRequestError("This request could not be verified.", 403);
  }
  if (!request.headers.get("content-type")?.includes("application/json")) {
    throw new AuthRequestError("A JSON request is required.", 415);
  }
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_AUTH_BODY_BYTES) {
    throw new AuthRequestError("The request is too large.", 413);
  }

  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_AUTH_BODY_BYTES) {
    throw new AuthRequestError("The request is too large.", 413);
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new AuthRequestError("The request body is invalid.", 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new AuthRequestError("The request body is invalid.", 400);
  }
  return body as Record<string, unknown>;
}

export function requireWorkOS() {
  if (!isWorkOSAuthConfigured()) {
    throw new AuthRequestError("SYMDash sign-in is unavailable right now.", 503);
  }
  return getWorkOS();
}

export async function saveWorkOSSession(
  response: AuthenticationResponse,
  request: NextRequest,
) {
  await saveSession(response, request);
  if (!isEmbeddedSiteRequest(request)) return;

  const cookieName = process.env.WORKOS_COOKIE_NAME?.trim() || "wos-session";
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(cookieName);
  if (!sessionCookie) throw new Error("WorkOS did not store its session cookie");
  const configuredMaxAge = Number(process.env.WORKOS_COOKIE_MAX_AGE);
  cookieStore.set(cookieName, sessionCookie.value, {
    httpOnly: true,
    path: "/",
    secure: true,
    sameSite: "none",
    partitioned: true,
    maxAge:
      Number.isFinite(configuredMaxAge) && configuredMaxAge > 0
        ? configuredMaxAge
        : 60 * 60 * 24 * 400,
  });
}

export async function clearWorkOSSession(request: NextRequest) {
  const cookieName = process.env.WORKOS_COOKIE_NAME?.trim() || "wos-session";
  const cookieStore = await cookies();
  if (isEmbeddedSiteRequest(request)) {
    cookieStore.set(cookieName, "", {
      httpOnly: true,
      path: "/",
      secure: true,
      sameSite: "none",
      partitioned: true,
      maxAge: 0,
      expires: new Date(0),
    });
    return;
  }
  cookieStore.delete(cookieName);
}

export async function signupsAreLocked(): Promise<boolean> {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL?.trim();
  if (!convexUrl) {
    throw new AuthRequestError("Account creation is unavailable right now.", 503);
  }

  try {
    const convex = new ConvexHttpClient(convexUrl);
    const status = await convex.query(api.users.signupStatus, {});
    return status.signupsLocked;
  } catch {
    throw new AuthRequestError("Account creation is unavailable right now.", 503);
  }
}

export function errorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object" || !("code" in error)) {
    return undefined;
  }
  return typeof error.code === "string" ? error.code : undefined;
}

export function errorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object" || !("status" in error)) {
    return undefined;
  }
  return typeof error.status === "number" ? error.status : undefined;
}

export function logWorkOSFailure(operation: string, error: unknown) {
  if (!error || typeof error !== "object") {
    console.error("[workos] auth operation failed", { operation, name: "UnknownError" });
    return;
  }

  const details = error as Record<string, unknown>;
  const safeString = (value: unknown) =>
    typeof value === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(value)
      ? value
      : undefined;
  const validationErrors = Array.isArray(details.errors)
    ? details.errors.flatMap((entry) => {
        if (!entry || typeof entry !== "object") return [];
        const issue = entry as Record<string, unknown>;
        const field = safeString(issue.field);
        const code = safeString(issue.code);
        return field && code ? [{ field, code }] : [];
      })
    : undefined;

  console.error("[workos] auth operation failed", {
    operation,
    name: safeString(details.name),
    status: typeof details.status === "number" ? details.status : undefined,
    code: safeString(details.code),
    requestID: safeString(details.requestID),
    validationErrors: validationErrors?.length ? validationErrors : undefined,
  });
}

export function authErrorResponse(error: unknown, fallback: string) {
  if (error instanceof AuthRequestError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  if (errorStatus(error) === 429) {
    return Response.json(
      { error: "Too many attempts. Wait a moment and try again." },
      { status: 429 },
    );
  }
  return Response.json({ error: fallback }, { status: 400 });
}

export function requiredString(
  value: unknown,
  field: string,
  maxLength: number,
): string {
  if (typeof value !== "string") {
    throw new AuthRequestError(`Enter a valid ${field}.`, 400);
  }
  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength) {
    throw new AuthRequestError(`Enter a valid ${field}.`, 400);
  }
  return normalized;
}

export function requiredCredential(value: unknown, field: string): string {
  if (typeof value !== "string" || !value || value.length > 1024) {
    throw new AuthRequestError(`Enter a valid ${field}.`, 400);
  }
  return value;
}

export function normalizeEmail(value: unknown): string {
  const email = requiredString(value, "email address", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AuthRequestError("Enter a valid email address.", 400);
  }
  return email;
}
