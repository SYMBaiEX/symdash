"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

import { routeTitleForPathname } from "@/lib/route-titles";

export function RouteTitleManager() {
  const pathname = usePathname();

  React.useEffect(() => {
    const title = routeTitleForPathname(pathname);
    document.title = title;
    const frame = requestAnimationFrame(() => {
      document.title = title;
    });
    const timeout = window.setTimeout(() => {
      document.title = title;
    }, 300);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
    };
  }, [pathname]);

  return null;
}
