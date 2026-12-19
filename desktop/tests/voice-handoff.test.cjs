"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { setImmediate: tick } = require("node:timers/promises");
const { CallHost } = require("../agent-call/host.cjs");
const { connectCodex } = require("../agent-call/rpc.cjs");

const press = { action: "press", text: "Go on", target: 1 };
const reply = { action: "answer", text: "Done.", target: 0 };

async function fixture(t, { armed = true, shared = true } = {}) {
  const s = {
    requests: [], events: [], performed: [], time: 1,
    labels: ["Continue", "Back"], turn: () => reply,
  };
  const voice = {
    listen(fn) { s.say = (text, kind = "final") => fn("speech", { kind, text }); },
    disconnected(fn) { s.drop = fn; },
    async request(method) { assert.equal(method, "streamSpeech"); return true; },
    close() { s.micClosed = true; },
  };
  const capture = {
    async request(method, args) {
      if (method === "list") return [{ id: "sample" }];
      if (method === "share") return true;
      if (method === "preview") return null;
      if (method === "observe") {
        if (s.observe) return s.observe();
        return {
          labels: s.labels.map((text, i) => ({ id: i + 1, text })),
          token: "frame-" + s.performed.length, jpeg: "sample",
        };
      }
      assert.equal(method, "perform");
      assert.equal(args.navigationOnly, true);
      s.performed.push(args);
      return s.perform ? s.perform() : true;
    },
    close() { s.captureClosed = true; },
  };
  let microphone = false;
  s.host = new CallHost({
    clock: () => s.time,
    native: () => microphone ? voice : capture,
    emit: event => s.events.push(event),
    connect: () => ({
      close() {}, turn(input) { s.requests.push(input); return s.turn(input); },
    }),
  });
  t.after(() => s.host.end());
  await s.host.start("codex");
  s.share = async () => {
    microphone = false;
    await s.host.run("windows");
    await s.host.run("share", { id: "sample" });
    microphone = true;
  };
  if (shared) await s.share();
  microphone = true;
  await s.host.run("voice", { enabled: armed });
  s.session = s.host.call.voice;
  s.finish = () => s.host.run("playbackDone", { id: s.session.playback });
  return s;
}

test("the microphone stays live through replies and more than five turns", async t => {
  const s = await fixture(t, { armed: false });
  for (let i = 0; i < 7; i++) {
    s.say("What is on screen?");
    await tick();
    assert.equal(s.session.phase, "speaking");
    // Never let output or echoed words authorize navigation.
    s.say("Take over. Click Continue");
    await s.finish();
  }
  assert.equal(s.requests.length, 7);
  assert.ok(s.requests.every(i => !i.review && i.speechOnly));
  assert.equal(s.session.active, null);
  assert.equal(s.performed.length, 0);
  await s.host.run("stopVoice");
  assert.ok(s.micClosed && s.host.call.shared);
});

test("control requires opt-in and a final local command for the current share", async t => {
  const s = await fixture(t, { shared: false });
  s.say("Take over");
  assert.ok(!s.session.active);
  await s.share();
  s.say("Take over");
  assert.ok(!s.session.active);
  await s.host.run("armVoice", { enabled: true });
  s.say("Take over", "partial");
  assert.ok(!s.session.active);
  s.say("Take over");
  assert.ok(s.session.active);
  await s.host.run("unshare");
  assert.equal(s.host.call.voice, s.session);
  await s.share();
  s.say("Take over and click Continue.");
  assert.ok(!s.session.active && !s.session.armed);
  assert.equal(s.performed.length, 0);
});

test("direct navigation skips the model, uses a fresh frame per action and stays interruptible", async t => {
  const s = await fixture(t);
  s.say("Take over and click Continue then click Back.");
  await new Promise(resolve => setTimeout(resolve, 510));
  assert.deepEqual(s.performed.map(p => [p.target, p.token]), [[1, "frame-0"], [2, "frame-1"]]);
  assert.equal(s.requests.length, 0);
  assert.equal(s.session.phase, "speaking");
  const id = s.session.playback;
  s.say("Stop", "partial");
  assert.equal(s.session.phase, "listening");
  assert.ok(!s.session.active);
  s.say("Stop.");
  await s.host.run("playbackDone", { id });
  assert.equal(s.session.phase, "listening");
});

test("the agent can plan multiple navigation steps, then return to the conversation", async t => {
  const s = await fixture(t);
  s.turn = () => [press, { ...press, target: 2 }, reply][s.performed.length];
  s.say("Take over. Navigate to the next page and come back.");
  await new Promise(resolve => setTimeout(resolve, 1000));
  assert.deepEqual(s.performed.map(item => item.text), ["Continue", "Back"]);
  assert.equal(s.session.phase, "speaking");
  assert.equal(s.requests.length, 3);
  assert.ok(s.requests[2].prompt.includes('"completed":["Continue","Back"]'));
  await s.finish();
  await s.host.run("takeBack");
  assert.equal(s.session.active, null);
  assert.ok(s.host.call.shared);
});

test("a partial stop invalidates an in-flight plan before a late completion", async t => {
  const s = await fixture(t);
  let finish;
  s.turn = () => new Promise(resolve => { finish = resolve; });
  s.say("Take over and navigate forward");
  await tick();
  s.say("please stop", "partial");
  assert.ok(s.requests[0].signal.aborted);
  assert.ok(!s.session.active);
  finish(press);
  s.say("please stop");
  await tick();
  assert.equal(s.performed.length, 0);
  assert.ok(s.host.call.shared);
  s.turn = () => reply;
  s.say("Where am I?");
  await tick();
  assert.equal(s.session.phase, "speaking");
});

test("stop during a native operation kills that helper, retains voice and discards its late response", async t => {
  const s = await fixture(t);
  let finish;
  s.perform = () => new Promise(resolve => { finish = resolve; });
  s.say("Take over and press Continue");
  await tick();
  assert.ok(s.session.job.performing);
  s.say("stop", "partial");
  assert.ok(s.captureClosed && !s.host.call.shared && s.host.call.voice);
  finish(true);
  await tick();
  assert.ok(!s.events.some(e => e.type === "voiceAction"));
});

test("an expired lease, a lost microphone or a missing heartbeat blocks actions", async t => {
  const s = await fixture(t);
  s.say("Take over");
  s.time += 60001;
  s.say("", "pulse");
  s.say("click Continue");
  await tick();
  assert.ok(!s.session.active);
  s.say("Take over");
  s.time += 2100;
  s.say("click Continue");
  await tick();
  assert.ok(!s.session.active);
  s.say("", "pulse");
  s.say("Take over");
  s.drop();
  assert.equal(s.host.call.voice, null);
  assert.equal(s.performed.length, 0);
});

test("navigation rejects duplicate, non-navigation and sensitive targets and field edits", async t => {
  const s = await fixture(t);
  for (const labels of [["Continue", "Continue"], ["Buy now"], ["Continue", "Payment"]]) {
    s.labels = labels;
    s.turn = () => press;
    s.say("Take over and move ahead");
    await tick();
    assert.ok(!s.session.active);
  }
  s.labels = ["Continue"];
  s.turn = () => ({ ...press, action: "replace" });
  s.say("Take over and change that field");
  await tick();
  assert.equal(s.performed.length, 0);
});

test("the click budget is shared across instructions and cannot be extended mid-grant", async t => {
  const s = await fixture(t);
  for (let i = 0; i < 6; i++) {
    s.say("Take over, press Continue");
    await tick();
    await s.finish();
  }
  assert.equal(s.performed.length, 6);
  assert.ok(!s.session.active);
  s.say("Press Continue");
  await tick();
  assert.equal(s.performed.length, 6);
  assert.equal(s.requests.at(-1).review, false);
});

test("Codex streams only the spoken final answer and interrupts without dropping the transport", async () => {
  let receive;
  const requests = [];
  let thread = 0;
  const adapter = await connectCodex({
    listen(fn) { receive = fn; }, notify() {}, disconnected() {},
    async request(method, params) {
      requests.push({ method, params });
      if (method === "account/read") return { account: { type: "chatgpt" } };
      if (method === "thread/start") return { thread: { id: String(++thread) } };
      if (method === "turn/start") return { turn: { id: "t" } };
    },
  });
  const ctrl = new AbortController();
  const chunks = [];
  const input = { signal: ctrl.signal, speechOnly: true, onText: text => chunks.push(text) };
  const pending = adapter.turn(input);
  await tick();
  for (const phase of ["commentary", "final_answer"]) {
    receive("item/started", { threadId: "1", item: { id: phase, type: "agentMessage", phase } });
    receive("item/agentMessage/delta", { threadId: "1", itemId: phase, delta: "Hello." });
  }
  assert.deepEqual(chunks, ["Hello."]);
  ctrl.abort();
  await assert.rejects(pending);
  assert.equal(requests.filter(r => r.method === "turn/interrupt").length, 1);
  const next = adapter.turn({ ...input, signal: new AbortController().signal });
  await tick();
  receive("item/completed", { threadId: "1", item: { type: "agentMessage", text: "stale" } });
  receive("item/completed", { threadId: "2", item: { type: "agentMessage", text: "Current" } });
  receive("turn/completed", { threadId: "2", turn: { status: "completed" } });
  assert.equal((await next).text, "Current");
});
