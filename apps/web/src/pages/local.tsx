import { Hero } from '@/components/hero';
import { PageMeta } from '@/components/page-meta';
import { LocalPanel } from '@/features/local/local-panel';

export function LocalPage() {
  return (
    <>
      <PageMeta title="Lock a file on your device" />
      <Hero
        title="Lock a file without sending it."
        lead="For a USB stick, a backup or your own cloud drive. Your browser does all the work and nothing is uploaded."
      >
        <LocalPanel />
      </Hero>
    </>
  );
}
