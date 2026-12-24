import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { isWorking, lastActive, markActive } from '@/lib/activity';
import { api } from '@/lib/api';
import { useAccount } from './account-context';

/** The server ends the session two minutes later, for the case that this page is not running. */
export const IDLE_MS = 15 * 60_000;
const WARN_MS = 60_000;
const TELL_SERVER_EVERY_MS = 60_000;

const SIGNS_OF_LIFE = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;

/**
 * Safari also reports a pointer that lies still when the page changes underneath it, which would keep
 * an abandoned account open. So a pointer counts only once it is somewhere else than before.
 */
function movedCheck(): (event: Event) => boolean {
  let before: string | null = null;
  return (event) => {
    if (event.type !== 'pointermove' || !(event instanceof PointerEvent)) return true;
    const place = `${event.clientX},${event.clientY}`;
    const moved = before !== null && before !== place;
    before = place;
    return moved;
  };
}

/** Signs people out who walked away, so that nobody else finds an open account. */
export function IdleGuard() {
  const { status } = useAccount();
  return status === 'in' ? <Watch /> : null;
}

function Watch() {
  const { expire, signOut } = useAccount();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  /** Seconds left, once it is time to warn. */
  const [left, setLeft] = useState<number | null>(null);
  const told = useRef(0);
  const ending = useRef(false);

  useEffect(() => {
    const active = (): void => {
      const now = Date.now();
      // A computer that wakes up after an hour must not be saved by the first touch of the mouse.
      if (ending.current || (lastActive() && now - lastActive() > IDLE_MS)) return;
      markActive(now);
      if (now - told.current < TELL_SERVER_EVERY_MS) return;
      told.current = now;
      api.stayActive().catch((error: unknown) => {
        // The next activity tries again, and an ended session shows with the next real request.
        // eslint-disable-next-line no-console -- otherwise there would be no trace of it
        console.warn('Could not say that someone is here', error);
      });
    };

    const moved = movedCheck();
    const sign = (event: Event): void => {
      if (moved(event)) active();
    };

    const end = async (): Promise<void> => {
      ending.current = true;
      try {
        await api.signOut();
      } catch (error) {
        // Without a connection the server ends the session by itself, two minutes from now.
        // eslint-disable-next-line no-console -- otherwise there would be no trace of it
        console.warn('Could not end the session on the server', error);
      }
      expire('idle');
      // Something just received may exist on this page only, so it stays where it is.
      if (!pathname.startsWith('/s/')) await navigate('/sign-in', { state: { from: pathname } });
    };

    const look = (): void => {
      if (ending.current) return;
      if (!lastActive()) markActive();
      if (isWorking()) active();
      const remaining = IDLE_MS - (Date.now() - lastActive());
      if (remaining <= 0) void end();
      else setLeft(remaining <= WARN_MS ? Math.ceil(remaining / 1000) : null);
    };

    look();
    const timer = setInterval(look, 1000);
    // Timers sleep while a tab is hidden for long, so look at once when it is back.
    document.addEventListener('visibilitychange', look);
    for (const name of SIGNS_OF_LIFE) {
      window.addEventListener(name, sign, { capture: true, passive: true });
    }
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
      for (const name of SIGNS_OF_LIFE) window.removeEventListener(name, sign, true);
    };
  }, [expire, navigate, pathname]);

  if (left === null) return null;
  return (
    <div className="fixed inset-x-4 bottom-4 z-40 mx-auto max-w-lg rounded-xl border-2 border-highlight bg-card p-5 text-card-foreground shadow-sheet">
      <p role="alert" className="font-semibold">
        Are you still there?
      </p>
      <p className="mt-1 text-muted-foreground">
        To keep your account safe, we sign you out in {left} {left === 1 ? 'second' : 'seconds'}.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {/* Reaching for this button is already enough. */}
        <Button
          onClick={() => {
            markActive();
            setLeft(null);
          }}
        >
          Stay signed in
        </Button>
        <Button variant="ghost" onClick={() => void signOut()}>
          Sign out now
        </Button>
      </div>
    </div>
  );
}
