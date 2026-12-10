import { WebView } from "react-native-webview";

export type AuthCaptchaFrameProps = {
  url: string;
  onResult: (data: unknown) => void;
  onError: () => void;
};

export default function AuthCaptchaFrame({ url, onResult, onError }: AuthCaptchaFrameProps) {
  return (
    <WebView
      source={{ uri: url }}
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={(request) => {
        if (request.url === url) return true;
        return request.isTopFrame === false && (request.url === "about:blank" || request.url === "about:srcdoc"
          || request.url.startsWith("https://challenges.cloudflare.com/"));
      }}
      onMessage={({ nativeEvent }) => {
        if (nativeEvent.url !== url || nativeEvent.data.length > 4096) return;
        try {
          onResult(JSON.parse(nativeEvent.data));
        } catch {
          onError();
        }
      }}
      onError={onError}
      onHttpError={({ nativeEvent }) => {
        if (nativeEvent.url === url) onError();
      }}
      setSupportMultipleWindows={false}
      mixedContentMode="never"
      allowFileAccess={false}
      domStorageEnabled
      style={{ backgroundColor: "transparent" }}
    />
  );
}
