import { NextResponse, type NextRequest } from "next/server";
import {
  authErrorResponse,
  errorCode,
  errorStatus,
  logWorkOSFailure,
  normalizeEmail,
  requiredCredential,
  readAuthJson,
  requireWorkOS,
  saveWorkOSSession,
  signupsAreLocked,
} from "@/lib/workos-headless";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await readAuthJson(request);
    const flow = body.flow;
    if (flow !== "sign-in" && flow !== "sign-up") {
      return Response.json({ error: "Choose sign in or create account." }, { status: 400 });
    }
    const email = normalizeEmail(body.email);
    const password = requiredCredential(body.password, "password");
    if (flow === "sign-up" && password.length < 8) {
      return Response.json(
        { error: "Choose a password with at least 8 characters." },
        { status: 400 },
      );
    }

    const workos = requireWorkOS();
    if (flow === "sign-up") {
      if (await signupsAreLocked()) {
        return Response.json(
          { error: "New SYMDash accounts are currently invite-only." },
          { status: 403 },
        );
      }
      const firstName =
        typeof body.firstName === "string" ? body.firstName.trim().slice(0, 100) : "";
      const lastName =
        typeof body.lastName === "string" ? body.lastName.trim().slice(0, 100) : "";
      try {
        await workos.userManagement.createUser({
          email,
          password,
          ...(firstName ? { firstName } : {}),
          ...(lastName ? { lastName } : {}),
          emailVerified: false,
        });
      } catch (error) {
        logWorkOSFailure("user.create", error);
        if (errorCode(error) === "password_strength_error") {
          return Response.json(
            { error: "Choose a stronger, less predictable password and try again." },
            { status: 422 },
          );
        }
        if (errorStatus(error) === 429) {
          return authErrorResponse(error, "Too many attempts. Wait a moment and try again.");
        }
        if (errorStatus(error) === 401) {
          return Response.json(
            { error: "Account creation is temporarily unavailable. Please try again later." },
            { status: 503 },
          );
        }
        if (errorStatus(error) === 409) {
          return Response.json(
            { error: "An account may already exist. Sign in or reset your password." },
            { status: 409 },
          );
        }
        if (errorStatus(error) === 422) {
          const detail = error instanceof Error ? error.message : "";
          const passwordIssue = /password|breached|strength|compromised/i.test(
            `${errorCode(error) ?? ""} ${detail}`,
          );
          return Response.json(
            {
              error: passwordIssue
                ? "Choose a stronger password and try again."
                : "An account may already exist. Sign in or reset your password.",
            },
            { status: 422 },
          );
        }
        throw error;
      }
    }

    try {
      const auth = await workos.userManagement.authenticateWithPassword({
        clientId: process.env.WORKOS_CLIENT_ID,
        email,
        password,
        userAgent: request.headers.get("user-agent") ?? undefined,
      });
      await saveWorkOSSession(auth, request);
      return NextResponse.json({ authenticated: true });
    } catch (error) {
      const status = errorStatus(error);
      if (flow === "sign-up" || (status !== undefined && status >= 500)) {
        logWorkOSFailure("password.authenticate", error);
      }
      if (
        errorCode(error) === "email_verification_required" &&
        error &&
        typeof error === "object" &&
        "pendingAuthenticationToken" in error &&
        typeof error.pendingAuthenticationToken === "string"
      ) {
        return NextResponse.json({
          requiresVerification: true,
          pendingAuthenticationToken: error.pendingAuthenticationToken,
        });
      }
      if (status === 429) {
        return authErrorResponse(error, "Too many attempts. Wait a moment and try again.");
      }
      if (flow === "sign-up" && status === 422) {
        return Response.json(
          { error: "Choose a stronger password and try again." },
          { status: 422 },
        );
      }
      return Response.json(
        {
          error:
            flow === "sign-up"
              ? "We couldn't create that account. Try signing in or resetting your password."
              : "That email and password combination was not recognized.",
        },
        { status: 400 },
      );
    }
  } catch (error) {
    return authErrorResponse(error, "Authentication failed. Please try again.");
  }
}
