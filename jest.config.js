const sharedTransformIgnorePatterns = [
  'node_modules/(?!(\\.pnpm/[^/]+/node_modules/)?(react-native|@react-native|@react-native-community|expo|@expo|@expo-google-fonts|expo-.*|@maplibre|@gorhom|lucide-react-native|react-native-reanimated|react-native-worklets|react-native-gesture-handler|react-native-screens|react-native-safe-area-context|react-native-svg|zustand))',
];

const sharedModuleNameMapper = {
  '^@/(.*)$': '<rootDir>/src/$1',
  '^lucide-react-native$': '<rootDir>/node_modules/lucide-react-native/dist/cjs/lucide-react-native.js',
};

module.exports = {
  projects: [
    {
      displayName: 'unit',
      preset: 'jest-expo',
      testMatch: ['<rootDir>/tests/unit/**/*.test.{ts,tsx}'],
      setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
      transformIgnorePatterns: sharedTransformIgnorePatterns,
      moduleNameMapper: sharedModuleNameMapper,
    },
    {
      displayName: 'integration',
      preset: 'jest-expo',
      testMatch: ['<rootDir>/tests/integration/**/*.test.{ts,tsx}'],
      setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
      transformIgnorePatterns: sharedTransformIgnorePatterns,
      moduleNameMapper: sharedModuleNameMapper,
    },
  ],
};
