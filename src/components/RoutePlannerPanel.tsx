import React, { useMemo, useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Crosshair, Footprints, Info, MapPin, Navigation, TicketCheck, X } from 'lucide-react-native';

import type { GeocodingPlace } from '@/data/geocoding/types';
import type { DayType } from '@/domain/gtfs/dayType';
import type { PlanTimeMode, PlanTimeSpec } from '@/domain/routing/planTimeSpec';
import type { RouteEndpoint } from '@/domain/routing/types';
import { WALK_DISTANCE_OPTIONS_KM } from '@/store/routePlannerStore';
import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { PlannerTimeSelector } from './schedule/PlannerTimeSelector';

interface RoutePlannerPanelProps {
  topInset: number;
  origin: RouteEndpoint | null;
  destination: RouteEndpoint | null;
  originText: string;
  destinationText: string;
  activeField: 'origin' | 'destination' | null;
  suggestions: GeocodingPlace[];
  maxWalkKm: number | null;
  onlySingleFare: boolean;
  timeSpec: PlanTimeSpec;
  onChangeOriginText: (text: string) => void;
  onChangeDestinationText: (text: string) => void;
  onFocusField: (field: 'origin' | 'destination') => void;
  onSelectSuggestion: (place: GeocodingPlace) => void;
  onPickOnMap: (field: 'origin' | 'destination') => void;
  onUseCurrentLocation: () => void;
  onSelectMaxWalkKm: (km: number | null) => void;
  onToggleOnlySingleFare: () => void;
  onSelectTimeMode: (mode: PlanTimeMode) => void;
  onSelectDayType: (dayType: DayType) => void;
  onStepTime: (deltaSteps: number) => void;
  onClose: () => void;
}

function formatWalkChipLabel(km: number): string {
  return `${String(km).replace('.', ',')} km`;
}

export function RoutePlannerPanel({
  topInset,
  originText,
  destinationText,
  activeField,
  suggestions,
  maxWalkKm,
  onlySingleFare,
  timeSpec,
  onChangeOriginText,
  onChangeDestinationText,
  onFocusField,
  onSelectSuggestion,
  onPickOnMap,
  onUseCurrentLocation,
  onSelectMaxWalkKm,
  onToggleOnlySingleFare,
  onSelectTimeMode,
  onSelectDayType,
  onStepTime,
  onClose,
}: RoutePlannerPanelProps) {
  const theme = useTheme();
  const [dropdownDismissed, setDropdownDismissed] = useState(false);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        wrapper: {
          position: 'absolute',
          top: topInset + spacing.sm,
          left: spacing.lg,
          right: spacing.lg,
          zIndex: 25,
          gap: spacing.xs,
        },
        card: {
          backgroundColor: theme.surface.card,
          borderRadius: radii.lg,
          borderWidth: 1,
          borderColor: theme.surface.border,
          padding: spacing.md,
          gap: spacing.sm,
          ...elevation.floating,
        },
        headerRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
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
        },
        closeBtn: {
          minWidth: touchTargetMin - 8,
          minHeight: touchTargetMin - 8,
          borderRadius: radii.pill,
          backgroundColor: theme.surface.subtle,
          alignItems: 'center',
          justifyContent: 'center',
        },
        inputRow: {
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: touchTargetMin - 4,
          backgroundColor: theme.surface.subtle,
          borderRadius: radii.md,
          paddingHorizontal: spacing.sm,
          gap: spacing.xs,
          borderWidth: 1,
          borderColor: theme.surface.border,
        },
        input: {
          flex: 1,
          fontSize: typography.sizes.body,
          color: theme.surface.textPrimary,
          paddingVertical: spacing.xs + 2,
        },
        rowActionBtn: {
          minWidth: 38,
          minHeight: 38,
          borderRadius: radii.sm,
          alignItems: 'center',
          justifyContent: 'center',
        },
        filterSection: {
          gap: spacing.xs,
        },
        filterLabelRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        },
        filterLabelWrap: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
        },
        filterLabel: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.surface.textSecondary,
        },
        chipsScroll: {
          gap: spacing.xs,
          alignItems: 'center',
        },
        chip: {
          minHeight: 36,
          paddingHorizontal: spacing.md,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: theme.surface.border,
          backgroundColor: theme.surface.subtle,
          alignItems: 'center',
          justifyContent: 'center',
        },
        chipActive: {
          backgroundColor: theme.accent.primary,
          borderColor: theme.accent.primary,
        },
        chipText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.surface.textPrimary,
          ...typography.tabularNums,
        },
        chipTextActive: {
          color: theme.accent.primaryText,
        },
        fareToggle: {
          flexDirection: 'row',
          alignItems: 'center',
          alignSelf: 'flex-start',
          minHeight: 36,
          paddingHorizontal: spacing.md,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: onlySingleFare ? theme.traffic.fluid : theme.surface.border,
          backgroundColor: onlySingleFare ? theme.traffic.fluidSoft : theme.surface.subtle,
          gap: spacing.xs,
        },
        fareToggleText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: onlySingleFare ? theme.traffic.fluid : theme.surface.textPrimary,
        },
        suggestionsBox: {
          backgroundColor: theme.surface.card,
          borderRadius: radii.md,
          borderWidth: 1,
          borderColor: theme.surface.border,
          maxHeight: 260,
          overflow: 'hidden',
          ...elevation.floating,
        },
        suggestionRow: {
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: touchTargetMin,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.xs + 2,
          borderBottomWidth: 1,
          borderBottomColor: theme.surface.border,
          gap: spacing.sm,
        },
        mapOptionRow: {
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: touchTargetMin,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.xs + 2,
          borderBottomWidth: 1,
          borderBottomColor: theme.surface.border,
          backgroundColor: theme.accent.primarySoft,
          gap: spacing.sm,
        },
        suggestionTextCol: {
          flex: 1,
          gap: 2,
        },
        suggestionLabel: {
          fontSize: typography.sizes.body,
          fontWeight: '600',
          color: theme.surface.textPrimary,
        },
        mapOptionLabel: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.accent.primary,
        },
        suggestionSub: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
        },
        approxBadge: {
          flexDirection: 'row',
          alignItems: 'center',
          alignSelf: 'flex-start',
          gap: 4,
          backgroundColor: theme.traffic.moderateSoft,
          paddingHorizontal: spacing.xs + 2,
          paddingVertical: 2,
          borderRadius: radii.sm,
          marginTop: 2,
        },
        approxBadgeText: {
          fontSize: 11,
          fontWeight: '700',
          color: theme.traffic.moderate,
        },
      }),
    [onlySingleFare, theme, topInset]
  );

  const showSuggestions = !dropdownDismissed && activeField !== null;

  return (
    <View style={styles.wrapper} pointerEvents="box-none" testID="route-planner-panel">
      <View style={styles.card}>
        <View style={styles.headerRow}>
          <View style={styles.titleRow}>
            <Navigation size={18} color={theme.accent.primary} />
            <Text style={styles.title}>Planejar rota</Text>
          </View>
          <Pressable accessibilityRole="button"
            testID="planner-close-button"
            style={styles.closeBtn}
            onPress={() => {
              Keyboard.dismiss();
              onClose();
            }}
            accessibilityLabel="Fechar planejador de rotas"
          >
            <X size={18} color={theme.surface.textPrimary} />
          </Pressable>
        </View>

        <View style={styles.inputRow}>
          <Crosshair size={16} color={theme.traffic.fluid} />
          <TextInput
            testID="planner-origin-input"
            style={styles.input}
            value={originText}
            onChangeText={(txt) => {
              setDropdownDismissed(false);
              onChangeOriginText(txt);
            }}
            onFocus={() => {
              setDropdownDismissed(false);
              onFocusField('origin');
            }}
            placeholder="Origem (rua com nº, parada ou TI)"
            placeholderTextColor={theme.surface.textMuted}
          />
          <Pressable accessibilityRole="button"
            testID="planner-use-gps-button"
            style={styles.rowActionBtn}
            hitSlop={6}
            onPress={() => {
              Keyboard.dismiss();
              setDropdownDismissed(true);
              onUseCurrentLocation();
            }}
            accessibilityLabel="Usar localização atual"
          >
            <Crosshair size={16} color={theme.accent.primary} />
          </Pressable>
          <Pressable accessibilityRole="button"
            testID="planner-pick-origin-map-button"
            style={styles.rowActionBtn}
            hitSlop={6}
            onPress={() => {
              Keyboard.dismiss();
              setDropdownDismissed(true);
              onPickOnMap('origin');
            }}
            accessibilityLabel="Escolher origem no mapa"
          >
            <MapPin size={16} color={theme.traffic.fluid} />
          </Pressable>
        </View>

        <View style={styles.inputRow}>
          <MapPin size={16} color={theme.stopCategory.brt} />
          <TextInput
            testID="planner-destination-input"
            style={styles.input}
            value={destinationText}
            onChangeText={(txt) => {
              setDropdownDismissed(false);
              onChangeDestinationText(txt);
            }}
            onFocus={() => {
              setDropdownDismissed(false);
              onFocusField('destination');
            }}
            placeholder="Destino (rua com nº, bairro ou TI)"
            placeholderTextColor={theme.surface.textMuted}
            returnKeyType="search"
          />
          <Pressable accessibilityRole="button"
            testID="planner-pick-destination-map-button"
            style={styles.rowActionBtn}
            hitSlop={6}
            onPress={() => {
              Keyboard.dismiss();
              setDropdownDismissed(true);
              onPickOnMap('destination');
            }}
            accessibilityLabel="Escolher destino no mapa"
          >
            <MapPin size={16} color={theme.accent.primary} />
          </Pressable>
        </View>

        <PlannerTimeSelector
          timeSpec={timeSpec}
          onSelectMode={onSelectTimeMode}
          onSelectDayType={onSelectDayType}
          onStepTime={onStepTime}
        />

        <View style={styles.filterSection}>
          <View style={styles.filterLabelRow}>
            <View style={styles.filterLabelWrap}>
              <Footprints size={14} color={theme.surface.textSecondary} />
              <Text style={styles.filterLabel}>Caminhada máxima total</Text>
            </View>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsScroll}>
            <Pressable accessibilityRole="button"
              testID="max-walk-chip-none"
              style={[styles.chip, maxWalkKm === null && styles.chipActive]}
              onPress={() => onSelectMaxWalkKm(null)}
            >
              <Text style={[styles.chipText, maxWalkKm === null && styles.chipTextActive]}>
                Sem limite
              </Text>
            </Pressable>
            {WALK_DISTANCE_OPTIONS_KM.map((km) => {
              const selected = maxWalkKm === km;
              return (
                <Pressable accessibilityRole="button"
                  key={km}
                  testID={`max-walk-chip-${km}`}
                  style={[styles.chip, selected && styles.chipActive]}
                  onPress={() => onSelectMaxWalkKm(selected ? null : km)}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextActive]}>
                    {formatWalkChipLabel(km)}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <Pressable accessibilityRole="button"
            testID="planner-single-fare-toggle"
            style={styles.fareToggle}
            onPress={onToggleOnlySingleFare}
          >
            <TicketCheck
              size={15}
              color={onlySingleFare ? theme.traffic.fluid : theme.surface.textSecondary}
            />
            <Text style={styles.fareToggleText}>Apenas 1 passagem (com integração)</Text>
          </Pressable>
        </View>
      </View>

      {showSuggestions ? (
        <ScrollView
          style={styles.suggestionsBox}
          testID="planner-suggestions-list"
          keyboardShouldPersistTaps="handled"
        >
          <Pressable accessibilityRole="button"
            testID="planner-pick-from-map-option"
            style={styles.mapOptionRow}
            onPress={() => {
              Keyboard.dismiss();
              setDropdownDismissed(true);
              if (activeField) {
                onPickOnMap(activeField);
              }
            }}
          >
            <MapPin size={16} color={theme.accent.primary} />
            <View style={styles.suggestionTextCol}>
              <Text style={styles.mapOptionLabel} numberOfLines={1}>
                Escolher no mapa
              </Text>
              <Text style={styles.suggestionSub} numberOfLines={1}>
                Mover o pino até o ponto exato
              </Text>
            </View>
          </Pressable>

          {suggestions.map((place, idx) => (
            <Pressable accessibilityRole="button"
              key={place.id}
              testID={`planner-suggestion-${idx}`}
              style={styles.suggestionRow}
              onPress={() => {
                Keyboard.dismiss();
                setDropdownDismissed(true);
                onSelectSuggestion(place);
              }}
            >
              <MapPin
                size={16}
                color={
                  place.source === 'local_stop' ? theme.stopCategory.ti : theme.accent.primary
                }
              />
              <View style={styles.suggestionTextCol}>
                <Text style={styles.suggestionLabel} numberOfLines={1}>
                  {place.label}
                </Text>
                <Text style={styles.suggestionSub} numberOfLines={1}>
                  {place.subtitle}
                </Text>
                {place.isApproximateNumber ? (
                  <View style={styles.approxBadge} testID={`planner-suggestion-approx-${idx}`}>
                    <Info size={12} color={theme.traffic.moderate} />
                    <Text style={styles.approxBadgeText}>Número aproximado na via</Text>
                  </View>
                ) : null}
              </View>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}
