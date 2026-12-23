import { z } from 'zod';

// Zod builds faster checks with eval when it can, and tries that as soon as a schema is made. Our
// content policy forbids it and would report the attempt, so every schema gets z from here.
z.config({ jitless: true });

export { z };
