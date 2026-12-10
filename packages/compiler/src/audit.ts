import { MAX_UI_RESOURCE_BYTES } from '@mtlg/mcpui-protocol';
import type { BundleAuditCheck, BundleAuditReport } from './types.js';

const TARGET_COMPILED_GZIP_BUDGET = 35 * 1024; // 35 KB

export function measureBytes(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

/**
 * Estimates gzip size synchronously when Node zlib is unavailable (e.g., browser compiler studio),
 * or computes exact deflate/gzip bytes when running in Node.
 */
export function measureGzipBytesSync(text: string): number {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const req = (globalThis as Record<string, unknown>).require as ((id: string) => { gzipSync: (buf: Uint8Array) => Uint8Array }) | undefined;
    if (typeof req === 'function') {
      const zlib = req('node:zlib');
      return zlib.gzipSync(new TextEncoder().encode(text)).byteLength;
    }
  } catch {
    // Fallback below for browser environments
  }

  // Deterministic LZ-style compression ratio approximation for repeated CSS/HTML tokens
  const raw = measureBytes(text);
  return Math.max(512, Math.round(raw * 0.34));
}

export function auditWidgetBundle(html: string, exactGzipBytes?: number): BundleAuditReport {
  const rawBytes = measureBytes(html);
  const gzipBytes = exactGzipBytes ?? measureGzipBytesSync(html);

  const checks: BundleAuditCheck[] = [
    {
      id: 'no-external-scripts',
      label: 'Zero external script/stylesheet CDNs',
      passed:
        !/<script\b[^>]*\bsrc\s*=\s*["']https?:/i.test(html) &&
        !/<link\b[^>]*\bhref\s*=\s*["']https?:/i.test(html),
      detail: 'Single-file HTML bundles must avoid external script and stylesheet requests.',
    },
    {
      id: 'no-dynamic-eval',
      label: 'No eval, Function constructor, or document.write',
      passed:
        !/\beval\s*\(/.test(html) &&
        !/\bnew\s+Function\s*\(/.test(html) &&
        !/\bdocument\.write\s*\(/.test(html),
      detail: 'Disallows dynamic code evaluation sinks inside sandboxed widgets.',
    },
    {
      id: 'no-same-origin-escape',
      label: 'No allow-same-origin sandbox downgrade',
      passed: !/allow-same-origin/i.test(html),
      detail: 'Widget document must not embed frames requesting allow-same-origin.',
    },
    {
      id: 'has-bridge-handshake',
      label: 'Implements ui/initialize bridge handshake',
      passed: /ui\/initialize/.test(html) && /mcpui-bridge\/v1/.test(html),
      detail: 'Widget initializes over typed postMessage JSON-RPC bridge.',
    },
    {
      id: 'size-ceiling',
      label: 'Within MCP App 10 MiB ceiling and 35 KB compiled target',
      passed: rawBytes > 0 && rawBytes <= MAX_UI_RESOURCE_BYTES && gzipBytes <= TARGET_COMPILED_GZIP_BUDGET,
      detail: `Measured ${rawBytes} B raw / ${gzipBytes} B gzipped (target <= ${TARGET_COMPILED_GZIP_BUDGET} B).`,
    },
  ];

  const passed = checks.every((c) => c.passed);
  return {
    passed,
    rawBytes,
    gzipBytes,
    withinBudget: gzipBytes <= TARGET_COMPILED_GZIP_BUDGET,
    checks,
  };
}
