// ══════════════════════════════════════════════════════════════════════════════
// SLIDESHOW (zip0235) — Full-window image slideshow with settings menu.
//
// Two sources:
//   1. slideshowOpen(row|ftext)  — images embedded in a row's ftext.
//   2. slideshowOpenGrid()       — images from the active grid in cell order;
//                                  per cell, link image (if any) first then
//                                  every <img> in row.ftext. Hotkey: S.
//
// On open, a settings menu appears OVER the first image; the slideshow
// auto-advances every `slideSec` seconds with a `transitionSec` crossfade.
// Tap-outside or the Start button dismisses the menu; a ⚙ gear icon in
// the top-right re-opens it.
//
// Settings (persisted to localStorage as `sal-slideshow-settings`):
//   slideSec, zoomSec, zoom (off|min|med|max), transitionSec,
//   loop, pan, label, comment, bokeh
// Functional this pass: slideSec, transitionSec, loop, label, comment.
// Stubbed (persist only; no animation yet): zoomSec, zoom, pan, bokeh.
//
// Each slide carries a {url, row} so label (row.VidTitle) and comment
// (row.comment) overlays can render per-cell metadata. ftext images
// inherit their host row's metadata.
//
// The overlay mounts inside #rotateWrap (when present) so portrait phones
// inherit the wrap's 90° rotation and show images in visual landscape.
// ══════════════════════════════════════════════════════════════════════════════

// (dev0738) slideSec 5→2 and canvasBlur off→'med' are the OUT-OF-THE-BOX show:
// what a device that has never opened the slideshow gets. Anyone who has run it
// before is unaffected — _slideshowSaveSettings writes the whole settings object
// to localStorage, so every existing key already overrides its default here.
const SLIDESHOW_DEFAULTS = {
  // (dev0949) 0 = HOLD: an image stays until the viewer moves on, and a video
  // runs to its end and then advances by itself. That is the Vss default — a
  // grid played as a slideshow is something to look at, not a timer — and the
  // whole ladder above it is reached from the [0] box (see _ssVssBuildChrome).
  slideSec:      0,
  zoomSec:       3,
  zoom:          'off',   // 'off'|'min'|'med'|'max'
  transitionSec: 1,
  delaySec:      0,       // (zip0239) pause after crossfade before zoom/pan starts
  loop:          true,
  pan:           'off',    // 'off'|'min'|'med'|'max'
  // (dev0265) label/comment are now size-valued, not boolean:
  //   'off' | 'small' | 'med' | 'large' | 'largest'
  // 'small' matches the pre-dev0265 ON font size.
  labelSize:     'small',
  commentSize:   'off',
  order:         'order', // (dev0265) 'order'|'random' — show in cell/file order or shuffled
  canvasBlur:    'med',   // 'off'|'min'|'med'|'max' (was boolean `bokeh` pre-zip0236)
  // (dev0279) Which media types participate in the show:
  //   'image' — image slides only (legacy behavior)
  //   'video' — direct-video slides only (played via the full V player)
  //   'both'  — images and videos interleaved in cell order
  //   'bothshort' — like 'both', but each video is capped at slideSec × 3
  //                 (3× the image dwell) then the show advances (dev0557)
  // Only direct video files (.mp4/.webm/…) are eligible — YouTube/Vimeo links
  // are never collected as video slides.
  // (dev0949) Vss shows the whole grid, video and images together, in cell
  // order — filtering to stills by default hid most of what a grid holds.
  showMode:      'both',
  // (dev0284) Megapixel filter — only show images whose size falls in the band.
  //   'none'  show all
  //   'ge4'|'ge3'|'ge2'|'ge1'  ≥ N megapixels
  //   'b0106' 0.1–0.6 MP   'b0306' 0.3–0.6 MP   'b0103' 0.1–0.3 MP
  // ml.json slides use row.MPix; disk/web images are measured on load.
  imgSizeFilter: 'none'
};

// Fisher-Yates shuffle (in place) — used when settings.order === 'random'.
function _slideshowShuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
const SLIDESHOW_LS_KEY = 'sal-slideshow-settings';

// (dev0281) Stacking layers (all children of #rotateWrap, which is a single
// stacking context):
//   overlay 40000 (image layers + gesture catcher)
//   video   41000 (the V player #gridFullscreen, lifted above the overlay)
//   menu    42000 (settings menu + collapsed "+" stub — ALWAYS on top, even
//                  over a playing video, so it stays reachable)
// The menu must be a sibling of the overlay (mounted in the overlay's parent),
// not a child: a child of the 40000 overlay can never paint above the 41000
// video, since stacking contexts confine descendants.
const SLIDESHOW_VIDEO_Z = 41000;
const SLIDESHOW_MENU_Z  = 42000;

let _slideshowState = null;

function _slideshowLoadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(SLIDESHOW_LS_KEY) || '{}');
    // (dev0265) Migrate legacy boolean `label`/`comment` → sized variants.
    if (typeof s.labelSize   === 'undefined' && typeof s.label   === 'boolean') {
      s.labelSize   = s.label   ? 'small' : 'off';
    }
    if (typeof s.commentSize === 'undefined' && typeof s.comment === 'boolean') {
      s.commentSize = s.comment ? 'small' : 'off';
    }
    delete s.label; delete s.comment;
    // (dev0949) The two Vss defaults, applied ONCE to anyone who has run the
    // show before. _slideshowSaveSettings writes the whole settings object, so
    // every stored key already overrides its default in SLIDESHOW_DEFAULTS —
    // which means changing a default alone reaches nobody who has ever opened
    // the slideshow. The stamp is what keeps this a one-time nudge rather than
    // a setting the user can never change back.
    if (!s.vssDefaults) {
      s.vssDefaults = 1;
      s.slideSec = 0;
      s.showMode = 'both';
      _slideshowSaveSettings(s);
    }
    return Object.assign({}, SLIDESHOW_DEFAULTS, s);
  } catch (_) {
    return Object.assign({}, SLIDESHOW_DEFAULTS);
  }
}

// (dev0949) The image dwell, in ms — 0 meaning HOLD (no auto-advance at all).
// Every site that arms the advance timer goes through this, so "0 = wait for
// the viewer" is one rule rather than four copies of `slideSec * 1000`.
// (dev0971) …unless the picture on screen belongs to a collection row whose
// ftext OPENS with a number: that row's seconds win over the setting, hold (0)
// included, so an authored collection plays at the pace it was written for.
function _ssDwellMs(st) {
  const cur = (st && st.slides && st.idx >= 0) ? st.slides[st.idx] : null;
  if (cur && (cur.kind === 'image' || cur.kind === 'text') && cur.row && typeof window._salRowLeadNum === 'function') {
    const own = window._salRowLeadNum(cur.row);
    if (own !== null) return own > 0 ? own * 1000 : 0;
  }
  const v = Number((st && st.settings ? st.settings.slideSec : 0));
  return (isFinite(v) && v > 0) ? v * 1000 : 0;
}

function _slideshowSaveSettings(settings) {
  try { localStorage.setItem(SLIDESHOW_LS_KEY, JSON.stringify(settings)); }
  catch (_) {}
}

// Extract <img src="..."> URLs from an ftext string, in document order.
function _slideshowExtractImgs(ftext) {
  if (!ftext) return [];
  const doc = new DOMParser().parseFromString('<div>' + ftext + '</div>', 'text/html');
  const imgs = doc.querySelectorAll('img[src]');
  const urls = [];
  imgs.forEach(img => {
    const src = img.getAttribute('src');
    if (src && /^https?:\/\//i.test(src)) urls.push(src);
  });
  return urls;
}

// Image URL test — accepts known image extensions, excludes video hosts.
function _slideshowIsImageLink(link) {
  if (!link || typeof link !== 'string') return false;
  const t = link.trim();
  if (!/^https?:\/\//i.test(t)) return false;
  if (/youtu\.be|youtube\.com|vimeo\.com/i.test(t)) return false;
  const path = t.split(/[?#]/)[0];
  return /\.(jpg|jpeg|png|gif|webp|svg|bmp|avif)$/i.test(path);
}

// (dev0279) Direct-video link test — a downloadable video file we can play in
// a native <video> element via the V player's vpMountDirectVideo path. By
// design this EXCLUDES YouTube/Vimeo (and anything non-file): the slideshow
// video feature is scoped to linked video files only.
function _slideshowIsDirectVideoLink(link) {
  if (!link || typeof link !== 'string') return false;
  const t = link.trim();
  if (!/^https?:\/\//i.test(t)) return false;
  if (/youtu\.be|youtube\.com|vimeo\.com/i.test(t)) return false;
  return /\.(mp4|mov|webm|ogg|avi|mkv|m4v)(\?|#|$)/i.test(t);
}

// (dev0279) Filter a canonical slide list by the Show setting. Slides carry a
// `kind` of 'image' or 'video'; anything untagged is treated as an image.
function _slideshowFilterByShow(list, mode) {
  if (mode === 'video') return list.filter(s => s.kind === 'video');
  if (mode === 'image') return list.filter(s => s.kind !== 'video');
  return list.slice(); // 'both' | 'bothshort'
}

// (dev1137) A text row the show plays as a TEXT slide: ftext with words in it
// and no picture/video link (a bare text row, or a web-page row whose ftext is
// words — _salLinkTextRow). Quiz ftext ([…] / {…}) stays out, and so does ftext
// that carries <img>: those pictures are already slides of their own below.
function _slideshowIsTextRow(row) {
  if (!row) return false;
  const ft = String(row.ftext || '').trim();
  if (!ft || ft[0] === '[' || ft[0] === '{') return false;
  if (/<img[\s>]/i.test(ft)) return false;
  if (row.link && !(typeof window._salLinkTextRow === 'function' && window._salLinkTextRow(row))) return false;
  return !!ft.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').trim();
}

// (dev1138) A text row's slides, read the way the V reader reads it (vp.js):
// the displayed copy (salFtext — Spanish when that is on), lead directives off,
// through renderFtext (links, parked-text cut, tick-box numbers), then split at
// every ══ divider by the shared _salSplitSections. Each SECTION is a page of
// the show, so ←/→, swipes, the dwell timer and the overview all page through
// it like any other slide. A section that is only a cell designation is a
// pointer page, as in V and Xs: "1b" plays that cell's picture/video (a cell
// holding text just shows the letters), "G" shows the live grid behind the show.
// Every slide made here carries `trow` (the text row), `sect` and `sectN`.
function _slideshowTextSlides(row) {
  const src = (typeof window.salFtext === 'function') ? window.salFtext(row) : row.ftext;
  const lead = (typeof window._salFtextLead === 'function') ? window._salFtextLead(src || '').html : (src || '');
  const html = (typeof renderFtext === 'function') ? renderFtext(lead) : lead;
  const sects = (typeof window._salSplitSections === 'function') ? window._salSplitSections(html) : [html];
  const out = [];
  sects.forEach((sh, i) => {
    const tag = sl => Object.assign(sl, { trow: row, sect: i, sectN: sects.length });
    const spec = (typeof window._salSectCellSpec === 'function') ? window._salSectCellSpec(sh) : null;
    if (spec === 'G') { out.push(tag({ url: '', row, kind: 'text', html: sh, gpage: true })); return; }
    const dRow = (spec && typeof getRowByCellForGrid === 'function') ? getRowByCellForGrid(spec) : null;
    if (dRow && dRow !== row && !_slideshowIsTextRow(dRow)) {
      const media = _slideshowCellSlides(dRow);
      if (media.length) { media.forEach(m => out.push(tag(m))); return; }
    }
    out.push(tag({ url: '', row, kind: 'text', html: sh }));
  });
  return out;
}

// Per-cell slides: link image (if image URL) OR a direct-video slide (if the
// link is a playable video file), then every embedded ftext image.
// (dev0949) `frame` = {zoom, coi}: what the grid cell this row was sitting in
// was actually showing. Carried onto every slide the cell produces so Vss can
// open at the same magnification and on the same point — see the framing block
// in _slideshowShow (images) and _slideshowPlayVideo (video).
function _slideshowCellSlides(row, frame) {
  if (!row) return [];
  const out = [];
  if (_slideshowIsImageLink(row.link)) out.push({ url: row.link, row, kind: 'image' });
  // (dev0530) Any video ROW joins the show, not just direct .mp4 links: YT/Vimeo/
  // IG/TikTok were silently dropped (only images played). gridOpenFullscreen — the
  // player a video slide hands off to — already mounts all of these, so detect the
  // full set via isVideoRow (falls back to the direct-file test if it's unavailable).
  else if (typeof isVideoRow === 'function' ? isVideoRow(row) : _slideshowIsDirectVideoLink(row.link)) {
    // (dev1131) sfFreeze: a SingleFrame row — V freezes the player on the frame
    // (video.js mountVideoFreeze) and _slideshowPlayVideo gives it a dwell.
    const sfFreeze = !!(window.salSingleFrameT && window.salSingleFrameT(row) != null
      && (window.isYouTubeLink(row.link) || (window.isDirectVideoLink && window.isDirectVideoLink(row.link))));
    out.push({ url: row.link, row, kind: 'video', sfFreeze });
  }
  // (dev1137) A TEXT row is a slide of its own — the show used to skip it
  // because it carries no picture or video. See _slideshowIsTextRow.
  // (dev1138) …one slide per ══ section. Returned as is: a text row has no
  // ftext pictures, and the text cell's zoom must not reach a "1b" page's media.
  else if (_slideshowIsTextRow(row)) return _slideshowTextSlides(row);
  if (row.ftext) {
    _slideshowExtractImgs(row.ftext).forEach(u => out.push({ url: u, row, kind: 'image' }));
  }
  if (frame) out.forEach(sl => { sl.frame = frame; });
  return out;
}

// Grid source: walk active grid in cell order, collect slides.
// (dev1039) ONLY THE BLOCK THE SHOW STARTS IN. Filled cells that share an edge
// form a block; a cell cut off from the start cell's block by empty cells (a
// note parked in a far corner, a second set on the same grid) is left out of
// the show. Edges, not corners: two cells touching only at a corner are two
// blocks. Merged cells (1L, 1P-3P) touch along their whole span. With no start
// cell (the menu launcher, a ?p= link) the block is the first filled cell's
// that has something to show. "Filled" = the cell has a row, media or not, so
// a text cell in the middle of a block still joins its neighbours up. A layout
// whose cells carry no row/column (the 16F fold) keeps every cell.
function _slideshowGridSlides(startCell) {
  const gsize = (typeof _gridGsize === 'number' && _gridGsize >= 2 && _gridGsize <= 5)
    ? _gridGsize : 5;
  // (dev0370) Walk the active layout's cell list (square or 17/19) and resolve
  // each through getRowByCellForGrid so the merged 1L / 1P-3P cells join the show.
  const layout = (typeof _gridCurrentLayout === 'function') ? _gridCurrentLayout() : 'square';
  const list = (typeof _gridCellList === 'function')
    ? _gridCellList(gsize, layout)
    : (() => { const a = []; for (let r = 1; r <= gsize; r++) for (let c = 1; c <= gsize; c++) a.push({ cs: r + 'abcde'[c - 1] }); return a; })();
  const rowOf = cs => (typeof getRowByCellForGrid === 'function')
      ? getRowByCellForGrid(cs)
      : (typeof getRowByCell === 'function' ? getRowByCell(cs)
        : (typeof data !== 'undefined' ? data.find(d => d.cell === cs) : null));
  let keep = null;
  if (list.length && list.every(sp => sp.r && sp.c)) {
    const filled = list.map(sp => ({ sp: sp, row: rowOf(sp.cs) })).filter(x => x.row);
    let seed = startCell ? filled.find(x => x.sp.cs === startCell) : null;
    if (!seed) seed = filled.find(x => _slideshowCellSlides(x.row).length);
    if (seed) {
      const over = (a0, a1, b0, b1) => a0 < b1 && b0 < a1;
      const touch = (a, b) => {
        const ar = a.r + (a.rs || 1), ac = a.c + (a.cls || 1), br = b.r + (b.rs || 1), bc = b.c + (b.cls || 1);
        return (over(a.r, ar, b.r, br) && (ac === b.c || bc === a.c))
            || (over(a.c, ac, b.c, bc) && (ar === b.r || br === a.r));
      };
      keep = new Set([seed.sp.cs]);
      const q = [seed];
      while (q.length) {
        const a = q.shift();
        filled.forEach(b => { if (!keep.has(b.sp.cs) && touch(a.sp, b.sp)) { keep.add(b.sp.cs); q.push(b); } });
      }
    }
  }
  const out = [];
  for (const spec of list) {
    const cs = spec.cs;
    if (keep && !keep.has(cs)) continue;
    const row = rowOf(cs);
    // (dev0949) Off the LIVE cell element rather than recomputed from the row:
    // _gridZoomForCell is the one place that resolves the whole precedence
    // (global x c.json UID/zoom x COI zoom, and 1 on mobile), so asking it is
    // the only way Vss is guaranteed to open at what is actually on screen.
    // (dev0968) Tag each slide with the cell it came from: that is what lets a
    // show START on the cell the viewer pointed at rather than at 1a. A cell can
    // contribute several slides (its own media + its ftext images); they all
    // carry the same tag, and the FIRST of them is where the show opens.
    _slideshowCellSlides(row, _ssCellFraming(cs)).forEach(sl => { sl.cell = cs; out.push(sl); });
  }
  return out;
}

// (dev0949) The framing of one grid cell, or null when there is none worth
// carrying (an unzoomed cell, or a grid that isn't up).
function _ssCellFraming(cs) {
  if (typeof _gridFillZoom !== 'function' ||
      typeof _gridIndivZoomForCell !== 'function') return null;
  const el = document.querySelector('#gridContainer .grid-cell[data-cell="' + cs + '"]');
  if (!el) return null;
  let zoom = 1, coi = null;
  try {
    // (dev0950) The product, NOT _gridZoomForCell: on a phone that one drops
    // the whole-grid zoom (dev0359; since dev0974 it keeps the cell's own).
    // Vss is the opposite case — the media has the whole screen — so the full
    // framing the row and the config carry is honoured there on every device.
    zoom = (_gridFillZoom() * _gridIndivZoomForCell(el)) || 1;
    if (typeof _gridCOIForCell === 'function') coi = _gridCOIForCell(el);
  } catch (_) { return null; }
  if (!(zoom > 1.02)) return null;
  return { zoom, coi };
}

function slideshowOpen(source) {
  if (_slideshowState) return;
  const isRow = source && typeof source === 'object' && 'ftext' in source;
  const ftext = isRow ? (source.ftext || '') : (source || '');
  const row   = isRow ? source : null;
  const urls = _slideshowExtractImgs(ftext);
  // (dev1138) A text row with no pictures plays its own pages instead.
  if (!urls.length && row && _slideshowIsTextRow(row)) {
    _slideshowStart(_slideshowTextSlides(row), { sourceKind: 'ftext' });
    return;
  }
  if (!urls.length) {
    if (typeof toast === 'function') toast('No images found in this slide.', 2000);
    return;
  }
  const slides = urls.map(u => ({ url: u, row, kind: 'image' }));
  // (dev0279) _slideshowStart now takes a single canonical (in-order) list and
  // derives the working set from the Show + Order settings internally.
  _slideshowStart(slides, { sourceKind: 'ftext' });
}

// (dev0968) `startCell` = the cell the show should OPEN on ("2b"), from the
// cell the viewer right-clicked / long-pressed, or the one the mouse is over
// when s is pressed. Omitted (the menu launcher) means start at the beginning.
// (dev0988) `opts.startPage` — the same place expressed as a page number, the
// form a deep link carries (boot.js ?c=NAME&p=N). startCell wins when both are
// given; nothing passes both today.
function slideshowOpenGrid(startCell, opts) {
  // (dev0279) Canonical cell-order, all media kinds. The Show filter and the
  // random shuffle are applied inside _slideshowStart.
  const ordered = _slideshowGridSlides(startCell || '');
  if (!ordered.length) {
    if (typeof toast === 'function') toast('No image or video cells in the active grid.', 2000);
    return;
  }
  // (dev0283) Close any current show only now that we have slides, so a live
  // source-switch from the menu never leaves a gap on the screen behind.
  slideshowClose();
  _slideshowStart(ordered, {
    sourceKind: 'grid',
    startCell: startCell || '',
    startPage: (opts && opts.startPage) || 0
  });
}

// ── External / folder sources (File System Access API) ──────────────────────
// (dev0282) Persist a designated source-folder handle separately from the
// project folder (_fsaDir). It lives in the same IndexedDB db (`sal-fsa`) under
// a distinct key so picking a slideshow source never touches the project
// folder, and the folder may live anywhere on disk (not a project subdir).
function _ssSrcDB() {
  return new Promise((res, rej) => {
    const q = indexedDB.open('sal-fsa', 1);
    q.onupgradeneeded = e => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('handles')) db.createObjectStore('handles');
    };
    q.onsuccess = e => res(e.target.result);
    q.onerror   = e => rej(e.target.error);
  });
}
async function _ssSrcSave(h) {
  try { const db = await _ssSrcDB(); db.transaction('handles', 'readwrite').objectStore('handles').put(h, 'ssSource'); }
  catch (_) {}
}
async function _ssSrcLoad() {
  try {
    const db = await _ssSrcDB();
    return await new Promise(res => {
      const q = db.transaction('handles', 'readonly').objectStore('handles').get('ssSource');
      q.onsuccess = e => res(e.target.result || null);
      q.onerror   = () => res(null);
    });
  } catch (_) { return null; }
}
// Cached display name of the saved source folder so the menu (built
// synchronously) can label the dropdown without an async IDB read.
let _ssSourceName = '';
// (dev0294) Cache the handle itself too, so we can pass it as
// showDirectoryPicker({startIn: <handle>}) without an await inside the
// click handler (which would consume the user gesture). Pre-loaded on
// module init; refreshed on every successful pick.
let _ssCachedHandle = null;
(async () => {
  try {
    const h = await _ssSrcLoad();
    if (h) { _ssSourceName = h.name; _ssCachedHandle = h; }
  } catch (_) {}
})();

// (dev0282) Walk a directory handle recursively, collect image files in walk
// order, and build blob: URL slides. Requests read permission if needed.
// Returns [] (after toasting) on denial/failure. Shared by jpgs/ and the
// external folder source.
async function _slideshowFolderSlides(dirHandle, opts) {
  // (dev0300) `opts.excludeNames` is a Set of directory names to skip during
  // the recursive walk. Used in review mode to skip already-rated subdirs
  // (`a_`, `s_`, `d_`, `f_`) so triaged files don't reappear in the queue.
  const excludeNames = (opts && opts.excludeNames) || null;
  try {
    if ((await dirHandle.queryPermission({ mode: 'read' })) !== 'granted') {
      if ((await dirHandle.requestPermission({ mode: 'read' })) !== 'granted') {
        if (typeof toast === 'function') toast('Read permission denied.', 2200);
        return [];
      }
    }
  } catch (_) {}
  // (dev0284) Track each file's parent directory handle + relative path so the
  // slideshow can show name/path as label/comment and delete via removeEntry.
  // (dev0285) Collect video files too, tagged kind:'video'.
  const files = [];
  const rootName = dirHandle.name || '';
  const IMG_RE = /\.(jpe?g|png|gif|webp|avif|bmp)$/i;
  const VID_RE = /\.(mp4|mov|webm|ogg|avi|mkv|m4v)$/i;
  async function walk(dir, prefix) {
    for await (const entry of dir.values()) {
      if (entry.kind === 'directory') {
        if (excludeNames && excludeNames.has(entry.name)) continue;
        await walk(entry, prefix + entry.name + '/');
        continue;
      }
      const kind = IMG_RE.test(entry.name) ? 'image'
                 : VID_RE.test(entry.name) ? 'video' : null;
      if (kind) files.push({ fh: entry, parentDir: dir, name: entry.name, relPath: prefix + entry.name, kind });
    }
  }
  try { await walk(dirHandle, ''); }
  catch (e) {
    if (typeof toast === 'function') toast('Folder read failed: ' + e.message, 2500);
    return [];
  }
  // (dev0268) Build slides in walk order so the in-order snapshot is correct;
  // Show + Order (incl. shuffle) are applied inside _slideshowStart.
  const slides = [];
  for (const f of files) {
    try {
      const file = await f.fh.getFile();
      const url  = URL.createObjectURL(file);
      const path = (rootName ? rootName + '/' : '') + f.relPath;
      if (f.kind === 'video') {
        // (dev1082) V can then hide a damaged soundtrack (see _vpRetryWithoutAudio).
        if (window._vpNoteBlobFile) window._vpNoteBlobFile(url, file);
        // (dev0285) Disk videos play through the full V player (like web direct
        // videos). gridOpenFullscreen needs a row with a `.link`; a blob: URL
        // has no file extension, so we flag the synthesized row with
        // `_directVideoFile` — isVideoRow() and vp.js's mount routing honour it.
        // (dev0298) `relPath` is the path under the root dir (no rootName
        // prefix), used by review-mode rating moves to mirror src subpath
        // under the `<rating>_/` destination dir.
        slides.push({
          url, kind: 'video',
          row: { link: url, _directVideoFile: true, VidTitle: f.name, comment: path, Mute: '' },
          name: f.name, path, relPath: f.relPath, parentDir: f.parentDir
        });
      } else {
        slides.push({
          url, row: null, kind: 'image',
          name: f.name, path, relPath: f.relPath, parentDir: f.parentDir
        });
      }
    } catch (_) {}
  }
  return slides;
}

// (dev0241) S from T → play all images under the project folder's jpgs/
// subdirectory, recursively. Uses the project FSA handle (_fsaDir) from core.js.
async function slideshowOpenJpgsFolder() {
  const root = (typeof _fsaDir !== 'undefined' && _fsaDir) ? _fsaDir : null;
  if (!root) {
    if (typeof toast === 'function') toast('No project folder set — use the 📂 button first.', 2500);
    return;
  }
  let jpgsDir;
  try {
    jpgsDir = await root.getDirectoryHandle('jpgs', { create: false });
  } catch (e) {
    if (typeof toast === 'function') toast('No "jpgs" folder in project.', 2200);
    return;
  }
  const slides = await _slideshowFolderSlides(jpgsDir);
  if (!slides.length) {
    if (typeof toast === 'function') toast('No images found under jpgs/.', 2200);
    return;
  }
  if (typeof toast === 'function') toast('Playing ' + slides.length + ' image(s) from jpgs/', 1800);
  // (dev0283) Swap in only after the walk succeeds — keeps the current show
  // (if any) on screen during the read instead of dropping to the view behind.
  slideshowClose();
  _slideshowStart(slides, { sourceKind: 'jpgs', dirHandle: jpgsDir });
}

// (dev0282) Play images from a designated folder ANYWHERE on disk, chosen via
// showDirectoryPicker (read-only). The handle is persisted (key 'ssSource') so
// it survives reloads. It is independent of the project folder and never
// mutates it.
//   reuseSaved=true  → try the saved handle (re-granting read if needed); only
//                      falls back to the picker if there is no saved handle.
//   reuseSaved=false → always show the picker (the menu's 📁 button). Must be
//                      called directly from a click handler — do NOT await any
//                      IDB read before the picker or the user gesture is lost.
// (dev0310) Open slideshow (or review mode) from an explicit list of relPaths
// under the ssmenu-saved 'ssSource' handle. Called from the qaction handler in
// index.html when the user clicks "Slideshow selected" / "R Review selected"
// in Q. Resolves each relPath via FSA walk, builds slides, calls _slideshowStart.
async function slideshowOpenFromPaths(paths, mode) {
  if (!paths || !paths.length) return;
  mode = mode || 'slideshow';
  const handle = await _ssSrcLoad();
  if (!handle) {
    if (typeof toast === 'function') toast('No source folder set.\nUse the SS menu or Q to grant one.', 2800);
    return;
  }
  const permMode = (mode === 'review') ? 'readwrite' : 'read';
  try {
    if ((await handle.queryPermission({ mode: permMode })) !== 'granted') {
      if ((await handle.requestPermission({ mode: permMode })) !== 'granted') {
        if (typeof toast === 'function') toast('Permission denied.', 2500);
        return;
      }
    }
  } catch (_) {}
  const IMG_RE = /\.(jpe?g|png|gif|webp|avif|bmp)$/i;
  const VID_RE = /\.(mp4|mov|webm|ogg|avi|mkv|m4v)$/i;
  const slides = [];
  const rootName = handle.name || '';
  for (const relPath of paths) {
    try {
      const parts = relPath.split('/').filter(Boolean);
      let cur = handle;
      for (let i = 0; i < parts.length - 1; i++) {
        cur = await cur.getDirectoryHandle(parts[i]);
      }
      const name = parts[parts.length - 1];
      const fh = await cur.getFileHandle(name);
      const file = await fh.getFile();
      const url = URL.createObjectURL(file);
      const path = (rootName ? rootName + '/' : '') + relPath;
      if (IMG_RE.test(name)) {
        slides.push({ url, row: null, kind: 'image', name, path, relPath, parentDir: cur });
      } else if (VID_RE.test(name)) {
        if (window._vpNoteBlobFile) window._vpNoteBlobFile(url, file);   // (dev1082)
        slides.push({
          url, kind: 'video',
          row: { link: url, _directVideoFile: true, VidTitle: name, comment: path, Mute: '' },
          name, path, relPath, parentDir: cur
        });
      }
    } catch (_) { /* skip files that no longer resolve */ }
  }
  if (!slides.length) {
    if (typeof toast === 'function') toast('No files found from selection.', 2500);
    return;
  }
  const verb = (mode === 'review') ? 'Reviewing ' : 'Playing ';
  if (typeof toast === 'function') toast(verb + slides.length + ' file(s) from Q selection.', 1800);
  slideshowClose();
  _slideshowStart(slides, { sourceKind: 'folder', dirHandle: handle, mode });
}

async function slideshowOpenSourceFolder(reuseSaved, mode) {
  // (dev0298) `mode` defaults to 'slideshow' (legacy behavior). When 'review',
  // request readwrite permission upfront so a/s/d/f rating keys can move files
  // into <root>/<rating>_/<srcRel>/ subdirs without re-prompting per move.
  mode = mode || 'slideshow';
  const permMode = (mode === 'review') ? 'readwrite' : 'read';
  if (!window.showDirectoryPicker) {
    if (typeof toast === 'function') toast('File System Access API not available.\nUse Edge or Chrome 86+.', 2800);
    return;
  }
  let dir = null;
  // Only attempt the reuse path when we actually have a saved folder — that way
  // the picker (reuseSaved=false / nothing saved) is reached with NO await
  // before it, preserving the click's user activation.
  if (reuseSaved && _ssSourceName) {
    dir = await _ssSrcLoad();
    if (dir) {
      try {
        if ((await dir.queryPermission({ mode: permMode })) !== 'granted') {
          if ((await dir.requestPermission({ mode: permMode })) !== 'granted') dir = null;
        }
      } catch (_) { dir = null; }
    }
  }
  if (!dir) {
    // (dev0294) Pass the last-picked handle as `startIn` so the picker opens
    // at that folder rather than the page-origin default (project root).
    // The `id:` already nudges Chrome to remember the last pick per-origin,
    // but `startIn` is deterministic — survives cache clears, profile resets,
    // etc. Falls back silently if no handle is cached yet.
    const opts = { mode: permMode, id: 'sal-ss-source' };
    if (_ssCachedHandle) opts.startIn = _ssCachedHandle;
    try { dir = await window.showDirectoryPicker(opts); }
    catch (e) {
      if (e.name !== 'AbortError' && typeof toast === 'function') toast('Folder pick failed:\n' + e.message, 2800);
      return;   // keep the current show (if any) running
    }
    await _ssSrcSave(dir);
    _ssSourceName = dir.name;
    _ssCachedHandle = dir;
  }
  if (typeof toast === 'function') toast('Reading "' + dir.name + '"…', 1500);
  // (dev0300) In review mode, skip files already inside rating subdirs so the
  // triage queue doesn't re-surface what you've already rated.
  const walkOpts = (mode === 'review')
    ? { excludeNames: new Set(['a_', 's_', 'd_', 'f_']) }
    : null;
  const slides = await _slideshowFolderSlides(dir, walkOpts);
  if (!slides.length) {
    if (typeof toast === 'function') toast('No images found in "' + dir.name + '".', 2200);
    return;   // keep the current show (if any) running — don't drop to the view behind
  }
  const verb = (mode === 'review') ? 'Reviewing' : 'Playing';
  if (typeof toast === 'function') toast(verb + ' ' + slides.length + ' file(s) from "' + dir.name + '"', 1800);
  // (dev0283) Swap in only after the walk succeeds, so switching source from
  // a live show never flashes the grid/table sitting behind the slideshow.
  slideshowClose();
  _slideshowStart(slides, { sourceKind: 'folder', dirHandle: dir, mode });
}

// ── Core machinery ──────────────────────────────────────────────────────────

function _slideshowStart(allOrdered, opts) {
  const settings = _slideshowLoadSettings();
  // (dev0279) `allOrdered` is the full canonical (in-order) slide list across
  // every media kind. The working set shown is derived from it via the Show
  // filter, then shuffled if Order is random. The full list is retained so the
  // Show dropdown can re-filter live without re-walking the source.
  const allCanonical = (allOrdered || []).map(s => Object.assign({}, s, { status: 'pending' }));
  let filtered = _slideshowFilterByShow(allCanonical, settings.showMode);
  // Don't open an empty show: if the chosen mode has nothing, fall back to all.
  if (!filtered.length && allCanonical.length) filtered = allCanonical.slice();
  const inOrder = filtered.map(s => Object.assign({}, s, { status: 'pending' }));
  const working = (settings.order === 'random')
    ? _slideshowShuffle(filtered.map(s => Object.assign({}, s, { status: 'pending' })))
    : filtered.map(s => Object.assign({}, s, { status: 'pending' }));

  // (dev0968) Where the show opens. Looked up in `working` rather than in the
  // canonical list because that is the sequence actually being played: on a
  // random show this starts on the pointed-at picture and shuffles on from
  // there. An empty cell, or one the Show filter dropped, is not in the list at
  // all -- that falls back to the beginning rather than refusing to play.
  let startIdx = 0;
  if (opts && opts.startCell) {
    let si = working.findIndex(s => s.cell === opts.startCell);
    // (dev1138) A sectioned text cell opens on the section the cell is showing
    // (the page index G and the V reader keep in _salSectIdxByUid).
    const s0 = working[si];
    if (s0 && s0.sectN > 1 && s0.trow) {
      const want = (window._salSectIdxByUid || {})[s0.trow.UID];
      const sj = working.findIndex(s => s.cell === opts.startCell && s.sect === want);
      if (sj >= 0) si = sj;
    }
    if (si > 0) startIdx = si;
  }
  // (dev0988) `startPage` — the 1-based page a ?c=NAME&p=N link asks for, which
  // counts the show's canonical order: left to right, then the next row down.
  // Resolved against `inOrder` and then looked up in `working`, so a link into
  // a shuffled show still lands on the picture it names.
  if (opts && opts.startPage > 0) {
    const want = inOrder[opts.startPage - 1];
    if (!want) {
      if (typeof toast === 'function') {
        toast('Page ' + opts.startPage + ' — this grid only has ' + inOrder.length, 2600);
      }
    } else {
      const pi = working.findIndex(s => s.url === want.url && (s.cell || '') === (want.cell || '')
        && (s.sect || 0) === (want.sect || 0));   // (dev1138) a text cell's pages share url+cell
      if (pi > 0) startIdx = pi;
    }
  }

  const overlay = document.createElement('div');
  overlay.id = 'slideshowOverlay';
  overlay.style.cssText = [
    'position:fixed', 'inset:0', 'z-index:40000',
    'background:#000', 'overflow:hidden',
    'user-select:none', '-webkit-user-select:none',
    // (dev0262) touch-action:none so the browser doesn't claim two-finger
    // gestures for page-pinch or pointercancel the swipe — our pointer
    // handlers do all gesture work.
    'touch-action:none'
  ].join(';') + ';';

  // Two stacked <img> layers for crossfade. Both fixed-position absolute,
  // object-fit:contain to letterbox. Start hidden; opacity animates.
  // (zip0237) Add `transform-origin:center` so the zoom-in animates around
  // the image center, and a scale(1) starting transform that gets animated
  // to the zoom target by _slideshowShow().
  const layerCSS = 'position:absolute;inset:0;width:100%;height:100%;'
                 + 'object-fit:contain;opacity:0;pointer-events:none;'
                 + 'user-select:none;-webkit-user-drag:none;'
                 + 'transform-origin:center center;transform:scale(1);';
  // (zip0237) Background blur layers — same image, object-fit:cover so they
  // fill the entire viewport (covering letterbox bars), plus filter:blur and
  // a slight scale to avoid the blur kernel showing transparent edges.
  // Always loaded with the same src as their paired fg img, but only visible
  // when canvasBlur != 'off'.
  const bgCSS    = 'position:absolute;inset:0;width:100%;height:100%;'
                 + 'object-fit:cover;opacity:0;pointer-events:none;'
                 + 'user-select:none;-webkit-user-drag:none;'
                 + 'transform:scale(1.06);';

  overlay.innerHTML = `
    <img id="slideshowBgA"  style="${bgCSS}"    alt="">
    <img id="slideshowBgB"  style="${bgCSS}"    alt="">
    <img id="slideshowImgA" style="${layerCSS}" alt="">
    <img id="slideshowImgB" style="${layerCSS}" alt="">
    <div id="slideshowText" style="position:absolute;inset:0;display:flex;
         overflow-x:hidden;overflow-y:auto;background:#fbfaf6;color:#111;opacity:0;
         pointer-events:none;"></div>
    <div id="slideshowSect" style="position:absolute;bottom:10px;left:50%;
         transform:translateX(-50%);font-family:monospace;font-size:12px;
         opacity:0.5;pointer-events:none;display:none;"></div>
    <div id="slideshowLabel" style="position:absolute;top:14px;left:0;right:0;
         text-align:center;color:#fff;font-family:sans-serif;font-size:20px;
         font-weight:bold;text-shadow:0 2px 8px rgba(0,0,0,0.9);
         padding:0 60px;pointer-events:none;opacity:0;
         transition:opacity 0.4s;"></div>
    <div id="slideshowComment" style="position:absolute;bottom:36px;left:0;right:0;
         text-align:center;color:#ddd;font-family:sans-serif;font-size:15px;white-space:pre-line;
         text-shadow:0 2px 8px rgba(0,0,0,0.9);padding:0 60px;
         pointer-events:none;opacity:0;transition:opacity 0.4s;"></div>
    <div id="slideshowStatus" style="position:absolute;top:50%;left:50%;
         transform:translate(-50%,-50%);color:#666;font-family:monospace;
         font-size:14px;pointer-events:none;">Loading…</div>
    <div id="slideshowCounter" style="position:absolute;bottom:10px;right:14px;
         color:rgba(255,255,255,0.45);font-family:monospace;font-size:11px;
         pointer-events:none;letter-spacing:0.05em;"></div>
    <div id="slideshowDeleteBadge" style="position:absolute;top:54px;left:50%;
         transform:translateX(-50%);background:rgba(150,0,0,0.85);color:#fff;
         font-family:sans-serif;font-size:14px;font-weight:bold;padding:5px 14px;
         border-radius:14px;pointer-events:none;opacity:0;transition:opacity 0.25s;
         box-shadow:0 2px 10px rgba(0,0,0,0.6);z-index:40006;">🗑 Marked for deletion (↑ mark / ↓ unmark)</div>
    <button id="slideshowCloseBtn" title="Close (Esc)"
            style="position:absolute;top:10px;left:10px;width:38px;height:38px;
                   border-radius:6px;border:1px solid rgba(255,255,255,0.35);
                   background:rgba(0,0,0,0.55);color:#fff;font-size:18px;
                   cursor:pointer;padding:0;z-index:40005;">✕</button>
  `;

  // Mount inside #rotateWrap so portrait phones inherit the wrap's
  // 90° rotation and the slideshow renders in visual landscape.
  const parent = document.getElementById('rotateWrap') || document.body;
  parent.appendChild(overlay);

  _slideshowState = {
    overlay,
    slides: working,
    // (dev0279) Full canonical slide list (every media kind, in-order). Used
    // by the Show dropdown to re-filter the working set live mid-show.
    _allSlides: allCanonical,
    // (dev0268) In-order snapshot captured at start. Used by the Order
    // toggle to restore canonical order when switching random → in-order
    // mid-show, and re-saved when the ftext slideset toggle is used.
    _inOrderSnapshot: inOrder,
    idx: -1,
    timer: null,
    settings,
    front: 'A',     // which <img> is currently visible
    menu: null,
    // (dev0283) Which source produced these slides ('grid'|'jpgs'|'folder'|
    // 'ftext'). Set HERE, before _slideshowOpenMenu runs at the end of start,
    // so the menu's Source dropdown shows the right value on first paint.
    // (Previously set by the opener AFTER start returned — the menu had
    // already been built with it undefined, so it defaulted to "Grid".)
    sourceKind: (opts && opts.sourceKind) || null,
    // (dev0949) Vss — the grid played as a slideshow, dressed for viewing:
    // full-window picture, slim video chrome, transparent arrows, and the
    // settings panel folded away behind the [0] box. Scoped to the GRID source
    // deliberately: the folder/review shows are working screens whose panel and
    // rating chrome are the point of them.
    vss: !!(opts && opts.sourceKind === 'grid'),
    // (dev0284) Root directory handle for disk sources ('folder'|'jpgs') — used
    // to upgrade to readwrite permission before deleting marked files. null for
    // grid/ftext (web) sources, which can't be deleted.
    _sourceDirHandle: (opts && opts.dirHandle) || null,
    // (dev0284) Files marked for deletion, keyed by slide.path →
    // {name, parentDir}. Survives re-filtering/shuffle (keyed by path, not idx).
    marks: new Map(),
    paused: false,  // (zip0236) pause/resume from settings menu
    // (dev0268) ftext-toggle bookkeeping. When the user gestures up on a
    // paused slide whose URL appears in row.ftext, we save the current
    // slides/snapshot here and replace them with the ftext-derived set.
    _ftextMode: false,
    _beforeFtextSlides: null,
    _beforeFtextSnapshot: null,
    _beforeFtextIdx: -1,
    // (dev0279) Video-slide bookkeeping. While a direct-video slide is playing
    // we hand control to the full V player (gridOpenFullscreen) mounted over
    // the slideshow; these track that hand-off so we can resume on close.
    _videoActive: false,
    _vpObserver: null,
    _prevFsZ: '',
    // (dev0557) Both-ShortVid cap timer — closes V after slideSec × 3 so
    // video slides run 3× the image dwell instead of playing out in full.
    _videoCapTimer: null,
    // (dev0281) Direction the show advances when the current video closes:
    // +1 (R→L flick = next) or -1 (L→R flick = previous). Reset after each use.
    _closeDir: 1,
    // (dev0281) Per-session video playback prefs, captured when a video closes
    // and re-applied to subsequent videos. `muted` starts null = use the row's
    // T "Mute" field; once the user toggles it, the session choice wins.
    // `speed` likewise. `ab` holds A-B loop points keyed by video URL.
    _vpSession: { muted: null, speed: null, ab: {} },
    // (dev0298) 'slideshow' (default) or 'review' (file-triage mode).
    // Review mode starts paused (no auto-advance), uses near-instant
    // transitions, and enables a/s/d/f rating-key handling in _slideshowKey.
    mode: (opts && opts.mode) || 'slideshow',
    // (dev0300) Per-rating move counts shown in the bottom-left tally card
    // in review mode. Bumped by _slideshowRateCurrent on each successful move.
    _rateTally: { a: 0, s: 0, d: 0, f: 0 }
  };

  // (dev0298) Review-mode overrides: start paused, force near-instant
  // transition so rapid rating doesn't ghost. Settings copy is local — the
  // user's persisted slideshow settings are unchanged.
  if (_slideshowState.mode === 'review') {
    _slideshowState.paused = true;
    _slideshowState.settings = Object.assign({}, _slideshowState.settings, { transitionSec: 0.05 });
    // (dev0300) Paint initial tally card (all zeros).
    _slideshowUpdateTally();
  }
  // (dev0974) A "+" collection CUTS from slide to slide — no crossfade. Its
  // captions are part of each picture, and a fade shows two captions at once.
  // A flag rather than a settings override: every dwell change saves the whole
  // settings object, and a 0 written there would take the fade away from every
  // other show too. Read through _ssTransSec.
  _slideshowState._noFade = !!(opts && opts.sourceKind === 'grid'
    && typeof window._salAnnotOn === 'function' && window._salAnnotOn());

  // Apply transition duration to image layers (live, in case settings change)
  _slideshowApplyTransitionTiming();

  // (dev0557) Wheel navigation while PAUSED: wheel up = next slide, wheel
  // down = previous. Only when paused — while running the dwell timer owns
  // advancement — and never over a playing video (V sits above the overlay,
  // so its wheel gestures stay untouched). A short throttle keeps trackpad
  // momentum from skipping several slides per notch.
  overlay.addEventListener('wheel', e => {
    const st = _slideshowState;
    if (_ssCropOwnsPointer()) return;   // (dev0863)
    // (dev0949) …or while the dwell is 0, which is the same standing-still
    // state by another route: nothing is counting down, so the wheel is free.
    if (!st || st._videoActive) return;
    // (dev1138) A text page taller than the window scrolls under the wheel
    // first; only at its end does the wheel go back to moving the show.
    if (_ssOnText()) {
      const b = st.overlay.querySelector('#slideshowText');
      if (b && (e.deltaY > 0 ? b.scrollTop + b.clientHeight < b.scrollHeight - 1 : b.scrollTop > 0)) return;
    }
    if (!st.paused && _ssDwellMs(st) > 0) return;
    e.preventDefault();
    e.stopPropagation();
    const now = Date.now();
    if (st._lastWheelNav && now - st._lastWheelNav < 150) return;
    st._lastWheelNav = now;
    _slideshowAdvance(e.deltaY < 0 ? +1 : -1);
  }, { passive: false });

  // (dev0265) Desktop mouse — modeled on V/vp.js:
  //   • Hold LMB: after 180ms settle, scale ramps up (slow→fast) capped at MAX,
  //     persists across mouseups (does NOT revert on release).
  //   • Drag > 8px during press: cancel zoom, enter drag mode. If currently
  //     zoomed (>1.05), drag pans; otherwise drag tracks for a horizontal
  //     swipe (release → navigate). L→R = previous; R→L = next.
  //   • Double-click: reset zoom to 1× / pan to 0,0.
  //   • Hold again at any time to zoom further.
  (function wireMouseSlideshow() {
    const HOLD_MS    = 180;
    const MAX_SCALE  = 8;
    const SWIPE_DX   = 50;
    const SWIPE_MS   = 800;

    function _frontImg() {
      const st = _slideshowState; if (!st) return null;
      return st.overlay.querySelector('#slideshowImg' + st.front);
    }
    function _ensureMZ() {
      const st = _slideshowState;
      if (!st._mouseZoom) st._mouseZoom = { scale: 1, tx: 0, ty: 0 };
      return st._mouseZoom;
    }
    // Stamp the mouseZoom transform onto the front layer; also mirror into
    // _manualZoom so _slideshowIsZoomed() reports correctly (gesture meaning
    // switches to pan when zoomed).
    function _applyMZ() {
      const st = _slideshowState; if (!st) return;
      const mz = _ensureMZ();
      st._manualZoom = (mz.scale > 1.02) ? { scale: mz.scale, tx: mz.tx, ty: mz.ty } : null;
      // (dev0268) Hold-to-zoom past the manual-zoom threshold also pauses
      // the show. Pause persists across L↔R navigation (zoom resets per
      // slide, paused does not) — only a single tap (or the menu's
      // Resume button) re-arms the dwell timer.
      if (mz.scale > 1.02 && !st.paused) _slideshowPause();
      const f = _frontImg(); if (!f) return;
      f.style.transition = 'none';
      f.style.transform  = 'translate(' + mz.tx + 'px,' + mz.ty + 'px) scale(' + mz.scale + ')';
    }

    let down = null;       // { x0, y0, t0, dragging, panBase }
    let zoomDelay = null;
    let hz = null;           // (dev1088) the running vp.js _vpHoldZoom, if any
    let zoomStarted = false; // (dev0268) hold-zoom actually ran during this press
    function _stopZoom() {
      if (zoomDelay) { clearTimeout(zoomDelay); zoomDelay = null; }
      if (hz) { hz.stop(); hz = null; }
    }
    // (dev1088) Letting go ends the growing; a Ctrl glide still finishes and a
    // ⇧ zoom carries on to the maximum by itself.
    function _releaseZoom() {
      if (zoomDelay) { clearTimeout(zoomDelay); zoomDelay = null; }
      if (hz) hz.release();
    }
    // (dev1087) Pointer coords in the same frame as the layer's translate.
    function _rxy(e) {
      return (typeof window.rotateXY === 'function')
        ? window.rotateXY(e) : { x: e.clientX, y: e.clientY };
    }
    // (dev1088) The ramp is vp.js _vpHoldZoom, shared with V's video and
    // picture: plain grows from the mouse (dev1087), Ctrl glides that spot to
    // the middle while held, ⇧ glides it and grows to the maximum by itself.
    // The layer fills the overlay (inset:0) and scales about its centre, so
    // the overlay's centre is the layer's.
    function _startZoom() {
      zoomDelay = null;
      const st = _slideshowState;
      if (!st || !down || typeof window._vpHoldZoom !== 'function') return;
      zoomStarted = true; // (dev0268) so mouseup can suppress click-resume
      const mz = _ensureMZ();
      hz = window._vpHoldZoom({
        mode: down.mode, m: down.at, max: MAX_SCALE,
        c: window._vpCenterOf(st.overlay),
        get: () => ({ s: mz.scale, tx: mz.tx, ty: mz.ty }),
        set: (s, tx, ty) => { mz.scale = s; mz.tx = tx; mz.ty = ty; _applyMZ(); },
        // a new slide brings a fresh _mouseZoom; a crop takes the pointer
        alive: () => !!_slideshowState && _slideshowState._mouseZoom === mz && !_ssCropOwnsPointer()
      });
    }

    overlay.addEventListener('mousedown', e => {
      if (!_slideshowState) return;
      if (_ssCropOwnsPointer()) return;   // (dev0863)
      if (e.button !== 0) return;
      if (e.target.closest('#slideshowMenu')) return;
      if (e.target.closest('#slideshowCloseBtn')) return;
      // (dev0301) Don't hijack clicks on V2's inline <video controls> in review
      // mode — otherwise preventDefault below blocks the native play/scrub.
      if (e.target.closest('#slideshowReviewVid')) return;
      if (_slideshowState._touchActive) return;
      // (dev1138) A summary line, link, ▼▼/▶▶ or tick box on a text page takes
      // its own click: no swipe tracking, and no "click resumes the show".
      if (_ssTextHot(e)) return;
      e.preventDefault();
      // (dev1088) A press stops a ⇧ zoom still running on its own — and that
      // press is a zoom press, not the click that resumes a paused show.
      const stoppedRun = !!(hz && hz.running());
      _stopZoom();
      down = { x0: e.clientX, y0: e.clientY, t0: Date.now(), dragging: false, panBase: null,
               ctrl: e.ctrlKey, shift: e.shiftKey,   // (dev0703) ⇧ = slide nav
               at: _rxy(e),                          // (dev1087) the zoom's fixed point
               mode: e.shiftKey ? 'shift' : e.ctrlKey ? 'ctrl' : 'plain' };   // (dev1088)
      zoomStarted = stoppedRun; // (dev0268) reset per press
      // (dev1138) No hold-zoom on a text page — there is no picture to magnify.
      zoomDelay = _ssOnText() ? null : setTimeout(_startZoom, HOLD_MS);
    });
    overlay.addEventListener('mousemove', e => {
      if (!down) return;
      // (dev0863) A press that was in flight when the crop opened is abandoned,
      // not resumed — half of it belongs to a screen that no longer exists.
      if (_ssCropOwnsPointer()) { _stopZoom(); down = null; return; }
      if (!down.dragging) { down.at = _rxy(e); if (hz) hz.move(down.at); }
      const dx = e.clientX - down.x0, dy = e.clientY - down.y0;
      if (!down.dragging && Math.hypot(dx, dy) > 8) {
        // Movement → cancel any pending/running zoom, enter drag mode
        down.dragging = true;
        _stopZoom();
        const mz = _ensureMZ();
        down.panBase = { tx: mz.tx, ty: mz.ty };
      }
      if (down.dragging) {
        const mz = _ensureMZ();
        if (mz.scale > 1.05) {
          mz.tx = down.panBase.tx + dx;
          mz.ty = down.panBase.ty + dy;
          _applyMZ();
        }
        // At ~1× we just track for swipe-on-release; no transform changes.
      }
    });
    overlay.addEventListener('mouseup', e => {
      if (!down) return;
      if (_ssCropOwnsPointer()) { _stopZoom(); down = null; return; }   // (dev0863)
      _releaseZoom();   // (dev1088) not _stopZoom: a ⇧ zoom runs on to the maximum
      const wasDragging = down.dragging;
      const dx = e.clientX - down.x0, dy = e.clientY - down.y0;
      const ms = Date.now() - down.t0;
      const mz = _ensureMZ();
      const heldZoom = zoomStarted; // (dev0268) snapshot before reset
      const heldCtrl = (down && down.ctrl) || e.ctrlKey;   // (dev0595) Ctrl+swipe
      const heldShift = (down && down.shift) || e.shiftKey; // (dev0703) ⇧+swipe
      down = null;
      const st = _slideshowState;
      if (wasDragging && mz.scale < 1.1) {
        const horiz = Math.abs(dx) > SWIPE_DX && Math.abs(dx) > Math.abs(dy) && ms < SWIPE_MS;
        const vert  = Math.abs(dy) > SWIPE_DX && Math.abs(dy) > Math.abs(dx) && ms < SWIPE_MS;
        if (horiz) {
          _slideshowHorizSwipe(dx, heldShift, heldCtrl);
        } else if (vert && st && st.paused) {
          // (dev0268) Vertical drag on a paused, unzoomed slide toggles
          // the slideset between original and the current row's ftext
          // images. Both helpers are silent when not applicable.
          if (dy < 0) _slideshowMaybeSwitchToFtextSet();
          else        _slideshowMaybeRestoreOriginalSet();
        }
      } else if (!wasDragging && !heldZoom && st && st.paused) {
        // (dev0268) Single click on a paused slide resumes playback.
        // `heldZoom` guard: a press that triggered hold-zoom is not a
        // "click" — release just ends the zoom; pause stays.
        _slideshowResume();
      }
      // Zoom persists across releases (V-style). No reset here.
    });
    overlay.addEventListener('mouseleave', () => {
      if (!down) return;
      _releaseZoom();   // (dev1088) leaving = letting go
      down = null;
    });
    // Double-click → reset zoom & pan to 1× / center, restore auto Ken Burns.
    overlay.addEventListener('dblclick', e => {
      if (!_slideshowState) return;
      if (_ssCropOwnsPointer()) return;   // (dev0863)
      if (e.target.closest('#slideshowMenu')) return;
      if (e.target.closest('#slideshowCloseBtn')) return;
      // (dev0301) V2 video element handles its own double-click (fullscreen).
      if (e.target.closest('#slideshowReviewVid')) return;
      // (dev1138) On a text page a double click opens or shuts every
      // collapsible — the V reader's gesture (dev0888). A summary or link owns
      // its own double click.
      if (_ssOnText()) {
        if (!e.target.closest(_SS_TEXT_HOT)) _ssTextSetAll();
        return;
      }
      _stopZoom();
      _slideshowState._mouseZoom = { scale: 1, tx: 0, ty: 0 };
      _slideshowState._manualZoom = null;
      const f = _frontImg();
      if (f) f.style.transition = 'transform 0.25s ease-out';
      _slideshowApplyZoom();
      // (dev1040) …and a PICTURE's timer starts over: a zoom paused the show,
      // and the reset is the viewer saying "done looking". (Videos play in V,
      // whose own reset leaves them paused.) The first click of the pair may
      // already have resumed; the dwell is re-armed from now either way.
      const st = _slideshowState;
      if (st && st.mode !== 'review' && !st._videoActive && st.slides[st.idx] && st.slides[st.idx].kind === 'image') {
        if (st.paused) _slideshowResume();
        else {
          clearTimeout(st.timer);
          const ms = _ssDwellMs(st);
          if (ms > 0) st.timer = setTimeout(() => _slideshowAdvance(+1), ms);
        }
      }
    });
  })();

  // (dev0262) Touch gestures. We use pointer events with pointerType filter so
  // mouse keeps its existing click-to-close (handled above).
  (function wireTouchSlideshow() {
    const _ptrs = new Map(); // id → {x,y}
    let _pinch = null;       // { scale, tx, ty, dist, mx, my }
    let _swipe = null;       // { x, y, t }
    let _lastTap = 0, _lastTapP = null;
    // (dev0268) Single-finger long-press hold-zoom — mirrors the desktop
    // mouse-hold gesture so phone users get the same model. Pinch zoom
    // continues to work; the two coexist (pinch supersedes long-press).
    let _longPressDelay = null, _longPressTimer = null;
    let _longPressZoomStarted = false;
    let _longPressStep = 0;
    function _stopLongPressZoom() {
      if (_longPressDelay) { clearTimeout(_longPressDelay); _longPressDelay = null; }
      if (_longPressTimer) { clearInterval(_longPressTimer); _longPressTimer = null; }
    }
    function _startLongPressZoom() {
      const st = _slideshowState; if (!st) return;
      _longPressZoomStarted = true;
      st._manualZoom = st._manualZoom || { scale: 1, tx: 0, ty: 0 };
      _longPressStep = 0.015;
      _longPressTimer = setInterval(() => {
        const ss = _slideshowState; if (!ss) { _stopLongPressZoom(); return; }
        const m = ss._manualZoom || (ss._manualZoom = { scale: 1, tx: 0, ty: 0 });
        if (m.scale >= 8) { _stopLongPressZoom(); return; }
        m.scale = Math.min(8, m.scale + _longPressStep);
        _longPressStep = Math.min(0.12, _longPressStep + 0.003);
        _applyManual(); // also triggers _slideshowPause via the scale check
      }, 50);
    }
    // Per-slide manual zoom override (paused pinch). Reset when slide changes.
    function _front() {
      const st = _slideshowState;
      if (!st) return null;
      return st.overlay.querySelector('#slideshowImg' + st.front);
    }
    function _applyManual() {
      const st = _slideshowState; if (!st) return;
      const f = _front(); if (!f) return;
      const m = st._manualZoom || { scale: 1, tx: 0, ty: 0 };
      // (dev0268) Pinch or single-finger long-press zoom past the manual
      // threshold also pauses the show. Single tap resumes.
      if (m.scale > 1.02 && !st.paused) _slideshowPause();
      // Kill the running transition so pinch tracks the fingers in real time.
      f.style.transition = 'none';
      f.style.transform  = 'translate(' + m.tx + 'px,' + m.ty + 'px) scale(' + m.scale + ')';
    }
    function _xy(e) {
      return (typeof window.rotateXY === 'function')
        ? window.rotateXY(e)
        : { x: e.clientX, y: e.clientY };
    }

    overlay.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse') return;
      if (_ssCropOwnsPointer()) return;   // (dev0863)
      if (e.target.closest('#slideshowMenu')) return;
      if (e.target.closest('#slideshowCloseBtn')) return;
      // (dev0301) Let V2's inline video receive touch on its native controls.
      if (e.target.closest('#slideshowReviewVid')) return;
      // (dev1138) See the mousedown twin: a tap on a summary/link/▼▼ is its own.
      // No pointer capture either — that would retarget the click to the overlay.
      if (_ssTextHot(e)) return;
      const st = _slideshowState; if (!st) return;
      st._touchActive = true;
      try { overlay.setPointerCapture(e.pointerId); } catch(_) {}
      const p = _xy(e);
      _ptrs.set(e.pointerId, p);

      if (_ptrs.size >= 2) {
        _swipe = null;
        // (dev0268) Pinch supersedes long-press hold — cancel any pending
        // hold-zoom now that a second finger has joined.
        _stopLongPressZoom();
        _longPressZoomStarted = false;
        const [a, b] = [..._ptrs.values()];
        const m = st._manualZoom || { scale: 1, tx: 0, ty: 0 };
        _pinch = {
          scale: m.scale, tx: m.tx, ty: m.ty,
          dist: Math.hypot(b.x - a.x, b.y - a.y),
          mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2
        };
      } else {
        _pinch = null;
        _swipe = { x: p.x, y: p.y, t: Date.now() };
        // (dev0268) Schedule a single-finger long-press hold-zoom. Cancelled
        // on movement > 8px (it's a swipe), on pointerup (release), on a
        // second finger (it becomes pinch), or on pointercancel.
        _longPressZoomStarted = false;
        _stopLongPressZoom();
        // (dev1258) A press and hold now opens the settings panel (stills
        // time, order, everything) — the start message says so. It used to be
        // a hold-zoom (dev0268); two-finger pinch still zooms.
        _longPressDelay = setTimeout(_holdForMenu, 550);
      }
    }, true);
    function _holdForMenu() {
      _longPressDelay = null;
      const st = _slideshowState; if (!st) return;
      _longPressZoomStarted = true;      // the release ends the hold, it is not a tap
      if (st.vss) _ssVssExpandPanel();
      else if (st.menuCollapsed) _slideshowToggleCollapse();
      else if (!st.menu) _slideshowOpenMenu();
    }
    // (dev1258) The phone's own long-press menu (save image…) must not open over ours.
    overlay.addEventListener('contextmenu', e => {
      if (_slideshowState && _slideshowState._touchActive) e.preventDefault();
    });

    overlay.addEventListener('pointermove', e => {
      if (e.pointerType === 'mouse' || !_ptrs.has(e.pointerId)) return;
      const st = _slideshowState; if (!st) return;
      // (dev0863) See the mousemove twin: a touch in flight when the crop
      // opened is dropped rather than carried into the crop session.
      if (_ssCropOwnsPointer()) {
        _ptrs.delete(e.pointerId);
        _swipe = null; _pinch = null;
        _stopLongPressZoom(); _longPressZoomStarted = false;
        return;
      }
      _ptrs.set(e.pointerId, _xy(e));
      // (dev0268) Single-finger motion beyond ~8px cancels the pending
      // long-press hold-zoom — the user is swiping, not holding.
      if (_ptrs.size === 1 && _swipe && !_longPressZoomStarted) {
        const cp = _xy(e);
        if (Math.hypot(cp.x - _swipe.x, cp.y - _swipe.y) > 8) {
          _stopLongPressZoom();
        }
      }
      // (dev0268) Pinch was previously gated on `st.paused` (user had to
      // pause first). Now pinch zoom triggers _slideshowPause itself via
      // _applyManual's scale check, so we can let it run any time.
      if (_ptrs.size >= 2 && _pinch && !_ssOnText()) {   // (dev1138) no pinch on text
        const [a, b] = [..._ptrs.values()];
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        const mx   = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const ns   = Math.min(8, Math.max(0.5, _pinch.scale * dist / _pinch.dist));
        const ntx  = _pinch.tx + (mx - _pinch.mx);
        const nty  = _pinch.ty + (my - _pinch.my);
        st._manualZoom = { scale: ns, tx: ntx, ty: nty };
        _applyManual();
      }
    }, true);

    overlay.addEventListener('pointerup', e => {
      if (e.pointerType === 'mouse' || !_ptrs.has(e.pointerId)) return;
      const st = _slideshowState; if (!st) return;
      const p = _xy(e);
      _ptrs.delete(e.pointerId);
      if (_ssCropOwnsPointer()) {         // (dev0863)
        _swipe = null; _pinch = null;
        _stopLongPressZoom(); _longPressZoomStarted = false;
        return;
      }

      if (_ptrs.size === 0) {
        // Clear the touch-active flag on a short delay so the synthesized
        // mouse `click` that may follow the touch sequence is suppressed.
        setTimeout(() => { if (_slideshowState) _slideshowState._touchActive = false; }, 350);
        // (dev0268) If long-press hold-zoom actually ran during this
        // press, skip both swipe and tap detection — release just ends
        // the zoom; pause stays. Always cancel any pending hold timer.
        const heldLPZ = _longPressZoomStarted;
        _longPressZoomStarted = false;
        _stopLongPressZoom();
        if (heldLPZ) { _swipe = null; _pinch = null; return; }
        if (_swipe) {
          const dx = p.x - _swipe.x, dy = p.y - _swipe.y;
          const ms = Date.now() - _swipe.t;
          // Horizontal swipe → _slideshowHorizSwipe (dev0703: plain ← leaves the
          // show, plain → is the next slide, ⇧ pages within it).
          // When the current image is zoomed (manual pinch or auto-zoom > 1),
          // a single-finger drag is a pan, not a navigation — skip and let the
          // dedicated pan path handle it via _slideshowSetPanTargetFromEvent.
          const zoomedNow = _slideshowIsZoomed();
          if (!zoomedNow && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) && ms < 800) {
            _swipe = null;
            _slideshowHorizSwipe(dx, e.shiftKey, e.ctrlKey);
            return;
          }
          // (dev0268) Vertical swipe on a paused, unzoomed slide toggles
          // the slideset between original and the current row's ftext
          // images. Both helpers are silent when not applicable.
          if (!zoomedNow && st.paused && Math.abs(dy) > 50
              && Math.abs(dy) > Math.abs(dx) && ms < 800) {
            _swipe = null;
            if (dy < 0) _slideshowMaybeSwitchToFtextSet();
            else        _slideshowMaybeRestoreOriginalSet();
            return;
          }
          // Quick stationary tap → check for double-tap, then resume, then pan-aim.
          if (Math.abs(dx) < 14 && Math.abs(dy) < 14 && ms < 300) {
            const now = Date.now();
            if (now - _lastTap < 350 && _lastTapP &&
                Math.abs(p.x - _lastTapP.x) < 30 &&
                Math.abs(p.y - _lastTapP.y) < 30) {
              _lastTap = 0; _lastTapP = null;
              _swipe = null; slideshowClose(); return;
            }
            _lastTap = now; _lastTapP = p;
            _swipe = null;
            // (dev0268) Tap on a paused slide resumes playback (covers
            // zoom-induced and menu-triggered pause). Otherwise falls back
            // to pan-aim when Ken Burns pan is on.
            if (st.paused) {
              _slideshowResume();
            } else if (st.settings.pan !== 'off') {
              _slideshowSetPanTargetFromEvent(e);
            }
            return;
          }
        }
        _swipe = null; _pinch = null;
      } else if (_ptrs.size === 1 && _pinch) {
        _pinch = null;
      }
    }, true);

    overlay.addEventListener('pointercancel', e => {
      if (e.pointerType === 'mouse') return;
      _ptrs.delete(e.pointerId);
      if (_ptrs.size === 0) {
        _swipe = null; _pinch = null;
        // (dev0268) Also tear down any long-press hold-zoom state.
        _stopLongPressZoom();
        _longPressZoomStarted = false;
        if (_slideshowState) _slideshowState._touchActive = false;
      }
    }, true);
  })();

  overlay.querySelector('#slideshowCloseBtn').onclick = e => {
    e.stopPropagation();
    slideshowClose();
  };

  document.addEventListener('keydown', _slideshowKey, true);

  // Show the first slide (no crossfade for the initial paint) -- "first" being
  // the pointed-at cell when the caller named one. (dev0968)
  _slideshowShow(startIdx, { initial: true });
  // (dev0949) Vss opens dressed for VIEWING: the settings panel is already
  // folded away and the [N] box stands in its place, so what a viewer meets is
  // the first picture and four faint controls. A hold on the box brings the
  // whole panel back (_ssVssExpandPanel). Every other source still opens with
  // the panel over the first slide — those are working screens, and the panel
  // is how you set them up.
  if (_slideshowState.vss) {
    _slideshowState.menuCollapsed = true;
    _ssVssBuildChrome();
  } else {
    _slideshowOpenMenu();
  }
}

// (dev0974) The crossfade length in seconds for THIS show: 0 in a "+" collection.
function _ssTransSec(st) {
  return (st && st._noFade) ? 0 : Number(st && st.settings ? st.settings.transitionSec : 0) || 0;
}

function _slideshowApplyTransitionTiming() {
  if (!_slideshowState) return;
  const st = _slideshowState;
  const t = _ssTransSec(st);
  const z = st.settings.zoomSec;
  // (zip0237) fg img layers: opacity crossfade over transitionSec, plus a
  // transform animation over zoomSec for the zoom-in effect.
  ['A', 'B'].forEach(letter => {
    const img = st.overlay.querySelector('#slideshowImg' + letter);
    if (img) {
      img.style.transition =
        'opacity ' + t + 's ease-in-out, '
      + 'transform ' + z + 's ease-out';
    }
    // bg layers: opacity + filter both animate over transitionSec so blur
    // intensity changes don't snap.
    const bg = st.overlay.querySelector('#slideshowBg' + letter);
    if (bg) {
      bg.style.transition =
        'opacity ' + t + 's ease-in-out, '
      + 'filter ' + t + 's ease-in-out';
    }
  });
}

// (zip0237) Zoom level → end-state scale. "off" stays at 1.0 so no animation.
// (zip0239) max bumped 1.50 → 2.50 so high-resolution images zoom hard
// enough to reveal detail. min/med pushed slightly to keep the gaps even.
function _slideshowZoomScale(level) {
  if (level === 'min') return 1.20;
  if (level === 'med') return 1.50;
  if (level === 'max') return 2.50;
  if (level === 'supermax') return 0;  // sentinel: computed from naturalWidth in onload
  return 1.0;
}

// Compute the scale needed to reach 1 device-pixel per image pixel.
// fitScale = how the `object-fit:contain` shrinks the image to fill the
// container. Inverting that (divided by dpr) brings it back to 1:1.
// Capped 1–10 so tiny thumbnails don't go insane and no negative zoom.
function _slideshowSuperMaxScale(img) {
  const nW = img.naturalWidth;
  const nH = img.naturalHeight;
  const cW = img.clientWidth  || window.innerWidth;
  const cH = img.clientHeight || window.innerHeight;
  if (!nW || !nH) return 2.5;
  const fitScale = Math.min(cW / nW, cH / nH);
  const dpr = window.devicePixelRatio || 1;
  return Math.min(10.0, Math.max(1.0, 1.0 / (fitScale * dpr)));
}

// Pan level → fractional translation multiplier.
// 'off'=0 (no pan), 'min'=gentle, 'med'=moderate, 'max'=full (legacy behavior).
function _slideshowPanFactor(level) {
  if (level === 'min') return 0.30;
  if (level === 'med') return 0.60;
  if (level === 'max') return 1.00;
  return 0.0;
}

// (zip0237) Blur level → CSS blur radius in px.
function _slideshowBlurPx(level) {
  if (level === 'min') return 8;
  if (level === 'med') return 18;
  if (level === 'max') return 32;
  return 0;
}

// Apply the current canvasBlur setting live. Sets filter on both bg layers,
// and matches the front bg's opacity to whether blur is enabled. Called when
// the user changes the dropdown mid-slideshow.
function _slideshowApplyCanvasBlur() {
  if (!_slideshowState) return;
  const st = _slideshowState;
  const px = _slideshowBlurPx(st.settings.canvasBlur);
  const show = px > 0;
  ['A', 'B'].forEach(letter => {
    const bg = st.overlay.querySelector('#slideshowBg' + letter);
    if (!bg) return;
    bg.style.filter  = show ? ('blur(' + px + 'px)') : 'none';
    // Only the front-paired bg should be visible (back is paired with the
    // not-yet-shown back fg). After a crossfade, st.front updates.
    bg.style.opacity = (show && letter === st.front) ? '1' : '0';
  });
}

// (zip0238) Pan / Ken Burns helpers.
//
// Pan target is stored on each slide as fractional container coords
// {x: 0..1, y: 0..1} (0,0 = top-left, 0.5,0.5 = center). When pan is on,
// _slideshowShow pre-assigns a random target if the slide doesn't have one;
// a click/tap on the overlay overwrites it with the touched point.
//
// The end-of-zoom transform brings the target to screen center: with
// transform-origin at center, applying scale(N) leaves a target pixel
// (fx*W, fy*H) at (W/2 + N*(fx*W - W/2), H/2 + N*(fy*H - H/2)). A subsequent
// translate by (-N*W*(fx-0.5), -N*H*(fy-0.5)) brings it back to (W/2, H/2).
// Order: `translate(...) scale(N)` — scale first, then translate in screen
// pixels (CSS applies right-to-left in effect).
function _slideshowPickRandomPanTarget() {
  const angle = Math.random() * 2 * Math.PI;
  const dist  = 0.15 + Math.random() * 0.15; // 15-30% from center
  return {
    x: 0.5 + Math.cos(angle) * dist,
    y: 0.5 + Math.sin(angle) * dist
  };
}

function _slideshowComputePanTransform(targetScale) {
  if (!_slideshowState) return 'translate(0,0) scale(1)';
  const st = _slideshowState;
  if (!(targetScale > 1.0)) return 'translate(0,0) scale(1)';

  const panFactor = _slideshowPanFactor(st.settings.pan);
  let fx = 0.5, fy = 0.5;
  if (panFactor > 0 && st.idx >= 0) {
    const slide = st.slides[st.idx];
    if (slide && slide.panTarget) {
      fx = slide.panTarget.x;
      fy = slide.panTarget.y;
    }
  }
  const w = st.overlay.clientWidth  || window.innerWidth;
  const h = st.overlay.clientHeight || window.innerHeight;
  const dx = -targetScale * w * (fx - 0.5) * panFactor;
  const dy = -targetScale * h * (fy - 0.5) * panFactor;
  return 'translate(' + dx + 'px, ' + dy + 'px) scale(' + targetScale + ')';
}

// (zip0238) Convert a click/touch on the overlay into a pan target for the
// current slide, then re-apply the transform so the image smoothly re-aims
// at the tapped point.
//
// Uses window.rotateXY to handle portrait-phone rotation correctly — the
// overlay is mounted inside #rotateWrap so its local coords match wrap-local,
// which is what rotateXY returns.
function _slideshowSetPanTargetFromEvent(e) {
  if (!_slideshowState) return;
  const st = _slideshowState;
  if (st.idx < 0) return;
  const slide = st.slides[st.idx];
  if (!slide) return;
  const p = (typeof window.rotateXY === 'function')
    ? window.rotateXY(e)
    : { x: e.clientX, y: e.clientY };
  const w = st.overlay.clientWidth  || window.innerWidth;
  const h = st.overlay.clientHeight || window.innerHeight;
  if (!w || !h) return;
  const fx = Math.max(0, Math.min(1, p.x / w));
  const fy = Math.max(0, Math.min(1, p.y / h));
  slide.panTarget = { x: fx, y: fy };
  _slideshowApplyZoom();
}

// Apply the current zoom (and pan target) live to the front fg layer. Used
// when the user changes the Zoom dropdown, toggles Pan, or taps to aim — the
// CSS transition smoothly animates from the current state to the new target.
function _slideshowApplyZoom() {
  if (!_slideshowState) return;
  const st = _slideshowState;
  const front = st.overlay.querySelector('#slideshowImg' + st.front);
  if (!front) return;
  let scale = _slideshowZoomScale(st.settings.zoom);
  if (scale === 0) scale = _slideshowSuperMaxScale(front);
  front.style.transform = _slideshowComputePanTransform(scale);
}

// (dev0265) "Is the current slide currently zoomed in?" — true if the user has
// pinched/held to zoom (manualZoom.scale > 1) OR the auto-zoom Ken Burns has
// pushed the front layer past 1.0. Used to switch gesture meaning from
// navigate → pan when zoomed.
function _slideshowIsZoomed() {
  const st = _slideshowState;
  if (!st) return false;
  const m = st._manualZoom;
  return !!(m && m.scale > 1.02);
}

// (dev0279) ── Direct-video slides ───────────────────────────────────────────
// A video slide is played by the project's normal full-window V player
// (gridOpenFullscreen → vpMountDirectVideo), which carries its own toolbar
// (play/scrub/speed/CC/mute/A-B/Selected-Full) and the same mouse + touch
// gestures (hold-to-zoom, drag-pan, R→L swipe-to-close, double-click reset).
//
// V mounts into #gridFullscreen (z-index 28500 by default), which sits BELOW
// the slideshow overlay (z 40000). We temporarily lift it above the slideshow
// for the duration of playback, watch for it closing, then advance the show.
function _slideshowPlayVideo(slide) {
  const st = _slideshowState;
  if (!st) return;
  if (typeof gridOpenFullscreen !== 'function' || !slide || !slide.row) {
    // Can't play — skip to the next slide so the show doesn't stall.
    _slideshowAdvance(+1);
    return;
  }
  // (dev0967) The still's annotation goes with the still. V paints the video's
  // own from the row it is handed, and two of them stacked would be one too many.
  const _sa = st.overlay.querySelector('.sal-annot');
  if (_sa) {
    try { if (_sa._salRO) _sa._salRO.disconnect(); } catch (_) {}
    _sa.remove();
  }
  st._videoActive = true;
  st._closeDir = 1; // default: closing/finishing advances to the NEXT slide
  clearTimeout(st.timer);
  clearTimeout(st.delayTimer);

  const fs = document.getElementById('gridFullscreen');
  if (fs) {
    st._prevFsZ = fs.style.zIndex || '';
    // Above the slideshow overlay (image), but below the menu (which stays on top).
    fs.style.zIndex = '' + SLIDESHOW_VIDEO_Z;
  }
  // (dev0949) Vss dressing for this video: the control row goes, the picture
  // takes the whole window and the seek bar becomes a thin translucent strip
  // (vp.js _vpApplySlimChrome). Plus the framing the grid cell was showing, so
  // a zoomed cell opens zoomed. Both are one-shot flags vp.js reads and clears
  // inside gridOpenFullscreen — set them immediately before the call.
  if (st.vss) {
    window._vpSlimChrome = true;
    if (slide.frame) window._vpCellFraming = slide.frame;
  }
  _slideshowWatchVpClose();
  gridOpenFullscreen(slide.row);
  // (dev0557) Both-ShortVid: cap playback at slideSec × 3, then close V —
  // the close observer then advances the show like a natural video end.
  // If the show is paused when the cap fires, poll until resumed so Pause
  // holds the video on screen just like it holds an image.
  clearTimeout(st._videoCapTimer);
  if (st.settings.showMode === 'bothshort') {
    const capMs = st.settings.slideSec * 3 * 1000;
    const fire = () => {
      if (!_slideshowState || _slideshowState !== st || !st._videoActive) return;
      // (dev0718) A crop in progress holds the video exactly like Pause does.
      if (st.paused || st._cropHold) { st._videoCapTimer = setTimeout(fire, 1000); return; }
      if (typeof vpClose === 'function') vpClose();
    };
    st._videoCapTimer = setTimeout(fire, capMs);
  }
  // (dev1131) A SingleFrame row frozen in V never ends, so it gets a picture's
  // dwell, counted from the moment its frame shows (the warm-up before that
  // doesn't eat the slide). Pause holds it like an image; dwell 0 = HOLD waits
  // for the viewer. The close observer then advances the show as usual.
  clearTimeout(st._sfTimer);
  if (slide.sfFreeze) {
    const startDwell = () => {
      if (!_slideshowState || _slideshowState !== st || !st._videoActive) return;
      const host = document.getElementById('vp-sf-host');
      if (!host || !host.dataset.sfFrozen) { st._sfTimer = setTimeout(startDwell, 250); return; }
      const ms = _ssDwellMs(st);
      if (!ms) return;
      const fire = () => {
        if (!_slideshowState || _slideshowState !== st || !st._videoActive) return;
        if (st.paused || st._cropHold) { st._sfTimer = setTimeout(fire, 1000); return; }
        if (typeof vpClose === 'function') vpClose();
      };
      st._sfTimer = setTimeout(fire, ms);
    };
    st._sfTimer = setTimeout(startDwell, 250);
  }
  // (dev0302/0303) Review mode: paint our bottom filename+resolution+path
  // overlay over V, paint the corner tally, and tell V to skip its own
  // upper-left disk-info caption (we own the on-screen file naming now).
  if (st.mode === 'review') {
    if (typeof _vpState !== 'undefined' && _vpState) {
      _vpState.suppressDiskInfoOverlay = true;
      if (_vpState.diskInfoOverlay) _vpState.diskInfoOverlay.style.display = 'none';
    }
    _slideshowUpdateReviewFileInfo(slide);
    _slideshowUpdateTally();
    // Resolution comes in after the player mounts + metadata loads. Poll
    // briefly for the <video> element, then listen for videoWidth and
    // re-paint the overlay with WxH.
    setTimeout(() => {
      const v = document.querySelector('#gridFullscreen video');
      if (!v) return;
      const update = () => {
        if (!_slideshowState || _slideshowState !== st) return;
        if (v.videoWidth && v.videoHeight) {
          _slideshowUpdateReviewFileInfo(slide, { width: v.videoWidth, height: v.videoHeight });
        }
      };
      if (v.videoWidth) update();
      else v.addEventListener('loadedmetadata', update, { once: true });
    }, 200);
  }
  // (dev0280) In a slideshow a video plays its selection ONCE and then the show
  // advances — it must not loop like a standalone V. gridOpenFullscreen creates
  // _vpState synchronously (the player mounts a tick later), so the flag is in
  // place before playback starts. vp.js honours it in the segment walk and on
  // the native 'ended' event.
  if (typeof _vpState !== 'undefined' && _vpState) {
    _vpState.slideshowNoLoop = true;
    // (dev0281) Apply this session's playback prefs over the row defaults.
    // Mute + speed are read at mount (50 ms later); A-B is honoured by the
    // timeline loop. Setting them now (before mount) is enough.
    const sess = st._vpSession || (st._vpSession = { muted: null, speed: null, ab: {} });
    if (sess.muted !== null) _vpState.muted = sess.muted;
    // (dev0971) A row with its own lead rate keeps it; a speed carried from
    // an earlier video only fills in for rows that don't say.
    if (sess.speed !== null && !_vpState.rowRate) _vpState.speed = sess.speed;
    const ab = (sess.ab && slide.url) ? sess.ab[slide.url] : null;
    if (ab) { _vpState.aPoint = ab.a; _vpState.bPoint = ab.b; }
  }
}

// Watch #gridFullscreen for its display flipping back to 'none' (which vpClose
// does), then resume the slideshow. Using a MutationObserver keeps us decoupled
// from V's internals — any close path (✕ button, swipe, navigation) triggers it.
function _slideshowWatchVpClose() {
  const st = _slideshowState;
  if (!st) return;
  const fs = document.getElementById('gridFullscreen');
  if (!fs) return;
  if (st._vpObserver) { try { st._vpObserver.disconnect(); } catch (_) {} }
  const obs = new MutationObserver(() => {
    if (!_slideshowState) { obs.disconnect(); return; }
    if (fs.style.display === 'none') {
      obs.disconnect();
      if (_slideshowState) _slideshowState._vpObserver = null;
      _slideshowAfterVideoClose();
    }
  });
  obs.observe(fs, { attributes: true, attributeFilter: ['style'] });
  st._vpObserver = obs;
}

function _slideshowAfterVideoClose() {
  const st = _slideshowState;
  if (!st) return;
  // Re-entrancy guard: only the first close-notification for a given video
  // does the resume. Protects against a style mutation arriving twice (or a
  // stale observer) re-triggering the advance.
  if (!st._videoActive) return;
  st._videoActive = false;
  clearTimeout(st._videoCapTimer); // (dev0557) video closed — drop the ShortVid cap
  const fs = document.getElementById('gridFullscreen');
  if (fs) fs.style.zIndex = st._prevFsZ || '';
  // (dev0281) Advance in the direction the close gesture asked for: R→L flick
  // → next (+1), L→R flick → previous (-1). Natural end / ✕ default to +1.
  const dir = st._closeDir || 1;
  st._closeDir = 1;
  // A single-slide show with one video would just relaunch V forever on close;
  // treat closing as exit instead. Otherwise advance.
  if (st.slides.length <= 1) { slideshowClose(); return; }
  _slideshowAdvance(dir);
}

// (dev0281) Called by the V player (vp.js) when a horizontal flick on a
// slideshow video should navigate: dir = +1 (R→L = next) or -1 (L→R = prev).
// V follows this with vpClose(); the observer then advances in this direction.
// No-op outside an active slideshow video so standalone V is unaffected.
window._slideshowVideoSwipe = function (dir) {
  if (_slideshowState && _slideshowState._videoActive) {
    _slideshowState._closeDir = (dir < 0) ? -1 : 1;
  }
};

// (dev0765) Zoom pause — vp.js calls this when a magnify inside V passes the
// zoom threshold (desktop hold-LMB, phone pinch-out). The show's own images
// have paused themselves on zoom since dev0268; a slide that happens to be a
// VIDEO plays in V instead, outside this file's gestures, so the clock kept
// running under a reader who had just asked to look closer. Same rule, now
// from both sides.
//
// A real pause, not a hold flag: the ⏸/▶ button flips, so the reader can see
// the show stopped and has an obvious way to start it again. It survives the
// video being closed — exactly as an image zoom's pause survives L↔R (dev0268).
// No-op when no show is up, which is the standalone-V case.
window._slideshowZoomPause = function () {
  if (_slideshowState) _slideshowPause();
};

// (dev0718) Crop hold — vp.js calls this when C opens/closes the crop overlay.
// Opening a crop is a commitment to THIS video, so the show comes off
// autopilot: the Both-ShortVid cap timer stands down (see _slideshowPlayVideo),
// and vp.js separately suppresses its own end-of-video close. The slideshow's
// chrome hides too, so the crop rect gets a clear frame — the settings menu,
// its collapsed "+" stub, and review mode's tally card + bottom file strip.
// Everything is restored, in place, when C toggles back.
// (dev0863) ── THE CROP OWNS THE POINTER ────────────────────────────────────
// The crop overlay is mounted INSIDE #slideshowOverlay, so every gesture aimed
// at the crop rect passes through the show's own listeners first — and those
// listeners were reading them as navigation. Dragging a crop handle sideways is
// a >50px horizontal drag, which is the swipe gesture exactly; releasing on a
// paused slide is the "resume" tap; and the wheel only navigates WHILE paused,
// which is the state a crop always puts the show in. Any one of them advanced
// the show underneath a live crop session: the picture changed, the session's
// row did not, and G then rendered a crop of the PREVIOUS file while the new
// one sat on screen. (That is the "cropped 2 in a row, got the first one" bug.)
//
// The keyboard already stood down for this (see _slideshowKey). This is the
// same stand-down for mouse, touch and wheel.
function _ssCropOwnsPointer() {
  return typeof window._vpImageCropActive === 'function' && window._vpImageCropActive();
}

// (dev0863) The <img> that is ACTUALLY showing this slide. `st.front` is not it:
// the crossfade sets the incoming layer's opacity to 1 immediately and only
// swaps the front pointer transitionSec later, so for the whole length of a
// fade `#slideshowImg{front}` names the picture on its way OUT. Cropping
// measured that one's dimensions while the user aimed at the other.
function _slideshowLiveImg(slide) {
  const st = _slideshowState;
  if (!st || !slide || !slide.url) return null;
  for (const letter of ['A', 'B']) {
    const el = st.overlay.querySelector('#slideshowImg' + letter);
    if (el && el.naturalWidth && (el.currentSrc === slide.url || el.src === slide.url)) return el;
  }
  return null;
}

// (dev0863) Is the show still parked on the picture a crop session opened over?
// vp.js asks this immediately before it renders. Belt to the braces above: if
// anything ever moves the show under a live session again, the save refuses
// instead of quietly cutting up the wrong file.
window._slideshowCropStillCurrent = function (url) {
  const st = _slideshowState;
  if (!st) return true;                      // not a show — nothing can drift
  const slide = st.slides[st.idx];
  return !!(slide && slide.url === url);
};

window._slideshowCropHold = function (on) {
  const st = _slideshowState;
  if (!st) return;
  st._cropHold = !!on;
  for (const id of ['slideshowMenu', 'slideshowMenuStub',
                    'slideshowTally', 'slideshowReviewInfo']) {
    const el = document.getElementById(id);
    if (!el) continue;
    if (on) {
      // Stash the pre-hold display ONCE — a second hold must not record the
      // 'none' we ourselves just wrote.
      if (el.dataset.ssCropPrevDisplay === undefined) {
        el.dataset.ssCropPrevDisplay = el.style.display;
      }
      el.style.display = 'none';
    } else {
      el.style.display = el.dataset.ssCropPrevDisplay || '';
      delete el.dataset.ssCropPrevDisplay;
    }
  }
};

// (dev0744) ── c on a still → the crop overlay, over this picture ───────────
// The tool itself lives in vp.js (it is the video crop's overlay, mounted over
// an <img> instead of a <video>). Everything the SHOW has to do to make that
// safe is here: park the picture at 1×, and stop the clock.
//
// The parking matters. A slideshow image is not a plain contain-fit — the Ken
// Burns zoom and pan are a CSS transform on the <img>, and the crop overlay
// maps screen pixels to source pixels assuming there isn't one. Crop against a
// mid-zoom picture and the render cuts somewhere else entirely.
window._slideshowImageCropOpen = function () {
  const st = _slideshowState;
  if (!st) return false;
  if (typeof window._vpImageCropOpen !== 'function') return false;
  const slide = st.slides[st.idx];
  if (!slide || slide.kind !== 'image') return false;
  if (!slide.path) {
    if (typeof toast === 'function') toast('crop: this slide has no disk path', 2400);
    return false;
  }
  // (dev0863) The layer showing THIS slide, matched by src — not st.front,
  // which lags the crossfade. No match means the picture on screen is still
  // the last one, and cropping it under the next one's name is the whole bug.
  const img = _slideshowLiveImg(slide);
  if (!img || !img.naturalWidth) {
    if (typeof toast === 'function') toast('crop: picture not loaded yet', 1800);
    return false;
  }
  st._cropPrev = { el: img, transform: img.style.transform, transition: img.style.transition };
  img.style.transition = 'none';
  img.style.transform  = 'translate(0,0) scale(1)';
  void img.offsetHeight;                       // commit before the overlay measures
  st._cropPausedByUs = !st.paused;
  if (st._cropPausedByUs) _slideshowPause();
  // The synthesized row the crop path reads: `comment` is the same
  // rootName-prefixed path the video slides carry, so _vpCropResolveAbsPath
  // resolves it against the SAME cached disk root.
  const row = {
    _directImageFile: true,
    _ssSlide: true,           // (dev0863) this session belongs to a running show
    VidTitle: slide.name,
    comment: slide.path,
    link: slide.url
  };
  const ok = window._vpImageCropOpen(st.overlay, img, row);
  if (!ok) window._slideshowImageCropDone();
  return ok;
};

// Called by vp.js when the crop session ends, however it ended.
window._slideshowImageCropDone = function () {
  const st = _slideshowState;
  if (!st) return;
  const p = st._cropPrev;
  if (p && p.el) {
    p.el.style.transition = p.transition || '';
    p.el.style.transform  = p.transform  || '';
  }
  st._cropPrev = null;
  if (st._cropPausedByUs) { st._cropPausedByUs = false; _slideshowResume(); }
};

// (dev0281) Called by vpClose (vp.js) just before it tears down _vpState, so
// the user's mute / speed / A-B choices survive into the next video this
// session. Keyed per-URL for A-B; mute + speed are session-global.
window._slideshowCaptureVp = function (vp) {
  const st = _slideshowState;
  if (!st || !vp) return;
  const sess = st._vpSession || (st._vpSession = { muted: null, speed: null, ab: {} });
  sess.muted = !!vp.muted;
  // (dev0971) Not from a row that set its own rate — 8x for one clip is that
  // clip's pace, not a preference to carry into the next video.
  if (typeof vp.speed === 'number' && !vp.rowRate) sess.speed = vp.speed;
  const url = (vp.row && vp.row.link) ? vp.row.link : null;
  if (url) {
    if (vp.aPoint != null && vp.bPoint != null) sess.ab[url] = { a: vp.aPoint, b: vp.bPoint };
    else delete sess.ab[url]; // A-B cleared → forget it
  }
};

// (dev0300) Bottom-left running tally of rate-and-move counts per rating
// letter. Only painted in review mode; updated by _slideshowRateCurrent after
// each successful move and once at start to draw the initial zeros.
function _slideshowUpdateTally() {
  const st = _slideshowState;
  if (!st || st.mode !== 'review') return;
  // (dev0302) Mount as a SIBLING of the overlay (in rotateWrap) rather than
  // a child — the overlay's z=40000 stacking context confines its children
  // and would let the V player (z=41000) cover the tally.
  const parent = st.overlay.parentNode || document.body;
  let card = parent.querySelector('#slideshowTally');
  if (!card) {
    card = document.createElement('div');
    card.id = 'slideshowTally';
    // (dev0303) Bigger panel, top-right, left of ssmenu gear.
    card.style.cssText = [
      'position:absolute', 'top:14px', 'right:64px',
      'background:rgba(20,20,40,0.9)',
      'color:#8ef', 'font-family:monospace',
      'font-size:17px', 'line-height:1.55',
      'padding:12px 18px',
      'border:1px solid #4af', 'border-radius:8px',
      'pointer-events:none', 'z-index:41500',
      'white-space:pre', 'letter-spacing:0.04em',
      'min-width:170px', 'text-align:left',
      'box-shadow:0 4px 16px rgba(0,0,0,0.6)'
    ].join(';') + ';';
    parent.appendChild(card);
  }
  // (dev0303) Count remaining unsorted images + videos from the working set.
  let imgN = 0, vidN = 0;
  if (Array.isArray(st.slides)) {
    for (const s of st.slides) {
      if (s && s.kind === 'video') vidN++;
      else imgN++;
    }
  }
  const t = st._rateTally || { a: 0, s: 0, d: 0, f: 0 };
  card.textContent =
    'Unsorted image: ' + imgN + '\n' +
    'Unsorted video: ' + vidN + '\n' +
    '─────────────\n' +
    'a - ' + t.a + '\n' +
    's - ' + t.s + '\n' +
    'd - ' + t.d + '\n' +
    'f - ' + t.f;
}

// (dev0301) Review-mode filename + path overlay, always visible at the
// bottom of the screen so the user knows what they're looking at and where
// it lives. Filename on top, path below; both larger for video than image
// (per user request — videos need clearer textual ID since you can't
// tell content from a poster frame alone).
function _slideshowUpdateReviewFileInfo(slide, opts) {
  const st = _slideshowState;
  if (!st || st.mode !== 'review') return;
  // (dev0302) Sibling of overlay (must outrank V's z=41000 stacking context).
  // bottom:80px keeps clear of V's bottom toolbar.
  const parent = st.overlay.parentNode || document.body;
  let info = parent.querySelector('#slideshowReviewInfo');
  if (!info) {
    info = document.createElement('div');
    info.id = 'slideshowReviewInfo';
    info.style.cssText = [
      'position:absolute', 'left:0', 'right:0', 'bottom:80px',
      'text-align:center', 'color:#fff',
      'font-family:monospace', 'pointer-events:none',
      'padding:0 24px',
      'text-shadow:0 2px 6px rgba(0,0,0,0.95), 0 0 4px rgba(0,0,0,0.9)',
      'z-index:41500'
    ].join(';') + ';';
    // (dev0303) Three lines now: resolution (largest) / filename / path.
    const resDiv = document.createElement('div');
    resDiv.id = 'slideshowReviewInfoRes';
    resDiv.style.cssText = 'color:#8ef;line-height:1.1;letter-spacing:0.04em;';
    info.appendChild(resDiv);
    const nameDiv = document.createElement('div');
    nameDiv.id = 'slideshowReviewInfoName';
    nameDiv.style.cssText = 'font-weight:bold;line-height:1.2;word-break:break-all;margin-top:2px;';
    info.appendChild(nameDiv);
    const pathDiv = document.createElement('div');
    pathDiv.id = 'slideshowReviewInfoPath';
    pathDiv.style.cssText = 'opacity:0.9;line-height:1.3;margin-top:4px;word-break:break-all;';
    info.appendChild(pathDiv);
    parent.appendChild(info);
  }
  const resEl  = info.querySelector('#slideshowReviewInfoRes');
  const nameEl = info.querySelector('#slideshowReviewInfoName');
  const pathEl = info.querySelector('#slideshowReviewInfoPath');
  const isVid = slide && slide.kind === 'video';
  // (dev0303) Resolution = largest font. Filename = next. Path = smallest.
  resEl.style.fontSize  = isVid ? '38px' : '28px';
  nameEl.style.fontSize = isVid ? '26px' : '20px';
  pathEl.style.fontSize = isVid ? '16px' : '14px';
  // Resolution: prefer opts.width/height (caller passes from natural-/video-Width).
  let resTxt = '';
  if (opts && opts.width && opts.height) {
    resTxt = opts.width + ' × ' + opts.height;
  }
  resEl.textContent = resTxt;
  resEl.style.display = resTxt ? 'block' : 'none';
  // Filename + path
  nameEl.textContent = slide ? (slide.name || '') : '';
  const rel = slide && typeof slide.relPath === 'string' ? slide.relPath : '';
  const lastSlash = rel.lastIndexOf('/');
  const dir = lastSlash >= 0 ? rel.substring(0, lastSlash) : '';
  const rootName = (st._sourceDirHandle && st._sourceDirHandle.name) || '';
  let pathStr = '';
  if (rootName) pathStr += rootName;
  if (rootName && dir) pathStr += '/';
  if (dir) pathStr += dir;
  pathEl.textContent = pathStr;
  info.style.display = 'block';
}

// (dev0298) Review mode: rate-and-move current file to <root>/<rating>_/<srcRelDir>/
// Called from _slideshowKey when mode === 'review' and user presses a/s/d/f.
// Physically moves the file via FSA `move()`, removes the slide from the working
// list, advances to the next slide. Toast on success/failure. Source and
// destination both live inside the granted root handle, so move() is atomic and
// fast (no copy+delete fallback needed).
async function _slideshowRateCurrent(rating) {
  const st = _slideshowState;
  if (!st || st.mode !== 'review' || st.idx < 0) return;
  const slide = st.slides[st.idx];
  if (!slide || !slide.parentDir || !slide.name || typeof slide.relPath !== 'string') {
    if (typeof toast === 'function') toast('Can\'t rate this slide (no file handle).', 1600);
    return;
  }
  const root = st._sourceDirHandle;
  if (!root) {
    if (typeof toast === 'function') toast('No source root.', 1600);
    return;
  }
  // Ensure readwrite — the review-mode opener requests it, but permission can
  // lapse between sessions or the user may have downgraded it.
  try {
    if ((await root.queryPermission({ mode: 'readwrite' })) !== 'granted') {
      if ((await root.requestPermission({ mode: 'readwrite' })) !== 'granted') {
        if (typeof toast === 'function') toast('Write permission denied — can\'t move file.', 2200);
        return;
      }
    }
  } catch (e) {
    if (typeof toast === 'function') toast('Permission check failed: ' + e.message, 2200);
    return;
  }
  // Target dir = <root>/<rating>_/<srcRelDir>/ — mirrors source subpath under
  // the rating dir so date/folder context is preserved.
  const lastSlash = slide.relPath.lastIndexOf('/');
  const srcRelDir = lastSlash >= 0 ? slide.relPath.substring(0, lastSlash) : '';
  let targetDir;
  try {
    targetDir = await root.getDirectoryHandle(rating + '_', { create: true });
    if (srcRelDir) {
      const parts = srcRelDir.split('/').filter(Boolean);
      for (const p of parts) {
        targetDir = await targetDir.getDirectoryHandle(p, { create: true });
      }
    }
  } catch (e) {
    if (typeof toast === 'function') toast('Couldn\'t create target dir: ' + e.message, 2500);
    return;
  }
  let fh;
  try {
    fh = await slide.parentDir.getFileHandle(slide.name);
  } catch (e) {
    if (typeof toast === 'function') toast('Source file gone: ' + slide.name, 2200);
    return;
  }
  // (dev0300/0302) If this slide is a video, release the player's <video>
  // element before move() — Windows can refuse to move a file the browser's
  // media pipeline is still holding open. Close V first (it owns the
  // <video> via #gridFullscreen), then belt-and-suspenders nuke the src on
  // any leftover <video> element we can find.
  if (slide.kind === 'video') {
    if (st._videoActive && typeof vpClose === 'function') {
      try { vpClose(); } catch(_) {}
      st._videoActive = false;
    }
    const _vid = document.querySelector('#gridFullscreen video')
              || st.overlay.querySelector('#slideshowReviewVid');
    if (_vid) {
      try { _vid.pause(); } catch(_) {}
      try { _vid.removeAttribute('src'); _vid.load(); } catch(_) {}
    }
  }
  try {
    await fh.move(targetDir, slide.name);
  } catch (e) {
    if (typeof toast === 'function') toast('Move failed: ' + e.message, 2500);
    return;
  }
  // Free the blob URL — this slide won't be displayed again.
  try { URL.revokeObjectURL(slide.url); } catch (_) {}
  // (dev0300) Bump per-rating tally for the bottom-left card.
  if (st._rateTally && typeof st._rateTally[rating] === 'number') {
    st._rateTally[rating] += 1;
    _slideshowUpdateTally();
  }
  // Splice from working list and advance to the next file in place.
  // (dev0299) No success toast — the bottom-right counter (X / N) already
  // shows progress; an extra toast per rating is noise during rapid triage.
  st.slides.splice(st.idx, 1);
  if (!st.slides.length) {
    slideshowClose();
    return;
  }
  const newIdx = Math.min(st.idx, st.slides.length - 1);
  _slideshowShow(newIdx);
}

// (dev0299–0301) V2: in review mode, video slides mount an inline
// <video controls muted> rather than handing off to the full V player.
// Reasons:
//   - V sets _videoActive=true, which would block our a/s/d/f rating keys.
//   - V binds a/s/d/f to AB-marker movement; we want them for rate-and-move.
//   - The inline <video> doesn't intercept a/s/d/f, so the slideshow's
//     document-level keydown handler still sees them for rating.
// Filename + path are shown via the shared bottom overlay
// (_slideshowUpdateReviewFileInfo) — same treatment as images, just larger.
function _slideshowShowReviewVideoPlaceholder(slide) {
  const st = _slideshowState;
  if (!st) return;
  // Hide both image layers (fg + bg).
  ['A', 'B'].forEach(letter => {
    const img = st.overlay.querySelector('#slideshowImg' + letter);
    if (img) img.style.opacity = '0';
    const bg  = st.overlay.querySelector('#slideshowBg' + letter);
    if (bg)  bg.style.opacity  = '0';
  });
  // Counter
  const counterEl = st.overlay.querySelector('#slideshowCounter');
  if (counterEl) counterEl.textContent = (st.idx + 1) + ' / ' + st.slides.length;
  // Status spinner off.
  const statusEl = st.overlay.querySelector('#slideshowStatus');
  if (statusEl) statusEl.style.display = 'none';
  // Mount / reuse V2 inline player.
  let vid = st.overlay.querySelector('#slideshowReviewVid');
  if (!vid) {
    vid = document.createElement('video');
    vid.id = 'slideshowReviewVid';
    vid.controls = true;
    vid.muted = true;            // start muted; user can unmute via control
    vid.preload = 'metadata';    // enough to display a poster frame
    vid.playsInline = true;      // iOS: don't auto-fullscreen on play
    vid.style.cssText = [
      'position:absolute', 'inset:0',
      'width:100%', 'height:100%',
      'object-fit:contain', 'background:#000',
      'z-index:40003'
    ].join(';') + ';';
    st.overlay.appendChild(vid);
    // Seek to ~0.1s once metadata loads so a poster frame is visible without
    // pressing play.
    vid.addEventListener('loadedmetadata', () => {
      try { vid.currentTime = Math.min(0.1, (vid.duration || 1) * 0.01); } catch(_) {}
    });
  }
  try { vid.pause(); } catch(_) {}
  vid.style.display = 'block';
  vid.src = slide.url;
  // Shared filename + path overlay at bottom (bigger font for video).
  _slideshowUpdateReviewFileInfo(slide);
  // Hide any legacy top caption / text card from earlier dev revs.
  const cap = st.overlay.querySelector('#slideshowReviewVidCap');
  if (cap) cap.style.display = 'none';
  const card = st.overlay.querySelector('#slideshowReviewVidCard');
  if (card) card.style.display = 'none';
}

function _slideshowKey(e) {
  if (!_slideshowState) return;
  // (dev0744) An open image crop owns the keyboard — including Esc, which
  // closes the CROP there and not the show. vp.js's own capture handler is
  // registered after ours, so standing down here is what lets it through.
  if (typeof window._vpImageCropActive === 'function' && window._vpImageCropActive()) return;
  // (dev0344) Esc closes the slideshow from ANY source, including while a video
  // is playing. Must run before the `_videoActive` early-return below (which
  // otherwise hands the keyboard to the V player, whose Esc was disabled) so a
  // show launched from T onto a video row still closes on Esc. slideshowClose()
  // tears the V player down too (see its _videoActive branch).
  if (e.key === 'Escape') {
    e.preventDefault(); e.stopImmediatePropagation();
    // (dev0988) The overview is the innermost thing open — Esc closes the map,
    // not the show underneath it.
    if (_slideshowState._overlayOver) _ssOverviewClose();
    else slideshowClose();
    return;
  }
  // (dev0988) Ctrl+Z = the overview, on any slide including a video one (which
  // is why this sits above the _videoActive stand-down, like Ctrl+C). While the
  // map is up it also swallows the keys that would move the show behind it.
  if ((e.key === 'z' || e.key === 'Z') && e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
    const _zae = document.activeElement;
    const _ztag = _zae && _zae.tagName;
    if (!(_zae && (_ztag === 'INPUT' || _ztag === 'TEXTAREA' || _zae.isContentEditable))) {
      e.preventDefault();
      e.stopImmediatePropagation();
      window._ssOverviewToggle();
      return;
    }
  }
  if (_slideshowState._overlayOver
      && (e.key === ' ' || e.key === 'ArrowLeft' || e.key === 'ArrowRight'
          || e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault();
    e.stopImmediatePropagation();
    return;
  }
  // (dev0302) Review mode: a/s/d/f rate-and-move keys must work even while
  // V is up, otherwise videos couldn't be rated. We pre-empt V here (capture
  // phase + registered first) and stopImmediatePropagation so V's handler
  // never sees the key. V's asdf handler also bails when AB markers aren't
  // set, but stopping the event entirely is the cleaner contract. Source
  // and text fields are still respected.
  if (_slideshowState.mode === 'review' && /^[asdfASDF]$/.test(e.key)) {
    const _ae = document.activeElement;
    const _tag = _ae && _ae.tagName;
    const _inText = !!(_ae && (_tag === 'INPUT' || _tag === 'TEXTAREA' || _ae.isContentEditable));
    if (!_inText) {
      e.preventDefault();
      e.stopImmediatePropagation();
      _slideshowRateCurrent(e.key.toLowerCase());
      return;
    }
  }
  // (dev0719) d = Directory: the 📁 button's job (pick a source folder) without
  // opening the settings menu first. Deliberately ABOVE the _videoActive stand-
  // down so it also works while a slide's video is up — the picker's own
  // slideshowClose() tears V down on the way through. keydown carries user
  // activation, and the reuseSaved=false path awaits nothing before the picker,
  // so the gesture survives.
  //
  // Two contexts already own d and keep it: review mode rates "fair" (handled
  // just above), and an open crop overlay steps a frame forward (vp.js), where
  // yanking the show out from under a half-finished crop would be the opposite
  // of what dev0718's hold is for.
  if ((e.key === 'd' || e.key === 'D') && !e.ctrlKey && !e.altKey && !e.metaKey) {
    const _dae = document.activeElement;
    const _dtag = _dae && _dae.tagName;
    const _dInText = !!(_dae && (_dtag === 'INPUT' || _dtag === 'TEXTAREA' || _dae.isContentEditable));
    const _cropOpen = (typeof _vpCropHolding === 'function') && _vpCropHolding();
    if (!_dInText && !_cropOpen) {
      e.preventDefault();
      e.stopImmediatePropagation();
      slideshowOpenSourceFolder(false, _slideshowState.mode || 'slideshow');
      return;
    }
  }
  // (dev0978) Ctrl+C = toggle ctext, same as on G. Above the _videoActive
  // stand-down, so it works on a video slide too.
  if ((e.key === 'c' || e.key === 'C') && e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey
      && !String(window.getSelection ? window.getSelection() : '')) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (typeof window._salToggleCtext === 'function') window._salToggleCtext();
    return;
  }
  // (dev0744) c = crop THIS picture, the twin of C inside the video player.
  // Above the _videoActive stand-down only in the sense that it never competes:
  // on a video slide V owns c already, and this returns false for anything
  // that isn't a still.
  if ((e.key === 'c' || e.key === 'C') && !e.ctrlKey && !e.altKey && !e.metaKey &&
      !_slideshowState._videoActive) {
    const _cae = document.activeElement;
    const _ctag = _cae && _cae.tagName;
    const _cInText = !!(_cae && (_ctag === 'INPUT' || _ctag === 'TEXTAREA' || _cae.isContentEditable));
    if (!_cInText) {
      e.preventDefault();
      e.stopImmediatePropagation();
      window._slideshowImageCropOpen();
      return;
    }
  }
  // (dev0279) While a video plays, the V player owns the keyboard (Space,
  // arrows for frame-step, M). Stand down so we don't double-handle.
  if (_slideshowState._videoActive) return;
  // (dev0285) ← / → always navigate the show (prev / next) — even when a menu
  // dropdown has focus, since a <select> doesn't use horizontal arrows. Text /
  // number inputs keep ALL arrows (cursor move / value spin); a focused <select>
  // keeps ↑ / ↓ for its own option nav (so it isn't hijacked for mark/unmark).
  const ae = document.activeElement;
  const tag = ae && ae.tagName;
  const inTextField = !!(ae && (tag === 'INPUT' || tag === 'TEXTAREA' || ae.isContentEditable));
  const inSelect    = (tag === 'SELECT');
  // (dev0344) Esc is handled at the top of this function (works during video too).
  if (inTextField) return;
  if (e.key === ' ') {
    // (dev0703) Space = PAUSE / RESUME the show, matching Space everywhere else
    // in the app (V, the row preview). It used to be a second "next slide",
    // duplicating → for no gain and leaving pause reachable only from the menu.
    e.preventDefault();
    if (_slideshowState.paused) _slideshowResume(); else _slideshowPause();
  } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.shiftKey && !inSelect) {
    // (dev1258) Shift+↑ / Shift+↓ = longer / shorter time on each still (the
    // same ladder the [N] box walks). Says the new time.
    e.preventDefault();
    _ssStepDwell(e.key === 'ArrowUp' ? +1 : -1);
    const _sec = Number(_slideshowState.settings.slideSec) || 0;
    if (typeof toast === 'function') {
      toast(_sec > 0 ? ('Stills: ' + _sec + ' s each') : 'Stills: hold (stay until you move on)', 1200);
    }
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    _slideshowAdvance(+1);              // next
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault();
    _slideshowAdvance(-1);             // previous
  } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && _ssOnText()) {
    // (dev1138) On a text page ↓ opens every collapsible and ↑ shuts them —
    // the G 1a rule (dev0617). There is nothing to mark for deletion here.
    if (inSelect) return;
    e.preventDefault();
    _ssTextSetAll(e.key === 'ArrowDown');
  } else if (e.key === 'ArrowUp') {
    if (inSelect) return;               // let the dropdown change its option
    e.preventDefault();
    _slideshowToggleMark(true);         // mark current image for deletion
  } else if (e.key === 'ArrowDown') {
    if (inSelect) return;
    e.preventDefault();
    _slideshowToggleMark(false);        // un-mark
  } else if (_slideshowState.mode === 'review' && /^[asdfASDF]$/.test(e.key)) {
    // (dev0298) Review mode: a=best, s=good, d=fair, f=poor.
    // Moves current file to <root>/<rating>_/<srcRelDir>/ and advances.
    e.preventDefault();
    _slideshowRateCurrent(e.key.toLowerCase());
  }
}

// Show slide `i`. With `opts.initial=true` skips the crossfade and just sets
// the front layer's opacity to 1 once it loads. Otherwise loads into the back
// layer and crossfades.
// (dev1476) A frame slide (one frame of a YouTube video, sfFreeze) needs about
// 6 s before YouTube lets it show clean, and until now that wait began when the
// slide came up: a black screen. It now begins while the slides before it are
// showing: the next two slides are looked at, and a frame among them starts
// its wait out of sight (video.js salWarmFreezeSet). V takes the warm player
// over when the slide's turn comes. Forward only, as the show runs; a slide
// reached backwards waits as before. Runs a tick after the slide is shown, so
// the slide on screen has taken its own warm player before the list changes.
function _slideshowWarmAhead(st, i) {
  if (!window.salWarmFreezeSet || !window.salSingleFrameT) return;
  setTimeout(function() {
    if (_slideshowState !== st || st.idx !== i) return;
    const n = st.slides.length, want = [];
    let j = i;
    for (let looked = 0, tried = 0; looked < 2 && tried < n - 1; tried++) {
      j++;
      if (j >= n) { if (!st.settings.loop) break; j = 0; }
      const s = st.slides[j];
      if (!s || s.status === 'filtered' || s.status === 'error') continue;
      looked++;
      if (s.kind === 'video' && s.sfFreeze && s.row) {
        const t = window.salSingleFrameT(s.row);
        if (t != null) want.push([s.row.link, t]);
      }
    }
    window.salWarmFreezeSet(want);
  }, 0);
}

function _slideshowShow(i, opts) {
  if (!_slideshowState) return;
  // (dev0863) One place that can never be reached while a crop is open, whoever
  // asked. The gesture handlers above already stand down; this is the backstop
  // for any path that doesn't (a timer that slipped through, a future caller).
  if (_ssCropOwnsPointer()) {
    if (typeof toast === 'function') toast('✂ crop is open — C closes it before the show moves on', 2400);
    return;
  }
  const st = _slideshowState;
  opts = opts || {};
  st.idx = i;
  const slide = st.slides[i];
  _slideshowWarmAhead(st, i);   // (dev1476)

  const statusEl  = st.overlay.querySelector('#slideshowStatus');
  const counterEl = st.overlay.querySelector('#slideshowCounter');

  counterEl.textContent = (i + 1) + ' / ' + st.slides.length;

  // (dev0262) Reset any manual pinch-zoom override when navigating to a new
  // slide. The next slide should start at its normal scale, not inherit the
  // previous slide's pinched scale/pan.
  st._manualZoom = null;
  st._mouseZoom  = null; // (dev0265) desktop hold-LMB zoom — fresh per slide

  clearTimeout(st.timer);
  clearTimeout(st.delayTimer); // (zip0239) drop any pending pre-zoom delay

  // (dev0279) Video slide → hand off to the full V player rather than the
  // image crossfade path. Auto-advance is suspended while V is up; the show
  // resumes when V closes (see _slideshowAfterVideoClose).
  // (dev0302) Review mode also uses V now (not the native-controls V2 from
  // dev0299-0301). V's wider scrub + custom controls > the cramped native
  // ones. Conflict mitigation: V's own a/s/d/f handler returns early when AB
  // markers aren't set (vp.js:1458), and slideshow's _slideshowKey is
  // registered first in document capture phase so it pre-empts with
  // stopImmediatePropagation when in review mode.
  // (dev1138) Whatever comes next, a "G" page's see-through overlay and a text
  // page's section counter are over. _slideshowShowText puts back what it needs.
  st.overlay.style.background = '#000';
  st.overlay.querySelector('#slideshowSect').style.display = 'none';
  if (slide && slide.kind === 'video') {
    _ssTextHide();
    _slideshowPlayVideo(slide);
    return;
  }
  if (slide && slide.kind === 'text') {
    _slideshowShowText(slide);
    return;
  }

  // Decide which layer to load into. Initial paint → front layer; otherwise
  // back layer (so old image stays visible until the new one is ready).
  const frontEl = st.overlay.querySelector('#slideshowImg' + st.front);
  const backLetter = st.front === 'A' ? 'B' : 'A';
  const backEl  = st.overlay.querySelector('#slideshowImg' + backLetter);
  const targetLetter = opts.initial ? st.front : backLetter;
  const targetEl = opts.initial ? frontEl : backEl;
  const targetBg = st.overlay.querySelector('#slideshowBg' + targetLetter);

  // (zip0237/0238) Reset the target fg layer to scale(1) at the centered
  // position with transitions OFF, so we don't see it shrink/slide back from
  // its previous zoomed-and-panned state. Force reflow, then restore
  // transitions so the upcoming opacity + zoom-pan animations run.
  targetEl.style.transition = 'none';
  targetEl.style.transform  = 'translate(0,0) scale(1)';
  void targetEl.offsetHeight; // flush reflow
  _slideshowApplyTransitionTiming();

  // Show status until image loads (only visible if both layers are blank).
  if (opts.initial) statusEl.style.display = 'block';

  const myIdx = i;
  targetEl.onload = () => {
    if (!_slideshowState || _slideshowState.idx !== myIdx) return;
    // (dev0284) Megapixel filter — measure once from the loaded image (more
    // accurate than row.MPix and works for disk images too). If the slide is
    // outside the active band, mark it filtered and skip WITHOUT revealing it,
    // so culling small/large images never flashes them on screen.
    slide.mp = (targetEl.naturalWidth * targetEl.naturalHeight) / 1e6;
    if (!_slideshowSizeOk(slide.mp, st.settings.imgSizeFilter)) {
      slide.status = 'filtered';
      _slideshowAdvance(+1);
      return;
    }
    slide.status = 'ready';
    statusEl.style.display = 'none';
    // (dev1137) A text slide before this one fades out as the picture fades in.
    _ssTextHide();
    // (dev0299–0301) Hide legacy V2 elements if any linger.
    const _vc = st.overlay.querySelector('#slideshowReviewVidCard');
    if (_vc) _vc.style.display = 'none';
    const _vp = st.overlay.querySelector('#slideshowReviewVid');
    if (_vp) {
      try { _vp.pause(); } catch(_) {}
      _vp.style.display = 'none';
      _vp.removeAttribute('src');
      try { _vp.load(); } catch(_) {}
    }
    const _vcap = st.overlay.querySelector('#slideshowReviewVidCap');
    if (_vcap) _vcap.style.display = 'none';
    // (dev0301/0302) In review mode, show our own filename + path overlay
    // for images and SKIP the legacy label/comment painter (which would
    // double the path for disk files where row=null).
    if (st.mode === 'review') {
      // (dev0303) Pass naturalWidth/Height so resolution shows in the overlay.
      _slideshowUpdateReviewFileInfo(slide, {
        width: targetEl.naturalWidth || 0,
        height: targetEl.naturalHeight || 0
      });
      const _lbl = st.overlay.querySelector('#slideshowLabel');
      if (_lbl) { _lbl.style.opacity = '0'; _lbl.textContent = ''; }
      const _cmt = st.overlay.querySelector('#slideshowComment');
      if (_cmt) { _cmt.style.opacity = '0'; _cmt.textContent = ''; }
    }

    // Ahead of the crossfade below, and not after it: settling the framing
    // means killing the layer's transition for a forced reflow, and a reflow
    // taken AFTER the opacity had been set would commit that opacity with the
    // transition still off — the fade would simply not happen on any framed
    // slide.
    // (dev0949) THE CELL'S OWN FRAMING, carried over. Only when Ken Burns is
    // off: that animation owns the same transform, and two writers on one
    // property is how a slide ends up somewhere neither of them meant.
    //
    // Seeded into _mouseZoom but NOT into _manualZoom, which is the difference
    // between "this picture happens to be magnified" and "the viewer has zoomed
    // in": _slideshowIsZoomed reads the latter and switches every gesture from
    // navigate to pan, so seeding it would cost the show its swipes on every
    // zoomed cell. A hold-zoom still continues from here rather than snapping
    // back to 1x, because that is the value _ensureMZ picks up.
    if (st.vss && slide.frame && st.settings.zoom === 'off') {
      const S  = slide.frame.zoom;
      const cw = targetEl.clientWidth, ch = targetEl.clientHeight;
      const nw = targetEl.naturalWidth, nh = targetEl.naturalHeight;
      if (S > 1.02 && cw && ch && nw && nh && typeof window._vpFramePan === 'function') {
        const k  = Math.min(cw / nw, ch / nh);     // object-fit:contain
        const f  = window._vpFramePan(cw, ch, nw * k, nh * k, slide.frame.coi, S);
        targetEl.style.transition = 'none';
        targetEl.style.transform  = 'translate(' + f.tx + 'px,' + f.ty + 'px) scale(' + S + ')';
        void targetEl.offsetHeight;
        _slideshowApplyTransitionTiming();
        st._mouseZoom = { scale: S, tx: f.tx, ty: f.ty };
      }
    }

    const blurOn = st.settings.canvasBlur !== 'off';

    if (opts.initial) {
      frontEl.style.opacity = '1';
      if (targetBg && blurOn) targetBg.style.opacity = '1';
    } else {
      // Crossfade: bring back fg+bg layer to 1, fade front fg+bg to 0,
      // then swap the front pointer.
      backEl.style.opacity = '1';
      frontEl.style.opacity = '0';
      const frontBg = st.overlay.querySelector('#slideshowBg' + st.front);
      if (frontBg) frontBg.style.opacity = '0';
      if (targetBg && blurOn) targetBg.style.opacity = '1';
      const swapMs = _ssTransSec(st) * 1000;
      setTimeout(() => {
        if (!_slideshowState) return;
        st.front = backLetter;
      }, swapMs + 30);
    }

    // (zip0237) Kick off the zoom animation. Setting the new transform value
    // in a rAF (so the browser commits the scale(1) start state first) makes
    // the transition fire reliably.
    // (zip0238) If pan is on, ensure this slide has a target — random if the
    // user hasn't tapped to aim. Then animate to the combined zoom+pan
    // transform (computePanTransform handles the math).
    if (st.settings.pan !== 'off' && !slide.panTarget) {
      slide.panTarget = _slideshowPickRandomPanTarget();
    }
    let targetScale = _slideshowZoomScale(st.settings.zoom);
    if (targetScale === 0) targetScale = _slideshowSuperMaxScale(targetEl);
    const triggerZoom = () => {
      if (!_slideshowState || _slideshowState.idx !== myIdx) return;
      requestAnimationFrame(() => {
        if (!_slideshowState || _slideshowState.idx !== myIdx) return;
        targetEl.style.transform = _slideshowComputePanTransform(targetScale);
      });
    };
    if (targetScale > 1.0) {
      // (zip0239) `delaySec` pauses the zoom/pan animation start so the
      // slide sits motionless for a moment before the Ken Burns kicks in.
      // Cleared by clearTimeout(st.delayTimer) on advance/close.
      clearTimeout(st.delayTimer);
      const delayMs = Math.max(0, (st.settings.delaySec || 0) * 1000);
      if (delayMs > 0) {
        st.delayTimer = setTimeout(triggerZoom, delayMs);
      } else {
        triggerZoom();
      }
    }

    // (dev0302) Review mode skips the legacy label/comment painter — for
    // disk files (row=null) it'd render slide.name on top + slide.path on
    // bottom, which doubles the info shown by our own bottom overlay.
    if (st.mode !== 'review') _slideshowUpdateLabel(slide);
    _slideshowUpdateDeleteBadge(); // (dev0284) reflect this slide's mark state

    // (zip0236) Skip scheduling the auto-advance while paused. Resume button
    // re-arms the timer with a fresh slideSec dwell.
    // (dev0949) dwell 0 = HOLD: no timer at all, the picture stays until the
    // viewer asks for the next one (arrow, swipe, key or wheel).
    const dwellMs = _ssDwellMs(st);
    if (!st.paused && dwellMs > 0) {
      st.timer = setTimeout(() => _slideshowAdvance(+1), dwellMs);
    }
  };
  targetEl.onerror = () => {
    if (!_slideshowState || _slideshowState.idx !== myIdx) return;
    slide.status = 'error';
    _slideshowAdvance(+1);
  };

  // (zip0237) Always load src into the bg layer too — that way, if the user
  // toggles canvasBlur on mid-slide, the blur appears immediately rather
  // than waiting for the next slide.
  slide.status = 'loading';
  targetEl.src = slide.url;
  if (targetBg) targetBg.src = slide.url;
  // Pre-set the bg filter so it matches the current setting (in case the
  // global filter wasn't applied yet — e.g. very first slide).
  if (targetBg) {
    const px = _slideshowBlurPx(st.settings.canvasBlur);
    targetBg.style.filter = px > 0 ? ('blur(' + px + 'px)') : 'none';
  }
}

// (dev1137) A TEXT slide: one ══ section of the row's ftext on a full-window
// page in the #slideshowText layer, which fades in over the picture layers (and
// they fade out under it). A .te-slide colour wrapper lends its colours to the
// whole page, as on G.
// (dev1138) The slide commands, as the V reader has them:
//   collapsibles  start SHUT (G's rule) — tap a summary line to open one; the
//                 Show all pill + ▼▼ / ▶▶ above any page that has some; double
//                 click off a summary, or ↓ / ↑, opens / shuts them all.
//                 Opening one PAUSES the show (the zoom rule, dev0765): a reader
//                 who asked for more should not have the page taken away.
//   ▼▼ / ▶▶ icons placed by the author, tick boxes, @@@ cites, links — core.js's
//                 document-level handlers already drive them in this document.
//                 Tick boxes stay hidden (the reader's default view).
//   "G" page      the overlay turns see-through onto the live grid.
// The type is sized so the page fits with every collapsible OPEN (G's dev0729
// rule), so opening one never needs a re-fit; past the 14px floor it scrolls.
const _SS_TEXT_HOT = 'summary,a,.te-xall,.te-cb,button,input,select,textarea,label';

function _ssOnText() {
  const st = _slideshowState;
  const cur = (st && st.idx >= 0) ? st.slides[st.idx] : null;
  return !!(cur && cur.kind === 'text' && !cur.gpage && !st._videoActive);
}

// A pointer aimed at something on a text page that takes its own click.
function _ssTextHot(e) {
  return _ssOnText() && !!(e.target && e.target.closest
    && e.target.closest('#slideshowText') && e.target.closest(_SS_TEXT_HOT));
}

function _ssTextHide() {
  const st = _slideshowState;
  const box = st && st.overlay.querySelector('#slideshowText');
  if (!box) return;
  box.style.opacity = '0';
  box.style.pointerEvents = 'none';
  box.style.touchAction = '';
}

// Open (true), shut (false) or flip (undefined) every collapsible on the page,
// and keep the Show all pill saying what it will do next.
function _ssTextSetAll(open) {
  const st = _slideshowState;
  const box = st && st.overlay.querySelector('#slideshowText');
  const all = box ? [...box.querySelectorAll('details')] : [];
  if (!all.length) return;
  if (open === undefined) open = all.some(d => !d.open);
  all.forEach(d => { if (open) d.setAttribute('open', ''); else d.removeAttribute('open'); });
  const btn = box.querySelector('.te-xall[data-xall-toggle]');
  const L = window._SAL_XALL_LABELS;
  if (btn && L) {
    btn.setAttribute('data-xall', open ? 'close' : 'open');
    const lab = open ? L.close : L.open;
    btn.textContent = (typeof window.T === 'function') ? window.T(lab) : lab;
  }
}

// The reader's look for a text page, scoped to #slideshowText. index.html's
// rules are scoped to G / Xs / V's own containers, so none of them reach here;
// this is vp.js _ftStyles (the same white page) restated for this layer.
function _ssTextCss() {
  if (document.getElementById('ssTextStyles')) return;
  const R = '#slideshowText ';
  const s = document.createElement('style');
  s.id = 'ssTextStyles';
  s.textContent = [
    R + 'a{color:#2563eb;}',
    R + 'summary{list-style:none;cursor:pointer;color:#2563eb;font-weight:bold;}',
    R + 'summary::-webkit-details-marker{display:none;}',
    R + 'summary::before{content:"\\25B6";display:inline-block;font-size:1.6em;line-height:0;'
      + 'vertical-align:-0.16em;margin-right:0.32em;color:#2563eb;'
      + 'text-shadow:0 0 3px rgba(255,255,255,0.95);transition:transform 0.15s ease;}',
    R + 'details[open]>summary::before{transform:rotate(90deg);}',
    R + '.te-slide[style*="color:"] summary{color:inherit;}',
    R + 'details{clear:both;overflow:hidden;}',
    R + 'details:has(> summary[style*="center"]){width:fit-content;max-width:100%;margin:8px auto;text-align:left;}',
    R + 'h1{font-size:2em;}' + R + 'h2{font-size:1.5em;}' + R + 'h3{font-size:1.25em;}',
    R + 'h4{font-size:1.1em;}' + R + 'h5{font-size:1em;}' + R + 'h6{font-size:0.9em;}',
    R + ':is(h1,h2,h3,h4,h5,h6){font-weight:bold;margin:0 0 8px;}',
    R + 'ul,' + R + 'ol{list-style:none;margin:8px 0;padding-left:0;}',
    R + 'li{list-style:none;margin:0 0 4px;}',
    R + 'hr{border:none;border-top:2px solid #4a5a7a;margin:16px 0;height:0;}',
    R + 'img,' + R + 'video,' + R + 'iframe{max-width:100%;}',
    R + 'table{border-collapse:collapse;margin:12px 0;max-width:100%;}',
    R + ':is(th,td){border:1px solid #999;padding:6px 10px;text-align:left;vertical-align:top;}',
    R + '.sal-xall-bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:0 0 18px;}',
    R + '.sal-xall-bar .te-xall[data-xall-toggle]{letter-spacing:normal;padding:5px 13px 6px;'
      + 'border-radius:999px;font-size:0.78em;font-weight:bold;opacity:0.85;}'
  ].join('');
  (document.head || document.documentElement).appendChild(s);
}

function _slideshowShowText(slide) {
  const st = _slideshowState;
  const box = st.overlay.querySelector('#slideshowText');
  if (!box || !slide.row) { slide.status = 'error'; _slideshowAdvance(+1); return; }
  st.overlay.querySelector('#slideshowStatus').style.display = 'none';
  if (slide.gpage) {
    // "G": nothing of the show's own is painted, so the grid behind shows.
    st.overlay.style.background = 'transparent';
    _ssTextHide();
  } else {
    _ssTextCss();
    if (!box._ssWired) {
      box._ssWired = true;
      // toggle doesn't bubble, but it does pass ancestors in the capture phase.
      box.addEventListener('toggle', e => {
        if (e.target.open && _ssOnText()) _slideshowPause();
      }, true);
    }
    const sh = slide.html || '';
    let xbar = '';
    if (/<details[\s>]/i.test(sh)) {
      let lbl = (window._SAL_XALL_LABELS && window._SAL_XALL_LABELS.open) || '▼▼ Show all';
      if (typeof window.T === 'function') lbl = window.T(lbl);
      xbar = '<div class="sal-xall-bar"><span class="te-xall" data-xall="open" data-xall-toggle="1">'
        + _slideshowEsc(lbl) + '</span>'
        + '<span class="te-xall" data-xall="open" title="Reveal every line">▼▼</span>'
        + '<span class="te-xall" data-xall="close" title="Hide every line">▶▶</span></div>';
    }
    box.innerHTML = '<div class="ss-text-page sal-cb-off" style="margin:auto;width:100%;max-width:960px;'
      + 'box-sizing:border-box;padding:64px 48px;font-family:sans-serif;line-height:1.45;'
      + 'overflow-wrap:break-word;">' + xbar + sh + '</div>';
    box.scrollTop = 0;
    const page = box.firstChild;
    box.style.background = '#fbfaf6';
    box.style.color = '#111';
    const ts = page.querySelector('.te-slide');
    if (ts) {
      if (ts.style.background || ts.style.backgroundColor) box.style.background = ts.style.background || ts.style.backgroundColor;
      if (ts.style.color) box.style.color = ts.style.color;
    }
    const dets = [...page.querySelectorAll('details')];
    dets.forEach(d => d.setAttribute('open', ''));
    let fs = Math.max(18, Math.min(32, Math.round(box.clientWidth / 40)));
    page.style.fontSize = fs + 'px';
    while (fs > 14 && page.scrollHeight > box.clientHeight) {
      fs -= 1;
      page.style.fontSize = fs + 'px';
    }
    dets.forEach(d => d.removeAttribute('open'));
    box.style.pointerEvents = 'auto';
    box.style.touchAction = 'pan-y';   // a long page scrolls under a finger
    box.style.transition = 'opacity ' + _ssTransSec(st) + 's';
    box.style.opacity = '1';
    if (slide.sectN > 1) {
      const sc = st.overlay.querySelector('#slideshowSect');
      sc.textContent = (slide.sect + 1) + ' / ' + slide.sectN;
      sc.style.color = box.style.color;
      sc.style.display = '';
    }
  }
  ['A', 'B'].forEach(l => {
    const im = st.overlay.querySelector('#slideshowImg' + l);
    const bg = st.overlay.querySelector('#slideshowBg' + l);
    if (im) im.style.opacity = '0';
    if (bg) bg.style.opacity = '0';
  });
  slide.status = 'ready';
  if (st.mode !== 'review') _slideshowUpdateLabel(slide);
  _slideshowUpdateDeleteBadge();
  const dwellMs = _ssDwellMs(st);
  if (!st.paused && dwellMs > 0) st.timer = setTimeout(() => _slideshowAdvance(+1), dwellMs);
}

// (dev0265) Size buckets for label/comment overlays. 'largest' = giant text
// that spans the full screen — pinned to viewport center, wraps if needed.
function _slideshowSizePx(size, kind) {
  // kind: 'label' or 'comment'. label has a slightly larger base.
  const base = kind === 'label' ? 20 : 15;
  if (size === 'small')   return base;
  if (size === 'med')     return base + 4;
  if (size === 'large')   return base + 10;
  if (size === 'largest') return 0; // sentinel: handled separately
  return 0;
}

// (dev0284) Join a row's tags into a display string. Tags are stored as an
// array (e.g. ["activity"]); tolerate a bare string too.
function _slideshowRowTag(row) {
  if (!row) return '';
  const t = row.tags;
  if (Array.isArray(t)) return t.filter(Boolean).join(', ');
  return t ? String(t) : '';
}

// (dev1248) The caption overlay = the row's ftext BEFORE the first divider (<hr>),
// as plain text with its line breaks: the comment field is retired. No divider →
// the whole ftext, cut at 500 characters so an article can't fill the screen.
// Lead directives and overlay lines never show; a quiz/card JSON has no caption.
// Parsed in a <template>, which is inert: no image in the ftext is fetched.
function _slideshowCaption(row) {
  let ft = String(row && row.ftext != null ? row.ftext : '');
  const t = ft.trim();
  if (!t || t.charAt(0) === '[' || t.charAt(0) === '{') return '';
  if (typeof window._salFtextLead === 'function') ft = window._salFtextLead(ft).html;
  if (typeof window._salStillStrip === 'function') ft = window._salStillStrip(ft);   // (dev1354)
  if (typeof window._salOvStrip === 'function') ft = window._salOvStrip(ft);
  if (typeof window._salCreditStrip === 'function') ft = window._salCreditStrip(ft);   // (dev1350) the other commands too
  // (dev1351) only a video has those: a picture's sentence may begin with "Start popup …"
  if (typeof window._salVcStrip === 'function' && /[.](mp4|mov|webm|ogv|ogg|avi|mkv|m4v)([?#]|$)/i.test(String(row.link || '').trim())) ft = window._salVcStrip(ft);
  const m = /<hr\b[^>]*>/i.exec(ft);
  const head = m ? ft.slice(0, m.index) : ft;
  const tpl = document.createElement('template');
  tpl.innerHTML = head.replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|summary|blockquote)>/gi, '$&\n');
  let text = tpl.content.textContent.split('\n')
    .map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  if (!m && text.length > 500) text = text.slice(0, 500).replace(/\s+\S*$/, '') + ' …';
  return text;
}

function _slideshowUpdateLabel(slide) {
  if (!_slideshowState) return;
  const st = _slideshowState;
  const labelEl   = st.overlay.querySelector('#slideshowLabel');
  const commentEl = st.overlay.querySelector('#slideshowComment');
  const row = slide && slide.row;
  const ls = st.settings.labelSize   || 'off';
  const cs = st.settings.commentSize || 'off';

  // (dev0967) The "+" annotation: a "+"-marked c.json collection paints the
  // row's ftext across the bottom of the window, alongside (not instead of) the
  // label/comment overlays above. Rebuilt outright per slide rather than
  // re-filled, because each row's ftext is its own HTML.
  const oldAnnot = st.overlay.querySelector('.sal-annot');
  if (oldAnnot) {
    try { if (oldAnnot._salRO) oldAnnot._salRO.disconnect(); } catch (_) {}
    oldAnnot.remove();
  }
  // (dev1137) Not on a text slide: the page already IS that ftext.
  if (row && slide.kind !== 'text' && typeof window._salAnnotMount === 'function') {
    // (dev1054) The show's pause and this slide's dwell drive a picture's
    // //N// caption windows. _ssDwellMs is 0 on hold, and grid.js falls back then.
    const annot = window._salAnnotMount(st.overlay, row, st.overlay,
      { paused: () => !!st.paused, periodMs: _ssDwellMs(st) });
    // Above the picture layers and the label/comment text, below the toasts.
    if (annot) annot.style.zIndex = '40010';
  }

  // (dev1510) Whose picture it is, small at the bottom; gone on a slide without one.
  if (typeof window._salPicCreditMount === 'function') {
    window._salPicCreditMount(st.overlay, slide && slide.kind !== 'text' ? row : null,
      { top: !!st.overlay.querySelector('.sal-annot'), bottom: 10, z: 40011 });
  }

  // (dev0284) Title/comment sources:
  //   ml.json rows → title = VidTitle, else the row's tag(s) (many rows have
  //                  no title); comment = the ftext caption (dev1248).
  //   disk files   → title = file name; comment = file path.
  let labelText = '', commentText = '';
  if (row) {
    // (dev0975) Not in Vss: tags are filing words ("myvideo, neverita-lewisii"),
    // not something to print over a picture a viewer is watching. A real
    // VidTitle still shows.
    labelText   = row.VidTitle ? String(row.VidTitle) : (st.vss ? '' : _slideshowRowTag(row));
    // (dev1248) the ftext caption; none on a text slide (the page IS that ftext)
    // (dev1260) …and none when the collection's own "+" caption (.sal-annot,
    // mounted above) already paints this ftext: two copies overlapped.
    commentText = (slide.kind === 'text' || st.overlay.querySelector('.sal-annot'))
      ? '' : _slideshowCaption(row);
  } else if (slide) {
    labelText   = slide.name ? String(slide.name) : '';
    commentText = slide.path ? String(slide.path) : '';
  }
  if (ls === 'off') labelText = '';
  if (cs === 'off') commentText = '';

  _slideshowStyleOverlayText(labelEl,   ls, 'label',   labelText);
  _slideshowStyleOverlayText(commentEl, cs, 'comment', commentText);
}

function _slideshowStyleOverlayText(el, size, kind, text) {
  if (!el) return;
  el.textContent = text;
  el.style.opacity = text ? '1' : '0';
  if (!text || size === 'off') return;
  if (size === 'largest') {
    // Full-screen overlay: centered, line-height 1.1, ~10vw font (caps at
    // ~12vh so very tall windows don't go absurd). Word-wraps inside viewport.
    Object.assign(el.style, {
      top: '0', bottom: '0', left: '0', right: '0',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      textAlign: 'center', padding: '4vw',
      fontSize: 'min(12vh, 10vw)', lineHeight: '1.1',
      fontWeight: 'bold',
      color: kind === 'label' ? '#fff' : '#ddd'
    });
  } else {
    const px = _slideshowSizePx(size, kind);
    // Restore positional defaults that 'largest' may have overridden.
    if (kind === 'label') {
      Object.assign(el.style, {
        top: '14px', bottom: '', left: '0', right: '0',
        display: '', alignItems: '', justifyContent: '',
        textAlign: 'center', padding: '0 60px',
        fontSize: px + 'px', lineHeight: '',
        fontWeight: 'bold', color: '#fff'
      });
    } else {
      Object.assign(el.style, {
        top: '', bottom: '36px', left: '0', right: '0',
        display: '', alignItems: '', justifyContent: '',
        textAlign: 'center', padding: '0 60px',
        fontSize: px + 'px', lineHeight: '',
        fontWeight: '', color: '#ddd'
      });
    }
  }
}

// (dev0284) ── Megapixel size filter ──────────────────────────────────────
// Map a filter key → [minMP, maxMP]. null = no filter ('none').
function _slideshowSizeBand(filter) {
  switch (filter) {
    case 'ge4':   return [4, Infinity];
    case 'ge3':   return [3, Infinity];
    case 'ge2':   return [2, Infinity];
    case 'ge1':   return [1, Infinity];
    case 'b0610': return [0.6, Infinity];
    case 'b0306': return [0.3, Infinity];
    case 'b0103': return [0.1, Infinity];
    default:      return null;
  }
}
// True if the slide should be shown under `filter`. Unknown/zero mp → shown
// (we never hide an image we couldn't measure).
function _slideshowSizeOk(mp, filter) {
  const band = _slideshowSizeBand(filter);
  if (!band) return true;
  if (typeof mp !== 'number' || !isFinite(mp) || mp <= 0) return true;
  return mp >= band[0] && mp <= band[1];
}

// Live re-filter when the dropdown changes. Slides already measured (mp known)
// are re-classified immediately; unmeasured ones are reset to 'pending' so the
// new band is applied lazily on their next display. The visible slide stays up
// if it still passes; otherwise we advance off it.
function _slideshowApplySizeFilterChange() {
  const st = _slideshowState;
  if (!st || !st.slides.length) return;
  const f = st.settings.imgSizeFilter;
  const cur = st.idx;
  st.slides.forEach((s, i) => {
    if (i === cur || s.status === 'error') return;
    if (typeof s.mp === 'number') {
      s.status = _slideshowSizeOk(s.mp, f) ? 'pending' : 'filtered';
    } else if (s.status === 'filtered') {
      s.status = 'pending'; // give unmeasured-but-previously-filtered another look
    }
  });
  const curSlide = (cur >= 0) ? st.slides[cur] : null;
  if (curSlide && typeof curSlide.mp === 'number' && !_slideshowSizeOk(curSlide.mp, f)) {
    curSlide.status = 'filtered';
    _slideshowAdvance(+1);
  } else if (!st.paused && _ssDwellMs(st) > 0) {
    // Keep the current slide on screen; refresh its dwell so the show flows.
    clearTimeout(st.timer);
    st.timer = setTimeout(() => _slideshowAdvance(+1), _ssDwellMs(st));
  }
  // (dev0304) Live-update review-mode tally so Unsorted image/video counts
  // reflect the new filter immediately rather than waiting for the next move.
  if (st.mode === 'review') _slideshowUpdateTally();
}

// (dev0284) ── Mark-for-delete + delete (disk sources only) ────────────────
function _slideshowIsDiskSource() {
  const st = _slideshowState;
  return !!st && (st.sourceKind === 'folder' || st.sourceKind === 'jpgs');
}

// Toggle (or force) the current slide's delete mark. forceState: true=mark,
// false=unmark, undefined=toggle. Marks are keyed by file path.
function _slideshowToggleMark(forceState) {
  const st = _slideshowState;
  if (!st || st.idx < 0) return;
  const slide = st.slides[st.idx];
  if (!slide) return;
  if (!_slideshowIsDiskSource()) {
    if (typeof toast === 'function') toast('Delete only works on Folder / Project-jpgs images.', 2400);
    return;
  }
  if (!slide.path || !slide.parentDir) {
    if (typeof toast === 'function') toast('This image has no file on disk — can’t delete.', 2400);
    return;
  }
  if (!st.marks) st.marks = new Map();
  const want = (typeof forceState === 'boolean') ? forceState : !st.marks.has(slide.path);
  if (want) st.marks.set(slide.path, { name: slide.name, parentDir: slide.parentDir });
  else      st.marks.delete(slide.path);
  _slideshowUpdateDeleteBadge();
  _slideshowSyncDeleteBtn();
}

// Show/hide the red "Marked for deletion" badge for the current slide.
function _slideshowUpdateDeleteBadge() {
  const st = _slideshowState;
  if (!st || !st.overlay) return;
  const el = st.overlay.querySelector('#slideshowDeleteBadge');
  if (!el) return;
  const slide = (st.idx >= 0) ? st.slides[st.idx] : null;
  const marked = !!(slide && slide.path && st.marks && st.marks.has(slide.path));
  el.style.opacity = marked ? '1' : '0';
}

// Update the menu's "Delete marked (N)" button (shown only on disk sources
// with ≥1 mark).
function _slideshowSyncDeleteBtn() {
  const st = _slideshowState;
  if (!st || !st.menu) return;
  const btn = st.menu.querySelector('#ssDeleteMarked');
  if (!btn) return;
  const n = st.marks ? st.marks.size : 0;
  if (_slideshowIsDiskSource() && n > 0) {
    btn.style.display = 'block';
    btn.textContent = '🗑 Delete marked (' + n + ')';
  } else {
    btn.style.display = 'none';
  }
}

// Confirmation modal listing the marked filenames before any disk write.
function _slideshowConfirmDelete() {
  const st = _slideshowState;
  if (!st || !st.marks || !st.marks.size) {
    if (typeof toast === 'function') toast('Nothing marked for deletion.', 1600);
    return;
  }
  if (!_slideshowIsDiskSource()) {
    if (typeof toast === 'function') toast('Delete only works on Folder / Project-jpgs images.', 2400);
    return;
  }
  const entries = [...st.marks.entries()]; // [path, {name, parentDir}]
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const list = entries.map(([p, m]) => '• ' + esc(m.name || p)).join('<br>');
  const wrap = document.createElement('div');
  wrap.id = 'ssDeleteModal';
  wrap.style.cssText = 'position:absolute;inset:0;z-index:' + (SLIDESHOW_MENU_Z + 10) + ';'
    + 'background:rgba(0,0,0,0.78);display:flex;align-items:center;justify-content:center;'
    + 'font-family:sans-serif;';
  wrap.innerHTML = `
    <div style="max-width:90%;max-height:80%;overflow:auto;background:#16161f;
                border:1px solid #f88;border-radius:10px;padding:18px 20px;color:#eee;
                box-shadow:0 6px 30px rgba(0,0,0,0.7);">
      <div style="font-size:17px;font-weight:bold;color:#fbb;margin-bottom:8px;">
        Delete ${entries.length} file${entries.length === 1 ? '' : 's'} permanently?</div>
      <div style="font-size:13px;color:#caa;margin-bottom:10px;">
        These are removed from disk and cannot be undone.</div>
      <div style="font-family:monospace;font-size:12px;line-height:1.55;color:#9cf;
                  margin-bottom:16px;max-height:40vh;overflow:auto;">${list}</div>
      <div style="display:flex;gap:10px;justify-content:flex-end;">
        <button id="ssDelCancel" style="padding:6px 16px;border-radius:6px;
                border:1px solid #888;background:rgba(40,40,50,0.6);color:#ccc;
                cursor:pointer;font-family:monospace;font-size:14px;">Cancel</button>
        <button id="ssDelConfirm" style="padding:6px 16px;border-radius:6px;
                border:1px solid #f55;background:rgba(110,0,0,0.6);color:#fbb;
                cursor:pointer;font-family:monospace;font-size:14px;font-weight:bold;">
          🗑 Delete</button>
      </div>
    </div>`;
  (st.overlay.parentNode || document.body).appendChild(wrap);
  wrap.addEventListener('click', e => e.stopPropagation());
  const close = () => { if (wrap.parentNode) wrap.remove(); };
  wrap.querySelector('#ssDelCancel').onclick  = e => { e.stopPropagation(); close(); };
  wrap.querySelector('#ssDelConfirm').onclick = e => { e.stopPropagation(); close(); _slideshowPerformDelete(entries); };
}

// Actually delete the marked files. Upgrades the source folder to readwrite
// (folder source is opened read-only), removeEntry()s each file, then purges
// the deleted slides from every slide array and revokes their blob URLs.
async function _slideshowPerformDelete(entries) {
  const st = _slideshowState;
  if (!st) return;
  // Ensure write permission on the source root (covers nested files derived
  // from it). The folder source is picked read-only; jpgs inherits the
  // project folder's existing readwrite grant.
  const root = st._sourceDirHandle;
  if (root) {
    try {
      if ((await root.queryPermission({ mode: 'readwrite' })) !== 'granted') {
        if ((await root.requestPermission({ mode: 'readwrite' })) !== 'granted') {
          if (typeof toast === 'function') toast('Write permission denied — nothing deleted.', 2800);
          return;
        }
      }
    } catch (_) {}
  }
  let ok = 0, fail = 0;
  const deleted = new Set();
  for (const [path, m] of entries) {
    try {
      await m.parentDir.removeEntry(m.name);
      deleted.add(path); ok++;
    } catch (e) {
      // Retry once after requesting rw on the specific parent directory.
      try {
        if ((await m.parentDir.requestPermission({ mode: 'readwrite' })) === 'granted') {
          await m.parentDir.removeEntry(m.name);
          deleted.add(path); ok++;
        } else { fail++; }
      } catch (_) { fail++; }
    }
  }
  if (!deleted.size) {
    if (typeof toast === 'function') toast('Delete failed (' + fail + ').', 2600);
    return;
  }
  // Remember the visible slide so we can keep showing it (if it survived).
  const curSlide = (st.idx >= 0) ? st.slides[st.idx] : null;
  const curUrl   = curSlide ? curSlide.url : null;
  const curGone  = !!(curSlide && deleted.has(curSlide.path));
  // Purge deleted files from every array and revoke their blob URLs once.
  const revoked = new Set();
  const purge = arr => (arr || []).filter(s => {
    if (s.path && deleted.has(s.path)) {
      if (s.url && /^blob:/.test(s.url) && !revoked.has(s.url)) {
        try { URL.revokeObjectURL(s.url); } catch (_) {}
        revoked.add(s.url);
      }
      return false;
    }
    return true;
  });
  st.slides          = purge(st.slides);
  st._allSlides      = purge(st._allSlides);
  st._inOrderSnapshot = purge(st._inOrderSnapshot);
  deleted.forEach(p => st.marks.delete(p));
  if (typeof toast === 'function') {
    toast('Deleted ' + ok + ' file' + (ok === 1 ? '' : 's')
          + (fail ? (' — ' + fail + ' failed') : '') + '.', 2400);
  }
  _slideshowSyncDeleteBtn();
  if (!st.slides.length) { slideshowClose(); return; }
  if (curGone) {
    if (st.idx >= st.slides.length) st.idx = 0;
    if (st.idx < 0) st.idx = 0;
    _slideshowShow(st.idx);
  } else if (curUrl) {
    const ni = st.slides.findIndex(s => s.url === curUrl);
    if (ni >= 0) st.idx = ni;
    _slideshowUpdateCounter();
    _slideshowUpdateDeleteBadge();
  }
}

// Step idx by `step` (+1 or -1), skipping `filtered`/`error` slides. Respects
// loop:false (stops at the ends).
function _slideshowAdvance(step) {
  if (!_slideshowState) return;
  const st = _slideshowState;
  const n = st.slides.length;
  if (!n) return;

  let next = st.idx;
  for (let tried = 0; tried < n; tried++) {
    next += step;
    if (next < 0 || next >= n) {
      if (!st.settings.loop) {
        // End of slideshow — pause, leave current slide up.
        clearTimeout(st.timer);
        if (typeof toast === 'function') toast('Slideshow ended.', 1500);
        return;
      }
      next = (next + n) % n;
    }
    const s = st.slides[next];
    if (s.status === 'filtered' || s.status === 'error') continue;
    _slideshowShow(next);
    return;
  }
  // Everything filtered/errored.
  if (typeof toast === 'function') toast('No viewable images.', 1800);
  slideshowClose();
}

// (dev0703) ── THE horizontal-swipe rule ────────────────────────────────────
// One app-wide idiom, shared with V/PM (vp.js _vpHorizSwipe):
//
//   plain swipe ←   PREVIOUS VIEW — leave the slideshow for the screen it was
//                   launched from. This is what ← means everywhere else (G, V,
//                   Ie, Xe, the Cu picker), and the slideshow was the one place
//                   that disagreed.
//   plain swipe →   next slide. "Forward" keeps its usual meaning, and it is
//                   what makes the show still navigable on a phone, where there
//                   is no Shift key to hold.
//   ⇧ swipe ←  / →  previous / next slide — paging INSIDE the show, now that the
//                   plain gestures carry the app-wide meaning.
//
// Ctrl+← is kept as an alias for the plain ← exit (dev0595 muscle memory).
// Callers gate on "not zoomed" first: while zoomed a drag is a pan, not a swipe.
function _slideshowHorizSwipe(dx, shift, ctrl) {
  const right = dx > 0;
  if (shift) { _slideshowAdvance(right ? +1 : -1); return; }
  if (right) { _slideshowAdvance(+1); return; }
  if (ctrl)  { slideshowClose(); return; }   // (dev0595) alias, same result
  slideshowClose();
}

// (dev0268) ── Pause / resume helpers ─────────────────────────────────────
// Three entry points now want to flip the paused state: the menu Pause
// button, zoom-induced auto-pause (mouse hold or pinch), and the single-
// tap-resume gesture. Centralizing keeps the button visual in sync no
// matter who triggered it.
function _slideshowPause() {
  const st = _slideshowState;
  if (!st || st.paused) return;
  st.paused = true;
  clearTimeout(st.timer);
  clearTimeout(st.delayTimer);
  _slideshowSyncPauseBtn();
}

function _slideshowResume() {
  const st = _slideshowState;
  if (!st || !st.paused) return;
  st.paused = false;
  _slideshowSyncPauseBtn();
  const dwellMs = _ssDwellMs(st);              // (dev0949) 0 = hold, no timer
  if (dwellMs > 0) st.timer = setTimeout(() => _slideshowAdvance(+1), dwellMs);
}

function _slideshowSyncPauseBtn() {
  const st = _slideshowState;
  // (dev1039) A quiet ❚❚ in the lower-left while paused, menu or no menu: the
  // ⏸/▶ button lives in a panel that is usually folded away, so a show paused
  // by a zoom (which a double-click reset does not undo) just looked stuck.
  if (st && st.overlay) {
    let mk = st.overlay.querySelector('#ssPausedMark');
    if (!mk && st.paused) {
      mk = document.createElement('div');
      mk.id = 'ssPausedMark';
      mk.textContent = '❚❚';
      mk.style.cssText = 'position:absolute;left:16px;bottom:12px;z-index:30;font-size:20px;letter-spacing:-2px;'
        + 'color:#fff;opacity:0.8;text-shadow:0 1px 4px rgba(0,0,0,0.9);pointer-events:none;';
      st.overlay.appendChild(mk);
    }
    if (mk) mk.style.display = st.paused ? 'block' : 'none';
  }
  if (!st || !st.menu) return;
  const btn = st.menu.querySelector('#ssPause');
  if (!btn) return;
  if (st.paused) {
    btn.textContent = '▶ Resume';
    btn.style.borderColor = '#fc8';
    btn.style.color = '#fc8';
    btn.style.background = 'rgba(80,40,0,0.45)';
  } else {
    btn.textContent = '⏸ Pause';
    btn.style.borderColor = '#8ef';
    btn.style.color = '#8ef';
    btn.style.background = 'rgba(0,40,80,0.45)';
  }
}

function _slideshowUpdateCounter() {
  const st = _slideshowState;
  if (!st) return;
  const el = st.overlay.querySelector('#slideshowCounter');
  if (el) el.textContent = (st.idx + 1) + ' / ' + st.slides.length;
}

// (dev0268) Apply a live Order setting change to the running slideshow
// (was: deferred to next slideshowOpen* call). Keeps the visible slide on
// screen — only the surrounding sequence rearranges. Random uses an
// in-place shuffle; In-order restores from the snapshot captured at start.
function _slideshowApplyOrderChange() {
  const st = _slideshowState;
  if (!st || !st.slides.length) return;
  const curUrl = (st.idx >= 0 && st.slides[st.idx]) ? st.slides[st.idx].url : null;
  if (st.settings.order === 'random') {
    _slideshowShuffle(st.slides);
  } else if (st._inOrderSnapshot) {
    st.slides = st._inOrderSnapshot.map(s => Object.assign({}, s, { status: 'pending' }));
  }
  // Re-locate the visible slide in the new array so the next advance
  // picks up from the right place, and mark it ready (its image is
  // already loaded into the front layer).
  if (curUrl) {
    for (let i = 0; i < st.slides.length; i++) {
      if (st.slides[i].url === curUrl) {
        st.slides[i].status = 'ready';
        st.idx = i;
        break;
      }
    }
  }
  _slideshowUpdateCounter();
}

// (dev0279) Apply a live Show ('image'|'video'|'both') change. Re-derives the
// working set from the full canonical list (_allSlides), preserving Order. If
// the currently-visible slide survives the filter it stays on screen; otherwise
// we jump to the first slide of the new set (which may launch the V player).
function _slideshowApplyShowChange() {
  const st = _slideshowState;
  if (!st) return;
  const all = st._allSlides || [];
  const filtered = _slideshowFilterByShow(all, st.settings.showMode);
  if (!filtered.length) {
    if (typeof toast === 'function') {
      toast('No ' + (st.settings.showMode === 'video' ? 'videos' : 'images')
            + ' in this slideshow.', 2000);
    }
    return; // leave the current set untouched
  }
  const curUrl = (st.idx >= 0 && st.slides[st.idx]) ? st.slides[st.idx].url : null;
  st._inOrderSnapshot = filtered.map(s => Object.assign({}, s, { status: 'pending' }));
  st.slides = (st.settings.order === 'random')
    ? _slideshowShuffle(filtered.map(s => Object.assign({}, s, { status: 'pending' })))
    : filtered.map(s => Object.assign({}, s, { status: 'pending' }));

  let newIdx = -1;
  if (curUrl) {
    for (let i = 0; i < st.slides.length; i++) {
      if (st.slides[i].url === curUrl) { newIdx = i; break; }
    }
  }
  if (newIdx >= 0) {
    // Current slide survives — keep it on screen, just re-anchor the index.
    st.slides[newIdx].status = 'ready';
    st.idx = newIdx;
    _slideshowUpdateCounter();
  } else {
    // Current slide filtered out — show the first slide of the new set.
    st.idx = -1;
    _slideshowUpdateCounter();
    _slideshowShow(0);
  }
  // (dev0304) Live-update review-mode tally so Unsorted image/video counts
  // reflect the new Show filter immediately rather than waiting for the next
  // move or play/resume.
  if (st.mode === 'review') _slideshowUpdateTally();
}

// (dev0268) Swap the active slideset to the images embedded in the current
// slide's row.ftext — but ONLY if the visible slide's URL is itself one of
// those ftext images. Link images aren't in ftext, so they can't trigger.
// Stays paused; user resumes with a tap. Silent (returns false) when not
// applicable so callers can suppress the message.
function _slideshowMaybeSwitchToFtextSet() {
  const st = _slideshowState;
  if (!st || st.idx < 0) return false;
  const slide = st.slides[st.idx];
  if (!slide || !slide.row || !slide.row.ftext) return false;
  if (st._ftextMode) return false;                  // already switched
  const urls = _slideshowExtractImgs(slide.row.ftext);
  if (!urls.length) return false;
  const inFtext = urls.indexOf(slide.url);
  if (inFtext < 0) return false;                    // current slide not part of ftext
  st._beforeFtextSlides   = st.slides;
  st._beforeFtextSnapshot = st._inOrderSnapshot;
  st._beforeFtextIdx      = st.idx;
  st._ftextMode = true;
  const newSlides = urls.map(u => ({
    url: u, row: slide.row, kind: 'image',
    status: u === slide.url ? 'ready' : 'pending'
  }));
  st.slides = newSlides;
  st._inOrderSnapshot = newSlides.map(s => Object.assign({}, s, { status: 'pending' }));
  st.idx = inFtext;
  _slideshowUpdateCounter();
  if (typeof toast === 'function') {
    toast('Slideset → ' + urls.length + ' image' + (urls.length === 1 ? '' : 's')
          + ' from this slide. Tap to play.', 2400);
  }
  return true;
}

// (dev0268) Counterpart to the switch above — gesture down restores the
// slideset that was active before the ftext switch.
function _slideshowMaybeRestoreOriginalSet() {
  const st = _slideshowState;
  if (!st || !st._ftextMode || !st._beforeFtextSlides) return false;
  const curUrl = (st.idx >= 0 && st.slides[st.idx]) ? st.slides[st.idx].url : null;
  st.slides = st._beforeFtextSlides;
  st._inOrderSnapshot = st._beforeFtextSnapshot;
  st._beforeFtextSlides = null;
  st._beforeFtextSnapshot = null;
  st._ftextMode = false;
  let newIdx = -1;
  if (curUrl) {
    for (let i = 0; i < st.slides.length; i++) {
      if (st.slides[i].url === curUrl) { newIdx = i; break; }
    }
  }
  st.idx = newIdx >= 0 ? newIdx : Math.max(0, st._beforeFtextIdx || 0);
  st._beforeFtextIdx = -1;
  if (newIdx >= 0) st.slides[newIdx].status = 'ready';
  _slideshowUpdateCounter();
  if (typeof toast === 'function') toast('Returned to original slideset. Tap to play.', 2000);
  return true;
}

// ── (dev0988) OVERVIEW — Ctrl+Z ──────────────────────────────────────────────
// Vss puts one picture over the whole window, so mid-run there is no way to see
// where you are or to reach a particular cell without Esc'ing back to G and
// launching the show again. The overview is that missing map: every slide of
// the run as a numbered tile, the current one ringed, click one to jump there.
//
// The numbers are PAGE numbers — the slide's place in the canonical in-order
// list, which walks the grid left to right and then down the next row, and is
// the same number a `?c=NAME&p=N` link carries. Tile ORDER follows the run, so
// on a shuffled show the numbers are deliberately out of sequence: they answer
// "which cell is this" rather than "how far along am I", and the counter in the
// header answers the second question.
const SLIDESHOW_OVER_Z = 43000;   // over the menu (42000) and a video lift (41000)

// 1-based page of a slide — its position in the in-order snapshot. Matched on
// url+cell rather than by reference because every list in the state is a fresh
// copy of the slide objects (see _slideshowStart). 0 = not found.
function _ssPageOf(slide) {
  const st = _slideshowState;
  if (!st || !slide) return 0;
  const list = st._inOrderSnapshot || [];
  const i = list.findIndex(s => s.url === slide.url && (s.cell || '') === (slide.cell || '')
    && (s.sect || 0) === (slide.sect || 0));   // (dev1138) a text cell's pages share url+cell
  return i + 1;
}

// The shareable link to one page of the grid being played. Always the PUBLIC
// site: a localhost link is no use to the person you are sending it to, and
// this button only exists in dev mode anyway.
function _ssPageLink(page) {
  const cfg = window._gridActiveConfig;
  const name = (cfg && cfg.gname) || window._gridName || '';
  if (!name || !page) return '';
  return 'https://sealifeandmore.com/?c=' + encodeURIComponent(name) + '&p=' + page;
}

// One tile's picture. Stills show themselves; a video shows whatever poster we
// can get without loading the video — YouTube's thumbnail endpoint, Vimeo's
// oEmbed (async, so the tile fills in when it lands), a disk/R2 file's own
// first frame via preload=metadata. Anything left (Instagram, TikTok) gets a
// plain ▶ card rather than an empty hole.
function _ssOverThumb(slide) {
  const box = document.createElement('div');
  box.style.cssText = 'position:absolute;inset:0;background:#111;overflow:hidden;';
  const imgCss = 'width:100%;height:100%;object-fit:cover;display:block;';
  const url = slide.url || '';
  const mkImg = (src) => {
    const im = document.createElement('img');
    im.src = src; im.alt = ''; im.loading = 'lazy'; im.style.cssText = imgCss;
    box.appendChild(im);
    return im;
  };
  if (slide.kind === 'text') {
    // (dev1137) A text slide's tile is the start of its words on paper.
    // (dev1138) …of its own section; a "G" page says so.
    const tx = document.createElement('div');
    tx.textContent = slide.gpage ? 'G — the grid'
      : String(slide.html || (slide.row && slide.row.ftext) || '').replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
    tx.style.cssText = 'position:absolute;inset:0;padding:6px;background:#fbfaf6;color:#222;'
      + 'font:11px/1.3 sans-serif;overflow:hidden;';
    box.appendChild(tx);
    return box;
  }
  if (slide.kind !== 'video') { mkImg(url); return box; }

  const ytId = (typeof window.getYouTubeId === 'function')
    ? window.getYouTubeId(url)
    : ((url.match(/(?:youtu\.be\/|shorts\/|[?&]v=)([A-Za-z0-9_-]{11})/) || [])[1] || '');
  if (ytId) {
    mkImg('https://img.youtube.com/vi/' + ytId + '/mqdefault.jpg');
  } else if (/vimeo\.com/i.test(url) && typeof fetchVimeoThumb === 'function') {
    const ph = mkImg('');
    fetchVimeoThumb(url, (src) => { if (ph.isConnected) ph.src = src; });
  } else if (_slideshowIsDirectVideoLink(url)) {
    const v = document.createElement('video');
    v.src = url + '#t=0.1';
    v.preload = 'metadata'; v.muted = true; v.playsInline = true;
    v.style.cssText = imgCss;
    box.appendChild(v);
  } else {
    box.style.background = '#1a2030';
  }
  const play = document.createElement('div');
  play.textContent = '▶';
  play.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;'
    + 'justify-content:center;font-size:26px;color:rgba(255,255,255,0.85);'
    + 'text-shadow:0 2px 8px #000;pointer-events:none;';
  box.appendChild(play);
  return box;
}

function _ssOverviewOpen() {
  const st = _slideshowState;
  if (!st || st._overlayOver) return;
  // Hold the show while the map is up — an auto-advance behind the overview
  // would leave the ring pointing at a picture that is no longer on screen.
  st._overResume = !st.paused;
  if (st._overResume) _slideshowPause();

  const over = document.createElement('div');
  over.id = 'ssOverview';
  over.style.cssText = 'position:fixed;inset:0;z-index:' + SLIDESHOW_OVER_Z + ';'
    + 'background:rgba(6,8,14,0.96);display:flex;flex-direction:column;'
    + 'font-family:sans-serif;touch-action:pan-y;';

  const head = document.createElement('div');
  head.style.cssText = 'flex:0 0 auto;display:flex;align-items:center;gap:14px;'
    + 'padding:10px 14px;border-bottom:1px solid rgba(255,255,255,0.15);color:#cde;'
    + 'font-size:13px;font-family:monospace;';
  head.innerHTML = '<span style="font-weight:bold;">Overview</span>'
    + '<span id="ssOverCount"></span>'
    + '<span style="opacity:0.6;">click a picture to go there · Esc or Ctrl+Z closes</span>';
  const closeBtn = document.createElement('button');
  closeBtn.textContent = '✕';
  closeBtn.title = 'Close (Esc)';
  closeBtn.style.cssText = 'margin-left:auto;width:32px;height:32px;border-radius:6px;'
    + 'border:1px solid rgba(255,255,255,0.35);background:rgba(0,0,0,0.55);color:#fff;'
    + 'font-size:16px;cursor:pointer;padding:0;';
  closeBtn.addEventListener('click', (e) => { e.stopPropagation(); _ssOverviewClose(); });
  head.appendChild(closeBtn);
  over.appendChild(head);

  const body = document.createElement('div');
  body.style.cssText = 'flex:1 1 auto;overflow-y:auto;overflow-x:hidden;padding:14px;'
    + 'display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px;'
    + 'align-content:start;';
  over.appendChild(body);

  const isDev = !(typeof _isUserMode === 'function' && _isUserMode());
  let shown = 0, current = null;
  st.slides.forEach((slide, i) => {
    if (slide.status === 'filtered') return;
    shown++;
    const page = _ssPageOf(slide);
    const tile = document.createElement('div');
    const isCur = (i === st.idx);
    if (isCur) current = tile;
    tile.style.cssText = 'position:relative;aspect-ratio:4/3;border-radius:7px;'
      + 'overflow:hidden;cursor:pointer;background:#111;'
      + 'border:2px solid ' + (isCur ? '#6af' : 'rgba(255,255,255,0.14)') + ';'
      + (isCur ? 'box-shadow:0 0 0 3px rgba(102,170,255,0.35);' : '');
    tile.appendChild(_ssOverThumb(slide));

    const badge = document.createElement('div');
    badge.textContent = page ? String(page) : '·';
    badge.style.cssText = 'position:absolute;top:0;left:0;min-width:24px;padding:2px 6px;'
      + 'background:rgba(0,0,0,0.72);color:#fff;font-family:monospace;font-size:12px;'
      + 'border-bottom-right-radius:6px;pointer-events:none;';
    tile.appendChild(badge);

    const cellTxt = slide.cell || '';
    const row = slide.row;
    const title = (row && (row.VidTitle || _slideshowRowTag(row))) || '';
    if (cellTxt || title) {
      const cap = document.createElement('div');
      cap.textContent = cellTxt ? (cellTxt + (title ? ' · ' + title : '')) : title;
      cap.style.cssText = 'position:absolute;left:0;right:0;bottom:0;padding:3px 6px;'
        + 'background:rgba(0,0,0,0.66);color:#dde;font-size:11px;white-space:nowrap;'
        + 'overflow:hidden;text-overflow:ellipsis;pointer-events:none;';
      tile.appendChild(cap);
    }

    if (isDev && page) {
      const link = document.createElement('button');
      link.textContent = '🔗';
      link.title = 'Copy a link to page ' + page + ' on sealifeandmore.com';
      link.style.cssText = 'position:absolute;top:3px;right:3px;width:24px;height:24px;'
        + 'border-radius:5px;border:1px solid rgba(255,255,255,0.3);'
        + 'background:rgba(0,0,0,0.6);color:#fff;font-size:12px;cursor:pointer;padding:0;';
      link.addEventListener('click', (e) => {
        e.stopPropagation();
        const u = _ssPageLink(page);
        if (!u) { if (typeof toast === 'function') toast('This show has no c.json grid to link to', 2200); return; }
        const done = () => { if (typeof toast === 'function') toast('Copied:\n' + u, 2600); };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(u).then(done, () => { if (typeof toast === 'function') toast(u, 4000); });
        } else { if (typeof toast === 'function') toast(u, 4000); }
      });
      tile.appendChild(link);
    }

    tile.addEventListener('click', () => {
      _ssOverviewClose({ keepPaused: true });
      _slideshowShow(i);
    });
    body.appendChild(tile);
  });

  const cnt = head.querySelector('#ssOverCount');
  if (cnt) cnt.textContent = (st.idx + 1) + ' / ' + shown;

  const parent = document.getElementById('rotateWrap') || document.body;
  parent.appendChild(over);
  st._overlayOver = over;
  if (current) { try { current.scrollIntoView({ block: 'center' }); } catch (_) {} }
}

function _ssOverviewClose(opts) {
  const st = _slideshowState;
  if (!st || !st._overlayOver) return;
  try { st._overlayOver.remove(); } catch (_) {}
  st._overlayOver = null;
  // A jump re-arms its own dwell timer inside _slideshowShow, so resuming here
  // as well would run two timers at once against the same show.
  if (st._overResume && !(opts && opts.keepPaused)) _slideshowResume();
  else if (st._overResume && opts && opts.keepPaused) st.paused = false;
  st._overResume = false;
}

window._ssOverviewToggle = function () {
  const st = _slideshowState;
  if (!st) return;
  if (st._overlayOver) _ssOverviewClose();
  else _ssOverviewOpen();
};

function slideshowClose() {
  if (!_slideshowState) return;
  _ssOverviewClose({ keepPaused: true });   // (dev0988) never outlive the show
  clearTimeout(_slideshowState.timer);
  clearTimeout(_slideshowState.delayTimer); // (zip0239) cancel any queued zoom
  clearTimeout(_slideshowState._videoCapTimer); // (dev0557) Both-ShortVid cap
  // (dev0279) Stop watching the V player and undo our z-index lift if a video
  // hand-off was in flight when the show was closed.
  if (_slideshowState._vpObserver) {
    try { _slideshowState._vpObserver.disconnect(); } catch (_) {}
    _slideshowState._vpObserver = null;
  }
  // (dev0281) If a video was playing, the observer is now disconnected, so
  // close the V player ourselves and undo the z-index lift. (Closing from the
  // always-on-top menu's ✕ must tear down both layers.)
  const _fs = document.getElementById('gridFullscreen');
  if (_fs && _slideshowState._videoActive) {
    _fs.style.zIndex = _slideshowState._prevFsZ || '';
    if (typeof vpClose === 'function') vpClose();
  }
  document.removeEventListener('keydown', _slideshowKey, true);
  // (dev0281) Menu + stub are siblings of the overlay now — remove explicitly.
  if (_slideshowState.menu && _slideshowState.menu.parentNode) _slideshowState.menu.remove();
  if (_slideshowState.collapsedStub && _slideshowState.collapsedStub.parentNode) _slideshowState.collapsedStub.remove();
  // (dev0949) The Vss chrome are siblings of the overlay too — same reason,
  // same need to be removed by hand.
  _ssVssRemoveChrome();
  // (dev0284) Drop any open delete-confirmation modal (also a sibling).
  const _delModal = document.getElementById('ssDeleteModal');
  if (_delModal && _delModal.parentNode) _delModal.remove();
  // (dev0302) Review-mode tally + filename overlay are siblings of the overlay
  // (so they paint above V's z=41000). Remove explicitly here.
  ['slideshowTally', 'slideshowReviewInfo'].forEach(id => {
    const el = document.getElementById(id);
    if (el && el.parentNode) el.remove();
  });
  if (_slideshowState.overlay && _slideshowState.overlay.parentNode) {
    _slideshowState.overlay.remove();
  }
  _slideshowState = null;
  // (dev1476) No slide is coming up any more: close the frames warming up.
  if (window.salWarmFreezeSet) window.salWarmFreezeSet([]);
}

// ── Settings menu ───────────────────────────────────────────────────────────

function _slideshowOpenMenu() {
  if (!_slideshowState || _slideshowState.menu) return;
  const settings = _slideshowState.settings;

  // (zip0239) On cellphone/mobile, reduce font sizes by 1 px so the menu
  // takes less vertical room and feels less heavy on small screens.
  const mobile = (typeof _isMobileDevice === 'function') ? _isMobileDevice() : false;
  const baseFs = mobile ? 11 : 13;
  const bigFs  = mobile ? 12 : 14;
  const pad    = mobile ? '10px 12px' : '12px 14px';

  const menu = document.createElement('div');
  menu.id = 'slideshowMenu';
  // (zip0236) Positioned on the right side, vertically centered. Narrower
  // than before so it doesn't block the image. Hugs the right edge with a
  // small gap so the ⚙ gear button (top-right) stays tappable.
  menu.style.cssText = [
    'position:absolute', 'right:16px',
    // (dev0360) On phones the vertically-centered menu overflowed the bottom of
    // the screen (its lower rows were unreachable). Anchor it to the TOP and let
    // it scroll. Desktop keeps the centered placement (shifted 80px below mid so
    // it doesn't crowd the top-right tally card in review mode).
    mobile ? 'top:8px'        : 'top:calc(50% + 80px)',
    mobile ? 'transform:none' : 'transform:translateY(-50%)',
    mobile ? 'max-height:calc(100vh - 16px)' : '',
    mobile ? 'overflow-y:auto' : '',
    'background:rgba(14,14,28,0.94)',
    'border:1px solid #4af', 'border-radius:10px',
    'padding:' + pad, 'min-width:200px', 'max-width:240px',
    'color:#eee', 'font-family:monospace', 'font-size:' + baseFs + 'px',
    'box-shadow:0 8px 32px rgba(0,0,0,0.9)',
    'z-index:' + SLIDESHOW_MENU_Z
  ].filter(Boolean).join(';') + ';';

  menu.innerHTML = _slideshowMenuHtml(settings, baseFs, bigFs);
  // (dev0281) Mount as a SIBLING of the overlay (in its parent) so it can paint
  // above the video layer, which lives outside the overlay's stacking context.
  (_slideshowState.overlay.parentNode || document.body).appendChild(menu);
  _slideshowState.menu = menu;

  _slideshowWireMenu(menu);
}

function _slideshowCloseMenu() {
  if (!_slideshowState || !_slideshowState.menu) return;
  _slideshowState.menu.remove();
  _slideshowState.menu = null;
}

// Collapse the menu in place: hide every row except the collapse button itself
// (which lives in the first-row Start+collapse flex). Tapping the button again
// (now showing "+") restores. Original sizing is stashed in dataset and put
// back on expand.
// (dev0265) Collapse to a "+" stub; expand by tearing down and rebuilding the
// menu from the current settings. The rebuild guarantees that any new rows
// (Close, Order, page-2 controls, pager) appear on re-expand — the previous
// just-hide-children approach was prone to stale state on mobile pagination.
function _slideshowToggleCollapse() {
  if (!_slideshowState) return;
  const st = _slideshowState;
  if (st.menuCollapsed) {
    st.menuCollapsed = false;
    if (st.collapsedStub && st.collapsedStub.parentNode) st.collapsedStub.remove();
    st.collapsedStub = null;
    if (st.vss) _ssVssShowDurBox(false);   // (dev0949) the box makes room
    _slideshowOpenMenu();
    return;
  }
  // Collapse: drop the menu entirely, leave a small "+" button in its place.
  st.menuCollapsed = true;
  if (st.menu && st.menu.parentNode) st.menu.remove();
  st.menu = null;
  // (dev0949) In Vss the [N] box IS the collapsed stub — it was never removed,
  // only hidden while the panel stood over it. A second "+" beside it would be
  // two ways to reopen the same panel, one of them unexplained.
  if (st.vss) { _ssVssShowDurBox(true); return; }
  const stub = document.createElement('button');
  stub.id = 'slideshowMenuStub';
  stub.title = 'Expand settings';
  stub.textContent = '+';
  stub.style.cssText = [
    'position:absolute', 'right:16px', 'top:50%',
    'transform:translateY(-50%)',
    'background:rgba(0,0,0,0.55)', 'color:#aaa',
    'border:1px solid rgba(255,255,255,0.35)', 'border-radius:6px',
    'padding:4px 9px', 'font-family:monospace', 'font-size:16px',
    'cursor:pointer', 'z-index:' + SLIDESHOW_MENU_Z, 'line-height:1'
  ].join(';') + ';';
  stub.onclick = e => { e.stopPropagation(); _slideshowToggleCollapse(); };
  // (dev0281) Sibling of the overlay (see _slideshowOpenMenu) so the collapsed
  // "+" stays tappable over a playing video too.
  (st.overlay.parentNode || document.body).appendChild(stub);
  st.collapsedStub = stub;
}

// (dev0949) ══ Vss CHROME ═══════════════════════════════════════════════════
// Four things floating over the picture, and nothing else:
//
//   ⟵  bottom left    previous cell        ⟶  bottom right   next cell
//   ⟸  left, mid      back to the grid     [N] right, mid    the dwell
//
// All four are SIBLINGS of #slideshowOverlay, not children of it — the same
// rule the settings menu has followed since dev0281. A child of the z-40000
// overlay can never paint above the z-41000 video layer, because a stacking
// context confines its descendants; a sibling at z-42000 can, and these have
// to stay reachable over a playing video as much as over a still.
//
// Being outside the overlay also keeps them clear of its gesture handlers: the
// swipe/tap/wheel listeners are bound to the overlay itself, so a press on the
// chrome is simply not an event any of them ever sees.
const SS_VSS_IDS = ['ssVssPrev', 'ssVssNext', 'ssVssBack', 'ssVssDurBox', 'ssVssDurMenu'];

// The dwell ladder the [N] box walks. 0 is the bottom rung and the one that
// means something different in kind — the "quantum change" — so it is where
// wheeling down lands and stops, never a step short of it.
const SS_DUR_LADDER = [0, 1, 2, 3, 4, 5, 7, 10, 15, 20, 30, 45, 60];

function _ssVssBuildChrome() {
  const st = _slideshowState;
  if (!st || !st.overlay) return;
  const parent = st.overlay.parentNode || document.body;
  const mobile = (typeof _isMobileDevice === 'function') ? _isMobileDevice() : false;

  const mkArrow = function (id, glyph, place, size, weight, title, onTap) {
    const b = document.createElement('button');
    b.id = id;
    b.title = title;
    b.textContent = glyph;
    b.style.cssText = 'position:absolute;' + place + ';'
      + 'background:transparent;border:none;padding:8px 14px;'
      + 'color:rgba(255,255,255,0.85);text-shadow:0 2px 12px rgba(0,0,0,0.9),0 0 3px rgba(0,0,0,0.9);'
      + 'font-family:monospace;font-size:' + size + 'px;font-weight:' + weight + ';'
      + 'line-height:1;cursor:pointer;touch-action:manipulation;'
      + '-webkit-tap-highlight-color:transparent;'
      + 'transition:color 0.15s;z-index:' + SLIDESHOW_MENU_Z + ';';
    // (dev0974) 0.40 → 0.85 at rest: at 40% they were hard to find on a bright
    // picture. Hover still goes to full white.
    b.addEventListener('mouseenter', function () { b.style.color = '#fff'; });
    b.addEventListener('mouseleave', function () { b.style.color = 'rgba(255,255,255,0.85)'; });
    b.addEventListener('click', function (e) { e.stopPropagation(); onTap(); });
    parent.appendChild(b);
    return b;
  };

  // (dev0950) Off the very bottom edge. Down there they overlapped the video's
  // seek strip — and, because the chrome sits at z-42000 and the strip at
  // z-60 inside the player, the NEXT arrow was lying on top of the mute
  // button: a press meant to mute stepped the show instead.
  // (dev0974) About 20% larger than dev0950's 34 / 42, and brighter (mkArrow).
  const aSize = mobile ? 40 : 50;
  const aBot  = mobile ? 36 : 44;
  mkArrow('ssVssPrev', '⟵', 'left:4px;bottom:' + aBot + 'px', aSize, 'normal',
          'Previous cell', function () { _ssVssStep(-1); });
  mkArrow('ssVssNext', '⟶', 'right:4px;bottom:' + aBot + 'px', aSize, 'normal',
          'Next cell', function () { _ssVssStep(+1); });
  // Thicker, and at eye level rather than in a corner: leaving is a different
  // kind of move from stepping, and should not be a near-miss of one.
  mkArrow('ssVssBack', '⟸', 'left:0;top:50%;transform:translateY(-50%)',
          mobile ? 48 : 60, 'bold', 'Back to the grid (Esc)',
          function () {
            // (dev1258) A show opened from slam.com/play goes back to that list.
            if (typeof window._salBackToPlay === 'function' && window._salBackToPlay()) return;
            slideshowClose();
          });

  // ── the [N] box ───────────────────────────────────────────────────────────
  // Three gestures on one small target, which is what lets the whole settings
  // panel fold away behind it:
  //   wheel (desktop)  walk the ladder, down to the 0 that means hold
  //   press            the seconds list
  //   hold             the full settings panel, back in its old place
  const box = document.createElement('div');
  box.id = 'ssVssDurBox';
  box.style.cssText = 'position:absolute;right:12px;top:50%;'
    + 'transform:translateY(-50%);z-index:' + SLIDESHOW_MENU_Z + ';'
    + 'background:rgba(0,0,0,0.45);border:1px solid rgba(255,255,255,0.30);'
    + 'border-radius:8px;padding:3px;touch-action:none;'
    + 'user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;';

  const btn = document.createElement('button');
  btn.id = 'ssVssDur';
  btn.style.cssText = 'display:block;background:transparent;border:none;'
    + 'color:#cfe6ff;font-family:monospace;font-size:17px;line-height:1;'
    + 'min-width:28px;padding:6px 5px;cursor:pointer;'
    + 'text-shadow:0 1px 6px rgba(0,0,0,0.9);touch-action:none;'
    + '-webkit-tap-highlight-color:transparent;';
  box.appendChild(btn);
  parent.appendChild(box);

  box.addEventListener('wheel', function (e) {
    e.preventDefault();
    e.stopPropagation();
    _ssStepDwell(e.deltaY < 0 ? +1 : -1);
  }, { passive: false });

  // A long press on a touch screen raises the OS callout / context menu unless
  // it is refused; on desktop the same handler refuses the right-click menu.
  box.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  let holdTimer = null, heldFired = false;
  const clearHold = function () {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
  };
  btn.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    e.stopPropagation();
    heldFired = false;
    clearHold();
    holdTimer = setTimeout(function () {
      holdTimer = null;
      heldFired = true;
      _ssVssDurMenuClose();
      _ssVssExpandPanel();
    }, 500);
  });
  btn.addEventListener('pointerup', function (e) {
    e.preventDefault();
    e.stopPropagation();
    clearHold();
    if (!heldFired) _ssVssDurMenuToggle();
  });
  btn.addEventListener('pointercancel', function () { clearHold(); });
  btn.addEventListener('pointerleave', function () { clearHold(); });

  // The counter would sit under the next arrow, where it has always lived, so
  // in Vss it moves to the middle of the bottom edge.
  const counter = st.overlay.querySelector('#slideshowCounter');
  if (counter) {
    counter.style.right = 'auto';
    counter.style.left = '50%';
    counter.style.transform = 'translateX(-50%)';
  }

  _ssVssSyncDur();
}

// (dev0949) Step the show, from a control that may be sitting over a PLAYING
// VIDEO. Calling _slideshowAdvance there would mount a second V under the
// first; the established route is the one the swipe gesture already uses —
// aim the close (_closeDir), close V, and let the close observer do the
// advance in that direction (see _slideshowAfterVideoClose).
function _ssVssStep(dir) {
  const st = _slideshowState;
  if (!st) return;
  if (st._videoActive && typeof vpClose === 'function') {
    st._closeDir = (dir < 0) ? -1 : 1;
    vpClose();
    return;
  }
  _slideshowAdvance(dir);
}

// The number on the box, and its explanation. One place, because three paths
// change the dwell: the wheel, the seconds list, and the settings panel's own
// field once it has been held open.
function _ssVssSyncDur() {
  const st = _slideshowState;
  const btn = document.getElementById('ssVssDur');
  if (!st || !btn) return;
  const v = Number(st.settings.slideSec) || 0;
  btn.textContent = (v > 0 && v < 1) ? String(v) : String(Math.round(v));
  const how = '  ·  wheel to change · press for the list · hold for all settings';
  btn.title = (v > 0)
    ? (v + 's per picture' + how)
    : ('Hold: each picture stays until you move on, each video plays to its end' + how);
}

function _ssVssShowDurBox(on) {
  const box = document.getElementById('ssVssDurBox');
  if (box) box.style.display = on ? 'block' : 'none';
  if (!on) _ssVssDurMenuClose();
}

function _ssVssRemoveChrome() {
  SS_VSS_IDS.forEach(function (id) {
    const el = document.getElementById(id);
    if (el && el.parentNode) el.remove();
  });
  if (_ssVssDocCloser) {
    document.removeEventListener('pointerdown', _ssVssDocCloser, true);
    _ssVssDocCloser = null;
  }
}

// ── the dwell itself ────────────────────────────────────────────────────────
function _ssSetDwell(sec) {
  const st = _slideshowState;
  if (!st) return;
  st.settings.slideSec = sec;
  _slideshowSaveSettings(st.settings);
  _ssVssSyncDur();
  // The panel may be open over the box (held), so keep its field honest.
  if (st.menu) {
    const f = st.menu.querySelector('#ssSlideSec');
    if (f) f.value = sec;
  }
  // Re-armed from NOW rather than at the next advance: the whole point of
  // reaching for this box mid-show is to change what the picture in front of
  // you is doing. A video slide is left alone — it owns its own timing.
  // (dev0971) Through _ssDwellMs, so a picture timed by its own row keeps its
  // own seconds when the box changes the rest of the show.
  clearTimeout(st.timer);
  const ms = _ssDwellMs(st);
  // (dev1260) Not while the picture is still loading: its onload arms the
  // timer, and arming here too left two timers (a skipped slide).
  const cur = st.slides && st.slides[st.idx];
  const loading = cur && cur.kind === 'image' && cur.status === 'loading';
  if (!st.paused && !st._videoActive && !loading && ms > 0) {
    st.timer = setTimeout(function () { _slideshowAdvance(+1); }, ms);
  }
}

function _ssStepDwell(dir) {
  const st = _slideshowState;
  if (!st) return;
  const cur = Number(st.settings.slideSec) || 0;
  // Nearest rung, so a value typed into the settings panel (0.5, 8, 12) joins
  // the ladder where it belongs instead of snapping to the bottom of it.
  let i = 0, best = Infinity;
  SS_DUR_LADDER.forEach(function (v, n) {
    const d = Math.abs(v - cur);
    if (d < best) { best = d; i = n; }
  });
  const next = Math.max(0, Math.min(SS_DUR_LADDER.length - 1, i + dir));
  if (SS_DUR_LADDER[next] === cur) return;
  _ssSetDwell(SS_DUR_LADDER[next]);
}

// ── the seconds list ────────────────────────────────────────────────────────
let _ssVssDocCloser = null;

function _ssVssDurMenuClose() {
  const m = document.getElementById('ssVssDurMenu');
  if (m && m.parentNode) m.remove();
  if (_ssVssDocCloser) {
    document.removeEventListener('pointerdown', _ssVssDocCloser, true);
    _ssVssDocCloser = null;
  }
}

function _ssVssDurMenuToggle() {
  if (document.getElementById('ssVssDurMenu')) { _ssVssDurMenuClose(); return; }
  const st = _slideshowState;
  const box = document.getElementById('ssVssDurBox');
  if (!st || !box) return;
  const cur = Number(st.settings.slideSec) || 0;

  const m = document.createElement('div');
  m.id = 'ssVssDurMenu';
  m.style.cssText = 'position:absolute;right:52px;top:50%;'
    + 'transform:translateY(-50%);z-index:' + SLIDESHOW_MENU_Z + ';'
    + 'background:rgba(14,14,28,0.95);border:1px solid #4af;border-radius:9px;'
    + 'padding:5px;max-height:min(78vh,420px);overflow-y:auto;'
    + 'box-shadow:0 8px 32px rgba(0,0,0,0.9);font-family:monospace;font-size:13px;';

  SS_DUR_LADDER.forEach(function (v) {
    const o = document.createElement('button');
    o.textContent = (v === 0) ? '0  hold' : (v + ' s');
    o.style.cssText = 'display:block;width:100%;text-align:left;'
      + 'background:' + (v === cur ? 'rgba(0,80,160,0.65)' : 'transparent') + ';'
      + 'border:none;border-radius:5px;color:' + (v === cur ? '#fff' : '#cde') + ';'
      + 'font-family:monospace;font-size:13px;padding:6px 12px;cursor:pointer;'
      + 'white-space:nowrap;';
    o.addEventListener('mouseenter', function () {
      if (v !== cur) o.style.background = 'rgba(255,255,255,0.10)';
    });
    o.addEventListener('mouseleave', function () {
      if (v !== cur) o.style.background = 'transparent';
    });
    o.addEventListener('click', function (e) {
      e.stopPropagation();
      _ssSetDwell(v);
      _ssVssDurMenuClose();
    });
    m.appendChild(o);
  });

  (box.parentNode || document.body).appendChild(m);

  // Anywhere else dismisses it — including the picture, which is the obvious
  // place to press when you have changed your mind. Capture phase so it lands
  // before the overlay's own tap/swipe handling; armed on the next tick so the
  // press that opened it doesn't close it again on the way back up.
  _ssVssDocCloser = function (e) {
    if (e.target.closest && (e.target.closest('#ssVssDurMenu') ||
                             e.target.closest('#ssVssDurBox'))) return;
    _ssVssDurMenuClose();
  };
  setTimeout(function () {
    if (_ssVssDocCloser) document.addEventListener('pointerdown', _ssVssDocCloser, true);
  }, 0);
}

// A hold on the box is the way back to everything the panel still carries —
// order, blur, labels, the size filter, the source picker. It opens exactly
// where it has always opened; the box steps aside for as long as it is up.
function _ssVssExpandPanel() {
  const st = _slideshowState;
  if (!st || st.menu) return;
  st.menuCollapsed = false;
  _ssVssShowDurBox(false);
  _slideshowOpenMenu();
}

// (dev0265) Reusable size dropdown for Title/Comment overlays.
function _slideshowSizeSelect(id, cur, selCSS) {
  const opts = ['off','small','med','large','largest'];
  return '<select id="' + id + '" style="' + selCSS + '">' +
    opts.map(o => '<option value="' + o + '"' + (cur === o ? ' selected' : '') + '>' + o + '</option>').join('') +
    '</select>';
}

// (dev0279) Show dropdown — which media kinds appear in the slideshow.
function _slideshowShowSelect(id, cur, selCSS) {
  const opts = [['image','Image only'],['video','Video only'],['both','Both'],
                ['bothshort','Both-ShortVid']];
  return '<select id="' + id + '" style="' + selCSS + '">' +
    opts.map(o => '<option value="' + o[0] + '"' + (cur === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') +
    '</select>';
}

// (dev0284) ImageSizeFilter dropdown — restrict the show to a megapixel band.
function _slideshowSizeFilterSelect(id, cur, selCSS) {
  const opts = [
    ['none',  'None'],
    ['ge4',   '≥ 4 MP'],
    ['ge3',   '≥ 3 MP'],
    ['ge2',   '≥ 2 MP'],
    ['ge1',   '≥ 1 MP'],
    ['b0610', '≥ .6 MP'],
    ['b0306', '≥ .3 MP'],
    ['b0103', '≥ .1 MP']
  ];
  return '<select id="' + id + '" style="' + selCSS + '">' +
    opts.map(o => '<option value="' + o[0] + '"' + (cur === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') +
    '</select>';
}

function _slideshowMenuHtml(s, baseFs, bigFs) {
  baseFs = baseFs || 13;
  bigFs  = bigFs  || 14;

  const rowCSS  = 'display:flex;align-items:center;justify-content:space-between;'
                + 'padding:4px 0;border-bottom:1px solid rgba(255,255,255,0.06);'
                + 'gap:8px;';
  // (dev0595) Wider box + a little left-shift of the centered text so the
  // native up/down spinner no longer sits on top of the digits.
  const numCSS  = 'width:64px;padding:3px 16px 3px 6px;font-family:monospace;font-size:' + baseFs + 'px;'
                + 'background:#0a0a1a;border:1px solid #4af;color:#fff;border-radius:4px;'
                + 'text-align:center;outline:none;';
  const selCSS  = 'padding:3px 6px;font-family:monospace;font-size:' + baseFs + 'px;'
                + 'background:#0a0a1a;border:1px solid #4af;color:#fff;border-radius:4px;'
                + 'outline:none;cursor:pointer;';
  const togCSS  = (on) => 'padding:3px 12px;border-radius:5px;cursor:pointer;'
                + 'font-family:monospace;font-size:' + baseFs + 'px;font-weight:bold;border:1px solid;'
                + (on ? 'border-color:#5f5;color:#afa;background:rgba(0,80,0,0.4);'
                      : 'border-color:#666;color:#888;background:rgba(40,40,50,0.4);');
  // (dev0361) Bottom page tabs (mobile). Active state is applied in the wiring.
  const tabCSS  = 'flex:1;padding:5px 0;border-radius:5px;cursor:pointer;'
                + 'font-family:monospace;font-size:' + bigFs + 'px;font-weight:bold;'
                + 'border:1px solid #4af;background:rgba(0,40,80,0.45);color:#8ef;';
  // 4-state level select (off/min/med/max) — used for Pan and CanvasBlur.
  const lvl = (cur) => `
        <select id="$ID" style="${selCSS}">
          <option value="off"${cur==='off'?' selected':''}>off</option>
          <option value="min"${cur==='min'?' selected':''}>min</option>
          <option value="med"${cur==='med'?' selected':''}>med</option>
          <option value="max"${cur==='max'?' selected':''}>max</option>
        </select>`;
  // 5-state zoom select — adds supermax for adaptive 1:1 pixel zoom.
  const lvlZoom = (cur) => `
        <select id="$ID" style="${selCSS}">
          <option value="off"${cur==='off'?' selected':''}>off</option>
          <option value="min"${cur==='min'?' selected':''}>min</option>
          <option value="med"${cur==='med'?' selected':''}>med</option>
          <option value="max"${cur==='max'?' selected':''}>max</option>
          <option value="supermax"${cur==='supermax'?' selected':''}>supermax</option>
        </select>`;

  const paused = !!(_slideshowState && _slideshowState.paused);
  const pauseCSS = paused
    ? 'border-color:#fc8;color:#fc8;background:rgba(80,40,0,0.45);'
    : 'border-color:#8ef;color:#8ef;background:rgba(0,40,80,0.45);';

  // (dev0282) Source dropdown. "Grid" is offered only when a grid is open
  // (otherwise switching to it would just fail and leave nothing playing).
  // "Folder…" picks/uses an external read-only folder anywhere on disk.
  const srcKind = (_slideshowState && _slideshowState.sourceKind) || '';
  const _g = document.getElementById('gridOverlay');
  const gridAvail = (_g && getComputedStyle(_g).display !== 'none') || srcKind === 'grid';
  const folderLabel = _ssSourceName
    ? ('📁 ' + (_ssSourceName.length > 12 ? _ssSourceName.slice(0, 11) + '…' : _ssSourceName))
    : 'Folder…';
  const srcOpts = [];
  if (gridAvail) srcOpts.push(['grid', 'Grid']);
  srcOpts.push(['jpgs', 'Project jpgs']);
  srcOpts.push(['folder', folderLabel]);
  const sourceSelect = '<select id="ssSource" style="' + selCSS + '">' +
    srcOpts.map(o => '<option value="' + o[0] + '"' + (srcKind === o[0] ? ' selected' : '') +
      '>' + o[1] + '</option>').join('') + '</select>';

  return `
    <div style="display:flex;align-items:center;gap:5px;margin-bottom:5px;">
      <button id="ssStart" style="flex:1;padding:4px 8px;border-radius:6px;
              border:1px solid #5f5;background:rgba(0,100,0,0.45);color:#afa;
              cursor:pointer;font-family:monospace;font-size:${bigFs}px;font-weight:bold;">
        Start ▶▶
      </button>
      <button id="ssMenuCollapse" title="Collapse"
              style="padding:4px 7px;border-radius:5px;
                     border:1px solid rgba(255,255,255,0.25);
                     background:rgba(0,0,0,0.35);color:#aaa;cursor:pointer;
                     font-family:monospace;font-size:${bigFs}px;line-height:1;">−</button>
    </div>
    <button id="ssPause" style="display:block;width:100%;padding:4px 8px;
            margin-bottom:6px;border-radius:6px;
            border:1px solid;${pauseCSS}
            cursor:pointer;font-family:monospace;font-size:${bigFs}px;font-weight:bold;">
      ${paused ? '▶ Resume' : '⏸ Pause'}
    </button>
    <button id="ssClose" style="display:block;width:100%;padding:4px 8px;
            margin-bottom:8px;border-radius:6px;
            border:1px solid #f88;color:#fbb;background:rgba(80,0,0,0.45);
            cursor:pointer;font-family:monospace;font-size:${bigFs}px;font-weight:bold;">
      ✕ Close
    </button>
    <button id="ssDeleteMarked" style="display:none;width:100%;padding:4px 8px;
            margin-bottom:8px;border-radius:6px;
            border:1px solid #f55;color:#fbb;background:rgba(110,0,0,0.55);
            cursor:pointer;font-family:monospace;font-size:${bigFs}px;font-weight:bold;">
      🗑 Delete marked
    </button>

    <!-- (dev0361) Mobile pages. (dev0738) FOUR pages, not three: page 1 carried
         six rows and ran off the bottom of a phone. Now 3·3·4·4 —
         1 = what to show · 2 = pacing · 3 = motion · 4 = look. -->
    <div class="ss-row ss-page-1" style="${rowCSS}">
      <span>Source</span>
      <span style="display:flex;align-items:center;gap:5px;">
        ${sourceSelect}
        <button id="ssSourcePick" title="Choose a folder on your computer (read-only)"
                style="padding:3px 8px;border-radius:4px;border:1px solid #4af;
                       background:rgba(0,40,80,0.45);color:#8ef;cursor:pointer;
                       font-family:monospace;font-size:${baseFs}px;line-height:1;">📁</button>
      </span>
    </div>

    <div class="ss-row ss-page-1" style="${rowCSS}">
      <span>Show</span>
      ${_slideshowShowSelect('ssShowMode', s.showMode, selCSS)}
    </div>

    <div class="ss-row ss-page-1" style="${rowCSS}">
      <span>ImageSizeFilter</span>
      ${_slideshowSizeFilterSelect('ssImgSizeFilter', s.imgSizeFilter, selCSS)}
    </div>

    <div class="ss-row ss-page-2" style="${rowCSS}">
      <span>Each slide</span>
      <span><input id="ssSlideSec"  type="number" min="0" max="60" step="0.5"
                   inputmode="decimal" value="${s.slideSec}"
                   style="${numCSS}"> sec</span>
    </div>

    <div class="ss-row ss-page-2" style="${rowCSS}">
      <span>Order</span>
      <button id="ssOrder" style="${togCSS(true)}">
        ${s.order === 'order' ? 'IN ORDER' : 'RANDOM'}
      </button>
    </div>

    <div class="ss-row ss-page-2" style="${rowCSS}">
      <span>Loop</span>
      <button class="ss-tog" data-key="loop"    style="${togCSS(s.loop)}">${s.loop?'ON':'OFF'}</button>
    </div>

    <div class="ss-row ss-page-3" style="${rowCSS}">
      <span>Zoom</span>
      <span><input id="ssZoomSec"   type="number" min="0.5" max="60" step="0.5"
                   inputmode="decimal" value="${s.zoomSec}"
                   style="${numCSS}"> sec</span>
    </div>

    <div class="ss-row ss-page-3" style="${rowCSS}">
      <span>Zoom</span>
      ${lvlZoom(s.zoom).replace('$ID', 'ssZoomLevel')}
    </div>

    <div class="ss-row ss-page-3" style="${rowCSS}">
      <span>Transition</span>
      <span><input id="ssTransSec"  type="number" min="0" max="10" step="0.1"
                   inputmode="decimal" value="${s.transitionSec}"
                   style="${numCSS}"> sec</span>
    </div>

    <div class="ss-row ss-page-3" style="${rowCSS}">
      <span>Delay</span>
      <span><input id="ssDelaySec"  type="number" min="0" max="30" step="0.1"
                   inputmode="decimal" value="${s.delaySec}"
                   style="${numCSS}"> sec</span>
    </div>

    <div class="ss-row ss-page-4" style="${rowCSS}">
      <span>Pan</span>
      ${lvl(s.pan).replace('$ID', 'ssPan')}
    </div>

    <div class="ss-row ss-page-4" style="${rowCSS}">
      <span>Title</span>
      ${_slideshowSizeSelect('ssLabelSize', s.labelSize, selCSS)}
    </div>

    <div class="ss-row ss-page-4" style="${rowCSS}">
      <span>Caption</span>
      ${_slideshowSizeSelect('ssCommentSize', s.commentSize, selCSS)}
    </div>

    <div class="ss-row ss-page-4" style="${rowCSS};border-bottom:none;">
      <span>CanvasBlur</span>
      ${lvl(s.canvasBlur).replace('$ID', 'ssCanvasBlur')}
    </div>

    <div id="ssPager" style="display:none;align-items:center;gap:6px;
         margin-top:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.18);">
      <button class="ss-tab" data-page="1" style="${tabCSS}">1</button>
      <button class="ss-tab" data-page="2" style="${tabCSS}">2</button>
      <button class="ss-tab" data-page="3" style="${tabCSS}">3</button>
      <button class="ss-tab" data-page="4" style="${tabCSS}">4</button>
    </div>
  `;
}

// (dev0738) In-app numeric keypad for the slideshow menu's number boxes.
//
// WHY THIS EXISTS: the boxes were <input type="number" inputmode="decimal">, so
// tapping one raised the DEVICE's numeric keypad. That keypad is drawn by the OS
// in the phone's physical orientation, and on a portrait phone our UI is rotated
// 90° — so the keypad came up sideways relative to everything else, with no way
// to fix it. No web API can rotate the system keyboard. Drawing our own keypad
// inside #rotateWrap is the only way it can share the UI's frame, and it buys
// the explicit Go button the OS keypad never offered.
//
// Opens EMPTY with the current value as a dimmed hint, so a tap starts a fresh
// number rather than editing the old one. Cancel / backdrop / Esc leave the
// setting untouched.
function _slideshowNumpad(opts) {
  const prior = document.getElementById('ssNumpad');
  if (prior) prior.remove();

  const step     = opts.step || 1;
  const decimals = (String(step).split('.')[1] || '').length;
  const allowDot = decimals > 0;
  let buf = '';

  const vp = (typeof window.salViewport === 'function')
    ? window.salViewport() : { w: window.innerWidth, h: window.innerHeight };
  const panelW = Math.min(300, Math.max(220, vp.w - 48));
  // Key height tracks the SHORT side — in the rotated frame that is the height,
  // and it is tight: the panel is five key-rows tall (four of digits plus the
  // Cancel/Go row) on top of ~120px of padding, label and display. Solve for
  // keyH against that budget rather than guessing, or the Go button lands off
  // the bottom edge — the same cut-off that pushed the menu itself to 4 pages.
  const keyH = Math.max(30, Math.min(52, Math.floor((vp.h - 140) / 5)));

  const root = document.createElement('div');
  root.id = 'ssNumpad';
  root.style.cssText = 'position:fixed;inset:0;z-index:43000;'
    + 'background:rgba(0,0,0,0.62);display:flex;align-items:center;'
    + 'justify-content:center;font-family:monospace;';

  const keyCSS = 'padding:0;height:' + keyH + 'px;border-radius:6px;'
    + 'border:1px solid #4af;background:rgba(0,40,80,0.6);color:#cfe8ff;'
    + 'font-family:monospace;font-size:' + Math.round(keyH * 0.42) + 'px;'
    + 'font-weight:bold;cursor:pointer;touch-action:manipulation;';

  // An integer-stepped field gets a blank where the decimal point would be, so
  // the 0 and ⌫ keys stay under the same fingers on every field.
  const keys = ['7','8','9','4','5','6','1','2','3', allowDot ? '.' : '', '0', '⌫'];
  const keysHtml = keys.map(function (k) {
    if (k === '') return '<span></span>';
    return '<button class="ss-np-key" data-k="' + _slideshowEsc(k) + '" style="'
         + keyCSS + '">' + k + '</button>';
  }).join('');

  root.innerHTML =
      '<div id="ssNpPanel" style="width:' + panelW + 'px;background:#151528;'
    +      'border:2px solid #4af;border-radius:10px;padding:12px;'
    +      'box-shadow:0 8px 32px rgba(0,0,0,0.8);">'
    +   '<div style="color:#8ef;font-size:13px;margin-bottom:6px;">'
    +     _slideshowEsc(opts.label) + '</div>'
    +   '<div id="ssNpDisp" style="min-height:34px;line-height:34px;padding:0 10px;'
    +        'margin-bottom:10px;border-radius:6px;background:#0a0a18;'
    +        'border:1px solid #345;color:#fff;font-size:22px;text-align:right;'
    +        'overflow:hidden;white-space:nowrap;">'
    +     '<span style="color:#5a6a80;font-size:15px;">now ' + _slideshowEsc(String(opts.value)) + '</span>'
    +   '</div>'
    +   '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">'
    +     keysHtml
    +   '</div>'
    +   '<div style="display:flex;gap:8px;margin-top:10px;">'
    +     '<button id="ssNpCancel" style="flex:1;height:' + keyH + 'px;border-radius:6px;'
    +          'border:1px solid #f88;background:rgba(80,0,0,0.45);color:#fbb;'
    +          'font-family:monospace;font-size:15px;font-weight:bold;cursor:pointer;">Cancel</button>'
    +     '<button id="ssNpGo" style="flex:1;height:' + keyH + 'px;border-radius:6px;'
    +          'border:1px solid #6c8;background:rgba(0,80,30,0.55);color:#cfd;'
    +          'font-family:monospace;font-size:15px;font-weight:bold;cursor:pointer;">Go</button>'
    +   '</div>'
    + '</div>';

  const disp = root.querySelector('#ssNpDisp');
  function redraw() {
    disp.innerHTML = buf === ''
      ? '<span style="color:#5a6a80;font-size:15px;">now ' + _slideshowEsc(String(opts.value)) + '</span>'
      : _slideshowEsc(buf);
  }

  function close() {
    document.removeEventListener('keydown', onKey, true);
    root.remove();
  }
  function go() {
    const v = parseFloat(buf);
    close();
    if (buf !== '' && !isNaN(v)) opts.onCommit(v);
  }
  function press(k) {
    if (k === '⌫') buf = buf.slice(0, -1);
    else if (k === '.') { if (allowDot && buf.indexOf('.') === -1) buf += (buf === '' ? '0.' : '.'); }
    else if (buf.replace('.', '').length < 6) buf += k;
    redraw();
  }

  // The slideshow overlay under this has its own tap/swipe catchers — swallow
  // everything so a keypress never also advances or closes the show.
  root.addEventListener('pointerdown', e => e.stopPropagation(), true);
  root.addEventListener('click', e => {
    e.stopPropagation();
    const key = e.target.closest ? e.target.closest('.ss-np-key') : null;
    if (key) { press(key.dataset.k); return; }
    if (e.target.closest('#ssNpGo'))     { go();    return; }
    if (e.target.closest('#ssNpCancel')) { close(); return; }
    if (!e.target.closest('#ssNpPanel')) close();   // backdrop
  }, true);

  function onKey(e) {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Enter') { e.preventDefault(); go(); }
    else if (e.key === 'Backspace') { e.preventDefault(); press('⌫'); }
    else if (/^[0-9]$/.test(e.key)) { e.preventDefault(); press(e.key); }
    else if (e.key === '.') { e.preventDefault(); press('.'); }
  }
  document.addEventListener('keydown', onKey, true);

  (window.salOverlayRoot ? window.salOverlayRoot() : document.body).appendChild(root);
}

function _slideshowEsc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
                  .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _slideshowWireMenu(menu) {
  const st = _slideshowState;
  if (!st) return;

  // Start and collapse buttons both collapse the menu in place; tapping
  // the (now-"+") collapse button expands it again. With the top-right ⚙
  // gear removed, this is the only way to manage menu visibility.
  menu.querySelector('#ssStart').onclick = e => {
    e.stopPropagation();
    _slideshowToggleCollapse();
  };
  const collapseBtn = menu.querySelector('#ssMenuCollapse');
  if (collapseBtn) {
    collapseBtn.onclick = e => {
      e.stopPropagation();
      _slideshowToggleCollapse();
    };
  }

  // (dev0265) Close button — exits the slideshow from inside the menu.
  const closeBtn = menu.querySelector('#ssClose');
  if (closeBtn) {
    closeBtn.onclick = e => { e.stopPropagation(); slideshowClose(); };
  }

  // (dev0284) Delete-marked button — confirm then remove marked files from
  // disk. Hidden unless the source is disk-backed and ≥1 file is marked.
  const delBtn = menu.querySelector('#ssDeleteMarked');
  if (delBtn) {
    delBtn.onclick = e => { e.stopPropagation(); _slideshowConfirmDelete(); };
  }
  _slideshowSyncDeleteBtn();

  // (dev0265) Order toggle — flips between in-order and random. Note: this
  // does NOT reshuffle the currently-playing slides (advancing through a
  // visibly reordered list mid-show is jarring); the new value applies the
  // next time slideshowOpenGrid / slideshowOpenJpgsFolder runs.
  const orderBtn = menu.querySelector('#ssOrder');
  if (orderBtn) {
    orderBtn.onclick = e => {
      e.stopPropagation();
      st.settings.order = (st.settings.order === 'order') ? 'random' : 'order';
      _slideshowSaveSettings(st.settings);
      // (dev0265) Both states are "activated" — just flip the label and
      // leave the green color in place. RANDOM should not look disabled.
      orderBtn.textContent = (st.settings.order === 'order') ? 'IN ORDER' : 'RANDOM';
      // (dev0268) Apply live — was previously deferred to the next
      // slideshow open. The visible slide stays on screen; only the
      // surrounding sequence is shuffled (or restored to in-order).
      _slideshowApplyOrderChange();
    };
  }

  // (dev0265/0361) Mobile pagination — the bottom tabs flip between pages.
  // Desktop ignores it (all rows visible, tabs hidden) so nothing is hidden when
  // the menu fits comfortably. (dev0738) FOUR pages — see the markup above.
  const mobile = (typeof _isMobileDevice === 'function') ? _isMobileDevice() : false;
  const pager  = menu.querySelector('#ssPager');
  if (mobile && pager) {
    pager.style.display = 'flex';
    const tabs = Array.from(menu.querySelectorAll('.ss-tab'));
    let page = 1;
    function applyPage() {
      menu.querySelectorAll('.ss-row').forEach(row => {
        row.style.display = row.classList.contains('ss-page-' + page) ? '' : 'none';
      });
      tabs.forEach(t => {
        const on = parseInt(t.dataset.page, 10) === page;
        t.style.background = on ? 'rgba(0,90,170,0.95)' : 'rgba(0,40,80,0.45)';
        t.style.color = on ? '#fff' : '#8ef';
      });
    }
    tabs.forEach(t => {
      t.onclick = e => {
        e.stopPropagation();
        page = parseInt(t.dataset.page, 10) || 1;
        applyPage();
      };
    });
    applyPage();
  }

  // Pause/Resume. Capture the button in a const so the handler doesn't
  // depend on e.currentTarget (which has been observed to flake when the
  // click handler is re-entered through bubbling). Also drop any pending
  // delay-timer so a queued zoom doesn't fire after pause.
  // (dev0268) Delegate to the central pause/resume helpers so that the
  // menu Pause button, zoom-induced auto-pause, and single-tap resume
  // all share one source of truth (and keep the button visual in sync).
  const pauseBtn = menu.querySelector('#ssPause');
  if (pauseBtn) {
    pauseBtn.onclick = e => {
      e.stopPropagation();
      if (st.paused) _slideshowResume();
      else           _slideshowPause();
    };
  }

  // Numeric inputs — commit on input event (live) and persist.
  function wireNum(id, key, min, max) {
    const el = menu.querySelector('#' + id);
    if (!el) return;
    // Round to the input's step so wheel/keyboard nudges don't accumulate
    // floating-point noise (e.g. 0.1 + 0.2 → 0.30000000000000004).
    const step = parseFloat(el.step) || 1;
    const decimals = (String(step).split('.')[1] || '').length;
    // Shared commit path: clamp, persist, re-apply timing where relevant.
    function commit(v) {
      if (isNaN(v)) return;
      const clamped = Math.max(min, Math.min(max, v));
      st.settings[key] = clamped;
      _slideshowSaveSettings(st.settings);
      // (zip0237) Both transitionSec and zoomSec live in the layer
      // `transition` CSS string, so re-apply on either change.
      if (key === 'transitionSec' || key === 'zoomSec') {
        _slideshowApplyTransitionTiming();
      }
      // (dev1260) A slideSec change re-arms the timer NOW, like the [N] box.
      // Waiting for "the next advance" never came when the show was on hold
      // (0): no timer was running, so the new seconds were never used.
      if (key === 'slideSec') _ssSetDwell(clamped);
    }
    el.addEventListener('input', () => { commit(parseFloat(el.value)); });
    // (dev0595) Wheel-over-box adjusts the value by one step (wheel up =
    // increase, wheel down = decrease) without needing to click into the box.
    // passive:false so preventDefault can stop the page/menu from scrolling.
    el.addEventListener('wheel', e => {
      e.preventDefault();
      e.stopPropagation();
      const base = parseFloat(el.value);
      const cur  = isNaN(base) ? (st.settings[key] ?? min) : base;
      const dir  = e.deltaY < 0 ? 1 : -1;
      let next   = cur + dir * step;
      next = Math.max(min, Math.min(max, next));
      next = parseFloat(next.toFixed(decimals)); // kill FP drift
      el.value = next;
      commit(next);
    }, { passive: false });
    // (dev0738) On touch, the box no longer raises the OS keypad — `readonly`
    // is what suppresses it — and taps open our own rotated keypad instead.
    // The label comes off the row's first <span> so the keypad says which
    // setting is being changed.
    const touch = (typeof _isMobileDevice === 'function') ? _isMobileDevice() : false;
    if (touch) {
      el.readOnly = true;
      el.addEventListener('click', e => {
        e.stopPropagation();
        e.preventDefault();
        el.blur();
        const rowEl = el.closest('.ss-row');
        const lbl = rowEl && rowEl.querySelector('span')
          ? rowEl.querySelector('span').textContent.trim() : 'Value';
        _slideshowNumpad({
          label: lbl + '  (' + min + '–' + max + ' sec)',
          value: st.settings[key],
          step: step,
          onCommit: v => {
            const clamped = parseFloat(
              Math.max(min, Math.min(max, v)).toFixed(decimals));
            el.value = clamped;
            commit(clamped);
          }
        });
      });
      return;   // no focus/blur clearing — the keypad owns entry now
    }
    // Stop bubble so clicks on the spinner don't dismiss the slideshow.
    el.addEventListener('click', e => e.stopPropagation());
    // (dev0362) Tapping the box clears it so the next entry is a fresh number,
    // not appended. If the user enters nothing, restore the value that was
    // erased, on blur.
    el.addEventListener('focus', () => { el.dataset.prev = el.value; el.value = ''; });
    el.addEventListener('blur', () => {
      if (el.value.trim() === '' || isNaN(parseFloat(el.value))) el.value = el.dataset.prev || '';
    });
  }
  wireNum('ssSlideSec', 'slideSec',     0,   60);   // (dev0949) 0 = hold
  wireNum('ssZoomSec',  'zoomSec',      0.5, 60);
  wireNum('ssTransSec', 'transitionSec', 0,  10);
  wireNum('ssDelaySec', 'delaySec',      0,  30); // (zip0239) pre-animation pause

  // Toggles — flip the boolean, restyle in place, persist, re-apply label.
  menu.querySelectorAll('.ss-tog').forEach(btn => {
    btn.onclick = e => {
      e.stopPropagation();
      const key = btn.dataset.key;
      st.settings[key] = !st.settings[key];
      _slideshowSaveSettings(st.settings);
      const on = st.settings[key];
      btn.textContent = on ? 'ON' : 'OFF';
      btn.style.cssText = btn.style.cssText.replace(/border-color:[^;]+;color:[^;]+;background:[^;]+;?/, '')
        + (on ? 'border-color:#5f5;color:#afa;background:rgba(0,80,0,0.4);'
              : 'border-color:#666;color:#888;background:rgba(40,40,50,0.4);');
      if (key === 'label' || key === 'comment') {
        _slideshowUpdateLabel(st.slides[st.idx]);
      }
    };
  });

  // Pan select — 4-state (off/min/med/max). Assign a random target when
  // turning on from off so the effect is immediately visible.
  const ssPanSel = menu.querySelector('#ssPan');
  if (ssPanSel) {
    ssPanSel.addEventListener('change', () => {
      st.settings.pan = ssPanSel.value;
      _slideshowSaveSettings(st.settings);
      if (st.settings.pan !== 'off' && st.idx >= 0) {
        const slide = st.slides[st.idx];
        if (slide && !slide.panTarget) slide.panTarget = _slideshowPickRandomPanTarget();
      }
      _slideshowApplyZoom();
    });
    ssPanSel.addEventListener('click', e => e.stopPropagation());
  }

  // (zip0236) Zoom and CanvasBlur dropdowns. (zip0237) Both apply live to
  // the current slide via dedicated apply* helpers — zoom re-targets the
  // front layer's scale, canvasBlur updates filter + opacity on bg layers.
  function wireSelect(id, key, apply) {
    const sel = menu.querySelector('#' + id);
    if (!sel) return;
    sel.addEventListener('change', () => {
      st.settings[key] = sel.value;
      _slideshowSaveSettings(st.settings);
      if (typeof apply === 'function') apply();
    });
    sel.addEventListener('click', e => e.stopPropagation());
  }
  wireSelect('ssZoomLevel',  'zoom',       _slideshowApplyZoom);
  wireSelect('ssCanvasBlur', 'canvasBlur', _slideshowApplyCanvasBlur);
  // (dev0279) Show dropdown — re-filter the working set live (image/video/both).
  wireSelect('ssShowMode',   'showMode',   _slideshowApplyShowChange);
  // (dev0265) Title/Comment size dropdowns — re-render overlay text on change.
  const reLabel = () => _slideshowUpdateLabel(st.slides[st.idx]);
  wireSelect('ssLabelSize',   'labelSize',   reLabel);
  wireSelect('ssCommentSize', 'commentSize', reLabel);
  // (dev0284) ImageSizeFilter — re-filter the working set live by megapixels.
  wireSelect('ssImgSizeFilter', 'imgSizeFilter', _slideshowApplySizeFilterChange);

  // (dev0283) Source dropdown — switching reloads the show from the chosen
  // source. The openers are now non-destructive: each acquires its slides
  // first and only swaps the show in once they're ready, so the current show
  // keeps playing during the switch (no flash of the grid/table behind).
  // For "folder" we reuse the saved handle; the 📁 button always opens the picker.
  const srcSel = menu.querySelector('#ssSource');
  if (srcSel) {
    srcSel.addEventListener('change', () => {
      const v = srcSel.value;
      // (dev0304) Preserve current mode (slideshow vs review) when switching
      // source from the dropdown — previously this always reverted to
      // slideshow mode, so picking a new folder during R lost review state.
      const curMode = (_slideshowState && _slideshowState.mode) || 'slideshow';
      if (v === 'grid')        slideshowOpenGrid();
      else if (v === 'jpgs')   slideshowOpenJpgsFolder();
      // Reuse the saved folder if there is one; otherwise the picker opens.
      else if (v === 'folder') slideshowOpenSourceFolder(!!_ssSourceName, curMode);
    });
    srcSel.addEventListener('click', e => e.stopPropagation());
  }
  const srcPick = menu.querySelector('#ssSourcePick');
  if (srcPick) {
    // 📁 always opens the picker so the user can choose a different folder.
    // (dev1166) Keep the current mode, as the dropdown does (dev0304) — this used to
    // drop Review to a plain slideshow, so a/s/d/f stopped rating in the new folder.
    srcPick.onclick = e => {
      e.stopPropagation();
      slideshowOpenSourceFolder(false, (_slideshowState && _slideshowState.mode) || 'slideshow');
    };
  }

  // Clicking on the menu background shouldn't dismiss either.
  menu.addEventListener('click', e => e.stopPropagation());
}

// ── Public hotkey: bare S = play active grid ────────────────────────────────

function _slideshowHotkeyShouldFire() {
  if (_slideshowState) return false;
  // (dev0749) An open crop overlay owns `s` — it steps a frame back. This
  // listener is its own document handler, so core.js's crop bail does not
  // cover it, and a show launching mid-crop takes the video off the screen
  // being cropped. Bites hardest from ?vect=, where there is no show to have
  // set _slideshowState above.
  if (typeof _vpCropHolding === 'function' && _vpCropHolding()) return false;
  const ae = document.activeElement;
  const tag = ae && ae.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return false;
  if (ae && ae.isContentEditable) return false;
  if (document.getElementById('textEditorOverlay'))    return false; // Xe
  if (document.getElementById('video-editor-overlay')) return false; // E
  if (document.getElementById('dictOverlay'))          return false;
  if (document.getElementById('mergeModal'))           return false;
  if (document.getElementById('treeCtxMenu'))          return false;
  if (document.getElementById('chipCtxMenu'))          return false;
  // (dev0317) On the user-mode shareable menu ("I") there's no grid mounted,
  // so bare S would launch slideshow over nothing. Suppress until the user
  // has picked an ss item and is on G.
  if (document.getElementById('shareableMenu'))        return false;
  return true;
}

document.addEventListener('keydown', e => {
  if (!e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey &&
      (e.key === 's' || e.key === 'S')) {
    if (!_slideshowHotkeyShouldFire()) return;
    e.preventDefault();
    e.stopPropagation();
    // From G (grid overlay visible) → play grid images. From T (no overlay):
    //   • (dev0295) Prefer the saved disk folder if the user has picked one,
    //     so S from T plays the last-used external folder rather than the
    //     project's jpgs/. Falls back to jpgs/ when no disk folder is saved.
    //     To switch back to jpgs/ explicitly, use the SS menu's Source
    //     dropdown.
    const g = document.getElementById('gridOverlay');
    const gridVisible = g && getComputedStyle(g).display !== 'none';
    if (gridVisible) {
      slideshowOpenGrid();
    } else if (_ssCachedHandle || _ssSourceName) {
      slideshowOpenSourceFolder(true);
    } else {
      slideshowOpenJpgsFolder();
    }
  }
}, true);

// (dev1138) An in-app link (?i= / ?c=) on a text page. core.js _salWireLinks
// opens the item in place, which would mount it UNDER the show — so close the
// show first. Window capture runs ahead of core's document-capture listener,
// which then carries on and opens the item as usual.
window.addEventListener('click', e => {
  if (!_slideshowState) return;
  const a = (e.target && e.target.closest) ? e.target.closest('#slideshowText a[href]') : null;
  if (a && /^\?(i|c)=/.test(a.getAttribute('href') || '')) slideshowClose();
}, true);

// Window exposure
window.slideshowOpen             = slideshowOpen;
window.slideshowOpenGrid         = slideshowOpenGrid;
window.slideshowOpenJpgsFolder   = slideshowOpenJpgsFolder;
window.slideshowOpenSourceFolder = slideshowOpenSourceFolder;
window.slideshowClose            = slideshowClose;
// (dev0286) Lets the V player route ↑ / ↓ to mark / un-mark the current slide
// while a slideshow video is playing (the slideshow key handler is dormant
// during video). want=true → mark for deletion, false → un-mark.
window._slideshowMarkCurrent = function (want) {
  if (_slideshowState) _slideshowToggleMark(!!want);
};
