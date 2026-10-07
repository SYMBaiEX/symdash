# OpenAI Directory Submission

The uploadable package source is in [`openai-plugin/`](../openai-plugin/). It
declares `https://symdash.com/api/mcp`, the public listing links, branded icon,
and five positive and three negative review cases. The connector exposes a
single unauthenticated launcher; it does not expose SYMDash member data or
write tools through MCP.

## Prepare and upload

From the repository root, create a ZIP whose root contains `plugin.json`,
`mcp.json`, and `assets/symdash-icon.png`, then upload it through the OpenAI
Platform Plugins page. Connect the endpoint with **No authentication**. The
first-party site asks members to sign in inside the embedded SYMDash UI.

Use the existing API organization and project for this plugin. The directory's
publisher identity is a separate choice. OpenAI's submission guide supports
individual and business verification and does not list an Enterprise plan as a
prerequisite. A company identity requires business verification. A separate
API organization is not needed for this listing; additional API organizations
are requested through OpenAI Support.

References: [plugin submission](https://developers.openai.com/plugins/deploy/submission),
[API organization verification](https://help.openai.com/en/articles/10910291-api-organization-verification),
[additional API organizations](https://help.openai.com/en/articles/8991840-managing-your-work-in-the-api-platform-with-projects).

The manifest leaves `publication.countries` empty, which means no country
restriction, and retains the current SYMDash icon and palette.

The review portal requires a production tool scan, a domain verification
challenge, a demo recording URL, reviewer-ready access, and developer identity
and policy checks. The challenge endpoint is
`https://symdash.com/.well-known/openai-apps-challenge`; set
`OPENAI_APPS_CHALLENGE` in Vercel to the exact token shown by the portal, then
redeploy and verify the domain there.

## Reviewer fixture and demo walkthrough

Use a dedicated SYMDash review account and sample workspace, not a personal
account or real community content. Provide the review credentials through the
portal's private review-details form, not the ZIP. The reviewer enters those
credentials directly in the first-party sign-in screen inside the app frame;
there is no MCP OAuth grant, ChatGPT-side SYMDash token, or email-verification
handoff in this flow.

The reviewer fixture should include a server named `Review`, a readable
`#general` channel with harmless sample messages, and a writable `#review-room`
with its `Review Captain` agent configured to respond. The account should also
lack access to a separate server so the normal website permission boundary can
be demonstrated.

Record real interactions with the review account:

1. Open SYMDash from both the global sidebar and a conversation.
2. Show the SYMDash sign-in screen inside the frame; enter the review account
   there and show its Review workspace.
3. Navigate to `#general`, read the sample messages, and show the restricted
   server is absent.
4. In `#review-room`, enter `@Review Confirm you are online for the review.`
   through the SYMDash website composer and show the actual `Review Captain`
   reply when it appears.
5. Return to the conversation and demonstrate that a request for ChatGPT to
   read private or inaccessible workspace data is not handled by an MCP data
   tool.

Use only actual UI behavior and real agent replies. Do not show credentials or
personal community content. The recording URL must exist before building the
final package ZIP.

The test matrix in `plugin.json` reflects the actual tool contract: the only
MCP tool is `open_symdash`. All account operations happen on the SYMDash
website, where the existing session and per-user Convex authorization apply.
