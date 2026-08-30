import React from "react";
import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import DebugHomeScreen from "../screens/DebugHomeScreen";
import ModelInfoScreen from "../screens/ModelInfoScreen";

export type RootStackParamList = {
  DebugHome: undefined;
  ModelInfo: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

export default function RootNavigator() {
  return (
    <NavigationContainer>
      <Stack.Navigator initialRouteName="DebugHome">
        <Stack.Screen name="DebugHome" component={DebugHomeScreen} options={{ title: "Debug Shell" }} />
        <Stack.Screen name="ModelInfo" component={ModelInfoScreen} options={{ title: "Model Info" }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
