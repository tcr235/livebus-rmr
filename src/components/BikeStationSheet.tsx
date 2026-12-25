import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Bike, CornerUpRight, ParkingSquare, WifiOff, X } from 'lucide-react-native';

import { haversineDistanceMeters } from '@/domain/geo/haversine';
import type { BikeStation } from '@/domain/models/micromobility';
import { formatWalkDistance } from '@/domain/routing/walking';
import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface BikeStationSheetProps {
  station: BikeStation | null;
  userLocation: { lat: number; lon: number } | null;
  bottomInset: number;
  onPlanRouteToStation: (station: BikeStation) => void;
  onClose: () => void;
}

function formatUpdatedClock(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'America/Recife',
    });
  } catch {
    return '';
  }
}

export function BikeStationSheet({
  station,
  userLocation,
  bottomInset,
  onPlanRouteToStation,
  onClose,
}: BikeStationSheetProps) {
  const theme = useTheme();

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          position: 'absolute',
          left: spacing.lg,
          right: spacing.lg,
          bottom: Math.max(bottomInset, spacing.md) + spacing.sm,
          backgroundColor: theme.surface.card,
          borderRadius: radii.lg,
          borderWidth: 1,
          borderColor: theme.surface.border,
          padding: spacing.md,
          gap: spacing.sm,
          zIndex: 29,
          ...elevation.hud,
        },
        headerRow: {
          flexDirection: 'row',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: spacing.sm,
        },
        titleGroup: {
          flex: 1,
          gap: 2,
        },
        titleRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
        },
        title: {
          fontSize: typography.sizes.subtitle,
          fontWeight: '800',
          color: theme.surface.textPrimary,
          flex: 1,
        },
        address: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
        },
        closeBtn: {
          minWidth: 40,
          minHeight: 40,
          borderRadius: radii.pill,
          backgroundColor: theme.surface.subtle,
          alignItems: 'center',
          justifyContent: 'center',
        },
        offlineBadge: {
          flexDirection: 'row',
          alignItems: 'center',
          alignSelf: 'flex-start',
          gap: 4,
          paddingHorizontal: spacing.sm,
          paddingVertical: 3,
          borderRadius: radii.pill,
          backgroundColor: theme.traffic.moderateSoft,
        },
        offlineText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.traffic.moderate,
          ...typography.tabularNums,
        },
        metricsRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
        },
        metricCard: {
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
          backgroundColor: theme.surface.subtle,
          borderRadius: radii.md,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          borderWidth: 1,
          borderColor: theme.surface.border,
        },
        metricValue: {
          fontSize: typography.sizes.title,
          fontWeight: '800',
          color: theme.surface.textPrimary,
          ...typography.tabularNums,
        },
        metricLabel: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
        },
        actionBtn: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: touchTargetMin,
          borderRadius: radii.pill,
          backgroundColor: theme.accent.primary,
          gap: spacing.xs,
        },
        actionText: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.accent.primaryText,
        },
      }),
    [bottomInset, theme]
  );

  if (!station) {
    return null;
  }

  const distMeters = userLocation
    ? haversineDistanceMeters(userLocation.lat, userLocation.lon, station.lat, station.lon)
    : null;

  return (
    <View style={styles.container} testID="bike-station-sheet">
      <View style={styles.headerRow}>
        <View style={styles.titleGroup}>
          <View style={styles.titleRow}>
            <Bike size={18} color={theme.micromobility.bike} />
            <Text style={styles.title} testID="bike-station-title" numberOfLines={2}>
              {station.name}
            </Text>
          </View>
          <Text style={styles.address} numberOfLines={2}>
            {station.address}
            {distMeters !== null ? ` · ${formatWalkDistance(distMeters)} de você` : ''}
          </Text>
        </View>
        <Pressable accessibilityRole="button"
          testID="bike-station-close-button"
          style={styles.closeBtn}
          onPress={onClose}
          accessibilityLabel="Fechar detalhes da estação Bike PE"
        >
          <X size={18} color={theme.surface.textPrimary} />
        </Pressable>
      </View>

      {!station.isRealtime ? (
        <View style={styles.offlineBadge} testID="bike-station-offline-badge">
          <WifiOff size={12} color={theme.traffic.moderate} />
          <Text style={styles.offlineText}>
            Offline · última atualização {formatUpdatedClock(station.lastUpdated)}
          </Text>
        </View>
      ) : null}

      <View style={styles.metricsRow}>
        <View style={styles.metricCard}>
          <Bike size={18} color={station.freeBikes > 0 ? theme.micromobility.bike : theme.micromobility.bikeEmpty} />
          <View>
            <Text style={styles.metricValue} testID="bike-station-free-bikes">
              {station.freeBikes}
            </Text>
            <Text style={styles.metricLabel}>Bikes disponíveis</Text>
          </View>
        </View>

        <View style={styles.metricCard}>
          <ParkingSquare size={18} color={theme.accent.primary} />
          <View>
            <Text style={styles.metricValue} testID="bike-station-empty-slots">
              {station.emptySlots}
            </Text>
            <Text style={styles.metricLabel}>Vagas livres</Text>
          </View>
        </View>
      </View>

      <Pressable accessibilityRole="button"
        testID="bike-station-route-button"
        style={styles.actionBtn}
        onPress={() => onPlanRouteToStation(station)}
      >
        <CornerUpRight size={18} color={theme.accent.primaryText} />
        <Text style={styles.actionText}>Traçar rota até aqui</Text>
      </Pressable>
    </View>
  );
}
