"use client";

/**
 * Owns the browser side of Web Push: permission, the PushManager subscription,
 * and syncing it to Convex (push.subscribe / push.unsubscribe). The settings UI
 * drives everything through this hook.
 */

import { useCallback, useEffect, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  VAPID_PUBLIC_KEY,
  detectDeviceType,
  pushSupported,
  urlBase64ToUint8Array,
} from "@/lib/pwa";

export type PushPermission = "default" | "granted" | "denied" | "unsupported";

export function usePushSubscription() {
  const subscribeMut = useMutation(api.push.subscribe);
  const unsubscribeMut = useMutation(api.push.unsubscribe);

  // Reflect the synchronous browser state via lazy initializers — pushSupported()
  // is SSR-safe (returns false off-window), so this never touches setState in the
  // effect body. The async PushManager lookup stays in the effect below, writing
  // state from its promise callback (the allowed subscription pattern).
  const [supported] = useState(() => pushSupported());
  const [permission, setPermission] = useState<PushPermission>(() =>
    pushSupported() ? (Notification.permission as PushPermission) : "unsupported",
  );
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);

  // Reflect the current PushManager subscription on mount (async read).
  useEffect(() => {
    if (!supported) return;
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => setSubscribed(Boolean(sub)))
      .catch(() => {});
  }, [supported]);

  const subscribe = useCallback(async () => {
    if (!supported) return { ok: false, reason: "unsupported" as const };
    if (!VAPID_PUBLIC_KEY) {
      console.error("[push] NEXT_PUBLIC_VAPID_PUBLIC_KEY is not set");
      return { ok: false, reason: "no-key" as const };
    }
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm as PushPermission);
      if (perm !== "granted") return { ok: false, reason: "denied" as const };

      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
        });
      }

      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        return { ok: false, reason: "bad-subscription" as const };
      }

      await subscribeMut({
        endpoint: json.endpoint,
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
        expirationTime: sub.expirationTime ?? undefined,
        userAgent: navigator.userAgent,
        deviceType: detectDeviceType(),
      });
      setSubscribed(true);
      return { ok: true as const };
    } catch (err) {
      console.error("[push] subscribe failed", err);
      return { ok: false, reason: "error" as const };
    } finally {
      setBusy(false);
    }
  }, [supported, subscribeMut]);

  const unsubscribe = useCallback(async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await unsubscribeMut({ endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setSubscribed(false);
      return { ok: true as const };
    } catch (err) {
      console.error("[push] unsubscribe failed", err);
      return { ok: false as const };
    } finally {
      setBusy(false);
    }
  }, [unsubscribeMut]);

  return { supported, permission, subscribed, busy, subscribe, unsubscribe };
}
