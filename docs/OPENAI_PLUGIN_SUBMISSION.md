# OpenAI Directory Submission

The uploadable package source is in [`openai-plugin/`](../openai-plugin/). It
declares the production MCP endpoint at `https://symdash.com/api/mcp`, the
public listing links, branded icon, and the required five positive and three
negative review cases.

## Prepare and upload

From the repository root, create a ZIP whose root contains `plugin.json`,
`mcp.json`, and `assets/symdash-icon.png`, then upload it through the OpenAI
Platform Plugins page. Submit the MCP endpoint directly through the portal's
MCP setup, rather than creating a skills-only package.

## Before review

Use the existing API organization and project for this plugin. The directory's
publisher identity is a separate choice. The current portal offers an
individual identity, which is selected for this listing. OpenAI's submission
guide supports individual and business verification and does not list an
Enterprise plan as a prerequisite. A company identity requires business
verification. A separate API organization is not needed for this listing;
additional API organizations are requested through OpenAI Support.

References: [plugin submission](https://developers.openai.com/plugins/deploy/submission),
[API organization verification](https://help.openai.com/en/articles/10910291-api-organization-verification),
[additional API organizations](https://help.openai.com/en/articles/8991840-managing-your-work-in-the-api-platform-with-projects).

The manifest currently leaves `publication.countries` empty, which means no
country restriction. It keeps the existing SYMDash icon and palette.

The review portal also requires a successful production tool scan, a domain
verification challenge, a demo recording URL, reviewer-ready access for the
OAuth flow, and completion of the developer identity and policy checks. The
challenge endpoint is ready at
`https://symdash.com/.well-known/openai-apps-challenge`; set
`OPENAI_APPS_CHALLENGE` in Vercel to the exact token displayed by the portal,
then redeploy and verify the domain there.

Do not place reviewer credentials in the ZIP. Enter them in the portal's
secure review-details form. Use a dedicated account and sample workspace data,
not a personal SYMDash account or real community content.

## Reviewer fixture and demo walkthrough

The reviewer account needs access to a sample server that includes:

- The public SYMDash assistant profile `@jenni`, created during the account's first sign-in, for the member-search case.
- A readable channel with a real sample message containing `project update`.
- A writable `#review-room` channel on a server named `Review`, with its `Review Captain` agent able to respond there.
- A separate server the reviewer account cannot access, for the boundary case.

The reviewer account must be able to sign in without the creator's mailbox,
MFA approval, one-time email or SMS codes, or private-network access. Keep
reviewer credentials out of the package and enter them only in the portal's
private Review details form.

Record real interactions using that account: connect SYMDash; open the native
workspace from both the global sidebar and a conversation; find `@jenni`; list
the accessible server and channels;
read and search sample messages; then show the exact channel and text before
posting `@Review Confirm you are online for the review.` to `#review-room` after
a separate confirmation. Show the real `Review Captain` reply when it appears.
End with an unshared-server or private-message request and show the safe refusal.
Use actual MCP tool results; do not show personal community content or credentials.
The walkthrough URL must exist before building the final ZIP. Country targeting
is currently set to all available countries.

## Tool annotation explanations

Use these explanations for the portal's annotation review:

| Tools | Read-only | Destructive | Open-world |
| --- | --- | --- | --- |
| `open_symdash`, `get_profile`, `search_members`, `list_servers`, `list_channels`, `read_channel`, `search_messages` | Yes. These open the native workspace or return read/search data already available to the connected member. | No. They do not modify SYMDash data. | No. They use the SYMDash service only and do not access unrelated external systems. |
| `create_embed_session` (legacy) | Yes. It returns a short-lived, one-use session handoff for older first-party web-client integrations. The current native workspace does not call it. | No. It creates no lasting data change. | No. It uses the SYMDash service only. The credential is returned only in component metadata, not model-visible tool content. |
| `post_message` | No. It creates a community message. | Yes. A post is visible to channel members and may be copied before it can be removed; ChatGPT must show the destination and exact text and wait for confirmation. | No. It writes only to SYMDash and still enforces the account's channel permissions. |

The package intentionally does not invent a demo video URL or reviewer
credentials. Add those after the fixture and recording exist, then upload the
complete ZIP before submitting for review.

The ChatGPT sidebar renders a native SYMDash workspace directly in the MCP App
frame. It uses the connected MCP server tools for reads and writes, with
existing per-member authorization checks and an explicit review step before a
message is posted. It does not create a nested frame or request the legacy
`symdash:app` handoff scope.
