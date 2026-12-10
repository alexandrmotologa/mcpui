import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { compileSchemaToWidget, inferWidgetLayout } from '@mtlg/mcpui-compiler';
import { StatefulMcpAppServer } from '@mtlg/mcpui-examples';

describe('Schema-to-widget compiler and stateful MCP App servers', () => {
  it('infers layout archetypes accurately from JSON Schema shapes', () => {
    expect(
      inferWidgetLayout({
        type: 'object',
        properties: { invoiceId: { type: 'string' }, lineItems: { type: 'array' }, status: { type: 'string' } },
      }),
    ).toBe('approval-card');

    expect(
      inferWidgetLayout({
        type: 'object',
        properties: { rows: { type: 'array' }, sql: { type: 'string' } },
      }),
    ).toBe('sql-grid');

    expect(
      inferWidgetLayout({
        type: 'object',
        properties: { slots: { type: 'array' } },
      }),
    ).toBe('calendar-picker');

    expect(
      inferWidgetLayout({
        type: 'object',
        properties: { files: { type: 'array' }, prNumber: { type: 'number' } },
      }),
    ).toBe('diff-reviewer');

    expect(
      inferWidgetLayout({
        type: 'object',
        properties: { categories: { type: 'array' } },
      }),
    ).toBe('chart-pareto');
  });

  it('compiles all 6 layouts under 35 KB gzipped and passes security audit', () => {
    const layouts = [
      'approval-card',
      'sql-grid',
      'calendar-picker',
      'diff-reviewer',
      'chart-pareto',
      'table-editor',
    ] as const;

    for (const layout of layouts) {
      const compiled = compileSchemaToWidget({
        appName: `test-${layout}`,
        resourceUri: `ui://test/${layout}`,
        layout,
        schema: {
          type: 'object',
          properties: { name: { type: 'string' }, count: { type: 'number' } },
        },
        initialPayload: { name: 'sample', count: 42 },
      });

      const exactGzip = gzipSync(Buffer.from(compiled.html, 'utf8')).byteLength;
      expect(exactGzip).toBeLessThan(35 * 1024);
      expect(compiled.audit.passed).toBe(true);
      expect(compiled.html).not.toContain('allow-same-origin');
      expect(compiled.html).toContain('mcpui-bridge/v1');
    }
  });

  it('mutates real state across FinOps, SQL, Booking, and PR Review tools', () => {
    const server = new StatefulMcpAppServer();

    const invoiceRes = server.callTool('audit_vendor_invoice', { invoiceId: 'INV-9042' });
    expect((invoiceRes.structuredContent as { status: string }).status).toBe('DISCREPANCY_DETECTED');

    const approveRes = server.callTool('approve_invoice', {
      invoiceId: 'INV-9042',
      approvedAmount: 8540,
      note: 'Verified PO amendment',
    });
    expect((approveRes.structuredContent as { status: string }).status).toBe('APPROVED');

    const book1 = server.callTool('book_appointment', {
      slotId: 'slot-0900',
      timezone: 'UTC',
      agenda: 'MCP Review',
    });
    expect(book1.isError).toBeUndefined();

    const doubleBook = server.callTool('book_appointment', {
      slotId: 'slot-0900',
      timezone: 'UTC',
    });
    expect(doubleBook.isError).toBe(true);

    const prReview = server.callTool('submit_pr_review', {
      prNumber: 42,
      decision: 'APPROVE',
      comment: 'CSP verified',
    });
    expect((prReview.structuredContent as { status: string }).status).toBe('APPROVED');
  });
});
