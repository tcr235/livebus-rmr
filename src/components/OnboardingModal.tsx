import React, { useCallback, useContext, useMemo } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Bus,
  CalendarClock,
  Check,
  MapPin,
  PictureInPicture2,
  Radio,
  WifiOff,
} from 'lucide-react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import {
  elevation,
  radii,
  spacing,
  touchTargetMin,
  typography,
  type ThemePalette,
} from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import {
  ONBOARDING_STEPS,
  type OnboardingIconKey,
  type OnboardingStepIndex,
  type OnboardingTone,
} from './onboarding/onboardingSteps';

const ZERO_INSETS = { top: 0, bottom: 0, left: 0, right: 0 };

export interface OnboardingModalProps {
  visible: boolean;
  currentStep: OnboardingStepIndex;
  onNext: () => void;
  onBack: () => void;
  onSkip: () => void;
  onFinish: () => void;
}

function triggerLightHaptic(): void {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

function resolveToneColors(
  theme: ThemePalette,
  tone: OnboardingTone
): { fg: string; bg: string } {
  switch (tone) {
    case 'fluid':
      return { fg: theme.traffic.fluid, bg: theme.traffic.fluidSoft };
    case 'moderate':
      return { fg: theme.traffic.moderate, bg: theme.traffic.moderateSoft };
    case 'ti':
      return { fg: theme.stopCategory.ti, bg: theme.stopCategory.tiSoft };
    case 'accent':
      return { fg: theme.accent.primary, bg: theme.accent.primarySoft };
  }
}

function renderOnboardingIcon(
  icon: OnboardingIconKey,
  color: string,
  size: number
) {
  switch (icon) {
    case 'calendarClock':
      return <CalendarClock size={size} color={color} />;
    case 'wifiOff':
      return <WifiOff size={size} color={color} />;
    case 'mapPin':
      return <MapPin size={size} color={color} />;
    case 'bus':
      return <Bus size={size} color={color} />;
    case 'activity':
      return <Activity size={size} color={color} />;
    case 'radio':
      return <Radio size={size} color={color} />;
    case 'pictureInPicture':
      return <PictureInPicture2 size={size} color={color} />;
  }
}

export function OnboardingModal({
  visible,
  currentStep,
  onNext,
  onBack,
  onSkip,
  onFinish,
}: OnboardingModalProps) {
  const theme = useTheme();
  const insets = useContext(SafeAreaInsetsContext) ?? ZERO_INSETS;
  const step = ONBOARDING_STEPS[currentStep];
  const isLastStep = currentStep === 1;

  const handleNext = useCallback(() => {
    triggerLightHaptic();
    onNext();
  }, [onNext]);

  const handleBack = useCallback(() => {
    triggerLightHaptic();
    onBack();
  }, [onBack]);

  const handleSkip = useCallback(() => {
    triggerLightHaptic();
    onSkip();
  }, [onSkip]);

  const handleFinish = useCallback(() => {
    triggerLightHaptic();
    onFinish();
  }, [onFinish]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          backgroundColor: theme.surface.background,
          paddingTop: insets.top + spacing.sm,
        },
        topBar: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.xs,
          gap: spacing.md,
        },
        progressGroup: {
          flex: 1,
          gap: spacing.xs,
        },
        stepIndicator: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.surface.textSecondary,
          ...typography.tabularNums,
        },
        dotsRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
        },
        dot: {
          height: 6,
          width: 24,
          borderRadius: radii.pill,
          backgroundColor: theme.surface.border,
        },
        dotActive: {
          width: 40,
          backgroundColor: theme.accent.primary,
        },
        skipButton: {
          minWidth: touchTargetMin,
          minHeight: touchTargetMin,
          paddingHorizontal: spacing.md,
          borderRadius: radii.pill,
          alignItems: 'center',
          justifyContent: 'center',
        },
        skipText: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.surface.textSecondary,
        },
        scrollContent: {
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.md,
          paddingBottom: spacing.xl,
          gap: spacing.lg,
        },
        heroBlock: {
          gap: spacing.sm,
        },
        heroIconBadge: {
          width: 56,
          height: 56,
          borderRadius: radii.lg,
          backgroundColor: theme.accent.primarySoft,
          alignItems: 'center',
          justifyContent: 'center',
        },
        eyebrowPill: {
          alignSelf: 'flex-start',
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.xs,
          borderRadius: radii.pill,
          backgroundColor: theme.accent.primarySoft,
        },
        eyebrowText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.accent.primary,
        },
        title: {
          fontSize: typography.sizes.etaHero,
          lineHeight: 30,
          fontWeight: '800',
          color: theme.surface.textPrimary,
        },
        subtitle: {
          fontSize: typography.sizes.subtitle,
          lineHeight: 22,
          color: theme.surface.textSecondary,
        },
        highlightsCard: {
          backgroundColor: theme.surface.card,
          borderRadius: radii.lg,
          borderWidth: 1,
          borderColor: theme.surface.border,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.sm,
          ...elevation.card,
        },
        highlightRow: {
          flexDirection: 'row',
          alignItems: 'flex-start',
          gap: spacing.md,
          paddingVertical: spacing.md,
        },
        highlightDivider: {
          borderTopWidth: 1,
          borderTopColor: theme.surface.border,
        },
        highlightIconBadge: {
          width: 40,
          height: 40,
          borderRadius: radii.md,
          alignItems: 'center',
          justifyContent: 'center',
        },
        highlightBody: {
          flex: 1,
          gap: spacing.xs,
        },
        highlightTitle: {
          fontSize: typography.sizes.subtitle,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        highlightDesc: {
          fontSize: typography.sizes.body,
          lineHeight: 20,
          color: theme.surface.textSecondary,
        },
        footer: {
          backgroundColor: theme.surface.card,
          borderTopWidth: 1,
          borderTopColor: theme.surface.border,
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.md,
          paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.xs,
        },
        footerRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
        },
        primaryButton: {
          minHeight: touchTargetMin,
          borderRadius: radii.md,
          backgroundColor: theme.accent.primary,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.sm,
          paddingHorizontal: spacing.lg,
        },
        primaryButtonFlex: {
          flex: 1,
        },
        primaryButtonText: {
          fontSize: typography.sizes.subtitle,
          fontWeight: '800',
          color: theme.accent.primaryText,
        },
        secondaryButton: {
          minHeight: touchTargetMin,
          borderRadius: radii.md,
          backgroundColor: theme.surface.subtle,
          borderWidth: 1,
          borderColor: theme.surface.border,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.xs,
          paddingHorizontal: spacing.lg,
        },
        secondaryButtonText: {
          fontSize: typography.sizes.subtitle,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        pressed: {
          opacity: 0.8,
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
      animationType="fade"
      presentationStyle="pageSheet"
      onRequestClose={isLastStep ? handleBack : handleSkip}
    >
      <View testID="onboarding-modal" style={styles.container}>
        <View style={styles.topBar}>
          <View style={styles.progressGroup}>
            <Text testID="onboarding-step-indicator" style={styles.stepIndicator}>
              {`Passo ${currentStep + 1} de ${ONBOARDING_STEPS.length}`}
            </Text>
            <View style={styles.dotsRow}>
              {ONBOARDING_STEPS.map((item) => (
                <View
                  key={item.id}
                  testID={`onboarding-dot-${item.stepIndex}`}
                  style={[
                    styles.dot,
                    item.stepIndex === currentStep && styles.dotActive,
                  ]}
                />
              ))}
            </View>
          </View>

          <Pressable
            testID="onboarding-skip-button"
            accessibilityRole="button"
            accessibilityLabel="Pular introdução"
            onPress={handleSkip}
            style={({ pressed }) => [
              styles.skipButton,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.skipText}>Pular</Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.heroBlock}>
            <View style={styles.heroIconBadge}>
              {renderOnboardingIcon(step.heroIcon, theme.accent.primary, 28)}
            </View>
            <View style={styles.eyebrowPill}>
              <Text style={styles.eyebrowText}>{step.eyebrow}</Text>
            </View>
            <Text
              testID="onboarding-step-title"
              accessibilityRole="header"
              style={styles.title}
            >
              {step.title}
            </Text>
            <Text
              testID="onboarding-step-description"
              style={styles.subtitle}
            >
              {step.subtitle}
            </Text>
          </View>

          <View style={styles.highlightsCard}>
            {step.highlights.map((item, idx) => {
              const colors = resolveToneColors(theme, item.tone);
              return (
                <View
                  key={item.id}
                  testID={`onboarding-highlight-${item.id}`}
                  style={[
                    styles.highlightRow,
                    idx > 0 && styles.highlightDivider,
                  ]}
                >
                  <View
                    style={[
                      styles.highlightIconBadge,
                      { backgroundColor: colors.bg },
                    ]}
                  >
                    {renderOnboardingIcon(item.icon, colors.fg, 20)}
                  </View>
                  <View style={styles.highlightBody}>
                    <Text style={styles.highlightTitle}>{item.title}</Text>
                    <Text style={styles.highlightDesc}>
                      {item.description}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>

        <View style={styles.footer}>
          {isLastStep ? (
            <View style={styles.footerRow}>
              <Pressable
                testID="onboarding-back-button"
                accessibilityRole="button"
                accessibilityLabel="Voltar para o passo anterior"
                onPress={handleBack}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  pressed && styles.pressed,
                ]}
              >
                <ArrowLeft size={18} color={theme.surface.textPrimary} />
                <Text style={styles.secondaryButtonText}>Voltar</Text>
              </Pressable>

              <Pressable
                testID="onboarding-finish-button"
                accessibilityRole="button"
                accessibilityLabel="Concluir introdução e começar a usar"
                onPress={handleFinish}
                style={({ pressed }) => [
                  styles.primaryButton,
                  styles.primaryButtonFlex,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.primaryButtonText}>Começar</Text>
                <Check size={18} color={theme.accent.primaryText} />
              </Pressable>
            </View>
          ) : (
            <Pressable
              testID="onboarding-next-button"
              accessibilityRole="button"
              accessibilityLabel="Avançar para o próximo passo"
              onPress={handleNext}
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.primaryButtonText}>Próximo</Text>
              <ArrowRight size={18} color={theme.accent.primaryText} />
            </Pressable>
          )}
        </View>
      </View>
    </Modal>
  );
}
