"use strict";

// Opt-in only. Filter the picker to the exact random title we just created.
// Never send a screenshot or a prompt to a model.
const { execFileSync, spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { join } = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const assert = require("node:assert/strict");
const { openPipe } = require("../../agent-call/rpc.cjs");
const { CallHost } = require("../../agent-call/host.cjs");
const { localTurn } = require("../../agent-call/adapters.cjs");

async function main() {
  const root = join(__dirname, "../..");
  const sample = join(root, "build/CallSample");
  execFileSync("xcrun", ["swiftc", join(__dirname, "CallSample.swift"), "-o", sample]);
  const title = "SYMDash test " + randomUUID();
  const app = spawn(sample, [title], { stdio: ["ignore", "pipe", "inherit"] });
  let output = "";
  app.stdout.on("data", chunk => { output += chunk; });
  let preview = false;
  let inject, pulse;
  let useMic = false;
  const mic = {
    disconnected() {},
    listen(fn) { inject = (text, kind = "final") => fn("speech", { kind, text }); },
    async request(method) {
      assert.equal(method, "streamSpeech");
      pulse = setInterval(() => inject("", "pulse"), 350);
      return true;
    },
    close() { clearInterval(pulse); },
  };
  const host = new CallHost({
    native: () => useMic ? mic : openPipe(join(root, "build/CallBridge"), [], { native: true }),
    emit(event) { if (event.type === "preview" && event.jpeg) preview = true; },
    connect: () => ({
      turn(input) {
        if (input.text !== "replace") return localTurn(input);
        const field = input.frame.labels.find(label => label.text === "Example");
        assert.ok(field, "Missing sample field");
        return { action: "replace", target: field.id, text: "Checked" };
      },
      close() {},
    }),
  });

  try {
    // Inject the recognizer and planner only. The selected window and
    // accessibility interactions below use the compiled Mac helper.
    await host.start("codex", {});
    let item;
    for (let i = 0; !item && i < 8; i++) {
      await wait(400);
      item = (await host.run("windows")).find(w => w.name.endsWith(" — " + title));
    }
    assert.ok(item, "Could not find the sample window");
    await host.run("share", { id: item.id });
    await wait(1500);
    assert.ok(preview, "Missing live frame");
    const guide = await host.run("ask", { text: "Click Continue" });
    assert.equal(guide.action, "point");
    assert.equal(output, "");
    const change = await host.run("ask", { text: "replace", review: true });
    await host.run("approve", { id: change.id });
    const press = await host.run("ask", { text: "Click Continue", review: true });
    await host.run("approve", { id: press.id });
    await assert.rejects(host.run("approve", { id: press.id }));
    await wait(300);
    assert.equal(output, "Pressed Checked\n");
    useMic = true;
    await host.run("voice", { enabled: true });
    inject("Take over");
    inject("Click Continue then click Continue");
    for (let i = 0; i < 60 && (output.split("\n").length < 4 || host.call.voice.job); i++) await wait(100);
    assert.equal(host.call.voice.phase, "speaking");
    assert.equal(output, "Pressed Checked\n".repeat(3));
    inject("Stop", "partial");
    assert.equal(host.call.voice.active, null);
    assert.ok(host.call.shared);
    console.log("Passed live capture, reviewed field and button, replay rejection, two voice-directed presses and reclaim.");
  } finally {
    host.end();
    app.kill();
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
