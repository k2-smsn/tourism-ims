import { Search } from 'lucide-react';
import { Link } from '@/ui/link';
import { Button } from '@/ui/button';
import { classes } from '@/ui/classes';
import type { Option } from '@/ui/field';
import { valueOf, withQuery, type Query } from '../_lib/query';

interface Menu {
  name: string;
  label: string;
  options: Option[];
}

export function SearchBox({ path, query, label, keep = [], menus = [] }: { path: string; query: Query; label: string; keep?: string[]; menus?: Menu[] }) {
  return (
    <form action={path} role="search" className="flex flex-wrap gap-2">
      {keep.map((name) => valueOf(query, name) && <input key={name} type="hidden" name={name} value={valueOf(query, name)} />)}
      <div className="relative min-w-48 flex-1">
        <Search aria-hidden size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-soft" />
        <input
          type="search"
          name="search"
          aria-label={label}
          placeholder={label}
          defaultValue={valueOf(query, 'search')}
          maxLength={150}
          className="min-h-11 w-full rounded-full border border-line bg-surface pl-11 pr-4"
        />
      </div>
      {menus.map(({ name, label: text, options }) => (
        <select
          key={name}
          name={name}
          aria-label={text}
          defaultValue={valueOf(query, name)}
          className="min-h-11 rounded-full border border-line bg-surface px-4 text-[0.9375rem] font-semibold"
        >
          {options.map(({ value, label: option }) => (
            <option key={value} value={value}>
              {option}
            </option>
          ))}
        </select>
      ))}
      <Button type="submit" look="quiet" size="small" className="min-h-11">
        Search
      </Button>
    </form>
  );
}

// A row of choices where one is always active.
export function Choices({ path, query, name, label, options }: { path: string; query: Query; name: string; label: string; options: Option[] }) {
  const current = valueOf(query, name);
  return (
    <nav aria-label={label} className="-mx-1 flex gap-1 overflow-x-auto px-1 py-1">
      {options.map(({ value, label: text }) => (
        <Link
          key={value}
          href={withQuery(path, query, { [name]: value, page: '', id: '' })}
          aria-current={current === value ? 'true' : undefined}
          className={classes('whitespace-nowrap rounded-full px-3.5 py-1.5 text-[0.9375rem] font-semibold transition-colors', current === value ? 'bg-ink text-page' : 'text-soft hover:bg-sunken hover:text-ink')}
        >
          {text}
        </Link>
      ))}
    </nav>
  );
}

export function Pages({ path, query, page, pages }: { path: string; query: Query; page: number; pages: number }) {
  if (pages < 2) return null;
  const look = 'rounded-full px-4 py-2 font-semibold hover:bg-sunken';
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3 py-2">
      {page > 1 ? <Link className={look} href={withQuery(path, query, { page: String(page - 1), id: '' })}>Previous</Link> : <span />}
      <span className="text-soft">
        Page {page} of {pages}
      </span>
      {page < pages ? <Link className={look} href={withQuery(path, query, { page: String(page + 1), id: '' })}>Next</Link> : <span />}
    </nav>
  );
}
