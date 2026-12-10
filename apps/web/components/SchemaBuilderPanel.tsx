'use client';

import React, { useMemo, useState } from 'react';
import {
  Code,
  Copy,
  DownloadSimple,
  FileCode,
  Play,
  ShieldCheck,
  WarningOctagon,
} from '@phosphor-icons/react';
import {
  compileSchemaToWidget,
  exportMcpToolSnippet,
  exportRunnableServerSnippet,
  type WidgetLayout,
} from '@mtlg/mcpui-compiler';
import { McpAppFrame, type McpToolCallResult } from '@mtlg/mcpui-host-bridge';
import type { HostContext, WireTelemetryEvent } from '@mtlg/mcpui-protocol';

interface SchemaPreset {
  id: string;
  label: string;
  appName: string;
  resourceUri: string;
  layout: WidgetLayout;
  actionTool: string;
  schema: Record<string, unknown>;
  payload: Record<string, unknown>;
}

const PRESETS: SchemaPreset[] = [
  {
    id: 'pareto',
    label: 'Incident Pareto',
    appName: 'latency-pareto',
    resourceUri: 'ui://sre/latency-pareto',
    layout: 'chart-pareto',
    actionTool: 'submit_schema_payload',
    schema: {
      type: 'object',
      description: 'API p99 latency incidents grouped by root cause',
      properties: {
        categories: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              value: { type: 'number' },
            },
          },
        },
      },
    },
    payload: {
      categories: [
        { name: 'Cold Start', value: 44 },
        { name: 'DB Lock', value: 29 },
        { name: 'DNS Timeout', value: 14 },
        { name: 'TLS Handshake', value: 8 },
        { name: 'Rate Limit', value: 5 },
      ],
    },
  },
  {
    id: 'feature-flag',
    label: 'Release Gate Form',
    appName: 'release-gate',
    resourceUri: 'ui://ops/release-gate',
    layout: 'auto',
    actionTool: 'submit_schema_payload',
    schema: {
      type: 'object',
      description: 'Configure progressive rollout parameters before production promotion',
      properties: {
        service: { type: 'string', title: 'Service Name' },
        environment: { type: 'string', title: 'Environment', enum: ['canary', 'staging', 'production'] },
        rolloutPercent: { type: 'number', title: 'Canary Traffic (%)' },
        requireTwoPersonApproval: { type: 'boolean', title: 'Require Two-Person Approval' },
        owners: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              engineer: { type: 'string' },
              role: { type: 'string' },
            },
          },
        },
      },
    },
    payload: {
      service: 'mcp-gateway-edge',
      environment: 'canary',
      rolloutPercent: 15,
      requireTwoPersonApproval: true,
      owners: [
        { engineer: 'alexandrmotologa', role: 'Lead Architect' },
        { engineer: 'oncall-sre', role: 'Verifier' },
      ],
    },
  },
  {
    id: 'invoice',
    label: 'Vendor Audit Card',
    appName: 'custom-invoice-audit',
    resourceUri: 'ui://custom/invoice-audit',
    layout: 'approval-card',
    actionTool: 'submit_schema_payload',
    schema: {
      type: 'object',
      description: 'Custom 3-way reconciliation card',
      properties: {
        invoiceId: { type: 'string' },
        vendor: { type: 'string' },
        status: { type: 'string' },
        lineItems: { type: 'array' },
      },
    },
    payload: {
      invoiceId: 'INV-7710',
      vendor: 'Vertex Storage EU',
      poNumber: 'PO-1904',
      grnNumber: 'GRN-882',
      dueDate: '2026-12-30',
      status: 'DISCREPANCY_DETECTED',
      lineItems: [
        {
          sku: 'OBJ-NVME-10T',
          description: 'NVMe Cold Tier Block (10 TB)',
          poQty: 3,
          grnQty: 3,
          invoiceQty: 4,
          poUnitPrice: 410,
          unitPrice: 410,
        },
      ],
    },
  },
];

export interface SchemaBuilderPanelProps {
  hostContext: HostContext;
  onCallTool: (toolName: string, args: Record<string, unknown>) => Promise<McpToolCallResult>;
  onTelemetry?: (event: WireTelemetryEvent) => void;
  onMountCompiled: (compiled: {
    appName: string;
    resourceUri: string;
    html: string;
    permissions: string[];
    payload: Record<string, unknown>;
    schema: Record<string, unknown>;
    layout: string;
  }) => void;
}

export function SchemaBuilderPanel({
  hostContext,
  onCallTool,
  onTelemetry,
  onMountCompiled,
}: SchemaBuilderPanelProps) {
  const [appName, setAppName] = useState(PRESETS[0].appName);
  const [resourceUri, setResourceUri] = useState(PRESETS[0].resourceUri);
  const [layout, setLayout] = useState<WidgetLayout>(PRESETS[0].layout);
  const [actionTool, setActionTool] = useState(PRESETS[0].actionTool);
  const [schemaText, setSchemaText] = useState(() => JSON.stringify(PRESETS[0].schema, null, 2));
  const [payloadText, setPayloadText] = useState(() => JSON.stringify(PRESETS[0].payload, null, 2));
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const compilation = useMemo(() => {
    try {
      const schema = JSON.parse(schemaText) as Record<string, unknown>;
      const payload = JSON.parse(payloadText) as Record<string, unknown>;
      const result = compileSchemaToWidget({
        appName: appName.trim() || 'custom-widget',
        title: typeof schema.title === 'string' ? schema.title : appName,
        resourceUri: resourceUri.startsWith('ui://') ? resourceUri : `ui://custom/${appName}`,
        layout,
        schema,
        initialPayload: payload,
        actionTool: actionTool.trim() || 'submit_schema_payload',
      });
      return { ok: true as const, result, schema, payload };
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message : 'Invalid JSON syntax',
      };
    }
  }, [appName, resourceUri, layout, actionTool, schemaText, payloadText]);

  const applyPreset = (preset: SchemaPreset) => {
    setAppName(preset.appName);
    setResourceUri(preset.resourceUri);
    setLayout(preset.layout);
    setActionTool(preset.actionTool);
    setSchemaText(JSON.stringify(preset.schema, null, 2));
    setPayloadText(JSON.stringify(preset.payload, null, 2));
  };

  const triggerFileDownload = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadHtml = () => {
    if (!compilation.ok) return;
    triggerFileDownload(
      `${compilation.result.appName}.mcpui.html`,
      compilation.result.html,
      'text/html;charset=utf-8',
    );
  };

  const handleDownloadServer = () => {
    if (!compilation.ok) return;
    const serverCode = exportRunnableServerSnippet({
      appName: compilation.result.appName,
      toolName: actionTool.trim() || 'submit_schema_payload',
      description: String(compilation.schema.description ?? 'Custom MCP App widget'),
      resourceUri: compilation.result.resourceUri,
      permissions: compilation.result.permissions,
      schema: compilation.schema,
      initialPayload: compilation.payload,
      compiledHtml: compilation.result.html,
    });
    triggerFileDownload(
      `${compilation.result.appName}-server.mjs`,
      serverCode,
      'text/javascript;charset=utf-8',
    );
  };

  const handleCopySnippet = async () => {
    if (!compilation.ok) return;
    const snippet = exportMcpToolSnippet({
      toolName: actionTool.trim() || 'submit_schema_payload',
      description: String(compilation.schema.description ?? 'Custom MCP App widget'),
      resourceUri: compilation.result.resourceUri,
      permissions: compilation.result.permissions,
      schema: compilation.schema,
    });
    await navigator.clipboard?.writeText(snippet);
    setCopiedSnippet(true);
    setTimeout(() => setCopiedSnippet(false), 1800);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div className="launcher-strip">
        <span style={{ fontSize: '12px', color: 'var(--host-muted)', fontWeight: 500 }}>
          Presets:
        </span>
        {PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="ui-btn"
            onClick={() => applyPreset(preset)}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="builder-grid">
        <div className="builder-field">
          <label className="builder-label" htmlFor="builder-app-name">
            Widget Name
          </label>
          <input
            id="builder-app-name"
            className="ui-input"
            value={appName}
            onChange={(e) => setAppName(e.target.value)}
          />
        </div>

        <div className="builder-field">
          <label className="builder-label" htmlFor="builder-uri">
            ui:// Resource URI
          </label>
          <input
            id="builder-uri"
            className="ui-input mono-num"
            value={resourceUri}
            onChange={(e) => setResourceUri(e.target.value)}
          />
        </div>

        <div className="builder-field">
          <label className="builder-label" htmlFor="builder-layout">
            Layout Archetype
          </label>
          <select
            id="builder-layout"
            className="ui-select"
            value={layout}
            onChange={(e) => setLayout(e.target.value as WidgetLayout)}
          >
            <option value="auto">Auto (infer from schema)</option>
            <option value="table-editor">table-editor</option>
            <option value="approval-card">approval-card</option>
            <option value="sql-grid">sql-grid</option>
            <option value="calendar-picker">calendar-picker</option>
            <option value="diff-reviewer">diff-reviewer</option>
            <option value="chart-pareto">chart-pareto</option>
          </select>
        </div>

        <div className="builder-field">
          <label className="builder-label" htmlFor="builder-tool">
            Allowed Callback Tool
          </label>
          <input
            id="builder-tool"
            className="ui-input mono-num"
            value={actionTool}
            onChange={(e) => setActionTool(e.target.value)}
          />
        </div>

        <div className="builder-field">
          <label className="builder-label" htmlFor="builder-schema">
            JSON Schema
          </label>
          <textarea
            id="builder-schema"
            className="ui-textarea"
            rows={8}
            value={schemaText}
            onChange={(e) => setSchemaText(e.target.value)}
          />
        </div>

        <div className="builder-field">
          <label className="builder-label" htmlFor="builder-payload">
            Sample Structured Payload
          </label>
          <textarea
            id="builder-payload"
            className="ui-textarea"
            rows={8}
            value={payloadText}
            onChange={(e) => setPayloadText(e.target.value)}
          />
        </div>
      </div>

      <div
        style={{
          padding: '0 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        {compilation.ok ? (
          <>
            <div className="wire-row">
              <div className="wire-row-head">
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                  <span className="ui-badge ui-badge-ok">
                    <ShieldCheck size={13} />
                    Audit {compilation.result.audit.passed ? 'Pass' : 'Review'}
                  </span>
                  <span className="ui-badge mono-num">
                    Layout: {compilation.result.layout}
                  </span>
                  <span className="ui-badge mono-num">
                    {(compilation.result.rawBytes / 1024).toFixed(1)} KB raw
                  </span>
                  <span className="ui-badge mono-num">
                    ~{(compilation.result.gzipBytes / 1024).toFixed(1)} KB gzip
                  </span>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  <button type="button" className="ui-btn" onClick={handleCopySnippet}>
                    <Copy size={14} />
                    {copiedSnippet ? 'Copied Tool Spec' : 'Copy Tool Spec'}
                  </button>
                  <button type="button" className="ui-btn" onClick={handleDownloadHtml}>
                    <DownloadSimple size={14} />
                    Export HTML
                  </button>
                  <button type="button" className="ui-btn" onClick={handleDownloadServer}>
                    <FileCode size={14} />
                    Export Server (.mjs)
                  </button>
                  <button
                    type="button"
                    className="ui-btn ui-btn-primary"
                    onClick={() =>
                      onMountCompiled({
                        appName: compilation.result.appName,
                        resourceUri: compilation.result.resourceUri,
                        html: compilation.result.html,
                        permissions: [actionTool.trim() || 'submit_schema_payload'],
                        payload: compilation.payload,
                        schema: compilation.schema,
                        layout: compilation.result.layout,
                      })
                    }
                  >
                    <Play size={14} />
                    Mount in Chat Simulator
                  </button>
                </div>
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '6px',
                fontSize: '12px',
                color: 'var(--host-muted)',
              }}
            >
              {compilation.result.audit.checks.map((chk) => (
                <span
                  key={chk.id}
                  className={`ui-badge ${chk.passed ? 'ui-badge-ok' : 'ui-badge-warn'}`}
                  title={chk.detail}
                >
                  <Code size={12} />
                  {chk.label}
                </span>
              ))}
            </div>
          </>
        ) : (
          <div className="wire-row">
            <div className="wire-row-head">
              <span className="ui-badge ui-badge-danger">
                <WarningOctagon size={13} />
                Parse Error
              </span>
              <span style={{ fontSize: '12px', color: 'var(--host-danger)' }}>
                {compilation.error}
              </span>
            </div>
          </div>
        )}
      </div>

      {compilation.ok && (
        <div className="builder-preview-box">
          <div className="wire-row-head">
            <span style={{ fontSize: '12px', fontWeight: 600 }}>
              Live Sandboxed Preview
            </span>
            <span className="ui-badge mono-num">{compilation.result.resourceUri}</span>
          </div>
          <McpAppFrame
            frameId="builder-live-preview"
            resourceUri={compilation.result.resourceUri}
            html={compilation.result.html}
            allowedTools={[actionTool.trim() || 'submit_schema_payload']}
            hostContext={hostContext}
            toolInput={{}}
            toolResult={{
              content: [{ type: 'text', text: `Live preview of ${compilation.result.resourceUri}` }],
              structuredContent: compilation.payload,
            }}
            initialHeight={320}
            onCallTool={onCallTool}
            onTelemetry={onTelemetry}
            title={`Live Preview ${compilation.result.appName}`}
          />
        </div>
      )}
    </div>
  );
}
