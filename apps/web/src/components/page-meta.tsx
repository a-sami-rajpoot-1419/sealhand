interface PageMetaProps {
  title: string;
  /** Off for pages that belong to one person or one link. */
  indexed?: boolean;
}

/** React moves these into the document head. */
export function PageMeta({ title, indexed = true }: PageMetaProps) {
  return (
    <>
      <title>{`${title} | Sealhand`}</title>
      {!indexed && <meta name="robots" content="noindex" />}
    </>
  );
}
