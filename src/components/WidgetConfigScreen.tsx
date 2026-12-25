import React, { useEffect, useMemo } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  Bus,
  Check,
  Clock,
  LayoutGrid,
  MapPin,
  RefreshCw,
} from 'lucide-react-native';

import type { FavoritesRepository } from '@/data/db/favoritesRepository';
import type { TransitRepository } from '@/data/db/transitRepository';
import {
  defaultFavoritesWidgetBridge,
  type FavoritesWidgetBridge,
} from '@/data/widget/widgetBridge';
import type { StopCategory } from '@/domain/models/transit';
import {
  WIDGET_MAX_ROUTES,
  WIDGET_MAX_STOPS,
  WIDGET_REFRESH_INTERVAL_MINUTES,
  WIDGET_SOURCE_LABEL,
  type WidgetPayload,
} from '@/domain/widget/types';
import { useWidgetConfigStore } from '@/store/widgetConfigStore';
import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { triggerLightHaptic } from './mainMap/haptics';

export interface WidgetConfigScreenProps {
  transitRepo: TransitRepository;
  favoritesRepo: FavoritesRepository;
  widgetBridge?: FavoritesWidgetBridge;
  nowProvider?: () => Date;
  onBack?: () => void;
  onSaved?: (payload: WidgetPayload) => void;
}

const DEFAULT_NOW_PROVIDER = () => new Date();

function categoryBadgeLabel(category: StopCategory): string {
  if (category === 'ti') return 'TI';
  if (category === 'brt') return 'BRT';
  return 'Parada';
}

export function WidgetConfigScreen({
  transitRepo,
  favoritesRepo,
  widgetBridge = defaultFavoritesWidgetBridge,
  nowProvider = DEFAULT_NOW_PROVIDER,
  onBack,
  onSaved,
}: WidgetConfigScreenProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const {
    config,
    payload,
    favoriteStops,
    favoriteRoutes,
    isLoading,
    isSaving,
    savedNotice,
    error,
    load,
    toggleStop,
    toggleRoute,
    toggleOnlyFavoriteRoutes,
    save,
  } = useWidgetConfigStore();

  useEffect(() => {
    void load(transitRepo, favoritesRepo, nowProvider());
  }, [favoritesRepo, load, nowProvider, transitRepo]);

  const categoryColor = (category: StopCategory) => {
    if (category === 'ti') return { bg: theme.stopCategory.tiSoft, fg: theme.stopCategory.ti };
    if (category === 'brt') return { bg: theme.stopCategory.brtSoft, fg: theme.stopCategory.brt };
    return { bg: theme.stopCategory.stopSoft, fg: theme.stopCategory.stop };
  };

  const styles = useMemo(
    () =>
      StyleSheet.create({
        root: {
          flex: 1,
          backgroundColor: theme.surface.background,
        },
        header: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
          paddingTop: insets.top + spacing.sm,
          paddingBottom: spacing.sm,
          paddingHorizontal: spacing.lg,
          backgroundColor: theme.surface.card,
          borderBottomWidth: 1,
          borderBottomColor: theme.surface.border,
        },
        backBtn: {
          width: touchTargetMin,
          height: touchTargetMin,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: radii.pill,
        },
        headerTextWrap: {
          flex: 1,
        },
        title: {
          fontSize: typography.sizes.title,
          fontWeight: '800',
          color: theme.surface.textPrimary,
        },
        subtitle: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
        },
        content: {
          padding: spacing.lg,
          gap: spacing.lg,
          paddingBottom: insets.bottom + 96,
        },
        section: {
          gap: spacing.sm,
        },
        sectionTitle: {
          fontSize: typography.sizes.subtitle,
          fontWeight: '800',
          color: theme.surface.textPrimary,
        },
        sectionHint: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
        },
        previewCard: {
          backgroundColor: theme.surface.card,
          borderRadius: radii.lg,
          borderWidth: 1,
          borderColor: theme.surface.border,
          padding: spacing.md,
          gap: spacing.sm,
          ...elevation.card,
        },
        previewHeader: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.xs,
        },
        previewTitleRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
        },
        previewTitle: {
          fontSize: typography.sizes.body,
          fontWeight: '800',
          color: theme.surface.textPrimary,
        },
        sourceBadge: {
          paddingHorizontal: spacing.sm,
          paddingVertical: 3,
          borderRadius: radii.pill,
          backgroundColor: theme.traffic.moderateSoft,
        },
        sourceBadgeText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.traffic.moderate,
        },
        updatedRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
        },
        updatedText: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textMuted,
          ...typography.tabularNums,
        },
        block: {
          backgroundColor: theme.surface.subtle,
          borderRadius: radii.md,
          padding: spacing.sm,
          gap: spacing.xs,
        },
        blockStopName: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        depRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
          paddingVertical: 2,
        },
        lineBadge: {
          minWidth: 48,
          paddingHorizontal: spacing.xs,
          paddingVertical: 3,
          borderRadius: radii.sm,
          backgroundColor: theme.lineBadge.defaultBg,
          alignItems: 'center',
        },
        lineBadgeText: {
          fontSize: typography.sizes.caption,
          fontWeight: '800',
          color: theme.lineBadge.defaultText,
          ...typography.tabularNums,
        },
        depHeadsign: {
          flex: 1,
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
        },
        depTimeCol: {
          alignItems: 'flex-end',
        },
        depEta: {
          fontSize: typography.sizes.body,
          fontWeight: '800',
          color: theme.surface.textPrimary,
          ...typography.tabularNums,
        },
        depClock: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textMuted,
          ...typography.tabularNums,
        },
        stopRow: {
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: touchTargetMin + 8,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          borderRadius: radii.md,
          borderWidth: 1.5,
          borderColor: theme.surface.border,
          backgroundColor: theme.surface.card,
          gap: spacing.sm,
        },
        stopRowSelected: {
          borderColor: theme.accent.primary,
          backgroundColor: theme.accent.primarySoft,
        },
        stopName: {
          flex: 1,
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        catBadge: {
          paddingHorizontal: spacing.xs,
          paddingVertical: 2,
          borderRadius: radii.sm,
        },
        catBadgeText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
        },
        checkCircle: {
          width: 24,
          height: 24,
          borderRadius: radii.pill,
          borderWidth: 1.5,
          borderColor: theme.surface.border,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.surface.card,
        },
        checkCircleActive: {
          borderColor: theme.accent.primary,
          backgroundColor: theme.accent.primary,
        },
        toggleRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          minHeight: touchTargetMin,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          borderRadius: radii.md,
          borderWidth: 1,
          borderColor: theme.surface.border,
          backgroundColor: theme.surface.card,
          gap: spacing.sm,
        },
        toggleLabel: {
          flex: 1,
          fontSize: typography.sizes.body,
          fontWeight: '600',
          color: theme.surface.textPrimary,
        },
        chipsWrap: {
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: spacing.xs,
        },
        routeChip: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
          minHeight: touchTargetMin,
          paddingHorizontal: spacing.md,
          borderRadius: radii.pill,
          borderWidth: 1.5,
          borderColor: theme.surface.border,
          backgroundColor: theme.surface.card,
        },
        routeChipActive: {
          borderColor: theme.accent.primary,
          backgroundColor: theme.accent.primarySoft,
        },
        routeChipText: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.surface.textPrimary,
          ...typography.tabularNums,
        },
        infoCard: {
          flexDirection: 'row',
          alignItems: 'flex-start',
          gap: spacing.sm,
          padding: spacing.md,
          borderRadius: radii.md,
          backgroundColor: theme.surface.subtle,
        },
        infoText: {
          flex: 1,
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
          lineHeight: 18,
        },
        emptyText: {
          fontSize: typography.sizes.body,
          color: theme.surface.textSecondary,
        },
        errorText: {
          fontSize: typography.sizes.body,
          color: theme.traffic.intense,
          fontWeight: '600',
        },
        savedText: {
          fontSize: typography.sizes.caption,
          color: theme.traffic.fluid,
          fontWeight: '700',
          textAlign: 'center',
        },
        footer: {
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.sm,
          paddingBottom: Math.max(insets.bottom, spacing.md),
          backgroundColor: theme.surface.card,
          borderTopWidth: 1,
          borderTopColor: theme.surface.border,
          gap: spacing.xs,
        },
        saveBtn: {
          minHeight: touchTargetMin,
          borderRadius: radii.pill,
          backgroundColor: theme.accent.primary,
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          gap: spacing.xs,
        },
        saveBtnDisabled: {
          opacity: 0.65,
        },
        saveBtnText: {
          fontSize: typography.sizes.subtitle,
          fontWeight: '800',
          color: theme.accent.primaryText,
        },
      }),
    [insets.bottom, insets.top, theme]
  );

  const handleSave = async () => {
    triggerLightHaptic();
    const saved = await save(transitRepo, favoritesRepo, widgetBridge, nowProvider());
    if (saved) {
      onSaved?.(saved);
    }
  };

  return (
    <View style={styles.root} testID="widget-config-screen">
      <View style={styles.header}>
        <Pressable
          testID="widget-config-back"
          style={styles.backBtn}
          onPress={() => {
            triggerLightHaptic();
            onBack?.();
          }}
          accessibilityRole="button"
          accessibilityLabel="Voltar"
        >
          <ArrowLeft size={22} color={theme.surface.textPrimary} />
        </Pressable>
        <View style={styles.headerTextWrap}>
          <Text style={styles.title}>Widget da tela inicial</Text>
          <Text style={styles.subtitle}>Próximas 3 partidas · até 2 favoritos offline</Text>
        </View>
      </View>

      {isLoading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color={theme.accent.primary} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.previewCard} testID="widget-config-preview">
            <View style={styles.previewHeader}>
              <View style={styles.previewTitleRow}>
                <LayoutGrid size={16} color={theme.accent.primary} />
                <Text style={styles.previewTitle}>Busão RMR</Text>
              </View>
              <View style={styles.sourceBadge} testID="widget-preview-source-badge">
                <Text style={styles.sourceBadgeText}>
                  {payload?.sourceLabel ?? WIDGET_SOURCE_LABEL}
                </Text>
              </View>
            </View>

            <View style={styles.updatedRow}>
              <Clock size={13} color={theme.surface.textMuted} />
              <Text style={styles.updatedText}>
                Atualizado {payload?.updatedTimeLabel ?? '--:--'} · 2x2 / 4x2 redimensionável
              </Text>
            </View>

            {payload && payload.blocks.length > 0 ? (
              payload.blocks.map((block) => (
                <View key={block.stopId} style={styles.block}>
                  <Text style={styles.blockStopName} numberOfLines={1}>
                    {block.stopName}
                  </Text>
                  {block.departures.length === 0 ? (
                    <Text style={styles.sectionHint}>Sem partidas previstas nas próximas horas.</Text>
                  ) : (
                    block.departures.map((dep) => (
                      <View key={`${dep.tripId}-${dep.arrivalSeconds}`} style={styles.depRow}>
                        <View style={styles.lineBadge}>
                          <Text style={styles.lineBadgeText}>{dep.routeShortName}</Text>
                        </View>
                        <Text style={styles.depHeadsign} numberOfLines={1}>
                          {dep.tripHeadsign}
                        </Text>
                        <View style={styles.depTimeCol}>
                          <Text style={styles.depEta}>{dep.etaLabel}</Text>
                          <Text style={styles.depClock}>{dep.scheduledTime}</Text>
                        </View>
                      </View>
                    ))
                  )}
                </View>
              ))
            ) : (
              <Text style={styles.emptyText}>
                {payload?.emptyMessage ??
                  'Favorite paradas ou linhas no Busão RMR para ver as próximas partidas aqui.'}
              </Text>
            )}
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>
              Paradas no widget ({config.selectedStopIds.length}/{WIDGET_MAX_STOPS})
            </Text>
            <Text style={styles.sectionHint}>
              Se nenhuma for marcada, o widget usa automaticamente suas {WIDGET_MAX_STOPS} paradas favoritas mais recentes.
            </Text>

            {favoriteStops.length === 0 ? (
              <Text style={styles.emptyText} testID="widget-config-no-stops">
                Nenhuma parada favoritada ainda. Toque na estrela de uma parada no mapa para incluí-la aqui.
              </Text>
            ) : (
              favoriteStops.map((stop, index) => {
                const selected = config.selectedStopIds.includes(stop.stopId);
                const cat = categoryColor(stop.stopCategory);
                return (
                  <Pressable
                    key={stop.stopId}
                    testID={`widget-config-stop-${index}`}
                    style={[styles.stopRow, selected && styles.stopRowSelected]}
                    onPress={() => {
                      triggerLightHaptic();
                      void toggleStop(stop.stopId, transitRepo, favoritesRepo, nowProvider());
                    }}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected, selected }}
                  >
                    <MapPin
                      size={18}
                      color={selected ? theme.accent.primary : theme.surface.textSecondary}
                    />
                    <Text style={styles.stopName} numberOfLines={1}>
                      {stop.stopName}
                    </Text>
                    <View style={[styles.catBadge, { backgroundColor: cat.bg }]}>
                      <Text style={[styles.catBadgeText, { color: cat.fg }]}>
                        {categoryBadgeLabel(stop.stopCategory)}
                      </Text>
                    </View>
                    <View style={[styles.checkCircle, selected && styles.checkCircleActive]}>
                      {selected ? <Check size={14} color={theme.accent.primaryText} /> : null}
                    </View>
                  </Pressable>
                );
              })
            )}
          </View>

          {favoriteRoutes.length > 0 ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>
                Linhas favoritas ({config.selectedRouteIds.length}/{WIDGET_MAX_ROUTES})
              </Text>
              <View style={styles.toggleRow}>
                <Text style={styles.toggleLabel}>Mostrar apenas linhas favoritas</Text>
                <Switch
                  testID="widget-config-only-fav-routes"
                  value={config.onlyFavoriteRoutes}
                  onValueChange={() => {
                    triggerLightHaptic();
                    void toggleOnlyFavoriteRoutes(transitRepo, favoritesRepo, nowProvider());
                  }}
                  trackColor={{ false: theme.surface.border, true: theme.accent.primary }}
                />
              </View>
              <View style={styles.chipsWrap}>
                {favoriteRoutes.map((route, index) => {
                  const selected = config.selectedRouteIds.includes(route.routeId);
                  return (
                    <Pressable
                      key={route.routeId}
                      testID={`widget-config-route-${index}`}
                      style={[styles.routeChip, selected && styles.routeChipActive]}
                      onPress={() => {
                        triggerLightHaptic();
                        void toggleRoute(route.routeId, transitRepo, favoritesRepo, nowProvider());
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                    >
                      <Bus
                        size={14}
                        color={selected ? theme.accent.primary : theme.surface.textSecondary}
                      />
                      <Text style={styles.routeChipText}>{route.routeShortName}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          <View style={styles.infoCard}>
            <RefreshCw size={16} color={theme.accent.primary} />
            <Text style={styles.infoText}>
              Funciona 100% offline lendo rmr-transit.db e rmr-user.db. O Android atualiza o widget a cada {WIDGET_REFRESH_INTERVAL_MINUTES} min via WorkManager e recalcula localmente sempre que você tocar nele.
            </Text>
          </View>

          {error ? <Text style={styles.errorText}>{error}</Text> : null}
        </ScrollView>
      )}

      <View style={styles.footer}>
        {savedNotice ? (
          <Text style={styles.savedText} testID="widget-config-saved-notice">
            Widget salvo e sincronizado offline.
          </Text>
        ) : null}
        <Pressable
          testID="widget-config-save"
          style={[styles.saveBtn, (isSaving || isLoading) && styles.saveBtnDisabled]}
          disabled={isSaving || isLoading}
          onPress={() => void handleSave()}
          accessibilityRole="button"
          accessibilityLabel="Salvar configuração do widget"
        >
          {isSaving ? (
            <ActivityIndicator size="small" color={theme.accent.primaryText} />
          ) : (
            <Check size={18} color={theme.accent.primaryText} />
          )}
          <Text style={styles.saveBtnText}>Salvar widget</Text>
        </Pressable>
      </View>
    </View>
  );
}
