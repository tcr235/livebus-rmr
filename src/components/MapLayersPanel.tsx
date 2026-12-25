import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { Bike, Bus, Layers, ListOrdered, Route, Volume2, X, Zap } from 'lucide-react-native';

import type { MapLayerVisibility } from '@/domain/models/micromobility';
import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface MapLayersPanelProps {
  visible: boolean;
  bottomOffset: number;
  layers: MapLayerVisibility;
  isScooterConfigured: boolean;
  onToggleLayer: (key: keyof MapLayerVisibility) => void;
  /** Acessibilidade (opcional): anúncios falados de chegada e lista alternativa de paradas. */
  announceArrivals?: boolean;
  onToggleAnnounceArrivals?: () => void;
  onOpenAccessibleStopList?: () => void;
  onClose: () => void;
}

export function MapLayersPanel({
  visible,
  bottomOffset,
  layers,
  isScooterConfigured,
  onToggleLayer,
  announceArrivals = false,
  onToggleAnnounceArrivals,
  onOpenAccessibleStopList,
  onClose,
}: MapLayersPanelProps) {
  const theme = useTheme();

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          position: 'absolute',
          left: spacing.lg,
          right: spacing.lg,
          bottom: bottomOffset,
          backgroundColor: theme.surface.card,
          borderRadius: radii.lg,
          borderWidth: 1,
          borderColor: theme.surface.border,
          padding: spacing.md,
          gap: spacing.xs,
          zIndex: 28,
          ...elevation.floating,
        },
        header: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingBottom: spacing.xs,
          borderBottomWidth: 1,
          borderBottomColor: theme.surface.border,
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
          minWidth: 40,
          minHeight: 40,
          borderRadius: radii.pill,
          backgroundColor: theme.surface.subtle,
          alignItems: 'center',
          justifyContent: 'center',
        },
        row: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          minHeight: touchTargetMin,
          gap: spacing.sm,
          paddingVertical: spacing.xs,
        },
        rowDisabled: {
          opacity: 0.6,
        },
        rowLeft: {
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
        },
        iconBox: {
          width: 34,
          height: 34,
          borderRadius: radii.sm,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.surface.subtle,
        },
        rowTextCol: {
          flex: 1,
        },
        rowLabel: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        rowSub: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
        },
      }),
    [bottomOffset, theme]
  );

  if (!visible) {
    return null;
  }

  return (
    <View style={styles.container} testID="map-layers-panel">
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Layers size={18} color={theme.accent.primary} />
          <Text style={styles.title}>Camadas do mapa</Text>
        </View>
        <Pressable accessibilityRole="button"
          testID="map-layers-close-button"
          style={styles.closeBtn}
          onPress={onClose}
          accessibilityLabel="Fechar camadas do mapa"
        >
          <X size={18} color={theme.surface.textPrimary} />
        </Pressable>
      </View>

      <Pressable
        testID="layer-toggle-stops"
        accessibilityRole="switch"
        accessibilityState={{ checked: layers.stops }}
        style={styles.row}
        onPress={() => onToggleLayer('stops')}
      >
        <View style={styles.rowLeft}>
          <View style={[styles.iconBox, { backgroundColor: theme.stopCategory.tiSoft }]}>
            <Bus size={18} color={theme.stopCategory.ti} />
          </View>
          <View style={styles.rowTextCol}>
            <Text style={styles.rowLabel}>Paradas e TIs</Text>
            <Text style={styles.rowSub}>Terminais, estações BRT e paradas (zoom 13,5+)</Text>
          </View>
        </View>
        <Switch
          value={layers.stops}
          onValueChange={() => onToggleLayer('stops')}
          trackColor={{ true: theme.accent.primary, false: theme.surface.border }}
        />
      </Pressable>

      <Pressable
        testID="layer-toggle-bikeStations"
        accessibilityRole="switch"
        accessibilityState={{ checked: layers.bikeStations }}
        style={styles.row}
        onPress={() => onToggleLayer('bikeStations')}
      >
        <View style={styles.rowLeft}>
          <View style={[styles.iconBox, { backgroundColor: theme.micromobility.bikeSoft }]}>
            <Bike size={18} color={theme.micromobility.bike} />
          </View>
          <View style={styles.rowTextCol}>
            <Text style={styles.rowLabel}>Estações de Bike (Bike PE)</Text>
            <Text style={styles.rowSub}>Bikes e vagas no viewport (zoom 13+)</Text>
          </View>
        </View>
        <Switch
          value={layers.bikeStations}
          onValueChange={() => onToggleLayer('bikeStations')}
          trackColor={{ true: theme.micromobility.bike, false: theme.surface.border }}
        />
      </Pressable>

      <Pressable
        testID="layer-toggle-cyclingNetwork"
        accessibilityRole="switch"
        accessibilityState={{ checked: layers.cyclingNetwork }}
        style={styles.row}
        onPress={() => onToggleLayer('cyclingNetwork')}
      >
        <View style={styles.rowLeft}>
          <View style={[styles.iconBox, { backgroundColor: theme.micromobility.bikeSoft }]}>
            <Route size={18} color={theme.micromobility.ciclovia} />
          </View>
          <View style={styles.rowTextCol}>
            <Text style={styles.rowLabel}>Ciclovias e Ciclofaixas</Text>
            <Text style={styles.rowSub}>Malha ciclável de Recife e Olinda</Text>
          </View>
        </View>
        <Switch
          value={layers.cyclingNetwork}
          onValueChange={() => onToggleLayer('cyclingNetwork')}
          trackColor={{ true: theme.micromobility.ciclovia, false: theme.surface.border }}
        />
      </Pressable>

      <Pressable
        testID="layer-toggle-scooters"
        accessibilityRole="switch"
        accessibilityState={{ checked: layers.scooters }}
        style={[styles.row, !isScooterConfigured && styles.rowDisabled]}
        disabled={!isScooterConfigured}
        onPress={() => onToggleLayer('scooters')}
      >
        <View style={styles.rowLeft}>
          <View style={styles.iconBox}>
            <Zap
              size={18}
              color={
                isScooterConfigured ? theme.micromobility.scooter : theme.surface.textMuted
              }
            />
          </View>
          <View style={styles.rowTextCol}>
            <Text style={styles.rowLabel}>Patinetes Elétricos</Text>
            <Text style={styles.rowSub}>
              {isScooterConfigured
                ? 'Patinetes disponíveis via GBFS'
                : 'Sem API pública ativa na RMR'}
            </Text>
          </View>
        </View>
        <Switch
          value={layers.scooters}
          disabled={!isScooterConfigured}
          onValueChange={() => onToggleLayer('scooters')}
          trackColor={{ true: theme.micromobility.scooter, false: theme.surface.border }}
        />
      </Pressable>

      {onToggleAnnounceArrivals ? (
        <Pressable
          testID="a11y-announce-toggle"
          style={styles.row}
          onPress={onToggleAnnounceArrivals}
          accessibilityRole="switch"
          accessibilityState={{ checked: announceArrivals }}
          accessibilityLabel="Anunciar chegadas"
          accessibilityHint="Fala por voz a aproximação do ônibus e mudanças de tempo no Modo Foco e no alerta de desembarque"
        >
          <View style={styles.rowLeft}>
            <View style={styles.iconBox}>
              <Volume2 size={18} color={theme.accent.primary} />
            </View>
            <View style={styles.rowTextCol}>
              <Text style={styles.rowLabel}>Anunciar chegadas</Text>
              <Text style={styles.rowSub}>Voz (TalkBack) no Modo Foco e ao descer</Text>
            </View>
          </View>
          <Switch
            value={announceArrivals}
            onValueChange={onToggleAnnounceArrivals}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            trackColor={{ true: theme.accent.primary, false: theme.surface.border }}
          />
        </Pressable>
      ) : null}

      {onOpenAccessibleStopList ? (
        <Pressable
          testID="a11y-stop-list-button"
          style={styles.row}
          onPress={onOpenAccessibleStopList}
          accessibilityRole="button"
          accessibilityLabel="Lista de paradas próximas"
          accessibilityHint="Abre uma lista navegável das paradas perto do centro do mapa, alternativa ao mapa"
        >
          <View style={styles.rowLeft}>
            <View style={styles.iconBox}>
              <ListOrdered size={18} color={theme.accent.primary} />
            </View>
            <View style={styles.rowTextCol}>
              <Text style={styles.rowLabel}>Lista de paradas</Text>
              <Text style={styles.rowSub}>Alternativa acessível ao mapa</Text>
            </View>
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}
