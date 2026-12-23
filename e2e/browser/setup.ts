import type { FullConfig } from '@playwright/test';
import { emailIsReady } from '../stack/mail.ts';
import { cleanUp } from '../stack/worker.ts';

export default async function setup({ projects }: FullConfig): Promise<void> {
  const origin = projects[0]?.use.baseURL;
  if (!origin) throw new Error('baseURL is not set');
  await Promise.all([emailIsReady(), cleanUp(origin)]);
}
