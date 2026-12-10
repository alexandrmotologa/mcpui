export const MCPUI_BRIDGE_CHANNEL = 'mcpui-bridge/v1' as const;
export const MCPUI_PROTOCOL_VERSION = '2025-11-21' as const;
export const MCP_APP_MIME_TYPE = 'text/html;profile=mcp-app' as const;
export const MAX_UI_RESOURCE_BYTES = 10 * 1024 * 1024; // 10 MiB
export const MAX_TOOL_RESULT_BYTES = 1 * 1024 * 1024; // 1 MiB
export const MAX_CONCURRENT_TOOL_CALLS = 24;

export const MCPUI_ERROR_CODES = {
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
  UNAUTHORIZED_WIDGET_CAPABILITY: -32003,
  UNSAFE_NAVIGATION_OR_CSP: -32004,
  PROTOTYPE_POLLUTION_REJECTED: -32005,
  CONCURRENCY_LIMIT_EXCEEDED: -32006,
} as const;

export type McpUiErrorCode = (typeof MCPUI_ERROR_CODES)[keyof typeof MCPUI_ERROR_CODES];

export class McpUiRpcError extends Error {
  public readonly code: McpUiErrorCode;
  public readonly data?: unknown;

  constructor(code: McpUiErrorCode, message: string, data?: unknown) {
    super(message);
    this.name = 'McpUiRpcError';
    this.code = code;
    this.data = data;
  }

  toJsonRpcError(): { code: McpUiErrorCode; message: string; data?: unknown } {
    return this.data !== undefined
      ? { code: this.code, message: this.message, data: this.data }
      : { code: this.code, message: this.message };
  }
}
