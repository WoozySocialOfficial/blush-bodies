import type { ConfigContext } from "expo/config";

const isPublicSupabaseKey = (key: string) => {
  if (/^sb_publishable_[\w-]+$/.test(key)) return true;
  const parts = key.split(".");
  if (parts.length !== 3) return false;
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"))?.role === "anon";
  } catch {
    return false;
  }
};

export default ({ config }: ConfigContext) => {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  const hostedBuild = Boolean(process.env.RAILWAY_ENVIRONMENT_ID || process.env.EAS_BUILD === "true");
  const authOrigin = process.env.EXPO_PUBLIC_AUTH_WEB_ORIGIN?.trim();
  const turnstileSiteKey = process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY?.trim();

  if (authOrigin && !/^https:\/\/[a-z\d.-]+\/?$/i.test(authOrigin)) {
    throw new Error("EXPO_PUBLIC_AUTH_WEB_ORIGIN must be an HTTPS origin without a path.");
  }
  if (turnstileSiteKey && !/^[a-z\d_-]{10,80}$/i.test(turnstileSiteKey)) {
    throw new Error("EXPO_PUBLIC_TURNSTILE_SITE_KEY must contain the public Turnstile site key.");
  }
  if (hostedBuild && turnstileSiteKey && /^[123]x0{15,}/.test(turnstileSiteKey)) {
    throw new Error("Use a site-specific Turnstile key for hosted builds.");
  }

  if (key && !isPublicSupabaseKey(key)) {
    throw new Error("EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be a Supabase publishable or legacy anon key.");
  }
  if ((hostedBuild || url || key) && (!url || !key)) {
    throw new Error("Set both public Supabase variables for a build that uses cloud accounts.");
  }
  if (url) {
    try {
      const target = new URL(url);
      const local = target.hostname === "localhost" || target.hostname === "127.0.0.1";
      if (target.username || target.password || target.search || target.hash ||
          (target.protocol !== "https:" && !(local && target.protocol === "http:" && !hostedBuild))) {
        throw new Error("Invalid Supabase API URL.");
      }
    } catch {
      throw new Error("EXPO_PUBLIC_SUPABASE_URL must be the Supabase API URL without credentials.");
    }
  }
  return config;
};
