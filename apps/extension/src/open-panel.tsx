import { type SubmitEvent, useState } from 'react';
import { TextField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { ReceivePanel } from '@/features/receive/receive-panel';
import { allFine, useField } from '@/hooks/use-field';
import { siteOrigin } from '@/lib/platform';
import { type ReadLink, readLink } from './read-link.ts';

const PROBLEMS: Record<Exclude<ReadLink['kind'], 'share'>, string> = {
  inbox: 'This link is for sending to someone. Open it on the website.',
  incomplete: 'Part of this link is missing. Copy the whole link, including the part after #.',
  other: 'This is not a Sealhand link. It starts with the address of our website, then /s/.',
};

const problemWith = (text: string): string | null => {
  const link = readLink(text, siteOrigin());
  return link.kind === 'share' ? null : PROBLEMS[link.kind];
};

export function OpenPanel({ start }: { start: string }) {
  const [opened, setOpened] = useState(() => readLink(start, siteOrigin()));
  const link = useField(problemWith, { initial: start });

  if (opened.kind === 'share') {
    const { id, secret } = opened;
    return (
      <>
        <ReceivePanel key={`${id}#${secret}`} shareId={id} secretText={secret} />
        <Button
          variant="ghost"
          className="mt-6"
          onClick={() => {
            link.set('');
            setOpened({ kind: 'other' });
          }}
        >
          Open another link
        </Button>
      </>
    );
  }

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (allFine(link)) setOpened(readLink(link.read(), siteOrigin()));
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <TextField
        {...link.props}
        label="The link you were sent"
        placeholder={`${siteOrigin()}/s/…`}
        autoComplete="off"
        spellCheck={false}
        help="The part after # holds the key. It stays on your device."
      />
      <Button type="submit" size="lg" className="w-full" disabled={!link.ready}>
        Check the link
      </Button>
      <p className="text-sm text-muted-foreground">
        Checking does not use up the link. You decide after that.
      </p>
    </form>
  );
}
