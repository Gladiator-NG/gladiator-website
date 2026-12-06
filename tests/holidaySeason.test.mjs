import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HOLIDAY_SEASON_END,
  HOLIDAY_SEASON_START,
  holidaySeasonScript,
  isHolidaySeason,
} from '../src/utils/holidaySeason.ts';

const inSeason = (iso) =>
  isHolidaySeason(new Date(`${iso}T12:00:00`), HOLIDAY_SEASON_START, HOLIDAY_SEASON_END);

test('is on from 1 December through 6 January', () => {
  assert.equal(inSeason('2026-12-01'), true);
  assert.equal(inSeason('2026-12-25'), true);
  assert.equal(inSeason('2026-12-31'), true);
  assert.equal(inSeason('2027-01-01'), true);
  assert.equal(inSeason('2027-01-06'), true);
});

test('is off the rest of the year', () => {
  assert.equal(inSeason('2026-11-30'), false);
  assert.equal(inSeason('2027-01-07'), false);
  assert.equal(inSeason('2027-06-15'), false);
});

test('handles a window that does not wrap the new year', () => {
  const start = { month: 3, day: 10 };
  const end = { month: 3, day: 20 };
  assert.equal(isHolidaySeason(new Date('2027-03-15T12:00:00'), start, end), true);
  assert.equal(isHolidaySeason(new Date('2027-03-21T12:00:00'), start, end), false);
});

test('head script is valid JavaScript', () => {
  assert.doesNotThrow(() => new Function(holidaySeasonScript()));
});
