import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Footprints, MapPin, Navigation, Star } from 'lucide-react-native';

import type { Stop } from '@/domain/models/transit';
import {
  formatEtaShort,
  formatWalkDurationShort,
  type NearbyDepartureGroup,
} from '@/domain/nearby/nearbyDepartures';
import { formatWalkDistance } from '@/domain/routing/walking';
import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface NearbyDepartureCardProps {
  group: NearbyDepartureGroup;
  index: number;
  testIdSuffix?: string;
  onToggleFavoriteRoute: (routeId: string) => void;
  onTrackGroup: (group: NearbyDepartureGroup) => void;
  onSelectStop?: (stop: Stop) => void;
}

export function NearbyDepartureCard({
  group,
  index,
  testIdSuffix = '',
  onToggleFavoriteRoute,
  onTrackGroup,
  onSelectStop,
}: NearbyDepartureCardProps) {
  const theme = useTheme();
  const { primary, subsequentDepartures } = group;
  const { slack } = primary;

  const isBrt = group.routeLongName.toUpperCase().includes('BRT');
  const isImminent = slack.canCatch && primary.arrival.etaSeconds <= 180;

  const slackColors =
    slack.urgency === 'leave_in' || slack.urgency === 'leave_now'
      ? { bg: theme.traffic.fluidSoft, fg: theme.traffic.fluid }
      : slack.urgency === 'tight'
        ? { bg: theme.traffic.moderateSoft, fg: theme.traffic.moderate }
        : { bg: theme.traffic.intenseSoft, fg: theme.traffic.intense };

  const slackText =
    slack.urgency === 'leave_in' || slack.urgency === 'leave_now'
      ? `${slack.leaveLabel} · ${slack.statusLabel}`
      : slack.leaveLabel;

  const subsequentText = subsequentDepartures.map((d) => d.arrival.scheduledTime).join(' · ');

  const styles = useMemo(
    () =>
      StyleSheet.create({
        card: {
          backgroundColor: theme.surface.card,
          borderRadius: radii.md,
          borderWidth: 1,
          borderColor: group.isFavoriteRoute ? theme.favorite.active : theme.surface.border,
          padding: spacing.md,
          gap: spacing.sm,
          ...elevation.card,
        },
        topRow: {
          flexDirection: 'row',
          alignItems: 'flex-start',
          gap: spacing.md,
        },
        badgeCol: {
          alignItems: 'center',
          gap: 4,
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
        favBadgeRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 2,
        },
        favBadgeText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.favorite.active,
        },
        infoCol: {
          flex: 1,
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
        stopMetaBtn: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          marginTop: 2,
        },
        stopMetaText: {
          flex: 1,
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
          ...typography.tabularNums,
        },
        etaCol: {
          alignItems: 'flex-end',
          minWidth: 70,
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
        subsequent: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textMuted,
          ...typography.tabularNums,
          marginTop: 2,
        },
        footerRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
          paddingTop: spacing.xs,
          borderTopWidth: 1,
          borderTopColor: theme.surface.border,
          flexWrap: 'wrap',
        },
        leavePill: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
          paddingHorizontal: spacing.sm,
          paddingVertical: spacing.xs,
          borderRadius: radii.pill,
          backgroundColor: slackColors.bg,
        },
        leaveText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: slackColors.fg,
          ...typography.tabularNums,
        },
        actionsRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
          marginLeft: 'auto',
        },
        favBtn: {
          minWidth: touchTargetMin - 4,
          minHeight: touchTargetMin - 6,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: radii.pill,
          backgroundColor: theme.surface.subtle,
        },
        trackBtn: {
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: touchTargetMin - 6,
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
    [group.isFavoriteRoute, isBrt, isImminent, slackColors.bg, slackColors.fg, theme]
  );

  return (
    <View style={styles.card} testID={`nearby-group-card-${index}`}>
      <View style={styles.topRow}>
        <View style={styles.badgeCol}>
          <View style={styles.lineBadge}>
            <Text style={styles.lineBadgeText}>{group.routeShortName}</Text>
          </View>
          {group.isFavoriteRoute ? (
            <View style={styles.favBadgeRow} testID={`nearby-favorite-indicator-${index}`}>
              <Star size={12} color={theme.favorite.active} fill={theme.favorite.active} />
              <Text style={styles.favBadgeText}>Fav</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.infoCol}>
          <Text style={styles.routeName} numberOfLines={1}>
            {group.routeLongName}
          </Text>
          <Text style={styles.headsign} numberOfLines={1}>
            Sentido {group.tripHeadsign}
          </Text>
          <Pressable accessibilityRole="button"
            style={styles.stopMetaBtn}
            onPress={() => onSelectStop?.(primary.stop)}
            disabled={!onSelectStop}
            accessibilityLabel={`Abrir parada ${primary.stop.stopName}`}
          >
            <MapPin size={13} color={theme.surface.textSecondary} />
            <Text style={styles.stopMetaText} numberOfLines={1}>
              {primary.stop.stopName} · {formatWalkDistance(primary.walkDistanceMeters)} ·{' '}
              {formatWalkDurationShort(primary.walkDurationSeconds)}
            </Text>
          </Pressable>
        </View>

        <View style={styles.etaCol}>
          <Text style={styles.countdown}>
            {primary.arrival.etaSeconds < 60
              ? 'agora'
              : `em ${formatEtaShort(primary.arrival.etaSeconds)}`}
          </Text>
          <Text style={styles.scheduled}>{primary.arrival.scheduledTime}</Text>
          {subsequentText ? <Text style={styles.subsequent}>{subsequentText}</Text> : null}
        </View>
      </View>

      <View style={styles.footerRow}>
        <View style={styles.leavePill} testID={`nearby-leave-indicator-${index}`}>
          <Footprints size={13} color={slackColors.fg} />
          <Text style={styles.leaveText}>{slackText}</Text>
        </View>

        <View style={styles.actionsRow}>
          <Pressable accessibilityRole="button"
            testID={`nearby-favorite-button-${group.routeShortName}${testIdSuffix}`}
            style={styles.favBtn}
            onPress={() => onToggleFavoriteRoute(group.routeId)}
            accessibilityLabel={
              group.isFavoriteRoute
                ? `Remover linha ${group.routeShortName} dos favoritos`
                : `Favoritar linha ${group.routeShortName}`
            }
          >
            <Star
              size={18}
              color={group.isFavoriteRoute ? theme.favorite.active : theme.favorite.inactive}
              fill={group.isFavoriteRoute ? theme.favorite.active : 'transparent'}
            />
          </Pressable>

          <Pressable accessibilityRole="button"
            testID={`nearby-track-button-${group.routeShortName}${testIdSuffix}`}
            style={styles.trackBtn}
            onPress={() => onTrackGroup(group)}
            accessibilityLabel={`Acompanhar ônibus da linha ${group.routeShortName}`}
          >
            <Navigation size={15} color={theme.accent.primary} />
            <Text style={styles.trackLabel}>Acompanhar</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}
