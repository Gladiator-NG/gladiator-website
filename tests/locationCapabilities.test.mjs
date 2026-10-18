import assert from 'node:assert/strict';
import test from 'node:test';
import {
  allowsCruisePickup,
  cruisePickupLocations,
  transferLocations,
} from '../src/utils/locationCapabilities.ts';

const locations = [
  { id: 'red-bar', name: 'RED Bar, Lekki Phase 1', available_for_cruises: true, available_for_transfers: true },
  { id: 'ibeshe', name: 'Ibeshe', available_for_cruises: false, available_for_transfers: true },
  { id: 'dry-dock', name: 'Dry Dock', available_for_cruises: true, available_for_transfers: false },
  // Row from before the capability columns existed.
  { id: 'legacy', name: 'Legacy Jetty' },
];

test('cruise dropdown excludes transfer-only locations', () => {
  const names = cruisePickupLocations(locations).map(l => l.name);
  assert.deepEqual(names, ['RED Bar, Lekki Phase 1', 'Dry Dock', 'Legacy Jetty']);
  assert.ok(!names.includes('Ibeshe'));
});

test('Ibeshe remains available to transfer routes', () => {
  const names = transferLocations(locations).map(l => l.name);
  assert.ok(names.includes('Ibeshe'));
  assert.ok(!names.includes('Dry Dock'));
});

test('locations missing the columns are treated as enabled', () => {
  assert.equal(allowsCruisePickup({ id: 'legacy', name: 'Legacy Jetty' }), true);
  assert.equal(allowsCruisePickup({ id: 'x', name: 'X', available_for_cruises: null }), true);
  assert.equal(allowsCruisePickup({ id: 'y', name: 'Y', available_for_cruises: false }), false);
});
