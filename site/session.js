// The last step of signing in on stoareads.com from stoareads.app (WS-25; Forge's conditions on the
// /session page). The app sends the browser here with a one-time code in the fragment. Before anything
// else, the fragment leaves the address bar and history; then the code goes to our own /api/session/claim
// in a same-origin POST, which signs this browser in and answers where to go next.
// A classic script in <head>, so the fragment is gone before the page or any other script sees it.

(() => {
  const m = /^#code=([A-Za-z0-9]{32})$/.exec(location.hash);
  history.replaceState(null, '', location.pathname);
  const failed = () => {
    const show = () => {
      const title = document.querySelector('[data-session-title]');
      const note = document.querySelector('[data-session-note]');
      if (title) title.textContent = 'Not signed in';
      if (note) note.hidden = false;
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show);
    else show();
  };
  if (!m) return failed();
  fetch('/api/session/claim', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: m[1] }),
  })
    .then(async (res) => {
      const body = res.ok ? await res.json() : null;
      const to = typeof body?.to === 'string' && /^\/(?![/\\])/.test(body.to) ? body.to : null;
      if (!to) return failed();
      location.replace(to);
    })
    .catch(failed);
})();
