document.addEventListener('DOMContentLoaded', () => {
  const header = document.querySelector('.site-header');
  const menu = document.querySelector('.menu');
  const toggle = document.querySelector('.menu-toggle');
  if (!header || !menu || !toggle) return;

  /* Drop-down panel, below 850px */

  const isOpen = () => menu.classList.contains('is-open');

  const setOpen = open => {
    menu.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
  };

  toggle.addEventListener('click', () => setOpen(!isOpen()));

  menu.addEventListener('click', e => {
    if (e.target.closest('a')) setOpen(false);
  });

  // pointerdown: iOS does not send click for taps on plain page content
  document.addEventListener('pointerdown', e => {
    if (!menu.contains(e.target)) setOpen(false);
  });

  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !isOpen()) return;
    setOpen(false);
    toggle.focus();
  });

  // relatedTarget is null when the window loses focus: leave the menu open then
  menu.addEventListener('focusout', e => {
    if (e.relatedTarget && !menu.contains(e.relatedTarget)) setOpen(false);
  });

  window.matchMedia('(min-width: 850px)').addEventListener('change', e => {
    if (e.matches) setOpen(false);
  });

  /* Current section, home page only: other pages are marked in header.html */

  const entries = [];
  menu.querySelectorAll('.menu-items a').forEach(link => {
    if (link.pathname !== window.location.pathname) return;
    const id = link.hash.slice(1);
    const section = document.getElementById(id === 'top' ? 'home' : id);
    if (section) entries.push({ link, section });
  });
  if (!entries.length) return;

  const markCurrent = () => {
    const viewport = document.documentElement.clientHeight;
    const scrollLeft = document.documentElement.scrollHeight - viewport - window.scrollY;

    // The current section is the last one to pass a line a quarter of the way
    // down the visible area. The last section is too short to get there, so it
    // is current when the page is scrolled to the bottom.
    const line = header.offsetHeight + (viewport - header.offsetHeight) / 4;
    let current = entries[0];
    entries.forEach(entry => {
      if (entry.section.getBoundingClientRect().top <= line) current = entry;
    });
    if (window.scrollY > 0 && scrollLeft < 2) {
      // On tall windows the page can end before a chosen section reaches the header
      const chosen = entries.find(entry =>
        entry.link.hash === window.location.hash &&
        entry.section.getBoundingClientRect().top > header.offsetHeight);
      current = chosen || entries[entries.length - 1];
    }

    entries.forEach(entry => {
      if (entry === current) entry.link.setAttribute('aria-current', 'true');
      else entry.link.removeAttribute('aria-current');
    });
  };

  let queued = false;
  const queueMark = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      markCurrent();
    });
  };

  markCurrent();
  window.addEventListener('scroll', queueMark, { passive: true });
  window.addEventListener('resize', queueMark);
  window.addEventListener('hashchange', queueMark); // choosing a link may not scroll
  // Experience cards and late images change the page height without scrolling
  new ResizeObserver(queueMark).observe(document.body);
});
