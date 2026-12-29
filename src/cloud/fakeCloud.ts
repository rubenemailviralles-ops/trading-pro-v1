import type { Change, CloudApi, PulledRow } from './api';

/** The online storage as tests see it: the same rules as supabase/migrations, in memory. */
export const fakeCloud = () => {
  const rows = new Map<string, PulledRow & { deleted: boolean }>();
  let head = 0;
  const api: CloudApi = {
    pull: async after => [...rows.values()].filter(r => r.rev > after).sort((a, b) => a.rev - b.rev).slice(0, 50)
      .map(({ deleted, ...row }) => ({ ...row, data: deleted ? null : row.data })),
    push: async (changes: Change[]) => changes.map(({ kind, id, data, rev }) => {
      const now = rows.get(`${kind}/${id}`);
      if ((now?.rev ?? 0) !== rev) return { kind, id, rev: null };
      rows.set(`${kind}/${id}`, { kind, id, data: data ?? now?.data ?? null, deleted: data === null, rev: ++head });
      return { kind, id, rev: head };
    }),
    pictures: async names => names.flatMap(id => { const row = rows.get(`picture/${id}`); return row?.data ? [{ id, data: row.data }] : []; }),
  };
  return { api, rows, head: () => head };
};
