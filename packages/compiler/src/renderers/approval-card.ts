import { escapeHtml, wrapWidgetHtml } from '../shared-shell.js';
import type { CompileWidgetOptions } from '../types.js';

export function renderApprovalCardWidget(opts: CompileWidgetOptions): string {
  const title = opts.title ?? '3-Way Invoice Audit';
  const primaryTool = opts.actionTool ?? 'approve_invoice';
  const secondaryTool = opts.secondaryActionTool ?? 'flag_discrepancy';

  const bodyHtml = `
    <div class="mcp-header">
      <div class="mcp-title-wrap">
        <h1 class="mcp-title" id="inv-title">${escapeHtml(title)}</h1>
        <p class="mcp-subtitle" id="inv-meta">Waiting for invoice payload...</p>
      </div>
      <span class="mcp-badge" id="inv-status">PENDING_REVIEW</span>
    </div>
    <div class="mcp-grid-kpi" id="inv-kpis"></div>
    <div class="mcp-table-wrap">
      <table class="mcp-table" aria-label="Invoice line items">
        <thead>
          <tr>
            <th>SKU / Description</th>
            <th class="mcp-num">PO Qty</th>
            <th class="mcp-num">GRN Qty</th>
            <th class="mcp-num">Inv Qty</th>
            <th class="mcp-num">Unit Price</th>
            <th class="mcp-num">Variance</th>
          </tr>
        </thead>
        <tbody id="inv-rows"></tbody>
      </table>
    </div>
    <div class="mcp-status-banner">
      <label for="inv-note" style="font-size:12px;color:var(--mcp-muted);white-space:nowrap;">Audit note</label>
      <input id="inv-note" class="mcp-input" style="flex:1;min-width:160px;" type="text" placeholder="Explain variance or approval condition" />
      <div class="mcp-actions">
        <button id="btn-flag" type="button" class="mcp-btn mcp-btn-danger">Flag Discrepancy</button>
        <button id="btn-approve" type="button" class="mcp-btn mcp-btn-success">Approve Settlement</button>
      </div>
    </div>
    <div class="mcp-footer">
      <span id="inv-feedback">Edit Inv Qty or Unit Price to recalculate 3-way match variance.</span>
      <div class="mcp-actions">
        <button id="btn-attach-inv" type="button" class="mcp-btn">Attach to Prompt</button>
        <button id="btn-send-summary" type="button" class="mcp-btn">Send Summary to Chat</button>
      </div>
    </div>
  `;

  const widgetScript = `
    var cfg = window.__MCPUI_WIDGET_CONFIG__;
    var state = JSON.parse(JSON.stringify(cfg.initialPayload || {}));
    var busy = false;

    function fmtUsd(val) {
      var n = Number(val || 0);
      return (n < 0 ? '-$' : '$') + Math.abs(n).toFixed(2);
    }

    function computeTotals() {
      var items = Array.isArray(state.lineItems) ? state.lineItems : [];
      var poTotal = 0;
      var invTotal = 0;
      for (var i = 0; i < items.length; i++) {
        var row = items[i];
        var poQty = Number(row.poQty || 0);
        var invQty = Number(row.invoiceQty || 0);
        var poPrice = Number(row.poUnitPrice !== undefined ? row.poUnitPrice : row.unitPrice || 0);
        var invPrice = Number(row.unitPrice || 0);
        poTotal += poQty * poPrice;
        invTotal += invQty * invPrice;
      }
      return { poTotal: poTotal, invTotal: invTotal, variance: invTotal - poTotal };
    }

    function render() {
      var titleEl = document.getElementById('inv-title');
      var metaEl = document.getElementById('inv-meta');
      var statusEl = document.getElementById('inv-status');
      var kpisEl = document.getElementById('inv-kpis');
      var tbody = document.getElementById('inv-rows');
      var noteEl = document.getElementById('inv-note');

      var totals = computeTotals();
      titleEl.textContent = (state.invoiceId ? state.invoiceId + ' | ' : '') + (state.vendor || cfg.title);
      metaEl.textContent = 'PO ' + (state.poNumber || 'N/A') + ' | GRN ' + (state.grnNumber || 'N/A') + ' | Due ' + (state.dueDate || 'Net 30');

      var st = String(state.status || 'DISCREPANCY_DETECTED');
      statusEl.textContent = st;
      statusEl.className = 'mcp-badge ' + (st === 'APPROVED' ? 'mcp-badge-ok' : (Math.abs(totals.variance) < 0.01 ? 'mcp-badge-ok' : 'mcp-badge-warn'));

      kpisEl.innerHTML =
        '<div class="mcp-kpi"><div class="mcp-kpi-label">PO Total</div><div class="mcp-kpi-val">' + fmtUsd(totals.poTotal) + '</div></div>' +
        '<div class="mcp-kpi"><div class="mcp-kpi-label">Invoice Total</div><div class="mcp-kpi-val">' + fmtUsd(totals.invTotal) + '</div></div>' +
        '<div class="mcp-kpi"><div class="mcp-kpi-label">3-Way Variance</div><div class="mcp-kpi-val" style="color:' + (Math.abs(totals.variance) < 0.01 ? 'var(--mcp-success)' : 'var(--mcp-warning)') + '">' + fmtUsd(totals.variance) + '</div></div>';

      if (noteEl && state.auditNote && !noteEl.value) {
        noteEl.value = state.auditNote;
      }

      tbody.innerHTML = '';
      var items = Array.isArray(state.lineItems) ? state.lineItems : [];
      items.forEach(function (item, idx) {
        var poQty = Number(item.poQty || 0);
        var grnQty = Number(item.grnQty || 0);
        var invQty = Number(item.invoiceQty || 0);
        var poPrice = Number(item.poUnitPrice !== undefined ? item.poUnitPrice : item.unitPrice || 0);
        var invPrice = Number(item.unitPrice || 0);
        var rowVar = (invQty * invPrice) - (poQty * poPrice);

        var tr = document.createElement('tr');

        var tdName = document.createElement('td');
        var strong = document.createElement('div');
        strong.style.fontWeight = '600';
        strong.textContent = item.description || item.sku || ('Item ' + (idx + 1));
        var sku = document.createElement('div');
        sku.className = 'mcp-mono';
        sku.style.fontSize = '11px';
        sku.style.color = 'var(--mcp-muted)';
        sku.textContent = item.sku || '';
        tdName.appendChild(strong);
        tdName.appendChild(sku);

        var tdPo = document.createElement('td');
        tdPo.className = 'mcp-num';
        tdPo.textContent = String(poQty);

        var tdGrn = document.createElement('td');
        tdGrn.className = 'mcp-num';
        tdGrn.textContent = String(grnQty);

        var tdInv = document.createElement('td');
        tdInv.className = 'mcp-num';
        var qtyInput = document.createElement('input');
        qtyInput.type = 'number';
        qtyInput.min = '0';
        qtyInput.step = '1';
        qtyInput.className = 'mcp-input mcp-input-num';
        qtyInput.value = String(invQty);
        qtyInput.setAttribute('aria-label', 'Invoice quantity for ' + (item.sku || idx));
        qtyInput.addEventListener('change', function (e) {
          item.invoiceQty = Math.max(0, Number(e.target.value || 0));
          render();
        });
        tdInv.appendChild(qtyInput);

        var tdPrice = document.createElement('td');
        tdPrice.className = 'mcp-num';
        var priceInput = document.createElement('input');
        priceInput.type = 'number';
        priceInput.min = '0';
        priceInput.step = '0.01';
        priceInput.className = 'mcp-input mcp-input-num';
        priceInput.value = String(invPrice);
        priceInput.setAttribute('aria-label', 'Unit price for ' + (item.sku || idx));
        priceInput.addEventListener('change', function (e) {
          item.unitPrice = Math.max(0, Number(e.target.value || 0));
          render();
        });
        tdPrice.appendChild(priceInput);

        var tdVar = document.createElement('td');
        tdVar.className = 'mcp-num';
        tdVar.style.color = Math.abs(rowVar) < 0.01 ? 'var(--mcp-success)' : 'var(--mcp-warning)';
        tdVar.textContent = fmtUsd(rowVar);

        tr.appendChild(tdName);
        tr.appendChild(tdPo);
        tr.appendChild(tdGrn);
        tr.appendChild(tdInv);
        tr.appendChild(tdPrice);
        tr.appendChild(tdVar);
        tbody.appendChild(tr);
      });

      if (window.__mcpAppInstance) window.__mcpAppInstance.emitSize();
    }

    function setBusy(nextBusy, msg) {
      busy = nextBusy;
      document.getElementById('btn-approve').disabled = nextBusy;
      document.getElementById('btn-flag').disabled = nextBusy;
      if (msg) document.getElementById('inv-feedback').textContent = msg;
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

    document.getElementById('btn-approve').addEventListener('click', function () {
      if (busy) return;
      var totals = computeTotals();
      var note = document.getElementById('inv-note').value || '3-way audit reconciled';
      setBusy(true, 'Dispatching ' + cfg.primaryTool + '...');
      app.callTool(cfg.primaryTool, {
        invoiceId: state.invoiceId || 'INV-9042',
        approvedAmount: Number(totals.invTotal.toFixed(2)),
        lineItems: state.lineItems || [],
        note: note
      }, 'approve-' + Date.now()).then(function (res) {
        if (res && res.structuredContent) state = JSON.parse(JSON.stringify(res.structuredContent));
        else state.status = 'APPROVED';
        setBusy(false, 'Settlement approved (' + fmtUsd(totals.invTotal) + ').');
        render();
      }).catch(function (err) {
        setBusy(false, 'Error: ' + err.message);
      });
    });

    document.getElementById('btn-flag').addEventListener('click', function () {
      if (busy) return;
      var totals = computeTotals();
      var note = document.getElementById('inv-note').value || 'Quantity or unit price variance exceeds policy';
      setBusy(true, 'Dispatching ' + cfg.secondaryTool + '...');
      app.callTool(cfg.secondaryTool, {
        invoiceId: state.invoiceId || 'INV-9042',
        varianceAmount: Number(totals.variance.toFixed(2)),
        reason: note
      }, 'flag-' + Date.now()).then(function (res) {
        if (res && res.structuredContent) state = JSON.parse(JSON.stringify(res.structuredContent));
        else state.status = 'DISCREPANCY_FLAGGED';
        setBusy(false, 'Discrepancy flagged to AP queue.');
        render();
      }).catch(function (err) {
        setBusy(false, 'Error: ' + err.message);
      });
    });

    document.getElementById('btn-attach-inv').addEventListener('click', function () {
      var totals = computeTotals();
      app.updateModelContext([
        {
          type: 'text',
          label: 'Invoice ' + (state.invoiceId || 'INV-9042'),
          text: 'Vendor: ' + (state.vendor || '') + ' | Invoice Total: ' + fmtUsd(totals.invTotal) + ' | Variance: ' + fmtUsd(totals.variance) + ' | Status: ' + (state.status || 'REVIEW')
        }
      ]).then(function () {
        document.getElementById('inv-feedback').textContent = 'Attached invoice summary to next chat prompt.';
      });
    });

    document.getElementById('btn-send-summary').addEventListener('click', function () {
      var totals = computeTotals();
      app.sendMessage('Invoice ' + (state.invoiceId || '') + ' status: ' + (state.status || 'REVIEW') + ', total ' + fmtUsd(totals.invTotal) + ', variance ' + fmtUsd(totals.variance) + '.');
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
      secondaryTool,
      initialPayload: opts.initialPayload ?? {},
    },
  });
}
