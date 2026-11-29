export const PAGE_SIZE = 25;
export function paging(sp: Record<string, string | undefined>, size = PAGE_SIZE) {
  const page = Math.max(1, Math.min(10000, Number(sp.page) || 1));
  return { page, limit: size, offset: (page - 1) * size };
}
export const likePattern = (q: string) => `%${q.replace(/[%_\\]/g, (c) => "\\" + c).trim()}%`;
export const isUuid = (v?: string | null): v is string => !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
