import { compileSchemaToWidget } from '@mtlg/mcpui-compiler';
import {
  MCP_APP_MIME_TYPE,
  McpResourceDefinition,
  McpToolDefinition,
} from '@mtlg/mcpui-protocol';

export interface InvoiceLineItem {
  sku: string;
  description: string;
  poQty: number;
  grnQty: number;
  invoiceQty: number;
  poUnitPrice: number;
  unitPrice: number;
}

export interface InvoiceState {
  invoiceId: string;
  vendor: string;
  poNumber: string;
  grnNumber: string;
  dueDate: string;
  status: 'DISCREPANCY_DETECTED' | 'APPROVED' | 'DISCREPANCY_FLAGGED';
  auditNote: string;
  lineItems: InvoiceLineItem[];
}

export interface CohortRow {
  cohort: string;
  segment: 'Enterprise' | 'Pro' | 'Self-Serve';
  accounts: number;
  mrr: number;
  d30Retention: number;
  trend: number[];
  driverNote: string;
}

export interface BookingSlot {
  id: string;
  startIso: string;
  booked: boolean;
  bookedBy?: string;
  agenda?: string;
}

export interface PrDiffFile {
  path: string;
  severity: 'high' | 'medium' | 'info';
  hunks: Array<{ line: number; type: 'ctx' | 'add' | 'del'; code: string }>;
}

export interface McpSessionState {
  invoice: InvoiceState;
  cohorts: CohortRow[];
  booking: {
    specialist: string;
    durationMinutes: number;
    slots: BookingSlot[];
  };
  prReview: {
    prNumber: number;
    title: string;
    repo: string;
    branch: string;
    status: 'REVIEW_REQUIRED' | 'APPROVED' | 'CHANGES_REQUESTED';
    lastComment: string;
    files: PrDiffFile[];
  };
  customSubmissions: Array<{ timestamp: string; payload: Record<string, unknown> }>;
}

export function createInitialSessionState(): McpSessionState {
  return {
    invoice: {
      invoiceId: 'INV-9042',
      vendor: 'Northwind Cloud Logistics',
      poNumber: 'PO-4410',
      grnNumber: 'GRN-2091',
      dueDate: '2026-12-28',
      status: 'DISCREPANCY_DETECTED',
      auditNote: '',
      lineItems: [
        {
          sku: 'GPU-H100-NODE',
          description: 'Dedicated Inference Cluster (Monthly)',
          poQty: 4,
          grnQty: 4,
          invoiceQty: 4,
          poUnitPrice: 1850,
          unitPrice: 1850,
        },
        {
          sku: 'NET-EGRESS-TB',
          description: 'Cross-Region Egress Bandwidth (TB)',
          poQty: 12,
          grnQty: 12,
          invoiceQty: 15,
          poUnitPrice: 45,
          unitPrice: 48,
        },
        {
          sku: 'SLA-GOLD-SUP',
          description: '24/7 Incident Response Retainer',
          poQty: 1,
          grnQty: 1,
          invoiceQty: 1,
          poUnitPrice: 600,
          unitPrice: 600,
        },
      ],
    },
    cohorts: [
      {
        cohort: '2026-Q3-ENT',
        segment: 'Enterprise',
        accounts: 42,
        mrr: 118400,
        d30Retention: 94.8,
        trend: [88, 90, 91, 93, 94, 94.8],
        driverNote: 'SSO + audit log adoption lifted seat expansion by 14%.',
      },
      {
        cohort: '2026-Q3-PRO',
        segment: 'Pro',
        accounts: 186,
        mrr: 54200,
        d30Retention: 83.2,
        trend: [79, 80, 81, 82, 82.5, 83.2],
        driverNote: 'Teams using MCP widget templates retain 11 points higher.',
      },
      {
        cohort: '2026-Q2-ENT',
        segment: 'Enterprise',
        accounts: 38,
        mrr: 102900,
        d30Retention: 92.1,
        trend: [89, 90, 90.5, 91, 91.8, 92.1],
        driverNote: 'Annual renewals completed with zero seat contractions.',
      },
      {
        cohort: '2026-Q3-SELF',
        segment: 'Self-Serve',
        accounts: 612,
        mrr: 29800,
        d30Retention: 64.5,
        trend: [68, 67, 66, 65.5, 65, 64.5],
        driverNote: 'Drop-off correlates with missing webhook setup on day 3.',
      },
      {
        cohort: '2026-Q2-PRO',
        segment: 'Pro',
        accounts: 164,
        mrr: 47100,
        d30Retention: 80.4,
        trend: [77, 78, 79, 79.4, 80, 80.4],
        driverNote: 'Steady expansion after API rate-limit tier upgrade.',
      },
    ],
    booking: {
      specialist: 'Alexandr Motologa (MCP Architecture Review)',
      durationMinutes: 30,
      slots: [
        { id: 'slot-0900', startIso: '2026-12-14T09:00:00.000Z', booked: false },
        { id: 'slot-1030', startIso: '2026-12-14T10:30:00.000Z', booked: true, bookedBy: 'FinOps Team' },
        { id: 'slot-1300', startIso: '2026-12-14T13:00:00.000Z', booked: false },
        { id: 'slot-1500', startIso: '2026-12-15T15:00:00.000Z', booked: false },
        { id: 'slot-1630', startIso: '2026-12-15T16:30:00.000Z', booked: false },
        { id: 'slot-1800', startIso: '2026-12-16T18:00:00.000Z', booked: false },
      ],
    },
    prReview: {
      prNumber: 42,
      title: 'Harden iframe sandbox and nonce verification on ui/call-tool',
      repo: 'alexandrmotologa/mcpui',
      branch: 'feat/sandbox-nonce-hardening',
      status: 'REVIEW_REQUIRED',
      lastComment: '',
      files: [
        {
          path: 'packages/host-bridge/src/McpAppFrame.tsx',
          severity: 'high',
          hunks: [
            { line: 178, type: 'del', code: '<iframe sandbox="allow-scripts allow-same-origin" srcDoc={html} />' },
            { line: 178, type: 'add', code: '<iframe sandbox="allow-scripts" srcDoc={hardenedSrcDoc} />' },
            { line: 179, type: 'ctx', code: '// Opaque origin prevents parent cookie & storage access' },
          ],
        },
        {
          path: 'packages/protocol/src/security.ts',
          severity: 'medium',
          hunks: [
            { line: 41, type: 'ctx', code: 'export function assertNoPrototypePollution(value: unknown): void {' },
            { line: 48, type: 'add', code: "  if (key === '__proto__' || key === 'constructor' || key === 'prototype') {" },
            { line: 49, type: 'add', code: '    throw new McpUiRpcError(-32005, "Rejected forbidden property");' },
            { line: 50, type: 'add', code: '  }' },
          ],
        },
      ],
    },
    customSubmissions: [],
  };
}
