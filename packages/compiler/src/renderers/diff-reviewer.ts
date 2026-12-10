import { escapeHtml, wrapWidgetHtml } from '../shared-shell.js';
import type { CompileWidgetOptions } from '../types.js';

export function renderDiffReviewerWidget(opts: CompileWidgetOptions): string {
  const title = opts.title ?? 'PR Security Diff Reviewer';
  const primaryTool = opts.actionTool ?? 'submit_pr_review';

  const extraCss = `
    .diff-file {
      border: 1px solid var(--mcp-border);
      border-radius: 8px;
      overflow: hidden;
    }
    .diff-file-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 10px;
      background: var(--mcp-surface-elevated);
      border-bottom: 1px solid var(--mcp-border);
    }
    .diff-lines {
      font-family: var(--mcp-font-mono);
      font-size: 12px;
      overflow-x: auto;
      background: var(--mcp-bg);
    }
    .diff-line {
      display: flex;
      gap: 10px;
      padding: 2px 10px;
      white-space: pre;
    }
    .diff-line-add { background: rgba(16, 185, 129, 0.12); color: var(--mcp-success); }
    .diff-line-del { background: rgba(239, 68, 68, 0.12); color: var(--mcp-danger); }
    .diff-ln { width: 32px; color: var(--mcp-muted); user-select: none; flex-shrink: 0; }
  `;

  const bodyHtml = `
    <div class="mcp-header">
      <div class="mcp-title-wrap">
        <h1 class="mcp-title" id="pr-title">${escapeHtml(title)}</h1>
        <p class="mcp-subtitle" id="pr-meta">Loading pull request diff...</p>
      </div>
      <span class="mcp-badge" id="pr-status">REVIEW_REQUIRED</span>
    </div>
    <div id="pr-files" style="display:flex;flex-direction:column;gap:10px;"></div>
    <div class="mcp-status-banner">
      <input id="pr-comment" class="mcp-input" style="flex:1;min-width:150px;" type="text" placeholder="Review note or inline security comment" aria-label="Review comment" />
      <div class="mcp-actions">
        <button id="btn-pr-changes" type="button" class="mcp-btn mcp-btn-danger">Request Changes</button>
        <button id="btn-pr-approve" type="button" class="mcp-btn mcp-btn-success">Approve PR</button>
      </div>
    </div>
    <div class="mcp-footer">
      <span id="pr-feedback">Inspect hunks and submit a signed review decision.</span>
      <div class="mcp-actions">
        <button id="btn-attach-pr" type="button" class="mcp-btn">Attach to Prompt</button>
        <button id="btn-pr-toggle" type="button" class="mcp-btn">Toggle All Hunks</button>
      </div>
    </div>
  `;

  const widgetScript = `
    var cfg = window.__MCPUI_WIDGET_CONFIG__;
    var state = JSON.parse(JSON.stringify(cfg.initialPayload || {}));
    var collapsed = {};

    function render() {
      document.getElementById('pr-title').textContent = (state.prNumber ? '#' + state.prNumber + ' ' : '') + (state.title || cfg.title);
      document.getElementById('pr-meta').textContent = (state.repo || 'alexandrmotologa/mcpui') + ' | ' + (state.branch || 'feat/hardening');
      var statusEl = document.getElementById('pr-status');
      statusEl.textContent = String(state.status || 'REVIEW_REQUIRED');
      statusEl.className = 'mcp-badge ' + (state.status === 'APPROVED' ? 'mcp-badge-ok' : (state.status === 'CHANGES_REQUESTED' ? 'mcp-badge-danger' : 'mcp-badge-warn'));

      var container = document.getElementById('pr-files');
      container.innerHTML = '';

      var files = Array.isArray(state.files) ? state.files : [];
      files.forEach(function (file, idx) {
        var box = document.createElement('div');
        box.className = 'diff-file';

        var head = document.createElement('div');
        head.className = 'diff-file-head';

        var left = document.createElement('div');
        left.style.display = 'flex';
        left.style.alignItems = 'center';
        left.style.gap = '8px';
        var fname = document.createElement('span');
        fname.className = 'mcp-mono';
        fname.style.fontWeight = '600';
        fname.textContent = file.path || ('file-' + idx);
        var sev = document.createElement('span');
        sev.className = 'mcp-badge ' + (file.severity === 'high' ? 'mcp-badge-danger' : (file.severity === 'medium' ? 'mcp-badge-warn' : 'mcp-badge-ok'));
        sev.textContent = String(file.severity || 'info').toUpperCase();
        left.appendChild(fname);
        left.appendChild(sev);

        var toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'mcp-btn';
        toggle.style.minHeight = '26px';
        toggle.textContent = collapsed[file.path] ? 'Expand' : 'Collapse';
        toggle.addEventListener('click', function () {
          collapsed[file.path] = !collapsed[file.path];
          render();
        });

        head.appendChild(left);
        head.appendChild(toggle);
        box.appendChild(head);

        if (!collapsed[file.path]) {
          var linesWrap = document.createElement('div');
          linesWrap.className = 'diff-lines';
          var hunks = Array.isArray(file.hunks) ? file.hunks : [];
          hunks.forEach(function (line) {
            var row = document.createElement('div');
            var kind = line.type === 'add' ? ' diff-line-add' : (line.type === 'del' ? ' diff-line-del' : '');
            row.className = 'diff-line' + kind;

            var ln = document.createElement('span');
            ln.className = 'diff-ln';
            ln.textContent = String(line.line || '');

            var txt = document.createElement('span');
            var prefix = line.type === 'add' ? '+ ' : (line.type === 'del' ? '- ' : '  ');
            txt.textContent = prefix + String(line.code || '');

            row.appendChild(ln);
            row.appendChild(txt);
            linesWrap.appendChild(row);
          });
          box.appendChild(linesWrap);
        }

        container.appendChild(box);
      });

      if (window.__mcpAppInstance) window.__mcpAppInstance.emitSize();
    }

    function submitDecision(decision) {
      var comment = document.getElementById('pr-comment').value || (decision === 'APPROVE' ? 'Security invariants verified.' : 'Please address highlighted diff hunks.');
      document.getElementById('pr-feedback').textContent = 'Submitting review decision...';
      app.callTool(cfg.primaryTool, {
        prNumber: state.prNumber || 42,
        decision: decision,
        comment: comment
      }, 'pr-' + decision + '-' + Date.now()).then(function (res) {
        if (res && res.structuredContent) state = JSON.parse(JSON.stringify(res.structuredContent));
        document.getElementById('pr-feedback').textContent = (res && res.content && res.content[0]) ? res.content[0].text : 'Review submitted.';
        render();
      }).catch(function (err) {
        document.getElementById('pr-feedback').textContent = 'Error: ' + err.message;
      });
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

    document.getElementById('btn-pr-approve').addEventListener('click', function () { submitDecision('APPROVE'); });
    document.getElementById('btn-pr-changes').addEventListener('click', function () { submitDecision('REQUEST_CHANGES'); });
    document.getElementById('btn-attach-pr').addEventListener('click', function () {
      var files = Array.isArray(state.files) ? state.files.map(function (f) { return f.path; }).join(', ') : '';
      app.updateModelContext([
        {
          type: 'text',
          label: 'PR #' + (state.prNumber || 42),
          text: 'PR #' + (state.prNumber || 42) + ' (' + (state.status || 'REVIEW_REQUIRED') + ') modified: ' + files
        }
      ]).then(function () {
        document.getElementById('pr-feedback').textContent = 'Attached PR diff context to next chat prompt.';
      });
    });

    document.getElementById('btn-pr-toggle').addEventListener('click', function () {
      var files = Array.isArray(state.files) ? state.files : [];
      var anyOpen = files.some(function (f) { return !collapsed[f.path]; });
      files.forEach(function (f) { collapsed[f.path] = anyOpen; });
      render();
    });

    render();
    app.connect();
  `;

  return wrapWidgetHtml({
    title,
    bodyHtml,
    extraCss,
    widgetScript,
    initialConfig: {
      appName: opts.appName,
      title,
      primaryTool,
      initialPayload: opts.initialPayload ?? {},
    },
  });
}
