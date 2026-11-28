import { describe, expect, it } from 'vitest';
import { openSectionsFrom } from './accordion';

describe('openSectionsFrom', () => {
  const group = new EventTarget();
  const segment = new EventTarget();

  it('ignores a change that bubbles up from a control inside a section', () => {
    expect(
      openSectionsFrom({ target: segment, currentTarget: group, detail: { value: 'double' } }),
    ).toBeUndefined();
  });

  it('follows the group itself', () => {
    expect(
      openSectionsFrom({ target: group, currentTarget: group, detail: { value: ['grid', 'gas'] } }),
    ).toEqual(['grid', 'gas']);
    expect(
      openSectionsFrom({ target: group, currentTarget: group, detail: { value: undefined } }),
    ).toEqual([]);
    expect(
      openSectionsFrom({ target: group, currentTarget: group, detail: { value: 'grid' } }),
    ).toEqual(['grid']);
  });
});
