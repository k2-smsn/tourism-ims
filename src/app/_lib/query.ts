export type Query = Record<string, string | string[] | undefined>;

// One value of the address. A value that is there twice counts as missing.
export function valueOf(query: Query, name: string): string {
  const value = query[name];
  return typeof value === 'string' ? value : '';
}

// The same address with some values changed. An empty value is left out.
export function withQuery(path: string, query: Query, changes: Record<string, string>): string {
  const next = new URLSearchParams();
  for (const [name, value] of Object.entries({ ...query, ...changes })) {
    if (typeof value === 'string' && value !== '') next.set(name, value);
  }
  const text = next.toString();
  return text ? `${path}?${text}` : path;
}
