"use strict";

const { readFileSync, writeFileSync, renameSync, rmSync } = require("node:fs");
const { join } = require("node:path");
const { randomUUID } = require("node:crypto");

function createProfile(directory, encryption) {
  const file = join(directory, "agent-call-profile.json");
  function read() {
    try {
      const profile = JSON.parse(readFileSync(file, "utf8"));
      if (typeof profile.id !== "string" || typeof profile.model !== "string" ||
          typeof profile.encrypted !== "string" || profile.encrypted.length > 8192) return null;
      return profile;
    } catch { return null; }
  }
  return {
    metadata() {
      const profile = read();
      return profile && { id: profile.id, model: profile.model };
    },
    async key(id) {
      const profile = read();
      if (!profile || profile.id !== id) throw new Error("Enter your API key.");
      try {
        const { result } = await encryption.decryptStringAsync(Buffer.from(profile.encrypted, "base64"));
        return result;
      } catch { throw new Error("Saved key unavailable. Enter your API key again."); }
    },
    async save(id, model, key, current) {
      if (!await encryption.isAsyncEncryptionAvailable()) throw new Error("Secure storage is unavailable.");
      const encrypted = await encryption.encryptStringAsync(key);
      if (!current()) return;
      const temporary = file + "." + randomUUID();
      try {
        writeFileSync(temporary, JSON.stringify({ id, model, encrypted: encrypted.toString("base64") }),
          { mode: 0o600, flag: "wx" });
        renameSync(temporary, file);
      } finally { rmSync(temporary, { force: true }); }
    },
    forget() { rmSync(file, { force: true }); },
  };
}

module.exports = { createProfile };
