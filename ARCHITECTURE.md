# System Architecture

`mcpui` separates the MCP Apps lifecycle into four focused packages, a stateful server layer, a CLI, and a Next.js host studio.

## Package Dependency Graph

```text
@mtlg/mcpui-protocol   (Zero runtime deps besides zod)
   ^          ^              ^
   |          |              |
@mtlg/mcpui-sdk   @mtlg/mcpui-host-bridge   @mtlg/mcpui-compiler
   ^                                               ^
   |                                               |
   +-------------------+---------------------------+
                       |
         +-------------+-------------+
         |                           |
@mtlg/mcpui-examples          @mtlg/mcpui-cli
         ^
         |
   @mtlg/mcpui-web (Next.js App Router + React 19)
```

## Request and Message Flow

1. **Tool Discovery (`tools/list`)**: An MCP server exposes tools whose `_meta.ui.resourceUri` (or legacy `_meta["ui/resourceUri"]`) points to a `ui://` resource, along with `permissions` and `visibility`.
2. **Resource Hydration (`resources/read`)**: When a tool executes via `tools/call`, the host reads the `ui://` resource, checks that its MIME type is `text/html;profile=mcp-app` and size is within the 10 MiB ceiling, and prepares a sandboxed document.
3. **Hardened Mount (`<McpAppFrame />`)**: The host bridge generates a 128-bit cryptographic session nonce, injects a `<meta http-equiv="Content-Security-Policy">` policy and a small bootstrap config object into the HTML document, and loads it via `srcDoc` inside `<iframe sandbox="allow-scripts">`.
4. **Protocol Handshake**: Inside the sandbox, `@mtlg/mcpui-sdk` sends `ui/initialize` over `window.parent.postMessage` tagged with its session nonce. The host replies with `hostCapabilities` and `hostContext` (including CSS custom properties for the active theme), then sends `ui/notifications/tool-input` and `ui/notifications/tool-result`.
5. **Action Round-Trip**: When the user interacts with a widget control, the widget invokes `ui/call-tool`, `ui/message`, `ui/update-model-context`, or `ui/open-link`. The host validates the source window, session nonce, capability whitelist, prototype keys, and tool schema before dispatching to `/api/mcp`.
6. **Live Host Synchronization**: Changing the host theme (`Dark Tech`, `Editorial Light`, `High-Contrast Slate`) pushes `ui/notifications/host-context-changed` to every mounted frame so CSS variables update without reloading state.

## Design Decisions

- **Opaque Origin Sandboxing**: Omitting `allow-same-origin` forces the iframe onto an opaque `null` origin. Even if a malicious MCP server returns hostile JavaScript, the script cannot read host cookies, `localStorage`, or parent DOM nodes.
- **Zero-CDN Self-Contained Bundles**: Default CSP uses `default-src 'none'` with inline scripts and styles allowed (`script-src 'unsafe-inline'; style-src 'unsafe-inline'`). Widgets compile into single-file HTML documents without external font, icon, or JS network fetches unless explicitly declared in `_meta.ui.csp`.
- **Single Source of Truth for Domain Servers**: `@mtlg/mcpui-examples` exports the stateful MCP server router used directly by both the Next.js `/api/mcp` route handler and standalone example runners.
