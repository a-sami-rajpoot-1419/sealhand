import { Link, useLocation } from 'react-router';
import { AccountTask } from '@/components/account-task';
import { PageMeta } from '@/components/page-meta';
import { Button } from '@/components/ui/button';
import { SendPanel } from '@/features/send/send-panel';

/** Sending without leaving the account. */
export function SendPage() {
  const location = useLocation();
  const start = (location.state as { mode?: 'text' } | null)?.mode ?? 'file';
  return (
    <>
      <PageMeta title="Send something" />
      <AccountTask
        title="Send something"
        intro={
          <div className="space-y-6 text-muted-foreground">
            <p>
              Your file or text is locked on this device. You get a link to pass on, or it goes
              straight into someone&rsquo;s inbox.
            </p>
            <div className="border-l-4 border-highlight pl-4">
              <p>
                Sending an account number? Signed payment details show the other person if anybody
                changed them on the way.
              </p>
              <Button asChild variant="outline" size="sm" className="mt-3 text-foreground">
                <Link to="/account/payment">Send payment details</Link>
              </Button>
            </div>
          </div>
        }
      >
        <SendPanel key={location.key} start={start} />
      </AccountTask>
    </>
  );
}
