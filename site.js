function uiText(chinese, english) {
  return document.documentElement.lang === 'en' ? english : chinese;
}

// Keep hash synced on language switch.
const alternate = document.querySelector('.switch');
if (alternate) {
  const syncHash = () => { alternate.hash = location.hash; };
  window.addEventListener('hashchange', syncHash);
  syncHash();
}

// Subtle frosted-glass header elevation on scroll.
const nav = document.querySelector('.site-nav');
if (nav) {
  const onScroll = () => nav.classList.toggle('is-scrolled', window.scrollY > 12);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
}

// Snappy scroll reveal (respects reduced motion).
const revealNodes = document.querySelectorAll('.reveal');
if (revealNodes.length) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) {
    revealNodes.forEach((el) => el.classList.add('is-visible'));
  } else {
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add('is-visible');
          io.unobserve(e.target);
        }
      }),
      { threshold: 0.01, rootMargin: '120px 0px 120px 0px' }
    );
    revealNodes.forEach((el) => io.observe(el));
  }
}

// One-click copy for CLI commands.
document.querySelectorAll('.copy-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const code = document.getElementById(btn.dataset.copy);
    if (!code) return;
    const text = code.dataset.raw || code.innerText.replace(/^\$\s?/gm, '').trim();
    const label = btn.textContent;
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = uiText('已复制', 'Copied');
      setTimeout(() => { btn.textContent = label; }, 1800);
    } catch {
      btn.textContent = uiText('请手动复制', 'Copy manually');
      setTimeout(() => { btn.textContent = label; }, 1800);
    }
  });
});
