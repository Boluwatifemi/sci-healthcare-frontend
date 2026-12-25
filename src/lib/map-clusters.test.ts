import { describe, expect, it } from 'vitest';

import {
  cannotSplitByZoom,
  CLUSTER_MAX_ZOOM,
  clusterLabel,
  clusterPoints,
  clusterSize,
  project,
  type ClusterPoint,
} from './map-clusters';

/** Lagos: three clinics within a few hundred metres, one across the city. */
const IKEJA: ClusterPoint<string> = { lat: 6.6018, lng: 3.3515, item: 'ikeja' };
const IKEJA_2: ClusterPoint<string> = { lat: 6.6028, lng: 3.3525, item: 'ikeja-2' };
const IKEJA_3: ClusterPoint<string> = { lat: 6.6008, lng: 3.3505, item: 'ikeja-3' };
const LEKKI: ClusterPoint<string> = { lat: 6.4474, lng: 3.4723, item: 'lekki' };
/** Nairobi, far from everything above. */
const NAIROBI: ClusterPoint<string> = { lat: -1.2921, lng: 36.8219, item: 'nairobi' };

const ALL = [IKEJA, IKEJA_2, IKEJA_3, LEKKI, NAIROBI];

const items = (clusters: { items: string[] }[]) =>
  clusters.map((c) => [...c.items].sort());

describe('project', () => {
  it('maps the origin to the middle of the world', () => {
    expect(project(0, 0, 0)).toEqual({ x: 128, y: 128 });
    expect(project(0, 0, 1)).toEqual({ x: 256, y: 256 });
  });

  it('clamps the poles instead of returning infinity', () => {
    const north = project(90, 0, 2);
    expect(Number.isFinite(north.y)).toBe(true);
    expect(north.y).toBeCloseTo(0, 1);
  });
});

describe('clusterPoints', () => {
  it('groups nearby clinics at a city-wide zoom', () => {
    expect(items(clusterPoints(ALL, 8))).toEqual([
      ['ikeja', 'ikeja-2', 'ikeja-3', 'lekki'],
      ['nairobi'],
    ]);
  });

  it('splits them as the map zooms in', () => {
    expect(items(clusterPoints(ALL, 12))).toEqual([
      ['ikeja', 'ikeja-2', 'ikeja-3'],
      ['lekki'],
      ['nairobi'],
    ]);
    // ~33px apart at zoom 15: still one marker at the default radius...
    expect(items(clusterPoints(ALL, 15))[0]).toEqual([
      'ikeja',
      'ikeja-2',
      'ikeja-3',
    ]);
    // ...and apart once they no longer overlap on screen.
    expect(clusterPoints(ALL, 15, { radiusPx: 20 })).toHaveLength(ALL.length);
  });

  it('draws every clinic on its own from street level up', () => {
    expect(clusterPoints(ALL, CLUSTER_MAX_ZOOM)).toHaveLength(ALL.length);
  });

  it('still shares a marker for clinics at exactly the same spot', () => {
    const twin = { ...IKEJA, item: 'twin' };
    const clusters = clusterPoints([IKEJA, twin, IKEJA_2], CLUSTER_MAX_ZOOM + 2);
    expect(items(clusters)).toEqual([['ikeja', 'twin'], ['ikeja-2']]);
  });

  it('places a cluster at its members’ mean and bounds it', () => {
    const [cluster] = clusterPoints([IKEJA_2, IKEJA_3], 8);
    expect(cluster!.lat).toBeCloseTo(6.6018, 6);
    expect(cluster!.lng).toBeCloseTo(3.3515, 6);
    expect(cluster!.bounds).toEqual({
      south: 6.6008,
      west: 3.3505,
      north: 6.6028,
      east: 3.3525,
    });
  });

  it('is deterministic and drops unusable coordinates', () => {
    const bad = { lat: Number.NaN, lng: 3, item: 'bad' };
    expect(clusterPoints([...ALL, bad], 10)).toEqual(clusterPoints(ALL, 10));
    expect(clusterPoints([], 10)).toEqual([]);
  });
});

describe('cannotSplitByZoom', () => {
  it('is true only for one spot or street level', () => {
    const [spread] = clusterPoints([IKEJA, IKEJA_2], 8);
    expect(cannotSplitByZoom(spread!, 8)).toBe(false);
    expect(cannotSplitByZoom(spread!, CLUSTER_MAX_ZOOM)).toBe(true);

    const [same] = clusterPoints([IKEJA, { ...IKEJA, item: 'twin' }], 8);
    expect(cannotSplitByZoom(same!, 8)).toBe(true);
  });
});

describe('marker presentation', () => {
  it('grows gently with the count', () => {
    expect(clusterSize(2)).toBeLessThan(clusterSize(10));
    expect(clusterSize(10)).toBeLessThan(clusterSize(100));
  });

  it('names the count and the action', () => {
    expect(clusterLabel(4)).toBe('4 clinics here. Zoom in to see them.');
  });
});
