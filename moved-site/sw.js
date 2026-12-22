// Replaces the service worker of the old app, which kept a copy of it on people's devices.
// It waits, as every OpenDeck update did, until the app is closed or the person presses
// Reload, so it never interrupts a set. Then it removes the old copy and itself, and the
// next visit reaches the "OpenDeck has moved" page. Saved songs are not touched.
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting()
})
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.includes('/opendeck/')).map((k) => caches.delete(k))))
      .then(() => self.registration.unregister()),
  )
})
