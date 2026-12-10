import { compileSchemaToWidget } from '@mtlg/mcpui-compiler';
import {
  MCP_APP_MIME_TYPE,
  McpResourceDefinition,
  McpToolDefinition,
} from '@mtlg/mcpui-protocol';
import { McpSessionState, createInitialSessionState } from './state.js';

export const INVOICE_AUDIT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  description: '3-way PO, GRN, and Vendor Invoice reconciliation payload',
  properties: {
    invoiceId: { type: 'string', title: 'Invoice ID' },
    vendor: { type: 'string', title: 'Vendor' },
    poNumber: { type: 'string', title: 'PO Number' },
    grnNumber: { type: 'string', title: 'GRN Number' },
    status: { type: 'string', enum: ['DISCREPANCY_DETECTED', 'APPROVED', 'DISCREPANCY_FLAGGED'] },
    lineItems: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          sku: { type: 'string' },
          description: { type: 'string' },
          poQty: { type: 'number' },
          grnQty: { type: 'number' },
          invoiceQty: { type: 'number' },
          unitPrice: { type: 'number' },
        },
      },
    },
  },
};

export const COHORT_EXPLORER_SCHEMA: Record<string, unknown> = {
  type: 'object',
  description: 'PostgreSQL retention cohort metrics',
  properties: {
    sql: { type: 'string' },
    rows: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          cohort: { type: 'string' },
          segment: { type: 'string' },
          accounts: { type: 'number' },
          mrr: { type: 'number' },
          d30Retention: { type: 'number' },
        },
      },
    },
  },
};

export const APPOINTMENT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  description: 'Timezone-aware consultation scheduling slots',
  properties: {
    specialist: { type: 'string' },
    durationMinutes: { type: 'number' },
    slots: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          startIso: { type: 'string' },
          booked: { type: 'boolean' },
        },
      },
    },
  },
};

export const PR_DIFF_SCHEMA: Record<string, unknown> = {
  type: 'object',
  description: 'Pull request security diff hunks and findings',
  properties: {
    prNumber: { type: 'number' },
    title: { type: 'string' },
    files: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          severity: { type: 'string' },
        },
      },
    },
  },
};

export const MCP_TOOLS_CATALOG: McpToolDefinition[] = [
  {
    name: 'audit_vendor_invoice',
    title: '3-Way Invoice Audit',
    description: 'Reconciles a vendor invoice against PO and GRN records and mounts an editable approval widget.',
    inputSchema: {
      type: 'object',
      properties: {
        invoiceId: { type: 'string', default: 'INV-9042' },
      },
    },
    _meta: {
      ui: {
        resourceUri: 'ui://finops/invoice-audit',
        visibility: ['model', 'app'],
        permissions: ['call-tool:approve_invoice', 'call-tool:flag_discrepancy'],
        preferredHeight: 460,
        prefersBorder: true,
      },
      'ui/resourceUri': 'ui://finops/invoice-audit',
      'ui/permissions': ['call-tool:approve_invoice', 'call-tool:flag_discrepancy'],
    },
  },
  {
    name: 'approve_invoice',
    description: 'Approves invoice settlement after 3-way reconciliation.',
    inputSchema: {
      type: 'object',
      properties: {
        invoiceId: { type: 'string' },
        approvedAmount: { type: 'number' },
        note: { type: 'string' },
        lineItems: { type: 'array' },
      },
      required: ['invoiceId', 'approvedAmount'],
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  {
    name: 'flag_discrepancy',
    description: 'Flags an invoice discrepancy to the Accounts Payable review queue.',
    inputSchema: {
      type: 'object',
      properties: {
        invoiceId: { type: 'string' },
        varianceAmount: { type: 'number' },
        reason: { type: 'string' },
      },
      required: ['invoiceId', 'reason'],
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  {
    name: 'explore_retention_cohorts',
    title: 'Postgres Cohort Explorer',
    description: 'Queries subscription cohort retention metrics and renders a sortable SQL data grid.',
    inputSchema: {
      type: 'object',
      properties: {
        segment: { type: 'string', enum: ['all', 'Enterprise', 'Pro', 'Self-Serve'], default: 'all' },
      },
    },
    _meta: {
      ui: {
        resourceUri: 'ui://analytics/cohort-explorer',
        visibility: ['model', 'app'],
        permissions: ['call-tool:query_cohort_breakdown'],
        preferredHeight: 470,
        prefersBorder: true,
      },
    },
  },
  {
    name: 'query_cohort_breakdown',
    description: 'Drills into cohort drivers or refreshes filtered Postgres rows.',
    inputSchema: {
      type: 'object',
      properties: {
        cohort: { type: 'string' },
        segment: { type: 'string' },
      },
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  {
    name: 'schedule_review_slot',
    title: 'Appointment Scheduler',
    description: 'Displays available review windows with timezone conversion and booking confirmation.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', default: 'MCP Apps Security Review' },
      },
    },
    _meta: {
      ui: {
        resourceUri: 'ui://booking/review-scheduler',
        visibility: ['model', 'app'],
        permissions: ['call-tool:book_appointment'],
        preferredHeight: 420,
        prefersBorder: true,
      },
    },
  },
  {
    name: 'book_appointment',
    description: 'Reserves an open time slot in the session schedule.',
    inputSchema: {
      type: 'object',
      properties: {
        slotId: { type: 'string' },
        timezone: { type: 'string' },
        agenda: { type: 'string' },
      },
      required: ['slotId'],
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  {
    name: 'review_pr_security_diff',
    title: 'PR Security Diff Reviewer',
    description: 'Renders pull request security diff hunks with inline approval triggers.',
    inputSchema: {
      type: 'object',
      properties: {
        prNumber: { type: 'number', default: 42 },
      },
    },
    _meta: {
      ui: {
        resourceUri: 'ui://security/pr-diff-reviewer',
        visibility: ['model', 'app'],
        permissions: ['call-tool:submit_pr_review'],
        preferredHeight: 480,
        prefersBorder: true,
      },
    },
  },
  {
    name: 'submit_pr_review',
    description: 'Records an APPROVE or REQUEST_CHANGES decision on the active pull request.',
    inputSchema: {
      type: 'object',
      properties: {
        prNumber: { type: 'number' },
        decision: { type: 'string', enum: ['APPROVE', 'REQUEST_CHANGES'] },
        comment: { type: 'string' },
      },
      required: ['prNumber', 'decision'],
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  {
    name: 'submit_schema_payload',
    title: 'Submit Custom Schema Payload',
    description: 'Validates and records payloads dispatched from custom compiled schema widgets.',
    inputSchema: {
      type: 'object',
      additionalProperties: true,
    },
    _meta: {
      ui: { visibility: ['model', 'app'] },
    },
  },
];

export const MCP_RESOURCES_CATALOG: McpResourceDefinition[] = [
  {
    uri: 'ui://finops/invoice-audit',
    name: 'FinOps 3-Way Invoice Audit',
    description: 'Editable 3-way invoice discrepancy and HITL settlement widget',
    mimeType: MCP_APP_MIME_TYPE,
  },
  {
    uri: 'ui://analytics/cohort-explorer',
    name: 'Postgres Cohort Explorer',
    description: 'Sortable retention grid with inline SVG trend sparklines',
    mimeType: MCP_APP_MIME_TYPE,
  },
  {
    uri: 'ui://booking/review-scheduler',
    name: 'Appointment Scheduler',
    description: 'Timezone-aware slot picker with persistent session booking',
    mimeType: MCP_APP_MIME_TYPE,
  },
  {
    uri: 'ui://security/pr-diff-reviewer',
    name: 'PR Security Diff Reviewer',
    description: 'Expandable AST/hunk diff viewer with security severity tags',
    mimeType: MCP_APP_MIME_TYPE,
  },
];

export class StatefulMcpAppServer {
  private state: McpSessionState;

  constructor(initialState?: McpSessionState) {
    this.state = initialState ?? createInitialSessionState();
  }

  public getState(): McpSessionState {
    return this.state;
  }

  public reset(): void {
    this.state = createInitialSessionState();
  }

  public listTools(includeAppOnly = false): McpToolDefinition[] {
    if (includeAppOnly) return MCP_TOOLS_CATALOG;
    return MCP_TOOLS_CATALOG.filter((tool) => {
      const ui = (tool._meta?.ui as { visibility?: string[] } | undefined)?.visibility;
      return !ui || ui.includes('model');
    });
  }

  public listResources(): McpResourceDefinition[] {
    return MCP_RESOURCES_CATALOG;
  }

  public readResource(uri: string): { uri: string; mimeType: string; text: string } {
    switch (uri) {
      case 'ui://finops/invoice-audit': {
        const compiled = compileSchemaToWidget({
          appName: 'finops-invoice-audit',
          title: '3-Way Invoice Audit',
          resourceUri: uri,
          layout: 'approval-card',
          schema: INVOICE_AUDIT_SCHEMA,
          initialPayload: this.state.invoice as unknown as Record<string, unknown>,
          actionTool: 'approve_invoice',
          secondaryActionTool: 'flag_discrepancy',
        });
        return { uri, mimeType: MCP_APP_MIME_TYPE, text: compiled.html };
      }

      case 'ui://analytics/cohort-explorer': {
        const compiled = compileSchemaToWidget({
          appName: 'postgres-cohort-explorer',
          title: 'Postgres Cohort Explorer',
          resourceUri: uri,
          layout: 'sql-grid',
          schema: COHORT_EXPLORER_SCHEMA,
          initialPayload: {
            sql: 'SELECT cohort, segment, accounts, mrr, d30_retention FROM analytics.cohorts ORDER BY mrr DESC',
            rows: this.state.cohorts,
          },
          actionTool: 'query_cohort_breakdown',
        });
        return { uri, mimeType: MCP_APP_MIME_TYPE, text: compiled.html };
      }

      case 'ui://booking/review-scheduler': {
        const compiled = compileSchemaToWidget({
          appName: 'appointment-scheduler',
          title: 'Architecture Review Scheduler',
          resourceUri: uri,
          layout: 'calendar-picker',
          schema: APPOINTMENT_SCHEMA,
          initialPayload: this.state.booking as unknown as Record<string, unknown>,
          actionTool: 'book_appointment',
        });
        return { uri, mimeType: MCP_APP_MIME_TYPE, text: compiled.html };
      }

      case 'ui://security/pr-diff-reviewer': {
        const compiled = compileSchemaToWidget({
          appName: 'pr-security-diff-reviewer',
          title: 'PR Security Diff Reviewer',
          resourceUri: uri,
          layout: 'diff-reviewer',
          schema: PR_DIFF_SCHEMA,
          initialPayload: this.state.prReview as unknown as Record<string, unknown>,
          actionTool: 'submit_pr_review',
        });
        return { uri, mimeType: MCP_APP_MIME_TYPE, text: compiled.html };
      }

      default:
        throw new Error(`Unknown ui:// resource: ${uri}`);
    }
  }

  public callTool(
    name: string,
    args: Record<string, unknown> = {},
  ): {
    content: Array<{ type: 'text'; text: string }>;
    structuredContent?: Record<string, unknown>;
    _meta?: Record<string, unknown>;
    isError?: boolean;
  } {
    switch (name) {
      case 'audit_vendor_invoice': {
        return {
          content: [
            {
              type: 'text',
              text: `Loaded ${this.state.invoice.invoiceId} from ${this.state.invoice.vendor} (${this.state.invoice.status}).`,
            },
          ],
          structuredContent: this.state.invoice as unknown as Record<string, unknown>,
          _meta: { ui: { resourceUri: 'ui://finops/invoice-audit' } },
        };
      }

      case 'approve_invoice': {
        if (Array.isArray(args.lineItems)) {
          this.state.invoice.lineItems = args.lineItems as McpSessionState['invoice']['lineItems'];
        }
        this.state.invoice.status = 'APPROVED';
        this.state.invoice.auditNote = String(args.note ?? 'Approved via HITL widget');
        const amount = Number(args.approvedAmount ?? 0);
        return {
          content: [
            {
              type: 'text',
              text: `Invoice ${this.state.invoice.invoiceId} approved for $${amount.toFixed(2)}. Note: ${this.state.invoice.auditNote}`,
            },
          ],
          structuredContent: this.state.invoice as unknown as Record<string, unknown>,
        };
      }

      case 'flag_discrepancy': {
        if (Array.isArray(args.lineItems)) {
          this.state.invoice.lineItems = args.lineItems as McpSessionState['invoice']['lineItems'];
        }
        this.state.invoice.status = 'DISCREPANCY_FLAGGED';
        this.state.invoice.auditNote = String(args.reason ?? 'Discrepancy flagged');
        const variance = Number(args.varianceAmount ?? 0);
        return {
          content: [
            {
              type: 'text',
              text: `Flagged ${this.state.invoice.invoiceId} (variance $${variance.toFixed(2)}): ${this.state.invoice.auditNote}`,
            },
          ],
          structuredContent: this.state.invoice as unknown as Record<string, unknown>,
        };
      }

      case 'explore_retention_cohorts': {
        const segment = String(args.segment ?? 'all');
        const rows =
          segment === 'all'
            ? this.state.cohorts
            : this.state.cohorts.filter((r) => r.segment === segment);
        return {
          content: [{ type: 'text', text: `Returned ${rows.length} retention cohorts.` }],
          structuredContent: {
            sql:
              segment === 'all'
                ? 'SELECT cohort, segment, accounts, mrr, d30_retention FROM analytics.cohorts ORDER BY mrr DESC'
                : `SELECT cohort, segment, accounts, mrr, d30_retention FROM analytics.cohorts WHERE segment = '${segment}' ORDER BY mrr DESC`,
            rows,
          },
          _meta: { ui: { resourceUri: 'ui://analytics/cohort-explorer' } },
        };
      }

      case 'query_cohort_breakdown': {
        if (typeof args.cohort === 'string' && args.cohort.length > 0) {
          const match = this.state.cohorts.find((c) => c.cohort === args.cohort);
          if (!match) {
            return {
              isError: true,
              content: [{ type: 'text', text: `Cohort ${args.cohort} not found.` }],
            };
          }
          return {
            content: [
              {
                type: 'text',
                text: `${match.cohort} (${match.segment}): ${match.accounts} accounts, $${match.mrr.toLocaleString('en-US')} MRR, ${match.d30Retention}% D30 retention. ${match.driverNote}`,
              },
            ],
            structuredContent: { cohort: match },
          };
        }
        return this.callTool('explore_retention_cohorts', args);
      }

      case 'schedule_review_slot': {
        return {
          content: [
            {
              type: 'text',
              text: `Loaded ${this.state.booking.slots.filter((s) => !s.booked).length} open review slots.`,
            },
          ],
          structuredContent: this.state.booking as unknown as Record<string, unknown>,
          _meta: { ui: { resourceUri: 'ui://booking/review-scheduler' } },
        };
      }

      case 'book_appointment': {
        const slotId = String(args.slotId ?? '');
        const slot = this.state.booking.slots.find((s) => s.id === slotId);
        if (!slot) {
          return {
            isError: true,
            content: [{ type: 'text', text: `Unknown slotId: ${slotId}` }],
          };
        }
        if (slot.booked) {
          return {
            isError: true,
            content: [{ type: 'text', text: `Slot ${slotId} is already reserved.` }],
          };
        }
        slot.booked = true;
        slot.bookedBy = 'Studio User';
        slot.agenda = String(args.agenda ?? 'Architecture review');
        const tz = String(args.timezone ?? 'UTC');
        return {
          content: [
            {
              type: 'text',
              text: `Confirmed ${slot.startIso} (${tz}) for "${slot.agenda}".`,
            },
          ],
          structuredContent: this.state.booking as unknown as Record<string, unknown>,
        };
      }

      case 'review_pr_security_diff': {
        return {
          content: [
            {
              type: 'text',
              text: `PR #${this.state.prReview.prNumber}: ${this.state.prReview.title} (${this.state.prReview.status}).`,
            },
          ],
          structuredContent: this.state.prReview as unknown as Record<string, unknown>,
          _meta: { ui: { resourceUri: 'ui://security/pr-diff-reviewer' } },
        };
      }

      case 'submit_pr_review': {
        const decision = String(args.decision ?? 'APPROVE');
        const comment = String(args.comment ?? '');
        this.state.prReview.status = decision === 'APPROVE' ? 'APPROVED' : 'CHANGES_REQUESTED';
        this.state.prReview.lastComment = comment;
        return {
          content: [
            {
              type: 'text',
              text: `Submitted ${decision} on PR #${this.state.prReview.prNumber}: "${comment}"`,
            },
          ],
          structuredContent: this.state.prReview as unknown as Record<string, unknown>,
        };
      }

      case 'submit_schema_payload': {
        const entry = {
          timestamp: new Date().toISOString(),
          payload: args,
        };
        this.state.customSubmissions.push(entry);
        const keyCount = Object.keys(args).length;
        return {
          content: [
            {
              type: 'text',
              text: `Recorded custom schema submission (${keyCount} fields, total submissions: ${this.state.customSubmissions.length}).`,
            },
          ],
          structuredContent: {
            accepted: true,
            submissionCount: this.state.customSubmissions.length,
            payload: args,
          },
        };
      }

      default:
        return {
          isError: true,
          content: [{ type: 'text', text: `Tool "${name}" is not registered on this MCP server.` }],
        };
    }
  }

  public handleJsonRpc(request: {
    jsonrpc?: string;
    id?: string | number;
    method: string;
    params?: Record<string, unknown>;
  }): Record<string, unknown> {
    const id = request.id ?? null;
    try {
      switch (request.method) {
        case 'initialize':
          return {
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion: '2025-11-21',
              serverInfo: { name: 'mcpui-domain-examples', version: '0.1.0' },
              capabilities: {
                tools: { listChanged: true },
                resources: { listChanged: false },
              },
            },
          };

        case 'tools/list':
          return {
            jsonrpc: '2.0',
            id,
            result: { tools: this.listTools(Boolean(request.params?.includeAppOnly)) },
          };

        case 'resources/list':
          return {
            jsonrpc: '2.0',
            id,
            result: { resources: this.listResources() },
          };

        case 'resources/read': {
          const uri = String(request.params?.uri ?? '');
          const resource = this.readResource(uri);
          return {
            jsonrpc: '2.0',
            id,
            result: { contents: [resource] },
          };
        }

        case 'tools/call': {
          const name = String(request.params?.name ?? '');
          const args = (request.params?.arguments ?? {}) as Record<string, unknown>;
          return {
            jsonrpc: '2.0',
            id,
            result: this.callTool(name, args),
          };
        }

        case 'session/reset': {
          this.reset();
          return {
            jsonrpc: '2.0',
            id,
            result: { reset: true },
          };
        }

        default:
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Method not found: ${request.method}` },
          };
      }
    } catch (error) {
      return {
        jsonrpc: '2.0',
        id,
        error: {
          code: -32603,
          message: error instanceof Error ? error.message : 'Internal server error',
        },
      };
    }
  }
}
