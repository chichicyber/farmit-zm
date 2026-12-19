/**
 * Small geometry helpers for fields (geofences) drawn on the map.
 * Shared by the browser (drawing, colouring markers) and the server (collar fixes),
 * so both decide "inside or outside" the same way.
 */

export type LatLng = { lat: number; lng: number };

/** Ray casting: true when the point lies inside the polygon (edges count as inside-ish; fine at farm scale). */
export function isInsidePolygon(point: LatLng, polygon: LatLng[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    const crosses =
      a.lat > point.lat !== b.lat > point.lat &&
      point.lng < ((b.lng - a.lng) * (point.lat - a.lat)) / (b.lat - a.lat) + a.lng;
    if (crosses) inside = !inside;
  }
  return inside;
}

const EARTH_RADIUS_M = 6371008.8;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Distance in metres between two points (haversine). */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/** Area in hectares (spherical excess approximation, accurate for farm-sized fields). */
export function areaHectares(polygon: LatLng[]): number {
  if (polygon.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < polygon.length; i++) {
    const p1 = polygon[i];
    const p2 = polygon[(i + 1) % polygon.length];
    sum += rad(p2.lng - p1.lng) * (2 + Math.sin(rad(p1.lat)) + Math.sin(rad(p2.lat)));
  }
  return Math.abs((sum * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2) / 10000;
}

/** Average of the corners: good enough to centre the map on a field. */
export function centroid(points: LatLng[]): LatLng | null {
  if (points.length === 0) return null;
  return {
    lat: points.reduce((s, p) => s + p.lat, 0) / points.length,
    lng: points.reduce((s, p) => s + p.lng, 0) / points.length,
  };
}

/** A valid coordinate pair (rejects NaN, out-of-range and the 0,0 a GPS reports before it has a fix). */
export function isValidLatLng(p: Partial<LatLng> | null | undefined): p is LatLng {
  return (
    !!p &&
    typeof p.lat === 'number' &&
    typeof p.lng === 'number' &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    Math.abs(p.lat) <= 90 &&
    Math.abs(p.lng) <= 180 &&
    !(p.lat === 0 && p.lng === 0)
  );
}

export type FenceStatus = 'inside' | 'outside' | 'unassigned';

/**
 * Where an animal stands relative to its fences.
 * With an assigned field, it must be inside that field. With none, any of the farmer's fields
 * counts; with no fields at all there is nothing to break, so it is "unassigned".
 */
export function fenceStatus(
  position: LatLng,
  fields: { id: string; points: LatLng[] }[],
  assignedFieldId?: string | null
): FenceStatus {
  if (assignedFieldId) {
    const field = fields.find((f) => f.id === assignedFieldId);
    if (field) return isInsidePolygon(position, field.points) ? 'inside' : 'outside';
  }
  if (fields.length === 0) return 'unassigned';
  return fields.some((f) => isInsidePolygon(position, f.points)) ? 'inside' : 'outside';
}
