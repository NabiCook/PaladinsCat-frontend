(() => {
  'use strict';
  const app = window.DiscoveryApp;
  const banner = document.querySelector('.workspace > .site-banner');
  if (!app || !banner) return;

  const key = 'paladinscat:site-banner:dismissed';
  const message = banner.querySelector('p');
  const dismiss = banner.querySelector('button');
  let dismissed = null;
  try { dismissed = window.localStorage.getItem(key); } catch { /* Session only. */ }

  function labels() {
    banner.setAttribute('aria-label', app.t('siteBanner.title', undefined, 'Site-wide banner'));
    dismiss.setAttribute('aria-label', app.t('siteBanner.dismiss', undefined, 'Dismiss site-wide banner'));
  }
  labels();
  document.addEventListener('discovery:locale-changed', labels);
  dismiss.addEventListener('click', () => {
    dismissed = message.textContent;
    banner.hidden = true;
    try { window.localStorage.setItem(key, dismissed); } catch { /* Keep local dismissal. */ }
  });

  async function refresh() {
    try {
      const data = await app.request('/stats/activity-banner', { cache: 'no-store' });
      const text = typeof data?.message === 'string' ? data.message : '';
      banner.hidden = data?.enabled !== true || !text.trim() || text === dismissed;
      message.textContent = banner.hidden ? '' : text;
    } catch {
      banner.hidden = true;
    }
  }
  void refresh();
  window.setInterval(refresh, 60_000);
})();
