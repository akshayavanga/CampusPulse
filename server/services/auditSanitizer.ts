const MAX_METADATA_DEPTH = 4;
const MAX_METADATA_KEYS = 30;
const MAX_METADATA_ARRAY_LENGTH = 25;
const MAX_STRING_LENGTH = 256;

const SENSITIVE_NORMALIZED_SUBSTRINGS = [
  'password',
  'passwd',
  'secret',
  'token',
  'authorization',
  'cookie',
  'apikey',
  'hash',
  'studentid',
  'bootstrapkey',
  'email',
  'ssn',
  'credential',
  'salt',
  'privatekey',
  'ipaddress',
  'useragent',
];

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[\s_-]/g, '');
  if (normalized === 'ip') return true;
  return SENSITIVE_NORMALIZED_SUBSTRINGS.some((fragment) => normalized.includes(fragment));
}

function sanitizeValue(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return value.slice(0, MAX_STRING_LENGTH);
  if (value instanceof Date) return value.toISOString();

  if (depth >= MAX_METADATA_DEPTH) {
    return '[truncated]';
  }

  if (Array.isArray(value)) {
    return value
      .slice(0, MAX_METADATA_ARRAY_LENGTH)
      .map((item) => sanitizeValue(item, depth + 1));
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    let count = 0;
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (count >= MAX_METADATA_KEYS) break;
      if (entry === undefined || typeof entry === 'function' || typeof entry === 'symbol') {
        continue;
      }
      if (isSensitiveKey(key)) {
        continue;
      }
      out[key.slice(0, 64)] = sanitizeValue(entry, depth + 1);
      count += 1;
    }
    return out;
  }

  return null;
}

/**
 * Pure, DB-free helper that recursively strips sensitive credential/PII keys
 * and guarantees a bounded JSON object matching chk_audit_logs_metadata_object.
 */
export function sanitizeAuditMetadata(raw?: Record<string, unknown>): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const sanitized = sanitizeValue(raw, 0);
  if (!sanitized || typeof sanitized !== 'object' || Array.isArray(sanitized)) {
    return {};
  }
  return sanitized as Record<string, unknown>;
}
