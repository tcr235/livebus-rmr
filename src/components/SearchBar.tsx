import React, { useCallback, useImperativeHandle, useMemo, useRef } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ArrowLeft, Bus, CornerUpRight, MapPin, Search, X } from 'lucide-react-native';

import type { Route, SearchResult } from '@/domain/models/transit';
import type { SavedPlace, SavedPlaceKind } from '@/domain/savedPlaces/savedPlaces';
import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useFontScale } from '@/theme/useFontScale';
import { useTheme } from '@/theme/useTheme';

import { SavedPlacesSection } from './SavedPlacesSection';

export interface SearchBarHandle {
  blur: () => void;
}

interface SearchBarProps {
  topInset: number;
  query: string;
  results: SearchResult[];
  isOpen: boolean;
  onChangeQuery: (text: string) => void;
  onFocusInput: () => void;
  onClear: () => void;
  onCloseSearch: () => void;
  onSelectResult: (result: SearchResult) => void;
  onOpenRoutePlanner?: () => void;
  onOpenLineDetails?: (route: Route, directionId: number) => void;
  savedPlaces?: readonly SavedPlace[];
  onSelectSavedPlace?: (place: SavedPlace) => void;
  onEditSavedPlace?: (place: SavedPlace) => void;
  onAddSavedPlace?: (kind: SavedPlaceKind) => void;
}

export const SearchBar = React.forwardRef<SearchBarHandle, SearchBarProps>(function SearchBar(
  {
    topInset,
    query,
    results,
    isOpen,
    onChangeQuery,
    onFocusInput,
    onClear,
    onCloseSearch,
    onSelectResult,
    onOpenRoutePlanner,
    onOpenLineDetails,
    savedPlaces,
    onSelectSavedPlace,
    onEditSavedPlace,
    onAddSavedPlace,
  },
  ref
) {
  const theme = useTheme();
  const font = useFontScale();
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  useImperativeHandle(
    ref,
    () => ({
      blur: () => {
        inputRef.current?.blur();
      },
    }),
    []
  );

  const handleClose = useCallback(() => {
    inputRef.current?.blur();
    Keyboard.dismiss();
    onCloseSearch();
  }, [onCloseSearch]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          zIndex: 20,
        },
        backdrop: {
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
        },
        wrapper: {
          marginTop: topInset + spacing.sm,
          marginHorizontal: spacing.lg,
        },
        topRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
        },
        pill: {
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: touchTargetMin,
          backgroundColor: theme.surface.card,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: theme.surface.border,
          paddingLeft: isOpen ? 2 : spacing.md,
          paddingRight: spacing.md,
          gap: isOpen ? spacing.xs : spacing.sm,
          ...elevation.floating,
        },
        backBtn: {
          minWidth: touchTargetMin,
          minHeight: touchTargetMin,
          alignItems: 'center',
          justifyContent: 'center',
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
        routesBtn: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: font.minHeight(touchTargetMin),
          paddingHorizontal: spacing.md,
          borderRadius: radii.pill,
          backgroundColor: theme.accent.primary,
          gap: spacing.xs,
          ...elevation.floating,
        },
        routesBtnText: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.accent.primaryText,
        },
        dropdown: {
          marginTop: spacing.xs,
          backgroundColor: theme.surface.card,
          borderRadius: radii.md,
          borderWidth: 1,
          borderColor: theme.surface.border,
          maxHeight: 340,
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
        badgesCol: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
        },
        directionTag: {
          paddingHorizontal: spacing.sm,
          paddingVertical: 2,
          borderRadius: radii.sm,
        },
        directionTagText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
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
    [font, isOpen, theme, topInset]
  );

  return (
    <View style={styles.container} pointerEvents="box-none">
      {isOpen ? (
        <Pressable
          testID="search-backdrop"
          style={styles.backdrop}
          onPress={handleClose}
          accessibilityRole="button"
          accessibilityLabel="Fechar painel de busca"
        />
      ) : null}

      <View style={styles.wrapper} pointerEvents="box-none">
        <View style={styles.topRow}>
          <View style={styles.pill}>
            {isOpen ? (
              <Pressable
                testID="search-back-button"
                style={styles.backBtn}
                onPress={handleClose}
                accessibilityRole="button"
                accessibilityLabel="Fechar busca"
              >
                <ArrowLeft size={20} color={theme.surface.textPrimary} />
              </Pressable>
            ) : (
              <Search size={20} color={theme.surface.textSecondary} />
            )}

            <TextInput
              ref={inputRef}
              testID="search-input"
              style={styles.input}
              value={query}
              onChangeText={onChangeQuery}
              onFocus={onFocusInput}
              onSubmitEditing={() => Keyboard.dismiss()}
              accessibilityLabel="Buscar parada, TI ou linha"
              accessibilityHint="Digite o nome da parada, do terminal ou o número da linha"
              maxFontSizeMultiplier={font.maxFontSizeMultiplier}
              placeholder="Buscar parada, TI ou linha"
              placeholderTextColor={theme.surface.textMuted}
              returnKeyType="search"
              autoCorrect={false}
            />
            {query.length > 0 ? (
              <Pressable
                testID="search-clear-button"
                onPress={() => onClear()}
                style={styles.clearBtn}
                accessibilityRole="button"
                accessibilityLabel="Limpar busca"
              >
                <X size={18} color={theme.surface.textSecondary} />
              </Pressable>
            ) : null}
          </View>

          {onOpenRoutePlanner ? (
            <Pressable
              testID="open-route-planner-button"
              style={styles.routesBtn}
              onPress={() => {
                inputRef.current?.blur();
                Keyboard.dismiss();
                onOpenRoutePlanner();
              }}
              accessibilityRole="button"
              accessibilityLabel="Abrir planejador de rotas"
            >
              <CornerUpRight size={18} color={theme.accent.primaryText} />
              <Text style={styles.routesBtnText} maxFontSizeMultiplier={font.maxFontSizeMultiplier}>Rotas</Text>
            </Pressable>
          ) : null}
        </View>

        {isOpen && query.length === 0 && savedPlaces && onSelectSavedPlace && onEditSavedPlace && onAddSavedPlace ? (
          <SavedPlacesSection
            places={savedPlaces}
            onSelectPlace={(place) => {
              inputRef.current?.blur();
              Keyboard.dismiss();
              onSelectSavedPlace(place);
            }}
            onEditPlace={onEditSavedPlace}
            onAddPlace={onAddSavedPlace}
          />
        ) : null}

        {isOpen && results.length > 0 ? (
          <ScrollView
            style={styles.dropdown}
            testID="search-results-list"
            keyboardShouldPersistTaps="handled"
          >
            {results.slice(0, 8).map((item, idx) => {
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
                    accessibilityRole="button"
                    accessibilityLabel={`${catLabel === 'TI' ? 'Terminal Integrado' : catLabel === 'BRT' ? 'Estação BRT' : 'Parada'} ${item.stop.stopName}`}
                    accessibilityHint="Abre os horários desta parada"
                    onPress={() => {
                      inputRef.current?.blur();
                      Keyboard.dismiss();
                      onSelectResult(item);
                    }}
                  >
                    <MapPin size={18} color={badgeFg} />
                    <View style={styles.resultTextCol}>
                      <Text style={styles.resultTitle} maxFontSizeMultiplier={font.maxFontSizeMultiplier} numberOfLines={font.lines(1)}>
                        {item.stop.stopName}
                      </Text>
                      <Text style={styles.resultSub} numberOfLines={font.lines(1)}>
                        {item.stop.stopCode ? `Cód. ${item.stop.stopCode}` : 'Parada RMR'}
                      </Text>
                    </View>
                    <View style={[styles.resultBadge, { backgroundColor: badgeBg }]}>
                      <Text style={[styles.resultBadgeText, { color: badgeFg }]}>{catLabel}</Text>
                    </View>
                  </Pressable>
                );
              }

              const isInbound = item.directionId === 1;
              const dirBg = isInbound ? theme.direction.inboundBg : theme.direction.outboundBg;
              const dirFg = isInbound ? theme.direction.inboundText : theme.direction.outboundText;

              return (
                <Pressable
                  key={`route-${item.route.routeId}-d${item.directionId}`}
                  testID={`search-result-${idx}`}
                  style={styles.resultRow}
                  accessibilityRole="button"
                  accessibilityLabel={`Linha ${item.route.routeShortName}, ${item.route.routeLongName}, sentido ${item.directionLabel}`}
                  accessibilityHint="Mostra o trajeto desta linha no mapa"
                  onPress={() => {
                    inputRef.current?.blur();
                    Keyboard.dismiss();
                    onSelectResult(item);
                  }}
                >
                  <Bus size={18} color={theme.accent.primary} />
                  <View style={styles.resultTextCol}>
                    <Text style={styles.resultTitle} maxFontSizeMultiplier={font.maxFontSizeMultiplier} numberOfLines={font.lines(1)}>
                      {item.route.routeShortName} · {item.route.routeLongName}
                    </Text>
                    <Text style={styles.resultSub} numberOfLines={font.lines(1)}>
                      Sentido: {item.directionLabel}
                    </Text>
                  </View>
                  <View style={styles.badgesCol}>
                    <View
                      testID={`search-result-direction-${idx}`}
                      style={[styles.directionTag, { backgroundColor: dirBg }]}
                    >
                      <Text style={[styles.directionTagText, { color: dirFg }]}>
                        {item.directionTag}
                      </Text>
                    </View>
                    {onOpenLineDetails ? (
                      <Pressable
                        testID={`search-result-line-details-${idx}`}
                        accessibilityRole="button"
                        accessibilityLabel={`Abrir ficha da linha ${item.route.routeShortName}`}
                        hitSlop={8}
                        style={[styles.resultBadge, { backgroundColor: theme.lineBadge.defaultBg }]}
                        onPress={() => {
                          inputRef.current?.blur();
                          Keyboard.dismiss();
                          onOpenLineDetails(item.route, item.directionId);
                        }}
                      >
                        <Text style={[styles.resultBadgeText, { color: theme.lineBadge.defaultText }]}>
                          {item.route.routeShortName}
                        </Text>
                      </Pressable>
                    ) : (
                      <View
                        style={[styles.resultBadge, { backgroundColor: theme.lineBadge.defaultBg }]}
                      >
                        <Text style={[styles.resultBadgeText, { color: theme.lineBadge.defaultText }]}>
                          {item.route.routeShortName}
                        </Text>
                      </View>
                    )}
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
      </View>
    </View>
  );
});
