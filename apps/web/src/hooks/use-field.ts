import { type RefObject, useCallback, useRef, useState } from 'react';

export interface Field {
  value: string;
  /** Whether the form can go on, as far as this field knows. */
  ready: boolean;
  /** What is really in the field, also when the browser filled it in without saying so. */
  read: () => string;
  /** Shows what is wrong and goes there. Returns whether anything was. */
  complain: () => boolean;
  set: (value: string) => void;
  /** Spread these over a TextField. */
  props: {
    ref: RefObject<HTMLInputElement | null>;
    value: string;
    error: string | null;
    required: boolean;
    onValue: (value: string) => void;
    onBlur: () => void;
    onAutofill: () => void;
  };
}

/**
 * One field of a form. It says nothing while someone is still typing for the first time, speaks up when
 * they leave it, and from then on follows every letter. `check` returns what is wrong, or null.
 */
export function useField(
  check: (value: string) => string | null,
  { initial = '', required = true }: { initial?: string; required?: boolean } = {},
): Field {
  const [value, setValue] = useState(initial);
  const [visited, setVisited] = useState(false);
  const [autofilled, setAutofilled] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const problem = check(value);

  const set = useCallback((next: string) => {
    setValue(next);
    setAutofilled(false);
  }, []);
  const read = useCallback(() => ref.current?.value ?? value, [value]);

  return {
    value,
    ready: problem === null || autofilled,
    read,
    complain() {
      const found = check(read());
      if (found === null) return false;
      setAutofilled(false);
      setVisited(true);
      ref.current?.focus();
      return true;
    },
    set,
    props: {
      ref,
      value,
      error: visited && !autofilled ? problem : null,
      required,
      onValue: set,
      // Passing through an empty field is no mistake. Its star says that it is needed.
      onBlur() {
        if (value) setVisited(true);
      },
      onAutofill() {
        setAutofilled(true);
      },
    },
  };
}

/** Shows the first field that is wrong. Returns whether the form may be sent. */
export const allFine = (...fields: Field[]): boolean => !fields.some((field) => field.complain());
