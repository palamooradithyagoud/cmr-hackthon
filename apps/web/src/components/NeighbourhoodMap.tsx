import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export interface MapMarkerPoint {
  id: string;
  lat: number;
  lng: number;
  title: string;
  subtitle: string;
  kind: 'stakeholder' | 'issue' | 'demand';
}

interface NeighbourhoodMapProps {
  markers: MapMarkerPoint[];
  heightClass?: string;
}

const MARKER_COLORS: Record<MapMarkerPoint['kind'], { color: string; fillColor: string }> = {
  stakeholder: { color: '#10b981', fillColor: '#34d399' },
  issue: { color: '#f59e0b', fillColor: '#fbbf24' },
  demand: { color: '#06b6d4', fillColor: '#22d3ee' },
};

export function NeighbourhoodMap({ markers, heightClass = 'h-64' }: NeighbourhoodMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [17.4485, 78.3908],
      zoom: 12,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    if (markers.length === 0) return;

    const bounds: L.LatLngExpression[] = [];
    for (const m of markers) {
      const style = MARKER_COLORS[m.kind];
      const circle = L.circleMarker([m.lat, m.lng], {
        radius: 8,
        color: style.color,
        fillColor: style.fillColor,
        fillOpacity: 0.85,
        weight: 2,
      });

      const wrapper = document.createElement('div');
      const strong = document.createElement('strong');
      strong.textContent = m.title;
      const br = document.createElement('br');
      const span = document.createElement('span');
      span.textContent = m.subtitle;
      wrapper.append(strong, br, span);

      circle.bindPopup(wrapper);
      circle.addTo(group);
      bounds.push([m.lat, m.lng]);
    }

    if (bounds.length === 1) {
      map.setView(bounds[0], 13);
    } else {
      map.fitBounds(L.latLngBounds(bounds), { padding: [24, 24], maxZoom: 14 });
    }
  }, [markers]);

  return (
    <div className="space-y-2">
      <div
        ref={containerRef}
        className={`w-full ${heightClass} rounded-xl overflow-hidden border border-slate-800 bg-slate-950 z-0`}
      />
      <div className="flex flex-wrap gap-3 text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
          Stakeholders (Repairers / Recyclers / NGOs)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
          Waste Hotspots
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-cyan-400" />
          Business Demand
        </span>
      </div>
    </div>
  );
}
