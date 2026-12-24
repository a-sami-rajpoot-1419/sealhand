import type { InboxNote } from '@sealhand/crypto';
import { useState } from 'react';
import { TextField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { CheckedInbox, NoteFields } from '@/features/inbox/note-fields';
import { type Lookup, parseInboxLink } from '@/features/inbox/use-inbox-target';

interface ToInboxProps {
  link: string;
  lookup: Lookup | null;
  note: InboxNote;
  withMessage: boolean;
  onLink: (link: string) => void;
  onNote: (note: InboxNote) => void;
  onAgain: () => void;
}

function problemOf(link: string, lookup: Lookup | null): string | null {
  if (!link.trim()) return null;
  if (!parseInboxLink(link)) {
    return 'That is not a complete inbox link. Copy the whole link again, including the part after #.';
  }
  switch (lookup?.step) {
    case 'gone':
      return 'This inbox is not here any more. Ask its owner for a new link.';
    case 'wrong_key':
      return 'Do not send anything there. The key does not match this link, so part of it is missing or someone may be trying to read what you send.';
    case 'failed':
      return lookup.message;
    default:
      return null;
  }
}

/** The fields for a delivery straight into someone's inbox. */
export function ToInbox({
  link,
  lookup,
  note,
  withMessage,
  onLink,
  onNote,
  onAgain,
}: ToInboxProps) {
  const [visited, setVisited] = useState(false);
  // A link is pasted in one go, so anything longer than a few letters is meant to be complete.
  const problem = visited || link.length > 20 ? problemOf(link, lookup) : null;
  return (
    <div className="space-y-5 border-l-4 border-highlight pl-4">
      <TextField
        label="Their inbox link"
        required
        placeholder={`${window.location.origin}/to/…`}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={link}
        error={problem}
        help={
          lookup?.step === 'checking' ? 'Checking the link' : 'Paste the whole link they gave you.'
        }
        onValue={onLink}
        onBlur={() => {
          if (link) setVisited(true);
        }}
      />
      {lookup?.step === 'failed' && (
        <Button variant="outline" size="sm" onClick={onAgain}>
          Check again
        </Button>
      )}
      {lookup?.step === 'ready' && <CheckedInbox target={lookup.target} />}
      <NoteFields note={note} withMessage={withMessage} onNote={onNote} />
    </div>
  );
}
