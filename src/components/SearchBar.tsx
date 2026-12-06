import React, { useMemo, useRef } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Bus, MapPin, Search, X } from 'lucide-react-native';

import type { SearchResult } from '@/domain/models/transit';
import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface SearchBarProps {
  topInset: number;
  query: string;
  results: SearchResult[];
  isOpen: boolean;
  onChangeQuery: (text: string) => void;
  onFocusInput: () => void;
  onClear: () => void;
  onSelectResult: (result: SearchResult) => void;
}

export function SearchBar({
  topInset,
  query,
  results,
  isOpen,
  onChangeQuery,
  onFocusInput,
  onClear,
  onSelectResult,
}: SearchBarProps) {
  const theme = useTheme();
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        wrapper: {
          position: 'absolute',
          top: topInset + spacing.sm,
          left: spacing.lg,
          right: spacing.lg,
          zIndex: 20,
        },
        pill: {
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: touchTargetMin,
          backgroundColor: theme.surface.card,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: theme.surface.border,
          paddingHorizontal: spacing.md,
          gap: spacing.sm,
          ...elevation.floating,
        },
        input: {
          flex: 1,
          fontSize: typography.sizes.subtitle,
          color: theme.surface.textPrimary,
          paddingVertical: spacing.sm,
        },
        clearBtn: {
          minWidth: 36,
          minHeight: 36,
          alignItems: 'center',
          justifyContent: 'center',
        },
        dropdown: {
          marginTop: spacing.xs,
          backgroundColor: theme.surface.card,
          borderRadius: radii.md,
          borderWidth: 1,
          borderColor: theme.surface.border,
          maxHeight: 280,
          overflow: 'hidden',
          ...elevation.floating,
        },
        resultRow: {
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: touchTargetMin,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          borderBottomWidth: 1,
          borderBottomColor: theme.surface.border,
          gap: spacing.sm,
        },
        resultBadge: {
          paddingHorizontal: spacing.sm,
          paddingVertical: 2,
          borderRadius: radii.sm,
          minWidth: 46,
          alignItems: 'center',
        },
        resultBadgeText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
        },
        resultTextCol: {
          flex: 1,
        },
        resultTitle: {
          fontSize: typography.sizes.body,
          fontWeight: '600',
          color: theme.surface.textPrimary,
        },
        resultSub: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
        },
      }),
    [theme, topInset]
  );

  return (
    <View style={styles.wrapper} pointerEvents="box-none">
      <View style={styles.pill}>
        <Search size={20} color={theme.surface.textSecondary} />
        <TextInput
          ref={inputRef}
          testID="search-input"
          style={styles.input}
          value={query}
          onChangeText={onChangeQuery}
          onFocus={onFocusInput}
          onSubmitEditing={() => Keyboard.dismiss()}
          placeholder="Buscar parada, TI ou linha (ex: 2920)"
          placeholderTextColor={theme.surface.textMuted}
          returnKeyType="search"
          autoCorrect={false}
        />
        {query.length > 0 ? (
          <Pressable
            testID="search-clear-button"
            onPress={() => {
              inputRef.current?.blur();
              Keyboard.dismiss();
              onClear();
            }}
            style={styles.clearBtn}
            accessibilityLabel="Limpar busca"
          >
            <X size={18} color={theme.surface.textSecondary} />
          </Pressable>
        ) : null}
      </View>

      {isOpen && results.length > 0 ? (
        <View style={styles.dropdown} testID="search-results-list">
          {results.slice(0, 6).map((item, idx) => {
            if (item.kind === 'stop') {
              const cat = item.stop.stopCategory;
              const badgeBg =
                cat === 'ti'
                  ? theme.stopCategory.tiSoft
                  : cat === 'brt'
                    ? theme.stopCategory.brtSoft
                    : theme.stopCategory.stopSoft;
              const badgeFg =
                cat === 'ti'
                  ? theme.stopCategory.ti
                  : cat === 'brt'
                    ? theme.stopCategory.brt
                    : theme.stopCategory.stop;
              const catLabel = cat === 'ti' ? 'TI' : cat === 'brt' ? 'BRT' : 'PARADA';

              return (
                <Pressable
                  key={`stop-${item.stop.stopId}`}
                  testID={`search-result-${idx}`}
                  style={styles.resultRow}
                  onPress={() => {
                    inputRef.current?.blur();
                    Keyboard.dismiss();
                    onSelectResult(item);
                  }}
                >
                  <MapPin size={18} color={badgeFg} />
                  <View style={styles.resultTextCol}>
                    <Text style={styles.resultTitle} numberOfLines={1}>
                      {item.stop.stopName}
                    </Text>
                    <Text style={styles.resultSub} numberOfLines={1}>
                      {item.stop.stopCode ? `Cód. ${item.stop.stopCode}` : 'Parada RMR'}
                    </Text>
                  </View>
                  <View style={[styles.resultBadge, { backgroundColor: badgeBg }]}>
                    <Text style={[styles.resultBadgeText, { color: badgeFg }]}>{catLabel}</Text>
                  </View>
                </Pressable>
              );
            }

            return (
              <Pressable
                key={`route-${item.route.routeId}`}
                testID={`search-result-${idx}`}
                style={styles.resultRow}
                onPress={() => {
                  inputRef.current?.blur();
                  Keyboard.dismiss();
                  onSelectResult(item);
                }}
              >
                <Bus size={18} color={theme.accent.primary} />
                <View style={styles.resultTextCol}>
                  <Text style={styles.resultTitle} numberOfLines={1}>
                    {item.route.routeLongName}
                  </Text>
                  <Text style={styles.resultSub} numberOfLines={1}>
                    Parada principal: {item.primaryStop.stopName}
                  </Text>
                </View>
                <View style={[styles.resultBadge, { backgroundColor: theme.lineBadge.defaultBg }]}>
                  <Text style={[styles.resultBadgeText, { color: theme.lineBadge.defaultText }]}>
                    {item.route.routeShortName}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
