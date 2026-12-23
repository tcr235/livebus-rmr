export const DEFAULT_FEEDBACK_EMAIL = 'thiagoconterocha@gmail.com';

export interface StopFeedbackContext {
  stopId: string;
  stopName: string;
  stopCode?: string | null;
  dbVersion: string;
  routeShortName?: string | null;
}

export interface StopFeedbackOptions {
  feedbackUrl?: string;
  fallbackEmail?: string;
}

function cleanOptional(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function buildStopFeedbackMailto(
  context: StopFeedbackContext,
  recipientEmail: string = DEFAULT_FEEDBACK_EMAIL
): string {
  const recipient = cleanOptional(recipientEmail) ?? DEFAULT_FEEDBACK_EMAIL;
  const stopCode = cleanOptional(context.stopCode);
  const routeShortName = cleanOptional(context.routeShortName);

  const subject = `[Busão RMR] Problema na parada ${context.stopName} (${context.stopId})`;
  const bodyLines = [
    `stop_id: ${context.stopId}`,
    `Parada: ${context.stopName}`,
    ...(stopCode ? [`Código: ${stopCode}`] : []),
    ...(routeShortName ? [`Linha filtrada: ${routeShortName}`] : []),
    `dbVersion: ${context.dbVersion}`,
    '',
    'Descrição do problema:',
    '',
  ];

  const body = bodyLines.join('\n');
  return `mailto:${recipient}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function buildStopFeedbackUrl(
  context: StopFeedbackContext,
  options?: StopFeedbackOptions
): string {
  const rawUrl = (
    options?.feedbackUrl !== undefined
      ? options.feedbackUrl
      : (process.env.EXPO_PUBLIC_FEEDBACK_URL ?? '')
  ).trim();

  const fallbackEmail = options?.fallbackEmail ?? DEFAULT_FEEDBACK_EMAIL;

  if (!rawUrl) {
    return buildStopFeedbackMailto(context, fallbackEmail);
  }

  if (/^mailto:/i.test(rawUrl)) {
    const withoutScheme = rawUrl.slice('mailto:'.length);
    const recipient = cleanOptional(withoutScheme.split('?')[0]) ?? fallbackEmail;
    return buildStopFeedbackMailto(context, recipient);
  }

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return buildStopFeedbackMailto(context, fallbackEmail);
    }

    parsed.searchParams.set('stop_id', context.stopId);
    parsed.searchParams.set('stop_name', context.stopName);
    parsed.searchParams.set('db_version', context.dbVersion);

    const stopCode = cleanOptional(context.stopCode);
    if (stopCode) {
      parsed.searchParams.set('stop_code', stopCode);
    }

    const routeShortName = cleanOptional(context.routeShortName);
    if (routeShortName) {
      parsed.searchParams.set('route', routeShortName);
    }

    return parsed.toString();
  } catch {
    return buildStopFeedbackMailto(context, fallbackEmail);
  }
}
