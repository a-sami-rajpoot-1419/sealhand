import { INBOX_NOTE, type InboxNote } from '@sealhand/crypto';
import { Seal } from '@/components/seal';
import { TextArea } from '@/components/text-area';
import { TextField } from '@/components/text-field';
import type { InboxTarget } from './use-inbox-target';

export const EMPTY_NOTE: InboxNote = { from: '', message: '' };

export const trimmed = ({ from, message }: InboxNote): InboxNote => ({
  from: from.trim(),
  message: message.trim(),
});

interface NoteFieldsProps {
  note: InboxNote;
  /** A text says it already, so it goes without a second message. */
  withMessage: boolean;
  onNote: (note: InboxNote) => void;
}

/** What the owner of the inbox reads next to the file. */
export function NoteFields({ note, withMessage, onNote }: NoteFieldsProps) {
  return (
    <>
      <TextField
        label="Your name (optional)"
        placeholder="Ana Khan"
        autoComplete="name"
        maxLength={INBOX_NOTE.from}
        value={note.from}
        help="So that they know who it is from. It is sealed, so we cannot read it."
        onValue={(from) => {
          onNote({ ...note, from });
        }}
      />
      {withMessage && (
        <TextArea
          label="Note (optional)"
          placeholder="Here is the contract we spoke about."
          maxLength={INBOX_NOTE.message}
          value={note.message}
          help="Sealed together with the file."
          onValue={(message) => {
            onNote({ ...note, message });
          }}
        />
      )}
    </>
  );
}

export function CheckedInbox({ target }: { target: InboxTarget }) {
  return (
    <div className="flex items-center gap-4">
      <Seal seed={target.fingerprint} label="The seal of this inbox" className="size-16 shrink-0" />
      <p className="text-sm text-muted-foreground">
        The key matches the link. The owner sees this same seal, so you can compare it with them.
      </p>
    </div>
  );
}
