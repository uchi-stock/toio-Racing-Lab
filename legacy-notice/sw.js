// 旧URLに、以前の画面を保存していた端末のための後始末。
// 保存した画面（キャッシュ）を消し、このService Workerを解除して、ページを読み込み直す（移転の案内が出る）。
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const k of await caches.keys()) await caches.delete(k);
      await self.registration.unregister();
      for (const c of await self.clients.matchAll({ type: "window" })) c.navigate(c.url);
    })()
  );
});
