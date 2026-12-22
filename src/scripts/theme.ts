// Theme toggle (dark by default, choice remembered) and the nav's scrolled state.

const root = document.documentElement;
const button = document.querySelector<HTMLButtonElement>('[data-theme-toggle]');
const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');

function apply(theme: 'dark' | 'light', remember: boolean): void {
  root.dataset.theme = theme;
  if (meta) meta.content = theme === 'light' ? '#f7f7f4' : '#0b0f16';
  button?.setAttribute('aria-label', theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme');
  if (remember) {
    try {
      localStorage.setItem('theme', theme);
    } catch {
      // Storage can be blocked; the toggle still works for this visit.
    }
  }
  document.dispatchEvent(new CustomEvent('themechange', { detail: theme }));
}

apply(root.dataset.theme === 'light' ? 'light' : 'dark', false);
button?.addEventListener('click', () => apply(root.dataset.theme === 'light' ? 'dark' : 'light', true));

const nav = document.querySelector<HTMLElement>('[data-nav]');
if (nav) {
  const onScroll = (): void => {
    nav.classList.toggle('scrolled', window.scrollY > 24);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
}
