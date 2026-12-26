'use client';

import 'leaflet/dist/leaflet.css';

import { useEffect, useRef, useState } from 'react';
import type { LatLngBounds, Map as LeafletMap, Marker } from 'leaflet';
import { useRouter } from 'next/navigation';
import { prefetchDetail } from '@/lib/detail-prefetch';

import { useLocaleContext } from '@/i18n/LocaleContext';
import { providerLocation, type Provider, type ProviderLocation } from '@/lib/api';
import {
  CLUSTER_MAX_ZOOM,
  cannotSplitByZoom,
  clusterLabel,
  clusterPoints,
  clusterSize,
  type Cluster,
} from '@/lib/map-clusters';
import { directionsLinks } from '@/lib/maps';
import { sanitisePlainText } from '@/lib/sanitize';
import { MAP_ATTRIBUTION } from '@/lib/trusted-types';

/**
 * Map of clinics that have published coordinates.
 *
 * Free tiles from OpenStreetMap, no API key and no third-party SDK in the
 * initial bundle: Leaflet is imported on demand inside the effect and this
 * whole module is loaded lazily (see the home page), so read-only visits
 * that never open the map never download it.
 *
 * Markers are `circleMarker`s rather than the default icon, which would need
 * Leaflet's bundled image assets rewritten for the Next asset pipeline.
 * Clinics without a location are not passed in; the caller lists them
 * beside the map.
 *
 * Dense areas are clustered (#501): clinics that would overlap at the
 * current zoom share one marker showing their count (see
 * `src/lib/map-clusters.ts`). Activating it — click, tap, or Enter when it
 * has keyboard focus — zooms in until they split; clinics that can never be
 * split by zooming (same building, or already at street level) are listed
 * in a popup instead. The clusters are redrawn on every zoom. The home page
 * also lists every mapped clinic under the map, so none of them depends on
 * the map to be reached.
 *
 * Popups and cluster icons are built with DOM nodes and `textContent`, never
 * HTML strings, so nothing from the API reaches an HTML sink.
 */

const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

const BRAND = '#0f766e';

type Located = { provider: Provider; location: ProviderLocation };

export function ClinicMap({
  providers,
  className,
}: {
  providers: Provider[];
  /** Overrides the default height, for pages that show a full-screen map. */
  className?: string | undefined;
}) {
  const router = useRouter();
  const { t } = useLocaleContext();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  // Leaflet loads and draws inside an async effect, where a throw would be
  // an unhandled rejection. Keeping it and throwing it during render hands
  // it to the surrounding error boundary instead (#169).
  const [failure, setFailure] = useState<unknown>(null);

  useEffect(() => {
    let cancelled = false;
    let map: LeafletMap | null = null;

    /** "View clinic" link that navigates in-app and warms the page first. */
    const clinicLink = (provider: Provider, text: string) => {
      const link = document.createElement('a');
      link.href = `/clinics/${encodeURIComponent(provider.address)}`;
      link.textContent = text;
      const warm = () =>
        prefetchDetail({ kind: 'clinic', id: provider.address }, (href) =>
          router.prefetch(href),
        );
      link.addEventListener('mouseenter', warm);
      link.addEventListener('focus', warm);
      link.addEventListener('click', (event) => {
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        event.preventDefault();
        router.push(link.getAttribute('href')!);
      });
      return link;
    };

    /** One clinic: name, country, link. */
    const clinicPopup = (provider: Provider) => {
      const popup = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = provider.name;
      popup.append(
        name,
        document.createElement('br'),
        provider.country,
        document.createElement('br'),
        clinicLink(provider, 'View clinic'),
      );
      const location = providerLocation(provider);
      const directions = location && directionsLinks(location, provider.name);
      if (directions) {
        const mapLink = document.createElement('a');
        mapLink.href = directions.web;
        mapLink.target = '_blank';
        mapLink.rel = 'noreferrer';
        mapLink.textContent = t('clinic.openInOpenStreetMap');
        popup.append(document.createElement('br'), mapLink);
      }
      return popup;
    };

    /** Several clinics at one spot: a short list of links. */
    const listPopup = (clinics: Provider[]) => {
      const popup = document.createElement('div');
      const heading = document.createElement('strong');
      heading.textContent = `${clinics.length} clinics here`;
      const list = document.createElement('ul');
      list.style.margin = '0.375rem 0 0';
      list.style.paddingInlineStart = '1rem';
      list.style.maxHeight = '12rem';
      list.style.overflowY = 'auto';
      for (const provider of clinics) {
        const item = document.createElement('li');
        item.append(
          clinicLink(provider, provider.name),
          ` (${provider.country})`,
        );
        list.append(item);
      }
      popup.append(heading, list);
      return popup;
    };

    (async () => {
      const L = await import('leaflet');
      if (cancelled || !containerRef.current) return;

      const leafletMap = L.map(containerRef.current, {
        scrollWheelZoom: false,
        attributionControl: false,
      });
      map = leafletMap;
      mapRef.current = leafletMap;
      // Added by hand to leave out Leaflet's own prefix: the attribution is
      // then one constant string, which is what Trusted Types allows (#508).
      L.control.attribution({ prefix: false }).addTo(leafletMap);
      L.tileLayer(TILE_URL, { attribution: MAP_ATTRIBUTION, maxZoom: 19 }).addTo(
        leafletMap,
      );

      const located: Located[] = providers
        .map((provider) => ({ provider, location: providerLocation(provider) }))
        .filter((x): x is Located => x.location !== null);
      if (located.length === 0) return;

      const points = located.map(({ provider, location }) => ({
        lat: location.lat,
        lng: location.lng,
        item: provider,
      }));
      const markers = L.layerGroup().addTo(leafletMap);

      const toLatLngBounds = (cluster: Cluster<Provider>): LatLngBounds => {
        const { south, west, north, east } = cluster.bounds;
        return L.latLngBounds([south, west], [north, east]);
      };

      const expand = (cluster: Cluster<Provider>, marker: Marker) => {
        const zoom = leafletMap.getZoom();
        if (cannotSplitByZoom(cluster, zoom)) {
          marker.bindPopup(listPopup(cluster.items)).openPopup();
          return;
        }
        // Close enough to split the cluster, and always at least one level
        // closer, so activating a marker can never do nothing.
        const bounds = toLatLngBounds(cluster).pad(0.3);
        const target = Math.min(
          CLUSTER_MAX_ZOOM,
          Math.max(zoom + 1, leafletMap.getBoundsZoom(bounds)),
        );
        leafletMap.setView(bounds.getCenter(), target);
      };

      let drawnZoom: number | null = null;
      const draw = () => {
        const zoom = leafletMap.getZoom();
        if (zoom === drawnZoom) return;
        drawnZoom = zoom;
        markers.clearLayers();

        for (const cluster of clusterPoints(points, zoom)) {
          const count = cluster.items.length;
          if (count === 1) {
            L.circleMarker([cluster.lat, cluster.lng], {
              radius: 8,
              color: BRAND,
              weight: 2,
              fillColor: BRAND,
              fillOpacity: 0.85,
            })
              .bindPopup(clinicPopup(cluster.items[0]!))
              .addTo(markers);
            continue;
          }

          const size = clusterSize(count);
          const label = clusterLabel(count);
          const badge = document.createElement('span');
          badge.className = 'clinic-cluster__count';
          badge.textContent = String(count);
          const marker = L.marker([cluster.lat, cluster.lng], {
            icon: L.divIcon({
              html: badge,
              className: 'clinic-cluster',
              iconSize: [size, size],
            }),
            title: label,
            keyboard: true,
            riseOnHover: true,
          });
          marker.on('add', () => {
            const element = marker.getElement();
            if (!element) return;
            element.setAttribute('aria-label', label);
            // Focusable (keyboard: true) and announced as a button by
            // Leaflet; make Enter and Space act like a click too.
            element.addEventListener('keydown', (event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              event.stopPropagation();
              expand(cluster, marker);
            });
          });
          marker.on('click', () => expand(cluster, marker));
          marker.addTo(markers);
        }
      };

      leafletMap.on('zoomend', draw);

      const bounds = L.latLngBounds(
        located.map(({ location }) => [location.lat, location.lng] as [number, number]),
      );
      leafletMap.fitBounds(bounds.pad(0.25), { maxZoom: 12 });
      draw();
    })().catch((err: unknown) => {
      if (!cancelled) setFailure(err ?? new Error('The map failed to load'));
    });

    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
    };
  }, [providers, router, t]);

  if (failure) throw failure;

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={`Map of ${providers.length} clinic${
        providers.length === 1 ? '' : 's'
      } with published locations`}
      className={
        className ??
        'relative z-0 h-80 w-full overflow-hidden rounded-xl border border-[var(--color-line)] bg-[var(--color-canvas)]'
      }
    />
  );
}
