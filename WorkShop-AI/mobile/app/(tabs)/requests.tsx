import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';

import CustomerRequestsScreen from '@/src/screens/CustomerRequestsScreen';

export default function RequestsTab() {
  const tabBarHeight = useBottomTabBarHeight();
  return <CustomerRequestsScreen bottomContentInset={tabBarHeight} />;
}
