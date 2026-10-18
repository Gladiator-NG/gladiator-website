import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOvernightReturnMessage,
  overnightReturnWhatsappUrl,
} from '../src/utils/overnightReturn.ts';

const full = {
  boatName: 'No Worries',
  outboundDate: '2026-11-02',
  outboundTime: '10:00',
  pickupLocation: 'RED Bar, Lekki Phase 1',
  destination: 'Ibeshe',
  beachHouseReference: 'GLD-123456',
  requestedReturnDate: '2026-11-04',
};

test('includes every detail the customer has already supplied', () => {
  const message = buildOvernightReturnMessage(full);
  for (const value of Object.values(full)) {
    assert.ok(message.includes(value), `expected message to mention ${value}`);
  }
  assert.ok(message.startsWith('Hi Gladiator'));
  assert.ok(message.includes('overnight return transfer'));
});

test('omits details that are missing rather than leaving blanks', () => {
  const message = buildOvernightReturnMessage({
    boatName: 'No Worries',
    outboundDate: '2026-11-02',
    beachHouseReference: '   ',
    requestedReturnDate: null,
  });
  assert.ok(message.includes('Boat: No Worries'));
  assert.ok(message.includes('Outbound date: 2026-11-02'));
  assert.ok(!message.includes('Stay booking'));
  assert.ok(!message.includes('Requested return date'));
  assert.ok(!message.includes('undefined'));
  assert.ok(!message.includes('null'));
});

test('still produces a usable message with nothing filled in', () => {
  const message = buildOvernightReturnMessage({});
  assert.equal(
    message,
    'Hi Gladiator, I would like to arrange an overnight return transfer (pickup on a different day).',
  );
});

test('builds an encoded wa.me link with the number digits only', () => {
  const url = overnightReturnWhatsappUrl('+234 916 506 3000', full);
  assert.ok(url.startsWith('https://wa.me/2349165063000?text='));
  const text = decodeURIComponent(url.split('?text=')[1]);
  assert.equal(text, buildOvernightReturnMessage(full));
  // Newlines must survive encoding so the message stays readable in WhatsApp.
  assert.ok(text.includes('\n'));
});
