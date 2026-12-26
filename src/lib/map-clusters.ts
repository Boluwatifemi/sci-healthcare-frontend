/**
 * Marker clustering for the clinic map (#501).
 *
 * In a city with several clinics, the individual markers sit on top of each
 * other at the zoom the map opens at, and only the top one can be clicked.
 * Nearby clinics are therefore drawn as one marker carrying a count, which
 * splits apart as the map zooms in.
 *
 * Written here rather than pulled in as a Leaflet plugin: the clinic list
 * is at most a few hundred points, a greedy pass is plenty for that, and it
 * keeps the map chunk free of a second dependency. Pure and unit tested —
 * `ClinicMap` only draws what this returns.
 *
 * The method: project every point to Web Mercator pixels at the current
 * zoom (the same projection the map draws with), then walk the points in
 * input order; each point not yet taken starts a cluster and takes every
 * remaining point within `radiusPx` of it. Input order makes the result
 * deterministic, so the same data at the same zoom always draws the same.
 */

/** Points closer than this on screen, in CSS pixels, are drawn as one. */
export const CLUSTER_RADIUS_PX = 48;

/** From this zoom up (street level) every clinic is drawn on its own. */
export const CLUSTER_MAX_ZOOM = 16;

const TILE_SIZE = 256;
/** Web Mercator is undefined at the poles; Leaflet clamps to this too. */
const MAX_LATITUDE = 85.0511287798;

export type ClusterPoint<T> = { lat: number; lng: number; item: T };

export type ClusterBounds = {
  south: number;
  west: number;
  north: number;
  east: number;
};

export type Cluster<T> = {
  /** Where the cluster marker is drawn: the mean of its members. */
  lat: number;
  lng: number;
  items: T[];
  bounds: ClusterBounds;
};

/** Web Mercator pixel coordinates of a point at a zoom level. */
export function project(
  lat: number,
  lng: number,
  zoom: number,
): { x: number; y: number } {
  const scale = TILE_SIZE * 2 ** zoom;
  const clamped = Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, lat));
  const sin = Math.sin((clamped * Math.PI) / 180);
  return {
    x: ((lng + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale,
  };
}

/**
 * Groups points that would overlap on screen at `zoom`. A cluster of one
 * is an ordinary marker. Points with non-finite coordinates are dropped.
 */
export function clusterPoints<T>(
  points: readonly ClusterPoint<T>[],
  zoom: number,
  {
    radiusPx = CLUSTER_RADIUS_PX,
    maxZoom = CLUSTER_MAX_ZOOM,
  }: { radiusPx?: number; maxZoom?: number } = {},
): Cluster<T>[] {
  const valid = points.filter(
    (p) => Number.isFinite(p.lat) && Number.isFinite(p.lng),
  );
  const safeZoom = Number.isFinite(zoom) ? zoom : 0;
  // At street level clinics are drawn on their own — except ones at exactly
  // the same spot, which would hide each other whatever the zoom, so they
  // still share a marker (radius 0 merges identical points only).
  const radiusSq = safeZoom < maxZoom ? radiusPx * radiusPx : 0;
  const projected = valid.map((p) => ({
    point: p,
    px: project(p.lat, p.lng, safeZoom),
  }));

  const taken = new Array<boolean>(projected.length).fill(false);
  const clusters: Cluster<T>[] = [];

  for (let i = 0; i < projected.length; i += 1) {
    if (taken[i]) continue;
    taken[i] = true;
    const seed = projected[i]!;
    const members = [seed.point];

    for (let j = i + 1; j < projected.length; j += 1) {
      if (taken[j]) continue;
      const other = projected[j]!;
      const dx = other.px.x - seed.px.x;
      const dy = other.px.y - seed.px.y;
      if (dx * dx + dy * dy <= radiusSq) {
        taken[j] = true;
        members.push(other.point);
      }
    }

    clusters.push(toCluster(members));
  }

  return clusters;
}

function toCluster<T>(members: ClusterPoint<T>[]): Cluster<T> {
  let lat = 0;
  let lng = 0;
  const bounds: ClusterBounds = {
    south: Infinity,
    west: Infinity,
    north: -Infinity,
    east: -Infinity,
  };
  for (const m of members) {
    lat += m.lat;
    lng += m.lng;
    bounds.south = Math.min(bounds.south, m.lat);
    bounds.north = Math.max(bounds.north, m.lat);
    bounds.west = Math.min(bounds.west, m.lng);
    bounds.east = Math.max(bounds.east, m.lng);
  }
  return {
    lat: lat / members.length,
    lng: lng / members.length,
    items: members.map((m) => m.item),
    bounds,
  };
}

/**
 * True when zooming in can never separate a cluster: every member is at the
 * same spot (two clinics in one building), or the map is already at street
 * level. The map lists those members in a popup instead of zooming.
 */
export function cannotSplitByZoom(
  cluster: Pick<Cluster<unknown>, 'bounds'>,
  zoom: number,
  maxZoom = CLUSTER_MAX_ZOOM,
): boolean {
  const { south, north, west, east } = cluster.bounds;
  return (south === north && west === east) || zoom >= maxZoom;
}

/** The marker's diameter in pixels: grows gently with the count. */
export function clusterSize(count: number): number {
  if (count < 10) return 36;
  if (count < 100) return 42;
  return 50;
}

/** The accessible name of a cluster marker. */
export function clusterLabel(count: number): string {
  return `${count} clinics here. Zoom in to see them.`;
}
