import React, { useMemo } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { Clock, LocateFixed, MapPin, RefreshCw, X } from 'lucide-react-native';

import type { Stop } from '@/domain/models/transit';
import {
  NEARBY_RADIUS_OPTIONS,
  type NearbyAnchor,
  type NearbyDepartureGroup,
} from '@/domain/nearby/nearbyDepartures';
import { radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { NearbyDepartureCard } from './NearbyDepartureCard';

export interface NearbyDeparturesSheetProps {
  visible: boolean;
  isLoading: boolean;
  error: string | null;
  anchor: NearbyAnchor | null;
  hasUserLocation: boolean;
  radiusMeters: number;
  nearbyStopCount: number;
  groups: NearbyDepartureGroup[];
  onChangeRadius: (radiusMeters: number) => void;
  onToggleAnchor: () => void;
  onRefresh: () => void;
  onToggleFavoriteRoute: (routeId: string) => void;
  onTrackGroup: (group: NearbyDepartureGroup) => void;
  onSelectStop: (stop: Stop) => void;
  onClose: () => void;
}

export function NearbyDeparturesSheet({
  visible,
  isLoading,
  error,
  anchor,
  hasUserLocation,
  radiusMeters,
  nearbyStopCount,
  groups,
  onChangeRadius,
  onToggleAnchor,
  onRefresh,
  onToggleFavoriteRoute,
  onTrackGroup,
  onSelectStop,
  onClose,
}: NearbyDeparturesSheetProps) {
  const theme = useTheme();
  const snapPoints = useMemo(() => ['42%', '72%', '92%'], []);

  const anchorLabel = anchor?.source === 'gps' ? 'Sua localização' : 'Centro do mapa';
  const stopCountLabel =
    nearbyStopCount === 1 ? '1 parada' : `${nearbyStopCount} paradas`;

  const styles = useMemo(
    () =>
      StyleSheet.create({
        sheetBackground: {
          backgroundColor: theme.surface.card,
          borderTopLeftRadius: radii.lg,
          borderTopRightRadius: radii.lg,
          borderTopWidth: 1,
          borderColor: theme.surface.border,
        },
        handleIndicator: {
          backgroundColor: theme.surface.textMuted,
          width: 40,
        },
        header: {
          paddingHorizontal: spacing.lg,
          paddingBottom: spacing.sm,
          borderBottomWidth: 1,
          borderBottomColor: theme.surface.border,
          gap: spacing.sm,
        },
        headerTop: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        },
        titleCol: {
          flex: 1,
          gap: 2,
        },
        titleRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
        },
        title: {
          fontSize: typography.sizes.title,
          fontWeight: '800',
          color: theme.surface.textPrimary,
        },
        subtitle: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
          ...typography.tabularNums,
        },
        headerActions: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
        },
        iconBtn: {
          width: touchTargetMin - 4,
          height: touchTargetMin - 4,
          borderRadius: radii.pill,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.surface.subtle,
        },
        chipsRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
          paddingVertical: 2,
        },
        chip: {
          minHeight: 36,
          paddingHorizontal: spacing.md,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: theme.surface.border,
          backgroundColor: theme.surface.subtle,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 4,
        },
        chipActive: {
          borderColor: theme.accent.primary,
          backgroundColor: theme.accent.primarySoft,
        },
        chipText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.surface.textSecondary,
          ...typography.tabularNums,
        },
        chipTextActive: {
          color: theme.accent.primary,
        },
        bodyContent: {
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.md,
          paddingBottom: spacing.xl * 2,
          gap: spacing.md,
        },
        centeredBox: {
          backgroundColor: theme.surface.subtle,
          borderRadius: radii.md,
          padding: spacing.lg,
          alignItems: 'center',
          gap: spacing.sm,
        },
        emptyTitle: {
          fontSize: typography.sizes.subtitle,
          fontWeight: '700',
          color: theme.surface.textPrimary,
          textAlign: 'center',
        },
        emptyText: {
          fontSize: typography.sizes.body,
          color: theme.surface.textSecondary,
          textAlign: 'center',
        },
        actionBtn: {
          minHeight: touchTargetMin,
          paddingHorizontal: spacing.lg,
          borderRadius: radii.pill,
          backgroundColor: theme.accent.primary,
          alignItems: 'center',
          justifyContent: 'center',
        },
        actionBtnText: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.accent.primaryText,
        },
      }),
    [theme]
  );

  if (!visible) {
    return null;
  }

  return (
    <BottomSheet
      index={1}
      snapPoints={snapPoints}
      enablePanDownToClose
      onClose={onClose}
      backgroundStyle={styles.sheetBackground}
      handleIndicatorStyle={styles.handleIndicator}
    >
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <View style={styles.titleCol}>
            <View style={styles.titleRow}>
              <Clock size={18} color={theme.accent.primary} />
              <Text testID="nearby-sheet-title" style={styles.title}>
                Partidas perto de mim
              </Text>
            </View>
            <Text testID="nearby-sheet-subtitle" style={styles.subtitle}>
              {anchorLabel} · {stopCountLabel} em {radiusMeters} m
            </Text>
          </View>

          <View style={styles.headerActions}>
            <Pressable accessibilityRole="button"
              testID="nearby-refresh-button"
              style={styles.iconBtn}
              onPress={onRefresh}
              accessibilityLabel="Atualizar partidas próximas"
            >
              <RefreshCw size={18} color={theme.surface.textPrimary} />
            </Pressable>

            <Pressable accessibilityRole="button"
              testID="nearby-sheet-close-button"
              style={styles.iconBtn}
              onPress={onClose}
              accessibilityLabel="Fechar partidas perto de mim"
            >
              <X size={20} color={theme.surface.textPrimary} />
            </Pressable>
          </View>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.chipsRow}>
            {NEARBY_RADIUS_OPTIONS.map((radius) => {
              const selected = radiusMeters === radius;
              return (
                <Pressable
                  key={radius}
                  testID={`nearby-radius-chip-${radius}`}
                  style={[styles.chip, selected && styles.chipActive]}
                  onPress={() => onChangeRadius(radius)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`Raio de ${radius} metros`}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextActive]}>
                    {radius} m
                  </Text>
                </Pressable>
              );
            })}

            {hasUserLocation ? (
              <Pressable
                testID="nearby-anchor-toggle"
                style={[styles.chip, anchor?.source === 'gps' && styles.chipActive]}
                onPress={onToggleAnchor}
                accessibilityRole="button"
                accessibilityLabel={
                  anchor?.source === 'gps'
                    ? 'Alternar para centro do mapa'
                    : 'Alternar para sua localização'
                }
              >
                {anchor?.source === 'gps' ? (
                  <LocateFixed size={13} color={theme.accent.primary} />
                ) : (
                  <MapPin size={13} color={theme.surface.textSecondary} />
                )}
                <Text
                  style={[
                    styles.chipText,
                    anchor?.source === 'gps' && styles.chipTextActive,
                  ]}
                >
                  {anchor?.source === 'gps' ? 'GPS' : 'Centro do mapa'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </ScrollView>
      </View>

      <BottomSheetScrollView contentContainerStyle={styles.bodyContent}>
        {isLoading ? (
          <View style={styles.centeredBox} testID="nearby-loading">
            <ActivityIndicator size="small" color={theme.accent.primary} />
            <Text style={styles.emptyText}>Buscando partidas num raio de {radiusMeters} m...</Text>
          </View>
        ) : error ? (
          <View style={styles.centeredBox} testID="nearby-error-state">
            <Text style={styles.emptyTitle}>Não foi possível carregar</Text>
            <Text style={styles.emptyText}>{error}</Text>
            <Pressable accessibilityRole="button" style={styles.actionBtn} onPress={onRefresh}>
              <Text style={styles.actionBtnText}>Tentar novamente</Text>
            </Pressable>
          </View>
        ) : groups.length === 0 ? (
          <View style={styles.centeredBox} testID="nearby-empty-state">
            <Text style={styles.emptyTitle}>
              {nearbyStopCount === 0
                ? 'Nenhuma parada encontrada nesse raio'
                : 'Sem partidas nos próximos 90 min'}
            </Text>
            <Text style={styles.emptyText}>
              {nearbyStopCount === 0
                ? 'Mova o mapa ou amplie o raio de busca para ver opções próximas.'
                : 'As paradas próximas não têm viagens programadas para este horário.'}
            </Text>
            {nearbyStopCount === 0 && radiusMeters < 800 ? (
              <Pressable accessibilityRole="button"
                testID="nearby-expand-radius-button"
                style={styles.actionBtn}
                onPress={() => onChangeRadius(800)}
              >
                <Text style={styles.actionBtnText}>Ampliar para 800 m</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          (() => {
            const seenByRoute = new Map<string, number>();
            return groups.map((group, idx) => {
              const count = seenByRoute.get(group.routeShortName) ?? 0;
              seenByRoute.set(group.routeShortName, count + 1);
              const suffix = count === 0 ? '' : `-${count}`;
              return (
                <NearbyDepartureCard
                  key={group.groupKey}
                  group={group}
                  index={idx}
                  testIdSuffix={suffix}
                  onToggleFavoriteRoute={onToggleFavoriteRoute}
                  onTrackGroup={onTrackGroup}
                  onSelectStop={onSelectStop}
                />
              );
            });
          })()
        )}
      </BottomSheetScrollView>
    </BottomSheet>
  );
}
