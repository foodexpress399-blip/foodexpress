import React, { useState } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
} from '@vis.gl/react-google-maps';
import { MapPin, Navigation } from 'lucide-react';

export interface MapMarkerPoint {
  id: string;
  lat: number;
  lng: number;
  label: string;
  sublabel?: string;
  kind: 'customer' | 'restaurant' | 'rider';
}

interface DeliveryMapProps {
  center: { lat: number; lng: number };
  zoom?: number;
  markers: MapMarkerPoint[];
  heightClass?: string;
  interactivePicker?: boolean;
  onPickLocation?: (coords: { lat: number; lng: number }) => void;
}

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

export const DeliveryMap: React.FC<DeliveryMapProps> = ({
  center,
  zoom = 13,
  markers,
  heightClass = 'h-72',
  interactivePicker = false,
  onPickLocation,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedMarker = markers.find((m) => m.id === selectedId) ?? null;

  if (!MAPS_API_KEY || MAPS_API_KEY === 'MY_GOOGLE_MAPS_API_KEY') {
    return (
      <div
        className={`w-full ${heightClass} rounded-xl border border-zinc-200 bg-zinc-50 flex flex-col items-center justify-center p-6 text-center`}
      >
        <MapPin className="w-7 h-7 text-rose-600 mb-2" />
        <p className="text-sm font-semibold text-zinc-900">Google Maps View</p>
        <p className="text-xs text-zinc-500 mt-1 max-w-xs">
          Map tiles require an active Google Maps Platform API key. Coordinates:{' '}
          <span className="font-mono tabular-nums">
            {center.lat.toFixed(4)}, {center.lng.toFixed(4)}
          </span>
        </p>
        <div className="mt-3 flex flex-wrap justify-center gap-3 text-xs text-zinc-600">
          {markers.map((m) => (
            <span key={m.id} className="inline-flex items-center gap-1">
              <Navigation className="w-3 h-3 text-rose-600" />
              {m.label}
            </span>
          ))}
        </div>
      </div>
    );
  }

  const getPinStyle = (kind: MapMarkerPoint['kind']) => {
    if (kind === 'restaurant') {
      return { background: '#E11D48', borderColor: '#9F1239', glyphColor: '#FFFFFF' };
    }
    if (kind === 'rider') {
      return { background: '#16A34A', borderColor: '#166534', glyphColor: '#FFFFFF' };
    }
    return { background: '#18181B', borderColor: '#09090B', glyphColor: '#FFFFFF' };
  };

  return (
    <div className={`w-full ${heightClass} rounded-xl overflow-hidden border border-zinc-200 bg-zinc-100`}>
      <APIProvider apiKey={MAPS_API_KEY} libraries={['marker']} language="en" region="BD">
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={center}
          center={center}
          defaultZoom={zoom}
          gestureHandling="greedy"
          disableDefaultUI={false}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          onClick={(evt) => {
            if (interactivePicker && onPickLocation && evt.detail.latLng) {
              onPickLocation({
                lat: evt.detail.latLng.lat,
                lng: evt.detail.latLng.lng,
              });
            }
          }}
          style={{ width: '100%', height: '100%' }}
        >
          {markers.map((marker) => {
            const style = getPinStyle(marker.kind);
            return (
              <AdvancedMarker
                key={marker.id}
                position={{ lat: marker.lat, lng: marker.lng }}
                title={marker.label}
                onClick={() => setSelectedId(marker.id)}
              >
                <Pin
                  background={style.background}
                  borderColor={style.borderColor}
                  glyphColor={style.glyphColor}
                />
              </AdvancedMarker>
            );
          })}

          {selectedMarker && (
            <InfoWindow
              position={{ lat: selectedMarker.lat, lng: selectedMarker.lng }}
              onCloseClick={() => setSelectedId(null)}
            >
              <div className="p-1 min-w-[140px]">
                <p className="text-xs font-semibold text-zinc-900">{selectedMarker.label}</p>
                {selectedMarker.sublabel && (
                  <p className="text-[11px] text-zinc-500 mt-0.5">{selectedMarker.sublabel}</p>
                )}
              </div>
            </InfoWindow>
          )}
        </GoogleMap>
      </APIProvider>
    </div>
  );
};
