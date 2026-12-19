(() => {
  const installButton = document.getElementById("pwa-install");
  let installPrompt = null;
  const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./service-worker.js", { scope: "./" })
        .then((registration) => {
          registration.addEventListener("updatefound", () => {
            const worker = registration.installing;
            if (!worker) return;
            worker.addEventListener("statechange", () => {
              if (worker.state === "installed" && navigator.serviceWorker.controller) {
                console.info("[PWA] An app update is ready. It will activate on the next visit.");
              }
            });
          });
        })
        .catch((error) => console.error("[PWA] Service worker registration failed:", error));
    });
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
    if (installButton && !isStandalone()) installButton.classList.remove("hidden");
  });

  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    installButton?.classList.add("hidden");
    if (typeof window.toast === "function") window.toast("GitHub Workspace was installed.");
  });

  installButton?.addEventListener("click", async () => {
    if (installPrompt) {
      installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice?.outcome === "accepted") installButton.classList.add("hidden");
      installPrompt = null;
      return;
    }
    // iOS Safari does not expose beforeinstallprompt; explain its native install flow.
    if (/iphone|ipad|ipod/i.test(navigator.userAgent)) {
      if (typeof window.toast === "function") window.toast("To install: tap Share, then Add to Home Screen.");
      else alert("To install: tap Share, then Add to Home Screen.");
    }
  });

  if (isStandalone()) installButton?.classList.add("hidden");
  else if (/iphone|ipad|ipod/i.test(navigator.userAgent)) installButton?.classList.remove("hidden");
})();
