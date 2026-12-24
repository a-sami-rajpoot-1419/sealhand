import { isText, readText } from '@sealhand/crypto';
import type { InboxState } from '@sealhand/shared';
import { Clock, Mail, MailOpen, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { FormError } from '@/components/form-error';
import { KeepLocked } from '@/components/keep-locked';
import { StatusChip } from '@/components/status-chip';
import { TextView } from '@/components/text-view';
import { Seal } from '@/components/seal';
import { Button } from '@/components/ui/button';
import { useTask } from '@/hooks/use-task';
import { api } from '@/lib/api';
import { runCrypto } from '@/lib/crypto-client';
import { saveBlob } from '@/lib/download';
import { safeFileName } from '@/lib/file-name';
import { formatDate, formatDeadline, formatSize } from '@/lib/format';
import { downloadSealed } from '@/lib/transfer';
import { ReportFile } from '@/features/report/report-form';
import type { OpenedInboxItem } from '@/workers/operations';
import { type InboxItem, seedOf } from './use-inbox';

interface InboxRowProps {
  item: InboxItem;
  onOpened: () => void;
  /** Deletes the file. */
  onRemove: () => Promise<void>;
  /** Removes the entry of a file that is already gone. */
  onForget: () => Promise<void>;
}

const ENDED: Record<Exclude<InboxState, 'ready'>, string> = {
  expired: 'Time ran out',
  deleted: 'Deleted by you',
  taken_back: 'Taken back by the sender',
  removed: 'Removed after a report',
};

export function InboxRow({ item, onOpened, onRemove, onForget }: InboxRowProps) {
  const { id, state, size, opened, openedAt, createdAt, expiresAt } = item;
  const ready = state === 'ready';
  const asText = opened !== null && isText(opened.metadata);
  const name = opened ? safeFileName(opened.metadata.name) : 'Unreadable item';
  const verb = asText ? 'Open' : 'Open and save';
  const [progress, setProgress] = useState<number | null>(null);
  const [locked, setLocked] = useState<Blob | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useTask();
  const leaving = useRef(new AbortController());

  useEffect(() => {
    const controller = new AbortController();
    leaving.current = controller;
    return () => {
      controller.abort();
    };
  }, []);

  const save = ({ identity, metadata }: OpenedInboxItem): void => {
    void run(async () => {
      const { signal } = leaving.current;
      setProgress(0);
      try {
        const { grantToken } = await api.openInboxItem(id);
        const body = await downloadSealed(id, size, grantToken, signal, setProgress);
        const plain = await runCrypto('decrypt', { body, identity, metadata }, { signal });
        const found = isText(metadata) ? readText(new Uint8Array(await plain.arrayBuffer())) : null;
        if (found === null) saveBlob(plain, name);
        else setText(found);
        setLocked(body);
        onOpened();
      } finally {
        setProgress(null);
      }
    });
  };

  return (
    <li className="space-y-4 py-6">
      <div className="flex items-start gap-4">
        {opened && <Seal seed={seedOf(opened)} className="size-14 shrink-0" />}
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-lg font-medium">{name}</h3>
          <p className="text-sm text-muted-foreground">
            {formatSize(opened?.metadata.size ?? size)}, arrived {formatDate(createdAt)}
          </p>
          <p className="mt-2 flex flex-wrap gap-2">
            {openedAt ? (
              <StatusChip tone="good" icon={MailOpen}>
                Opened {formatDate(openedAt)}
              </StatusChip>
            ) : (
              <StatusChip tone={ready ? 'attention' : 'plain'} icon={Mail}>
                {ready ? 'New' : 'Never opened'}
              </StatusChip>
            )}
            {state === 'ready' ? (
              <StatusChip tone="plain" icon={Clock}>
                {formatDeadline(expiresAt)} left
              </StatusChip>
            ) : (
              <StatusChip tone="plain" icon={Trash2}>
                {ENDED[state]}
              </StatusChip>
            )}
          </p>
          {opened ? (
            <Note {...opened.note} />
          ) : (
            <p className="mt-2">It was damaged, or not sealed for you. You can delete it safely.</p>
          )}
        </div>
      </div>
      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        {ready && opened && (
          <Button
            size="sm"
            busy={busy && progress !== null}
            aria-label={`${verb} ${name}`}
            onClick={() => {
              save(opened);
            }}
          >
            {progress === null ? verb : `Opening, ${Math.round(progress * 100)}%`}
          </Button>
        )}
        {!ready ? (
          <Button
            variant="outline"
            size="sm"
            busy={busy}
            aria-label={`Remove ${name} from the history`}
            onClick={() => void run(onForget)}
          >
            Remove from history
          </Button>
        ) : asking ? (
          <div role="group" aria-label={`Delete ${name} for good?`} className="flex gap-2">
            <Button
              variant="destructive"
              size="sm"
              disabled={busy}
              onClick={() => {
                void run(onRemove).then(() => {
                  setAsking(false);
                });
              }}
            >
              Delete for good
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setAsking(false);
              }}
            >
              Keep
            </Button>
          </div>
        ) : (
          <Button
            variant="outline"
            size="sm"
            aria-label={`Delete ${name}`}
            onClick={() => {
              setAsking(true);
            }}
          >
            Delete
          </Button>
        )}
      </div>
      {locked && opened && (
        <>
          {text !== null && <TextView text={text} />}
          <p role="status" className="text-sm font-medium text-success">
            {text === null ? 'Saved.' : 'Opened.'} We checked that it is exactly what they sealed.
          </p>
          <KeepLocked name={name} copy={{ body: locked, identity: opened.identity }} />
        </>
      )}
      {ready && <ReportFile target={{ id, secret: null, fileKey: opened?.identity ?? null }} />}
    </li>
  );
}

function Note({ from, message }: OpenedInboxItem['note']) {
  return (
    <div className="mt-2 space-y-1">
      <p className="break-words">
        {from ? (
          <>
            Says it is from <strong>{from}</strong>.
          </>
        ) : (
          'No name given.'
        )}{' '}
        <span className="text-muted-foreground">We cannot check who sent it.</span>
      </p>
      {message && (
        <blockquote className="whitespace-pre-wrap break-words border-l-4 border-highlight pl-4">
          {message}
        </blockquote>
      )}
    </div>
  );
}
