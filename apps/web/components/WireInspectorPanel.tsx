'use client';

import React, { useMemo, useState } from 'react';
import {
  BugBeetle,
  FileCode,
  ShieldWarning,
  TerminalWindow,
  Trash,
} from '@phosphor-icons/react';
import type { SecurityProbeType } from '@mtlg/mcpui-host-bridge';
import type { McpToolDefinition, WireTelemetryEvent } from '@mtlg/mcpui-protocol';

export interface WireInspectorPanelProps {
  events: WireTelemetryEvent[];
  tools: McpToolDefinition[];
  hasActiveFrame: boolean;
  activeResourceUri?: string;
  activeNonce?: string;
  onClearEvents: () => void;
  onRunProbe: (probe: SecurityProbeType) => Promise<void>;
  onRunSandboxSelfTest: () => void;
}

type InspectorTab = 'wire' | 'security' | 'manifest';
type WireFilter = 'all' | 'bridge' | 'calls' | 'blocked';

export function WireInspectorPanel({
  events,
  tools,
  hasActiveFrame,
  activeResourceUri,
  activeNonce,
  onClearEvents,
  onRunProbe,
  onRunSandboxSelfTest,
}: WireInspectorPanelProps) {
  const [tab, setTab] = useState<InspectorTab>('wire');
  const [filter, setFilter] = useState<WireFilter>('all');
  const [lastProbeMessage, setLastProbeMessage] = useState<string>('');
  const [probeBusy, setProbeBusy] = useState(false);

  const blockedCount = useMemo(
    () => events.filter((e) => e.status === 'blocked').length,
    [events],
  );

  const filteredEvents = useMemo(() => {
    return events.filter((evt) => {
      if (filter === 'blocked') return evt.status === 'blocked';
      if (filter === 'calls') return evt.method === 'ui/call-tool' || evt.method === 'ui/message' || evt.method === 'ui/open-link';
      if (filter === 'bridge') {
        return (
          evt.method === 'ui/initialize' ||
          evt.method === 'ui/notifications/initialized' ||
          evt.method === 'ui/size-change' ||
          evt.method === 'ui/notifications/host-context-changed'
        );
      }
      return true;
    });
  }, [events, filter]);

  const handleProbe = async (probe: SecurityProbeType, label: string) => {
    if (!hasActiveFrame || probeBusy) return;
    setProbeBusy(true);
    try {
      await onRunProbe(probe);
      setLastProbeMessage(`Executed "${label}" against live sandboxed frame.`);
    } finally {
      setProbeBusy(false);
    }
  };

  return (
    <aside className="panel-card" aria-label="Wire RPC and Security Inspector">
      <div className="panel-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <h2 className="panel-title">RPC and Security Inspector</h2>
          {blockedCount > 0 && (
            <span className="ui-badge ui-badge-danger mono-num">
              {blockedCount} blocked
            </span>
          )}
        </div>

        <div className="segmented-group" role="tablist" aria-label="Inspector views">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'wire'}
            className={`ui-btn ui-btn-seg ${tab === 'wire' ? 'is-active' : ''}`}
            onClick={() => setTab('wire')}
          >
            <TerminalWindow size={14} />
            Wire Traffic
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'security'}
            className={`ui-btn ui-btn-seg ${tab === 'security' ? 'is-active' : ''}`}
            onClick={() => setTab('security')}
          >
            <ShieldWarning size={14} />
            Security Bench
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'manifest'}
            className={`ui-btn ui-btn-seg ${tab === 'manifest' ? 'is-active' : ''}`}
            onClick={() => setTab('manifest')}
          >
            <FileCode size={14} />
            Manifest
          </button>
        </div>
      </div>

      {tab === 'wire' && (
        <div className="inspector-body" tabIndex={0} aria-label="Wire traffic log">
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '8px' }}>
            <div className="segmented-group">
              {(['all', 'bridge', 'calls', 'blocked'] as WireFilter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`ui-btn ui-btn-seg ${filter === f ? 'is-active' : ''}`}
                  onClick={() => setFilter(f)}
                >
                  {f === 'all'
                    ? `All (${events.length})`
                    : f === 'bridge'
                      ? 'Lifecycle'
                      : f === 'calls'
                        ? 'Actions'
                        : `Blocked (${blockedCount})`}
                </button>
              ))}
            </div>
            <button type="button" className="ui-btn" onClick={onClearEvents}>
              <Trash size={14} />
              Clear Log
            </button>
          </div>

          {filteredEvents.length === 0 ? (
            <div className="wire-row">
              <p className="chat-msg-body" style={{ color: 'var(--host-muted)' }}>
                No matching JSON-RPC frames captured yet. Launch a widget or trigger an action to inspect live postMessage traffic.
              </p>
            </div>
          ) : (
            filteredEvents.map((evt) => (
              <div key={evt.id} className="wire-row">
                <div className="wire-row-head">
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                    <span
                      className={`ui-badge ${
                        evt.status === 'blocked'
                          ? 'ui-badge-danger'
                          : evt.direction === 'widget->host'
                            ? 'ui-badge-warn'
                            : 'ui-badge-ok'
                      }`}
                    >
                      {evt.direction}
                    </span>
                    <span className="mono-num" style={{ fontSize: '12px', fontWeight: 600 }}>
                      {evt.method}
                    </span>
                    {evt.errorCode !== undefined && (
                      <span className="ui-badge ui-badge-danger mono-num">
                        {evt.errorCode}
                      </span>
                    )}
                  </div>
                  <span className="mono-num" style={{ fontSize: '11px', color: 'var(--host-muted)' }}>
                    {evt.nonceValid ? 'nonce:ok' : 'nonce:fail'} | {evt.timestamp.slice(11, 23)}
                  </span>
                </div>
                <pre className="wire-code" tabIndex={0} aria-label={`${evt.method} JSON payload`}>
                  {JSON.stringify(evt.payload, null, 2)}
                </pre>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'security' && (
        <div className="inspector-body" tabIndex={0} aria-label="Security bench">
          <div className="wire-row">
            <div className="wire-row-head">
              <span style={{ fontWeight: 600, fontSize: '13px' }}>Active Frame Isolation Context</span>
              <span className={`ui-badge ${hasActiveFrame ? 'ui-badge-ok' : 'ui-badge-warn'}`}>
                {hasActiveFrame ? 'sandbox="allow-scripts"' : 'No Active Frame'}
              </span>
            </div>
            <div className="wire-code" tabIndex={0} aria-label="Sandbox isolation parameters">
              {`resourceUri: ${activeResourceUri ?? 'none'}\nsessionNonce: ${activeNonce ? `${activeNonce.slice(0, 12)}...` : 'none'}\nallowSameOrigin: false (opaque null origin)`}
            </div>
          </div>

          <div className="probe-grid">
            <button
              type="button"
              className="ui-btn ui-btn-danger"
              disabled={!hasActiveFrame || probeBusy}
              onClick={() => handleProbe('unauthorized-tool', 'Unauthorized Tool (-32003)')}
            >
              <BugBeetle size={14} />
              Test Unauthorized Tool (-32003)
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-danger"
              disabled={!hasActiveFrame || probeBusy}
              onClick={() => handleProbe('forged-nonce', 'Forged Nonce (-32003)')}
            >
              <ShieldWarning size={14} />
              Test Forged Nonce (-32003)
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-danger"
              disabled={!hasActiveFrame || probeBusy}
              onClick={() => handleProbe('prototype-pollution', 'Prototype Pollution (-32005)')}
            >
              <ShieldWarning size={14} />
              Test __proto__ Payload (-32005)
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-danger"
              disabled={!hasActiveFrame || probeBusy}
              onClick={() => handleProbe('unsafe-link', 'Unsafe javascript: Link (-32004)')}
            >
              <ShieldWarning size={14} />
              Test javascript: URI (-32004)
            </button>
          </div>

          <button
            type="button"
            className="ui-btn ui-btn-primary"
            disabled={!hasActiveFrame}
            onClick={() => {
              onRunSandboxSelfTest();
              setLastProbeMessage('Dispatched in-frame isolation check. Look at the green verification bar inside the active widget.');
            }}
          >
            Run In-Iframe Isolation Check
          </button>

          {lastProbeMessage && (
            <div className="wire-row">
              <p className="chat-msg-body" style={{ fontSize: '12px' }}>
                {lastProbeMessage}
              </p>
            </div>
          )}

          {events.filter((e) => e.status === 'blocked').slice(0, 8).map((evt) => (
            <div key={evt.id} className="wire-row">
              <div className="wire-row-head">
                <span className="ui-badge ui-badge-danger mono-num">
                  Blocked {evt.errorCode ?? -32003}
                </span>
                <span className="mono-num" style={{ fontSize: '12px' }}>{evt.method}</span>
              </div>
              <pre className="wire-code" tabIndex={0} aria-label={`Blocked ${evt.method} details`}>
                {JSON.stringify(evt.payload, null, 2)}
              </pre>
            </div>
          ))}
        </div>
      )}

      {tab === 'manifest' && (
        <div className="inspector-body" tabIndex={0} aria-label="Tool manifest">
          {tools.map((tool) => {
            const ui = (tool._meta?.ui ?? {}) as Record<string, unknown>;
            return (
              <div key={tool.name} className="wire-row">
                <div className="wire-row-head">
                  <span className="mono-num" style={{ fontWeight: 600, fontSize: '12px' }}>
                    {tool.name}
                  </span>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {typeof ui.resourceUri === 'string' && (
                      <span className="ui-badge ui-badge-ok mono-num">{ui.resourceUri}</span>
                    )}
                    <span className="ui-badge mono-num">
                      vis: {Array.isArray(ui.visibility) ? ui.visibility.join(',') : 'model,app'}
                    </span>
                  </div>
                </div>
                <p className="chat-msg-body" style={{ fontSize: '12px', color: 'var(--host-muted)' }}>
                  {tool.description}
                </p>
                {Array.isArray(ui.permissions) && ui.permissions.length > 0 && (
                  <pre className="wire-code" tabIndex={0} aria-label={`${tool.name} permissions`}>
                    {`permissions: ${JSON.stringify(ui.permissions)}`}
                  </pre>
                )}
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
}
