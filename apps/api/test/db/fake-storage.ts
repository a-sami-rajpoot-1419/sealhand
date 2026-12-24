/** An in-memory stand-in for Supabase Storage. Runs in Node, outside the Worker. */
export function fakeStorage(): (request: Request) => Promise<Response> {
  const objects = new Map<string, ArrayBuffer>();
  const emails: unknown[] = [];
  let down = false;
  let hold: Promise<void> | undefined;
  let release = (): void => undefined;
  return async (request) => {
    const { hostname, pathname } = new URL(request.url);
    if (hostname === 'api.brevo.com') {
      if (request.headers.get('api-key') !== 'xkeysib-fake-key-for-tests') {
        return new Response('no key', { status: 401 });
      }
      emails.push(await request.json());
      return Response.json({ messageId: 'test' }, { status: 201 });
    }
    if (pathname === '/__down') down = true;
    if (pathname === '/__up') down = false;
    // Keeps the next upload waiting, so a test can do something else in the meantime.
    if (pathname === '/__hold') hold = new Promise((resolve) => (release = resolve));
    if (pathname === '/__release') release();
    if (pathname === '/__emails') return Response.json(emails.splice(0));
    if (pathname === '/__keys') return Response.json([...objects.keys()]);
    if (pathname.startsWith('/__')) return new Response();
    if (down) return new Response('outage', { status: 500 });
    // Just enough of Supabase Auth: it sends codes, has one user, and accepts nobody's password.
    if (pathname === '/auth/v1/otp') return Response.json({});
    if (pathname.startsWith('/auth/v1/admin/users/')) {
      return Response.json({ email: 'a@example.com' });
    }
    if (pathname.startsWith('/auth/v1/')) {
      return Response.json({ error_code: 'invalid_credentials' }, { status: 400 });
    }
    if (request.headers.get('apikey') !== 'fake-storage-key-for-tests') {
      return new Response('no key', { status: 403 });
    }
    const path = pathname.replace(/^\/storage\/v1\/object\/(authenticated\/)?ciphertext\/?/, '');
    if (request.method === 'POST') {
      const body = await request.arrayBuffer();
      await hold;
      hold = undefined;
      objects.set(path, body);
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
