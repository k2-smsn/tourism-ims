// Does the same work for many things, one after the other, and adds up the results. One that fails does not hold up the
// others. The failures come together at the end, so whoever asked still hears of them.
export async function oneByOne<Item>(
  items: Iterable<Item>,
  work: (item: Item) => Promise<number>,
  whatFailed: (count: number) => string,
): Promise<number> {
  let sum = 0;
  const failures: unknown[] = [];
  for (const item of items) {
    try {
      sum += await work(item);
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) throw new AggregateError(failures, whatFailed(failures.length));
  return sum;
}
