import { MCP_APP_MIME_TYPE } from '@mtlg/mcpui-protocol';
import { auditWidgetBundle, measureBytes, measureGzipBytesSync } from './audit.js';
import { inferWidgetLayout } from './infer.js';
import { renderApprovalCardWidget } from './renderers/approval-card.js';
import { renderCalendarPickerWidget } from './renderers/calendar-picker.js';
import { renderChartParetoWidget } from './renderers/chart-pareto.js';
import { renderDiffReviewerWidget } from './renderers/diff-reviewer.js';
import { renderSqlGridWidget } from './renderers/sql-grid.js';
import { renderTableEditorWidget } from './renderers/table-editor.js';
import type { CompileWidgetOptions, CompiledWidgetResult, ResolvedWidgetLayout } from './types.js';

function renderByLayout(layout: ResolvedWidgetLayout, opts: CompileWidgetOptions): string {
  switch (layout) {
    case 'approval-card':
      return renderApprovalCardWidget(opts);
    case 'sql-grid':
      return renderSqlGridWidget(opts);
    case 'calendar-picker':
      return renderCalendarPickerWidget(opts);
    case 'diff-reviewer':
      return renderDiffReviewerWidget(opts);
    case 'chart-pareto':
      return renderChartParetoWidget(opts);
    case 'table-editor':
    default:
      return renderTableEditorWidget(opts);
  }
}

/**
 * Compiles any JSON Schema + optional sample payload into a self-contained, zero-CDN
 * single-file HTML MCP App (`text/html;profile=mcp-app`).
 */
export function compileSchemaToWidget(options: CompileWidgetOptions): CompiledWidgetResult {
  const layout = inferWidgetLayout(options.schema, options.initialPayload, options.layout ?? 'auto');
  const html = renderByLayout(layout, options);
  const rawBytes = measureBytes(html);
  const gzipBytes = measureGzipBytesSync(html);
  const audit = auditWidgetBundle(html, gzipBytes);

  const derivedPermissions = new Set<string>(options.permissions ?? []);
  if (options.actionTool) derivedPermissions.add(`call-tool:${options.actionTool}`);
  if (options.secondaryActionTool) derivedPermissions.add(`call-tool:${options.secondaryActionTool}`);
  if (derivedPermissions.size === 0) {
    derivedPermissions.add('call-tool:submit_schema_payload');
  }

  return {
    appName: options.appName,
    resourceUri: options.resourceUri,
    layout,
    html,
    rawBytes,
    gzipBytes,
    mimeType: MCP_APP_MIME_TYPE,
    permissions: Array.from(derivedPermissions),
    audit,
  };
}

export function exportMcpToolSnippet(options: {
  toolName: string;
  description: string;
  resourceUri: string;
  permissions: string[];
  schema: Record<string, unknown>;
}): string {
  return `// Register MCP Tool + ui:// Resource
export const ${options.toolName}Definition = {
  name: ${JSON.stringify(options.toolName)},
  description: ${JSON.stringify(options.description)},
  inputSchema: ${JSON.stringify(options.schema, null, 2)},
  _meta: {
    ui: {
      resourceUri: ${JSON.stringify(options.resourceUri)},
      visibility: ['model', 'app'],
      permissions: ${JSON.stringify(options.permissions)},
      prefersBorder: true,
    },
  },
};
`;
}
