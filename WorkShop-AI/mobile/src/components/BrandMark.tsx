import { Text, View } from 'react-native';

import { brandMarkStyles as styles } from '@/src/styles';

export function BrandMark({ light = false }: { light?: boolean }) {
  return (
    <View style={styles.row}>
      <View style={[styles.mark, light && styles.lightMark]}>
        <View style={styles.dot} />
        <View style={styles.bar} />
      </View>
      <Text style={[styles.name, light && styles.lightText]}>Workshop AI</Text>
    </View>
  );
}
