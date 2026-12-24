import type { AuthenticatorSetup } from '@sealhand/shared';
import qrcode from 'qrcode-generator';
import { type SubmitEvent, useMemo, useState } from 'react';
import { CopyField } from '@/components/copy-field';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { KeepSafe } from '@/components/keep-safe';
import { StatusChip } from '@/components/status-chip';
import { TextField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { useField } from '@/hooks/use-field';
import { useTask } from '@/hooks/use-task';
import { newBackupCodes, removeAuthenticator, setUpAuthenticator } from './account-actions';
import { useAccount } from './account-context';
import { ConfirmForm } from './proof';

type Setup = AuthenticatorSetup & { confirm: (code: string) => Promise<string[]> };

type Step =
  | { name: 'idle' }
  | { name: 'turning_on' | 'replacing_codes' | 'turning_off' }
  | { name: 'scanning'; setup: Setup }
  | { name: 'codes'; codes: string[] };

const appCodeProblem = (value: string): string | null => {
  const digits = value.replace(/\s/g, '');
  if (!digits) return 'Enter the code from your app.';
  return /^\d{6}$/.test(digits) ? null : 'The code is 6 digits.';
};

/** Turning codes on and off, and the backup codes for a lost phone. */
export function Authenticator({ email }: { email: string }) {
  const { details, refresh } = useAccount();
  const [step, setStep] = useState<Step>({ name: 'idle' });
  const idle = (): void => {
    setStep({ name: 'idle' });
  };

  if (!details) {
    return (
      <p role="status" className="text-muted-foreground">
        Loading
      </p>
    );
  }
  switch (step.name) {
    case 'turning_on':
      return (
        <ConfirmForm
          button="Continue"
          busyText="Preparing"
          onCancel={idle}
          onConfirm={async (proof) => {
            setStep({ name: 'scanning', setup: await setUpAuthenticator(email, proof) });
          }}
        />
      );
    case 'scanning':
      return (
        <Scan
          setup={step.setup}
          onCancel={idle}
          onConfirmed={(codes) => {
            setStep({ name: 'codes', codes });
            void refresh();
          }}
        />
      );
    case 'codes':
      return <BackupCodes codes={step.codes} email={email} onDone={idle} />;
    case 'replacing_codes':
      return (
        <ConfirmForm
          button="Make new backup codes"
          busyText="Making new codes"
          onCancel={idle}
          onConfirm={async (proof) => {
            setStep({ name: 'codes', codes: await newBackupCodes(email, proof) });
            void refresh();
          }}
        >
          <p>The backup codes you have now stop working.</p>
        </ConfirmForm>
      );
    case 'turning_off':
      return (
        <ConfirmForm
          destructive
          button="Turn off and remove"
          busyText="Turning off"
          onCancel={idle}
          onConfirm={async (proof) => {
            await removeAuthenticator(email, proof);
            await refresh();
            idle();
          }}
        >
          <p>
            Your password alone will then open your account. You can delete the entry in your app
            after this.
          </p>
        </ConfirmForm>
      );
    case 'idle':
      break;
  }

  if (!details.authenticator) {
    return (
      <div className="space-y-4">
        <StatusChip tone="attention">Off</StatusChip>
        <p>
          You need an app such as Google Authenticator, Microsoft Authenticator, Aegis or your
          password manager.
        </p>
        <Button
          onClick={() => {
            setStep({ name: 'turning_on' });
          }}
        >
          Set up an authenticator app
        </Button>
      </div>
    );
  }
  const left = details.backupCodesLeft;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <StatusChip tone="good">On</StatusChip>
        <StatusChip tone={left > 2 ? 'plain' : 'attention'}>
          {left === 1 ? '1 backup code left' : `${left} backup codes left`}
        </StatusChip>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          onClick={() => {
            setStep({ name: 'replacing_codes' });
          }}
        >
          New backup codes
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            setStep({ name: 'turning_off' });
          }}
        >
          Turn off
        </Button>
      </div>
    </div>
  );
}

interface ScanProps {
  setup: Setup;
  onCancel: () => void;
  onConfirmed: (codes: string[]) => void;
}

function Scan({ setup, onCancel, onConfirmed }: ScanProps) {
  const code = useField(appCodeProblem);
  const { busy, error, run } = useTask();
  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (code.complain()) return;
    void run(async () => {
      onConfirmed(await setup.confirm(code.read().replace(/\s/g, '')));
    });
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <div>
        <FocusHeading>Add Sealhand to your app</FocusHeading>
        <p className="mt-1 text-muted-foreground">
          Scan this with your authenticator app, or type the key into it.
        </p>
      </div>
      <QrCode text={setup.uri} />
      <CopyField label="Key to type in by hand" value={setup.secret} short />
      <FormError message={error} />
      <TextField
        {...code.props}
        label="The 6 digits your app shows now"
        placeholder="123 456"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={9}
        className="font-mono text-xl tracking-[0.2em]"
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" busy={busy} disabled={!code.ready}>
          {busy ? 'Checking' : 'Turn on'}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** Drawn as one shape, because our content policy allows no images made on the page. */
function QrCode({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const code = qrcode(0, 'M');
    code.addData(text);
    code.make();
    const count = code.getModuleCount();
    let squares = '';
    for (let y = 0; y < count; y++) {
      for (let x = 0; x < count; x++) if (code.isDark(y, x)) squares += `M${x} ${y}h1v1h-1z`;
    }
    return { size: count, path: squares };
  }, [text]);
  // Black on white in both themes, with the empty border that scanners need.
  return (
    <svg
      role="img"
      aria-label="QR code for your authenticator app"
      viewBox={`-4 -4 ${size + 8} ${size + 8}`}
      shapeRendering="crispEdges"
      className="w-56 max-w-full rounded-lg border bg-white"
    >
      <path d={path} fill="#000" />
    </svg>
  );
}

interface BackupCodesProps {
  codes: string[];
  email: string;
  onDone: () => void;
}

function BackupCodes({ codes, email, onDone }: BackupCodesProps) {
  return (
    <KeepSafe
      title="Save your backup codes"
      text="If you lose your phone, each of these opens your account once, together with your password. We show them only now."
      copied={codes.join('\n')}
      file={{
        name: 'sealhand-backup-codes.txt',
        lines: [
          'Sealhand backup codes',
          '',
          ...codes,
          '',
          `Account: ${email}`,
          'Each code works once, in place of the code from your authenticator app.',
          '',
        ],
      }}
      promise="I have saved them somewhere safe, away from my phone."
      onDone={onDone}
    >
      <ul
        data-testid="backup-codes"
        className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg bg-secondary p-4 text-center font-mono"
      >
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
    </KeepSafe>
  );
}
