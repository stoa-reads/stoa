// Home's one-tap Add a book, landing on My books with its Add sheet open. Pure of the DOM at import, so Node tests it.

/**
 * Home's "Add a book" (/me/shelf?add=reading): My books opens its own Add sheet for Reading now as soon as the shelf
 * has drawn, so adding from Home is still one tap. The address drops ?add, so Back and a reload don't open it again.
 */
export function openAddOnce(lib, wait = 8000) {
  history.replaceState(history.state, '', location.pathname + location.hash);
  const tap = () => {
    const btn = lib.querySelector('.lib-add');
    if (!btn) return false;
    btn.click();
    return true;
  };
  if (tap()) return;
  const watch = new MutationObserver(() => tap() && watch.disconnect());
  watch.observe(lib, { childList: true, subtree: true });
  setTimeout(() => watch.disconnect(), wait);
}
