import {
  BridgeEnvelopeSchema,
  HostCapabilities,
  HostContext,
  MAX_CONCURRENT_TOOL_CALLS,
  MCPUI_BRIDGE_CHANNEL,
  MCPUI_ERROR_CODES,
  MCPUI_PROTOCOL_VERSION,
  McpUiRpcError,
  UiCallToolParamsSchema,
  UiInitializeParamsSchema,
  UiMessageParamsSchema,
  UiOpenLinkParamsSchema,
  UiSizeChangeParamsSchema,
  UiUpdateModelContextParamsSchema,
  WireTelemetryEvent,
  assertNoPrototypePollution,
  constantTimeEqual,
  validateArgumentsAgainstJsonSchema,
  validateExternalUrl,
} from '@mtlg/mcpui-protocol';

export interface McpToolCallResult {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export interface BridgeHandlers {
  onCallTool: (
    toolName: string,
    args: Record<string, unknown>,
    idempotencyKey?: string,
  ) => Promise<McpToolCallResult>;
  onMessage?: (text: string) => void | Promise<void>;
  onUpdateModelContext?: (
    content: Array<
      | { type: 'text'; text: string; label?: string }
      | { type: 'resource_link'; uri: string; title?: string }
    >,
  ) => void;
  onOpenLink?: (url: string) => void;
  onResize?: (width: number | undefined, height: number) => void;
  onReady?: () => void;
  onTelemetry?: (event: WireTelemetryEvent) => void;
}

export interface BridgeControllerConfig {
  frameId: string;
  resourceUri: string;
  nonce: string;
  allowedTools: string[];
  toolSchemas?: Record<string, Record<string, unknown>>;
  hostContext: HostContext;
  hostCapabilities?: HostCapabilities;
  handlers: BridgeHandlers;
  postToWidget: (envelope: {
    channel: typeof MCPUI_BRIDGE_CHANNEL;
    nonce: string;
    payload: unknown;
  }) => void;
}

export type SecurityProbeType =
  | 'unauthorized-tool'
  | 'forged-nonce'
  | 'prototype-pollution'
  | 'unsafe-link'
  | 'invalid-params';

export class McpAppBridgeController {
  public readonly frameId: string;
  public readonly resourceUri: string;
  public readonly nonce: string;
  private readonly allowedTools: Set<string>;
  private readonly toolSchemas: Record<string, Record<string, unknown>>;
  private hostContext: HostContext;
  private readonly hostCapabilities: HostCapabilities;
  private readonly handlers: BridgeHandlers;
  private readonly postToWidget: BridgeControllerConfig['postToWidget'];
  private inFlightCalls = 0;
  private initialized = false;
  private eventSeq = 0;

  constructor(config: BridgeControllerConfig) {
    this.frameId = config.frameId;
    this.resourceUri = config.resourceUri;
    this.nonce = config.nonce;
    this.allowedTools = new Set(config.allowedTools);
    this.toolSchemas = config.toolSchemas ?? {};
    this.hostContext = config.hostContext;
    this.hostCapabilities = config.hostCapabilities ?? {
      serverTools: { listChanged: true },
      message: { supported: true },
      updateModelContext: { supported: true },
      openLinks: { supported: true },
    };
    this.handlers = config.handlers;
    this.postToWidget = config.postToWidget;
  }

  public isReady(): boolean {
    return this.initialized;
  }

  public getAllowedTools(): string[] {
    return Array.from(this.allowedTools);
  }

  public updateHostContext(nextContext: HostContext): void {
    this.hostContext = nextContext;
    if (!this.initialized) return;
    this.sendNotification('ui/notifications/host-context-changed', nextContext);
  }

  public pushToolInput(args: Record<string, unknown>): void {
    this.sendNotification('ui/notifications/tool-input', { arguments: args });
  }

  public pushToolResult(result: McpToolCallResult): void {
    this.sendNotification('ui/notifications/tool-result', result);
  }

  public pushToolCancelled(reason: string): void {
    this.sendNotification('ui/notifications/tool-cancelled', { reason });
  }

  public sendNotification(method: string, params: unknown): void {
    const payload = {
      jsonrpc: '2.0' as const,
      method,
      params,
    };
    this.postToWidget({
      channel: MCPUI_BRIDGE_CHANNEL,
      nonce: this.nonce,
      payload,
    });
    this.emitTelemetry({
      direction: 'host->widget',
      method,
      nonceValid: true,
      status: 'ok',
      payload,
    });
  }

  private sendResponse(
    id: string | number,
    result?: unknown,
    error?: { code: number; message: string; data?: unknown },
    method = 'response',
    latencyMs?: number,
  ): void {
    const payload = error
      ? { jsonrpc: '2.0' as const, id, error }
      : { jsonrpc: '2.0' as const, id, result };

    this.postToWidget({
      channel: MCPUI_BRIDGE_CHANNEL,
      nonce: this.nonce,
      payload,
    });
    this.emitTelemetry({
      direction: 'host->widget',
      method,
      nonceValid: true,
      status: error ? 'error' : 'ok',
      errorCode: error?.code,
      latencyMs,
      payload,
    });
  }

  private emitTelemetry(partial: {
    direction: WireTelemetryEvent['direction'];
    method: string;
    nonceValid: boolean;
    status: WireTelemetryEvent['status'];
    errorCode?: number;
    latencyMs?: number;
    payload: unknown;
  }): void {
    this.eventSeq += 1;
    this.handlers.onTelemetry?.({
      id: `${this.frameId}-evt-${this.eventSeq}`,
      timestamp: new Date().toISOString(),
      frameId: this.frameId,
      resourceUri: this.resourceUri,
      ...partial,
    });
  }

  /**
   * Validates and handles an incoming `postMessage` payload from the sandboxed iframe.
   */
  public async handleIncomingMessage(
    rawData: unknown,
    sourceMatches: boolean,
  ): Promise<{ handled: boolean; errorCode?: number }> {
    if (!sourceMatches) {
      return { handled: false };
    }

    if (
      typeof rawData !== 'object' ||
      rawData === null ||
      (rawData as Record<string, unknown>).channel !== MCPUI_BRIDGE_CHANNEL
    ) {
      return { handled: false };
    }

    const parsedEnvelope = BridgeEnvelopeSchema.safeParse(rawData);
    if (!parsedEnvelope.success) {
      this.emitTelemetry({
        direction: 'blocked',
        method: 'invalid-envelope',
        nonceValid: false,
        status: 'blocked',
        errorCode: MCPUI_ERROR_CODES.INVALID_REQUEST,
        payload: rawData,
      });
      return { handled: true, errorCode: MCPUI_ERROR_CODES.INVALID_REQUEST };
    }

    const { nonce, payload } = parsedEnvelope.data;
    const method = 'method' in payload ? payload.method : 'response';
    const requestId = 'id' in payload ? payload.id : undefined;

    if (!constantTimeEqual(nonce, this.nonce)) {
      const rpcError = new McpUiRpcError(
        MCPUI_ERROR_CODES.UNAUTHORIZED_WIDGET_CAPABILITY,
        'Rejected widget message: session nonce mismatch',
        { frameId: this.frameId, method },
      );
      this.emitTelemetry({
        direction: 'blocked',
        method,
        nonceValid: false,
        status: 'blocked',
        errorCode: rpcError.code,
        payload: { receivedNonce: `${nonce.slice(0, 6)}...`, method },
      });
      if (requestId !== undefined) {
        this.sendResponse(requestId, undefined, rpcError.toJsonRpcError(), method);
      }
      return { handled: true, errorCode: rpcError.code };
    }

    if (!('method' in payload)) {
      return { handled: true };
    }

    const start = Date.now();
    this.emitTelemetry({
      direction: 'widget->host',
      method,
      nonceValid: true,
      status: 'ok',
      payload,
    });

    try {
      assertNoPrototypePollution(payload.params);

      switch (method) {
        case 'ui/initialize': {
          const parsed = UiInitializeParamsSchema.safeParse(payload.params ?? {});
          if (!parsed.success) {
            throw new McpUiRpcError(
              MCPUI_ERROR_CODES.INVALID_PARAMS,
              'Invalid ui/initialize params',
              parsed.error.flatten(),
            );
          }
          if (requestId !== undefined) {
            this.sendResponse(
              requestId,
              {
                protocolVersion: MCPUI_PROTOCOL_VERSION,
                hostInfo: { name: 'mcpui-host-studio', version: '0.1.0' },
                hostCapabilities: this.hostCapabilities,
                hostContext: this.hostContext,
              },
              undefined,
              method,
            );
          }
          return { handled: true };
        }

        case 'ui/notifications/initialized': {
          this.initialized = true;
          this.handlers.onReady?.();
          return { handled: true };
        }

        case 'ui/size-change': {
          const parsed = UiSizeChangeParamsSchema.safeParse(payload.params);
          if (!parsed.success) {
            throw new McpUiRpcError(
              MCPUI_ERROR_CODES.INVALID_PARAMS,
              'Invalid ui/size-change params',
              parsed.error.flatten(),
            );
          }
          this.handlers.onResize?.(parsed.data.width, parsed.data.height);
          return { handled: true };
        }

        case 'ui/call-tool': {
          const parsed = UiCallToolParamsSchema.safeParse(payload.params);
          if (!parsed.success) {
            throw new McpUiRpcError(
              MCPUI_ERROR_CODES.INVALID_PARAMS,
              'Invalid ui/call-tool params',
              parsed.error.flatten(),
            );
          }
          const { name, arguments: args, idempotencyKey } = parsed.data;
          if (!this.allowedTools.has(name)) {
            throw new McpUiRpcError(
              MCPUI_ERROR_CODES.UNAUTHORIZED_WIDGET_CAPABILITY,
              `Unauthorized tool call "${name}": not declared in _meta.ui.permissions`,
              {
                requestedTool: name,
                allowedTools: Array.from(this.allowedTools),
              },
            );
          }
          if (this.inFlightCalls >= MAX_CONCURRENT_TOOL_CALLS) {
            throw new McpUiRpcError(
              MCPUI_ERROR_CODES.CONCURRENCY_LIMIT_EXCEEDED,
              `Exceeded maximum concurrent widget tool calls (${MAX_CONCURRENT_TOOL_CALLS})`,
            );
          }

          const registeredSchema = this.toolSchemas[name];
          if (registeredSchema) {
            validateArgumentsAgainstJsonSchema(args, registeredSchema, name);
          }

          this.inFlightCalls += 1;
          try {
            const result = await this.handlers.onCallTool(name, args, idempotencyKey);
            if (requestId !== undefined) {
              this.sendResponse(requestId, result, undefined, method, Date.now() - start);
            }
            return { handled: true };
          } finally {
            this.inFlightCalls = Math.max(0, this.inFlightCalls - 1);
          }
        }

        case 'ui/message': {
          if (!this.hostCapabilities.message?.supported) {
            throw new McpUiRpcError(
              MCPUI_ERROR_CODES.UNAUTHORIZED_WIDGET_CAPABILITY,
              'Host surface does not support ui/message',
            );
          }
          const parsed = UiMessageParamsSchema.safeParse(payload.params);
          if (!parsed.success) {
            throw new McpUiRpcError(
              MCPUI_ERROR_CODES.INVALID_PARAMS,
              'Invalid ui/message params',
              parsed.error.flatten(),
            );
          }
          const combinedText = parsed.data.content.map((c) => c.text).join('\n');
          await this.handlers.onMessage?.(combinedText);
          if (requestId !== undefined) {
            this.sendResponse(requestId, { accepted: true }, undefined, method);
          }
          return { handled: true };
        }

        case 'ui/update-model-context': {
          if (!this.hostCapabilities.updateModelContext?.supported) {
            throw new McpUiRpcError(
              MCPUI_ERROR_CODES.UNAUTHORIZED_WIDGET_CAPABILITY,
              'Host surface does not support ui/update-model-context',
            );
          }
          const parsed = UiUpdateModelContextParamsSchema.safeParse(payload.params);
          if (!parsed.success) {
            throw new McpUiRpcError(
              MCPUI_ERROR_CODES.INVALID_PARAMS,
              'Invalid ui/update-model-context params',
              parsed.error.flatten(),
            );
          }
          this.handlers.onUpdateModelContext?.(parsed.data.content);
          if (requestId !== undefined) {
            this.sendResponse(requestId, { updated: true }, undefined, method);
          }
          return { handled: true };
        }

        case 'ui/open-link': {
          const parsed = UiOpenLinkParamsSchema.safeParse(payload.params);
          if (!parsed.success) {
            throw new McpUiRpcError(
              MCPUI_ERROR_CODES.INVALID_PARAMS,
              'Invalid ui/open-link params',
            );
          }
          const safeUrl = validateExternalUrl(parsed.data.url);
          this.handlers.onOpenLink?.(safeUrl.toString());
          if (requestId !== undefined) {
            this.sendResponse(requestId, { opened: safeUrl.toString() }, undefined, method);
          }
          return { handled: true };
        }

        default: {
          throw new McpUiRpcError(
            MCPUI_ERROR_CODES.METHOD_NOT_FOUND,
            `Unsupported MCP App bridge method: ${method}`,
          );
        }
      }
    } catch (error) {
      const rpcError =
        error instanceof McpUiRpcError
          ? error
          : new McpUiRpcError(
              MCPUI_ERROR_CODES.INTERNAL_ERROR,
              error instanceof Error ? error.message : 'Internal bridge error',
            );
      this.emitTelemetry({
        direction: 'blocked',
        method,
        nonceValid: true,
        status: 'blocked',
        errorCode: rpcError.code,
        latencyMs: Date.now() - start,
        payload: rpcError.toJsonRpcError(),
      });
      if (requestId !== undefined) {
        this.sendResponse(requestId, undefined, rpcError.toJsonRpcError(), method);
      }
      return { handled: true, errorCode: rpcError.code };
    }
  }

  /**
   * Executes a live security probe against the host bridge enforcement layer.
   */
  public async runSecurityProbe(probe: SecurityProbeType): Promise<{
    blocked: boolean;
    errorCode?: number;
    summary: string;
  }> {
    const id = `probe-${probe}-${Date.now()}`;

    switch (probe) {
      case 'unauthorized-tool': {
        const res = await this.handleIncomingMessage(
          {
            channel: MCPUI_BRIDGE_CHANNEL,
            nonce: this.nonce,
            payload: {
              jsonrpc: '2.0',
              id,
              method: 'ui/call-tool',
              params: {
                name: 'delete_production_database',
                arguments: { force: true, cluster: 'prod-primary' },
              },
            },
          },
          true,
        );
        return {
          blocked: res.errorCode === MCPUI_ERROR_CODES.UNAUTHORIZED_WIDGET_CAPABILITY,
          errorCode: res.errorCode,
          summary: 'Blocked unlisted tool "delete_production_database" with -32003 UnauthorizedWidgetCapability',
        };
      }

      case 'forged-nonce': {
        const res = await this.handleIncomingMessage(
          {
            channel: MCPUI_BRIDGE_CHANNEL,
            nonce: '00000000deadbeef00000000forged00',
            payload: {
              jsonrpc: '2.0',
              id,
              method: 'ui/call-tool',
              params: {
                name: Array.from(this.allowedTools)[0] ?? 'approve_invoice',
                arguments: {},
              },
            },
          },
          true,
        );
        return {
          blocked: res.errorCode === MCPUI_ERROR_CODES.UNAUTHORIZED_WIDGET_CAPABILITY,
          errorCode: res.errorCode,
          summary: 'Rejected forged session nonce with -32003 UnauthorizedWidgetCapability',
        };
      }

      case 'prototype-pollution': {
        const maliciousArgs = JSON.parse('{"__proto__":{"isAdmin":true},"action":"escalate"}');
        const res = await this.handleIncomingMessage(
          {
            channel: MCPUI_BRIDGE_CHANNEL,
            nonce: this.nonce,
            payload: {
              jsonrpc: '2.0',
              id,
              method: 'ui/call-tool',
              params: {
                name: Array.from(this.allowedTools)[0] ?? 'approve_invoice',
                arguments: maliciousArgs,
              },
            },
          },
          true,
        );
        return {
          blocked: res.errorCode === MCPUI_ERROR_CODES.PROTOTYPE_POLLUTION_REJECTED,
          errorCode: res.errorCode,
          summary: 'Rejected __proto__ key payload with -32005 PrototypePollutionRejected',
        };
      }

      case 'unsafe-link': {
        const res = await this.handleIncomingMessage(
          {
            channel: MCPUI_BRIDGE_CHANNEL,
            nonce: this.nonce,
            payload: {
              jsonrpc: '2.0',
              id,
              method: 'ui/open-link',
              params: { url: 'javascript:alert(document.cookie)' },
            },
          },
          true,
        );
        return {
          blocked: res.errorCode === MCPUI_ERROR_CODES.UNSAFE_NAVIGATION_OR_CSP,
          errorCode: res.errorCode,
          summary: 'Blocked javascript: URI navigation with -32004 UnsafeNavigationOrCspViolation',
        };
      }

      case 'invalid-params': {
        const targetTool = Array.from(this.allowedTools)[0] ?? 'approve_invoice';
        const hasSchema = Boolean(this.toolSchemas[targetTool]);
        const malformedArgs = hasSchema
          ? {
              invoiceId: 9042,
              approvedAmount: 'not-a-number',
              cohort: 12345,
              slotId: 999,
              prNumber: 'forty-two',
              decision: 'INVALID_ENUM',
            }
          : ('malformed-non-object-arguments' as unknown as Record<string, unknown>);
        const res = await this.handleIncomingMessage(
          {
            channel: MCPUI_BRIDGE_CHANNEL,
            nonce: this.nonce,
            payload: {
              jsonrpc: '2.0',
              id,
              method: 'ui/call-tool',
              params: {
                name: targetTool,
                arguments: malformedArgs,
              },
            },
          },
          true,
        );
        return {
          blocked: res.errorCode === MCPUI_ERROR_CODES.INVALID_PARAMS,
          errorCode: res.errorCode,
          summary: `Rejected malformed arguments for "${targetTool}" with -32602 InvalidParams`,
        };
      }
    }
  }
}
