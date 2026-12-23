'use client';

import 'leaflet/dist/leaflet.css';
import { latLngBounds, type CircleMarker as LeafletCircleMarker } from 'leaflet';
import { ArrowRight, Star } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { CircleMarker, MapContainer, Popup, TileLayer, useMap } from 'react-leaflet';
import { formatDateTimeVi } from '../lib/groups-api';
import type { VisitedPlaceSummary } from '../lib/your-places-api';

const HCMC_CENTER: [number, number] = [10.7769, 106.7009];

function FitVisitedBounds({
  visits,
  focusedPlaceId,
}: {
  visits: VisitedPlaceSummary[];
  focusedPlaceId: string | null;
}) {
  const map = useMap();

  useEffect(() => {
    if (focusedPlaceId) {
      const target = visits.find((visit) => visit.placeId === focusedPlaceId);
      if (target) {
        map.flyTo([target.place.lat, target.place.lon], 15, { duration: 0.5 });
        return;
      }
    }
    if (visits.length === 0) {
      map.setView(HCMC_CENTER, 12);
      return;
    }
    if (visits.length === 1) {
      const only = visits[0]!;
      map.setView([only.place.lat, only.place.lon], 15);
      return;
    }
    const bounds = latLngBounds(
      visits.map((visit) => [visit.place.lat, visit.place.lon] as [number, number]),
    );
    map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15 });
  }, [map, visits, focusedPlaceId]);

  return null;
}

export function VisitsMap({
  visits,
  focusedPlaceId = null,
}: {
  visits: VisitedPlaceSummary[];
  focusedPlaceId?: string | null;
}) {
  const markerRefs = useRef<Record<string, LeafletCircleMarker | null>>({});

  useEffect(() => {
    if (!focusedPlaceId) return;
    const marker = markerRefs.current[focusedPlaceId];
    if (marker) {
      marker.openPopup();
    }
  }, [focusedPlaceId]);

  return (
    <div className="relative z-0 h-[380px] w-full overflow-hidden rounded-2xl border border-stone-200/90 bg-stone-100 sm:h-[430px]">
      <MapContainer
        center={HCMC_CENTER}
        zoom={12}
        scrollWheelZoom={false}
        className="h-full w-full"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <FitVisitedBounds visits={visits} focusedPlaceId={focusedPlaceId} />

        {visits.map((visit) => {
          const isFocused = visit.placeId === focusedPlaceId;
          return (
            <CircleMarker
              key={visit.placeId}
              ref={(instance) => {
                markerRefs.current[visit.placeId] = instance;
              }}
              center={[visit.place.lat, visit.place.lon]}
              radius={isFocused ? 12 : 10}
              pathOptions={{
                color: '#FFFFFF',
                weight: 3,
                fillColor: isFocused ? '#D97706' : '#0D6E5B',
                fillOpacity: 0.94,
              }}
            >
              <Popup>
                <div className="min-w-[200px] space-y-1.5 py-0.5">
                  <div className="text-[11px] font-semibold text-[#0D6E5B] uppercase">
                    {visit.place.categoryVi} · {visit.place.district}
                  </div>
                  <div className="text-sm font-bold text-stone-900">{visit.place.name}</div>
                  <div className="text-xs text-stone-600">
                    Đã check-in {visit.visitCount} lần · Gần nhất:{' '}
                    {formatDateTimeVi(visit.latestCheckedInAt)}
                  </div>
                  {visit.review && (
                    <div className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900">
                      <Star className="h-3 w-3 fill-[#D97706] text-[#D97706]" aria-hidden="true" />
                      <span>Bạn đánh giá {visit.review.stars}/5</span>
                    </div>
                  )}
                  <div className="pt-1">
                    <Link
                      href={`/places/${visit.placeId}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D6E5B] hover:underline"
                    >
                      <span>Xem chi tiết địa điểm</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </Popup>
            </CircleMarker>
          );
        })}
      </MapContainer>
    </div>
  );
}
