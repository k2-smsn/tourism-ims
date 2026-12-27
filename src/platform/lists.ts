export const PAGE_SIZE = 25;

export interface Pages {
  total: number;
  page: number;
  pages: number;
}

// The place of a page in a list. A page outside the list becomes the nearest one.
export function pageOf(total: number, wanted: number | undefined): Pages & { limit: number; offset: number } {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.trunc(wanted || 1)), pages);
  return { total, page, pages, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE };
}

// A pattern for `ILIKE` that finds the text anywhere. Signs with a special meaning are searched as they are.
export function containing(search: string): string {
  return `%${search.slice(0, 150).toWellFormed().replaceAll('\u0000', '').replace(/[\\%_]/g, '\\$&')}%`;
}
