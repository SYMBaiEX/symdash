"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { choices, beginConnection, parseAction, planInput } = require("../agent-call/adapters.cjs");
const { connectFireworks, fireworksModels } = require("../agent-call/fireworks.cjs");

const key = "test-key-for-fireworks";
const fast = fireworksModels[0].id;
const standard = fireworksModels[1].id;
const frame = { jpeg: "c2FtcGxl", labels: [{ id: 1, text: "Next", x: 0.25, y: 0.5 }] };
const reply = { action: "answer", target: 0, text: "Café" };

function input(extra = {}) {
  const turn = { text: "What is shown?", history: [], frame, review: false,
    signal: new AbortController().signal, ...extra };
  return { ...turn, ...planInput(turn) };
}

function event(delta, finish_reason = null) {
  return "data: " + JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] }) + "\r\n\r\n";
}

function stream(parts) {
  const chunks = Buffer.from(parts.join(""));
  return new Response(new ReadableStream({
    start(controller) {
      // Split event delimiters, JSON strings, and multibyte characters.
      for (let index = 0; index < chunks.length; index += 3) controller.enqueue(chunks.subarray(index, index + 3));
      controller.close();
    },
  }), { headers: { "content-type": "text/event-stream" } });
}

function successful(content) {
  return [event({ role: "assistant" }), event({ content }),
    event({}, "stop"), "data: {\"choices\":[],\"usage\":{}}\n\n", "data: [DONE]\n\n"];
}

test("Fireworks has a pinned 1214 model chooser with a verified standard option", async () => {
  const choice = choices.find(item => item.id === "fireworks");
  assert.ok(choice.vision && choice.speechStream);
  assert.equal(choice.model, fast);
  assert.deepEqual(choice.models, fireworksModels);
  assert.equal(choice.models.length, 2);
  assert.throws(() => connectFireworks(key, "auto"), /Choose a DeepSeek/);
  assert.throws(() => connectFireworks("", fast), /API key/);
  const adapter = await beginConnection(choice, { key, model: standard }, new AbortController().signal);
  adapter.close();
});

test("Fireworks sends only the selected frame to its fixed HTTPS endpoint and returns complete structured JSON", async () => {
  let request;
  const adapter = connectFireworks(key, fast, async (url, options) => {
    request = { url, ...options, body: JSON.parse(options.body) };
    return stream(successful(JSON.stringify(reply)));
  });
  const turn = input();
  assert.deepEqual(parseAction(await adapter.turn(turn), frame, false), reply);
  assert.equal(request.url, "https://api.fireworks.ai/inference/v1/chat/completions");
  assert.equal(request.redirect, "error");
  assert.equal(request.headers.authorization, "Bearer " + key);
  assert.equal(request.body.model, fast);
  assert.equal(request.body.stream, true);
  assert.equal(request.body.reasoning_effort, "none");
  assert.deepEqual(request.body.response_format.json_schema.schema, turn.schema);
  assert.deepEqual(request.body.messages[1].content[1], {
    type: "image_url", image_url: { url: "data:image/jpeg;base64," + frame.jpeg },
  });
  assert.equal(JSON.stringify(request.body).includes(key), false);
  adapter.close();
});

test("speech guidance streams plain text and never exposes reasoning or proposes desktop actions", async () => {
  const partials = [];
  const adapter = connectFireworks(key, standard, async (_url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.model, standard);
    assert.equal(body.response_format, undefined);
    assert.equal(body.messages[1].content.length, 1);
    return stream([
      event({ role: "assistant", reasoning_content: "internal" }),
      event({ content: "Hello, " }), event({ content: "there." }),
      event({}, "stop"), "data: [DONE]\n\n",
    ]);
  });
  const result = await adapter.turn(input({ frame: null, speechOnly: true, onText: text => partials.push(text) }));
  assert.deepEqual(partials, ["Hello, ", "Hello, there."]);
  assert.deepEqual(result, { action: "answer", target: 0, text: "Hello, there." });
  adapter.close();
});

test("incomplete, tool-call, refused and invalid JSON streams fail closed", async () => {
  const cases = [
    [event({ content: JSON.stringify(reply) }), event({}, "length"), "data: [DONE]\n\n"],
    [event({ content: JSON.stringify(reply) }), event({}, "stop")],
    [event({ content: JSON.stringify(reply) }), "data: [DONE]\n\n"],
    [event({ tool_calls: [{ type: "function" }] }), event({}, "stop"), "data: [DONE]\n\n"],
    [event({ refusal: "no" }), event({}, "stop"), "data: [DONE]\n\n"],
    successful("unstructured"),
  ];
  for (const parts of cases) {
    const adapter = connectFireworks(key, fast, async () => stream(parts));
    await assert.rejects(adapter.turn(input()), /Fireworks/);
    adapter.close();
  }
});

test("unauthorized tier errors are surfaced without leaking response bodies or falling back", async () => {
  let calls = 0;
  const adapter = connectFireworks(key, fast, async () => {
    calls++;
    return new Response("private provider diagnostics", { status: 403 });
  });
  await assert.rejects(adapter.turn(input()), error => error.message.includes("403") &&
    !error.message.includes("private provider diagnostics") && !error.message.includes(key));
  assert.equal(calls, 1);
  adapter.close();
});

test("aborting or closing a Fireworks call prevents late replies and subsequent requests", async () => {
  const controller = new AbortController();
  let sent = 0;
  const adapter = connectFireworks(key, fast, async (_url, { signal }) => {
    sent++;
    controller.abort();
    assert.ok(signal.aborted);
    return stream(successful(JSON.stringify(reply)));
  });
  await assert.rejects(adapter.turn(input({ signal: controller.signal })), /abort/i);
  adapter.close();
  await assert.rejects(adapter.turn(input()), /abort/i);
  assert.equal(sent, 1);
});
