import { type SubmitEvent, useState } from 'react';
import { FormError } from '@/components/form-error';
import { SearchSelect } from '@/components/search-select';
import { TextField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { allFine, useField } from '@/hooks/use-field';
import { useTask } from '@/hooks/use-task';
import { api } from '@/lib/api';
import { needed } from '@/lib/checks';
import type { OpenAccount } from './account-actions';
import { useAccount } from './account-context';
import { COUNTRIES } from './countries';
import { NAME_MAX, type Profile, sealProfile } from './profile';

export function useProfileFields(start?: Partial<Profile>) {
  const first = useField(needed('Enter your first name.'), { initial: start?.first ?? '' });
  const last = useField(needed('Enter your last name.'), { initial: start?.last ?? '' });
  const [country, setCountry] = useState(start?.country ?? '');
  return {
    first,
    last,
    country,
    setCountry,
    ready: first.ready && last.ready,
    /** Null when a name is missing, which is then shown. */
    read(): Profile | null {
      if (!allFine(first, last)) return null;
      return { first: first.read().trim(), last: last.read().trim(), country };
    },
  };
}

export function ProfileFields({ fields }: { fields: ReturnType<typeof useProfileFields> }) {
  return (
    <>
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField
          {...fields.first.props}
          label="First name"
          placeholder="Ana"
          autoComplete="given-name"
          maxLength={NAME_MAX}
        />
        <TextField
          {...fields.last.props}
          label="Last name"
          placeholder="Khan"
          autoComplete="family-name"
          maxLength={NAME_MAX}
        />
      </div>
      <SearchSelect
        label="Country or region (optional)"
        placeholder="Type to search, for example Pakistan"
        nothingFound="No country found. Check the spelling."
        options={COUNTRIES}
        value={fields.country}
        onValue={fields.setCountry}
      />
    </>
  );
}

interface ProfileFormProps {
  account: OpenAccount;
  start?: Profile;
  onSaved?: () => void;
}

export function ProfileForm({ account, start, onSaved }: ProfileFormProps) {
  const { refresh } = useAccount();
  const fields = useProfileFields(start);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useTask();
  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    const profile = fields.read();
    if (!profile) return;
    setSaved(false);
    void run(async () => {
      await api.saveProfile(await sealProfile(account, profile));
      await refresh();
      setSaved(true);
      onSaved?.();
    });
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <FormError message={error} />
      <ProfileFields fields={fields} />
      <Button type="submit" busy={busy} disabled={!fields.ready}>
        {busy ? 'Saving' : 'Save'}
      </Button>
      <p role="status" className="font-medium text-success empty:hidden">
        {saved && 'Saved.'}
      </p>
    </form>
  );
}
