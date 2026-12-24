import { type Bytes, inboxFingerprint, randomBytes, toBase64Url } from '@sealhand/crypto';
import { useEffect, useState } from 'react';
import { CopyField } from '@/components/copy-field';
import { FormError } from '@/components/form-error';
import { Seal } from '@/components/seal';
import { Button } from '@/components/ui/button';
import type { OpenAccount } from '@/features/account/account-actions';
import { useTask } from '@/hooks/use-task';
import { api } from '@/lib/api';

const linkOf = (id: string, fingerprint: Bytes): string =>
  `${window.location.origin}/to/${id}#${toBase64Url(fingerprint)}`;

type Asking = 'replace' | 'off' | null;

/** The link others send to, and the ways to replace it or switch it off. */
export function InboxLink({ account }: { account: OpenAccount }) {
  const { recipient } = account.vault.keys;
  /** Undefined until the server has answered. */
  const [id, setId] = useState<string | null>();
  const [fingerprint, setFingerprint] = useState<Bytes | null>(null);
  const [asking, setAsking] = useState<Asking>(null);
  const [attempt, setAttempt] = useState(0);
  const { busy, error, run } = useTask();

  useEffect(() => {
    void run(async () => {
      const [inbox, print] = await Promise.all([api.getInbox(), inboxFingerprint(recipient)]);
      setFingerprint(print);
      setId(inbox.id);
    });
  }, [recipient, run, attempt]);

  const create = (): void => {
    void run(async () => {
      const next = toBase64Url(randomBytes(16));
      await api.setInbox(next);
      setId(next);
      setAsking(null);
    });
  };
  const remove = (): void => {
    void run(async () => {
      await api.removeInbox();
      setId(null);
      setAsking(null);
    });
  };

  if (id === undefined || !fingerprint) {
    return error ? (
      <div className="space-y-4">
        <FormError message={error} />
        <Button
          variant="outline"
          onClick={() => {
            setAttempt((count) => count + 1);
          }}
        >
          Try again
        </Button>
      </div>
    ) : (
      <p role="status" className="text-muted-foreground">
        Loading your link
      </p>
    );
  }
  if (id === null) {
    return (
      <div className="space-y-4">
        <FormError message={error} />
        <p className="max-w-prose">
          Make your own link and give it to people who want to send you something. They need no
          account. Each file is locked with your key before it leaves their device.
        </p>
        <Button busy={busy} onClick={create}>
          {busy ? 'Making your link' : 'Make my inbox link'}
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-5 rounded-xl bg-secondary p-5">
      <div className="flex flex-wrap items-center gap-5">
        <Seal seed={fingerprint} label="The seal of your inbox" className="size-20 shrink-0" />
        <div className="min-w-0 flex-1 basis-60">
          <CopyField label="Your inbox link" value={linkOf(id, fingerprint)} />
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        Post it anywhere. People can send to you with it, also without an account of their own, but
        never read what you receive. Senders see this same seal.
      </p>
      <FormError message={error} />
      {asking ? (
        <div className="space-y-3">
          <p>
            {asking === 'replace'
              ? 'The old link stops working everywhere you shared it. Files you already received stay.'
              : 'Nobody can send to you until you make a new link. Files you already received stay.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="destructive"
              disabled={busy}
              onClick={asking === 'replace' ? create : remove}
            >
              {asking === 'replace' ? 'Replace the link' : 'Switch it off'}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setAsking(null);
              }}
            >
              Keep it
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setAsking('replace');
            }}
          >
            New link
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setAsking('off');
            }}
          >
            Switch off
          </Button>
        </div>
      )}
    </div>
  );
}

/** Only the link with its copy button, for the overview. */
export function InboxLinkCopy({ account }: { account: OpenAccount }) {
  const { recipient } = account.vault.keys;
  const [link, setLink] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    const load = async (): Promise<void> => {
      const [inbox, print] = await Promise.all([api.getInbox(), inboxFingerprint(recipient)]);
      if (current && inbox.id) setLink(linkOf(inbox.id, print));
    };
    load().catch((error: unknown) => {
      // The inbox page has the link too, and says what is wrong.
      // eslint-disable-next-line no-console -- otherwise there would be no trace of it
      console.warn('Could not load the inbox link', error);
    });
    return () => {
      current = false;
    };
  }, [recipient]);
  if (!link) return null;
  return (
    <section className="rounded-xl bg-secondary p-5">
      <CopyField label="Your inbox link" value={link} short />
      <p className="mt-2 text-sm text-muted-foreground">
        Give it to people who want to send you something.
      </p>
    </section>
  );
}
