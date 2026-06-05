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

export default crons;
