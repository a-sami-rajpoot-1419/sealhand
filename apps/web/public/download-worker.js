// Turns pieces from the page into a normal browser download, so a large file goes straight to disk
// instead of filling memory. A browser may restart this worker at any moment, so nothing is kept here
// beforehand: when a /download/<id> address is opened, the page that made it is asked for the file.
const ASK_MS = 10_000;
const asked = new Map();
const running = new Map();

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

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
  const id = /^\/download\/([\w-]+)$/.exec(new URL(event.request.url).pathname)?.[1];
  if (id) event.respondWith(respond(id));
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
