"use strict";

const { spawn } = require("node:child_process");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, dirname, delimiter } = require("node:path");

// Each call owns a pipe and a disposable working directory. Only the packaged
// call window can initiate one. Never interpolate an instruction into argv.
function openPipe(executable, args, { codex = false, native = false } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "symdash-call-"));
  const env = {};
  for (const key of ["HOME", "USER", "LANG", "TMPDIR", "SystemRoot", "USERPROFILE",
    "LOCALAPPDATA", "APPDATA", "TEMP", "XDG_CONFIG_HOME", "XDG_DATA_HOME"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  env.PATH = [dirname(executable), process.env.PATH].filter(Boolean).join(delimiter);
  const child = spawn(executable, args, {
    stdio: ["pipe", "pipe", "ignore"], cwd, env, windowsHide: true,
  });
  const pending = new Map();
  let next = 0;
  let buffer = "";
  let closed = false;
  let onEvent = () => {};
  let onExit = () => {};
  let onDisconnect = () => {};
  function close(reason = "Connection closed.") {
    if (closed) return;
    closed = true;
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(new Error(reason));
    }
    pending.clear();
    child.stdin.destroy();
    if (child.pid && child.exitCode === null && !child.signalCode) {
      child.kill(native ? "SIGKILL" : "SIGTERM");
      const timer = setTimeout(() => {
        if (child.exitCode === null && !child.signalCode) child.kill("SIGKILL");
      }, 1200);
      timer.unref();
    }
    onExit(reason);
    onDisconnect(reason);
  }
  function send(payload) {
    if (!closed) child.stdin.write(JSON.stringify(codex ? payload : { jsonrpc: "2.0", ...payload }) + "\n");
  }
  function receive(message) {
    if (message.method && message.id !== undefined) {
      // An agent may request permission, filesystem or terminal access. This
      // transport deliberately gives external agents no client tools.
      if (message.method === "session/request_permission") {
        send({ id: message.id, result: { outcome: { outcome: "cancelled" } } });
      } else {
        send({ id: message.id, error: { code: -32601, message: "Unsupported request" } });
      }
    } else if (message.method) {
      onEvent(message.method, message.params);
    } else {
      const request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id);
      clearTimeout(request.timer);
      if (message.error) {
        request.reject(new Error(native ? message.error.message :
          "The harness rejected this request. Check its version and sign-in."));
      } else request.resolve(message.result);
    }
  }
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    if (closed) return;
    buffer += chunk;
    if (buffer.length > 6_000_000) return close("The response was too large.");
    try {
      let end;
      while ((end = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, end).trim();
        buffer = buffer.slice(end + 1);
        if (line) receive(JSON.parse(line));
      }
    } catch { close("The harness returned an unreadable response."); }
  });
  child.stdin.on("error", () => close("Connection interrupted."));
  child.on("error", () => close("Cannot start this harness. Check the installation."));
  child.once("close", () => {
    close("Harness exited. Check its installation and sign-in.");
    try { rmSync(cwd, { recursive: true, force: true }); } catch { /* in use */ }
  });
  return {
    cwd, close,
    listen(fn) { onEvent = fn; },
    disconnected(fn) { onExit = fn; },
    onDisconnect(fn) {
      if (closed) fn("Harness exited.");
      else onDisconnect = fn;
    },
    notify(method, params) { send({ method, params }); },
    request(method, params, timeout = 30_000) {
      return new Promise((resolve, reject) => {
        if (closed) return reject(new Error("Connection closed."));
        const id = ++next;
        const timer = setTimeout(() => close("Request timed out. Start a new call."), timeout);
        pending.set(id, { resolve, reject, timer });
        send({ id, method, params });
      });
    },
  };
}

const clientInfo = { name: "symdash", version: "1.0.0" };

async function connectACP(pipe) {
  const hello = await pipe.request("initialize", { protocolVersion: 1, clientCapabilities: {}, clientInfo });
  if (hello?.protocolVersion !== 1) throw new Error("This agent requires a different ACP version.");
  const { sessionId } = await pipe.request("session/new", { cwd: pipe.cwd, mcpServers: [] });
  if (typeof sessionId !== "string" || !sessionId) throw new Error("Missing ACP session.");
  const vision = hello.agentCapabilities?.promptCapabilities?.image === true;
  return {
    vision,
    async turn({ text, signal, progress, frame }) {
      let answer = "";
      pipe.listen((method, params) => {
        if (method !== "session/update" || params.sessionId !== sessionId) return;
        const { sessionUpdate, content } = params.update;
        if (sessionUpdate !== "agent_message_chunk" || content?.type !== "text") return;
        answer = (answer + content.text).slice(0, 16000);
        progress(answer);
      });
      const cancel = () => {
        pipe.notify("session/cancel", { sessionId });
        pipe.close();
      };
      signal.addEventListener("abort", cancel, { once: true });
      try {
        const prompt = [{ type: "text", text }];
        if (vision && frame) prompt.push({ type: "image", data: frame.jpeg, mimeType: "image/jpeg" });
        const result = await pipe.request("session/prompt", {
          sessionId, prompt,
        }, 120_000);
        if (result?.stopReason !== "end_turn" || !answer.trim()) throw new Error("Incomplete agent reply.");
        return { action: "answer", target: 0, text: answer.trim() };
      } finally {
        pipe.listen(() => {});
        signal.removeEventListener("abort", cancel);
      }
    },
    close: () => pipe.close(),
  };
}

// Use the official local Codex client for identity and inference. A fresh
// ephemeral thread per observation prevents a later share inheriting pixels.
async function connectCodex(pipe) {
  await pipe.request("initialize", { clientInfo, capabilities: {} });
  pipe.notify("initialized", {});
  const { account } = await pipe.request("account/read", { refreshToken: false });
  if (!account?.type?.toLowerCase().startsWith("chatgpt")) {
    throw new Error("Sign in to Codex with ChatGPT, then call again.");
  }
  return {
    async turn({ instructions, prompt, frame, schema, signal }) {
      const cancel = () => pipe.close();
      signal.addEventListener("abort", cancel, { once: true });
      let timer;
      let threadId;
      try {
        const started = await pipe.request("thread/start", {
          cwd: pipe.cwd, ephemeral: true, sandbox: "read-only", approvalPolicy: "never",
          baseInstructions: instructions, serviceName: "symdash",
        });
        threadId = started.thread.id;
        signal.throwIfAborted();
        const input = [{ type: "text", text: prompt }];
        if (frame) input.push({ type: "image", url: "data:image/jpeg;base64," + frame.jpeg });
        return await new Promise((resolve, reject) => {
          let answer = "";
          const fail = () => reject(new Error("Codex did not return a complete reply."));
          timer = setTimeout(() => { fail(); pipe.close(); }, 90_000);
          pipe.disconnected(fail);
          pipe.listen((method, event) => {
            if (event?.threadId !== threadId) return;
            if (method === "item/completed" && event.item?.type === "agentMessage" &&
                (!event.item.phase || event.item.phase === "final_answer")) answer = event.item.text;
            if (method === "turn/completed") {
              if (event.turn?.status !== "completed" || !answer) return fail();
              try { resolve(JSON.parse(answer)); } catch { fail(); }
            }
          });
          pipe.request("turn/start", { threadId, input, outputSchema: schema }).catch(reject);
        });
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
        pipe.listen(() => {});
        pipe.disconnected(() => {});
        if (threadId) void pipe.request("thread/unsubscribe", { threadId }).catch(() => {});
      }
    },
    close: () => pipe.close(),
  };
}

module.exports = { openPipe, connectACP, connectCodex };
