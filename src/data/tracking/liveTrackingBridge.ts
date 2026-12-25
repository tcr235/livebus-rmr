import { NativeEventEmitter, NativeModules, PermissionsAndroid, Platform } from 'react-native';

export interface LiveTrackingNotificationPayload {
  routeShortName: string;
  stopName: string;
  etaLabel: string;
  distanceLabel: string;
  statusText: string;
  sourceLabel: string;
  progressPercent: number;
}

export interface AlightAlertNotificationPayload {
  title: string;
  body: string;
  severity: 'approaching' | 'imminent' | 'arrived';
}

export interface LiveTrackingBridge {
  requestNotificationPermission(): Promise<boolean>;
  start(payload: LiveTrackingNotificationPayload): Promise<void>;
  update(payload: LiveTrackingNotificationPayload): Promise<void>;
  stop(): Promise<void>;
  setPipAutoEnter(enabled: boolean): Promise<void>;
  subscribePipModeChange(cb: (isInPip: boolean) => void): () => void;
  subscribeStopAction(cb: () => void): () => void;
  notifyAlightAlert?(payload: AlightAlertNotificationPayload): Promise<void>;
  cancelAlightAlert?(): Promise<void>;
  subscribeAlightAlertDismissed?(cb: () => void): () => void;
}

interface NativeLiveBusTrackingModule {
  startTracking?: (
    routeShortName: string,
    stopName: string,
    etaLabel: string,
    distanceLabel: string,
    statusText: string,
    sourceLabel: string,
    progressPercent: number
  ) => void;
  updateTracking?: (
    routeShortName: string,
    stopName: string,
    etaLabel: string,
    distanceLabel: string,
    statusText: string,
    sourceLabel: string,
    progressPercent: number
  ) => void;
  stopTracking?: () => void;
  setPipAutoEnterEnabled?: (enabled: boolean) => void;
  notifyAlightAlert?: (title: string, body: string, severity: string) => void;
  cancelAlightAlert?: () => void;
}

const nativeModule = (
  NativeModules as { LiveBusTracking?: NativeLiveBusTrackingModule }
).LiveBusTracking;

let emitter: NativeEventEmitter | null = null;
function getEmitter(): NativeEventEmitter | null {
  if (!nativeModule || Platform.OS !== 'android') {
    return null;
  }
  if (!emitter) {
    emitter = new NativeEventEmitter(
      nativeModule as unknown as ConstructorParameters<typeof NativeEventEmitter>[0]
    );
  }
  return emitter;
}

/**
 * Ponte segura para Foreground Service + Notificação ao Vivo + Picture-in-Picture no Android,
 * com fallback no-op em Jest, Web e iOS.
 */
export const defaultLiveTrackingBridge: LiveTrackingBridge = {
  async requestNotificationPermission(): Promise<boolean> {
    if (Platform.OS !== 'android') {
      return false;
    }
    const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : 0;
    if (apiLevel < 33) {
      return true;
    }
    try {
      const perm = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
      if (!perm) return true;
      const status = await PermissionsAndroid.request(perm, {
        title: 'Notificações ao vivo de ônibus',
        message:
          'Permita notificações para acompanhar a barra de progresso e a previsão mesmo fora do app.',
        buttonPositive: 'Permitir',
        buttonNegative: 'Agora não',
      });
      return status === PermissionsAndroid.RESULTS.GRANTED;
    } catch {
      return false;
    }
  },

  async start(payload): Promise<void> {
    try {
      nativeModule?.startTracking?.(
        payload.routeShortName,
        payload.stopName,
        payload.etaLabel,
        payload.distanceLabel,
        payload.statusText,
        payload.sourceLabel,
        payload.progressPercent
      );
    } catch {
      // Fallback silencioso caso o binário não contenha o módulo nativo
    }
  },

  async update(payload): Promise<void> {
    try {
      nativeModule?.updateTracking?.(
        payload.routeShortName,
        payload.stopName,
        payload.etaLabel,
        payload.distanceLabel,
        payload.statusText,
        payload.sourceLabel,
        payload.progressPercent
      );
    } catch {
      // Fallback silencioso
    }
  },

  async stop(): Promise<void> {
    try {
      nativeModule?.stopTracking?.();
    } catch {
      // Fallback silencioso
    }
  },

  async setPipAutoEnter(enabled: boolean): Promise<void> {
    try {
      nativeModule?.setPipAutoEnterEnabled?.(enabled);
    } catch {
      // Fallback silencioso
    }
  },

  subscribePipModeChange(cb: (isInPip: boolean) => void): () => void {
    const em = getEmitter();
    if (!em) return () => undefined;
    const sub = em.addListener('LiveBusTrackingPipChanged', (event: { isInPip?: boolean }) => {
      cb(Boolean(event?.isInPip));
    });
    return () => sub.remove();
  },

  subscribeStopAction(cb: () => void): () => void {
    const em = getEmitter();
    if (!em) return () => undefined;
    const sub = em.addListener('LiveBusTrackingStoppedFromNotification', () => {
      cb();
    });
    return () => sub.remove();
  },

  async notifyAlightAlert(payload): Promise<void> {
    try {
      nativeModule?.notifyAlightAlert?.(payload.title, payload.body, payload.severity);
    } catch {
      // Fallback silencioso
    }
  },

  async cancelAlightAlert(): Promise<void> {
    try {
      nativeModule?.cancelAlightAlert?.();
    } catch {
      // Fallback silencioso
    }
  },

  subscribeAlightAlertDismissed(cb: () => void): () => void {
    const em = getEmitter();
    if (!em) return () => undefined;
    const sub = em.addListener('LiveBusTrackingAlightAlertDismissed', () => {
      cb();
    });
    return () => sub.remove();
  },
};
