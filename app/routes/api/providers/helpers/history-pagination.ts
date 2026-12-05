export const historyPageSize = 25;

export function historyPage(url: URL) {
  const page = Number(url.searchParams.get('page'));
  return Number.isSafeInteger(page) && page > 0 && page <= 100000 ? page : 1;
}
