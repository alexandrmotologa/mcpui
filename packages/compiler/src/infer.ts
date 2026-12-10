import type { ResolvedWidgetLayout, WidgetLayout } from './types.js';

/**
 * Infers the best widget layout archetype from a JSON Schema and optional sample payload.
 */
export function inferWidgetLayout(
  schema: Record<string, unknown>,
  payload?: Record<string, unknown>,
  requested: WidgetLayout = 'auto',
): ResolvedWidgetLayout {
  if (requested !== 'auto') {
    return requested;
  }

  const props =
    typeof schema.properties === 'object' && schema.properties !== null
      ? (schema.properties as Record<string, unknown>)
      : {};
  const keys = new Set([
    ...Object.keys(props).map((k) => k.toLowerCase()),
    ...Object.keys(payload ?? {}).map((k) => k.toLowerCase()),
  ]);

  if (keys.has('files') && (keys.has('hunks') || keys.has('prnumber') || keys.has('findings'))) {
    return 'diff-reviewer';
  }
  if (keys.has('slots') || keys.has('timezones') || keys.has('availabledates')) {
    return 'calendar-picker';
  }
  if (
    (keys.has('lineitems') || keys.has('items') || keys.has('invoiceid')) &&
    (keys.has('pototal') || keys.has('invoicetotal') || keys.has('variance') || keys.has('status'))
  ) {
    return 'approval-card';
  }
  if (keys.has('categories') || keys.has('pareto') || keys.has('buckets')) {
    return 'chart-pareto';
  }
  if (keys.has('rows') || keys.has('cohorts') || keys.has('columns') || keys.has('query')) {
    return 'sql-grid';
  }

  return 'table-editor';
}
