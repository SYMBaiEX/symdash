"use strict";

// Run with desktop's Electron executable on macOS. No account, microphone,
// screen recording or live network request is used.
const { app, BrowserWindow, nativeImage, safeStorage } = require("electron");
const assert = require("node:assert/strict");
const { mkdtempSync, writeFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const rpc = require("../../agent-call/rpc.cjs");
const profile = mkdtempSync(join(tmpdir(), "symdash-compact-ui-"));
app.setPath("userData", profile);
let microphone;
let micStarts = 0;
let micStops = 0;
let requests = 0;
safeStorage.isAsyncEncryptionAvailable = async () => true;
safeStorage.encryptStringAsync = async key => Buffer.from(key.split("").reverse().join(""));
safeStorage.decryptStringAsync = async bytes => ({ result: bytes.toString().split("").reverse().join("") });
const jpeg = () => nativeImage.createFromBitmap(Buffer.alloc(480 * 270 * 4, 255), { width: 480, height: 270 }).toJPEG(80).toString("base64");

rpc.openPipe = () => {
  let listener;
  let speaking = false;
  let pulse;
  let listed = false;
  return {
    listen(fn) { listener = fn; },
    disconnected() {},
    async request(method) {
      if (method === "list") {
        listed = true;
        return [{ id: "practice", name: "Practice window" }];
      }
      if (method === "share") {
        assert.ok(listed);
        return true;
      }
      if (method === "preview") return null;
      if (method === "observe") return { labels: [], token: "practice", jpeg: jpeg() };
      assert.equal(method, "streamSpeech");
      speaking = true;
      micStarts++;
      microphone = text => listener("speech", { kind: "final", text });
      pulse = setInterval(() => listener("speech", { kind: "pulse" }), 200);
      return true;
    },
    close() {
      if (speaking) {
        micStops++;
        microphone = null;
        clearInterval(pulse);
        speaking = false;
      }
    },
  };
};

global.fetch = async (url, options) => {
  assert.equal(url, "https://api.fireworks.ai/inference/v1/chat/completions");
  assert.equal(options.headers.authorization, "Bearer mock-local-test-key");
  requests++;
  const text = "Here is a sample answer.";
  const content = JSON.parse(options.body).response_format
    ? JSON.stringify({ action: "answer", target: 0, text }) : text;
  await wait(requests === 3 ? 800 : 150);
  options.signal.throwIfAborted();
  return new Response("data: " + JSON.stringify({
    choices: [{ index: 0, delta: { content }, finish_reason: "stop" }],
  }) + "\n\ndata: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
};

app.whenReady().then(async () => {
  const { installCalls, openCallWindow } = require("../../agent-call/window.cjs");
  installCalls();
  openCallWindow();
  const window = BrowserWindow.getAllWindows()[0];
  const js = source => window.webContents.executeJavaScript(source, true);
  const until = async expression => {
    for (let i = 0; i < 100; i++) {
      if (await js(expression)) return;
      await wait(50);
    }
    throw new Error("Timed out: " + expression + " — " + await js("JSON.stringify({history:el('history').textContent, state:el('barState').textContent, disclosure:el('disclosure').textContent,setupLoaded,setupLoading,windows:el('setupWindow').options.length,setupStatus:el('setupShareStatus').textContent})"));
  };
  const click = async id => {
    app.focus({ steal: true });
    window.focus();
    for (let i = 0; i < 20 && !window.isFocused(); i++) await wait(50);
    assert.ok(window.isFocused(), "Could not focus the isolated call window");
    await js("el(" + JSON.stringify(id) + ").click()");
  };
  const capture = async name => {
    if (!process.env.SYMDASH_TEST_SCREENSHOTS) return;
    await wait(200);
    const image = await window.webContents.capturePage();
    writeFileSync(join(process.env.SYMDASH_TEST_SCREENSHOTS, name + ".png"), image.toPNG());
  };
  await until("el('provider').options.length > 0");
  assert.equal(window.getBounds().height, 66);
  assert.equal(await js("document.body.classList.contains('compact')"), true);
  await capture("compact-idle");
  await click("barConnect");
  await until("!document.body.classList.contains('compact')");
  assert.ok(window.getBounds().height > 400);
  await js("el('provider').value='fireworks'; select(); el('key').value='mock-local-test-key'; el('remember').checked=true");
  await until("setupLoaded && !setupLoading && el('setupWindow').options.length === 3");
  await js("el('setupWindow').value='practice'; sync()");
  assert.equal(await js("el('start').textContent"), "Connect, share & talk");
  await capture("setup");
  await click("start");
  await until("!el('session').hidden && document.body.classList.contains('compact')");
  assert.equal(window.getBounds().height, 66);
  await until("shared && voiceSession?.phase === 'listening' && info.saved?.id === 'fireworks'");
  assert.equal(micStarts, 1);
  assert.equal(await js("el('disclosure').textContent.includes('take over')"), true);
  await capture("compact-voice");
  await click("barTalk");
  await until("!voiceSession");
  await js("el('quickMessage').value='Hello'; el('quickSend').requestSubmit()");
  await until("el('history').textContent.includes('Here is a sample answer.')");
  assert.equal(requests, 1);
  await click("expand");
  await until("document.body.classList.contains('compact')");
  await click("barShare");
  await until("!shared");
  await click("barShare");
  await until("!el('picker').hidden");
  await click("confirm");
  await until("shared && document.body.classList.contains('compact')");
  // Stub local playback to keep the fixture silent and deterministic.
  await js("speechSynthesis.speak = utterance => setTimeout(() => utterance.onend?.(), 40); void 0");
  await click("barTalk");
  await until("voiceSession?.phase === 'listening'");
  assert.equal(micStarts, 2);
  await capture("compact-voice");
  microphone("What do you see?");
  await until("el('history').textContent.includes('What do you see?')");
  await click("expand");
  await until("el('history').textContent.includes('Here is a sample answer.')");
  await until("voiceSession?.phase === 'listening'");
  assert.equal(requests, 2);
  await capture("conversation");
  await click("expand");
  await until("document.body.classList.contains('compact')");
  assert.equal(micStarts, 2);
  microphone("Another question");
  await until("voiceSession?.phase === 'thinking' && !el('barInterrupt').hidden");
  await click("barInterrupt");
  await until("voiceSession?.phase === 'listening'");
  await wait(850);
  assert.equal(await js("voiceSession?.phase"), "listening");
  assert.equal(micStarts, 2);
  await click("barTalk");
  await until("!voiceSession");
  assert.equal(micStops, 2);
  assert.equal(await js("shared"), true);
  await click("barShare");
  await until("!shared");
  await click("expand");
  await click("end");
  await until("setupLoaded && !capabilities");
  assert.equal(await js("el('connectionSettings').open"), false);
  assert.equal(await js("el('key').required"), false);
  await capture("returning-setup");
  assert.ok(window.getBounds().height <= 400);
  await js("el('setupWindow').value='practice'; el('autoVoice').checked=false; sync()");
  await click("start");
  await until("capabilities && shared");
  await js("el('quickMessage').value='Saved connection'; el('quickSend').requestSubmit()");
  await until("el('history').textContent.includes('Here is a sample answer.')");
  assert.equal(requests, 4);
  console.log("Compact launch, combined connect/share/voice, typed reply, sharing, conversation toggle, interrupt, microphone stop and saved connection reuse passed.");
  window.destroy();
  app.quit();
}).catch(error => {
  console.error(error);
  app.exit(1);
});
app.on("will-quit", () => rmSync(profile, { recursive: true, force: true }));
setTimeout(() => app.exit(2), 30000).unref();
