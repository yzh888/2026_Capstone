import { searchResultCardStyles as styles } from '@/src/styles';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { colors } from '@/src/theme';
import type { SearchResult, SearchSource } from '@/src/types/search';
import { formatMoney } from '@/src/utils/format';
import { categoryLabel, formatRating, initialsText, rankingReasonText, upperText } from '@/src/utils/searchText';

export function SearchResultCard({
  onPress,
  onToggleCompare,
  compared = false,
  compareDisabled = false,
  result,
  source,
}: {
  onPress: () => void;
  onToggleCompare?: () => void;
  compared?: boolean;
  compareDisabled?: boolean;
  result: SearchResult;
  source: SearchSource;
}) {
  const { t } = useTranslation();
  const categoryName = categoryLabel(result.categoryName, result.categorySlug);
  const aiRank = source === 'ai' && result.rank && result.rank <= 3 ? result.rank : null;

  return (
    <Pressable
      accessibilityLabel={t('search.mobile.card.viewService', { title: result.title, provider: result.businessName })}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
      <View style={styles.topRow}>
        <View style={styles.mark}>
          <Text style={styles.markText}>{initialsText(categoryName)}</Text>
        </View>
        <View style={styles.heading}>
          <Text style={styles.category}>{upperText(categoryName)}</Text>
          <Text style={styles.title}>{result.title}</Text>
          <Text style={styles.business}>{result.businessName}</Text>
        </View>
      </View>

      <View style={styles.badges}>
        {aiRank ? (
          <View style={styles.aiBadge}>
            <MaterialIcons color={colors.accent} name="auto-awesome" size={15} />
            <Text style={styles.aiBadgeText}>{t('search.card.aiBadge', { rank: aiRank })}</Text>
          </View>
        ) : null}
        {result.verificationStatus === 'verified' ? (
          <View style={styles.verifiedBadge}>
            <MaterialIcons color={colors.primary} name="verified" size={16} />
            <Text style={styles.verifiedText}>{t('search.common.verified')}</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.meta}>
        <View style={styles.metaItem}>
          <MaterialIcons color={colors.accent} name="star" size={17} />
          <Text style={styles.metaText}>
            {result.ratingCount > 0
              ? `${formatRating(result.ratingAverage)} (${result.ratingCount})`
              : t('search.card.noRatings')}
          </Text>
        </View>
        {result.distanceKm !== null ? (
          <View style={styles.metaItem}>
            <MaterialIcons color={colors.muted} name="near-me" size={16} />
            <Text style={styles.metaText}>{t('search.card.kmAway', { distance: formatRating(result.distanceKm) })}</Text>
          </View>
        ) : null}
      </View>

      {result.description ? <Text numberOfLines={3} style={styles.description}>{result.description}</Text> : null}

      {source === 'ai' && result.rankingReasons?.length ? (
        <View style={styles.reasons}>
          <Text style={styles.reasonsTitle}>{t('search.card.whyAi')}</Text>
          {result.rankingReasons.slice(0, 2).map((reason, index) => (
            <Text key={`${reason}-${index}`} style={styles.reason}>
              • {rankingReasonText(reason, result.rankingReasonCodes?.[index])}
            </Text>
          ))}
        </View>
      ) : null}

      <View style={styles.footer}>
        <View>
          <Text style={styles.priceLabel}>{t('search.card.listedPrice')}</Text>
          <Text style={styles.price}>{formatMoney(result.priceMinor, result.currency)}</Text>
        </View>
        <View style={styles.detailsAction}>
          <Text style={styles.detailsNote}>{t('search.card.viewDetails')}</Text>
          <MaterialIcons color={colors.primary} name="arrow-forward" size={18} />
        </View>
      </View>
      {onToggleCompare ? (
        <Pressable
          accessibilityLabel={t(compared ? 'search.mobile.card.removeFromComparison' : 'search.mobile.card.addToComparison', { title: result.title })}
          disabled={compareDisabled && !compared}
          onPress={(event) => {
            event.stopPropagation();
            onToggleCompare();
          }}
          style={[styles.compareAction, compared && styles.compareActionSelected, compareDisabled && !compared && styles.compareActionDisabled]}>
          <MaterialIcons color={compared ? colors.white : colors.primary} name={compared ? 'check' : 'compare-arrows'} size={18} />
          <Text style={[styles.compareActionText, compared && styles.compareActionTextSelected]}>{compared ? t('search.mobile.card.addedToComparison') : t('search.common.compare')}</Text>
        </Pressable>
      ) : null}
    </Pressable>
  );
}
