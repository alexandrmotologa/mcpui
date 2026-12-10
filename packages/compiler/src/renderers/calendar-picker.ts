import { escapeHtml, wrapWidgetHtml } from '../shared-shell.js';
import type { CompileWidgetOptions } from '../types.js';

export function renderCalendarPickerWidget(opts: CompileWidgetOptions): string {
  const title = opts.title ?? 'Architecture Review Scheduler';
  const primaryTool = opts.actionTool ?? 'book_appointment';

  const extraCss = `
    .slot-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
      gap: 8px;
    }
    .slot-card {
      text-align: left;
      padding: 10px;
      border-radius: 8px;
      border: 1px solid var(--mcp-border);
      background: var(--mcp-surface-elevated);
      color: var(--mcp-text);
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 4px;
      transition: border-color 140ms ease;
    }
    .slot-card:hover:not(:disabled) { border-color: var(--mcp-accent); }
    .slot-card.is-selected { border-color: var(--mcp-accent); box-shadow: 0 0 0 1px var(--mcp-accent); }
    .slot-card:disabled { opacity: 0.45; cursor: not-allowed; }
  `;

  const bodyHtml = `
    <div class="mcp-header">
      <div class="mcp-title-wrap">
        <h1 class="mcp-title" id="cal-title">${escapeHtml(title)}</h1>
        <p class="mcp-subtitle" id="cal-host">Select an available review window</p>
      </div>
      <select id="cal-tz" class="mcp-select" aria-label="Timezone">
        <option value="UTC">UTC</option>
        <option value="Europe/Bucharest">Europe/Bucharest (EET)</option>
        <option value="America/New_York">America/New_York (EST)</option>
        <option value="Asia/Tokyo">Asia/Tokyo (JST)</option>
      </select>
    </div>
    <div class="slot-grid" id="cal-slots"></div>
    <div class="mcp-status-banner">
      <input id="cal-note" class="mcp-input" style="flex:1;min-width:150px;" type="text" placeholder="Agenda topic or attendee email" aria-label="Booking agenda" />
      <button id="btn-book" type="button" class="mcp-btn mcp-btn-primary" disabled>Confirm Booking</button>
    </div>
    <div class="mcp-footer">
      <span id="cal-feedback">Pick a time slot to reserve it in the session schedule.</span>
      <span class="mcp-badge" id="cal-status">OPEN</span>
    </div>
  `;

  const widgetScript = `
    var cfg = window.__MCPUI_WIDGET_CONFIG__;
    var state = JSON.parse(JSON.stringify(cfg.initialPayload || {}));
    var selectedSlotId = null;

    var tzOffsets = {
      'UTC': 0,
      'Europe/Bucharest': 2,
      'America/New_York': -5,
      'Asia/Tokyo': 9
    };

    function formatIsoInTz(iso, tz) {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return iso;
      var offset = tzOffsets[tz] || 0;
      var shifted = new Date(d.getTime() + offset * 3600 * 1000);
      var yyyy = shifted.getUTCFullYear();
      var mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
      var dd = String(shifted.getUTCDate()).padStart(2, '0');
      var hh = String(shifted.getUTCHours()).padStart(2, '0');
      var min = String(shifted.getUTCMinutes()).padStart(2, '0');
      return yyyy + '-' + mm + '-' + dd + ' ' + hh + ':' + min;
    }

    function render() {
      var tz = document.getElementById('cal-tz').value;
      var grid = document.getElementById('cal-slots');
      var hostEl = document.getElementById('cal-host');
      var bookBtn = document.getElementById('btn-book');

      hostEl.textContent = (state.specialist || 'Staff Architect') + ' | ' + (state.durationMinutes || 30) + ' min session';
      grid.innerHTML = '';

      var slots = Array.isArray(state.slots) ? state.slots : [];
      slots.forEach(function (slot) {
        var card = document.createElement('button');
        card.type = 'button';
        card.className = 'slot-card' + (selectedSlotId === slot.id ? ' is-selected' : '');
        card.disabled = Boolean(slot.booked);

        var timeLine = document.createElement('div');
        timeLine.className = 'mcp-mono';
        timeLine.style.fontWeight = '600';
        timeLine.textContent = formatIsoInTz(slot.startIso, tz);

        var metaLine = document.createElement('div');
        metaLine.style.fontSize = '11px';
        metaLine.style.color = slot.booked ? 'var(--mcp-warning)' : 'var(--mcp-muted)';
        metaLine.textContent = slot.booked ? ('Reserved (' + (slot.bookedBy || 'Booked') + ')') : (tz + ' | Available');

        card.appendChild(timeLine);
        card.appendChild(metaLine);
        card.addEventListener('click', function () {
          selectedSlotId = slot.id;
          render();
        });
        grid.appendChild(card);
      });

      bookBtn.disabled = !selectedSlotId;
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

    document.getElementById('cal-tz').addEventListener('change', render);
    document.getElementById('btn-book').addEventListener('click', function () {
      if (!selectedSlotId) return;
      var tz = document.getElementById('cal-tz').value;
      var note = document.getElementById('cal-note').value || 'Architecture review';
      document.getElementById('btn-book').disabled = true;
      document.getElementById('cal-feedback').textContent = 'Reserving slot...';
      app.callTool(cfg.primaryTool, {
        slotId: selectedSlotId,
        timezone: tz,
        agenda: note
      }, 'book-' + selectedSlotId).then(function (res) {
        if (res && res.structuredContent) {
          state = JSON.parse(JSON.stringify(res.structuredContent));
        }
        document.getElementById('cal-status').textContent = 'BOOKED';
        document.getElementById('cal-status').className = 'mcp-badge mcp-badge-ok';
        document.getElementById('cal-feedback').textContent = (res && res.content && res.content[0]) ? res.content[0].text : 'Appointment confirmed.';
        selectedSlotId = null;
        render();
      }).catch(function (err) {
        document.getElementById('cal-feedback').textContent = 'Error: ' + err.message;
        render();
      });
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
