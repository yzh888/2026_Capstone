import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';

import HomeScreen from '@/src/screens/HomeScreen';

export default function CustomerHomeRoute() {
  const tabBarHeight = useBottomTabBarHeight();
  return <HomeScreen bottomContentInset={tabBarHeight} />;
}
