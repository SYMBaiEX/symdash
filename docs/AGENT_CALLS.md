# SYMDash private agent calls

Use one private desktop window to call a harness, share one app window, ask for guidance and review individual edits. The standalone preview runs without the hosted website. macOS 14 or newer supports window capture, voice input and reviewed edits. Other desktop builds offer text connections.

## First call on Mac

1. Open **SYMDash Calls Preview**. In a full desktop build, use **Call → New Agent Call** or **⌘⇧J**. A new web build also offers **Private call** from an agent DM. The DM name is a local label. The harness you choose answers the call. No company history, agent instructions, account tokens or room membership transfer into it.
2. Select **Start** in the compact bar. Choose **Local commands** for an offline test. Open a disposable document with a labeled control. Choose that document under **Share an app window** and select **Connect & share**. For a supported voice harness, **Connect, share & talk** starts both sharing and voice automatically. macOS may ask for Screen Recording. Relaunch if prompted.
3. Type `Point to Continue`, substituting a unique visible label. **Guide only** marks a snapshot in the call. To try one press, choose **Review each action** and type `Click Continue`. Inspect the proposed target. **Allow once** expires after 30 seconds. Accessibility permission is needed to change a control. If the Mac cannot verify a match, finish the step yourself.
4. **Switch** closes the previous connection and clears the window, transcript, key and pending action. An optional handoff note becomes an editable draft for the next harness. It only goes out when you send it.
5. Use **End call** to leave. **Esc** returns control while a voice call is active. When shown, **⌘⇧.** closes the window from anywhere. Closing, minimizing, locking the screen or sleeping ends the call. A completed edit or previously submitted request cannot be undone by ending a call.

## Voice navigation

1. Connect with a shared practice window and voice enabled. The compact bar stays visible. Say “take over” when ready to grant navigation for that window.
2. Give a navigation instruction after saying **“Take over”**. The permission covers up to six verified navigation button presses in 60 seconds within that window. Clear, uniquely labeled navigation commands can run locally.
3. Say **“Stop”**, press **Esc**, or choose **Take back** to revoke control and interrupt the current response while keeping the voice call open. If a native action is already running, sharing also ends. **Stop voice** turns off the microphone.
4. The usual reviewed-action mode remains available for other edits. Permission expiry, a disconnected microphone, or a changed window also returns control. Voice recognition can miss a command, so the buttons and global shortcut remain available.

## Remember a connection

On macOS, select **Remember connection on this Mac** when setting up an API
harness. The key is encrypted using the operating system and stored locally
for this app. The call window only receives the saved provider and model
names. Open **Connection settings** to replace the key or forget the saved
connection. A window is selected for each new call.

## Choose a harness

| Choice | Setup | Window use on Mac |
| --- | --- | --- |
| ChatGPT via Codex | Sign into a compatible local [Codex app server](https://developers.openai.com/codex/app-server/) with ChatGPT. Check the displayed executable. | Guidance, live guide, interruptible voice, bounded navigation, reviewed actions |
| Claude | Enter an Anthropic API key and a vision model supporting [structured output](https://platform.claude.com/docs/en/build-with-claude/structured-outputs). API billing applies. | Same controls as Codex |
| OpenAI API | Enter an OpenAI API key and a [Responses](https://developers.openai.com/api/reference/resources/responses/methods/create) model supporting images and JSON Schema. API billing applies. | Same controls as Codex |
| Fireworks Nexus | Enter a Fireworks Nexus API key and select DeepSeek V4.1 Flash 1214 Ultra-fast (default) or Standard. | Streamed voice guidance, sampled vision and existing window controls |
| Local commands | No account. Recognizes `Point to`, `Circle`, `Press` or `Click` followed by an exact label. | Local highlighting and reviewed button presses |
| Antigravity, OpenCode, Devin | Sign into the installed client first. The launch commands are `agy acp --sandbox`, `opencode acp` and `devin acp`. | Optional image with a message if the client advertises support |
| Other ACP agent | Browse to a trusted executable that speaks [Agent Client Protocol v1](https://agentclientprotocol.com/protocol/v1/prompt-turn) over standard input and output on startup. | Same negotiated capabilities as the named ACP clients |

An ACP client can use its own permissions and tools. This app declines requests for client-provided tools and permission grants. It does not sandbox arbitrary installed software. Only select clients you trust. A successful handshake does not guarantee that the active model accepts images or that the account has available quota.

### Fireworks Nexus

Choose **Fireworks Nexus** in the native call window and select one of the
two pinned DeepSeek V4.1 Flash 1214 models. Enter your key from
[Nexus settings](https://nexus.fireworks.ai/) to start the call. The key is
held in memory for this call only. SYMDash does not persist it. The model requests go directly to Fireworks' [documented
Chat Completions API](https://docs.fireworks.ai/nexus/manual-setup).

Ultra-fast is the default for latency-sensitive calls and has separate
[preview-tier pricing and availability](https://docs.fireworks.ai/serverless/pricing).
Standard is an explicit alternative if you prefer it or your account does
not have Ultra-fast access. Model entitlement and quota errors are shown
without retrying another paid route. Both routes support images. Ordinary
voice guidance streams plain-text replies and structured replies are
validated only after the provider finishes the entire response.

## What leaves the Mac

- **Connect, share & talk** opens the selected client or configures its API adapter, starts the chosen window share and starts local voice on supported harnesses. Choose **Chat only** to start without a window, or clear the voice option to start without the microphone. Under normal guidance, **Send** includes one fresh JPEG of the entire selected window. The structured adapters also receive numbered recognized labels and up to four recent exchanges. The local adapter sends nothing. Avoid private documents, passwords and payment details.
- **Live guide** requires a goal and **Start live**. It sends the first view and then changed views for up to one minute, with at most six requests total. It compares grayscale thumbnails locally, waits at least 3.5 seconds after each reply and skips intermediate frames. It can miss small changes. This is sampled guidance, independent of OpenAI's [Skydive](https://openai.com/index/meet-skydive/). There is no raw video upload or latency guarantee.
- **Dictate** uses on-device speech recognition and returns a draft. **Read aloud** uses an available local voice. **Talk** keeps the microphone active during inference and playback. A pause of about 500 ms after the recognized text stops changing sends a transcript automatically, including a fresh window image if sharing. The on-device recognizer handles take-back commands locally. Speech Recognition and Microphone permissions and local language support are required. Use the reviewed-action mode for edits outside voice navigation.
- **Stop sharing** clears screen state and private history. Stopping an in-flight operation or stopping a share with a stateful ACP client ends the call. A model provider or external client may keep its own records or continue work already submitted. Check the provider's settings before sharing.
- SYMDash keeps active call keys, recent context, approvals and frames in memory. Remembered API keys are optional and encrypted in the local app profile. The call never publishes them to a chat room, shared media track or Convex. It opens a local, isolated Electron page with an ephemeral browser partition. The hosted renderer can ask to open or close the window. It cannot select a harness, read a frame or approve input.

## How an edit works

[CallHost](../desktop/agent-call/host.cjs) owns the connection, capture and pending step. [Adapters](../desktop/agent-call/adapters.cjs) return one answer, pointer, press or whole-field replacement. A reviewed proposal must identify a visible label from this observation. The renderer sends back only the approval ID. The host consumes it before execution, even if the action fails.

The [Mac helper](../desktop/native/CallBridge.swift) checks the selected process, window, title, bounds, observation token and nearby pixels again. It checks the accessibility role and label before pressing an enabled button, checkbox or radio button, or setting a matching nonsecure text field. It does not inject general mouse or keyboard events. Controls without usable labels, some web content and moving windows may require manual interaction. The checks verify the target. You must decide whether an action is appropriate.

[OpenSkydive](https://github.com/nafisfaysal/OpenSkydive/blob/e64e3af7d1edcf76b59e4327fc7793f3ece6d37a/docs/ARCHITECTURE.md) informed the observation and review flow. [Frames.swift](../desktop/native/Frames.swift) adapts its MIT-licensed image routines. [Third-party notices](../THIRD_PARTY_NOTICES.md) include the attribution.

## Performance measurements

On a development Mac with the installed ChatGPT Codex client and a disposable practice window, the original implementation took 3.5–5.2 seconds per short model request. Local RPC acknowledgement took 1–3 ms and capture plus recognition took approximately 0.10–0.18 seconds. The previous voice loop also waited 1.4 seconds after recognized text changed and restarted the microphone each turn.

The updated path keeps the microphone open, uses shorter speech endpointing, streams conversational text, reuses a short-lived Codex context within a share, and skips unchanged preview frames. Simple navigation commands resolve locally. In small smoke tests:

- A warm visual conversation produced complete answers in approximately 2.2–3.6 seconds after transcription.
- A directly requested, verified button press took approximately 0.30–0.34 seconds after transcription. Two consecutive presses finished in approximately 1.1 seconds.
- The controller revoked control in 1 ms after receiving a simulated stop transcript. This excludes microphone and speech-recognition latency.
- Model-planned navigation still took approximately seven seconds for one action followed by confirmation from a second model turn.

These are individual development measurements using live model inference and synthetic speech transcripts. Physical microphone timing, speech accuracy, and broader workload performance need further measurement. The local Codex process already communicates over a persistent bidirectional JSON-RPC pipe. The major remaining latency is model inference and repeated model turns. A dedicated realtime audio/vision provider using a supported WebSocket or WebRTC session would be a separate integration.

The Fireworks adapter was also checked with a synthetic JPEG and short
plain-text prompts. One Ultra-fast request returned a complete structured
visual answer in 704 ms and one plain-text request reached the first text
in 504 ms (505 ms total). The corresponding Standard requests took 848 ms
and 862 ms (878 ms total). These individual API measurements exclude
transcription, capture, speech playback and native verification. They do
not establish sustained throughput or a latency guarantee.

## Development

Run from the repository root with the desktop dependencies installed. Mac builds require Xcode command-line tools with the macOS 14 SDK or newer.

```bash
pnpm --dir desktop install --frozen-lockfile
pnpm desktop:test
pnpm --dir desktop pack:call:mac
```

The standalone, locally signed preview appears in `release/call-preview`. It uses a separate app identifier with no production deep links or update service. It has no Developer ID notarization and uses a development runtime. Use `pnpm desktop:dist:mac` with the release signing configuration for distribution.

For an opt-in native integration test on an unlocked development Mac, run `pnpm --dir desktop test:call:mac`. It builds a temporary AppKit sample, selects its random title, checks capture, reviewed edits, and voice-directed navigation with synthetic transcripts in that sample. This requires Screen Recording and Accessibility. The test never calls a model.

To add an installed ACP client, register a display name, executable and fixed arguments in the adapter registry. For a different protocol, implement connection, turn and close methods and declare supported inputs. Only structured proposals validated by the host may enter review. Add capability, cancellation and malformed-response tests in [the desktop suite](../desktop/tests/agent-call.test.cjs).

The [hosted runtime](../convex/lib/aiRuntime.ts) still runs company chat and voice tools under the caller's existing permissions. It shares one tool loop across DMs, rooms, summoned voice agents and Jenni. Company workflows, background tasks and human calls continue on their existing services. A local harness has no implicit authority to run those jobs.
