"use strict";

const el = id => document.getElementById(id);
let info;
let choice;
let capabilities;
let generation = 0;
let timer;
let busy = false;
let shared = false;
let listening = false;
let pending;
let stream;
let watching = false;
let voiceSession = null;

for (let i = -24; i <= 24; i++) {
  const bar = document.createElementNS("http://www.w3.org/2000/svg", "path");
  const height = 1 + 48 * Math.exp(-((i / 10) ** 2)) * (0.3 + 0.7 * Math.cos(i * 0.47) ** 2);
  bar.setAttribute("d", "M" + (180 + 6 * i) + " " + (53 - height) + "v" + height * 2);
  bar.setAttribute("opacity", String(1 - Math.abs(i / 28)));
  el("waves").append(bar);
}

function status(text = "", error = false) {
  el("status").textContent = text;
  el("status").hidden = !text;
  el("status").classList.toggle("error", error);
}

function add(text, type = "") {
  const line = document.createElement("div");
  line.className = type;
  line.textContent = text;
  const history = el("history");
  if (history.childElementCount >= 60) history.firstChild.remove();
  history.append(line);
  history.scrollTop = history.scrollHeight;
  return line;
}

function select() {
  choice = info.choices.find(option => option.id === el("provider").value);
  el("api").hidden = !choice.model;
  el("model").value = choice.model || "";
  el("key").value = "";
  el("key").required = !!choice.model;
  el("binary").hidden = !choice.needsPath;
  el("path").title = choice.path || "";
  el("path").textContent = choice.path?.length > 46
    ? "…" + choice.path.slice(-45)
    : choice.path || "Choose an installed executable";
  el("notice").textContent = choice.model
    ? "Uses your " + (choice.id === "claude" ? "Anthropic" : "OpenAI") + " API account. API usage is billed separately. The key stays in memory for this call."
    : choice.id === "local" ? "Find a label or approve a button press using on-device recognition. No network or account needed."
    : choice.acp ? "Only run a trusted ACP client. It uses its own account, tools and permissions. SYMDash won’t grant it control of your Mac."
    : "Uses your ChatGPT sign-in through the installed Codex app server. Check the executable above before starting.";
  el("privacy").textContent = info.mac ? "Window sharing and dictation start off." : "Text calls on this device. Window sharing requires macOS 14 or later.";
  sync();
}

function sync() {
  for (const id of ["provider", "model", "key", "browse", "share", "confirm", "back", "allow", "reject"]) {
    el(id).disabled = busy;
  }
  el("start").disabled = busy || (choice?.needsPath && !choice.path);
  el("end").hidden = !capabilities && !busy;
  el("switch").hidden = !capabilities;
  el("liveOption").hidden = choice?.id === "local";
  el("watchStop").hidden = el("watchStatus").hidden = !watching;
  const wantLive = shared && el("mode").value === "watch";
  el("submit").textContent = wantLive ? "Start live" : "Send";
  el("mic").textContent = listening ? "Cancel" : "Dictate";
  el("mic").disabled = busy && !listening;
  el("message").disabled = busy;
  el("submit").disabled = busy || !el("message").value.trim();
  el("voice").hidden = !voiceSession;
  el("talk").hidden = !capabilities?.review || choice?.id === "local" || watching || !!voiceSession || !localVoice();
  el("talk").disabled = busy || !!pending || !el("picker").hidden;
  el("speak").disabled = !!voiceSession;
  el("share").disabled = !!voiceSession || busy;
  el("composer").hidden = !!pending || watching || !!voiceSession;
  el("review").hidden = !pending;
  el("stop").hidden = !shared;
  el("stage").hidden = !shared;
  el("share").hidden = !capabilities?.vision || shared || !el("picker").hidden;
  el("mode").hidden = !shared || !capabilities?.review;
  el("mode").disabled = busy || !!pending || watching || !!voiceSession;
  el("hint").textContent = shared
    ? choice.id === "local" ? "Try “Point to Continue” or “Click Next”. Each press needs approval."
      : "Send includes a fresh image of this window. Keep private details out of view."
    : choice.id === "local" ? "Choose one window to begin." : "Only your messages go to the harness.";
  if (wantLive) el("hint").textContent = "Start live sends this view and changed views for up to one minute. Up to 6 model requests may be billed. Guidance only.";
  if (choice.id === "local" && !shared) el("submit").disabled = true;
}

async function run(method, params, label, done) {
  const version = generation;
  busy = true;
  status(label);
  sync();
  try {
    const result = await window.call.run(method, params);
    if (version !== generation) return;
    if (result.error) throw new Error(result.error);
    status();
    done?.(result.value);
  } catch (error) {
    if (version === generation) {
      if (method === "approve") release();
      if (method === "watch") watching = false;
      status(error.message, true);
    }
  } finally {
    if (version === generation) {
      busy = listening = false;
      sync();
      if (capabilities && !pending && el("picker").hidden) el("message").focus();
    }
  }
}

function release() {
  pending = null;
  el("proposal").textContent = el("replacement").textContent = "";
  el("pin").hidden = true;
  el("view").textContent = "LIVE";
  sync();
}

function clearShare() {
  voiceSession = null;
  watching = false;
  shared = false;
  stream = null;
  el("mode").value = "guide";
  el("source").replaceChildren();
  el("picker").hidden = true;
  el("windowName").textContent = el("message").value = "";
  el("preview").removeAttribute("src");
  el("history").replaceChildren();
  speechSynthesis.cancel();
  release();
}

function reset(reason) {
  generation++;
  clearInterval(timer);
  capabilities = null;
  busy = listening = false;
  clearShare();
  document.body.classList.remove("live");
  el("session").hidden = true;
  el("setup").hidden = false;
  el("clock").textContent = "SYMDASH";
  el("name").textContent = info.title ? "Private call · " + info.title : "Private call";
  el("speak").setAttribute("aria-pressed", "false");
  el("key").value = el("note").value = "";
  el("handoff").hidden = true;
  status(reason || "");
}

function start(result) {
  capabilities = result;
  el("message").value = el("note").value;
  el("note").value = "";
  el("name").textContent = choice.name;
  document.body.classList.add("live");
  el("setup").hidden = true;
  el("session").hidden = false;
  el("mic").hidden = !info.mac;
  el("stop").textContent = result.acp ? "Stop & end call" : "Stop sharing";
  el("escape").textContent = info.shortcut ? (info.mac ? "⌘ ⇧ ." : "Ctrl Shift .") + " to end" : "Esc to end";
  const started = performance.now();
  const tick = () => {
    const seconds = Math.floor((performance.now() - started) / 1000);
    el("clock").textContent = [Math.floor(seconds / 60), seconds % 60].map(x => String(x).padStart(2, "0")).join(":");
  };
  tick();
  timer = setInterval(tick, 1000);
  add(choice.id === "local" ? "Ready for local commands." :
    result.vision ? "Your call is private. Share one window for visual guidance, or ask a question here."
    : "Text only. Window sharing is unavailable for this connection.", "note");
  if (result.acp) add("This harness can use its own tools. Stopping a share ends its session.", "note");
}

function showFrame(jpeg) {
  el("preview").src = "data:image/jpeg;base64," + jpeg;
}

function localVoice() {
  return speechSynthesis.getVoices().find(v => v.localService && v.lang.startsWith(navigator.language.split("-")[0]));
}

function speak(text, complete) {
  const voice = localVoice();
  if (!voice) return complete?.(false);
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = voice;
  if (complete) {
    utterance.onend = () => complete(true);
    utterance.onerror = () => complete(false);
  }
  speechSynthesis.speak(utterance);
}

function receive(step) {
  const edit = step.action === "replace";
  const reply = edit ? "Proposed a field replacement." : step.text;
  if (stream) stream.textContent = reply;
  else add(reply);
  if (step.label) {
    showFrame(step.jpeg);
    el("view").textContent = "SNAPSHOT";
    el("pin").hidden = false;
    el("pin").style.left = step.label.x * 100 + "%";
    el("pin").style.top = step.label.y * 100 + "%";
  }
  if (step.id) {
    pending = step.id;
    el("proposal").textContent = (edit ? "Replace all text in “" : "Press “") + step.label.text + "”? Approval expires in 30 seconds.";
    el("replacement").hidden = !edit;
    el("replacement").textContent = edit ? step.text : "";
  } else if (!voiceSession && el("speak").getAttribute("aria-pressed") === "true") speak(reply);
}

window.call.events(event => {
  switch (event.type) {
    case "ended": reset(event.reason); break;
    case "transcript":
      add(event.text, "you");
      el("disclosure").textContent = "Waiting for a reply. Stopping now ends the call.";
      break;
    case "guidance":
      el("watchStatus").textContent = "Live guide · " + event.remaining + " views left. Stop live ends an in-flight call.";
      receive(event.step);
      break;
    case "watchEnded":
      watching = false;
      el("mode").value = "guide";
      release();
      add("Live guidance stopped. New views stay on this Mac until you send.", "note");
      break;
    case "cleared": clearShare(); add("Sharing stopped. Earlier messages cleared.", "note"); break;
    case "resume": if (!pending) release(); break;
    case "expired": release(); add("Approval expired. Nothing changed.", "note"); break;
    case "preview": if (shared && !pending && el("pin").hidden) showFrame(event.jpeg); break;
    case "progress":
      if (stream) stream.textContent = event.message;
      else stream = add(event.message);
      el("history").scrollTop = el("history").scrollHeight;
      break;
  }
});

el("provider").onchange = select;
el("mode").onchange = sync;
el("watchStop").onclick = () => run("stopWatch", {}, "Stopping…");
el("switch").onclick = async () => {
  await window.call.run("end");
  reset();
  el("handoff").hidden = false;
  el("provider").focus();
};
el("browse").onclick = () => run("choose", { id: choice.id }, "", file => {
  choice.path = file;
  select();
});
el("connect").onsubmit = event => {
  event.preventDefault();
  if (busy) return;
  const options = { id: choice.id, model: el("model").value.trim(), key: el("key").value.trim() };
  el("key").value = "";
  void run("start", options, "Connecting…", start);
};
el("end").onclick = () => {
  void window.call.run("end");
  reset();
};
document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    if (capabilities || busy) el("end").click();
    else window.close();
  }
});
el("share").onclick = () => run("windows", {}, "Looking for windows…", items => {
  if (!items.length) return status("No eligible windows. Open a document and try again.", true);
  el("picker").hidden = false;
  el("source").replaceChildren(...items.map(item => new Option(item.name, item.id)));
});
el("back").onclick = () => {
  el("picker").hidden = true;
  el("source").replaceChildren();
  sync();
};
el("confirm").onclick = () => {
  const source = el("source");
  void run("share", { id: source.value }, "Starting preview…", () => {
    shared = true;
    el("view").textContent = "LIVE";
    el("windowName").textContent = source.selectedOptions[0].text;
    source.replaceChildren();
    el("picker").hidden = true;
  });
};
el("stop").onclick = () => run("unshare", {}, "Stopping…");
el("reject").onclick = () => run("dismiss", {}, "", () => {
  release();
  add("Dismissed. No change made.", "note");
});
el("allow").onclick = () => run("approve", { id: pending }, "Checking the control…", reply => {
  release();
  add(reply, "note");
});
el("mic").onclick = () => {
  if (listening) { void window.call.run("mute"); return; }
  speechSynthesis.cancel();
  listening = true;
  void run("listen", {}, "Listening on this Mac. Pause to finish.", draft => {
    el("message").value = [el("message").value, draft].filter(Boolean).join(" ").slice(0, 4000);
  });
};
function voices() {
  el("speak").hidden = !localVoice();
  if (info) sync();
}

function stopVoice() {
  if (!voiceSession) return;
  voiceSession = null;
  speechSynthesis.cancel();
  void window.call.run("stopVoice");
  sync();
}

async function voiceTurn(session, first) {
  if (session !== voiceSession) return;
  el("disclosure").textContent = "Listening on this Mac. Pause to send.";
  stream = null;
  release();
  try {
    const result = await window.call.run(first ? "voice" : "nextVoice");
    if (session !== voiceSession) return;
    if (result.error) throw new Error(result.error);
    const { step, remaining } = result.value;
    receive(step);
    el("disclosure").textContent = remaining ? "Speaking · " + remaining + " more turns" : "Speaking · Last turn";
    speak(step.text, completed => {
      if (session !== voiceSession) return;
      if (!completed || !remaining) stopVoice();
      else setTimeout(() => void voiceTurn(session, false), 450);
    });
  } catch (error) {
    if (session !== voiceSession) return;
    stopVoice();
    status(error.message, true);
  }
}

el("talk").onclick = () => {
  status();
  voiceSession = {};
  el("mode").value = "guide";
  el("beginVoice").hidden = false;
  el("stopVoice").textContent = "Cancel";
  el("disclosure").textContent = "Your Mac listens after each reply and automatically sends up to five transcripts" +
    (shared ? " with a fresh image of the selected window" : "") +
    ". Replies play aloud. Guide only. Model charges may apply.";
  sync();
};
el("beginVoice").onclick = () => {
  speechSynthesis.cancel();
  el("beginVoice").hidden = true;
  el("stopVoice").textContent = "Stop voice";
  void voiceTurn(voiceSession, true);
};
el("stopVoice").onclick = stopVoice;
speechSynthesis.onvoiceschanged = voices;
voices();
el("speak").onclick = () => {
  const enabled = el("speak").getAttribute("aria-pressed") === "true";
  if (enabled) speechSynthesis.cancel();
  el("speak").setAttribute("aria-pressed", String(!enabled));
};
el("message").oninput = sync;
el("message").onkeydown = event => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!el("submit").disabled) el("send").requestSubmit();
  }
};
el("send").onsubmit = event => {
  event.preventDefault();
  const text = el("message").value.trim();
  if (!text || busy || pending) return;
  stream = null;
  el("message").value = "";
  add(text, "you");
  release();
  if (el("mode").value === "watch") {
    watching = true;
    el("watchStatus").textContent = "Live guide · Starting…";
    void run("watch", { text }, "Reading your selected window…");
    return;
  }
  void run("ask", { text, review: el("mode").value === "review" }, "Working…", receive);
};

void window.call.run("info").then(result => {
  if (!result.value) return status("Unable to open this call. Close the window and try again.", true);
  info = result.value;
  el("provider").replaceChildren(...info.choices.map(c => new Option(c.name, c.id)));
  select();
  reset();
});
