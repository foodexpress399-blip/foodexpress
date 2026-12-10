import React, { useState } from 'react';
import {
  AlertTriangle,
  Loader2,
  LocateFixed,
  MapPin,
  Navigation,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { DeliveryZone, GeocodeResult, UserAddress } from '../../types';
import { DeliveryMap } from '../shared/DeliveryMap';

interface LocationPermissionModalProps {
  open: boolean;
  zones: DeliveryZone[];
  savedAddresses: UserAddress[];
  currentAddress: string;
  currentCoords: { lat: number; lng: number } | null;
  platformName: string;
  onConfirmLocation: (
    zone: DeliveryZone | null,
    address: string,
    coords: { lat: number; lng: number }
  ) => void;
  onDismiss: () => void;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return Number((R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(2));
}

export const LocationPermissionModal: React.FC<LocationPermissionModalProps> = ({
  open,
  zones,
  savedAddresses,
  currentAddress,
  currentCoords,
  platformName,
  onConfirmLocation,
  onDismiss,
}) => {
  const [step, setStep] = useState<'prompt' | 'manual'>(currentCoords ? 'manual' : 'prompt');
  const [detecting, setDetecting] = useState(false);
  const [searchingAddress, setSearchingAddress] = useState(false);
  const [reverseLoading, setReverseLoading] = useState(false);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [addressQuery, setAddressQuery] = useState(currentAddress);
  const [geocodeResults, setGeocodeResults] = useState<GeocodeResult[]>([]);
  const [pickedCoords, setPickedCoords] = useState<{ lat: number; lng: number } | null>(currentCoords);
  const [resolvedAddress, setResolvedAddress] = useState<string>(currentAddress);

  if (!open) return null;

  const findNearestZone = (lat: number, lng: number): DeliveryZone | null => {
    if (zones.length === 0) return null;
    let nearest = zones[0];
    let minD = haversineKm(lat, lng, nearest.centerLat, nearest.centerLng);
    for (const z of zones) {
      const d = haversineKm(lat, lng, z.centerLat, z.centerLng);
      if (d < minD) {
        minD = d;
        nearest = z;
      }
    }
    return minD <= nearest.radiusKm + 6 ? nearest : null;
  };

  const reverseLookup = async (
    lat: number,
    lng: number,
    source: 'browser_gps' | 'map_pin',
    accuracy?: number
  ) => {
    setReverseLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams({
        lat: String(lat),
        lng: String(lng),
        source,
      });
      if (accuracy && Number.isFinite(accuracy)) {
        params.set('accuracy', String(Math.round(accuracy)));
      }
      const res = await apiFetch<{ result: GeocodeResult }>(
        `/api/maps/geocode/reverse?${params.toString()}`
      );
      const formatted = res.result.formattedAddress;
      setPickedCoords({ lat, lng });
      setResolvedAddress(formatted);
      setAddressQuery(formatted);
      setStatusMsg(`Verified address: ${formatted}`);
      return formatted;
    } catch (err: any) {
      // Do not fabricate a fake address — clearly display coordinates and the real API error
      setPickedCoords({ lat, lng });
      const coordLabel = `GPS (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
      setResolvedAddress(coordLabel);
      setErrorMsg(
        err?.message ||
          'Google Geocoding API could not resolve a street address for these coordinates. You may still use the exact GPS coordinates or retry.'
      );
      return coordLabel;
    } finally {
      setReverseLoading(false);
    }
  };

  const handleRequestGeolocation = () => {
    setErrorMsg(null);
    setStatusMsg(null);

    if (!('geolocation' in navigator)) {
      setErrorMsg(
        'Device geolocation is not supported by this browser. Search your real street address below or pin your location on Google Maps.'
      );
      setStep('manual');
      return;
    }

    setDetecting(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setDetecting(false);
        setStep('manual');
        const formatted = await reverseLookup(lat, lng, 'browser_gps', pos.coords.accuracy);
        const nearest = findNearestZone(lat, lng);
        onConfirmLocation(nearest, formatted, { lat, lng });
      },
      (err) => {
        setDetecting(false);
        if (err.code === err.PERMISSION_DENIED) {
          setErrorMsg(
            'Location permission was denied. Search your real address below using Google Maps Geocoding or drop a pin on the map.'
          );
        } else if (err.code === err.TIMEOUT) {
          setErrorMsg(
            'GPS location request timed out. Please search your address manually or drop a pin on the map.'
          );
        } else {
          setErrorMsg(
            'Unable to read device GPS right now. Please search your real address manually below.'
          );
        }
        setStep('manual');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
    );
  };

  const handleSearchAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = addressQuery.trim();
    if (q.length < 3) {
      setErrorMsg('Enter at least 3 characters to search a real address.');
      return;
    }
    setSearchingAddress(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{ results: GeocodeResult[] }>(
        `/api/maps/geocode/address?q=${encodeURIComponent(q)}`
      );
      setGeocodeResults(res.results || []);
      if (!res.results || res.results.length === 0) {
        setErrorMsg('No matching real-world address found. Try adding your road, neighborhood, or city.');
      }
    } catch (err: any) {
      setGeocodeResults([]);
      setErrorMsg(err?.message || 'Google Geocoding API search failed.');
    } finally {
      setSearchingAddress(false);
    }
  };

  const handleSelectGeocodeResult = (item: GeocodeResult) => {
    setPickedCoords({ lat: item.lat, lng: item.lng });
    setResolvedAddress(item.formattedAddress);
    setAddressQuery(item.formattedAddress);
    setGeocodeResults([]);
    setStatusMsg(`Selected verified location: ${item.formattedAddress}`);
  };

  const handleConfirm = () => {
    if (!pickedCoords) {
      setErrorMsg('Please detect your GPS, select a geocoded address, or click a point on the map first.');
      return;
    }
    const finalAddress =
      resolvedAddress.trim() ||
      addressQuery.trim() ||
      `GPS (${pickedCoords.lat.toFixed(5)}, ${pickedCoords.lng.toFixed(5)})`;
    const nearest = findNearestZone(pickedCoords.lat, pickedCoords.lng);
    onConfirmLocation(nearest, finalAddress, pickedCoords);
  };

  // Map viewport center uses user's picked pin if set, otherwise centers neutrally on first configured service hub for map browsing only (does NOT set pickedCoords)
  const mapViewportCenter = pickedCoords ?? {
    lat: zones[0]?.centerLat ?? 23.7925,
    lng: zones[0]?.centerLng ?? 90.4078,
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-2xl bg-white border border-zinc-200 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-zinc-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#E21B70]/10 text-[#E21B70] flex items-center justify-center">
              <MapPin className="w-5 h-5" />
            </span>
            <div>
              <h2 className="font-display font-bold text-base text-zinc-900">
                Set Your Real Delivery Location
              </h2>
              <p className="text-xs text-zinc-500">
                {platformName} · Live GPS, Google Geocoding & Road-Distance Delivery
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            className="p-2 rounded-lg text-zinc-500 hover:bg-zinc-100"
            aria-label="Close location modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4">
          {step === 'prompt' ? (
            <>
              <p className="text-sm text-zinc-600 leading-relaxed">
                Share your real GPS location so <strong className="text-zinc-900">{platformName}</strong>{' '}
                can discover real nearby restaurants via Google Maps, calculate actual driving-road
                delivery distance, and verify delivery coverage.
              </p>

              <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-3.5 flex items-start gap-2.5 text-xs text-zinc-600">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  No fake or default addresses are ever assumed. Your coordinates are only read when
                  you tap below, or you can search any real address manually.
                </span>
              </div>

              {errorMsg && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleRequestGeolocation}
                  disabled={detecting}
                  className="w-full py-3 px-4 rounded-xl bg-[#E21B70] hover:bg-[#c81662] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                >
                  {detecting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Reading device GPS & resolving address...
                    </>
                  ) : (
                    <>
                      <LocateFixed className="w-4 h-4" />
                      Use My Current GPS Location
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setStep('manual')}
                  className="w-full py-2.5 px-4 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-800 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                >
                  <Navigation className="w-4 h-4" />
                  Search Real Address or Pin on Google Map
                </button>
              </div>
            </>
          ) : (
            <>
              {errorMsg && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}
              {statusMsg && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
                  {statusMsg}
                </div>
              )}

              {/* Real Address Search via Google Geocoding API */}
              <form onSubmit={handleSearchAddress} className="space-y-2">
                <label className="block text-xs font-semibold text-zinc-600">
                  Search Street Address, Landmark, or Neighborhood (Google Geocoding)
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={addressQuery}
                      onChange={(e) => setAddressQuery(e.target.value)}
                      placeholder="e.g. Road 11 Banani Dhaka, Dhanmondi 27, Gulshan Circle 2..."
                      className="w-full h-10 pl-9 pr-3 rounded-xl border border-zinc-200 text-sm focus:outline-none focus:border-[#E21B70]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={searchingAddress}
                    className="px-4 h-10 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 shrink-0"
                  >
                    {searchingAddress && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Find
                  </button>
                </div>

                {geocodeResults.length > 0 && (
                  <div className="rounded-xl border border-zinc-200 divide-y divide-zinc-100 bg-zinc-50 max-h-40 overflow-y-auto">
                    {geocodeResults.map((res, idx) => (
                      <button
                        key={res.placeId || idx}
                        type="button"
                        onClick={() => handleSelectGeocodeResult(res)}
                        className="w-full text-left px-3 py-2.5 hover:bg-white transition-colors text-xs"
                      >
                        <p className="font-semibold text-zinc-900">{res.formattedAddress}</p>
                        <p className="text-[11px] font-mono text-zinc-500">
                          {res.lat.toFixed(5)}, {res.lng.toFixed(5)}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </form>

              {savedAddresses.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-zinc-600 mb-1.5">
                    Saved Delivery Addresses
                  </label>
                  <div className="grid grid-cols-1 gap-1.5">
                    {savedAddresses.map((addr) => (
                      <button
                        key={addr.id}
                        type="button"
                        onClick={() => {
                          const zone = findNearestZone(addr.lat, addr.lng);
                          onConfirmLocation(zone, `${addr.streetAddress}, ${addr.area}`, {
                            lat: addr.lat,
                            lng: addr.lng,
                          });
                        }}
                        className="text-left px-3 py-2 rounded-xl border border-zinc-200 hover:border-[#E21B70] text-xs transition-colors"
                      >
                        <span className="font-semibold text-zinc-900">{addr.label}</span>
                        <span className="text-zinc-500"> · {addr.streetAddress}, {addr.area}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-zinc-600">
                    Click anywhere on Google Maps to pin your exact drop-off point
                  </span>
                  <button
                    type="button"
                    onClick={handleRequestGeolocation}
                    disabled={detecting || reverseLoading}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#E21B70] hover:underline"
                  >
                    {detecting || reverseLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <LocateFixed className="w-3.5 h-3.5" />
                    )}
                    Detect GPS
                  </button>
                </div>
                <div className="h-56 rounded-xl overflow-hidden border border-zinc-200">
                  <DeliveryMap
                    center={mapViewportCenter}
                    zoom={13}
                    heightClass="h-56"
                    markers={
                      pickedCoords
                        ? [
                            {
                              id: 'picked',
                              lat: pickedCoords.lat,
                              lng: pickedCoords.lng,
                              label: 'Your Verified Pin',
                              sublabel:
                                resolvedAddress ||
                                `${pickedCoords.lat.toFixed(5)}, ${pickedCoords.lng.toFixed(5)}`,
                              kind: 'customer',
                            },
                          ]
                        : []
                    }
                    interactivePicker
                    onPickLocation={(coords) => {
                      const next = {
                        lat: Number(coords.lat.toFixed(6)),
                        lng: Number(coords.lng.toFixed(6)),
                      };
                      reverseLookup(next.lat, next.lng, 'map_pin');
                    }}
                  />
                </div>
                {pickedCoords && (
                  <p className="mt-1.5 text-[11px] font-mono text-zinc-500">
                    Pinned GPS: {pickedCoords.lat.toFixed(6)}, {pickedCoords.lng.toFixed(6)}
                    {resolvedAddress ? ` · ${resolvedAddress}` : ''}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onDismiss}
                  className="px-4 py-2.5 rounded-xl border border-zinc-200 text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  disabled={!pickedCoords || reverseLoading}
                  className="px-5 py-2.5 rounded-xl bg-[#E21B70] hover:bg-[#c81662] disabled:opacity-50 text-white text-sm font-semibold"
                >
                  Confirm Real Location
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
