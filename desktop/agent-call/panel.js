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

let expanded = false;
let shareFromBar = false;
let statusText = "";
let statusError = false;
let activity = "";
let setupLoaded = false;
let setupLoading = false;
const textOnly = "__text_only__";

function resetSetupWindows() {
  setupLoaded = setupLoading = false;
  el("setupWindow").replaceChildren(new Option("Choose a window…", ""), new Option("Chat only", textOnly));
  el("setupShareStatus").textContent = "";
}

async function loadSetupWindows(refresh = false) {
  if (!info?.mac || !choice?.vision || capabilities || setupLoading || (setupLoaded && !refresh)) return;
  const version = generation;
  setupLoading = true;
  el("setupShareStatus").textContent = "Finding open windows…";
  sync();
  try {
    const result = await window.call.run("setupWindows");
    if (version !== generation) return;
    if (result.error) throw new Error(result.error);
    resetSetupWindows();
    for (const item of result.value) el("setupWindow").add(new Option(item.name, item.id));
    if (!result.value.length) el("setupWindow").value = textOnly;
    el("setupShareStatus").textContent = result.value.length
      ? "The selected window starts sharing when you connect."
      : "No eligible windows. Open an app and refresh.";
  } catch (error) {
    if (version !== generation) return;
    resetSetupWindows();
    el("setupWindow").value = textOnly;
    el("setupShareStatus").textContent = error.message;
  } finally {
    if (version === generation) {
      setupLoaded = true;
      setupLoading = false;
      sync();
    }
  }
}


function requestLayout() {
  const shortSetup = Boolean(expanded && !capabilities && info?.saved &&
    !el("connectionSettings").open);
  void window.call.run("layout", { expanded, shortSetup });
}

function setExpanded(value) {
  expanded = value;
  document.body.classList.toggle("compact", !expanded);
  el("expand").setAttribute("aria-expanded", String(expanded));
  el("expand").title = expanded ? "Close conversation" : "Open conversation";
  el("expand").setAttribute("aria-label", el("expand").title);
  requestLayout();
  if (expanded && !capabilities && !busy) void loadSetupWindows();
  if (expanded) requestAnimationFrame(() => {
    const history = el("history");
    history.scrollTop = history.scrollHeight;
  });
}

function syncBar() {
  const voice = Boolean(voiceSession);
  const canTalk = Boolean(capabilities?.review && choice?.id !== "local" && localVoice());
  const canShare = Boolean(capabilities?.vision);
  el("barName").textContent = capabilities ? choice.name : "SYMDash";
  const state = statusText || (voice ? el("voiceState").textContent :
    watching ? "Live guidance" : pending ? "Review needed" : capabilities ? "Ready" : "Ready to connect");
  const detail = state + (shared ? " · Window shared" : "");
  el("barState").textContent = detail;
  el("barState").title = shared ? detail + ": " + el("windowName").textContent : detail;
  el("barState").classList.toggle("error", statusError);
  el("barActivity").hidden = !voice || !activity;
  el("barActivity").textContent = activity;
  el("barActivity").title = activity;
  el("barConnect").hidden = Boolean(capabilities) || busy;
  el("barShare").hidden = !canShare;
  el("barShare").disabled = !shared && (busy || (voice && voiceSession.phase !== "listening"));
  el("barShare").setAttribute("aria-pressed", String(shared));
  el("barShare").title = shared ? "Stop sharing " + el("windowName").textContent : "Share window";
  el("barShare").setAttribute("aria-label", el("barShare").title);
  el("barTalk").hidden = !canTalk;
  el("barTalk").disabled = !voice && (busy || Boolean(pending) || watching || !el("picker").hidden);
  el("barTalk").setAttribute("aria-pressed", String(Boolean(voice)));
  el("barTalkLabel").textContent = voice ? "Mute" : "Talk";
  el("barTalk").title = voice ? "Stop voice and mute microphone" : shared ? "Start voice; say take over for limited navigation" : "Start voice conversation";
  el("barTalk").setAttribute("aria-label", el("barTalk").title);
  el("barInterrupt").hidden = !voice || el("reclaim").hidden;
  el("barInterrupt").textContent = el("reclaim").textContent === "Take back" ? "Take back" : "Stop";
  el("quickSend").hidden = !capabilities || !!voiceSession || watching || !!pending || (choice?.id === "local" && !shared);
  el("quickMessage").disabled = el("quickSubmit").disabled = busy;
}

function status(text = "", error = false) {
  statusText = text;
  statusError = error;
  el("status").textContent = text;
  el("status").hidden = !text;
  el("status").classList.toggle("error", error);
  syncBar();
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
  const saved = info.saved?.id === choice.id ? info.saved : null;
  el("setupTitle").textContent = saved ? "Start a call" : "Set up SYMDash";
  el("connectionSummary").textContent = saved ? choice.name + " · saved connection" : "Connection settings";
  el("api").hidden = !choice.model;
  el("model").value = saved?.model || choice.model || "";
  el("model").hidden = Boolean(choice.models);
  el("modelChoice").hidden = !choice.models;
  el("modelChoice").replaceChildren(...(choice.models || []).map(model => new Option(model.name, model.id)));
  if (choice.models) el("modelChoice").value = choice.models.some(model => model.id === saved?.model) ? saved.model : choice.model;
  el("modelLabel").htmlFor = choice.models ? "modelChoice" : "model";
  el("key").value = "";
  el("key").required = !!choice.model && !saved;
  el("key").placeholder = saved ? "Saved key on this Mac" : "Used for this call only";
  el("rememberRow").hidden = !info.mac || !choice.model;
  el("remember").checked = !!saved;
  el("forgetProfile").hidden = !saved;
  el("binary").hidden = !choice.needsPath;
  el("path").title = choice.path || "";
  el("path").textContent = choice.path?.length > 46
    ? "…" + choice.path.slice(-45)
    : choice.path || "Choose an installed executable";
  const storageNote = info.mac ? " Remembering the connection uses Keychain encryption." : " The key stays in memory for this call.";
  el("notice").textContent = choice.id === "fireworks"
    ? "Ultra-fast has separate pricing and availability." + storageNote
    : choice.model
    ? "Uses your " + (choice.id === "claude" ? "Anthropic" : "OpenAI") + " API account. API usage is billed separately." + storageNote
    : choice.id === "local" ? "Find a label or approve a button press using on-device recognition. No network or account needed."
    : choice.acp ? "Only run a trusted ACP client. It uses its own account, tools and permissions. SYMDash won’t grant it control of your Mac."
    : "Uses your ChatGPT sign-in through the installed Codex app server. Check the executable above before starting.";
  el("privacy").textContent = info.mac ? "Speech is transcribed locally. Requests include a fresh view of the shared window." : "Text calls on this device. Window sharing requires macOS 14 or later.";
  sync();
  if (expanded) void loadSetupWindows();
}

function sync() {
  for (const id of ["provider", "model", "modelChoice", "key", "browse", "share", "confirm", "back", "allow", "reject"]) {
    el(id).disabled = busy;
  }
  const setupShare = Boolean(info?.mac && choice?.vision);
  const setupTalk = Boolean(setupShare && choice.id !== "local" && localVoice());
  el("setupShare").hidden = !setupShare;
  el("setupTalk").hidden = !setupTalk;
  el("setupWindow").disabled = busy || setupLoading;
  el("refreshWindows").disabled = busy || setupLoading;
  const selected = setupShare && el("setupWindow").value;
  const shareOnStart = selected && selected !== textOnly;
  const talkOnStart = setupTalk && el("autoVoice").checked;
  el("setupNavigation").hidden = !talkOnStart || !shareOnStart;
  el("start").textContent = talkOnStart ? (shareOnStart ? "Connect, share & talk" : "Connect & talk") :
    shareOnStart ? "Connect & share" : "Start call";
  el("remember").disabled = busy;
  el("forgetProfile").disabled = busy;
  el("start").disabled = busy || (choice?.needsPath && !choice.path) || (setupShare && (setupLoading || !selected));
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
  el("speak").hidden = !!voiceSession || !localVoice();
  const talking = !!voiceSession;
  el("shareNavigation").hidden = !talking || el("picker").hidden;
  el("share").disabled = busy || (talking && voiceSession.phase !== "listening");
  el("composer").hidden = !!pending || watching || !!voiceSession;
  el("review").hidden = !pending;
  el("stop").hidden = !shared;
  el("stage").hidden = !shared;
  el("share").hidden = !capabilities?.vision || shared || !el("picker").hidden;
  el("mode").hidden = talking || !shared || !capabilities?.review;
  el("mode").disabled = busy || !!pending || watching || !!voiceSession;
  el("hint").textContent = shared
    ? choice.id === "local" ? "Try “Point to Continue” or “Click Next”. Each press needs approval."
      : "Send includes a fresh image of this window. Keep private details out of view."
    : choice.id === "local" ? "Choose one window to begin." : "Only your messages go to the harness.";
  if (wantLive) el("hint").textContent = "Start live sends this view and changed views for up to one minute. Up to 6 model requests may be billed. Guidance only.";
  if (choice.id === "local" && !shared) el("submit").disabled = true;
  syncBar();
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
      if (expanded && capabilities && !voiceSession && !pending && el("picker").hidden) el("message").focus();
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

function clearShare(keepVoice = false) {
  activity = "";
  if (!keepVoice) voiceSession = null;
  else if (voiceSession) voiceSession.playback = null;
  watching = false;
  shared = false;
  stream = null;
  el("mode").value = "guide";
  el("source").replaceChildren();
  el("picker").hidden = true;
  el("windowName").textContent = el("message").value = el("quickMessage").value = "";
  el("preview").removeAttribute("src");
  el("history").replaceChildren();
  speechSynthesis.cancel();
  release();
}

function reset(reason) {
  generation++;
  clearInterval(timer);
  shareFromBar = false;
  resetSetupWindows();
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
  if (info && choice) {
    select();
    el("connectionSettings").open = !info.saved || info.saved.id !== choice.id;
  }
  el("handoff").hidden = true;
  status(reason || "");
  if (expanded) void loadSetupWindows();
}

function start(result, windowName) {
  capabilities = result;
  shared = result.shared;
  if (result.saved !== undefined) info.saved = result.saved;
  if (result.profileError) {
    status(result.profileError, true);
    add(result.profileError, "note");
  }
  if (shared) {
    el("windowName").textContent = windowName;
    el("view").textContent = "STARTING";
  }
  el("message").value = el("note").value;
  if (!el("note").value) setExpanded(false);
  el("note").value = "";
  el("name").textContent = "Conversation";
  document.body.classList.add("live");
  el("setup").hidden = true;
  el("session").hidden = false;
  el("mic").hidden = !info.mac;
  el("stop").textContent = result.acp ? "Stop & end call" : "Stop sharing";
  el("escape").textContent = info.shortcut ? (info.mac ? "⌘ ⇧ ." : "Ctrl Shift .") + " to end" : "Esc to end";
  const started = performance.now();
  const tick = () => {
    updateGrantStatus();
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
    setExpanded(true);
    el("proposal").textContent = (edit ? "Replace all text in “" : "Press “") + step.label.text + "”? Approval expires in 30 seconds.";
    el("replacement").hidden = !edit;
    el("replacement").textContent = edit ? step.text : "";
  } else if (!voiceSession && el("speak").getAttribute("aria-pressed") === "true") speak(reply);
}

window.call.events(event => {
  switch (event.type) {
    case "ended": reset(event.reason); break;
    case "voiceState": renderVoice(event); break;
    case "voiceAction": activity = event.text; add(event.text, "note"); syncBar(); break;
    case "voiceClosed": finishVoice(event.reason); break;
    case "voiceText": voiceText(event, false); break;
    case "voiceResult": voiceText(event, true); break;
    case "transcript":
      activity = event.text;
      syncBar();
      stream = null;
      add(event.text, "you");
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
    case "cleared": clearShare(true); add("Sharing stopped. Earlier messages cleared.", "note"); break;
    case "resume": if (!pending) release(); break;
    case "expired": release(); add("Approval expired. Nothing changed.", "note"); break;
    case "preview":
      if (shared && !pending && el("pin").hidden) {
        el("view").textContent = "LIVE";
        showFrame(event.jpeg);
      }
      break;
    case "progress":
      if (stream) stream.textContent = event.message;
      else stream = add(event.message);
      el("history").scrollTop = el("history").scrollHeight;
      break;
  }
});

el("connectionSettings").ontoggle = () => { if (expanded && !capabilities) requestLayout(); };
el("provider").onchange = select;
el("forgetProfile").onclick = async () => {
  const result = await window.call.run("forgetProfile");
  if (result.error) return status(result.error, true);
  info.saved = null;
  el("connectionSettings").open = true;
  select();
};
el("setupWindow").onchange = sync;
el("autoVoice").onchange = sync;
el("refreshWindows").onclick = () => loadSetupWindows(true);
el("mode").onchange = sync;
el("watchStop").onclick = () => run("stopWatch", {}, "Stopping…");
el("switch").onclick = async () => {
  await window.call.run("end");
  reset();
  setExpanded(true);
  el("handoff").hidden = false;
  el("connectionSettings").open = true;
  el("provider").focus();
};
el("browse").onclick = () => run("choose", { id: choice.id }, "", file => {
  choice.path = file;
  select();
});
el("connect").onsubmit = event => {
  event.preventDefault();
  if (busy || el("start").disabled) return;
  const options = { id: choice.id, model: choice.models ? el("modelChoice").value : el("model").value.trim(), key: el("key").value.trim() };
  options.reuseKey = info.saved?.id === choice.id && !options.key;
  options.remember = el("remember").checked;
  const selected = el("setupWindow").value;
  const shareOnStart = !el("setupShare").hidden && selected && selected !== textOnly;
  const windowName = shareOnStart ? el("setupWindow").selectedOptions[0].text : "";
  if (shareOnStart) options.windowId = selected;
  const talkOnStart = !el("setupTalk").hidden && el("autoVoice").checked;
  el("key").value = "";
  void run("start", options, shareOnStart ? "Connecting and sharing…" : "Connecting…", result => start(result, windowName))
    .then(() => {
      if (capabilities && talkOnStart && !voiceSession) el("talk").click();
      if (!capabilities) el("connectionSettings").open = true;
    });
};
el("end").onclick = () => {
  void window.call.run("end");
  reset();
};
document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    if (voiceSession?.phase === "starting") el("stopVoice").click();
    else if (voiceSession) takeBack();
    else if (pending) el("reject").click();
    else if (busy || watching) el("end").click();
    else if (expanded) setExpanded(false);
    else if (capabilities) el("end").click();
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
  shareFromBar = false;
  sync();
};
el("confirm").onclick = () => {
  const source = el("source");
  void run("share", { id: source.value, voiceNavigation: Boolean(voiceSession) }, "Starting preview…", () => {
    shared = true;
    el("view").textContent = "STARTING";
    el("windowName").textContent = source.selectedOptions[0].text;
    source.replaceChildren();
    el("picker").hidden = true;
    if (shareFromBar) setExpanded(false);
    shareFromBar = false;
    if (voiceSession) el("disclosure").textContent = "Say “take over” for limited navigation. Say “stop” to interrupt.";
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
  if (info.saved && info.choices.some(item => item.id === info.saved.id && item.model)) el("provider").value = info.saved.id;
  select();
  reset();
});
function finishVoice(reason) {
  activity = "";
  voiceSession = null;
  speechSynthesis.cancel();
  stream = null;
  release();
  if (reason) status(reason, true);
  else syncBar();
}

function takeBack() {
  if (voiceSession) {
    voiceSession.playback = null;
    voiceSession.phase = "interrupting";
    el("voiceState").textContent = "Stopping…";
    sync();
  }
  speechSynthesis.cancel();
  void window.call.run("takeBack").then(result => {
    if (result.error && voiceSession?.phase === "interrupting") finishVoice(result.error);
  });
}

function updateGrantStatus() {
  if (!voiceSession?.deadline) return;
  const left = Math.max(0, Math.ceil((voiceSession.deadline - performance.now()) / 1000));
  el("grantStatus").textContent = voiceSession.remaining + " clicks · " + left + "s";
}

function renderVoice(event) {
  if (!voiceSession) return;
  const { phase, armed, controlling, remaining, note } = event;
  if (note) activity = note;
  voiceSession.phase = phase;
  el("voiceState").textContent = {
    listening: "Listening", thinking: "Working…", speaking: "Speaking", acting: "Navigating",
  }[phase];
  el("reclaim").hidden = !controlling && phase === "listening";
  el("reclaim").textContent = controlling ? "Take back" : "Interrupt";
  voiceSession.deadline = controlling ? performance.now() + event.timeLeft : 0;
  voiceSession.remaining = remaining;
  if (controlling) updateGrantStatus();
  else el("grantStatus").textContent = "You control";
  el("disclosure").textContent = note || (controlling
    ? "Say “stop” or press Esc to take back control."
    : armed ? "Say “take over” to start. Say “stop” or press Esc to interrupt."
    : shared ? "Requests include a window image. Say “stop” to interrupt."
    : "Pause to send your question. Say “stop” to interrupt.");
  if (phase === "listening") {
    voiceSession.playback = null;
    speechSynthesis.cancel();
    el("pin").hidden = true;
    el("view").textContent = "LIVE";
    stream = null;
  }
  sync();
}

// Queue complete sentences as Codex streams them. Ignore callbacks from
// interrupted turns, including delayed onend events after cancel().
function voiceText(event, final) {
  const session = voiceSession;
  if (!session || !["thinking", "speaking"].includes(session.phase)) return;
  const playback = session.playback ??= { id: event.id, spoken: "", pending: 0, final: false };
  if (playback.id !== event.id) return;
  activity = event.text;
  syncBar();
  if (stream) stream.textContent = event.text;
  else stream = add(event.text);
  el("history").scrollTop = el("history").scrollHeight;
  if (final && event.label) {
    showFrame(event.jpeg);
    el("view").textContent = "SNAPSHOT";
    el("pin").hidden = false;
    el("pin").style.left = event.label.x * 100 + "%";
    el("pin").style.top = event.label.y * 100 + "%";
  }
  playback.final = final;
  const next = () => {
    if (voiceSession !== session || session.playback !== playback) return;
    if (playback.final && playback.pending === 0) {
      session.playback = null;
      void window.call.run("playbackDone", { id: event.id });
    }
  };
  const rest = event.text.startsWith(playback.spoken) ? event.text.slice(playback.spoken.length) : "";
  const phrase = final ? rest : rest.match(/^[\s\S]*?[.!?](?=\s)/u)?.[0];
  const voice = localVoice();
  if (phrase?.trim() && voice) {
    playback.spoken += phrase;
    playback.pending++;
    const utterance = new SpeechSynthesisUtterance(phrase.trim());
    utterance.voice = voice;
    utterance.onend = utterance.onerror = () => {
      utterance.onend = utterance.onerror = null;
      playback.pending--;
      next();
    };
    try {
      speechSynthesis.speak(utterance);
    } catch {
      utterance.onerror?.();
    }
  }
  next();
}

el("talk").onclick = async () => {
  if (voiceSession) return;
  status();
  speechSynthesis.cancel();
  activity = "";
  const session = voiceSession = { phase: "starting" };
  el("mode").value = "guide";
  el("reclaim").hidden = true;
  el("voiceState").textContent = "Starting microphone…";
  el("grantStatus").textContent = "";
  el("disclosure").textContent = "The mic stays on. Speech is transcribed locally and sent with a view of any shared window. Replies play aloud. Model usage applies.";
  sync();
  const result = await window.call.run("voice", { enabled: shared });
  if (voiceSession === session && result.error) finishVoice(result.error);
};
el("stopVoice").onclick = () => {
  if (voiceSession) void window.call.run("stopVoice");
  finishVoice();
};
el("reclaim").onclick = takeBack;

el("barConnect").onclick = () => setExpanded(true);
el("expand").onclick = () => setExpanded(!expanded);
el("barClose").onclick = () => window.close();
el("barShare").onclick = () => {
  if (shared) return el("stop").click();
  shareFromBar = !expanded;
  setExpanded(true);
  el("share").click();
};
el("barTalk").onclick = () => {
  if (voiceSession) el("stopVoice").click();
  else el("talk").click();
};
el("barInterrupt").onclick = takeBack;
el("quickSend").onsubmit = event => {
  event.preventDefault();
  const text = el("quickMessage").value.trim();
  if (!text || busy || voiceSession || pending || !capabilities) return;
  el("message").value = [el("message").value.trim(), text].filter(Boolean).join("\n").slice(0, 4000);
  el("quickMessage").value = "";
  setExpanded(true);
  sync();
  el("send").requestSubmit();
};
document.addEventListener("keydown", event => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "d" && !el("barTalk").hidden) {
    event.preventDefault();
    el("barTalk").click();
  }
});
