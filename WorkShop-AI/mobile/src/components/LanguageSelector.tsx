import { Pressable, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { changeAppLanguage, LANGUAGES } from '@/src/i18n';
import { languageSelectorStyles as styles } from '@/src/styles';

export function LanguageSelector() {
  const { t, i18n } = useTranslation();

  return (
    <View style={styles.container}>
      <Text style={styles.label}>{t('language.label')}</Text>
      <View accessibilityLabel={t('language.label')} accessibilityRole="radiogroup" style={styles.options}>
        {LANGUAGES.map((language) => {
          const selected = i18n.language === language.code;
          return (
            <Pressable
              key={language.code}
              accessibilityHint={t('language.selectorHint')}
              accessibilityLabel={language.label}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => { if (!selected) void changeAppLanguage(language.code); }}
              style={({ pressed }) => [styles.option, selected && styles.optionSelected, pressed && styles.optionPressed]}>
              <Text style={[styles.optionText, selected && styles.optionTextSelected]}>{language.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
