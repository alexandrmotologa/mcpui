import {
  HostCapabilities,
  HostContext,
  MCPUI_BRIDGE_CHANNEL,
  MCPUI_PROTOCOL_VERSION,
} from '@mtlg/mcpui-protocol';

export interface McpAppBootstrap {
  nonce: string;
  resourceUri: string;
  initialThemeCss?: Record<string, string>;
}

export interface McpAppToolResult {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export interface McpAppHandlers {
  onToolInput?: (args: Record<string, unknown>) => void;
  onToolResult?: (result: McpAppToolResult) => void;
  onToolCancelled?: (reason: string) => void;
  onHostContextChanged?: (context: HostContext) => void;
  onSandboxProbeResult?: (report: SandboxProbeReport) => void;
}

export interface SandboxProbeReport {
  opaqueOrigin: string;
  parentDomBlocked: boolean;
  cookiesIsolated: boolean;
  storageIsolated: boolean;
  isTopWindow: boolean;
}

declare global {
  interface Window {
    __MCPUI_BOOTSTRAP__?: McpAppBootstrap;
  }
}

export function applyHostThemeTokens(
  variables: Record<string, string> | undefined,
  theme?: 'dark' | 'light',
): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme) {
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
  }
  if (!variables) return;
  for (const [key, value] of Object.entries(variables)) {
    if (key.startsWith('--') && typeof value === 'string') {
      root.style.setProperty(key, value);
    }
  }
}

export function runInFrameIsolationProbe(): SandboxProbeReport {
  let parentDomBlocked = false;
  try {
    void window.parent.document.cookie;
  } catch {
    parentDomBlocked = true;
  }

  let cookiesIsolated = false;
  try {
    cookiesIsolated = document.cookie === '';
  } catch {
    cookiesIsolated = true;
  }

  let storageIsolated = false;
  try {
    void window.localStorage;
  } catch {
    storageIsolated = true;
  }

  return {
    opaqueOrigin: window.location.origin,
    parentDomBlocked,
    cookiesIsolated,
    storageIsolated,
    isTopWindow: window.top === window,
  };
}

export class McpAppClient {
  private readonly appInfo: { name: string; version: string };
  private readonly handlers: McpAppHandlers;
  private readonly pending = new Map<
    string | number,
    { resolve: (value: unknown) => void; reject: (err: Error) => void }
  >();
  private reqSeq = 0;
  private hostContext: HostContext | null = null;
  private hostCapabilities: HostCapabilities | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private resizeTimer: ReturnType<typeof setTimeout> | null = null;
  private lastReportedHeight = 0;
  private listener: ((event: MessageEvent) => void) | null = null;

  constructor(appInfo: { name: string; version: string }, handlers: McpAppHandlers = {}) {
    this.appInfo = appInfo;
    this.handlers = handlers;
  }

  private getBootstrap(): McpAppBootstrap {
    const boot = typeof window !== 'undefined' ? window.__MCPUI_BOOTSTRAP__ : undefined;
    if (!boot || !boot.nonce) {
      return { nonce: 'uninitialized', resourceUri: 'ui://unknown' };
    }
    return boot;
  }

  public getHostContext(): HostContext | null {
    return this.hostContext;
  }

  public getHostCapabilities(): HostCapabilities | null {
    return this.hostCapabilities;
  }

  private post(payload: unknown): void {
    const boot = this.getBootstrap();
    window.parent.postMessage(
      {
        channel: MCPUI_BRIDGE_CHANNEL,
        nonce: boot.nonce,
        payload,
      },
      '*',
    );
  }

  private request<T = unknown>(method: string, params?: unknown): Promise<T> {
    this.reqSeq += 1;
    const id = `app-req-${this.reqSeq}`;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      this.post({
        jsonrpc: '2.0',
        id,
        method,
        params,
      });
    });
  }

  private notify(method: string, params?: unknown): void {
    this.post({
      jsonrpc: '2.0',
      method,
      params,
    });
  }

  public async connect(): Promise<{
    hostCapabilities: HostCapabilities;
    hostContext: HostContext;
  }> {
    const boot = this.getBootstrap();
    applyHostThemeTokens(boot.initialThemeCss);

    this.listener = (event: MessageEvent) => {
      const data = event.data;
      if (
        typeof data !== 'object' ||
        data === null ||
        data.channel !== MCPUI_BRIDGE_CHANNEL ||
        data.nonce !== boot.nonce
      ) {
        return;
      }

      const payload = data.payload as Record<string, unknown> | undefined;
      if (!payload) return;

      if ('id' in payload && !('method' in payload)) {
        const entry = this.pending.get(payload.id as string | number);
        if (!entry) return;
        this.pending.delete(payload.id as string | number);
        if (payload.error && typeof payload.error === 'object') {
          const err = payload.error as { code?: number; message?: string };
          entry.reject(new Error(`[${err.code ?? -32000}] ${err.message ?? 'RPC error'}`));
        } else {
          entry.resolve(payload.result);
        }
        return;
      }

      if (typeof payload.method === 'string') {
        const params = (payload.params ?? {}) as Record<string, unknown>;
        switch (payload.method) {
          case 'ui/notifications/tool-input': {
            const args = (params.arguments ?? {}) as Record<string, unknown>;
            this.handlers.onToolInput?.(args);
            break;
          }
          case 'ui/notifications/tool-result': {
            this.handlers.onToolResult?.(params as unknown as McpAppToolResult);
            break;
          }
          case 'ui/notifications/tool-cancelled': {
            this.handlers.onToolCancelled?.(String(params.reason ?? 'Cancelled'));
            break;
          }
          case 'ui/notifications/host-context-changed': {
            const ctx = params as unknown as HostContext;
            this.hostContext = ctx;
            applyHostThemeTokens(ctx.styles?.variables, ctx.theme);
            this.handlers.onHostContextChanged?.(ctx);
            break;
          }
          case 'ui/notifications/run-sandbox-probe': {
            const report = runInFrameIsolationProbe();
            this.handlers.onSandboxProbeResult?.(report);
            break;
          }
        }
      }
    };

    window.addEventListener('message', this.listener);

    const initResult = await this.request<{
      hostCapabilities: HostCapabilities;
      hostContext: HostContext;
    }>('ui/initialize', {
      protocolVersion: MCPUI_PROTOCOL_VERSION,
      appInfo: this.appInfo,
      appCapabilities: {},
    });

    this.hostCapabilities = initResult.hostCapabilities;
    this.hostContext = initResult.hostContext;
    applyHostThemeTokens(initResult.hostContext.styles?.variables, initResult.hostContext.theme);

    this.notify('ui/notifications/initialized', {});
    this.installResizeObserver();

    return initResult;
  }

  public installResizeObserver(): void {
    if (typeof ResizeObserver === 'undefined' || typeof document === 'undefined') return;
    const emitSize = () => {
      const height = Math.ceil(document.documentElement.scrollHeight || document.body.scrollHeight);
      const width = Math.ceil(document.documentElement.clientWidth || document.body.clientWidth);
      if (height > 0 && Math.abs(height - this.lastReportedHeight) >= 2) {
        this.lastReportedHeight = height;
        this.notify('ui/size-change', { width, height });
      }
    };

    this.resizeObserver = new ResizeObserver(() => {
      if (this.resizeTimer) clearTimeout(this.resizeTimer);
      this.resizeTimer = setTimeout(emitSize, 16);
    });
    this.resizeObserver.observe(document.body);
    setTimeout(emitSize, 20);
  }

  public callTool(
    name: string,
    args: Record<string, unknown> = {},
    idempotencyKey?: string,
  ): Promise<McpAppToolResult> {
    return this.request<McpAppToolResult>('ui/call-tool', {
      name,
      arguments: args,
      idempotencyKey,
    });
  }

  public sendMessage(text: string): Promise<{ accepted: boolean }> {
    return this.request<{ accepted: boolean }>('ui/message', {
      role: 'user',
      content: [{ type: 'text', text }],
    });
  }

  public updateModelContext(
    content: Array<
      | { type: 'text'; text: string; label?: string }
      | { type: 'resource_link'; uri: string; title?: string }
    >,
  ): Promise<{ updated: boolean }> {
    return this.request<{ updated: boolean }>('ui/update-model-context', { content });
  }

  public openLink(url: string): Promise<{ opened: string }> {
    return this.request<{ opened: string }>('ui/open-link', { url });
  }

  public destroy(): void {
    if (this.listener) {
      window.removeEventListener('message', this.listener);
      this.listener = null;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.resizeTimer) {
      clearTimeout(this.resizeTimer);
      this.resizeTimer = null;
    }
    this.pending.clear();
  }
}

export function defineMcpApp(
  appInfo: { name: string; version: string },
  handlers: McpAppHandlers = {},
): McpAppClient {
  return new McpAppClient(appInfo, handlers);
}
