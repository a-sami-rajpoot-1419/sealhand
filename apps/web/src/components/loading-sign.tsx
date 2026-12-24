import { useEffect, useRef, useState } from 'react';
import { useNavigation } from 'react-router';

/** Faster than this needs no sign, and one would only flicker. */
const SHOW_AFTER_MS = 120;

/**
 * Shows that a page is on its way: a line at the top of the window, and a spinner in the link that was
 * pressed. It looks after every link by itself, so none can be forgotten.
 */
export function LoadingSign() {
  const loading = useNavigation().state === 'loading';
  const [shown, setShown] = useState(false);
  const pressed = useRef<Element | null>(null);

  useEffect(() => {
    const remember = ({ target }: MouseEvent): void => {
      pressed.current = target instanceof Element ? target.closest('a, button') : null;
    };
    document.addEventListener('click', remember, true);
    return () => {
      document.removeEventListener('click', remember, true);
    };
  }, []);

  useEffect(() => {
    if (!loading) return;
    const link = pressed.current;
    const timer = setTimeout(() => {
      setShown(true);
      link?.setAttribute('aria-busy', 'true');
    }, SHOW_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setShown(false);
      link?.removeAttribute('aria-busy');
    };
  }, [loading]);

  return (
    <div role="status">
      {shown && (
        <>
          <span className="sr-only">Loading the page</span>
          <span aria-hidden className="loading-line fixed inset-x-0 top-0 z-50 h-1 bg-primary" />
        </>
      )}
    </div>
  );
}
