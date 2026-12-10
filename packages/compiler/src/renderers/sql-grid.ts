import { escapeHtml, wrapWidgetHtml } from '../shared-shell.js';
import type { CompileWidgetOptions } from '../types.js';

export function renderSqlGridWidget(opts: CompileWidgetOptions): string {
  const title = opts.title ?? 'Postgres Cohort Explorer';
  const primaryTool = opts.actionTool ?? 'query_cohort_breakdown';

  const bodyHtml = `
    <div class="mcp-header">
      <div class="mcp-title-wrap">
        <h1 class="mcp-title" id="sql-title">${escapeHtml(title)}</h1>
        <p class="mcp-subtitle" id="sql-query">SELECT cohort, segment, mrr, d30_retention FROM analytics.cohorts</p>
      </div>
      <span class="mcp-badge" id="sql-count">0 rows</span>
    </div>
    <div class="mcp-status-banner">
      <input id="sql-search" class="mcp-input" style="flex:1;min-width:140px;" type="search" placeholder="Filter cohort or plan tier" aria-label="Filter cohorts" />
      <div class="mcp-actions">
        <select id="sql-segment" class="mcp-select" aria-label="Filter segment">
          <option value="all">All segments</option>
          <option value="Enterprise">Enterprise</option>
          <option value="Pro">Pro</option>
          <option value="Self-Serve">Self-Serve</option>
        </select>
        <button id="btn-refresh-sql" type="button" class="mcp-btn mcp-btn-primary">Run Query</button>
      </div>
    </div>
    <div class="mcp-table-wrap">
      <table class="mcp-table" aria-label="Cohort metrics">
        <thead>
          <tr>
            <th><button type="button" class="mcp-btn" style="min-height:24px;padding:0 6px;" data-sort="cohort">Cohort</button></th>
            <th>Segment</th>
            <th class="mcp-num"><button type="button" class="mcp-btn" style="min-height:24px;padding:0 6px;" data-sort="accounts">Accounts</button></th>
            <th class="mcp-num"><button type="button" class="mcp-btn" style="min-height:24px;padding:0 6px;" data-sort="mrr">MRR</button></th>
            <th class="mcp-num"><button type="button" class="mcp-btn" style="min-height:24px;padding:0 6px;" data-sort="d30Retention">D30 Retention</button></th>
            <th>7-Wk Trend</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody id="sql-rows"></tbody>
      </table>
    </div>
    <div class="mcp-footer">
      <span id="sql-feedback">Click a column header to sort or drill into a cohort.</span>
      <div class="mcp-actions">
        <button id="btn-attach-sql" type="button" class="mcp-btn">Attach to Prompt</button>
        <button id="btn-share-sql" type="button" class="mcp-btn">Send Top Cohort to Chat</button>
      </div>
    </div>
  `;

  const widgetScript = `
    var cfg = window.__MCPUI_WIDGET_CONFIG__;
    var state = JSON.parse(JSON.stringify(cfg.initialPayload || {}));
    var sortKey = 'mrr';
    var sortDir = -1;

    function buildSparklineSvg(points) {
      var arr = Array.isArray(points) && points.length > 1 ? points : [70, 74, 72, 78, 81];
      var min = Math.min.apply(null, arr);
      var max = Math.max.apply(null, arr);
      var span = Math.max(1, max - min);
      var w = 84;
      var h = 22;
      var coords = arr.map(function (v, idx) {
        var x = Math.round((idx / (arr.length - 1)) * (w - 4)) + 2;
        var y = Math.round(h - 3 - ((v - min) / span) * (h - 6));
        return x + ',' + y;
      }).join(' ');
      return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true">' +
        '<polyline fill="none" stroke="var(--mcp-accent)" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" points="' + coords + '" />' +
        '</svg>';
    }

    function getFilteredRows() {
      var rows = Array.isArray(state.rows) ? state.rows.slice() : [];
      var q = (document.getElementById('sql-search').value || '').toLowerCase().trim();
      var seg = document.getElementById('sql-segment').value;
      var filtered = rows.filter(function (r) {
        if (seg !== 'all' && r.segment !== seg) return false;
        if (!q) return true;
        return String(r.cohort || '').toLowerCase().indexOf(q) !== -1 ||
          String(r.segment || '').toLowerCase().indexOf(q) !== -1;
      });
      filtered.sort(function (a, b) {
        var av = a[sortKey];
        var bv = b[sortKey];
        if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * sortDir;
        return String(av || '').localeCompare(String(bv || '')) * sortDir;
      });
      return filtered;
    }

    function render() {
      var rows = getFilteredRows();
      document.getElementById('sql-count').textContent = rows.length + ' cohorts';
      if (state.sql) document.getElementById('sql-query').textContent = state.sql;
      var tbody = document.getElementById('sql-rows');
      tbody.innerHTML = '';

      rows.forEach(function (row) {
        var tr = document.createElement('tr');

        var tdCohort = document.createElement('td');
        tdCohort.className = 'mcp-mono';
        tdCohort.textContent = String(row.cohort || '');

        var tdSeg = document.createElement('td');
        var badge = document.createElement('span');
        badge.className = 'mcp-badge';
        badge.textContent = String(row.segment || 'General');
        tdSeg.appendChild(badge);

        var tdAcc = document.createElement('td');
        tdAcc.className = 'mcp-num';
        tdAcc.textContent = String(row.accounts || 0);

        var tdMrr = document.createElement('td');
        tdMrr.className = 'mcp-num';
        tdMrr.textContent = '$' + Number(row.mrr || 0).toLocaleString('en-US');

        var tdRet = document.createElement('td');
        tdRet.className = 'mcp-num';
        var ret = Number(row.d30Retention || 0);
        tdRet.style.color = ret >= 85 ? 'var(--mcp-success)' : (ret >= 70 ? 'var(--mcp-accent)' : 'var(--mcp-warning)');
        tdRet.textContent = ret.toFixed(1) + '%';

        var tdSpark = document.createElement('td');
        tdSpark.innerHTML = buildSparklineSvg(row.trend);

        var tdAct = document.createElement('td');
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mcp-btn';
        btn.textContent = 'Drill Down';
        btn.addEventListener('click', function () {
          document.getElementById('sql-feedback').textContent = 'Querying breakdown for ' + row.cohort + '...';
          app.callTool(cfg.primaryTool, {
            cohort: row.cohort,
            segment: row.segment
          }).then(function (res) {
            if (res && res.content && res.content[0]) {
              document.getElementById('sql-feedback').textContent = res.content[0].text;
            }
          }).catch(function (err) {
            document.getElementById('sql-feedback').textContent = 'Error: ' + err.message;
          });
        });
        tdAct.appendChild(btn);

        tr.appendChild(tdCohort);
        tr.appendChild(tdSeg);
        tr.appendChild(tdAcc);
        tr.appendChild(tdMrr);
        tr.appendChild(tdRet);
        tr.appendChild(tdSpark);
        tr.appendChild(tdAct);
        tbody.appendChild(tr);
      });

      if (window.__mcpAppInstance) window.__mcpAppInstance.emitSize();
    }

    var app = window.mcpui.createApp({ name: cfg.appName, version: '0.1.0' }, {
      onToolResult: function (res) {
        if (res && res.structuredContent) {
          state = JSON.parse(JSON.stringify(res.structuredContent));
          render();
        }
      },
      onSandboxProbeResult: renderSandboxProbe
    });
    window.__mcpAppInstance = app;

    document.getElementById('sql-search').addEventListener('input', render);
    document.getElementById('sql-segment').addEventListener('change', render);
    document.querySelectorAll('[data-sort]').forEach(function (el) {
      el.addEventListener('click', function () {
        var key = el.getAttribute('data-sort');
        if (sortKey === key) sortDir *= -1;
        else { sortKey = key; sortDir = -1; }
        render();
      });
    });

    document.getElementById('btn-refresh-sql').addEventListener('click', function () {
      var seg = document.getElementById('sql-segment').value;
      document.getElementById('sql-feedback').textContent = 'Executing Postgres query...';
      app.callTool(cfg.primaryTool, { segment: seg }).then(function (res) {
        if (res && res.structuredContent && Array.isArray(res.structuredContent.rows)) {
          state = JSON.parse(JSON.stringify(res.structuredContent));
          render();
        }
        if (res && res.content && res.content[0]) {
          document.getElementById('sql-feedback').textContent = res.content[0].text;
        }
      }).catch(function (err) {
        document.getElementById('sql-feedback').textContent = 'Error: ' + err.message;
      });
    });

    document.getElementById('btn-attach-sql').addEventListener('click', function () {
      var rows = getFilteredRows();
      var top = rows[0];
      if (!top) return;
      app.updateModelContext([
        {
          type: 'text',
          label: 'Cohort ' + top.cohort,
          text: 'Filtered cohort ' + top.cohort + ' (' + top.segment + '): ' + top.accounts + ' accounts, $' + Number(top.mrr).toLocaleString('en-US') + ' MRR, ' + top.d30Retention + '% D30 retention.'
        }
      ]).then(function () {
        document.getElementById('sql-feedback').textContent = 'Attached ' + top.cohort + ' to next chat prompt.';
      });
    });

    document.getElementById('btn-share-sql').addEventListener('click', function () {
      var rows = getFilteredRows();
      var top = rows[0];
      if (!top) return;
      app.sendMessage('Top filtered cohort is ' + top.cohort + ' (' + top.segment + ') with $' + Number(top.mrr).toLocaleString('en-US') + ' MRR and ' + top.d30Retention + '% D30 retention.');
    });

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
