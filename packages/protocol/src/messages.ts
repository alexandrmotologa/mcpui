import { z } from 'zod';
import { MCPUI_BRIDGE_CHANNEL, MCPUI_PROTOCOL_VERSION } from './errors.js';

export const HostThemeNameSchema = z.enum(['dark-tech', 'editorial-light', 'high-contrast-slate']);
export type HostThemeName = z.infer<typeof HostThemeNameSchema>;

export const HostContextSchema = z.object({
  theme: z.enum(['dark', 'light']),
  themeName: HostThemeNameSchema.default('dark-tech'),
  platform: z.enum(['web', 'desktop', 'mobile']).default('web'),
  displayMode: z.enum(['inline', 'aux-pane', 'fullscreen']).default('inline'),
  locale: z.string().default('en-US'),
  timeZone: z.string().default('UTC'),
  containerDimensions: z
    .object({
      width: z.number().nonnegative(),
      maxHeight: z.number().positive(),
    })
    .default({ width: 720, maxHeight: 820 }),
  styles: z.object({
    variables: z.record(z.string(), z.string()),
  }),
});

export type HostContext = z.infer<typeof HostContextSchema>;

export const HostCapabilitiesSchema = z.object({
  serverTools: z.object({ listChanged: z.boolean().optional() }).optional(),
  message: z.object({ supported: z.boolean() }).optional(),
  updateModelContext: z.object({ supported: z.boolean() }).optional(),
  openLinks: z.object({ supported: z.boolean() }).optional(),
});

export type HostCapabilities = z.infer<typeof HostCapabilitiesSchema>;

export const UiInitializeParamsSchema = z.object({
  protocolVersion: z.string().default(MCPUI_PROTOCOL_VERSION),
  appInfo: z.object({
    name: z.string().min(1),
    version: z.string().default('0.1.0'),
  }),
  appCapabilities: z.record(z.string(), z.unknown()).default({}),
});

export const UiSizeChangeParamsSchema = z.object({
  width: z.number().finite().min(0).max(4096).optional(),
  height: z.number().finite().min(60).max(2400),
});

export const UiCallToolParamsSchema = z.object({
  name: z.string().min(1).max(128),
  arguments: z.record(z.string(), z.unknown()).default({}),
  idempotencyKey: z.string().max(128).optional(),
});

export const UiMessageParamsSchema = z.object({
  role: z.enum(['user']).default('user'),
  content: z.array(
    z.object({
      type: z.literal('text'),
      text: z.string().min(1).max(16000),
    }),
  ),
});

export const UiUpdateModelContextParamsSchema = z.object({
  content: z.array(
    z.discriminatedUnion('type', [
      z.object({
        type: z.literal('text'),
        text: z.string().max(16000),
        label: z.string().max(120).optional(),
      }),
      z.object({
        type: z.literal('resource_link'),
        uri: z.string().min(1),
        title: z.string().max(120).optional(),
      }),
    ]),
  ),
});

export const UiOpenLinkParamsSchema = z.object({
  url: z.string().min(1).max(2048),
});

export const JsonRpcIdSchema = z.union([z.string(), z.number()]);

export const JsonRpcRequestSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: JsonRpcIdSchema.optional(),
  method: z.string().min(1),
  params: z.unknown().optional(),
});

export const JsonRpcResponseSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: JsonRpcIdSchema,
  result: z.unknown().optional(),
  error: z
    .object({
      code: z.number().int(),
      message: z.string(),
      data: z.unknown().optional(),
    })
    .optional(),
});

export const BridgeEnvelopeSchema = z.object({
  channel: z.literal(MCPUI_BRIDGE_CHANNEL),
  nonce: z.string().min(8).max(128),
  payload: z.union([JsonRpcRequestSchema, JsonRpcResponseSchema]),
});

export type BridgeEnvelope = z.infer<typeof BridgeEnvelopeSchema>;

export type WireDirection = 'widget->host' | 'host->widget' | 'blocked';

export interface WireTelemetryEvent {
  id: string;
  timestamp: string;
  frameId: string;
  resourceUri: string;
  direction: WireDirection;
  method: string;
  nonceValid: boolean;
  status: 'ok' | 'error' | 'blocked';
  errorCode?: number;
  latencyMs?: number;
  payload: unknown;
}

export const HOST_THEME_PRESETS: Record<HostThemeName, HostContext['styles']['variables'] & { __themeMode: 'dark' | 'light' }> = {
  'dark-tech': {
    __themeMode: 'dark',
    '--mcp-bg': '#070a12',
    '--mcp-surface': '#0d1322',
    '--mcp-surface-elevated': '#141d33',
    '--mcp-border': '#24314d',
    '--mcp-text': '#f8fafc',
    '--mcp-muted': '#94a3b8',
    '--mcp-accent': '#38bdf8',
    '--mcp-accent-fg': '#04131f',
    '--mcp-success': '#10b981',
    '--mcp-warning': '#f59e0b',
    '--mcp-danger': '#f87171',
    '--mcp-font-sans': "'IBM Plex Sans', system-ui, -apple-system, sans-serif",
    '--mcp-font-mono': "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
    '--mcp-radius': '10px',
    '--color-background-primary': '#0d1322',
    '--color-background-secondary': '#141d33',
    '--color-text-primary': '#f8fafc',
    '--color-text-secondary': '#94a3b8',
    '--color-border-primary': '#24314d',
    '--font-sans': "'IBM Plex Sans', system-ui, -apple-system, sans-serif",
  },
  'editorial-light': {
    __themeMode: 'light',
    '--mcp-bg': '#f6f5f1',
    '--mcp-surface': '#ffffff',
    '--mcp-surface-elevated': '#f1efe9',
    '--mcp-border': '#d6d3cb',
    '--mcp-text': '#111827',
    '--mcp-muted': '#57534e',
    '--mcp-accent': '#0369a1',
    '--mcp-accent-fg': '#ffffff',
    '--mcp-success': '#047857',
    '--mcp-warning': '#b45309',
    '--mcp-danger': '#b91c1c',
    '--mcp-font-sans': "'IBM Plex Sans', system-ui, -apple-system, sans-serif",
    '--mcp-font-mono': "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
    '--mcp-radius': '8px',
    '--color-background-primary': '#ffffff',
    '--color-background-secondary': '#f1efe9',
    '--color-text-primary': '#111827',
    '--color-text-secondary': '#57534e',
    '--color-border-primary': '#d6d3cb',
    '--font-sans': "'IBM Plex Sans', system-ui, -apple-system, sans-serif",
  },
  'high-contrast-slate': {
    __themeMode: 'dark',
    '--mcp-bg': '#020617',
    '--mcp-surface': '#0b1120',
    '--mcp-surface-elevated': '#172033',
    '--mcp-border': '#475569',
    '--mcp-text': '#ffffff',
    '--mcp-muted': '#cbd5e1',
    '--mcp-accent': '#22c55e',
    '--mcp-accent-fg': '#021208',
    '--mcp-success': '#22c55e',
    '--mcp-warning': '#fbbf24',
    '--mcp-danger': '#f87171',
    '--mcp-font-sans': "'IBM Plex Sans', system-ui, -apple-system, sans-serif",
    '--mcp-font-mono': "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
    '--mcp-radius': '6px',
    '--color-background-primary': '#0b1120',
    '--color-background-secondary': '#172033',
    '--color-text-primary': '#ffffff',
    '--color-text-secondary': '#cbd5e1',
    '--color-border-primary': '#475569',
    '--font-sans': "'IBM Plex Sans', system-ui, -apple-system, sans-serif",
  },
};

export function createHostContext(
  themeName: HostThemeName,
  width = 720,
  maxHeight = 820,
): HostContext {
  const { __themeMode, ...variables } = HOST_THEME_PRESETS[themeName];
  return {
    theme: __themeMode,
    themeName,
    platform: width <= 480 ? 'mobile' : 'web',
    displayMode: 'inline',
    locale: 'en-US',
    timeZone: 'UTC',
    containerDimensions: { width, maxHeight },
    styles: { variables },
  };
}
