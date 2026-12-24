import { KeepSafe } from '@/components/keep-safe';

interface RecoveryKeyCardProps {
  recoveryKey: string;
  email: string;
  onDone: () => void;
}

export function RecoveryKeyCard({ recoveryKey, email, onDone }: RecoveryKeyCardProps) {
  return (
    <KeepSafe
      title="Save your recovery key"
      text="If you forget your password, this key is the only way back in. We do not have a copy, so we cannot send it to you later."
      copied={recoveryKey}
      file={{
        name: 'sealhand-recovery-key.txt',
        lines: [
          'Sealhand recovery key',
          '',
          recoveryKey,
          '',
          `Account: ${email}`,
          'Anyone with this key and access to your email can open your account. Keep it private.',
          '',
        ],
      }}
      promise="I have saved it somewhere safe, away from this device."
      onDone={onDone}
    >
      <p
        data-testid="recovery-key"
        className="rounded-lg bg-secondary p-4 text-center font-mono text-lg leading-loose sm:px-[calc(50%-9rem)]"
      >
        {recoveryKey.split('-').map((group, index) => (
          <span key={`${index}-${group}`} className="inline-block">
            {group}
            {index < 9 && '-'}
          </span>
        ))}
      </p>
    </KeepSafe>
  );
}
