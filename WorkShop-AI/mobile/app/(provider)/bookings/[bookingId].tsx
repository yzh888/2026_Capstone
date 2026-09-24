import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';

import ProviderBookingDetailScreen from '@/src/screens/provider/ProviderBookingDetailScreen';

export default function ProviderBookingDetailRoute() {
  const tabBarHeight = useBottomTabBarHeight();
  return <ProviderBookingDetailScreen bottomContentInset={tabBarHeight} />;
}
