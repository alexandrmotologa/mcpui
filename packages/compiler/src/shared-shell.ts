import { INLINE_SDK_RUNTIME_SCRIPT } from '@mtlg/mcpui-sdk';

export function escapeInlineJson(value: unknown): string {
  return JSON.stringify(value ?? {})
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const SHARED_WIDGET_CSS = `
:root {
  color-scheme: dark;
  --mcp-bg: #070a12;
  --mcp-surface: #0d1322;
  --mcp-surface-elevated: #141d33;
  --mcp-border: #24314d;
  --mcp-text: #f8fafc;
  --mcp-muted: #94a3b8;
  --mcp-accent: #38bdf8;
  --mcp-accent-fg: #04131f;
  --mcp-success: #10b981;
  --mcp-warning: #f59e0b;
  --mcp-danger: #f87171;
  --mcp-font-sans: 'IBM Plex Sans', system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
  --mcp-font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace;
  --mcp-radius: 10px;
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: var(--mcp-surface);
  color: var(--mcp-text);
  font-family: var(--mcp-font-sans);
  font-size: 13px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
.mcp-root {
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.mcp-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--mcp-border);
}
.mcp-title-wrap {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.mcp-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--mcp-text);
  letter-spacing: -0.01em;
}
.mcp-subtitle {
  margin: 0;
  font-size: 12px;
  color: var(--mcp-muted);
}
.mcp-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.mcp-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid var(--mcp-border);
  background: var(--mcp-surface-elevated);
  color: var(--mcp-text);
  font-family: var(--mcp-font-sans);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  transition: border-color 140ms ease, opacity 140ms ease, transform 80ms ease;
}
.mcp-btn:hover:not(:disabled) { border-color: var(--mcp-accent); }
.mcp-btn:active:not(:disabled) { transform: translateY(1px); }
.mcp-btn:focus-visible { outline: 2px solid var(--mcp-accent); outline-offset: 2px; }
.mcp-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.mcp-btn-primary {
  background: var(--mcp-accent);
  color: var(--mcp-accent-fg);
  border-color: transparent;
  font-weight: 600;
}
.mcp-btn-danger {
  background: transparent;
  color: var(--mcp-danger);
  border-color: var(--mcp-danger);
}
.mcp-btn-success {
  background: var(--mcp-success);
  color: #031910;
  border-color: transparent;
  font-weight: 600;
}
.mcp-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  border: 1px solid var(--mcp-border);
  background: var(--mcp-surface-elevated);
  color: var(--mcp-text);
  white-space: nowrap;
  flex-shrink: 0;
}
.mcp-badge-ok { color: var(--mcp-success); border-color: var(--mcp-success); }
.mcp-badge-warn { color: var(--mcp-warning); border-color: var(--mcp-warning); }
.mcp-badge-danger { color: var(--mcp-danger); border-color: var(--mcp-danger); }
.mcp-table-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--mcp-border);
  border-radius: var(--mcp-radius);
}
table.mcp-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}
.mcp-table th, .mcp-table td {
  padding: 8px 10px;
  text-align: left;
  border-bottom: 1px solid var(--mcp-border);
  vertical-align: middle;
}
.mcp-table th {
  font-size: 11px;
  font-weight: 600;
  color: var(--mcp-muted);
  background: var(--mcp-surface-elevated);
  white-space: nowrap;
}
.mcp-table tr:last-child td { border-bottom: none; }
.mcp-num {
  font-family: var(--mcp-font-mono);
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}
.mcp-mono {
  font-family: var(--mcp-font-mono);
  font-variant-numeric: tabular-nums;
}
.mcp-input, .mcp-select {
  background: var(--mcp-bg);
  color: var(--mcp-text);
  border: 1px solid var(--mcp-border);
  border-radius: 6px;
  padding: 5px 8px;
  font-family: var(--mcp-font-sans);
  font-size: 12px;
  min-height: 30px;
}
.mcp-input-num {
  width: 78px;
  text-align: right;
  font-family: var(--mcp-font-mono);
  font-variant-numeric: tabular-nums;
}
.mcp-input:focus-visible, .mcp-select:focus-visible {
  outline: 2px solid var(--mcp-accent);
  outline-offset: 1px;
}
.mcp-grid-kpi {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(135px, 1fr));
  gap: 8px;
}
.mcp-kpi {
  padding: 10px;
  border: 1px solid var(--mcp-border);
  border-radius: 8px;
  background: var(--mcp-surface-elevated);
}
.mcp-kpi-label { font-size: 11px; color: var(--mcp-muted); }
.mcp-kpi-val {
  margin-top: 2px;
  font-size: 16px;
  font-weight: 600;
  font-family: var(--mcp-font-mono);
  font-variant-numeric: tabular-nums;
}
.mcp-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--mcp-border);
  font-size: 11px;
  color: var(--mcp-muted);
}
.mcp-status-banner {
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--mcp-border);
  background: var(--mcp-surface-elevated);
  font-size: 12px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.mcp-hidden { display: none !important; }
@media (max-width: 480px) {
  .mcp-root { padding: 10px; gap: 10px; }
  .mcp-status-banner > .mcp-input { min-width: 0 !important; width: 100%; flex: 1 1 100%; }
  .mcp-actions { width: 100%; justify-content: flex-start; }
}
`;

export function wrapWidgetHtml(options: {
  title: string;
  bodyHtml: string;
  extraCss?: string;
  widgetScript: string;
  initialConfig: Record<string, unknown>;
}): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(options.title)}</title>
  <style>${SHARED_WIDGET_CSS}\n${options.extraCss ?? ''}</style>
</head>
<body>
  <main id="app" class="mcp-root">
    ${options.bodyHtml}
    <div id="sandbox-probe-banner" class="mcp-status-banner mcp-hidden"></div>
  </main>
  <script>${INLINE_SDK_RUNTIME_SCRIPT}</script>
  <script>
    window.__MCPUI_WIDGET_CONFIG__ = ${escapeInlineJson(options.initialConfig)};
    function renderSandboxProbe(report) {
      var el = document.getElementById('sandbox-probe-banner');
      if (!el) return;
      el.classList.remove('mcp-hidden');
      el.innerHTML = '<span>Sandbox isolation: origin=<code>' + String(report.opaqueOrigin) + '</code> | parentDOMBlocked=<strong>' + String(report.parentDomBlocked) + '</strong> | cookiesIsolated=<strong>' + String(report.cookiesIsolated) + '</strong></span><span class="mcp-badge mcp-badge-ok">Isolated</span>';
      if (window.__mcpAppInstance) window.__mcpAppInstance.emitSize();
    }
    ${options.widgetScript}
  </script>
</body>
</html>`;
}
