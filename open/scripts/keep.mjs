// Open mode stand-in for the "Keep on this device" helpers. Same exports; a plain /kept page that site/keep.js fills.
export const KEPT_NOTE = 'Kept in this browser only. Nothing is sent anywhere.';
export const KEPT_PATH = '/kept';
export const KEPT_LIMITS = 'It won’t follow you to another device.';
export const SHARED_PATH = '/kept/shared';
export const SHARED_PREVIEW = { title: 'A reading list on Stoa', description: 'Books someone kept on Stoa.' };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const data = ({ id, title, author, year, path, app }) =>
  `data-keep data-id="${esc(id)}" data-title="${esc(title)}" data-author="${esc(author)}" data-year="${esc(year)}" data-path="${esc(path)}"${app ? ' data-app' : ''} aria-pressed="false"`;

export const keepButton = (book) => `<div class="book-keep" data-keep-box hidden><p class="book-keep-row"><button type="button" class="link-button" ${data(book)}>Keep it on this device</button></p></div>`;
export const keepRowButton = (book) => `<button type="button" class="link-button find-keep" ${data(book)} data-keep-row aria-label="Keep ${esc(book.title)} on this device">Keep</button>`;

const shell = ({ head, header, footer }, { title, description, path, script, body }) =>
  `${head({ title, description, path }).replace('  </head>', `    <meta name="robots" content="noindex" />\n    <script type="module" src="${script}"></script>\n  </head>`)}${header}    <main id="main">
      <header class="page-head books-head"><div class="wrap"><h1 id="title">${title}</h1><p class="lede">${KEPT_NOTE}</p></div></header>
      <div class="wrap books-body" ${body}><p class="kept-status" role="status" aria-live="polite"></p><ul class="kept-list" role="list" hidden></ul></div>
    </main>
${footer}`;

export const keptPage = (parts) => shell(parts, { title: 'Kept on this device', description: 'Books you kept, stored in this browser only.', path: KEPT_PATH, script: '/keep.js', body: 'data-kept' });
export const keptSharedPage = (parts) => shell(parts, { title: 'A shared reading list', description: SHARED_PREVIEW.description, path: SHARED_PATH, script: '/kept-shared.js', body: 'data-shared' });
