"use client";

import * as React from "react";
import type { NodeProps } from "@xyflow/react";
import BaseNode from "./BaseNode";
import type { AppNode } from "../lib/types";

/** Human approval pause with approved/rejected outgoing handles. */
export function ApprovalNode(props: NodeProps<AppNode>) {
  return <BaseNode {...props} />;
}

export default React.memo(ApprovalNode);
