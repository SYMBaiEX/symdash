"use strict";

const { randomUUID } = require("node:crypto");
const { beginConnection, choices, parseAction, planInput } = require("./adapters.cjs");

const lifetime = 30_000;
const watchDuration = 60_000;
const watchLimit = 6;

function changed(previous, current) {
  if (!previous?.length || current?.length !== previous.length) return false;
  let pixels = 0;
  for (let i = 0; i < previous.length; i++) {
    if (Math.abs(previous[i] - current[i]) > 15 && ++pixels >= 12) return true;
  }
  return false;
}

class CallHost {
  constructor({ emit, native, connect = beginConnection, clock = () => performance.now() }) {
    this.emit = emit;
    this.native = native;
    this.connect = connect;
    this.clock = clock;
    this.call = null;
  }

  end(reason = "") {
    const call = this.call;
    if (!call) return;
    this.call = null;
    clearInterval(call.interval);
    clearTimeout(call.expiry);
    clearTimeout(call.annotation);
    clearTimeout(call.watch?.timer);
    call.capture?.close();
    call.mic?.close();
    call.abort.abort();
    call.adapter?.close();
    this.emit({ type: "ended", reason });
  }

  check(call) {
    if (!call || this.call !== call) throw new Error("This call ended.");
  }

  async start(id, options) {
    this.end();
    const choice = choices.find(item => item.id === id);
    if (!choice) throw new Error("Unknown harness.");
    const call = { choice, abort: new AbortController(), history: [], busy: false };
    this.call = call;
    try {
      const adapter = await this.connect(choice, options, call.abort.signal);
      if (call !== this.call) adapter.close();
      this.check(call);
      call.adapter = adapter;
      adapter.onDisconnect?.(reason => {
        if (this.call === call) this.end(reason);
      });
      this.check(call);
      call.vision = Boolean(this.native && (choice.vision || adapter.vision));
      return { vision: call.vision, review: Boolean(this.native && choice.vision), acp: !!choice.args };
    } catch (error) {
      if (this.call === call) this.end(error.message);
      throw error;
    }
  }

  async run(method, params = {}) {
    const call = this.call;
    this.check(call);
    if (method === "unshare") {
      if (call.busy || call.choice.args) return this.end();
      this.clearShare(call);
      return;
    }
    if (method === "stopWatch") {
      if (call.busy) return this.end("Monitoring stopped and call ended.");
      this.finishWatch(call);
      return;
    }
    if (method === "stopVoice") {
      if (call.voice && call.busy && !call.mic) return this.end("Voice stopped. Call ended.");
      call.voice = null;
      call.mic?.close();
      return;
    }
    if (call.voice && method !== "nextVoice") throw new Error("Stop voice before changing the call.");
    if (method === "mute") {
      call.mic?.close();
      return;
    }
    if (call.watch) throw new Error("Stop live guidance first.");
    if (!call.adapter || call.busy) throw new Error("Wait for the current step, or end the call.");
    call.busy = true;
    try {
      let result;
      switch (method) {
        case "windows":
          if (!call.vision || call.shared) throw new Error("Window sharing unavailable.");
          call.capture ??= this.native();
          result = await call.capture.request("list", {});
          break;
        case "share":
          if (!call.capture || call.shared || !call.vision) throw new Error("Select a window first.");
          await call.capture.request("share", { id: params.id });
          this.check(call);
          call.shared = true;
          call.interval = setInterval(() => void this.preview(call), 650);
          call.interval.unref();
          void this.preview(call);
          break;
        case "listen":
          if (!this.native || call.pending) throw new Error("Dictation unavailable.");
          result = await this.listen(call);
          break;
        case "voice":
          if (!this.native || call.choice.args || call.pending || call.choice.id === "local") {
            throw new Error("Voice conversation unavailable.");
          }
          call.voice = { remaining: 5, deadline: this.clock() + 180_000 };
          result = await this.voiceTurn(call);
          break;
        case "nextVoice":
          result = await this.voiceTurn(call);
          break;
        case "watch":
          if (!call.shared || !call.choice.vision || call.choice.id === "local" || call.pending ||
              typeof params.text !== "string" || !params.text.trim() || params.text.length > 4000) {
            throw new Error("Choose a supported assistant, a window and a goal.");
          }
          call.watch = {
            deadline: this.clock() + watchDuration, remaining: watchLimit,
            goal: params.text, next: 0,
            timer: setTimeout(() => {
              if (this.call === call && call.busy) this.end("Live guidance timed out.");
              else this.finishWatch(call);
            }, watchDuration),
          };
          call.watch.timer.unref();
          result = await this.follow(call);
          break;
        case "ask":
          result = await this.ask(call, params);
          break;
        case "approve":
          result = await this.approve(call, params.id);
          break;
        case "dismiss":
          this.dismiss(call);
          break;
        default: throw new Error("Unknown call command.");
      }
      this.check(call);
      return result;
    } catch (error) {
      if (method === "voice" || method === "nextVoice") call.voice = null;
      if (this.call === call && (["windows", "share"].includes(method) ||
          (method === "watch" && call.watch))) this.end(error.message);
      throw error;
    } finally { call.busy = false; }
  }

  async listen(call) {
    call.mic = this.native();
    try { return await call.mic.request("listen", {}, 45_000); }
    finally { call.mic.close(); call.mic = null; }
  }

  async voiceTurn(call) {
    const voice = call.voice;
    if (!voice?.remaining || this.clock() >= voice.deadline) throw new Error("Voice session ended.");
    const text = await this.listen(call);
    this.check(call);
    if (call.voice !== voice || this.clock() >= voice.deadline) throw new Error("Voice session ended.");
    voice.remaining--;
    this.emit({ type: "transcript", text });
    const step = await this.ask(call, { text, review: false });
    if (!voice.remaining) call.voice = null;
    return { step, remaining: voice.remaining };
  }

  dismiss(call) {
    clearTimeout(call.expiry);
    clearTimeout(call.annotation);
    call.pending = null;
    call.frozen = false;
  }

  finishWatch(call) {
    if (this.call !== call || !call.watch) return;
    clearTimeout(call.watch.timer);
    call.watch = null;
    this.dismiss(call);
    this.emit({ type: "watchEnded" });
  }

  async follow(call) {
    const watch = call.watch;
    const step = await this.ask(call, { text: watch.goal, review: false }, watch);
    if (call.watch !== watch) return;
    watch.next = this.clock() + 3500;
    this.emit({ type: "guidance", step, remaining: watch.remaining });
    if (!watch.remaining) this.finishWatch(call);
  }

  clearShare(call) {
    call.voice = null;
    this.finishWatch(call);
    clearInterval(call.interval);
    this.dismiss(call);
    call.shared = false;
    call.history = [];
    call.capture?.close();
    call.capture = null;
    this.emit({ type: "cleared" });
  }

  async preview(call) {
    if (call.previewing || this.call !== call || !call.shared) return;
    const pipe = call.capture;
    call.previewing = true;
    try {
      const frame = await pipe.request("preview", {}, 8000);
      if (this.call !== call || pipe !== call.capture || !frame || call.busy) return;
      if (!call.frozen) this.emit({ type: "preview", jpeg: frame.jpeg });
      const watch = call.watch;
      if (!watch || this.clock() < watch.next || this.clock() >= watch.deadline ||
          !changed(watch.signature, frame.signature)) return;
      call.busy = true;
      try { await this.follow(call); }
      catch { if (this.call === call) this.end("Live guidance was interrupted."); }
      finally { call.busy = false; }
    } catch {
      if (this.call === call && pipe === call.capture) this.end("Window unavailable. Sharing stopped.");
    } finally { call.previewing = false; }
  }

  async ask(call, { text, review }, watch = null) {
    if (typeof text !== "string" || !text.trim() || text.length > 4000) throw new Error("Check your message.");
    if (call.pending) throw new Error("Review or dismiss the previous step.");
    this.dismiss(call);
    const frame = call.shared ? await call.capture.request("observe", {}) : null;
    this.check(call);
    if (watch) {
      if (call.watch !== watch || this.clock() >= watch.deadline || !watch.remaining) {
        this.finishWatch(call);
        return;
      }
      watch.signature = frame.signature;
      watch.remaining--;
    }
    const input = {
      text: text.trim(), frame, history: call.history,
      review: Boolean(frame && call.choice.vision && review === true),
      signal: call.abort.signal,
      progress: message => {
        if (this.call === call) this.emit({ type: "progress", message });
      },
    };
    const plan = planInput(input);
    if (watch) plan.instructions += " Follow the user's goal as this window changes. Give one brief next step, point to it if helpful, and avoid repeating previous advice.";
    const value = await call.adapter.turn({ ...input, ...plan });
    if (watch && call.watch !== watch) return;
    this.check(call);
    const step = parseAction(value, frame, input.review);
    const label = frame?.labels.find(item => item.id === step.target);
    if (step.action === "answer" || step.action === "point") {
      this.remember(call, input.text, step.text);
    }
    if (!label) return { text: step.text };
    call.frozen = true;
    const result = { text: step.text, action: step.action, label, jpeg: frame.jpeg };
    if (step.action === "point") {
      call.annotation = setTimeout(() => {
        if (this.call !== call || call.pending) return;
        call.frozen = false;
        this.emit({ type: "resume" });
      }, 6000);
      call.annotation.unref();
    } else {
      result.id = randomUUID();
      call.pending = {
        id: result.id, deadline: this.clock() + lifetime, step, token: frame.token,
        request: input.text, label: label.text,
      };
      call.expiry = setTimeout(() => {
        if (this.call !== call || call.pending?.id !== result.id) return;
        this.dismiss(call);
        this.emit({ type: "expired" });
      }, lifetime);
      call.expiry.unref();
    }
    return result;
  }

  remember(call, request, reply) {
    call.history = [...call.history, { request, reply: reply.slice(0, 3000) }].slice(-4);
  }

  async approve(call, id) {
    const pending = call.pending;
    this.dismiss(call);
    if (!call.shared || !pending || pending.id !== id || this.clock() >= pending.deadline) {
      throw new Error("Approval expired. Ask again.");
    }
    // Never accept a coordinate, replacement or action from the renderer.
    const done = await call.capture.request("perform", { ...pending.step, token: pending.token }, 8000);
    this.check(call);
    if (done !== true) throw new Error("Couldn’t verify completion. Check the window.");
    const reply = (pending.step.action === "press" ? "Pressed " : "Replaced the value of ") + pending.label;
    this.remember(call, pending.request, reply);
    return reply;
  }
}

module.exports = { CallHost };
