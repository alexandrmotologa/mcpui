'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowCounterClockwise,
  CalendarCheck,
  Database,
  DeviceMobile,
  DeviceTablet,
  GitDiff,
  Monitor,
  PaperPlaneTilt,
  Receipt,
  ShieldCheck,
  TerminalWindow,
  Wrench,
} from '@phosphor-icons/react';
import {
  McpAppFrame,
  type McpAppFrameHandle,
  type McpToolCallResult,
  type SecurityProbeType,
} from '@mtlg/mcpui-host-bridge';
import {
  createHostContext,
  extractAllowedToolNames,
  normalizeToolUiMeta,
  type HostThemeName,
  type McpToolDefinition,
  type WireTelemetryEvent,
} from '@mtlg/mcpui-protocol';
import { SchemaBuilderPanel } from './SchemaBuilderPanel';
import { WireInspectorPanel } from './WireInspectorPanel';

type ViewportMode = 'fluid' | 'tablet' | 'mobile';
type WorkspaceTab = 'simulator' | 'builder';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  timestamp: string;
  widget?: {
    frameId: string;
    toolName: string;
    resourceUri: string;
    html: string;
    allowedTools: string[];
    toolInput: Record<string, unknown>;
    toolResult: McpToolCallResult;
    preferredHeight: number;
    prefersBorder: boolean;
  };
}

const QUICK_APPS: Array<{
  toolName: string;
  label: string;
  prompt: string;
  icon: 'invoice' | 'sql' | 'booking' | 'diff';
}> = [
  {
    toolName: 'audit_vendor_invoice',
    label: 'Audit Invoice',
    prompt: 'Audit vendor invoice INV-9042 against PO-4410 and GRN-2091.',
    icon: 'invoice',
  },
  {
    toolName: 'explore_retention_cohorts',
    label: 'SQL Cohorts',
    prompt: 'Explore Postgres retention cohorts across Enterprise and Pro tiers.',
    icon: 'sql',
  },
  {
    toolName: 'schedule_review_slot',
    label: 'Appointments',
    prompt: 'Show available architecture review slots and book a 30-minute session.',
    icon: 'booking',
  },
  {
    toolName: 'review_pr_security_diff',
    label: 'PR Diff Review',
    prompt: 'Review security diff hunks on PR #42 before merge.',
    icon: 'diff',
  },
];

function renderAppIcon(kind: 'invoice' | 'sql' | 'booking' | 'diff') {
  switch (kind) {
    case 'invoice':
      return <Receipt size={14} />;
    case 'sql':
      return <Database size={14} />;
    case 'booking':
      return <CalendarCheck size={14} />;
    case 'diff':
      return <GitDiff size={14} />;
  }
}

export function McpHostStudio() {
  const [themeName, setThemeName] = useState<HostThemeName>('dark-tech');
  const [viewport, setViewport] = useState<ViewportMode>('fluid');
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('simulator');
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [tools, setTools] = useState<McpToolDefinition[]>([]);
  const [wireEvents, setWireEvents] = useState<WireTelemetryEvent[]>([]);
  const [promptInput, setPromptInput] = useState('');
  const [loadingTool, setLoadingTool] = useState<string | null>(null);
  const [sessionId] = useState(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `sess-${Date.now()}`,
  );

  const frameRefs = useRef<Map<string, McpAppFrameHandle>>(new Map());
  const [activeFrameId, setActiveFrameId] = useState<string | null>(null);

  const containerWidth = viewport === 'mobile' ? 355 : viewport === 'tablet' ? 740 : 820;
  const hostContext = useMemo(
    () => createHostContext(themeName, containerWidth, 780),
    [themeName, containerWidth],
  );

  const rpcPost = useCallback(
    async <T = Record<string, unknown>>(
      method: string,
      params: Record<string, unknown> = {},
    ): Promise<T> => {
      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-mcp-session': sessionId,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: `${method}-${Date.now()}`,
          method,
          params,
        }),
      });
      const json = (await res.json()) as {
        result?: T;
        error?: { code: number; message: string };
      };
      if (json.error) {
        throw new Error(`[${json.error.code}] ${json.error.message}`);
      }
      return (json.result ?? {}) as T;
    },
    [sessionId],
  );

  const appendTelemetry = useCallback((evt: WireTelemetryEvent) => {
    setWireEvents((prev) => [evt, ...prev].slice(0, 140));
  }, []);

  const invokeToolTurn = useCallback(
    async (
      toolName: string,
      userPrompt: string,
      args: Record<string, unknown> = {},
      catalogOverride?: McpToolDefinition[],
    ) => {
      setLoadingTool(toolName);
      setWorkspaceTab('simulator');
      const now = new Date().toISOString();
      const userTurnId = `turn-u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      setTurns((prev) => [
        ...prev,
        { id: userTurnId, role: 'user', text: userPrompt, timestamp: now },
      ]);

      try {
        const callResult = await rpcPost<McpToolCallResult & { _meta?: Record<string, unknown> }>(
          'tools/call',
          {
            name: toolName,
            arguments: args,
          },
        );

        const activeCatalog = catalogOverride ?? tools;
        const toolMeta = activeCatalog.find((t) => t.name === toolName);
        const normalized = normalizeToolUiMeta(toolMeta?._meta ?? callResult._meta);
        const resourceUri =
          normalized.resourceUri ??
          normalizeToolUiMeta(callResult._meta).resourceUri;

        let widgetTurn: ChatTurn['widget'] | undefined;
        if (resourceUri) {
          const readRes = (await rpcPost('resources/read', { uri: resourceUri })) as {
            contents?: Array<{ uri: string; mimeType: string; text: string }>;
          };
          const contentEntry = readRes.contents?.[0];
          if (contentEntry?.text) {
            const frameId = `frame-${Date.now().toString(36)}`;
            const allowedTools = Array.from(extractAllowedToolNames(normalized.permissions));
            widgetTurn = {
              frameId,
              toolName,
              resourceUri,
              html: contentEntry.text,
              allowedTools,
              toolInput: args,
              toolResult: {
                content: callResult.content ?? [],
                structuredContent: callResult.structuredContent,
                isError: callResult.isError,
              },
              preferredHeight: normalized.preferredHeight ?? 440,
              prefersBorder: normalized.prefersBorder,
            };
            setActiveFrameId(frameId);
          }
        }

        const assistantText =
          callResult.content?.map((c) => c.text).join(' ') ?? `Executed ${toolName}.`;

        setTurns((prev) => [
          ...prev,
          {
            id: `turn-a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            role: 'assistant',
            text: assistantText,
            timestamp: new Date().toISOString(),
            widget: widgetTurn,
          },
        ]);
      } catch (error) {
        setTurns((prev) => [
          ...prev,
          {
            id: `turn-err-${Date.now()}`,
            role: 'system',
            text: error instanceof Error ? error.message : 'Tool execution failed.',
            timestamp: new Date().toISOString(),
          },
        ]);
      } finally {
        setLoadingTool(null);
      }
    },
    [rpcPost, tools],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const listRes = (await rpcPost('tools/list', { includeAppOnly: true })) as {
          tools?: McpToolDefinition[];
        };
        if (cancelled) return;
        const catalog = listRes.tools ?? [];
        setTools(catalog);
        await invokeToolTurn(
          'audit_vendor_invoice',
          QUICK_APPS[0].prompt,
          { invoiceId: 'INV-9042' },
          catalog,
        );
      } catch (err) {
        if (!cancelled) {
          setTurns([
            {
              id: 'boot-err',
              role: 'system',
              text: err instanceof Error ? err.message : 'Failed to initialize MCP session',
              timestamp: new Date().toISOString(),
            },
          ]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // Run once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleWidgetCallTool = useCallback(
    async (toolName: string, args: Record<string, unknown>): Promise<McpToolCallResult> => {
      const res = await rpcPost<McpToolCallResult>('tools/call', {
        name: toolName,
        arguments: args,
      });

      const summary = res.content?.map((c) => c.text).join(' ') ?? `Completed ${toolName}`;
      setTurns((prev) => [
        ...prev,
        {
          id: `turn-cb-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          role: 'assistant',
          text: `[${toolName}] ${summary}`,
          timestamp: new Date().toISOString(),
        },
      ]);
      return res;
    },
    [rpcPost],
  );

  const handleWidgetMessage = useCallback((text: string) => {
    setTurns((prev) => [
      ...prev,
      {
        id: `turn-msg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        role: 'user',
        text,
        timestamp: new Date().toISOString(),
      },
    ]);
  }, []);

  const handlePromptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = promptInput.trim();
    if (!raw || loadingTool) return;
    setPromptInput('');
    const lower = raw.toLowerCase();
    if (lower.includes('cohort') || lower.includes('sql') || lower.includes('retention')) {
      void invokeToolTurn('explore_retention_cohorts', raw, { segment: 'all' });
    } else if (lower.includes('book') || lower.includes('slot') || lower.includes('schedule') || lower.includes('calendar')) {
      void invokeToolTurn('schedule_review_slot', raw, {});
    } else if (lower.includes('pr') || lower.includes('diff') || lower.includes('security')) {
      void invokeToolTurn('review_pr_security_diff', raw, { prNumber: 42 });
    } else if (lower.includes('schema') || lower.includes('build') || lower.includes('custom')) {
      setWorkspaceTab('builder');
    } else {
      void invokeToolTurn('audit_vendor_invoice', raw, { invoiceId: 'INV-9042' });
    }
  };

  const handleResetSession = async () => {
    await rpcPost('session/reset', {});
    setTurns([]);
    setWireEvents([]);
    await invokeToolTurn(
      'audit_vendor_invoice',
      QUICK_APPS[0].prompt,
      { invoiceId: 'INV-9042' },
    );
  };

  const handleMountCompiledWidget = (compiled: {
    appName: string;
    resourceUri: string;
    html: string;
    permissions: string[];
    payload: Record<string, unknown>;
    layout: string;
  }) => {
    const frameId = `frame-custom-${Date.now().toString(36)}`;
    setTurns((prev) => [
      ...prev,
      {
        id: `turn-custom-${Date.now()}`,
        role: 'assistant',
        text: `Compiled "${compiled.appName}" (${compiled.layout}) and mounted ${compiled.resourceUri} inside a sandboxed iframe.`,
        timestamp: new Date().toISOString(),
        widget: {
          frameId,
          toolName: compiled.appName,
          resourceUri: compiled.resourceUri,
          html: compiled.html,
          allowedTools: compiled.permissions,
          toolInput: {},
          toolResult: {
            content: [{ type: 'text', text: `Mounted ${compiled.resourceUri}` }],
            structuredContent: compiled.payload,
          },
          preferredHeight: 420,
          prefersBorder: true,
        },
      },
    ]);
    setActiveFrameId(frameId);
    setWorkspaceTab('simulator');
  };

  const activeWidget = useMemo(() => {
    for (let i = turns.length - 1; i >= 0; i -= 1) {
      const w = turns[i].widget;
      if (w && (!activeFrameId || w.frameId === activeFrameId)) {
        return w;
      }
    }
    return undefined;
  }, [turns, activeFrameId]);

  const activeFrameHandle = activeWidget ? frameRefs.current.get(activeWidget.frameId) : undefined;

  return (
    <div className="studio-shell" data-host-theme={themeName}>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <header className="studio-header">
        <div className="studio-header-inner">
          <div className="studio-brand">
            <div className="studio-brand-mark" aria-hidden="true">
              <TerminalWindow size={18} />
            </div>
            <div>
              <h1 className="studio-brand-title">mcpui Host Studio</h1>
              <p className="studio-brand-sub">
                MCP Apps (ui://) sandbox bridge, theme sync, and schema compiler
              </p>
            </div>
          </div>

          <div className="studio-controls">
            <div className="segmented-group" role="group" aria-label="Host theme">
              <button
                type="button"
                className={`ui-btn ui-btn-seg ${themeName === 'dark-tech' ? 'is-active' : ''}`}
                onClick={() => setThemeName('dark-tech')}
              >
                Dark Tech
              </button>
              <button
                type="button"
                className={`ui-btn ui-btn-seg ${themeName === 'editorial-light' ? 'is-active' : ''}`}
                onClick={() => setThemeName('editorial-light')}
              >
                Editorial Light
              </button>
              <button
                type="button"
                className={`ui-btn ui-btn-seg ${themeName === 'high-contrast-slate' ? 'is-active' : ''}`}
                onClick={() => setThemeName('high-contrast-slate')}
              >
                High Contrast
              </button>
            </div>

            <div className="segmented-group" role="group" aria-label="Host viewport width">
              <button
                type="button"
                className={`ui-btn ui-btn-seg ${viewport === 'fluid' ? 'is-active' : ''}`}
                onClick={() => setViewport('fluid')}
              >
                <Monitor size={14} />
                Desktop
              </button>
              <button
                type="button"
                className={`ui-btn ui-btn-seg ${viewport === 'tablet' ? 'is-active' : ''}`}
                onClick={() => setViewport('tablet')}
              >
                <DeviceTablet size={14} />
                768px
              </button>
              <button
                type="button"
                className={`ui-btn ui-btn-seg ${viewport === 'mobile' ? 'is-active' : ''}`}
                onClick={() => setViewport('mobile')}
              >
                <DeviceMobile size={14} />
                375px
              </button>
            </div>

            <button
              type="button"
              className="ui-btn"
              onClick={handleResetSession}
            >
              <ArrowCounterClockwise size={14} />
              Reset Session
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" className="studio-main">
        <section className="panel-card" aria-label="Chat Host and Schema Compiler">
          <div className="panel-head">
            <div className="segmented-group" role="tablist" aria-label="Workspace mode">
              <button
                type="button"
                role="tab"
                aria-selected={workspaceTab === 'simulator'}
                className={`ui-btn ui-btn-seg ${workspaceTab === 'simulator' ? 'is-active' : ''}`}
                onClick={() => setWorkspaceTab('simulator')}
              >
                <ShieldCheck size={14} />
                Chat Host Simulator
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={workspaceTab === 'builder'}
                className={`ui-btn ui-btn-seg ${workspaceTab === 'builder' ? 'is-active' : ''}`}
                onClick={() => setWorkspaceTab('builder')}
              >
                <Wrench size={14} />
                Custom Schema Builder
              </button>
            </div>

            <span className="ui-badge mono-num">
              theme: {themeName} | {viewport}
            </span>
          </div>

          {workspaceTab === 'simulator' ? (
            <>
              <div className="launcher-strip">
                {QUICK_APPS.map((app) => (
                  <button
                    key={app.toolName}
                    type="button"
                    className="ui-btn"
                    disabled={Boolean(loadingTool)}
                    onClick={() => void invokeToolTurn(app.toolName, app.prompt)}
                  >
                    {renderAppIcon(app.icon)}
                    {app.label}
                  </button>
                ))}
                <button
                  type="button"
                  className="ui-btn"
                  onClick={() => setWorkspaceTab('builder')}
                >
                  <Wrench size={14} />
                  Schema Builder
                </button>
              </div>

              <div className="host-stage-outer">
                <div
                  className={`host-stage-viewport ${
                    viewport === 'tablet'
                      ? 'vp-tablet'
                      : viewport === 'mobile'
                        ? 'vp-mobile'
                        : ''
                  }`}
                >
                  <div className="chat-feed">
                    {turns.map((turn) => (
                      <article
                        key={turn.id}
                        className={`chat-msg ${turn.role === 'user' ? 'is-user' : ''}`}
                      >
                        <div className="chat-msg-head">
                          <span style={{ fontWeight: 600 }}>
                            {turn.role === 'user'
                              ? 'User'
                              : turn.role === 'assistant'
                                ? 'MCP Host Agent'
                                : 'System'}
                          </span>
                          <span className="mono-num">
                            {turn.widget ? turn.widget.resourceUri : turn.timestamp.slice(11, 19)}
                          </span>
                        </div>
                        <p className="chat-msg-body">{turn.text}</p>

                        {turn.widget && (
                          <div
                            onFocus={() => setActiveFrameId(turn.widget!.frameId)}
                            onMouseDown={() => setActiveFrameId(turn.widget!.frameId)}
                          >
                            <McpAppFrame
                              ref={(handle) => {
                                if (handle) {
                                  frameRefs.current.set(turn.widget!.frameId, handle);
                                } else {
                                  frameRefs.current.delete(turn.widget!.frameId);
                                }
                              }}
                              frameId={turn.widget.frameId}
                              resourceUri={turn.widget.resourceUri}
                              html={turn.widget.html}
                              allowedTools={turn.widget.allowedTools}
                              hostContext={hostContext}
                              toolInput={turn.widget.toolInput}
                              toolResult={turn.widget.toolResult}
                              initialHeight={turn.widget.preferredHeight}
                              prefersBorder={turn.widget.prefersBorder}
                              onCallTool={handleWidgetCallTool}
                              onMessage={handleWidgetMessage}
                              onOpenLink={(url) => window.open(url, '_blank', 'noopener,noreferrer')}
                              onTelemetry={appendTelemetry}
                              title={`MCP App ${turn.widget.toolName}`}
                            />
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                </div>
              </div>

              <form className="chat-composer" onSubmit={handlePromptSubmit}>
                <label htmlFor="chat-prompt-input" className="ui-badge" style={{ borderStyle: 'dashed' }}>
                  Prompt
                </label>
                <input
                  id="chat-prompt-input"
                  className="ui-input"
                  style={{ flex: 1, minWidth: '180px' }}
                  placeholder="Try: audit invoice, explore cohorts, schedule slot, or review PR"
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                />
                <button
                  type="submit"
                  className="ui-btn ui-btn-primary"
                  disabled={!promptInput.trim() || Boolean(loadingTool)}
                >
                  <PaperPlaneTilt size={14} />
                  {loadingTool ? 'Running' : 'Run Tool'}
                </button>
              </form>
            </>
          ) : (
            <SchemaBuilderPanel onMountCompiled={handleMountCompiledWidget} />
          )}
        </section>

        <WireInspectorPanel
          events={wireEvents}
          tools={tools}
          hasActiveFrame={Boolean(activeWidget)}
          activeResourceUri={activeWidget?.resourceUri}
          activeNonce={activeFrameHandle?.getNonce()}
          onClearEvents={() => setWireEvents([])}
          onRunProbe={async (probe: SecurityProbeType) => {
            if (!activeWidget) return;
            const handle = frameRefs.current.get(activeWidget.frameId);
            await handle?.runSecurityProbe(probe);
          }}
          onRunSandboxSelfTest={() => {
            if (!activeWidget) return;
            const handle = frameRefs.current.get(activeWidget.frameId);
            handle?.triggerSandboxSelfTest();
          }}
        />
      </main>
    </div>
  );
}
