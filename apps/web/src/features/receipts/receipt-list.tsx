import {
  checkReceipt,
  type ExpectedReceipt,
  formatProof,
  fromBase64Url,
  type LoggedReceipt,
} from '@sealhand/crypto';
import type { ListReceiptsResponse } from '@sealhand/shared';
import { useEffect, useState } from 'react';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import type { Label } from '@/features/account/label';
import { api } from '@/lib/api';
import { saveBlob } from '@/lib/download';
import { explain } from '@/lib/explain';
import { formatDate } from '@/lib/format';

type Wire = ListReceiptsResponse['receipts'][number];
type Checked = { receipt: LoggedReceipt; result: 'logged' | 'waiting' | 'bad' };

const fromWire = (wire: Wire): LoggedReceipt => ({
  payload: fromBase64Url(wire.payload),
  signature: fromBase64Url(wire.signature),
  recordedAt: new Date(wire.recordedAt),
  seq: wire.seq,
  before: fromBase64Url(wire.before),
  later: wire.later.map(fromBase64Url),
  checkpoint: wire.checkpoint && {
    seq: wire.checkpoint.seq,
    head: fromBase64Url(wire.checkpoint.head),
  },
});

async function check(wire: Wire, expected: ExpectedReceipt): Promise<Checked> {
  const receipt = fromWire(wire);
  try {
    const { logged } = await checkReceipt(receipt, expected);
    return { receipt, result: logged ? 'logged' : 'waiting' };
  } catch {
    // Shown to the person as a receipt they should not trust.
    return { receipt, result: 'bad' };
  }
}

const RESULTS = {
  logged: 'The signature and the log entry check out.',
  waiting: 'The signature checks out. The log entry can be checked in about 15 minutes.',
  bad: 'This receipt does not check out. Do not rely on it.',
} as const;

interface ReceiptListProps {
  shareId: string;
  name: string;
  opens: number;
  label: Label;
}

export function ReceiptList({ shareId, name, opens, label }: ReceiptListProps) {
  const [receipts, setReceipts] = useState<Checked[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { digest, receiptKey } = label;

  useEffect(() => {
    let current = true;
    const load = async (): Promise<void> => {
      const expected = { share: shareId, digest, publicKey: fromBase64Url(receiptKey) };
      const reply = await api.listReceipts(shareId);
      const checked = await Promise.all(reply.receipts.map((wire) => check(wire, expected)));
      if (current) setReceipts(checked);
    };
    load().catch((failure: unknown) => {
      if (current) setError(explain(failure));
    });
    return () => {
      current = false;
    };
  }, [shareId, digest, receiptKey]);

  if (error) return <FormError message={error} />;
  if (!receipts) {
    return (
      <p role="status" className="text-muted-foreground">
        Checking receipts
      </p>
    );
  }

  const save = (receipt: LoggedReceipt): void => {
    const expected = { share: shareId, digest, publicKey: fromBase64Url(receiptKey) };
    saveBlob(new Blob([formatProof(receipt, expected)]), `${name}.receipt.json`);
  };
  const missing = opens - receipts.length;
  return (
    <div className="space-y-4 rounded-lg bg-secondary p-4">
      {receipts.map(({ receipt, result }) => (
        <div key={receipt.seq} className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-medium">Opened {formatDate(receipt.recordedAt.toISOString())}</h3>
            <p className={result === 'bad' ? 'text-sm text-destructive' : 'text-sm'}>
              {RESULTS[result]}
            </p>
          </div>
          {result !== 'bad' && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                save(receipt);
              }}
            >
              Save receipt
            </Button>
          )}
        </div>
      ))}
      {missing > 0 && (
        <p className="text-sm">
          {missing === 1 ? 'One opening has' : `${missing} openings have`} no receipt. The person
          may have closed the page before the file was unlocked, or blocked it.
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        A receipt shows that someone with the link unlocked the file. It cannot show who they are.
      </p>
    </div>
  );
}
