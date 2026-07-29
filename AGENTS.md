<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->


<claude-mem-context>
# Memory Context

# [spacecase] recent context, 2026-06-14 5:30pm CDT

Legend: 🎯session 🔴bugfix 🟣feature 🔄refactor ✅change 🔵discovery ⚖️decision 🚨security_alert 🔐security_note
Format: ID TIME TYPE TITLE
Fetch details: get_observations([IDs]) | Search: mem-search skill

Stats: 50 obs (17,890t read) | 892,089t work | 98% savings

### Jun 11, 2026
S907 Domain name brainstorming — bulk availability scan to find short brandable .com names via GoDaddy/Vercel MCP tool (Jun 11 at 4:48 PM)
S908 Domain name selection for SpaceCase — picking from ~30 themed 7-char suffix families at $11.25/yr via Vercel (Jun 11 at 5:03 PM)
S915 Verifying workflow liveness — user asked "Are you sure the workflow is running?" for SpaceCase UI audit (Jun 11 at 5:34 PM)
S916 June-2026 UI/UX modernization pass — bring SpaceCase to best design and architecture, web search for guidance, add QoL enhancements and cleanup fixes. (Jun 11 at 9:36 PM)
S918 Space Case UI/UX modernization to June 2026 best practices — web-research-guided overhaul with quality-of-life improvements across the codebase (Jun 11 at 10:22 PM)
S919 Space Case UI/UX modernization (June 2026 standards) — session opened with auth bug investigation and fix before proceeding to design work (Jun 11 at 10:50 PM)
S920 Space Case UI/UX modernization (June 2026) — auth bug diagnosed, fixed, deployed, and verified before proceeding to design work (Jun 11 at 11:44 PM)
S924 Triage Space Case browser console errors: MetaMask noise, aria-hidden focus violation, and Cloudflare Realtime 404 — diagnose and fix real bugs (Jun 11 at 11:45 PM)
### Jun 12, 2026
S930 Space Case UI/UX modernization pass — investigated and removed voice hover-prewarm system that was causing noisy 404 errors and WebSocket churn (Jun 12 at 10:45 AM)
16657 4:19p 🔵 SpaceCase Workflow Engine: Sequential Interpreter with Scaffolded Execution
16658 " 🔵 Integration System: Code-Catalog + DB Override Pattern with Approval Gates
16661 4:20p 🔵 Workflow Run Interpreter: 5 Dispatch Paths, Crash-Resume Journal, Retry Guard
16662 " 🔵 Credential Vault: AES-256-GCM Encrypted API Keys + OAuth Tokens with Auto-Refresh
16663 " 🔵 Workflow Builder UI: Full ReactFlow Canvas with Live Run Telemetry Overlays
16664 " 🔵 Integration Library UI: Custom Provider Registration + OAuth + Credential Vault in Dialog
16665 " 🔵 Competitive Gap Analysis: What SpaceCase Needs to Compete with Make.com/Zapier/n8n
16670 4:24p 🔵 Cloudflare RealtimeKit active-transcript 404 is expected behavior
16671 4:25p 🔵 VoiceProvider prewarm intentionally calls RealtimeKitClient.init() on hover
16675 4:26p 🔵 RTK_MODULES disables all optional RealtimeKit features in SpaceCase
16681 5:17p 🔵 Space Case RealtimeKit Voice Token Minting Architecture
16682 " 🔵 RealtimeKit Post-Meeting Transcription GA as of June 8, 2026
16683 " 🔵 Cloudflare RealtimeKit Client Init Pattern and Latency Specs
16685 5:18p 🔵 RealtimeKit Participant Token Docs Gap
16686 " 🔵 RealtimeKit API Reference URLs for Deep Docs
16687 5:19p 🔵 RealtimeKit Participant Token Reusability and Refresh Mechanics
16688 " 🔵 RealtimeKitClient.init() Has No Transcript Disable Option
16692 5:20p 🔵 Space Case Voice.ts: Per-Call Add Participant with Stable custom_participant_id
16695 " 🔵 Space Case Schema Has No Participant Token Cache Table
16697 5:22p 🔵 VoiceProvider Has Prewarm Meeting Client and Background Blur
16701 5:23p 🔵 VoiceProvider Has Built-In Join Latency Phase Timing Instrumentation
16702 " 🔵 VoiceProvider Context API Surface
16706 5:24p 🔵 VoiceProvider Prewarm Triggered on Hover Intent to Pre-Mint Join Token
16710 5:25p 🔵 DmCall.tsx Implements Prewarm via onPointerEnter
16712 " 🔄 Removed prewarm from VoiceContextValue Interface Type Declaration
16714 " 🔄 Prewarm System Entirely Removed from VoiceProvider
16716 " 🔄 joinCall Simplified to Linear Token→Init→Join Flow After Prewarm Removal
16718 5:26p 🔄 VoiceProvider Prewarm Removal Fully Completed
16719 " 🔄 Prewarm onPointerEnter Handlers Removed from VoiceStage and DmCall
16720 " 🔵 Post-Prewarm-Removal Build Errors: ChannelSidebar Missed + Lint prefer-const
16722 5:27p 🔴 Fixed Post-Prewarm-Removal Build Errors in VoiceProvider and ChannelSidebar
16723 " 🔴 All Prewarm Build Errors Fully Resolved Across Voice Subsystem
16724 " 🔴 Voice Subsystem Prewarm Removal Verified Clean — TypeScript and ESLint Pass
16725 5:28p ✅ Voice Prewarm Removal Committed and Pushed to Production
16726 " ✅ Voice Join Architecture Memory Note Created for Future Sessions
16727 5:29p ✅ Space Case Project MEMORY.md Indexed Voice Join Architecture
16728 5:40p ⚖️ Server-side JWT token caching deferred as isolated follow-up
16731 5:41p 🔵 SpaceCase voice system architecture: voiceData.ts / voice.ts split
16732 5:42p 🔵 SpaceCase schema: voice tables located at lines 1590 and 1631
16734 " 🔵 SpaceCase voicePresence and callMeetings schema details
16740 5:44p 🟣 Added voiceParticipantTokens table to Convex schema for JWT token caching
16742 5:45p 🔵 resolveCallTarget internalQuery returns meetingId and userId needed for token cache lookup
16743 " 🟣 Implemented getCachedVoiceToken and cacheVoiceToken in voiceData.ts
16744 " 🟣 Added jwtExpMs() helper to voice.ts for decoding token expiry
16745 " 🟣 JWT token cache fully wired into getToken action — Add-Participant REST call skipped on cache hits
16746 " 🟣 Convex codegen passed cleanly after JWT token cache implementation
16748 5:46p 🟣 SpaceCase voice JWT cache: typecheck and lint clean, implementation complete
16750 " 🔵 jwtExpMs() base64url padding logic verified correct via Node.js test
16751 5:48p 🟣 Voice JWT token cache shipped to main — commit ce75c36
16752 " ✅ voice-join-architecture memory updated: token cache marked DONE
S931 Implement RealtimeKit participant token caching for SpaceCase voice join — skip Add-Participant REST round-trip on repeat joins (Jun 12 at 5:48 PM)
**Investigated**: - convex/voiceData.ts: imports, resolveScope, resolveCallTarget structure, viewerId typing, existing internalQuery/internalMutation patterns
    - convex/voice.ts: existing getToken action flow, unwrap() helper, RTK_API_BASE, env var config, mintAgentToken
    - convex/schema.ts: voicePresence (line 1590) and callMeetings (line 1631) table definitions for style/pattern reference; confirmed no token cache table existed yet
    - Full voicePresence and callMeetings schema details including indexes and configVersion lazy-invalidation pattern
    - resolveCallTarget return shape: userId, companyId, title, realtimeMeetingId, isHost, displayName — confirmed (userId, meetingId) are both available as the cache key

**Learned**: - RealtimeKit participant tokens are reusable JWTs — Cloudflare explicitly supports "a participant can join multiple live sessions of the same meeting over time"
    - Convex query/mutation runtime lacks Date.now(), so expiry evaluation must happen in the action layer (voice.ts), not in the internalQuery/internalMutation
    - The existing configVersion pattern on callMeetings is a precedent for lazy invalidation by version bump — the new token cache uses structural invalidation (new meetingId on recreation, preset field for host↔member changes)
    - jwtExpMs() must handle base64url normalization (- → +, _ → /) and explicit padding; the mod4=3 case (1 padding char) was the critical edge case — verified correct
    - atob() is available in Convex's action runtime (V8 isolate with Web APIs)

**Completed**: - Added voiceParticipantTokens table to convex/schema.ts: columns { userId, meetingId, preset, token, expiresAt }, index by_user_meeting on (userId, meetingId)
    - Added getCachedVoiceToken (internalQuery) and cacheVoiceToken (internalMutation) to convex/voiceData.ts — read and upsert halves of the cache layer
    - Added jwtExpMs() helper to convex/voice.ts — decodes JWT exp claim (seconds → ms epoch), returns null on parse failure for safe degradation
    - Wired cache-aside logic into getToken action: check cache after meeting resolution, return cached token on hit (preset match + &gt;5 min remaining), fall through to REST mint + cache on miss
    - convex codegen: exit 0, new functions registered in _generated/api
    - pnpm typecheck: exit 0, 0 errors; pnpm lint: exit 0, 5 pre-existing warnings only
    - jwtExpMs unit test: all 3 cases correct (valid JWT, non-JWT → null, no-exp → null)
    - Committed as ce75c36 "perf(voice): cache RealtimeKit participant tokens per (user, meeting)" and pushed to SYMBaiEX/spacecase main (124 insertions, 3 deletions)
    - Updated voice-join-architecture.md memory: "open optimization" entry replaced with DONE entry referencing commit and full implementation summary

**Next Steps**: Session appears complete — the optimization has been implemented, verified, committed, pushed, and memory updated. The only remaining open item noted is an optional live end-to-end two-party test on the deployment (requires RealtimeKit-configured environment), but this was offered as optional confirmation rather than a required next step.


Access 892k tokens of past work via get_observations([IDs]) or mem-search skill.
</claude-mem-context>