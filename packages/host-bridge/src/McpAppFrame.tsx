'use client';

import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  HostCapabilities,
  HostContext,
  MCPUI_BRIDGE_CHANNEL,
  ResourceCspConfig,
  WireTelemetryEvent,
  generateSessionNonce,
  injectHardenedHeadWithDetails,
} from '@mtlg/mcpui-protocol';
import {
  McpAppBridgeController,
  McpToolCallResult,
  SecurityProbeType,
} from './bridge-controller.js';

export interface McpAppFrameHandle {
  runSecurityProbe: (probe: SecurityProbeType) => Promise<{
    blocked: boolean;
    errorCode?: number;
    summary: string;
  }>;
  triggerSandboxSelfTest: () => void;
  getNonce: () => string;
  getCspPolicy: () => string;
  getHardenedSource: () => string;
}

export interface McpAppFrameProps {
  frameId: string;
  resourceUri: string;
  html: string;
  allowedTools: string[];
  toolSchemas?: Record<string, Record<string, unknown>>;
  hostContext: HostContext;
  hostCapabilities?: HostCapabilities;
  csp?: ResourceCspConfig;
  toolInput?: Record<string, unknown>;
  toolResult?: McpToolCallResult;
  initialHeight?: number;
  maxHeight?: number;
  prefersBorder?: boolean;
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
  onTelemetry?: (event: WireTelemetryEvent) => void;
  title?: string;
}

export const McpAppFrame = React.forwardRef<McpAppFrameHandle, McpAppFrameProps>(
  function McpAppFrame(
    {
      frameId,
      resourceUri,
      html,
      allowedTools,
      toolSchemas,
      hostContext,
      hostCapabilities,
      csp,
      toolInput,
      toolResult,
      initialHeight = 360,
      maxHeight = 820,
      prefersBorder = true,
      onCallTool,
      onMessage,
      onUpdateModelContext,
      onOpenLink,
      onTelemetry,
      title,
    },
    ref,
  ) {
    const iframeRef = useRef<HTMLIFrameElement | null>(null);
    const controllerRef = useRef<McpAppBridgeController | null>(null);
    const [height, setHeight] = useState<number>(Math.min(maxHeight, Math.max(180, initialHeight)));
    const [ready, setReady] = useState(false);

    const callbacksRef = useRef({
      onCallTool,
      onMessage,
      onUpdateModelContext,
      onOpenLink,
      onTelemetry,
    });
    callbacksRef.current = {
      onCallTool,
      onMessage,
      onUpdateModelContext,
      onOpenLink,
      onTelemetry,
    };

    const nonce = useMemo(() => generateSessionNonce(), [frameId, resourceUri, html]);

    const { html: hardenedSrcDoc, cspPolicy } = useMemo(() => {
      return injectHardenedHeadWithDetails(html, {
        nonce,
        resourceUri,
        csp,
        initialThemeCss: hostContext.styles.variables,
      });
    }, [html, nonce, resourceUri, csp]);

    const latestInputRef = useRef(toolInput);
    const latestResultRef = useRef(toolResult);
    latestInputRef.current = toolInput;
    latestResultRef.current = toolResult;

    useEffect(() => {
      setReady(false);
      const controller = new McpAppBridgeController({
        frameId,
        resourceUri,
        nonce,
        allowedTools,
        toolSchemas,
        hostContext,
        hostCapabilities,
        postToWidget: (envelope) => {
          iframeRef.current?.contentWindow?.postMessage(envelope, '*');
        },
        handlers: {
          onCallTool: (name, args, idempotencyKey) =>
            callbacksRef.current.onCallTool(name, args, idempotencyKey),
          onMessage: (text) => callbacksRef.current.onMessage?.(text),
          onUpdateModelContext: (content) =>
            callbacksRef.current.onUpdateModelContext?.(content),
          onOpenLink: (url) => callbacksRef.current.onOpenLink?.(url),
          onTelemetry: (event) => callbacksRef.current.onTelemetry?.(event),
          onResize: (_w, nextHeight) => {
            const clamped = Math.max(160, Math.min(maxHeight, Math.ceil(nextHeight)));
            setHeight(clamped);
          },
          onReady: () => {
            setReady(true);
            if (latestInputRef.current) {
              controller.pushToolInput(latestInputRef.current);
            }
            if (latestResultRef.current) {
              controller.pushToolResult(latestResultRef.current);
            }
          },
        },
      });

      controllerRef.current = controller;

      const onWindowMessage = (event: MessageEvent) => {
        const win = iframeRef.current?.contentWindow;
        const sourceMatches = Boolean(win && event.source === win);
        void controller.handleIncomingMessage(event.data, sourceMatches);
      };

      window.addEventListener('message', onWindowMessage);
      return () => {
        window.removeEventListener('message', onWindowMessage);
        if (controllerRef.current === controller) {
          controllerRef.current = null;
        }
      };
    }, [frameId, resourceUri, nonce, allowedTools.join(','), maxHeight]);

    useEffect(() => {
      controllerRef.current?.updateHostContext(hostContext);
    }, [hostContext]);

    useEffect(() => {
      if (ready && toolInput) {
        controllerRef.current?.pushToolInput(toolInput);
      }
    }, [ready, toolInput]);

    useEffect(() => {
      if (ready && toolResult) {
        controllerRef.current?.pushToolResult(toolResult);
      }
    }, [ready, toolResult]);

    useImperativeHandle(
      ref,
      () => ({
        runSecurityProbe: async (probe) => {
          if (!controllerRef.current) {
            return { blocked: false, summary: 'Bridge controller is not mounted' };
          }
          return controllerRef.current.runSecurityProbe(probe);
        },
        triggerSandboxSelfTest: () => {
          iframeRef.current?.contentWindow?.postMessage(
            {
              channel: MCPUI_BRIDGE_CHANNEL,
              nonce,
              payload: {
                jsonrpc: '2.0',
                method: 'ui/notifications/run-sandbox-probe',
                params: {},
              },
            },
            '*',
          );
        },
        getNonce: () => nonce,
        getCspPolicy: () => cspPolicy,
        getHardenedSource: () => hardenedSrcDoc,
      }),
      [nonce, cspPolicy, hardenedSrcDoc],
    );

    return (
      <div
        data-mcpui-frame-wrapper={frameId}
        data-ready={ready ? 'true' : 'false'}
        style={{
          width: '100%',
          borderRadius: hostContext.styles.variables['--mcp-radius'] ?? '10px',
          border: prefersBorder
            ? `1px solid ${hostContext.styles.variables['--mcp-border'] ?? '#24314d'}`
            : 'none',
          backgroundColor: hostContext.styles.variables['--mcp-surface'] ?? '#0d1322',
          overflow: 'hidden',
          transition: 'border-color 180ms ease, background-color 180ms ease',
        }}
      >
        <iframe
          ref={iframeRef}
          title={title ?? `MCP App ${resourceUri}`}
          sandbox="allow-scripts"
          srcDoc={hardenedSrcDoc}
          style={{
            display: 'block',
            width: '100%',
            height: `${height}px`,
            border: '0',
            backgroundColor: 'transparent',
            transition: 'height 120ms ease-out',
          }}
        />
      </div>
    );
  },
);
