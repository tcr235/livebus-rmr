import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Briefcase, GraduationCap, House, MapPin, Pencil, Plus } from 'lucide-react-native';

import {
  findSavedPlaceByKind,
  MAX_SAVED_PLACES,
  SAVED_PLACE_KIND_LABELS,
  type SavedPlace,
  type SavedPlaceKind,
} from '@/domain/savedPlaces/savedPlaces';
import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface SavedPlacesSectionProps {
  places: readonly SavedPlace[];
  onSelectPlace: (place: SavedPlace) => void;
  onEditPlace: (place: SavedPlace) => void;
  onAddPlace: (kind: SavedPlaceKind) => void;
}

export function savedPlaceIcon(kind: SavedPlaceKind) {
  if (kind === 'home') return House;
  if (kind === 'work') return Briefcase;
  if (kind === 'school') return GraduationCap;
  return MapPin;
}

export function savedPlaceTestId(place: SavedPlace): string {
  return place.kind === 'home' || place.kind === 'work'
    ? `saved-place-${place.kind}`
    : `saved-place-${place.id}`;
}

/** Lugares salvos exibidos no topo da SearchBar (Casa/Trabalho sempre visíveis). */
export function SavedPlacesSection({
  places,
  onSelectPlace,
  onEditPlace,
  onAddPlace,
}: SavedPlacesSectionProps) {
  const theme = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        card: {
          backgroundColor: theme.surface.card,
          borderRadius: radii.lg,
          borderWidth: 1,
          borderColor: theme.surface.border,
          marginTop: spacing.sm,
          overflow: 'hidden',
          ...elevation.floating,
        },
        row: {
          minHeight: touchTargetMin,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          paddingLeft: spacing.lg,
        },
        main: {
          flex: 1,
          minHeight: touchTargetMin,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          paddingVertical: spacing.sm,
        },
        textCol: { flex: 1 },
        title: {
          fontSize: typography.sizes.subtitle,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        sub: { fontSize: typography.sizes.caption, color: theme.surface.textSecondary },
        addTitle: {
          fontSize: typography.sizes.body,
          fontWeight: '600',
          color: theme.accent.primary,
        },
        iconBtn: {
          width: touchTargetMin,
          height: touchTargetMin,
          alignItems: 'center',
          justifyContent: 'center',
        },
      }),
    [theme]
  );

  const missingKinds = (['home', 'work'] as const).filter((k) => !findSavedPlaceByKind(places, k));
  const canAddOther = places.length < MAX_SAVED_PLACES;

  return (
    <View style={styles.card} testID="saved-places-section">
      {places.map((place, idx) => {
        const Icon = savedPlaceIcon(place.kind);
        return (
          <View key={place.id} style={styles.row}>
            <Pressable
              testID={savedPlaceTestId(place)}
              style={styles.main}
              onPress={() => onSelectPlace(place)}
              accessibilityRole="button"
              accessibilityLabel={`Ir para ${place.name}`}
            >
              <Icon size={20} color={theme.accent.primary} />
              <View style={styles.textCol}>
                <Text style={styles.title} numberOfLines={1}>
                  {place.name}
                </Text>
                <Text style={styles.sub} numberOfLines={1}>
                  {place.address ?? 'Local salvo'}
                </Text>
              </View>
            </Pressable>
            <Pressable
              testID={`saved-place-edit-${idx}`}
              style={styles.iconBtn}
              onPress={() => onEditPlace(place)}
              accessibilityRole="button"
              accessibilityLabel={`Editar ${place.name}`}
            >
              <Pencil size={18} color={theme.surface.textSecondary} />
            </Pressable>
          </View>
        );
      })}

      {missingKinds.map((kind) => (
        <Pressable
          key={kind}
          testID={`saved-place-add-${kind}`}
          style={styles.row}
          onPress={() => onAddPlace(kind)}
          accessibilityRole="button"
          accessibilityLabel={`Definir ${SAVED_PLACE_KIND_LABELS[kind]}`}
        >
          <Plus size={20} color={theme.accent.primary} />
          <Text style={[styles.addTitle, styles.main]}>
            Definir {SAVED_PLACE_KIND_LABELS[kind]}
          </Text>
        </Pressable>
      ))}

      {canAddOther && missingKinds.length < 2 ? (
        <Pressable
          testID="saved-place-add-other"
          style={styles.row}
          onPress={() => onAddPlace('other')}
          accessibilityRole="button"
          accessibilityLabel="Adicionar outro lugar"
        >
          <Plus size={20} color={theme.accent.primary} />
          <Text style={[styles.addTitle, styles.main]}>Adicionar lugar</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
