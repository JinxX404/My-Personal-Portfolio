import { useLayoutEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { decodeHashId } from "../lib/safeStorage.mjs";

// Runs before the browser paints the new page, so it never shows for a frame
// at the old scroll position and then jumps. `instant` overrides the site-wide
// `scroll-behavior: smooth`, which otherwise animated every page change from
// the old position (and could be cut short, leaving the new page mid-way).
// When the URL carries a #hash (for example `/#work`), scroll to that section
// once it exists in the DOM (including after lazy-loaded routes mount).
const ScrollToTop = () => {
  const { pathname, hash, key } = useLocation();
  const previousPathRef = useRef(pathname);

  useLayoutEffect(() => {
    const previousPath = previousPathRef.current;
    previousPathRef.current = pathname;
    const isProject = (path) => /^\/(ar\/)?projects\/[^/]+\/?$/.test(path);
    // Prev/next project from the page foot: a leftover TOC hash
    // (#gallery) must not land the new project mid-page.
    if (!hash || (isProject(previousPath) && isProject(pathname) && previousPath !== pathname)) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      return undefined;
    }

    // Malformed percent-encoding must not throw into the error screen (#130).
    const id = decodeHashId(hash);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const scrollToTarget = () => {
      const target = id ? document.getElementById(id) : null;
      if (!target) return false;
      target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      return true;
    };

    if (scrollToTarget()) return undefined;

    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const root = document.getElementById('main-content') || document.body;
    const observer = new MutationObserver(() => {
      if (scrollToTarget()) observer.disconnect();
    });
    observer.observe(root, { childList: true, subtree: true });
    const timeout = window.setTimeout(() => observer.disconnect(), 4000);

    return () => {
      observer.disconnect();
      window.clearTimeout(timeout);
    };
  }, [pathname, hash, key]);

  return null;
};

export default ScrollToTop;
