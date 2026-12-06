import React, { memo, useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Camera,
  type CameraRef,
  GeoJSONSource,
  Layer,
  Map,
  UserLocation,
} from '@maplibre/maplibre-react-native';

import { RMR_DEFAULT_CENTER } from '@/data/db/schema';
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

  const stopsGeoJson = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: 'FeatureCollection',
      features: stops.map((s) => ({
        type: 'Feature',
        id: s.stopId,
        geometry: {
          type: 'Point',
          coordinates: [s.stopLon, s.stopLat],
        },
        properties: {
          stopId: s.stopId,
          stopName: s.stopName,
          category: s.stopCategory,
          priority: s.stopCategory === 'ti' ? 3 : s.stopCategory === 'brt' ? 2 : 1,
        },
      })),
    }),
    [stops]
  );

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

  const handleStopsPress = (event: unknown) => {
    const evt = event as {
      nativeEvent?: { features?: GeoJSON.Feature[] };
      features?: GeoJSON.Feature[];
    };
    const features = evt.nativeEvent?.features ?? evt.features ?? [];
    for (const feature of features) {
      const props = feature.properties as { stopId?: string; cluster?: boolean } | null | undefined;
      if (props?.cluster) {
        const coords = (feature.geometry as GeoJSON.Point | undefined)?.coordinates;
        if (coords && coords.length >= 2) {
          cameraRef.current?.easeTo({
            center: [coords[0]!, coords[1]!],
            zoom: 14.5,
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
          id="stops-source"
          data={stopsGeoJson}
          cluster
          clusterRadius={45}
          clusterMaxZoom={13}
          onPress={handleStopsPress}
        >
          <Layer
            id="stops-cluster-circle"
            type="circle"
            filter={['has', 'point_count']}
            paint={{
              'circle-color': theme.accent.primary,
              'circle-radius': ['step', ['get', 'point_count'], 18, 10, 22, 30, 26],
              'circle-stroke-width': 2,
              'circle-stroke-color': theme.stopCategory.stopStroke,
            }}
          />

          <Layer
            id="stops-cluster-count"
            type="symbol"
            filter={['has', 'point_count']}
            layout={{
              'text-field': ['get', 'point_count_abbreviated'],
              'text-font': ['Noto Sans Regular'],
              'text-size': 12,
              'text-allow-overlap': true,
            }}
            paint={{
              'text-color': theme.accent.primaryText,
            }}
          />

          <Layer
            id="stops-common-circle"
            type="circle"
            minzoom={13.5}
            filter={['all', ['!', ['has', 'point_count']], ['==', ['get', 'category'], 'stop']]}
            paint={{
              'circle-color': theme.stopCategory.stop,
              'circle-radius': 6,
              'circle-stroke-width': 2,
              'circle-stroke-color': theme.stopCategory.stopStroke,
            }}
          />

          <Layer
            id="stops-brt-circle"
            type="circle"
            minzoom={10.5}
            filter={['all', ['!', ['has', 'point_count']], ['==', ['get', 'category'], 'brt']]}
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
            minzoom={10.5}
            filter={['all', ['!', ['has', 'point_count']], ['==', ['get', 'category'], 'ti']]}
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
            minzoom={11.5}
            filter={[
              'all',
              ['!', ['has', 'point_count']],
              ['in', ['get', 'category'], ['literal', ['ti', 'brt']]],
            ]}
            layout={{
              'text-field': ['get', 'stopName'],
              'text-font': ['Noto Sans Regular'],
              'text-size': 11,
              'text-offset': [0, 1.5],
              'text-anchor': 'top',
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
                'line-opacity': 0.9,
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
