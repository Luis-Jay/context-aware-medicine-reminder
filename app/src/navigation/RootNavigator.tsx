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
import SettingsScreen from "../screens/SettingsScreen";
import EnrollmentScreen from "../screens/onboarding/EnrollmentScreen";
import ConsentReceiptScreen from "../screens/onboarding/ConsentReceiptScreen";
import CompatibilityCheckScreen from "../screens/onboarding/CompatibilityCheckScreen";
import WithdrawnScreen from "../screens/onboarding/WithdrawnScreen";
import { ActivityIndicator, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, fonts, radii, shadow } from "../theme";
import { useStudy } from "../study/StudyContext";

export type MainTabParamList = {
  HomeTab: undefined;
  MedicationsTab: undefined;
  LocationTab: undefined;
  SettingsTab: undefined;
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

const TAB_ICONS: Record<keyof MainTabParamList, [keyof typeof Ionicons.glyphMap, keyof typeof Ionicons.glyphMap]> = {
  HomeTab: ["home", "home-outline"],
  MedicationsTab: ["medkit", "medkit-outline"],
  LocationTab: ["location", "location-outline"],
  SettingsTab: ["settings", "settings-outline"],
};

function MainTabs() {
  const insets = useSafeAreaInsets();
  const { arm } = useStudy();
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: {
          height: 88 + insets.bottom,
          paddingBottom: Math.max(insets.bottom, 10),
          paddingTop: 10,
          backgroundColor: colors.surface,
          borderTopWidth: 0,
          borderTopLeftRadius: radii.lg,
          borderTopRightRadius: radii.lg,
          position: "absolute",
          ...shadow,
          shadowOffset: { width: 0, height: -4 },
        },
        tabBarLabelStyle: { fontSize: 15, fontFamily: fonts.bold, marginTop: 2 },
        tabBarIcon: ({ color, focused }) => {
          const [filled, outline] = TAB_ICONS[route.name as keyof MainTabParamList];
          return (
            <View style={{ width: 58, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: focused ? colors.primarySoft : "transparent" }}>
              <Ionicons name={focused ? filled : outline} size={26} color={color} />
            </View>
          );
        },
      })}
    >
      <Tab.Screen name="HomeTab" component={HomeScreen} options={{ tabBarLabel: "Home" }} />
      <Tab.Screen name="MedicationsTab" component={MedicationsScreen} options={{ tabBarLabel: "Medicines" }} />
      {/* Location features exist only in the context-aware version; the fixed-time version never uses location. */}
      {arm === "context-aware" && <Tab.Screen name="LocationTab" component={LocationScreen} options={{ tabBarLabel: "My place" }} />}
      <Tab.Screen name="SettingsTab" component={SettingsScreen} options={{ tabBarLabel: "Settings" }} />
    </Tab.Navigator>
  );
}

/**
 * Gates the app on enrollment state: consent (Ch.III E) -> consent receipt ->
 * compatibility check (Ch.III J) -> study. A withdrawn participant only sees
 * the withdrawal confirmation.
 */
export default function RootNavigator() {
  const { loading, participant } = useStudy();
  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.background }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }
  if (!participant) return <EnrollmentScreen />;
  if (participant.withdrawnAt !== null) return <WithdrawnScreen />;
  if (participant.consentReceiptViewedAt === null) return <ConsentReceiptScreen />;
  if (participant.compatibilityCheckedAt === null) return <CompatibilityCheckScreen />;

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
