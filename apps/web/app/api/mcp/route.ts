import { NextRequest, NextResponse } from 'next/server';
import { StatefulMcpAppServer } from '@mtlg/mcpui-examples';
import { assertNoPrototypePollution, McpUiRpcError, MCPUI_ERROR_CODES } from '@mtlg/mcpui-protocol';

const sessions = new Map<string, { server: StatefulMcpAppServer; updatedAt: number }>();
const MAX_SESSIONS = 200;

function getSessionServer(sessionId: string): StatefulMcpAppServer {
  const existing = sessions.get(sessionId);
  if (existing) {
    existing.updatedAt = Date.now();
    return existing.server;
  }

  if (sessions.size >= MAX_SESSIONS) {
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    for (const [k, v] of sessions.entries()) {
      if (v.updatedAt < oldestTime) {
        oldestTime = v.updatedAt;
        oldestKey = k;
      }
    }
    if (oldestKey) sessions.delete(oldestKey);
  }

  const server = new StatefulMcpAppServer();
  sessions.set(sessionId, { server, updatedAt: Date.now() });
  return server;
}

export async function POST(req: NextRequest) {
  try {
    const rawText = await req.text();
    const parsed = JSON.parse(rawText) as {
      jsonrpc?: string;
      id?: string | number;
      method?: string;
      params?: Record<string, unknown>;
    };

    assertNoPrototypePollution(parsed);

    if (!parsed || typeof parsed.method !== 'string') {
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          id: parsed?.id ?? null,
          error: { code: MCPUI_ERROR_CODES.INVALID_REQUEST, message: 'Missing JSON-RPC method' },
        },
        { status: 400 },
      );
    }

    const sessionId = req.headers.get('x-mcp-session') ?? 'default-session';
    const server = getSessionServer(sessionId);
    const response = server.handleJsonRpc({
      jsonrpc: parsed.jsonrpc,
      id: parsed.id,
      method: parsed.method,
      params: parsed.params,
    });

    return NextResponse.json(response, {
      headers: {
        'Cache-Control': 'no-store',
        'X-Mcp-Session': sessionId,
      },
    });
  } catch (error) {
    if (error instanceof McpUiRpcError) {
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          id: null,
          error: error.toJsonRpcError(),
        },
        { status: 400 },
      );
    }
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: MCPUI_ERROR_CODES.INTERNAL_ERROR,
          message: error instanceof Error ? error.message : 'Unexpected server error',
        },
      },
      { status: 500 },
    );
  }
}

export async function GET(req: NextRequest) {
  const sessionId = req.headers.get('x-mcp-session') ?? 'default-session';
  const server = getSessionServer(sessionId);
  return NextResponse.json({
    server: 'mcpui-domain-examples',
    protocolVersion: '2025-11-21',
    tools: server.listTools(true),
    resources: server.listResources(),
  });
}
