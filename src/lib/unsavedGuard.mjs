// In-app unsaved-changes guard decisions (#140). The project editor is
// on BrowserRouter (no data-router useBlocker), so navigation away is
// intercepted at click time; this pure helper decides whether a click
// actually leaves the editor and therefore needs a confirm.

/**
 * True when activating `href` would navigate away from `currentUrl` in
 * the same tab. New-tab clicks (target=_blank, ctrl/cmd/middle click),
 * same-page links, hash-only links and non-http schemes never guard.
 */
export function shouldGuardNavigation({
  href,
  currentUrl,
  target = '',
  button = 0,
  modifierKey = false,
} = {}) {
  if (!href || !currentUrl) return false;
  if (target && target !== '_self') return false;
  if (button !== 0 || modifierKey) return false;
  let next;
  let current;
  try {
    next = new URL(href, currentUrl);
    current = new URL(currentUrl);
  } catch {
    return false;
  }
  if (next.protocol !== 'http:' && next.protocol !== 'https:') return false;
  if (next.origin !== current.origin) return true;
  return next.pathname !== current.pathname || next.search !== current.search;
}

export const UNSAVED_LEAVE_MESSAGE =
  'You have unsaved changes in this project. Leave without saving?';
