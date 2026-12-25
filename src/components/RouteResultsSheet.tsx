import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import {
  ArrowLeft,
  ArrowRightLeft,
  Bell,
  Bike,
  Bus,
  Footprints,
  Navigation,
  Radio,
  Wallet,
  X,
  Zap,
} from 'lucide-react-native';

import {
  categorizeRoutes,
  filterCategorizedRoutes,
  ROUTE_CATEGORY_META,
  ROUTE_CATEGORY_ORDER,
  type RouteCategoryFilter,
  type RouteCategoryKey,
} from '@/domain/routing/categorizeRoutes';
import type { BusLeg, PlannedItinerary } from '@/domain/routing/types';
import { formatWalkDistance } from '@/domain/routing/walking';
import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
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
  onTrackItineraryBus?: (itinerary: PlannedItinerary) => void;
  onOpenLegAlightAlert?: (leg: BusLeg, itinerary: PlannedItinerary) => void;
  onBackToList: () => void;
  onIncreaseWalkLimit: () => void;
  onCloseRoute: () => void;
}

const BASE_FILTER_OPTIONS: { key: RouteCategoryFilter; label: string }[] = [
  { key: 'all', label: 'Todas' },
  ...ROUTE_CATEGORY_ORDER.map((key) => ({
    key,
    label: ROUTE_CATEGORY_META[key].label,
  })),
];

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
  onTrackItineraryBus,
  onOpenLegAlightAlert,
  onBackToList,
  onIncreaseWalkLimit,
  onCloseRoute,
}: RouteResultsSheetProps) {
  const theme = useTheme();
  const snapPoints = useMemo(() => ['28%', '56%', '88%'], []);

  const itinerariesKey = useMemo(() => itineraries.map((i) => i.id).join('|'), [itineraries]);
  const [filterState, setFilterState] = useState<{ key: string; filter: RouteCategoryFilter }>({
    key: '',
    filter: 'all',
  });
  const activeFilter: RouteCategoryFilter =
    filterState.key === itinerariesKey ? filterState.filter : 'all';

  const hasMultimodalBike = useMemo(
    () => itineraries.some((it) => Boolean(it.isMultimodalBike)),
    [itineraries]
  );

  const filterOptions = useMemo(
    () =>
      hasMultimodalBike
        ? [...BASE_FILTER_OPTIONS, { key: 'multimodal_bike' as const, label: 'Ônibus + Bike' }]
        : BASE_FILTER_OPTIONS,
    [hasMultimodalBike]
  );

  const categorized = useMemo(() => categorizeRoutes(itineraries), [itineraries]);
  const filtered = useMemo(
    () => filterCategorizedRoutes(categorized, activeFilter),
    [categorized, activeFilter]
  );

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
        sectionHeaderRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        },
        sectionTitleRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
        },
        sectionTitle: {
          fontSize: typography.sizes.subtitle,
          fontWeight: '800',
          color: theme.surface.textPrimary,
        },
        sectionCount: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.surface.textSecondary,
          ...typography.tabularNums,
        },
        chipsRow: {
          gap: spacing.xs,
          paddingVertical: 2,
        },
        filterChip: {
          minHeight: 36,
          paddingHorizontal: spacing.md,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: theme.surface.border,
          backgroundColor: theme.surface.subtle,
          alignItems: 'center',
          justifyContent: 'center',
        },
        filterChipActive: {
          backgroundColor: theme.accent.primary,
          borderColor: theme.accent.primary,
        },
        filterChipText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        filterChipTextActive: {
          color: theme.accent.primaryText,
        },
        card: {
          backgroundColor: theme.surface.card,
          borderRadius: radii.md,
          borderWidth: 1,
          borderColor: theme.surface.border,
          padding: spacing.md,
          gap: spacing.sm,
          ...elevation.card,
        },
        highlightedCard: {
          borderColor: theme.accent.primary,
          borderWidth: 1.5,
          ...elevation.floating,
        },
        categoryBadgesRow: {
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: spacing.xs,
        },
        categoryBadge: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          paddingHorizontal: spacing.sm,
          paddingVertical: 3,
          borderRadius: radii.pill,
        },
        categoryBadgeText: {
          fontSize: typography.sizes.caption,
          fontWeight: '800',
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
        bikePill: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          paddingHorizontal: spacing.sm,
          paddingVertical: 3,
          borderRadius: radii.sm,
          backgroundColor: theme.micromobility.bikeSoft,
        },
        bikePillText: {
          fontSize: typography.sizes.caption,
          fontWeight: '800',
          color: theme.micromobility.bike,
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
        transferMeta: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
          fontWeight: '600',
          ...typography.tabularNums,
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
        trackBusBtn: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: touchTargetMin - 4,
          borderRadius: radii.pill,
          backgroundColor: theme.accent.primary,
          gap: spacing.xs,
        },
        trackBusBtnText: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.accent.primaryText,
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
        legAlightBtn: {
          flexDirection: 'row',
          alignItems: 'center',
          alignSelf: 'flex-start',
          minHeight: touchTargetMin - 10,
          marginTop: spacing.xs,
          paddingHorizontal: spacing.md,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: theme.accent.primary,
          backgroundColor: theme.accent.primarySoft,
          gap: spacing.xs,
        },
        legAlightBtnText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.accent.primary,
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

  const getCategoryStyle = (category: RouteCategoryKey) => {
    switch (category) {
      case 'fastest':
        return { bg: theme.accent.primarySoft, fg: theme.accent.primary, Icon: Zap };
      case 'least_walking':
        return { bg: theme.traffic.fluidSoft, fg: theme.traffic.fluid, Icon: Footprints };
      case 'cheapest':
        return { bg: theme.fareBadge.infoSoft, fg: theme.fareBadge.info, Icon: Wallet };
      case 'fewest_transfers':
        return { bg: theme.stopCategory.tiSoft, fg: theme.stopCategory.ti, Icon: ArrowRightLeft };
    }
  };

  const renderItineraryCard = (
    item: PlannedItinerary,
    cardIndex: number,
    categories: readonly RouteCategoryKey[] = []
  ) => {
    const fs = getFareStyle(item.fareInfo.badgeTone);
    const hasCategories = categories.length > 0;
    const isHighlighted = hasCategories || Boolean(item.isMultimodalBike);

    return (
      <Pressable accessibilityRole="button"
        key={item.id}
        testID={`itinerary-card-${cardIndex}`}
        style={[styles.card, hasCategories && styles.highlightedCard]}
        onPress={() => onSelectItinerary(item)}
      >
        {isHighlighted ? (
          <View style={styles.categoryBadgesRow}>
            {categories.map((cat) => {
              const meta = ROUTE_CATEGORY_META[cat];
              const { bg, fg, Icon } = getCategoryStyle(cat);
              return (
                <View
                  key={cat}
                  testID={`category-badge-${cat}`}
                  style={[styles.categoryBadge, { backgroundColor: bg }]}
                >
                  <Icon size={12} color={fg} />
                  <Text style={[styles.categoryBadgeText, { color: fg }]}>{meta.shortLabel}</Text>
                </View>
              );
            })}
            {item.isMultimodalBike ? (
              <View
                testID="category-badge-multimodal_bike"
                style={[styles.categoryBadge, { backgroundColor: theme.micromobility.bikeSoft }]}
              >
                <Bike size={12} color={theme.micromobility.bike} />
                <Text style={[styles.categoryBadgeText, { color: theme.micromobility.bike }]}>
                  Ônibus + Bike
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={styles.cardTopRow}>
          <View>
            <Text style={styles.durationText}>{formatDurationMinutes(item.totalDurationSeconds)}</Text>
            <Text style={styles.timeRangeText}>
              {item.departureTime} → {item.arrivalTime}
            </Text>
          </View>

          <View style={styles.walkSummary}>
            <Footprints size={14} color={theme.surface.textSecondary} />
            <Text style={styles.walkText}>{formatWalkDistance(item.totalWalkMeters)} a pé</Text>
          </View>
        </View>

        <View style={styles.linesRow}>
          {item.legs
            .filter((l) => l.kind === 'bus' || l.kind === 'bike')
            .map((leg, legIdx, arr) => (
              <React.Fragment key={`pill-${legIdx}`}>
                {leg.kind === 'bike' ? (
                  <View style={styles.bikePill}>
                    <Bike size={12} color={theme.micromobility.bike} />
                    <Text style={styles.bikePillText}>Bike PE</Text>
                  </View>
                ) : (
                  <View style={styles.linePill}>
                    <Text style={styles.linePillText}>{leg.routeShortName}</Text>
                  </View>
                )}
                {legIdx < arr.length - 1 ? <Text style={styles.timeRangeText}>→</Text> : null}
              </React.Fragment>
            ))}
        </View>

        <View style={styles.badgeRow}>
          <View
            testID={`itinerary-fare-badge-${cardIndex}`}
            style={[styles.fareBadge, { backgroundColor: fs.bg }]}
          >
            <Text style={[styles.fareText, { color: fs.fg }]}>{item.fareInfo.badgeLabel}</Text>
          </View>
          <Text style={styles.transferMeta}>
            {item.transfersCount === 0
              ? 'Direto'
              : `${item.transfersCount} ${item.transfersCount === 1 ? 'baldeação' : 'baldeações'}`}
          </Text>
        </View>
      </Pressable>
    );
  };

  const firstBusLeg = selectedItinerary?.legs.find((l): l is BusLeg => l.kind === 'bus') ?? null;

  return (
    <BottomSheet
      index={1}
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
              <Pressable accessibilityRole="button" testID="itinerary-back-button" style={styles.backBtn} onPress={onBackToList}>
                <ArrowLeft size={16} color={theme.surface.textPrimary} />
                <Text style={styles.backBtnText}>Opções</Text>
              </Pressable>

              <Pressable accessibilityRole="button"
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
                {selectedItinerary.busCount} ônibus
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

            {firstBusLeg && onTrackItineraryBus ? (
              <Pressable accessibilityRole="button"
                testID="itinerary-track-bus-button"
                style={styles.trackBusBtn}
                onPress={() => onTrackItineraryBus(selectedItinerary)}
              >
                <Radio size={16} color={theme.accent.primaryText} />
                <Text style={styles.trackBusBtnText}>
                  Acompanhar linha {firstBusLeg.routeShortName} ao vivo
                </Text>
              </Pressable>
            ) : null}

            {(() => {
              let busLegCounter = -1;
              return selectedItinerary.legs.map((leg, idx) => {
                if (leg.kind === 'walk') {
                  return (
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
                  );
                }
                if (leg.kind === 'bike') {
                  return (
                    <View key={`leg-${idx}`} style={styles.stepCard}>
                      <Bike size={18} color={theme.micromobility.bike} />
                      <View style={styles.stepBody}>
                        <Text style={styles.stepTitle}>
                          Pedalar Bike PE ({leg.fromStation.name} → {leg.toStation.name})
                        </Text>
                        <Text style={styles.stepSub}>
                          {formatWalkDistance(leg.distanceMeters)} · ~
                          {formatDurationMinutes(leg.durationSeconds)} (com retirada e devolução)
                        </Text>
                      </View>
                    </View>
                  );
                }
                busLegCounter += 1;
                const currentBusLegIdx = busLegCounter;
                return (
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
                      {onOpenLegAlightAlert ? (
                        <Pressable accessibilityRole="button"
                          testID={`itinerary-bus-leg-alight-button-${currentBusLegIdx}`}
                          style={styles.legAlightBtn}
                          onPress={() => onOpenLegAlightAlert(leg, selectedItinerary)}
                        >
                          <Bell size={13} color={theme.accent.primary} />
                          <Text style={styles.legAlightBtnText}>Me avise para descer</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                );
              });
            })()}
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
              <Pressable accessibilityRole="button"
                testID="planner-increase-walk-button"
                style={styles.increaseBtn}
                onPress={onIncreaseWalkLimit}
              >
                <Text style={styles.increaseBtnText}>Remover limite de caminhada</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <View style={{ gap: spacing.md }}>
            {itineraries[0]?.scheduleNotice ? (
              <View style={styles.noticeBanner} testID="planner-next-shift-banner">
                <Text style={styles.noticeBannerText}>{itineraries[0].scheduleNotice}</Text>
              </View>
            ) : null}

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipsRow}
            >
              {filterOptions.map((opt) => {
                const selected = activeFilter === opt.key;
                return (
                  <Pressable accessibilityRole="button"
                    key={opt.key}
                    testID={`category-filter-${opt.key}`}
                    style={[styles.filterChip, selected && styles.filterChipActive]}
                    onPress={() => setFilterState({ key: itinerariesKey, filter: opt.key })}
                  >
                    <Text style={[styles.filterChipText, selected && styles.filterChipTextActive]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {filtered.highlighted.length > 0 ? (
              <View style={{ gap: spacing.sm }} testID="highlighted-routes-section">
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.sectionTitle}>
                    {activeFilter === 'all'
                      ? 'Melhores opções por categoria'
                      : activeFilter === 'multimodal_bike'
                        ? 'Ônibus + Bike em destaque'
                        : ROUTE_CATEGORY_META[activeFilter].label}
                  </Text>
                  <Text style={styles.sectionCount}>
                    {filtered.highlighted.length +
                      filtered.remaining.length +
                      filtered.bonusBike.length}{' '}
                    opções
                  </Text>
                </View>

                {filtered.highlighted.map((card, idx) =>
                  renderItineraryCard(card.itinerary, idx, card.categories)
                )}
              </View>
            ) : null}

            {filtered.remaining.length > 0 ? (
              <View style={{ gap: spacing.sm }} testID="remaining-routes-section">
                <Text style={styles.sectionTitle}>Outras opções</Text>
                {filtered.remaining.map((item, remIdx) =>
                  renderItineraryCard(item, filtered.highlighted.length + remIdx)
                )}
              </View>
            ) : null}

            {filtered.bonusBike.length > 0 ? (
              <View style={{ gap: spacing.sm }} testID="bonus-bike-routes-section">
                <View style={styles.sectionTitleRow}>
                  <Bike size={18} color={theme.micromobility.bike} />
                  <Text style={styles.sectionTitle}>Bônus · Ônibus + Bike</Text>
                </View>
                {filtered.bonusBike.map((item, bIdx) =>
                  renderItineraryCard(
                    item,
                    filtered.highlighted.length + filtered.remaining.length + bIdx
                  )
                )}
              </View>
            ) : null}
          </View>
        )}
      </BottomSheetScrollView>
    </BottomSheet>
  );
}
