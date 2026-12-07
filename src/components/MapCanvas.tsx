import React, { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { type NativeSyntheticEvent, StyleSheet, Text, View } from 'react-native';
import {
  Camera,
  type CameraRef,
  GeoJSONSource,
  type GeoJSONSourceRef,
  Layer,
  Map,
  UserLocation,
  type ViewStateChangeEvent,
} from '@maplibre/maplibre-react-native';

import { RMR_DEFAULT_CENTER } from '@/data/db/schema';
import {
  buildItineraryBusGeoJson,
  buildItineraryPointsGeoJson,
  buildItineraryWalkGeoJson,
  buildRoutePreviewLineGeoJson,
  buildRoutePreviewStopsGeoJson,
} from '@/domain/geo/routeGeoJson';
import { buildRegularStopsGeoJson, buildTiBrtGeoJson } from '@/domain/geo/stopsGeoJson';
import {
  boundsTupleToBoundingBox,
  REGULAR_STOPS_MIN_ZOOM,
  TI_BRT_MIN_ZOOM,
  VIEWPORT_DEBOUNCE_MS,
} from '@/domain/geo/viewport';
import type {
  BoundingBox,
  FocusSelection,
  RoutePreviewState,
  ShapePoint,
  Stop,
  TrackedBus,
} from '@/domain/models/transit';
import type { PlannedItinerary } from '@/domain/routing/types';
import type { CameraTarget } from '@/store/mapStore';
import { elevation, radii, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const OPENFREEMAP_LIBERTY_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

interface MapCanvasProps {
  stops: Stop[];
  viewportZoom: number;
  cameraTarget: CameraTarget;
  activeSelection: FocusSelection | null;
  activeShape: ShapePoint[];
  trackedBuses: TrackedBus[];
  routePreview?: RoutePreviewState | null;
  selectedItinerary?: PlannedItinerary | null;
  hideBaseStops?: boolean;
  showZoomHint?: boolean;
  bottomHintOffset?: number;
  onSelectStop: (stop: Stop) => void;
  onSelectRoutePreviewStop?: (stop: Stop) => void;
  onViewportChange?: (bbox: BoundingBox, zoom: number) => void;
  onMapDragStart?: () => void;
  onRegionCenterChange?: (center: { lat: number; lon: number }) => void;
}

function MapCanvasInner({
  stops,
  viewportZoom,
  cameraTarget,
  activeSelection,
  activeShape,
  trackedBuses,
  routePreview = null,
  selectedItinerary = null,
  hideBaseStops = false,
  showZoomHint = true,
  bottomHintOffset = spacing.lg,
  onSelectStop,
  onSelectRoutePreviewStop,
  onViewportChange,
  onMapDragStart,
  onRegionCenterChange,
}: MapCanvasProps) {
  const theme = useTheme();
  const cameraRef = useRef<CameraRef>(null);
  const regularSourceRef = useRef<GeoJSONSourceRef>(null);
  const lastSeqRef = useRef<number>(0);
  const viewportTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (viewportTimerRef.current) {
        clearTimeout(viewportTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (cameraTarget.seq > 0 && cameraTarget.seq !== lastSeqRef.current) {
      lastSeqRef.current = cameraTarget.seq;
      if (cameraTarget.bounds) {
        cameraRef.current?.fitBounds(cameraTarget.bounds, {
          padding: { top: 120, right: 40, bottom: 260, left: 40 },
          duration: 450,
        });
      } else {
        cameraRef.current?.easeTo({
          center: [cameraTarget.lon, cameraTarget.lat],
          zoom: cameraTarget.zoom,
          duration: 450,
        });
      }
    }
  }, [cameraTarget]);

  const handleRegionWillChange = useCallback(
    (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
      if (!onMapDragStart) return;
      const evt = (event?.nativeEvent ?? event) as Partial<ViewStateChangeEvent> | undefined;
      if (evt?.userInteraction === false) {
        return;
      }
      onMapDragStart();
    },
    [onMapDragStart]
  );

  const handleRegionDidChange = useCallback(
    (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
      const evt = (event?.nativeEvent ?? event) as Partial<ViewStateChangeEvent> | undefined;
      const center = evt?.center;
      if (
        onRegionCenterChange &&
        Array.isArray(center) &&
        center.length >= 2 &&
        typeof center[0] === 'number' &&
        typeof center[1] === 'number' &&
        Number.isFinite(center[0]) &&
        Number.isFinite(center[1])
      ) {
        onRegionCenterChange({ lat: center[1], lon: center[0] });
      }

      if (!onViewportChange) return;
      const bounds = evt?.bounds;
      const zoom = evt?.zoom;
      if (!bounds || bounds.length < 4 || typeof zoom !== 'number' || !Number.isFinite(zoom)) {
        return;
      }
      const bbox = boundsTupleToBoundingBox(bounds);
      if (viewportTimerRef.current) {
        clearTimeout(viewportTimerRef.current);
      }
      viewportTimerRef.current = setTimeout(() => {
        viewportTimerRef.current = null;
        onViewportChange(bbox, zoom);
      }, VIEWPORT_DEBOUNCE_MS);
    },
    [onRegionCenterChange, onViewportChange]
  );

  const stopLookup = useMemo(() => {
    const map = new globalThis.Map<string, Stop>();
    for (const s of stops) {
      map.set(s.stopId, s);
    }
    return map;
  }, [stops]);

  const effectiveHideBase = hideBaseStops || routePreview !== null || selectedItinerary !== null;

  const itineraryWalkGeoJson = useMemo(
    () => buildItineraryWalkGeoJson(selectedItinerary),
    [selectedItinerary]
  );
  const itineraryBusGeoJson = useMemo(
    () => buildItineraryBusGeoJson(selectedItinerary, theme.routeLegs),
    [selectedItinerary, theme.routeLegs]
  );
  const itineraryPointsGeoJson = useMemo(
    () => buildItineraryPointsGeoJson(selectedItinerary),
    [selectedItinerary]
  );

  const regularStopsGeoJson = useMemo(
    () => buildRegularStopsGeoJson(effectiveHideBase ? [] : stops, viewportZoom),
    [effectiveHideBase, stops, viewportZoom]
  );
  const tiBrtGeoJson = useMemo(
    () => buildTiBrtGeoJson(effectiveHideBase ? [] : stops, viewportZoom),
    [effectiveHideBase, stops, viewportZoom]
  );

  const previewLineGeoJson = useMemo(
    () => (activeSelection ? null : buildRoutePreviewLineGeoJson(routePreview)),
    [activeSelection, routePreview]
  );
  const previewStopsGeoJson = useMemo(
    () => (activeSelection ? null : buildRoutePreviewStopsGeoJson(routePreview)),
    [activeSelection, routePreview]
  );
  const previewStopLookup = useMemo(() => {
    const map = new globalThis.Map<string, Stop>();
    for (const s of routePreview?.stops ?? []) {
      map.set(s.stopId, s);
    }
    return map;
  }, [routePreview]);

  const routeGeoJson = useMemo<GeoJSON.FeatureCollection<GeoJSON.LineString> | null>(() => {
    if (!activeSelection || activeShape.length < 2) {
      return null;
    }
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: activeSelection.shapeId ?? activeSelection.routeId,
          geometry: {
            type: 'LineString',
            coordinates: activeShape.map((pt) => [pt.lon, pt.lat]),
          },
          properties: {
            routeShortName: activeSelection.routeShortName,
          },
        },
      ],
    };
  }, [activeSelection, activeShape]);

  const busesGeoJson = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point> | null>(() => {
    if (!activeSelection || trackedBuses.length === 0) {
      return null;
    }
    return {
      type: 'FeatureCollection',
      features: trackedBuses.map((bus) => ({
        type: 'Feature',
        id: bus.tripId,
        geometry: {
          type: 'Point',
          coordinates: [bus.lon, bus.lat],
        },
        properties: {
          tripId: bus.tripId,
          routeShortName: bus.routeShortName,
          bearing: bus.bearing,
          etaSeconds: bus.etaSeconds,
        },
      })),
    };
  }, [activeSelection, trackedBuses]);

  const handleRegularStopsPress = async (event: unknown) => {
    const evt = event as {
      nativeEvent?: { features?: GeoJSON.Feature[] };
      features?: GeoJSON.Feature[];
    };
    const features = evt.nativeEvent?.features ?? evt.features ?? [];
    for (const feature of features) {
      const props = feature.properties as
        | { stopId?: string; cluster?: boolean; cluster_id?: number }
        | null
        | undefined;
      if (props?.cluster) {
        const coords = (feature.geometry as GeoJSON.Point | undefined)?.coordinates;
        if (coords && coords.length >= 2) {
          let targetZoom = 14.5;
          if (typeof props.cluster_id === 'number' && regularSourceRef.current?.getClusterExpansionZoom) {
            try {
              const expansionZoom = await regularSourceRef.current.getClusterExpansionZoom(
                props.cluster_id
              );
              if (Number.isFinite(expansionZoom)) {
                targetZoom = Math.max(14.2, expansionZoom + 0.3);
              }
            } catch {
              // Usa fallback 14.5
            }
          }
          cameraRef.current?.easeTo({
            center: [coords[0]!, coords[1]!],
            zoom: targetZoom,
            duration: 350,
          });
        }
        return;
      }
      if (props?.stopId) {
        const stop = stopLookup.get(props.stopId);
        if (stop) {
          onSelectStop(stop);
          return;
        }
      }
    }
  };

  const handleTiBrtPress = (event: unknown) => {
    const evt = event as {
      nativeEvent?: { features?: GeoJSON.Feature[] };
      features?: GeoJSON.Feature[];
    };
    const features = evt.nativeEvent?.features ?? evt.features ?? [];
    for (const feature of features) {
      const props = feature.properties as { stopId?: string } | null | undefined;
      if (props?.stopId) {
        const stop = stopLookup.get(props.stopId);
        if (stop) {
          onSelectStop(stop);
          return;
        }
      }
    }
  };

  const hintStyles = useMemo(
    () =>
      StyleSheet.create({
        pill: {
          position: 'absolute',
          left: spacing.lg,
          bottom: bottomHintOffset,
          backgroundColor: theme.surface.card,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: theme.surface.border,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.xs + 2,
          ...elevation.floating,
        },
        text: {
          fontSize: typography.sizes.caption,
          fontWeight: '600',
          color: theme.surface.textSecondary,
        },
      }),
    [bottomHintOffset, theme]
  );

  const handlePreviewStopsPress = (event: unknown) => {
    const evt = event as {
      nativeEvent?: { features?: GeoJSON.Feature[] };
      features?: GeoJSON.Feature[];
    };
    const features = evt.nativeEvent?.features ?? evt.features ?? [];
    for (const feature of features) {
      const props = feature.properties as { stopId?: string } | null | undefined;
      if (props?.stopId) {
        const stop = previewStopLookup.get(props.stopId);
        if (stop) {
          (onSelectRoutePreviewStop ?? onSelectStop)(stop);
          return;
        }
      }
    }
  };

  const shouldRenderZoomHint =
    showZoomHint && !effectiveHideBase && !activeSelection && viewportZoom < REGULAR_STOPS_MIN_ZOOM;

  return (
    <View style={styles.container} testID="map-canvas">
      <Map
        style={styles.map}
        mapStyle={OPENFREEMAP_LIBERTY_STYLE}
        attribution
        compass={false}
        onRegionWillChange={handleRegionWillChange}
        onRegionDidChange={handleRegionDidChange}
      >
        <Camera
          ref={cameraRef}
          initialViewState={{
            center: [RMR_DEFAULT_CENTER.lon, RMR_DEFAULT_CENTER.lat],
            zoom: RMR_DEFAULT_CENTER.zoom,
          }}
          minZoom={9}
          maxZoom={19}
        />

        <UserLocation />

        <GeoJSONSource
          ref={regularSourceRef}
          id="regular-stops-source"
          data={regularStopsGeoJson}
          cluster
          clusterRadius={32}
          clusterMaxZoom={14}
          onPress={(e) => {
            void handleRegularStopsPress(e);
          }}
        >
          <Layer
            id="regular-stops-cluster-circle"
            type="circle"
            minzoom={REGULAR_STOPS_MIN_ZOOM}
            filter={['has', 'point_count']}
            paint={{
              'circle-color': theme.stopCategory.stop,
              'circle-radius': ['step', ['get', 'point_count'], 15, 15, 19, 50, 23],
              'circle-stroke-width': 2,
              'circle-stroke-color': theme.stopCategory.stopStroke,
            }}
          />

          <Layer
            id="regular-stops-cluster-count"
            type="symbol"
            minzoom={REGULAR_STOPS_MIN_ZOOM}
            filter={['has', 'point_count']}
            layout={{
              'text-field': ['get', 'point_count_abbreviated'],
              'text-font': ['Noto Sans Regular'],
              'text-size': 12,
              'text-allow-overlap': true,
              'text-ignore-placement': true,
            }}
            paint={{
              'text-color': theme.stopCategory.stopStroke,
            }}
          />

          <Layer
            id="regular-stops-circle"
            type="circle"
            minzoom={REGULAR_STOPS_MIN_ZOOM}
            filter={['!', ['has', 'point_count']]}
            paint={{
              'circle-color': theme.stopCategory.stop,
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 13.5, 5.5, 16, 8],
              'circle-stroke-width': 2,
              'circle-stroke-color': theme.stopCategory.stopStroke,
            }}
          />
        </GeoJSONSource>

        <GeoJSONSource
          id="ti-brt-source"
          data={tiBrtGeoJson}
          cluster={false}
          onPress={handleTiBrtPress}
        >
          <Layer
            id="stops-brt-circle"
            type="circle"
            minzoom={TI_BRT_MIN_ZOOM}
            filter={['==', ['get', 'category'], 'brt']}
            paint={{
              'circle-color': theme.stopCategory.brt,
              'circle-radius': 8,
              'circle-stroke-width': 2.5,
              'circle-stroke-color': theme.stopCategory.stopStroke,
            }}
          />

          <Layer
            id="stops-ti-circle"
            type="circle"
            minzoom={TI_BRT_MIN_ZOOM}
            filter={['==', ['get', 'category'], 'ti']}
            paint={{
              'circle-color': theme.stopCategory.ti,
              'circle-radius': 10,
              'circle-stroke-width': 3,
              'circle-stroke-color': theme.stopCategory.stopStroke,
            }}
          />

          <Layer
            id="stops-ti-brt-label"
            type="symbol"
            minzoom={TI_BRT_MIN_ZOOM}
            layout={{
              'text-field': ['get', 'stopName'],
              'text-font': ['Noto Sans Regular'],
              'text-size': 11,
              'text-offset': [0, 1.5],
              'text-anchor': 'top',
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
            }}
            paint={{
              'text-color': theme.surface.textPrimary,
              'text-halo-color': theme.surface.card,
              'text-halo-width': 1.5,
            }}
          />
        </GeoJSONSource>

        {!activeSelection && !selectedItinerary && previewLineGeoJson ? (
          <GeoJSONSource id="preview-route-source" data={previewLineGeoJson}>
            <Layer
              id="preview-route-line"
              type="line"
              layout={{
                'line-cap': 'round',
                'line-join': 'round',
              }}
              paint={{
                'line-color': theme.accent.primary,
                'line-width': 5,
                'line-opacity': 0.9,
              }}
            />
          </GeoJSONSource>
        ) : null}

        {!activeSelection && !selectedItinerary && previewStopsGeoJson ? (
          <GeoJSONSource
            id="preview-route-stops-source"
            data={previewStopsGeoJson}
            cluster={false}
            onPress={handlePreviewStopsPress}
          >
            <Layer
              id="preview-route-stops-circle"
              type="circle"
              paint={{
                'circle-color': theme.surface.card,
                'circle-radius': ['case', ['boolean', ['get', 'isEndpoint'], false], 8, 5.5],
                'circle-stroke-width': 2.5,
                'circle-stroke-color': theme.accent.primary,
              }}
            />
          </GeoJSONSource>
        ) : null}

        {selectedItinerary && itineraryWalkGeoJson ? (
          <GeoJSONSource id="itinerary-walk-source" data={itineraryWalkGeoJson}>
            <Layer
              id="itinerary-walk-line"
              type="line"
              layout={{
                'line-cap': 'round',
                'line-join': 'round',
              }}
              paint={{
                'line-color': theme.walkLine,
                'line-width': 3,
                'line-dasharray': [0.5, 2],
                'line-opacity': 0.92,
              }}
            />
          </GeoJSONSource>
        ) : null}

        {selectedItinerary && itineraryBusGeoJson ? (
          <GeoJSONSource id="itinerary-bus-source" data={itineraryBusGeoJson}>
            <Layer
              id="itinerary-bus-line"
              type="line"
              layout={{
                'line-cap': 'round',
                'line-join': 'round',
              }}
              paint={{
                'line-color': ['get', 'color'],
                'line-width': 5.5,
                'line-opacity': 0.95,
              }}
            />
          </GeoJSONSource>
        ) : null}

        {selectedItinerary && itineraryPointsGeoJson ? (
          <GeoJSONSource id="itinerary-points-source" data={itineraryPointsGeoJson}>
            <Layer
              id="itinerary-points-circle"
              type="circle"
              paint={{
                'circle-color': [
                  'match',
                  ['get', 'role'],
                  'origin',
                  theme.traffic.fluid,
                  'destination',
                  theme.stopCategory.brt,
                  theme.stopCategory.ti,
                ],
                'circle-radius': ['case', ['boolean', ['get', 'isTi'], false], 9, 7],
                'circle-stroke-width': 2.5,
                'circle-stroke-color': theme.stopCategory.stopStroke,
              }}
            />
            <Layer
              id="itinerary-points-label"
              type="symbol"
              layout={{
                'text-field': ['get', 'label'],
                'text-font': ['Noto Sans Regular'],
                'text-size': 11,
                'text-offset': [0, 1.4],
                'text-anchor': 'top',
                'text-allow-overlap': true,
              }}
              paint={{
                'text-color': theme.surface.textPrimary,
                'text-halo-color': theme.surface.card,
                'text-halo-width': 1.5,
              }}
            />
          </GeoJSONSource>
        ) : null}

        {activeSelection && routeGeoJson ? (
          <GeoJSONSource id="focus-route-source" data={routeGeoJson}>
            <Layer
              id="focus-route-line"
              type="line"
              layout={{
                'line-cap': 'round',
                'line-join': 'round',
              }}
              paint={{
                'line-color': theme.accent.primary,
                'line-width': 5,
                'line-opacity': 0.92,
              }}
            />
          </GeoJSONSource>
        ) : null}

        {activeSelection && busesGeoJson ? (
          <GeoJSONSource id="focus-buses-source" data={busesGeoJson}>
            <Layer
              id="focus-buses-circle"
              type="circle"
              paint={{
                'circle-color': theme.accent.primary,
                'circle-radius': 12,
                'circle-stroke-width': 3,
                'circle-stroke-color': theme.stopCategory.stopStroke,
              }}
            />
            <Layer
              id="focus-buses-label"
              type="symbol"
              layout={{
                'text-field': ['concat', ['get', 'routeShortName'], ' ▲'],
                'text-font': ['Noto Sans Regular'],
                'text-size': 11,
                'text-rotate': ['get', 'bearing'],
                'text-allow-overlap': true,
                'text-ignore-placement': true,
                'text-offset': [0, -1.6],
              }}
              paint={{
                'text-color': theme.surface.textPrimary,
                'text-halo-color': theme.surface.card,
                'text-halo-width': 2,
              }}
            />
          </GeoJSONSource>
        ) : null}
      </Map>

      {shouldRenderZoomHint ? (
        <View style={hintStyles.pill} pointerEvents="none" testID="zoom-hint-pill">
          <Text style={hintStyles.text}>Aproxime o zoom para ver paradas, TIs e estações BRT</Text>
        </View>
      ) : null}
    </View>
  );
}

export const MapCanvas = memo(MapCanvasInner);

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  map: {
    flex: 1,
  },
});
