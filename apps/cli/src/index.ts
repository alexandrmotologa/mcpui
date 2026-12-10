import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, resolve, basename } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  auditWidgetBundle,
  compileSchemaToWidget,
  type WidgetLayout,
} from '@mtlg/mcpui-compiler';
import {
  HOST_THEME_PRESETS,
  MCPUI_BRIDGE_CHANNEL,
  MCPUI_PROTOCOL_VERSION,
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

export async function main(argv: string[]): Promise<number> {
  const parsed = parseCliArgs(argv);
  switch (parsed.command) {
    case 'compile':
      return runCompileCommand(parsed);
    case 'audit':
      return runAuditCommand(parsed);
    case 'preview':
      return runPreviewCommand(parsed);
    case 'inspect':
      return runInspectCommand(parsed);
    case 'help':
    default:
      console.log(`mcpui CLI
Commands:
  mcpui compile <schema.json> [--layout auto] [--out bundle.html] [--payload data.json]
  mcpui audit <bundle.html>
  mcpui preview <bundle.html> [--port 4173]
  mcpui inspect <http-mcp-endpoint>`);
      return 0;
  }
}
