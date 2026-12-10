import { describe, expect, it } from 'vitest';
import {
  MCPUI_ERROR_CODES,
  McpUiRpcError,
  assertNoPrototypePollution,
  buildWidgetCspPolicy,
  extractAllowedToolNames,
  injectHardenedHead,
  injectHardenedHeadWithDetails,
  isValidUiResourceUri,
  normalizeToolUiMeta,
  safeParseJsonPayload,
  validateArgumentsAgainstJsonSchema,
  validateExternalUrl,
  validateProxyTargetUrl,
} from '@mtlg/mcpui-protocol';

describe('mcpui protocol metadata and security guards', () => {
  it('normalizes both SEP-1865 nested _meta.ui and legacy flat _meta["ui/*"] keys', () => {
    const nested = normalizeToolUiMeta({
      ui: {
        resourceUri: 'ui://finops/invoice-audit',
        visibility: ['app'],
        permissions: ['call-tool:approve_invoice', 'call-tool:flag_discrepancy'],
        preferredHeight: 480,
        prefersBorder: false,
      },
    });
    expect(nested.resourceUri).toBe('ui://finops/invoice-audit');
    expect(nested.visibility).toEqual(['app']);
    expect(Array.from(extractAllowedToolNames(nested.permissions))).toEqual([
      'approve_invoice',
      'flag_discrepancy',
    ]);
    expect(nested.preferredHeight).toBe(480);
    expect(nested.prefersBorder).toBe(false);

    const legacy = normalizeToolUiMeta({
      'ui/resourceUri': 'ui://legacy/viewer',
      'ui/permissions': ['call-tool:save_note'],
    });
    expect(legacy.resourceUri).toBe('ui://legacy/viewer');
    expect(Array.from(extractAllowedToolNames(legacy.permissions))).toEqual(['save_note']);
  });

  it('validates ui:// URIs strictly', () => {
    expect(isValidUiResourceUri('ui://finops/invoice-audit')).toBe(true);
    expect(isValidUiResourceUri('https://evil.example/app.html')).toBe(false);
    expect(isValidUiResourceUri('javascript:alert(1)')).toBe(false);
  });

  it('rejects prototype pollution keys in objects and raw JSON', () => {
    const pollutedObj = JSON.parse('{"nested":{"__proto__":{"isAdmin":true}}}');
    expect(() => assertNoPrototypePollution(pollutedObj)).toThrowError(McpUiRpcError);
    try {
      safeParseJsonPayload('{"constructor":{"prototype":{"pwn":1}}}');
    } catch (err) {
      expect(err).toBeInstanceOf(McpUiRpcError);
      expect((err as McpUiRpcError).code).toBe(MCPUI_ERROR_CODES.PROTOTYPE_POLLUTION_REJECTED);
    }
  });

  it('blocks unsafe URL schemes in ui/open-link', () => {
    expect(validateExternalUrl('https://github.com/alexandrmotologa/mcpui').hostname).toBe(
      'github.com',
    );
    expect(() => validateExternalUrl('javascript:alert(document.cookie)')).toThrowError(
      McpUiRpcError,
    );
    expect(() => validateExternalUrl('data:text/html,<script>alert(1)</script>')).toThrowError(
      McpUiRpcError,
    );
  });

  it('builds strict CSP policies and strips untrusted meta tags', () => {
    const csp = buildWidgetCspPolicy({
      connectDomains: ['https://api.example.com', '*', 'javascript:alert(1)', 'https://bad.com/path'],
      resourceDomains: ['https://cdn.example.com'],
    });
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain('connect-src https://api.example.com');
    expect(csp).not.toContain('javascript:');
    expect(csp).not.toContain('https://bad.com/path');

    const raw =
      '<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="default-src *"></head><body><h1>Hi</h1></body></html>';
    const hardened = injectHardenedHead(raw, {
      nonce: 'deadbeef12345678',
      resourceUri: 'ui://test/app',
    });
    expect(hardened).not.toContain('default-src *');
    expect(hardened).toContain('deadbeef12345678');
    expect(hardened).toContain("default-src 'none'");

    const details = injectHardenedHeadWithDetails(raw, {
      nonce: 'deadbeef12345678',
      resourceUri: 'ui://test/app',
    });
    expect(details.cspPolicy).toContain("default-src 'none'");
  });

  it('validates tool arguments against JSON Schema and throws -32602 on mismatch', () => {
    const schema = {
      type: 'object',
      required: ['invoiceId', 'approvedAmount'],
      additionalProperties: false,
      properties: {
        invoiceId: { type: 'string', minLength: 3 },
        approvedAmount: { type: 'number', minimum: 0 },
        decision: { type: 'string', enum: ['APPROVE', 'FLAG'] },
      },
    };

    expect(() =>
      validateArgumentsAgainstJsonSchema(
        { invoiceId: 'INV-9042', approvedAmount: 1200, decision: 'APPROVE' },
        schema,
        'approve_invoice',
      ),
    ).not.toThrow();

    expect(() =>
      validateArgumentsAgainstJsonSchema(
        { invoiceId: 9042, approvedAmount: -5, decision: 'OTHER' },
        schema,
        'approve_invoice',
      ),
    ).toThrowError(McpUiRpcError);

    try {
      validateArgumentsAgainstJsonSchema({}, schema, 'approve_invoice');
    } catch (err) {
      expect((err as McpUiRpcError).code).toBe(MCPUI_ERROR_CODES.INVALID_PARAMS);
    }
  });

  it('blocks SSRF targets in external MCP proxy validation', () => {
    expect(validateProxyTargetUrl('https://mcp.example.com/rpc', false).hostname).toBe(
      'mcp.example.com',
    );
    expect(validateProxyTargetUrl('http://127.0.0.1:4180', true).port).toBe('4180');
    expect(() => validateProxyTargetUrl('http://127.0.0.1:4180', false)).toThrowError(
      McpUiRpcError,
    );
    expect(() => validateProxyTargetUrl('http://169.254.169.254/latest/meta-data', true)).toThrowError(
      McpUiRpcError,
    );
    expect(() => validateProxyTargetUrl('http://10.0.0.5:8080', true)).toThrowError(McpUiRpcError);
  });
});
