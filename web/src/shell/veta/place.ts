/** True for a path inside VetaOS. The browser's own parser decides, so "//host" and "/\host" do not pass. */
export function isPlace(path: string): boolean {
  if (!path.startsWith('/')) return false;
  try {
    return new URL(path, window.location.origin).origin === window.location.origin;
  } catch {
    return false;
  }
}
