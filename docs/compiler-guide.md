# Schema-to-Widget Compiler Guide

`@mtlg/mcpui-compiler` compiles a JSON Schema, layout hint, and optional sample payload into a self-contained HTML5 document (`text/html;profile=mcp-app`) ready to serve from an MCP server's `resources/read` handler.

## Supported Layouts

| Layout | Intended Data Shape | Built-In Controls |
|---|---|---|
| `auto` | Any JSON Schema | Inspects schema properties and sample payload to select the best archetype |
| `approval-card` | Invoice, expense, or record approval with line items and numeric totals | Inline quantity/price editing, variance calculation, Approve and Flag callbacks |
| `sql-grid` | Array of row objects with metrics or cohort columns | Search filter, column sorting, SVG sparkline summary, row drill-down callback |
| `calendar-picker` | Available dates, time slots, and timezone metadata | Timezone switcher, slot selection matrix, Confirm Booking callback |
| `diff-reviewer` | Pull request files, diff hunks, and security findings | Expandable diff hunks, inline line comments, Approve and Request Changes callbacks |
| `chart-pareto` | Categorized numeric metrics with counts or amounts | Interactive SVG bar and cumulative percentage Pareto chart with threshold filtering |
| `table-editor` | General JSON Schema objects and arrays | Schema-driven form and editable table with type validation and submit callback |

## Programmatic Usage

```ts
import { compileSchemaToWidget, auditWidgetBundle } from '@mtlg/mcpui-compiler';

const compiled = compileSchemaToWidget({
  appName: 'vendor-invoice-audit',
  resourceUri: 'ui://finops/invoice-audit',
  layout: 'approval-card',
  schema: invoiceSchema,
  initialPayload: sampleInvoice,
  actionTool: 'approve_invoice',
  secondaryActionTool: 'flag_discrepancy',
});

const audit = auditWidgetBundle(compiled.html);
console.log(compiled.gzipBytes, audit.passed);
```

## Bundle Audit Checks

`auditWidgetBundle(html)` enforces five static invariants before shipping a widget:
1. No external `<script src="...">` or `<link rel="stylesheet" href="http...">` tags (zero-CDN guarantee).
2. No `eval(`, `new Function(`, or `document.write(` calls.
3. No `allow-same-origin` strings inside nested frame markup.
4. Presence of the `mcpui` / `ui/initialize` bridge handshake.
5. Gzipped size calculation compared against the `35 KB` target budget for compiled schema widgets.
