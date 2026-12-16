# SYMDash private agent calls

Use one private desktop window to call a harness, share one app window, ask for guidance and review individual edits. The standalone preview runs without the hosted website. macOS 14 or newer supports window capture, voice input and reviewed edits. Other desktop builds offer text connections.

## First call on Mac

1. Open **SYMDash Calls Preview**. In a full desktop build, use **Call → New Agent Call** or **⌘⇧J**. A new web build also offers **Private call** from an agent DM. The DM name is a local label. The harness you choose answers the call. No company history, agent instructions, account tokens or room membership transfer into it.
2. Choose **Local commands** for an offline test. Open a disposable document with a labeled control. Select **Start call → Share window**, choose that document and select **Select**. macOS may ask for Screen Recording. Relaunch if prompted.
3. Type `Point to Continue`, substituting a unique visible label. **Guide only** marks a snapshot in the call. To try one press, choose **Review each action** and type `Click Continue`. Inspect the proposed target. **Allow once** expires after 30 seconds. Accessibility permission is needed to change a control. If the Mac cannot verify a match, finish the step yourself.
4. **Switch** closes the previous connection and clears the window, transcript, key and pending action. An optional handoff note becomes an editable draft for the next harness. It only goes out when you send it.
5. Press **Esc** in the call or use **End call**. When shown, **⌘⇧.** closes the window from anywhere. Closing, minimizing, locking the screen or sleeping ends the call. A completed edit or previously submitted request cannot be undone by ending a call.

## Choose a harness

| Choice | Setup | Window use on Mac |
| --- | --- | --- |
| ChatGPT via Codex | Sign into a compatible local [Codex app server](https://developers.openai.com/codex/app-server/) with ChatGPT. Check the displayed executable. | Guidance, live guide, spoken turns, reviewed actions |
| Claude | Enter an Anthropic API key and a vision model supporting [structured output](https://platform.claude.com/docs/en/build-with-claude/structured-outputs). API billing applies. | Same controls as Codex |
| OpenAI API | Enter an OpenAI API key and a [Responses](https://developers.openai.com/api/reference/resources/responses/methods/create) model supporting images and JSON Schema. API billing applies. | Same controls as Codex |
| Local commands | No account. Recognizes `Point to`, `Circle`, `Press` or `Click` followed by an exact label. | Local highlighting and reviewed button presses |
| Antigravity, OpenCode, Devin | Sign into the installed client first. The launch commands are `agy acp --sandbox`, `opencode acp` and `devin acp`. | Optional image with a message if the client advertises support |
| Other ACP agent | Browse to a trusted executable that speaks [Agent Client Protocol v1](https://agentclientprotocol.com/protocol/v1/prompt-turn) over standard input and output on startup. | Same negotiated capabilities as the named ACP clients |

An ACP client can use its own permissions and tools. This app declines requests for client-provided tools and permission grants. It does not sandbox arbitrary installed software. Only select clients you trust. A successful handshake does not guarantee that the active model accepts images or that the account has available quota.

## What leaves the Mac

- **Start call** opens the selected client or configures its API adapter. **Share window** starts a local preview. Under normal guidance, **Send** includes one fresh JPEG of the entire selected window. The structured adapters also receive numbered recognized labels and up to four recent exchanges. The local adapter sends nothing. Avoid private documents, passwords and payment details.
- **Live guide** requires a goal and **Start live**. It sends the first view and then changed views for up to one minute, with at most six requests total. It compares grayscale thumbnails locally, waits at least 3.5 seconds after each reply and skips intermediate frames. It can miss small changes. This is sampled guidance, independent of OpenAI's [Skydive](https://openai.com/index/meet-skydive/). There is no raw video upload or latency guarantee.
- **Dictate** uses on-device speech recognition and returns a draft. **Read aloud** uses an available local voice. **Voice → Start voice** alternates listening and playback for up to five spoken turns. A pause sends the transcript automatically, including a fresh window image if sharing. Speech Recognition and Microphone permissions and local language support are required. Voice and live guidance cannot approve edits.
- **Stop sharing** clears screen state and private history. Stopping an in-flight operation or stopping a share with a stateful ACP client ends the call. A model provider or external client may keep its own records or continue work already submitted. Check the provider's settings before sharing.
- SYMDash keeps call keys, recent context, approvals and frames in memory. The call never publishes them to a chat room, shared media track or Convex. It opens a local, isolated Electron page with an ephemeral browser partition. The hosted renderer can ask to open or close the window. It cannot select a harness, read a frame or approve input.

## How an edit works

[CallHost](../desktop/agent-call/host.cjs) owns the connection, capture and pending step. [Adapters](../desktop/agent-call/adapters.cjs) return one answer, pointer, press or whole-field replacement. A reviewed proposal must identify a visible label from this observation. The renderer sends back only the approval ID. The host consumes it before execution, even if the action fails.

The [Mac helper](../desktop/native/CallBridge.swift) checks the selected process, window, title, bounds, observation token and nearby pixels again. It checks the accessibility role and label before pressing an enabled button, checkbox or radio button, or setting a matching nonsecure text field. It does not inject general mouse or keyboard events. Controls without usable labels, some web content and moving windows may require manual interaction. The checks verify the target. You must decide whether an action is appropriate.

[OpenSkydive](https://github.com/nafisfaysal/OpenSkydive/blob/e64e3af7d1edcf76b59e4327fc7793f3ece6d37a/docs/ARCHITECTURE.md) informed the observation and review flow. [Frames.swift](../desktop/native/Frames.swift) adapts its MIT-licensed image routines. [Third-party notices](../THIRD_PARTY_NOTICES.md) include the attribution.

## Development

Run from the repository root with the desktop dependencies installed. Mac builds require Xcode command-line tools with the macOS 14 SDK or newer.

```bash
pnpm --dir desktop install --frozen-lockfile
pnpm desktop:test
pnpm --dir desktop pack:call:mac
```

The standalone, locally signed preview appears in `release/call-preview`. It uses a separate app identifier with no production deep links or update service. It has no Developer ID notarization and uses a development runtime. Use `pnpm desktop:dist:mac` with the release signing configuration for distribution.

For an opt-in native integration test on an unlocked development Mac, run `pnpm --dir desktop test:call:mac`. It builds a temporary AppKit sample, selects its random title, checks capture, requests an edit and confirms the result in that sample. This requires Screen Recording and Accessibility. The test never calls a model.

To add an installed ACP client, register a display name, executable and fixed arguments in the adapter registry. For a different protocol, implement connection, turn and close methods and declare supported inputs. Only structured proposals validated by the host may enter review. Add capability, cancellation and malformed-response tests in [the desktop suite](../desktop/tests/agent-call.test.cjs).

The [hosted runtime](../convex/lib/aiRuntime.ts) still runs company chat and voice tools under the caller's existing permissions. It shares one tool loop across DMs, rooms, summoned voice agents and Jenni. Company workflows, background tasks and human calls continue on their existing services. A local harness has no implicit authority to run those jobs.
