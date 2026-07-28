"use strict";

const PRODUCTION_APP_URL = "https://spacecase-one.vercel.app";

function resolveAppUrl({ isPackaged, environment = process.env } = {}) {
  const candidate =
    !isPackaged && environment.SPACECASE_APP_URL
      ? environment.SPACECASE_APP_URL
      : PRODUCTION_APP_URL;

  const url = new URL(candidate);
  if (!["https:", "http:"].includes(url.protocol)) {
    throw new Error(`Unsupported Space Case app protocol: ${url.protocol}`);
  }
  if (isPackaged && url.protocol !== "https:") {
    throw new Error("Packaged Space Case builds require an HTTPS app URL.");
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
