import { searchResultCardStyles as styles } from '@/src/styles';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Pressable, Text, View } from 'react-native';

import { colors } from '@/src/theme';
import type { SearchResult, SearchSource } from '@/src/types/search';

function formatPrice(amountMinor: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amountMinor / 100);
  } catch {
    return `${currency} ${(amountMinor / 100).toFixed(2)}`;
  }
}

function categoryMark(categoryName: string) {
  return categoryName
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();
}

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
  const aiRank = source === 'ai' && result.rank && result.rank <= 3 ? result.rank : null;

  return (
    <Pressable
      accessibilityLabel={`View ${result.title} by ${result.businessName}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
      <View style={styles.topRow}>
        <View style={styles.mark}>
          <Text style={styles.markText}>{categoryMark(result.categoryName)}</Text>
        </View>
        <View style={styles.heading}>
          <Text style={styles.category}>{result.categoryName}</Text>
          <Text style={styles.title}>{result.title}</Text>
          <Text style={styles.business}>{result.businessName}</Text>
        </View>
      </View>

      <View style={styles.badges}>
        {aiRank ? (
          <View style={styles.aiBadge}>
            <MaterialIcons color={colors.accent} name="auto-awesome" size={15} />
            <Text style={styles.aiBadgeText}>AI recommendation #{aiRank}</Text>
          </View>
        ) : null}
        {result.verificationStatus === 'verified' ? (
          <View style={styles.verifiedBadge}>
            <MaterialIcons color={colors.primary} name="verified" size={16} />
            <Text style={styles.verifiedText}>Verified</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.meta}>
        <View style={styles.metaItem}>
          <MaterialIcons color={colors.accent} name="star" size={17} />
          <Text style={styles.metaText}>
            {result.ratingCount > 0
              ? `${result.ratingAverage.toFixed(1)} (${result.ratingCount})`
              : 'No ratings yet'}
          </Text>
        </View>
        {result.distanceKm !== null ? (
          <View style={styles.metaItem}>
            <MaterialIcons color={colors.muted} name="near-me" size={16} />
            <Text style={styles.metaText}>{result.distanceKm.toFixed(1)} km away</Text>
          </View>
        ) : null}
      </View>

      {result.description ? <Text numberOfLines={3} style={styles.description}>{result.description}</Text> : null}

      {source === 'ai' && result.rankingReasons?.length ? (
        <View style={styles.reasons}>
          <Text style={styles.reasonsTitle}>Why AI recommends this</Text>
          {result.rankingReasons.slice(0, 2).map((reason, index) => (
            <Text key={`${reason}-${index}`} style={styles.reason}>• {reason}</Text>
          ))}
        </View>
      ) : null}

      <View style={styles.footer}>
        <View>
          <Text style={styles.priceLabel}>Listed price</Text>
          <Text style={styles.price}>{formatPrice(result.priceMinor, result.currency)}</Text>
        </View>
        <View style={styles.detailsAction}>
          <Text style={styles.detailsNote}>View details</Text>
          <MaterialIcons color={colors.primary} name="arrow-forward" size={18} />
        </View>
      </View>
      {onToggleCompare ? (
        <Pressable
          accessibilityLabel={`${compared ? 'Remove' : 'Add'} ${result.title} ${compared ? 'from' : 'to'} comparison`}
          disabled={compareDisabled && !compared}
          onPress={(event) => {
            event.stopPropagation();
            onToggleCompare();
          }}
          style={[styles.compareAction, compared && styles.compareActionSelected, compareDisabled && !compared && styles.compareActionDisabled]}>
          <MaterialIcons color={compared ? colors.white : colors.primary} name={compared ? 'check' : 'compare-arrows'} size={18} />
          <Text style={[styles.compareActionText, compared && styles.compareActionTextSelected]}>{compared ? 'Added to comparison' : 'Compare'}</Text>
        </Pressable>
      ) : null}
    </Pressable>
  );
}
