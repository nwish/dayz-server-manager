import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { MapData, MapInfo } from '../../../../src/shared/types';
import { api } from '../../api';
import { Check, Field } from '../../components';
import { coordinateText, eventColor, gridPositions, latLngOf, TILE_SIZE } from './geometry';

/** How far beyond the deepest tile level the map may be zoomed, the tiles then growing. */
const EXTRA_ZOOM = 3;
/** Distance of the grid lines, in metres */
const GRID_STEP = 1000;

const SPAWN_SECTIONS = [
  { section: 'fresh', label: 'Fresh spawns', color: '#4ade80' },
  { section: 'hop', label: 'Returning spawns', color: '#60a5fa' },
  { section: 'travel', label: 'Travel spawns', color: '#fbbf24' },
] as const;
const AREA_COLOR = '#f87171';

type KnownMap = NonNullable<MapInfo['map']>;

interface MapViewProps {
  map: KnownMap;
  tiles: MapInfo['tiles'];
  data: MapData;
  /** Receives the cursor's position as text, or an empty one outside the world */
  readout: (text: string) => void;
}

/** A dot of a place on the map: a small circle that names what it is when hovered. */
const dot = (x: number, z: number, color: string, text: string) =>
  L.circleMarker(latLngOf(x, z), { radius: 4, weight: 1, color: '#000', fillColor: color, fillOpacity: 0.9 }).bindTooltip(text);

/**
 * The world of one map in metres: its picture tiles where a map package was uploaded, a grid, and the
 * places the mission's spawn files name. A layer is drawn only while its box is checked.
 */
export default function MapView({ map, tiles, data, readout }: MapViewProps) {
  const container = useRef<HTMLDivElement>(null);
  const [leaflet, setLeaflet] = useState<L.Map>();
  const [shown, setShown] = useState<Record<string, boolean>>({ fresh: true, hop: true, travel: true, events: true, areas: true, grid: true });
  const [eventName, setEventName] = useState('');
  const readoutRef = useRef(readout);
  readoutRef.current = readout;
  const tileZoom = tiles?.maxZoom;
  const tileVersion = tiles?.version;

  useEffect(() => {
    const scale = TILE_SIZE / map.size;
    // The world's north-west corner is the top left of the first tile: y grows downwards on the screen, z upwards.
    const crs = L.extend({}, L.CRS.Simple, { transformation: new L.Transformation(scale, 0, -scale, TILE_SIZE) });
    const bounds = L.latLngBounds([0, 0], [map.size, map.size]);
    const nativeZoom = tileZoom ?? 4;
    const view = L.map(container.current!, {
      crs,
      minZoom: 0,
      maxZoom: nativeZoom + EXTRA_ZOOM,
      zoomSnap: 0.25,
      zoomDelta: 0.5,
      attributionControl: false,
      preferCanvas: true,
      maxBounds: bounds.pad(0.25),
      maxBoundsViscosity: 0.8,
    });
    if (tileZoom !== undefined && tileVersion !== undefined) {
      L.tileLayer(api.mapTileUrl(map.id, tileVersion), { tileSize: TILE_SIZE, noWrap: true, bounds, maxNativeZoom: tileZoom, maxZoom: nativeZoom + EXTRA_ZOOM, keepBuffer: 4 }).addTo(view);
    }
    view.fitBounds(bounds);
    view.on('mousemove', (event) => readoutRef.current(bounds.contains(event.latlng) ? coordinateText(event.latlng.lng, event.latlng.lat) : ''));
    view.on('mouseout', () => readoutRef.current(''));
    setLeaflet(view);
    return () => {
      view.remove();
      setLeaflet(undefined);
    };
  }, [map.id, map.size, tileZoom, tileVersion]);

  // One effect for each layer, so that a box changes only its own layer.
  useEffect(() => {
    if (!leaflet || !shown.grid) return;
    const edge = map.size;
    const group = L.layerGroup();
    for (const position of gridPositions(map.size, GRID_STEP)) {
      const style = { weight: 1, color: '#ffffff', opacity: 0.18, interactive: false };
      L.polyline([latLngOf(position, 0), latLngOf(position, edge)], style).addTo(group);
      L.polyline([latLngOf(0, position), latLngOf(edge, position)], style).addTo(group);
      const label = (x: number, z: number, text: number) =>
        L.marker(latLngOf(x, z), { interactive: false, icon: L.divIcon({ className: 'map-grid-label', html: String(text), iconSize: [0, 0] }) }).addTo(group);
      label(position, edge, position / 1000);
      if (position > 0) label(0, position, position / 1000);
    }
    group.addTo(leaflet);
    return () => void group.remove();
  }, [leaflet, shown.grid, map.size]);

  useEffect(() => {
    if (!leaflet) return;
    const group = L.layerGroup();
    for (const { section, color } of SPAWN_SECTIONS) {
      if (!shown[section]) continue;
      for (const point of data.spawnPoints) if (point.section === section) dot(point.x, point.z, color, point.group || section).addTo(group);
    }
    group.addTo(leaflet);
    return () => void group.remove();
  }, [leaflet, data.spawnPoints, shown]);

  useEffect(() => {
    if (!leaflet || !shown.events) return;
    const group = L.layerGroup();
    for (const point of data.events) {
      if (eventName === '' || point.event === eventName) dot(point.x, point.z, eventColor(point.event), point.event).addTo(group);
    }
    group.addTo(leaflet);
    return () => void group.remove();
  }, [leaflet, data.events, shown.events, eventName]);

  useEffect(() => {
    if (!leaflet || !shown.areas) return;
    const group = L.layerGroup();
    for (const area of data.areas) {
      L.circle(latLngOf(area.x, area.z), { radius: area.radius, weight: 1, color: AREA_COLOR, fillColor: AREA_COLOR, fillOpacity: 0.25 }).bindTooltip(area.name).addTo(group);
    }
    group.addTo(leaflet);
    return () => void group.remove();
  }, [leaflet, data.areas, shown.areas]);

  const events = useMemo(() => {
    const counts = new Map<string, number>();
    for (const point of data.events) counts.set(point.event, (counts.get(point.event) ?? 0) + 1);
    return [...counts].sort(([a], [b]) => a.localeCompare(b));
  }, [data.events]);
  const count = (section: string) => data.spawnPoints.filter((point) => point.section === section).length;
  const toggle = (key: string) => (checked: boolean) => setShown((current) => ({ ...current, [key]: checked }));

  return (
    <>
      <div className="map-layers">
        {SPAWN_SECTIONS.map(({ section, label, color }) => (
          <Check
            key={section}
            label={
              <>
                <span className="map-swatch" style={{ background: color }} />
                {label} ({count(section)})
              </>
            }
            checked={shown[section]!}
            onChange={toggle(section)}
          />
        ))}
        <Check label={`Events (${data.events.length})`} checked={shown.events!} onChange={toggle('events')} />
        <Check
          label={
            <>
              <span className="map-swatch" style={{ background: AREA_COLOR }} />
              Contaminated zones ({data.areas.length})
            </>
          }
          checked={shown.areas!}
          onChange={toggle('areas')}
        />
        <Check label="Grid" checked={shown.grid!} onChange={toggle('grid')} />
        {shown.events && events.length > 1 && (
          <Field label="Event" width="m">
            <select value={eventName} onChange={(event) => setEventName(event.target.value)}>
              <option value="">All events</option>
              {events.map(([name, total]) => (
                <option key={name} value={name}>
                  {name} ({total})
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      <div ref={container} className="map-view" />
    </>
  );
}
