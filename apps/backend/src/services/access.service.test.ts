import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { permissionModules, permissions, rolePermissions, systemRoles } from '../config/permissions';
import {
  hashInviteToken,
  inviteState,
  looksLikeInviteToken,
  newInviteToken,
  permissionsBeyond,
  roleAssignmentProblem,
  roleKeyFrom
} from './access.service';

describe('who may hand out what', () => {
  it('a super admin may give anything', () => {
    assert.deepEqual(permissionsBeyond('super_admin', [...permissions]), []);
    assert.equal(roleAssignmentProblem('super_admin', 'super_admin'), null);
  });

  it('an admin may give every role except super admin', () => {
    assert.equal(roleAssignmentProblem('admin', 'booking_manager'), null);
    assert.equal(roleAssignmentProblem('admin', 'rates_manager'), null);
    assert.match(String(roleAssignmentProblem('admin', 'super_admin')), /super admin/);
  });

  it('nobody may give a role that can do more than they can', () => {
    // Admin lacks audit_logs.view; a role holding it is beyond them.
    rolePermissions.test_auditor = ['audit_logs.view'];
    try {
      assert.ok(roleAssignmentProblem('admin', 'test_auditor'));
      assert.deepEqual(permissionsBeyond('admin', ['audit_logs.view', 'tours.view']), ['audit_logs.view']);
      assert.ok(roleAssignmentProblem('rates_manager', 'admin'));
    } finally {
      delete rolePermissions.test_auditor;
    }
  });

  it('an unknown role is refused', () => {
    assert.equal(roleAssignmentProblem('super_admin', 'no_such_role'), 'That role does not exist.');
  });
});

describe('roles and modules', () => {
  it('every built-in role names only real permissions', () => {
    for (const [key, role] of Object.entries(systemRoles)) {
      for (const p of role.permissions) assert.ok(permissions.includes(p), `${key}: ${p}`);
    }
  });

  it('every permission belongs to exactly one module half', () => {
    const seen = permissionModules.flatMap((m) => [...m.read, ...m.write]);
    assert.equal(seen.length, permissions.length);
    assert.deepEqual(new Set(seen), new Set(permissions));
    const rates = permissionModules.find((m) => m.key === 'rates');
    assert.deepEqual(rates?.read, ['rates.view']);
    assert.deepEqual(rates?.write, ['rates.update']);
  });

  it('role keys come from names', () => {
    assert.equal(roleKeyFrom('Rates desk'), 'rates_desk');
    assert.equal(roleKeyFrom('  Arusha — Sales!! '), 'arusha_sales');
    assert.equal(roleKeyFrom('2nd shift'), 'r_2nd_shift');
    assert.match(roleKeyFrom('x'.repeat(90)), /^x{40}$/);
  });
});

describe('invitation tokens', () => {
  it('stores only a hash of a long random token', () => {
    const a = newInviteToken();
    const b = newInviteToken();
    assert.notEqual(a.token, b.token);
    assert.ok(looksLikeInviteToken(a.token));
    assert.equal(a.hash, hashInviteToken(a.token));
    assert.notEqual(a.hash, a.token);
    assert.equal(looksLikeInviteToken('../etc/passwd'), false);
    assert.equal(looksLikeInviteToken('short'), false);
  });

  it('knows when an invitation is still usable', () => {
    const now = new Date('2026-12-09T12:00:00Z');
    const base = { expires_at: '2026-12-16T12:00:00Z' };
    assert.equal(inviteState(base, now), 'pending');
    assert.equal(inviteState({ ...base, expires_at: '2026-12-09T11:59:59Z' }, now), 'expired');
    assert.equal(inviteState({ ...base, revoked_at: '2026-12-09T10:00:00Z' }, now), 'revoked');
    assert.equal(inviteState({ ...base, accepted_at: '2026-12-09T10:00:00Z', revoked_at: null }, now), 'accepted');
  });
});
