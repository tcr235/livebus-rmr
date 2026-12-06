import React, { memo, useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Camera,
  type CameraRef,
  GeoJSONSource,
  type GeoJSONSourceRef,
  Layer,
  Map,
  UserLocation,
} from '@maplibre/maplibre-react-native';

import { RMR_DEFAULT_CENTER } from '@/data/db/schema';
import { buildRegularStopsGeoJson, buildTiBrtGeoJson } from '@/domain/geo/stopsGeoJson';
import type { FocusSelection, ShapePoint, Stop, TrackedBus } from '@/domain/models/transit';
import type { CameraTarget } from '@/store/mapStore';
import { useTheme } from '@/theme/useTheme';

const OPENFREEMAP_LIBERTY_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

interface MapCanvasProps {
  stops: Stop[];
  cameraTarget: CameraTarget;
  activeSelection: FocusSelection | null;
  activeShape: ShapePoint[];
  trackedBuses: TrackedBus[];
  onSelectStop: (stop: Stop) => void;
}

function MapCanvasInner({
  stops,
  cameraTarget,
  activeSelection,
  activeShape,
  trackedBuses,
  onSelectStop,
}: MapCanvasProps) {
  const theme = useTheme();
  const cameraRef = useRef<CameraRef>(null);
  const regularSourceRef = useRef<GeoJSONSourceRef>(null);
  const lastSeqRef = useRef<number>(0);

  useEffect(() => {
    if (cameraTarget.seq > 0 && cameraTarget.seq !== lastSeqRef.current) {
      lastSeqRef.current = cameraTarget.seq;
      cameraRef.current?.easeTo({
        center: [cameraTarget.lon, cameraTarget.lat],
        zoom: cameraTarget.zoom,
        duration: 450,
      });
    }
  }, [cameraTarget]);

  const stopLookup = useMemo(() => {
    const map = new globalThis.Map<string, Stop>();
    for (const s of stops) {
      map.set(s.stopId, s);
    }
    return map;
  }, [stops]);

  const regularStopsGeoJson = useMemo(() => buildRegularStopsGeoJson(stops), [stops]);
  const tiBrtGeoJson = useMemo(() => buildTiBrtGeoJson(stops), [stops]);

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

  return (
    <View style={styles.container} testID="map-canvas">
      <Map
        style={styles.map}
        mapStyle={OPENFREEMAP_LIBERTY_STYLE}
        attribution
        compass={false}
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
          clusterRadius={36}
          clusterMaxZoom={14}
          onPress={(e) => {
            void handleRegularStopsPress(e);
          }}
        >
          <Layer
            id="regular-stops-cluster-circle"
            type="circle"
            filter={['has', 'point_count']}
            paint={{
              'circle-color': theme.stopCategory.stop,
              'circle-radius': ['step', ['get', 'point_count'], 16, 15, 20, 50, 24],
              'circle-stroke-width': 2,
              'circle-stroke-color': theme.stopCategory.stopStroke,
            }}
          />

          <Layer
            id="regular-stops-cluster-count"
            type="symbol"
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
            filter={['!', ['has', 'point_count']]}
            paint={{
              'circle-color': theme.stopCategory.stop,
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 4.5, 14, 6, 16, 7.5],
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
            minzoom={10}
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
            minzoom={10}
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
            minzoom={11}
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
