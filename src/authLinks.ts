export type AuthLinkTokens = {
  accessToken: string;
  refreshToken: string;
  type?: string;
};

export const APP_WEB_ORIGIN = "https://blush-bodies-production.up.railway.app";

const authParameters = (url: string) => {
  const hash = url.includes("#") ? url.slice(url.indexOf("#") + 1) : "";
  const query = url.includes("?")
    ? url.slice(url.indexOf("?") + 1, url.includes("#") ? url.indexOf("#") : undefined)
    : "";
  return new URLSearchParams(hash || query);
};

export const isExpiredAuthLink = (url: string) =>
  authParameters(url).get("error_code") === "otp_expired";

export const withoutAuthLinkParameters = (url: string) => {
  const target = new URL(url);
  for (const key of ["access_token", "refresh_token", "token_type", "type", "expires_at", "expires_in",
    "error", "error_code", "error_description"]) target.searchParams.delete(key);
  target.hash = "";
  return target.href;
};

export const isNativeAuthCallback = (url: string) => {
  try {
    const callback = new URL(url);
    return callback.protocol === "blushbodies:" && callback.hostname === "auth" &&
      !callback.username && !callback.password && !callback.port &&
      (callback.pathname === "" || callback.pathname === "/");
  } catch {
    return false;
  }
};

export const authTokensFromUrl = (url: string): AuthLinkTokens | null => {
  try {
    if (hasAuthTokensInQuery(url)) return null;
    const parameters = new URLSearchParams(new URL(url).hash.slice(1));
    const accessToken = parameters.get("access_token");
    const refreshToken = parameters.get("refresh_token");
    if (!accessToken || !refreshToken) return null;
    return {
      accessToken,
      refreshToken,
      type: parameters.get("type") ?? undefined,
    };
  } catch {
    return null;
  }
};

export const hasAuthTokensInQuery = (url: string) => {
  const query = new URL(url).searchParams;
  return query.has("access_token") || query.has("refresh_token");
};

export const authRedirectUrl = (
  platform: "web" | "native",
  webOrigin?: string,
) =>
  platform === "web" && webOrigin
    ? `${webOrigin.replace(/\/$/, "")}/`
    : `${(process.env.EXPO_PUBLIC_AUTH_WEB_ORIGIN?.trim() || APP_WEB_ORIGIN).replace(/\/$/, "")}/`;

export const passwordResetErrorMessage = (error: unknown) => {
  const authError =
    error && typeof error === "object"
      ? (error as { code?: unknown; message?: unknown; status?: unknown })
      : {};
  const code = typeof authError.code === "string" ? authError.code : "";
  const message =
    typeof authError.message === "string" ? authError.message.toLowerCase() : "";
  const status = typeof authError.status === "number" ? authError.status : 0;

  if (code === "over_email_send_rate_limit" || status === 429)
    return "Too many recovery emails were requested. Wait a few minutes and try again.";
  if (code === "email_address_not_authorized")
    return "Password recovery email is not available for this address yet.";
  if (status >= 500 || message.includes("error sending recovery email"))
    return "Our recovery email service is temporarily unavailable. Please try again shortly.";
  return "The recovery email could not be sent. Please try again.";
};
