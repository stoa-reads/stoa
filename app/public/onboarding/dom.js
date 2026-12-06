// The one DOM helper the onboarding module uses, so it carries no site's own code (shared/onboarding, WS-65).
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    // Through the CSSOM, never a style attribute: the sites' CSP has no 'unsafe-inline' for styles (Vera, live audit).
    else if (k === 'style') el.style.cssText = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

/** replaceChildren that leaves out null, undefined and false and flattens lists (the DOM would write "null"). */
export const put = (el, ...kids) =>
  el.replaceChildren(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
