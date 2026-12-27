import { notFound } from 'next/navigation';
import { connection } from 'next/server';

// Answers every address that does not exist. It runs for each request, because a page that is built once cannot carry
// the one-time script code.
export default async function MissingPage() {
  await connection();
  notFound();
}
