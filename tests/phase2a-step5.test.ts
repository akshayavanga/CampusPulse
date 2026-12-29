import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { shouldClearSessionOnRefreshError } from '../src/context/AuthContext.tsx';
import { getNextFocusTrapTarget } from '../src/components/ui/Modal.tsx';
import { normalizePathname, sanitizeInternalPath } from '../src/hooks/useRouter.ts';
import { ApiClientError } from '../src/services/api.ts';

describe('Step 5 remediation — auth refresh, focus trap, and routing (unit)', () => {
  it('clears local session only on explicit ApiClientError HTTP 401', () => {
    assert.equal(
      shouldClearSessionOnRefreshError(new ApiClientError('Unauthorized', 401, 'UNAUTHORIZED')),
      true,
    );
    assert.equal(
      shouldClearSessionOnRefreshError(new ApiClientError('Forbidden', 403, 'FORBIDDEN')),
      false,
    );
    assert.equal(
      shouldClearSessionOnRefreshError(new ApiClientError('Server error', 500, 'INTERNAL_ERROR')),
      false,
    );
    assert.equal(
      shouldClearSessionOnRefreshError(new ApiClientError('Bad gateway', 502)),
      false,
    );
    assert.equal(shouldClearSessionOnRefreshError(new TypeError('Failed to fetch')), false);
    assert.equal(shouldClearSessionOnRefreshError(new Error('Network timeout')), false);
    assert.equal(shouldClearSessionOnRefreshError('unexpected'), false);
    assert.equal(shouldClearSessionOnRefreshError(null), false);
  });

  it('cycles modal/drawer Tab and Shift+Tab focus targets safely', () => {
    assert.equal(getNextFocusTrapTarget(0, -1, false), 'container');
    assert.equal(getNextFocusTrapTarget(0, 0, true), 'container');

    assert.equal(getNextFocusTrapTarget(3, -1, false), 0);
    assert.equal(getNextFocusTrapTarget(3, -1, true), 2);

    assert.equal(getNextFocusTrapTarget(3, 2, false), 0);
    assert.equal(getNextFocusTrapTarget(3, 0, true), 2);

    assert.equal(getNextFocusTrapTarget(3, 1, false), -1);
    assert.equal(getNextFocusTrapTarget(3, 1, true), -1);

    assert.equal(getNextFocusTrapTarget(1, 0, false), 0);
    assert.equal(getNextFocusTrapTarget(1, 0, true), 0);
  });

  it('accepts safe internal paths and blocks external or malformed redirects', () => {
    assert.equal(sanitizeInternalPath('/profile', '/fallback'), '/profile');
    assert.equal(
      sanitizeInternalPath('/admin/users?page=2&role=admin', '/fallback'),
      '/admin/users?page=2&role=admin',
    );
    assert.equal(sanitizeInternalPath('/admin/users#top', '/fallback'), '/admin/users');

    assert.equal(sanitizeInternalPath('//evil.com', '/fallback'), '/fallback');
    assert.equal(sanitizeInternalPath('/\\evil.com', '/fallback'), '/fallback');
    assert.equal(sanitizeInternalPath('https://evil.com', '/fallback'), '/fallback');
    assert.equal(sanitizeInternalPath('javascript:alert(1)', '/fallback'), '/fallback');
    assert.equal(sanitizeInternalPath('data:text/html,hi', '/fallback'), '/fallback');
    assert.equal(sanitizeInternalPath('profile', '/fallback'), '/fallback');
    assert.equal(sanitizeInternalPath('/profile\r\nHeader: x', '/fallback'), '/fallback');
    assert.equal(sanitizeInternalPath('', '/fallback'), '/fallback');
    assert.equal(sanitizeInternalPath(null, '/fallback'), '/fallback');

    assert.equal(normalizePathname('/profile/'), '/profile');
    assert.equal(normalizePathname('///'), '/');
  });
});
