import { readFileSync, writeFileSync, mkdirSync, watch } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, resolve, basename } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  auditWidgetBundle,
  compileSchemaToWidget,
  exportRunnableServerSnippet,
  type WidgetLayout,
} from '@mtlg/mcpui-compiler';
import {
  HOST_THEME_PRESETS,
  MCPUI_BRIDGE_CHANNEL,
  MCPUI_PROTOCOL_VERSION,
  MCP_APP_MIME_TYPE,
  generateSessionNonce,
  injectHardenedHead,
  normalizeToolUiMeta,
  type McpToolDefinition,
} from '@mtlg/mcpui-protocol';

export interface ParsedArgs {
  command: string;
  positional: string[];
  flags: Record<string, string | boolean>;
}

export function parseCliArgs(argv: string[]): ParsedArgs {
  const [command = 'help', ...rest] = argv;
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = rest[i + 1];
      if (next && !next.startsWith('--')) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(token);
    }
  }

  return { command, positional, flags };
}

export function runCompileCommand(args: ParsedArgs): number {
  const schemaPath = args.positional[0];
  if (!schemaPath) {
    console.error('Usage: mcpui compile <schema.json> [--layout auto] [--out widget.html] [--payload data.json]');
    return 1;
  }

  const resolvedSchema = resolve(schemaPath);
  const schema = JSON.parse(readFileSync(resolvedSchema, 'utf8')) as Record<string, unknown>;
  const payloadFlag = typeof args.flags.payload === 'string' ? args.flags.payload : undefined;
  const initialPayload = payloadFlag
    ? (JSON.parse(readFileSync(resolve(payloadFlag), 'utf8')) as Record<string, unknown>)
    : undefined;

  const layout = (typeof args.flags.layout === 'string' ? args.flags.layout : 'auto') as WidgetLayout;
  const appName =
    typeof args.flags.name === 'string'
      ? args.flags.name
      : basename(resolvedSchema, '.json');
  const resourceUri =
    typeof args.flags.uri === 'string' ? args.flags.uri : `ui://compiled/${appName}`;
  const actionTool =
    typeof args.flags.tool === 'string' ? args.flags.tool : 'submit_schema_payload';

  const compiled = compileSchemaToWidget({
    appName,
    title: typeof schema.title === 'string' ? schema.title : appName,
    resourceUri,
    layout,
    schema,
    initialPayload,
    actionTool,
  });

  const exactGzip = gzipSync(Buffer.from(compiled.html, 'utf8')).byteLength;
  const outPath =
    typeof args.flags.out === 'string'
      ? resolve(args.flags.out)
      : resolve(`${appName}.mcpui.html`);

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, compiled.html, 'utf8');

  console.log(`Compiled ${appName} (${compiled.layout}) -> ${outPath}`);
  console.log(`URI: ${compiled.resourceUri} | MIME: ${compiled.mimeType}`);
  console.log(`Size: ${compiled.rawBytes} B raw / ${exactGzip} B gzipped`);
  console.log(`Audit: ${compiled.audit.passed ? 'PASS' : 'FAIL'}`);

  if (args.flags.watch) {
    console.log(`Watching ${resolvedSchema} for changes...`);
    let timer: ReturnType<typeof setTimeout> | null = null;
    watch(resolvedSchema, () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        try {
          const nextSchema = JSON.parse(readFileSync(resolvedSchema, 'utf8')) as Record<string, unknown>;
          const nextCompiled = compileSchemaToWidget({
            appName,
            title: typeof nextSchema.title === 'string' ? nextSchema.title : appName,
            resourceUri,
            layout,
            schema: nextSchema,
            initialPayload,
            actionTool,
          });
          writeFileSync(outPath, nextCompiled.html, 'utf8');
          const nextGzip = gzipSync(Buffer.from(nextCompiled.html, 'utf8')).byteLength;
          console.log(`[watch] Recompiled ${outPath} (${nextGzip} B gzipped, audit=${nextCompiled.audit.passed ? 'PASS' : 'FAIL'})`);
        } catch (err) {
          console.error(`[watch] Error: ${err instanceof Error ? err.message : String(err)}`);
        }
      }, 120);
    });
  }

  return compiled.audit.passed ? 0 : 1;
}

export function runAuditCommand(args: ParsedArgs): number {
  const targetPath = args.positional[0];
  if (!targetPath) {
    console.error('Usage: mcpui audit <bundle.html>');
    return 1;
  }

  const html = readFileSync(resolve(targetPath), 'utf8');
  const exactGzip = gzipSync(Buffer.from(html, 'utf8')).byteLength;
  const report = auditWidgetBundle(html, exactGzip);

  console.log(`Audit target: ${resolve(targetPath)}`);
  console.log(`Bundle size: ${report.rawBytes} B raw / ${report.gzipBytes} B gzipped`);
  for (const check of report.checks) {
    console.log(`[${check.passed ? 'PASS' : 'FAIL'}] ${check.label} - ${check.detail}`);
  }
  return report.passed ? 0 : 1;
}

export function runPreviewCommand(args: ParsedArgs): number {
  const targetPath = args.positional[0];
  if (!targetPath) {
    console.error('Usage: mcpui preview <bundle.html> [--port 4173]');
    return 1;
  }

  const rawHtml = readFileSync(resolve(targetPath), 'utf8');
  const port = typeof args.flags.port === 'string' ? Number(args.flags.port) : 4173;
  const nonce = generateSessionNonce();
  const darkVars = HOST_THEME_PRESETS['dark-tech'];
  const hardened = injectHardenedHead(rawHtml, {
    nonce,
    resourceUri: 'ui://cli/preview',
    initialThemeCss: darkVars,
  });

  const hostPage = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>mcpui CLI Preview Host</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #070a12; color: #f8fafc; padding: 16px; }
    .bar { display: flex; gap: 10px; align-items: center; margin-bottom: 12px; flex-wrap: wrap; }
    button { padding: 6px 12px; border-radius: 6px; border: 1px solid #24314d; background: #141d33; color: #f8fafc; cursor: pointer; }
    iframe { width: 100%; height: 520px; border: 1px solid #24314d; border-radius: 10px; background: #0d1322; }
    pre { background: #0d1322; border: 1px solid #24314d; padding: 10px; border-radius: 8px; max-height: 220px; overflow: auto; font-size: 12px; }
  </style>
</head>
<body>
  <div class="bar">
    <strong>mcpui Local Preview</strong>
    <button onclick="switchTheme('dark-tech')">Dark Tech</button>
    <button onclick="switchTheme('editorial-light')">Editorial Light</button>
  </div>
  <iframe id="frame" sandbox="allow-scripts"></iframe>
  <pre id="log">Waiting for ui/initialize...</pre>
  <script>
    var NONCE = ${JSON.stringify(nonce)};
    var CHANNEL = ${JSON.stringify(MCPUI_BRIDGE_CHANNEL)};
    var THEMES = ${JSON.stringify(HOST_THEME_PRESETS)};
    var iframe = document.getElementById('frame');
    var logEl = document.getElementById('log');
    iframe.srcdoc = ${JSON.stringify(hardened)};

    function appendLog(dir, msg) {
      logEl.textContent = '[' + new Date().toISOString() + '] ' + dir + ' ' + JSON.stringify(msg) + '\\n' + logEl.textContent;
    }

    function switchTheme(name) {
      var preset = THEMES[name];
      iframe.contentWindow.postMessage({
        channel: CHANNEL,
        nonce: NONCE,
        payload: {
          jsonrpc: '2.0',
          method: 'ui/notifications/host-context-changed',
          params: { theme: preset.__themeMode, themeName: name, styles: { variables: preset } }
        }
      }, '*');
    }

    window.addEventListener('message', function (ev) {
      if (ev.source !== iframe.contentWindow) return;
      var data = ev.data;
      if (!data || data.channel !== CHANNEL || data.nonce !== NONCE) return;
      appendLog('widget->host', data.payload);
      var p = data.payload;
      if (p.method === 'ui/initialize' && p.id) {
        iframe.contentWindow.postMessage({
          channel: CHANNEL,
          nonce: NONCE,
          payload: {
            jsonrpc: '2.0',
            id: p.id,
            result: {
              protocolVersion: ${JSON.stringify(MCPUI_PROTOCOL_VERSION)},
              hostInfo: { name: 'mcpui-cli-preview', version: '0.1.0' },
              hostCapabilities: { serverTools: { listChanged: true }, message: { supported: true }, openLinks: { supported: true } },
              hostContext: { theme: 'dark', themeName: 'dark-tech', styles: { variables: THEMES['dark-tech'] } }
            }
          }
        }, '*');
      } else if (p.method === 'ui/size-change' && p.params && p.params.height) {
        iframe.style.height = Math.max(220, Math.min(820, p.params.height)) + 'px';
      }
    });
  </script>
</body>
</html>`;

  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(hostPage);
  });

  server.listen(port, '127.0.0.1', () => {
    console.log(`mcpui preview server running at http://127.0.0.1:${port}`);
    console.log(`Serving ${resolve(targetPath)} inside sandbox="allow-scripts"`);
  });
  return 0;
}

export async function runInspectCommand(args: ParsedArgs): Promise<number> {
  const endpoint = args.positional[0];
  if (!endpoint) {
    console.error('Usage: mcpui inspect <http-mcp-endpoint>');
    return 1;
  }

  const rpc = async (method: string) => {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: method, method, params: { includeAppOnly: true } }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${endpoint}`);
    return (await res.json()) as { result?: Record<string, unknown> };
  };

  const toolsResp = await rpc('tools/list');
  const resourcesResp = await rpc('resources/list');
  const tools = (toolsResp.result?.tools ?? []) as McpToolDefinition[];
  const resources = (resourcesResp.result?.resources ?? []) as Array<{ uri: string; mimeType: string }>;

  console.log(`Endpoint: ${endpoint}`);
  console.log(`Tools (${tools.length}):`);
  for (const tool of tools) {
    const meta = normalizeToolUiMeta(tool._meta);
    console.log(
      `  - ${tool.name} | ui=${meta.resourceUri ?? 'none'} | visibility=[${meta.visibility.join(',')}] | permissions=[${meta.permissions.join(',')}]`,
    );
  }
  console.log(`UI Resources (${resources.length}):`);
  for (const r of resources) {
    console.log(`  - ${r.uri} (${r.mimeType})`);
  }
  return 0;
}

export function runInitCommand(args: ParsedArgs): number {
  const targetDir = resolve(args.positional[0] ?? 'mcpui-starter');
  const appName =
    typeof args.flags.name === 'string' ? args.flags.name : basename(targetDir);
  const layout = (typeof args.flags.layout === 'string' ? args.flags.layout : 'auto') as WidgetLayout;
  const resourceUri = `ui://local/${appName}`;
  const actionTool = 'submit_schema_payload';

  const schema: Record<string, unknown> = {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: `${appName} Workflow`,
    description: `Interactive MCP App generated for ${appName}`,
    type: 'object',
    properties: {
      service: { type: 'string', title: 'Service' },
      environment: { type: 'string', title: 'Environment', enum: ['staging', 'production'] },
      thresholdMs: { type: 'number', title: 'Latency Threshold (ms)' },
      approved: { type: 'boolean', title: 'Approved' },
    },
  };
  const payload = {
    service: appName,
    environment: 'staging',
    thresholdMs: 250,
    approved: false,
  };

  const compiled = compileSchemaToWidget({
    appName,
    title: String(schema.title),
    resourceUri,
    layout,
    schema,
    initialPayload: payload,
    actionTool,
  });

  const serverCode = exportRunnableServerSnippet({
    appName,
    toolName: actionTool,
    description: String(schema.description),
    resourceUri,
    permissions: compiled.permissions,
    schema,
    initialPayload: payload,
    compiledHtml: compiled.html,
  });

  mkdirSync(targetDir, { recursive: true });
  writeFileSync(resolve(targetDir, 'schema.json'), JSON.stringify(schema, null, 2), 'utf8');
  writeFileSync(resolve(targetDir, 'payload.json'), JSON.stringify(payload, null, 2), 'utf8');
  writeFileSync(resolve(targetDir, 'widget.mcpui.html'), compiled.html, 'utf8');
  writeFileSync(resolve(targetDir, 'server.mjs'), serverCode, 'utf8');
  writeFileSync(
    resolve(targetDir, 'package.json'),
    JSON.stringify(
      {
        name: appName,
        version: '0.1.0',
        type: 'module',
        scripts: {
          start: 'node server.mjs',
        },
      },
      null,
      2,
    ),
    'utf8',
  );

  console.log(`Initialized MCP App project in ${targetDir}`);
  console.log('Files: schema.json, payload.json, widget.mcpui.html, server.mjs, package.json');
  return 0;
}

export function runServeCommand(args: ParsedArgs): number {
  const bundlePath = args.positional[0];
  if (!bundlePath) {
    console.error('Usage: mcpui serve <bundle.html> [--port 4180] [--uri ui://served/widget] [--tool submit_schema_payload]');
    return 1;
  }

  const resolvedBundle = resolve(bundlePath);
  const html = readFileSync(resolvedBundle, 'utf8');
  const port = typeof args.flags.port === 'string' ? Number(args.flags.port) : 4180;
  const appName = basename(resolvedBundle, '.html').replace(/\.mcpui$/, '');
  const resourceUri =
    typeof args.flags.uri === 'string' ? args.flags.uri : `ui://served/${appName}`;
  const actionTool =
    typeof args.flags.tool === 'string' ? args.flags.tool : 'submit_schema_payload';
  const entryTool = `open_${appName.replace(/[^a-zA-Z0-9_]/g, '_')}`;
  let latestPayload: Record<string, unknown> = {};

  const tools = [
    {
      name: entryTool,
      description: `Opens ${appName} interactive MCP App`,
      inputSchema: { type: 'object', additionalProperties: true },
      _meta: {
        ui: {
          resourceUri,
          visibility: ['model', 'app'],
          permissions: [`call-tool:${actionTool}`],
          prefersBorder: true,
        },
      },
    },
    {
      name: actionTool,
      description: `Handles widget callbacks for ${appName}`,
      inputSchema: { type: 'object', additionalProperties: true },
      _meta: { ui: { visibility: ['app'] } },
    },
  ];

  const server = createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ server: appName, resourceUri, tools }));
      return;
    }
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      try {
        const rpc = JSON.parse(body || '{}') as {
          id?: string | number | null;
          method?: string;
          params?: Record<string, unknown>;
        };
        const id = rpc.id ?? null;
        if (rpc.method === 'initialize') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id,
              result: {
                protocolVersion: MCPUI_PROTOCOL_VERSION,
                serverInfo: { name: appName, version: '0.1.0' },
                capabilities: { tools: {}, resources: {} },
              },
            }),
          );
          return;
        }
        if (rpc.method === 'tools/list') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ jsonrpc: '2.0', id, result: { tools } }));
          return;
        }
        if (rpc.method === 'resources/list') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id,
              result: {
                resources: [{ uri: resourceUri, name: appName, mimeType: MCP_APP_MIME_TYPE }],
              },
            }),
          );
          return;
        }
        if (rpc.method === 'resources/read' && rpc.params?.uri === resourceUri) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id,
              result: {
                contents: [{ uri: resourceUri, mimeType: MCP_APP_MIME_TYPE, text: html }],
              },
            }),
          );
          return;
        }
        if (rpc.method === 'tools/call') {
          const toolName = String(rpc.params?.name ?? '');
          if (toolName === entryTool) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                jsonrpc: '2.0',
                id,
                result: {
                  content: [{ type: 'text', text: `Mounted ${resourceUri}` }],
                  structuredContent: latestPayload,
                  _meta: { ui: { resourceUri } },
                },
              }),
            );
            return;
          }
          if (toolName === actionTool) {
            latestPayload = (rpc.params?.arguments ?? {}) as Record<string, unknown>;
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                jsonrpc: '2.0',
                id,
                result: {
                  content: [{ type: 'text', text: `Processed ${actionTool}` }],
                  structuredContent: latestPayload,
                },
              }),
            );
            return;
          }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Method or tool not found: ${rpc.method}` },
          }),
        );
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: null,
            error: {
              code: -32700,
              message: err instanceof Error ? err.message : 'Invalid JSON',
            },
          }),
        );
      }
    });
  });

  server.listen(port, '127.0.0.1', () => {
    console.log(`mcpui MCP server running at http://127.0.0.1:${port}`);
    console.log(`Serving ${resourceUri} (${resolvedBundle})`);
  });
  return 0;
}

export async function main(argv: string[]): Promise<number> {
  const parsed = parseCliArgs(argv);
  switch (parsed.command) {
    case 'init':
      return runInitCommand(parsed);
    case 'compile':
      return runCompileCommand(parsed);
    case 'audit':
      return runAuditCommand(parsed);
    case 'preview':
      return runPreviewCommand(parsed);
    case 'serve':
      return runServeCommand(parsed);
    case 'inspect':
      return runInspectCommand(parsed);
    case 'help':
    default:
      console.log(`mcpui CLI
Commands:
  mcpui init [dir] [--name app] [--layout auto]
  mcpui compile <schema.json> [--layout auto] [--out bundle.html] [--payload data.json] [--watch]
  mcpui audit <bundle.html>
  mcpui preview <bundle.html> [--port 4173]
  mcpui serve <bundle.html> [--port 4180] [--uri ui://served/widget] [--tool submit_schema_payload]
  mcpui inspect <http-mcp-endpoint>`);
      return 0;
  }
}
