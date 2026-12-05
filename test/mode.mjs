// Which site the committed build is (scripts/gallery.mjs galleryOn: STOA_GALLERY, else the GALLERY switch).
// Tests of the old pages run when the build is the old site (CI's flag-off pass: STOA_GALLERY=0 npm run
// books && STOA_GALLERY=0 npm test); tests of Gallery pages run when it is the Gallery. Each test still runs
// in exactly one of the two passes, so turning the flag off stays a tested way back (WS-19, Atlas).
import { galleryOn } from '../scripts/gallery.mjs';

export const GALLERY_SITE = galleryOn();
export const OLD_ONLY = GALLERY_SITE && 'old site: runs in the flag-off pass (STOA_GALLERY=0)';
export const GALLERY_ONLY = !GALLERY_SITE && 'Gallery site: runs in the default pass';
