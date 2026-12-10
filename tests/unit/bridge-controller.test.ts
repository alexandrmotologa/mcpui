import { describe, expect, it, vi } from 'vitest';
import { McpAppBridgeController } from '@mtlg/mcpui-host-bridge';
import {
  MCPUI_BRIDGE_CHANNEL,
  MCPUI_ERROR_CODES,
  createHostContext,
  type WireTelemetryEvent,
} from '@mtlg/mcpui-protocol';

function createTestBridge(overrides?: {
  toolSchemas?: Record<string, Record<string, unknown>>;
  onCallTool?: (name: string, args: Record<string, unknown>) => Promise<{
    content: Array<{ type: 'text'; text: string }>;
  }>;
}) {
  const sentToWidget: unknown[] = [];
  const telemetry: WireTelemetryEvent[] = [];
  const onResize = vi.fn();
  const onMessage = vi.fn();
  const onOpenLink = vi.fn();

  const controller = new McpAppBridgeController({
    frameId: 'test-frame',
    resourceUri: 'ui://finops/invoice-audit',
    nonce: 'a1b2c3d4e5f60718',
    allowedTools: ['approve_invoice'],
    toolSchemas: overrides?.toolSchemas,
    hostContext: createHostContext('dark-tech', 720, 800),
    postToWidget: (env) => sentToWidget.push(env),
    handlers: {
      onCallTool:
        overrides?.onCallTool ??
        (async (name, args) => ({
          content: [{ type: 'text', text: `Called ${name} with ${JSON.stringify(args)}` }],
        })),
      onResize,
      onMessage,
      onOpenLink,
      onTelemetry: (evt) => telemetry.push(evt),
    },
  });

  return { controller, sentToWidget, telemetry, onResize, onMessage, onOpenLink };
}

describe('McpAppBridgeController lifecycle and capability enforcement', () => {
  it('completes ui/initialize handshake and processes authorized ui/call-tool', async () => {
    const { controller, sentToWidget, onResize } = createTestBridge();

    await controller.handleIncomingMessage(
      {
        channel: MCPUI_BRIDGE_CHANNEL,
        nonce: controller.nonce,
        payload: {
          jsonrpc: '2.0',
          id: 'init-1',
          method: 'ui/initialize',
          params: {
            protocolVersion: '2025-11-21',
            appInfo: { name: 'invoice-widget', version: '0.1.0' },
          },
        },
      },
      true,
    );

    expect(sentToWidget).toHaveLength(1);
    await controller.handleIncomingMessage(
      {
        channel: MCPUI_BRIDGE_CHANNEL,
        nonce: controller.nonce,
        payload: { jsonrpc: '2.0', method: 'ui/notifications/initialized', params: {} },
      },
      true,
    );
    expect(controller.isReady()).toBe(true);

    await controller.handleIncomingMessage(
      {
        channel: MCPUI_BRIDGE_CHANNEL,
        nonce: controller.nonce,
        payload: {
          jsonrpc: '2.0',
          method: 'ui/size-change',
          params: { width: 640, height: 420 },
        },
      },
      true,
    );
    expect(onResize).toHaveBeenCalledWith(640, 420);

    const callOutcome = await controller.handleIncomingMessage(
      {
        channel: MCPUI_BRIDGE_CHANNEL,
        nonce: controller.nonce,
        payload: {
          jsonrpc: '2.0',
          id: 'call-1',
          method: 'ui/call-tool',
          params: { name: 'approve_invoice', arguments: { invoiceId: 'INV-9042' } },
        },
      },
      true,
    );
    expect(callOutcome.errorCode).toBeUndefined();
  });

  it('blocks unauthorized tools, forged nonces, prototype pollution, unsafe links, and invalid schema params', async () => {
    const { controller } = createTestBridge({
      toolSchemas: {
        approve_invoice: {
          type: 'object',
          required: ['invoiceId', 'approvedAmount'],
          properties: {
            invoiceId: { type: 'string' },
            approvedAmount: { type: 'number' },
          },
        },
      },
    });

    const p1 = await controller.runSecurityProbe('unauthorized-tool');
    expect(p1.blocked).toBe(true);
    expect(p1.errorCode).toBe(MCPUI_ERROR_CODES.UNAUTHORIZED_WIDGET_CAPABILITY);

    const p2 = await controller.runSecurityProbe('forged-nonce');
    expect(p2.blocked).toBe(true);
    expect(p2.errorCode).toBe(MCPUI_ERROR_CODES.UNAUTHORIZED_WIDGET_CAPABILITY);

    const p3 = await controller.runSecurityProbe('prototype-pollution');
    expect(p3.blocked).toBe(true);
    expect(p3.errorCode).toBe(MCPUI_ERROR_CODES.PROTOTYPE_POLLUTION_REJECTED);

    const p4 = await controller.runSecurityProbe('unsafe-link');
    expect(p4.blocked).toBe(true);
    expect(p4.errorCode).toBe(MCPUI_ERROR_CODES.UNSAFE_NAVIGATION_OR_CSP);

    const p5 = await controller.runSecurityProbe('invalid-params');
    expect(p5.blocked).toBe(true);
    expect(p5.errorCode).toBe(MCPUI_ERROR_CODES.INVALID_PARAMS);
  });

  it('ignores messages from mismatched event sources', async () => {
    const { controller, sentToWidget } = createTestBridge();
    const res = await controller.handleIncomingMessage(
      {
        channel: MCPUI_BRIDGE_CHANNEL,
        nonce: controller.nonce,
        payload: { jsonrpc: '2.0', id: 'spoof', method: 'ui/initialize', params: {} },
      },
      false,
    );
    expect(res.handled).toBe(false);
    expect(sentToWidget).toHaveLength(0);
  });

  it('enforces max 24 concurrent in-flight tool calls', async () => {
    let releaseCalls!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseCalls = resolve;
    });

    const { controller } = createTestBridge({
      onCallTool: async () => {
        await gate;
        return { content: [{ type: 'text', text: 'done' }] };
      },
    });

    const pending: Array<Promise<{ handled: boolean; errorCode?: number }>> = [];
    for (let i = 0; i < 24; i += 1) {
      pending.push(
        controller.handleIncomingMessage(
          {
            channel: MCPUI_BRIDGE_CHANNEL,
            nonce: controller.nonce,
            payload: {
              jsonrpc: '2.0',
              id: `c-${i}`,
              method: 'ui/call-tool',
              params: { name: 'approve_invoice', arguments: {} },
            },
          },
          true,
        ),
      );
    }

    const overflow = await controller.handleIncomingMessage(
      {
        channel: MCPUI_BRIDGE_CHANNEL,
        nonce: controller.nonce,
        payload: {
          jsonrpc: '2.0',
          id: 'c-overflow',
          method: 'ui/call-tool',
          params: { name: 'approve_invoice', arguments: {} },
        },
      },
      true,
    );
    expect(overflow.errorCode).toBe(MCPUI_ERROR_CODES.CONCURRENCY_LIMIT_EXCEEDED);

    releaseCalls();
    await Promise.all(pending);
  });
});
