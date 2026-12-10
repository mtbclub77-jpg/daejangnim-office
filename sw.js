/* Daejangnim Office Service Worker (iOS/Android PWA Web Push) — v159.2 */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: '대장님 비서실', body: event.data ? event.data.text() : '새 알림이 도착했습니다.' };
  }
  const title = data.title || '대장님 비서실';
  const options = {
    body: data.body || '새 메시지가 도착했습니다.',
    icon: data.icon || 'assets/icon-192.png?v112',
    badge: 'assets/icon-192.png?v112',
    tag: data.tag || 'daejangnim-office-push',
    renotify: true,
    data: {
      url: data.url || './',
      channel: data.channel || 'command',
    },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});
