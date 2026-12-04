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

  /** Replaces the contents of a collection. */
  seed<T extends MockRecord>(collection: string, records: T[]): T[] {
    this.collections.set(
      collection,
      records.map((record) => structuredClone(record))
    );
    return records;
  }

  all<T extends MockRecord = MockRecord>(collection: string): T[] {
    return (this.collections.get(collection) ?? []) as T[];
  }

  get<T extends MockRecord = MockRecord>(collection: string, id: number | string): T | undefined {
    return this.all<T>(collection).find((record) => String(record.id) === String(id));
  }

  /** Reserves an id for a record a handler is about to create. */
  allocateId(): number {
    return this.nextId++;
  }

  insert<T extends MockRecord>(collection: string, record: Omit<T, 'id'> & { id?: T['id'] }): T {
    const created = { ...record, id: record.id ?? this.nextId++ } as T;
    this.collections.set(collection, [...this.all(collection), created]);
    return created;
  }

  update<T extends MockRecord>(
    collection: string,
    id: number | string,
    changes: Partial<T>
  ): T | undefined {
    const existing = this.get<T>(collection, id);
    if (!existing) return undefined;
    Object.assign(existing, changes, { id: existing.id });
    return existing;
  }

  remove(collection: string, id: number | string): boolean {
    const records = this.all(collection);
    const remaining = records.filter((record) => String(record.id) !== String(id));
    this.collections.set(collection, remaining);
    return remaining.length !== records.length;
  }

  /**
   * Returns a Django REST Framework style page of a collection, honoring
   * `page`, `page_size`, `order_by`/`ordering`, and simple field filters
   * (`name`, `name__icontains`, `name__exact`, `or__name__icontains`, `id__in`).
   */
  list<T extends MockRecord = MockRecord>(collection: string, url: URL): PaginatedList<T> {
    return this.paginate(this.all<T>(collection), url);
  }

  /** Filters, orders, and pages any set of records, e.g. a union of collections. */
  paginate<T extends MockRecord>(source: T[], url: URL): PaginatedList<T> {
    const records = filterRecords(source, url.searchParams);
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
}

type Predicate = (record: MockRecord) => boolean;

function filterRecords<T extends MockRecord>(records: T[], params: URLSearchParams): T[] {
  const required: Predicate[] = [];
  const anyOf: Predicate[] = [];
  for (const [key, value] of params) {
    if (reservedParams.has(key)) continue;
    if (key.startsWith('or__')) anyOf.push(fieldPredicate(key.slice(4), value));
    else required.push(fieldPredicate(key, value));
  }
  return records.filter(
    (record) =>
      required.every((matches) => matches(record)) &&
      (anyOf.length === 0 || anyOf.some((matches) => matches(record)))
  );
}

function fieldPredicate(key: string, value: string): Predicate {
  const [field, lookup = 'exact'] = key.split('__');
  return (record) => {
    // Unknown fields (e.g. server-side-only filters) do not exclude records.
    const fields = fieldsOf(record);
    if (!(field in fields)) return true;
    const actual = fields[field];
    const text = actual === null || actual === undefined ? '' : String(actual);
    switch (lookup) {
      case 'icontains':
        return text.toLowerCase().includes(value.toLowerCase());
      case 'startswith':
        return text.startsWith(value);
      case 'iexact':
        return text.toLowerCase() === value.toLowerCase();
      case 'in':
        return value.split(',').includes(text);
      case 'isnull':
        return (actual === null || actual === undefined) === (value === 'true');
      default:
        // AWX accepts comma-separated values for exact filters, e.g. `type=a,b`.
        return value.split(',').includes(text);
    }
  };
}

function orderRecords<T extends MockRecord>(records: T[], orderBy: string | null): T[] {
  if (!orderBy) return records;
  const keys = orderBy.split(',').map((key) => ({
    field: key.replace(/^-/, ''),
    direction: key.startsWith('-') ? -1 : 1,
  }));
  return [...records].sort((a, b) => {
    for (const { field, direction } of keys) {
      const left = fieldsOf(a)[field] as string | number | null | undefined;
      const right = fieldsOf(b)[field] as string | number | null | undefined;
      if (left === right) continue;
      if (left === null || left === undefined) return direction;
      if (right === null || right === undefined) return -direction;
      return (left < right ? -1 : 1) * direction;
    }
    return 0;
  });
}
