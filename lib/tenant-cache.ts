/**
 * Tenant-Isolated Cache Key Builder for ScopeLedger OS
 *
 * Fails loudly when tenantId (or namespace/id) is missing, blank, or contains
 * delimiter characters that could allow cross-tenant cache key collisions.
 */

const KEY_DELIMITER = ':';

export class TenantCacheKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TenantCacheKeyError';
  }
}

function assertValidSegment(value: string | null | undefined, label: string): string {
  if (typeof value !== 'string') {
    throw new TenantCacheKeyError(`Missing ${label} for tenant cache key`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new TenantCacheKeyError(`Blank ${label} is not allowed in tenant cache key`);
  }
  if (trimmed.includes(KEY_DELIMITER)) {
    throw new TenantCacheKeyError(
      `Invalid ${label} for tenant cache key: must not contain "${KEY_DELIMITER}"`,
    );
  }
  return trimmed;
}

/**
 * Construct a strictly tenant-scoped cache key:
 * `tenant:<tenantId>:<namespace>:<id>`
 *
 * Throws `TenantCacheKeyError` if `tenantId`, `namespace`, or `id` is missing,
 * blank, or contains `:`.
 */
export function tenantKey(
  tenantId: string | null | undefined,
  namespace: string,
  id: string,
): string {
  const safeTenant = assertValidSegment(tenantId, 'tenantId');
  const safeNamespace = assertValidSegment(namespace, 'namespace');
  const safeId = assertValidSegment(id, 'id');
  return `tenant${KEY_DELIMITER}${safeTenant}${KEY_DELIMITER}${safeNamespace}${KEY_DELIMITER}${safeId}`;
}

/**
 * Parse a key created by `tenantKey`. Throws if the format is invalid.
 */
export function parseTenantKey(key: string): { tenantId: string; namespace: string; id: string } {
  if (typeof key !== 'string') {
    throw new TenantCacheKeyError('Cache key must be a string');
  }
  const parts = key.split(KEY_DELIMITER);
  if (parts.length !== 4 || parts[0] !== 'tenant') {
    throw new TenantCacheKeyError(`Malformed tenant cache key: "${key}"`);
  }
  return {
    tenantId: assertValidSegment(parts[1], 'tenantId'),
    namespace: assertValidSegment(parts[2], 'namespace'),
    id: assertValidSegment(parts[3], 'id'),
  };
}

/**
 * Return true only if `key` is a valid tenant key owned by `tenantId`.
 */
export function isTenantKeyFor(key: string, tenantId: string | null | undefined): boolean {
  try {
    const safeTenant = assertValidSegment(tenantId, 'tenantId');
    const parsed = parseTenantKey(key);
    return parsed.tenantId === safeTenant;
  } catch {
    return false;
  }
}
