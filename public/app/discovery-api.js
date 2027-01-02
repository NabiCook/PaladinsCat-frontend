/* Public data transport shared by native views and the compiled dashboard widgets. */
(() => {
  'use strict';
  if (window.DiscoveryApi) return;
  const originalFetch = window.fetch.bind(window);

  function url(input, method = 'GET') {
    const value = new URL(input, location.href);
    if (value.origin !== location.origin || !/^\/(?:api|_pc)(?:\/|$)/.test(value.pathname)) return value.href;
    const path = value.pathname.replace(/^\/(?:api|_pc)(?:\/v1)?(?=\/|$)/, '') || '/';
    // The browser app is a guest website client. It holds no developer key, and
    // `/api/v1/*` answers 401 to a session cookie, so every call — including
    // the draft's own `/api/v1/...` literals — is collapsed onto the
    // session-backed `/api` contract. Keyed clients do not load this file.
    value.pathname = '/api' + path;
    return value.href;
  }

  function path(input, method = 'GET') {
    const value = new URL(url('/api' + input, method));
    return value.pathname + value.search + value.hash;
  }

  function publicFetch(input, options) {
    const request = typeof Request !== 'undefined' && input instanceof Request;
    const source = request ? input.url : String(input);
    const original = new URL(source, location.href);
    if (original.origin !== location.origin || !/^\/(?:api|_pc)(?:\/|$)/.test(original.pathname)) {
      return originalFetch(input, options);
    }
    const destination = url(source, options?.method || (request ? input.method : 'GET'));
    const target = original.href === destination ? input : request ? new Request(destination, input) : destination;
    const caller = options?.signal !== undefined ? options.signal : request ? input.signal : null;
    const deadline = AbortSignal.timeout(caller ? 180000 : 30000);
    const signal = caller ? AbortSignal.any([caller, deadline]) : deadline;
    // A preference keeps the old history URL and a single request on servers
    // that only know the original projection. Never forward it cross-origin.
    if (/^\/api\/players\/[1-9]\d*\/matches$/.test(new URL(destination).pathname) &&
        original.searchParams.get('source') === 'mcts' && original.searchParams.get('live') === '1' &&
        (options?.method || (request ? input.method : 'GET')).toUpperCase() === 'GET') {
      const headers = new Headers(options?.headers ?? (request ? input.headers : undefined));
      if (!headers.has('Prefer')) headers.set('Prefer', 'include-event-stats');
      return originalFetch(target, { ...options, headers, signal });
    }
    return originalFetch(target, { ...options, signal });
  }

  // Confirmed-outage routing gate. The backend status owner is authoritative:
  // only status=outage with outage=true and an active critical outage whose
  // serviceKey applies to the surface enables the MCTS fallback. Degraded,
  // warning, resolved and recent-signal states never qualify. Concurrent gate
  // calls share one in-flight fetch (deduplicated); the result is cleared on
  // settle so a later visit re-checks and recovers to the canonical source.
  const OUTAGE_SERVICE_KEYS = {
    profile: ['hirez_api_service_unavailable'],
    match: ['hirez_api_service_unavailable', 'match_detail_server_regions'],
  };
  function outageDecision(status, surface = 'profile') {
    if (!status || status.status !== 'outage' || status.outage !== true) return false;
    const keys = OUTAGE_SERVICE_KEYS[surface] || OUTAGE_SERVICE_KEYS.profile;
    return Array.isArray(status.activeOutages) && status.activeOutages.some(row =>
      row && row.status === 'active' && row.severity === 'critical' && keys.includes(row.serviceKey));
  }
  let statusGate;
  function outageStatus({ attempts = 3, delay = 750 } = {}) {
    if (statusGate) return statusGate;
    const run = (async () => {
      let last;
      for (let attempt = 1; attempt <= attempts; attempt++) {
        try {
          const response = await publicFetch(path('/system/hirez-status'), { cache: 'no-store', signal: AbortSignal.timeout(8000) });
          if (!response.ok) throw new Error('System status endpoint returned ' + response.status);
          const status = await response.json();
          if (!status || typeof status.status !== 'string' || typeof status.outage !== 'boolean' || !Array.isArray(status.activeOutages)) {
            throw new Error('Invalid system status payload');
          }
          return status;
        } catch (error) {
          last = error;
          if (attempt < attempts) await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
      throw last;
    })();
    statusGate = run;
    const clear = () => { if (statusGate === run) statusGate = undefined; };
    run.then(clear, clear);
    return run;
  }
  function hirezOutage(surface = 'profile', options) {
    return outageStatus(options).then(status => outageDecision(status, surface));
  }

  // Some source-owned widgets contain their own API client. One document-scoped
  // boundary keeps those requests on the same contract as DiscoveryApp.
  window.fetch = publicFetch;
  const provider = typeof document !== 'undefined' &&
    document.querySelector?.('meta[name="pc-data-source"]')?.content;
  const mctsPreview = provider === 'mcts-preview' || provider === 'mcts-live';
  const loadMcts = () => import('./discovery-mcts-live.mjs?v=2');
  const mctsRead = provider === 'mcts-live'
    ? async (get, route, deferArena) => (await loadMcts()).websiteRead(get, route, undefined, deferArena)
    : null;
  // Start loading the mapper while the rest of the dashboard initializes.
  if (mctsRead && /^\/(?:players|matches)\/[1-9]\d*(?:\/|$)/.test(location.pathname)) {
    void loadMcts().catch(() => {});
  }
  window.DiscoveryApi = Object.freeze({ url, path, fetch: publicFetch, outageDecision, hirezOutage, mctsPreview, mctsRead });
})();
