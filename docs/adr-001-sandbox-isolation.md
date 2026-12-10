# ADR-001: Opaque Origin Iframe Sandboxing Without `allow-same-origin`

- **Status**: Accepted
- **Date**: 2026-12-10
- **Decision Makers**: mcpui Architecture

## Context
MCP Apps return HTML and JavaScript payloads from external MCP servers. If a host application mounts those widgets with `sandbox="allow-scripts allow-same-origin"` on the same origin as the chat host, any script inside the widget can access `window.parent.document`, read cookies, or extract authentication tokens from `localStorage`.

## Decision
`<McpAppFrame />` mounts every widget using `sandbox="allow-scripts"` only, omitting `allow-same-origin`, `allow-top-navigation`, `allow-popups`, and `allow-forms`.

Because the iframe runs on an opaque `null` origin:
- `postMessage` frames use target origin `"*"` in both directions.
- The host authenticates every inbound frame using both `event.source === iframe.contentWindow` and a 128-bit cryptographic session nonce injected into the widget bootstrap script at mount time.
- A strict `<meta http-equiv="Content-Security-Policy">` header (`default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'`) is injected at the top of `<head>` after stripping any conflicting CSP tags from the widget source.

## Consequences
- Widget code cannot read host cookies, host DOM nodes, or parent storage.
- Widgets must compile as self-contained single-file HTML documents unless explicit origins are declared in `_meta.ui.csp`.
- Stateful persistence inside widgets happens exclusively through auditable `ui/call-tool` requests validated by the host capability whitelist.
