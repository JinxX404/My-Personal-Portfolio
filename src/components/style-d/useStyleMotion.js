import { useEffect, useRef } from 'react';
import { intersectsViewport } from 'lib/styleD.mjs';

/**
 * Motion from the style D mockup: progress, cursor, magnetic links, the
 * screenshot that follows the pointer, filmstrip drag, and scroll reveals.
 * Touch and prefers-reduced-motion get none of the pointer effects.
 */
export function useStyleMotion(pathname) {
  const pointerRef = useRef(null);

  useEffect(() => {
    const root = document.documentElement;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const desktop = window.matchMedia('(min-width: 901px)').matches;
    const rtl = document.dir === 'rtl';

    if (!reduce) root.classList.add('anim');

    const seen = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('in');
        seen.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.01 });
    const watched = new WeakSet();
    const watch = (el) => {
      if (!el || watched.has(el)) return;
      watched.add(el);
      if (reduce || typeof IntersectionObserver !== 'function') {
        el.classList.add('in');
        return;
      }
      seen.observe(el);
    };

    const revealTargets = () => {
      let count = 0;
      let parent = null;
      document.querySelectorAll('.d-site .d-side > *, .d-pl a, .d-srv > div, .d-erow, .d-skl > div, .d-strip a, .d-ct .lead, .d-ct .d-clinks, .d-cap, .d-chapter, .d-summary').forEach((el) => {
        if (el.parentNode !== parent) {
          count = 0;
          parent = el.parentNode;
        }
        el.classList.add('d-rv');
        el.style.setProperty('--d', String(Math.min(count, 6)));
        count += 1;
      });
      document.querySelectorAll('.d-site .d-map').forEach((el) => el.classList.add('d-rv'));
    };

    // Anything already on screen must not stay at opacity 0 if the observer
    // missed the mount (the page is lazy and arrives after this effect).
    const revealStuck = () => {
      const height = window.innerHeight;
      document.querySelectorAll('.d-hero.hero-11 .tl, .d-hero.hero-11 .tl li, .d-hero.hero-11 .bio, .d-hero.hero-11 .d-read, .d-site .d-sh, .d-site .d-rv').forEach((el) => {
        if (el.classList.contains('in')) return;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;
        if (intersectsViewport(rect, height)) el.classList.add('in');
      });
    };

    const cleanups = [];
    const boundMagnets = new WeakSet();
    const moveMagnet = (event) => {
      const el = event.currentTarget;
      const rect = el.getBoundingClientRect();
      const x = (event.clientX - rect.left - rect.width / 2) * 0.28;
      const y = (event.clientY - rect.top - rect.height / 2) * 0.4;
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    };
    const leaveMagnet = (event) => {
      event.currentTarget.style.transform = '';
    };
    const bindMagnet = (el) => {
      if (!fine || reduce || !el || boundMagnets.has(el)) return;
      boundMagnets.add(el);
      el.addEventListener('pointermove', moveMagnet);
      el.addEventListener('pointerleave', leaveMagnet);
      cleanups.push(() => {
        el.removeEventListener('pointermove', moveMagnet);
        el.removeEventListener('pointerleave', leaveMagnet);
        el.style.transform = '';
      });
    };

    const boundStrips = new WeakSet();
    const bindStrip = (strip) => {
      if (!strip || boundStrips.has(strip)) return;
      boundStrips.add(strip);
      let down = false;
      let lastX = 0;
      let velocity = 0;
      let moved = 0;
      let inertia = 0;
      const downHandler = (event) => {
        if (event.pointerType !== 'mouse' || event.button !== 0) return;
        down = true;
        moved = 0;
        lastX = event.clientX;
        velocity = 0;
        cancelAnimationFrame(inertia);
      };
      const moveHandler = (event) => {
        if (!down) return;
        const dx = event.clientX - lastX;
        lastX = event.clientX;
        moved += Math.abs(dx);
        if (moved <= 4) return;
        strip.classList.add('drag');
        if (!strip.hasPointerCapture?.(event.pointerId)) {
          try {
            strip.setPointerCapture?.(event.pointerId);
          } catch {}
        }
        strip.scrollLeft -= dx;
        velocity = dx;
      };
      const end = (event) => {
        if (!down) return;
        down = false;
        try {
          if (strip.hasPointerCapture?.(event.pointerId)) {
            strip.releasePointerCapture?.(event.pointerId);
          }
        } catch {}
        if (reduce) {
          strip.classList.remove('drag');
          return;
        }
        const glide = () => {
          if (Math.abs(velocity) < 0.4) {
            strip.classList.remove('drag');
            return;
          }
          strip.scrollLeft -= velocity;
          velocity *= 0.94;
          inertia = requestAnimationFrame(glide);
        };
        glide();
      };
      const click = (event) => {
        if (moved > 4) {
          event.preventDefault();
          event.stopPropagation();
          moved = 0;
        }
      };
      const preventDrag = (event) => event.preventDefault();
      strip.addEventListener('pointerdown', downHandler);
      strip.addEventListener('pointermove', moveHandler);
      strip.addEventListener('pointerup', end);
      strip.addEventListener('pointercancel', end);
      strip.addEventListener('click', click, true);
      strip.addEventListener('dragstart', preventDrag);
      cleanups.push(() => {
        strip.removeEventListener('pointerdown', downHandler);
        strip.removeEventListener('pointermove', moveHandler);
        strip.removeEventListener('pointerup', end);
        strip.removeEventListener('pointercancel', end);
        strip.removeEventListener('click', click, true);
        strip.removeEventListener('dragstart', preventDrag);
        cancelAnimationFrame(inertia);
        strip.classList.remove('drag');
      });
    };

    const scan = () => {
      revealTargets();
      document.querySelectorAll('.d-site .d-rv, .d-site .d-sh').forEach(watch);
      const heroFacts = document.querySelector('.d-hero.hero-11');
      if (heroFacts) {
        heroFacts.querySelectorAll('.tl, .tl li, .bio, .d-read').forEach((el) => {
          if (!desktop || reduce) el.classList.add('in');
          else watch(el);
        });
      }
      document.querySelectorAll('.d-site .d-sec').forEach((section) => {
        if (watched.has(section)) return;
        watched.add(section);
        sections.observe(section);
      });
      if (fine && !reduce) document.querySelectorAll('.d-site [data-mag]').forEach(bindMagnet);
      document.querySelectorAll('.d-strip').forEach(bindStrip);
      revealStuck();
    };

    const sections = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) setActive(entry.target.id);
      });
    }, { rootMargin: '-40% 0px -55% 0px' });

    const setActive = (id) => {
      document.querySelectorAll('.d-toc a, .d-mbar a').forEach((link) => {
        const on = link.getAttribute('href')?.endsWith(`#${id}`);
        link.classList.toggle('on', on);
        const toc = link.parentNode?.classList?.contains('d-toc') ? link.parentNode : null;
        const indicator = toc?.querySelector('.ind');
        if (on && indicator) {
          indicator.style.height = `${link.offsetHeight}px`;
          indicator.style.transform = `translateY(${link.offsetTop}px)`;
        }
        if (on && link.parentNode?.classList.contains('d-mbar')) {
          link.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
        }
      });
    };

    const main = document.getElementById('main-content') || document.querySelector('.d-site');
    let scheduled = 0;
    const scheduleScan = () => {
      if (scheduled) return;
      scheduled = requestAnimationFrame(() => {
        scheduled = 0;
        scan();
      });
    };
    const mutations = new MutationObserver(scheduleScan);
    if (main) mutations.observe(main, { childList: true, subtree: true });
    scan();
    const revealTimers = [400, 1200].map((ms) => window.setTimeout(revealStuck, ms));
    // Last resort: nothing that motion hid is allowed to stay invisible.
    const hardReveal = window.setTimeout(() => {
      document.querySelectorAll('.d-hero.hero-11 .tl, .d-hero.hero-11 .tl li, .d-hero.hero-11 .bio, .d-hero.hero-11 .d-read, .d-site .d-sh, .d-site .d-rv').forEach((el) => {
        el.classList.add('in');
      });
    }, 4000);

    const progress = document.querySelector('.d-prog');
    const big = document.querySelector('.d-hero.hero-11') ? null : document.querySelector('.d-bigwrap');
    const hero = document.querySelector('.d-hero');
    const follow = document.querySelector('.d-follow');
    const cursor = document.querySelector('.d-cur');
    const savedPointer = pointerRef.current;
    let mx = savedPointer ? savedPointer.x : window.innerWidth / 2;
    let my = savedPointer ? savedPointer.y : window.innerHeight / 2;
    let fx = mx;
    let fy = my;
    let cx = mx;
    let cy = my;
    let rot = 0;
    let scale = 0.86;
    let following = false;
    let prevX = mx;
    let frame = 0;

    // Delegation: the project rows are inside the lazy page and do not exist
    // when this effect first runs.
    const projectRow = (target) => target?.closest?.('.d-pl a[data-img]');
    const hideFollow = () => {
      following = false;
      follow?.classList.remove('on');
    };
    const showFollow = (row) => {
      if (!desktop || !fine || reduce || !follow || !row) return;
      const img = row.dataset.img || '';
      if (follow.getAttribute('src') !== img) follow.src = img;
      following = true;
      follow.classList.add('on');
    };

    // PublicChrome stays mounted across routes, so reset any stale hover state
    // left on .d-follow or .d-cur from the previous page.
    hideFollow();
    cursor?.classList.remove('big');

    const onPointer = (event) => {
      if (event.pointerType !== 'mouse') return;
      mx = event.clientX;
      my = event.clientY;
      pointerRef.current = { x: mx, y: my };
      if (!desktop || !fine || reduce || !follow) return;
      const row = projectRow(event.target);
      if (row) {
        if (!following || follow.getAttribute('src') !== (row.dataset.img || '')) {
          showFollow(row);
        }
      } else if (following) {
        hideFollow();
      }
    };
    window.addEventListener('pointermove', onPointer, { passive: true });

    const onOver = (event) => {
      const hot = event.target?.closest?.('a, button, canvas, .d-strip');
      cursor?.classList.toggle('big', Boolean(hot));
    };
    if (fine && !reduce && cursor) {
      root.classList.add('has-cur');
      document.addEventListener('pointerover', onOver);
    }

    const onRowOver = (event) => {
      const row = projectRow(event.target);
      if (!row || row.contains(event.relatedTarget)) return;
      showFollow(row);
    };
    const onRowOut = (event) => {
      const row = projectRow(event.target);
      if (!row || row.contains(event.relatedTarget)) return;
      hideFollow();
    };
    const onDocClick = (event) => {
      if (projectRow(event.target)) hideFollow();
    };
    const onLeaveWindow = () => {
      hideFollow();
      cursor?.classList.remove('big');
    };
    let scrollFrame = 0;
    const onScroll = () => {
      if (following || follow?.classList.contains('on')) hideFollow();
      if (scrollFrame) return;
      scrollFrame = requestAnimationFrame(() => { // throttle to one frame (#148)
        scrollFrame = 0;
        revealStuck();
        updateProgress();
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('blur', onLeaveWindow);
    document.addEventListener('mouseleave', onLeaveWindow);
    document.addEventListener('mouseover', onRowOver);
    document.addEventListener('mouseout', onRowOut);
    document.addEventListener('click', onDocClick);

    const updateProgress = () => {
      const max = root.scrollHeight - window.innerHeight;
      if (progress) progress.style.transform = `scaleX(${max > 0 ? Math.min(window.scrollY / max, 1) : 0})`;
    };
    updateProgress();
    // Perpetual rAF only when something actually animates per frame
    // (fine-pointer cursor/follow or hero parallax); otherwise progress
    // is scroll-driven above and the page can go idle (#148).
    const needsLoop = !reduce && (fine || big);
    const loop = () => {
      frame = 0;
      const y = window.scrollY;
      updateProgress();
      if (!reduce && big && hero) {
        const height = hero.offsetHeight || 1;
        const p = Math.min(Math.max(y / height, 0), 1);
        if (p < 1) {
          const px = fine ? (mx / window.innerWidth - 0.5) * -18 : 0;
          big.style.transform = `translate3d(${px.toFixed(2)}px, ${(-p * 60).toFixed(1)}px, 0) scale(${(1 - p * 0.08).toFixed(4)}, ${(1 - p * 0.32).toFixed(4)})`;
          big.style.opacity = (1 - p * 0.6).toFixed(3);
        }
      }
      if (!reduce && fine && cursor) {
        const offsetX = rtl ? mx - 398 : mx + 28;
        let ox = offsetX;
        const oy = my - 120;
        if (ox + 370 > window.innerWidth) ox = mx - 398;
        if (ox < 10) ox = mx + 28;
        fx += (ox - fx) * 0.14;
        fy += (oy - fy) * 0.14;
        const velocity = mx - prevX;
        prevX = mx;
        rot += (Math.max(-10, Math.min(10, velocity * 0.5)) - rot) * 0.12;
        scale += ((following ? 1 : 0.86) - scale) * 0.15;
        if (follow) {
          follow.style.transform = `translate3d(${fx.toFixed(1)}px, ${fy.toFixed(1)}px, 0) rotate(${rot.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
        }
        cx += (mx - cx) * 0.28;
        cy += (my - cy) * 0.28;
        cursor.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0)`;
      }
      if (needsLoop && !document.hidden) frame = requestAnimationFrame(loop);
    };
    if (needsLoop) frame = requestAnimationFrame(loop);
    const onVisibility = () => {
      if (!document.hidden && needsLoop && !frame) frame = requestAnimationFrame(loop);
    };
    document.addEventListener('visibilitychange', onVisibility);

    // Delegation: filmstrip buttons mount lazily inside Homepage after this effect runs.
    const onStripStep = (event) => {
      const button = event.target?.closest?.('.d-site [data-s]');
      if (!button) return;
      const strip = button.closest('.d-more')?.querySelector('.d-strip') || document.querySelector('.d-strip');
      if (!strip) return;
      const step = Number(button.dataset.s);
      if (!Number.isFinite(step) || step === 0) return;
      const stepDir = document.documentElement.dir === 'rtl' ? -1 : 1;
      strip.scrollBy({ left: stepDir * step * 340, behavior: reduce ? 'auto' : 'smooth' });
    };
    document.addEventListener('click', onStripStep);

    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(scrollFrame);
      document.removeEventListener('visibilitychange', onVisibility);
      cancelAnimationFrame(scheduled);
      mutations.disconnect();
      window.removeEventListener('scroll', onScroll);
      revealTimers.forEach((id) => window.clearTimeout(id));
      window.clearTimeout(hardReveal);
      seen.disconnect();
      sections.disconnect();
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('blur', onLeaveWindow);
      document.removeEventListener('mouseleave', onLeaveWindow);
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('mouseover', onRowOver);
      document.removeEventListener('mouseout', onRowOut);
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('click', onStripStep);
      cleanups.forEach((fn) => fn());
      hideFollow();
      cursor?.classList.remove('big');
      root.classList.remove('has-cur');
    };
  }, [pathname]);
}
