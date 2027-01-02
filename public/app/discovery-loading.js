/* Shape-preserving placeholders for initial dashboard results. */
(() => {
  'use strict';
  function show(host, kind, surfaceClass = '') {
    // Reuse the placeholder when two layers initialise the same region.
    // Rendering the data, empty state or error replaces it with the host.
    const previous = host.querySelector(':scope > .discovery-skeleton');
    if (previous) return previous;
    const layout = document.createElement('div');
    layout.className = 'discovery-skeleton discovery-skeleton--' + kind;
    layout.setAttribute('role', 'status');
    layout.setAttribute('aria-busy', 'true');
    window.DiscoveryLocale?.bind(layout, 'async.loading', 'Loading…', 'aria-label');
    const count = kind === 'match' ? 10 : kind === 'compact' ? 1 : surfaceClass === 'update-row' ? 3 : 4;
    for (let i = 0; i < count; i++) {
      const item = document.createElement('div');
      item.setAttribute('aria-hidden', 'true');
      item.className = 'discovery-skeleton-item' + (surfaceClass ? ' ' + surfaceClass : '');
      for (const variant of ['short', '', 'long']) {
        const line = document.createElement('span');
        line.className = 'discovery-skeleton-line' + (variant ? ' discovery-skeleton-line--' + variant : '');
        item.append(line);
      }
      layout.append(item);
    }
    if (kind === "dashboard" || kind === "profile") {
      const chart = document.createElement("div");
      chart.setAttribute("aria-hidden", "true");
      chart.className = "discovery-skeleton-chart";
      layout.append(chart);
    }
    host.append(layout);
    return layout;
  }

  // A deep link may wait for a route bundle before the page owns a region.
  // Keep the navigation rail interactive and preserve server-rendered content.
  function route(path) {
    const stack = document.querySelector('.page-view-stack');
    if (!stack || stack.querySelector('[data-public-document]')) return;
    const kind = /^\/matches\/\d+/.test(path) ? 'match' : /^\/players\/\d+/.test(path) ? 'profile' : 'rows';
    const layout = show(stack, kind);
    layout.classList.add('discovery-route-pending');
    return () => layout.remove();
  }
  window.DiscoveryLoading = { show, route };
})();
