import { useEffect, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useTask } from '@/hooks/use-task';
import { SITE_ACCESS } from './site.ts';

/** People can switch off an extension's access to a site. Without it nothing can be sent or opened. */
export function SiteAccess() {
  const [allowed, setAllowed] = useState(true);
  const { busy, error, run } = useTask();

  useEffect(() => {
    const look = (): void => {
      chrome.permissions.contains(SITE_ACCESS).then(setAllowed, (reason: unknown) => {
        // eslint-disable-next-line no-console -- sending then fails with a message of its own
        console.error(reason);
      });
    };
    look();
    chrome.permissions.onAdded.addListener(look);
    chrome.permissions.onRemoved.addListener(look);
    return () => {
      chrome.permissions.onAdded.removeListener(look);
      chrome.permissions.onRemoved.removeListener(look);
    };
  }, []);

  if (allowed) return null;
  return (
    <Alert>
      <AlertDescription>
        <p>
          Your browser does not let this extension reach the Sealhand website, so it cannot send or
          open anything. It asks for no other site.
        </p>
        <Button
          className="mt-3"
          busy={busy}
          onClick={() => {
            void run(async () => {
              setAllowed(await chrome.permissions.request(SITE_ACCESS));
            });
          }}
        >
          Allow it
        </Button>
        {error && <p className="mt-2 text-destructive">{error}</p>}
      </AlertDescription>
    </Alert>
  );
}
