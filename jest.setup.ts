/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(async () => undefined),
  selectionAsync: jest.fn(async () => undefined),
  notificationAsync: jest.fn(async () => undefined),
  ImpactFeedbackStyle: {
    Light: 'light',
    Medium: 'medium',
    Heavy: 'heavy',
  },
  NotificationFeedbackType: {
    Success: 'success',
    Warning: 'warning',
    Error: 'error',
  },
}));

jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getCurrentPositionAsync: jest.fn(async () => ({
    coords: {
      latitude: -8.0476,
      longitude: -34.8813,
      accuracy: 15,
    },
  })),
  watchPositionAsync: jest.fn(async () => ({
    remove: jest.fn(),
  })),
  Accuracy: {
    Balanced: 3,
    High: 4,
  },
}));

jest.mock('expo-font', () => ({
  isLoaded: jest.fn(() => true),
  loadAsync: jest.fn(async () => undefined),
}));

jest.mock('react-native-reanimated', () => {
  const { View, Text } = require('react-native');
  return {
    __esModule: true,
    default: {
      View,
      Text,
      createAnimatedComponent: (comp: unknown) => comp,
    },
    useSharedValue: (val: unknown) => ({ value: val }),
    useAnimatedStyle: () => ({}),
    withTiming: (val: unknown) => val,
    withRepeat: (val: unknown) => val,
    withSequence: (val: unknown) => val,
    Easing: {
      linear: (v: number) => v,
      ease: (v: number) => v,
      cubic: (v: number) => v,
      out: () => (v: number) => v,
      inOut: () => (v: number) => v,
    },
  };
});

jest.mock('react-native-gesture-handler', () => {
  const { View } = require('react-native');
  return {
    GestureHandlerRootView: View,
    PanGestureHandler: View,
    TapGestureHandler: View,
    State: {},
  };
});

jest.mock('@gorhom/bottom-sheet', () => {
  const ReactActual = require('react') as typeof import('react');
  const { View, ScrollView, FlatList } = require('react-native');

  const BottomSheet = ReactActual.forwardRef(
    (
      props: {
        children?: React.ReactNode;
        index?: number;
        onChange?: (index: number) => void;
      },
      ref: React.Ref<{ snapToIndex: (i: number) => void; close: () => void; collapse: () => void }>
    ) => {
      const [currentIndex, setCurrentIndex] = ReactActual.useState<number>(props.index ?? 1);

      ReactActual.useEffect(() => {
        if (typeof props.index === 'number') {
          setCurrentIndex(props.index);
        }
      }, [props.index]);

      ReactActual.useImperativeHandle(ref, () => ({
        snapToIndex: (idx: number) => {
          setCurrentIndex(idx);
          props.onChange?.(idx);
        },
        collapse: () => {
          setCurrentIndex(0);
          props.onChange?.(0);
        },
        close: () => {
          setCurrentIndex(-1);
          props.onChange?.(-1);
        },
      }));

      if (currentIndex < 0) {
        return null;
      }

      return ReactActual.createElement(
        View,
        { testID: 'bottom-sheet-container', accessibilityState: { expanded: currentIndex > 0 } },
        props.children
      );
    }
  );
  BottomSheet.displayName = 'MockBottomSheet';

  return {
    __esModule: true,
    default: BottomSheet,
    BottomSheetView: View,
    BottomSheetScrollView: ScrollView,
    BottomSheetFlatList: FlatList,
  };
});
