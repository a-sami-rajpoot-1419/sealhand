import { PageLink } from '@/components/page-link';
import { Button } from '@/components/ui/button';
import { saveBlob } from '@/lib/download';

interface KeepLockedProps {
  name: string;
  copy: { body: Blob; identity: string };
}

/** Lets a person open the same file years from now, even if this site is gone. */
export function KeepLocked({ name, copy }: KeepLockedProps) {
  return (
    <details className="border-t pt-4">
      <summary className="cursor-pointer font-medium">
        Keep a locked copy that works without us
      </summary>
      <p className="mt-3 text-muted-foreground">
        Save both files. The free age tool opens the locked file with the key.{' '}
        <PageLink to="/without-sealhand" className="text-foreground underline">
          See how
        </PageLink>
        .
      </p>
      <p className="mt-2 text-muted-foreground">
        Anyone with both can open it, so keep the key somewhere else.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          variant="secondary"
          onClick={() => {
            saveBlob(copy.body, `${name}.age`);
          }}
        >
          Save the locked file
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            const note =
              '# Opens one file with the age tool, version 1.3 or later. Keep it secret.';
            saveBlob(new Blob([`${note}\n${copy.identity}\n`]), `${name}.key.txt`);
          }}
        >
          Save the key
        </Button>
      </div>
    </details>
  );
}
