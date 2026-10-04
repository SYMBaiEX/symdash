export const MCP_READ_SCOPE = "symdash:read";
export const MCP_WRITE_SCOPE = "symdash:write";
export const MCP_APP_SCOPE = "symdash:app";
export const MCP_SCOPES = [MCP_READ_SCOPE, MCP_WRITE_SCOPE, MCP_APP_SCOPE] as const;
export type McpScope = (typeof MCP_SCOPES)[number];
