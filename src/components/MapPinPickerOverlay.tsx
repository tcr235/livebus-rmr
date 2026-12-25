import React, { useMemo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Check, LocateFixed, MapPin, X } from 'lucide-react-native';

import type { GeocodingPlace } from '@/data/geocoding/types';
import type { RoutePickerField } from '@/store/routePlannerStore';
import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface MapPinPickerOverlayProps {
  field: RoutePickerField;
  topInset: number;
  bottomInset: number;
  isDragging: boolean;
  isResolving: boolean;
  resolvedPlace: GeocodingPlace | null;
  coords: { lat: number; lon: number };
  onUseCurrentLocation?: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}

export function MapPinPickerOverlay({
  field,
  topInset,
  bottomInset,
  isDragging,
  isResolving,
  resolvedPlace,
  coords,
  onUseCurrentLocation,
  onConfirm,
  onCancel,
}: MapPinPickerOverlayProps) {
  const theme = useTheme();
  const pinColor = field === 'origin' ? theme.traffic.fluid : theme.accent.primary;

  const styles = useMemo(
    () =>
      StyleSheet.create({
        root: {
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          zIndex: 35,
        },
        topHintWrap: {
          position: 'absolute',
          top: topInset + spacing.md,
          left: spacing.lg,
          right: spacing.lg,
          alignItems: 'center',
        },
        topHintPill: {
          backgroundColor: theme.surface.card,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: theme.surface.border,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.xs + 2,
          ...elevation.floating,
        },
        topHintText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        centerOverlay: {
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          alignItems: 'center',
          justifyContent: 'center',
        },
        pinAnchor: {
          alignItems: 'center',
          justifyContent: 'flex-end',
          // Desloca o centro visual do ícone para que a ponta encoste exatamente no ponto central
          transform: [{ translateY: isDragging ? -26 : -18 }],
        },
        targetDot: {
          position: 'absolute',
          width: 10,
          height: 10,
          borderRadius: 5,
          backgroundColor: pinColor,
          borderWidth: 2,
          borderColor: theme.surface.card,
          opacity: isDragging ? 0.9 : 0.65,
        },
        bottomWrap: {
          position: 'absolute',
          left: spacing.lg,
          right: spacing.lg,
          bottom: Math.max(bottomInset, spacing.md),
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
        cardHeader: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
        },
        cardTitle: {
          fontSize: typography.sizes.subtitle,
          fontWeight: '800',
          color: theme.surface.textPrimary,
        },
        addressBox: {
          backgroundColor: theme.surface.subtle,
          borderRadius: radii.md,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          borderWidth: 1,
          borderColor: theme.surface.border,
          minHeight: 62,
          justifyContent: 'center',
          gap: 3,
        },
        resolvingRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
        },
        addressLabel: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        addressSub: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
          ...typography.tabularNums,
        },
        gpsQuickBtn: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: touchTargetMin - 4,
          borderRadius: radii.md,
          borderWidth: 1,
          borderColor: theme.accent.primary,
          backgroundColor: theme.accent.primarySoft,
          paddingHorizontal: spacing.md,
          gap: spacing.xs,
        },
        gpsQuickText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.accent.primary,
        },
        actionsRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
        },
        cancelBtn: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: touchTargetMin,
          paddingHorizontal: spacing.lg,
          borderRadius: radii.pill,
          backgroundColor: theme.surface.subtle,
          borderWidth: 1,
          borderColor: theme.surface.border,
          gap: spacing.xs,
        },
        cancelText: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        confirmBtn: {
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: touchTargetMin,
          paddingHorizontal: spacing.lg,
          borderRadius: radii.pill,
          backgroundColor: theme.accent.primary,
          gap: spacing.xs,
        },
        confirmText: {
          fontSize: typography.sizes.body,
          fontWeight: '800',
          color: theme.accent.primaryText,
        },
      }),
    [bottomInset, isDragging, pinColor, theme, topInset]
  );

  const coordsCaption = `${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)}`;

  return (
    <View style={styles.root} pointerEvents="box-none" testID="map-pin-picker-overlay">
      <View style={styles.topHintWrap} pointerEvents="none">
        <View style={styles.topHintPill}>
          <Text style={styles.topHintText}>Arraste o mapa para posicionar o pino</Text>
        </View>
      </View>

      <View style={styles.centerOverlay} pointerEvents="none" testID="map-pin-center">
        <View style={styles.targetDot} />
        <View style={styles.pinAnchor}>
          <MapPin size={38} color={pinColor} fill={theme.surface.card} strokeWidth={2.4} />
        </View>
      </View>

      <View style={styles.bottomWrap} pointerEvents="box-none">
        <View style={styles.card} testID="map-pin-picker-card">
          <View style={styles.cardHeader}>
            <MapPin size={18} color={pinColor} />
            <Text style={styles.cardTitle} testID="map-pin-picker-title">
              {field === 'origin' ? 'Definir origem no mapa' : 'Definir destino no mapa'}
            </Text>
          </View>

          <View style={styles.addressBox} testID="map-pin-picker-address">
            {isDragging ? (
              <Text style={styles.addressSub}>Solte o mapa para atualizar o endereço</Text>
            ) : isResolving ? (
              <View style={styles.resolvingRow}>
                <ActivityIndicator size="small" color={theme.accent.primary} />
                <Text style={styles.addressSub}>Buscando endereço...</Text>
              </View>
            ) : (
              <>
                <Text style={styles.addressLabel} numberOfLines={2}>
                  {resolvedPlace?.label ?? `Ponto no mapa (${coords.lat.toFixed(4)}, ${coords.lon.toFixed(4)})`}
                </Text>
                <Text style={styles.addressSub} numberOfLines={1}>
                  {resolvedPlace?.subtitle
                    ? `${resolvedPlace.subtitle} · ${coordsCaption}`
                    : coordsCaption}
                </Text>
              </>
            )}
          </View>

          {field === 'origin' && onUseCurrentLocation ? (
            <Pressable accessibilityRole="button"
              testID="map-pin-use-gps-button"
              style={styles.gpsQuickBtn}
              onPress={onUseCurrentLocation}
            >
              <LocateFixed size={16} color={theme.accent.primary} />
              <Text style={styles.gpsQuickText}>Usar minha localização atual</Text>
            </Pressable>
          ) : null}

          <View style={styles.actionsRow}>
            <Pressable accessibilityRole="button"
              testID="map-pin-cancel-button"
              style={styles.cancelBtn}
              onPress={onCancel}
            >
              <X size={16} color={theme.surface.textPrimary} />
              <Text style={styles.cancelText}>Cancelar</Text>
            </Pressable>

            <Pressable accessibilityRole="button"
              testID="map-pin-confirm-button"
              style={styles.confirmBtn}
              onPress={onConfirm}
            >
              <Check size={18} color={theme.accent.primaryText} />
              <Text style={styles.confirmText}>Confirmar ponto</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}
