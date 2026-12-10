'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowCounterClockwise,
  ArrowsInSimple,
  CalendarCheck,
  Database,
  DeviceMobile,
  DeviceTablet,
  GitDiff,
  Monitor,
  PaperPlaneTilt,
  PlugsConnected,
  Receipt,
  ShieldCheck,
  SidebarSimple,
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
type PendingContextItem =
  | { type: 'text'; text: string; label?: string }
  | { type: 'resource_link'; uri: string; title?: string };

interface WidgetSpec {
  frameId: string;
  toolName: string;
  resourceUri: string;
  html: string;
  allowedTools: string[];
  toolSchemas?: Record<string, Record<string, unknown>>;
  toolInput: Record<string, unknown>;
  toolResult: McpToolCallResult;
  preferredHeight: number;
  prefersBorder: boolean;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  timestamp: string;
  attachedContext?: PendingContextItem[];
  widget?: WidgetSpec;
}

const BUILTIN_QUICK_APPS: Array<{
  slug: string;
  slash: string;
  toolName: string;
  label: string;
  prompt: string;
  icon: 'invoice' | 'sql' | 'booking' | 'diff';
}> = [
  {
    slug: 'invoice',
    slash: '/invoice',
    toolName: 'audit_vendor_invoice',
    label: 'Audit Invoice',
    prompt: 'Audit vendor invoice INV-9042 against PO-4410 and GRN-2091.',
    icon: 'invoice',
  },
  {
    slug: 'cohorts',
    slash: '/cohorts',
    toolName: 'explore_retention_cohorts',
    label: 'SQL Cohorts',
    prompt: 'Explore Postgres retention cohorts across Enterprise and Pro tiers.',
    icon: 'sql',
  },
  {
    slug: 'schedule',
    slash: '/schedule',
    toolName: 'schedule_review_slot',
    label: 'Appointments',
    prompt: 'Show available architecture review slots and book a 30-minute session.',
    icon: 'booking',
  },
  {
    slug: 'pr',
    slash: '/pr',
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
  const [pendingContext, setPendingContext] = useState<PendingContextItem[]>([]);
  const [dockedFrameId, setDockedFrameId] = useState<string | null>(null);
  const [promptInput, setPromptInput] = useState('');
  const [loadingTool, setLoadingTool] = useState<string | null>(null);
  const [serverMode, setServerMode] = useState<'builtin' | 'external'>('builtin');
  const [externalUrl, setExternalUrl] = useState('http://127.0.0.1:4180');
  const [externalConnected, setExternalConnected] = useState<string | null>(null);
  const [externalError, setExternalError] = useState<string | null>(null);
  const [activeToolSlug, setActiveToolSlug] = useState<string>('invoice');
  const [sessionId] = useState(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `sess-${Date.now()}`,
  );

  const frameRefs = useRef<Map<string, McpAppFrameHandle>>(new Map());
  const [activeFrameId, setActiveFrameId] = useState<string | null>(null);

  const containerWidth = viewport === 'mobile' ? 355 : viewport === 'tablet' ? 740 : 820;

  const toolSchemasMap = useMemo(() => {
    const map: Record<string, Record<string, unknown>> = {};
    for (const tool of tools) {
      if (tool.inputSchema && typeof tool.inputSchema === 'object') {
        map[tool.name] = tool.inputSchema;
      }
    }
    return map;
  }, [tools]);

  const inlineHostContext = useMemo(() => {
    const ctx = createHostContext(themeName, containerWidth, 780);
    return { ...ctx, displayMode: 'inline' as const };
  }, [themeName, containerWidth]);

  const auxHostContext = useMemo(() => {
    const ctx = createHostContext(themeName, 540, 780);
    return { ...ctx, displayMode: 'aux-pane' as const };
  }, [themeName]);

  const rpcPost = useCallback(
    async <T = Record<string, unknown>>(
      method: string,
      params: Record<string, unknown> = {},
      endpointOverride?: string,
    ): Promise<T> => {
      const targetExternal = endpointOverride ?? (serverMode === 'external' ? externalConnected : null);
      const url = targetExternal ? '/api/mcp/proxy' : '/api/mcp';
      const bodyPayload = targetExternal
        ? {
            endpoint: targetExternal,
            rpc: {
              jsonrpc: '2.0',
              id: `${method}-${Date.now()}`,
              method,
              params,
            },
          }
        : {
            jsonrpc: '2.0',
            id: `${method}-${Date.now()}`,
            method,
            params,
          };

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-mcp-session': sessionId,
        },
        body: JSON.stringify(bodyPayload),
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
    [sessionId, serverMode, externalConnected],
  );

  const appendTelemetry = useCallback((evt: WireTelemetryEvent) => {
    setWireEvents((prev) => [evt, ...prev].slice(0, 160));
  }, []);

  const invokeToolTurn = useCallback(
    async (
      toolName: string,
      userPrompt: string,
      args: Record<string, unknown> = {},
      catalogOverride?: McpToolDefinition[],
      attachedContext?: PendingContextItem[],
    ) => {
      setLoadingTool(toolName);
      setWorkspaceTab('simulator');
      const matchedQuick = BUILTIN_QUICK_APPS.find((q) => q.toolName === toolName);
      if (matchedQuick) setActiveToolSlug(matchedQuick.slug);

      const now = new Date().toISOString();
      const userTurnId = `turn-u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      setTurns((prev) => [
        ...prev,
        {
          id: userTurnId,
          role: 'user',
          text: userPrompt,
          timestamp: now,
          attachedContext: attachedContext && attachedContext.length > 0 ? attachedContext : undefined,
        },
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
          normalized.resourceUri ?? normalizeToolUiMeta(callResult._meta).resourceUri;

        let widgetTurn: WidgetSpec | undefined;
        if (resourceUri) {
          const readRes = await rpcPost<{
            contents?: Array<{ uri: string; mimeType: string; text: string }>;
          }>('resources/read', { uri: resourceUri });
          const contentEntry = readRes.contents?.[0];
          if (contentEntry?.text) {
            const frameId = `frame-${Date.now().toString(36)}`;
            const allowedTools = Array.from(extractAllowedToolNames(normalized.permissions));
            const schemas: Record<string, Record<string, unknown>> = {};
            for (const t of activeCatalog) {
              if (t.inputSchema && typeof t.inputSchema === 'object') {
                schemas[t.name] = t.inputSchema;
              }
            }
            widgetTurn = {
              frameId,
              toolName,
              resourceUri,
              html: contentEntry.text,
              allowedTools,
              toolSchemas: schemas,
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

  // Sync URL query params for deep-linking
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const urlTheme = params.get('theme');
    const urlVp = params.get('viewport');
    const urlApp = params.get('app');

    if (urlTheme === 'dark-tech' || urlTheme === 'editorial-light' || urlTheme === 'high-contrast-slate') {
      setThemeName(urlTheme);
    }
    if (urlVp === 'fluid' || urlVp === 'tablet' || urlVp === 'mobile') {
      setViewport(urlVp);
    }
    if (urlApp === 'builder') {
      setWorkspaceTab('builder');
      setActiveToolSlug('builder');
    }

    let cancelled = false;
    (async () => {
      try {
        const listRes = await rpcPost<{ tools?: McpToolDefinition[] }>('tools/list', {
          includeAppOnly: true,
        });
        if (cancelled) return;
        const catalog = listRes.tools ?? [];
        setTools(catalog);

        const initialQuick =
          BUILTIN_QUICK_APPS.find((q) => q.slug === urlApp) ?? BUILTIN_QUICK_APPS[0];
        await invokeToolTurn(
          initialQuick.toolName,
          initialQuick.prompt,
          initialQuick.toolName === 'audit_vendor_invoice' ? { invoiceId: 'INV-9042' } : {},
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
    // Initial mount only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    params.set('theme', themeName);
    params.set('viewport', viewport);
    params.set('app', workspaceTab === 'builder' ? 'builder' : activeToolSlug);
    const nextUrl = `${window.location.pathname}?${params.toString()}`;
    window.history.replaceState(null, '', nextUrl);
  }, [themeName, viewport, workspaceTab, activeToolSlug]);

  const handleConnectExternal = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = externalUrl.trim();
    if (!cleaned) return;
    setExternalError(null);
    try {
      const listRes = await rpcPost<{ tools?: McpToolDefinition[] }>(
        'tools/list',
        { includeAppOnly: true },
        cleaned,
      );
      const remoteTools = listRes.tools ?? [];
      setTools(remoteTools);
      setExternalConnected(cleaned);
      setServerMode('external');
      setTurns([
        {
          id: `ext-conn-${Date.now()}`,
          role: 'system',
          text: `Connected to external MCP endpoint ${cleaned} (${remoteTools.length} tools discovered).`,
          timestamp: new Date().toISOString(),
        },
      ]);
      const firstUiTool = remoteTools.find((t) => normalizeToolUiMeta(t._meta).resourceUri);
      if (firstUiTool) {
        await invokeToolTurn(
          firstUiTool.name,
          `Run ${firstUiTool.name} on external MCP server`,
          {},
          remoteTools,
        );
      }
    } catch (err) {
      setExternalError(err instanceof Error ? err.message : 'Failed to connect external server');
    }
  };

  const handleDisconnectExternal = async () => {
    setServerMode('builtin');
    setExternalConnected(null);
    setExternalError(null);
    setDockedFrameId(null);
    const listRes = await rpcPost<{ tools?: McpToolDefinition[] }>(
      'tools/list',
      { includeAppOnly: true },
      '',
    );
    const catalog = listRes.tools ?? [];
    setTools(catalog);
    setTurns([]);
    await invokeToolTurn(
      'audit_vendor_invoice',
      BUILTIN_QUICK_APPS[0].prompt,
      { invoiceId: 'INV-9042' },
      catalog,
    );
  };

  const handleWidgetCallTool = useCallback(
    async (toolName: string, args: Record<string, unknown>): Promise<McpToolCallResult> => {
      const isKnownTool = tools.some((t) => t.name === toolName);
      const targetName =
        serverMode === 'builtin' && !isKnownTool ? 'submit_schema_payload' : toolName;
      const targetArgs =
        serverMode === 'builtin' && !isKnownTool ? { _customTool: toolName, ...args } : args;

      const res = await rpcPost<McpToolCallResult>('tools/call', {
        name: targetName,
        arguments: targetArgs,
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
    [rpcPost, tools, serverMode],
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

  const handleUpdateModelContext = useCallback((content: PendingContextItem[]) => {
    if (!content || content.length === 0) {
      setPendingContext([]);
      return;
    }
    setPendingContext((prev) => [...prev, ...content].slice(-5));
  }, []);

  const runSlashOrPrompt = (rawText: string) => {
    const raw = rawText.trim();
    if (!raw || loadingTool) return;
    const contextSnapshot = pendingContext.length > 0 ? pendingContext.slice() : undefined;
    setPromptInput('');
    setPendingContext([]);

    const lower = raw.toLowerCase();
    if (lower.startsWith('/builder') || lower.includes('schema') || lower.includes('custom')) {
      setWorkspaceTab('builder');
      return;
    }

    if (serverMode === 'external') {
      const matchedExt =
        externalUiTools.find(
          (t) =>
            lower.includes(t.name.toLowerCase()) ||
            (t.title && lower.includes(t.title.toLowerCase())),
        ) ?? externalUiTools[0];
      if (matchedExt) {
        void invokeToolTurn(matchedExt.name, raw, {}, undefined, contextSnapshot);
      }
      return;
    }

    const slashMatch = BUILTIN_QUICK_APPS.find((q) => lower.startsWith(q.slash));
    if (slashMatch) {
      void invokeToolTurn(
        slashMatch.toolName,
        slashMatch.prompt,
        slashMatch.toolName === 'audit_vendor_invoice' ? { invoiceId: 'INV-9042' } : {},
        undefined,
        contextSnapshot,
      );
      return;
    }

    if (lower.includes('cohort') || lower.includes('sql') || lower.includes('retention')) {
      void invokeToolTurn('explore_retention_cohorts', raw, { segment: 'all' }, undefined, contextSnapshot);
    } else if (lower.includes('book') || lower.includes('slot') || lower.includes('schedule') || lower.includes('calendar')) {
      void invokeToolTurn('schedule_review_slot', raw, {}, undefined, contextSnapshot);
    } else if (lower.includes('pr') || lower.includes('diff') || lower.includes('security')) {
      void invokeToolTurn('review_pr_security_diff', raw, { prNumber: 42 }, undefined, contextSnapshot);
    } else {
      void invokeToolTurn('audit_vendor_invoice', raw, { invoiceId: 'INV-9042' }, undefined, contextSnapshot);
    }
  };

  const handlePromptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runSlashOrPrompt(promptInput);
  };

  const handleResetSession = async () => {
    if (serverMode === 'builtin') {
      await rpcPost('session/reset', {});
    }
    setTurns([]);
    setWireEvents([]);
    setPendingContext([]);
    setDockedFrameId(null);
    if (serverMode === 'builtin') {
      await invokeToolTurn(
        'audit_vendor_invoice',
        BUILTIN_QUICK_APPS[0].prompt,
        { invoiceId: 'INV-9042' },
      );
    }
  };

  const handleMountCompiledWidget = (compiled: {
    appName: string;
    resourceUri: string;
    html: string;
    permissions: string[];
    payload: Record<string, unknown>;
    schema: Record<string, unknown>;
    layout: string;
  }) => {
    const frameId = `frame-custom-${Date.now().toString(36)}`;
    const schemas: Record<string, Record<string, unknown>> = {
      ...toolSchemasMap,
    };
    const primaryPerm = compiled.permissions[0];
    if (primaryPerm && primaryPerm !== 'submit_schema_payload') {
      schemas[primaryPerm] = compiled.schema;
    }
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
          toolSchemas: schemas,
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

  const dockedWidget = useMemo(() => {
    if (!dockedFrameId) return undefined;
    for (const turn of turns) {
      if (turn.widget && turn.widget.frameId === dockedFrameId) {
        return turn.widget;
      }
    }
    return undefined;
  }, [turns, dockedFrameId]);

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
  const externalUiTools = useMemo(
    () => tools.filter((t) => Boolean(normalizeToolUiMeta(t._meta).resourceUri)),
    [tools],
  );
  const showSlashMenu = promptInput.startsWith('/');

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
              {serverMode === 'external' ? 'external-mcp' : 'builtin-mcp'} | {themeName} | {viewport}
            </span>
          </div>

          <form className="endpoint-bar" onSubmit={handleConnectExternal}>
            <span className="ui-badge">
              <PlugsConnected size={13} />
              MCP Server
            </span>
            <input
              aria-label="External HTTP MCP server URL"
              className="ui-input mono-num endpoint-input"
              value={externalUrl}
              onChange={(e) => setExternalUrl(e.target.value)}
              placeholder="http://127.0.0.1:4180"
            />
            <button type="submit" className="ui-btn">
              Connect Endpoint
            </button>
            {serverMode === 'external' && (
              <button type="button" className="ui-btn" onClick={handleDisconnectExternal}>
                Use Built-in Demo
              </button>
            )}
            {externalError && (
              <span className="ui-badge ui-badge-danger">{externalError}</span>
            )}
          </form>

          {workspaceTab === 'simulator' ? (
            <>
              <div className="launcher-strip">
                {serverMode === 'builtin'
                  ? BUILTIN_QUICK_APPS.map((app) => (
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
                    ))
                  : externalUiTools.map((tool) => (
                      <button
                        key={tool.name}
                        type="button"
                        className="ui-btn"
                        disabled={Boolean(loadingTool)}
                        onClick={() =>
                          void invokeToolTurn(tool.name, `Invoke ${tool.name} on external server`)
                        }
                      >
                        <PlugsConnected size={14} />
                        {tool.title ?? tool.name}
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
                    {turns.map((turn) => {
                      const isDocked = turn.widget && dockedFrameId === turn.widget.frameId;
                      return (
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
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              {turn.widget && (
                                <button
                                  type="button"
                                  className="ui-btn"
                                  style={{ minHeight: '26px', padding: '0 8px' }}
                                  onClick={() =>
                                    setDockedFrameId((prev) =>
                                      prev === turn.widget!.frameId ? null : turn.widget!.frameId,
                                    )
                                  }
                                >
                                  {isDocked ? <ArrowsInSimple size={13} /> : <SidebarSimple size={13} />}
                                  {isDocked ? 'Return Inline' : 'Dock to Aux Pane'}
                                </button>
                              )}
                              <span className="mono-num">
                                {turn.widget ? turn.widget.resourceUri : turn.timestamp.slice(11, 19)}
                              </span>
                            </div>
                          </div>

                          {turn.attachedContext && turn.attachedContext.length > 0 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                              {turn.attachedContext.map((ctx, idx) => (
                                <span key={idx} className="ui-badge ui-badge-ok">
                                  Context: {ctx.type === 'text' ? (ctx.label ?? ctx.text.slice(0, 32)) : (ctx.title ?? ctx.uri)}
                                </span>
                              ))}
                            </div>
                          )}

                          <p className="chat-msg-body">{turn.text}</p>

                          {turn.widget && !isDocked && (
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
                                toolSchemas={turn.widget.toolSchemas ?? toolSchemasMap}
                                hostContext={inlineHostContext}
                                toolInput={turn.widget.toolInput}
                                toolResult={turn.widget.toolResult}
                                initialHeight={turn.widget.preferredHeight}
                                prefersBorder={turn.widget.prefersBorder}
                                onCallTool={handleWidgetCallTool}
                                onMessage={handleWidgetMessage}
                                onUpdateModelContext={handleUpdateModelContext}
                                onOpenLink={(url) => window.open(url, '_blank', 'noopener,noreferrer')}
                                onTelemetry={appendTelemetry}
                                title={`MCP App ${turn.widget.toolName}`}
                              />
                            </div>
                          )}

                          {turn.widget && isDocked && (
                            <div className="wire-row">
                              <span style={{ fontSize: '12px', color: 'var(--host-muted)' }}>
                                Widget docked in Aux Pane ({turn.widget.resourceUri}).
                              </span>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </div>
              </div>

              {pendingContext.length > 0 && (
                <div className="context-tray" aria-label="Pending model context">
                  <span style={{ fontSize: '11px', color: 'var(--host-muted)', fontWeight: 600 }}>
                    Pending Context:
                  </span>
                  {pendingContext.map((item, idx) => {
                    const label =
                      item.type === 'text'
                        ? (item.label ?? item.text.slice(0, 28))
                        : (item.title ?? item.uri);
                    return (
                      <span
                        key={idx}
                        className="context-pill"
                        title={item.type === 'text' ? item.text : item.uri}
                      >
                        {label}
                        <button
                          type="button"
                          className="context-pill-remove"
                          aria-label={`Remove ${label} context`}
                          onClick={() =>
                            setPendingContext((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          x
                        </button>
                      </span>
                    );
                  })}
                  <button
                    type="button"
                    className="ui-btn"
                    style={{ minHeight: '24px', padding: '0 8px' }}
                    onClick={() => setPendingContext([])}
                  >
                    Clear Context
                  </button>
                </div>
              )}

              {showSlashMenu && (
                <div className="slash-menu" role="listbox" aria-label="Slash commands">
                  {BUILTIN_QUICK_APPS.map((q) => (
                    <button
                      key={q.slash}
                      type="button"
                      className="ui-btn"
                      style={{ minHeight: '28px' }}
                      onClick={() => runSlashOrPrompt(q.slash)}
                    >
                      <span className="mono-num">{q.slash}</span>
                      <span>{q.label}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    className="ui-btn"
                    style={{ minHeight: '28px' }}
                    onClick={() => runSlashOrPrompt('/builder')}
                  >
                    <span className="mono-num">/builder</span>
                    <span>Schema Builder</span>
                  </button>
                </div>
              )}

              <form className="chat-composer" onSubmit={handlePromptSubmit}>
                <label htmlFor="chat-prompt-input" className="ui-badge" style={{ borderStyle: 'dashed' }}>
                  Prompt
                </label>
                <input
                  id="chat-prompt-input"
                  className="ui-input prompt-input"
                  placeholder="Type / for commands, or try: audit invoice, explore cohorts, schedule slot"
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
            <SchemaBuilderPanel
              hostContext={inlineHostContext}
              onCallTool={handleWidgetCallTool}
              onTelemetry={appendTelemetry}
              onMountCompiled={handleMountCompiledWidget}
            />
          )}
        </section>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
          {dockedWidget && (
            <section className="aux-pane-card" aria-label="Docked Aux Pane">
              <div className="aux-pane-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span className="ui-badge ui-badge-ok">Aux Pane</span>
                  <span className="mono-num" style={{ fontSize: '12px', fontWeight: 600 }}>
                    {dockedWidget.resourceUri}
                  </span>
                </div>
                <button
                  type="button"
                  className="ui-btn"
                  style={{ minHeight: '28px' }}
                  onClick={() => setDockedFrameId(null)}
                >
                  <ArrowsInSimple size={14} />
                  Return Inline
                </button>
              </div>
              <div style={{ padding: '10px' }}>
                <McpAppFrame
                  ref={(handle) => {
                    if (handle) {
                      frameRefs.current.set(dockedWidget.frameId, handle);
                    } else {
                      frameRefs.current.delete(dockedWidget.frameId);
                    }
                  }}
                  frameId={dockedWidget.frameId}
                  resourceUri={dockedWidget.resourceUri}
                  html={dockedWidget.html}
                  allowedTools={dockedWidget.allowedTools}
                  toolSchemas={dockedWidget.toolSchemas ?? toolSchemasMap}
                  hostContext={auxHostContext}
                  toolInput={dockedWidget.toolInput}
                  toolResult={dockedWidget.toolResult}
                  initialHeight={dockedWidget.preferredHeight}
                  prefersBorder={dockedWidget.prefersBorder}
                  onCallTool={handleWidgetCallTool}
                  onMessage={handleWidgetMessage}
                  onUpdateModelContext={handleUpdateModelContext}
                  onOpenLink={(url) => window.open(url, '_blank', 'noopener,noreferrer')}
                  onTelemetry={appendTelemetry}
                  title={`Aux Pane ${dockedWidget.toolName}`}
                />
              </div>
            </section>
          )}

          <WireInspectorPanel
            events={wireEvents}
            tools={tools}
            hasActiveFrame={Boolean(activeWidget)}
            activeResourceUri={activeWidget?.resourceUri}
            activeNonce={activeFrameHandle?.getNonce()}
            activeCspPolicy={activeFrameHandle?.getCspPolicy()}
            activeHardenedSource={activeFrameHandle?.getHardenedSource()}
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
        </div>
      </main>
    </div>
  );
}
