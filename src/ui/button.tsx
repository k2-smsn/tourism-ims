import { Link } from './link';
import type { ComponentProps } from 'react';
import { classes } from './classes';

// A screen has one main button. Everything beside it is quiet, and danger is only for a step that takes something away.
type Look = 'main' | 'quiet' | 'danger';
type Size = 'normal' | 'small';

const looks: Record<Look, string> = {
  main: 'bg-accent text-on-accent hover:bg-accent-strong',
  quiet: 'bg-sunken text-ink hover:bg-line',
  danger: 'bg-bad-soft text-bad hover:brightness-95',
};
const sizes: Record<Size, string> = { normal: 'min-h-12 px-6', small: 'min-h-10 px-4 text-[0.9375rem]' };

const shape = (look: Look, size: Size, extra?: string) =>
  classes(
    'inline-flex items-center justify-center gap-2 rounded-full font-semibold transition active:scale-[0.98] disabled:opacity-55',
    looks[look],
    sizes[size],
    extra,
  );

export function Button({ look = 'main', size = 'normal', className, ...rest }: ComponentProps<'button'> & { look?: Look; size?: Size }) {
  return <button type="button" {...rest} className={shape(look, size, className)} />;
}

export function ButtonLink({ look = 'main', size = 'normal', className, ...rest }: ComponentProps<typeof Link> & { look?: Look; size?: Size }) {
  return <Link {...rest} className={shape(look, size, className)} />;
}
