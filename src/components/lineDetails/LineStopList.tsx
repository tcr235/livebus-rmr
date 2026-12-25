import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { formatMinutes } from '@/domain/lineDetails/stopProgress';
import type { LineStopProgress } from '@/domain/lineDetails/types';
import { radii, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface LineStopListProps {
  stops: readonly LineStopProgress[];
}

export function LineStopList({ stops }: LineStopListProps) {
  const theme = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        list: { gap: 2 },
        row: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
          minHeight: 40,
          paddingVertical: spacing.xs,
        },
        dot: { width: 10, height: 10, borderRadius: radii.pill },
        name: { flex: 1, fontSize: typography.sizes.body, color: theme.surface.textPrimary },
        nameHighlight: { fontWeight: '800' },
        badge: { paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radii.sm },
        badgeText: { fontSize: typography.sizes.caption, fontWeight: '800' },
        time: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
          minWidth: 76,
          textAlign: 'right',
          ...typography.tabularNums,
        },
      }),
    [theme]
  );

  return (
    <View style={styles.list} testID="line-stop-list">
      {stops.map((stop, index) => {
        const special = stop.stopCategory !== 'stop';
        const fg =
          stop.stopCategory === 'ti'
            ? theme.stopCategory.ti
            : stop.stopCategory === 'brt'
              ? theme.stopCategory.brt
              : theme.stopCategory.stop;
        const bg =
          stop.stopCategory === 'ti' ? theme.stopCategory.tiSoft : theme.stopCategory.brtSoft;
        const timeLabel =
          index === 0
            ? 'Início'
            : `+${formatMinutes(stop.secondsFromPrevious)} · ${formatMinutes(stop.secondsFromStart)}`;
        return (
          <View
            key={`${stop.stopId}-${stop.stopSequence}`}
            style={styles.row}
            testID={`line-stop-item-${index}`}
            accessible
            accessibilityLabel={`${stop.stopName}${special ? `, ${stop.stopCategory === 'ti' ? 'Terminal Integrado' : 'Estação BRT'}` : ''}, ${index === 0 ? 'início do sentido' : `${formatMinutes(stop.secondsFromStart)} desde o início`}`}
          >
            <View style={[styles.dot, { backgroundColor: fg }]} />
            <Text style={[styles.name, special && styles.nameHighlight]} numberOfLines={2}>
              {stop.stopName}
            </Text>
            {special ? (
              <View style={[styles.badge, { backgroundColor: bg }]}>
                <Text style={[styles.badgeText, { color: fg }]}>
                  {stop.stopCategory === 'ti' ? 'TI' : 'BRT'}
                </Text>
              </View>
            ) : null}
            <Text style={styles.time}>{timeLabel}</Text>
          </View>
        );
      })}
    </View>
  );
}
