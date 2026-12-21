import React from "react";
import { View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import {
  useFonts,
  Nunito_400Regular,
  Nunito_600SemiBold,
  Nunito_700Bold,
  Nunito_800ExtraBold,
} from "@expo-google-fonts/nunito";
import RootNavigator from "./src/navigation/RootNavigator";
import { StudyProvider } from "./src/study/StudyContext";
import { colors } from "./src/theme";
import AutoBenchmarkScreen from "./src/screens/AutoBenchmarkScreen";
import IntroOverlay from "./src/components/IntroOverlay";

// Separate Firebase Test Lab build only: EXPO_PUBLIC_AUTO_BENCHMARK=1 at build time.
const AUTO_BENCHMARK = process.env.EXPO_PUBLIC_AUTO_BENCHMARK === "1";

export default function App() {
  const [fontsLoaded, fontError] = useFonts({ Nunito_400Regular, Nunito_600SemiBold, Nunito_700Bold, Nunito_800ExtraBold });

  // Fonts are bundled locally, so this is brief. Until then the intro's first
  // frame (identical to the native splash) is shown. If loading fails the app
  // still renders with the system font.
  if (!fontsLoaded && !fontError) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <IntroOverlay ready={false} />
      </View>
    );
  }

  if (AUTO_BENCHMARK) {
    return (
      <SafeAreaProvider>
        <AutoBenchmarkScreen />
        <StatusBar style="dark" />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <StudyProvider>
        <RootNavigator />
      </StudyProvider>
      <IntroOverlay ready />
      <StatusBar style="dark" />
    </SafeAreaProvider>
  );
}
