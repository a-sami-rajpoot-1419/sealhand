import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import { App } from './app.tsx';
import { pickUp } from './handoff.ts';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

const handoff = await pickUp().catch((error: unknown) => {
  // eslint-disable-next-line no-console -- the page says that something was lost, not why
  console.error(error);
  return 'lost' as const;
});
createRoot(root).render(
  <StrictMode>
    <App handoff={handoff} />
  </StrictMode>,
);
