import type { HTMLAttributes } from 'react';

/** MNEXT logo; the white version is swapped in by CSS when the dark theme is active. */
export default function BrandLogo({
  className,
  ...handlers
}: { className?: string } & Pick<HTMLAttributes<HTMLSpanElement>, 'onDoubleClick' | 'onTouchEnd'>) {
  return (
    <span className={`brand-logo ${className ?? ''}`} {...handlers}>
      <img className="brand-logo__light" src="/brand/mnext-logo.svg" alt="MNEXT" />
      <img className="brand-logo__dark" src="/brand/mnext-logo-white.svg" alt="MNEXT" />
    </span>
  );
}
