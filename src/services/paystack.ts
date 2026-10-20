import {
  BEACH_HOUSE_NOTICE_MESSAGE,
  BOOKING_NOTICE_MESSAGE,
  hasMinimumBookingNotice,
} from '@/utils/bookingNotice';
import { createHash } from 'node:crypto';
import type { CreateBookingInput } from './apiBooking';
import { getSupabaseServerClient } from './supabaseServer';
import { isWithinOnlineBoatBookingHours } from '@/utils/boatBookingHours';
import { calculateVatBreakdown } from '@/utils/vat';
import {
  BEACH_HOUSE_WINDOWS,
  fixedBeachHousePrice,
} from '@/utils/beachHousePricing';

const PAYSTACK_BASE_URL = 'https://api.paystack.co';
const DEFAULT_CURRENCY = 'NGN';

type PaystackInitializeResponse = {
  status: boolean;
  message: string;
  data?: {
    authorization_url: string;
    access_code: string;
    reference: string;
  };
};

type PaystackVerifyResponse = {
  status: boolean;
  message: string;
  data?: {
    amount: number;
    requested_amount?: number;
    currency: string;
    reference: string;
    status: string;
    metadata?:
      | string
      | {
          booking_input?: CreateBookingInput;
          quoted_amount?: number;
          quoted_currency?: string;
        };
  };
};

export type PaymentConfirmation = {
  ok: boolean;
  message: string;
  paymentReceived?: boolean;
  needsAttention?: boolean;
  booking?: {
    reference_code: string;
    status: string;
    payment_status: string;
    total_amount: number;
    currency: string;
  };
};

type BoatQuoteRecord = {
  id: string;
  is_active: boolean;
  is_available_for_rental: boolean | null;
  max_booking_hours: number | null;
  max_guests: number | null;
  min_booking_hours: number | null;
  pickup_location: string | null;
  price_per_hour: number | null;
};

type BeachHouseQuoteRecord = {
  id: string;
  day_rate: number | null;
  extra_guest_fee_per_head: number | null;
  max_guests: number | null;
  overnight_rate: number | null;
};

type RouteQuoteRecord = {
  from_location_id: string;
  id: string;
  duration_hours: number | null;
  is_active: boolean;
  to_location_id: string;
  boat_prices: Array<{
    boat_id: string;
    is_active: boolean;
    price: number;
  }>;
};

type BookingQuote = {
  totalAmount: number;
  currency: string;
};

type PaymentAttempt = {
  quoted_amount: number;
  authorization_url: string | null;
  booking_id: string | null;
  payment_reference: string;
  provider_status: string | null;
  status:
    | 'initialized'
    | 'abandoned'
    | 'paid'
    | 'confirmed'
    | 'requires_attention';
};

function getPaystackSecretKey() {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key) throw new Error('Missing PAYSTACK_SECRET_KEY.');
  return key;
}

function getSiteUrl() {
  const siteUrl =
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '') ??
    'http://localhost:3000';

  if (
    siteUrl.startsWith('https://localhost') ||
    siteUrl.startsWith('https://127.0.0.1')
  ) {
    return siteUrl.replace(/^https:\/\//, 'http://');
  }

  return siteUrl;
}

function toSubunit(amount: number) {
  return Math.round(Number(amount) * 100);
}

function nightsBetween(startDate: string, endDate: string) {
  const duration =
    new Date(`${endDate}T00:00:00`).getTime() -
    new Date(`${startDate}T00:00:00`).getTime();

  return Math.max(0, Math.round(duration / (1000 * 60 * 60 * 24)));
}

function addHours(time: string, hours: number) {
  const [baseHours, baseMinutes] = time.split(':').map(Number);
  const totalMinutes = baseHours * 60 + baseMinutes + hours * 60;
  const nextHours = Math.floor(totalMinutes / 60) % 24;
  const nextMinutes = totalMinutes % 60;

  return `${String(nextHours).padStart(2, '0')}:${String(nextMinutes).padStart(2, '0')}`;
}

async function ensureWithinOnlineBoatBookingHours(
  input: CreateBookingInput,
  endTime: string,
) {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from('app_settings')
    .select('key, value')
    .in('key', [
      'boat_curfew_enabled',
      'boat_curfew_time',
      'boat_curfew_reopen_time',
    ]);

  if (error) return;

  const settings = Object.fromEntries(
    (data ?? []).map((row) => [row.key, row.value]),
  );
  const closesAt = settings.boat_curfew_time;
  const opensAt = settings.boat_curfew_reopen_time || '08:00';

  if (settings.boat_curfew_enabled !== 'true' || !closesAt) return;

  const withinHours = isWithinOnlineBoatBookingHours({
    startDate: input.start_date,
    endDate: input.end_date,
    startTime: input.start_time ?? null,
    endTime,
    opensAt,
    closesAt,
  });

  if (!withinHours) {
    throw new Error(
      'Online booking is closed for this time. Please contact us on WhatsApp for assistance.',
    );
  }
}

function paymentReference() {
  const suffix =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replaceAll('-', '').slice(0, 18)
      : Date.now().toString(36);

  return `GLD-PAY-${suffix}`;
}

function paymentVerificationUrl(reference: string) {
  return `${getSiteUrl()}/payment/verify?reference=${encodeURIComponent(reference)}`;
}

function paymentRequestKey(input: CreateBookingInput, quote: BookingQuote) {
  const normalized = {
    discount_code: input.discount_code?.trim().toUpperCase() || null,
    asset_id: input.boat_id ?? input.beach_house_id ?? null,
    beach_house_booking_mode: input.beach_house_booking_mode ?? null,
    booking_type: input.booking_type,
    currency: quote.currency,
    customer_email: input.customer_email.trim().toLowerCase(),
    customer_phone: input.customer_phone?.replace(/\s+/g, '') ?? '',
    end_date: input.end_date,
    end_time: input.end_time ?? null,
    guest_count: input.guest_count ?? 1,
    hours: input.hours ?? null,
    parent_beach_house_booking_reference:
      input.parent_beach_house_booking_reference?.trim().toUpperCase() ?? null,
    pickup_location_id: input.pickup_location_id ?? null,
    quoted_amount: quote.totalAmount,
    rental_route_id: input.rental_route_id ?? null,
    rental_type: input.rental_type ?? null,
    start_date: input.start_date,
    start_time: input.start_time ?? null,
  };

  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

function parsePaystackMetadata(
  metadata: NonNullable<PaystackVerifyResponse['data']>['metadata'],
) {
  if (!metadata) return {};
  if (typeof metadata === 'object') return metadata;

  try {
    return JSON.parse(metadata) as {
      booking_input?: CreateBookingInput;
      quoted_amount?: number;
      quoted_currency?: string;
    };
  } catch {
    return {};
  }
}

function publicBookingRpcPayload(input: CreateBookingInput) {
  return {
    p_booking_type: input.booking_type,
    p_asset_id: input.boat_id ?? input.beach_house_id,
    p_booking_mode: input.beach_house_booking_mode ?? null,
    p_customer_name: input.customer_name,
    p_customer_email: input.customer_email,
    p_customer_phone: input.customer_phone ?? '',
    p_guest_count: input.guest_count ?? 1,
    p_start_date: input.start_date,
    p_end_date: input.end_date,
    p_start_time: input.start_time ?? null,
    p_end_time: input.end_time ?? null,
    p_hours: input.hours ?? null,
    p_rental_type: input.rental_type ?? null,
    p_rental_route_id: input.rental_route_id ?? null,
    p_pickup_location_id: input.pickup_location_id ?? null,
    p_notes: input.notes ?? null,
    ...(input.parent_beach_house_booking_reference
      ? {
          p_parent_beach_house_booking_reference:
            input.parent_beach_house_booking_reference,
        }
      : {}),
  };
}

async function paystackFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${PAYSTACK_BASE_URL}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${getPaystackSecretKey()}`,
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  });

  const body = (await response.json().catch(() => null)) as T & {
    message?: string;
  };

  if (!response.ok) {
    throw new Error(body?.message ?? 'Paystack request failed.');
  }

  return body as T;
}

async function quoteBooking(input: CreateBookingInput): Promise<BookingQuote> {
  const supabase = getSupabaseServerClient();
  const guestCount = input.guest_count ?? 1;

  if (!input.customer_name?.trim() || !input.customer_email?.trim()) {
    throw new Error('Name and email are required.');
  }

  if (!input.customer_phone?.trim()) {
    throw new Error('Phone number is required.');
  }

  if (!input.start_date || !input.end_date) {
    throw new Error('Please choose valid booking dates.');
  }

  if (input.booking_type === 'boat_cruise') {
    const { data, error } = await supabase
      .from('boats')
      .select(
        'id, is_active, is_available_for_rental, max_booking_hours, max_guests, min_booking_hours, pickup_location, price_per_hour',
      )
      .eq('id', input.boat_id)
      .eq('is_active', true)
      .single();

    if (error || !data) throw new Error('That vessel is no longer available.');

    const boat = data as BoatQuoteRecord;
    const hours = Number(input.hours ?? 0);

    if (guestCount > (boat.max_guests ?? guestCount)) {
      throw new Error('The guest count exceeds this vessel capacity.');
    }

    if (
      !input.start_time ||
      !boat.price_per_hour ||
      hours < (boat.min_booking_hours ?? 1) ||
      (boat.max_booking_hours != null && hours > boat.max_booking_hours)
    ) {
      throw new Error('Please choose valid yacht cruise details.');
    }

    const { data: jetty, error: jettyError } = await supabase
      .from('locations')
      .select('id, name, available_for_cruises')
      .eq('id', input.pickup_location_id)
      .eq('is_active', true)
      .maybeSingle();

    if (jettyError || !jetty) {
      throw new Error('Please choose an available pickup jetty.');
    }

    // Some stops take transfers but are not cruise departure points. The RPC
    // re-checks this too; failing here keeps the customer out of Paystack.
    if (jetty.available_for_cruises === false) {
      throw new Error(
        `Yacht cruises do not depart from ${jetty.name}. Please choose a different pickup jetty.`,
      );
    }

    const endTime = addHours(input.start_time, hours);
    await ensureWithinOnlineBoatBookingHours(input, endTime);
    const { data: available, error: availabilityError } = await supabase.rpc(
      'check_public_availability',
      {
        p_resource_type: 'boat',
        p_resource_id: boat.id,
        p_start_date: input.start_date,
        p_end_date: input.start_date,
        p_start_time: input.start_time,
        p_end_time: endTime,
      },
    );

    if (availabilityError) throw new Error(availabilityError.message);
    if (!available) {
      throw new Error('That time is no longer available. Please select another option.');
    }

    return {
      currency: DEFAULT_CURRENCY,
      totalAmount: Number(boat.price_per_hour) * hours,
    };
  }

  if (input.booking_type === 'boat_rental') {
    const { data: boatData, error: boatError } = await supabase
      .from('boats')
      .select(
        'id, is_active, is_available_for_rental, max_booking_hours, max_guests, min_booking_hours, pickup_location, price_per_hour',
      )
      .eq('id', input.boat_id)
      .eq('is_active', true)
      .single();

    if (boatError || !boatData) {
      throw new Error('That vessel is no longer available.');
    }

    const boat = boatData as BoatQuoteRecord;

    if (boat.is_available_for_rental !== true) {
      throw new Error('That vessel is not available for transfers.');
    }

    const { data: routeData, error: routeError } = await supabase
      .from('transport_routes')
      .select(
        'id, from_location_id, to_location_id, duration_hours, is_active, boat_prices:boat_transfer_prices!route_id(boat_id, is_active, price)',
      )
      .eq('id', input.rental_route_id)
      .eq('is_active', true)
      .single();

    if (routeError || !routeData) {
      throw new Error('Please choose an available transfer route.');
    }

    // Both endpoints must still be cleared for transfers.
    const routeRecord = routeData as RouteQuoteRecord & {
      from_location_id: string;
      to_location_id: string;
    };
    const { data: endpoints, error: endpointsError } = await supabase
      .from('locations')
      .select('id, name, available_for_transfers')
      .in('id', [routeRecord.from_location_id, routeRecord.to_location_id]);

    if (endpointsError) {
      throw new Error('Please choose an available transfer route.');
    }

    const blockedEndpoint = (endpoints ?? []).find(
      (place) => place.available_for_transfers === false,
    );
    if (blockedEndpoint) {
      throw new Error(
        `Boat transfers are not available at ${blockedEndpoint.name} right now.`,
      );
    }

    if (!input.start_time || !input.rental_type) {
      throw new Error('Please choose valid transfer details.');
    }

    if (input.rental_type === 'round_trip') {
      // The route price already covers a same-day return; this legacy type
      // meant a pickup on a later day, which the team schedules by hand.
      throw new Error(
        'Transfers already include a same-day return. To be collected on a different day, please arrange it with our team.',
      );
    }

    if (guestCount > (boat.max_guests ?? guestCount)) {
      throw new Error('The guest count exceeds this vessel capacity.');
    }

    const route = routeData as RouteQuoteRecord;
    const transferPrice = route.boat_prices.find(
      (price) => price.boat_id === boat.id && price.is_active,
    );
    if (!transferPrice) {
      throw new Error('That vessel is not priced for the selected transfer route.');
    }

    const parentReference =
      input.parent_beach_house_booking_reference?.trim().toUpperCase();
    if (parentReference) {
      const { data: stayData, error: stayError } = await supabase
        .from('bookings')
        .select(
          'booking_type, status, beach_house:beach_houses!beach_house_id(arrival_jetty_location_id)',
        )
        .ilike('reference_code', parentReference)
        .maybeSingle();
      const stay = stayData as
        | {
            booking_type: string;
            status: string;
            beach_house:
              | { arrival_jetty_location_id: string | null }
              | Array<{ arrival_jetty_location_id: string | null }>
              | null;
          }
        | null;
      const house = Array.isArray(stay?.beach_house)
        ? stay.beach_house[0]
        : stay?.beach_house;
      if (
        stayError ||
        !stay ||
        stay.booking_type !== 'beach_house' ||
        ['cancelled', 'expired'].includes(stay.status) ||
        !house?.arrival_jetty_location_id
      ) {
        throw new Error('Please provide a valid active waterfront stay booking number.');
      }
      if (
        route.from_location_id !== house.arrival_jetty_location_id &&
        route.to_location_id !== house.arrival_jetty_location_id
      ) {
        throw new Error(
          'Please choose a transfer route connected to the waterfront stay.',
        );
      }
    }

    const hours = Number(route.duration_hours ?? 1);
    const endTime = input.end_time ?? addHours(input.start_time, hours);
    await ensureWithinOnlineBoatBookingHours(input, endTime);
    const { data: available, error: availabilityError } = await supabase.rpc(
      'check_public_availability',
      {
        p_resource_type: 'boat',
        p_resource_id: boat.id,
        p_start_date: input.start_date,
        p_end_date: input.end_date,
        p_start_time: input.start_time,
        p_end_time: endTime,
      },
    );

    if (availabilityError) throw new Error(availabilityError.message);
    if (!available) {
      throw new Error('That time is no longer available. Please select another option.');
    }

    return {
      currency: DEFAULT_CURRENCY,
      totalAmount: Number(transferPrice.price),
    };
  }

  const { data, error } = await supabase
    .from('beach_houses')
    .select(
      'id, day_rate, extra_guest_fee_per_head, max_guests, overnight_rate',
    )
    .eq('id', input.beach_house_id)
    .eq('is_active', true)
    .single();

  if (error || !data) {
    throw new Error('That residence is no longer available.');
  }

  const house = data as BeachHouseQuoteRecord;
  const extraGuestCount = Math.max(0, guestCount - (house.max_guests ?? guestCount));
  const extraGuestCharge =
    extraGuestCount * Number(house.extra_guest_fee_per_head ?? 0);

  if (input.beach_house_booking_mode === 'day_use') {
    if (!house.day_rate) {
      throw new Error('Day pricing is not configured for this residence.');
    }

    const { data: available, error: availabilityError } = await supabase.rpc(
      'check_public_availability',
      {
        p_resource_type: 'beach_house',
        p_resource_id: house.id,
        p_start_date: input.start_date,
        p_end_date: input.start_date,
        p_start_time: BEACH_HOUSE_WINDOWS.day_use.start,
        p_end_time: BEACH_HOUSE_WINDOWS.day_use.end,
      },
    );

    if (availabilityError) throw new Error(availabilityError.message);
    if (!available) {
      throw new Error('That time is no longer available. Please select another option.');
    }

    return {
      currency: DEFAULT_CURRENCY,
      totalAmount: Number(house.day_rate) + extraGuestCharge,
    };
  }

  const nights = nightsBetween(input.start_date, input.end_date);
  const stayPrice = fixedBeachHousePrice(
    'overnight',
    {
      dayRate: house.day_rate,
      overnightRate: house.overnight_rate,
    },
    nights,
  );

  if (stayPrice == null) {
    throw new Error('An overnight stay needs valid dates and pricing.');
  }

  const { data: available, error: availabilityError } = await supabase.rpc(
    'check_public_availability',
    {
      p_resource_type: 'beach_house',
      p_resource_id: house.id,
      p_start_date: input.start_date,
      p_end_date: input.end_date,
      p_start_time: BEACH_HOUSE_WINDOWS.overnight.start,
      p_end_time: BEACH_HOUSE_WINDOWS.overnight.end,
    },
  );

  if (availabilityError) throw new Error(availabilityError.message);
  if (!available) {
    throw new Error('That time is no longer available. Please select another option.');
  }

  return {
    currency: DEFAULT_CURRENCY,
    totalAmount: stayPrice + extraGuestCharge,
  };
}

export async function quoteBookingDiscount(input: CreateBookingInput) {
  const base = await quoteBooking(input);
  const { data, error } = await getSupabaseServerClient().rpc('quote_discount', {
    p_code: input.discount_code, p_subtotal: base.totalAmount,
    p_booking_type: input.booking_type, p_email: input.customer_email,
  });
  if (error) throw new Error(error.message);
  return data as { code: string; discountAmount: number; subtotal: number; vatAmount: number; totalAmount: number };
}

export async function initializeBookingPayment(input: CreateBookingInput) {
  input = { ...input, discount_code: input.discount_code?.trim().toUpperCase() || undefined };
  const startTime = input.booking_type === 'beach_house'
    ? BEACH_HOUSE_WINDOWS[input.beach_house_booking_mode === 'day_use' ? 'day_use' : 'overnight'].start
    : input.start_time;
  const isBeachHouse = input.booking_type === 'beach_house';
  if (!hasMinimumBookingNotice(input.start_date, startTime, isBeachHouse ? 24 : 2)) {
    throw new Error(
      isBeachHouse ? BEACH_HOUSE_NOTICE_MESSAGE : BOOKING_NOTICE_MESSAGE,
    );
  }
  const baseQuote = await quoteBooking(input);
  const quote = {
    ...baseQuote,
    totalAmount: calculateVatBreakdown(baseQuote.totalAmount).totalAmount,
  };
  let amount = toSubunit(quote.totalAmount);

  if (amount <= 0) {
    throw new Error('This booking does not have a valid payable amount.');
  }

  const supabase = getSupabaseServerClient();
  const requestKey = paymentRequestKey(input, quote);
  const { data: previousAttempt, error: previousAttemptError } = await supabase
    .from('payment_attempts')
    .select(
      'quoted_amount, authorization_url, booking_id, payment_reference, provider_status, status',
    )
    .eq('request_key', requestKey)
    .neq('status', 'abandoned')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (previousAttemptError) throw new Error(previousAttemptError.message);

  if (previousAttempt && (!input.discount_code || previousAttempt.authorization_url || previousAttempt.status !== 'initialized')) {
    const attempt = previousAttempt as PaymentAttempt;
    if (input.discount_code && Number(attempt.quoted_amount) !== input.total_amount) {
      throw new Error('An existing checkout has a different discount total. Please contact our team before paying.');
    }
    return {
      access_code: '',
      authorization_url:
        attempt.status === 'initialized' && attempt.authorization_url
          ? attempt.authorization_url
          : paymentVerificationUrl(attempt.payment_reference),
      reference: attempt.payment_reference,
    };
  }

  let reference = paymentReference();
  if (input.discount_code) {
    const { data: reservation, error } = await supabase.rpc('reserve_discount_checkout', {
      p_reference: reference, p_request_key: requestKey, p_input: input,
      p_subtotal: baseQuote.totalAmount,
    });
    if (error) throw new Error(error.message);
    if (Number(reservation.quoted_amount) !== input.total_amount) {
      throw new Error('The discount total changed. Please apply the code again before paying.');
    }
    reference = reservation.payment_reference;
    quote.totalAmount = Number(reservation.quoted_amount);
    amount = toSubunit(quote.totalAmount);
    if (reservation.authorization_url || reservation.status !== 'initialized') {
      return { access_code: '', reference, authorization_url: reservation.authorization_url || paymentVerificationUrl(reference) };
    }
  }
  const result = await paystackFetch<PaystackInitializeResponse>(
    '/transaction/initialize',
    {
      body: JSON.stringify({
        amount,
        callback_url: `${getSiteUrl()}/payment/verify`,
        currency: quote.currency,
        email: input.customer_email,
        metadata: JSON.stringify({
          booking_input: {
            ...input,
            total_amount: quote.totalAmount,
          },
          quoted_amount: quote.totalAmount,
          quoted_currency: quote.currency,
        }),
        reference,
      }),
      method: 'POST',
    },
  );

  if (!result.status || !result.data?.authorization_url) {
    throw new Error(result.message || 'Could not initialize payment.');
  }

  const attemptValues = {
    authorization_url: result.data.authorization_url,
    booking_payload: input,
    currency: quote.currency,
    payment_reference: reference,
    provider_status: 'initialized',
    quoted_amount: quote.totalAmount,
    request_key: requestKey,
    status: 'initialized',
  };
  const { error: attemptError } = input.discount_code
    ? await supabase.from('payment_attempts').update({ authorization_url: result.data.authorization_url, provider_status: 'initialized' }).eq('payment_reference', reference).eq('status', 'initialized')
    : await supabase.from('payment_attempts').insert(attemptValues);

  if (attemptError) {
    const { data: concurrentAttempt } = await supabase
      .from('payment_attempts')
      .select(
        'quoted_amount, authorization_url, booking_id, payment_reference, provider_status, status',
      )
      .eq('request_key', requestKey)
      .eq('status', 'initialized')
      .maybeSingle();

    if (concurrentAttempt) {
      const attempt = concurrentAttempt as PaymentAttempt;
      return {
        access_code: '',
        authorization_url:
          attempt.authorization_url ??
          paymentVerificationUrl(attempt.payment_reference),
        reference: attempt.payment_reference,
      };
    }

    throw new Error(attemptError.message);
  }

  return result.data;
}

export async function verifyAndConfirmPayment(
  reference: string,
): Promise<PaymentConfirmation> {
  const normalizedReference = reference.trim();
  if (!normalizedReference) {
    return { ok: false, message: 'Payment reference is missing.' };
  }

  const result = await paystackFetch<PaystackVerifyResponse>(
    `/transaction/verify/${encodeURIComponent(normalizedReference)}`,
    { method: 'GET' },
  );

  if (!result.status || !result.data) {
    return {
      ok: false,
      message: result.message || 'Payment verification failed.',
    };
  }

  const metadata = parsePaystackMetadata(result.data.metadata);
  const input = metadata.booking_input;
  const quotedAmount = Number(metadata.quoted_amount ?? 0);
  const quotedCurrency = metadata.quoted_currency ?? DEFAULT_CURRENCY;
  const paid = result.data.status === 'success';
  // When the customer bears Paystack's fee, `amount` includes that fee while
  // `requested_amount` remains the booking price supplied at initialization.
  const requestedAmount = result.data.requested_amount ?? result.data.amount;
  const amountMatches = requestedAmount === toSubunit(quotedAmount);
  const currencyMatches = result.data.currency === quotedCurrency;

  if (!paid || !input || !amountMatches || !currencyMatches) {
    const supabase = getSupabaseServerClient();
    const paymentWasCaptured = paid;
    const validationError =
      'Paystack reported success, but the stored checkout details did not pass validation.';

    if (paymentWasCaptured) {
      await supabase.from('payment_attempts').upsert(
        {
          booking_payload: input ?? {},
          currency: result.data.currency,
          error_message: validationError,
          payment_reference: normalizedReference,
          provider_status: result.data.status,
          quoted_amount:
            quotedAmount > 0 ? quotedAmount : result.data.amount / 100,
          request_key: input
            ? paymentRequestKey(input, {
                currency: quotedCurrency,
                totalAmount: quotedAmount,
              })
            : createHash('sha256')
                .update(normalizedReference)
                .digest('hex'),
          status: 'requires_attention',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'payment_reference' },
      );
    } else {
      const { data: stored, error: storedError } = await supabase.from('payment_attempts')
        .select('discount_code_id').eq('payment_reference', normalizedReference).maybeSingle();
      await supabase
        .from('payment_attempts')
        .update({
          error_message: null,
          provider_status: result.data.status,
          status:
            result.data.status === 'abandoned' && !storedError && stored && !stored.discount_code_id ? 'abandoned' : 'initialized',
          updated_at: new Date().toISOString(),
        })
        .eq('payment_reference', normalizedReference)
        .in('status', ['initialized', 'abandoned']);
    }

    return {
      ok: false,
      message: paymentWasCaptured
        ? 'Payment was received, but the booking needs manual confirmation. Please do not pay again; our team will contact you.'
        : 'Paystack has not confirmed this payment yet. Please do not pay again; refresh this page shortly or contact our team.',
      needsAttention: paymentWasCaptured,
      paymentReceived: paymentWasCaptured,
    };
  }

  const supabase = getSupabaseServerClient();
  const { data: storedAttempt } = await supabase.from('payment_attempts')
    .select('request_key').eq('payment_reference', normalizedReference).maybeSingle();
  const requestKey = storedAttempt?.request_key ?? paymentRequestKey(input, {
    currency: quotedCurrency, totalAmount: quotedAmount,
  });
  const { error: paidAttemptError } = await supabase
    .from('payment_attempts')
    .upsert(
      {
        booking_payload: input,
        currency: quotedCurrency,
        error_message: null,
        payment_reference: normalizedReference,
        provider_status: result.data.status,
        quoted_amount: quotedAmount,
        request_key: requestKey,
        status: 'paid',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'payment_reference' },
    );

  if (paidAttemptError) {
    return {
      ok: false,
      message:
        'Payment was received, but confirmation is temporarily delayed. Please do not pay again; our team will contact you.',
      needsAttention: true,
      paymentReceived: true,
    };
  }

  const { data: existing, error: existingError } = await supabase
    .from('bookings')
    .select('id, reference_code, status, payment_status, total_amount, currency')
    .eq('payment_reference', normalizedReference)
    .maybeSingle();

  if (existingError) {
    return {
      ok: false,
      message:
        'Payment was received, but confirmation is temporarily delayed. Please do not pay again; our team will contact you.',
      needsAttention: true,
      paymentReceived: true,
    };
  }

  if (existing) {
    await supabase
      .from('payment_attempts')
      .update({
        booking_id: existing.id,
        error_message: null,
        status: 'confirmed',
        updated_at: new Date().toISOString(),
      })
      .eq('payment_reference', normalizedReference);

    return {
      ok: true,
      message: 'Payment verified and booking confirmed.',
      paymentReceived: true,
      booking: {
        reference_code: existing.reference_code,
        status: existing.status,
        payment_status: existing.payment_status,
        total_amount: Number(existing.total_amount),
        currency: existing.currency,
      },
    };
  }

  const confirmation =
    input.booking_type === 'boat_rental'
      ? await supabase.rpc('confirm_public_boat_transfer_payment', {
          p_asset_id: input.boat_id,
          p_currency: quotedCurrency,
          p_customer_email: input.customer_email,
          p_customer_name: input.customer_name,
          p_customer_phone: input.customer_phone ?? '',
          p_expected_total: quotedAmount,
          p_guest_count: input.guest_count ?? 1,
          p_notes: input.notes ?? null,
          p_parent_beach_house_booking_reference:
            input.parent_beach_house_booking_reference ?? null,
          p_payment_reference: normalizedReference,
          p_rental_route_id: input.rental_route_id ?? null,
          p_rental_type: input.rental_type ?? 'outbound',
          p_start_date: input.start_date,
          p_start_time: input.start_time ?? null,
        })
      : input.booking_type === 'beach_house'
        ? await supabase.rpc('confirm_public_beach_house_payment', {
            p_asset_id: input.beach_house_id,
            p_booking_mode: input.beach_house_booking_mode ?? 'overnight',
            p_currency: quotedCurrency,
            p_customer_email: input.customer_email,
            p_customer_name: input.customer_name,
            p_customer_phone: input.customer_phone ?? '',
            p_end_date: input.end_date,
            p_expected_total: quotedAmount,
            p_guest_count: input.guest_count ?? 1,
            p_notes: input.notes ?? null,
            p_payment_reference: normalizedReference,
            p_start_date: input.start_date,
          })
        : await supabase.rpc('confirm_public_booking_payment', {
          ...publicBookingRpcPayload(input),
          p_currency: quotedCurrency,
          p_expected_total: quotedAmount,
          p_payment_reference: normalizedReference,
          });
  const { data: created, error: createError } = confirmation;

  if (createError || !created) {
    await supabase
      .from('payment_attempts')
      .update({
        error_message: createError?.message ?? 'Booking could not be created.',
        status: 'requires_attention',
        updated_at: new Date().toISOString(),
      })
      .eq('payment_reference', normalizedReference);

    return {
      ok: false,
      message:
        'Payment was received, but the booking needs manual confirmation. Please do not pay again; our team will contact you.',
      needsAttention: true,
      paymentReceived: true,
    };
  }

  const updated = created as {
    id: string;
    reference_code: string;
    status: string;
    payment_status: string;
    total_amount: number;
    currency: string;
  };
  await supabase
    .from('payment_attempts')
    .update({
      booking_id: updated.id,
      error_message: null,
      status: 'confirmed',
      updated_at: new Date().toISOString(),
    })
    .eq('payment_reference', normalizedReference);

  return {
    ok: true,
    message: 'Payment verified and booking confirmed.',
    paymentReceived: true,
    booking: {
      reference_code: updated.reference_code,
      status: updated.status,
      payment_status: updated.payment_status,
      total_amount: Number(updated.total_amount),
      currency: updated.currency,
    },
  };
}
