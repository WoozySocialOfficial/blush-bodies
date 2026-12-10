import { randomUUID } from "expo-crypto";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Keyboard, Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import AuthCaptchaFrame from "./AuthCaptchaFrame";
import { authRedirectUrl } from "./authLinks";
import { colors } from "./theme";

export class AuthCaptchaError extends Error {}

type Request = {
  id: string;
  url: string;
  insideDialog: boolean;
  resolve: (token: string) => void;
  reject: (error: AuthCaptchaError) => void;
};

const siteKey = process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY?.trim();
const CaptchaContext = createContext<{
  request: (insideDialog?: boolean) => Promise<string | undefined>;
  dialog?: { content: ReactNode; cancel: () => void };
} | null>(null);

const useCaptchaControls = () => {
  const controls = useContext(CaptchaContext);
  if (!controls) throw new Error("AuthCaptchaProvider is required.");
  return controls;
};

export const useAuthCaptcha = () => useCaptchaControls().request;
export const useAuthCaptchaDialog = () => useCaptchaControls().dialog;

export function AuthCaptchaProvider({ children }: { children: ReactNode }) {
  const pending = useRef<Request | null>(null);
  const [challenge, setChallenge] = useState<Request | null>(null);
  const settle = (request: Request, result: string | AuthCaptchaError) => {
    if (pending.current !== request) return;
    pending.current = null;
    setChallenge(null);
    if (typeof result === "string") request.resolve(result);
    else request.reject(result);
  };
  const fail = (request: Request) => settle(request,
    new AuthCaptchaError("The security check could not finish. Check your connection and try again."));
  const cancel = (request: Request) => settle(request,
    new AuthCaptchaError("Complete the security check to continue."));

  useEffect(() => {
    return () => {
      pending.current?.reject(new AuthCaptchaError("The security check was closed."));
      pending.current = null;
    };
  }, []);

  useEffect(() => {
    if (!challenge) return;
    const timer = setTimeout(() => fail(challenge), 90_000);
    return () => clearTimeout(timer);
  }, [challenge]);

  const requestCaptcha = async (insideDialog = false) => {
    if (!siteKey) return undefined;
    if (pending.current) throw new AuthCaptchaError("A security check is already open.");
    const platform = Platform.OS === "web" ? "web" : "native";
    const origin = platform === "web" ? window.location.origin : undefined;
    const url = new URL("/auth-check/", authRedirectUrl(platform, origin));
    const id = randomUUID();
    url.searchParams.set("siteKey", siteKey);
    url.searchParams.set("requestId", id);
    Keyboard.dismiss();
    return new Promise<string>((resolve, reject) => {
      const request = { id, url: url.href, insideDialog, resolve, reject };
      pending.current = request;
      setChallenge(request);
    });
  };

  const receive = (request: Request, data: unknown) => {
    if (typeof data !== "object" || data === null || !("requestId" in data) || data.requestId !== request.id) return;
    if ("token" in data && typeof data.token === "string" && data.token.length > 0 && data.token.length <= 2048)
      settle(request, data.token);
    else if ("error" in data && data.error === true) fail(request);
  };

  const content = challenge && (
    <View style={s.card} accessibilityViewIsModal onAccessibilityEscape={() => cancel(challenge)}>
      <Text accessibilityRole="header" style={s.title}>Security check</Text>
      <View style={s.frame}>
        <AuthCaptchaFrame
          url={challenge.url}
          onResult={(data) => receive(challenge, data)}
          onError={() => fail(challenge)}
        />
      </View>
      <Pressable accessibilityRole="button" style={s.cancel} onPress={() => cancel(challenge)}>
        <Text style={s.cancelText}>Cancel</Text>
      </Pressable>
    </View>
  );
  const dialog = challenge?.insideDialog ? { content, cancel: () => cancel(challenge) } : undefined;

  return (
    <CaptchaContext.Provider value={{ request: requestCaptcha, dialog }}>
      {children}
      {challenge && !dialog ? (
        <Modal transparent animationType="fade" onRequestClose={() => cancel(challenge)}>
          <View style={s.backdrop}>{content}</View>
        </Modal>
      ) : null}
    </CaptchaContext.Provider>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(38, 22, 28, 0.44)", padding: 20 },
  card: { backgroundColor: colors.surface, borderRadius: 24, padding: 16, width: "100%", maxWidth: 380 },
  title: { color: colors.ink, fontWeight: "800", fontSize: 20, marginBottom: 12 },
  frame: { height: 145 },
  cancel: { minHeight: 48, justifyContent: "center", alignItems: "center" },
  cancelText: { color: colors.rose, fontWeight: "700" },
});
