import { NextRequest, NextResponse } from 'next/server';
import {
  MCPUI_ERROR_CODES,
  McpUiRpcError,
  assertNoPrototypePollution,
  validateProxyTargetUrl,
} from '@mtlg/mcpui-protocol';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      endpoint?: string;
      rpc?: { jsonrpc?: string; id?: string | number; method?: string; params?: unknown };
    };

    assertNoPrototypePollution(body);

    if (!body?.endpoint || typeof body.endpoint !== 'string') {
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          id: null,
          error: { code: MCPUI_ERROR_CODES.INVALID_PARAMS, message: 'Missing endpoint URL' },
        },
        { status: 400 },
      );
    }

    if (!body.rpc || typeof body.rpc.method !== 'string') {
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          id: null,
          error: { code: MCPUI_ERROR_CODES.INVALID_REQUEST, message: 'Missing rpc.method' },
        },
        { status: 400 },
      );
    }

    const allowLoopback = process.env.VERCEL !== '1';
    const targetUrl = validateProxyTargetUrl(body.endpoint, allowLoopback);

    const upstream = await fetch(targetUrl.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: body.rpc.id ?? `proxy-${Date.now()}`,
        method: body.rpc.method,
        params: body.rpc.params ?? {},
      }),
      signal: AbortSignal.timeout(10_000),
    });

    const text = await upstream.text();
    let parsedResp: unknown;
    try {
      parsedResp = JSON.parse(text);
    } catch {
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          id: body.rpc.id ?? null,
          error: {
            code: MCPUI_ERROR_CODES.INTERNAL_ERROR,
            message: `Upstream returned non-JSON HTTP ${upstream.status}`,
          },
        },
        { status: 502 },
      );
    }

    return NextResponse.json(parsedResp, {
      status: upstream.ok ? 200 : upstream.status,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    if (error instanceof McpUiRpcError) {
      return NextResponse.json(
        { jsonrpc: '2.0', id: null, error: error.toJsonRpcError() },
        { status: 400 },
      );
    }
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: MCPUI_ERROR_CODES.INTERNAL_ERROR,
          message: error instanceof Error ? error.message : 'External MCP proxy error',
        },
      },
      { status: 502 },
    );
  }
}
