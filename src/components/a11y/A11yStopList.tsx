import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Building2, Bus, TrainFront, X } from 'lucide-react-native';

import { buildAccessibleStopList } from '@/domain/accessibility/visibleStopList';
import type { Stop } from '@/domain/models/transit';
import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useFontScale } from '@/theme/useFontScale';
import { useTheme } from '@/theme/useTheme';

interface A11yStopListProps {
  visible: boolean;
  stops: readonly Stop[];
  center: { lat: number; lon: number };
  topInset: number;
  onSelectStop: (stop: Stop) => void;
  onClose: () => void;
}

export function A11yStopList({
  visible,
  stops,
  center,
  topInset,
  onSelectStop,
  onClose,
}: A11yStopListProps) {
  const theme = useTheme();
  const font = useFontScale();
  const items = useMemo(
    () => (visible ? buildAccessibleStopList(stops, center) : []),
    [center, stops, visible]
  );

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          position: 'absolute',
          top: topInset + spacing.sm,
          left: spacing.lg,
          right: spacing.lg,
          bottom: spacing.xl,
          backgroundColor: theme.surface.card,
          borderRadius: radii.lg,
          borderWidth: 1,
          borderColor: theme.surface.border,
          zIndex: 40,
          ...elevation.floating,
        },
        header: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
          padding: spacing.md,
          borderBottomWidth: 1,
          borderBottomColor: theme.surface.border,
        },
        title: {
          flex: 1,
          fontSize: typography.sizes.title,
          fontWeight: '800',
          color: theme.surface.textPrimary,
        },
        closeBtn: {
          minWidth: touchTargetMin,
          minHeight: touchTargetMin,
          alignItems: 'center',
          justifyContent: 'center',
        },
        list: { padding: spacing.sm, gap: spacing.xs },
        item: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          minHeight: font.minHeight(touchTargetMin),
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          borderRadius: radii.md,
          backgroundColor: theme.surface.subtle,
        },
        itemTextCol: { flex: 1 },
        itemName: {
          fontSize: typography.sizes.subtitle,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        itemMeta: {
          fontSize: typography.sizes.body,
          color: theme.surface.textSecondary,
          ...typography.tabularNums,
        },
        empty: {
          padding: spacing.lg,
          fontSize: typography.sizes.body,
          color: theme.surface.textSecondary,
        },
      }),
    [font, theme, topInset]
  );

  if (!visible) return null;

  return (
    <View style={styles.container} testID="a11y-stop-list" accessibilityViewIsModal>
      <View style={styles.header}>
        <Text
          style={styles.title}
          accessibilityRole="header"
          maxFontSizeMultiplier={font.maxFontSizeMultiplier}
        >
          Paradas próximas ao centro do mapa
        </Text>
        <Pressable
          testID="a11y-stop-list-close"
          style={styles.closeBtn}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Fechar lista de paradas"
        >
          <X size={22} color={theme.surface.textPrimary} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.list}>
        {items.length === 0 ? (
          <Text style={styles.empty} testID="a11y-stop-list-empty">
            Nenhuma parada encontrada perto do centro do mapa. Mova o mapa ou aproxime o zoom.
          </Text>
        ) : (
          items.map((item, idx) => {
            const Icon =
              item.stop.stopCategory === 'ti'
                ? Building2
                : item.stop.stopCategory === 'brt'
                  ? TrainFront
                  : Bus;
            return (
              <Pressable
                key={item.stop.stopId}
                testID={`a11y-stop-list-item-${idx}`}
                style={styles.item}
                onPress={() => onSelectStop(item.stop)}
                accessibilityRole="button"
                accessibilityLabel={item.spokenLabel}
                accessibilityHint="Abre os horários e chegadas desta parada"
              >
                <Icon size={20} color={theme.accent.primary} />
                <View style={styles.itemTextCol}>
                  <Text style={styles.itemName} maxFontSizeMultiplier={font.maxFontSizeMultiplier}>
                    {item.stop.stopName}
                  </Text>
                  <Text style={styles.itemMeta} maxFontSizeMultiplier={font.maxFontSizeMultiplier}>
                    {Math.round(item.distanceMeters)} m
                  </Text>
                </View>
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}
