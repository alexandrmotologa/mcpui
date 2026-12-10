import { MCP_APP_MIME_TYPE } from '@mtlg/mcpui-protocol';
import { auditWidgetBundle, measureBytes, measureGzipBytesSync } from './audit.js';
import { inferWidgetLayout } from './infer.js';
import { renderApprovalCardWidget } from './renderers/approval-card.js';
import { renderCalendarPickerWidget } from './renderers/calendar-picker.js';
import { renderChartParetoWidget } from './renderers/chart-pareto.js';
import { renderDiffReviewerWidget } from './renderers/diff-reviewer.js';
import { renderSqlGridWidget } from './renderers/sql-grid.js';
import { renderTableEditorWidget } from './renderers/table-editor.js';
import type { CompileWidgetOptions, CompiledWidgetResult, ResolvedWidgetLayout } from './types.js';

function renderByLayout(layout: ResolvedWidgetLayout, opts: CompileWidgetOptions): string {
  switch (layout) {
    case 'approval-card':
      return renderApprovalCardWidget(opts);
    case 'sql-grid':
      return renderSqlGridWidget(opts);
    case 'calendar-picker':
      return renderCalendarPickerWidget(opts);
    case 'diff-reviewer':
      return renderDiffReviewerWidget(opts);
    case 'chart-pareto':
      return renderChartParetoWidget(opts);
    case 'table-editor':
    default:
      return renderTableEditorWidget(opts);
  }
}

/**
 * Compiles any JSON Schema + optional sample payload into a self-contained, zero-CDN
 * single-file HTML MCP App (`text/html;profile=mcp-app`).
 */
export function compileSchemaToWidget(options: CompileWidgetOptions): CompiledWidgetResult {
  const layout = inferWidgetLayout(options.schema, options.initialPayload, options.layout ?? 'auto');
  const html = renderByLayout(layout, options);
  const rawBytes = measureBytes(html);
  const gzipBytes = measureGzipBytesSync(html);
  const audit = auditWidgetBundle(html, gzipBytes);

  const derivedPermissions = new Set<string>(options.permissions ?? []);
  if (options.actionTool) derivedPermissions.add(`call-tool:${options.actionTool}`);
  if (options.secondaryActionTool) derivedPermissions.add(`call-tool:${options.secondaryActionTool}`);
  if (derivedPermissions.size === 0) {
    derivedPermissions.add('call-tool:submit_schema_payload');
  }

  return {
    appName: options.appName,
    resourceUri: options.resourceUri,
    layout,
    html,
    rawBytes,
    gzipBytes,
    mimeType: MCP_APP_MIME_TYPE,
    permissions: Array.from(derivedPermissions),
    audit,
  };
}

export function exportMcpToolSnippet(options: {
  toolName: string;
  description: string;
  resourceUri: string;
  permissions: string[];
  schema: Record<string, unknown>;
}): string {
  return `// Register MCP Tool + ui:// Resource
export const ${options.toolName}Definition = {
  name: ${JSON.stringify(options.toolName)},
  description: ${JSON.stringify(options.description)},
  inputSchema: ${JSON.stringify(options.schema, null, 2)},
  _meta: {
    ui: {
      resourceUri: ${JSON.stringify(options.resourceUri)},
      visibility: ['model', 'app'],
      permissions: ${JSON.stringify(options.permissions)},
      prefersBorder: true,
    },
  },
};
`;
}

/**
 * Generates a standalone Node.js 20+ HTTP JSON-RPC 2.0 MCP Server serving the compiled ui:// HTML bundle.
 */
export function exportRunnableServerSnippet(options: {
  appName: string;
  toolName: string;
  description: string;
  resourceUri: string;
  permissions: string[];
  schema: Record<string, unknown>;
  initialPayload: Record<string, unknown>;
  compiledHtml: string;
}): string {
  const safeVar = options.appName.replace(/[^a-zA-Z0-9_]/g, '_') || 'custom_app';
  const entryTool = `open_${safeVar}`;
  return `// Standalone Runnable MCP App Server (Node 20+)
// Run: node ${options.appName}-server.mjs
import { createServer } from 'node:http';

const PORT = Number(process.env.PORT || 4180);
const RESOURCE_URI = ${JSON.stringify(options.resourceUri)};
const WIDGET_HTML = ${JSON.stringify(options.compiledHtml)};
let latestPayload = ${JSON.stringify(options.initialPayload, null, 2)};

const TOOLS = [
  {
    name: ${JSON.stringify(entryTool)},
    description: ${JSON.stringify(options.description)},
    inputSchema: ${JSON.stringify(options.schema, null, 2)},
    _meta: {
      ui: {
        resourceUri: RESOURCE_URI,
        visibility: ['model', 'app'],
        permissions: ${JSON.stringify(options.permissions)},
        prefersBorder: true,
      },
    },
  },
  {
    name: ${JSON.stringify(options.toolName)},
    description: 'Receives structured callbacks from the mounted widget',
    inputSchema: ${JSON.stringify(options.schema, null, 2)},
    _meta: { ui: { visibility: ['app'] } },
  },
];

const server = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  if (req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ server: ${JSON.stringify(options.appName)}, tools: TOOLS }));
    return;
  }
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    const rpc = JSON.parse(raw || '{}');
    const id = rpc.id ?? null;
    if (rpc.method === 'initialize') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id, result: { protocolVersion: '2025-11-21', serverInfo: { name: ${JSON.stringify(options.appName)}, version: '0.1.0' }, capabilities: { tools: {}, resources: {} } } }));
      return;
    }
    if (rpc.method === 'tools/list') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id, result: { tools: TOOLS } }));
      return;
    }
    if (rpc.method === 'resources/list') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id, result: { resources: [{ uri: RESOURCE_URI, name: ${JSON.stringify(options.appName)}, mimeType: 'text/html;profile=mcp-app' }] } }));
      return;
    }
    if (rpc.method === 'resources/read' && rpc.params?.uri === RESOURCE_URI) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id, result: { contents: [{ uri: RESOURCE_URI, mimeType: 'text/html;profile=mcp-app', text: WIDGET_HTML }] } }));
      return;
    }
    if (rpc.method === 'tools/call') {
      const name = rpc.params?.name;
      if (name === ${JSON.stringify(entryTool)}) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'Mounted ' + RESOURCE_URI }], structuredContent: latestPayload, _meta: { ui: { resourceUri: RESOURCE_URI } } } }));
        return;
      }
      if (name === ${JSON.stringify(options.toolName)}) {
        latestPayload = rpc.params?.arguments || latestPayload;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'Saved callback payload for ' + name }], structuredContent: latestPayload } }));
        return;
      }
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method or tool not found' } }));
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('MCP App server listening at http://127.0.0.1:' + PORT);
});
`;
}
