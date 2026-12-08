import {NativeModules} from "react-native";

// A Modal's window resizes for the keyboard itself, except where Android enforces edge-to-edge (MainActivity decides).
export const keyboardAvoidingBehavior = NativeModules.ConfigModule?.EDGE_TO_EDGE_ENFORCED ? 'padding' : undefined;
