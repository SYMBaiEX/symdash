"use strict";

const MAX_BADGE_COUNT = 99;
const MAX_NOTIFICATION_TITLE = 80;
const MAX_NOTIFICATION_BODY = 180;
const DEFAULT_VOICE_SHORTCUT = "CommandOrControl+Shift+Space";

function boundedText(value, maximum) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, maximum);
}

function clampBadgeCount(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(MAX_BADGE_COUNT, Math.floor(value)));
}

function firstPartyRoute(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) {
    return null;
  }
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return null;
  }
  try {
    const route = new URL(value, "https://symdash.invalid");
    return route.origin === "https://symdash.invalid" ? `${route.pathname}${route.search}${route.hash}` : null;
  } catch {
    return null;
  }
}

function notificationPayload(value) {
  if (!value || typeof value !== "object") return null;
  const title = boundedText(value.title, MAX_NOTIFICATION_TITLE);
  if (!title) return null;
  return {
    title,
    body: boundedText(value.body, MAX_NOTIFICATION_BODY),
    route: firstPartyRoute(value.route) || "/notifications",
  };
}

function voiceShortcut(value) {
  if (value === undefined || value === null || value === "") return DEFAULT_VOICE_SHORTCUT;
  if (typeof value !== "string") return null;
  const accelerator = value.trim();
  if (accelerator.length < 3 || accelerator.length > 80 || /[\u0000-\u001f\u007f]/.test(accelerator)) {
    return null;
  }
  return accelerator;
}

module.exports = {
  DEFAULT_VOICE_SHORTCUT,
  MAX_BADGE_COUNT,
  clampBadgeCount,
  firstPartyRoute,
  notificationPayload,
  voiceShortcut,
};
