/*
  Интерактивное расписание для МГПУ (MCU Schedule)
  Copyright (c) 2026 Окороков Роман Александрович. Все права защищены.
*/

const CACHE_NAME = 'mgpu-schedule-v15';

const ASSETS_TO_CACHE = [
  './',
  'index.html',
  'manifest.json',
  'logo.png',
  'apple-touch-icon.png',
  'data/index.json',
  'data/joint.json',
  'schedule-tools.mjs'
];

/* Раньше здесь лежал schedule.json весом ~25 МБ, и cache.add() на этапе
   установки мог упасть по таймауту, оставив Service Worker неактивированным.
   Теперь база разбита на файлы по группам: индекс весит десятки килобайт,
   а конкретная группа подтягивается по требованию и кэшируется при запросе. */
const SCHEDULE_URLS = [
  'schedule.json',
  'https://www.mcu-schedule.ru/schedule.json'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      /*
        cache.add() падает, если запрос не удался: например, GitHub Pages
        в этот момент недоступен. Promise.allSettled это проглатывал, но
        сам Service Worker после такой «пустой» установки оставался
        неактивированным, и приложение оставалось без офлайн-кэша.
        Скачиваем сами и кэшируем только успешные ответы.
      */
      const store = (asset) =>
        fetch(asset, { cache: 'no-cache' })
          .then((res) => (res && res.ok ? cache.put(asset, res) : null))
          .catch(() => null);

      await Promise.allSettled(ASSETS_TO_CACHE.map(store));
      // Полную базу (25 МБ) не ждём — это больше не основной источник.
      Promise.allSettled(SCHEDULE_URLS.map(store)).catch(() => {});
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME && key !== 'mgpu-hw-cache') {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Стратегия Network-First для гарантированного обновления данных
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = event.request.url;
  if (url.startsWith(new URL('widgets/', self.registration.scope).href)) return;

  if (url.includes('/api/') || 
      url.includes('telegram.org') || 
      url.includes('vk.com') ||
      url.includes('unpkg.com') ||
      url.includes('workers.dev')) {
    return;
  }

  const isHtmlOrSchedule = event.request.mode === 'navigate' || 
                           url.endsWith('/index.html') || 
                           url.includes('/data/') ||
                           url.endsWith('/session.json') ||
                           url.endsWith('schedule.json') ||
                           url.endsWith('/');

  if (isHtmlOrSchedule) {
    // База расписания: сначала отдаём закэшированную копию (мгновенный старт
    // без ожидания 25 МБ по мобильной сети), а свежую версию обновляем в фоне.
    const isSchedule = url.endsWith('schedule.json');
    if (isSchedule) {
      event.respondWith(
        caches.match(event.request, { ignoreSearch: true }).then((cached) => {
          const networkUpdate = fetch(event.request)
            .then((networkResponse) => {
              if (networkResponse && networkResponse.status === 200) {
                const clone = networkResponse.clone();
                caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
              }
              return networkResponse;
            })
            .catch(() => null);

          if (cached) return cached;
          return networkUpdate.then((res) => res || new Response('Офлайн: база недоступна', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          }));
        })
      );
      return;
    }

    event.respondWith(
      fetch(event.request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, clone);
            });
          }
          return networkResponse;
        })
        .catch(() => {
          return caches.match(event.request, { ignoreSearch: true }).then((cached) => {
            if (cached) return cached;
            if (event.request.mode === 'navigate') {
              return caches.match('index.html') || caches.match('./');
            }
            return new Response('Офлайн: ресурс недоступен', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' }
            });
          });
        })
    );
    return;
  }

  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cachedResponse) => {
      const fetchPromise = fetch(event.request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, responseClone);
            });
          }
          return networkResponse;
        })
        .catch(() => null);

      return cachedResponse || fetchPromise;
    })
  );
});
