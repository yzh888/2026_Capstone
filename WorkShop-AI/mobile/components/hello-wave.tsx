import Animated from 'react-native-reanimated';

import { helloWaveStyles as styles } from '@/src/styles';

export function HelloWave() {
  return (
    <Animated.Text style={styles.wave}>
      👋
    </Animated.Text>
  );
}
