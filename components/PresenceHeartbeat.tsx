"use client";

import * as React from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";

/**
 * Mounts once (app layout) and pings `friends.heartbeat` every 30s (and on tab
 * focus) so the viewer's `profiles.lastActiveAt` stays fresh. Presence ("online")
 * is derived client-side from lastActiveAt — see `isOnline`. Renders nothing.
 */
export function PresenceHeartbeat() {
  const heartbeat = useMutation(api.friends.heartbeat);

  React.useEffect(() => {
    let stopped = false;
    let osPaused = false;
    const ping = () => {
      if (!stopped && !osPaused && document.visibilityState !== "hidden") {
        void heartbeat({}).catch(() => {});
      }
    };
    ping();
    const id = setInterval(ping, 30_000);
    const onVis = () => {
      if (document.visibilityState === "visible") ping();
    };
    const unsubscribePowerState = window.symdashDesktop?.onPowerState((state) => {
      // Do not issue a status mutation here: heartbeat only updates activity, so
      // an OS wake cannot overwrite a user-selected DND or invisible presence.
      osPaused = state === "idle" || state === "locked" || state === "suspended";
      if (!osPaused) ping();
    });
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stopped = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
      unsubscribePowerState?.();
    };
  }, [heartbeat]);

  return null;
}

export default PresenceHeartbeat;
