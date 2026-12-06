// Pure, so it is tested without a DOM (test/rounds-ui.test.js).

/**
 * How far to scroll so a line sits clear above the toast (Vera B walk, Nov 15: at 375 the toast covered "Change your
 * pick"): 0 when it already does. A line under the toast, behind the tab bar or below the fold comes up too (Vera A,
 * #592). Rects as getBoundingClientRect gives them; gap is the room kept between the two.
 */
export function clearOfToast(line, toast, gap = 16) {
  if (!line || !toast) return 0;
  return line.bottom + gap > toast.top ? Math.ceil(line.bottom + gap - toast.top) : 0;
}
