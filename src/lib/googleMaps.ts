/**
 * FOOD EXPRESS V2 – Server-Side Google Maps Platform Proxy Client
 *
 * Uses official Google Maps Platform REST APIs exclusively from the backend:
 * - Places API (New): places.googleapis.com/v1/places:searchNearby, :searchText, /places/{id}, /media
 * - Geocoding API: maps.googleapis.com/maps/api/geocode/json
 * - Routes API: routes.googleapis.com/directions/v2:computeRoutes (TRAFFIC_AWARE)
 *
 * STRICT REAL-DATA POLICY:
 * Never fabricates places, addresses, coordinates, or routes when an API key is missing
 * or an upstream Google API call fails. Always throws a descriptive MapsApiError.
 */

export class MapsApiError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 502, code = 'MAPS_API_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function getGoogleMapsApiKey(): string {
  const key = (process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  if (!key) {
    throw new MapsApiError(
      'Google Maps API key is not configured on the server. Set GOOGLE_MAPS_API_KEY or VITE_GOOGLE_MAPS_API_KEY.',
      503,
      'MAPS_KEY_MISSING'
    );
  }
  return key;
}

export interface DiscoveredPlace {
  googlePlaceId: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  primaryType: string;
  types: string[];
  googleRating: number | null;
  googleReviewCount: number;
  phone: string | null;
  websiteUrl: string | null;
  googleMapsUrl: string | null;
  isOpenNow: boolean | null;
  openingHours: string[];
  photoName: string | null;
  photoProxyUrl: string | null;
  priceLevel: string | null;
  businessStatus: string | null;
  discoverySource: 'google_places';
  isPartner: false;
}

const PLACES_FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.location',
  'places.primaryType',
  'places.primaryTypeDisplayName',
  'places.types',
  'places.rating',
  'places.userRatingCount',
  'places.nationalPhoneNumber',
  'places.internationalPhoneNumber',
  'places.websiteUri',
  'places.googleMapsUri',
  'places.currentOpeningHours',
  'places.regularOpeningHours',
  'places.photos',
  'places.priceLevel',
  'places.businessStatus',
].join(',');

const PLACE_DETAIL_FIELD_MASK = [
  'id',
  'displayName',
  'formattedAddress',
  'location',
  'primaryType',
  'primaryTypeDisplayName',
  'types',
  'rating',
  'userRatingCount',
  'nationalPhoneNumber',
  'internationalPhoneNumber',
  'websiteUri',
  'googleMapsUri',
  'currentOpeningHours',
  'regularOpeningHours',
  'photos',
  'priceLevel',
  'businessStatus',
].join(',');

function normalizePlace(raw: any): DiscoveredPlace {
  const photoName: string | null = raw?.photos?.[0]?.name ?? null;
  const openNow =
    typeof raw?.currentOpeningHours?.openNow === 'boolean'
      ? raw.currentOpeningHours.openNow
      : typeof raw?.regularOpeningHours?.openNow === 'boolean'
      ? raw.regularOpeningHours.openNow
      : null;
  const weekdayDescriptions: string[] =
    raw?.regularOpeningHours?.weekdayDescriptions ??
    raw?.currentOpeningHours?.weekdayDescriptions ??
    [];

  return {
    googlePlaceId: String(raw?.id || ''),
    name: String(raw?.displayName?.text || 'Unnamed Place'),
    address: String(raw?.formattedAddress || ''),
    lat: Number(raw?.location?.latitude ?? 0),
    lng: Number(raw?.location?.longitude ?? 0),
    primaryType: String(raw?.primaryTypeDisplayName?.text || raw?.primaryType || 'Restaurant'),
    types: Array.isArray(raw?.types) ? raw.types : [],
    googleRating: typeof raw?.rating === 'number' ? raw.rating : null,
    googleReviewCount: typeof raw?.userRatingCount === 'number' ? raw.userRatingCount : 0,
    phone: raw?.internationalPhoneNumber || raw?.nationalPhoneNumber || null,
    websiteUrl: raw?.websiteUri || null,
    googleMapsUrl: raw?.googleMapsUri || null,
    isOpenNow: openNow,
    openingHours: weekdayDescriptions,
    photoName,
    photoProxyUrl: photoName ? `/api/maps/places/photo?name=${encodeURIComponent(photoName)}&maxWidthPx=800` : null,
    priceLevel: raw?.priceLevel || null,
    businessStatus: raw?.businessStatus || null,
    discoverySource: 'google_places',
    isPartner: false,
  };
}

export async function searchNearbyRestaurants(params: {
  lat: number;
  lng: number;
  radiusMeters?: number;
  includedTypes?: string[];
  maxResultCount?: number;
}): Promise<DiscoveredPlace[]> {
  const apiKey = getGoogleMapsApiKey();
  const radius = Math.min(50000, Math.max(500, params.radiusMeters ?? 4000));
  const maxResultCount = Math.min(20, Math.max(1, params.maxResultCount ?? 16));
  const includedTypes =
    params.includedTypes && params.includedTypes.length > 0
      ? params.includedTypes
      : ['restaurant', 'cafe', 'bakery', 'meal_takeaway'];

  const resp = await fetch('https://places.googleapis.com/v1/places:searchNearby', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': PLACES_FIELD_MASK,
    },
    body: JSON.stringify({
      includedTypes,
      maxResultCount,
      rankPreference: 'DISTANCE',
      locationRestriction: {
        circle: {
          center: { latitude: params.lat, longitude: params.lng },
          radius,
        },
      },
    }),
  });

  const data: any = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const errMsg = data?.error?.message || `Google Places Nearby Search failed (${resp.status})`;
    throw new MapsApiError(errMsg, resp.status >= 400 && resp.status < 500 ? resp.status : 502, 'PLACES_NEARBY_FAILED');
  }

  const list = Array.isArray(data?.places) ? data.places : [];
  return list.map(normalizePlace).filter((p: DiscoveredPlace) => p.googlePlaceId && p.lat !== 0 && p.lng !== 0);
}

export async function searchTextRestaurants(params: {
  textQuery: string;
  lat?: number;
  lng?: number;
  radiusMeters?: number;
  maxResultCount?: number;
}): Promise<DiscoveredPlace[]> {
  const apiKey = getGoogleMapsApiKey();
  const body: Record<string, any> = {
    textQuery: params.textQuery,
    pageSize: Math.min(20, Math.max(1, params.maxResultCount ?? 16)),
  };

  if (typeof params.lat === 'number' && typeof params.lng === 'number') {
    body.locationBias = {
      circle: {
        center: { latitude: params.lat, longitude: params.lng },
        radius: Math.min(50000, Math.max(500, params.radiusMeters ?? 6000)),
      },
    };
  }

  const resp = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': PLACES_FIELD_MASK,
    },
    body: JSON.stringify(body),
  });

  const data: any = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const errMsg = data?.error?.message || `Google Places Text Search failed (${resp.status})`;
    throw new MapsApiError(errMsg, resp.status >= 400 && resp.status < 500 ? resp.status : 502, 'PLACES_TEXT_FAILED');
  }

  const list = Array.isArray(data?.places) ? data.places : [];
  return list.map(normalizePlace).filter((p: DiscoveredPlace) => p.googlePlaceId && p.lat !== 0 && p.lng !== 0);
}

export async function getPlaceDetails(placeId: string): Promise<DiscoveredPlace> {
  const apiKey = getGoogleMapsApiKey();
  const cleanId = placeId.replace(/^places\//, '').trim();
  if (!cleanId) {
    throw new MapsApiError('A valid Google Place ID is required.', 400, 'INVALID_PLACE_ID');
  }

  const resp = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(cleanId)}`, {
    method: 'GET',
    headers: {
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': PLACE_DETAIL_FIELD_MASK,
    },
  });

  const data: any = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const errMsg = data?.error?.message || `Google Place Details failed (${resp.status})`;
    throw new MapsApiError(errMsg, resp.status >= 400 && resp.status < 500 ? resp.status : 502, 'PLACES_DETAIL_FAILED');
  }
  return normalizePlace(data);
}

export async function fetchPlacePhoto(photoName: string, maxWidthPx = 800): Promise<{ buffer: Buffer; contentType: string }> {
  const apiKey = getGoogleMapsApiKey();
  if (!photoName.startsWith('places/') || !photoName.includes('/photos/')) {
    throw new MapsApiError('Invalid Google Places photo resource name.', 400, 'INVALID_PHOTO_NAME');
  }
  const width = Math.min(1600, Math.max(100, Math.round(maxWidthPx)));
  const url = `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=${width}&key=${encodeURIComponent(apiKey)}`;
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new MapsApiError(`Unable to fetch Google Place photo (${resp.status}).`, 502, 'PLACES_PHOTO_FAILED');
  }
  const arrayBuf = await resp.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuf),
    contentType: resp.headers.get('content-type') || 'image/jpeg',
  };
}

// ============================================================================
// GEOCODING API (REVERSE & FORWARD)
// ============================================================================

export interface GeocodeResult {
  formattedAddress: string;
  lat: number;
  lng: number;
  placeId: string | null;
  area: string;
  city: string;
  district: string;
  division: string;
  country: string;
}

function parseGeocodeComponents(result: any): GeocodeResult {
  const components: any[] = Array.isArray(result?.address_components) ? result.address_components : [];
  const findComp = (...types: string[]) => {
    const match = components.find((c) => Array.isArray(c.types) && types.some((t) => c.types.includes(t)));
    return match?.long_name || '';
  };

  const area =
    findComp('sublocality_level_1', 'sublocality', 'neighborhood') ||
    findComp('locality') ||
    '';
  const city = findComp('locality') || findComp('administrative_area_level_2') || '';
  const district = findComp('administrative_area_level_2') || city;
  const division = findComp('administrative_area_level_1') || '';
  const country = findComp('country') || '';

  return {
    formattedAddress: String(result?.formatted_address || ''),
    lat: Number(result?.geometry?.location?.lat ?? 0),
    lng: Number(result?.geometry?.location?.lng ?? 0),
    placeId: result?.place_id || null,
    area: area || city || 'Detected Location',
    city: city || district || '',
    district,
    division,
    country,
  };
}

export async function reverseGeocode(lat: number, lng: number): Promise<GeocodeResult> {
  const apiKey = getGoogleMapsApiKey();
  const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${encodeURIComponent(`${lat},${lng}`)}&key=${encodeURIComponent(apiKey)}`;
  const resp = await fetch(url);
  const data: any = await resp.json().catch(() => ({}));

  if (!resp.ok || (data?.status !== 'OK' && data?.status !== 'ZERO_RESULTS')) {
    throw new MapsApiError(
      data?.error_message || `Google Geocoding API failed (${data?.status || resp.status})`,
      502,
      'GEOCODE_REVERSE_FAILED'
    );
  }
  if (!Array.isArray(data?.results) || data.results.length === 0) {
    throw new MapsApiError('No street address found for the selected GPS coordinates.', 404, 'GEOCODE_ZERO_RESULTS');
  }
  return parseGeocodeComponents(data.results[0]);
}

export async function forwardGeocode(addressQuery: string): Promise<GeocodeResult[]> {
  const apiKey = getGoogleMapsApiKey();
  const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(addressQuery)}&key=${encodeURIComponent(apiKey)}`;
  const resp = await fetch(url);
  const data: any = await resp.json().catch(() => ({}));

  if (!resp.ok || (data?.status !== 'OK' && data?.status !== 'ZERO_RESULTS')) {
    throw new MapsApiError(
      data?.error_message || `Google Geocoding lookup failed (${data?.status || resp.status})`,
      502,
      'GEOCODE_FORWARD_FAILED'
    );
  }
  const results = Array.isArray(data?.results) ? data.results : [];
  return results.slice(0, 5).map(parseGeocodeComponents);
}

// ============================================================================
// ROUTES API (ACTUAL ROAD DISTANCE & TRAFFIC-AWARE DRIVING ETA)
// ============================================================================

export interface ComputedRouteResult {
  distanceMeters: number;
  distanceKm: number;
  durationSeconds: number;
  durationMins: number;
  encodedPolyline: string;
  trafficAware: boolean;
  provider: 'google_routes_api';
}

function parseGoogleDurationSeconds(durationStr: unknown): number {
  if (typeof durationStr !== 'string') return 0;
  const match = durationStr.match(/^(\d+(?:\.\d+)?)s$/);
  return match ? Math.round(Number(match[1])) : 0;
}

export async function computeDrivingRoute(params: {
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  travelMode?: 'DRIVE' | 'TWO_WHEELER';
}): Promise<ComputedRouteResult> {
  const apiKey = getGoogleMapsApiKey();

  const resp = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline',
    },
    body: JSON.stringify({
      origin: {
        location: {
          latLng: { latitude: params.originLat, longitude: params.originLng },
        },
      },
      destination: {
        location: {
          latLng: { latitude: params.destLat, longitude: params.destLng },
        },
      },
      travelMode: params.travelMode ?? 'DRIVE',
      routingPreference: 'TRAFFIC_AWARE',
      units: 'METRIC',
    }),
  });

  const data: any = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const errMsg = data?.error?.message || `Google Routes API failed (${resp.status})`;
    throw new MapsApiError(errMsg, resp.status >= 400 && resp.status < 500 ? resp.status : 502, 'ROUTES_API_FAILED');
  }

  const route = data?.routes?.[0];
  if (!route || typeof route.distanceMeters !== 'number') {
    throw new MapsApiError(
      'No drivable road route could be calculated between the restaurant and delivery destination.',
      422,
      'NO_ROUTE_FOUND'
    );
  }

  const distanceMeters = Math.max(0, Math.round(route.distanceMeters));
  const durationSeconds = parseGoogleDurationSeconds(route.duration);

  return {
    distanceMeters,
    distanceKm: Math.round((distanceMeters / 1000) * 100) / 100,
    durationSeconds,
    durationMins: Math.max(1, Math.ceil(durationSeconds / 60)),
    encodedPolyline: String(route?.polyline?.encodedPolyline || ''),
    trafficAware: true,
    provider: 'google_routes_api',
  };
}
