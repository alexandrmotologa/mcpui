export type WidgetLayout =
  | 'auto'
  | 'approval-card'
  | 'sql-grid'
  | 'calendar-picker'
  | 'diff-reviewer'
  | 'chart-pareto'
  | 'table-editor';

export type ResolvedWidgetLayout = Exclude<WidgetLayout, 'auto'>;

export interface CompileWidgetOptions {
  appName: string;
  title?: string;
  resourceUri: string;
  layout?: WidgetLayout;
  schema: Record<string, unknown>;
  initialPayload?: Record<string, unknown>;
  actionTool?: string;
  secondaryActionTool?: string;
  permissions?: string[];
  preferredHeight?: number;
}

export interface CompiledWidgetResult {
  appName: string;
  resourceUri: string;
  layout: ResolvedWidgetLayout;
  html: string;
  rawBytes: number;
  gzipBytes: number;
  mimeType: 'text/html;profile=mcp-app';
  permissions: string[];
  audit: BundleAuditReport;
}

export interface BundleAuditCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface BundleAuditReport {
  passed: boolean;
  rawBytes: number;
  gzipBytes: number;
  withinBudget: boolean;
  checks: BundleAuditCheck[];
}
