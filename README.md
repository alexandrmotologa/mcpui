<p align="center">
  <img src="docs/images/logo.png?raw=true" alt="mcpui Architect Owl logo" width="130" />
</p>

<h1 align="center">mcpui</h1>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT" /></a>
  <a href="https://www.typescriptlang.org"><img src="https://img.shields.io/badge/TypeScript-5.8-3178C6.svg?logo=typescript&logoColor=white" alt="TypeScript" /></a>
  <a href="https://react.dev"><img src="https://img.shields.io/badge/React-19-61DAFB.svg?logo=react&logoColor=black" alt="React 19" /></a>
  <a href="https://nextjs.org"><img src="https://img.shields.io/badge/Next.js-15-000000.svg?logo=nextdotjs&logoColor=white" alt="Next.js" /></a>
</p>

<p align="center">
  MCP Apps (<code>ui://</code>) schema-to-widget compiler, typed <code>postMessage</code> sandbox bridge, and React 19 host runtime.
</p>

`mcpui` lets Model Context Protocol servers return interactive HTML widgets alongside tool results, then renders those widgets inside an isolated iframe with `sandbox="allow-scripts"` (without `allow-same-origin`), per-mount cryptographic nonces, capability whitelisting, runtime JSON Schema argument validation, and live CSS design-token synchronization.

This project extends [mcp-studio](https://github.com/alexandrmotologa/mcp-studio) (desktop `stdio` and `SSE` server debugger) into interactive `ui://` Generative UI workflows.

## Live Demo Walkthrough

<p align="center">
  <img src="docs/images/mcpui_demo.gif" alt="mcpui Host Studio interactive walkthrough" width="900" />
</p>

## Interface and Capabilities

### Chat Host Simulator and Wire RPC Inspector (`Dark Tech`)
Invoking `audit_vendor_invoice` mounts an editable 3-way PO, GRN, and Invoice reconciliation table inside `<iframe sandbox="allow-scripts">`, while the right-hand inspector records every `ui/initialize`, `ui/notifications/tool-input`, `ui/notifications/tool-result`, `ui/size-change`, and `ui/call-tool` frame.

![mcpui Dark Tech Host Simulator](docs/images/studio-invoice-dark.png)

### Live Host Theme Sync and Aux Pane Docking (`Editorial Light`)
Switching the host theme pushes `ui/notifications/host-context-changed` across every mounted widget without losing state. Any widget can dock into the persistent Aux Pane (`displayMode: "aux-pane"`) while keeping the chat thread clean.

![mcpui Editorial Light and Aux Pane](docs/images/studio-theme-light-sql.png)

### Security Bench and CSP Isolation
The Security Bench executes live adversarial probes against `<McpAppFrame />` (`-32003` unauthorized tool or forged nonce, `-32004` unsafe `javascript:` link, `-32005` `__proto__` prototype pollution, and `-32602` invalid schema parameters) alongside an in-iframe isolation check proving `parent.document` and `document.cookie` are unreachable.

![mcpui Security Bench](docs/images/studio-security-bench.png)

### Custom Schema Widget Builder
Paste any JSON Schema and sample structured payload to infer the layout (`auto`, `approval-card`, `sql-grid`, `calendar-picker`, `diff-reviewer`, `chart-pareto`, `table-editor`), audit bundle size and CSP safety, preview the compiled widget live, or export a single-file `.html` bundle and runnable `server.mjs`.

![mcpui Custom Schema Builder](docs/images/studio-schema-builder.png)

### Responsive Mobile Reflow (`375px`)
Host controls, endpoint inputs, chat bubbles, and embedded widgets adapt cleanly down to `320px` and `375px` with zero horizontal overflow and single-line action buttons.

<p align="center">
  <img src="docs/images/studio-mobile-375.png" alt="mcpui responsive 375px mobile layout" width="375" />
</p>

## Architecture Overview

```text
MCP Server Tool Call (tools/call)
  |
  +--> Returns { content, structuredContent, _meta.ui.resourceUri }
  v
Host Runtime (resources/read ui://...)
  |
  +--> Verifies MIME type: text/html;profile=mcp-app
  +--> Injects per-mount nonce and strict CSP <meta> policy
  +--> Mounts <iframe sandbox="allow-scripts"> (opaque null origin)
  v
Typed postMessage JSON-RPC 2.0 Bridge
  |
  +--> ui/initialize                        -> Host capabilities + CSS tokens
  +--> ui/notifications/tool-input          -> Tool arguments
  +--> ui/notifications/tool-result         -> Structured payload
  +--> ui/notifications/host-context-changed -> Live theme and displayMode updates
  +--> ui/size-change                       -> Debounced ResizeObserver height
  +--> ui/call-tool                         -> Capability, concurrency & schema-checked call
  +--> ui/update-model-context              -> Pending context pills in chat composer
  +--> ui/message                           -> Follow-up chat turn injection
  +--> ui/open-link                         -> Validated http(s) navigation
```

## Packages and Apps

| Workspace | Package | Purpose |
|---|---|---|
| `packages/protocol` | `@mtlg/mcpui-protocol` | Zod schemas, JSON-RPC error codes (`-32003` to `-32006`, `-32602`), JSON Schema validator, dual `_meta.ui` normalizer, prototype pollution guard, SSRF proxy validator, and CSP policy builder |
| `packages/sdk` | `@mtlg/mcpui-sdk` | Lightweight browser widget runtime (`McpAppClient`, `defineMcpApp`) with `ResizeObserver` auto-sizing and CSS variable sync |
| `packages/compiler` | `@mtlg/mcpui-compiler` | Zero-CDN JSON Schema to single-file HTML compiler (`auto`, `approval-card`, `sql-grid`, `calendar-picker`, `diff-reviewer`, `chart-pareto`, `table-editor`), bundle auditor, and runnable server exporter |
| `packages/host-bridge` | `@mtlg/mcpui-host-bridge` | React 19 `<McpAppFrame />` sandbox container with nonce validation, concurrency caps, latency telemetry, and security probes |
| `examples` | `@mtlg/mcpui-examples` | Stateful MCP servers for 3-way invoice auditing, Postgres cohort analysis, appointment scheduling, and PR security diff review |
| `apps/cli` | `@mtlg/mcpui-cli` | `mcpui` CLI for scaffolding (`init`), compiling (`compile --watch`), auditing (`audit`), previewing (`preview`), serving (`serve`), and inspecting HTTP MCP endpoints |
| `apps/web` | `@mtlg/mcpui-web` | Next.js App Router live host simulator with 5 interactive MCP apps, theme and viewport switcher, Aux Pane docking, external MCP proxy, wire RPC inspector, and security probe bench |

## Quick Start

### Prerequisites

- Node.js 20 or newer
- npm 10 or newer

### Install and Build

```bash
npm install
npm run build:packages
```

### Run the Live Host Studio Locally

```bash
npm run dev
```

Open `http://localhost:3000` in your browser to interact with the 5 live MCP Apps, switch host themes and viewport widths, inspect JSON-RPC traffic, compile custom JSON Schemas, connect external HTTP MCP servers, and run security probes.

### Use the CLI

```bash
# Scaffold a starter MCP App project with runnable server.mjs
npx mcpui init ./my-mcp-app --layout approval-card

# Compile a JSON Schema into a self-contained ui:// HTML bundle
npx mcpui compile examples/schemas/invoice-audit.json --layout approval-card --out dist/invoice.html

# Audit a compiled HTML bundle for CSP safety and byte budget
npx mcpui audit dist/invoice.html

# Start a local sandboxed preview host for a compiled bundle
npx mcpui preview dist/invoice.html --port 4173

# Serve a compiled bundle over HTTP JSON-RPC 2.0 for Host Studio or mcp-studio
npx mcpui serve dist/invoice.html --port 4180
```

### Run Automated Tests

```bash
# Unit and security invariant tests (Vitest)
npm test

# End-to-end browser verification across 320px to 1440px (Playwright)
npm run test:e2e
```

## Documentation

- [System Architecture](ARCHITECTURE.md)
- [Protocol Specification](docs/protocol.md)
- [Security Model and Isolation Invariants](docs/security-model.md)
- [Schema-to-Widget Compiler Guide](docs/compiler-guide.md)
- [CLI Reference](docs/cli-reference.md)
- [ADR-001: Opaque Origin Iframe Sandboxing](docs/adr-001-sandbox-isolation.md)
- [Master Engineering Plan](MASTER_PLAN.md)

## License

[MIT](LICENSE)
