import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { randomUUID } from "expo-crypto";
import { createSecureSessionStorage } from "./sessionStorage";

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
const supabasePublishableKey =
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

export const supabaseConfigured = Boolean(
  supabaseUrl && supabasePublishableKey,
);

// Supabase removes the callback fragment as soon as it validates the session.
let initialWebAuthUrl =
  supabaseConfigured && Platform.OS === "web" && typeof window !== "undefined"
    ? window.location.href
    : undefined;

export const takeInitialWebAuthUrl = () => {
  const url = initialWebAuthUrl;
  initialWebAuthUrl = undefined;
  return url;
};

const secureStoreOptions: SecureStore.SecureStoreOptions = {
  keychainService: "blush-bodies.auth",
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};
const authStorage = Platform.OS === "web" ? AsyncStorage : createSecureSessionStorage({
  getItem: (key) => SecureStore.getItemAsync(key, secureStoreOptions),
  setItem: (key, value) => SecureStore.setItemAsync(key, value, secureStoreOptions),
  removeItem: (key) => SecureStore.deleteItemAsync(key, secureStoreOptions),
}, AsyncStorage, randomUUID);

export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(supabaseUrl!, supabasePublishableKey!, {
      auth: {
        storage: authStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: Platform.OS === "web",
      },
    })
  : null;

export const requireSupabase = (): SupabaseClient => {
  if (!supabase)
    throw new Error(
      "Supabase is not configured. Add the Expo public URL and publishable key.",
    );
  return supabase;
};

export const deleteCurrentAccount = async () => {
  const { error } = await requireSupabase().rpc("delete_my_account");
  if (error) throw error;
};

export const signOutCurrentDevice = async () => {
  const { auth } = requireSupabase();
  const { error } = await auth.signOut({ scope: "local" });
  // A network error can follow successful removal of this device's session.
  if (error) {
    const { data, error: sessionError } = await auth.getSession();
    if (sessionError || data.session) throw sessionError ?? error;
  }
};
