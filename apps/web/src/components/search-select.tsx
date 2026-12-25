import { Check, ChevronDown, X } from 'lucide-react';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/cn';
import { type Option, plain, search } from '@/lib/search';

interface SearchSelectProps {
  label: string;
  value: string;
  options: readonly Option[];
  placeholder: string;
  nothingFound: string;
  onValue: (value: string) => void;
}

/**
 * One choice from a long list, found by typing. Only what is in the list can be chosen: other text goes
 * away when someone leaves the field. Works by keyboard as the ARIA guide describes for a combobox.
 */
export function SearchSelect({
  label,
  value,
  options,
  placeholder,
  nothingFound,
  onValue,
}: SearchSelectProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  /** Null while nobody types, and then the field shows the choice. */
  const [typed, setTyped] = useState<string | null>(null);
  /** The option that Enter would choose, or -1. */
  const [active, setActive] = useState(-1);

  const chosen = options.find((option) => option.value === value);
  const found = search(options, typed ?? '');

  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const show = (): void => {
    if (open) return;
    setOpen(true);
    setActive(found.findIndex((option) => option.value === value));
  };
  const close = (): void => {
    setOpen(false);
    setTyped(null);
  };
  const choose = (option: Option): void => {
    onValue(option.value);
    close();
  };
  const type = (text: string): void => {
    setTyped(text);
    setOpen(true);
    setActive(text.trim() && search(options, text).length ? 0 : -1);
    // Someone who types a whole name has chosen it, and someone who empties the field wants none.
    const same = options.find((option) => plain(option.label) === plain(text));
    if (same) onValue(same.value);
    else if (!text.trim()) onValue('');
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    // Enter may only finish a word here, in Japanese for example.
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        show();
        return;
      }
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next = active < 0 && step < 0 ? found.length - 1 : active + step;
      if (found.length) setActive((next + found.length) % found.length);
    } else if (event.key === 'Enter' && open) {
      // The form must not be sent while a choice is still being made.
      event.preventDefault();
      const option = found[active];
      if (option) choose(option);
      else if (found.length) close();
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      close();
    }
  };

  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="relative mt-2">
        <Input
          ref={input}
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={open && found[active] ? `${id}-${found[active].value}` : undefined}
          // The browser's own suggestions would cover the list.
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder={placeholder}
          className="pr-12"
          value={typed ?? chosen?.label ?? ''}
          onChange={(event) => {
            type(event.target.value);
          }}
          onClick={(event) => {
            // The next letter replaces the old choice.
            if (!open && value) event.currentTarget.select();
            show();
          }}
          onKeyDown={onKeyDown}
          onBlur={close}
        />
        <div className="absolute inset-y-0 right-0">
          {value ? (
            <Button
              variant="ghost"
              size="icon"
              className="text-muted-foreground hover:bg-transparent hover:text-foreground"
              aria-label="Clear the choice"
              onClick={() => {
                onValue('');
                close();
                input.current?.focus();
              }}
            >
              <X />
            </Button>
          ) : (
            <ChevronDown
              aria-hidden
              className="pointer-events-none mt-3 mr-3 size-5 text-muted-foreground"
            />
          )}
        </div>
        <div
          hidden={!open}
          className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-md border border-input bg-card text-card-foreground shadow-sheet"
        >
          <div
            ref={list}
            id={`${id}-list`}
            role="listbox"
            tabIndex={-1}
            // Keeps the cursor in the field, also when someone drags the scroll bar.
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            aria-label={label}
            className="max-h-64 overflow-y-auto overscroll-contain empty:hidden"
          >
            {open &&
              found.map((option, index) => (
                // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- the field has the keyboard
                <div
                  key={option.value}
                  id={`${id}-${option.value}`}
                  role="option"
                  tabIndex={-1}
                  aria-selected={option.value === value}
                  className={cn(
                    'flex min-h-11 cursor-pointer items-center justify-between gap-3 px-3 py-2 hover:bg-secondary',
                    index === active && 'bg-secondary font-medium',
                  )}
                  onClick={() => {
                    choose(option);
                  }}
                >
                  {option.label}
                  {option.value === value && <Check aria-hidden className="size-4 shrink-0" />}
                </div>
              ))}
          </div>
          {!found.length && <p className="px-3 py-3 text-muted-foreground">{nothingFound}</p>}
        </div>
        <p role="status" className="sr-only">
          {open && typed && (found.length ? `${found.length} found` : nothingFound)}
        </p>
      </div>
    </div>
  );
}
