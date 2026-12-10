import { escapeHtml, wrapWidgetHtml } from '../shared-shell.js';
import type { CompileWidgetOptions } from '../types.js';

export function renderTableEditorWidget(opts: CompileWidgetOptions): string {
  const title = opts.title ?? 'Schema-Driven Interactive Widget';
  const primaryTool = opts.actionTool ?? 'submit_schema_payload';

  const bodyHtml = `
    <div class="mcp-header">
      <div class="mcp-title-wrap">
        <h1 class="mcp-title" id="te-title">${escapeHtml(title)}</h1>
        <p class="mcp-subtitle" id="te-desc">Compiled from JSON Schema</p>
      </div>
      <span class="mcp-badge" id="te-badge">SCHEMA_WIDGET</span>
    </div>
    <div id="te-fields" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;"></div>
    <div id="te-arrays" style="display:flex;flex-direction:column;gap:10px;"></div>
    <div class="mcp-footer">
      <span id="te-feedback">Edit fields and submit back through the capability-checked bridge.</span>
      <div class="mcp-actions">
        <button id="btn-te-attach" type="button" class="mcp-btn">Attach to Prompt</button>
        <button id="btn-te-chat" type="button" class="mcp-btn">Send to Chat</button>
        <button id="btn-te-submit" type="button" class="mcp-btn mcp-btn-primary">Submit Action</button>
      </div>
    </div>
  `;

  const widgetScript = `
    var cfg = window.__MCPUI_WIDGET_CONFIG__;
    var schema = cfg.schema || {};
    var state = JSON.parse(JSON.stringify(cfg.initialPayload || {}));

    function ensureDefaults() {
      var props = schema.properties || {};
      Object.keys(props).forEach(function (k) {
        if (state[k] === undefined) {
          var p = props[k] || {};
          if (p.type === 'number' || p.type === 'integer') state[k] = 0;
          else if (p.type === 'boolean') state[k] = false;
          else if (p.type === 'array') state[k] = [];
          else if (Array.isArray(p.enum) && p.enum.length > 0) state[k] = p.enum[0];
          else state[k] = '';
        }
      });
    }

    function render() {
      ensureDefaults();
      if (schema.description) document.getElementById('te-desc').textContent = String(schema.description);
      var fieldsWrap = document.getElementById('te-fields');
      var arraysWrap = document.getElementById('te-arrays');
      fieldsWrap.innerHTML = '';
      arraysWrap.innerHTML = '';

      var props = schema.properties || {};
      var keys = Object.keys(props);
      if (keys.length === 0) {
        keys = Object.keys(state);
      }

      keys.forEach(function (key) {
        var prop = props[key] || {};
        var val = state[key];

        if (prop.type === 'array' || Array.isArray(val)) {
          var arr = Array.isArray(val) ? val : [];
          var wrap = document.createElement('div');
          wrap.className = 'mcp-table-wrap';
          var table = document.createElement('table');
          table.className = 'mcp-table';
          var cols = arr.length > 0 && typeof arr[0] === 'object' && arr[0] !== null
            ? Object.keys(arr[0])
            : (prop.items && prop.items.properties ? Object.keys(prop.items.properties) : ['value']);

          var thead = document.createElement('thead');
          var hr = document.createElement('tr');
          cols.forEach(function (c) {
            var th = document.createElement('th');
            th.textContent = c;
            hr.appendChild(th);
          });
          thead.appendChild(hr);
          table.appendChild(thead);

          var tbody = document.createElement('tbody');
          arr.forEach(function (rowItem) {
            var tr = document.createElement('tr');
            cols.forEach(function (c) {
              var td = document.createElement('td');
              var cellVal = (typeof rowItem === 'object' && rowItem !== null) ? rowItem[c] : rowItem;
              var inp = document.createElement('input');
              inp.className = 'mcp-input';
              inp.style.width = '100%';
              inp.type = typeof cellVal === 'number' ? 'number' : 'text';
              inp.value = cellVal === undefined ? '' : String(cellVal);
              inp.addEventListener('change', function (e) {
                if (typeof rowItem === 'object' && rowItem !== null) {
                  rowItem[c] = typeof cellVal === 'number' ? Number(e.target.value || 0) : e.target.value;
                }
              });
              td.appendChild(inp);
              tr.appendChild(td);
            });
            tbody.appendChild(tr);
          });
          table.appendChild(tbody);
          wrap.appendChild(table);
          arraysWrap.appendChild(wrap);
          return;
        }

        if (typeof val === 'object' && val !== null) return;

        var group = document.createElement('div');
        group.style.display = 'flex';
        group.style.flexDirection = 'column';
        group.style.gap = '4px';

        var lbl = document.createElement('label');
        lbl.textContent = String(prop.title || key);
        lbl.style.fontSize = '11px';
        lbl.style.color = 'var(--mcp-muted)';
        lbl.setAttribute('for', 'fld-' + key);

        var inputEl;
        if (Array.isArray(prop.enum)) {
          inputEl = document.createElement('select');
          inputEl.className = 'mcp-select';
          prop.enum.forEach(function (opt) {
            var o = document.createElement('option');
            o.value = String(opt);
            o.textContent = String(opt);
            if (String(val) === String(opt)) o.selected = true;
            inputEl.appendChild(o);
          });
          inputEl.addEventListener('change', function (e) { state[key] = e.target.value; });
        } else if (prop.type === 'boolean' || typeof val === 'boolean') {
          inputEl = document.createElement('select');
          inputEl.className = 'mcp-select';
          ['true', 'false'].forEach(function (opt) {
            var o = document.createElement('option');
            o.value = opt;
            o.textContent = opt;
            if (String(Boolean(val)) === opt) o.selected = true;
            inputEl.appendChild(o);
          });
          inputEl.addEventListener('change', function (e) { state[key] = e.target.value === 'true'; });
        } else {
          inputEl = document.createElement('input');
          inputEl.className = 'mcp-input';
          inputEl.type = (prop.type === 'number' || prop.type === 'integer' || typeof val === 'number') ? 'number' : 'text';
          inputEl.value = val === undefined ? '' : String(val);
          inputEl.addEventListener('change', function (e) {
            state[key] = inputEl.type === 'number' ? Number(e.target.value || 0) : e.target.value;
          });
        }
        inputEl.id = 'fld-' + key;
        group.appendChild(lbl);
        group.appendChild(inputEl);
        fieldsWrap.appendChild(group);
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

    document.getElementById('btn-te-submit').addEventListener('click', function () {
      document.getElementById('te-feedback').textContent = 'Calling ' + cfg.primaryTool + '...';
      app.callTool(cfg.primaryTool, state, 'schema-' + Date.now()).then(function (res) {
        document.getElementById('te-badge').textContent = 'SUBMITTED';
        document.getElementById('te-badge').className = 'mcp-badge mcp-badge-ok';
        document.getElementById('te-feedback').textContent = (res && res.content && res.content[0]) ? res.content[0].text : 'Payload accepted by MCP server.';
      }).catch(function (err) {
        document.getElementById('te-feedback').textContent = 'Error: ' + err.message;
      });
    });

    document.getElementById('btn-te-attach').addEventListener('click', function () {
      app.updateModelContext([
        {
          type: 'text',
          label: cfg.appName,
          text: JSON.stringify(state)
        }
      ]).then(function () {
        document.getElementById('te-feedback').textContent = 'Attached current payload to next chat prompt.';
      });
    });

    document.getElementById('btn-te-chat').addEventListener('click', function () {
      app.sendMessage('Submitted schema payload for ' + cfg.appName + ': ' + JSON.stringify(state));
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
      schema: opts.schema,
      initialPayload: opts.initialPayload ?? {},
    },
  });
}
