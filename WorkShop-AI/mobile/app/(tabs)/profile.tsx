import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';

import CustomerProfileScreen from '@/src/screens/CustomerProfileScreen';

export default function ProfileTab() {
  const tabBarHeight = useBottomTabBarHeight();
  return <CustomerProfileScreen bottomContentInset={tabBarHeight} />;
}
