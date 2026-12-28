// Values the server reads once and keeps: the dataset is read-only, so a value read stays true.

/** What `load` reads, read on the first call and kept. A read that fails, or a value `keep` turns down, is read again on the next call. */
export function memo<T>(load: () => Promise<T>, keep?: (value: T) => boolean): () => Promise<T> {
  const one = memoBy<undefined, T>(load, keep ? { keep } : {});
  return () => one(undefined);
}

/**
 * As `memo`, one value per key, compared by `===`. With `max`, only the `max` keys most recently asked are kept. With
 * `weigh` too, `max` is what the kept values may weigh together, the one asked last kept whatever it weighs.
 */
export function memoBy<K, T>(load: (key: K) => Promise<T>, options: { max?: number; keep?: (value: T) => boolean; weigh?: (value: T) => number } = {}): (key: K) => Promise<T> {
  const kept = new Map<K, Promise<T>>();
  // What each value read weighs: one still being read weighs nothing yet.
  const weights = new Map<K, number>();
  let weight = 0;
  const drop = (key: K) => {
    weight -= weights.get(key) ?? 0;
    weights.delete(key);
    kept.delete(key);
  };
  const full = () => options.max !== undefined && (options.weigh ? weight : kept.size) > options.max;
  // The most recently asked is last, so the oldest goes first.
  const trim = () => {
    while (kept.size > 1 && full()) drop(kept.keys().next().value!);
  };
  return (key) => {
    let value = kept.get(key);
    if (value) kept.delete(key);
    else {
      const loaded = load(key);
      loaded.then(
        (v) => {
          if (kept.get(key) !== loaded) return;
          if (options.keep && !options.keep(v)) return drop(key);
          if (!options.weigh) return;
          weights.set(key, options.weigh(v));
          weight += weights.get(key)!;
          trim();
        },
        () => kept.get(key) === loaded && drop(key),
      );
      value = loaded;
    }
    kept.set(key, value);
    trim();
    return value;
  };
}

/** Keep each memoized query's results with the reader that owns the dataset. */
export function readerMemo<Reader extends object, Args extends unknown[], Result>(
  create: (reader: Reader) => (...args: Args) => Result,
): (reader: Reader, ...args: Args) => Result {
  const byReader = new WeakMap<Reader, (...args: Args) => Result>();
  return (reader, ...args) => {
    let query = byReader.get(reader);
    if (!query) {
      query = create(reader);
      byReader.set(reader, query);
    }
    return query(...args);
  };
}
