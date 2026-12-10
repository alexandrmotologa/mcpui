import { escapeHtml, wrapWidgetHtml } from '../shared-shell.js';
import type { CompileWidgetOptions } from '../types.js';

export function renderChartParetoWidget(opts: CompileWidgetOptions): string {
  const title = opts.title ?? 'Pareto Breakdown';
  const primaryTool = opts.actionTool ?? 'inspect_category';

  const bodyHtml = `
    <div class="mcp-header">
      <div class="mcp-title-wrap">
        <h1 class="mcp-title">${escapeHtml(title)}</h1>
        <p class="mcp-subtitle" id="pareto-sub">Distribution and cumulative share</p>
      </div>
      <div class="mcp-actions">
        <label for="pareto-cutoff" style="font-size:11px;color:var(--mcp-muted);">Cutoff</label>
        <select id="pareto-cutoff" class="mcp-select">
          <option value="100">All (100%)</option>
          <option value="80">Vital 80%</option>
        </select>
      </div>
    </div>
    <div id="pareto-svg-wrap" style="border:1px solid var(--mcp-border);border-radius:8px;padding:10px;background:var(--mcp-bg);overflow-x:auto;"></div>
    <div class="mcp-table-wrap">
      <table class="mcp-table" aria-label="Pareto categories">
        <thead>
          <tr>
            <th>Category</th>
            <th class="mcp-num">Count</th>
            <th class="mcp-num">Cumulative %</th>
            <th>Inspect</th>
          </tr>
        </thead>
        <tbody id="pareto-rows"></tbody>
      </table>
    </div>
    <div class="mcp-footer">
      <span id="pareto-feedback">Click Inspect on any bar category to dispatch a tool callback.</span>
    </div>
  `;

  const widgetScript = `
    var cfg = window.__MCPUI_WIDGET_CONFIG__;
    var state = JSON.parse(JSON.stringify(cfg.initialPayload || {}));

    function getRows() {
      var cats = Array.isArray(state.categories) ? state.categories.slice() : (Array.isArray(state.buckets) ? state.buckets.slice() : []);
      cats.sort(function (a, b) { return Number(b.value || b.count || 0) - Number(a.value || a.count || 0); });
      var total = cats.reduce(function (acc, c) { return acc + Number(c.value || c.count || 0); }, 0) || 1;
      var running = 0;
      return cats.map(function (c) {
        var val = Number(c.value || c.count || 0);
        running += val;
        return {
          name: String(c.name || c.label || 'Item'),
          value: val,
          cumPct: (running / total) * 100
        };
      });
    }

    function render() {
      var cutoff = Number(document.getElementById('pareto-cutoff').value || 100);
      var rows = getRows().filter(function (r, idx) { return cutoff === 100 || idx === 0 || r.cumPct <= cutoff + 15; });
      var maxVal = Math.max(1, rows.reduce(function (m, r) { return Math.max(m, r.value); }, 0));

      var w = Math.max(360, rows.length * 76);
      var h = 150;
      var padB = 26;
      var padT = 16;
      var plotH = h - padB - padT;
      var bars = '';
      var linePts = [];

      rows.forEach(function (r, idx) {
        var x = 18 + idx * 72;
        var bh = Math.max(4, Math.round((r.value / maxVal) * plotH));
        var y = padT + (plotH - bh);
        bars += '<rect x="' + x + '" y="' + y + '" width="42" height="' + bh + '" rx="4" fill="var(--mcp-accent)" opacity="0.88" />';
        bars += '<text x="' + (x + 21) + '" y="' + (h - 8) + '" text-anchor="middle" fill="var(--mcp-muted)" font-size="10">' + r.name.slice(0, 10) + '</text>';
        var ly = Math.round(padT + (1 - r.cumPct / 100) * plotH);
        linePts.push((x + 21) + ',' + ly);
      });

      document.getElementById('pareto-svg-wrap').innerHTML =
        '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Pareto chart">' +
        bars +
        (linePts.length > 1 ? '<polyline fill="none" stroke="var(--mcp-warning)" stroke-width="2" points="' + linePts.join(' ') + '" />' : '') +
        '</svg>';

      var tbody = document.getElementById('pareto-rows');
      tbody.innerHTML = '';
      rows.forEach(function (r) {
        var tr = document.createElement('tr');
        var td1 = document.createElement('td'); td1.textContent = r.name;
        var td2 = document.createElement('td'); td2.className = 'mcp-num'; td2.textContent = String(r.value);
        var td3 = document.createElement('td'); td3.className = 'mcp-num'; td3.textContent = r.cumPct.toFixed(1) + '%';
        var td4 = document.createElement('td');
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mcp-btn';
        btn.textContent = 'Inspect';
        btn.addEventListener('click', function () {
          app.callTool(cfg.primaryTool, { category: r.name, value: r.value }).then(function (res) {
            document.getElementById('pareto-feedback').textContent = (res && res.content && res.content[0]) ? res.content[0].text : ('Inspected ' + r.name);
          }).catch(function (err) {
            document.getElementById('pareto-feedback').textContent = 'Error: ' + err.message;
          });
        });
        td4.appendChild(btn);
        tr.appendChild(td1); tr.appendChild(td2); tr.appendChild(td3); tr.appendChild(td4);
        tbody.appendChild(tr);
      });

      if (window.__mcpAppInstance) window.__mcpAppInstance.emitSize();
    }

    var app = window.mcpui.createApp({ name: cfg.appName, version: '0.1.0' }, {
      onToolResult: function (res) {
        if (res && res.structuredContent) { state = JSON.parse(JSON.stringify(res.structuredContent)); render(); }
      },
      onSandboxProbeResult: renderSandboxProbe
    });
    window.__mcpAppInstance = app;
    document.getElementById('pareto-cutoff').addEventListener('change', render);
    render();
    app.connect();
  `;

  return wrapWidgetHtml({
    title,
    bodyHtml,
    widgetScript,
    initialConfig: {
      appName: opts.appName,
      title,
      primaryTool,
      initialPayload: opts.initialPayload ?? {},
    },
  });
}
