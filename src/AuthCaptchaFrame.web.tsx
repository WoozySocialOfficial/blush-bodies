import { useEffect, useRef } from "react";
import type { AuthCaptchaFrameProps } from "./AuthCaptchaFrame";

export default function AuthCaptchaFrame({ url, onResult, onError }: AuthCaptchaFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const allowedOrigin = new URL(url).origin;
    const receive = (event: MessageEvent) => {
      if (event.origin === allowedOrigin && event.source === frame.current?.contentWindow)
        onResult(event.data);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [onResult, url]);

  return (
    <iframe
      ref={frame}
      src={url}
      title="Security check"
      onError={onError}
      sandbox="allow-scripts allow-same-origin"
      style={{ width: "100%", height: "100%", border: 0 }}
    />
  );
}
