# MCP Apps (`ui://`) Protocol Specification

This document describes the JSON-RPC 2.0 and `postMessage` contract implemented by `@mtlg/mcpui-protocol`, `@mtlg/mcpui-sdk`, and `@mtlg/mcpui-host-bridge`.

## 1. Tool and Resource Metadata

`mcpui` normalizes both SEP-1865 nested `_meta.ui` structures and legacy flat `_meta["ui/*"]` keys:

```json
{
  "name": "audit_vendor_invoice",
  "description": "Audits a vendor invoice against PO and receipt records",
  "_meta": {
    "ui": {
      "resourceUri": "ui://finops/invoice-audit",
      "visibility": ["model", "app"],
      "permissions": ["call-tool:approve_invoice", "call-tool:flag_discrepancy"],
      "preferredHeight": 480,
      "prefersBorder": true,
      "csp": {
        "connectDomains": [],
        "resourceDomains": [],
        "frameDomains": [],
        "baseUriDomains": []
      }
    }
  }
}
```

### Normalization Rules
- `resourceUri` must start with `ui://`. Invalid schemes are rejected.
- `visibility` accepts `"model"` and `"app"`. Tools with `visibility: ["app"]` are hidden from the LLM tool list and callable only by mounted widgets.
- `permissions` uses `"call-tool:<toolName>"` entries (or bare tool names when normalized) to authorize `ui/call-tool` invocations.

## 2. Wire Envelope

Every `postMessage` payload transferred between host and widget carries a typed JSON-RPC 2.0 envelope wrapped with an explicit protocol tag and session nonce:

```json
{
  "channel": "mcpui-bridge/v1",
  "nonce": "a3f9c01e...",
  "payload": {
    "jsonrpc": "2.0",
    "id": "req-1",
    "method": "ui/initialize",
    "params": {
      "protocolVersion": "2025-11-21",
      "appInfo": { "name": "invoice-audit", "version": "0.1.0" },
      "appCapabilities": {}
    }
  }
}
```

## 3. Supported Methods and Notifications

| Method | Direction | Kind | Description |
|---|---|---|---|
| `ui/initialize` | Widget -> Host | Request | Negotiates protocol version and receives `hostCapabilities` and `hostContext` |
| `ui/notifications/initialized` | Widget -> Host | Notification | Signals that the widget has registered handlers and rendered initial state |
| `ui/notifications/tool-input` | Host -> Widget | Notification | Sends tool arguments (`arguments`) to the widget |
| `ui/notifications/tool-result` | Host -> Widget | Notification | Sends full `CallToolResult` (`content`, `structuredContent`, `isError`) |
| `ui/notifications/tool-cancelled` | Host -> Widget | Notification | Notifies widget that an in-flight tool execution was cancelled |
| `ui/notifications/host-context-changed` | Host -> Widget | Notification | Pushes updated theme name, CSS tokens, and container dimensions |
| `ui/size-change` | Widget -> Host | Notification | Reports debounced `ResizeObserver` dimensions `{ width, height }` |
| `ui/call-tool` | Widget -> Host | Request | Invokes an authorized MCP tool `{ name, arguments, idempotencyKey? }` |
| `ui/message` | Widget -> Host | Request | Appends a follow-up user message to the active host conversation |
| `ui/update-model-context` | Widget -> Host | Request | Updates pending context blocks attached to the next agent turn |
| `ui/open-link` | Widget -> Host | Request | Requests host navigation to a validated `http:` or `https:` URL |

## 4. Standard and Security Error Codes

| Code | Name | Trigger |
|---|---|---|
| `-32600` | `InvalidRequest` | Malformed JSON-RPC envelope or unknown bridge channel |
| `-32601` | `MethodNotFound` | Unsupported RPC method |
| `-32602` | `InvalidParams` | Payload fails Zod schema validation |
| `-32003` | `UnauthorizedWidgetCapability` | Invalid/missing nonce, `event.source` mismatch, tool absent from `permissions`, or tool lacks `"app"` visibility |
| `-32004` | `UnsafeNavigationOrCspViolation` | `ui/open-link` targets `javascript:`, `data:`, `file:`, or non-HTTP(S) schemes |
| `-32005` | `PrototypePollutionRejected` | Params contain `__proto__`, `constructor`, or `prototype` keys |
| `-32006` | `RateOrConcurrencyLimitExceeded` | More than 24 concurrent `ui/call-tool` requests active for a single widget |
