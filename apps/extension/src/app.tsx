import { Moon, Sun } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Hero } from '@/components/hero';
import { Logo } from '@/components/logo';
import { PageLink } from '@/components/page-link';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AccountContext, type AccountActions } from '@/features/account/account-context';
import { LocalPanel } from '@/features/local/local-panel';
import { SendPanel } from '@/features/send/send-panel';
import { useTheme } from '@/lib/theme';
import { type Handoff, isCut } from './handoff.ts';
import { OpenPanel } from './open-panel.tsx';
import { SiteAccess } from './site-access.tsx';

/** The finished file is built in memory here. Measured with 1 GB in Chromium and Firefox. */
const LOCK_LIMIT_BYTES = 2 ** 30;

const refuse = (): Promise<never> =>
  Promise.reject(new Error('The extension does not work with accounts'));

/** Version 1 has no accounts. The shared code then acts as it does for any visitor. */
const NO_ACCOUNT: AccountActions = {
  status: 'out',
  email: null,
  account: null,
  ended: null,
  details: null,
  profile: null,
  enter: () => undefined,
  refresh: refuse,
  signOut: refuse,
  expire: () => undefined,
};

const TABS = [
  { id: 'send', label: 'Send' },
  { id: 'open', label: 'Open' },
  { id: 'lock', label: 'Lock' },
] as const;

export function App({ handoff }: { handoff: Handoff | 'lost' | null }) {
  const cut = isCut(handoff, __BROWSER__);
  const given = handoff === 'lost' || cut ? null : handoff;
  const [tab, setTab] = useState<string>(given?.kind === 'link' ? 'open' : 'send');
  return (
    <AccountContext value={NO_ACCOUNT}>
      <Tabs value={tab} onValueChange={setTab} className="flex min-h-screen flex-col">
        <Header />
        <main className="flex flex-1 flex-col">
          <Panel
            id="send"
            title="Send files only they can open."
            lead="Your file or text is locked on this device before anything is sent. You get a link to pass on."
          >
            {handoff === 'lost' && (
              <Notice>
                What you picked could not be carried over. Copy it on the other page and paste it
                here.
              </Notice>
            )}
            {cut && (
              <Notice>
                Your browser passes on only the first part of a selection this long. Copy the text
                on the other page and paste it here.
              </Notice>
            )}
            {given?.kind === 'text' && __BROWSER__ === 'chromium' && (
              <Notice>
                Your browser puts a selection on one line. If line breaks matter, copy the text on
                the other page and paste it here instead.
              </Notice>
            )}
            <SendPanel
              start={given?.kind === 'text' || handoff === 'lost' || cut ? 'text' : 'file'}
              startText={given?.kind === 'text' ? given.text : ''}
              inboxes={false}
            />
          </Panel>
          <Panel
            id="open"
            title="Open a Sealhand link."
            lead="The file is unlocked here, by code that came with the extension and not from our website."
          >
            <OpenPanel start={given?.kind === 'link' ? given.link : ''} />
          </Panel>
          <Panel
            id="lock"
            title="Lock a file without sending it."
            lead="For a USB stick, a backup or your own cloud drive. Nothing is uploaded."
          >
            <LocalPanel maxBytes={LOCK_LIMIT_BYTES} />
          </Panel>
        </main>
      </Tabs>
    </AccountContext>
  );
}

function Header() {
  const { theme, toggle } = useTheme();
  return (
    <header className="on-field bg-field text-field-foreground">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-8">
        <span className="flex items-center gap-2.5 text-xl font-semibold tracking-tight">
          <Logo className="size-9" />
          Sealhand
        </span>
        <TabsList
          aria-label="What to do"
          className="order-last w-full bg-field-foreground/10 text-field-foreground sm:order-none sm:w-auto"
        >
          {TABS.map(({ id, label }) => (
            <TabsTrigger key={id} value={id} className="flex-1 px-6">
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <div className="flex items-center gap-1 sm:gap-2">
          <PageLink
            to="/help"
            className="rounded-md px-3 py-2 text-base text-field-muted hover:text-field-foreground"
          >
            Help
          </PageLink>
          <Button
            variant="ghost"
            size="icon"
            className="hover:bg-field-foreground/12 hover:text-field-foreground"
            onClick={toggle}
            aria-label={`Use ${theme === 'dark' ? 'light' : 'dark'} colours`}
          >
            {theme === 'dark' ? <Sun /> : <Moon />}
          </Button>
        </div>
      </div>
    </header>
  );
}

interface PanelProps {
  id: (typeof TABS)[number]['id'];
  title: string;
  lead: string;
  children: ReactNode;
}

/** Stays in place while another tab is shown, because leaving would stop an upload or lose a link. */
function Panel({ id, title, lead, children }: PanelProps) {
  return (
    <TabsContent
      value={id}
      forceMount
      className="mt-0 flex flex-1 flex-col data-[state=inactive]:hidden"
    >
      <Hero title={title} lead={lead}>
        <div className="space-y-5">
          {id !== 'lock' && <SiteAccess />}
          {children}
        </div>
      </Hero>
    </TabsContent>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <Alert>
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}
