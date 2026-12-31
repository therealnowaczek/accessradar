export function resolveIcon<T>(icon: T): T {
  const candidate = icon as unknown;
  if (typeof candidate === 'function') return icon;
  if (
    candidate &&
    typeof candidate === 'object' &&
    typeof (candidate as { default?: unknown }).default === 'function'
  ) {
    return (candidate as { default: T }).default;
  }
  return icon;
}
