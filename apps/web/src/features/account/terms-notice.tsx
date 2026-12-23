import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { LEGAL } from '@/content/legal';
import { useTask } from '@/hooks/use-task';
import { api } from '@/lib/api';

/** Asks a signed-in person to agree when a text they agreed to has a newer version. */
export function TermsNotice() {
  const [pending, setPending] = useState<string[]>([]);
  const { busy, error, run } = useTask();

  useEffect(() => {
    const controller = new AbortController();
    api.pendingLegal(controller.signal).then(
      (reply) => {
        setPending(reply.pending);
      },
      (failure: unknown) => {
        // The page itself says when the server cannot be reached. This is asked again next time.
        // eslint-disable-next-line no-console -- otherwise there would be no trace of it
        if (!controller.signal.aborted) console.warn('Could not check for new terms', failure);
      },
    );
    return () => {
      controller.abort();
    };
  }, []);

  const changed = LEGAL.filter(({ id }) => pending.includes(id));
  if (changed.length === 0) return null;

  return (
    <section
      aria-labelledby="terms-changed"
      className="mt-8 space-y-3 rounded-xl border-l-4 border-highlight bg-muted p-5"
    >
      <h2 id="terms-changed" className="text-xl font-semibold">
        Our rules have changed
      </h2>
      <p>
        Please read the new version. If you do not agree, you can delete your account in Settings.
      </p>
      <ul className="flex flex-wrap gap-x-6 gap-y-2">
        {changed.map(({ id, title }) => (
          <li key={id}>
            <Link to={`/legal/${id}`} className="underline underline-offset-4">
              {title}
            </Link>
          </li>
        ))}
      </ul>
      <FormError message={error} />
      <Button
        aria-disabled={busy}
        onClick={() => {
          void run(async () => {
            await api.acceptLegal();
            setPending([]);
          });
        }}
      >
        I agree
      </Button>
    </section>
  );
}
