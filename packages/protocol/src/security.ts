import { MCPUI_ERROR_CODES, McpUiRpcError } from './errors.js';
import type { ResourceCspConfig } from './metadata.js';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Recursively scans parsed values (and own non-enumerable/enumerable keys) to reject
 * prototype pollution vectors (`__proto__`, `constructor`, `prototype`).
 */
export function assertNoPrototypePollution(value: unknown, path = '$'): void {
  if (value === null || typeof value !== 'object') {
    return;
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertNoPrototypePollution(value[i], `${path}[${i}]`);
    }
    return;
  }

  const record = value as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(record)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new McpUiRpcError(
        MCPUI_ERROR_CODES.PROTOTYPE_POLLUTION_REJECTED,
        `Rejected forbidden property "${key}" at ${path}`,
        { path, key },
      );
    }
    assertNoPrototypePollution(record[key], `${path}.${key}`);
  }
}

/**
 * Parses a raw JSON payload safely while catching literal `"__proto__"` keys before JS object hydration.
 */
export function safeParseJsonPayload(raw: string): unknown {
  if (/"(__proto__|constructor|prototype)"\s*:/.test(raw)) {
    throw new McpUiRpcError(
      MCPUI_ERROR_CODES.PROTOTYPE_POLLUTION_REJECTED,
      'Rejected raw JSON payload containing prototype pollution keys',
    );
  }
  const parsed: unknown = JSON.parse(raw);
  assertNoPrototypePollution(parsed);
  return parsed;
}

/**
 * Validates external URLs for `ui/open-link`. Allows only `http:` and `https:`.
 */
export function validateExternalUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new McpUiRpcError(
      MCPUI_ERROR_CODES.UNSAFE_NAVIGATION_OR_CSP,
      `Malformed external URL: ${rawUrl}`,
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new McpUiRpcError(
      MCPUI_ERROR_CODES.UNSAFE_NAVIGATION_OR_CSP,
      `Blocked unsafe URI scheme "${parsed.protocol}" in ui/open-link`,
      { protocol: parsed.protocol, url: rawUrl },
    );
  }

  return parsed;
}

function isPrivateOrMetadataHost(hostname: string, allowLoopback: boolean): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'metadata.google.internal' || lower === 'metadata') {
    return true;
  }
  if (lower === 'localhost' || lower === '127.0.0.1' || lower === '::1' || lower === '[::1]') {
    return !allowLoopback;
  }

  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 0 || a === 10) return true;
    if (a === 127) return !allowLoopback;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
    return true;
  }

  return false;
}

/**
 * Validates external HTTP MCP server URLs used by server-side proxies against SSRF.
 */
export function validateProxyTargetUrl(rawUrl: string, allowLoopback: boolean): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new McpUiRpcError(
      MCPUI_ERROR_CODES.INVALID_PARAMS,
      `Invalid MCP endpoint URL: ${rawUrl}`,
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new McpUiRpcError(
      MCPUI_ERROR_CODES.UNSAFE_NAVIGATION_OR_CSP,
      `Blocked unsupported MCP proxy protocol "${parsed.protocol}"`,
    );
  }

  if (isPrivateOrMetadataHost(parsed.hostname, allowLoopback)) {
    throw new McpUiRpcError(
      MCPUI_ERROR_CODES.UNSAFE_NAVIGATION_OR_CSP,
      `Blocked proxy request to restricted host "${parsed.hostname}"`,
    );
  }

  return parsed;
}

function sanitizeCspOrigins(origins: string[] | undefined, allowWs: boolean): string[] {
  if (!origins || origins.length === 0) return [];
  const valid: string[] = [];
  for (const raw of origins) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === '*' || trimmed.includes(';') || trimmed.includes("'")) {
      continue;
    }
    try {
      const parsed = new URL(trimmed.replace(/^\*\./, 'https://sub.'));
      const allowedSchemes = allowWs
        ? ['http:', 'https:', 'ws:', 'wss:']
        : ['http:', 'https:'];
      if (!allowedSchemes.includes(parsed.protocol)) continue;
      if (parsed.pathname !== '/' || parsed.search || parsed.hash) continue;
      valid.push(trimmed);
    } catch {
      continue;
    }
  }
  return valid;
}

/**
 * Builds a strict Content Security Policy string from optional `_meta.ui.csp` origins.
 * External resources and network connections default to `'none'`.
 */
export function buildWidgetCspPolicy(csp?: ResourceCspConfig): string {
  const connect = sanitizeCspOrigins(csp?.connectDomains, true);
  const resource = sanitizeCspOrigins(csp?.resourceDomains, false);
  const frame = sanitizeCspOrigins(csp?.frameDomains, false);
  const baseUri = sanitizeCspOrigins(csp?.baseUriDomains, false);

  const scriptSrc = ["'unsafe-inline'", ...resource].join(' ');
  const styleSrc = ["'unsafe-inline'", ...resource].join(' ');
  const imgSrc = ['data:', 'blob:', ...resource].join(' ');
  const fontSrc = ['data:', ...resource].join(' ');
  const mediaSrc = ['data:', 'blob:', ...resource].join(' ');
  const connectSrc = connect.length > 0 ? connect.join(' ') : "'none'";
  const frameSrc = frame.length > 0 ? frame.join(' ') : "'none'";
  const baseSrc = baseUri.length > 0 ? baseUri.join(' ') : "'none'";

  return [
    "default-src 'none'",
    `script-src ${scriptSrc}`,
    `style-src ${styleSrc}`,
    `img-src ${imgSrc}`,
    `font-src ${fontSrc}`,
    `media-src ${mediaSrc}`,
    `connect-src ${connectSrc}`,
    `frame-src ${frameSrc}`,
    `base-uri ${baseSrc}`,
    "form-action 'none'",
  ].join('; ');
}

export interface HardenedHeadOptions {
  nonce: string;
  resourceUri: string;
  csp?: ResourceCspConfig;
  initialThemeCss?: Record<string, string>;
}

function escapeJsonForInlineScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function escapeHtmlAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Strips any untrusted CSP meta tags from widget HTML and injects the host's CSP
 * plus the ephemeral per-mount session nonce bootstrap script.
 */
export function injectHardenedHeadWithDetails(
  html: string,
  options: HardenedHeadOptions,
): { html: string; cspPolicy: string } {
  const cleaned = html.replace(
    /<meta\b[^>]*http-equiv\s*=\s*["']?Content-Security-Policy["']?[^>]*>/gi,
    '',
  );

  const cspPolicy = buildWidgetCspPolicy(options.csp);
  const bootstrapPayload = escapeJsonForInlineScript({
    nonce: options.nonce,
    resourceUri: options.resourceUri,
    initialThemeCss: options.initialThemeCss ?? {},
  });

  const injectedBlock = [
    `<meta http-equiv="Content-Security-Policy" content="${escapeHtmlAttr(cspPolicy)}" />`,
    `<script>window.__MCPUI_BOOTSTRAP__=${bootstrapPayload};</script>`,
  ].join('\n');

  let finalHtml: string;
  if (/<head[^>]*>/i.test(cleaned)) {
    finalHtml = cleaned.replace(/<head[^>]*>/i, (match) => `${match}\n${injectedBlock}`);
  } else if (/<html[^>]*>/i.test(cleaned)) {
    finalHtml = cleaned.replace(/<html[^>]*>/i, (match) => `${match}\n<head>\n${injectedBlock}\n</head>`);
  } else {
    finalHtml = `<!DOCTYPE html>\n<html>\n<head>\n${injectedBlock}\n</head>\n<body>\n${cleaned}\n</body>\n</html>`;
  }

  return { html: finalHtml, cspPolicy };
}

export function injectHardenedHead(html: string, options: HardenedHeadOptions): string {
  return injectHardenedHeadWithDetails(html, options).html;
}

/**
 * Generates a 128-bit cryptographic hexadecimal nonce in browser or Node environments.
 */
export function generateSessionNonce(): string {
  const bytes = new Uint8Array(16);
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
