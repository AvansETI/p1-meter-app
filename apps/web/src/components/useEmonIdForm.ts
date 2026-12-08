import { formatEmonIdInput, normalizeEmonId, type ApiErrorCode } from '@p1/shared';
import { useState } from 'react';
import { api } from '../api/client';
import { useSession } from '../session/context';
import { useSettings } from '../settings/context';

/** State and actions of the EMON ID form, independent of the input component. */
export function useEmonIdForm(onDone?: () => void, mode: 'change' | 'add' = 'change') {
  const { start, add } = useSession();
  const { setEmonName } = useSettings();
  const [value, setValue] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<ApiErrorCode | undefined>();
  const [busy, setBusy] = useState(false);

  /** Formats raw input (`a1b2c3000000` → `A1B2C3-000000`) and returns the formatted value. */
  function input(raw: string): string {
    const formatted = formatEmonIdInput(raw);
    setValue(formatted);
    setError(undefined);
    return formatted;
  }

  async function submit(): Promise<void> {
    if (!normalizeEmonId(value).ok) {
      setError('invalid_format');
      return;
    }
    setBusy(true);
    setError(undefined);
    const result = await (mode === 'add' ? add : start)(value);
    setBusy(false);
    if (result.ok) {
      // The session is now the new EMON's, so the name goes to that EMON. Optional: a failure
      // here is not an error of the ID; the name can be set later in Settings.
      const trimmed = name.trim();
      if (trimmed) {
        const saved = await api.putName(trimmed);
        if (saved.ok) setEmonName(result.data.signature, trimmed);
      }
      onDone?.();
    } else setError(result.error);
  }

  return { value, name, setName, error, busy, input, submit };
}
