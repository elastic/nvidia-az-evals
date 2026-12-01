export function siteRoot() {
  // Entry points declare their depth; a customer's parent folder may itself be
  // named "nvidia" when the offline archive is extracted.
  return document.querySelector('meta[name="site-root"]')?.content || '';
}

export function sitePath(path) {
  return `${siteRoot()}${path}`;
}
