// The Stoa grade (SPEC-STOA-GRADE, R3-84): one to five columns of a stoa, the top tier under its roof, always with
// its words. One component for stoareads.com and the app: no surface draws its own. Pure (an HTML string, no DOM),
// so the build and the browser use the same file. Tiers only: never a score, a number or "x/5". Five levels (Seph 18:21 Nov 15).

/** The words for each tier, said beside the mark and in the accessible name. */
export const GRADE_WORDS = Object.freeze({
  5: 'Stoa’s highest',
  4: 'Highly recommended',
  3: 'Recommended',
  2: 'Worth a look',
  1: 'In the library',
});

/** The mark alone: a 37×18 SVG, aria-hidden (its words carry the meaning). */
export function gradeMark(tier) {
  const roof =
    tier === 5
      ? '<path d="M1 5 18.5 .5 36 5Z" fill="currentColor"/>'
      : '<path d="M1 5H36" stroke="currentColor" stroke-opacity=".25"/>';
  let cols = '';
  for (let i = 0; i < 5; i++) cols += `<rect x="${2 + i * 7}" y="6.5" width="4" height="9" rx=".5" fill="currentColor"${i < tier ? '' : ' fill-opacity=".18"'}/>`;
  return `<svg class="stg-mark" width="37" height="18" viewBox="0 0 37 18" aria-hidden="true" focusable="false">${roof}${cols}<rect y="16" width="37" height="1.5" fill="currentColor"/></svg>`;
}

/** The mark as a CSS mask (stoa-grade.css draws it from these), so a page carries no SVG per book. */
export const maskUrl = (tier) =>
  `url("data:image/svg+xml,${gradeMark(tier)
    .replace(' class="stg-mark"', '')
    .replace(' aria-hidden="true" focusable="false"', '')
    .replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')
    .replace(/currentColor/g, '%23000')
    .replace(/"/g, "'")
    .replace(/</g, '%3C')
    .replace(/>/g, '%3E')}")`;

/**
 * The grade: mark and words as one image named "Stoa grade: <words>". The mark is the span's ::before, drawn by
 * stoa-grade.css from maskUrl(). No tier (no score yet) draws nothing.
 */
export function stoaGrade(tier) {
  const t = Number(tier);
  if (!GRADE_WORDS[t]) return '';
  const words = GRADE_WORDS[t];
  return `<span class="stg" data-tier="${t}" role="img" aria-label="Stoa grade: ${words}"><span class="stg-w">${words}</span></span>`;
}
