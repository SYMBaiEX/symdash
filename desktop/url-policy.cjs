"use strict";

const AUTH_HOSTS = new Set([
  "accounts.google.com",
]);

function parseUrl(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isInternalUrl(value, appUrl) {
  const target = parseUrl(value);
  const app = parseUrl(appUrl);
  return Boolean(
    target &&
      app &&
      target.protocol === app.protocol &&
      target.host === app.host &&
      !target.username &&
      !target.password,
  );
}

function isAuthNavigation(value) {
  const target = parseUrl(value);
  if (!target || target.protocol !== "https:") return false;

  const host = target.hostname.toLowerCase();
  return (
    AUTH_HOSTS.has(host) ||
    (host.endsWith(".convex.site") &&
      target.pathname.startsWith("/api/auth/"))
  );
}

function isSafeExternalUrl(value) {
  const target = parseUrl(value);
  return Boolean(
    target &&
      ["https:", "http:", "mailto:"].includes(target.protocol) &&
      !target.username &&
      !target.password,
  );
}

function deepLinkToAppUrl(value, appUrl) {
  const target = parseUrl(value);
  const app = parseUrl(appUrl);
  if (!target || !app || target.protocol !== "spacecase:") return null;
  if (target.username || target.password) return null;

  const hostSegment = target.hostname
    ? `/${encodeURIComponent(target.hostname)}`
    : "";
  const pathname = `${hostSegment}${target.pathname || "/"}`.replace(
    /\/{2,}/g,
    "/",
  );

  app.pathname = pathname.startsWith("/") ? pathname : `/${pathname}`;
  app.search = target.search;
  app.hash = target.hash;
  return app.toString();
}

function parseAuthCallback(value) {
  const target = parseUrl(value);
  if (
    !target ||
    target.protocol !== "spacecase:" ||
    target.hostname !== "auth" ||
    target.pathname !== "/callback" ||
    target.username ||
    target.password
  ) {
    return null;
  }

  const code = target.searchParams.get("code");
  const error = target.searchParams.get("error");
  if (!code && !error) return null;
  return {
    code: code || null,
    error: error || null,
    errorDescription: target.searchParams.get("error_description"),
  };
}

function findDeepLink(argv) {
  return argv.find(
    (argument) =>
      typeof argument === "string" &&
      argument.toLowerCase().startsWith("spacecase:"),
  );
}

module.exports = {
  deepLinkToAppUrl,
  findDeepLink,
  isAuthNavigation,
  isInternalUrl,
  isSafeExternalUrl,
  parseAuthCallback,
};
