import { type ReactNode, useLayoutEffect, useRef } from 'react';

/**
 * A heading that takes focus when it appears. When one step replaces another, the button that was
 * pressed is gone, so without this a screen reader or keyboard user would lose their place.
 */
export function FocusHeading({ children }: { children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Before the step is painted. Any later, and it could take focus from someone already typing.
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
    // On a phone the pressed button is often below the new heading. Moves only when it is hidden.
    heading.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    <h2 ref={heading} tabIndex={-1} className="scroll-mt-28 text-2xl font-semibold outline-none">
      {children}
    </h2>
  );
}
