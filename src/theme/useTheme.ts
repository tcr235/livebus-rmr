import { useColorScheme } from 'react-native';

import { darkTheme, lightTheme, type ThemePalette } from './tokens';

export function useTheme(): ThemePalette {
  const scheme = useColorScheme();
  return scheme === 'dark' ? darkTheme : lightTheme;
}
