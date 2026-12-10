# mcpui

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![React 19](https://img.shields.io/badge/React-19-61DAFB.svg?logo=react&logoColor=black)](https://react.dev)
[![Next.js](https://img.shields.io/badge/Next.js-15-000000.svg?logo=nextdotjs&logoColor=white)](https://nextjs.org)

MCP Apps (`ui://`) schema-to-widget compiler, typed `postMessage` sandbox bridge, and React 19 host runtime.

`mcpui` lets Model Context Protocol servers return interactive HTML widgets alongside tool results, then renders those widgets inside an isolated iframe with `sandbox="allow-scripts"` (without `allow-same-origin`), per-mount cryptographic nonces, capability whitelisting, and live CSS design-token synchronization.

This project extends [mcp-studio](https://github.com/alexandrmotologa/mcp-studio) (desktop `stdio` and `SSE` server debugger) into interactive `ui://` Generative UI workflows.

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
  +--> ui/initialize                     -> Host capabilities + CSS tokens
  +--> ui/notifications/tool-input       -> Tool arguments
  +--> ui/notifications/tool-result      -> Structured payload
  +--> ui/notifications/host-context-changed -> Live theme token updates
  +--> ui/size-change                    -> Debounced ResizeObserver height
  +--> ui/call-tool                      -> Capability & Zod-checked tool call
  +--> ui/message                        -> Follow-up chat turn injection
  +--> ui/open-link                      -> Validated http(s) navigation
```

## Packages and Apps

| Workspace | Package | Purpose |
|---|---|---|
| `packages/protocol` | `@mtlg/mcpui-protocol` | Zod schemas, JSON-RPC error codes (`-32003` to `-32006`), dual `_meta.ui` normalizer, prototype pollution guard, and CSP policy builder |
| `packages/sdk` | `@mtlg/mcpui-sdk` | Lightweight browser widget runtime (`McpAppClient`, `defineMcpApp`) with `ResizeObserver` auto-sizing and CSS variable sync |
| `packages/compiler` | `@mtlg/mcpui-compiler` | Zero-CDN JSON Schema to single-file HTML compiler (`auto`, `approval-card`, `sql-grid`, `calendar-picker`, `diff-reviewer`, `chart-pareto`, `table-editor`) and bundle auditor |
| `packages/host-bridge` | `@mtlg/mcpui-host-bridge` | React 19 `<McpAppFrame />` sandbox container with nonce validation, concurrency caps, wire telemetry, and security probes |
| `examples` | `@mtlg/mcpui-examples` | Stateful MCP servers for 3-way invoice auditing, Postgres cohort analysis, appointment scheduling, and PR security diff review |
| `apps/cli` | `@mtlg/mcpui-cli` | `mcpui` CLI for compiling schemas, auditing HTML bundles, previewing widgets locally, and inspecting HTTP MCP endpoints |
| `apps/web` | `@mtlg/mcpui-web` | Next.js App Router live host simulator with 5 interactive MCP apps, theme and viewport switcher, wire RPC inspector, and security probe bench |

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

Open `http://localhost:3000` in your browser to interact with the 5 live MCP Apps, switch host themes and viewport widths, inspect JSON-RPC traffic, compile custom JSON Schemas, and run security probes.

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

# End-to-end browser verification across 375px and 1440px (Playwright)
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
