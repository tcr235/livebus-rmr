import React from 'react';
import { View, type ViewProps } from 'react-native';

interface MockSourceProps extends ViewProps {
  id?: string;
  data?: unknown;
  shape?: unknown;
  cluster?: boolean;
  clusterRadius?: number;
  clusterMaxZoom?: number;
  onPress?: (event: { features: unknown[] }) => void;
  children?: React.ReactNode;
}

interface MockMapProps extends ViewProps {
  onRegionWillChange?: (event: unknown) => void;
  onRegionIsChanging?: (event: unknown) => void;
  onRegionDidChange?: (event: unknown) => void;
  children?: React.ReactNode;
}

export const Map = ({
  children,
  testID,
  onRegionWillChange,
  onRegionIsChanging,
  onRegionDidChange,
  ...rest
}: MockMapProps) => (
  <View
    testID={testID ?? 'maplibre-map'}
    // @ts-expect-error Props encaminhadas para simular eventos de câmera em RNTL
    onRegionWillChange={onRegionWillChange}
    onRegionIsChanging={onRegionIsChanging}
    onRegionDidChange={onRegionDidChange}
    {...rest}
  >
    {children}
  </View>
);

export const MapView = Map;

export const Camera = React.forwardRef(
  (props: Record<string, unknown>, ref: React.Ref<Record<string, unknown>>) => {
    React.useImperativeHandle(ref, () => ({
      jumpTo: jest.fn(),
      easeTo: jest.fn(),
      flyTo: jest.fn(),
      fitBounds: jest.fn(),
      zoomTo: jest.fn(),
      setStop: jest.fn(async () => undefined),
    }));
    return <View testID={(props.id as string) ?? 'maplibre-camera'} />;
  }
);
Camera.displayName = 'MockCamera';

export const GeoJSONSource = React.forwardRef(
  ({ id, children, onPress, ...rest }: MockSourceProps, ref: React.Ref<Record<string, unknown>>) => {
    React.useImperativeHandle(ref, () => ({
      getClusterExpansionZoom: jest.fn(async () => 15.2),
      getData: jest.fn(async () => ({ type: 'FeatureCollection', features: [] })),
    }));
    return (
      // @ts-expect-error Mock View encaminha onPress com features em testes RNTL
      <View testID={id ?? 'maplibre-geojson-source'} onPress={onPress} {...rest}>
        {children}
      </View>
    );
  }
);
GeoJSONSource.displayName = 'MockGeoJSONSource';

export const ShapeSource = GeoJSONSource;

export const Layer = ({ id, ...rest }: { id?: string } & ViewProps) => (
  <View testID={id ?? 'maplibre-layer'} {...rest} />
);

export const CircleLayer = Layer;
export const SymbolLayer = Layer;
export const LineLayer = Layer;
export const Marker = ({
  id,
  children,
  ...rest
}: { id?: string; lngLat?: [number, number]; anchor?: string; children?: React.ReactNode } & ViewProps) => (
  <View testID={id ?? 'maplibre-marker'} {...rest}>
    {children}
  </View>
);
export const UserLocation = () => <View testID="maplibre-user-location" />;
export const NativeUserLocation = UserLocation;
