/** An in-memory stand-in for Supabase Storage. Runs in Node, outside the Worker. */
export function fakeStorage(): (request: Request) => Promise<Response> {
  const objects = new Map<string, ArrayBuffer>();
  let down = false;
  return async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname === '/__down') down = true;
    if (pathname === '/__up') down = false;
    if (pathname === '/__keys') return Response.json([...objects.keys()]);
    if (pathname.startsWith('/__')) return new Response();
    if (down) return new Response('outage', { status: 500 });
    if (request.headers.get('apikey') !== 'fake-storage-key-for-tests') {
      return new Response('no key', { status: 403 });
    }
    const path = pathname.replace(/^\/storage\/v1\/object\/(authenticated\/)?ciphertext\/?/, '');
    if (request.method === 'POST') {
      objects.set(path, await request.arrayBuffer());
      return Response.json({});
    }
    if (request.method === 'DELETE') {
      const body: unknown = await request.json();
      const { prefixes } = body as { prefixes: string[] };
      for (const key of prefixes) objects.delete(key);
      return Response.json([]);
    }
    const found = objects.get(path);
    return found ? new Response(found) : new Response('missing', { status: 404 });
  };
}
