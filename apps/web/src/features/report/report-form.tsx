import { parseSecret, sealReportKey, toBase64Url } from '@sealhand/crypto';
import {
  REPORT_LIMITS,
  REPORT_RECIPIENT,
  type ReportReason,
  type ReportRequest,
  shareId,
} from '@sealhand/shared';
import { type SubmitEvent, useId, useState } from 'react';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { TextArea } from '@/components/text-area';
import { RequiredMark, TextField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { allFine, useField } from '@/hooks/use-field';
import { useTask } from '@/hooks/use-task';
import { api } from '@/lib/api';
import { cleanEmail, emailProblem } from '@/lib/checks';
import { runCrypto } from '@/lib/crypto-client';
import { REPORTS_TAKE_EMAIL } from '@/lib/platform';

const REASONS: Record<ReportReason, string> = {
  malware: 'A virus or other harmful program',
  fraud: 'A scam, or someone pretending to be someone else',
  illegal: 'Illegal content',
  copyright: 'My work, shared without permission',
  other: 'Something else',
};

/** The file to report. `secret` is the end of its link, and is missing for a file in an inbox. */
export interface ReportTarget {
  id: string;
  secret: string | null;
  /** Opens this one file. Null before it was opened, and never sent unless the reporter agrees. */
  fileKey: string | null;
}

function readLink(text: string): ReportTarget | null {
  try {
    const { pathname, hash } = new URL(text.trim());
    const id = shareId.parse(/^\/s\/([^/]+)$/.exec(pathname)?.[1]);
    parseSecret(hash);
    return { id, secret: hash, fileKey: null };
  } catch {
    // Whatever is wrong with it, the answer is the same: copy the whole link again.
    return null;
  }
}

interface ReportFormProps {
  /** Leave out to ask for the link. */
  target?: ReportTarget;
}

export function ReportForm({ target }: ReportFormProps) {
  const id = useId();
  const link = useField((text) =>
    readLink(text) ? null : 'Paste the whole link, including the part after #.',
  );
  const contact = useField((text) => (text.trim() ? emailProblem(text) : null), {
    required: false,
  });
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [shareKey, setShareKey] = useState(false);
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useTask();

  if (sent) {
    return (
      <div>
        <FocusHeading>Report received</FocusHeading>
        <p className="mt-2 text-muted-foreground">
          {shareKey
            ? 'A person will open the file to check it, and stop the link if it breaks our rules. We delete our copy after that, or after 7 days.'
            : 'We will look at it and stop the link if it breaks our rules. We cannot see inside the file, so what you wrote is what we go by.'}
        </p>
      </div>
    );
  }

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (!allFine(...(target ? [contact] : [link, contact]))) return;
    const file = target ?? readLink(link.read());
    if (!file || !reason) return;
    void run(async () => {
      const report: ReportRequest = {
        reason,
        ...(details.trim() && { details }),
        ...(contact.value.trim() && { contact: cleanEmail(contact.value) }),
      };
      if (file.secret !== null) {
        const keys = await runCrypto('linkKeys', { secret: parseSecret(file.secret) });
        report.linkToken = keys.linkToken;
      }
      if (shareKey && file.fileKey !== null) {
        const sealed = await sealReportKey(file.id, file.fileKey, REPORT_RECIPIENT);
        report.sealedKey = toBase64Url(sealed);
      }
      await api.reportFile(file.id, report);
      setSent(true);
    });
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <FormError message={error} />
      {!target && (
        <TextField
          {...link.props}
          label="Link to the file"
          placeholder="https://…/s/…#…"
          autoComplete="off"
          spellCheck={false}
          help="The part after # stays in your browser. We only learn which file you mean."
        />
      )}
      <fieldset>
        <legend className="text-sm font-medium">
          What is wrong with it?
          <RequiredMark />
        </legend>
        <div className="mt-2">
          {(Object.keys(REASONS) as ReportReason[]).map((value) => (
            <label key={value} className="flex min-h-11 items-center gap-3">
              <input
                type="radio"
                name={`${id}-reason`}
                className="size-4 shrink-0 accent-primary"
                checked={reason === value}
                onChange={() => {
                  setReason(value);
                }}
              />
              {REASONS[value]}
            </label>
          ))}
        </div>
      </fieldset>
      <TextArea
        label="What should we know? (optional)"
        placeholder="It pretends to be a bill from my bank."
        help="We can read this form. Do not paste passwords or keys here."
        rows={4}
        maxLength={REPORT_LIMITS.details}
        value={details}
        onValue={setDetails}
      />
      {target && target.fileKey !== null && (
        <div className="flex items-start gap-3">
          <input
            id={`${id}-key`}
            type="checkbox"
            className="mt-1 size-4 shrink-0 accent-primary"
            checked={shareKey}
            aria-describedby={`${id}-key-note`}
            onChange={(event) => {
              setShareKey(event.target.checked);
            }}
          />
          <div>
            <label htmlFor={`${id}-key`} className="font-medium">
              Let the reviewer open this file
            </label>
            <p id={`${id}-key-note`} className="mt-1 text-sm text-muted-foreground">
              Sends the key of this file only, sealed so that nobody but the person who checks
              reports can use it. We can then see what is wrong, and only then block the sender. We
              keep the locked file for up to 7 days for this.
            </p>
          </div>
        </div>
      )}
      {target?.fileKey === null && (
        <p className="text-sm text-muted-foreground">
          If you open it first, you can also let us check the file itself. Do not do that when you
          think it could harm your device.
        </p>
      )}
      {REPORTS_TAKE_EMAIL && (
        <TextField
          {...contact.props}
          label="Your email (optional)"
          placeholder="you@example.com"
          type="email"
          autoComplete="email"
          maxLength={REPORT_LIMITS.contact}
          help="Only if we may write back to you. We delete reports after 180 days."
        />
      )}
      <Button
        type="submit"
        busy={busy}
        disabled={!reason || !contact.ready || !(target ?? link.ready)}
      >
        {busy ? 'Sending' : 'Send report'}
      </Button>
    </form>
  );
}

/** A quiet way to report the file on the same page. */
export function ReportFile({ target }: { target: ReportTarget }) {
  return (
    <details className="mt-8 border-t pt-4">
      <summary className="cursor-pointer text-sm font-medium">Report this file</summary>
      <div className="mt-4">
        <ReportForm target={target} />
      </div>
    </details>
  );
}
