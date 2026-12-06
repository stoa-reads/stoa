// Curled apostrophes and quotes for display text (Juno, UX pass #2): "America's" reads as "America’s".
// Catalog data keeps straight marks, because ids and search come from it (slugOf). Only what a reader
// sees is curled: the build curls text between tags, and the search and Keep lists curl titles as they
// draw them. Curling text that is already curled changes nothing.

const OPEN = String.raw`(^|[\s(\[{—–/-])`;

export function curl(s) {
  return String(s ?? '')
    .replace(new RegExp(`${OPEN}'(?=\\d\\ds?\\b|(?:tis|twas|em)\\b|n')`, 'giu'), '$1’') // '90s, '44, 'Tis, 'Twas, 'em, rock 'n' (Sage, #142)
    .replace(new RegExp(`${OPEN}'`, 'gu'), '$1‘')
    .replace(/'/g, '’')
    .replace(new RegExp(`${OPEN}"`, 'gu'), '$1“')
    .replace(/"/g, '”');
}

// The same for built HTML: only text between tags, never inside a tag, a script or style, or an
// element marked data-verbatim.
// Escaped marks (&#39; and &quot;) in text are curled too.
export function curlHtml(html) {
  // A mark right after a tag takes its side from the text before the tag: <em>Tatian</em>'s is ’s.
  const out = [];
  let skip = null;
  let prev = ' ';
  for (const part of String(html).split(/(<[^>]*>)/)) {
    if (part.startsWith('<')) {
      const m = /^<(\/?)(script|style)\b/i.exec(part);
      if (m) skip = m[1] ? null : m[2].toLowerCase();
      // Text quoted verbatim from a source (data-verbatim) keeps its marks exactly (POLICY §7a).
      const v = /^<([a-z]+)\b[^>]*\sdata-verbatim\b/i.exec(part);
      if (v) skip = `/${v[1].toLowerCase()}`;
      else if (skip?.startsWith('/') && new RegExp(`^<${skip}\\s*>$`, 'i').test(part)) skip = null; // exactly </p>, not </pre> (Sage, #143)
      if (/^<(br|p|li|h\d|div|td|th|dt|dd)\b/i.test(part)) prev = ' ';
      out.push(part);
      continue;
    }
    const text = skip || !/['"]|&#39;|&quot;/.test(part) ? part : curl(prev + part.replace(/&#39;/g, "'").replace(/&quot;/g, '"')).slice(1);
    if (part) prev = part.at(-1);
    out.push(text);
  }
  return out.join('');
}
