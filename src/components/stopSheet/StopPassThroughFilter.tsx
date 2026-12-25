import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Route as RouteIcon, X } from 'lucide-react-native';

import { formatSecondsToHHMM } from '@/domain/gtfs/time';
import { formatMinutes } from '@/domain/lineDetails/stopProgress';
import type { PassThroughDestination, PassThroughLine } from '@/domain/lineDetails/types';
import { radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

export interface StopPassThroughFilterProps {
  options: readonly PassThroughDestination[];
  destination: PassThroughDestination | null;
  lines: readonly PassThroughLine[];
  isLoading: boolean;
  onSelectDestination: (destination: PassThroughDestination) => void;
  onClear: () => void;
  onOpenLineDetails?: (line: PassThroughLine) => void;
}

const MAX_VISIBLE_OPTIONS = 12;

function categoryTag(category: PassThroughDestination['stopCategory']): string {
  return category === 'ti' ? 'TI' : category === 'brt' ? 'BRT' : '';
}

function formatWait(seconds: number): string {
  return seconds < 60 ? 'agora' : `em ${formatMinutes(seconds)}`;
}

export function StopPassThroughFilter({
  options,
  destination,
  lines,
  isLoading,
  onSelectDestination,
  onClear,
  onOpenLineDetails,
}: StopPassThroughFilterProps) {
  const theme = useTheme();
  const [isPickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');

  const visibleOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = q ? options.filter((o) => o.stopName.toLowerCase().includes(q)) : options;
    return matches.slice(0, MAX_VISIBLE_OPTIONS);
  }, [options, query]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: { gap: spacing.sm },
        toggle: {
          minHeight: touchTargetMin,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
          paddingHorizontal: spacing.md,
          borderRadius: radii.pill,
          backgroundColor: destination ? theme.accent.primary : theme.surface.subtle,
          alignSelf: 'flex-start',
        },
        toggleText: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: destination ? theme.accent.primaryText : theme.surface.textPrimary,
          flexShrink: 1,
        },
        picker: {
          gap: spacing.xs,
          padding: spacing.sm,
          borderRadius: radii.md,
          backgroundColor: theme.surface.subtle,
        },
        input: {
          minHeight: touchTargetMin,
          paddingHorizontal: spacing.md,
          borderRadius: radii.md,
          borderWidth: 1,
          borderColor: theme.surface.border,
          color: theme.surface.textPrimary,
          backgroundColor: theme.surface.card,
          fontSize: typography.sizes.body,
        },
        option: {
          minHeight: touchTargetMin,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        },
        optionName: { flex: 1, fontSize: typography.sizes.body, color: theme.surface.textPrimary },
        optionMeta: { fontSize: typography.sizes.caption, color: theme.surface.textSecondary },
        resultRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          padding: spacing.md,
          borderRadius: radii.md,
          borderWidth: 1,
          borderColor: theme.surface.border,
          backgroundColor: theme.surface.card,
        },
        badge: {
          minWidth: 56,
          minHeight: touchTargetMin - 8,
          paddingHorizontal: spacing.sm,
          borderRadius: radii.sm,
          backgroundColor: theme.lineBadge.defaultBg,
          alignItems: 'center',
          justifyContent: 'center',
        },
        badgeText: {
          color: theme.lineBadge.defaultText,
          fontSize: typography.sizes.body,
          fontWeight: '800',
          ...typography.tabularNums,
        },
        resultInfo: { flex: 1, gap: 2 },
        resultTitle: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        resultSub: { fontSize: typography.sizes.caption, color: theme.surface.textSecondary },
        resultTimeCol: { alignItems: 'flex-end' },
        resultWait: {
          fontSize: typography.sizes.subtitle,
          fontWeight: '800',
          color: theme.surface.textPrimary,
          ...typography.tabularNums,
        },
        empty: { fontSize: typography.sizes.body, color: theme.surface.textSecondary },
      }),
    [destination, theme]
  );

  return (
    <View style={styles.container} testID="stop-pass-through-filter">
      <Pressable
        testID="stop-pass-through-toggle"
        accessibilityRole="button"
        accessibilityLabel={
          destination ? `Passa por ${destination.stopName}. Alterar filtro` : 'Filtrar linhas que passam por um destino'
        }
        style={styles.toggle}
        onPress={() => setPickerOpen((open) => !open)}
      >
        <RouteIcon
          size={18}
          color={destination ? theme.accent.primaryText : theme.surface.textPrimary}
        />
        <Text style={styles.toggleText} numberOfLines={1}>
          {destination ? `Passa por ${destination.stopName}` : 'Passa por...'}
        </Text>
        {destination ? (
          <Pressable
            testID="pass-through-clear-button"
            accessibilityRole="button"
            accessibilityLabel="Remover filtro Passa por"
            hitSlop={12}
            onPress={() => {
              setPickerOpen(false);
              onClear();
            }}
          >
            <X size={18} color={theme.accent.primaryText} />
          </Pressable>
        ) : null}
      </Pressable>

      {isPickerOpen ? (
        <View style={styles.picker} testID="pass-through-picker">
          <TextInput
            testID="pass-through-search-input"
            style={styles.input}
            value={query}
            onChangeText={setQuery}
            placeholder="Parada, TI ou estação BRT de destino"
            placeholderTextColor={theme.surface.textMuted}
            accessibilityLabel="Buscar destino"
          />
          {visibleOptions.length === 0 ? (
            <Text style={styles.empty} testID="pass-through-options-empty">
              Nenhum destino encontrado nesta parada.
            </Text>
          ) : (
            visibleOptions.map((option, index) => (
              <Pressable
                key={option.stopId}
                testID={`pass-through-option-${index}`}
                accessibilityRole="button"
                style={styles.option}
                onPress={() => {
                  setPickerOpen(false);
                  setQuery('');
                  onSelectDestination(option);
                }}
              >
                <Text style={styles.optionName} numberOfLines={2}>
                  {option.stopName}
                </Text>
                <Text style={styles.optionMeta}>
                  {[categoryTag(option.stopCategory), `${option.routeCount} linhas`]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </Pressable>
            ))
          )}
        </View>
      ) : null}

      {destination ? (
        isLoading ? (
          <ActivityIndicator size="small" color={theme.accent.primary} />
        ) : lines.length === 0 ? (
          <Text style={styles.empty} testID="pass-through-empty">
            Nenhuma linha desta parada passa por {destination.stopName}.
          </Text>
        ) : (
          lines.map((line) => (
            <Pressable
              key={`${line.routeId}-${line.directionId}`}
              testID={`pass-through-result-${line.routeShortName}-${line.directionId}`}
              accessibilityRole="button"
              accessibilityLabel={`Linha ${line.routeShortName}, ${
                line.nextWaitSeconds === null
                  ? 'sem mais partidas hoje'
                  : `próxima partida ${formatWait(line.nextWaitSeconds)}`
              }, trajeto de ${formatMinutes(line.travelSeconds)}. Abrir ficha da linha`}
              style={styles.resultRow}
              onPress={() => onOpenLineDetails?.(line)}
            >
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{line.routeShortName}</Text>
              </View>
              <View style={styles.resultInfo}>
                <Text style={styles.resultTitle} numberOfLines={1}>
                  Sentido {line.tripHeadsign}
                </Text>
                <Text style={styles.resultSub}>Trajeto ~{formatMinutes(line.travelSeconds)}</Text>
              </View>
              <View style={styles.resultTimeCol}>
                <Text style={styles.resultWait}>
                  {line.nextWaitSeconds === null ? 'sem mais hoje' : formatWait(line.nextWaitSeconds)}
                </Text>
                {line.nextDepartureSeconds !== null ? (
                  <Text style={styles.resultSub}>{formatSecondsToHHMM(line.nextDepartureSeconds)}</Text>
                ) : null}
              </View>
            </Pressable>
          ))
        )
      ) : null}
    </View>
  );
}
