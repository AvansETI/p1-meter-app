import { useState } from 'react';

/**
 * Text of an input for a setting. A value taken over from another device replaces the text,
 * but not while it is being typed here: the text then still means the same value.
 */
export function useSyncedText<T>(
  value: T,
  parse: (text: string) => T,
  format: (value: T) => string,
) {
  const [text, setText] = useState(() => format(value));
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (parse(text) !== value) setText(format(value));
  }
  return [text, setText] as const;
}
