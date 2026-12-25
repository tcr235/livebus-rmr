import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { X } from 'lucide-react-native';

import type { RoutePreviewState } from '@/domain/models/transit';
import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface RouteDirectionBannerProps {
  preview: RoutePreviewState | null;
  topInset: number;
  onClose: () => void;
}

export function RouteDirectionBanner({
  preview,
  topInset,
  onClose,
}: RouteDirectionBannerProps) {
  const theme = useTheme();

  const styles = useMemo(
    () =>
      StyleSheet.create({
        card: {
          position: 'absolute',
          top: topInset + spacing.sm + touchTargetMin + spacing.xs,
          left: spacing.lg,
          right: spacing.lg,
          backgroundColor: theme.surface.card,
          borderRadius: radii.md,
          borderWidth: 1,
          borderColor: theme.surface.border,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
          zIndex: 15,
          ...elevation.floating,
        },
        lineBadge: {
          paddingHorizontal: spacing.sm,
          paddingVertical: 4,
          borderRadius: radii.sm,
          backgroundColor: theme.lineBadge.defaultBg,
        },
        lineText: {
          color: theme.lineBadge.defaultText,
          fontSize: typography.sizes.body,
          fontWeight: '800',
          ...typography.tabularNums,
        },
        dirBadge: {
          paddingHorizontal: spacing.sm,
          paddingVertical: 2,
          borderRadius: radii.sm,
        },
        dirText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
        },
        infoCol: {
          flex: 1,
          gap: 2,
        },
        topMetaRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
        },
        directionTitle: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.surface.textPrimary,
          flexShrink: 1,
        },
        hint: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
        },
        closeBtn: {
          minWidth: touchTargetMin - 6,
          minHeight: touchTargetMin - 6,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: radii.pill,
          backgroundColor: theme.surface.subtle,
        },
      }),
    [theme, topInset]
  );

  if (!preview) {
    return null;
  }

  const { direction } = preview;
  const isInbound = direction.directionId === 1;
  const dirBg = isInbound ? theme.direction.inboundBg : theme.direction.outboundBg;
  const dirFg = isInbound ? theme.direction.inboundText : theme.direction.outboundText;

  return (
    <View style={styles.card} testID="route-preview-banner">
      <View style={styles.lineBadge}>
        <Text style={styles.lineText}>{direction.route.routeShortName}</Text>
      </View>

      <View style={styles.infoCol}>
        <View style={styles.topMetaRow}>
          <View style={[styles.dirBadge, { backgroundColor: dirBg }]}>
            <Text style={[styles.dirText, { color: dirFg }]}>{direction.directionTag}</Text>
          </View>
          <Text style={styles.directionTitle} numberOfLines={1}>
            {direction.directionLabel}
          </Text>
        </View>
        <Text style={styles.hint} numberOfLines={1}>
          Toque em uma parada da rota para ver horários
        </Text>
      </View>

      <Pressable accessibilityRole="button"
        testID="route-preview-close-button"
        style={styles.closeBtn}
        onPress={onClose}
        accessibilityLabel="Fechar visualização da linha"
      >
        <X size={18} color={theme.surface.textPrimary} />
      </Pressable>
    </View>
  );
}
