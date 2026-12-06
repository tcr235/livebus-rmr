import React, { useMemo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { ArrowLeft, Bus, Footprints, Navigation, X } from 'lucide-react-native';

import type { BusLeg, PlannedItinerary, RouteHighlightTag } from '@/domain/routing/types';
import { formatWalkDistance } from '@/domain/routing/walking';
import { radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface RouteResultsSheetProps {
  visible: boolean;
  isPlanning: boolean;
  hasSearched: boolean;
  maxWalkKm: number | null;
  itineraries: PlannedItinerary[];
  selectedItinerary: PlannedItinerary | null;
  error: string | null;
  onSelectItinerary: (itinerary: PlannedItinerary) => void;
  onBackToList: () => void;
  onIncreaseWalkLimit: () => void;
  onCloseRoute: () => void;
}

const HIGHLIGHT_LABELS: Record<RouteHighlightTag, string> = {
  fastest: 'Mais rápida',
  fewest_buses: 'Menos ônibus',
  direct: 'Direto',
  single_fare: '1 passagem',
};

function formatDurationMinutes(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  return `${mins} min`;
}

export function RouteResultsSheet({
  visible,
  isPlanning,
  hasSearched,
  maxWalkKm,
  itineraries,
  selectedItinerary,
  error,
  onSelectItinerary,
  onBackToList,
  onIncreaseWalkLimit,
  onCloseRoute,
}: RouteResultsSheetProps) {
  const theme = useTheme();
  const snapPoints = useMemo(() => ['28%', '56%', '88%'], []);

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
        content: {
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.xs,
          paddingBottom: spacing.xl * 2,
          gap: spacing.md,
        },
        sectionTitle: {
          fontSize: typography.sizes.subtitle,
          fontWeight: '800',
          color: theme.surface.textPrimary,
        },
        card: {
          backgroundColor: theme.surface.card,
          borderRadius: radii.md,
          borderWidth: 1,
          borderColor: theme.surface.border,
          padding: spacing.md,
          gap: spacing.sm,
        },
        cardTopRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        },
        durationText: {
          fontSize: typography.sizes.title,
          fontWeight: '800',
          color: theme.surface.textPrimary,
          ...typography.tabularNums,
        },
        timeRangeText: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
          ...typography.tabularNums,
        },
        walkSummary: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
        },
        walkText: {
          fontSize: typography.sizes.caption,
          fontWeight: '600',
          color: theme.surface.textSecondary,
          ...typography.tabularNums,
        },
        linesRow: {
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: spacing.xs,
        },
        linePill: {
          paddingHorizontal: spacing.sm,
          paddingVertical: 3,
          borderRadius: radii.sm,
          backgroundColor: theme.lineBadge.defaultBg,
        },
        linePillText: {
          fontSize: typography.sizes.caption,
          fontWeight: '800',
          color: theme.lineBadge.defaultText,
          ...typography.tabularNums,
        },
        badgeRow: {
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: spacing.xs,
        },
        fareBadge: {
          paddingHorizontal: spacing.sm,
          paddingVertical: 4,
          borderRadius: radii.pill,
        },
        fareText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
        },
        highlightPill: {
          paddingHorizontal: spacing.sm,
          paddingVertical: 3,
          borderRadius: radii.pill,
          backgroundColor: theme.surface.subtle,
        },
        highlightText: {
          fontSize: typography.sizes.caption,
          fontWeight: '600',
          color: theme.surface.textSecondary,
        },
        emptyBox: {
          backgroundColor: theme.surface.subtle,
          borderRadius: radii.md,
          padding: spacing.lg,
          gap: spacing.sm,
          alignItems: 'center',
        },
        emptyText: {
          fontSize: typography.sizes.body,
          color: theme.surface.textSecondary,
          textAlign: 'center',
        },
        increaseBtn: {
          minHeight: touchTargetMin - 6,
          paddingHorizontal: spacing.lg,
          borderRadius: radii.pill,
          backgroundColor: theme.accent.primary,
          alignItems: 'center',
          justifyContent: 'center',
        },
        increaseBtnText: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.accent.primaryText,
        },
        detailHeaderRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        },
        backBtn: {
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: touchTargetMin - 6,
          paddingHorizontal: spacing.md,
          borderRadius: radii.pill,
          backgroundColor: theme.surface.subtle,
          gap: spacing.xs,
        },
        backBtnText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        closeRouteBtn: {
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: touchTargetMin - 6,
          paddingHorizontal: spacing.md,
          borderRadius: radii.pill,
          backgroundColor: theme.traffic.intenseSoft,
          gap: spacing.xs,
        },
        closeRouteText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.traffic.intense,
        },
        noteText: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
        },
        noticeBanner: {
          backgroundColor: theme.fareBadge.infoSoft,
          borderRadius: radii.md,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
        },
        noticeBannerText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.fareBadge.info,
        },
        stepCard: {
          flexDirection: 'row',
          alignItems: 'flex-start',
          gap: spacing.sm,
          paddingVertical: spacing.sm,
          borderBottomWidth: 1,
          borderBottomColor: theme.surface.border,
        },
        stepBody: {
          flex: 1,
          gap: 3,
        },
        stepTitle: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        stepSub: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
          ...typography.tabularNums,
        },
      }),
    [theme]
  );

  if (!visible || (!isPlanning && !hasSearched)) {
    return null;
  }

  const getFareStyle = (tone: PlannedItinerary['fareInfo']['badgeTone']) => {
    if (tone === 'success') {
      return { bg: theme.traffic.fluidSoft, fg: theme.traffic.fluid };
    }
    if (tone === 'info') {
      return { bg: theme.fareBadge.infoSoft, fg: theme.fareBadge.info };
    }
    return { bg: theme.traffic.moderateSoft, fg: theme.traffic.moderate };
  };

  return (
    <BottomSheet
      index={selectedItinerary ? 1 : 1}
      snapPoints={snapPoints}
      backgroundStyle={styles.sheetBackground}
      handleIndicatorStyle={styles.handleIndicator}
    >
      <BottomSheetScrollView contentContainerStyle={styles.content}>
        {isPlanning ? (
          <View style={styles.emptyBox} testID="planner-loading">
            <ActivityIndicator size="small" color={theme.accent.primary} />
            <Text style={styles.emptyText}>Calculando melhores rotas de ônibus...</Text>
          </View>
        ) : selectedItinerary ? (
          <View testID="itinerary-detail-view" style={{ gap: spacing.sm }}>
            <View style={styles.detailHeaderRow}>
              <Pressable testID="itinerary-back-button" style={styles.backBtn} onPress={onBackToList}>
                <ArrowLeft size={16} color={theme.surface.textPrimary} />
                <Text style={styles.backBtnText}>Opções</Text>
              </Pressable>

              <Pressable
                testID="itinerary-close-button"
                style={styles.closeRouteBtn}
                onPress={onCloseRoute}
              >
                <X size={16} color={theme.traffic.intense} />
                <Text style={styles.closeRouteText}>Fechar rota</Text>
              </Pressable>
            </View>

            <View style={styles.cardTopRow}>
              <Text style={styles.durationText}>
                {formatDurationMinutes(selectedItinerary.totalDurationSeconds)} ·{' '}
                {selectedItinerary.busCount} {selectedItinerary.busCount === 1 ? 'ônibus' : 'ônibus'}
              </Text>
              <Text style={styles.walkText}>
                {formatWalkDistance(selectedItinerary.totalWalkMeters)} a pé
              </Text>
            </View>

            {(() => {
              const fs = getFareStyle(selectedItinerary.fareInfo.badgeTone);
              return (
                <View style={styles.badgeRow}>
                  <View style={[styles.fareBadge, { backgroundColor: fs.bg }]}>
                    <Text style={[styles.fareText, { color: fs.fg }]}>
                      {selectedItinerary.fareInfo.badgeLabel}
                    </Text>
                  </View>
                </View>
              );
            })()}

            {selectedItinerary.fareInfo.note ? (
              <Text style={styles.noteText}>{selectedItinerary.fareInfo.note}</Text>
            ) : null}

            {selectedItinerary.legs.map((leg, idx) =>
              leg.kind === 'walk' ? (
                <View key={`leg-${idx}`} style={styles.stepCard}>
                  <Footprints size={18} color={theme.walkLine} />
                  <View style={styles.stepBody}>
                    <Text style={styles.stepTitle}>
                      {leg.isInsideTi
                        ? `Integração dentro do terminal até ${leg.toLabel}`
                        : `Caminhar ${formatWalkDistance(leg.distanceMeters)} até ${leg.toLabel}`}
                    </Text>
                    <Text style={styles.stepSub}>
                      ~{formatDurationMinutes(leg.durationSeconds)} de deslocamento
                    </Text>
                  </View>
                </View>
              ) : (
                <View key={`leg-${idx}`} style={styles.stepCard}>
                  <Bus size={18} color={theme.accent.primary} />
                  <View style={styles.stepBody}>
                    <Text style={styles.stepTitle}>
                      Linha {leg.routeShortName} ({leg.directionTag}) · {leg.tripHeadsign}
                    </Text>
                    <Text style={styles.stepSub}>
                      Embarcar em {leg.boardStop.stopName} às {leg.boardTime}
                    </Text>
                    <Text style={styles.stepSub}>
                      Descer em {leg.alightStop.stopName} às {leg.alightTime} ({leg.stopCount}{' '}
                      {leg.stopCount === 1 ? 'parada' : 'paradas'})
                    </Text>
                  </View>
                </View>
              )
            )}
          </View>
        ) : itineraries.length === 0 ? (
          <View style={styles.emptyBox} testID="planner-empty-state">
            <Navigation size={22} color={theme.surface.textMuted} />
            <Text style={styles.emptyText}>
              {error ??
                (maxWalkKm === null
                  ? 'Nenhuma rota de ônibus encontrada entre a origem e o destino selecionados.'
                  : `Nenhuma rota encontrada com até ${String(maxWalkKm).replace('.', ',')} km a pé.`)}
            </Text>
            {maxWalkKm !== null ? (
              <Pressable
                testID="planner-increase-walk-button"
                style={styles.increaseBtn}
                onPress={onIncreaseWalkLimit}
              >
                <Text style={styles.increaseBtnText}>Remover limite de caminhada</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <View style={{ gap: spacing.sm }}>
            {itineraries[0]?.scheduleNotice ? (
              <View style={styles.noticeBanner} testID="planner-next-shift-banner">
                <Text style={styles.noticeBannerText}>{itineraries[0].scheduleNotice}</Text>
              </View>
            ) : null}
            <Text style={styles.sectionTitle}>Rotas sugeridas ({itineraries.length})</Text>
            {itineraries.map((item, idx) => {
              const fs = getFareStyle(item.fareInfo.badgeTone);
              const busLegs = item.legs.filter((l): l is BusLeg => l.kind === 'bus');
              return (
                <Pressable
                  key={item.id}
                  testID={`itinerary-card-${idx}`}
                  style={styles.card}
                  onPress={() => onSelectItinerary(item)}
                >
                  <View style={styles.cardTopRow}>
                    <View>
                      <Text style={styles.durationText}>
                        {formatDurationMinutes(item.totalDurationSeconds)}
                      </Text>
                      <Text style={styles.timeRangeText}>
                        {item.departureTime} → {item.arrivalTime}
                      </Text>
                    </View>

                    <View style={styles.walkSummary}>
                      <Footprints size={14} color={theme.surface.textSecondary} />
                      <Text style={styles.walkText}>
                        {formatWalkDistance(item.totalWalkMeters)} a pé
                      </Text>
                    </View>
                  </View>

                  <View style={styles.linesRow}>
                    {busLegs.map((leg, legIdx) => (
                      <React.Fragment key={`${leg.tripId}-${legIdx}`}>
                        <View style={styles.linePill}>
                          <Text style={styles.linePillText}>{leg.routeShortName}</Text>
                        </View>
                        {legIdx < busLegs.length - 1 ? (
                          <Text style={styles.timeRangeText}>→</Text>
                        ) : null}
                      </React.Fragment>
                    ))}
                  </View>

                  <View style={styles.badgeRow}>
                    <View
                      testID={`itinerary-fare-badge-${idx}`}
                      style={[styles.fareBadge, { backgroundColor: fs.bg }]}
                    >
                      <Text style={[styles.fareText, { color: fs.fg }]}>
                        {item.fareInfo.badgeLabel}
                      </Text>
                    </View>
                    {item.highlights.slice(0, 2).map((tag) => (
                      <View key={tag} style={styles.highlightPill}>
                        <Text style={styles.highlightText}>{HIGHLIGHT_LABELS[tag]}</Text>
                      </View>
                    ))}
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </BottomSheetScrollView>
    </BottomSheet>
  );
}
