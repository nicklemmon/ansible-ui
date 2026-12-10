/**
 * Per-test in-memory store backing the MSW handlers.
 *
 * Each test gets a fresh `MockDb`. Handlers read and write collections so that
 * create → list → edit → delete flows behave like a real backend, without
 * reproducing backend business rules (RBAC, cascades, validation). Tests that
 * need a specific server reaction override a handler with `network.use()`.
 */

/** Any record with an id. Typed records (factories, interfaces) need no index signature. */
export interface MockRecord {
  id: number | string;
}

/** Reads any field of a record for filtering and ordering. */
const fieldsOf = (record: MockRecord) => record as unknown as Record<string, unknown>;

export interface PaginatedList<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

/** Query parameters that control pagination and ordering, not filtering. */
const reservedParams = new Set(['page', 'page_size', 'order_by', 'ordering', 'format']);

export class MockDb {
  private readonly collections = new Map<string, MockRecord[]>();
  private nextId = 1000;
  /** Query filters the store could not apply (related-field lookups, unknown fields). */
  readonly ignoredFilters = new Set<string>();

  /** Replaces the contents of a collection. Returns the stored copies. */
  seed<T extends MockRecord>(collection: string, records: T[]): T[] {
    const stored = records.map((record) => structuredClone(record));
    this.collections.set(collection, stored);
    return structuredClone(stored);
  }

  /** A copy of every record in a collection. */
  all<T extends MockRecord = MockRecord>(collection: string): T[] {
    return structuredClone(this.stored<T>(collection));
  }

  /** A copy of one record, or undefined. */
  get<T extends MockRecord = MockRecord>(collection: string, id: number | string): T | undefined {
    const record = this.find<T>(collection, id);
    return record ? structuredClone(record) : undefined;
  }

  /** Reserves an id for a record a handler is about to create, never reusing a seeded id. */
  allocateId(): number {
    const highest = Math.max(
      0,
      ...[...this.collections.values()].flat().map((record) => Number(record.id) || 0)
    );
    this.nextId = Math.max(this.nextId, highest + 1);
    return this.nextId++;
  }

  insert<T extends MockRecord>(collection: string, record: Omit<T, 'id'> & { id?: T['id'] }): T {
    const created = structuredClone({ ...record, id: record.id ?? this.allocateId() }) as T;
    this.collections.set(collection, [...this.stored(collection), created]);
    return structuredClone(created);
  }

  update<T extends MockRecord>(
    collection: string,
    id: number | string,
    changes: Partial<T>
  ): T | undefined {
    const existing = this.find<T>(collection, id);
    if (!existing) return undefined;
    Object.assign(existing, structuredClone(changes), { id: existing.id });
    return structuredClone(existing);
  }

  remove(collection: string, id: number | string): boolean {
    const records = this.stored(collection);
    const remaining = records.filter((record) => String(record.id) !== String(id));
    this.collections.set(collection, remaining);
    return remaining.length !== records.length;
  }

  /**
   * Returns a Django REST Framework style page of a collection, honoring
   * `page`, `page_size`, `order_by`/`ordering`, and field filters (see `filterRecords`).
   */
  list<T extends MockRecord = MockRecord>(collection: string, url: URL): PaginatedList<T> {
    return this.paginate(this.all<T>(collection), url);
  }

  /** Filters, orders, and pages any set of records, e.g. a union of collections. */
  paginate<T extends MockRecord>(source: T[], url: URL): PaginatedList<T> {
    const records = filterRecords(source, url.searchParams, (key) => this.ignoredFilters.add(key));
    const ordered = orderRecords(
      records,
      url.searchParams.get('order_by') ?? url.searchParams.get('ordering')
    );

    const pageSize = Number(url.searchParams.get('page_size') ?? 10) || 10;
    const page = Math.max(1, Number(url.searchParams.get('page') ?? 1) || 1);
    const start = (page - 1) * pageSize;
    const pageLink = (target: number) => {
      const link = new URL(url);
      link.searchParams.set('page', String(target));
      return link.pathname + link.search;
    };

    return {
      count: ordered.length,
      next: start + pageSize < ordered.length ? pageLink(page + 1) : null,
      previous: page > 1 ? pageLink(page - 1) : null,
      results: ordered.slice(start, start + pageSize),
    };
  }

  private stored<T extends MockRecord>(collection: string): T[] {
    return (this.collections.get(collection) ?? []) as T[];
  }

  private find<T extends MockRecord>(collection: string, id: number | string): T | undefined {
    return this.stored<T>(collection).find((record) => String(record.id) === String(id));
  }
}

type Predicate = (record: MockRecord) => boolean;

const lookups = new Set([
  'exact',
  'iexact',
  'contains',
  'icontains',
  'startswith',
  'istartswith',
  'endswith',
  'iendswith',
  'in',
  'isnull',
  'gt',
  'gte',
  'lt',
  'lte',
  'regex',
  'iregex',
]);

/**
 * Applies DRF/AWX style filters: `field`, `field__<lookup>`, `or__` (any of) and
 * `not__` (negation) prefixes, and comma-separated exact values (`type=a,b`).
 * Filters the store cannot apply (related-field lookups such as
 * `organization__name__icontains`, or fields no record has) are ignored and
 * reported through `onIgnored`, so a spec never asserts on a filter the mock
 * silently skipped.
 */
function filterRecords<T extends MockRecord>(
  records: T[],
  params: URLSearchParams,
  onIgnored: (key: string) => void
): T[] {
  const required: Predicate[] = [];
  const anyOf: Predicate[] = [];
  for (const [key, value] of params) {
    if (reservedParams.has(key)) continue;
    const any = key.startsWith('or__');
    const predicate = fieldPredicate(any ? key.slice(4) : key, value, records);
    if (!predicate) {
      onIgnored(key);
      continue;
    }
    (any ? anyOf : required).push(predicate);
  }
  return records.filter(
    (record) =>
      required.every((matches) => matches(record)) &&
      (anyOf.length === 0 || anyOf.some((matches) => matches(record)))
  );
}

function fieldPredicate(key: string, value: string, records: MockRecord[]): Predicate | undefined {
  const negate = key.startsWith('not__');
  const segments = (negate ? key.slice(5) : key).split('__');
  const lookup =
    segments.length > 1 && lookups.has(segments[segments.length - 1]) ? segments.pop()! : 'exact';
  // Related-field lookups such as `credential_type__kind` follow nested objects.
  if (!records.some((record) => hasPath(fieldsOf(record), segments))) return undefined;

  const matches = (record: MockRecord) => {
    const actual = valueAt(fieldsOf(record), segments);
    const text = actual === null || actual === undefined ? '' : String(actual);
    const lower = text.toLowerCase();
    const wanted = value.toLowerCase();
    switch (lookup) {
      case 'iexact':
        return lower === wanted;
      case 'contains':
        return text.includes(value);
      case 'icontains':
        return lower.includes(wanted);
      case 'startswith':
        return text.startsWith(value);
      case 'istartswith':
        return lower.startsWith(wanted);
      case 'endswith':
        return text.endsWith(value);
      case 'iendswith':
        return lower.endsWith(wanted);
      case 'in':
        return value.split(',').includes(text);
      case 'isnull':
        return (actual === null || actual === undefined) === (value === 'true');
      case 'gt':
      case 'gte':
      case 'lt':
      case 'lte':
        return compare(actual, value, lookup);
      case 'regex':
        return new RegExp(value).test(text);
      case 'iregex':
        return new RegExp(value, 'i').test(text);
      default:
        // AWX accepts comma-separated values for exact filters, e.g. `type=a,b`.
        return value.split(',').includes(text);
    }
  };
  return negate ? (record) => !matches(record) : matches;
}

/**
 * A related field stored as its id (`execution_environment: 1`) matches an
 * `<field>__id` lookup on that id, as in Django.
 */
const isStoredId = (current: unknown, segment: string) =>
  segment === 'id' && (typeof current === 'number' || typeof current === 'string');

function hasPath(record: Record<string, unknown>, path: string[]) {
  let current: unknown = record;
  for (const segment of path) {
    if (isStoredId(current, segment)) continue;
    if (!current || typeof current !== 'object' || !(segment in current)) return false;
    current = (current as Record<string, unknown>)[segment];
  }
  return true;
}

function valueAt(record: Record<string, unknown>, path: string[]): unknown {
  let current: unknown = record;
  for (const segment of path) {
    if (isStoredId(current, segment)) continue;
    if (!current || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function compare(actual: unknown, value: string, lookup: 'gt' | 'gte' | 'lt' | 'lte') {
  if (actual === null || actual === undefined) return false;
  const numeric = typeof actual === 'number';
  const left = numeric ? actual : String(actual);
  const right = numeric ? Number(value) : value;
  switch (lookup) {
    case 'gt':
      return left > right;
    case 'gte':
      return left >= right;
    case 'lt':
      return left < right;
    default:
      return left <= right;
  }
}

function orderRecords<T extends MockRecord>(records: T[], orderBy: string | null): T[] {
  if (!orderBy) return records;
  const keys = orderBy.split(',').map((key) => ({
    field: key.replace(/^-/, ''),
    direction: key.startsWith('-') ? -1 : 1,
  }));
  return [...records].sort((a, b) => {
    for (const { field, direction } of keys) {
      const left = fieldsOf(a)[field];
      const right = fieldsOf(b)[field];
      if (left === right) continue;
      if (left === null || left === undefined) return direction;
      if (right === null || right === undefined) return -direction;
      if (typeof left === 'number' && typeof right === 'number') {
        return (left - right) * direction;
      }
      return String(left).localeCompare(String(right), 'en', { sensitivity: 'base' }) * direction;
    }
    return 0;
  });
}
