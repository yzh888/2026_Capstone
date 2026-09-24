import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { customerTabPlaceholderStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';

export default function MessagesPlaceholder() {
  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <View style={styles.container}>
        <Text style={styles.eyebrow}>MESSAGES</Text>
        <Text style={styles.title}>Messages</Text>
        <View style={styles.card}>
          <View style={styles.icon}>
            <MaterialIcons color={colors.primary} name="chat-bubble-outline" size={34} />
          </View>
          <Text style={styles.cardTitle}>Messaging is coming next</Text>
          <Text style={styles.copy}>Messaging will be available here.</Text>
        </View>
      </View>
    </SafeAreaView>
  );
}
