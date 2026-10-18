export interface LocationCapability {
  id: string;
  name: string;
  available_for_cruises?: boolean | null;
  available_for_transfers?: boolean | null;
}

/**
 * Locations predating the capability columns come back without the fields.
 * Treat anything that is not an explicit `false` as enabled, so a stale cache
 * or an in-flight deploy never hides a jetty that used to work.
 */
export function allowsCruisePickup(location: LocationCapability): boolean {
  return location.available_for_cruises !== false;
}

export function allowsTransfers(location: LocationCapability): boolean {
  return location.available_for_transfers !== false;
}

/** Jetties a customer may pick as a yacht cruise departure point. */
export function cruisePickupLocations<T extends LocationCapability>(
  locations: T[],
): T[] {
  return locations.filter(allowsCruisePickup);
}

/** Jetties usable as either end of a boat transfer route. */
export function transferLocations<T extends LocationCapability>(
  locations: T[],
): T[] {
  return locations.filter(allowsTransfers);
}
