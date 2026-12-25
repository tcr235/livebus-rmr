import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Navigation, Star } from 'lucide-react-native';

import type { Arrival } from '@/domain/models/transit';
import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { buildArrivalSpokenLabel } from '@/domain/accessibility/spokenLabels';
import { useFontScale } from '@/theme/useFontScale';
import { useTheme } from '@/theme/useTheme';

interface ArrivalCardProps {
  arrival: Arrival;
  isFavoriteRoute: boolean;
  testIdSuffix?: string;
  onToggleFavoriteRoute: (routeId: string) => void;
  onTrackBus: (arrival: Arrival) => void;
  onOpenLineDetails?: (arrival: Arrival) => void;
}

function formatCountdown(etaSeconds: number): string {
  if (etaSeconds < 60) {
    return 'agora';
  }
  const mins = Math.round(etaSeconds / 60);
  return `${mins} min`;
}

export function ArrivalCard({
  arrival,
  isFavoriteRoute,
  testIdSuffix = '',
  onToggleFavoriteRoute,
  onTrackBus,
  onOpenLineDetails,
}: ArrivalCardProps) {
  const theme = useTheme();
  const font = useFontScale();
  const fs = { maxFontSizeMultiplier: font.maxFontSizeMultiplier };
  const spokenLabel = buildArrivalSpokenLabel({
    routeShortName: arrival.routeShortName,
    etaSeconds: arrival.etaSeconds,
    source: 'estimated',
    tripHeadsign: arrival.tripHeadsign,
  });
  const isImminent = arrival.etaSeconds <= 180;
  const isBrt = arrival.routeLongName.toUpperCase().includes('BRT');

  const styles = useMemo(
    () =>
      StyleSheet.create({
        card: {
          backgroundColor: theme.surface.card,
          borderRadius: radii.md,
          borderWidth: 1,
          borderColor: theme.surface.border,
          padding: spacing.md,
          gap: spacing.sm,
          ...elevation.card,
        },
        topRow: {
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: spacing.md,
        },
        lineBadge: {
          minWidth: 56,
          paddingHorizontal: spacing.sm,
          paddingVertical: spacing.xs + 2,
          borderRadius: radii.sm,
          backgroundColor: isBrt ? theme.lineBadge.brtBg : theme.lineBadge.defaultBg,
          alignItems: 'center',
          justifyContent: 'center',
        },
        lineBadgeText: {
          color: theme.lineBadge.defaultText,
          fontSize: typography.sizes.body,
          fontWeight: '800',
          ...typography.tabularNums,
        },
        infoCol: {
          flex: 1,
          minWidth: 120,
          gap: 2,
        },
        routeName: {
          fontSize: typography.sizes.subtitle,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        headsign: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
        },
        etaCol: {
          alignItems: 'flex-end',
          minWidth: 68,
        },
        countdown: {
          fontSize: typography.sizes.countdown,
          fontWeight: '800',
          color: isImminent ? theme.traffic.fluid : theme.surface.textPrimary,
          ...typography.tabularNums,
        },
        scheduled: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
          ...typography.tabularNums,
        },
        actionsRow: {
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
          paddingTop: spacing.xs,
          borderTopWidth: 1,
          borderTopColor: theme.surface.border,
        },
        favBtn: {
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: font.minHeight(touchTargetMin - 6),
          paddingHorizontal: spacing.sm,
          gap: spacing.xs,
        },
        favLabel: {
          fontSize: typography.sizes.caption,
          fontWeight: '600',
          color: theme.surface.textSecondary,
        },
        trackBtn: {
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: font.minHeight(touchTargetMin - 6),
          paddingHorizontal: spacing.md,
          borderRadius: radii.pill,
          backgroundColor: theme.accent.primarySoft,
          gap: spacing.xs,
        },
        trackLabel: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.accent.primary,
        },
      }),
    [font, isBrt, isImminent, theme]
  );

  return (
    <View style={styles.card} testID={`arrival-card-${arrival.routeShortName}${testIdSuffix}`}>
      <View
        style={styles.topRow}
        accessible
        accessibilityRole="text"
        accessibilityLabel={spokenLabel}
      >
        {onOpenLineDetails ? (
          <Pressable
            testID={`line-details-open-${arrival.routeShortName}${testIdSuffix}`}
            style={styles.lineBadge}
            onPress={() => onOpenLineDetails(arrival)}
            accessibilityRole="button"
            accessibilityLabel={`Abrir ficha da linha ${arrival.routeShortName}`}
          >
            <Text {...fs} style={styles.lineBadgeText}>{arrival.routeShortName}</Text>
          </Pressable>
        ) : (
          <View style={styles.lineBadge}>
            <Text {...fs} style={styles.lineBadgeText}>{arrival.routeShortName}</Text>
          </View>
        )}

        <View style={styles.infoCol}>
          <Text {...fs} style={styles.routeName} numberOfLines={font.lines(1)}>
            {arrival.routeLongName}
          </Text>
          <Text {...fs} style={styles.headsign} numberOfLines={font.lines(1)}>
            Sentido {arrival.tripHeadsign}
          </Text>
        </View>

        <View style={styles.etaCol}>
          <Text {...fs} style={styles.countdown}>
            {arrival.etaSeconds < 60 ? 'agora' : `em ${formatCountdown(arrival.etaSeconds)}`}
          </Text>
          <Text {...fs} style={styles.scheduled}>{arrival.scheduledTime}</Text>
        </View>
      </View>

      <View style={styles.actionsRow}>
        <Pressable
          testID={`line-favorite-button-${arrival.routeShortName}${testIdSuffix}`}
          style={styles.favBtn}
          onPress={() => onToggleFavoriteRoute(arrival.routeId)}
          accessibilityRole="switch"
          accessibilityState={{ checked: isFavoriteRoute }}
          accessibilityLabel={`Favoritar linha ${arrival.routeShortName}`}
        >
          <Star
            size={18}
            color={isFavoriteRoute ? theme.favorite.active : theme.favorite.inactive}
            fill={isFavoriteRoute ? theme.favorite.active : 'transparent'}
          />
          <Text {...fs} style={styles.favLabel}>
            {isFavoriteRoute ? 'Linha favorita' : 'Favoritar linha'}
          </Text>
        </Pressable>

        <Pressable
          testID={`track-bus-button-${arrival.routeShortName}${testIdSuffix}`}
          style={styles.trackBtn}
          onPress={() => onTrackBus(arrival)}
          accessibilityRole="button"
          accessibilityLabel={`Acompanhar ônibus da linha ${arrival.routeShortName}`}
          accessibilityHint="Ativa o Modo Foco com a posição estimada deste ônibus"
        >
          <Navigation size={16} color={theme.accent.primary} />
          <Text {...fs} style={styles.trackLabel}>Acompanhar ônibus</Text>
        </Pressable>
      </View>
    </View>
  );
}
