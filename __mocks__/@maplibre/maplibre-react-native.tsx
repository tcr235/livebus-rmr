import React from 'react';
import { View, type ViewProps } from 'react-native';

interface MockSourceProps extends ViewProps {
  id?: string;
  data?: unknown;
  shape?: unknown;
  onPress?: (event: { features: unknown[] }) => void;
  children?: React.ReactNode;
}

export const Map = ({ children, testID, ...rest }: ViewProps) => (
  <View testID={testID ?? 'maplibre-map'} {...rest}>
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

export const GeoJSONSource = ({ id, children, onPress, ...rest }: MockSourceProps) => (
  // @ts-expect-error Mock View encaminha onPress com features em testes RNTL
  <View testID={id ?? 'maplibre-geojson-source'} onPress={onPress} {...rest}>
    {children}
  </View>
);

export const ShapeSource = GeoJSONSource;

export const Layer = ({ id, ...rest }: { id?: string } & ViewProps) => (
  <View testID={id ?? 'maplibre-layer'} {...rest} />
);

export const CircleLayer = Layer;
export const SymbolLayer = Layer;
export const LineLayer = Layer;
export const UserLocation = () => <View testID="maplibre-user-location" />;
export const NativeUserLocation = UserLocation;
