import React, { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  Animated,
  AppState,
  AppStateStatus,
  StyleSheet,
  View,
} from 'react-native';

type VisualizerMode = 'bars' | 'wave' | 'off';

interface IslandVisualizerProps {
  isPlaying: boolean;
  barCount?: number;
  color?: string;
  mode?: VisualizerMode;
  trackKey?: string | null;
}

const MIN_TICK_MS = 16;
const RESET_DEBOUNCE_MS = 120;

const clamp = (value: number, min: number, max: number) => {
  return Math.min(max, Math.max(min, value));
};

const getAmplitude = (timestamp: number, index: number, barCount: number, mode: VisualizerMode) => {
  const waveOffset = mode === 'wave' ? index / Math.max(1, barCount - 1) : index * 0.17;
  const baseWave = Math.sin(timestamp / 170 + waveOffset * Math.PI * 2);
  const accentWave = Math.sin(timestamp / 95 + index * 0.73);
  const raw = 0.55 + baseWave * 0.28 + accentWave * 0.17;

  return clamp(raw, 0.18, 1);
};

const IslandVisualizerComponent: React.FC<IslandVisualizerProps> = ({
  isPlaying,
  barCount = 20,
  color = '#FFFFFF',
  mode = 'bars',
  trackKey,
}) => {
  const bars = useMemo(
    () => Array.from({ length: barCount }, () => new Animated.Value(0.25)),
    [barCount]
  );
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const frameRef = useRef<number | null>(null);
  const lastTickRef = useRef(0);

  const stopFrame = useCallback(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
  }, []);

  const settleBars = useCallback((value: number) => {
    bars.forEach((bar) => {
      bar.stopAnimation();
      Animated.timing(bar, {
        toValue: value,
        duration: 180,
        useNativeDriver: false,
      }).start();
    });
  }, [bars]);

  useEffect(() => {
    if (mode === 'off') {
      stopFrame();
      return;
    }

    const resetTimer = setTimeout(() => {
      settleBars(isPlaying ? 0.35 : 0.2);
    }, RESET_DEBOUNCE_MS);

    return () => clearTimeout(resetTimer);
  }, [bars, isPlaying, mode, settleBars, stopFrame, trackKey]);

  useEffect(() => {
    if (mode === 'off') {
      stopFrame();
      return;
    }

    const tick = (timestamp: number) => {
      if (appStateRef.current !== 'active' || !isPlaying) {
        stopFrame();
        return;
      }

      if (timestamp - lastTickRef.current >= MIN_TICK_MS) {
        lastTickRef.current = timestamp;
        bars.forEach((bar, index) => {
          Animated.timing(bar, {
            toValue: getAmplitude(timestamp, index, bars.length, mode),
            duration: 90,
            useNativeDriver: false,
          }).start();
        });
      }

      frameRef.current = requestAnimationFrame(tick);
    };

    const startFrame = () => {
      if (frameRef.current === null && appStateRef.current === 'active' && isPlaying) {
        frameRef.current = requestAnimationFrame(tick);
      }
    };

    const handleAppStateChange = (nextState: AppStateStatus) => {
      appStateRef.current = nextState;

      if (nextState === 'active') {
        startFrame();
      } else {
        stopFrame();
        settleBars(0.2);
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);

    if (isPlaying) {
      startFrame();
    } else {
      stopFrame();
      settleBars(0.2);
    }

    return () => {
      subscription.remove();
      stopFrame();
      bars.forEach(bar => bar.stopAnimation());
    };
  }, [bars, isPlaying, mode, settleBars, stopFrame]);

  if (mode === 'off') {
    return null;
  }

  return (
    <View style={styles.container} pointerEvents="none">
      {bars.map((bar, index) => {
        const animatedStyle = {
          height: bar.interpolate({
            inputRange: [0, 1],
            outputRange: [5, mode === 'wave' ? 24 : 30],
          }),
          opacity: bar.interpolate({
            inputRange: [0, 1],
            outputRange: [0.45, 1],
          }),
          backgroundColor: color,
        };

        return (
          <Animated.View
            key={`${trackKey ?? 'visualizer'}-${index}`}
            style={[
              styles.bar,
              animatedStyle,
              mode === 'wave' && styles.waveBar,
            ]}
          />
        );
      })}
    </View>
  );
};

export const IslandVisualizer = memo(IslandVisualizerComponent);

const styles = StyleSheet.create({
  container: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 18,
    paddingVertical: 4,
  },
  bar: {
    width: 4,
    borderRadius: 4,
    shadowColor: '#FFFFFF',
    shadowOpacity: 0.2,
    shadowOffset: { width: 0, height: 0 },
    shadowRadius: 6,
  },
  waveBar: {
    width: 3,
  },
});
