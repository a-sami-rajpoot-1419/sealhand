import { PageMeta } from '@/components/page-meta';
import { WhenReady } from '@/components/when-ready';
import { ReportForm } from '@/features/report/report-form';

export function ReportPage() {
  return (
    <>
      <PageMeta path="/report" />
      <div className="mx-auto w-full max-w-2xl space-y-10 px-5 py-14 sm:px-8">
        <div>
          <h1 className="text-4xl font-semibold sm:text-5xl">Report a file</h1>
          <p className="mt-4 text-lg text-muted-foreground">
            Files are sealed before they reach us, so we cannot check them. If someone sent you
            something harmful, tell us. We can stop the link and block whoever sent it.
          </p>
        </div>
        <WhenReady>
          <ReportForm />
        </WhenReady>
      </div>
    </>
  );
}
