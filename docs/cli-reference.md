# CLI Reference (`mcpui`)

The `mcpui` CLI scaffolds projects, compiles JSON Schemas into standalone `ui://` HTML bundles, audits security invariants, previews widgets locally, serves compiled bundles over HTTP JSON-RPC, and inspects remote MCP servers.

## Commands

### `mcpui init [dir]`
Scaffolds a starter MCP App directory containing `schema.json`, `payload.json`, `widget.mcpui.html`, `server.mjs`, and `package.json`.

Options:
- `--name <appName>`: Widget and package name
- `--layout <type>`: Target layout archetype (defaults to `auto`)

Example:
```bash
npx mcpui init ./invoice-app --name invoice-app --layout approval-card
```

### `mcpui compile <schema.json>`
Compiles a JSON Schema (and optional sample payload) into a single-file `text/html;profile=mcp-app` bundle.

Options:
- `--layout <type>`: `auto` (default), `approval-card`, `sql-grid`, `calendar-picker`, `diff-reviewer`, `chart-pareto`, or `table-editor`
- `--payload <file.json>`: Optional structured payload embedded for immediate preview
- `--out <file.html>`: Output HTML file path
- `--name <name>`: Widget application name
- `--uri <ui://...>`: Resource URI recorded in bundle metadata
- `--tool <toolName>`: Primary tool name used by `ui/call-tool`
- `--watch`: Recompile automatically when the schema file changes

Example:
```bash
npx mcpui compile examples/schemas/invoice-audit.json --layout approval-card --out dist/invoice.html
```

### `mcpui audit <bundle.html>`
Runs static security and size checks on an HTML MCP App bundle:
- Zero external script or stylesheet CDNs
- No `eval`, `new Function`, or `document.write`
- No `allow-same-origin` strings
- Presence of the `mcpui-bridge/v1` `ui/initialize` handshake
- Raw size under 10 MiB and compiled gzipped size under 35 KB

### `mcpui preview <bundle.html> [--port 4173]`
Starts a local HTTP server hosting the widget inside `<iframe sandbox="allow-scripts">` with a Dark Tech / Editorial Light switcher and live `postMessage` JSON-RPC logger.

### `mcpui serve <bundle.html> [--port 4180]`
Starts a standalone HTTP JSON-RPC 2.0 MCP server (`initialize`, `tools/list`, `resources/list`, `resources/read`, `tools/call`) exposing the compiled HTML widget. You can connect directly to it from `mcpui` Host Studio or `mcp-studio`.

Options:
- `--port <number>`: Listening port (defaults to `4180`)
- `--uri <ui://...>`: Resource URI for `resources/read`
- `--tool <toolName>`: App-visible callback tool name

### `mcpui inspect <http-mcp-endpoint>`
Calls `tools/list` and `resources/list` against an HTTP JSON-RPC MCP server and prints every `ui://` resource URI, tool visibility, and `permissions` list.
