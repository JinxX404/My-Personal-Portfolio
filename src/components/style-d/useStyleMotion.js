import { useEffect } from 'react';

/**
 * Motion from the style D mockup: progress, cursor, magnetic links, the
 * screenshot that follows the pointer, filmstrip drag, and scroll reveals.
 * Touch and prefers-reduced-motion get none of the pointer effects.
 */
export function useStyleMotion(pathname) {
  useEffect(() => {
    const root = document.documentElement;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const desktop = window.matchMedia('(min-width: 901px)').matches;
    const rtl = document.dir === 'rtl';

    if (!reduce) root.classList.add('anim');

    const revealTargets = () => {
      let count = 0;
      let parent = null;
      document.querySelectorAll('.d-site .d-side > *, .d-pl a, .d-srv > div, .d-erow, .d-skl > div, .d-strip a, .d-ct .lead, .d-ct .d-clinks, .d-cap, .d-chapter, .d-summary, .d-feat > div').forEach((el) => {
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
    revealTargets();

    const seen = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('in');
        seen.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.01 });
    document.querySelectorAll('.d-site .d-rv, .d-site .d-sh').forEach((el) => seen.observe(el));

    const heroFacts = document.querySelector('.d-hero.hero-11');
    if (heroFacts) {
      const facts = heroFacts.querySelectorAll('.tl, .tl li, .bio');
      if (!desktop || reduce) {
        facts.forEach((el) => el.classList.add('in'));
      } else {
        facts.forEach((el) => seen.observe(el));
      }
    }

    const toc = document.querySelector('.d-toc');
    const indicator = toc?.querySelector('.ind');
    const links = [...document.querySelectorAll('.d-toc a, .d-mbar a')];
    const setActive = (id) => {
      links.forEach((link) => {
        const on = link.getAttribute('href')?.endsWith(`#${id}`);
        link.classList.toggle('on', on);
        if (on && indicator && link.parentNode === toc) {
          indicator.style.height = `${link.offsetHeight}px`;
          indicator.style.transform = `translateY(${link.offsetTop}px)`;
        }
        if (on && link.parentNode?.classList.contains('d-mbar')) {
          const bar = link.parentNode;
          if (bar.scrollWidth > bar.clientWidth) {
            const left = link.offsetLeft - bar.clientWidth / 2 + link.offsetWidth / 2;
            bar.scrollTo({ left, behavior: reduce ? 'auto' : 'smooth' });
          }
        }
      });
    };
    const sections = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) setActive(entry.target.id);
      });
    }, { rootMargin: '-40% 0px -55% 0px' });
    document.querySelectorAll('.d-site .d-sec').forEach((section) => sections.observe(section));

    const progress = document.querySelector('.d-prog');
    const big = document.querySelector('.d-hero.hero-11') ? null : document.querySelector('.d-bigwrap');
    const hero = document.querySelector('.d-hero');
    const follow = document.querySelector('.d-follow');
    const cursor = document.querySelector('.d-cur');
    let mx = window.innerWidth / 2;
    let my = window.innerHeight / 2;
    let fx = mx;
    let fy = my;
    let cx = mx;
    let cy = my;
    let rot = 0;
    let scale = 0.86;
    let following = false;
    let prevX = mx;
    let frame = 0;

    const onPointer = (event) => {
      if (event.pointerType !== 'mouse') return;
      mx = event.clientX;
      my = event.clientY;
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

    const enterRow = (event) => {
      const row = event.currentTarget;
      if (follow && follow.getAttribute('src') !== row.dataset.img) follow.src = row.dataset.img || '';
      following = true;
      follow?.classList.add('on');
    };
    const leaveRow = () => {
      following = false;
      follow?.classList.remove('on');
    };
    const rows = desktop && fine && !reduce && follow ? [...document.querySelectorAll('.d-pl a')] : [];
    rows.forEach((row) => {
      row.addEventListener('mouseenter', enterRow);
      row.addEventListener('mouseleave', leaveRow);
    });

    const magnets = fine && !reduce ? [...document.querySelectorAll('.d-site [data-mag]')] : [];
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
    magnets.forEach((el) => {
      el.addEventListener('pointermove', moveMagnet);
      el.addEventListener('pointerleave', leaveMagnet);
    });

    const loop = () => {
      const y = window.scrollY;
      const max = root.scrollHeight - window.innerHeight;
      if (progress) progress.style.transform = `scaleX(${max > 0 ? Math.min(y / max, 1) : 0})`;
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
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    const strips = [...document.querySelectorAll('.d-strip')];
    const cleanups = [];
    strips.forEach((strip) => {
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
        strip.setPointerCapture?.(event.pointerId);
      };
      const moveHandler = (event) => {
        if (!down) return;
        const dx = event.clientX - lastX;
        lastX = event.clientX;
        moved += Math.abs(dx);
        if (moved > 4) strip.classList.add('drag');
        strip.scrollLeft -= dx;
        velocity = dx;
      };
      const end = () => {
        if (!down) return;
        down = false;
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
        }
      };
      strip.addEventListener('pointerdown', downHandler);
      strip.addEventListener('pointermove', moveHandler);
      strip.addEventListener('pointerup', end);
      strip.addEventListener('pointercancel', end);
      strip.addEventListener('click', click, true);
      cleanups.push(() => {
        strip.removeEventListener('pointerdown', downHandler);
        strip.removeEventListener('pointermove', moveHandler);
        strip.removeEventListener('pointerup', end);
        strip.removeEventListener('pointercancel', end);
        strip.removeEventListener('click', click, true);
        cancelAnimationFrame(inertia);
      });
    });

    document.querySelectorAll('.d-site [data-s]').forEach((button) => {
      const onClick = () => {
        const strip = button.closest('.d-more')?.querySelector('.d-strip') || document.querySelector('.d-strip');
        if (!strip) return;
        const dir = rtl ? -1 : 1;
        strip.scrollBy({ left: dir * Number(button.dataset.s) * 340, behavior: reduce ? 'auto' : 'smooth' });
      };
      button.addEventListener('click', onClick);
      cleanups.push(() => button.removeEventListener('click', onClick));
    });

    return () => {
      cancelAnimationFrame(frame);
      seen.disconnect();
      sections.disconnect();
      window.removeEventListener('pointermove', onPointer);
      document.removeEventListener('pointerover', onOver);
      rows.forEach((row) => {
        row.removeEventListener('mouseenter', enterRow);
        row.removeEventListener('mouseleave', leaveRow);
      });
      magnets.forEach((el) => {
        el.removeEventListener('pointermove', moveMagnet);
        el.removeEventListener('pointerleave', leaveMagnet);
      });
      cleanups.forEach((fn) => fn());
      root.classList.remove('has-cur');
    };
  }, [pathname]);
}
