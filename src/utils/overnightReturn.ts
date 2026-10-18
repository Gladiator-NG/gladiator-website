/**
 * Overnight return transfers are not sold online.
 *
 * A one-way transfer books the boat for the crossing only — the vessel does
 * not wait at the destination. A pickup on a later day is therefore a second
 * operational run that has to be scheduled and crewed, so it is arranged over
 * WhatsApp rather than being checked out as a round trip. Booking it online
 * would either hold a boat overnight for free or create a booking operations
 * never agreed to.
 */
export interface OvernightReturnDetails {
  boatName?: string | null;
  outboundDate?: string | null;
  outboundTime?: string | null;
  pickupLocation?: string | null;
  destination?: string | null;
  beachHouseReference?: string | null;
  requestedReturnDate?: string | null;
}

const LINE_LABELS: [keyof OvernightReturnDetails, string][] = [
  ['boatName', 'Boat'],
  ['outboundDate', 'Outbound date'],
  ['outboundTime', 'Outbound time'],
  ['pickupLocation', 'Pickup'],
  ['destination', 'Destination'],
  ['beachHouseReference', 'Stay booking'],
  ['requestedReturnDate', 'Requested return date'],
];

function clean(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * Builds the prefilled WhatsApp message. Only details the customer has already
 * supplied are included — there are no placeholder lines to fill in, so the
 * message stays readable when the form is half complete.
 */
export function buildOvernightReturnMessage(
  details: OvernightReturnDetails,
): string {
  const lines = LINE_LABELS.map(([key, label]) => {
    const value = clean(details[key]);
    return value ? `${label}: ${value}` : null;
  }).filter((line): line is string => line !== null);

  const intro =
    'Hi Gladiator, I would like to arrange an overnight return transfer (pickup on a different day).';

  return lines.length > 0 ? `${intro}\n\n${lines.join('\n')}` : intro;
}

/** wa.me link carrying the prefilled message. */
export function overnightReturnWhatsappUrl(
  phoneNumber: string,
  details: OvernightReturnDetails,
): string {
  const digits = (phoneNumber ?? '').replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(
    buildOvernightReturnMessage(details),
  )}`;
}
