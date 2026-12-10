const params = new URLSearchParams(window.location.search);
const siteKey = params.get("siteKey");
const requestId = params.get("requestId");

const send = (result) => {
  const response = { requestId, ...result };
  if (window.ReactNativeWebView) {
    window.ReactNativeWebView.postMessage(JSON.stringify(response));
  } else if (window.parent !== window) {
    window.parent.postMessage(response, window.location.origin);
  }
};

if (!siteKey || !requestId || !window.turnstile) {
  send({ error: true });
} else {
  window.turnstile.ready(() => {
    window.turnstile.render("#challenge", {
      sitekey: siteKey,
      size: window.innerWidth < 300 ? "compact" : "flexible",
      theme: "light",
      callback: (token) => send({ token }),
      "error-callback": () => {
        send({ error: true });
        return true;
      },
      "timeout-callback": () => send({ error: true }),
    });
  });
}
