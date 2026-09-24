import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';

import CustomerBookingDetailScreen from '@/src/screens/CustomerBookingDetailScreen';

export default function BookingDetailRoute() {
  const tabBarHeight = useBottomTabBarHeight();
  return <CustomerBookingDetailScreen bottomContentInset={tabBarHeight} />;
}
