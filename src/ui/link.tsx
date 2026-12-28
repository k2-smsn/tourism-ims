'use client';

import NextLink from 'next/link';
import { useState, type ComponentProps } from 'react';

// Fetches the next page when somebody points at the link, touches it or moves to it with the keyboard. Fetching every
// link of a page ahead would make one visitor ask for up to 15 pages, and most of them are never opened.
export function Link({ prefetch, onPointerEnter, onFocus, ...rest }: ComponentProps<typeof NextLink>) {
  const [likely, setLikely] = useState(false);
  return (
    <NextLink
      {...rest}
      prefetch={likely && prefetch !== false ? null : false}
      onPointerEnter={(event) => {
        setLikely(true);
        onPointerEnter?.(event);
      }}
      onFocus={(event) => {
        setLikely(true);
        onFocus?.(event);
      }}
    />
  );
}
