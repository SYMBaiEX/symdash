import { defineApp } from "convex/server";
import rateLimiter from "@convex-dev/rate-limiter/convex.config.js";
import workflow from "@convex-dev/workflow/convex.config";

/**
 * Convex component registration.
 *
 * The `@convex-dev/workflow` component (v0.4.3) gives us durable, restart-safe
 * multi-step task execution: the orchestration body is a transactional mutation
 * whose step results are journaled, so it survives server restarts and resumes
 * exactly where it left off. We use it to make `internal.ai.runTask` resilient
 * (see convex/taskWorkflow.ts).
 */
const app = defineApp();
app.use(rateLimiter);
app.use(workflow);

export default app;
