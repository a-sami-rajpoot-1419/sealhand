import { z } from 'zod';

// Otherwise zod tries to compile its checks with eval, which our content policy refuses. This must
// run before any schema is made, so it is the first thing this package loads.
z.config({ jitless: true });
