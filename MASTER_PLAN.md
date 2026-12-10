# mcpui: Architecture, Engineering and Vercel Deployment Master Plan

> MCP Apps (`ui://`) Generative UI Compiler, Sandboxed `postMessage` Bridge and Host-Adaptive Widget Runtime
> Target Positioning: Senior AI Product Engineer | MCP Ecosystem Architect | Full-Stack GenAI UX Lead
> Ecosystem Synergy: Extends `mcp-studio` and the Anthropic MCP Advanced Topics certification into interactive `ui://` Generative UI Apps

## 1. Executive Summary and Strategic Positioning

### 1.1 Beyond Plain Markdown in Agentic Chat Interfaces
Standard Model Context Protocol (MCP) tool calls return unstructured prose or dense JSON blocks that chat hosts render as flat text or static Markdown tables. Enterprise workflows need MCP Apps (`ui://` resources): single-purpose interactive widgets rendered alongside tool results (editable 3-way invoice discrepancy tables, interactive SQL cohort explorers, appointment slot pickers, and code diff review cards) that send structured actions straight back into the agent loop. Building them safely introduces three hard engineering requirements:

1. **Untrusted Third-Party UI Isolation**: Rendering arbitrary HTML and JavaScript returned by remote MCP servers inside an authenticated AI host exposes DOM cookies, `localStorage` tokens, and active sessions to XSS and CSRF escalation.
2. **Typed Bi-Directional Action Wiring**: Raw iframes lack a validated protocol for widget actions (`ui/call-tool`, `ui/message`, `ui/update-model-context`) with per-session nonces, capability whitelists, concurrency caps, and Zod schema validation.
3. **Host Theme and Layout Synchronization**: Static widgets clash visually with host chat surfaces across dark mode, editorial light mode, compact mobile drawers (`320px`), and split desktop panes (`1440px`).

### 1.2 Differentiation from Existing Portfolio
- `mcp-studio`: Desktop Electron workbench for testing raw `stdio` and `SSE` MCP server tools, prompts, and resources.
- `toolcraft`: Compiles OpenAPI 3.1 REST specifications into backend Go MCP servers.
- `a2amesh`: Cross-vendor Agent2Agent (`/.well-known/agent.json`) federation gateway and protocol bridge.
- `mcpui` (this project): Full-stack MCP Apps (`ui://`) compiler, typed `postMessage` sandbox bridge, and host-adaptive Generative UI studio with a live interactive chat host simulator on Vercel.

### 1.3 Portfolio and GitHub Metadata Coupling
- GitHub Topics (12 coupled tags across 4 dimensions):
  - Primary Domain: `model-context-protocol`, `generative-ui`, `mcp-apps`
  - Protocols and Formats: `json-rpc`, `postmessage`, `zod`
  - Engineering Patterns: `iframe-sandbox`, `design-tokens`, `streaming-ui`
  - Stack and Category: `typescript`, `react-19`, `nextjs`

## 2. System Architecture

```text
+-----------------------------------------------------------------------+
|                     MCP Server / Tool Backend                         |
|   Tool Definition (Zod Schema) + UI Resource URI (ui://finops/audit)  |
+-----------------------------------------------------------------------+
                                   |
        JSON-RPC: tools/call -> { content, structuredContent, _meta }
                                   v
+-----------------------------------------------------------------------+
|                       mcpui Host Runtime & Bridge                     |
|                                                                       |
|  +-------------------------+       +-------------------------------+  |
|  | Schema-to-Widget        |------>| CSP & Sandbox Hardener        |  |
|  | Compiler (TS/HTML)      |       | - sandbox="allow-scripts"     |  |
|  | - table-editor, sql-grid|       | - Never allow-same-origin     |  |
|  | - approval-card, chart  |       | - Strict CSP meta policy      |  |
|  | - calendar-picker, diff |       | - Prototype pollution guard   |  |
|  +-------------------------+       +-------------------------------+  |
|                                                    |                  |
|  +-------------------------+                       v                  |
|  | Host Theme Negotiator   |------>+-------------------------------+  |
|  | - Injects CSS tokens    |       | Typed postMessage RPC Bus     |  |
|  | - Dark / Light / Slate  |       | - ui/initialize -> hostCtx    |  |
|  | - ResizeObserver 16ms   |       | - ui/tool-input / tool-result |  |
|  +-------------------------+       | - ui/call-tool -> Server Loop |  |
|                                    | - ui/message / open-link      |  |
|                                    +-------------------------------+  |
+-------------------------------------|---------------------------------+
                                      |
             +------------------------+------------------------+
             v                                                 v
+-------------------------------+         +-----------------------------+
|  Packages & CLI (`mcpui`)     |         |  Vercel Live Host Studio    |
|  - `@mtlg/mcpui-protocol`     |         |  - Next.js App Router + R19 |
|  - `@mtlg/mcpui-sdk`          |         |  - 5 Real Stateful MCP Apps |
|  - `@mtlg/mcpui-compiler`     |         |  - Live Theme & Viewport    |
|  - `@mtlg/mcpui-host-bridge`  |         |  - JSON-RPC Wire Inspector  |
|  - `mcpui` CLI (compile/audit)|         |  - Security Probe Bench     |
+-------------------------------+         +-----------------------------+
```

## 3. Protocol Specification and Security Invariants

### 3.1 `ui://` Resource Envelope and Dual-Format Metadata Discovery
An MCP server declares interactive UI capability alongside standard tools using SEP-1865 nested `_meta.ui` or legacy flat `_meta["ui/*"]` keys:

```json
{
  "name": "audit_vendor_invoice",
  "description": "Audits a vendor invoice against PO ledger and renders an interactive approval widget",
  "_meta": {
    "ui": {
      "resourceUri": "ui://finops/invoice-audit",
      "visibility": ["model", "app"],
      "permissions": ["call-tool:approve_invoice", "call-tool:flag_discrepancy"],
      "preferredHeight": 460,
      "prefersBorder": true,
      "csp": {
        "connectDomains": [],
        "resourceDomains": []
      }
    },
    "ui/resourceUri": "ui://finops/invoice-audit",
    "ui/permissions": ["call-tool:approve_invoice", "call-tool:flag_discrepancy"]
  }
}
```

The host invokes `resources/read` for `ui://finops/invoice-audit`, verifies MIME type `text/html;profile=mcp-app` and payload limit (`<= 10 MiB`), injects a cryptographic per-mount session nonce and CSP `<meta>` tag, and mounts the frame with `sandbox="allow-scripts"` only.

### 3.2 Cryptographic Capability, Nonce and Origin Isolation Model
Let $\mathcal{P}_{\text{allow}}(w)$ denote the whitelist of allowed tools derived from `_meta.ui.permissions` (or `_meta["ui/permissions"]`) and tool visibility (`visibility` includes `"app"`). Whenever a sandboxed iframe emits a JSON-RPC request over `postMessage`:

1. **Source Binding**: Host verifies `event.source === iframe.contentWindow`.
2. **Nonce Binding**: Host verifies the per-mount cryptographic session nonce $\nu_w$ (128-bit hex token generated via `crypto.getRandomValues` or Node `crypto.randomBytes`). Missing or mismatched nonces are rejected with `-32003 UnauthorizedWidgetCapability`.
3. **Capability Whitelist**: For `ui/call-tool`, host checks $\text{toolName} \in \mathcal{P}_{\text{allow}}(w)$. Disallowed tools return `-32003 UnauthorizedWidgetCapability` and record a structured security telemetry event.
4. **Prototype Pollution Guard**: Host recursively inspects incoming JSON-RPC params and rejects keys matching `__proto__`, `constructor`, or `prototype` with `-32005 PrototypePollutionRejected`.
5. **Safe External Navigation**: For `ui/open-link`, host validates URLs strictly for `http:` or `https:` schemes. `javascript:`, `data:`, `vbscript:`, and `file:` URIs return `-32004 UnsafeNavigationOrCspViolation`.
6. **Concurrency and Schema Enforcement**: At most 24 concurrent `ui/call-tool` requests are permitted per widget (`-32006 RateOrConcurrencyLimitExceeded`), and arguments are validated against the server tool's input schema before execution.

### 3.3 Dynamic Theme Token and Layout Handshake
Upon `ui/initialize`, the host delivers `hostContext` containing `theme` (`dark` or `light`), `displayMode` (`inline`), `containerDimensions`, `locale`, `timeZone`, and CSS custom properties:
- Core mcpui tokens: `--mcp-bg`, `--mcp-surface`, `--mcp-surface-elevated`, `--mcp-border`, `--mcp-text`, `--mcp-muted`, `--mcp-accent`, `--mcp-accent-fg`, `--mcp-success`, `--mcp-warning`, `--mcp-danger`, `--mcp-font-sans`, `--mcp-font-mono`, `--mcp-radius`.
- SEP-1865 compatibility tokens: `--color-background-primary`, `--color-background-secondary`, `--color-text-primary`, `--color-text-secondary`, `--color-border-primary`, `--font-sans`.

Whenever the user switches host theme (`Dark Tech`, `Editorial Light`, `High-Contrast Slate`), the host pushes `ui/notifications/host-context-changed` (`ui/host-context-changed`) to every mounted sandboxed iframe, updating CSS variables in place without reloading the frame.

Inside each widget, a `ResizeObserver` debounced at `16ms` emits `ui/size-change` frames (`{ width, height }`) clamped to `[140, maxHeight]` so chat threads avoid double scrollbars and clipped controls.

### 3.4 Zero-Boilerplate Schema-to-Widget Compiler (`packages/compiler`)
Given any JSON Schema (Draft 7 / 2020-12) and optional layout hint (`auto`, `table-editor`, `approval-card`, `chart-pareto`, `sql-grid`, `calendar-picker`, `diff-reviewer`), `@mtlg/mcpui-compiler` produces a self-contained, zero-CDN, single-file HTML5 bundle (`text/html;profile=mcp-app`).

Enhancements added beyond the initial plan:
1. **Heuristic Layout Inference (`layout: "auto"`)**: Inspects JSON Schema properties and sample data shape to automatically select the best widget archetype when a developer supplies raw schema definitions.
2. **Static Security Linter (`auditBundle`)**: Verifies compiled HTML bundles for absence of external `<script src>`, `eval()`, `document.write()`, and `allow-same-origin`, and measures raw and gzipped byte budgets (`< 35 KB` gzipped target for compiled schema widgets).
3. **Stateful Server Code Generator (`exportMcpToolSnippet`)**: Generates ready-to-paste TypeScript MCP tool and resource registration code for any compiled custom schema widget.

## 4. Component Design and Subsystems

### 4.1 Protocol Package (`packages/protocol`)
- Zod schemas and TypeScript types for all JSON-RPC 2.0 `ui/*` requests, responses, notifications, capabilities, and error codes (`-32600`, `-32601`, `-32602`, `-32003`, `-32004`, `-32005`, `-32006`).
- Recursive prototype-pollution detector (`assertNoPrototypePollution`).
- Metadata normalizer supporting both `_meta.ui` and legacy `_meta["ui/*"]` keys.
- Strict CSP header/meta builder from `_meta.ui.csp`.

### 4.2 Client Widget SDK (`packages/sdk`)
- Lightweight dependency-free browser runtime (`McpAppClient` / `defineMcpApp()`) designed to inline cleanly into single-file HTML documents.
- Handles `ui/initialize`, `ui/notifications/initialized`, `ui/tool-input`, `ui/tool-result`, `ui/tool-cancelled`, `ui/host-context-changed`, `ResizeObserver` `ui/size-change`, `callTool()`, `sendMessage()`, `updateModelContext()`, and `openLink()`.
- Includes `applyHostThemeTokens()` so host CSS variables apply synchronously on boot and on live theme switches.

### 4.3 Host Bridge and Security Auditor (`packages/host-bridge`)
- React 19 `<McpAppFrame />` component mounting `srcDoc` HTML inside `<iframe sandbox="allow-scripts" />` (never `allow-same-origin`).
- Manages per-mount cryptographic nonces, inbound/outbound JSON-RPC wire telemetry, capability enforcement, concurrency caps, and automatic height sizing.
- Exposes `dispatchProbe()` for the studio's interactive security test bench (unauthorized tool call, forged nonce, prototype pollution, unsafe URI navigation).

### 4.4 Schema-to-Widget Compiler (`packages/compiler`)
- Deterministic HTML/CSS/JS compiler with zero external network dependencies.
- Six full interactive widget templates plus `auto` layout inference:
  - `approval-card`: Editable 3-way invoice/record audit table with live variance math and HITL Approve/Flag tool callbacks.
  - `sql-grid`: Sortable, searchable cohort/data grid with SVG trend sparklines and row drill-down callbacks.
  - `calendar-picker`: Timezone-aware appointment slot matrix with live availability updates and booking callbacks.
  - `diff-reviewer`: Expandable code diff hunks with inline review comments and Approve/Request-Changes callbacks.
  - `chart-pareto`: Interactive SVG bar and cumulative percentage Pareto chart with threshold filtering and drill-down actions.
  - `table-editor`: Generic schema-driven editable form and record table generator for arbitrary JSON Schemas.

### 4.5 Stateful MCP Server Kit and Examples (`examples/`)
- Four complete domain MCP App servers (`finops-invoice`, `postgres-cohort`, `appointment-scheduler`, `pr-security-diff`) implementing `tools/list`, `resources/list`, `resources/read`, and stateful `tools/call` mutations.
- Shared server registry used by both the standalone examples and `apps/web/app/api/mcp`.

### 4.6 CLI (`apps/cli`)
- `mcpui compile <schema.json>`: Compiles a JSON Schema (and optional payload/manifest) into a single-file `ui://` HTML bundle.
- `mcpui audit <target.html|manifest.json>`: Audits CSP compliance, bundle size (raw and gzipped), and protocol capability declarations.
- `mcpui preview <bundle.html>`: Starts a local sandboxed host preview server with theme switching and RPC logging.
- `mcpui inspect <endpoint-url>`: Queries a live HTTP MCP server and lists `ui://` tools, resources, and permissions.

## 5. Dual Deployment Strategy: NPM Packages and Vercel Live Host Studio

### 5.1 Vercel Live Host Studio (`apps/web`)
Next.js App Router + React 19 studio deployed on Vercel with zero mocked behavior:
1. **5 Live Built-In Interactive `ui://` MCP Apps**:
   - FinOps 3-Way Invoice Audit (`audit_vendor_invoice`)
   - Postgres Cohort Explorer (`explore_retention_cohorts`)
   - Multi-Slot Appointment Scheduler (`schedule_review_slot`)
   - PR Security Diff Reviewer (`review_pr_security_diff`)
   - Custom Schema Widget Builder (`build_custom_widget`)
2. **Real-Time Host Environment Switcher**:
   - Themes: **Dark Tech**, **Editorial Light**, **High-Contrast Slate**
   - Viewport Simulator: **Desktop Fluid**, **Tablet 768px**, **Mobile 375px**
   - All mounted sandboxed iframes re-theme and resize in place over `postMessage`.
3. **Live Wire RPC and Security Inspector**:
   - Inspects every `ui/initialize`, `ui/tool-input`, `ui/tool-result`, `ui/size-change`, `ui/call-tool`, `ui/message`, `ui/open-link`, and `ui/host-context-changed` frame.
   - Interactive Security Probe Bench executing live attacks against `<McpAppFrame />` (`-32003`, `-32004`, `-32005`) plus in-iframe Sandbox Isolation verification (`document.cookie` and `window.parent.document` inaccessible).

### 5.2 Responsive and Accessibility Guarantees
- Verified across `320px`, `375px`, `768px`, `1024px`, `1440px`, and `1920px` viewports with zero horizontal overflow.
- `white-space: nowrap; flex-shrink: 0;` enforced on all buttons, tabs, badges, and triggers.
- Full keyboard navigation, focus rings, and WCAG 2.1 AA contrast verified via `accesslumens` and Playwright E2E.

## 6. Directory Structure

```text
B:\workgit\mcpui\
├── packages/
│   ├── protocol/                    # ui:// spec types, JSON-RPC messages, Zod schemas, CSP & security guards
│   ├── sdk/                         # Browser widget runtime & host CSS token sync
│   ├── compiler/                    # Schema-to-HTML single-file MCP App generator & bundle auditor
│   └── host-bridge/                 # React 19 <McpAppFrame /> sandboxed iframe + security telemetry
├── examples/                        # Stateful domain MCP App servers (FinOps, SQL, Booking, PR Diff)
├── apps/
│   ├── cli/                         # `mcpui` CLI (`compile`, `audit`, `preview`, `inspect`)
│   └── web/                         # Vercel Next.js App Router live host simulator + builder
├── docs/                            # Protocol spec, security model, compiler guide, ADRs
├── tests/                           # Vitest protocol/security/compiler unit tests + Playwright E2E
├── .github/workflows/ci.yml
├── vercel.json
├── package.json
├── ARCHITECTURE.md
├── README.md
└── MASTER_PLAN.md
```

## 7. Implementation and Verification Roadmap

1. **Phase 1: Repository, Plan and Protocol Foundation**: Initialize git and GitHub repository (`alexandrmotologa/mcpui`), configure npm workspaces, and implement `@mtlg/mcpui-protocol` with Zod schemas, security guards, and CSP builder.
2. **Phase 2: Client SDK and Sandboxed Host Bridge**: Implement `@mtlg/mcpui-sdk` inline runtime and React 19 `<McpAppFrame />` (`@mtlg/mcpui-host-bridge`) with strict `sandbox="allow-scripts"`, cryptographic nonce validation, and live security telemetry.
3. **Phase 3: Schema-to-Widget Compiler**: Implement `@mtlg/mcpui-compiler` supporting all 6 widget archetypes plus `auto` layout inference, gzip budget tracking, and static security auditing.
4. **Phase 4: Stateful Examples and CLI**: Package the 4 domain MCP App servers in `examples/` and build the `mcpui` CLI (`compile`, `audit`, `preview`, `inspect`).
5. **Phase 5: Vercel Live Host Studio (`apps/web`)**: Build the Next.js App Router host chat simulator, live theme/viewport switcher, JSON-RPC wire inspector, security probe bench, and Custom Schema Widget Builder.
6. **Phase 6: Documentation and Automated Test Suites**: Write humanized `README.md`, `ARCHITECTURE.md`, and `/docs/` guides, and complete Vitest + Playwright E2E verification across `320px` to `1920px`.
7. **Phase 7: Live Verification and Deployment**: Verify production build, run full test suites and accessibility checks, and push to GitHub (visual screenshot/GIF assets deferred to final dedicated step).
