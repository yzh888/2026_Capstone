import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';

import CustomerBookingsScreen from '@/src/screens/CustomerBookingsScreen';

export default function BookingsTab() {
  const tabBarHeight = useBottomTabBarHeight();
  return <CustomerBookingsScreen bottomContentInset={tabBarHeight} />;
}
