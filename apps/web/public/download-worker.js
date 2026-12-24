// The site's one service worker. It does two things: it keeps pages for a bad connection, and it saves
// large files.

// Keeping pages ------------------------------------------------------------------------------
//
// Some networks drop a connection every now and then. A page is always fetched fresh, a few times if
// needed, and the kept copy is only for when all of that fails. Files under /assets have their hash in
// their name, so a kept one is never out of date. Nothing from /api is kept, and no address of a link.
const KEPT = 'pages-1';
const MAX_KEPT = 150;
const PAUSES_MS = [250, 750];
/** These addresses belong to one person or one link. They all get the same empty page. */
const PERSONAL = /^\/(s|to|account|review)(\/|$)/;

async function fetchAgain(request) {
  for (const pause of PAUSES_MS) {
    try {
      return await fetch(request.clone());
    } catch {
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }
  return fetch(request);
}

async function keep(key, response) {
  const kept = await caches.open(KEPT);
  await kept.put(key, response);
  const keys = await kept.keys();
  await Promise.all(keys.slice(0, -MAX_KEPT).map((old) => kept.delete(old)));
}

async function pageOrKept(event, key) {
  try {
    const response = await fetchAgain(event.request);
    if (response.ok && response.type === 'basic' && !response.redirected) {
      event.waitUntil(keep(key, response.clone()));
    }
    return response;
  } catch (error) {
    const kept = await caches.match(key);
    if (kept) return kept;
    throw error;
  }
}

async function assetOrFetch(event, key) {
  const kept = await caches.match(key);
  if (kept) return kept;
  const response = await fetchAgain(event.request);
  if (response.ok) event.waitUntil(keep(key, response.clone()));
  return response;
}

async function start() {
  for (const name of await caches.keys()) if (name !== KEPT) await caches.delete(name);
  await self.clients.claim();
}

// Saving files -------------------------------------------------------------------------------
//
// Turns pieces from the page into a normal browser download, so a large file goes straight to disk
// instead of filling memory. A browser may restart this worker at any moment, so nothing is kept here
// beforehand: when a /download/<id> address is opened, the page that made it is asked for the file.
const ASK_MS = 10_000;
const asked = new Map();
const running = new Map();

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(start()));

self.addEventListener('message', ({ data, ports }) => {
  if (data.cancel) {
    running.get(data.cancel)?.();
    return;
  }
  if (data.check) {
    ports[0].postMessage(running.has(data.check));
    return;
  }
  asked.get(data.give)?.({ pieces: ports[0], name: data.name });
});

/** Every open page is asked. Only the one that made this id answers, and only once. */
async function askFor(id) {
  const answer = new Promise((resolve) => {
    asked.set(id, resolve);
    setTimeout(() => resolve(null), ASK_MS);
  });
  const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const page of pages) page.postMessage({ wanted: id });
  const download = await answer;
  asked.delete(id);
  return download;
}

// encodeURIComponent leaves these five, which are not allowed in this header.
const encodeName = (name) =>
  encodeURIComponent(name).replace(
    /['()*!]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );

self.addEventListener('fetch', (event) => {
  const { method, mode, url } = event.request;
  const { origin, pathname } = new URL(url);
  const id = /^\/download\/([\w-]+)$/.exec(pathname)?.[1];
  if (id) event.respondWith(respond(id));
  else if (method !== 'GET' || origin !== self.location.origin) return;
  else if (pathname.startsWith('/assets/')) event.respondWith(assetOrFetch(event, pathname));
  else if (mode === 'navigate') {
    event.respondWith(pageOrKept(event, PERSONAL.test(pathname) ? '/app.html' : pathname));
  }
});

async function respond(id) {
  const download = await askFor(id);
  if (!download) return new Response('This download has ended.', { status: 404 });
  const { pieces, name } = download;
  let settle = () => {};
  const body = new ReadableStream(
    {
      start(controller) {
        const fail = () => {
          running.delete(id);
          controller.error(new Error('The file is incomplete'));
          settle();
        };
        running.set(id, fail);
        pieces.onmessage = ({ data }) => {
          if (data.error) return fail();
          if (data.end) {
            running.delete(id);
            controller.close();
          } else {
            controller.enqueue(data.chunk);
          }
          settle();
        };
      },
      pull() {
        return new Promise((resolve) => {
          settle = resolve;
          pieces.postMessage('pull');
        });
      },
      cancel() {
        running.delete(id);
        pieces.postMessage('cancel');
      },
    },
    { highWaterMark: 1 },
  );
  return new Response(body, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeName(name)}`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
