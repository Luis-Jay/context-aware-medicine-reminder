import React from "react";
import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import HomeScreen from "../screens/HomeScreen";
import MedicationsScreen from "../screens/MedicationsScreen";
import LocationScreen from "../screens/LocationScreen";
import DeveloperScreen from "../screens/DeveloperScreen";
import DebugHomeScreen from "../screens/DebugHomeScreen";
import ModelInfoScreen from "../screens/ModelInfoScreen";
import EngineStatusScreen from "../screens/EngineStatusScreen";
import ReminderHistoryScreen from "../screens/ReminderHistoryScreen";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "../theme";

export type MainTabParamList = {
  HomeTab: undefined;
  MedicationsTab: undefined;
  LocationTab: undefined;
};

export type RootStackParamList = {
  Main: { screen?: keyof MainTabParamList } | undefined;
  Developer: undefined;
  DebugHome: undefined;
  ModelInfo: undefined;
  EngineStatus: undefined;
  ReminderHistory: undefined;
};

const Tab = createBottomTabNavigator<MainTabParamList>();
const Stack = createNativeStackNavigator<RootStackParamList>();

const TAB_ICONS: Record<keyof MainTabParamList, keyof typeof Ionicons.glyphMap> = {
  HomeTab: "home",
  MedicationsTab: "medkit",
  LocationTab: "location",
};

function MainTabs() {
  const insets = useSafeAreaInsets();
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: { height: 80 + insets.bottom, paddingBottom: Math.max(insets.bottom, 10), paddingTop: 10, backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarLabelStyle: { fontSize: 16, fontWeight: "600" },
        tabBarIcon: ({ color, size }) => (
          <Ionicons name={TAB_ICONS[route.name as keyof MainTabParamList]} size={size + 4} color={color} />
        ),
      })}
    >
      <Tab.Screen name="HomeTab" component={HomeScreen} options={{ tabBarLabel: "Home" }} />
      <Tab.Screen name="MedicationsTab" component={MedicationsScreen} options={{ tabBarLabel: "Medicines" }} />
      <Tab.Screen name="LocationTab" component={LocationScreen} options={{ tabBarLabel: "My place" }} />
    </Tab.Navigator>
  );
}

export default function RootNavigator() {
  return (
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerTintColor: colors.primary }}>
        <Stack.Screen name="Main" component={MainTabs} options={{ headerShown: false }} />
        <Stack.Screen name="Developer" component={DeveloperScreen} options={{ title: "Developer Tools" }} />
        <Stack.Screen name="DebugHome" component={DebugHomeScreen} options={{ title: "Live Sensor Debug" }} />
        <Stack.Screen name="ModelInfo" component={ModelInfoScreen} options={{ title: "Model Info" }} />
        <Stack.Screen name="EngineStatus" component={EngineStatusScreen} options={{ title: "Notification Engine" }} />
        <Stack.Screen name="ReminderHistory" component={ReminderHistoryScreen} options={{ title: "Reminder History" }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
