import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';

import CustomerActivityScreen from '@/src/screens/CustomerActivityScreen';

export default function ActivityTab() {
  const tabBarHeight = useBottomTabBarHeight();
  return <CustomerActivityScreen bottomContentInset={tabBarHeight} />;
}
