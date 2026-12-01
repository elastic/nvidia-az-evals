export function siteRoot() {
  const path = window.location.pathname;
  return path.includes('/models/') || path.includes('/nvidia/') ? '../' : '';
}

export function sitePath(path) {
  return `${siteRoot()}${path}`;
}
