// Turns pieces from the page into a normal browser download, so a large file goes straight to disk
// instead of filling memory. It handles only /download/<id> addresses that the page has announced.
const waiting = new Map();
const running = new Map();

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('message', ({ data, ports }) => {
  if (data.cancel) {
    waiting.delete(data.cancel);
    running.get(data.cancel)?.();
    return;
  }
  if (data.check) {
    ports[0].postMessage(waiting.has(data.check) || running.has(data.check));
    return;
  }
  const [pieces, reply] = ports;
  waiting.set(data.id, { pieces, name: data.name });
  reply.postMessage('ready');
});

// encodeURIComponent leaves these five, which are not allowed in this header.
const encodeName = (name) =>
  encodeURIComponent(name).replace(
    /['()*!]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );

self.addEventListener('fetch', (event) => {
  const id = /^\/download\/([\w-]+)$/.exec(new URL(event.request.url).pathname)?.[1];
  if (!id) return;
  const download = waiting.get(id);
  waiting.delete(id);
  if (!download) {
    event.respondWith(new Response('This download has ended.', { status: 404 }));
    return;
  }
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
  event.respondWith(
    new Response(body, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeName(name)}`,
        'X-Content-Type-Options': 'nosniff',
      },
    }),
  );
});
