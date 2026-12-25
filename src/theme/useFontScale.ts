import { useWindowDimensions } from 'react-native';

import {
  LARGE_FONT_SCALE_THRESHOLD,
  MAX_FONT_SCALE,
  clampFontScale,
  scaleMinHeight,
} from './tokens';

export interface FontScaleInfo {
  fontScale: number;
  isLargeFont: boolean;
  /** Use em `maxFontSizeMultiplier` dos <Text> para respeitar até 200%. */
  maxFontSizeMultiplier: number;
  /** `numberOfLines` adaptativo: 1 em fonte normal, `largeLines` em fonte ampliada. */
  lines: (normal: number, large?: number) => number | undefined;
  minHeight: (base: number) => number;
}

export function useFontScale(): FontScaleInfo {
  const { fontScale } = useWindowDimensions();
  const clamped = clampFontScale(fontScale);
  const isLargeFont = clamped >= LARGE_FONT_SCALE_THRESHOLD;
  return {
    fontScale: clamped,
    isLargeFont,
    maxFontSizeMultiplier: MAX_FONT_SCALE,
    // Em fonte ampliada removemos o truncamento: texto nunca é cortado.
    lines: (normal, large) => (isLargeFont ? large : normal),
    minHeight: (base) => scaleMinHeight(base, clamped),
  };
}
