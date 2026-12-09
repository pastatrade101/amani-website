import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { accessSummary, levelOf, levelsFor, withLevel, type PermissionModule } from './admin/permission-levels';

const tours: PermissionModule = { key: 'tours', label: 'Tours', group: 'Safaris', read: ['tours.view'], write: ['tours.create', 'tours.update', 'tours.delete'] };
const hubspot: PermissionModule = { key: 'hubspot', label: 'HubSpot', group: 'Guests', read: [], write: ['hubspot.sync'] };

describe('module levels', () => {
  it('reads the level from the keys a role holds', () => {
    assert.equal(levelOf(tours, new Set()), 'none');
    assert.equal(levelOf(tours, new Set(['tours.view'])), 'read');
    assert.equal(levelOf(tours, new Set(['tours.view', 'tours.create', 'tours.update', 'tours.delete'])), 'write');
    assert.equal(levelOf(tours, new Set(['tours.view', 'tours.update'])), 'custom');
    assert.equal(levelOf(tours, new Set(['tours.update'])), 'custom');
  });

  it('sets a level without touching other modules', () => {
    const start = new Set(['blog.view', 'tours.update']);
    assert.deepEqual([...withLevel(tours, start, 'read')].sort(), ['blog.view', 'tours.view']);
    assert.equal(withLevel(tours, start, 'write').size, 5);
    assert.deepEqual([...withLevel(tours, start, 'none')], ['blog.view']);
  });

  it('offers no View step for a module with nothing to view', () => {
    assert.deepEqual(levelsFor(hubspot), ['none', 'write']);
    assert.equal(levelOf(hubspot, new Set(['hubspot.sync'])), 'write');
  });

  it('offers no Edit step for a module with nothing to change', () => {
    const errors: PermissionModule = { key: 'error_logs', label: 'Error logs', group: 'Admin', read: ['error_logs.view'], write: [] };
    assert.deepEqual(levelsFor(errors), ['none', 'read']);
    assert.equal(levelOf(errors, new Set(['error_logs.view'])), 'read');
  });

  it('summarises a role', () => {
    assert.deepEqual(accessSummary([tours, hubspot], new Set(['tours.view'])), { edit: [], view: ['Tours'] });
    assert.deepEqual(accessSummary([tours, hubspot], new Set(['hubspot.sync', 'tours.update'])), { edit: ['Tours', 'HubSpot'], view: [] });
  });
});
