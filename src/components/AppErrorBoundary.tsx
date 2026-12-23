import React, { Component, useContext, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { AlertTriangle, RotateCcw } from 'lucide-react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const ZERO_INSETS = { top: 0, bottom: 0, left: 0, right: 0 };

export interface ErrorRecoveryViewProps {
  error: Error | null;
  onRetry: () => void;
}

export function ErrorRecoveryView({ error, onRetry }: ErrorRecoveryViewProps) {
  const theme = useTheme();
  const insets = useContext(SafeAreaInsetsContext) ?? ZERO_INSETS;
  const trimmedMessage = error?.message?.trim() ?? '';

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.surface.background,
          paddingTop: insets.top + spacing.xl,
          paddingBottom: insets.bottom + spacing.xl,
          paddingHorizontal: spacing.xl,
        },
        card: {
          width: '100%',
          maxWidth: 420,
          alignItems: 'center',
          gap: spacing.md,
          padding: spacing.xl,
          borderRadius: radii.lg,
          borderWidth: 1,
          borderColor: theme.surface.border,
          backgroundColor: theme.surface.card,
          ...elevation.card,
        },
        iconBadge: {
          width: 56,
          height: 56,
          borderRadius: radii.pill,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.traffic.intenseSoft,
        },
        title: {
          fontSize: typography.sizes.title,
          fontWeight: '800',
          color: theme.surface.textPrimary,
          textAlign: 'center',
        },
        description: {
          fontSize: typography.sizes.body,
          lineHeight: 20,
          color: theme.surface.textSecondary,
          textAlign: 'center',
        },
        detailBox: {
          width: '100%',
          padding: spacing.md,
          borderRadius: radii.md,
          borderWidth: 1,
          borderColor: theme.surface.border,
          backgroundColor: theme.surface.subtle,
        },
        detailText: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textMuted,
          textAlign: 'center',
        },
        retryButton: {
          width: '100%',
          minHeight: touchTargetMin,
          minWidth: touchTargetMin,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.sm,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.md,
          borderRadius: radii.md,
          backgroundColor: theme.accent.primary,
        },
        retryButtonPressed: {
          opacity: 0.88,
        },
        retryButtonText: {
          fontSize: typography.sizes.subtitle,
          fontWeight: '700',
          color: theme.accent.primaryText,
        },
      }),
    [insets.bottom, insets.top, theme]
  );

  const handlePressRetry = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    onRetry();
  };

  return (
    <View testID="error-boundary-screen" style={styles.container}>
      <View style={styles.card}>
        <View style={styles.iconBadge}>
          <AlertTriangle size={28} color={theme.traffic.intense} />
        </View>

        <Text
          testID="error-boundary-title"
          accessibilityRole="header"
          style={styles.title}
        >
          Algo deu errado
        </Text>

        <Text testID="error-boundary-description" style={styles.description}>
          Ocorreu um erro inesperado ao exibir esta tela. Você pode tentar recarregar o aplicativo.
        </Text>

        {trimmedMessage.length > 0 ? (
          <View style={styles.detailBox}>
            <Text testID="error-boundary-message" numberOfLines={4} style={styles.detailText}>
              {trimmedMessage}
            </Text>
          </View>
        ) : null}

        <Pressable
          testID="error-boundary-retry-button"
          accessibilityRole="button"
          accessibilityLabel="Tentar novamente"
          onPress={handlePressRetry}
          style={({ pressed }) => [styles.retryButton, pressed && styles.retryButtonPressed]}
        >
          <RotateCcw size={18} color={theme.accent.primaryText} />
          <Text style={styles.retryButtonText}>Tentar novamente</Text>
        </Pressable>
      </View>
    </View>
  );
}

export interface AppErrorBoundaryProps {
  children: React.ReactNode;
  onError?: (error: Error, errorInfo: React.ErrorInfo) => void;
  onReset?: () => void;
}

interface AppErrorBoundaryState {
  error: Error | null;
  resetKey: number;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = {
    error: null,
    resetKey: 0,
  };

  static getDerivedStateFromError(error: Error): Partial<AppErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    this.props.onError?.(error, errorInfo);
    if (
      !this.props.onError &&
      typeof __DEV__ !== 'undefined' &&
      __DEV__ &&
      process.env.NODE_ENV !== 'test'
    ) {
      console.error('[AppErrorBoundary]', error, errorInfo.componentStack);
    }
  }

  private handleRetry = (): void => {
    this.props.onReset?.();
    this.setState((prev) => ({
      error: null,
      resetKey: prev.resetKey + 1,
    }));
  };

  render(): React.ReactNode {
    if (this.state.error) {
      return <ErrorRecoveryView error={this.state.error} onRetry={this.handleRetry} />;
    }

    return <React.Fragment key={this.state.resetKey}>{this.props.children}</React.Fragment>;
  }
}
