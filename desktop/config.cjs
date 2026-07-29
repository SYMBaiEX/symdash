"use strict";

const PRODUCTION_APP_URL = "https://symdash.com";

function resolveAppUrl({ isPackaged, environment = process.env } = {}) {
  const candidate =
    !isPackaged && environment.SYMDASH_APP_URL
      ? environment.SYMDASH_APP_URL
      : PRODUCTION_APP_URL;

  const url = new URL(candidate);
  if (!["https:", "http:"].includes(url.protocol)) {
    throw new Error(`Unsupported SYMDash app protocol: ${url.protocol}`);
  }
  if (isPackaged && url.protocol !== "https:") {
    throw new Error("Packaged SYMDash builds require an HTTPS app URL.");
  }

  url.pathname = url.pathname.replace(/\/+$/, "");
  url.search = "";
  url.hash = "";
  return url.toString().replace(/\/$/, "");
}

module.exports = {
  PRODUCTION_APP_URL,
  resolveAppUrl,
};
