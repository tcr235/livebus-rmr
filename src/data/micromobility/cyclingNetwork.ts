import type { CyclingSegmentKind } from '@/domain/models/micromobility';

import rawCyclingNetwork from './cyclingNetwork.json';

export interface CyclingNetworkProperties {
  kind: CyclingSegmentKind;
  name: string;
}

export const RMR_CYCLING_NETWORK_GEOJSON =
  rawCyclingNetwork as unknown as GeoJSON.FeatureCollection<
    GeoJSON.LineString,
    CyclingNetworkProperties
  >;
