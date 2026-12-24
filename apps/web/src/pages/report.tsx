import { BackLink } from '@/components/back-link';
import { PageMeta } from '@/components/page-meta';
import { WhenReady } from '@/components/when-ready';
import { ReportForm } from '@/features/report/report-form';

export function ReportPage() {
  return (
    <>
      <PageMeta path="/report" />
      <div className="mx-auto w-full max-w-2xl space-y-10 px-5 py-14 sm:px-8">
        <div>
          <BackLink to="/help" label="Help" />
          <h1 className="text-4xl font-semibold sm:text-5xl">Report a file</h1>
          <p className="mt-4 text-lg text-muted-foreground">
            Files are sealed before they reach us, so we cannot check them. If someone sent you
            something harmful, tell us and we can stop the link. If you already opened the file, use
            “Report this file” on that page: there you can also let us check it.
          </p>
        </div>
        <WhenReady>
          <ReportForm />
        </WhenReady>
      </div>
    </>
  );
}
