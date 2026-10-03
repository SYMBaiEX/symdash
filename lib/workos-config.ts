import "server-only";

/** WorkOS stays an optional sign-in provider until each deployment is configured. */
export function isWorkOSAuthConfigured(): boolean {
  return Boolean(
    process.env.WORKOS_CLIENT_ID?.trim() &&
      process.env.WORKOS_API_KEY?.trim() &&
      process.env.WORKOS_COOKIE_PASSWORD &&
      process.env.WORKOS_COOKIE_PASSWORD.length >= 32,
  );
}

export function isWorkOSOAuthConfigured(): boolean {
  if (!isWorkOSAuthConfigured()) return false;
  try {
    const redirectUri = new URL(
      process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI?.trim() ?? "",
    );
    return redirectUri.protocol === "https:" || redirectUri.protocol === "http:";
  } catch {
    return false;
  }
}
