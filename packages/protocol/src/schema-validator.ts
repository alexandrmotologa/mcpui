import { MCPUI_ERROR_CODES, McpUiRpcError } from './errors.js';

export interface SchemaValidationIssue {
  path: string;
  message: string;
}

function matchesJsonType(value: unknown, expectedType: string): boolean {
  switch (expectedType) {
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'array':
      return Array.isArray(value);
    case 'object':
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    case 'null':
      return value === null;
    default:
      return true;
  }
}

function collectIssues(
  value: unknown,
  schema: Record<string, unknown>,
  path: string,
  issues: SchemaValidationIssue[],
): void {
  if (!schema || typeof schema !== 'object') return;

  if (schema.type !== undefined) {
    const allowedTypes = Array.isArray(schema.type)
      ? schema.type.filter((t): t is string => typeof t === 'string')
      : typeof schema.type === 'string'
        ? [schema.type]
        : [];
    if (allowedTypes.length > 0 && !allowedTypes.some((t) => matchesJsonType(value, t))) {
      issues.push({
        path,
        message: `Expected type ${allowedTypes.join(' | ')}, received ${Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value}`,
      });
      return;
    }
  }

  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    const matched = schema.enum.some((candidate) => candidate === value);
    if (!matched) {
      issues.push({
        path,
        message: `Value must be one of: ${schema.enum.map((v) => JSON.stringify(v)).join(', ')}`,
      });
    }
  }

  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
      issues.push({ path, message: `String length must be >= ${schema.minLength}` });
    }
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
      issues.push({ path, message: `String length must be <= ${schema.maxLength}` });
    }
  }

  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      issues.push({ path, message: `Number must be >= ${schema.minimum}` });
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      issues.push({ path, message: `Number must be <= ${schema.maximum}` });
    }
  }

  if (Array.isArray(value) && schema.items && typeof schema.items === 'object') {
    const itemSchema = schema.items as Record<string, unknown>;
    for (let i = 0; i < value.length; i += 1) {
      collectIssues(value[i], itemSchema, `${path}[${i}]`, issues);
    }
  }

  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    const requiredList = Array.isArray(schema.required)
      ? schema.required.filter((r): r is string => typeof r === 'string')
      : [];
    for (const reqKey of requiredList) {
      if (record[reqKey] === undefined) {
        issues.push({
          path: `${path}.${reqKey}`,
          message: `Missing required property "${reqKey}"`,
        });
      }
    }

    const properties =
      typeof schema.properties === 'object' && schema.properties !== null
        ? (schema.properties as Record<string, Record<string, unknown>>)
        : undefined;

    if (properties) {
      for (const [k, propSchema] of Object.entries(properties)) {
        if (record[k] !== undefined) {
          collectIssues(record[k], propSchema, `${path}.${k}`, issues);
        }
      }
      if (schema.additionalProperties === false) {
        for (const key of Object.keys(record)) {
          if (!(key in properties)) {
            issues.push({
              path: `${path}.${key}`,
              message: `Unexpected property "${key}" (additionalProperties: false)`,
            });
          }
        }
      }
    }
  }
}

/**
 * Validates `ui/call-tool` arguments against a tool's declared JSON Schema.
 * Throws McpUiRpcError(-32602 InvalidParams) with field-level issues on mismatch.
 */
export function validateArgumentsAgainstJsonSchema(
  args: Record<string, unknown>,
  schema: Record<string, unknown>,
  toolName?: string,
): void {
  const issues: SchemaValidationIssue[] = [];
  collectIssues(args, schema, '$', issues);
  if (issues.length > 0) {
    const label = toolName ? ` for tool "${toolName}"` : '';
    throw new McpUiRpcError(
      MCPUI_ERROR_CODES.INVALID_PARAMS,
      `Invalid tool arguments${label}: ${issues.map((i) => `${i.path} ${i.message}`).join('; ')}`,
      { toolName, issues },
    );
  }
}
