"use client";

import * as React from "react";
import type { NodeProps } from "@xyflow/react";
import BaseNode from "./BaseNode";
import type { AppNode } from "../lib/types";

/**
 * "api_request" workflow node. All chrome, handles, status overlays and the glass
 * card live in BaseNode (which reads data.nodeType to resolve the spec); this
 * wrapper exists so React Flow's nodeTypes map has a distinct component per
 * type and DevTools/Profiler shows the right name.
 */
export function ApiRequestNode(props: NodeProps<AppNode>) {
  return <BaseNode {...props} />;
}

export default React.memo(ApiRequestNode);
