import React, { useContext, useMemo } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { BellRing, CheckCircle2, Circle, MapPin, X } from 'lucide-react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import type { AlightStopOption, AlightTripSequence } from '@/domain/alightAlert/types';
import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const ZERO_INSETS = { top: 0, bottom: 0, left: 0, right: 0 };

interface AlightStopPickerModalProps {
  visible: boolean;
  isLoading: boolean;
  error: string | null;
  tripSequence: AlightTripSequence | null;
  selectedTargetStop: AlightStopOption | null;
  isAlertActive: boolean;
  onSelectStop: (stop: AlightStopOption) => void;
  onConfirm: () => void;
  onCancelActive?: () => void;
  onClose: () => void;
}

export function AlightStopPickerModal({
  visible,
  isLoading,
  error,
  tripSequence,
  selectedTargetStop,
  isAlertActive,
  onSelectStop,
  onConfirm,
  onCancelActive,
  onClose,
}: AlightStopPickerModalProps) {
  const theme = useTheme();
  const insets = useContext(SafeAreaInsetsContext) ?? ZERO_INSETS;

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          backgroundColor: theme.surface.background,
          paddingTop: insets.top + spacing.sm,
        },
        header: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.sm,
          backgroundColor: theme.surface.card,
          borderBottomWidth: 1,
          borderBottomColor: theme.surface.border,
        },
        headerTitleGroup: {
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
        },
        headerTitle: {
          fontSize: typography.sizes.title,
          fontWeight: '800',
          color: theme.surface.textPrimary,
        },
        headerSubtitle: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
        },
        closeBtn: {
          width: touchTargetMin,
          height: touchTargetMin,
          borderRadius: radii.pill,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.surface.subtle,
        },
        infoBanner: {
          marginHorizontal: spacing.lg,
          marginTop: spacing.md,
          padding: spacing.md,
          borderRadius: radii.md,
          backgroundColor: theme.accent.primarySoft,
          gap: spacing.xs,
        },
        infoText: {
          fontSize: typography.sizes.caption,
          fontWeight: '600',
          color: theme.accent.primary,
        },
        content: {
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.md,
          gap: spacing.sm,
          paddingBottom: spacing.xl,
        },
        stateBox: {
          padding: spacing.xl,
          borderRadius: radii.md,
          backgroundColor: theme.surface.card,
          borderWidth: 1,
          borderColor: theme.surface.border,
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.sm,
          marginTop: spacing.md,
        },
        stateText: {
          fontSize: typography.sizes.body,
          color: theme.surface.textSecondary,
          textAlign: 'center',
        },
        optionRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          minHeight: touchTargetMin + 8,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          borderRadius: radii.md,
          backgroundColor: theme.surface.card,
          borderWidth: 1,
          borderColor: theme.surface.border,
          ...elevation.card,
        },
        optionRowSelected: {
          borderColor: theme.accent.primary,
          borderWidth: 1.5,
          backgroundColor: theme.accent.primarySoft,
        },
        optionBody: {
          flex: 1,
          gap: 2,
        },
        optionName: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        optionMeta: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
          ...typography.tabularNums,
        },
        categoryTag: {
          paddingHorizontal: spacing.sm,
          paddingVertical: 2,
          borderRadius: radii.pill,
          backgroundColor: theme.surface.subtle,
        },
        categoryTagText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.surface.textSecondary,
        },
        footer: {
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.md,
          paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.sm,
          backgroundColor: theme.surface.card,
          borderTopWidth: 1,
          borderTopColor: theme.surface.border,
          gap: spacing.sm,
        },
        confirmBtn: {
          minHeight: touchTargetMin,
          borderRadius: radii.pill,
          backgroundColor: theme.accent.primary,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.xs,
        },
        confirmBtnDisabled: {
          opacity: 0.45,
        },
        confirmBtnText: {
          fontSize: typography.sizes.body,
          fontWeight: '800',
          color: theme.accent.primaryText,
        },
        cancelActiveBtn: {
          minHeight: touchTargetMin - 4,
          borderRadius: radii.pill,
          backgroundColor: theme.traffic.intenseSoft,
          alignItems: 'center',
          justifyContent: 'center',
        },
        cancelActiveBtnText: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.traffic.intense,
        },
      }),
    [insets.bottom, insets.top, theme]
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <View style={styles.container} testID="alight-picker-modal">
        <View style={styles.header}>
          <View style={styles.headerTitleGroup}>
            <BellRing size={22} color={theme.accent.primary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.headerTitle} testID="alight-picker-title">
                Onde você vai descer?
              </Text>
              {tripSequence ? (
                <Text style={styles.headerSubtitle} numberOfLines={1}>
                  Linha {tripSequence.routeShortName} · {tripSequence.tripHeadsign}
                </Text>
              ) : null}
            </View>
          </View>

          <Pressable accessibilityRole="button"
            testID="alight-picker-close-button"
            style={styles.closeBtn}
            onPress={onClose}
            accessibilityLabel="Fechar seleção de parada de desembarque"
          >
            <X size={20} color={theme.surface.textPrimary} />
          </Pressable>
        </View>

        <View style={styles.infoBanner}>
          <Text style={styles.infoText}>
            100% offline via GPS: avisamos em 2 paradas (ou 500 m) e em 1 parada (ou 180 m).
          </Text>
        </View>

        <ScrollView contentContainerStyle={styles.content}>
          {isLoading ? (
            <View style={styles.stateBox} testID="alight-picker-loading">
              <ActivityIndicator size="small" color={theme.accent.primary} />
              <Text style={styles.stateText}>
                Carregando sequência oficial de paradas da viagem...
              </Text>
            </View>
          ) : error || !tripSequence || tripSequence.stops.length === 0 ? (
            <View style={styles.stateBox} testID="alight-picker-empty">
              <MapPin size={22} color={theme.surface.textMuted} />
              <Text style={styles.stateText}>
                {error ?? 'Nenhuma parada posterior disponível para esta viagem.'}
              </Text>
            </View>
          ) : (
            tripSequence.stops.map((stop, index) => {
              const isSelected =
                selectedTargetStop?.stopId === stop.stopId &&
                selectedTargetStop?.stopSequence === stop.stopSequence;
              const stopsAhead = index + 1;

              return (
                <Pressable
                  key={`${stop.stopId}-${stop.stopSequence}`}
                  testID={`alight-stop-option-${index}`}
                  style={[styles.optionRow, isSelected && styles.optionRowSelected]}
                  onPress={() => onSelectStop(stop)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                >
                  {isSelected ? (
                    <CheckCircle2 size={20} color={theme.accent.primary} />
                  ) : (
                    <Circle size={20} color={theme.surface.textMuted} />
                  )}

                  <View style={styles.optionBody}>
                    <Text style={styles.optionName} numberOfLines={2}>
                      {stop.stopName}
                    </Text>
                    <Text style={styles.optionMeta}>
                      Em {stopsAhead} {stopsAhead === 1 ? 'parada' : 'paradas'} · previsto{' '}
                      {stop.scheduledTime}
                    </Text>
                  </View>

                  {stop.stopCategory !== 'stop' ? (
                    <View style={styles.categoryTag}>
                      <Text style={styles.categoryTagText}>
                        {stop.stopCategory.toUpperCase()}
                      </Text>
                    </View>
                  ) : null}
                </Pressable>
              );
            })
          )}
        </ScrollView>

        <View style={styles.footer}>
          <Pressable accessibilityRole="button"
            testID="alight-picker-confirm-button"
            disabled={!selectedTargetStop || isLoading}
            style={[
              styles.confirmBtn,
              (!selectedTargetStop || isLoading) && styles.confirmBtnDisabled,
            ]}
            onPress={onConfirm}
          >
            <BellRing size={18} color={theme.accent.primaryText} />
            <Text style={styles.confirmBtnText}>
              {selectedTargetStop
                ? `Ativar alerta para ${selectedTargetStop.stopName}`
                : 'Selecione uma parada'}
            </Text>
          </Pressable>

          {isAlertActive && onCancelActive ? (
            <Pressable accessibilityRole="button"
              testID="alight-picker-cancel-active-button"
              style={styles.cancelActiveBtn}
              onPress={onCancelActive}
            >
              <Text style={styles.cancelActiveBtnText}>Desativar alerta atual</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}
