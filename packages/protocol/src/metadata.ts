import { z } from 'zod';

export const ToolVisibilitySchema = z.enum(['model', 'app']);
export type ToolVisibility = z.infer<typeof ToolVisibilitySchema>;

export const ResourceCspSchema = z
  .object({
    connectDomains: z.array(z.string()).default([]),
    resourceDomains: z.array(z.string()).default([]),
    frameDomains: z.array(z.string()).default([]),
    baseUriDomains: z.array(z.string()).default([]),
  })
  .partial();

export type ResourceCspConfig = z.infer<typeof ResourceCspSchema>;

export const NormalizedToolUiMetaSchema = z.object({
  resourceUri: z.string().startsWith('ui://').optional(),
  visibility: z.array(ToolVisibilitySchema).default(['model', 'app']),
  permissions: z.array(z.string()).default([]),
  preferredHeight: z.number().int().min(120).max(1600).optional(),
  prefersBorder: z.boolean().default(true),
  csp: ResourceCspSchema.optional(),
});

export type NormalizedToolUiMeta = z.infer<typeof NormalizedToolUiMetaSchema>;

export interface McpToolDefinition {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  _meta?: Record<string, unknown>;
}

export interface McpResourceDefinition {
  uri: string;
  name: string;
  description?: string;
  mimeType: string;
  _meta?: Record<string, unknown>;
}

export function isValidUiResourceUri(uri: unknown): uri is string {
  return typeof uri === 'string' && /^ui:\/\/[a-zA-Z0-9._-]+(\/[a-zA-Z0-9._/-]*)?$/.test(uri);
}

/**
 * Normalizes both SEP-1865 nested `_meta.ui` and legacy flat `_meta["ui/*"]` metadata keys.
 */
export function normalizeToolUiMeta(meta: Record<string, unknown> | undefined): NormalizedToolUiMeta {
  if (!meta) {
    return {
      visibility: ['model', 'app'],
      permissions: [],
      prefersBorder: true,
    };
  }

  const nestedUi =
    typeof meta.ui === 'object' && meta.ui !== null ? (meta.ui as Record<string, unknown>) : {};

  const rawUri = nestedUi.resourceUri ?? meta['ui/resourceUri'];
  const resourceUri = isValidUiResourceUri(rawUri) ? rawUri : undefined;

  const rawVisibility = nestedUi.visibility ?? meta['ui/visibility'];
  const visibilityParsed = z.array(ToolVisibilitySchema).safeParse(rawVisibility);
  const visibility: ToolVisibility[] =
    visibilityParsed.success && visibilityParsed.data.length > 0
      ? visibilityParsed.data
      : ['model', 'app'];

  const rawPermissions = nestedUi.permissions ?? meta['ui/permissions'];
  const permissions = Array.isArray(rawPermissions)
    ? rawPermissions.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
    : [];

  const rawHeight = nestedUi.preferredHeight ?? meta['ui/preferredHeight'];
  const preferredHeight =
    typeof rawHeight === 'number' && Number.isFinite(rawHeight)
      ? Math.max(120, Math.min(1600, Math.round(rawHeight)))
      : undefined;

  const rawBorder = nestedUi.prefersBorder ?? meta['ui/prefersBorder'];
  const prefersBorder = typeof rawBorder === 'boolean' ? rawBorder : true;

  const cspParsed = ResourceCspSchema.safeParse(nestedUi.csp);

  return {
    resourceUri,
    visibility,
    permissions,
    preferredHeight,
    prefersBorder,
    csp: cspParsed.success ? cspParsed.data : undefined,
  };
}

/**
 * Extracts authorized `ui/call-tool` names from `_meta.ui.permissions`.
 * Supports `"call-tool:<toolName>"` and bare `"<toolName>"` forms.
 */
export function extractAllowedToolNames(permissions: string[]): Set<string> {
  const allowed = new Set<string>();
  for (const entry of permissions) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('call-tool:')) {
      const target = trimmed.slice('call-tool:'.length).trim();
      if (target) allowed.add(target);
    } else if (!trimmed.includes(':')) {
      allowed.add(trimmed);
    }
  }
  return allowed;
}

export function isToolVisibleToModel(tool: McpToolDefinition): boolean {
  const normalized = normalizeToolUiMeta(tool._meta);
  return normalized.visibility.includes('model');
}

export function isToolCallableByApp(tool: McpToolDefinition): boolean {
  const normalized = normalizeToolUiMeta(tool._meta);
  return normalized.visibility.includes('app');
}
