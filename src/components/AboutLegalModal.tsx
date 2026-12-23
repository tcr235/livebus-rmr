import React, { useCallback, useContext, useMemo } from 'react';
import {
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import {
  Bike,
  Bus,
  Database,
  ExternalLink,
  Layers,
  Map as MapIcon,
  ShieldAlert,
  X,
} from 'lucide-react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import {
  elevation,
  radii,
  spacing,
  touchTargetMin,
  typography,
} from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import {
  DATA_SOURCE_ATTRIBUTIONS,
  type DataSourceIconKey,
  LEGAL_DISCLAIMER,
  resolveAppMetadata,
} from './about/aboutData';

const ZERO_INSETS = { top: 0, bottom: 0, left: 0, right: 0 };

export interface AboutLegalModalProps {
  visible: boolean;
  onClose: () => void;
  dbVersion?: string;
  appVersion?: string;
  onOpenUrl?: (url: string) => void | Promise<void>;
}

function renderSourceIcon(icon: DataSourceIconKey, color: string) {
  switch (icon) {
    case 'bus':
      return <Bus size={18} color={color} />;
    case 'map':
      return <MapIcon size={18} color={color} />;
    case 'layers':
      return <Layers size={18} color={color} />;
    case 'bike':
      return <Bike size={18} color={color} />;
  }
}

export function AboutLegalModal({
  visible,
  onClose,
  dbVersion: dbVersionOverride,
  appVersion: appVersionOverride,
  onOpenUrl,
}: AboutLegalModalProps) {
  const theme = useTheme();
  const insets = useContext(SafeAreaInsetsContext) ?? ZERO_INSETS;
  const resolved = resolveAppMetadata();
  const appVersion = appVersionOverride ?? resolved.appVersion;
  const dbVersion = dbVersionOverride ?? resolved.dbVersion;

  const handleClose = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
      () => undefined
    );
    onClose();
  }, [onClose]);

  const handleOpenLink = useCallback(
    (url: string) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
        () => undefined
      );
      const result = onOpenUrl ? onOpenUrl(url) : Linking.openURL(url);
      void Promise.resolve(result).catch(() => undefined);
    },
    [onOpenUrl]
  );

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          backgroundColor: theme.surface.background,
          paddingTop: insets.top + spacing.sm,
          paddingBottom: insets.bottom + spacing.md,
        },
        header: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.sm,
          borderBottomWidth: 1,
          borderBottomColor: theme.surface.border,
          backgroundColor: theme.surface.card,
        },
        headerTitle: {
          flex: 1,
          fontSize: typography.sizes.title,
          fontWeight: '800',
          color: theme.surface.textPrimary,
        },
        closeButton: {
          minWidth: touchTargetMin,
          minHeight: touchTargetMin,
          borderRadius: radii.pill,
          backgroundColor: theme.surface.subtle,
          alignItems: 'center',
          justifyContent: 'center',
        },
        pressed: {
          opacity: 0.78,
        },
        scrollContent: {
          padding: spacing.lg,
          gap: spacing.lg,
        },
        card: {
          backgroundColor: theme.surface.card,
          borderRadius: radii.lg,
          borderWidth: 1,
          borderColor: theme.surface.border,
          padding: spacing.lg,
          gap: spacing.md,
          ...elevation.card,
        },
        cardHeader: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
        },
        iconBadgeWarning: {
          width: 36,
          height: 36,
          borderRadius: radii.sm,
          backgroundColor: theme.traffic.moderateSoft,
          alignItems: 'center',
          justifyContent: 'center',
        },
        iconBadgeAccent: {
          width: 36,
          height: 36,
          borderRadius: radii.sm,
          backgroundColor: theme.accent.primarySoft,
          alignItems: 'center',
          justifyContent: 'center',
        },
        sectionTitle: {
          flex: 1,
          fontSize: typography.sizes.subtitle,
          fontWeight: '800',
          color: theme.surface.textPrimary,
        },
        bodyText: {
          fontSize: typography.sizes.body,
          lineHeight: 20,
          color: theme.surface.textPrimary,
        },
        secondaryText: {
          fontSize: typography.sizes.body,
          lineHeight: 20,
          color: theme.surface.textSecondary,
        },
        linkButton: {
          minHeight: touchTargetMin,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
          paddingHorizontal: spacing.md,
          borderRadius: radii.md,
          backgroundColor: theme.surface.subtle,
          borderWidth: 1,
          borderColor: theme.surface.border,
        },
        linkButtonText: {
          flex: 1,
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.accent.primary,
        },
        sourceItem: {
          gap: spacing.xs,
          paddingTop: spacing.md,
          borderTopWidth: 1,
          borderTopColor: theme.surface.border,
        },
        sourceHeader: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
        },
        sourceName: {
          flex: 1,
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        sourceDesc: {
          fontSize: typography.sizes.caption,
          lineHeight: 18,
          color: theme.surface.textSecondary,
        },
        sourceLicense: {
          fontSize: typography.sizes.caption,
          fontWeight: '600',
          color: theme.surface.textMuted,
        },
        sourceLink: {
          minHeight: touchTargetMin,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
          alignSelf: 'flex-start',
          paddingRight: spacing.sm,
        },
        sourceLinkText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.accent.primary,
        },
        versionRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.md,
          paddingTop: spacing.sm,
          borderTopWidth: 1,
          borderTopColor: theme.surface.border,
        },
        versionLabel: {
          fontSize: typography.sizes.body,
          color: theme.surface.textSecondary,
        },
        versionValue: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.surface.textPrimary,
          ...typography.tabularNums,
        },
      }),
    [insets.bottom, insets.top, theme]
  );

  if (!visible) {
    return null;
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={handleClose}
    >
      <View testID="about-legal-modal" style={styles.container}>
        <View style={styles.header}>
          <Text
            testID="about-modal-title"
            accessibilityRole="header"
            style={styles.headerTitle}
          >
            Sobre, Fontes de Dados e Aviso Legal
          </Text>
          <Pressable
            testID="about-modal-close-button"
            accessibilityRole="button"
            accessibilityLabel="Fechar sobre e aviso legal"
            onPress={handleClose}
            style={({ pressed }) => [
              styles.closeButton,
              pressed && styles.pressed,
            ]}
          >
            <X size={20} color={theme.surface.textPrimary} />
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View testID="about-disclaimer-card" style={styles.card}>
            <View style={styles.cardHeader}>
              <View style={styles.iconBadgeWarning}>
                <ShieldAlert size={20} color={theme.traffic.moderate} />
              </View>
              <Text style={styles.sectionTitle}>{LEGAL_DISCLAIMER.title}</Text>
            </View>

            <Text testID="about-disclaimer-text" style={styles.bodyText}>
              {LEGAL_DISCLAIMER.body}
            </Text>

            <Text style={styles.secondaryText}>
              {LEGAL_DISCLAIMER.secondaryBody}
            </Text>

            <Pressable
              testID="about-official-site-button"
              accessibilityRole="link"
              accessibilityLabel={`Abrir site oficial ${LEGAL_DISCLAIMER.officialSiteDisplay}`}
              onPress={() => handleOpenLink(LEGAL_DISCLAIMER.officialSiteUrl)}
              style={({ pressed }) => [
                styles.linkButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.linkButtonText}>
                {LEGAL_DISCLAIMER.officialSiteDisplay}
              </Text>
              <ExternalLink size={16} color={theme.accent.primary} />
            </Pressable>
          </View>

          <View testID="about-sources-section" style={styles.card}>
            <Text style={styles.sectionTitle}>
              Fontes de Dados e Atribuições
            </Text>

            {DATA_SOURCE_ATTRIBUTIONS.map((source) => (
              <View key={source.id} style={styles.sourceItem}>
                <View style={styles.sourceHeader}>
                  {renderSourceIcon(source.icon, theme.accent.primary)}
                  <Text style={styles.sourceName}>{source.name}</Text>
                </View>
                <Text style={styles.sourceDesc}>{source.description}</Text>
                <Text style={styles.sourceLicense}>{source.licenseLabel}</Text>
                <Pressable
                  testID={source.testID}
                  accessibilityRole="link"
                  accessibilityLabel={`Abrir ${source.name}`}
                  onPress={() => handleOpenLink(source.url)}
                  style={({ pressed }) => [
                    styles.sourceLink,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.sourceLinkText}>{source.urlDisplay}</Text>
                  <ExternalLink size={14} color={theme.accent.primary} />
                </Pressable>
              </View>
            ))}
          </View>

          <View testID="about-version-card" style={styles.card}>
            <View style={styles.cardHeader}>
              <View style={styles.iconBadgeAccent}>
                <Database size={20} color={theme.accent.primary} />
              </View>
              <Text style={styles.sectionTitle}>Versão e Base de Dados</Text>
            </View>

            <View style={styles.versionRow}>
              <Text style={styles.versionLabel}>Aplicativo</Text>
              <Text testID="about-app-version" style={styles.versionValue}>
                {resolved.appName} {appVersion}
              </Text>
            </View>

            <View style={styles.versionRow}>
              <Text style={styles.versionLabel}>Base GTFS (dbVersion)</Text>
              <Text testID="about-db-version" style={styles.versionValue}>
                {dbVersion}
              </Text>
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}
