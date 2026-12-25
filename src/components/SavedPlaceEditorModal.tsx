import React, { useMemo } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Crosshair, LocateFixed, Trash2 } from 'lucide-react-native';

import {
  MAX_SAVED_PLACE_NAME_LENGTH,
  SAVED_PLACE_KIND_LABELS,
  SAVED_PLACE_KINDS,
  type SavedPlace,
} from '@/domain/savedPlaces/savedPlaces';
import { radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { triggerLightHaptic } from './mainMap/haptics';
import { type SavedPlaceDraftParams, useSavedPlaceDraft } from './mainMap/useSavedPlaceDraft';

interface SavedPlaceEditorModalProps extends SavedPlaceDraftParams {
  visible: boolean;
  onDelete: (place: SavedPlace) => void;
}

function EditorForm({ onDelete, onDone, ...draftParams }: Omit<SavedPlaceEditorModalProps, 'visible'>) {
  const theme = useTheme();
  const draft = useSavedPlaceDraft({ ...draftParams, onDone });
  const { editing } = draftParams;

  const styles = useMemo(
    () =>
      StyleSheet.create({
        backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' },
        sheet: {
          maxHeight: '88%',
          backgroundColor: theme.surface.card,
          borderTopLeftRadius: radii.lg,
          borderTopRightRadius: radii.lg,
          padding: spacing.lg,
        },
        title: {
          fontSize: typography.sizes.title,
          fontWeight: '800',
          color: theme.surface.textPrimary,
          marginBottom: spacing.md,
        },
        label: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.surface.textSecondary,
          marginTop: spacing.md,
          marginBottom: spacing.xs,
        },
        input: {
          minHeight: touchTargetMin,
          borderRadius: radii.md,
          borderWidth: 1,
          borderColor: theme.surface.border,
          backgroundColor: theme.surface.subtle,
          paddingHorizontal: spacing.md,
          fontSize: typography.sizes.subtitle,
          color: theme.surface.textPrimary,
        },
        chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
        chip: {
          minHeight: touchTargetMin,
          paddingHorizontal: spacing.lg,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: theme.surface.border,
          alignItems: 'center',
          justifyContent: 'center',
        },
        chipActive: { backgroundColor: theme.accent.primary, borderColor: theme.accent.primary },
        chipText: { fontSize: typography.sizes.body, fontWeight: '600', color: theme.surface.textPrimary },
        chipTextActive: { color: theme.accent.primaryText },
        suggestion: {
          minHeight: touchTargetMin,
          justifyContent: 'center',
          paddingVertical: spacing.sm,
          borderBottomWidth: 1,
          borderBottomColor: theme.surface.border,
        },
        suggestionTitle: { fontSize: typography.sizes.body, fontWeight: '600', color: theme.surface.textPrimary },
        suggestionSub: { fontSize: typography.sizes.caption, color: theme.surface.textSecondary },
        quickRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
        quickBtn: {
          flex: 1,
          minHeight: touchTargetMin,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.xs,
          borderRadius: radii.md,
          borderWidth: 1,
          borderColor: theme.accent.primary,
        },
        quickText: { fontSize: typography.sizes.body, fontWeight: '600', color: theme.accent.primary },
        chosen: { marginTop: spacing.sm, fontSize: typography.sizes.body, color: theme.surface.textSecondary },
        error: { marginTop: spacing.sm, fontSize: typography.sizes.body, fontWeight: '600', color: theme.traffic.intense },
        actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
        primary: {
          flex: 1,
          minHeight: touchTargetMin,
          borderRadius: radii.pill,
          backgroundColor: theme.accent.primary,
          alignItems: 'center',
          justifyContent: 'center',
        },
        primaryText: { fontSize: typography.sizes.subtitle, fontWeight: '700', color: theme.accent.primaryText },
        secondary: {
          minHeight: touchTargetMin,
          paddingHorizontal: spacing.lg,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: theme.surface.border,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.xs,
        },
        secondaryText: { fontSize: typography.sizes.body, fontWeight: '600', color: theme.surface.textPrimary },
      }),
    [theme]
  );

  return (
    <View style={styles.backdrop}>
      <View style={styles.sheet} testID="saved-place-editor">
        <ScrollView keyboardShouldPersistTaps="handled">
          <Text style={styles.title}>{editing ? 'Editar lugar' : 'Novo lugar salvo'}</Text>

          <Text style={styles.label}>Tipo</Text>
          <View style={styles.chips}>
            {SAVED_PLACE_KINDS.map((k) => (
              <Pressable
                key={k}
                testID={`saved-place-kind-chip-${k}`}
                style={[styles.chip, draft.kind === k && styles.chipActive]}
                onPress={() => draft.setKind(k)}
                accessibilityRole="button"
              >
                <Text style={[styles.chipText, draft.kind === k && styles.chipTextActive]}>
                  {SAVED_PLACE_KIND_LABELS[k]}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.label}>Nome</Text>
          <TextInput
            testID="saved-place-name-input"
            style={styles.input}
            value={draft.name}
            onChangeText={draft.changeName}
            maxLength={MAX_SAVED_PLACE_NAME_LENGTH}
            placeholder="Ex.: Casa da vovó"
            placeholderTextColor={theme.surface.textMuted}
          />

          <Text style={styles.label}>Endereço</Text>
          <TextInput
            testID="saved-place-address-input"
            style={styles.input}
            value={draft.query}
            onChangeText={draft.changeQuery}
            placeholder="Buscar endereço ou local"
            placeholderTextColor={theme.surface.textMuted}
            autoCorrect={false}
          />
          {draft.suggestions.map((s, idx) => (
            <Pressable accessibilityRole="button"
              key={s.id}
              testID={`saved-place-suggestion-${idx}`}
              style={styles.suggestion}
              onPress={() => draft.pickSuggestion(s)}
            >
              <Text style={styles.suggestionTitle} numberOfLines={1}>{s.label}</Text>
              <Text style={styles.suggestionSub} numberOfLines={1}>{s.subtitle}</Text>
            </Pressable>
          ))}

          <View style={styles.quickRow}>
            <Pressable
              testID="saved-place-use-gps"
              style={styles.quickBtn}
              onPress={() => void draft.useGps()}
              accessibilityRole="button"
            >
              <LocateFixed size={18} color={theme.accent.primary} />
              <Text style={styles.quickText}>Estou aqui</Text>
            </Pressable>
            <Pressable
              testID="saved-place-use-map-center"
              style={styles.quickBtn}
              onPress={() => void draft.useMapCenter()}
              accessibilityRole="button"
            >
              <Crosshair size={18} color={theme.accent.primary} />
              <Text style={styles.quickText}>Pino no mapa</Text>
            </Pressable>
          </View>

          {draft.location ? (
            <Text style={styles.chosen} testID="saved-place-chosen-location">
              {draft.location.address ?? `${draft.location.lat.toFixed(4)}, ${draft.location.lon.toFixed(4)}`}
            </Text>
          ) : null}
          {draft.error ? (
            <Text style={styles.error} testID="saved-place-error">{draft.error}</Text>
          ) : null}

          <View style={styles.actions}>
            {editing ? (
              <Pressable
                testID="saved-place-delete-button"
                style={styles.secondary}
                onPress={() => {
                  triggerLightHaptic();
                  onDelete(editing);
                }}
                accessibilityRole="button"
              >
                <Trash2 size={18} color={theme.traffic.intense} />
                <Text style={styles.secondaryText}>Remover</Text>
              </Pressable>
            ) : (
              <Pressable
                testID="saved-place-cancel-button"
                style={styles.secondary}
                onPress={onDone}
                accessibilityRole="button"
              >
                <Text style={styles.secondaryText}>Cancelar</Text>
              </Pressable>
            )}
            <Pressable
              testID="saved-place-save-button"
              style={styles.primary}
              onPress={() => {
                triggerLightHaptic();
                void draft.submit();
              }}
              accessibilityRole="button"
            >
              <Text style={styles.primaryText}>Salvar</Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

export function SavedPlaceEditorModal({ visible, ...formProps }: SavedPlaceEditorModalProps) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={formProps.onDone}>
      {visible ? (
        <EditorForm
          key={formProps.editing ? `edit-${formProps.editing.id}` : `new-${formProps.presetKind}`}
          {...formProps}
        />
      ) : null}
    </Modal>
  );
}
