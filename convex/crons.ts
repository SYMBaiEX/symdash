import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

/**
 * Self-healing task dispatch. Any task that reached "queued" but was never
 * scheduled to the executor (founding tasks, a missed scheduler call, or a
 * redeploy) gets drained here so agents reliably perform their work.
 */
crons.interval(
  "dispatch stuck tasks",
  { minutes: 1 },
  internal.tasks.dispatchStuckTasks,
  {},
);

/**
 * Repair any AI reply placeholder orphaned by a provider failure, action crash,
 * or deployment so chat never remains on "working on it" indefinitely.
 */
crons.interval(
  "expire stuck agent replies",
  { minutes: 1 },
  internal.rooms.expireStaleAgentMessages,
  {},
);

/**
 * Schedule-trigger delivery for the workflow engine. Every minute, scan
 * published workflows whose entry node is an enabled `schedule` trigger,
 * match each node's 5-field cron expression against the current wall clock in
 * its timezone, and dispatch runWorkflow for the matches (double-fires within
 * the same minute are deduped in recordScheduleFire).
 */
crons.interval(
  "dispatch scheduled workflows",
  { minutes: 1 },
  internal.workflows.dispatchScheduledWorkflows,
  {},
);

/**
 * Stale-run reaper. A workflowRun orphans in "running" when its interpreter
 * action dies mid-flight (deploy, crash); anything stuck longer than 30
 * minutes is marked "timed_out" so run lists and dashboards stay honest.
 */
crons.interval(
  "reap stale workflow runs",
  { minutes: 10 },
  internal.workflows.reapStaleRuns,
  {},
);

/**
 * Email notification digests — once daily, summarize unread notifications for
 * users who opted into daily/weekly digests. No-ops without RESEND_API_KEY.
 */
crons.interval(
  "send email digests",
  { hours: 24 },
  internal.digests.sendDigests,
  {},
);

/** Expire single-use MCP grants and remove refresh-token history for closed sessions. */
crons.interval(
  "cleanup MCP OAuth grants",
  { hours: 24 },
  internal.mcpOAuth.cleanupExpired,
  {},
);

export default crons;
