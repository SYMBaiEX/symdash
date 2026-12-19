"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { CallHost } = require("../agent-call/host.cjs");
const { localTurn, parseAction, requestBody, decodeResponse, planInput } = require("../agent-call/adapters.cjs");
const { connectACP, connectCodex } = require("../agent-call/rpc.cjs");

const label = { id: 1, text: "Next", x: 0.25, y: 0.5 };
const frame = { labels: [label], token: "native", jpeg: "aW1hZ2U=" };
const press = { action: "press", target: 1, text: "Continue" };
const answer = { action: "answer", target: 0, text: "Hello" };
const question = { text: "Click Next", review: true };

function fixture(t, turn = () => press) {
  const state = { now: 0, events: [], actions: [], inputs: [], color: 50, closed: 0 };
  const host = new CallHost({
    emit: event => state.events.push(event),
    clock: () => state.now,
    connect: () => ({
      vision: state.vision,
      turn(input) { state.inputs.push(input); return turn(input); },
      close() { state.closed++; },
    }),
    native: () => ({
      async request(method, params) {
        if (method === "listen") return "Please help";
        if (method === "list") return [{ id: "sample" }];
        if (method === "share") return true;
        if (method === "observe" || method === "preview") {
          if (state.lost) throw new Error("Lost source");
          return { ...frame, signature: new Array(30).fill(state.color) };
        }
        if (method === "perform") {
          if (state.stale) throw new Error("Target changed");
          state.actions.push(params);
          return true;
        }
        assert.fail("Unexpected native request");
      },
      close() { state.captureClosed = true; },
    }),
  });
  t.after(() => host.end());
  state.host = host;
  state.share = async () => {
    const windows = await host.run("windows");
    await host.run("share", windows[0]);
  };
  return state;
}

test("a call starts blind, guide cannot commit, unsharing clears visual history", async t => {
  const state = fixture(t, input => input.frame ? press : answer);
  const { host } = state;
  await host.start("codex");
  await host.run("ask", question);
  assert.equal(state.inputs[0].frame, null);
  await state.share();
  const step = await host.run("ask", { text: "Next" });
  assert.equal(step.action, "point");
  assert.equal(step.id, undefined);
  await assert.rejects(host.run("approve", { id: "fake" }));
  await host.run("unshare");
  assert.ok(state.captureClosed);
  await host.run("ask", question);
  assert.equal(state.inputs.at(-1).frame, null);
  assert.deepEqual(state.inputs.at(-1).history, []);
  assert.equal(state.actions.length, 0);
});

test("window setup transfers the listed capture into the call or closes it on cancel", async t => {
  const state = fixture(t, () => answer);
  const { host } = state;
  const [window] = await host.prepareWindows();
  assert.equal(host.call, null);
  const prepared = host.prepared;
  const capabilities = await host.start("codex", { windowId: window.id });
  assert.equal(capabilities.shared, true);
  assert.equal(host.call.capture, prepared);
  assert.equal(host.prepared, null);
  await host.run("ask", { text: "Help" });
  assert.ok(state.inputs[0].frame);
  host.end();
  state.captureClosed = false;
  await host.prepareWindows();
  host.end();
  assert.ok(state.captureClosed);
  assert.equal(host.prepared, null);
  await assert.rejects(host.start("codex", { windowId: window.id }), /Choose a window again/);
});

test("collapsed conversations skip preview work while still observing explicit requests", async t => {
  const state = fixture(t, () => answer);
  const { host } = state;
  host.setPreviewVisible(false);
  await host.start("codex");
  await state.share();
  await host.preview(host.call);
  assert.equal(state.events.some(event => event.type === "preview"), false);
  await host.run("ask", { text: "Help" });
  assert.ok(state.inputs[0].frame);
  host.setPreviewVisible(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(state.events.some(event => event.type === "preview"));
});

test("one approval binds the native token, target and operation despite conflicting renderer data", async t => {
  const { host, share, actions } = fixture(t);
  await host.start("claude");
  await share();
  const step = await host.run("ask", question);
  assert.equal(actions.length, 0);
  await assert.rejects(host.run("ask", question));
  await host.run("approve", { id: step.id, action: "replace", text: "other", token: "other", target: 3 });
  await assert.rejects(host.run("approve", { id: step.id }));
  assert.deepEqual(actions, [{ ...press, token: "native" }]);
});

test("a dismissed, expired, stale or switched step cannot be replayed", async t => {
  const state = fixture(t);
  const { host, share, actions } = state;
  await host.start("openai");
  await share();
  for (const kind of ["dismiss", "expire", "stale", "switch"]) {
    const step = await host.run("ask", question);
    if (kind === "dismiss") await host.run("dismiss");
    if (kind === "expire") state.now += 30000;
    if (kind === "stale") state.stale = true;
    if (kind === "switch") await host.start("claude");
    await assert.rejects(host.run("approve", { id: step.id }));
    state.stale = false;
    await assert.rejects(host.run("approve", { id: step.id }));
  }
  assert.equal(state.closed, 1);
  assert.equal(actions.length, 0);
});

test("stop sharing during inference aborts the call and drops late results", async t => {
  let finish;
  const state = fixture(t, () => new Promise(resolve => { finish = resolve; }));
  const { host } = state;
  await host.start("claude");
  await state.share();
  const work = host.run("ask", question);
  await Promise.resolve();
  await assert.rejects(host.run("ask", question));
  await host.run("unshare");
  assert.ok(state.inputs[0].signal.aborted);
  await host.start("codex");
  finish(press);
  await assert.rejects(work);
  assert.equal(host.call.pending, undefined);
  assert.deepEqual(host.call.history, []);
});

test("live guide skips unchanged frames, observes a rate limit and never exceeds six requests", async t => {
  const state = fixture(t);
  const { host } = state;
  await host.start("claude");
  await state.share();
  await host.run("watch", question);
  const tick = async (time, color) => {
    state.now = time;
    state.color = color;
    await host.preview(host.call);
  };
  await tick(200, 250);
  await tick(3600, 52);
  assert.equal(state.inputs.length, 1);
  for (let i = 1; i <= 9; i++) await tick(4000 * i, i * 22);
  assert.equal(state.inputs.length, 6);
  assert.ok(state.inputs.every(item => !item.review));
  assert.ok(state.events.filter(event => event.type === "guidance").every(event => !event.step.id));
  assert.equal(host.call.watch, null);
  assert.equal(state.actions.length, 0);
});

test("manual stop and source loss stop subsequent live observations", async t => {
  const state = fixture(t);
  const { host } = state;
  await host.start("codex");
  await state.share();
  await host.run("watch", question);
  await host.run("stopWatch");
  state.now = 5000;
  state.color = 120;
  await host.preview(host.call);
  assert.equal(state.inputs.length, 1);
  state.lost = true;
  await host.preview(host.call);
  assert.equal(host.call, null);
  assert.ok(state.captureClosed);
});


test("a disconnected harness loses its window and pending approval immediately", async t => {
  const state = fixture(t);
  const { host } = state;
  let disconnect;
  host.connect = () => ({ turn: () => press, close() {}, onDisconnect(fn) { disconnect = fn; } });
  await host.start("codex");
  await state.share();
  const pending = await host.run("ask", question);
  disconnect("Harness exited");
  assert.ok(state.captureClosed);
  assert.equal(host.call, null);
  await assert.rejects(host.run("approve", pending));
});

test("a late connection closes behind a newer call", async t => {
  let resolveFirst;
  let closed = false;
  const { host } = fixture(t);
  host.connect = ({ id }) => id === "claude" ? new Promise(resolve => { resolveFirst = resolve; })
    : { close() {} };
  const first = host.start("claude");
  await host.start("local");
  resolveFirst({ close() { closed = true; } });
  await assert.rejects(first);
  assert.equal(host.call.choice.id, "local");
  assert.ok(closed);
});

test("ACP sharing requires negotiated vision and cannot grant reviewed actions", async t => {
  const state = fixture(t);
  const { host } = state;
  assert.equal((await host.start("devin")).vision, false);
  await assert.rejects(host.run("windows"));
  state.vision = true;
  assert.equal((await host.start("opencode")).review, false);
  await state.share();
  assert.equal((await host.run("ask", question)).action, "point");
  await assert.rejects(host.run("watch", question));
  await host.run("unshare");
  assert.equal(host.call, null);
});

test("local commands reject ambiguous labels and malformed model actions", () => {
  assert.equal(localTurn({ ...question, frame }).action, "press");
  assert.throws(() => localTurn({ ...question, frame: { labels: [label, label] } }));
  for (const data of [null, {}, { ...press, x: 3 }, { ...press, target: -1 }, { ...press, action: "run" },
    { ...press, action: "replace", text: "\n" }, { ...answer, target: 1 }]) {
    assert.throws(() => parseAction(data, frame, true));
  }
  assert.throws(() => parseAction(press, null, true));
});

test("provider wire formats include only the requested image and validate complete responses", () => {
  const input = { frame, text: "Hello", history: [], review: true };
  const plan = planInput(input);
  const anthropic = requestBody(true, "claude", { ...plan, frame });
  const openai = requestBody(false, "openai", { ...plan, frame });
  assert.equal(anthropic.messages[0].content[0].source.data, frame.jpeg);
  assert.equal(openai.input[0].content[0].image_url, "data:image/jpeg;base64," + frame.jpeg);
  assert.equal(openai.store, false);
  assert.ok(!JSON.stringify(requestBody(false, "openai", plan)).includes(frame.jpeg));
  const text = JSON.stringify(press);
  const message = { role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text }] };
  assert.deepEqual(decodeResponse(true, message), press);
  assert.throws(() => decodeResponse(true, { ...message, stop_reason: "max_tokens" }));
  const response = { status: "completed", output: [{
    type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text }],
  }] };
  assert.deepEqual(decodeResponse(false, response), press);
  assert.throws(() => decodeResponse(false, { ...response, status: "incomplete" }));
});

test("ACP sends a negotiated image, filters other conversations, and keeps JSON replies as text", async () => {
  let receive;
  const pipe = {
    listen: fn => { receive = fn; },
    async request(method, params) {
      if (method === "initialize") return { protocolVersion: 1, agentCapabilities: { promptCapabilities: { image: true } } };
      if (method === "session/new") return { sessionId: "a" };
      assert.equal(params.prompt[1].data, frame.jpeg);
      for (const sessionId of ["b", "a"]) {
        receive("session/update", { sessionId, update: {
          sessionUpdate: "agent_message_chunk", content: { type: "text", text: JSON.stringify(press) },
        } });
      }
      return { stopReason: "end_turn" };
    },
  };
  const adapter = await connectACP(pipe);
  const result = await adapter.turn({ frame, text: "Next", progress() {}, signal: new AbortController().signal });
  assert.deepEqual(result, { ...answer, text: JSON.stringify(press) });
});

test("Codex requires a ChatGPT identity, uses a read-only ephemeral thread and waits for completion", async () => {
  let receive;
  let type = "apiKey";
  const pipe = {
    notify() {}, disconnected() {},
    listen: fn => { receive = fn; },
    async request(method, params) {
      if (method === "account/read") return { account: { type } };
      if (method === "thread/start") {
        assert.ok(params.ephemeral);
        assert.equal(params.sandbox, "read-only");
        return { thread: { id: "t" } };
      }
      if (method === "turn/start") {
        assert.equal(params.input[1].type, "image");
        receive("item/completed", { threadId: "t", item: { type: "agentMessage", text: JSON.stringify(press) } });
        receive("turn/completed", { threadId: "t", turn: { status: "completed" } });
      }
    },
  };
  await assert.rejects(connectCodex(pipe));
  type = "chatgpt";
  const adapter = await connectCodex(pipe);
  const result = await adapter.turn({ ...planInput(question), frame, signal: new AbortController().signal });
  assert.deepEqual(result, press);
});
