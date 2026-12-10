import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { randomUUID } from "expo-crypto";
import { hasAuthTokensInQuery } from "./authLinks";
import { createSecureSessionStorage } from "./sessionStorage";

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
const supabasePublishableKey =
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

export const supabaseConfigured = Boolean(
  supabaseUrl && supabasePublishableKey,
);

// Capture the callback before Supabase can remove its fragment.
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
        detectSessionInUrl: Platform.OS === "web"
          ? (url, params) => !hasAuthTokensInQuery(url.href) && params.type !== "recovery" && Boolean(
              params.access_token || params.error || params.error_description || params.error_code,
            )
          : false,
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

export const sessionForAccount = async (userId: string | undefined) => {
  const { data, error } = await requireSupabase().auth.getSession();
  if (error) throw error;
  if (!userId || data.session?.user.id !== userId)
    throw new Error("Sign in again to continue with this account.");
  return data.session;
};

// Account operations must use their own session even if another tab signs in.
export const createIsolatedAuth = () => {
  requireSupabase();
  return createClient(supabaseUrl!, supabasePublishableKey!, {
    auth: {
      storageKey: `blush-bodies-operation-${randomUUID()}`,
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  }).auth;
};

export const deleteCurrentAccount = async (accessToken: string) => {
  const { error } = await requireSupabase()
    .rpc("delete_my_account")
    .setHeader("Authorization", `Bearer ${accessToken}`);
  if (error) throw error;
};

export const signOutCurrentDevice = async (expectedUserId?: string) => {
  const { auth } = requireSupabase();
  if (expectedUserId) {
    const { data, error } = await auth.getSession();
    if (error) throw error;
    if (data.session?.user.id !== expectedUserId) return;
  }
  const { error } = await auth.signOut({ scope: "local" });
  // A network error can follow successful removal of this device's session.
  if (error) {
    const { data, error: sessionError } = await auth.getSession();
    if (sessionError || data.session) throw sessionError ?? error;
  }
};
