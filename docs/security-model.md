# Security Model and Isolation Invariants

Rendering third-party UI returned by MCP servers inside a host chat workspace creates an XSS and privilege-escalation boundary. `mcpui` enforces defense in depth across five layers.

## 1. Opaque Origin Iframe Sandboxing

`<McpAppFrame />` renders every `ui://` document inside:

```html
<iframe sandbox="allow-scripts" ... />
```

Because `allow-same-origin`, `allow-top-navigation`, `allow-popups`, and `allow-forms` are omitted:
- The iframe executes under an opaque `null` origin.
- `window.parent.document` and `window.top.location` throw `SecurityError` when accessed from inside the widget.
- `document.cookie` is empty/disabled and `localStorage` / `sessionStorage` are isolated or blocked.

## 2. Content Security Policy (CSP) Injection

Before mounting the widget HTML, the host injects a `<meta http-equiv="Content-Security-Policy">` tag at the top of `<head>` (after stripping any attacker-supplied conflicting CSP meta tags):

```text
default-src 'none';
script-src 'unsafe-inline';
style-src 'unsafe-inline';
img-src data: blob:;
font-src data:;
media-src data: blob:;
connect-src 'none';
frame-src 'none';
base-uri 'none';
form-action 'none';
```

If the resource's `_meta.ui.csp` declares `connectDomains`, `resourceDomains`, or `frameDomains`, the CSP builder validates every entry as a bare `http(s):` or `ws(s):` origin. Wildcards (`*`), paths, and `javascript:` / `data:` origins in `connectDomains` are dropped.

## 3. Cryptographic Per-Mount Nonce and Window Binding

When mounting a widget instance, `<McpAppFrame />` creates a fresh 128-bit hexadecimal nonce `nonce` and passes it into the widget's initial bootstrap script block. On every `window` `message` event:

1. The host checks `event.source === iframeRef.current?.contentWindow`.
2. The host parses the envelope and checks `envelope.nonce === activeMountNonce` using constant-time string comparison.
3. Messages failing either check are dropped or logged as `UnauthorizedWidgetCapability` (`-32003`) without reaching tool execution.

## 4. Capability Whitelisting, Schema Enforcement, and Prototype Pollution Protection

- Every `ui/call-tool` request checks that the requested tool name is explicitly listed in the parent tool's `_meta.ui.permissions` (`call-tool:<name>`) AND that the target tool's visibility allows `"app"` callers.
- Tool arguments are validated at runtime against the server's registered JSON Schema (`required`, `type`, `enum`, bounds, and `additionalProperties`). Invalid arguments fail before reaching execution with `-32602 InvalidParams`.
- Incoming parameter trees are scanned recursively using `Object.getOwnPropertyNames` (and raw JSON key checks) for `__proto__`, `constructor`, and `prototype`. Any match aborts execution with `-32005 PrototypePollutionRejected`.

## 5. External Link Sanitization and SSRF Proxy Guard

- `ui/open-link` accepts only `http:` and `https:` URLs parsed through the standard `URL` constructor. Any `javascript:`, `data:`, `vbscript:`, or `file:` URI is rejected with `-32004 UnsafeNavigationOrCspViolation` and logged in the Security Telemetry pane.
- The `/api/mcp/proxy` route used for connecting external HTTP MCP servers restricts protocols to `http:` and `https:` and blocks private RFC1918 networks, link-local cloud metadata addresses (`169.254.169.254`), and loopback hosts in cloud deployments.
