import { describe, it, expect } from 'vitest';
import {
  tenantKey,
  parseTenantKey,
  isTenantKeyFor,
  TenantCacheKeyError,
} from '@/lib/tenant-cache';

describe('lib/tenant-cache', () => {
  it('builds a strictly tenant-scoped cache key', () => {
    expect(tenantKey('acct-123', 'estimates', 'est-456')).toBe('tenant:acct-123:estimates:est-456');
  });

  it('trims surrounding whitespace on valid segments', () => {
    expect(tenantKey('  acct-1  ', ' escrow ', ' ms-2 ')).toBe('tenant:acct-1:escrow:ms-2');
  });

  it('throws loudly when tenantId is missing or blank', () => {
    expect(() => tenantKey(undefined, 'estimates', '1')).toThrow(TenantCacheKeyError);
    expect(() => tenantKey(null, 'estimates', '1')).toThrow(TenantCacheKeyError);
    expect(() => tenantKey('', 'estimates', '1')).toThrow(TenantCacheKeyError);
    expect(() => tenantKey('   ', 'estimates', '1')).toThrow(TenantCacheKeyError);
  });

  it('throws when namespace or id is blank', () => {
    expect(() => tenantKey('acct-1', '', '1')).toThrow(TenantCacheKeyError);
    expect(() => tenantKey('acct-1', 'estimates', '   ')).toThrow(TenantCacheKeyError);
  });

  it('blocks delimiter injection containing colons', () => {
    expect(() => tenantKey('acct-1:acct-2', 'estimates', '1')).toThrow(TenantCacheKeyError);
    expect(() => tenantKey('acct-1', 'est:admin', '1')).toThrow(TenantCacheKeyError);
    expect(() => tenantKey('acct-1', 'estimates', '1:override')).toThrow(TenantCacheKeyError);
  });

  it('parses and verifies tenant ownership safely', () => {
    const key = tenantKey('org-alpha', 'sow', 'doc-99');
    expect(parseTenantKey(key)).toEqual({
      tenantId: 'org-alpha',
      namespace: 'sow',
      id: 'doc-99',
    });
    expect(isTenantKeyFor(key, 'org-alpha')).toBe(true);
    expect(isTenantKeyFor(key, 'org-beta')).toBe(false);
    expect(isTenantKeyFor(key, '')).toBe(false);
    expect(isTenantKeyFor('bad:key', 'org-alpha')).toBe(false);
  });
});
