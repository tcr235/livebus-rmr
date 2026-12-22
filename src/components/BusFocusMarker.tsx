import React, { useEffect, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { Bus } from 'lucide-react-native';

import { buildBusMarkerViewModel } from '@/domain/geo/busMarker';
import type { TrackedBus } from '@/domain/models/transit';
import { elevation, radii, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface BusFocusMarkerProps {
  bus: TrackedBus;
}

const PUCK_SIZE = 32;
const HALO_SIZE = 44;
const POINTER_ORBIT_SIZE = 48;

export function BusFocusMarker({ bus }: BusFocusMarkerProps) {
  const theme = useTheme();
  const vm = useMemo(() => buildBusMarkerViewModel(bus), [bus]);

  const pulse = useSharedValue(0);

  useEffect(() => {
    pulse.value = 0;
    pulse.value = withRepeat(
      withTiming(1, {
        duration: 1800,
        easing: Easing.out(Easing.cubic),
      }),
      -1,
      false
    );
  }, [pulse]);

  const haloAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 0.8 + pulse.value * 0.85 }],
    opacity: (1 - pulse.value) * 0.42,
  }));

  const styles = useMemo(
    () =>
      StyleSheet.create({
        root: {
          alignItems: 'center',
          justifyContent: 'center',
          width: 68,
        },
        badge: {
          marginBottom: 4,
          paddingHorizontal: 7,
          paddingVertical: 2,
          borderRadius: radii.pill,
          backgroundColor: theme.busMarker.badgeBg,
          borderWidth: 1.5,
          borderColor: theme.busMarker.puckBorder,
          ...elevation.card,
        },
        badgeText: {
          fontSize: typography.sizes.caption,
          fontWeight: '800',
          color: theme.busMarker.badgeText,
          lineHeight: 14,
          ...typography.tabularNums,
        },
        puckStage: {
          width: POINTER_ORBIT_SIZE,
          height: POINTER_ORBIT_SIZE,
          alignItems: 'center',
          justifyContent: 'center',
        },
        halo: {
          position: 'absolute',
          width: HALO_SIZE,
          height: HALO_SIZE,
          borderRadius: radii.pill,
          backgroundColor: theme.busMarker.halo,
        },
        pointerOrbit: {
          position: 'absolute',
          width: POINTER_ORBIT_SIZE,
          height: POINTER_ORBIT_SIZE,
          alignItems: 'center',
          justifyContent: 'flex-start',
        },
        pointerConeOuter: {
          width: 0,
          height: 0,
          borderLeftWidth: 7,
          borderRightWidth: 7,
          borderBottomWidth: 11,
          borderLeftColor: 'transparent',
          borderRightColor: 'transparent',
          borderBottomColor: theme.busMarker.puckBorder,
          alignItems: 'center',
          marginTop: 0,
        },
        pointerConeInner: {
          width: 0,
          height: 0,
          borderLeftWidth: 5,
          borderRightWidth: 5,
          borderBottomWidth: 8,
          borderLeftColor: 'transparent',
          borderRightColor: 'transparent',
          borderBottomColor: vm.isRealtime ? theme.traffic.fluid : theme.busMarker.cone,
          marginTop: 2.5,
        },
        puck: {
          width: PUCK_SIZE,
          height: PUCK_SIZE,
          borderRadius: radii.pill,
          backgroundColor: vm.isRealtime ? theme.traffic.fluid : theme.busMarker.puckBg,
          borderWidth: 2.5,
          borderColor: theme.busMarker.puckBorder,
          alignItems: 'center',
          justifyContent: 'center',
          ...elevation.floating,
        },
      }),
    [theme, vm.isRealtime]
  );

  return (
    <View style={styles.root} pointerEvents="none" testID={`bus-marker-${vm.tripId}`}>
      <View style={styles.badge} testID={`bus-marker-badge-${vm.tripId}`}>
        <Text style={styles.badgeText} numberOfLines={1}>
          {vm.label}
        </Text>
      </View>

      <View style={styles.puckStage}>
        <Animated.View style={[styles.halo, haloAnimatedStyle]} />

        <View
          testID={`bus-marker-pointer-${vm.tripId}`}
          style={[
            styles.pointerOrbit,
            { transform: [{ rotate: `${vm.pointerRotationDegrees}deg` }] },
          ]}
        >
          <View style={styles.pointerConeOuter}>
            <View style={styles.pointerConeInner} />
          </View>
        </View>

        <View style={styles.puck} testID={`bus-marker-puck-${vm.tripId}`}>
          <Bus size={16} color="#FFFFFF" strokeWidth={2.4} />
        </View>
      </View>
    </View>
  );
}
