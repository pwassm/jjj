
// ══════════════════════════════════════════════════════════════════════════════
// GRID VIEW
// ══════════════════════════════════════════════════════════════════════════════

// (dev0502) Columns widened to 9 so portrait grids can address a..i (P27 = 3×9).
// Square grids still only ever generate a..e — the extra letters are inert there.
const GRID_ROWS = 5, GRID_COLS = 9;
const GRID_LETTERS = 'abcdefghi';

// ── (zip0153) Variable grid size ─────────────────────────────────────────────
// _gridGsize is the live edge length (2-5). The grid still uses the same cell
// labelling — 1a, 1b, 2a, 2b for a 2x2; 1a..5e for a 5x5 — just constrained to
// the top-left _gridGsize × _gridGsize square. Cells outside that square are
// not iterated/rendered, but their data in ml.json (row.cell='4d' etc.) stays
// intact and reappears when the user grows the grid back. Persisted in
// ml.json's _salMeta._salGsize so reload restores the last-used size.
var _gridGsize = 5;

function _gridApplyContainerCSS() {
  const c = document.getElementById('gridContainer');
  if (!c) return;
  // (dev0502) Portrait layouts use a true rows×cols rectangle (not the square
  // gsize footprint) so the 9:16 cells tile the 16:9 screen edge to edge.
  // (dev0844) RENDER layout — fold mode dresses a plain square as a 16F.
  const _lay = (typeof _gridRenderLayout === 'function') ? _gridRenderLayout() : 'square';
  // (dev0820) 16F is a 4×4 footprint with only ten of the sixteen slots filled —
  // the fold grid. (dev0822) It owns its own template: a CENTRED SQUARE with no
  // gaps. Square because the diagonal crease only lands true on square cells, and
  // gapless because the ten cells have to read as one sheet of paper. See
  // _fold16ApplyTemplate in fold16.js.
  if (_lay === '16F' && typeof _fold16ApplyTemplate === 'function') {
    _fold16ApplyTemplate(c);
    return;
  }
  // Every other layout: undo whatever 16F left behind.
  c.style.gap = '2px';
  c.style.justifyContent = '';
  c.style.alignContent = '';
  // (dev1189) N* slide grid — an N×N template whose only cell is 1a; the slide
  // pane spans every track on top of the rest (see _gridSlideBuild).
  const sn = _gridSlideDims(_lay);
  if (sn) {
    c.style.gridTemplateRows    = 'repeat(' + sn + ',1fr)';
    c.style.gridTemplateColumns = 'repeat(' + sn + ',1fr)';
    return;
  }
  const pd = _gridPortraitDims(_lay);
  if (pd) {
    c.style.gridTemplateRows    = 'repeat(' + pd.rows + ',1fr)';
    c.style.gridTemplateColumns = 'repeat(' + pd.cols + ',1fr)';
    return;
  }
  c.style.gridTemplateRows    = 'repeat(' + _gridGsize + ',1fr)';
  c.style.gridTemplateColumns = 'repeat(' + _gridGsize + ',1fr)';
}

// Set the active grid size (clamped 2-5), persist to ml.json meta, redraw.
// Called from the number-key handler (2/3/4/5) and during C-config activation.
function _setGridGsize(n, opts) {
  n = parseInt(n, 10);
  if (!(n >= 2 && n <= 5)) return;
  // (dev0844) Resizing is a request for a PLAIN grid of that size, so it leaves
  // fold mode. Cleared without a redraw — the redraw below is the one that lands,
  // and `force` makes sure it happens even when the size has not changed.
  const wasFold = (typeof _fold16ModeClear === 'function') && _fold16ModeClear();
  if (wasFold) opts = Object.assign({}, opts, { force: true });
  // (dev0502) Choosing a square size always exits a T-source portrait layout
  // (P3/P12/P27). Detect it first so we still force a full re-render even when
  // the target size equals the current gsize (otherwise the early-out below
  // would skip the redraw and the portrait grid would stay on screen).
  const wasPortrait = !!(metaRow && metaRow._salLayout && metaRow._salLayout !== 'square');
  if (wasPortrait) metaRow._salLayout = 'square';
  if (n === _gridGsize && !wasPortrait && !(opts && opts.force)) {
    _gridApplyContainerCSS();
    return;
  }
  _gridGsize = n;
  _gridApplyContainerCSS();
  // Persist to meta + save (skip when caller will save shortly anyway)
  if (!opts || !opts.skipSave) {
    if (!metaRow) metaRow = { _salMeta: true };
    metaRow._salGsize = n;
    if (typeof save === 'function') save();
  }
  // Re-render the grid contents at the new size
  if (document.getElementById('gridOverlay')?.style.display === 'flex'
      && typeof gridShow === 'function') {
    gridShow();
  }
  _gridToast('Grid: ' + n + '×' + n + ' (' + (n*n) + ' cells)', 1200);
}

function parseGridCell(s) {
  if (!s || s.length < 2) return null;
  const r = parseInt(s[0]), c = GRID_LETTERS.indexOf(s[1].toLowerCase()) + 1;
  if (isNaN(r) || r < 1 || r > GRID_ROWS || c < 1 || c > GRID_COLS) return null;
  return { row: r, col: c };
}
function mkGridCell(r, c) { return r + GRID_LETTERS[c - 1]; }

// ── (dev0370) Special non-square layouts 17 & 19 ────────────────────────────
// Both sit on a 5×5 footprint (gsize 5) and keep the 16-cell outer ring. They
// only change the central 3×3 (rows 2-4 × cols b-d): layout 17 merges it into
// one big landscape cell "1L"; layout 19 splits it into three portrait cells
// "1P"/"2P"/"3P". The layout is chosen by the active config's `cells` value (17
// or 19) and is reachable ONLY from C — the 2-5 size keys are inert while one
// is active (see core.js). Each special cell obeys every normal cell rule
// (tap-to-play, swipe→view, zoom, COI, cut) because gridShow builds it with the
// same code path; only its grid-area — and therefore its size — differs.
// ── (dev0502) Portrait grids for YouTube Shorts ─────────────────────────────
// 9:16 cells tiled on a 16:9 1080p screen. The math: to fit a 9:16 cell in a
// 16:9 frame you want columns/rows = (16/9)² ≈ 3.16, i.e. ~3 columns per row.
// Rounding 3.16·rows to whole columns gives the three usable sizes:
//   P3  = 1×3  (1a-1c)        P12 = 2×6  (1a-1f, 2a-2f)
//   P27 = 3×9  (1a-1i .. 3a-3i)
// (4 rows → 13 cols = 52 cells was dropped: cells too small to embed a short.)
// A portrait grid is just another LAYOUT, keyed off the active config's `cells`
// value (3/12/27) for C-source, or meta._salLayout for a T-source Mark-Grid run.
// Cells are addressed with the normal 1a/2f scheme in left-to-right, top-to-
// bottom reading order, so swap/zoom/COI/cut all work unchanged.
const PORTRAIT_LAYOUTS = { 3: { rows: 1, cols: 3 }, 12: { rows: 2, cols: 6 }, 27: { rows: 3, cols: 9 } };

// {rows,cols} for a portrait layout token ('P3'|'P12'|'P27'), else null. Accepts
// either the 'P##' token or the bare cell-count number (3/12/27).
function _gridPortraitDims(layout) {
  if (typeof layout === 'string' && layout.charAt(0) === 'P') layout = layout.slice(1);
  return PORTRAIT_LAYOUTS[parseInt(layout, 10)] || null;
}
// Total cells a layout renders (square → gsize²; specials → their fixed count).
function _gridLayoutCount(layout, gsize) {
  if (layout === '17') return 17;
  if (layout === '19') return 19;
  // (dev0820) 16F = ten staircase cells + the three back faces they fold to.
  // (dev0846) Reached only through _gridRenderLayout now — i.e. only while fold
  // MODE is on — since no saved config resolves to '16F' any more.
  if (layout === '16F') return 13;
  if (_gridSlideDims(layout)) return 1;   // (dev1189) slide grid: 1a is the only cell
  const pd = _gridPortraitDims(layout);
  if (pd) return pd.rows * pd.cols;
  return gsize * gsize;
}
// What goes in a saved config's `cells` field — always a plain count.
// (dev0820) 16F used to save the STRING '16F' here, because a bare 16 already
// means "square 4×4" and _gridConfigLayout could not tell the two apart.
// (dev0846) THAT IS RETIRED: the fold is a MODE now, worn by an ordinary grid
// and never written down. A save during a fold saves the grid it is WEARING,
// which is why gridSaveToFile asks _gridCurrentLayout, not _gridRenderLayout.
function _gridLayoutCellsVal(layout, gsize) {
  return _gridLayoutCount(layout, gsize);
}
// Short human label for the grid-info bar / C status line.
function _gridLayoutLabel(layout, gsize) {
  if (layout === 'square') return gsize + '×' + gsize;
  if (layout === '16F') return '⧉ folded';   // (dev0846) a mode, not a saved layout
  const sn = _gridSlideDims(layout);
  if (sn) return '▤ slide ' + sn + '×' + sn;   // (dev1189)
  const pd = _gridPortraitDims(layout);
  if (pd) return '▯ ' + pd.rows + '×' + pd.cols + ' portrait';
  return 'layout ' + layout;
}

// (dev0502) Derive a saved config's {layout, gsize} from its `cells` value. The
// gsize is the square footprint (5 for the specials/portrait, which ignore it).
function _gridConfigLayout(cfg) {
  // (dev0846) A LEGACY `cells: '16F'` IS NOT A LAYOUT ANY MORE. The fold became a
  // MODE that any square 4×4-or-bigger can wear (Modes → D), so no config
  // describes itself as a fold. The two that already did — HermitCrabAndPix_d and
  // BoxerCrabsVideos25_d — are full 5×5 configs (1a-5e, and no 1aB/3cB/4dB back
  // faces at all), so reading the token as "a 5×5" is not a downgrade: it is what
  // they actually are. Press D on either and it folds, taking its backs from
  // 1c / 1d / 2d like every other grid. c.json is left alone, nothing rewritten.
  if (cfg && String(cfg.cells) === '16F') return { layout: 'square', gsize: 5 };
  // (dev1189) A "5*" / "4*" / "3*" marker in 1a beats `cells`: a slide grid.
  const sn = _gridSlideMarkerN(cfg);
  if (sn) return { layout: 'S' + sn, gsize: sn };
  const cn = parseInt(cfg && cfg.cells, 10);
  if (cn === 17) return { layout: '17', gsize: 5 };
  if (cn === 19) return { layout: '19', gsize: 5 };
  if (PORTRAIT_LAYOUTS[cn]) return { layout: 'P' + cn, gsize: 5 };
  if (cn === 4)  return { layout: 'square', gsize: 2 };
  if (cn === 9)  return { layout: 'square', gsize: 3 };
  if (cn === 16) return { layout: 'square', gsize: 4 };
  return { layout: 'square', gsize: 5 };   // 25 + older entries without `cells`
}
// (dev0502) Shared C-activation: clear every row.cell, then mirror the config's
// cell→UID map onto row.cell for the layout's cell list (square/17/19/portrait).
// Returns the {layout, gsize}. Used by cMakeActive and the mobile config picker.
function _gridApplyConfigToRows(cfg, rows) {
  _gridSlideState = null;   // (dev1189) a fresh activation starts the slides at page 1
  window._salShowPending = cfg;   // (dev1206) a show row in 1a opens the show (see the s SHOW section)
  const info = _gridConfigLayout(cfg);
  rows.forEach(r => { if (r && r.cell) r.cell = ''; });
  for (const spec of _gridCellList(info.gsize, info.layout)) {
    const uid = (typeof _gridParseCellVal === 'function')
      ? _gridParseCellVal(cfg[spec.cs]).uid
      : (cfg[spec.cs] ? String(cfg[spec.cs]) : '');
    if (uid) { const row = rows.find(d => String(d.UID) === uid); if (row) row.cell = spec.cs; }
  }
  return info;
}

function _gridCurrentLayout() {
  if (_gridSource === 'C' && _gridActiveConfig) {
    // (dev0846) A leftover '16F' token now falls through to the parseInt below,
    // which reads it as 16 and matches nothing — so the layout is 'square', which
    // is right. _gridConfigLayout has already given those two configs their gsize
    // of 5 on the way in. See the note there.
    // (dev1189) The slide grid — 1a marker, sized live by 5/4/3.
    const sn = _gridSlideN();
    if (sn) return 'S' + sn;
    const cn = parseInt(_gridActiveConfig.cells, 10);
    if (cn === 17) return '17';
    if (cn === 19) return '19';
    if (PORTRAIT_LAYOUTS[cn]) return 'P' + cn;
  }
  // (dev0502) T-source portrait grids (3/12/27) park their layout token in meta.
  // Square Mark-Grid runs and every _setGridGsize reset it to 'square', so a stale
  // portrait layout never lingers under a later square grid.
  // (dev1189) A slide-grid token ('S5') is C-only — it needs its config's 1b.
  if (_gridSource === 'T' && typeof metaRow !== 'undefined' && metaRow
      && metaRow._salLayout && metaRow._salLayout !== 'square'
      && !_gridSlideDims(metaRow._salLayout)) {
    return metaRow._salLayout;
  }
  return 'square';
}

// (dev0844) WHAT THE GRID IS DRAWN AS, which is not always what it IS.
//
// _gridCurrentLayout above answers "what layout did this grid come from?" and is
// the answer every PERSISTING path wants — gridSaveToFile writes its `cells` from
// it, so it must never be talked into saying '16F' about a 4×4.
//
// This one answers "what is on screen right now?", and the only thing that can
// separate the two is FOLD MODE (fold16.js): a plain square grid wearing the fold
// for as long as the mode is on. Renderers ask this — the container template, the
// cell list, the fold's own guards — so the fold can be borrowed without a single
// byte changing anywhere.
function _gridRenderLayout() {
  if (typeof _fold16ModeOn === 'function' && _fold16ModeOn()) return '16F';
  return _gridCurrentLayout();
}

// True for any c.json key that addresses a grid cell — the standard 1a..5e plus
// the special 1L / 1P / 2P / 3P. The per-cell zoom scanners use this so zooms
// stored on the big/portrait cells ("UID/zoom") restore like every other cell.
function _isGridConfigCellKey(k) {
  // (dev0502) Columns now run a..i so portrait cells (1f..3i) count as cell keys.
  // (dev0820) …plus 16F's three back faces (1aB / 3cB / 4dB).
  return /^[1-9][a-i]$/.test(k) || k === '1L' || /^[123]P$/.test(k)
    || (typeof _fold16IsBackKey === 'function' && _fold16IsBackKey(k));
}

// Ordered list of the cells a layout renders, each with its CSS grid placement
// ({ cs, r, c, rs:rowSpan, cls:colSpan }). Square layouts enumerate the
// gsize×gsize block (auto-flowed, no explicit area). The special layouts drop
// the central nine cells and add the merged center, in a natural reading order
// (top row, then row 2's edges around the center, then the side cells, then the
// bottom row). Shared by gridShow, the occupancy count and the slideshow walk
// so all three agree on which cells exist and in what order.
function _gridCellList(gsize, layout) {
  const out = [];
  // (dev0820) The fold grid owns its own cell table (fold16.js) — ten staircase
  // cells plus three back faces parked on their landing squares.
  if (layout === '16F' && typeof _fold16CellList === 'function') return _fold16CellList();
  // (dev1189) Slide grid: only 1a is a cell; the rest of the N×N is the slide.
  if (_gridSlideDims(layout)) return [{ cs: '1a', r: 1, c: 1, rs: 1, cls: 1 }];
  // (dev0502) Portrait grids: a plain rows×cols block (cols can exceed 5), each
  // cell explicitly placed so gridShow lines them up against the rect template.
  const pd = _gridPortraitDims(layout);
  if (pd) {
    for (let r = 1; r <= pd.rows; r++)
      for (let c = 1; c <= pd.cols; c++)
        out.push({ cs: mkGridCell(r, c), r: r, c: c, rs: 1, cls: 1 });
    return out;
  }
  if (layout === '17' || layout === '19') {
    for (let c = 1; c <= 5; c++) out.push({ cs: mkGridCell(1, c), r: 1, c: c, rs: 1, cls: 1 });
    out.push({ cs: '2a', r: 2, c: 1, rs: 1, cls: 1 });
    if (layout === '17') {
      out.push({ cs: '1L', r: 2, c: 2, rs: 3, cls: 3 });
    } else {
      out.push({ cs: '1P', r: 2, c: 2, rs: 3, cls: 1 });
      out.push({ cs: '2P', r: 2, c: 3, rs: 3, cls: 1 });
      out.push({ cs: '3P', r: 2, c: 4, rs: 3, cls: 1 });
    }
    out.push({ cs: '2e', r: 2, c: 5, rs: 1, cls: 1 });
    out.push({ cs: '3a', r: 3, c: 1, rs: 1, cls: 1 });
    out.push({ cs: '3e', r: 3, c: 5, rs: 1, cls: 1 });
    out.push({ cs: '4a', r: 4, c: 1, rs: 1, cls: 1 });
    out.push({ cs: '4e', r: 4, c: 5, rs: 1, cls: 1 });
    for (let c = 1; c <= 5; c++) out.push({ cs: mkGridCell(5, c), r: 5, c: c, rs: 1, cls: 1 });
    return out;
  }
  for (let r = 1; r <= gsize; r++)
    for (let c = 1; c <= gsize; c++)
      out.push({ cs: mkGridCell(r, c), r: r, c: c, rs: 1, cls: 1 });
  return out;
}

// Get data row by cell string
function getRowByCell(cellStr) {
  return data.find(r => r.cell === cellStr && (r.show === undefined || r.show === '1'));
}

// Check if row is a video
// (zip0162) Moved to core.js so it's available before grid.js loads.

var _gridPlayers = {}; // Track mounted players for cleanup
var _gridCutCell = null; // Cell currently "cut" for paste
var _cameFromGrid = false; // Track if we came from grid (for return navigation)
var _lastGridRow = null; // Last selected/edited row (for E key)
var _gridName = ''; // Current grid name (for c.json export)
var _gridSource = 'T'; // 'T' = from Table cell assignments | 'C' = from active c.json config
var _gridActiveConfig = null; // The currently active c.json config object (when _gridSource='C')
// (dev0346) Per-cell individual zoom factors, keyed by row UID (1 = none, so
// only stored when ≠1). Multiplies the global grid zoom for that one cell.
// Adjusted live with Ctrl+wheel; persisted to c.json as the cell value
// "UID/zoom" (a bare "UID" = full size). Session-lived; cleared + repopulated
// from the active config on C-activation (see _gridApplyConfigZoom).
var _gridCellZoom = {};
// (dev1050) Per-cell playback SPEED from a c.json "UID/sN" value, keyed like
// _gridCellZoom (1 = normal, not stored). Filled on C-activation alongside the
// zooms; read by _salRowRate; written back by the config save.
var _gridCellSpeed = {};

// (dev0364) Transient per-cell PAN offset (UID → {x,y} px), applied on top of the
// zoom/COI transform. Set by the Shift+drag gesture; session-only (NOT persisted —
// reload loses it). To keep a framing, Alt-click it as a COI. Cleared on the
// second-Z full zoom reset alongside _gridCellZoom.
var _gridCellPan = {};

function gridCleanupPlayers() {
  gridStepFramesOff();   // (dev0564) leaving/rebuilding the grid exits step-frame mode
  _gridSlideStopTimer(); // (dev1189) no slide advances behind a closed/rebuilt grid
  Object.keys(_gridPlayers).forEach(id => {
    if (window.stopCellVideoLoop) window.stopCellVideoLoop(id);
  });
  _gridPlayers = {};
}

// (zip0144) Scale an HTML/text cell preview so the entire ftext is
// visible inside the cell, not just the top-left corner. Renders the
// inner content at a fixed virtual width (600px) so font sizes /
// margins / images keep their relative proportions, then JS-scales
// down to whatever the cell's actual pixel dimensions are after
// layout. We measure the content's natural height (which depends on
// the row's HTML — could be one line or many) and pick the smaller of
// width-fit / height-fit to guarantee everything fits.
//
// Re-fit on window resize via ResizeObserver — the grid is fluid
// (5 cols × 5 rows of viewport) so cell width changes whenever the
// device rotates or the window is resized.
// Fit a scaled, chrome-clipped IG iframe into a grid cell. IG's embed layout
// at 326-wide has a ~54px header strip and ~80px footer strip; we render the
// iframe at a fixed natural size (326×620), scale it so its width matches
// the cell, and offset top so the header is clipped above the visible area.
// (dev0699) Natural-px height of THIS post's picture inside a 326-wide embed.
// Real aspect from ig.json via window._igMetaCache (POST /ig/meta, a local file
// read — no Instagram traffic); the 4:5 guess only when we have no answer, which
// is the public site and any post the store has never seen. Capped at 4:5 —
// IG's embed never serves a taller media box, and a too-SHORT estimate merely
// crops, while a too-tall one lets the caption/footer into the cell.
function _igMediaNatH(cellEl, natW) {
  const FALLBACK = 5 / 4;
  let ratio = FALLBACK;
  const link = (cellEl && cellEl._rowData && cellEl._rowData.link) || '';
  const k = (link && window.getInstagramKind) ? window.getInstagramKind(link) : null;
  const m = (k && k.id && window._igMetaCache) ? window._igMetaCache[k.id] : null;
  if (m && m.w > 0 && m.h > 0) ratio = Math.min(m.h / m.w, FALLBACK);
  // (dev1170) No dimensions on hand, but the row's Mode says square.
  else if (cellEl && cellEl._rowData && rowMode(cellEl._rowData) === 'S') ratio = 1;
  return Math.round(natW * ratio);
}

// (dev0699) Re-run every mounted IG cell's fit. Called once /ig/meta answers,
// because the real aspect that fit depends on arrives after the grid is built.
window._gridRefitIgCells = function() {
  document.querySelectorAll('.grid-cell .grid-embed-wrap iframe').forEach(f => {
    if (typeof f._igFit === 'function') f._igFit();
  });
};

function fitGridIgFrame(cellEl, iframe) {
  const NAT_W = 326, NAT_H = 620, HEADER = 54;
  // (dev0541) Natural-px height of the embed's picture: it runs from just under
  // the header down to HEADER + MEDIA_H, and below that is the like/caption
  // footer. Bounds the COI pan so it can slide to the picture bottom but not
  // into the caption, and (dev0608) sets the height cover-fit fills.
  //
  // (dev0608) MEASURED, and only approximately true: a reel's media box comes
  // out at exactly 4:5, but a photo post measured 1.334 (served natural
  // 326×434) — IG does NOT cap embeds at 4:5. So this is an assumption that is
  // right for reels, under-estimates taller posts (harmless: cover-fit just
  // crops a little more), and OVER-estimates squarer ones — a square or
  // landscape post in a very tall cell can still leak caption below the
  // picture. The real aspect cannot be sensed at runtime: the embed is
  // cross-origin, and its MEASURE postMessage reports height:0. Fixing the
  // remainder needs the post's true og:image dimensions fetched at enrich time
  // (the /p/ OG-tag scrape already reads them) and stored on the row for this
  // function to read — the "more IG information" build, deliberately deferred.
  //
  // (dev0699) THE ASSUMPTION IS NOW ONLY A FALLBACK. The "real og:image
  // dimensions fetched at enrich time" the note above deferred already exist:
  // ig.json carries width/height per post, and POST /ig/meta has been handing
  // them to the browser (as m.w/m.h) since dev0671 — nothing was reading them.
  // A grid of 9:16 reels looked perfect because 4:5 is exactly what IG serves
  // for a reel; a grid of OLD square posts (my.microscopic.world, 640×640) had
  // ~25% of every portrait cell filled with IG's caption/footer strip, because
  // cover-fit was scaling to reach a picture bottom 80px lower than the real one.
  // Capped at 4:5: that is the tallest media box IG's embed serves, and erring
  // SHORT only crops a little more (the harmless direction) while erring tall is
  // the leak itself.
  function fit() {
    if (!cellEl.isConnected) return;
    const cw = cellEl.clientWidth, ch = cellEl.clientHeight;
    if (!cw) return;
    // Re-read per fit, not once per mount: /ig/meta is fetched in parallel with
    // the grid build, so the first fit usually runs before the answer lands and
    // _gridRefitIgCells() re-runs this closure when it does.
    const MEDIA_H = _igMediaNatH(cellEl, NAT_W);
    // (dev0608) COVER-fit, was width-fit. Pinning scale to cw/NAT_W meant any
    // cell TALLER than 1.25×its width ran out of picture and filled the
    // remainder with IG's caption — in a 12P/portrait grid that was ~30% of
    // every cell as text. Taking the larger of the two ratios keeps the picture
    // covering the cell and pushes the caption out of view, at the cost of
    // cropping the sides (4:5 media in a 9:16 cell loses ~21% per side). Cells
    // at or below 1.25 aspect — every landscape/square grid — still take the
    // width ratio and render exactly as before. Mirrors dev0502's cover-fit for
    // images in portrait grids.
    // (dev0671) Whole-grid + per-cell ZOOM now reaches IG cells too. It could
    // not before: _gridCellZoomTarget knew about video hosts, images and the
    // ftext montage box, and an IG cell is none of those, so every zoom path —
    // [ ], Ctrl+[ ], Shift+hold, the config's saved per-cell zoom — quietly
    // no-opped on the one cell type that fills a 12P grid. The magnification
    // rides the fit's own scale, which keeps the iframe at its natural 326×620
    // (the reason IG believes it is full-size and maps clicks correctly — cf.
    // the YT tile spinner). Raising the scale shrinks the visible natural-px
    // window below, so the fx/fy crop re-anchors on its own.
    const _z = (typeof _gridZoomForCell === 'function') ? _gridZoomForCell(cellEl) : 1;
    // (dev1170) A row whose Mode is P or S shows its whole shape, centred with
    // black either side, the way G already shows other videos. Fitting the height
    // does that in a wide cell and is the same as the cover-fit in a tall one, so
    // the caption stays out of view either way. A COI or a portrait grid keeps the
    // cover-fit, the same test ordinary videos use (_gridVideoCovers).
    const _md = cellEl._rowData ? rowMode(cellEl._rowData) : '';
    const _whole = (_md === 'P' || _md === 'S') && ch > 0 && !_gridVideoCovers(cellEl);
    const scale = (_whole ? ch / MEDIA_H : Math.max(cw / NAT_W, ch / MEDIA_H)) * (_z > 0 ? _z : 1);
    // (dev0541) Vertical pan from the row's COI fy. A short landscape cell only
    // shows a thin top strip of the scaled IG picture, hiding a subject in its
    // lower half. fy=0 keeps the old top-aligned crop; higher fy slides the
    // visible window down toward the picture bottom. Alt-click lower on the
    // cell to reveal lower content (COI is now allowed on IG cells — gridSetCOI).
    const coi = _gridCOIForCell(cellEl);
    const fy = coi ? coi.fy : 0;
    const winNat = ch ? (ch / scale) : MEDIA_H;
    const panNat = fy * Math.max(0, MEDIA_H - winNat);
    // (dev0608) Horizontal pan, newly meaningful: width-fit left no horizontal
    // overflow, so fx did nothing and left was always 0. Cover-fit crops the
    // sides, so honour fx the same way fy works (0=left, 1=right) and CENTRE by
    // default — fx's 0 default would otherwise hard-left-align every cell.
    const fx = coi ? coi.fx : 0.5;
    const winNatW = scale ? (cw / scale) : NAT_W;
    const panNatX = fx * Math.max(0, NAT_W - winNatW);
    // (dev0671) Transient Shift+drag pan, in screen px like every other cell
    // type — added straight to the offsets rather than through
    // the shared placement, since this frame is positioned, not translated.
    const _pan = (typeof _gridCellPanForCell === 'function') ? _gridCellPanForCell(cellEl) : null;
    const _px = _pan ? (_pan.x || 0) : 0, _py = _pan ? (_pan.y || 0) : 0;
    iframe.style.transform = 'scale(' + scale + ')';
    const _ox = Math.max(0, (cw - NAT_W * scale) / 2);   // (dev1170) centre a narrower picture
    iframe.style.left = (_ox - panNatX * scale + _px) + 'px';
    iframe.style.top = (-(HEADER + panNat) * scale + _py) + 'px';
  }
  iframe._igFit = fit;   // (dev0541) let gridSetCOI re-run the fit after a COI change
  requestAnimationFrame(fit);
  setTimeout(fit, 50);
  if (typeof ResizeObserver !== 'undefined') {
    // (dev0669) One observer per CELL, not per call: _gridEmbedReload re-fits the
    // same cell with a new iframe, and without this every reload left another
    // observer alive re-fitting a detached frame.
    try { if (cellEl._igRO) cellEl._igRO.disconnect(); } catch (_) {}
    cellEl._igRO = new ResizeObserver(fit);
    cellEl._igRO.observe(cellEl);
  }
}

// ── Embed cell arming (dev0604 IG · dev0606 TikTok) ─────────────────────────
// An IG or TikTok embed is a cross-origin iframe: its play button only responds
// to a real click landing INSIDE the frame, and nothing can drive it from out
// here (same wall as V — see _vpWireEmbedGestures). But .grid-interactor (z:100)
// owns every cell click, so the caret was unclickable. Rather than surrender the
// cell's gestures (swipe→V, alt-click COI per dev0541, cut/paste), an embed cell
// is ARMED by a first plain click: the interactor goes inert, the embed takes
// pointer events, and the NEXT click reaches the caret. Moving off disarms.
// Sizing was never the obstacle for IG — fitGridIgFrame keeps the iframe at its
// natural 326×620 and only CSS-scales it, so IG believes it's full-size (cf.
// the YT tile spinner) and clicks map correctly through the transform. TikTok's
// iframe is sized to the cell instead, so on a small cell its player may balk at
// the tile the way YT does; if so, the fix is IG's natural-size + scale trick.
//
// MOUSE ONLY, deliberately: disarm hangs on mouseleave, which touch never
// fires, so a tap would strand the cell inert with no way back to V. Touch
// keeps its gestures and plays in V. Repeats are impossible either way (no JS
// API), so this buys exactly one play per click — which is all either allows.
//
// Both providers are tagged .grid-embed-wrap on the element wrapping their
// iframe: IG at its two build sites (gridShow / gridUpdateCell), TikTok on the
// vidHost in _gridMountVideo, since it rides the normal video branch.
//
// (dev0669) TIMING. The handshake is two clicks, and half a second was not
// enough to land them: the arming click had to press-and-release inside 500ms
// (longer, in dev mode, and hold-to-cut took the cell instead), and the armed
// state died the instant the pointer wandered a pixel outside the cell on its
// way to the caret. All three budgets are now EMBED_CLICK_MS — tripled — and
// leaving the cell only starts a grace timer that coming back cancels.
const EMBED_CLICK_MS = 1500;
let _gridEmbedArmed = null;   // { cell, onLeave, onEnter, onBlur, leaveTmr } — at most one

function _gridIsEmbedCell(cellEl) {
  const row = cellEl && cellEl._rowData;
  if (!row || !row.link || !cellEl.querySelector('.grid-embed-wrap')) return false;
  return !!((window.isInstagramLink && window.isInstagramLink(row.link))
    || (window.isTikTokLink && window.isTikTokLink(row.link))
    || (window.isPinterestLink && window.isPinterestLink(row.link))   // (dev0693)
    || (window.isTibLink && window.isTibLink(row.link))               // (dev1192)
    || (window.is3dLink && window.is3dLink(row.link)));               // (dev1504)
}

function _gridEmbedDisarm() {
  const st = _gridEmbedArmed;
  if (!st) return;
  _gridEmbedArmed = null;
  clearTimeout(st.leaveTmr);
  try { st.cell.removeEventListener('mouseleave', st.onLeave); } catch (_) {}
  try { st.cell.removeEventListener('mouseenter', st.onEnter); } catch (_) {}
  try { window.removeEventListener('blur', st.onBlur); } catch (_) {}
  if (!st.cell.isConnected) return;   // grid re-rendered under us
  const wrap  = st.cell.querySelector('.grid-embed-wrap');
  const frame = wrap && wrap.querySelector('iframe');
  const inter = st.cell.querySelector('.grid-interactor');
  if (wrap)  wrap.style.pointerEvents  = 'none';
  if (frame) frame.style.pointerEvents = 'none';
  if (inter) inter.style.pointerEvents = '';
  st.cell.querySelectorAll('.grid-embed-armed, .grid-embed-new').forEach(el => el.remove());
}

function _gridEmbedArm(cellEl) {
  if (_gridEmbedArmed && _gridEmbedArmed.cell === cellEl) {
    clearTimeout(_gridEmbedArmed.leaveTmr);   // (dev0669) re-click inside the grace window
    return;                                   // already armed
  }
  _gridEmbedDisarm();                                               // one at a time
  // (dev0709) …and one SOUND at a time. Arming is a deliberate click on this
  // cell, so any other embed still talking is now competing with it.
  _gridStopOtherEmbeds(cellEl);
  const wrap  = cellEl.querySelector('.grid-embed-wrap');
  const frame = wrap && wrap.querySelector('iframe');
  const inter = cellEl.querySelector('.grid-interactor');
  if (!wrap || !frame || !inter) return;
  wrap.style.pointerEvents  = 'auto';
  frame.style.pointerEvents = 'auto';
  inter.style.pointerEvents = 'none';
  const st = { cell: cellEl, leaveTmr: 0 };
  // Badge sits above the dead interactor and stays pointer-events:none, so the
  // click still falls through to the embed. Provider colours match V's
  // "Open on …" button so an armed cell reads as the same thing in both screens.
  // (dev0670) Back to 9px: it is a STATE LAMP, not a button — the play click
  // still has to land on the provider's own caret in the middle of the picture,
  // so a big tag only invited clicks on the one corner that opens instagram.com.
  const link = (cellEl._rowData && cellEl._rowData.link) || '';
  const isTT  = !!(window.isTikTokLink && window.isTikTokLink(link));
  const isPin = !!(window.isPinterestLink && window.isPinterestLink(link));   // (dev0693)
  const isTib = !!(window.isTibLink && window.isTibLink(link));               // (dev1192)
  const is3d  = !!(window.is3dLink && window.is3dLink(link));                 // (dev1504)
  const badge = document.createElement('div');
  badge.className = 'grid-embed-armed';
  badge.textContent = is3d ? '3D' : '▶ play';
  badge.style.cssText = 'position:absolute;left:4px;top:4px;z-index:101;pointer-events:none;'
    + 'font:bold 9px monospace;color:#fff;padding:2px 5px;border-radius:3px;'
    + 'background:' + (isTT
        ? 'linear-gradient(135deg,#25F4EE 0%,#000 50%,#FE2C55 100%)'
        : isPin
        ? 'linear-gradient(135deg,#e60023 0%,#bd081c 100%)'
        : isTib
        ? 'linear-gradient(135deg,#a2195b 0%,#5a0f33 100%)'
        : is3d
        ? 'linear-gradient(135deg,#1caad9 0%,#0b4a63 100%)'
        : 'linear-gradient(135deg,#833ab4 0%,#fd1d1d 50%,#fcb045 100%)') + ';'
    + 'text-shadow:0 1px 2px rgba(0,0,0,0.4);';
  cellEl.appendChild(badge);

  // (dev0669) "New embed" chip, opposite corner from the lamp. A provider embed
  // is good for ONE inline play; after that its caret only offers to open the
  // post on instagram.com. This swaps in a fresh iframe so the cell is playable
  // again — see _gridEmbedReload. Unlike the badge it IS clickable, and it turns
  // amber once this cell has spent its play.
  const nu = document.createElement('div');
  nu.className = 'grid-embed-new';
  nu.textContent = '↻';
  nu.title = 'New embed — reload this post so it plays in the cell again (hotkey q · ⇧Q = whole grid)';
  const nuBg = played => 'position:absolute;right:4px;top:4px;z-index:102;cursor:pointer;'
    + 'font:bold 18px monospace;line-height:1;color:#fff;padding:3px 8px;border-radius:5px;'
    + 'border:1px solid rgba(255,255,255,0.35);text-shadow:0 1px 2px rgba(0,0,0,0.4);'
    + 'background:' + (played ? 'rgba(214,138,0,0.92)' : 'rgba(0,0,0,0.55)') + ';';
  nu.style.cssText = nuBg(!!cellEl._embedPlayed);
  // pointerdown too: the interactor is inert while armed, but swallowing the
  // press keeps the chip from reading as a click on the frame underneath.
  nu.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); }, true);
  nu.addEventListener('click', e => {
    e.preventDefault(); e.stopPropagation();
    if (_gridEmbedReload(cellEl)) {
      nu.style.cssText = nuBg(false);
      if (typeof _gridToast === 'function') _gridToast('↻ new embed — click ▶ in the middle of the picture', 1800);
    }
  }, true);
  cellEl.appendChild(nu);

  // (dev0669) Leaving no longer disarms on the spot — it starts a grace timer
  // that re-entering cancels. Touch still never fires either event, so a tap
  // cannot strand the cell inert (the dev0604 reason this stayed mouse-only).
  const onLeave = () => { clearTimeout(st.leaveTmr); st.leaveTmr = setTimeout(_gridEmbedDisarm, EMBED_CLICK_MS); };
  const onEnter = () => clearTimeout(st.leaveTmr);
  cellEl.addEventListener('mouseleave', onLeave);
  cellEl.addEventListener('mouseenter', onEnter);

  // (dev0672) Start the auto-prime clock HERE, on the arm, rather than only from
  // the play signal below. Arming is a deliberate click on this one cell, so the
  // intent to play it is already established, and unlike the blur signal it
  // cannot be missed — if focus never moves the way dev0607 expects, the cell
  // still re-primes. A few seconds of grace covers the gap between arming and
  // finding the caret. Re-priming a cell that was armed but never played costs
  // one reload of a poster that looks identical; missing one leaves a dead cell.
  _gridEmbedPrimeLater(cellEl, (window.igClipDwellMs ? window.igClipDwellMs(link) : 41200) + 3000);

  // (dev0607) The click that starts the embed also moves KEYBOARD focus into
  // its document, and from then on every global hotkey — T above all — is
  // delivered there instead of here. Cross-origin, so we can neither read those
  // keys nor ask for them back: the only move is to not leave focus there.
  // Blur fires after the click has already reached the embed, so taking focus
  // straight back costs the embed nothing (clicks never needed focus, and there
  // is no JS API whose keyboard we'd want). Net: the cell plays AND T still
  // works with the pointer sitting on it.
  const onBlur = () => setTimeout(() => {
    if (document.activeElement !== frame) return;   // focus went elsewhere — not ours to take
    // (dev0669) Focus landing in the frame is the only signal out here that a
    // click actually reached the embed, i.e. that its one play is now spent.
    cellEl._embedPlayed = true;
    if (nu.isConnected) nu.style.cssText = nuBg(true);
    _gridEmbedPrimeLater(cellEl);   // (dev0671) re-prime once the clip has run

    try { frame.blur(); } catch (_) {}
    // Only re-focus while the window is still ours; if the user alt-tabbed away
    // mid-play, window.focus() would try to raise the browser at them.
    if (document.hasFocus()) { try { window.focus(); } catch (_) {} }
  }, 0);
  window.addEventListener('blur', onBlur);

  st.onLeave = onLeave;
  st.onEnter = onEnter;
  st.onBlur  = onBlur;
  _gridEmbedArmed = st;
}

// (dev0669) NEW EMBED — swap a cell's cross-origin iframe for a freshly loaded
// one. IG (and TikTok) hand an embed exactly one inline play: after it, the
// caret stops playing and starts offering to open the post on their site. There
// is no API out here to reset that — but it is per-INSTANCE state, which is why
// the same post plays once in G and again in V. A brand-new iframe is a new
// instance, so the cell gets its play back. Also recovers a frame that has been
// navigated away (a stray click on the header opens the profile inside it): IG
// cells rebuild the src from the row rather than trusting the frame.
// Returns true if a frame was swapped.
function _gridEmbedReload(cellEl) {
  if (!_gridIsEmbedCell(cellEl)) return false;
  const wrap = cellEl.querySelector('.grid-embed-wrap');
  const old  = wrap && wrap.querySelector('iframe');
  if (!wrap || !old) return false;
  const row  = cellEl._rowData || {};
  const isIG = !!(window.isInstagramLink && window.isInstagramLink(row.link || ''));
  const src  = (isIG && window.instagramEmbedUrl) ? window.instagramEmbedUrl(row.link)
                                                  : old.getAttribute('src');
  if (!src) return false;
  // Clone carries the attributes AND the inline style — including the fit
  // transform — so the fresh frame paints in place with no jump.
  const fresh = old.cloneNode(false);
  fresh.removeAttribute('src');
  wrap.insertBefore(fresh, old);
  old.remove();
  fresh.src = src;                       // set after insert: one load, not two
  const armedHere = !!(_gridEmbedArmed && _gridEmbedArmed.cell === cellEl);
  fresh.style.pointerEvents = armedHere ? 'auto' : 'none';
  cellEl._embedPlayed = false;
  clearTimeout(cellEl._primeTmr);                // (dev0671) this IS the prime
  const chip = cellEl.querySelector('.grid-embed-new');
  if (chip) chip.style.background = 'rgba(0,0,0,0.55)';   // amber → primed
  if (isIG) fitGridIgFrame(cellEl, fresh);       // re-attach _igFit + the cell's observer
  else if (typeof _gridApplyZoomToCell === 'function') _gridApplyZoomToCell(cellEl);
  return true;
}

// (dev0671) AUTO-PRIME. The embed cannot be heard finishing (see igMetaFetch),
// so the clip is TIMED instead: ig.json knows every enriched post's durSecs, and
// when that much time has passed since the play click the cell quietly swaps in
// a fresh embed. Net effect on a grid of reels — every cell you have already
// watched goes back to "one click plays me" on its own, no ↻ needed.
//
// The reload is skipped while the pointer is still ON the cell: sitting there is
// what watching a paused/scrubbed clip looks like, and yanking the frame out
// from under it would be the one visibly rude thing this could do. The timer is
// re-armed on mouseleave instead, so it primes as soon as you move away.
function _gridEmbedPrimeLater(cellEl, waitMs) {
  clearTimeout(cellEl._primeTmr);
  const link = (cellEl._rowData && cellEl._rowData.link) || '';
  if (window.is3dLink && window.is3dLink(link)) return;   // (dev1504) a model has no end: keep it as turned
  const dwell = (typeof window.igClipDwellMs === 'function') ? window.igClipDwellMs(link) : 41200;
  const wait = (typeof waitMs === 'number') ? waitMs : dwell;
  cellEl._primeTmr = setTimeout(() => {
    if (!cellEl.isConnected) return;
    if (cellEl.matches(':hover')) {                 // still watching — prime on the way out
      cellEl.addEventListener('mouseleave', () => _gridEmbedPrimeLater(cellEl, 400), { once: true });
      return;
    }
    if (!_gridEmbedReload(cellEl)) return;
    const _secs = Math.round((dwell - 1200) / 1000);
    _gridToast('↻ ' + (cellEl.dataset.cell || 'cell') + ' primed'
      + (_secs && _secs !== window.IG_DEFAULT_DUR ? '  (' + _secs + 's clip)' : ''), 900);
  }, wait);
}

// (dev0709) ONE SOUND AT A TIME on an IG grid. The embeds are cross-origin, so
// there is no mute, no pause and no volume out here — the ONLY lever this side
// of the wall is the one _gridEmbedReload already pulls: swap the iframe for a
// fresh one. A new instance has never played, so the old instance's audio stops
// dead and the cell comes back primed, which is where we wanted it anyway.
//
// So "stop the others" and "prime the others" are literally the same action —
// this is the auto-prime of dev0671, just triggered by a second cell wanting the
// speakers instead of by a clock. Only cells that have actually SPENT their play
// (_embedPlayed, set when focus lands in the frame) are touched: reloading a
// never-played cell would cost a poster reload and silence nothing.
function _gridStopOtherEmbeds(exceptCell) {
  const overlay = document.getElementById('gridOverlay');
  if (!overlay) return 0;
  let n = 0;
  overlay.querySelectorAll('.grid-cell').forEach(c => {
    if (c === exceptCell || !c._embedPlayed) return;
    clearTimeout(c._primeTmr);
    if (_gridEmbedReload(c)) n++;
  });
  return n;
}
// V is the one screen allowed to have the sound to itself (vp.js calls this on
// open), and the grid is still mounted behind it playing whatever it was playing.
window._gridStopEmbedAudio = function() { return _gridStopOtherEmbeds(null); };

// (dev0669) Hotkey/menu entry point: z = the cell under the pointer, ⇧Z = every
// embed on the grid. View-only (no row or c.json writes), so both modes get it.
window.gridNewEmbed = function(all) {
  const overlay = document.getElementById('gridOverlay');
  if (!overlay || overlay.style.display !== 'flex') return;
  const say = (m, ms) => { if (typeof _gridToast === 'function') _gridToast(m, ms || 1400); };
  if (all) {
    let n = 0;
    overlay.querySelectorAll('.grid-cell').forEach(c => { if (_gridEmbedReload(c)) n++; });
    say(n ? '↻ ' + n + ' embed' + (n === 1 ? '' : 's') + ' reloaded — playable again'
          : 'No IG/TikTok embeds on this grid');
    return;
  }
  const cell = _gridHoverCell || (_gridEmbedArmed && _gridEmbedArmed.cell);
  if (!cell)                     { say('Point at an IG/TikTok cell first  (⇧Q = whole grid)'); return; }
  if (!_gridEmbedReload(cell))   { say('Not an IG/TikTok embed cell'); return; }
  say('↻ new embed ' + (cell.dataset.cell || '') + ' — click ▶ in the middle to play', 1800);
};

function fitGridHtmlThumb(cellEl, wrapEl, innerEl, opts) {
  const VIRT_W = 600;
  // (dev1061) opts.fill — pick the canvas width that lets the words FILL the
  // cell (used for a web-link row's quote, _salLinkTextRow). At the fixed 600px
  // canvas a short section is width-bound: in a 5×5 cell (~380px wide) it
  // scaled to 0.63× — 9px type over a mostly empty cell. A narrower canvas wraps
  // the same words into more, shorter lines, and the scale that fits those is
  // larger; a wider one helps a tall section in a wide cell. Every candidate is
  // one layout pass, on one cell, only when it is re-fitted.
  const widths = (opts && opts.fill)
    ? [900, 780, 680, 600, 550, 505, 465, 430, 395, 365, 335, 310, 285, 262, 240, 220]
    : [VIRT_W];
  // (dev0729) Height of this content with EVERY collapsible open. Used as the
  // fit height on cells whose cards the viewer can open in place, so the scale
  // and the offsets below are the same whether the cards are open or closed —
  // tapping a summary reveals its body without the line under the pointer
  // resizing or sliding to a new spot. The temporary open/close fires 'toggle'
  // (async, and the section cell listens for it), so it is flagged and the
  // listener skips a re-fit while it runs. Call only with the transform already
  // cleared and the virtual width set.
  function expandedH() {
    const closed = innerEl.querySelectorAll('details:not([open])');
    if (!closed.length) return 0;
    cellEl._thumbMeasuring = true;
    closed.forEach(d => d.setAttribute('open', ''));
    const h = innerEl.scrollHeight;
    closed.forEach(d => d.removeAttribute('open'));
    cellEl._thumbMeasuring = false;
    return h;
  }
  // (dev0588) The sectioned 1a text cell mutates innerEl (section switch,
  // details toggle) and needs to re-measure — park the fit closure on the cell.
  function fit() {
    if (!cellEl.isConnected || cellEl._thumbMeasuring) return;
    const cw = cellEl.clientWidth;
    const ch = cellEl.clientHeight;
    if (!cw || !ch) return;
    // Reset transform so scrollHeight reflects the natural unscaled
    // height. Without this reset, repeated calls compound their
    // measurements and the fit ratio gets progressively wrong.
    innerEl.style.transform = '';
    let best = null;
    for (const w of widths) {
      innerEl.style.width = w + 'px';
      let h = Math.max(1, innerEl.scrollHeight);
      // Toggleable cell (the sectioned text slide) → lay it out at its open size
      // in both states. Every other thumbnail still fits exactly what it shows.
      if (cellEl._salSect) h = Math.max(h, expandedH());
      const s = Math.min(cw / w, ch / h);
      if (!best || s > best.s + 1e-6) best = { w: w, h: h, s: s };
    }
    const W = best.w, naturalH = best.h, scale = best.s;
    innerEl.style.width = W + 'px';
    innerEl.style.transform = 'scale(' + scale + ')';
    // Center horizontally and vertically inside the cell when the
    // scaled content is smaller than the cell on either axis.
    // (dev0730) …except vertically on a toggleable text cell, which sits a
    // quarter of the way down instead of dead centre — the title line reads as
    // the head of something that opens downward, and the body it reveals has
    // the room to grow there.
    const offX = Math.max(0, (cw - W * scale) / 2);
    const freeY = Math.max(0, ch - naturalH * scale);
    const offY = cellEl._salSect ? freeY * 0.25 : freeY / 2;
    innerEl.style.left = offX + 'px';
    innerEl.style.top  = offY + 'px';
  }
  cellEl._htmlThumbFit = fit;
  // First fit happens on the next animation frame (the grid is mid-
  // build at this point and cells haven't been measured yet). A second
  // pass at 0ms catches images that load asynchronously and resize
  // the natural height after the initial measurement.
  requestAnimationFrame(fit);
  setTimeout(fit, 50);
  // Watch the cell — re-fit on window resize / device rotation.
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(fit);
    ro.observe(cellEl);
  }
}

// ── (dev0588) Sectioned text slide in cell 1a ───────────────────────────────
// A text slide (ltype 't' / VidRange 'text') sitting on grid cell 1a renders
// in SECTIONS: the ftext splits at each top-level <hr> and only the current
// section shows — the portion above the first separator at start — with every
// <details> collapsed. Interactions (both modes; arrows arrive from core.js's
// window-capture dispatcher via window._gridSectionKey):
//   tap a summary line → toggle that one collapsible open/closed
//   → / ←              → next / previous section
//   ↓ / ↑              → expand / collapse every collapsible in the section
// Every other cell keeps the whole-document thumbnail.
// (dev0617) Shared top-level-<hr> section splitter. Takes rendered ftext HTML,
// returns an array of section-HTML strings (always ≥1). Used by the 1a grid
// cell below, the fullscreen text viewer (vp.js) and the Xs slide preview
// (xe.js) so all three break pages at exactly the same separators.
// (dev1266) Optional segMap (an array): filled so segMap[k] = the index of the
// section that raw divider-segment k became (k = how many dividers come before
// it). An empty segment is dropped from the pages, so it maps to the page after
// it. Xe uses this to open Xs on the cursor's section and to jump back.
window._salSplitSections = function (html, segMap) {
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  // A slide saved with a .te-slide color wrapper keeps that wrapper on each
  // section, so the bg/text colors survive the split (and
  // _gridThumbApplySlideColors still finds it).
  let host = tmp, slideWrap = null;
  const only = tmp.children.length === 1 ? tmp.children[0] : null;
  if (only && only.classList && only.classList.contains('te-slide')) { host = only; slideWrap = only; }
  // (dev0593) Hoist any section-divider <hr> that a wrapper swallowed up to a
  // direct child of host, so the top-level split below still sees it. A
  // select-all delete in Xe can leave a stray <h1>/<div> that later absorbs the
  // ══ divider (<h1><div><hr></div></h1>); without this the divider is invisible
  // to the splitter and the whole slide collapses into one section. Skip <hr>
  // inside <details> (those are in-body rules, not section breaks). Unwrapping
  // an ancestor preserves child order, so content on either side of the divider
  // lands in the correct section.
  host.querySelectorAll('hr').forEach(hr => {
    if (hr.closest('details')) return;
    let guard = 0;
    while (hr.parentNode && hr.parentNode !== host && guard++ < 30) {
      const p = hr.parentNode, pp = p.parentNode;
      while (p.firstChild) pp.insertBefore(p.firstChild, p);
      pp.removeChild(p);
    }
  });
  const sections = [];
  let cur = [];
  let seg = 0;   // (dev1266) raw divider-segment counter for segMap
  const flush = () => {
    if (Array.isArray(segMap)) segMap[seg] = sections.length;
    if (!cur.length) return;
    const box = document.createElement('div');
    cur.forEach(n => box.appendChild(n));
    if (!box.textContent.trim() && !box.querySelector('img,video,details,table')) { cur = []; return; }
    if (slideWrap) {
      const w = slideWrap.cloneNode(false);
      w.innerHTML = box.innerHTML;
      sections.push(w.outerHTML);
    } else {
      sections.push(box.innerHTML);
    }
    cur = [];
  };
  Array.from(host.childNodes).forEach(n => {
    if (n.nodeType === 1 && n.tagName === 'HR') { flush(); seg++; }
    else cur.push(n);
  });
  flush();
  if (!sections.length) sections.push(html);
  return sections;
};

// (dev0624→dev0636) A section whose ENTIRE content is a bare cell designation
// ("1a"…"5e", "1L", "1P"…"3P") or "G" is a *pointer page*: viewers show that
// cell's row (or the whole grid) instead of the literal letters. This matcher
// was born inside Xs (xe.js dev0624); it moved here so the V fullscreen text
// viewer (vp.js) — the path slam.com/Gu visitors actually take — applies the
// SAME rule and the two contexts can't diverge again. Returns 'G', a canonical
// cell string ("1b", "1L"), or null.
window._salSectCellSpec = function (sectHtml) {
  const tmp = document.createElement('div');
  tmp.innerHTML = sectHtml || '';
  if (tmp.querySelector('img,video,iframe,hr,table')) return null; // media = not a bare designation
  const t = (tmp.textContent || '').replace(/[ ​]/g, ' ').trim();
  if (/^g$/i.test(t)) return 'G';
  if (t.length === 2 && /[1-9]/.test(t[0]) && /[a-iPL]/i.test(t[1])) {
    const c2 = t[1];
    return t[0] + (/[pl]/i.test(c2) ? c2.toUpperCase() : c2.toLowerCase());
  }
  return null;
};

// (dev1267) SLIDE MEDIA + GESTURES on a full-window text slide. Shared by the
// two places a slide is read full window: Xs (xe.js, a div in this document)
// and the V text reader (vp.js, a srcdoc iframe). One copy, so the two can't
// drift (the dev0636 lesson).
//   el      the element holding the current page (Xs #teSlideContent, the
//           reader iframe's <body>). Its ownerDocument is where we listen.
//   opts.page(dir)  optional: swipe left/right pages. The V reader leaves it
//           out because it already pages on its own swipe.
// What it adds:
//   • a video marked "Start on open" (data-startopen) plays when its page shows
//     (with sound when the browser allows, muted otherwise)
//   • a click on a video WITHOUT controls plays / pauses it; .toggle() is the
//     same for Space (the viewer's key handler calls it)
//   • mouse: hold the left button still for a moment = magnify at the pointer,
//     drag while holding = move the magnified page; (dev1269) the size STAYS
//     after letting go, a drag then moves the page, double-click = normal size
//   • touch: pinch = magnify / shrink (stays), one finger drags while magnified
//   • swipe up / down that STARTS ON A VIDEO = its volume
//   • swipe left / right = next / previous page (when opts.page is given)
// Returns { startOnOpen(), toggle(), reset(), destroy(), zoomed() }.
window._salSlideMedia = function (el, opts) {
  opts = opts || {};
  const doc = el.ownerDocument, win = doc.defaultView;
  const HOLD_MS = 300, MAX = 6, SKIP = 'a,summary,button,input,select,textarea,label,.te-xall,.te-cb';
  let s = 1, tx = 0, ty = 0;
  let ate = 0;              // time a gesture last consumed a press (blocks its click)
  const toast = (m) => { if (typeof window.toast === 'function') window.toast(m, 900); };

  function apply() {
    if (s <= 1.001) { s = 1; tx = 0; ty = 0; el.style.transform = ''; el.style.transformOrigin = ''; return; }
    el.style.transformOrigin = '0 0';
    el.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + s + ')';
  }
  // Keep the content point under screen point m fixed while the scale goes to s2.
  function zoomAt(m, s2) {
    const r = el.getBoundingClientRect();          // with origin 0 0, r.left = o + tx
    const ox = r.left - tx, oy = r.top - ty;
    const qx = (m.x - ox - tx) / s, qy = (m.y - oy - ty) / s;
    s = Math.max(1, Math.min(MAX, s2));
    tx = m.x - ox - s * qx; ty = m.y - oy - s * qy;
    apply();
  }
  function reset() { s = 1; apply(); }

  function vids() { return Array.from(el.querySelectorAll('video')); }
  function playIt(v) {
    try {
      const p = v.play();
      if (p && p.catch) p.catch(() => { v.muted = true; v.play().catch(() => {}); });
    } catch (_) {}
  }
  function togglePlay(v) { if (v.paused || v.ended) playIt(v); else v.pause(); }
  function toggle() {
    const vs = vids();
    if (!vs.length) return false;
    togglePlay(vs.find(v => !v.paused) || vs[0]);
    return true;
  }
  function startOnOpen() {
    reset();
    vids().forEach(v => {
      if (!v.hasAttribute('data-startopen')) return;
      v.muted = v.hasAttribute('muted');
      playIt(v);
    });
  }

  // ── mouse + pen + touch swipes (pointer events) ────────────────────────────
  let p0 = null;   // { x, y, t, id, type, vid, startVol, holdTimer, holding, axis, panBase }
  function inEl(t) { return t && el.contains(t); }
  function onDown(e) {
    if (!inEl(e.target) || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (p0 && e.pointerType === 'touch') { p0 = null; return; }   // a second finger = pinch (touch events)
    const vid = e.target.closest ? e.target.closest('video') : null;
    p0 = { x: e.clientX, y: e.clientY, t: Date.now(), id: e.pointerId, type: e.pointerType,
           vid: vid, startVol: vid ? (vid.muted ? 0 : vid.volume) : 0, holding: false, axis: null,
           panBase: { tx: tx, ty: ty } };
    // (dev1268) A mouse press on a video: stop the browser's own drag / text
    // selection, which swallowed the volume drag on the computer (no % shown).
    if (vid && e.pointerType === 'mouse') e.preventDefault();
    // (dev1313) A mouse press on a picture, or anywhere while magnified: stop the
    // browser's own image drag / text selection, which cancelled the pan in Xs.
    else if (e.pointerType === 'mouse' && (s > 1.05 || (e.target.closest && e.target.closest('img')))) e.preventDefault();
    if (e.pointerType === 'mouse' && !(e.target.closest && e.target.closest(SKIP))) {
      p0.holdTimer = setTimeout(() => {
        if (!p0 || p0.axis) return;
        p0.holding = true;
        el.style.userSelect = 'none';
        try { doc.getSelection().removeAllRanges(); } catch (_) {}
        const m = { x: p0.x, y: p0.y };
        p0.grow = setInterval(() => {
          if (!p0 || !p0.holding || s >= MAX) return;
          zoomAt(p0.m || m, s * 1.06);
        }, 40);
      }, HOLD_MS);
    }
  }
  function onMove(e) {
    if (!p0 || e.pointerId !== p0.id) return;
    const dx = e.clientX - p0.x, dy = e.clientY - p0.y;
    if (p0.holding) {                                   // magnifier: follow the pointer
      if (p0.last) { tx += e.clientX - p0.last.x; ty += e.clientY - p0.last.y; apply(); }
      p0.last = { x: e.clientX, y: e.clientY };
      p0.m = { x: e.clientX, y: e.clientY };
      return;
    }
    // (dev1268) On a video a small move already decides the direction, so a
    // slow volume drag is not taken over by the hold-to-magnify timer.
    if (!p0.axis && Math.hypot(dx, dy) > (p0.vid ? 5 : 12)) {
      p0.axis = Math.abs(dy) > Math.abs(dx) ? 'v' : 'h';
      clearTimeout(p0.holdTimer);
    }
    // (dev1313) Volume only at normal size: magnified, an up/down drag pans.
    if (p0.axis === 'v' && p0.vid && s <= 1.05) {       // volume, starting on a video
      const v = Math.max(0, Math.min(1, p0.startVol - dy / 250));
      p0.vid.volume = v;
      p0.vid.muted = v === 0;
      p0.volShown = Math.round(v * 100);
      // (dev1269) Shown at the pointer, not mid-screen. Inside the V reader's
      // iframe the pointer is in the frame's coordinates: add the frame's corner.
      let fx = 0, fy = 0;
      try { if (win.frameElement) { const fr = win.frameElement.getBoundingClientRect(); fx = fr.left; fy = fr.top; } } catch (_) {}
      if (typeof window.toast === 'function') {
        window.toast('Volume ' + p0.volShown + '%', 900, { atXY: { x: e.clientX + fx, y: e.clientY + fy } });
      }
      e.preventDefault();
    } else if (p0.axis && s > 1.05) {                   // a drag pans while magnified (dev1269: mouse too)
      tx = p0.panBase.tx + dx; ty = p0.panBase.ty + dy; apply();
      el.style.userSelect = 'none';
      try { doc.getSelection().removeAllRanges(); } catch (_) {}
      e.preventDefault();
    }
  }
  function onUp(e) {
    if (!p0 || e.pointerId !== p0.id) return;
    const g = p0; p0 = null;
    clearTimeout(g.holdTimer); clearInterval(g.grow);
    el.style.userSelect = '';
    const dx = e.clientX - g.x, dy = e.clientY - g.y, ms = Date.now() - g.t;
    if (g.holding) {                                    // (dev1269) let go = the size stays
      ate = Date.now();
      e.stopPropagation(); return;
    }
    if (g.axis === 'v' && g.vid && g.volShown != null) { ate = Date.now(); e.stopPropagation(); return; }
    if (s > 1.05 && g.axis) { ate = Date.now(); e.stopPropagation(); return; }   // a pan, not a swipe
    if (opts.page && g.axis === 'h' && Math.abs(dx) > 55 && ms < 800) {
      ate = Date.now();
      opts.page(dx < 0 ? 1 : -1);
      e.stopPropagation();
    }
  }
  function onCancel(e) {
    if (!p0 || e.pointerId !== p0.id) return;
    clearTimeout(p0.holdTimer); clearInterval(p0.grow);
    el.style.userSelect = '';
    p0 = null;
  }
  // (dev1269) Double-click while magnified = back to normal size (and nothing
  // else: the V reader's double-click open/shut-all waits until you are at 1x).
  function onDbl(e) {
    if (!inEl(e.target) || s <= 1.05) return;
    e.preventDefault(); e.stopPropagation();
    reset();
  }
  // A click on a video with no controls = play / pause. Not after a gesture.
  function onClick(e) {
    if (!inEl(e.target)) return;
    if (Date.now() - ate < 350) { e.preventDefault(); e.stopPropagation(); return; }
    const v = e.target.closest ? e.target.closest('video') : null;
    if (!v || v.hasAttribute('controls')) return;
    e.preventDefault(); e.stopPropagation();
    togglePlay(v);
  }

  // ── touch pinch (touch events, so one-finger scrolling stays native) ───────
  let pinch = null;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const mid = (t) => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 });
  function onTStart(e) {
    if (!inEl(e.target)) return;
    if (e.touches.length === 2) { p0 = null; pinch = { d: dist(e.touches), s: s }; }
  }
  function onTMove(e) {
    if (pinch && e.touches.length === 2) {
      e.preventDefault();
      zoomAt(mid(e.touches), pinch.s * dist(e.touches) / pinch.d);
      return;
    }
    // Swipe up/down on a video, or a pan while magnified: stop the page scrolling.
    if (p0 && p0.type === 'touch' && ((p0.vid && p0.axis === 'v') || s > 1.05)) e.preventDefault();   // (dev1313) zoomed: pan, not volume (onMove)
  }
  function onTEnd(e) {
    if (pinch && e.touches.length < 2) { pinch = null; ate = Date.now(); }
  }

  // Window capture: runs before the viewer's own document-level swipe handlers,
  // so a gesture this consumes (volume, magnify) never also pages or closes.
  const L = [
    ['pointerdown', onDown], ['pointermove', onMove], ['pointerup', onUp],
    ['pointercancel', onCancel], ['click', onClick],
    ['touchstart', onTStart], ['touchmove', onTMove], ['touchend', onTEnd], ['touchcancel', onTEnd],
  ];
  // (dev1268) No native drag of a video out of the slide.
  // (dev1313) Nor of a picture: a native image drag cancelled the pan.
  function onDrag(e) { if (inEl(e.target) && e.target.closest && (e.target.closest('video') || e.target.closest('img') || s > 1.05)) e.preventDefault(); }
  L.push(['dragstart', onDrag]);
  L.push(['dblclick', onDbl]);
  L.forEach(([n, f]) => win.addEventListener(n, f, { capture: true, passive: false }));
  return {
    startOnOpen: startOnOpen,
    toggle: toggle,
    reset: reset,
    zoomed: () => s > 1.05,
    destroy: () => { L.forEach(([n, f]) => win.removeEventListener(n, f, { capture: true, passive: false })); reset(); },
  };
};

// (dev0933) A row's PROSE is read through this, never through row.ftext, on any
// path whose output a viewer sees. In Spanish it hands back the ftext.es.json
// copy for that UID; in English, on a row with no translation, or with lang.js
// removed entirely, it hands back exactly the string the call site used before.
//
// The line that decides whether to wrap a read: does this value end up on the
// SCREEN, or does it end up in a decision, a measurement, or a save? Existence
// gates (`row.ftext && !row.link`), the ftext-size columns, the image-source
// scan and every write stay on row.ftext — a translation must never change what
// kind of row this is, how big the app thinks it is, or what lands on disk.
const _rowFtext = (row) => (typeof window.salFtext === 'function')
  ? window.salFtext(row)
  : ((row && row.ftext) || '');

function _gridSectionSetup(cell, wrap, inner, row) {
  const _src = _rowFtext(row);
  const html = (typeof renderFtext === 'function') ? renderFtext(_src) : _src;
  const sections = window._salSplitSections(html);
  // (dev0643) Resume on the section the viewer last left — leaving the 1a cell
  // for ANY reason (into V, out to the menu, a config switch, a grid rebuild)
  // used to snap it back to section 0. Remember the last index per row UID (the
  // fullscreen reader writes the same map, so paging there is honored too).
  window._salSectIdxByUid = window._salSectIdxByUid || {};
  let startIdx = window._salSectIdxByUid[row.UID] || 0;
  if (!(startIdx >= 0 && startIdx < sections.length)) startIdx = 0;
  cell._salSect = { list: sections, idx: startIdx, inner: inner, uid: row.UID };
  // (dev0729) No re-fit on 'toggle' any more. fitGridHtmlThumb now sizes this
  // cell for its FULLY EXPANDED content, so opening a card needs no new fit —
  // and re-fitting here would be self-feeding, since the fit itself opens and
  // closes the cards to measure them.
  _gridSectionRender(cell);
}

function _gridSectionRender(cell) {
  const s = cell._salSect;
  if (!s) return;
  s.inner.innerHTML = s.list[s.idx] || '';
  // Start collapsed — a tap on the summary (or ↓) reveals the hidden body.
  s.inner.querySelectorAll('details[open]').forEach(d => d.removeAttribute('open'));
  // (dev0643) Persist the current section so a later rebuild resumes here.
  if (s.uid != null) {
    window._salSectIdxByUid = window._salSectIdxByUid || {};
    window._salSectIdxByUid[s.uid] = s.idx;
  }
  if (cell._htmlThumbFit) requestAnimationFrame(cell._htmlThumbFit);
}

// Which <summary> sits under viewport point (x,y) in this cell? Cell content
// is pointer-events:none BELOW the interactor, and elementFromPoint skips
// pointer-events:none targets — so momentarily flip both, probe, restore.
// (dev0763) A ▼▼/▶▶ expand-all icon counts as a hit too — same probe, and the
// caller branches on what came back. Without this the icon is dead in a cell:
// the document-level handler in core.js never sees the click.
function _gridSectionSummaryAt(cell, x, y) {
  const s = cell._salSect;
  if (!s || !s.inner.isConnected) return null;
  const wrap = s.inner.parentNode;
  const inter = cell.querySelector('.grid-interactor');
  const pw = wrap.style.pointerEvents, pi = inter ? inter.style.pointerEvents : '';
  wrap.style.pointerEvents = 'auto';
  if (inter) inter.style.pointerEvents = 'none';
  const el = document.elementFromPoint(x, y);
  wrap.style.pointerEvents = pw || 'none';
  if (inter) inter.style.pointerEvents = pi;
  const sum = (el && el.closest) ? (el.closest('.te-xall') || el.closest('summary')) : null;
  return (sum && cell.contains(sum)) ? sum : null;
}

function _gridSectionToggleSummary(cell, sum) {
  // (dev0763) An expand-all/collapse-all icon, not a summary line.
  if (sum.classList && sum.classList.contains('te-xall')) {
    if (typeof window._salXAllToggle === 'function') window._salXAllToggle(sum);
    if (cell._htmlThumbFit) cell._htmlThumbFit();
    return;
  }
  const d = sum.closest('details');
  if (!d) return;
  if (d.hasAttribute('open')) d.removeAttribute('open');
  else d.setAttribute('open', '');
  if (cell._htmlThumbFit) cell._htmlThumbFit();
}

// Arrow-key section nav for the 1a text slide — called from core.js's
// window-capture dispatcher while G is open. Returns true when consumed;
// false (no t cell to act on) leaves arrows inert as before.
// (dev0644) ↑ now EXPANDS a t cell to the full-window reader (↓ inside the
// reader returns to G — see vpKeyHandler); the old ↓/↑ = expand/collapse-all
// collapsibles is gone. Target cell: the hovered t cell (desktop mouse),
// else 1a, else the first t cell in the grid.
// (dev0895) Swipe UP on a cell = the ↑ hotkey: expand THIS cell to the full
// window. Text/card cells open the reader on the section the cell is showing;
// anything else goes to the ordinary fullscreen view.
function _gridExpandCell(cell) {
  if (!cell || !cell._rowData) return false;
  _lastGridRow = cell._rowData;
  window._vpSectStart = _gridCardSectionIdx(cell);
  // (dev1488) A FLASH CARD: swipe up opens its TEXT (the page after the
  // picture), or the text it is turned to. The picture full screen is the swipe
  // right; the two swipes used to open the same page.
  if (_gridCardParts(cell._rowData)) window._vpSectStart = Math.max(1, window._vpSectStart | 0);
  gridOpenFullscreen(cell._rowData);
  return true;
}

// (dev1061) ←/→ page the HOVERED sectioned cell when there is one (a web-link
// quote can be sectioned in any cell now, not only 1a), else 1a as before.
// A swipe passes the swiped cell as `target`.
window._gridSectionKey = function (key, target) {
  // (dev1189) Slide grid: ←/→ turn the slide — unless the pointer is on a 1a
  // that is itself a paged text, which keeps its own paging.
  if ((key === 'ArrowRight' || key === 'ArrowLeft') && _gridSlideN()
      && document.getElementById('gridSlidePane')) {
    const h = target || _gridHoverCell;
    if (!(h && h._salSect && h._salSect.inner && h._salSect.inner.isConnected)) {
      _gridSlideNav(key === 'ArrowRight' ? 1 : -1);
      return true;
    }
  }
  if (key === 'ArrowUp') {
    let tc = (_gridHoverCell && _gridHoverCell._rowData
              && _gridIsTextRow(_gridHoverCell._rowData)) ? _gridHoverCell : null;
    if (!tc) {
      const all = [...document.querySelectorAll('#gridContainer .grid-cell')]
        .filter(c => c._rowData && _gridIsTextRow(c._rowData));
      tc = all.find(c => c.dataset && c.dataset.cell === '1a') || all[0] || null;
    }
    if (!tc) return false;
    _lastGridRow = tc._rowData;
    // Open the reader on the SAME section the cell is showing (dev0617 hint).
    window._vpSectStart = _gridCardSectionIdx(tc);
    gridOpenFullscreen(tc._rowData);
    return true;
  }
  if (key === 'ArrowDown') return false;   // ↓ only acts inside the reader
  const _paged = c => !!(c && c._salSect && c._salSect.inner && c._salSect.inner.isConnected);
  const cell = _paged(target) ? target
             : _paged(_gridHoverCell) ? _gridHoverCell
             : document.querySelector('#gridContainer .grid-cell[data-cell="1a"]');
  if (!cell || !cell._salSect || !cell._salSect.inner.isConnected) return false;
  const s = cell._salSect;
  if (key === 'ArrowRight' || key === 'ArrowLeft') {
    const dir = key === 'ArrowRight' ? 1 : -1;
    const ni = s.idx + dir;
    if (ni < 0 || ni >= s.list.length) {
      _gridToast(dir > 0 ? 'Last section' : 'First section', 900);
      return true;
    }
    s.idx = ni;
    _gridSectionRender(cell);
    if (s.list.length > 1) _gridToast('Section ' + (ni + 1) + '/' + s.list.length, 900);
    return true;
  }
  return false;
};

// (dev0644) After the fullscreen reader closes, re-render any sectioned cell
// whose persisted page (written by the reader's _vpSectNav into
// _salSectIdxByUid) moved on — so the t cell is "back in frame" on the page
// the reader left off. Called from vpClose.
window._gridSectionSyncAll = function () {
  // (dev0888) Leaving the full-window reader also turns every card back to its
  // picture. You expanded a card to read it; coming back should hand you the
  // grid you left, not a board of exposed answers.
  _gridCardFrontOthers(null);
  document.querySelectorAll('#gridContainer .grid-cell').forEach(cell => {
    const s = cell._salSect;
    if (!s || s.uid == null || !s.inner.isConnected) return;
    const want = (window._salSectIdxByUid || {})[s.uid];
    if (typeof want === 'number' && want !== s.idx
        && want >= 0 && want < s.list.length) {
      s.idx = want;
      _gridSectionRender(cell);
    }
  });
};

// ── (dev1189) N* SLIDE GRID ─────────────────────────────────────────────────
// A c.json config whose 1a starts "5*", "4*" or "3*" is a SLIDE GRID: an N×N
// grid where 1a is a normal cell (picture, video or text) and the whole rest of
// the grid is one text slide. 1b holds the UID of the SCRIPT row; its ftext is
// the slides, one page per ══ divider (the same splitter as everywhere else).
//   1a = "4*"        4×4, 1a starts empty
//   1a = "4*2276"    4×4, 1a starts on UID 2276 ("/zoom" suffix still works)
// Inside the script:
//   *nnnn/  at the START of a page  → 1a switches to UID nnnn when the page
//                                     opens (not shown as text)
//   a number at the start of a page → seconds before it moves on by itself
//                                     (0 / none = wait for →); either order
//                                     with the marker: "*2276/ 8 …" or "8 *2276/ …"
//   *nnnn/words/  anywhere else     → an orange link "words"; clicking it puts
//   *nnnn/word                         UID nnnn in 1a. The page is NOT split.
// 5/4/3 resize 1a live (view-only; Ctrl+Alt+G saves the new size). ←/→, the
// ‹ › buttons and a touch swipe on the slide turn pages. A page with no marker
// keeps whatever 1a shows going forward; going BACK across a marker puts that
// earlier page's media back.
// Config-only: the T-source fallback never renders this layout.
var _gridSlideState = null;
var _gridSlideRO = null;
// A leading "*UID/" or a leading number (followed by a space, a "*", or the end).
var _SLIDE_LEAD_RE = /^\s*(?:\*(\d[\w-]*)\/|(\d+(?:\.\d*)?|\.\d+)(?=\s|\*|$))/;
// "*UID/words/" (closing slash) or "*UID/word" (one word, no closing slash).
var _SLIDE_LINK_RE = /\*(\d[\w-]*)\/(?:([^\/\n*<>]{1,60}?)\/|([^\s\/*<>]*))/g;

// 3 / 4 / 5 from a config's 1a marker, else 0.
function _gridSlideMarkerN(cfg) {
  const m = /^\s*([345])\s*\*/.exec(String((cfg && cfg['1a']) || ''));
  return m ? parseInt(m[1], 10) : 0;
}
// The live slide-grid size (a 5/4/3 press beats the marker), or 0 when the
// active grid is not a slide grid.
function _gridSlideN() {
  if (_gridSource !== 'C' || !_gridActiveConfig) return 0;
  const n = _gridSlideMarkerN(_gridActiveConfig);
  if (!n) return 0;
  const st = _gridSlideState;
  return (st && st.cfg === _gridActiveConfig && st.liveN) ? st.liveN : n;
}
// 'S5' → 5; anything else → 0.
function _gridSlideDims(layout) {
  const m = /^S([345])$/.exec(String(layout || ''));
  return m ? parseInt(m[1], 10) : 0;
}

function _gridSlideRowByUid(uid) {
  if (!uid || typeof data === 'undefined' || !Array.isArray(data)) return null;
  return data.find(r => r && String(r.UID) === String(uid)) || null;
}
function _gridSlideRowLabel(uid) {
  const r = _gridSlideRowByUid(uid);
  return (r && (r.n1 || r.VidTitle || r.t1)) || ('UID ' + uid);
}

// One page's HTML → { uid, secs, html }: lead marker/number taken off the
// front, every other *UID/ turned into a .sal-slide-link.
function _gridSlideParsePage(pageHtml) {
  const tpl = document.createElement('template');
  tpl.innerHTML = pageHtml;
  const root = tpl.content;
  const out = { uid: '', secs: null, html: '' };
  for (let guard = 0; guard < 4; guard++) {
    const tn = _salFirstTextNode(root);
    if (!tn) break;
    let t = tn.nodeValue, m, took = false;
    while ((m = _SLIDE_LEAD_RE.exec(t))) {
      if (m[1]) { if (out.uid) break; out.uid = m[1]; }
      else { if (out.secs !== null) break; out.secs = parseFloat(m[2]); }
      t = t.slice(m[0].length);
      took = true;
    }
    if (!took) break;
    t = t.replace(/^\s+/, '');
    if (t) { tn.nodeValue = t; break; }
    // Only directives in this text node: drop it and any block it empties.
    let p = tn.parentNode;
    tn.remove();
    while (p && p !== root && p.nodeType === 1
           && !p.textContent.replace(/\s/g, '')
           && !p.querySelector('img,video,iframe,audio,svg,canvas,hr,table')) {
      const up = p.parentNode;
      p.remove();
      p = up;
    }
  }
  // Body links. Text inside an existing link / code is left alone.
  const texts = [];
  (function walk(n) {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) { if (c.nodeValue.indexOf('*') >= 0) texts.push(c); }
      else if (c.nodeType === 1 && !/^(a|code|pre|script|style)$/i.test(c.nodeName)) walk(c);
    }
  })(root);
  texts.forEach(tn => {
    const s = tn.nodeValue, doc = tn.ownerDocument;
    const frag = doc.createDocumentFragment();
    let m, last = 0, any = false;
    _SLIDE_LINK_RE.lastIndex = 0;
    while ((m = _SLIDE_LINK_RE.exec(s))) {
      let label = (m[2] != null) ? m[2] : (m[3] || '');
      let tail = '';
      if (m[2] == null) {   // one-word form: trailing punctuation is not the link
        const pm = /[.,;:!?)\]]+$/.exec(label);
        if (pm) { tail = pm[0]; label = label.slice(0, -tail.length); }
      }
      frag.appendChild(doc.createTextNode(s.slice(last, m.index)));
      const a = doc.createElement('a');
      a.className = 'sal-slide-link';
      a.setAttribute('data-uid', m[1]);
      a.setAttribute('href', '#');
      a.setAttribute('title', 'Show UID ' + m[1] + ' in 1a');
      a.textContent = label.trim() || ('▶ ' + _gridSlideRowLabel(m[1]));
      frag.appendChild(a);
      if (tail) frag.appendChild(doc.createTextNode(tail));
      last = m.index + m[0].length;
      any = true;
    }
    if (!any) return;
    frag.appendChild(doc.createTextNode(s.slice(last)));
    tn.parentNode.replaceChild(frag, tn);
  });
  out.html = tpl.innerHTML;
  return out;
}

// The media in force on page i: the nearest page-start marker at or before it,
// else the config's starting UID.
function _gridSlideEffUid(st, i) {
  for (let j = Math.min(i, st.pages.length - 1); j >= 0; j--)
    if (st.pages[j] && st.pages[j].uid) return st.pages[j].uid;
  return st.startUid || '';
}

// Build (or refresh) the state for the active config. Pages are re-parsed when
// the script's ftext changes (edited in Xe and back), keeping the page index.
function _gridSlideEnsureState() {
  const cfg = _gridActiveConfig;
  if (!cfg || !_gridSlideMarkerN(cfg)) return null;
  let st = _gridSlideState;
  if (!st || st.cfg !== cfg) {
    st = _gridSlideState = { cfg: cfg, liveN: 0, idx: 0, src: null, scriptUid: null,
      pages: [], uid: '', shownUid: null, timer: null, fresh: true,
      startUid: _gridParseCellVal(cfg['1a']).uid };
  }
  const scriptUid = _gridParseCellVal(cfg['1b']).uid;
  const srow = _gridSlideRowByUid(scriptUid);
  const src = srow ? _rowFtext(srow) : '';
  if (st.src !== src || st.scriptUid !== scriptUid) {
    st.src = src;
    st.scriptUid = scriptUid;
    st.scriptFound = !!srow;
    const html = src ? ((typeof renderFtext === 'function') ? renderFtext(src) : src) : '';
    st.pages = html ? window._salSplitSections(html).map(_gridSlideParsePage) : [];
    if (st.idx >= st.pages.length) st.idx = Math.max(0, st.pages.length - 1);
  }
  // Until the script has pages (ml.json may still be arriving), keep re-deriving.
  if (st.fresh) { st.uid = _gridSlideEffUid(st, st.idx); if (st.pages.length) st.fresh = false; }
  return st;
}

function _gridSlideMediaRow() {
  const st = _gridSlideEnsureState();
  return st ? _gridSlideRowByUid(st.uid) : null;
}

function _gridSlideCss() {
  if (document.getElementById('salSlidePaneCss')) return;
  const st = document.createElement('style');
  st.id = 'salSlidePaneCss';
  st.textContent =
      '#gridSlidePane .grid-slide-body{position:absolute;inset:0;padding:12px 18px 34px;'
    + 'box-sizing:border-box;overflow:hidden;font-family:Arial,sans-serif;line-height:1.4;}'
    + '#gridSlidePane .grid-slide-spacer{float:left;}'
    + '#gridSlidePane h1{font-size:2em;}#gridSlidePane h2{font-size:1.5em;}'
    + '#gridSlidePane h3{font-size:1.25em;}#gridSlidePane h4{font-size:1.1em;}'
    + '#gridSlidePane h1,#gridSlidePane h2,#gridSlidePane h3,#gridSlidePane h4,'
    + '#gridSlidePane h5,#gridSlidePane h6{font-weight:bold;margin:0 0 0.35em;}'
    + '#gridSlidePane p{margin:0 0 0.5em;}'
    + '#gridSlidePane img,#gridSlidePane video{max-width:100%;height:auto;max-height:45vh;}'
    + '#gridSlidePane summary{cursor:pointer;color:#2563eb;font-weight:bold;}'
    + '#gridSlidePane a.sal-slide-link{color:#e07b00;font-weight:bold;'
    + 'text-decoration:underline dotted;text-underline-offset:3px;cursor:pointer;}'
    + '#gridSlidePane a.sal-slide-link.sal-on{background:rgba(224,123,0,0.2);'
    + 'border-radius:3px;box-shadow:0 0 0 2px rgba(224,123,0,0.2);}'
    + '#gridSlidePane .grid-slide-nav{position:absolute;right:8px;bottom:5px;z-index:3;'
    + 'display:flex;gap:6px;align-items:center;font:12px monospace;color:#888;'
    + 'user-select:none;-webkit-user-select:none;}'
    + '#gridSlidePane .grid-slide-nav button{width:30px;height:24px;border-radius:5px;'
    + 'border:1px solid rgba(128,128,128,0.55);background:rgba(128,128,128,0.12);'
    + 'color:inherit;font-size:16px;line-height:1;cursor:pointer;padding:0;}';
  document.head.appendChild(st);
}

// Called from gridShow once the 1a cell exists.
function _gridSlideBuild(container) {
  const st = _gridSlideEnsureState();
  if (!st) return;
  _gridSlideCss();
  if (typeof _ensureGridThumbTableCss === 'function') _ensureGridThumbTableCss();
  const c1 = container.querySelector('.grid-cell[data-cell="1a"]');
  if (c1) c1.style.zIndex = '2';   // above the pane, which spans the whole grid
  st.shownUid = (c1 && c1._rowData) ? String(c1._rowData.UID) : '';

  const pane = document.createElement('div');
  pane.id = 'gridSlidePane';
  pane.style.cssText = 'grid-row:1 / -1;grid-column:1 / -1;position:relative;z-index:1;'
    + 'overflow:hidden;background:#fff;color:#222;';
  const body = document.createElement('div');
  body.className = 'grid-slide-body grid-html-thumb';
  const spacer = document.createElement('div');
  spacer.className = 'grid-slide-spacer';
  const content = document.createElement('div');
  content.className = 'grid-slide-content';
  body.appendChild(spacer);
  body.appendChild(content);
  pane.appendChild(body);

  const nav = document.createElement('div');
  nav.className = 'grid-slide-nav';
  const bPrev = document.createElement('button'); bPrev.textContent = '‹'; bPrev.title = 'Previous slide (←)';
  const cnt = document.createElement('span'); cnt.className = 'grid-slide-count';
  const bNext = document.createElement('button'); bNext.textContent = '›'; bNext.title = 'Next slide (→)';
  bPrev.addEventListener('click', e => { e.stopPropagation(); _gridSlideNav(-1); });
  bNext.addEventListener('click', e => { e.stopPropagation(); _gridSlideNav(1); });
  nav.appendChild(bPrev); nav.appendChild(cnt); nav.appendChild(bNext);
  pane.appendChild(nav);

  // Orange *UID/ links → that UID in 1a.
  pane.addEventListener('click', e => {
    const a = (e.target && e.target.closest) ? e.target.closest('a.sal-slide-link') : null;
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    _gridSlideShowUid(a.getAttribute('data-uid'));
  });
  // Opening a collapsible changes the height — refit. (toggle does not bubble;
  // capture still sees it.)
  pane.addEventListener('toggle', () => _gridSlideFit(), true);
  // Touch swipe on the slide turns the page. Mouse drags are left for selecting.
  let sx = null, sy = null;
  pane.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') { sx = null; return; }
    sx = e.clientX; sy = e.clientY;
  });
  pane.addEventListener('pointerup', e => {
    if (sx == null) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    sx = sy = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > 1.5 * Math.abs(dy)) _gridSlideNav(dx < 0 ? 1 : -1);
  });

  container.appendChild(pane);
  if (_gridSlideRO) { try { _gridSlideRO.disconnect(); } catch (_) {} }
  if (typeof ResizeObserver !== 'undefined') {
    _gridSlideRO = new ResizeObserver(() => _gridSlideFit());
    _gridSlideRO.observe(pane);
    if (c1) _gridSlideRO.observe(c1);
  }
  _gridSlideRender();
}

function _gridSlideRender() {
  const st = _gridSlideState;
  const pane = document.getElementById('gridSlidePane');
  if (!st || !pane) return;
  const body = pane.querySelector('.grid-slide-body');
  const content = pane.querySelector('.grid-slide-content');
  const pg = st.pages[st.idx];
  if (pg) {
    content.innerHTML = pg.html;
  } else {
    const why = !st.scriptUid ? 'put the UID of the script row in 1b'
      : !st.scriptFound ? '1b names UID ' + st.scriptUid + ', which is not in T'
      : 'UID ' + st.scriptUid + ' has no text yet (E on it in T to write it)';
    content.innerHTML = '<p style="opacity:0.6;">Slide grid: ' + escH(why) + '.</p>';
  }
  pane.style.background = '#fff';
  body.style.color = '#222';
  _gridThumbApplySlideColors(pane, body);
  _gridSlideMarkLinks();
  const cnt = pane.querySelector('.grid-slide-count');
  if (cnt) {
    cnt.textContent = st.pages.length
      ? (st.idx + 1) + '/' + st.pages.length + ((pg && pg.secs > 0) ? ' ⏱' + pg.secs + 's' : '')
      : '';
  }
  content.querySelectorAll('img').forEach(img => {
    if (!img.complete) img.addEventListener('load', _gridSlideFit, { once: true });
  });
  _gridSlideFit();
  _gridSlideArmTimer();
}

// Highlight the link whose UID is the one 1a is showing.
function _gridSlideMarkLinks() {
  const st = _gridSlideState;
  const pane = document.getElementById('gridSlidePane');
  if (!st || !pane) return;
  pane.querySelectorAll('a.sal-slide-link').forEach(a =>
    a.classList.toggle('sal-on', a.getAttribute('data-uid') === String(st.uid)));
}

// Fit: a float the size of 1a (plus a margin) so the text runs beside it, then
// the largest font size whose text still fits the pane. If even the smallest
// does not fit, the slide scrolls.
function _gridSlideFit() {
  const pane = document.getElementById('gridSlidePane');
  if (!pane || !pane.isConnected) return;
  const body = pane.querySelector('.grid-slide-body');
  const spacer = pane.querySelector('.grid-slide-spacer');
  const c1 = document.querySelector('#gridContainer .grid-cell[data-cell="1a"]');
  const pr = pane.getBoundingClientRect();
  if (!pr.width || !pr.height) return;   // overlay still hidden — gridShow refits
  const cs = getComputedStyle(body);
  const padL = parseFloat(cs.paddingLeft) || 0, padT = parseFloat(cs.paddingTop) || 0;
  if (c1) {
    const r = c1.getBoundingClientRect();
    const gap = Math.max(10, pr.width * 0.01);
    spacer.style.width  = Math.max(0, r.right  - pr.left - padL + gap) + 'px';
    spacer.style.height = Math.max(0, r.bottom - pr.top  - padT + gap * 0.5) + 'px';
  }
  body.style.overflowY = 'hidden';
  const fits = f => { body.style.fontSize = f + 'px'; return body.scrollHeight <= body.clientHeight + 1; };
  let lo = 9, hi = Math.max(14, Math.min(48, Math.round(pr.height / 12))), best = lo;
  if (fits(hi)) best = hi;
  else {
    for (let i = 0; i < 9 && hi - lo > 0.5; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) { best = mid; lo = mid; } else hi = mid;
    }
  }
  if (!fits(best)) body.style.overflowY = 'auto';
}

// Put `uid` in 1a (no-op when it is already there).
function _gridSlideSync1a() {
  const st = _gridSlideState;
  if (!st) return;
  const want = String(st.uid || '');
  if (want === String(st.shownUid || '')) { _gridSlideMarkLinks(); return; }
  const row = _gridSlideRowByUid(want);
  if (want && !row) _gridToast('⚠ UID ' + want + ' is not in T', 1600);
  gridUpdateCell('1a', row);
  const c1 = document.querySelector('#gridContainer .grid-cell[data-cell="1a"]');
  if (c1) c1.style.zIndex = '2';
  st.shownUid = row ? String(row.UID) : '';
  _gridSlideMarkLinks();
}

function _gridSlideShowUid(uid) {
  const st = _gridSlideState;
  if (!st || !uid) return;
  st.uid = String(uid);
  _gridSlideSync1a();
}

function _gridSlideNav(dir) {
  const st = _gridSlideEnsureState();
  if (!st || !st.pages.length) return;
  const ni = st.idx + dir;
  if (ni < 0 || ni >= st.pages.length) {
    _gridToast(dir > 0 ? 'Last slide' : 'First slide', 900);
    return;
  }
  const oldEff = _gridSlideEffUid(st, st.idx);
  st.idx = ni;
  const newEff = _gridSlideEffUid(st, ni);
  if (st.pages[ni].uid) st.uid = st.pages[ni].uid;
  else if (newEff !== oldEff) st.uid = newEff;   // went back across a marker
  _gridSlideRender();
  _gridSlideSync1a();
}

function _gridSlideStopTimer() {
  const st = _gridSlideState;
  if (st && st.timer) { clearTimeout(st.timer); st.timer = null; }
}

// A page with a number moves on by itself after that many seconds (not past
// the last page). Held while the fullscreen viewer is up.
function _gridSlideArmTimer() {
  _gridSlideStopTimer();
  const st = _gridSlideState;
  const pg = st && st.pages[st.idx];
  if (!pg || !(pg.secs > 0) || st.idx >= st.pages.length - 1) return;
  const tick = () => {
    st.timer = null;
    if (_gridSlideState !== st || !document.getElementById('gridSlidePane')) return;
    const ov = document.getElementById('gridOverlay');
    if (!ov || ov.style.display !== 'flex') return;
    const fs = document.getElementById('gridFullscreen');
    if (fs && fs.style.display === 'flex') { st.timer = setTimeout(tick, 1000); return; }
    _gridSlideNav(1);
  };
  st.timer = setTimeout(tick, pg.secs * 1000);
}

// core.js digit handler: 5/4/3 resize 1a live. True = key consumed.
window._gridSlideSizeKey = function (k) {
  if (!_gridSlideN() || !document.getElementById('gridSlidePane')) return false;
  const n = parseInt(k, 10);
  if (!(n >= 3 && n <= 5)) { _gridToast('Slide grid: 5, 4 or 3 sets the size of 1a', 1400); return true; }
  const st = _gridSlideEnsureState();
  if (!st) return false;
  st.liveN = n;
  _gridGsize = n;
  _gridApplyContainerCSS();
  requestAnimationFrame(_gridSlideFit);
  _gridToast('Slide grid ' + n + '×' + n, 1000);
  return true;
};

// gridSaveToFile hook: a slide grid saves its marker (at the live size), its
// starting 1a UID and its script UID — not whatever 1a happens to be showing.
function _gridSlideSaveCells(gridData, layout) {
  const n = _gridSlideDims(layout);
  if (!n || !_gridActiveConfig) return;
  const rest = String(_gridActiveConfig['1a'] || '').trim().replace(/^[345]\s*\*\s*/, '');
  gridData['1a'] = n + '*' + rest;
  gridData['1b'] = _gridActiveConfig['1b'] || '';
  gridData.cells = n * n;
}

// Update visual state of T / C source buttons
function gridUpdateSourceBtns() {
  const tBtn = document.getElementById('gridSrcT');
  const cBtn = document.getElementById('gridSrcC');
  if (!tBtn || !cBtn) return;
  const activeStyle  = 'opacity:1;transform:scale(1.08);box-shadow:0 0 10px rgba(255,255,255,0.25);font-size:13px;padding:8px 18px;font-weight:bold;';
  const inactiveStyle = 'opacity:0.55;transform:scale(1);box-shadow:none;font-size:11px;padding:7px 14px;font-weight:normal;';
  if (_gridSource === 'T') {
    tBtn.style.cssText = tBtn.style.cssText.replace(/opacity:[^;]+;|transform:[^;]+;|box-shadow:[^;]+;|font-size:[^;]+;|padding:[^;]+;|font-weight:[^;]+;/g, '');
    Object.assign(tBtn.style, {opacity:'1', transform:'scale(1.08)', boxShadow:'0 0 10px rgba(100,255,180,0.3)', fontSize:'13px', padding:'8px 18px', fontWeight:'bold', borderColor:'#8fe', color:'#8fe'});
    Object.assign(cBtn.style, {opacity:'0.5', transform:'scale(1)', boxShadow:'none', fontSize:'11px', padding:'7px 14px', fontWeight:'normal', borderColor:'#8ef', color:'#8ef'});
  } else {
    Object.assign(cBtn.style, {opacity:'1', transform:'scale(1.08)', boxShadow:'0 0 10px rgba(100,180,255,0.3)', fontSize:'13px', padding:'8px 18px', fontWeight:'bold', borderColor:'#adf', color:'#adf'});
    Object.assign(tBtn.style, {opacity:'0.5', transform:'scale(1)', boxShadow:'none', fontSize:'11px', padding:'7px 14px', fontWeight:'normal', borderColor:'#5fa', color:'#5fa'});
  }
  // Show grid name label only in T mode; show config name in C mode
  const nameLabel = document.getElementById('gridNameLabel');
  if (nameLabel) {
    if (_gridSource === 'C' && _gridActiveConfig) {
      nameLabel.textContent = _gridActiveConfig.gname || 'unnamed collection';
      nameLabel.style.color = '#8ef';
    } else {
      nameLabel.textContent = _gridName || 'unnamed';
      nameLabel.style.color = _gridName ? '#ff8' : '#666';
    }
  }
}

// (dev0644) Instructional presentations live IN c.json: a config's `pres`
// field holds the deck HTML (edit it from C — focus the pres column, press E,
// same as ctxt). When set, it drives the 1a cell as a synthesized t-row,
// overriding any UID wired there. Cached per gname so cell._rowData identity
// stays stable across renders; rebuilt when the HTML changes.
const _gridPresRowCache = {};
function _gridPresRow(cfg) {
  const html = String((cfg && cfg.pres) || '').trim();
  if (!html) return null;
  const key = String((cfg && cfg.gname) || '');
  const hit = _gridPresRowCache[key];
  if (hit && hit.ftext === html) return hit;
  const row = { UID: 'pres:' + key, show: '1', ltype: 't', VidRange: 'text',
                link: '', cell: '1a', ftext: html, n1: key + ' instructions' };
  _gridPresRowCache[key] = row;
  return row;
}

// Resolve a grid cell to a data row — respects current source mode
function getRowByCellForGrid(cellStr) {
  if (_gridSource === 'T') {
    return data.find(r => r.cell === cellStr && (r.show === undefined || r.show === '1'));
  } else {
    // C mode: look up UID from active config, then find row. (dev0346) The cell
    // value may carry a per-cell zoom suffix ("UID/zoom") — parse out the UID.
    if (!_gridActiveConfig) return null;
    // (dev1189) Slide grid: 1a shows whatever the slides last put there.
    if (cellStr === '1a' && _gridSlideN()) return _gridSlideMediaRow();
    // (dev0644) The config's own presentation claims 1a when `pres` is set.
    if (cellStr === '1a') {
      const pr = _gridPresRow(_gridActiveConfig);
      if (pr) return pr;
    }
    const pv = _gridParseCellVal(_gridActiveConfig[cellStr]);
    // (dev0609) A link cell holds the media URL itself, not a UID — synthesize
    // (or adopt) a row for it so the rest of the grid can't tell the difference.
    if (pv.link) return _gridLinkCellRow(pv.link, cellStr);
    if (!pv.uid) return null;
    return data.find(r => String(r.UID) === pv.uid) || null;
  }
}

// Pause a specific cell's video without destroying the player
function gridTogglePauseCell(cellStr) {
  const vidId = 'grid-vid-' + cellStr;
  const player = window.seeLearnVideoPlayers && window.seeLearnVideoPlayers[vidId];
  if (!player) return;
  
  // Check if currently paused (YouTube has getPlayerState, Vimeo has getPaused)
  let isPaused = false;
  
  if (typeof player.getPlayerState === 'function') {
    // YouTube: 1=playing, 2=paused
    try { isPaused = player.getPlayerState() !== 1; } catch(e) {}
  } else if (typeof player.getPaused === 'function') {
    // Vimeo: returns promise
    try { isPaused = player._salPaused || false; } catch(e) {}
  }
  
  // Check our own tracking flag
  if (player._gridPaused !== undefined) {
    isPaused = player._gridPaused;
  }
  
  if (isPaused) {
    // Resume playing
    player._gridPaused = false;
    try {
      if (typeof player.playVideo === 'function') player.playVideo();
      else if (typeof player.play === 'function') player.play();
    } catch(e) {}
    toast('▶ Playing ' + cellStr, 800);
  } else {
    // Pause
    player._gridPaused = true;
    // Stop the loop timer
    if (window.seeLearnVideoTimers && window.seeLearnVideoTimers[vidId]) {
      clearInterval(window.seeLearnVideoTimers[vidId]);
      delete window.seeLearnVideoTimers[vidId];
    }
    try {
      if (typeof player.pauseVideo === 'function') player.pauseVideo();
      else if (typeof player.pause === 'function') player.pause();
    } catch(e) {}
    toast('⏸ Paused ' + cellStr, 800);
  }
}

// (dev0704) A plain click / tap on a cell plays or pauses THAT cell's video.
// Help has promised this since the beginning ("Click cell → play/pause") but no
// code path ever did it: only the within-cell swipe ← and Space (all cells) got
// wired, so a mouse user clicking a single video got nothing (user report).
//
// Deliberately narrow, because the short-click branch it hangs off is shared:
// it acts ONLY when this cell has a registered player, so a click on an image /
// text / quiz cell, on an empty cell, or on an IG embed (which returns earlier
// to spend its one arming click) is untouched. Cut/paste, the summary tap and
// the dev double-tap all return before this, so it can't steal their click —
// and in dev a first click pausing before a double-click opens the editor is
// harmless, since only text/quiz rows have a double-click action at all.
function _gridClickPlayPause(cellStr) {
  const p = (window.seeLearnVideoPlayers || {})['grid-vid-' + cellStr];
  if (!p || p._salFrozen) return;   // (dev1131) a SingleFrame freeze has nothing to play
  if (typeof gridTogglePauseCell === 'function') gridTogglePauseCell(cellStr);
}

// (dev0335) Space in G pauses/unpauses ALL grid videos at once. The action is
// derived from live state (if any cell is playing → pause all; else play all) so
// it stays correct across re-renders without a tracking flag. Uses the same
// _salPaused / _gridPaused flags the per-cell toggle and the loop intervals
// already honor, so segment looping resumes cleanly on unpause (no timers torn
// down). Note: YouTube paints a center play arrow on each paused cell — that's
// YT's own paused-state chrome and can't be removed cross-origin.
function gridToggleAllPause() {
  const players = window.seeLearnVideoPlayers || {};
  const ids = Object.keys(players).filter(k => k.indexOf('grid-vid-') === 0
    && !(players[k] && players[k]._salFrozen));   // (dev1131) SingleFrame freezes stay put
  if (!ids.length) { if (typeof toast === 'function') toast('No videos in grid', 800); return; }
  const pauseAll = ids.some(id => players[id] && players[id]._gridPaused !== true);
  ids.forEach(id => {
    const p = players[id];
    if (!p) return;
    p._gridPaused = pauseAll;
    p._salPaused  = pauseAll;
    try {
      if (pauseAll) { if (typeof p.pauseVideo === 'function') p.pauseVideo(); else if (typeof p.pause === 'function') p.pause(); }
      else          { if (typeof p.playVideo  === 'function') p.playVideo();  else if (typeof p.play  === 'function') p.play();  }
    } catch (e) {}
  });
  if (typeof toast === 'function') toast(pauseAll ? '⏸ Paused all' : '▶ Playing all', 900);
}

function gridClearCut() {
  _gridCutCell = null;
  document.querySelectorAll('.grid-cell.cut').forEach(el => el.classList.remove('cut'));
  const cutInfo = document.getElementById('gridCutInfo');
  if (cutInfo) cutInfo.style.display = 'none';
}

// ── Step-frame mode (dev0564/0565, hotkey A on the grid) ─────────────────────
// Toggles every cell whose row has saved `steps` ("x,s,d" from the V step
// panel) to loop its LOCAL step clip (steps/<VidTitle>.<x_s_d>.mp4, stepped
// playback baked in by proxy /frame/grab; freeze = 5s still clip) in a plain
// muted <video> overlay — the only way to show YT frames with ZERO player
// chrome (a paused in-cell YT iframe paints its own centre play button; see
// _gridPlayStepsRoute). If the clip doesn't exist yet (steps saved before
// dev0564, or Save's grab failed), the overlay GRABS IT ON DEMAND through the
// proxy and then plays it — so old rows just work. Overlays sit at z-index:50
// — above the media (z:1), below the interactor (z:100) — so clicks/swipes
// still work, and grid video is ALWAYS muted (zip0152) so the covered player
// can't leak audio. steps/ is gitignored (grabbed YT material stays local,
// never the public site).
let _gridStepFrameMode = false;
const _gridStepGrabbing = {};   // clip name → true while an on-demand grab runs

function gridStepFramesOff() {
  document.querySelectorAll('.grid-step-frame').forEach(el => {
    const v = el.querySelector('video');
    if (v) { try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) {} }
    el.remove();
  });
  _gridStepFrameMode = false;
}

function gridToggleStepFrames() {
  if (_gridStepFrameMode) {
    gridStepFramesOff();
    if (typeof toast === 'function') toast('Step frames off', 1200);
    return;
  }
  // Match the grid's image fit policy (dev0502): portrait grids cover, else contain.
  const fit = _gridPortraitDims(_gridCurrentLayout()) ? 'cover' : 'contain';
  const proxyBase = (typeof PROXY_BASE !== 'undefined') ? PROXY_BASE : 'http://127.0.0.1:8081';
  let n = 0;
  document.querySelectorAll('#gridContainer .grid-cell').forEach(cell => {
    const row = cell._rowData;
    if (!row || !row.steps) return;
    const parts = String(row.steps).split(',');
    const x = parseFloat(parts[0]), s = parseInt(parts[1], 10), d = parseInt(parts[2], 10);
    if (!isFinite(x) || !isFinite(s) || !isFinite(d) || x < 0 || s < 0 || d < 0) return;
    const name = (typeof window.stepClipName === 'function') ? window.stepClipName(row) : '';
    if (!name) return;

    const ov = document.createElement('div');
    ov.className = 'grid-step-frame';
    ov.style.cssText = 'position:absolute;inset:0;background:#000;z-index:50;pointer-events:none;';
    cell.appendChild(ov);
    n++;

    const hint = msg => {
      ov.innerHTML = '<div style="position:absolute;inset:0;display:flex;align-items:center;'
        + 'justify-content:center;text-align:center;color:#fa0;font:bold 12px sans-serif;'
        + 'padding:8px;">' + msg + '</div>';
    };
    const mount = srcUrl => {
      ov.innerHTML = '';
      const vid = document.createElement('video');
      vid.muted = true; vid.autoplay = true; vid.loop = true; vid.playsInline = true;
      vid.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:' + fit + ';';
      vid.onerror = () => onMissing();
      vid.src = srcUrl;
      ov.appendChild(vid);
      vid.play && vid.play().catch(() => {});
    };
    // Clip 404s → grab it on demand (steps saved pre-dev0564, or a re-save
    // whose grab failed). One grab per clip name at a time.
    let attempted = false;
    async function onMissing() {
      if (attempted || _gridStepGrabbing[name]) { hint('Step clip not ready yet'); return; }
      attempted = true;
      if (!/^https?:\/\//i.test(row.link || '')) { hint('No step clip —<br>web videos only'); return; }
      _gridStepGrabbing[name] = true;
      hint('⏳ Grabbing step clip…');
      try {
        const r = await fetch(proxyBase + '/frame/grab', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: row.link, name, x, s, d })
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(j.error || ('HTTP ' + r.status));
        if (!ov.isConnected) return;               // mode toggled off meanwhile
        mount('steps/' + encodeURIComponent(name) + '?t=' + Date.now());  // bust the 404
      } catch (e) {
        hint('Step clip failed —<br>' + String(e && e.message ? e.message : e).slice(0, 120)
          + '<br>(proxy on 8081? off VPN?)');
      } finally {
        delete _gridStepGrabbing[name];
      }
    }
    mount('steps/' + encodeURIComponent(name));
  });
  _gridStepFrameMode = n > 0;
  if (typeof toast === 'function')
    toast(n ? ('🖼 Step frames — ' + n + ' cell' + (n === 1 ? '' : 's') + ' (A toggles back)')
            : 'No grid cells have saved steps.', 1800);
}
window.gridToggleStepFrames = gridToggleStepFrames;

// ── Clean-playback buffering (dev0336) ───────────────────────────────────────
// G can play YouTube cells through a desktop-only A/B double-buffer that hides
// YT's seek/re-buffer flash at the segment loop point (see
// mountYouTubeClipBuffered in video.js). Mode is persisted in ml-settings and
// cycled with Ctrl+B: 'off' → 'cut' (instant swap) → 'fade' (crossfade).
function _gridBufferMode() {
  const m = (typeof window.getSetting === 'function') ? window.getSetting('gridBuffer') : null;
  // (dev0636) Default is 'cut' when the setting has never been touched. The
  // setting lives in per-origin localStorage and Ctrl+B is deliberately never
  // exposed to Gu (dev0598), so slam.com visitors ALWAYS fell back to the
  // single-iframe mount and saw YT's center play/pause chrome — localhost only
  // looked "fixed" because the dev browser carried a persisted Ctrl+B choice.
  // An explicit 'off' (cycled via Ctrl+B) is still honored, and eligibility
  // (desktop, ≤4×4) still gates the heavy path — mobile/5×5 grids unchanged.
  if (m === 'cut' || m === 'fade' || m === 'off') return m;
  return 'cut';
}

// Seconds of hidden warm-up before a buffered layer is revealed — long enough to
// outlast YouTube's startup/title/spinner chrome. User-tunable with −/+ in G
// (persisted), since the right value depends on connection speed and how far the
// segment seeks jump. Default 3.5; clamped 1–8.
const _GRID_PREROLL_DEFAULT = 3.5;
function _gridBufferPreroll() {
  let v = (typeof window.getSetting === 'function') ? Number(window.getSetting('gridBufferPreroll')) : NaN;
  if (!isFinite(v) || v <= 0) v = _GRID_PREROLL_DEFAULT;
  return Math.max(1, Math.min(8, v));
}

// Buffering is heavy (2 iframes/cell), so a SCOPE setting decides how far it
// reaches; anything outside the scope transparently falls back to the
// single-iframe mount. Cycled with `b` in G, persisted per browser+origin as
// 'gridBufferScope', and overridable for one load with ?buf=.
//
//   'normal' — desktop && ≤4×4 square. The dev0336 original.
//   'wide'   — 'normal' PLUS the 17/19 special layouts. THE DEFAULT since
//              dev0673. Those two sit on a 5×5 footprint so _gridGsize reports
//              5 and the old ≤4 test excluded them — but they only render 17/19
//              cells (Ttennis = 15 videos, not 25), so they were excluded by
//              accident of the footprint rather than by measured cost. The
//              symptom: every c.json 17/19 config took the unbuffered mount and
//              showed YT's center play/pause chrome on start AND at every
//              segment seek, while a 9-cell config right next to it was clean.
//   'all'    — any size, any device (incl. 25/27 and phones). The dev0637
//              proof-of-concept reach. Expect pain: 27 cells = 54 live players.
//   'none'   — hard off regardless of mode; escape hatch if a device melts.
//
// (dev0637/0638) URL param ?buf= still wins for the current load and is the
// phone-friendly way to test on a slam.com deep link: buf=1|all, buf=wide,
// buf=normal, buf=0|none.
const _GRID_BUF_SCOPES = ['normal', 'wide', 'all', 'none'];
const _GRID_BUF_SCOPE_DEFAULT = 'wide';
let _gridBufScopeCache = null;
function _gridBufferScope() {
  if (_gridBufScopeCache === null) {
    // (dev0638) boot.js's pretty-URL rewrite ERASES the query on the public
    // site before the grid ever mounts, so consult the stash it saves first
    // (window._salBufParam); a live location.search read only works in dev.
    let q = (window._salBufParam !== undefined) ? window._salBufParam : null;
    if (q === null) {
      try { q = new URLSearchParams(window.location.search).get('buf'); } catch (_) {}
    }
    if (q === '1' || q === 'all') _gridBufScopeCache = 'all';
    else if (q === '0' || q === 'none') _gridBufScopeCache = 'none';
    else if (q === 'wide' || q === 'normal') _gridBufScopeCache = q;
    else {
      const st = (typeof window.getSetting === 'function') ? window.getSetting('gridBufferScope') : null;
      if (_GRID_BUF_SCOPES.indexOf(st) >= 0) _gridBufScopeCache = st;
      // (dev0673) Honor the dev0637 boolean for anyone who flipped it in devtools.
      else if ((typeof window.getSetting === 'function')
               && window.getSetting('gridBufferAll') === true) _gridBufScopeCache = 'all';
      else _gridBufScopeCache = _GRID_BUF_SCOPE_DEFAULT;
    }
  }
  return _gridBufScopeCache;
}
const _GRID_BUF_SCOPE_LABELS = {
  normal: '◱ Buffer scope NORMAL — desktop squares ≤4×4',
  wide:   '◲ Buffer scope WIDE — ≤4×4 plus the 17/19 layouts',
  all:    '◼ Buffer scope ALL — every size & device (heavy: 2 players/cell)',
  none:   '○ Buffer scope NONE — buffering hard off'
};
window.gridBufferSetScope = function (scope) {
  if (_GRID_BUF_SCOPES.indexOf(scope) < 0) return _gridBufferScope();
  if (typeof window.setSetting === 'function') window.setSetting('gridBufferScope', scope);
  _gridBufScopeCache = scope;
  // (dev0674) The sticky panel replaces the toast — it says everything the toast
  // said and keeps saying it while you cycle.
  if (_gridBufPanelOpen()) _gridBufPanelRefresh();
  else if (typeof toast === 'function') {
    const off = _gridBufferMode() === 'off' ? '  (buffer mode is OFF — ^B)' : '';
    const here = (scope !== 'none' && _gridBufferMode() !== 'off' && !_gridBufferEligible())
      ? '  ·  this grid still falls back' : '';
    toast(_GRID_BUF_SCOPE_LABELS[scope] + off + here, 2200);
  }
  _gridBufRerenderSoon(250);
  return scope;
};
// `b` in G walks the four scopes in increasing reach, then wraps.
window.gridBufferScopeCycle = function () {
  const cur = _gridBufferScope();
  const next = _GRID_BUF_SCOPES[(_GRID_BUF_SCOPES.indexOf(cur) + 1) % _GRID_BUF_SCOPES.length];
  return window.gridBufferSetScope(next);
};
// (dev0637) Back-compat for the documented devtools call: gridBufferAll(true)
// still means "reach everywhere", false drops back to the default scope.
window.gridBufferAll = function (on) {
  const next = (on === undefined) ? (_gridBufferScope() !== 'all') : !!on;
  return window.gridBufferSetScope(next ? 'all' : _GRID_BUF_SCOPE_DEFAULT);
};
function _gridBufferEligible() {
  const scope = _gridBufferScope();
  if (scope === 'none') return false;
  if (scope === 'all')  return true;
  const desktop = (typeof _isMobileDevice === 'function') ? !_isMobileDevice() : true;
  if (!desktop) return false;
  if (_gridGsize <= 4) return true;
  if (scope === 'wide') {
    // 17/19 only — the portrait layouts (P3/P12/P27) and plain 5×5 stay out of
    // 'wide'; P27 is 27 cells and P12's short IG-style clips aren't YT at all.
    const lay = (typeof _gridCurrentLayout === 'function') ? _gridCurrentLayout() : 'square';
    return lay === '17' || lay === '19';
  }
  return false;
}

// (dev0673) Adaptive per-segment pre-roll. The buffered mount normally warms a
// hidden layer for one FIXED pre-roll (default 3.5s) before revealing it. That
// works while segments are long — the octopus grid's are 40-85s — but a segment
// shorter than about 2× the pre-roll cannot be hidden at all: warmReady() clamps
// the reveal to segEnd−0.2 and shows the layer whether or not the chrome has
// burned off, and the pre-warm for the next segment starts before the current
// one has really begun. Ttennis's seven 6-10.5s cells are exactly that case.
// With this ON, each segment gets its own pre-roll = min(global, dur/2.5), so a
// 6s segment warms 2.4s and still reveals with ~60% of itself left to play.
// Only ever REDUCES the global value, floored at 0.8s (below that YT's startup
// chrome outlives the warm-up and there is no point pretending).
// Toggle: ⇧B in G, or window.gridBufferAdapt(true|false) in devtools.
function _gridBufferAdaptOn() {
  const v = (typeof window.getSetting === 'function') ? window.getSetting('gridBufferAdapt') : null;
  if (v === true || v === false) return v;
  return true;   // default ON
}
window.gridBufferAdapt = function (on) {
  const next = (on === undefined) ? !_gridBufferAdaptOn() : !!on;
  if (typeof window.setSetting === 'function') window.setSetting('gridBufferAdapt', next);
  if (_gridBufPanelOpen()) _gridBufPanelRefresh();
  else if (typeof toast === 'function') {
    const off = _gridBufferMode() === 'off' ? '  (buffer mode is OFF — ^B)' : '';
    toast(next
      ? '⇢ Adaptive pre-roll ON — short segments warm min(' + _gridBufferPreroll().toFixed(1) + 's, dur/2.5)' + off
      : '⇥ Adaptive pre-roll OFF — every segment warms the full ' + _gridBufferPreroll().toFixed(1) + 's' + off, 2200);
  }
  _gridBufRerenderSoon(250);
  return next;
};

// ── Cover-fit + zoom (dev0338 / dev0346) ─────────────────────────────────────
// A YouTube/Vimeo iframe shows the video letterboxed to the clip's native aspect;
// when that differs from the cell, the cell gets black bars (and fill looks
// inconsistent across a grid of mixed-aspect clips). We make the player COVER
// the cell like an image (object-fit:cover): size the iframe assuming the
// standard 16:9 so the video edges reach the cell, then let the cell's
// overflow:hidden clip the excess. <video> elements cover natively — but since
// dev1007 only when framed or in a portrait grid; see _gridVideoCovers.
//
// (dev0346) Zoom. On top of that 16:9-cover baseline we ride a CSS
// transform:scale — the same factor scales <img> and <video> too — so the whole
// grid (or a single cell) zooms with the mouse wheel. transform is cheap (no
// giant iframes) and uniform across content types. The effective factor is
// global × per-cell: _gridFillZoom() is the whole-grid zoom (wheel / `[` `]`),
// _gridCellZoom[UID] the optional per-cell multiplier (Ctrl+wheel). 1.0 = plain
// cover (video) / contain (image); floor 0.2; no upper limit. IG / quiz / text
// cells have no zoom target and are never scaled. Players mount async, so we
// watch for them + re-fit.
const _GRID_FILLZOOM_DEFAULT = 1.0;   // 1.0 = plain 16:9 cover / image-contain
const _GRID_ZOOM_MIN  = 0.2;          // bottom level (user spec)
const _GRID_ZOOM_STEP = 0.1;          // (dev0350) per [ ] press — was 0.2
function _gridFillZoom() {
  let v = (typeof window.getSetting === 'function') ? Number(window.getSetting('gridFillZoom')) : NaN;
  if (!isFinite(v) || v <= 0) v = _GRID_FILLZOOM_DEFAULT;
  return Math.max(_GRID_ZOOM_MIN, v);   // floor only — no upper limit
}

// Snap a zoom value to the 0.1 grid (and the floor). 0.1 multiples land on
// clean one-decimal numbers so they JSON-stringify tidily into c.json.
function _gridSnapZoom(v) {
  return Math.max(_GRID_ZOOM_MIN, Math.round(Number(v) * 10) / 10);
}

// (dev0948) The per-cell zoom a row carries inside its own COI string. Field 2
// of "fx,fy@@zoom@@frameRef" has been WRITTEN since dev0363 and read by
// nothing: the zoom lived only in c.json, so the same row framed at 2.4x in one
// config rendered at 1x everywhere else. It is now the cell's default zoom,
// which is what lets a COI reproduce its framing wherever the row is placed.
function _gridRowCOIZoom(row) {
  if (!row || !row.COI) return 0;
  const p = String(row.COI).split('@@');
  if (p.length < 2) return 0;
  const z = parseFloat(p[1]);
  return (isFinite(z) && z > 0) ? z : 0;
}

// The cell's OWN zoom factor — the multiplier that rides on top of the
// whole-grid zoom. Precedence (dev0948): an explicit c.json "UID/zoom" for THIS
// placement wins, else the row's COI zoom, else 1. A config can still override
// one cell, but nothing has to be set there for a COI'd row to frame itself.
function _gridIndivZoomForCell(cellEl) {
  const row = cellEl && cellEl._rowData;
  const ck = _gridCellKey(row);
  if (ck && _gridCellZoom[ck] > 0) return _gridCellZoom[ck];
  return _gridRowCOIZoom(row) || 1;
}

// Effective zoom for one cell = global x that cell's own factor.
function _gridZoomForCell(cellEl) {
  // (dev0359) No whole-grid zoom on phones/tablets — zoomed grids look bad on
  // small screens. The stored global "Zoom" is kept and still applies on desktop.
  // (dev0974) …except a cell's OWN framing. A COI zoom (or a c.json "UID/zoom")
  // is one picture deliberately framed, not a blanket magnification, and
  // ignoring it left a COI'd cell zoomed on the desktop and in Vss on the phone
  // (which reads the framing itself) but plain in G on that same phone. The
  // whole-grid Zoom is still 1 there — that is what looked bad.
  if (typeof _isMobileDevice === 'function' && _isMobileDevice()) return _gridIndivZoomForCell(cellEl);
  return _gridFillZoom() * _gridIndivZoomForCell(cellEl);
}

// ── Centre of interest (COI): one point, one meaning (dev0348 → dev0948) ─────
// A COI is the point the user Alt-clicked on a cell. It lives on the ml.json
// row, in the "COI" column, as three @@-separated fields:
//
//     "fx,fy@@zoom@@frameRef"
//       e.g. "0.425,0.146@@1.8@@frame120"   "0.685,0.335@@1.0@@image"
//
//   fx,fy     a point in the MEDIA's own frame: 0,0 its top-left corner, 1,1
//             its bottom-right. NOT a fraction of the cell.
//   zoom      the cell's own zoom factor when the point was set — and now the
//             zoom the cell LOADS at (see _gridIndivZoomForCell).
//   frameRef  "frame<N>" (video, N ~ currentTime x 30fps) or "image". Recorded
//             for the coming time-based autozoom; nothing reads it yet.
//
// THE RULE, at every zoom and on every cell type: put the media point fx,fy at
// the CENTRE of the cell, at the cell's effective zoom, clamped so the media
// still covers the cell.
//
// (dev0948) What that replaced, since all three readings were live at once:
//   • fx,fy were measured off the CELL rect at click time but consumed as a
//     fraction of the MEDIA box — the same thing only at zoom 1, unpanned, with
//     no cover crop. Alt-clicking an already-zoomed cell stored a point that
//     rendered somewhere else, which is what the drag-then-alt-click "commit
//     the framing" machinery (dev0758, dev0945) existed to work around. Gone:
//     the click point is now inverted through the live render, so it means
//     "this thing here" whatever the cell is sitting at, dragged or not.
//   • fx,fy meant two different geometries either side of 1.05x zoom — an
//     object-position slice below, a point-to-centre above — so the framing
//     shifted as you crossed it. One meaning now; that split survives only as
//     plumbing inside _gridFrameCover.
//   • the iframe path read fx,fy as a cell fraction of the unzoomed cover view,
//     a third reading again.
//
// The clamp is why a point near an edge only reaches the centre once there is
// magnification enough to carry it there — centring it with none would drag a
// blank gap into the cell. Loading at the COI's own zoom makes that a non-issue:
// that is the zoom the framing was chosen at.
function _gridParseCOI(s) {
  if (!s) return null;
  // Accept the full COI column string (use its first @@-field) or a bare "fx,fy".
  const p = String(s).split('@@')[0].split(',');
  if (p.length < 2) return null;
  const fx = parseFloat(p[0]), fy = parseFloat(p[1]);
  if (!isFinite(fx) || !isFinite(fy)) return null;
  return { fx: Math.max(0, Math.min(1, fx)), fy: Math.max(0, Math.min(1, fy)) };
}
// Pull a COI off a row's COI column; rows with an empty/absent COI have none.
function _gridRowCOI(row) {
  if (!row || !row.COI) return null;
  return _gridParseCOI(row.COI);
}
function _gridCOIForCell(cellEl) {
  return cellEl ? _gridRowCOI(cellEl._rowData) : null;
}
// (dev0364) Transient drag-pan offset for a cell, or null when none/zero.
function _gridCellPanForCell(cellEl) {
  const ck = _gridCellKey(cellEl && cellEl._rowData);   // (dev0609) UID or link
  if (!ck) return null;
  const p = _gridCellPan[ck];
  return (p && (p.x || p.y)) ? p : null;
}

// ── Media geometry: one description every cell type answers ─────────────────
// Everything the framing needs, in cell pixels, BEFORE zoom and before framing:
//   w,h     the cell (1,1 when it has no layout yet — see below)
//   bw,bh   the media's base box: what it covers the cell with at zoom 1
//   ox,oy   that box's top-left; <= 0 when the media overflows (the cover crop)
//   kind    'iframe' a positioned box (YT/Vimeo) whose element IS the media box
//           'cover'  an <img>/<video> whose element box is the CELL, the crop
//                    living inside it in object-position
//           'box'    a montage div: no hidden content, box = cell
// Natural dimensions arrive with metadata and layout arrives with the first
// paint, so until either does the box is reported as the cell itself: fx,fy
// then read as fractions of the cover crop (exactly the pre-dev0948 behaviour)
// and the load/loadedmetadata re-fit corrects it a moment later. Reporting unit
// dimensions rather than bailing keeps the transform expressible in PERCENT,
// which is what makes it correct before the cell has been measured at all.
function _gridMediaGeom(cellEl) {
  const t = _gridCellZoomTarget(cellEl);
  if (!t || t.kind === 'ig') return null;   // IG framing belongs to fitGridIgFrame
  const box = (t.kind === 'vid') ? t.el : cellEl;
  let w = box.clientWidth || cellEl.clientWidth || 0;
  let h = box.clientHeight || cellEl.clientHeight || 0;
  if (!w || !h) { w = 1; h = 1; }           // unmeasured: work in fractions
  if (t.kind === 'vid') {
    const ifr = t.el.querySelector('iframe');
    if (ifr) {
      // 16:9 cover box, sized and centred exactly as _gridApplyCoverFit lays it
      // out — the iframe element IS that box, so it carries no inner crop.
      const VID = 16 / 9;
      let bw, bh;
      if (w / h > VID) { bw = w; bh = w / VID; } else { bh = h; bw = h * VID; }
      bw = Math.ceil(bw); bh = Math.ceil(bh);
      return { kind: 'iframe', el: ifr, w: w, h: h, bw: bw, bh: bh,
               ox: Math.round((w - bw) / 2), oy: Math.round((h - bh) / 2) };
    }
    const vid = t.el.querySelector('video');
    if (!vid) return null;
    return _gridVideoCovers(cellEl) ? _gridCoverGeom(vid, w, h)
         : { kind: 'box', el: vid, w: w, h: h, bw: w, bh: h, ox: 0, oy: 0 };
  }
  if (t.kind === 'img') {
    // A COI'd image cover-fits (see _gridApplyZoomToCell) and so has a crop to
    // frame; a plain one stays 'contain' — the whole picture, nothing hidden.
    return _gridCOIForCell(cellEl)
      ? _gridCoverGeom(t.el, w, h)
      : { kind: 'box', el: t.el, w: w, h: h, bw: w, bh: h, ox: 0, oy: 0 };
  }
  return { kind: 'box', el: t.el, w: w, h: h, bw: w, bh: h, ox: 0, oy: 0 };
}

// (dev1007) Does a direct <video> in this cell COVER it (fill, cropping the
// overflow) or show the WHOLE frame? The same rule a plain image follows:
// whole frame, unless the cell has been framed (a COI — Alt-click) or the grid
// is a portrait layout (dev0502: a 9:16 clip should fill its near-9:16 cell).
// Until dev1007 video always covered, which cut off whatever sat near the edge
// of a clip whose shape differs from the cell — a 3:2 clip in a ~16:9 cell lost
// ~8% top and bottom, and with it the credit line burned into the corner of
// the CC BY octopus footage. Zoom below 1x couldn't bring it back either: it
// shrinks the already-cropped box (_gridFrameCover). YT/Vimeo iframes are
// unchanged — their player letterboxes inside a 16:9 box of its own.
function _gridVideoCovers(cellEl) {
  if (_gridCOIForCell(cellEl)) return true;
  return !!_gridPortraitDims(_gridCurrentLayout());
}

// Base cover box of an <img>/<video> whose element box is the cell.
function _gridCoverGeom(el, w, h) {
  const nw = el.videoWidth || el.naturalWidth || 0;
  const nh = el.videoHeight || el.naturalHeight || 0;
  if (!nw || !nh) return { kind: 'cover', el: el, w: w, h: h, bw: w, bh: h, ox: 0, oy: 0 };
  const s = Math.max(w / nw, h / nh);       // the scale object-fit:cover picks
  const bw = nw * s, bh = nh * s;
  return { kind: 'cover', el: el, w: w, h: h, bw: bw, bh: bh,
           ox: (w - bw) / 2, oy: (h - bh) / 2 };
}

// Where the media's leading edge lands on one axis, in cell px, so that
// fraction f sits at the cell centre — clamped to keep the cell covered. The
// transient drag-pan is added BEFORE the clamp, so a drag can't tear a gap open
// either. Used by the iframe and montage paths, and by the inversion.
function _gridPlaceAxis(cellLen, baseLen, f, Z, pan) {
  const L = baseLen * Z;                          // rendered length of the media
  if (L <= cellLen) return (cellLen - L) / 2;     // smaller than the cell: centre
  return Math.max(cellLen - L, Math.min(0, cellLen / 2 - f * L + (pan || 0)));
}

// The same placement for a 'cover' element, which has TWO levers instead of
// one: transform:translate moves its cell-sized box by at most (Z-1) x cell,
// and object-position slides the media inside that box across its cover
// overflow. Their ranges add up to exactly the clamp range above, so no legal
// framing is unreachable. The translate is filled FIRST because it needs no
// natural dimensions — an image still frames correctly while it loads.
// Returns { t, p, pos }: t = translate (same units as cellLen), p =
// object-position 0..1, pos = where the media edge ends up (= t - over*Z*p).
function _gridFrameCover(cellLen, baseLen, f, Z, pan) {
  const over = Math.max(0, baseLen - cellLen);    // cover overflow at zoom 1
  const opRange = over * Z, tRange = Math.max(0, (Z - 1) * cellLen);
  // Below 1x the box is smaller than the cell (deliberate letterbox, dev0346)
  // and translate has no room: centre the box, and let object-position pick
  // which part of the crop shows inside it.
  const boxT = (Z < 1) ? (cellLen - Z * cellLen) / 2 : 0;
  const want = cellLen / 2 - f * baseLen * Z + (pan || 0) - boxT;
  const need = Math.max(0, Math.min(opRange + tRange, -want));
  const tShift = Math.min(need, tRange);
  const p = (opRange > 0) ? (need - tShift) / opRange : 0;
  return { t: boxT - tShift, p: p, pos: boxT - tShift - opRange * p };
}

// The media's rendered rect in cell coordinates: {x,y,w,h}. The single source
// of truth — every cell type renders from it and gridSetCOI inverts it.
function _gridPlaceMedia(g, coi, Z, pan) {
  const fx = coi ? coi.fx : 0.5, fy = coi ? coi.fy : 0.5;
  const px = pan ? pan.x : 0, py = pan ? pan.y : 0;
  if (g.kind === 'cover') {
    return { x: _gridFrameCover(g.w, g.bw, fx, Z, px).pos,
             y: _gridFrameCover(g.h, g.bh, fy, Z, py).pos,
             w: g.bw * Z, h: g.bh * Z };
  }
  return { x: _gridPlaceAxis(g.w, g.bw, fx, Z, px),
           y: _gridPlaceAxis(g.h, g.bh, fy, Z, py),
           w: g.bw * Z, h: g.bh * Z };
}

// Invert it: which media fraction is under the point (cx,cy), in cell px, as
// the cell is rendering RIGHT NOW? This is what makes Alt-click mean "this
// thing, here" whatever zoom the cell is at and however far it has been dragged.
function _gridCoiFromPoint(cellEl, cx, cy) {
  const g = _gridMediaGeom(cellEl);
  if (!g) return null;
  const r = _gridPlaceMedia(g, _gridCOIForCell(cellEl), _gridZoomForCell(cellEl),
                            _gridCellPanForCell(cellEl));
  if (!(r.w > 0) || !(r.h > 0)) return null;
  return { fx: Math.max(0, Math.min(1, (cx - r.x) / r.w)),
           fy: Math.max(0, Math.min(1, (cy - r.y) / r.h)) };
}

// Cover-fit overflow of a media element beyond its box, in px per axis.
// Needs natural dimensions, so it returns null until metadata has loaded.
function _gridCoverOverflow(el) {
  if (!el) return null;
  const nw = el.videoWidth || el.naturalWidth || 0;
  const nh = el.videoHeight || el.naturalHeight || 0;
  const bw = el.clientWidth || el.offsetWidth || 0;
  const bh = el.clientHeight || el.offsetHeight || 0;
  if (!nw || !nh || !bw || !bh) return null;
  const s = Math.max(bw / nw, bh / nh);   // the scale object-fit:cover picks
  return { ox: Math.max(0, nw * s - bw), oy: Math.max(0, nh * s - bh) };
}

// The cover-fitted media element of a cell (the <video> inside a video host, or
// a direct <img>), but only while it is actually cover-fitting — a 'contain'
// image has no hidden content, so there is nothing to pan.
function _gridCoverElForCell(cellEl) {
  const t = _gridCellZoomTarget(cellEl);
  if (!t) return null;
  const el = (t.kind === 'vid') ? t.el.querySelector('video')
           : (t.kind === 'img') ? t.el : null;
  if (!el) return null;
  try {
    if (getComputedStyle(el).objectFit !== 'cover') return null;
  } catch (_) { return null; }
  return el;
}

// Is there cover-cropped content this cell could pan to? Gates the Shift+drag
// so an unzoomed cell with nothing hidden still refuses to move (as before).
function _gridCellHasCoverRoom(cellEl) {
  const el = _gridCoverElForCell(cellEl);
  if (!el) return false;
  const r = _gridCoverOverflow(el);
  return !!(r && (r.ox > 0.5 || r.oy > 0.5));
}

// Locate the zoomable element inside a cell, if any. A video host (YT/Vimeo/mp4),
// a direct <img>, or an ftext-image montage box is zoomable; IG / quiz / text
// cells return null, so they're skipped by both global and per-cell zoom.
function _gridCellZoomTarget(cellEl) {
  if (!cellEl) return null;
  const host = cellEl.querySelector('[id^="grid-vid-"]');
  if (host) return { kind: 'vid', el: host };
  // (dev0671) IG cell — the scaled/clipped embed iframe. Its framing is owned
  // end-to-end by fitGridIgFrame (which now folds in zoom + pan), so applying
  // the zoom here means re-running that fit, not writing a transform.
  const igf = cellEl.querySelector('.grid-embed-wrap > iframe');
  if (igf && typeof igf._igFit === 'function') return { kind: 'ig', el: igf };
  const img = cellEl.querySelector('img.grid-zoom-img');
  if (img) return { kind: 'img', el: img };
  const box = cellEl.querySelector('.grid-zoom-box');   // montage of ftext images
  if (box) return { kind: 'box', el: box };
  return null;
}

// (dev0350) Is this row an "X" (html-teXt) row — ftext present, no picture/video
// link? Mirrors the grid's text-cell test. Used by the G ctrl-click router to
// open Xe (the text editor) for X cells, the way video cells open E.
function _gridIsTextRow(row) {
  if (!row) return false;
  if (typeof isVideoRow === 'function' && isVideoRow(row)) return false;
  if (/\.(jpe?g|png|gif|webp|svg|bmp|tiff?|avif)(\?|#|$)/i.test(row.link || '')) return false;
  // (dev0581) A blank Shift+T text row (ltype='t') has empty ftext, so treat the
  // ltype as the text-row marker too — otherwise its first double-click / Ctrl+click
  // in G never opens Xe (the ftext-truthy gate below misses it until content exists).
  return row.ltype === 't' || row.VidRange === 'text' || !!(row.ftext && String(row.ftext).trim());
}

// (dev1061) A WEB-LINK row (ltype 'w') whose ftext is words only — 2450, a quote
// typed into Xe under the article's link. G tried the article URL as a picture,
// and when that failed painted just the first line as a coloured label; V showed
// the URL as a broken picture. These rows now READ AS TEXT: V opens its text
// reader for all of them, and G shows the text one ══ section at a time.
// `maxChars` is G's cap (_GRID_LINK_TEXT_MAX): a long pasted article would be a
// grey smudge in a cell, so it keeps its label there. The article link itself is
// untouched. Existence/size tests read row.ftext, never the translation (dev0933).
const _GRID_LINK_TEXT_MAX = 1500;
window._salLinkTextRow = function (row, maxChars) {
  if (!row || (row.ltype !== 'w' && row.ltype !== 'wiki') || !row.link) return false;   // (dev1480) wiki as w
  if (typeof isVideoRow === 'function' && isVideoRow(row)) return false;
  if (/\.(jpe?g|png|gif|webp|svg|bmp|tiff?|avif)(\?|#|$)/i.test(row.link)) return false;
  const ft = String(row.ftext || '').trim();
  if (!ft || ft[0] === '[' || ft[0] === '{') return false;
  // (dev1332) V (no cap) reads a saved ARTICLE with pictures as text too (3286,
  // a time.com page): the link is a web page, so the picture branch could only
  // show it broken. G keeps its label for such rows (pictures in a cell = a smudge).
  if (maxChars && /<(img|video|iframe|audio|source|embed|object)[\s>]/i.test(ft)) return false;
  const chars = ft.replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, 'x').replace(/\s+/g, ' ').trim().length;
  return chars > 0 && (!maxChars || chars <= maxChars);
};

// ══════════════════════════════════════════════════════════════════════════════
// (dev0860) FLASH CARDS IN G
// ══════════════════════════════════════════════════════════════════════════════
// An ltype 'f' row is a flash card. Its ftext is a picture followed by one or
// more sections split on top-level <hr> (dev0858), and each of those sections is
// a FACE of the card. In a grid cell that becomes a card you can actually use:
//
//   the cell shows   THE PICTURE ALONE — not a thumbnail of the whole slide. A
//                    card row is link-less ftext, so without this it renders down
//                    the isText branch, which prints the answer on the front of
//                    the card in 6pt type.
//   a plain tap      turns it over to the FIRST face (section 2), the short
//                    answer; tapping again turns it back
//   swipe right      STEPS to the next face, and the last one returns to the
//                    picture — so a card reads front → 2 → 3 → 4 → front
//
// (dev0881) THE FACE COUNT IS THE SECTION COUNT, not a fixed two. dev0858's
// three-section card is the two-face case of this and behaves identically; the
// four-section layout (image · short ID · distinctions · raw lines) is the same
// code with one more <hr>. Faces are addressed by index everywhere — the panel,
// the turncells tag ('s0', 's1', …), and the reader's section number — so there
// is no table of face names left to fall out of step.
//   an F badge       bottom-right of the front, so a card is recognisable as one
//                    before it is touched. Built into the interactor, which
//                    exists in BOTH modes, so slam.com gets it too.
//
// The turn is turncells.js's, through TurnCells.turnPanel — see the FLASH CARD
// TURNS note there for why the panel is pointer-events:none and the interactor
// stays visible underneath it. While fun-mode turnaround is ON it owns every
// cell in capture phase and a card turns to the tag/ftext back like anything
// else: one mode at a time, and the mode wins.
//
// THE GATE IS THE ltype, not the shape of the ftext. makeCardRowIsCard (an image
// plus a break) would also catch hand-built slides that merely look like cards;
// an f-ltype is what MakeCard and the sweep write, and what the ltype filter
// selects on.
//
// (dev0874) The gate is now the whole ladder, not the single value 'f':
// f0 swept → f1 identified → f2 reviewed → f3 expert, with bare 'f' the legacy
// MakeCard value. An f0 has no answer yet, so it renders as its picture with an
// empty back — still far better than the isText branch, which would print the
// card down to a 6pt thumbnail. FLASH_LTYPE_RE is core.js's, shared with the
// filter pill so the two cannot drift; the inline fallback covers a load order
// where core.js has not defined it yet.
function _gridCardParts(row) {
  if (!row || !row.ftext) return null;
  const _re = window.FLASH_LTYPE_RE || /^f\d*$/;
  if (!_re.test(String(row.ltype == null ? '' : row.ltype).trim())) return null;
  if (typeof window.makeCardSplit !== 'function') return null;   // makecard.js gone
  let p = null;
  try { p = window.makeCardSplit(_rowFtext(row)); } catch (_) { return null; }
  return (p && p.imgUrl) ? p : null;               // no picture — nothing to turn
}

// The F badge. It sits INSIDE .grid-interactor with the cell label and the info
// line, which buys three things for nothing: it is built in dev and user mode
// alike, it is cleared and rebuilt with the interactor on a cell swap, and it
// vanishes when the card is turned over (the panel covers the interactor)
// without a line of code to hide it.
function _gridCardBadge() {
  const b = document.createElement('div');
  b.className = 'grid-card-badge';
  b.textContent = 'F';
  b.style.cssText = 'position:absolute;bottom:3px;right:4px;'
    + 'font:bold 10px/1 system-ui,-apple-system,Segoe UI,sans-serif;'
    + 'color:#0b0d13;background:rgba(150,205,255,0.92);border-radius:3px;'
    + 'padding:2px 4px 3px;letter-spacing:0.5px;pointer-events:none;'
    + 'box-shadow:0 1px 3px rgba(0,0,0,0.55);';
  return b;
}

// ── (dev1485) ANOTHER VIEW ──────────────────────────────────────────────────
// A card may keep other pictures of the same animal as plain LINK LINES under
// its picture, in the first section:
//   <p><a href="https://…/large.jpg">Another view 2: © name, licence</a></p>
// They are links and not <img>, so nothing is fetched until somebody asks, and
// makeCardSplit (which takes the FIRST <img> as the front) never sees them.
// Three ways to ask, and all three end in _gridCardAltNext:
//   the chip            top-right of the front: plain green, no writing (dev1488;
//                       "another view" in dev1485, a counting delta in dev1487)
//   the cell menu       "Another view", first in the list (right-click; a long
//                       press on a phone) in the viewer menu and the dev menu
//   Caps Lock ON + right-click   straight to the next picture, no menu
// The picture chosen belongs to the cell as it stands: a rebuilt cell starts on
// the card's own picture again, and nothing is saved.
//
// Read from row.ftext, not the translated text: this is a scan for picture
// links, and a translation must never change which pictures a card has.
function _gridCardViews(row) {
  const parts = _gridCardParts(row);
  if (!parts) return [];
  const raw  = String(row.ftext || '');
  const cut  = raw.search(/<hr\b/i);
  const head = cut < 0 ? raw : raw.slice(0, cut);
  const unesc = s => String(s).replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const text = s => unesc(String(s).replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
  // Whose picture the card's own one is: the "Picture: © name, licence, …" line
  // of its Sources face. The first two parts are all a toast has room for.
  const own = /<a\b[^>]*>\s*Picture:\s*([^<]*)<\/a>/i.exec(raw);
  const views = [{ url: parts.imgUrl,
                   credit: own ? text(own[1]).split(',').slice(0, 2).join(',').trim() : '' }];
  const re = /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(head))) {
    const url = unesc(m[1]).trim(), label = text(m[2]);
    const named = /^another view\b/i.test(label);
    if (!/^https?:\/\//i.test(url)) continue;
    // A link that does not say "Another view" counts only when it IS a picture.
    if (!named && !/\.(jpe?g|png|gif|webp|avif)(\?.*)?$/i.test(url)) continue;
    if (views.some(v => v.url === url)) continue;
    views.push({ url: url,
                 credit: named ? label.replace(/^another view\s*\d*\s*:?\s*/i, '') : label });
  }
  return views;
}

// The chip. Inside .grid-interactor for the reasons the F badge is, and
// pointer-events:none like everything else in there: a tap is recognised by
// WHERE it landed (_gridCardAltHit), so the pointer path and the touch fallback
// of gridWireInteractor both see it without a second set of listeners.
function _gridCardAltChip(row) {
  if (_gridCardViews(row).length < 2) return null;
  const touch = (typeof _isMobileDevice === 'function') ? _isMobileDevice() : false;
  const c = document.createElement('div');
  c.className = 'grid-card-alt';
  // (dev1488) Phil: "a solid green chip about the size it is now with no
  // writing", and it does not change when the picture does (it was a delta on
  // yellow that counted, "Δ 2/4").
  c.style.cssText = 'position:absolute;top:3px;right:4px;'
    + 'width:' + (touch ? 32 : 27) + 'px;height:' + (touch ? 28 : 21) + 'px;'
    + 'background:#1faa3c;border-radius:9px;'
    + 'pointer-events:none;box-shadow:0 1px 3px rgba(0,0,0,0.6);';
  return c;
}

// (dev1487) WHOSE PICTURE IT IS, a small line that stays along the bottom of the
// card's picture (it was a toast, gone after two seconds). The card's own
// picture has one too, so a card with a single picture still says whose it is.
// Inside .grid-interactor like the badge and the chip, so the turned card covers
// it. It stops short of the F badge, and sits above the info line where a row
// has one. _gridCardAltNext rewrites it when the picture changes.
function _gridCardCreditEl(row) {
  const views = _gridCardViews(row);
  if (!views.length || !views.some(v => v.credit)) return null;
  const touch = (typeof _isMobileDevice === 'function') ? _isMobileDevice() : false;
  const d = document.createElement('div');
  d.className = 'grid-card-credit';
  d.textContent = views[0].credit || '';
  d.style.cssText = 'position:absolute;left:5px;right:24px;bottom:' + ((row.n1 || row.t1) ? 17 : 3) + 'px;'
    + 'font:' + (touch ? 10 : 9) + 'px/1.2 system-ui,-apple-system,Segoe UI,sans-serif;'
    + 'color:rgba(255,255,255,0.94);pointer-events:none;'
    + 'text-shadow:0 0 3px #000,0 0 3px #000,1px 1px 2px #000;'
    + 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
  if (!views[0].credit) d.style.display = 'none';
  return d;
}

// (dev1510) The credit of a picture, or of a video file, that is not a flash card:
// the name only (Phil: the licence need not show; the full-window line links to the
// source page, which states it). Players that carry their own
// name line (YouTube, Vimeo, Instagram, 3D ...) get none.
function _salPicCredit(row) {
  if (!row || !row.link) return '';
  const l = String(row.link);
  if ((window.isYouTubeLink && window.isYouTubeLink(l)) || (window.isInstagramLink && window.isInstagramLink(l))) return '';
  const ok = isVideoRow(row)
    ? !!(window.isDirectVideoLink && window.isDirectVideoLink(l))
    : (row.ltype === 'i' || row.VidRange === 'i' || /\.(jpe?g|png|gif|webp|svg|bmp|tiff?)(\?.*)?$/i.test(l));
  if (!ok) return '';
  const at = String(row.attribution || '').trim();
  return String(row.VidAuthor || '').trim() || (/^https?:/i.test(at) ? '' : at);
}
// On a grid cell: small, along the bottom; top right where a caption has the bottom.
function _gridPicCreditEl(row, interactor) {
  const text = _salPicCredit(row);
  if (!text) return null;
  const touch = (typeof _isMobileDevice === 'function') ? _isMobileDevice() : false;
  const d = document.createElement('div');
  d.className = 'grid-pic-credit';
  d.textContent = text;
  d.style.cssText = 'position:absolute;right:5px;'
    + (interactor.querySelector('.sal-annot') ? 'left:45%;top:4px;text-align:right;'
      : 'left:5px;bottom:' + ((row.n1 || row.t1) ? 17 : 3) + 'px;')
    + 'font:' + (touch ? 10 : 9) + 'px/1.2 system-ui,-apple-system,Segoe UI,sans-serif;'
    + 'color:rgba(255,255,255,0.8);pointer-events:none;'
    + 'text-shadow:0 0 3px #000,0 0 3px #000,1px 1px 2px #000;'
    + 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
  return d;
}
// Full window (V, and the slideshow): one small centred line, a link to the
// source page when the row has one. opts.top = a caption has the bottom.
window._salPicCreditMount = function (parent, row, opts) {
  if (!parent) return null;
  parent.querySelectorAll('.sal-pic-credit').forEach(e => e.remove());
  const text = _salPicCredit(row);
  if (!text) return null;
  const o = opts || {}, page = String(row.linkpage || '').trim();
  const box = document.createElement('div');
  box.className = 'sal-pic-credit';
  box.style.cssText = 'position:absolute;left:80px;right:80px;text-align:center;pointer-events:none;'
    + (o.top ? 'top:2px;' : 'bottom:' + (o.bottom || 4) + 'px;') + 'z-index:' + (o.z || 55) + ';'
    + 'font:11px/1.2 system-ui,-apple-system,Segoe UI,sans-serif;'
    + 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
  const t = document.createElement(/^https?:/i.test(page) ? 'a' : 'span');
  if (t.tagName === 'A') { t.href = page; t.target = '_blank'; t.rel = 'noopener'; t.title = 'Open the source page'; }
  t.textContent = text;
  t.style.cssText = 'color:rgba(255,255,255,0.75);text-decoration:none;'
    + 'text-shadow:0 0 3px #000,0 0 3px #000,1px 1px 2px #000;'
    + (t.tagName === 'A' ? 'pointer-events:auto;cursor:pointer;' : '');
  box.appendChild(t);
  parent.appendChild(box);
  return box;
};

// Did this tap land on the chip? Only on the FRONT: once the card is turned the
// chip is under the text panel, and a tap there has to turn the card back.
// Raw client coordinates against a client rect, so a rotated phone needs no map.
function _gridCardAltHit(cell, clientX, clientY) {
  if (!cell || clientX == null || clientY == null) return false;
  const chip = cell.querySelector('.grid-card-alt');
  if (!chip || _gridCardFaceIdx(cell) >= 0) return false;
  const r = chip.getBoundingClientRect();
  if (!r.width || !r.height) return false;
  const pad = 8;                       // a fingertip is wider than a 10px chip
  return clientX >= r.left - pad && clientX <= r.right + pad
      && clientY >= r.top - pad  && clientY <= r.bottom + pad;
}

// Show the card's next picture; after the last one, its own again. Returns TRUE
// when the card has other pictures and is on its front, i.e. when the gesture
// was taken. The picture is loaded out of sight first, so the cell never goes
// blank and one that will not open leaves the card as it was (the next ask
// steps over it).
function _gridCardAltNext(cell) {
  if (!cell || !cell._rowData) return false;
  const views = _gridCardViews(cell._rowData);
  if (views.length < 2) return false;
  if (_gridCardFaceIdx(cell) >= 0) return false;         // turned over: no picture to change
  const img = cell.querySelector('img.grid-zoom-img');
  if (!img) return false;
  // One at a time. The time limit is what frees the cell if a picture neither
  // arrives nor fails.
  if (cell._salAltBusy && Date.now() < cell._salAltBusy) return true;
  const n     = views.length;
  const shown = Math.min(n - 1, Math.max(0, cell._salAltShown | 0));
  const next  = ((cell._salAltTried == null ? shown : cell._salAltTried | 0) + 1) % n;
  const v     = views[next];
  const chip  = cell.querySelector('.grid-card-alt');
  const stamp = cell._salAltBusy = Date.now() + 12000;
  cell._salAltTried = next;
  const probe = new Image();
  const done = ok => {
    if (cell._salAltBusy !== stamp) return;              // a later ask took over
    cell._salAltBusy = 0;
    if (!cell.isConnected || !img.isConnected) return;   // the cell was rebuilt meanwhile
    if (ok) {
      cell._salAltShown = next;
      // The new picture has its own shape: frame it again once it is in.
      img.addEventListener('load', () => { try { _gridApplyZoomToCell(cell); } catch (_) {} }, { once: true });
      img.src = v.url;
      // (dev1487) whose picture it is now: on the card's credit line, not a toast
      const cr = cell.querySelector('.grid-card-credit');
      if (cr) { cr.textContent = v.credit || ''; cr.style.display = v.credit ? '' : 'none'; }
    } else {
      _gridToast('Another view ' + (next + 1) + '/' + n + ' did not open', 1800);
    }
  };
  probe.onload  = () => done(true);
  probe.onerror = () => done(false);
  setTimeout(() => done(false), 12000);
  probe.src = v.url;
  return true;
}

// ── The back of the card ────────────────────────────────────────────────────
// SHRINK TO FIT, NEVER GROW TO FILL — the dev0843 rule the tag chips already
// follow. The type starts at a size that reads on THIS cell and comes down only
// as far as the text needs, so a card cut down to three lines stays big while a
// full Perplexity answer packs itself in. Deliberately NOT the 600px virtual
// canvas the text thumbnails use: that one divides by a fixed width, so it
// shrinks three lines exactly as hard as thirty.
//
// Measured with clientHeight / scrollHeight rather than getBoundingClientRect:
// the panel is built while the cell is edge-on under a rotate, and a bounding
// rect at that moment is foreshortened to nothing. Layout metrics ignore
// transforms.
const _GRID_CARD_FS_MIN = 7;

// (dev0881) `idx` is a zero-based index into parts.sections -- 0 is section 2
// (the tap face), 1 is section 3, and so on. It used to be one of two fixed
// tags, which capped a card at two faces.
function _gridCardBackPanel(cell, idx) {
  const parts = _gridCardParts(cell._rowData);
  const secs  = (parts && parts.sections) ? parts.sections : [];
  const n     = secs.length;
  // A card asked for a face it does not have (a swipe on a picture-only f0)
  // falls back to the first one, which is what the old orig||body did.
  const i     = n ? Math.max(0, Math.min(idx | 0, n - 1)) : 0;
  const html  = secs[i] || '';
  const ch    = cell.clientHeight || cell.offsetHeight || 260;
  const fs0   = Math.max(10, Math.min(22, Math.round(ch / 14)));
  const pad   = Math.max(6, Math.round(fs0 * 0.7));

  const panel = document.createElement('div');
  panel.className = 'grid-card-back';
  panel.dataset.face = 's' + i;
  panel.style.cssText = 'position:absolute;inset:0;z-index:140;overflow:hidden;'
    + 'background:#14161c;color:#e9e9f0;box-sizing:border-box;padding:' + pad + 'px;'
    + 'display:flex;flex-direction:column;pointer-events:none;'
    + 'font:' + fs0 + 'px/1.4 system-ui,-apple-system,Segoe UI,sans-serif;';

  const text = document.createElement('div');
  text.className = 'grid-card-back-text';
  text.style.cssText = 'flex:1 1 auto;min-height:0;overflow:hidden;';
  text.innerHTML = html
    ? (typeof renderFtext === 'function' ? renderFtext(html) : html)
    : '<span style="opacity:.4;font-style:italic;">nothing written on the back of this one yet</span>';
  panel.appendChild(text);

  // (dev0881) Say which face is showing and how many there are. The old label
  // could only name one of two ('original'), which stops meaning anything once
  // a card has three. A one-face card says nothing: there is nowhere to go.
  if (n > 1) {
    const tag = document.createElement('div');
    tag.textContent = (i + 1) + ' / ' + n;
    tag.style.cssText = 'position:absolute;top:2px;right:6px;font-size:0.62em;'
      + 'opacity:0.45;letter-spacing:0.04em;';
    panel.appendChild(tag);
  }

  // Still too long at the floor: fade the last line out instead of guillotining
  // it, so it reads as "there is more" rather than as a rendering fault.
  const fade = document.createElement('div');
  fade.style.cssText = 'position:absolute;left:0;right:0;bottom:0;height:1.7em;display:none;'
    + 'background:linear-gradient(to bottom,rgba(20,22,28,0),#14161c);';
  panel.appendChild(fade);

  // Called by turncells once the panel is in the DOM (see turnToBack). The size
  // is set on the PANEL and inherited: headings and margins are em-based, so the
  // whole card scales together.
  panel._salFit = function () {
    let size = fs0;
    for (let i = 0; i < 5 && size > _GRID_CARD_FS_MIN; i++) {
      if (!text.clientHeight || text.scrollHeight - text.clientHeight <= 1) break;
      const ratio = Math.sqrt(text.clientHeight / text.scrollHeight);
      size = Math.max(_GRID_CARD_FS_MIN, size * (ratio < 0.97 ? ratio : 0.93));
      panel.style.fontSize = size.toFixed(2) + 'px';
    }
    fade.style.display = (text.scrollHeight - text.clientHeight > 1) ? '' : 'none';
  };
  return panel;
}

// The entry point every gesture goes through. Returns TRUE when it took the
// gesture, so each caller reads as one line: if this was a card, we are done.
//
// (dev0881) `idx` is the face index. The tag handed to turncells is 's<idx>',
// and turncells treats "the same tag again" as turn-it-back-to-the-front, so
// the index IS the identity of the face -- nothing else needs to change for a
// card to grow a third or fourth one.
function _gridCardTurn(cell, idx) {
  if (!cell || !_gridCardParts(cell._rowData)) return false;
  if (!window.TurnCells || typeof window.TurnCells.turnPanel !== 'function') return false;
  if (window.TurnCells.active) return false;      // fun mode owns the cell
  const i = Math.max(0, idx | 0);
  return window.TurnCells.turnPanel(cell, 's' + i, function (c) {
    return _gridCardBackPanel(c, i);
  });
}

// (dev0888) Send turned cards back to their picture. Two rules Phil asked for,
// and they are the same rule: a turned card is a card you are READING, and you
// can only read one at a time.
//   • touching any other cell sends the others home
//   • coming back from the full-window reader sends them all home
// Without this a grid slowly fills up with cards left face-up behind you, and
// the next glance at the grid shows answers instead of pictures.
function _gridCardFrontOthers(exceptCell) {
  if (!window.TurnCells || typeof window.TurnCells.frontAll !== 'function') return 0;
  try { return window.TurnCells.frontAll(exceptCell || null); } catch (_) { return 0; }
}
window._gridCardFrontAll = function () { return _gridCardFrontOthers(null); };

// (dev0896) The quiz (quizcells.js) drives the same two card operations the tap
// gesture does — "is this cell a flash card?" and "turn it to face i" — from
// outside grid.js. Exported rather than reimplemented so a card can never be
// recognised or turned two different ways: quizcells is a CALLER of the card
// machinery, not a second copy of it. Both are no-ops without makecard.js /
// turncells.js, exactly as the internal callers already are.
window._gridCardParts = _gridCardParts;
window._gridCardTurn  = _gridCardTurn;

// (dev0889) html.grid-open — "the G overlay is up". Driven by an observer on
// the overlay's own style attribute rather than by a line in each show/hide
// path: that display value is written from eight places across five files, and
// a ninth added later would silently miss the class. Cheap: one attribute
// filter on one element.
(function _gridWireOpenClass() {
  const wire = function () {
    const ov = document.getElementById('gridOverlay');
    if (!ov) return false;
    const sync = function () {
      document.documentElement.classList.toggle('grid-open', ov.style.display === 'flex');
    };
    try {
      new MutationObserver(sync).observe(ov, { attributes: true, attributeFilter: ['style'] });
    } catch (_) { return false; }
    sync();
    return true;
  };
  if (!wire()) document.addEventListener('DOMContentLoaded', wire, { once: true });
})();

// (dev0881) Which face is a cell showing? -1 means the front (the picture).
function _gridCardFaceIdx(cell) {
  if (!window.TurnCells || typeof window.TurnCells.faceOn !== 'function') return -1;
  const f = String(window.TurnCells.faceOn(cell) || '');   // '' on the front
  if (!f) return -1;
  const m = /^s([0-9]+)$/.exec(f);
  return m ? +m[1] : 0;
}

// (dev0881) A forward swipe STEPS through the faces, and the last one returns
// to the picture. At two faces this is byte-for-byte the dev0860 behaviour --
// front goes straight to section 3, the tap face goes on to section 3, and
// section 3 goes home -- so widening the card costs the old gesture nothing.
function _gridCardSwipeFace(cell) {
  const parts = _gridCardParts(cell && cell._rowData);
  if (!parts) return false;
  const last = Math.max(0, (parts.sections || []).length - 1);
  const cur  = _gridCardFaceIdx(cell);
  // On the last face, turning to the SAME index is what sends it home.
  if (cur >= last) return _gridCardTurn(cell, cur < 0 ? last : cur);
  return _gridCardTurn(cell, Math.min(last, Math.max(1, cur + 1)));
}

// (dev0879) Which ftext section is this cell actually showing? The fullscreen
// reader splits on top-level <hr> and opens on window._vpSectStart, so this is
// the number that decides what ↑ lands on.
//
// An ordinary sectioned text cell tracks its page in _salSect.idx. A FLASH CARD
// does not have a _salSect at all — it tracks which FACE is showing through
// TurnCells — so the old inline `cell._salSect ? cell._salSect.idx : 0` scored
// every card as 0 and ↑ always opened the picture, whichever face you were
// reading. The card's faces ARE the sections, in the order makeCardSplit
// established: front = the picture, the tap face = section 2, the swipe face =
// section 3.
function _gridCardSectionIdx(cell) {
  if (!cell) return 0;
  if (cell._salSect) return cell._salSect.idx;
  // (dev0881) Face i is ftext section i+1: section 0 is the picture, so the
  // tap face (0) is section 1 in the reader's numbering. Was a hand-written
  // map of two tags, which could not name a third face.
  if (_gridCardParts(cell._rowData)) {
    const f = _gridCardFaceIdx(cell);
    if (f >= 0) return f + 1;
  }
  return 0;
}

// Apply the current effective zoom + COI framing to a single cell's content
// (no remount). (dev0948) Every cell type now renders from the ONE placement
// _gridPlaceMedia computes, so a COI means the same thing on an image, an mp4,
// a YouTube iframe and a montage box: that point of the media, at the centre of
// the cell. The video host defers to _gridApplyCoverFit, which frames the same
// way after it has sized the iframe.
function _gridApplyZoomToCell(cellEl) {
  const t = _gridCellZoomTarget(cellEl);
  if (!t) return;
  const z = _gridZoomForCell(cellEl);
  if (t.kind === 'vid') { _gridApplyCoverFit(t.el, z); return; }
  if (t.kind === 'ig')  { t.el._igFit(); return; }   // (dev0671) fit reads zoom+pan itself
  const coi = _gridCOIForCell(cellEl);
  // (dev0349) A COI'd image must COVER the cell (like <video>) so its anchored
  // crop fills the cell with no letterbox — the placement assumes the visible
  // content fills the box. Plain images stay 'contain' (the whole picture).
  if (t.kind === 'img') t.el.style.objectFit = coi ? 'cover' : 'contain';
  const g = _gridMediaGeom(cellEl);
  if (!g) return;
  _gridFrameElement(g, coi, z, _gridCellPanForCell(cellEl));
  // (dev0948) An image's natural size arrives with the decode, and the cover
  // box is measured from it — so re-frame once it lands, the way <video> has
  // re-framed on loadedmetadata since dev0758. Without this a COI'd image
  // framed itself against a placeholder box on first paint.
  if (t.kind === 'img' && !t.el._coiLoadWired) {
    t.el._coiLoadWired = true;
    t.el.addEventListener('load', () => {
      try { _gridApplyZoomToCell(cellEl); } catch (_) {}
    });
  }
}

// Render one placement onto the element that carries it. Which CSS levers do
// the work depends on the geometry kind, but the framing they produce is the
// same rect in all three cases (see _gridPlaceMedia).
function _gridFrameElement(g, coi, Z, pan) {
  const fx = coi ? coi.fx : 0.5, fy = coi ? coi.fy : 0.5;
  const px = pan ? pan.x : 0, py = pan ? pan.y : 0;
  const el = g.el;
  if (!el) return;
  el.style.transformOrigin = '0 0';
  if (g.kind === 'iframe') {
    // The element IS the media box, already positioned at ox,oy: translate it
    // by the difference between where it sits and where the framing wants it.
    const x = _gridPlaceAxis(g.w, g.bw, fx, Z, px);
    const y = _gridPlaceAxis(g.h, g.bh, fy, Z, py);
    el.style.transform = 'translate(' + (x - g.ox) + 'px,' + (y - g.oy) + 'px) scale(' + Z + ')';
    return;
  }
  if (g.kind === 'cover') {
    // Two levers: object-position slides the media across its cover overflow,
    // transform moves the (cell-sized) box. Percent keeps the translate correct
    // even before the cell has been measured — see _gridMediaGeom.
    const cx = _gridFrameCover(g.w, g.bw, fx, Z, px);
    const cy = _gridFrameCover(g.h, g.bh, fy, Z, py);
    el.style.objectPosition = (cx.p * 100).toFixed(2) + '% ' + (cy.p * 100).toFixed(2) + '%';
    el.style.transform = 'translate(' + (cx.t / g.w * 100).toFixed(4) + '%,'
                       + (cy.t / g.h * 100).toFixed(4) + '%) scale(' + Z + ')';
    return;
  }
  // 'box': nothing hidden inside it, so the translate is the whole story.
  const bx = _gridPlaceAxis(g.w, g.bw, fx, Z, px);
  const by = _gridPlaceAxis(g.h, g.bh, fy, Z, py);
  if (el.style.objectPosition) el.style.objectPosition = '';
  el.style.transform = 'translate(' + (bx / g.w * 100).toFixed(4) + '%,'
                     + (by / g.h * 100).toFixed(4) + '%) scale(' + Z + ')';
}

function _gridApplyCoverFit(host, zOverride) {
  if (!host) return;
  const w = host.clientWidth, h = host.clientHeight;
  if (!w || !h) return;
  host.style.overflow = 'hidden';
  const VID = 16 / 9;
  // zOverride lets a caller pass a precomputed factor; otherwise derive it from
  // the host's cell (global × per-cell). The async MutationObserver re-fit calls
  // with no override, so live zoom changes are picked up on the next mutation.
  const cellEl = host.closest('.grid-cell');
  const Z = (typeof zOverride === 'number') ? zOverride : _gridZoomForCell(cellEl);
  const coi = _gridCOIForCell(cellEl);
  const pan = _gridCellPanForCell(cellEl);   // (dev0364) transient drag-pan, may be null
  host.querySelectorAll('iframe, video').forEach(el => {
    if (el.tagName === 'VIDEO') {
      // The <video> box IS the cell. A covering one frames through
      // object-position + transform (the 'cover' geometry); a whole-frame one
      // is a plain 'box' that the transform zooms — see _gridVideoCovers.
      el.style.position = 'absolute'; el.style.inset = '0';
      el.style.left = ''; el.style.top = '';
      el.style.width = '100%'; el.style.height = '100%';
      if (_gridVideoCovers(cellEl)) {
        el.style.objectFit = 'cover';
        _gridFrameElement(_gridCoverGeom(el, w, h), coi, Z, pan);
      } else {
        el.style.objectFit = 'contain';
        _gridFrameElement({ kind: 'box', el: el, w: w, h: h, bw: w, bh: h, ox: 0, oy: 0 }, coi, Z, pan);
      }
      // Natural dimensions arrive with the metadata and the cover box is
      // measured from them; re-fit once they do.
      if (!el._coiMetaWired) {
        el._coiMetaWired = true;
        el.addEventListener('loadedmetadata', () => {
          try { _gridApplyCoverFit(host); } catch (_) {}
        });
      }
      return;
    }
    // iframe: size to cover the cell (16:9 assumption) and centre it, then zoom
    // + frame via the transform. Sizing stays at the plain cover so scale=1
    // fills the cell and scale<1 reveals letterbox (a true zoom-out). The
    // element is the media box, so its geometry is 'iframe'.
    let iw, ih;
    if (w / h > VID) { iw = w; ih = w / VID; } else { ih = h; iw = h * VID; }
    iw = Math.ceil(iw); ih = Math.ceil(ih);
    const ox = Math.round((w - iw) / 2), oy = Math.round((h - ih) / 2);
    el.style.position = 'absolute';
    el.style.maxWidth = 'none'; el.style.maxHeight = 'none';
    el.style.width = iw + 'px'; el.style.height = ih + 'px';
    el.style.left = ox + 'px';
    el.style.top  = oy + 'px';
    _gridFrameElement({ kind: 'iframe', el: el, w: w, h: h, bw: iw, bh: ih, ox: ox, oy: oy },
                      coi, Z, pan);
  });
}

// Wire a video host for cover-fit: the player iframe/video is inserted async
// (YT/Vimeo replace a placeholder), so watch the subtree, and re-fit on resize.
function _gridCoverFitHost(host) {
  if (!host || host._coverWired) return;
  host._coverWired = true;
  const refit = () => _gridApplyCoverFit(host);
  if (typeof MutationObserver !== 'undefined') {
    const mo = new MutationObserver(refit);
    mo.observe(host, { childList: true, subtree: true });
    setTimeout(() => { try { mo.disconnect(); } catch (_) {} }, 9000); // iframes settle by then
  }
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(refit).observe(host);
  requestAnimationFrame(refit);
  setTimeout(refit, 400);
}

// Re-apply zoom to every live cell (after a global-zoom change — no remount).
function _gridRefitAll() {
  document.querySelectorAll('#gridContainer .grid-cell').forEach(_gridApplyZoomToCell);
}

// Parse a c.json cell value into { uid, link, zoom, speed }. Two grammars:
//   UID cell  — "204" or "204/1.8" (zoom after a slash). The original form.
//   LINK cell — (dev0609) "https://…" or "https://…|1.8". A cell may hold a
//     direct media URL instead of an ml.json UID, so a grid can be built from
//     links that were never promoted into ml.json (see _gridLinkCellRow).
// The two never collide: a UID is digits, a link starts with a scheme. Links
// use "|" for the zoom suffix because a URL is already full of slashes.
// (dev1050) A suffix that is "s" + a number is a playback SPEED, not a zoom:
// "2255/s3" plays that video at 3x, "2255/1.4/s3" zooms it too, either order.
// A bare number is still the zoom. speed 1 = normal; only a video FILE honours
// it (_salRowRate), a picture ignores it.
// Exactly one of .uid / .link is ever set. Tolerates blanks/null.
function _gridParseCellVal(v) {
  // (dev1189) A slide-grid marker ("5*", "4*2276") is not part of the UID.
  const s = (v === undefined || v === null) ? '' : String(v).trim().replace(/^[345]\s*\*\s*/, '');
  const out = { uid: '', link: '', zoom: 1, speed: 1 };
  if (!s) return out;
  const isLink = _isLinkCellVal(s);
  const parts = s.split(isLink ? '|' : '/');
  if (isLink) out.link = parts[0].trim(); else out.uid = parts[0].trim();
  for (let k = 1; k < parts.length; k++) {
    const t = parts[k].trim();
    const sp = /^s\s*(\d*\.?\d+)$/i.exec(t);
    const n = parseFloat(sp ? sp[1] : t);
    if (!(isFinite(n) && n > 0)) continue;
    if (sp) out.speed = n; else out.zoom = n;
  }
  return out;
}

// (dev0609) True when a raw c.json cell value is a link rather than a UID.
function _isLinkCellVal(v) { return /^https?:\/\//i.test(String(v || '').trim()); }

// (dev0609) Encode a cell value for c.json — the inverse of _gridParseCellVal.
// Links take the "|zoom" suffix, UIDs the "/zoom" one; zoom 1 = bare value.
// (dev1050) A speed other than 1 rides after the zoom as "/sN" ("|sN").
function _gridMakeCellVal(idOrLink, zoom, speed) {
  const s = String(idOrLink || '').trim();
  if (!s) return '';
  const sep = _isLinkCellVal(s) ? '|' : '/';
  let out = s;
  if (zoom > 0 && Math.abs(zoom - 1) > 1e-9) out += sep + zoom;
  if (speed > 0 && Math.abs(speed - 1) > 1e-9) out += sep + 's' + speed;
  return out;
}

// (dev0609) The key a row's per-cell zoom/pan is stored under. Normally the
// row's ml.json UID; for a link cell it's the link itself, so the zoom round-
// trips to c.json as "link|zoom". Link-ness is checked FIRST because an
// ADOPTED link cell (a proxy over a real ml row) inherits that row's UID —
// keying it by UID would write the cell back as a UID and lose the link.
function _gridCellKey(row) {
  if (!row) return '';
  if (row._salLinkCell) return row.link || '';
  return (row.UID == null) ? '' : String(row.UID);
}

// (dev0609) Cache of link-cell rows, keyed by link, so repeated renders hand
// back the SAME object — cell._rowData identity, _lastGridRow and the zoom/pan
// dicts all depend on it being stable.
var _gridLinkRowCache = {};

// (dev0610) Identity of a media link, for deciding whether two URLs are the same
// post. IG addresses one post several ways — "/p/<id>/" (canonical, what a share
// link and most ml.json rows carry) and "/<author>/reel/<id>/" (what the
// harvester and the c.json cells it writes carry) — so a plain string compare
// would never adopt an IG cell's real ml.json row, however many times it was
// promoted. The shortcode is the post, so IG links reduce to it. Anything else
// is its own trimmed self.
function _gridLinkIdentity(url) {
  const s = String(url || '').trim();
  if (!s) return '';
  const k = window.getInstagramKind && window.getInstagramKind(s);
  return k ? 'ig:' + k.id : s;
}

// (dev0609) Resolve a link cell to something the grid can render. Every cell
// consumer downstream (gridShow, gridOpenFullscreen/V, the zoom + swipe
// handlers) works off a ROW OBJECT, so a link cell only has to produce one.
//
// If ml.json happens to hold a row with this exact link — e.g. the IG entry was
// promoted after the grid was built — we adopt it via Object.create so ftext,
// tags, VidRange, Mode and the rest come along for free, and the cell silently
// upgrades itself. Otherwise we synthesize a bare row that knows only its link;
// isVideoRow/isInstagramLink read row.link alone, so the IG embed still mounts.
//
// Either way the returned object carries an OWN _salLinkCell flag (an adopted
// prototype never does), which is how the save path knows to write the link
// back instead of a UID.
function _gridLinkCellRow(link, cellStr) {
  link = String(link || '').trim();
  if (!link) return null;
  // (dev0610) Matched on link IDENTITY, not raw string — see _gridLinkIdentity.
  const want = _gridLinkIdentity(link);
  const ml = (typeof data !== 'undefined' && Array.isArray(data))
    ? (data.find(r => r && r.link && _gridLinkIdentity(r.link) === want
        && (r.show === undefined || r.show === '1')) || null)
    : null;
  const hit = _gridLinkRowCache[link];
  // Rebuild when adoption flips — ml.json may not have finished loading on the
  // first render, or the row may have been promoted/deleted since.
  if (hit && hit._salMlSrc === ml) { hit.cell = cellStr || ''; return hit; }
  const row = ml ? Object.create(ml) : {};
  row._salLinkCell = true;
  row._salMlSrc = ml;
  row.link = link;
  row.cell = cellStr || '';
  if (!ml) { row.UID = ''; row.show = '1'; row.VidRange = ''; }
  _gridLinkRowCache[link] = row;
  return row;
}

// (dev0346) Restore zoom state when a c.json config is activated: the global
// whole-grid zoom from its "Zoom" column, and each cell's per-cell zoom from the
// "UID/zoom" cell values. Clears any stale per-cell zooms first.
function _gridApplyConfigZoom(cfg) {
  _gridCellZoom = {};
  _gridCellSpeed = {};
  // (dev1050) Every collection opens with its captions SHOWING. Ctrl+C hides
  // them for this viewing only — it used to be remembered per browser, so one
  // stray Ctrl+C (copy muscle memory) silently blanked every captioned
  // collection from then on.
  document.documentElement.classList.remove('sal-ctext-off');
  if (!cfg) return;
  const gz = parseFloat(cfg.Zoom);
  if (isFinite(gz) && gz > 0 && typeof window.setSetting === 'function') {
    window.setSetting('gridFillZoom', _gridSnapZoom(gz));
  }
  Object.keys(cfg).forEach(k => {
    if (!_isGridConfigCellKey(k)) return;
    const pv = _gridParseCellVal(cfg[k]);
    // (dev0609) Link cells key their zoom by the link — see _gridCellKey.
    const ck = pv.uid || pv.link;
    if (ck && pv.zoom !== 1) _gridCellZoom[ck] = pv.zoom;
    if (ck && pv.speed !== 1) _gridCellSpeed[ck] = pv.speed;   // (dev1050)
  });
}

// Single entry point for mounting a video cell — picks the buffered YT path
// when enabled+eligible, else the normal per-platform mounts. Shared by the
// full-grid build (gridShow) and the single-cell update (gridUpdateCell).
function _gridMountVideo(vidHost, row, segs, muted) {
  // (dev1131) A SingleFrame row (a zero-length segment) freezes its own player
  // on the frame — video.js mountVideoFreeze. Vimeo answers false and plays as
  // before.
  const sfT = window.salSingleFrameT ? window.salSingleFrameT(row) : null;
  if (sfT != null && window.mountVideoFreeze && window.mountVideoFreeze(vidHost, row.link, sfT)) {
    _gridCoverFitHost(vidHost);
    return;
  }
  const useBuffer = _gridBufferMode() !== 'off'
    && _gridBufferEligible()
    && window.mountYouTubeClipBuffered
    && window.isYouTubeLink && window.isYouTubeLink(row.link);
  if (useBuffer) {
    window.mountYouTubeClipBuffered(vidHost, row.link, segs, muted,
      _gridBufferMode() === 'fade' ? 'fade' : 'cut', _gridBufferPreroll(),
      _gridBufferAdaptOn());   // (dev0673) per-segment pre-roll shrink
    _gridCoverFitHost(vidHost);
    return;
  }
  if (window.isYouTubeLink && window.isYouTubeLink(row.link) && window.mountYouTubeClip) {
    window.mountYouTubeClip(vidHost, row.link, segs[0].start, segs[0].dur, muted, undefined, segs);
    _gridCoverFitHost(vidHost);
  } else if (window.isVimeoLink && window.isVimeoLink(row.link) && window.mountVimeoClip) {
    window.mountVimeoClip(vidHost, row.link, segs[0].start, segs[0].dur, muted, undefined, segs);
    _gridCoverFitHost(vidHost);
  } else if (window.isDirectVideoLink && window.isDirectVideoLink(row.link) && window.mountDirectVideoClip) {
    window.mountDirectVideoClip(vidHost, row.link, segs[0].start, segs[0].dur, muted, undefined, segs);
    _gridCoverFitHost(vidHost);
    // (dev0971) A collection row's lead number is its playback rate. The
    // DEFAULT rate as well, because the load a src triggers resets playbackRate
    // to defaultPlaybackRate, and the load may land after this line.
    const rate = window._salRowRate ? window._salRowRate(row) : null;
    const pl = rate && window.seeLearnVideoPlayers && window.seeLearnVideoPlayers[vidHost.id];
    if (pl && pl.el) { pl.el.defaultPlaybackRate = rate; pl.el.playbackRate = rate; }
  } else if (window.isInstagramLink && window.isInstagramLink(row.link) && window.mountInstagramEmbed) {
    window.mountInstagramEmbed(vidHost, row.link);
  } else if (window.isTikTokLink && window.isTikTokLink(row.link) && window.mountTikTokEmbed) {
    window.mountTikTokEmbed(vidHost, row.link);
    // (dev0606) TikTok rides the normal video branch, so its host is a plain
    // [id^=grid-vid-] div rather than an IG-style wrap — tag it so click-to-arm
    // finds it exactly the way it finds an IG cell. Same cross-origin wall, so
    // the same escape: see _gridEmbedArm.
    vidHost.classList.add('grid-embed-wrap');
  } else if (window.isPinterestLink && window.isPinterestLink(row.link) && window.mountPinterestEmbed) {
    // (dev0693) Only HLS-only (or unresolved) pins reach here — a resolved pin is
    // an i./v1.pinimg.com file and was already claimed by the isDirectVideoLink
    // branch above. Same cross-origin deal as TikTok, so same arming tag.
    window.mountPinterestEmbed(vidHost, row.link);
    vidHost.classList.add('grid-embed-wrap');
  } else if (window.isTibLink && window.isTibLink(row.link) && window.mountTibEmbed) {
    // (dev1192) TIB AV-Portal player — cross-origin like TikTok, same arming tag.
    window.mountTibEmbed(vidHost, row.link);
    vidHost.classList.add('grid-embed-wrap');
  } else if (window.is3dLink && window.is3dLink(row.link) && window.mount3dEmbed) {
    // (dev1504) 3D model: a click arms the cell, the next click starts the model.
    window.mount3dEmbed(vidHost, row.link);
    vidHost.classList.add('grid-embed-wrap');
  }
}

// Ctrl+B in G cycles off → cut → fade. Desktop-only; mobile gets a hint and no
// change. Re-renders the grid so live video cells remount with the new strategy.
function gridCycleBufferMode() {
  if (typeof _isMobileDevice === 'function' && _isMobileDevice()) {
    if (typeof toast === 'function') toast('Buffered playback is desktop-only', 1600);
    return;
  }
  const order = ['off', 'cut', 'fade'];
  const next = order[(order.indexOf(_gridBufferMode()) + 1) % order.length];
  if (typeof window.setSetting === 'function') window.setSetting('gridBuffer', next);
  const labels = {
    off:  '○ Buffer OFF — single iframe',
    cut:  '◐ Buffer CUT — instant double-buffer swap',
    fade: '◑ Buffer CROSSFADE — dissolve end→start'
  };
  // (dev0673) The fallback note now asks the eligibility test itself rather than
  // re-stating the old ≤4×4 rule, so it stays honest as `b` cycles the scope.
  const note = (next !== 'off' && !_gridBufferEligible())
    ? '  ·  falls back on this grid (scope ' + _gridBufferScope() + ' — b to widen)' : '';
  const roll = next === 'off' ? '' : ('  ·  pre-roll ' + _gridBufferPreroll().toFixed(1) + 's'
    + (_gridBufferAdaptOn() ? ' adaptive' : '') + ' (−/+ tune · ⇧B adaptive)');
  // (dev0674) Panel open → it is already showing all of this; just refresh it.
  if (_gridBufPanelOpen()) _gridBufPanelRefresh();
  else if (typeof toast === 'function') toast(labels[next] + note + roll, 2400);
  if (typeof gridShow === 'function'
      && document.getElementById('gridOverlay')?.style.display === 'flex') {
    gridShow();
  }
}

// −/+ in G (and [ ] while the clean-playback panel is open) nudge the buffer
// pre-roll by 0.5s (clamped 1–8) and persist it. A longer pre-roll more fully
// hides YT's startup chrome (esp. across multi-segment seeks) at the cost of a
// longer initial poster + more skipped lead on start<pre-roll segments.
//
// (dev0674) The re-render is DEBOUNCED. Remounting is what makes the new value
// take effect, but on a 19-cell grid that is 30 iframes torn down and rebuilt —
// unusable when you are tapping the key to dial a value in. Wait for the tapping
// to stop, then rebuild once.
let _gridBufRerenderTmr = null;
function _gridBufRerenderSoon(ms) {
  clearTimeout(_gridBufRerenderTmr);
  _gridBufRerenderTmr = setTimeout(() => {
    if (typeof gridShow === 'function'
        && document.getElementById('gridOverlay')?.style.display === 'flex') gridShow();
    _gridBufPanelRefresh();
  }, ms || 700);
}
function gridAdjustPreroll(delta) {
  const next = Math.max(1, Math.min(8, Math.round((_gridBufferPreroll() + delta) * 2) / 2));
  if (typeof window.setSetting === 'function') window.setSetting('gridBufferPreroll', next);
  const on = _gridBufferMode() !== 'off';
  // The panel is its own live readout — no toast on top of it.
  if (!_gridBufPanelOpen() && typeof toast === 'function') {
    toast('Buffer pre-roll: ' + next.toFixed(1) + 's' + (on ? '' : '  (turn buffer on with ^B)'), 1500);
  }
  _gridBufPanelRefresh();
  if (on) _gridBufRerenderSoon();
}

// ── (dev0674) Clean-playback panel ──────────────────────────────────────────
// A STICKY status card — it stays up until Escape rather than fading like a
// toast — opened by b / ⇧B in G. Everything that steers buffered playback is on
// it and stays live as you change it, so tuning is a read-adjust-read loop
// instead of "press a key, watch a toast, guess". While it is open, [ and ]
// retarget from grid zoom to the pre-roll (collection.js routes them here); the
// existing − / + keep working too.
//
// The "measured" line is the interesting one: video.js publishes the observed
// seek→PLAYING latency (window._salBufStats.spinAvg) and a count of reveals it
// had to show dirty. If the late count keeps climbing on a grid, the pre-roll is
// genuinely too short for these clips and ] is the fix; if it stays at 0 and the
// cells still look chromy, the pre-roll is not the problem.
function _gridBufPanelOpen() { return !!document.getElementById('gridBufPanel'); }
window._gridBufPanelOpen = _gridBufPanelOpen;

function _gridBufPanelHtml() {
  const mode = _gridBufferMode();
  const scope = _gridBufferScope();
  const elig = _gridBufferEligible();
  const st = window._salBufStats || {};
  const row = (label, val, keys) =>
    '<div style="display:flex;gap:10px;align-items:baseline;margin:3px 0;">'
    + '<span style="opacity:.6;width:74px;flex:none;">' + label + '</span>'
    + '<span style="flex:1;">' + val + '</span>'
    + '<span style="opacity:.45;font-size:11px;white-space:nowrap;">' + keys + '</span></div>';
  const modeTxt = { off: '○ off — single iframe', cut: '◐ cut', fade: '◑ crossfade' }[mode] || mode;
  const here = mode === 'off' ? '<span style="opacity:.6;">buffer off</span>'
    : (elig ? '<span style="color:#7ddba0;">buffered ✓</span>'
            : '<span style="color:#e8a33d;">falls back ✗</span>');
  const meas = st.n
    ? 'spin-up ~' + Number(st.spinAvg || 0).toFixed(1) + 's · ' + (st.late || 0) + ' late reveal'
      + ((st.late === 1) ? '' : 's')
    : '<span style="opacity:.5;">(no samples yet)</span>';
  return '<div style="font-weight:600;letter-spacing:.5px;margin-bottom:6px;'
      + 'display:flex;justify-content:space-between;gap:16px;">'
      + '<span>CLEAN PLAYBACK</span><span style="opacity:.5;font-weight:400;">Esc closes</span></div>'
    + row('mode', modeTxt, '^B')
    + row('scope', scope + ' · ' + here, 'b')
    + row('pre-roll', _gridBufferPreroll().toFixed(1) + 's', '[ ]  or  − +')
    + row('adaptive', _gridBufferAdaptOn()
        ? '<span style="color:#7ddba0;">ON</span> — per segment, min(pre-roll, dur÷2.5)'
        : '<span style="opacity:.7;">off</span> — flat pre-roll everywhere', '⇧B')
    + row('measured', meas, '');
}

function _gridBufPanelRefresh() {
  const el = document.getElementById('gridBufPanel');
  if (el) el.innerHTML = _gridBufPanelHtml();
}

function _gridBufPanelShow() {
  let el = document.getElementById('gridBufPanel');
  if (!el) {
    el = document.createElement('div');
    el.id = 'gridBufPanel';
    // Bottom-LEFT: the grid info bar owns the bottom strip and cells own the
    // middle; this corner is the one place a persistent card covers nothing.
    el.style.cssText = 'position:fixed;left:14px;bottom:52px;z-index:100000;'
      + 'background:rgba(16,16,18,0.93);color:#eee;border:1px solid rgba(255,255,255,0.14);'
      + 'border-radius:10px;padding:11px 14px;min-width:330px;'
      + 'font:13px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;'
      + 'box-shadow:0 6px 24px rgba(0,0,0,0.5);pointer-events:none;';
    document.body.appendChild(el);
  }
  _gridBufPanelRefresh();
  return el;
}
window._gridBufPanelShow = _gridBufPanelShow;

function _gridBufPanelClose() {
  const el = document.getElementById('gridBufPanel');
  if (el) el.remove();
  return !!el;
}
window._gridBufPanelClose = _gridBufPanelClose;

// (dev0351) Grid size/zoom toasts sit just above the grid (not dead-center,
// where they'd cover the cells being resized/zoomed). Falls back to a normal
// centered toast if the container or toast() isn't available.
function _gridToast(msg, ms) {
  const gc = document.getElementById('gridContainer');
  if (typeof toast === 'function') toast(msg, ms, gc ? { aboveEl: gc } : undefined);
}

// (dev0346) Nudge the WHOLE-GRID zoom (mouse wheel up/down, or `[` / `]`) by
// ±0.1, floor 0.2, no upper limit; persisted in the gridFillZoom setting. Live
// re-fit (no remount) so it tracks the wheel smoothly. 1.0 = plain cover/contain;
// >1 zooms in (crops), <1 zooms out (shrinks with margin).
function gridAdjustFillZoom(delta) {
  _gridZResetArmed = false;   // (dev0350) a zoom nudge breaks the Z double-reset chain
  const next = _gridSnapZoom(_gridFillZoom() + delta);
  if (typeof window.setSetting === 'function') window.setSetting('gridFillZoom', next);
  _gridToast('Zoom: ' + next.toFixed(1) + '×', 1000);
  _gridRefitAll();
}

// (dev0350) Z in G resets zoom in two stages. FIRST press: whole-grid (window)
// zoom → 1.0, but each cell KEEPS its relative per-cell zoom. SECOND consecutive
// Z (no [ ] / Ctrl+[ ] nudge in between) also clears every per-cell zoom,
// flattening the grid to a uniform 1.0. _gridZResetArmed tracks stage one; any
// zoom nudge disarms it.
var _gridZResetArmed = false;
function gridResetZoom() {
  if (typeof window.setSetting === 'function') window.setSetting('gridFillZoom', _GRID_FILLZOOM_DEFAULT);
  if (_gridZResetArmed) {
    _gridCellZoom = {};               // second Z → also flatten per-cell zooms
    _gridCellPan = {};                // (dev0364) and drop transient drag-pans
    _gridZResetArmed = false;
    _gridToast('Zoom reset: whole grid + all cells → 1.0×', 1400);
  } else {
    _gridZResetArmed = true;          // first Z → window zoom only; cells keep relative
    _gridToast('Window zoom → 1.0× (cells keep relative · Z again resets all)', 1800);
  }
  _gridRefitAll();
}

// (dev0368) Shift+Z restores every cell's relative (per-cell) zoom to the value
// saved in the active c.json config — reverting any unsaved Ctrl+[ ] / Shift-drag
// tweaks WITHOUT touching the whole-grid (window) zoom. Mirrors the per-cell half
// of _gridApplyConfigZoom. No active config → no-op toast.
function gridRestoreCellZoomFromConfig() {
  const cfg = window._gridActiveConfig;
  if (!cfg) { if (typeof toast === 'function') toast('No active config to restore cell zooms from', 1600); return; }
  _gridCellZoom = {};
  _gridCellPan = {};                  // drop any transient drag-pans too
  Object.keys(cfg).forEach(k => {
    if (!_isGridConfigCellKey(k)) return;
    const pv = _gridParseCellVal(cfg[k]);
    const ck = pv.uid || pv.link;     // (dev0609) link cells key by link
    if (ck && pv.zoom !== 1) _gridCellZoom[ck] = pv.zoom;
  });
  _gridZResetArmed = false;
  _gridToast('Per-cell zooms restored from config', 1500);
  _gridRefitAll();
}

// (dev0347) Ctrl+[ / Ctrl+] over a cell (the one under the mouse) nudges just
// THAT cell's zoom — a multiplier on top of the global zoom. Only video/image/
// montage cells are zoomable; stored per row UID so it can persist to c.json
// ("UID/zoom") and restore. Snapped to 0.2; exactly 1.0 clears the per-cell entry.
// (dev0609) A link cell stores its zoom under the link instead ("link|zoom").
// (dev0948) Store a cell's own zoom factor, or clear the override when the
// value is the one the cell would take anyway — 1, or the row's COI zoom.
// Keeping an entry that merely restates the default would write a redundant
// "UID/zoom" into c.json on the next config save and re-create exactly the
// two-places-define-the-zoom problem the COI zoom was made to end.
function _gridSetCellZoom(cellEl, ck, v) {
  if (!ck) return 1;
  const next = _gridSnapZoom(v);
  const dflt = _gridRowCOIZoom(cellEl && cellEl._rowData) || 1;
  if (Math.abs(next - dflt) < 1e-9) delete _gridCellZoom[ck];
  else _gridCellZoom[ck] = next;
  return next;
}

function gridAdjustCellZoom(cellEl, delta) {
  _gridZResetArmed = false;   // (dev0350) a per-cell zoom nudge breaks the Z double-reset chain
  if (!cellEl) { if (typeof toast === 'function') toast('Hover a cell, then Ctrl+[ or Ctrl+]', 1200); return; }
  const t = _gridCellZoomTarget(cellEl);
  if (!t) { if (typeof toast === 'function') toast('No per-cell zoom for this cell', 1000); return; }
  const ck = _gridCellKey(cellEl._rowData);
  if (!ck) { if (typeof toast === 'function') toast('Cell needs a UID to store its zoom', 1200); return; }
  // (dev0948) Start from the zoom the cell is actually AT, which for a COI'd
  // row is its COI zoom — nudging used to jump to 1±step from wherever it was.
  const next = _gridSetCellZoom(cellEl, ck, _gridIndivZoomForCell(cellEl) + delta);
  _gridApplyZoomToCell(cellEl);
  _gridToast((cellEl.dataset.cell || 'cell') + ' zoom: ' + next.toFixed(1) + '×', 1000);
}

// (dev0347) Last grid cell the mouse moved over — the target for Ctrl+[ / Ctrl+]
// per-cell zoom. Tracked by a mousemove listener wired once in gridShow.
// (dev0346's mouse-wheel zoom was removed: plain/Ctrl wheel fight the browser's
// own scroll/page-zoom, so zoom is keyboard-driven — [ ] global, Ctrl+[ ] cell.)
var _gridHoverCell = null;
// (dev1073) Where the mouse last was over G, so a key can ask what is under it
// NOW. _gridHoverCell is only refreshed by a mousemove, so after 2/3/4/5 re-lay
// the grid under a still mouse it names a cell that has gone (or moved); a
// fresh probe at the same point finds the cell that is there now.
var _gridMouseXY = null;
window._gridRowUnderMouse = function () {
  let cell = null;
  if (_gridMouseXY) {
    const el = document.elementFromPoint(_gridMouseXY.x, _gridMouseXY.y);
    cell = (el && el.closest) ? el.closest('#gridContainer .grid-cell') : null;
  }
  if (!cell && _gridHoverCell && _gridHoverCell.isConnected) cell = _gridHoverCell;
  return (cell && cell._rowData) ? cell._rowData : null;
};

// (dev0363) Alt-click handler: set this row's centre of interest — the point
// the cell frames itself around. Writes the row's "COI" column as
// "fx,fy@@zoom@@frameRef" (see the COI header above for the convention).
//
// (dev0948) Two changes, both of them the same simplification. The click point
// is now inverted through the LIVE render — zoom, cover-crop and any transient
// drag-pan — so it names the bit of media under the cursor rather than a
// fraction of the cell that only matched at 1x. And the zoom stored beside it
// is the cell's OWN factor, which the cell now loads at, so the framing travels
// with the row. Together those retire dev0758/dev0945's "frame it with a drag,
// then Alt-click to commit" machinery: one click on the subject is the whole
// gesture, at any zoom. A drag still works as a way to look around first — the
// inversion accounts for it — but it no longer has to be committed.
function gridSetCOI(cellEl, cellStr, e) {
  const row = cellEl && cellEl._rowData;
  if (!row || row.UID == null) { if (typeof toast === 'function') toast('Alt-click: no row here for a COI', 1400); return; }
  const tgt = _gridCellZoomTarget(cellEl);
  // (dev0541) An IG embed isn't a zoom target (cross-origin iframe), but it can
  // still take a COI: its fx/fy pan the clipped embed so a subject in the
  // picture's lower half can be framed in a short cell (see fitGridIgFrame).
  const igFrame = (!tgt && cellEl.querySelector) ? cellEl.querySelector('iframe') : null;
  const isIgCell = !!igFrame && !!(row.link && window.isInstagramLink && window.isInstagramLink(row.link));
  if (!tgt && !isIgCell) { if (typeof toast === 'function') toast('COI only applies to image/video cells', 1400); return; }
  const rect = cellEl.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const cx = e.clientX - rect.left, cy = e.clientY - rect.top;
  let fx, fy;
  if (isIgCell || (tgt && tgt.kind === 'ig')) {
    // An IG embed is a cross-origin iframe with no measurable media inside it,
    // and fitGridIgFrame pans it by its own convention (0 = the left/top edge
    // of the embed's picture), so the raw cell fraction is what to store.
    fx = Math.max(0, Math.min(1, cx / rect.width));
    fy = Math.max(0, Math.min(1, cy / rect.height));
  } else {
    const f = _gridCoiFromPoint(cellEl, cx, cy);
    if (!f) { if (typeof toast === 'function') toast('COI: no measurable media in this cell yet', 1400); return; }
    fx = f.fx; fy = f.fy;
  }
  // The zoom that reproduces this framing is the cell's OWN factor, not the
  // effective one: the whole-grid zoom multiplies it again at render time, so
  // storing the product would square it the next time the grid opens at 1.5x.
  const zoom = _gridIndivZoomForCell(cellEl).toFixed(1);
  // frameRef: a video records the current frame (≈ currentTime × 30 fps) so a
  // future autozoom can return to it; non-video cells record "image".
  let frameRef = 'image';
  if (tgt && tgt.kind === 'vid') {
    frameRef = 'frame0';
    try {
      const p = (window.seeLearnVideoPlayers || {})['grid-vid-' + cellStr];
      const t = (p && typeof p.getCurrentTime === 'function') ? p.getCurrentTime() : null;
      if (typeof t === 'number' && isFinite(t) && t >= 0) frameRef = 'frame' + Math.round(t * 30);
    } catch (_) {}
  }
  row.COI = fx.toFixed(3) + ',' + fy.toFixed(3) + '@@' + zoom + '@@' + frameRef;
  // The stored point IS the framing now, so the transient drag offset — only
  // ever a way to look around — goes, and the cell snaps to the new centre.
  const ck = _gridCellKey(row);
  if (ck) delete _gridCellPan[ck];
  if (typeof isoNow === 'function') row.DateModified = isoNow();
  if (typeof save === 'function') save();
  // Reframe the clicked cell at once — it now centres on the new COI.
  try {
    if (isIgCell && igFrame._igFit) igFrame._igFit();   // (dev0541) re-pan the IG embed
    else _gridApplyZoomToCell(cellEl);
  } catch (_) {}
  if (typeof toast === 'function') {
    toast('COI ' + Math.round(fx * 100) + '%, ' + Math.round(fy * 100) + '%'
          + '  ·  centres at ' + zoom + '×  ·  ' + frameRef, 1800);
  }
}

// ── ftext-image cell helpers (non-image link rows) ───────────────────────────

function _ftextImgSrcs(ftext) {
  const d = document.createElement('div');
  d.innerHTML = ftext || '';
  return Array.from(d.querySelectorAll('img[src]'))
    .map(img => img.getAttribute('src'))
    .filter(s => s && /^https?:\/\//i.test(s));
}

function _ftextFirstLine(ftext) {
  const d = document.createElement('div');
  d.innerHTML = ftext || '';
  const walker = document.createTreeWalker(d, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const t = walker.currentNode.textContent.trim();
    if (t.length > 3) return t;
  }
  return '';
}

// (dev0277) Grid HTML thumbnails default to dark text on white (a "paper"
// look). But a slide whose .te-slide wrapper paints a DARK background then
// renders dark-on-dark = garbled (Xe/Xs avoid this by defaulting to white
// text). Detect a dark .te-slide background and flip the thumb to that bg
// with light text, matching the slide views. Light backgrounds keep the
// default dark text.
function _gridThumbApplySlideColors(wrap, inner) {
  if (!wrap || !inner) return;
  const slide = inner.querySelector('.te-slide');
  if (!slide) return;
  const bg = slide.style.backgroundColor || slide.style.background || '';
  const m = bg.match(/rgba?\(([^)]+)\)/i);
  if (!m) return;
  const [r, g, b] = m[1].split(',').map(s => parseFloat(s));
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  // (dev0618) ANY explicit slide background paints the whole cell — the old
  // dark-only gate (lum<0.5) left a mid-luminance slide (e.g. blue #4488ff,
  // lum≈0.507) on the paper-white default, so the chosen color "didn't show
  // up on G". Text color: the slide's own explicit color wins (it inherits
  // inside the wrapper anyway; setting inner too covers stray content outside
  // it), else contrast-pick white-on-dark / dark-on-light as before.
  wrap.style.background = bg;
  inner.style.color = slide.style.color || (lum < 0.5 ? '#fff' : '#222');
}

// (dev0277) One-time injection of table styling for grid HTML thumbnails.
// Pasted tables otherwise render borderless (just runs of text). Scoped to
// .grid-html-thumb so it can't affect any other UI. Border color works on
// both light and dark thumbnail backgrounds.
function _ensureGridThumbTableCss() {
  if (document.getElementById('salGridThumbCss')) return;
  const st = document.createElement('style');
  st.id = 'salGridThumbCss';
  st.textContent =
      '.grid-html-thumb table{border-collapse:collapse;margin:12px 0;max-width:100%;}'
    + '.grid-html-thumb th,.grid-html-thumb td{border:1px solid #999;padding:6px 10px;'
    + 'text-align:left;vertical-align:top;}'
    + '.grid-html-thumb th{font-weight:bold;}';
  document.head.appendChild(st);
}

// Fills `cell` for a row whose link is a non-image URL.
// 4+ ftext images → 2×2 grid of first 4
// 1–3 ftext images → loads all, picks largest by mpix
// 0 ftext images   → empty backdrop (still gets the text overlay)
// Overlays the first ftext text line (or row title / link host) centred near
// the top. Text uses `mix-blend-mode: difference` for auto-contrast on any
// background, plus alpha 0.30 so it's genuinely 70 % transparent.
function _buildFtextImgCell(cell, row) {
  const srcs = _ftextImgSrcs(row.ftext);

  const hue = Math.random() * 360 | 0;
  const overlayColor = 'hsl(' + hue + ',100%,70%)';

  let firstLine = _ftextFirstLine(_rowFtext(row)) || row.t1 || row.n1 || '';
  if (!firstLine && row.link) {
    try { firstLine = new URL(row.link).hostname.replace(/^www\./, ''); } catch (e) {}
  }

  // Chunky 8-direction black outline + soft glow so bright text stays readable
  // on any image or video frame. -webkit-text-stroke gives the hard edge,
  // text-shadow adds depth + halo.
  const TEXT_SHADOW =
    '-2px -2px 0 #000,2px -2px 0 #000,-2px 2px 0 #000,2px 2px 0 #000,'
    + '0 -2px 0 #000,0 2px 0 #000,-2px 0 0 #000,2px 0 0 #000,'
    + '0 0 6px #000,0 0 10px #000';

  const buildWith = (displaySrcs) => {
    const wrapper = document.createElement('div');
    // (dev0347) `grid-zoom-box` tags this montage as a zoom target so [ ] and
    // Ctrl+[ ] scale it like a direct image (transform-origin centers the crop).
    wrapper.className = 'grid-zoom-box';
    if (displaySrcs.length >= 2) {
      wrapper.style.cssText = 'position:absolute;inset:0;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;pointer-events:none;z-index:1;background:#000;gap:1px;transform-origin:center center;';
    } else {
      wrapper.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:1;background:#000;transform-origin:center center;';
    }
    displaySrcs.slice(0, 4).forEach(src => {
      const img = document.createElement('img');
      img.src = src;
      img.style.cssText = 'width:100%;height:100%;object-fit:cover;';
      img.onerror = () => { img.style.display = 'none'; };
      wrapper.appendChild(img);
    });
    cell.appendChild(wrapper);
    _gridApplyZoomToCell(cell);   // (dev0347) apply saved zoom (montage builds async)
    if (firstLine) {
      const lbl = document.createElement('div');
      // (dev0846) Named so the fold can leave it behind — see _f16Freeze. Its
      // colour is a fresh random hue per cell (above), and a big block of one
      // saturated colour is exactly what turns into a wash when a folding
      // triangle skews it. Purple was the hue that got noticed.
      lbl.className = 'grid-ftext-label';
      lbl.style.cssText = 'position:absolute;top:10%;left:5%;right:5%;'
        + 'color:' + overlayColor + ';font-size:15px;font-weight:900;'
        + 'text-align:center;pointer-events:none;z-index:2;'
        + 'text-shadow:' + TEXT_SHADOW + ';'
        + '-webkit-text-stroke:0.5px #000;'
        + 'overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;'
        + '-webkit-box-orient:vertical;line-height:1.15;'
        + 'letter-spacing:0.2px;';
      lbl.textContent = firstLine;
      cell.appendChild(lbl);
    }
  };

  if (srcs.length === 0) {
    buildWith([]);
  } else if (srcs.length >= 4) {
    buildWith(srcs);
  } else {
    let best = { src: srcs[0], mpix: 0 };
    let pending = srcs.length;
    srcs.forEach(src => {
      const tmp = new Image();
      tmp.onload = () => {
        const mp = tmp.naturalWidth * tmp.naturalHeight;
        if (mp > best.mpix) { best.src = src; best.mpix = mp; }
        if (--pending === 0) buildWith([best.src]);
      };
      tmp.onerror = () => { if (--pending === 0) buildWith([best.src]); };
      tmp.src = src;
    });
  }
  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// (dev0710) CLEAN CHROME — the `l` key (cLean). Hides everything the app draws
// ON TOP of the pictures that is about the app rather than the content: the
// per-cell labels (1a, 1b …), the top-left info line, and the floating back
// arrow. The pictures themselves and every key still work — this is purely
// what is painted over them, so it is a display toggle, not a mode.
// Persisted, because a viewer who wants the grid bare wants it bare next time
// too. Re-applied after every render (labels are rebuilt each time).
// ─────────────────────────────────────────────────────────────────────────────
var _gridCleanChrome = (function () {
  try { return localStorage.getItem('slam-grid-clean') === '1'; } catch (_) { return false; }
})();

// (dev0761) The text painted in a cell's top-left label. Users see the bare cell
// designation ("1a", "3c", "2P"); the developer also gets the occupying row's
// UID and its orientation letter (L/P/S/X from the Mode column), space-separated
// in the same font — enough to tie a cell on screen back to a row in T without
// opening anything. An empty cell, or a row with no Mode set, just drops the
// missing part rather than showing a placeholder.
// (dev1312) The cell label with its UID number twice the size (24px) of the
// cell name (1a) and mode, which stay 12px. Same words as _gridCellLabelText.
function _gridFillCellLabel(lbl, cellStr, row) {
  const txt = _gridCellLabelText(cellStr, row);
  const uid = (row && row.UID != null) ? String(row.UID) : '';
  const parts = txt.split(' ');
  if (!uid || parts[1] !== uid) { lbl.textContent = txt; return; }
  lbl.textContent = '';
  lbl.appendChild(document.createTextNode(parts[0] + ' '));
  const u = document.createElement('span');
  u.style.fontSize = '24px';
  u.style.verticalAlign = 'middle';
  u.textContent = uid;
  lbl.appendChild(u);
  if (parts.length > 2) lbl.appendChild(document.createTextNode(' ' + parts.slice(2).join(' ')));
}

function _gridCellLabelText(cellStr, row) {
  const userHere = (typeof _isUserMode === 'function') ? _isUserMode() : false;
  if (userHere || !row) return cellStr;
  // (dev1312) UIDs on G only on this PC (8080), never on slam.com.
  if (typeof _salIsLocalHost === 'function' && !_salIsLocalHost()) return cellStr;
  const uid = (row.UID == null || row.UID === '') ? '' : String(row.UID);
  const md  = (typeof rowMode === 'function') ? rowMode(row) : '';
  return [cellStr, uid, md].filter(Boolean).join(' ');
}

// ── (dev0967) "+" ANNOTATIONS ───────────────────────────────────────────────
// A c.json collection whose Label column holds a bare "+" is an ANNOTATED one.
// (dev1050) A bare "1" means the same — _salLabelCaptions.
// Every DIRECT-PLAY cell in it — a still, or a video FILE, never a YouTube /
// Vimeo / IG embed, which owns the bottom of its own frame — carries that row's
// ftext along the bottom: in the grid cell, in the full-screen cell, and in the
// slideshow (where a video slide IS the full-screen cell, so those two share one
// call site).
//
// ftext rather than the `comment` column because ftext is HTML — it is the field
// that can be FORMATTED, and renderFtext already knows how to render it.
//
// Sized PROPORTIONATELY to the box it sits in: a fraction of cell height on the
// grid, of window height full-screen, then shrunk further if the writing is long.
// Shrink to fit, never grow to fill (the dev0843 rule the card backs follow), so
// one wordy caption in a 3x3 doesn't set the type size for the eight terse ones
// beside it.
//
// Deliberately NOT hidden by L (cLean view): L strips the chrome the app paints
// OVER the pictures, and an annotation is the opposite of chrome — it is the
// thing an annotated collection exists for.
var _SAL_ANNOT_DIRECT_RE = /[.](jpe?g|png|gif|webp|bmp|tiff?|mp4|m4v|mov|webm|ogv|mkv)([?][^#]*)?$/i;
var _SAL_ANNOT_MIN_PX    = 8;

// (dev0971) Is a c.json collection showing at all, "+" or not? The lead
// directives below answer to this; the annotation answers to the "+" on top.
window._salInCollection = function () {
  try {
    if (typeof _gridSource === 'undefined' || _gridSource !== 'C') return false;
    return !!((typeof _gridActiveConfig !== 'undefined') ? _gridActiveConfig : null);
  } catch (_) { return false; }
};

// The gate: are we showing a c.json collection marked "+"? Reads the column in
// either case — c.json ships `Label`, and a hand-typed `label` should not be a
// silent no-op.
//
// (dev0979) A grid loaded from T captions too, as if it were marked "+". Only
// while G is up: _gridSource stays 'T' after the grid closes, and V forced open
// from T bails on its own (_vpForcedGridFromT). Lead directives still don't
// apply to a T grid — they ask _salInCollection, not this.
window._salAnnotOn = function () {
  try {
    if (typeof _gridSource !== 'undefined' && _gridSource === 'T') {
      var g = document.getElementById('gridOverlay');
      return !!(g && g.style.display === 'flex');
    }
    if (!window._salInCollection()) return false;
    return window._salLabelCaptions(_gridActiveConfig);
  } catch (_) { return false; }
};

// (dev1050) Does this c.json row's Label ask for captions? "1" (easier to type)
// or the original "+". core.js _mlGridUids asks the same question in its own
// words, since it loads before this file — keep the two in step.
window._salLabelCaptions = function (cfg) {
  if (!cfg) return false;
  var lab = (cfg.Label != null && String(cfg.Label).trim() !== '') ? cfg.Label : cfg.label;
  lab = String(lab == null ? '' : lab).trim();
  return lab === '1' || lab === '+';
};

// ── (dev0971) ftext LEAD DIRECTIVES ─────────────────────────────────────────
// The first words of a collection row's ftext can steer the row instead of
// being read. Whitespace-separated, either order, before any real text:
//
//   a number   8   .2   1.5   a picture: seconds on screen in the slideshow
//                                        (0 = hold until the viewer moves on)
//                             a video FILE: playback rate — .2 = 1/5 speed,
//                                        8 = 8x — clamped to V's 1/16x..16x
//   /lj   /rj                 caption left / right justified (default centre)
//
// e.g. <p>8 /lj Susie Surfperch kibitzes:</p>. They are cut out of every
// caption, so they never show on a cell, in V or in Vss — which is the price:
// an ftext can no longer OPEN with a bare number. "8x faster" still reads as
// text: a number must be followed by a space, a /lj or /rj, or the end of its
// line. (dev0972) A slash code needs nothing after it — "/ljFloyd, I love…"
// strips the /lj and keeps "Floyd".
// Timing applies in any c.json collection, "+" or not; a T grid ignores it.
// Xe shows the directives as typed, since that is where they are edited.
var _SAL_LEAD_TOKEN_RE = /^\s*((?:\d+(?:\.\d*)?|\.\d+)(?=\s|\/[lr]j|$)|\/[lr]j)/i;
var _SAL_LEAD_HEAD_RE  = /^(?:\s|&nbsp;|<[^>]*>)+/i;
var _salLeadCache = new Map();

// The first non-blank text node of `node`, depth-first. null = a picture, a
// video, a rule or a table comes before any words, so there is no lead;
// undefined = nothing in this subtree either way.
function _salFirstTextNode(node) {
  for (var c = node.firstChild; c; c = c.nextSibling) {
    if (c.nodeType === 3) {
      if (c.nodeValue.replace(/\s/g, '')) return c;
      continue;
    }
    if (c.nodeType !== 1) continue;
    if (/^(img|video|iframe|audio|svg|canvas|hr|table|script|style)$/i.test(c.nodeName)) return null;
    var r = _salFirstTextNode(c);
    if (r !== undefined) return r;
  }
  return undefined;
}

// { num: Number|null, align: ''|'left'|'right', html: ftext minus the directives }
// Cached by ftext string: the slideshow asks on every wheel notch, the grid on
// every cell. The cheap head test keeps ordinary ftext off the DOM path entirely.
window._salFtextLead = function (ftext) {
  var src = String(ftext == null ? '' : ftext);
  var hit = _salLeadCache.get(src);
  if (hit) return hit;
  var out = { num: null, align: '', html: src };
  if (_SAL_LEAD_TOKEN_RE.test(src.replace(_SAL_LEAD_HEAD_RE, ' '))) {
    var tpl = document.createElement('template');
    tpl.innerHTML = src;
    var root = tpl.content;
    for (var guard = 0; guard < 6; guard++) {
      var tn = _salFirstTextNode(root);
      if (!tn) break;
      var t = tn.nodeValue, m, took = false;
      while ((m = _SAL_LEAD_TOKEN_RE.exec(t))) {
        var tok = m[1].toLowerCase();
        if (tok.charAt(0) === '/') {
          if (out.align) break;                  // a second /lj is text
          out.align = (tok === '/lj') ? 'left' : 'right';
        } else {
          if (out.num !== null) break;           // "8 3 fish" keeps the 3
          out.num = parseFloat(tok);
        }
        t = t.slice(m[0].length);
        took = true;
      }
      if (!took) break;
      t = t.replace(/^\s+/, '');
      if (t) { tn.nodeValue = t; break; }
      // Nothing but directives in this node: drop it, and any <p>/<h3> it
      // leaves with no words and no media, so no blank line is left behind.
      var p = tn.parentNode;
      tn.remove();
      while (p && p !== root && p.nodeType === 1
             && !p.textContent.replace(/\s/g, '')
             && !p.querySelector('img,video,iframe,audio,svg,canvas,hr,table')) {
        var up = p.parentNode;
        p.remove();
        p = up;
      }
    }
    out.html = tpl.innerHTML;
  }
  if (_salLeadCache.size > 500) _salLeadCache.clear();
  _salLeadCache.set(src, out);
  return out;
};

// The row's lead number, or null. Collections only.
window._salRowLeadNum = function (row) {
  if (!row || !row.ftext || !window._salInCollection()) return null;
  var n = window._salFtextLead(row.ftext).num;
  return (n !== null && isFinite(n) && n >= 0) ? n : null;
};

// Playback rate for a video FILE row, or null for "leave it at 1x". Files only:
// YouTube / Vimeo / the embeds either can't take a rate or can't take this range.
// (dev1050) A c.json "UID/sN" speed for this placement outranks the ftext lead.
window._salRowRate = function (row) {
  if (!row) return null;
  var n = null;
  if (window._salInCollection()) {
    var sp = _gridCellSpeed[_gridCellKey(row)];
    if (sp > 0) n = sp;
  }
  if (n === null) n = window._salRowLeadNum(row);
  if (n === null || n <= 0) return null;
  var link = String(row.link || '');
  var isFile = row._directVideoFile
    || (window.isDirectVideoLink ? window.isDirectVideoLink(link)
                                 : /\.(mp4|m4v|mov|webm|ogv|mkv)([?#]|$)/i.test(link));
  if (!isFile) return null;
  return Math.max(0.0625, Math.min(16, n));
};

// The row's annotation HTML, or '' when this row doesn't get one. Empty for an
// embed (no direct file extension), for a row with no ftext, and for the two
// kinds of ftext that are a PAYLOAD rather than prose: a quiz/card JSON blob,
// and a picture montage (an ftext whose point is its <img>s — that already has
// its own cell renderer, _buildFtextImgCell).
window._salAnnotHtml = function (row) {
  var parts = _salAnnotParts(row);
  return parts ? parts.html : '';
};

// The row's caption, or null when it gets none: { html, wins }. `html` is the
// whole caption with any //N// markers cut out. `wins` is null for an untimed
// caption (shown the whole time), else the timed windows, see _salCapWindows.
function _salAnnotParts(row) {
  if (!row || !window._salAnnotOn()) return null;
  var ft = String(row.ftext == null ? '' : row.ftext).trim();
  if (!ft) return null;
  var link = String(row.link == null ? '' : row.link);
  if (!link || !_SAL_ANNOT_DIRECT_RE.test(link)) return null;
  if (ft.charAt(0) === '[' || ft.charAt(0) === '{') return null;
  if (/<img[ >]/i.test(ft)) return null;
  // (dev0971) Lead directives never show. An ftext that was ONLY directives
  // ("8") captions nothing.
  ft = window._salFtextLead(ft).html;
  // (dev1218) Nor do overlay lines, "(2842 1d 32.5-36.6 muted)": they are
  // orders to the viewer (the "s" SHOW section, salOvMount), not words.
  if (typeof window._salOvStrip === 'function') ft = window._salOvStrip(ft);
  // (dev1277) Nor do credit lines: the viewer shows those itself (salCreditMount).
  if (typeof window._salCreditStrip === 'function') ft = window._salCreditStrip(ft);
  // (dev1307) Nor the opening popup and the end choices (salVcMount).
  if (typeof window._salVcStrip === 'function') ft = window._salVcStrip(ft);
  var wins = _salCapWindows(ft);
  if (wins && !wins.length) return null;             // markers, but nothing between them
  var bare = ft.replace(_SAL_CAP_MARK_RE, '');
  if (!bare.replace(/<[^>]*>/g, '').replace(/&nbsp;|\s/gi, '')) return null;
  var render = function (h) { return (typeof renderFtext === 'function') ? renderFtext(h) : h; };
  if (wins) wins.forEach(function (w) { w.html = render(w.html); });
  return { html: render(bare), wins: wins };
}

// ── (dev1054) CAPTION WINDOWS ───────────────────────────────────────────────
// //N// markers in a caption's ftext time it against its video or picture. N is
// a percentage of the length: //25// = a quarter of the way through. Markers
// pair up in order: the first STARTS a caption, the next ENDS it, the third
// starts another, and so on. The words between a start and its end are what
// shows in that window. A start with no end runs to the finish:
//
//   <p>//10//Molly climbs a cliff//45//</p><p>//55//"I sense bivalves!"</p>
//      → "Molly climbs a cliff" from 10% to 45%, the quote from 55% to the end
//
// Words outside every window (before the first start, or between an end and
// the next start) never show. No markers at all = the whole caption for the
// whole time, as before.
//
// The length is the video FILE's duration (not the VidRange clip). For a picture
// it is its seconds on screen: the ftext's lead number, else the slideshow's
// dwell, else _SAL_CAP_PICTURE_SEC. In the slideshow the clock stops while the
// show is paused and starts again from zero on resume, the way the slide's
// own dwell does. In G and V a picture's windows loop.
//
// Markers can sit anywhere in the HTML, including across paragraphs. Each
// window is cut out as a DOM Range, so its <p>/<b> wrappers come with it.
var _SAL_CAP_MARK_RE     = /\/\/\s*(\d+(?:\.\d+)?)\s*\/\//g;
var _SAL_CAP_VIDEO_RE    = /[.](mp4|m4v|mov|webm|ogv|mkv)([?][^#]*)?$/i;
var _SAL_CAP_PICTURE_SEC = 8;

// [{ a, b, html }] with a/b as 0..1, or null when the ftext has no markers.
function _salCapWindows(ft) {
  if (ft.search(_SAL_CAP_MARK_RE) < 0) return null;
  var tpl = document.createElement('template');
  tpl.innerHTML = ft;
  var root = tpl.content, doc = root.ownerDocument || document;
  var marks = [], tn;
  var walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while ((tn = walker.nextNode())) {
    var re = new RegExp(_SAL_CAP_MARK_RE.source, 'g'), m;
    while ((m = re.exec(tn.nodeValue))) {
      marks.push({ node: tn, s: m.index, e: m.index + m[0].length, n: parseFloat(m[1]) });
    }
  }
  // A marker split by a tag (/<b>/10//</b>) never matched above; then there is
  // nothing to time by and the caption is shown whole.
  if (!marks.length) return null;
  var out = [];
  for (var i = 0; i < marks.length; i += 2) {
    var st = marks[i], en = marks[i + 1] || null;
    var r = doc.createRange();
    r.setStart(st.node, st.e);
    if (en) r.setEnd(en.node, en.s); else r.setEnd(root, root.childNodes.length);
    var div = doc.createElement('div');
    // cloneContents keeps the wrappers of the nodes the range only PARTLY
    // covers, but not of the one node holding it all. A window inside one
    // <h4> would come out bare text, a different size from a window that
    // crosses into the next paragraph. So re-wrap it in its own ancestors.
    var piece = r.cloneContents();
    var anc = r.commonAncestorContainer;
    if (anc.nodeType === 3) anc = anc.parentNode;
    for (var p = anc; p && p !== root; p = p.parentNode) {
      var shell = p.cloneNode(false);
      shell.appendChild(piece);
      piece = shell;
    }
    div.appendChild(piece);
    // A cut at a paragraph edge leaves the far paragraph behind as an empty
    // <p></p>, which would paint as a blank line under the caption.
    // Innermost first (reversed document order), so no element is visited
    // after a wrapper around it has already been removed.
    Array.prototype.slice.call(div.querySelectorAll('*')).reverse().forEach(function (e) {
      if (!e.textContent.replace(/[\s ]/g, '')
          && !e.querySelector('img,video,iframe,svg,canvas,hr,table')
          && !/^(img|video|iframe|svg|canvas|hr|table|br)$/i.test(e.nodeName)) e.remove();
    });
    var h = div.innerHTML;
    if (!h.replace(/<[^>]*>/g, '').replace(/&nbsp;|\s/gi, '')) continue;
    out.push({ a: Math.min(1, st.n / 100), b: en ? Math.min(1, en.n / 100) : 1, html: h });
  }
  return out;
}

// A picture's length in ms, for its caption windows.
function _salCapPictureMs(row, periodMs) {
  if (periodMs > 0) return periodMs;
  var n = window._salRowLeadNum ? window._salRowLeadNum(row) : null;
  if (n > 0) return n * 1000;
  try {
    var s = JSON.parse(localStorage.getItem('sal-slideshow-settings') || '{}');
    if (s && Number(s.slideSec) > 0) return Number(s.slideSec) * 1000;
  } catch (_) {}
  return _SAL_CAP_PICTURE_SEC * 1000;
}

// Show whichever window(s) the clock is in, and nothing between them. Polled,
// because the <video> under the box is not there yet when this runs (grid cells
// mount it after, V a frame later) and can be swapped mid-life (remount, buffer
// swap). The poll ends when the caption leaves the DOM. It gives up after 10s
// if the caption never arrives. It uses visibility, not display, so Ctrl+C's
// display:none still wins.
function _salAnnotTime(el, row, box, wins, fit, opts) {
  var isVid = !!row._directVideoFile || _SAL_CAP_VIDEO_RE.test(String(row.link || ''));
  var picMs = isVid ? 0 : _salCapPictureMs(row, opts && opts.periodMs);
  var isPaused = (opts && opts.paused) || function () { return false; };
  var shown = null, last = Date.now(), elapsed = 0, wasPaused = false;
  var frac = function () {
    if (isVid) {
      var v = box.querySelector('video');
      var d = v ? v.duration : 0;
      return (d > 0 && isFinite(d)) ? v.currentTime / d : null;
    }
    var now = Date.now(), p = !!isPaused();
    if (!p) elapsed = wasPaused ? 0 : elapsed + (now - last);
    wasPaused = p; last = now;
    return (elapsed % picMs) / picMs;
  };
  var paint = function () {
    var f = frac(), on = [];
    if (f !== null) {
      for (var i = 0; i < wins.length; i++) {
        if (f >= wins[i].a && (f < wins[i].b || wins[i].b >= 1)) on.push(i);
      }
    }
    var key = on.join(',');
    if (key === shown) return;
    shown = key;
    if (!on.length) { el.style.visibility = 'hidden'; return; }
    el.innerHTML = on.map(function (i) { return wins[i].html; }).join('');
    el.style.visibility = '';
    fit();
  };
  el.style.visibility = 'hidden';
  var seen = false, born = Date.now();
  var tick = setInterval(function () {
    if (!el.isConnected) {
      if (seen || Date.now() - born > 10000) clearInterval(tick);
      return;
    }
    seen = true;
    paint();
  }, 100);
}

function _salAnnotCss() {
  if (document.getElementById('sal-annot-css')) return;
  var st = document.createElement('style');
  st.id = 'sal-annot-css';
  st.textContent = [
    '.sal-annot{position:absolute;left:0;right:0;bottom:0;z-index:120;pointer-events:none;',
    '  box-sizing:border-box;overflow:hidden;text-align:center;color:#fff;',
    '  padding:0.75em 1em calc(0.75em + env(safe-area-inset-bottom,0px));',
    '  font-family:system-ui,-apple-system,"Segoe UI",sans-serif;line-height:1.35;',
    '  text-shadow:0 1px 3px #000,0 0 8px rgba(0,0,0,0.85);',
    '  background:linear-gradient(to top,rgba(0,0,0,0.72),rgba(0,0,0,0.4) 60%,rgba(0,0,0,0));}',
    '.sal-annot p{margin:0 0 0.35em;}',
    '.sal-annot p:last-child{margin-bottom:0;}',
    '.sal-annot h1,.sal-annot h2,.sal-annot h3,.sal-annot h4{font-size:1.2em;margin:0 0 0.3em;}',
    '.sal-annot ul,.sal-annot ol{margin:0 0 0.35em;padding-left:1.4em;text-align:left;}',
    '.sal-annot a{color:#9cf;}',
    // A caption is TEXT. Anything else the ftext carries would fight the picture
    // it is captioning for the same pixels, so it does not come along.
    '.sal-annot img,.sal-annot video,.sal-annot iframe,.sal-annot table{display:none;}',
    // (dev0978) Ctrl+C / "Toggle ctext" hides every caption at once — G, Vss and
    // the V a video slide opens — without unmounting them.
    'html.sal-ctext-off .sal-annot{display:none!important;}'
  ].join('');
  document.head.appendChild(st);
}

// Proportional base size + shrink-to-fit, measured with clientHeight /
// scrollHeight (never a bounding rect: on the grid this runs on cells that can
// be mid-transform, and a rect taken then is foreshortened to nothing).
function _salAnnotFit(el, box) {
  var bh = (box && (box.clientHeight || box.offsetHeight)) || 0;
  if (!bh) return;                       // not laid out yet — the RO calls us back
  var base = Math.max(9, Math.min(34, Math.round(bh * 0.052)));
  el.style.fontSize  = base + 'px';
  el.style.maxHeight = Math.max(24, Math.round(bh * 0.42)) + 'px';
  var size = base;
  for (var i = 0; i < 6 && size > _SAL_ANNOT_MIN_PX; i++) {
    if (!el.clientHeight || el.scrollHeight - el.clientHeight <= 1) break;
    var ratio = Math.sqrt(el.clientHeight / el.scrollHeight);
    size = Math.max(_SAL_ANNOT_MIN_PX, size * (ratio < 0.97 ? ratio : 0.93));
    el.style.fontSize = size.toFixed(2) + 'px';
  }
}

// Paint the row's annotation into `parent`, sized against `measureEl` (defaults
// to the parent). Returns the element, or null when this row gets no annotation.
// A ResizeObserver on the measured box re-fits on every window resize, fold and
// layout change — and does the FIRST fit too, since a grid cell has no size
// until it is in the DOM, which is after this is called.
// (dev1054) `opts` (the slideshow passes it): { paused: fn, periodMs } — the
// show's pause state and the slide's dwell, for a picture's caption windows.
window._salAnnotMount = function (parent, row, measureEl, opts) {
  if (!parent) return null;
  var parts = _salAnnotParts(row);
  if (!parts) return null;
  _salAnnotCss();
  var box = measureEl || parent;
  var el  = document.createElement('div');
  el.className = 'sal-annot';
  el.innerHTML = parts.wins ? '' : parts.html;
  // (dev0971) /lj or /rj at the head of the ftext; centred otherwise.
  var align = window._salFtextLead(row.ftext).align;
  if (align) el.style.textAlign = align;
  parent.appendChild(el);
  var fit = function () { _salAnnotFit(el, box); };
  fit();
  if (typeof ResizeObserver !== 'undefined') {
    // Observing the BOX and writing only to `el` (absolutely positioned, so it
    // changes nothing about the box) — no feedback loop.
    try { el._salRO = new ResizeObserver(fit); el._salRO.observe(box); } catch (_) {}
  }
  if (parts.wins) _salAnnotTime(el, row, box, parts.wins, fit, opts);
  return el;
};

// (dev0978) ctext = these "+" collection captions. Ctrl+C in G or Vss, or
// "Toggle ctext" on the G right-click menu, hides / shows them all. A class on
// <html> rather than a remount, so it is instant and the hidden captions keep
// their fitted size.
// (dev1050) NOT remembered any more: every collection opens with its captions
// on (_gridApplyConfigZoom clears the class). The old per-browser key is
// dropped so it can't linger.
window._salCtextHidden = function () {
  return document.documentElement.classList.contains('sal-ctext-off');
};
try { localStorage.removeItem('slam-ctext-off'); } catch (_) {}
window._salToggleCtext = function () {
  _salAnnotCss();
  document.documentElement.classList.toggle('sal-ctext-off', !window._salCtextHidden());
};

function _gridApplyClean() {
  const on = _gridCleanChrome;
  document.querySelectorAll('#gridOverlay .grid-cell-label')
    .forEach(el => { el.style.display = on ? 'none' : ''; });
  const info = document.getElementById('gridInfo');
  if (info) info.style.display = on ? 'none' : '';
  // (dev0721) The rest of the painted-on chrome — the bottom-right button strip
  // (grid name / T / C / TM), the UID badge and the version badge — is hidden by
  // one class on <html> rather than by inline writes, because those three are
  // shown and hidden by other code (setLastUID, locked-mode CSS) that would
  // fight an inline display we set here.
  _gridSyncCleanClass();
  // (dev0711) The back arrow is backarrow.js's now, shared with every other
  // screen — it reads _gridCleanOn on its own poll rather than being poked here.
  if (typeof window._salBackArrowSync === 'function') window._salBackArrowSync();
}

// (dev0721) The class must come off when the grid is left, and the grid is
// closed by direct style writes in eight places (hotkeys.js, xe.js, …), so —
// same reasoning as backarrow.js's poll — a slow tick is the honest way to
// track it rather than hunting every exit.
function _gridSyncCleanClass() {
  const g  = document.getElementById('gridOverlay');
  const up = !!(g && g.style.display === 'flex');
  document.documentElement.classList.toggle('grid-clean', _gridCleanChrome && up);
}
setInterval(_gridSyncCleanClass, 300);
window._gridApplyClean = _gridApplyClean;
window._gridCleanOn = function () { return !!_gridCleanChrome; };

window._gridToggleClean = function () {
  _gridCleanChrome = !_gridCleanChrome;
  try { localStorage.setItem('slam-grid-clean', _gridCleanChrome ? '1' : '0'); } catch (_) {}
  _gridApplyClean();
  if (typeof toast === 'function')
    toast(_gridCleanChrome ? 'Clean view ON — press L to bring the labels back' : 'Clean view off', 1800);
};

function gridShow() {
  gridCleanupPlayers();
  gridClearCut();
  const overlay = document.getElementById('gridOverlay');
  const container = document.getElementById('gridContainer');
  container.innerHTML = '';
  // (zip0153) Apply current grid template before laying out cells.
  // _gridGsize is set on load (from _salMeta._salGsize), on number-key
  // press in G, or by C-config activation (size derived from cfg.cells).
  _gridApplyContainerCSS();
  
  // (dev0370) Build from the active layout's cell list. Square layouts give the
  // gsize×gsize block (auto-flowed); 17/19 give the 16-cell ring + merged center.
  // (dev0844) RENDER layout, so fold mode lays a plain 4x4/5x5 out as the fold.
  const _layout = _gridRenderLayout();
  for (const _spec of _gridCellList(_gridGsize, _layout)) {
      const cellStr = _spec.cs;
      // (dev0844) `src` = fetch the media from a DIFFERENT cell than the one this
      // slot is called. Only fold mode sets it, for the three back faces it takes
      // from the borrowed grid's spare cells (1c / 1d / 2d) — see fold16.js.
      const row = getRowByCellForGrid(_spec.src || cellStr);
      
      const cell = document.createElement('div');
      cell.className = 'grid-cell';
      cell.dataset.cell = cellStr;
      cell.style.cssText = 'position:relative;background:#000;overflow:hidden;';
      // (dev0370) Special layouts place every cell explicitly so the spanning
      // center lines up with the ring; square layouts keep auto-flow (unchanged).
      if (_layout !== 'square') {
        cell.style.gridRow    = _spec.r + ' / span ' + _spec.rs;
        cell.style.gridColumn = _spec.c + ' / span ' + _spec.cls;
      }
      // (dev0820) 16F back faces are built like any other cell — same media, same
      // gestures — but sit hidden on top of their landing square until the block
      // folds. _fold16Render (below) takes over their visibility from here.
      if (_spec.foldBack) {
        cell.dataset.fold16Back = _spec.foldBack;
        cell.style.display = 'none';
      }
      
      // (dev0860) This row's flash-card sections, or null if it is not one. Read
      // out HERE rather than inside the branch chain below, because the F badge
      // goes on the interactor, which is built outside it.
      const cardParts = row ? _gridCardParts(row) : null;
      if (row) {
        const isVid = isVideoRow(row);
        // (dev1061) a short web-link quote reads as text too — see _salLinkTextRow
        const isLinkText = window._salLinkTextRow(row, _GRID_LINK_TEXT_MAX);
        const isText = row.VidRange === 'text' || (row.ftext && !row.link) || isLinkText;
        const isQuiz = !!(row.qfile || String(row.ltype || '').trim().toLowerCase() === 'q');   // (dev1462) a question row; the old JSON quiz text is no longer read
        const isImgLink = /\.(jpe?g|png|gif|webp|svg|bmp|tiff?)(\?.*)?$/i.test(row.link || '');
        const hasFtextImgs = !!(row.ftext && row.ftext.includes('<img'));
        const isIG = !!(row.link && window.isInstagramLink && window.isInstagramLink(row.link));

        if (isIG) {
          // Live IG embed clipped to fit. Iframe is rendered at its natural
          // 326×620 size, scaled to cell width, and offset upward by the
          // header height — overflow:hidden on the wrap drops the footer.
          // The center play caret IG paints on reel posters can't be hidden
          // (cross-origin). Clicks route through the cell interactor as usual;
          // (dev0604) a plain mouse click ARMS the embed so a second click can
          // reach that caret — see _gridEmbedArm. Swipe right still opens V.
          const igWrap = document.createElement('div');
          igWrap.className = 'grid-embed-wrap';
          igWrap.style.cssText = 'position:absolute;inset:0;overflow:hidden;background:#000;pointer-events:none;z-index:1;';
          const igFrame = document.createElement('iframe');
          igFrame.src = window.instagramEmbedUrl(row.link);
          igFrame.setAttribute('frameborder', '0');
          igFrame.setAttribute('scrolling', 'no');
          igFrame.setAttribute('allowtransparency', 'true');
          igFrame.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; web-share');
          igFrame.style.cssText = 'position:absolute;left:0;top:0;width:326px;height:620px;'
            + 'border:0;background:#000;pointer-events:none;transform-origin:top left;';
          igWrap.appendChild(igFrame);
          cell.appendChild(igWrap);
          fitGridIgFrame(cell, igFrame);
        } else if (cardParts) {
          // (dev0860) FLASH CARD FRONT — the picture on its own. See the FLASH
          // CARDS IN G note. Without this branch a card falls to isText and
          // renders as a thumbnail of the whole slide, answer included.
          const cimg = document.createElement('img');
          cimg.className = 'grid-zoom-img';   // (dev0346) wheel-zoom target
          cimg.src = cardParts.imgUrl;
          const _cardFit = _gridPortraitDims(_layout) ? 'cover' : 'contain';
          cimg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:' + _cardFit + ';pointer-events:none;z-index:1;transform-origin:center center;';
          cell.appendChild(cimg);
          // (dev0841) Promote the cell NOW, not on the first tap: a cell whose
          // very first 3D transform is the one being animated rasterises its
          // layer mid-turn and drops the opening frames. Fun mode does this for
          // every cell when it starts; a card has no mode to do it.
          cell.style.willChange = 'transform';
        } else if (isQuiz) {
          // Quiz/HTML cell — show a styled badge
          cell.style.background = '#0a1a0a';
          const badge = document.createElement('div');
          badge.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none;z-index:1;';
          badge.innerHTML = '<div style="font-size:28px;margin-bottom:4px;">📋</div>'
            + '<div style="font-size:10px;color:#8f8;font-family:monospace;text-align:center;padding:0 6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:90%;">'
            + escH(row.qfile || row.n1 || 'Quiz') + '</div>';
          cell.appendChild(badge);
        } else if (isText && row.ftext) {
          // (zip0144) HTML/text preview — render the FULL ftext inside
          // a fixed virtual canvas (600px wide), then scale to fit the
          // cell with JS after layout. Previously used a fixed
          // transform:scale(0.7) that just showed the top-left corner
          // at 70%, which clipped most rich-text slides. The new
          // approach shows the entire slide as a true thumbnail.
          const wrap = document.createElement('div');
          wrap.style.cssText = 'position:absolute;inset:0;overflow:hidden;background:#fff;pointer-events:none;z-index:1;';
          const inner = document.createElement('div');
          inner.className = 'grid-html-thumb';
          inner.style.cssText = 'position:absolute;top:0;left:0;width:600px;'
            + 'transform-origin:top left;font-family:Arial,sans-serif;'
            + 'color:#222;padding:16px;box-sizing:border-box;';
          // (dev0588) Cell 1a renders SECTIONED (split at <hr>, details
          // collapsed, arrow/tap nav); every other cell keeps the full thumb.
          // (dev1061) …and a web-link quote pages by section in ANY cell.
          if (cellStr === '1a' || isLinkText) _gridSectionSetup(cell, wrap, inner, row);
          else inner.innerHTML = (typeof renderFtext === "function" ? renderFtext(_rowFtext(row)) : _rowFtext(row));
          _ensureGridThumbTableCss();
          _gridThumbApplySlideColors(wrap, inner);
          wrap.appendChild(inner);
          cell.appendChild(wrap);
          cell.style.background = '#fff';
          // Scale after the cell has its real dimensions. rAF gives the
          // grid one paint to compute its 5×5 layout; without it the
          // cell measures 0×0 and the scale comes out to NaN.
          fitGridHtmlThumb(cell, wrap, inner, isLinkText ? { fill: true } : null);
        } else if (isVid && row.link) {
          const vidHost = document.createElement('div');
          vidHost.id = 'grid-vid-' + cellStr;
          vidHost.style.cssText = 'position:absolute;inset:0;background:#000;pointer-events:none;z-index:1;';
          cell.appendChild(vidHost);
          _gridPlayers[vidHost.id] = true;
          setTimeout(() => {
            // Default to playing from start if no VidRange defined
            // (YT mount caps 99999 to real duration on ready; Vimeo 'ended' loops back)
            const segs = window.parseVideoAsset(row.VidRange) || [{ start: 0, dur: 99999 }];
            // (zip0152) G/Gu policy: video is ALWAYS muted on the grid,
            // regardless of the row's Mute column value. The Mute column
            // still controls V-screen behavior (0 = audio plays, 1 = silent),
            // and is preserved here untouched. Future audio-only cells
            // (mp3/wav rows) should NOT be routed through this branch and
            // will play normally — this mute applies to video only.
            const muted = true;
            _gridMountVideo(vidHost, row, segs, muted);
          }, 100);
        } else if (row.link && !isImgLink && hasFtextImgs) {
          _buildFtextImgCell(cell, row);
        } else if (row.link) {
          // (dev0465) Direct image. Extensionless links (e.g. phpBB
          // download/file.php?id=) have no .jpg/.png suffix but are still
          // images — try loading as an <img>, and only fall back to the
          // ftext/label montage cell if it genuinely fails to load.
          const img = document.createElement('img');
          img.className = 'grid-zoom-img';   // (dev0346) wheel-zoom target
          img.src = row.link;
          // (dev0502) Portrait grids cover-fit (fill the cell height, crop the
          // ~5% side overshoot) so a 9:16 short fills its near-9:16 cell with no
          // pillarbars; square/landscape grids keep contain so nothing is cut.
          const _imgFit = _gridPortraitDims(_layout) ? 'cover' : 'contain';
          img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:' + _imgFit + ';pointer-events:none;z-index:1;transform-origin:center center;';
          img.onerror = () => { img.remove(); if (!isImgLink) _buildFtextImgCell(cell, row); };
          cell.appendChild(img);
        }
        cell._rowData = row;
        _gridApplyZoomToCell(cell);   // (dev0346) apply any saved global/per-cell zoom
      } else {
        cell.style.background = '#0a0a1a';
      }
      
      // Transparent interactor overlay
      const interactor = document.createElement('div');
      interactor.className = 'grid-interactor';
      // (zip0143) `touch-action: none` is critical — without it, mobile
      // browsers (especially Brave and Opera Mini) intercept horizontal
      // swipes for their own back/forward navigation BEFORE pointermove
      // or pointerup fire on the page, so our gesture detection never
      // sees the gesture. This single property makes left/right swipes
      // work consistently across Firefox / Brave / Opera / Edge / Safari.
      interactor.style.cssText = 'position:absolute;inset:0;z-index:100;background:rgba(0,0,0,0.01);cursor:pointer;touch-action:none;-webkit-touch-callout:none;-webkit-user-select:none;user-select:none;';
      
      // Cell label
      // (zip0144) Tighter, double-stack text-shadow so the label
      // remains readable on the new white-background HTML thumbnails.
      // The previous single 1px/1px/2px shadow vanished against light
      // page backgrounds.
      const lbl = document.createElement('div');
      lbl.className = 'grid-cell-label';
      lbl.style.cssText = 'position:absolute;top:4px;left:6px;font-size:12px;color:rgba(120,180,255,0.95);font-weight:bold;pointer-events:none;text-shadow:0 0 4px #000,0 0 4px #000,1px 1px 2px #000;';
      _gridFillCellLabel(lbl, cellStr, row);   // (dev1312)
      interactor.appendChild(lbl);
      
      // Info overlay
      if (row && (row.n1 || row.t1)) {
        const info = document.createElement('div');
        // (dev0860) The info line runs the full width of the cell; on a card it
        // stops short of the F badge rather than sliding under it.
        info.style.cssText = 'position:absolute;bottom:4px;left:6px;right:' + (cardParts ? 22 : 6) + 'px;font-size:10px;color:#fff;pointer-events:none;text-shadow:0 0 4px #000,0 0 4px #000,1px 1px 2px #000;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
        info.textContent = [row.t1, row.n1].filter(Boolean).join(' · ');
        interactor.appendChild(info);
      }

      // (dev0967) A "+" collection annotates its direct-play cells with the row's
      // ftext along the bottom. Inside the interactor so it rides above the media;
      // pointer-events:none so it can never eat a gesture.
      if (row) window._salAnnotMount(interactor, row, cell);

      // (dev0860) The F badge — a flash card, in both modes.
      if (cardParts) interactor.appendChild(_gridCardBadge());
      // (dev1485) …and the "another view" chip, on a card that keeps other pictures.
      const _altChip = cardParts ? _gridCardAltChip(row) : null;
      if (_altChip) interactor.appendChild(_altChip);
      // (dev1487) …and whose picture it is, a small line along the bottom.
      const _credit = cardParts ? _gridCardCreditEl(row) : _gridPicCreditEl(row, interactor);   // (dev1510) pictures too
      if (_credit) interactor.appendChild(_credit);
      
      gridWireInteractor(interactor, cell, cellStr);
      cell.appendChild(interactor);
      container.appendChild(cell);
  }
  
  // (dev1189) Slide grid: the slide pane covers everything but 1a.
  if (_gridSlideDims(_layout)) _gridSlideBuild(container);
  // (dev1206) A config whose 1a holds a show script opens the show over the grid.
  if (typeof window._salShowGridHook === 'function') window._salShowGridHook();

  // (dev0820) The fold grid: snap every cell to the current fold state. Any OTHER
  // layout flattens that state first, so a fold can never carry over into the next
  // grid — and (dev0938) drops the ⏱ speed pill with it, which lives on the
  // OVERLAY rather than the container and so survives the innerHTML wipe above.
  if (_layout === '16F') {
    if (typeof _fold16Render === 'function') _fold16Render(container);
  } else {
    if (typeof _fold16Reset === 'function') _fold16Reset();
    if (typeof _fold16SpeedPillClear === 'function') _fold16SpeedPillClear();
  }

  // Update info bar
  const srcLabel = _gridSource === 'C' ? 'C:'+(_gridActiveConfig?.gname||'?') : 'T';
  const occupied = (() => {
    let n = 0;
    for (const _s of _gridCellList(_gridGsize, _layout))
      if (getRowByCellForGrid(_s.src || _s.cs)) n++;   // (dev0844) fold mode's borrowed backs
    return n;
  })();
  // (zip0141) Tailor the help hint string by mode. Dev shows the full
  // edit/save shortcut list; user (Gu) just sees the viewing actions.
  const userModeHere = (typeof _isUserMode === 'function') ? _isUserMode() : false;
  let hint = userModeHere
    ? 'Tap=play · Swipe→=full screen · 2-5=size'
    : 'HOLD=cut · Swipe→=view · ^L=edit · ^!G=save · 2-5=size · ^B=clean · b=buffer panel · []=zoom · ^[]=cell · ⇧drag=zoom/pan · Alt-clk=centre here';
  // (dev0669) Only advertise the embed reset on grids that actually have one.
  if (container.querySelector('.grid-embed-wrap')) hint += ' · q=new embed (⇧Q=all)';
  // (dev0860) …and the flash cards only on a grid that is holding some. Both
  // modes: a viewer meeting an F badge for the first time needs this most.
  if (container.querySelector('.grid-card-badge')) hint += ' · F=card: tap turns it, swipe→ = picture full screen, swipe↑ = its text';
  // (dev1485) …and the other pictures only when a card on this grid keeps some.
  if (container.querySelector('.grid-card-alt')) hint += ' · green chip = another view (also in the cell menu)';
  // (dev0671) One batched duration lookup for every IG cell on the grid, so the
  // auto-prime timer knows how long each clip runs. Fire-and-forget: the answer
  // only has to be in the cache before a cell's play ENDS, and nothing here
  // waits on it (proxy down → the default dwell).
  if (typeof window.igMetaFetch === 'function') {
    const _igLinks = [];
    container.querySelectorAll('.grid-cell').forEach(c => {
      const l = c._rowData && c._rowData.link;
      if (l && window.isInstagramLink && window.isInstagramLink(l)) _igLinks.push(l);
    });
    // (dev0699) …except the FIT now waits on it too: the answer carries each
    // post's true W×H, which is what decides how far the picture reaches down
    // the cell. Re-fit when it lands (cached after the first grid, so this is a
    // no-op resolve from then on).
    if (_igLinks.length) {
      const _r = window.igMetaFetch(_igLinks);
      if (_r && _r.then) _r.then(() => window._gridRefitIgCells && window._gridRefitIgCells());
    }
  }
  // (dev0336) Live buffer-mode badge — shows the current clean-playback mode
  // when on. (dev0673) A trailing ~ means adaptive per-segment pre-roll, and a
  // fallback now names the SCOPE that excluded this grid ("wide:off") instead of
  // the old fixed "(≤4×4)" — the scope is what `b` cycles.
  const _bufMode = _gridBufferMode();
  const _bufTag = _bufMode === 'off' ? ''
    : ' · ⟳' + _bufMode + ' ' + _gridBufferPreroll().toFixed(1) + 's'
      + (_gridBufferAdaptOn() ? '~' : '')
      + (_gridBufferEligible() ? '' : '(' + _gridBufferScope() + ':off)');
  // (dev0346) Show the whole-grid zoom whenever it's not 1× (zoomed in OR out).
  const _zoom = _gridFillZoom();
  const _zoomTag = Math.abs(_zoom - 1) > 1e-9 ? ' · ⤢' + _zoom.toFixed(1) + '×' : '';
  // (zip0153) Total cells = _gridGsize²; (dev0370/0502) special + portrait layouts
  // report their own fixed count + label via the shared helpers.
  const _total = _gridLayoutCount(_layout, _gridGsize);
  const _sizeLabel = _gridLayoutLabel(_layout, _gridGsize);
  // (dev0974) No hotkey crib along the top any more — at 11px it was illegible
  // on a desktop and noise on a phone. A viewer gets no line at all; the
  // developer keeps the status part (source, size, cells, buffer, zoom). The
  // `hint` built above is left in place, unused, as the one list of what the
  // keys are.
  document.getElementById('gridInfo').textContent = userModeHere ? ''
    : '['+srcLabel+'] ' + _sizeLabel + ' · ' + occupied + '/' + _total + _bufTag + _zoomTag;
  
  gridUpdateSourceBtns();
  overlay.style.display = 'flex';
  // (dev0823) NOW the container has a size. Everything above ran while the overlay
  // was still display:none, so a 16F measured its square footprint and its circle
  // positions off a zero-sized box and got neither. Re-render here, once there is
  // something real to measure.
  if (_layout === '16F' && typeof _fold16Render === 'function') _fold16Render(container);
  // (dev1189) Same reason: the slide text can only be fitted once it has a size.
  if (_gridSlideDims(_layout)) requestAnimationFrame(_gridSlideFit);
  // (dev0347) Track the cell under the mouse so Ctrl+[ / Ctrl+] can zoom it.
  // Bound once — the overlay element persists across re-renders (gridShow only
  // rebuilds the container's children), so a guard flag avoids duplicate binds.
  if (!overlay._hoverWired) {
    overlay._hoverWired = true;
    overlay.addEventListener('mousemove', e => {
      _gridHoverCell = (e.target && e.target.closest) ? e.target.closest('.grid-cell') : null;
      _gridMouseXY = { x: e.clientX, y: e.clientY };   // (dev1073) for _gridRowUnderMouse
    }, true);
    overlay.addEventListener('mouseleave', () => { _gridHoverCell = null; _gridMouseXY = null; }, true);
    // (dev0888) WHEEL UP = the ↑ key: expand the cell under the pointer to the
    // whole window. On a wall of flash cards the pointer is already on the card
    // you mean, so a wheel is a shorter gesture than moving focus and pressing
    // a key. Wheel DOWN is ↓, which is inert in G by design (it closes the
    // reader instead — see vpKeyHandler), so nothing is bound for it here.
    //
    // Requires a HOVERED text/card cell rather than borrowing _gridSectionKey's
    // "else 1a, else the first text cell" fallback: a stray wheel must not
    // expand a cell the pointer was nowhere near. Modified wheels are left
    // alone — Ctrl+wheel is the per-cell zoom.
    // (dev0984) Now CTRL+wheel up, not a bare wheel — a bare wheel was too easy
    // to fire by accident. preventDefault also stops the browser's page zoom.
    overlay.addEventListener('wheel', e => {
      if (!e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return;
      if (e.deltaY >= 0) return;                         // down: nothing in G
      const fsEl = document.getElementById('gridFullscreen');
      if (fsEl && fsEl.style.display === 'flex') return; // the reader is up
      const c = _gridHoverCell;
      if (!c || !c._rowData || !_gridIsTextRow(c._rowData)) return;
      e.preventDefault();
      if (typeof window._gridSectionKey === 'function') window._gridSectionKey('ArrowUp');
    }, { passive: false });
  }
  // (dev0721) The "N need source" backlog pill is GONE from the grid — a
  // table-wide TODO count is not about the pictures in front of you, so it was
  // just one more thing painted over them. It lives in T's Housekeeping menu now.
  // (dev0369) Grid-level "swipe back to the Main Page" gesture. (dev0644) Was
  // extended to BOTH modes; (dev0699) USER MODE ONLY again. In Gu the gesture
  // earns its place — the hamburger/Configs chrome is gone, so this and Esc are
  // the only ways back to the choice menu. In Gd the chrome is all still there,
  // and the same drag is how a developer pauses a cell: a swipe that drifted a
  // few px past the cell edge threw away the whole grid and landed on the
  // shareable menu. Dev keeps Esc; the gesture falls through to per-cell pause.
  // A right-to-left swipe that CROSSES A CELL BOUNDARY — begins in one grid cell
  // and ends in a different cell (or off the grid) — returns to the shareable
  // menu's Main Page. A left-swipe that STAYS inside a single cell keeps its
  // existing per-cell behaviour (pause that cell). Wired in CAPTURE on the overlay
  // (the common ancestor of every cell) so it sees the whole gesture no matter
  // which cell the pointer is released over, and can stopPropagation the per-cell
  // pause when it acts. Pointer-based → fires for mouse AND modern touch; the rare
  // no-pointer-events touch path is covered by the per-cell fallback in
  // _dispatchGesture(). Direction uses wrap-local coords (rotateXY) so it matches
  // the user's view in CSS-rotated portrait; cell hit-testing uses raw viewport
  // coords (elementFromPoint). Modifier-held gestures (Shift/Ctrl zoom+pan, Alt
  // COI) are excluded.
  if (!overlay._swipeWired) {
    overlay._swipeWired = true;
    const _cellAt = (x, y) => {
      const el = document.elementFromPoint(x, y);
      return (el && el.closest) ? el.closest('.grid-cell') : null;
    };
    let _swX = null, _swY = null, _swMod = false, _swCell = null;
    overlay.addEventListener('pointerdown', e => {
      _swX = e.clientX; _swY = e.clientY;
      _swMod = e.shiftKey || e.ctrlKey || e.altKey || e.metaKey;
      _swCell = _cellAt(e.clientX, e.clientY);
    }, true);
    overlay.addEventListener('pointerup', e => {
      const x0 = _swX, y0 = _swY, mod = _swMod, startCell = _swCell;
      _swX = _swY = null; _swMod = false; _swCell = null;
      if (x0 == null || mod || !startCell) return;
      // (dev0699) Dev mode never exits the grid on a swipe — checked HERE, at
      // gesture time, not at wire time: the overlay is wired once and survives
      // a mode flip (the dev/user toggle badge) that this handler would
      // otherwise outlive.
      if (!(typeof _isUserMode === 'function' ? _isUserMode() : false)) return;
      // Direction in the user's visual frame (handles rotated portrait).
      const a = window.rotateXY ? window.rotateXY({ clientX: x0, clientY: y0 }) : { x: x0, y: y0 };
      const b = window.rotateXY ? window.rotateXY(e) : { x: e.clientX, y: e.clientY };
      const dx = b.x - a.x, dy = b.y - a.y;
      if (!(dx < -30 && Math.abs(dx) > Math.abs(dy))) return;   // must be a clear R→L swipe
      // Crossed a cell boundary? End point lands in a different cell (or off-grid).
      if (_cellAt(e.clientX, e.clientY) === startCell) return;  // stayed inside → let per-cell pause run
      e.preventDefault(); e.stopPropagation();
      // (dev0384) Route through the shared helper so it lands on the menu page
      // the grid was launched from (window._smReturnPage), same as Esc.
      if (typeof window._returnToMenuFromGrid === 'function') window._returnToMenuFromGrid();
      else {
        if (typeof gridCleanupPlayers === 'function') gridCleanupPlayers();
        overlay.style.display = 'none';
        if (typeof _showShareableMenu === 'function') _showShareableMenu();
      }
    }, true);
  }
  // (zip0141) Re-apply user-mode chrome AFTER the overlay flips visible —
  // gridUpdateSourceBtns may have re-set display/opacity on the dev
  // buttons. Idempotent and a no-op in dev mode.
  if (typeof _applyUserModeChromeOnGrid === 'function') _applyUserModeChromeOnGrid();
  // (dev0710) Labels are rebuilt by this render — re-apply the cLean toggle.
  _gridApplyClean();
}

function gridCut(cellStr) {
  gridClearCut();
  _gridCutCell = cellStr;
  const cellEl = document.querySelector(`.grid-cell[data-cell="${cellStr}"]`);
  if (cellEl) {
    cellEl.classList.add('cut');
    cellEl.style.outline = '3px solid #ff0';
    cellEl.style.outlineOffset = '-3px';
  }
  // Show cut info balloon
  const cutInfo = document.getElementById('gridCutInfo');
  if (cutInfo) {
    cutInfo.textContent = '✂ Cut: ' + cellStr + ' — click destination to swap';
    cutInfo.style.display = 'block';
  }
  toast('✂ Cut ' + cellStr + ' — click destination', 2000);
}

function gridPaste(targetCell) {
  if (!_gridCutCell) return;
  const srcCell = _gridCutCell;
  gridClearCut();

  if (srcCell === targetCell) return;

  // (dev0371) Resolve via getRowByCellForGrid so swaps work in BOTH sources and
  // for the special 1L/1P-3P cells. getRowByCell only knew row.cell, which the
  // special cells never carry — that's why their transfers silently failed.
  const rowA = getRowByCellForGrid(srcCell);
  const rowB = getRowByCellForGrid(targetCell);
  const now = isoNow();

  if (_gridSource === 'C' && _gridActiveConfig) {
    // In C mode the active config is the live store the grid renders from, so
    // swap the stored cell values (UID or "UID/zoom") there. Re-mirror row.cell
    // for any standard endpoint and clear it for a special one (no r.cell slot).
    const a = _gridActiveConfig[srcCell] || '';
    const b = _gridActiveConfig[targetCell] || '';
    _gridActiveConfig[srcCell]    = b;
    _gridActiveConfig[targetCell] = a;
    if (rowA) { rowA.cell = parseGridCell(targetCell) ? targetCell : ''; rowA.DateModified = now; }
    if (rowB) { rowB.cell = parseGridCell(srcCell)    ? srcCell    : ''; rowB.DateModified = now; }
  } else {
    // T mode: row.cell is the store.
    if (rowA) { rowA.cell = targetCell; rowA.DateModified = now; }
    if (rowB) { rowB.cell = srcCell;    rowB.DateModified = now; }
  }

  save();

  // Immediate visual update — swap the two cells in place (each slot keeps its
  // own size, so the big/portrait cell just shows the newly-assigned content).
  gridUpdateCell(srcCell, rowB);     // srcCell now shows rowB's content
  gridUpdateCell(targetCell, rowA);  // targetCell now shows rowA's content

  // (dev0373) Show the confirmation at the destination cell (where the mouse just
  // clicked) rather than screen-center, so it doesn't cover the grid middle.
  const _tgtEl = document.querySelector('.grid-cell[data-cell="' + targetCell + '"]');
  if (_tgtEl) {
    const r = _tgtEl.getBoundingClientRect();
    toast('↔ Swapped ' + srcCell + ' ↔ ' + targetCell, 1500, { atXY: { x: r.left + r.width / 2, y: r.top + r.height / 2 } });
  } else {
    toast('↔ Swapped ' + srcCell + ' ↔ ' + targetCell, 1500);
  }
}

// Update a single grid cell's visual content without rebuilding entire grid
function gridUpdateCell(cellStr, row) {
  const cellEl = document.querySelector(`.grid-cell[data-cell="${cellStr}"]`);
  if (!cellEl) return;
  
  // Stop any existing video in this cell
  const oldVidHost = cellEl.querySelector('[id^="grid-vid-"]');
  if (oldVidHost && window.stopCellVideoLoop) {
    window.stopCellVideoLoop(oldVidHost.id);
    delete _gridPlayers[oldVidHost.id];
  }
  
  // Remove old content (but keep interactor)
  const interactor = cellEl.querySelector('.grid-interactor');
  cellEl.innerHTML = '';
  cellEl._salSect = null;   // (dev0588) drop stale section state on content swap
  
  // (dev0860) See gridShow's matching block — a flash card renders as its
  // picture, and the badge below needs this outside the branch chain.
  const cardParts = row ? _gridCardParts(row) : null;
  if (row) {
    cellEl._rowData = row;
    cellEl.style.background = '#000';
    const isVid = isVideoRow(row);
    // (dev1061) a short web-link quote reads as text too — see _salLinkTextRow
    const isLinkText = window._salLinkTextRow(row, _GRID_LINK_TEXT_MAX);
    const isText = row.VidRange === 'text' || (row.ftext && !row.link) || isLinkText;
    const isQuiz = !!(row.qfile || String(row.ltype || '').trim().toLowerCase() === 'q');   // (dev1462) a question row; the old JSON quiz text is no longer read
    const isImgLink = /\.(jpe?g|png|gif|webp|svg|bmp|tiff?)(\?.*)?$/i.test(row.link || '');
    const hasFtextImgs = !!(row.ftext && row.ftext.includes('<img'));
    const isIG = !!(row.link && window.isInstagramLink && window.isInstagramLink(row.link));

    if (isIG) {
      // Live IG embed clipped to fit — see gridShow's matching block for the
      // rationale on scaling + header clip (and dev0604 click-arming).
      const igWrap = document.createElement('div');
      igWrap.className = 'grid-embed-wrap';
      igWrap.style.cssText = 'position:absolute;inset:0;overflow:hidden;background:#000;pointer-events:none;z-index:1;';
      const igFrame = document.createElement('iframe');
      igFrame.src = window.instagramEmbedUrl(row.link);
      igFrame.setAttribute('frameborder', '0');
      igFrame.setAttribute('scrolling', 'no');
      igFrame.setAttribute('allowtransparency', 'true');
      igFrame.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; web-share');
      igFrame.style.cssText = 'position:absolute;left:0;top:0;width:326px;height:620px;'
        + 'border:0;background:#000;pointer-events:none;transform-origin:top left;';
      igWrap.appendChild(igFrame);
      cellEl.appendChild(igWrap);
      fitGridIgFrame(cellEl, igFrame);
    } else if (cardParts) {
      // (dev0860) FLASH CARD FRONT — the picture alone. Mirror of gridShow's
      // branch; see the FLASH CARDS IN G note for why the whole slide must not
      // be thumbnailed here.
      const cimg = document.createElement('img');
      cimg.className = 'grid-zoom-img';
      cimg.src = cardParts.imgUrl;
      cimg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;z-index:1;transform-origin:center center;';
      cellEl.appendChild(cimg);
      cellEl.style.willChange = 'transform';   // (dev0841) layer up before the first turn
    } else if (isQuiz) {
      cellEl.style.background = '#0a1a0a';
      const badge = document.createElement('div');
      badge.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none;z-index:1;';
      badge.innerHTML = '<div style="font-size:28px;margin-bottom:4px;">📋</div>'
        + '<div style="font-size:10px;color:#8f8;font-family:monospace;text-align:center;padding:0 6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:90%;">'
        + escH(row.qfile || row.n1 || 'Quiz') + '</div>';
      cellEl.appendChild(badge);
    } else if (isText && row.ftext) {
      // (zip0144) See gridShow's matching block — same shrink-to-fit
      // thumbnail rendering for the HTML/text preview, used when an
      // individual cell is updated (e.g., after a paste or save).
      const wrap = document.createElement('div');
      wrap.style.cssText = 'position:absolute;inset:0;overflow:hidden;background:#fff;pointer-events:none;z-index:1;';
      const inner = document.createElement('div');
      inner.className = 'grid-html-thumb';
      inner.style.cssText = 'position:absolute;top:0;left:0;width:600px;'
        + 'transform-origin:top left;font-family:Arial,sans-serif;'
        + 'color:#222;padding:16px;box-sizing:border-box;';
      // (dev0588) Cell 1a renders SECTIONED — same as gridShow's branch.
      if (cellStr === '1a' || isLinkText) _gridSectionSetup(cellEl, wrap, inner, row);   // (dev1061)
      else inner.innerHTML = (typeof renderFtext === "function" ? renderFtext(_rowFtext(row)) : _rowFtext(row));
      _ensureGridThumbTableCss();
      _gridThumbApplySlideColors(wrap, inner);
      wrap.appendChild(inner);
      cellEl.appendChild(wrap);
      cellEl.style.background = '#fff';
      fitGridHtmlThumb(cellEl, wrap, inner, isLinkText ? { fill: true } : null);
    } else if (isVid && row.link) {
      // Video cell
      const vidHost = document.createElement('div');
      vidHost.id = 'grid-vid-' + cellStr;
      vidHost.style.cssText = 'position:absolute;inset:0;background:#000;pointer-events:none;z-index:1;';
      cellEl.appendChild(vidHost);
      _gridPlayers[vidHost.id] = true;
      
      setTimeout(() => {
        // Default to playing from start if no VidRange defined
        const segs = window.parseVideoAsset(row.VidRange) || [{ start: 0, dur: 99999 }];
        // (zip0152) G/Gu policy: video is ALWAYS muted on the grid. See
        // gridShow() for the full rationale. Single-cell update path
        // (e.g., after a paste or swap) must enforce the same rule.
        const muted = true;
        _gridMountVideo(vidHost, row, segs, muted);
      }, 50);
    } else if (row.link && !isImgLink && hasFtextImgs) {
      _buildFtextImgCell(cellEl, row);
    } else if (row.link) {
      // Image cell — (dev0465) also covers extensionless image links
      // (e.g. phpBB download/file.php?id=); fall back to the ftext/label
      // montage cell only if the image genuinely fails to load.
      const img = document.createElement('img');
      img.className = 'grid-zoom-img';   // (dev0346) wheel-zoom target
      img.src = row.link;
      img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;z-index:1;transform-origin:center center;';
      img.onerror = () => { img.remove(); if (!isImgLink) _buildFtextImgCell(cellEl, row); };
      cellEl.appendChild(img);
    }
  } else {
    // Empty cell
    cellEl._rowData = null;
    cellEl.style.background = '#0a0a1a';
  }
  _gridApplyZoomToCell(cellEl);   // (dev0346) apply saved global/per-cell zoom
  
  // Recreate interactor overlay
  const newInteractor = document.createElement('div');
  newInteractor.className = 'grid-interactor';
  // (zip0143) Same touch-action:none as initial creation — see comment
  // there. Required for Brave/Opera Mini swipe to register.
  newInteractor.style.cssText = 'position:absolute;inset:0;z-index:100;background:rgba(0,0,0,0.01);cursor:pointer;touch-action:none;-webkit-touch-callout:none;-webkit-user-select:none;user-select:none;';
  
  // Cell label
  // (zip0144) Match gridShow's label/info shadow strengthening so
  // re-rendered cells stay readable on white HTML thumbnails.
  const lbl = document.createElement('div');
  lbl.className = 'grid-cell-label';
  lbl.style.cssText = 'position:absolute;top:4px;left:6px;font-size:12px;color:rgba(120,180,255,0.95);font-weight:bold;pointer-events:none;text-shadow:0 0 4px #000,0 0 4px #000,1px 1px 2px #000;';
  _gridFillCellLabel(lbl, cellStr, row);   // (dev1312)
  newInteractor.appendChild(lbl);
  
  // Info overlay
  if (row && (row.n1 || row.t1)) {
    const info = document.createElement('div');
    info.style.cssText = 'position:absolute;bottom:4px;left:6px;right:' + (cardParts ? 22 : 6) + 'px;font-size:10px;color:#fff;pointer-events:none;text-shadow:0 0 4px #000,0 0 4px #000,1px 1px 2px #000;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    info.textContent = [row.t1, row.n1].filter(Boolean).join(' · ');
    newInteractor.appendChild(info);
  }

  // (dev0967) A "+" collection annotates its direct-play cells with the row's
  // ftext along the bottom. Inside the interactor so it rides above the media;
  // pointer-events:none so it can never eat a gesture.
  if (row) window._salAnnotMount(newInteractor, row, cellEl);

  // (dev0860) The F badge — a flash card, in both modes.
  if (cardParts) newInteractor.appendChild(_gridCardBadge());
  // (dev1485) …and the "another view" chip (mirror of gridShow).
  const _altChip = cardParts ? _gridCardAltChip(row) : null;
  if (_altChip) newInteractor.appendChild(_altChip);
  const _credit = cardParts ? _gridCardCreditEl(row) : _gridPicCreditEl(row, newInteractor);   // (dev1487, dev1510) mirror of gridShow
  if (_credit) newInteractor.appendChild(_credit);
  
  // Re-wire pointer interactions
  gridWireInteractor(newInteractor, cellEl, cellStr);
  cellEl.appendChild(newInteractor);
  // (dev0710) This cell's label is brand new — honour the cLean toggle.
  if (typeof _gridApplyClean === 'function') _gridApplyClean();
}

// Wire up pointer events on an interactor (extracted for reuse)
function gridWireInteractor(interactor, cell, cellStr) {
  let pStart = null;
  let holdTmr = null;
  let didHold = false;
  let wasCtrl = false;
  let wasLeftBtn = false;
  // (zip0142) Manual double-tap timestamp for this cell. Browsers
  // suppress dblclick when pointerdown.preventDefault() is called, so we
  // detect it ourselves from successive pointerups < 400ms apart. See the
  // matching block at the bottom of pointerup, and _runDoubleTapAction()
  // for the action body (extracted from the legacy dblclick listener).
  let _lastShortTapT = 0;
  // (zip0141) In user mode (Gu), no cell editing: skip hold-to-cut,
  // skip context-menu cut/paste, skip double-click into the text editor.
  // Cached once per call — _isUserMode() reads URL/hostname which don't
  // change mid-session.
  const userMode = (typeof _isUserMode === 'function') ? _isUserMode() : false;

  // ── (dev0364) Shift mouse-hold ZOOM + drag-PAN (desktop only) ──────────────
  // Mirrors the V-player's hold-zoom/drag-pan (vp.js wireMouseV), but Shift-gated:
  // plain-hold (=cut) and plain-drag (=swipe) are already taken on a grid cell, as
  // are Ctrl (Ctrl+click→Xe/E) and Alt (Alt-click→COI). Shift+hold-LMB ramps this
  // cell's per-cell zoom IN (accelerating), Shift+hold-RMB ramps OUT, and a
  // Shift+drag pans the zoomed content (transient _gridCellPan, >1.05× only).
  // Phones keep pinch; this never arms there. When active it short-circuits the
  // normal gesture path (pStart left null) in pointermove/up/cancel.
  let _szActive = false, _szDown = false, _szDragging = false;
  let _szStart = null, _szPanBase = null, _szBtn = 0;
  let _szDelay = null, _szTimer = null, _szStep = 0;
  let _szLastQuick = 0;   // (dev0671) timestamp of the last non-ramping Shift+click
  let _szDir = 1;         // (dev0759) +1 = zoom in, -1 = out; set at _szBegin
  let _szLastAt = 0;      // (dev0759) last moment a Shift gesture ran — see contextmenu
  // (dev0609) Zoom/pan store key — the row's UID, or its link for a link cell.
  const _szKey = () => _gridCellKey(cell._rowData);
  function _szStop() {
    if (_szDelay) { clearTimeout(_szDelay);  _szDelay = null; }
    if (_szTimer) { clearInterval(_szTimer); _szTimer = null; }
  }
  function _szCancel() {
    _szStop();
    _szActive = _szDown = _szDragging = false;
    _szStart = _szPanBase = null;
    interactor.style.cursor = '';
  }
  function _szBegin(e) {
    const ck = _szKey();
    if (!ck) return;
    _szActive = true; _szDown = true; _szDragging = false;
    _szLastAt = Date.now();                  // (dev0759) for the contextmenu window
    _szBtn = e.button;                       // 0=left → zoom in, 2=right → zoom out
    _szStart = { x: e.clientX, y: e.clientY };
    _szPanBase = null;
    try { interactor.setPointerCapture(e.pointerId); } catch (_) {}
    _gridZResetArmed = false;                // a zoom gesture breaks the Z double-reset chain
    // (dev0368) Direction: right button OR Ctrl+left → OUT, plain left → IN.
    // The Ctrl+Shift+left-hold alias is the Firefox-safe way to zoom out, since
    // Firefox force-shows its native menu on Shift+right-click (no page can block it).
    const dir = _szDir = (_szBtn === 2 || e.ctrlKey) ? -1 : 1;
    _szStep = 0.01;
    // 180ms settle so a quick Shift+click doesn't zoom.
    _szDelay = setTimeout(() => {
      _szDelay = null;
      _szTimer = setInterval(() => {
        // (dev0948) Ramp from the zoom the cell is AT — for a COI'd row that is
        // its COI zoom, which this used to ignore and restart from 1.
        const cur = _gridIndivZoomForCell(cell);
        let next = cur + dir * _szStep;
        // Floor the EFFECTIVE zoom (global × per-cell) at the grid minimum.
        const g = _gridFillZoom();
        if (g * next < _GRID_ZOOM_MIN) next = _GRID_ZOOM_MIN / g;
        _gridCellZoom[ck] = next;
        _szStep = Math.min(0.08, _szStep + 0.004);
        _gridApplyZoomToCell(cell);
      }, 50);
    }, 180);
  }
  function _szMove(e) {
    if (!_szDown) return;
    if (!_szDragging && Math.hypot(e.clientX - _szStart.x, e.clientY - _szStart.y) > 8) {
      _szDragging = true;
      _szStop();                             // a drag cancels the zoom ramp
      const ck = _szKey();
      const b = (_gridCellPan[ck] && typeof _gridCellPan[ck].x === 'number')
        ? _gridCellPan[ck] : { x: 0, y: 0 };
      _szPanBase = { x: b.x, y: b.y, px: e.clientX, py: e.clientY };
      interactor.style.cursor = 'grabbing';
    }
    // (dev0758) Pan when the transform has room (zoomed in) OR when the cell is
    // cover-cropping media it could reveal — the unzoomed portrait-in-landscape
    // case, which the old zoom-only gate silently refused.
    if (_szDragging && (_gridZoomForCell(cell) > 1.05 || _gridCellHasCoverRoom(cell))) {
      const ck = _szKey();
      _gridCellPan[ck] = {
        x: _szPanBase.x + (e.clientX - _szPanBase.px),
        y: _szPanBase.y + (e.clientY - _szPanBase.py)
      };
      _gridApplyZoomToCell(cell);
    }
  }
  function _szEnd(e) {
    // (dev0671) BACK TO 1:1. A Shift+click released before the 180ms ramp that
    // never dragged is not a zoom at all; two of them inside 400ms are the
    // double-click reset. Detected here rather than from a dblclick event for
    // two reasons: pointerdown preventDefaults, which kills the browser's
    // synthesized dblclick in many browsers (the zip0142 finding), and on an
    // embed cell the plain double-click is gone regardless — the first click
    // arms the frame and the second belongs to the provider's own caret.
    const quick = !_szTimer && !_szDragging;
    const dragged = _szDragging;   // (dev0758) a pan reports itself, not a zoom
    _szStop();
    const ck = _szKey();
    // (dev0759) ZOOM-OUT ALSO WORKS AS A CLICK. The hold-to-ramp above needs a
    // sustained button-down, and the user's always-on AutoHotkey (ALL 190.ahk)
    // makes RButton a prefix key: the physical press is swallowed and replayed
    // by `*RButton::Send {Blind}{RButton}` as an instantaneous down+up on
    // RELEASE, so the 180ms settle timer is cleared before it ever fires and no
    // amount of holding zooms out. A quick zoom-OUT click therefore steps by 0.1
    // instead of counting toward the dev0671 double-click reset — which stays on
    // the zoom-IN button, so plain Shift+double-click still resets to 1:1.
    let steppedOut = false;
    if (quick && _szDir === -1 && ck) {
      const g = _gridFillZoom();
      const cur = _gridIndivZoomForCell(cell);   // (dev0948) COI zoom counts as the base
      let next = cur - 0.1;
      if (g * next < _GRID_ZOOM_MIN) next = _GRID_ZOOM_MIN / g;
      _gridCellZoom[ck] = next;
      steppedOut = true;
    }
    // (dev0948) Snap, and drop the override only when it restates the default
    // (the row's COI zoom, else 1) — see _gridSetCellZoom.
    if (ck && _gridCellZoom[ck] > 0) _gridSetCellZoom(cell, ck, _gridCellZoom[ck]);
    let didReset = false;
    if (quick && !steppedOut && ck) {
      const nowQ = Date.now();
      if (nowQ - _szLastQuick < 400) {
        _szLastQuick = 0;
        delete _gridCellZoom[ck];
        delete _gridCellPan[ck];
        didReset = true;
      } else _szLastQuick = nowQ;
    }
    _gridApplyZoomToCell(cell);
    // (dev0948) The reset clears the cell's override, so a COI'd row lands back
    // on its own COI zoom rather than on 1 — say which it got.
    if (didReset) _gridToast((cell.dataset.cell || 'cell') + ' → ' + _gridIndivZoomForCell(cell).toFixed(1) + '× (cell zoom cleared)', 1100);
    // (dev0758) A drag is a framing change, so say so — and say how to keep it,
    // since the offset is transient until an Alt-click writes it to the COI.
    else if (dragged && ck && _gridCellPan[ck])
      _gridToast((cell.dataset.cell || 'cell') + ' panned (temporary) — Alt-click the subject to keep it', 1600);
    else if (!quick || steppedOut) _gridToast((cell.dataset.cell || 'cell') + ' zoom: ' + _gridZoomForCell(cell).toFixed(1) + '×', 1000);
    try { interactor.releasePointerCapture(e.pointerId); } catch (_) {}
    _szLastAt = Date.now();                  // (dev0759) for the contextmenu window
    _szActive = _szDown = _szDragging = false;
    _szStart = _szPanBase = null;
    interactor.style.cursor = '';
  }

  interactor.addEventListener('pointerdown', e => {
    e.preventDefault();
    // (dev0364) Shift + mouse → zoom (LMB in / RMB out) + drag-pan the zoomed cell.
    // Desktop only; only on a zoomable (image/video/montage) cell. Leaves pStart
    // null so the normal tap/hold/swipe path bails for the rest of this gesture.
    // (dev0946) …but NOT when Alt is also down. Framing a cell means holding
    // Shift (and Ctrl, for the Firefox-safe zoom-out) through the whole gesture,
    // so the Alt-click that commits it usually arrives with Shift still held —
    // and this branch used to swallow it, silently starting a zoom ramp instead
    // of saving the COI. No toast, no save, and the ramp quietly undid the zoom.
    if (e.shiftKey && !e.altKey && e.pointerType === 'mouse' &&
        !(typeof _isMobileDevice === 'function' && _isMobileDevice()) &&
        _gridCellZoomTarget(cell) && (e.button === 0 || e.button === 2)) {
      e.preventDefault(); e.stopPropagation();
      _szBegin(e);
      pStart = null;
      return;
    }
    // (dev0348) Alt+left-click sets this row's center-of-interest (COI) — the
    // anchor point zoom scales toward. Dev-only; intercepts before any
    // gesture/hold so it doesn't double as a tap. Uses raw client coords vs the
    // cell rect (rotation not handled — this is a desktop dev action).
    if (e.altKey && e.button === 0 && !userMode) {
      e.preventDefault(); e.stopPropagation();
      gridSetCOI(cell, cellStr, e);
      pStart = null;
      return;
    }
    // (zip0174) Translate physical screen coords to wrap-local coords so
    // swipe direction matches user perception in CSS-rotated portrait.
    // No-op when not rotated.
    const _p = window.rotateXY ? window.rotateXY(e) : { x: e.clientX, y: e.clientY };
    pStart = { x: _p.x, y: _p.y, t: Date.now() };
    didHold = false;
    wasCtrl = e.ctrlKey;
    wasLeftBtn = (e.button === 0); // 0=left, 2=right
    
    // (zip0141) Hold-to-cut is dev-only — disabled in user mode (Gu).
    // (dev0669) On an embed cell the hold runs to EMBED_CLICK_MS instead of
    // 500ms: the click that arms it is a deliberate, aimed one and often ran
    // long enough to be taken as a cut. Holding still cuts — it just takes the
    // same tripled beat the rest of the handshake now allows.
    if (!userMode && cell._rowData && !_gridCutCell && !e.ctrlKey) {
      holdTmr = setTimeout(() => {
        didHold = true;
        gridCut(cellStr);
        cell.style.transform = 'scale(0.95)';
        cell.style.opacity = '0.7';
      }, _gridIsEmbedCell(cell) ? EMBED_CLICK_MS : 500);
    }
  }, true);
  
  interactor.addEventListener('pointermove', e => {
    if (_szActive) { _szMove(e); return; }   // (dev0364) Shift zoom/pan gesture owns it
    if (!pStart) return;
    const _p = window.rotateXY ? window.rotateXY(e) : { x: e.clientX, y: e.clientY };
    const dx = Math.abs(_p.x - pStart.x);
    const dy = Math.abs(_p.y - pStart.y);
    if (dx > 10 || dy > 10) clearTimeout(holdTmr);
  }, true);
  
  interactor.addEventListener('pointerup', e => {
    if (_szActive) { _szEnd(e); return; }    // (dev0364) finish Shift zoom/pan gesture
    clearTimeout(holdTmr);
    cell.style.transform = '';
    cell.style.opacity = '';
    if (!pStart) return;
    
    const _p = window.rotateXY ? window.rotateXY(e) : { x: e.clientX, y: e.clientY };
    const dx = _p.x - pStart.x;
    const dy = _p.y - pStart.y;
    const ms = Date.now() - pStart.t;
    const ctrl = wasCtrl;
    const leftBtn = wasLeftBtn;
    pStart = null;
    wasCtrl = false;
    wasLeftBtn = false;
    
    if (didHold) { didHold = false; return; }
    
    // Swipe RIGHT → VP / fullscreen image. (dev0587) In dev mode a forward-swipe
    // on a text cell opens the Xe editor instead — same routing as double-click
    // (_runDoubleTapAction sends quiz→fullscreen, text→editor). Video/image/IG
    // rows are not text rows, so they still go fullscreen.
    if (dx > 40 && Math.abs(dy) < Math.abs(dx)) {
      if (cell._rowData) {
        _lastGridRow = cell._rowData;
        _gridCardFrontOthers(cell);        // (dev0888) one card face-up at a time
        // (dev0860) A FLASH CARD turns to its ORIGINAL text (section 3) on a
        // forward swipe — the tap already gives the display copy. Fullscreen is
        // not the useful thing to do with a card: the slide it would open is the
        // picture AND both texts, i.e. the answer.
        // (dev1487) That was so while the reader showed a card whole. It pages a
        // card now, face by face, and on a phone the faces are far easier to read
        // there. So a forward swipe OPENS THE CARD FULL SCREEN, on the face it is
        // showing (its picture, or the text it was turned to), in both modes: a
        // card never goes to the editor on a swipe. A swipe and a tap cannot be
        // taken for each other: a tap is under 15 px, a swipe over 40. Stepping
        // through the faces inside the cell (_gridCardSwipeFace) is on no gesture
        // any more.
        // (dev1488) ...and always on its PICTURE, full screen, showing the view
        // the cell is on (_vpCardView). The texts are the swipe up.
        if (_gridCardParts(cell._rowData)) {
          window._vpSectStart = 0;
          window._vpCardView = cell._salAltShown | 0;
          gridOpenFullscreen(cell._rowData);
          return;
        }
        if (!userMode && _gridIsTextRow(cell._rowData)) _runDoubleTapAction(cell, cellStr);
        else {
          // (dev0617) Sectioned 1a text cell → fullscreen viewer opens on the
          // SAME section the cell was showing (vp.js reads + clears the hint).
          window._vpSectStart = _gridCardSectionIdx(cell);
          gridOpenFullscreen(cell._rowData);
        }
      }
      return;
    }

    // (dev0895) Swipe UP → full window, the gesture twin of the ↑ hotkey.
    if (dy < -40 && Math.abs(dx) < Math.abs(dy)) {
      if (_gridExpandCell(cell)) return;
    }

    // Swipe LEFT → (dev0643) on the sectioned 1a text slide, advance to the
    // NEXT section (there is no video to pause on a text cell); swipe RIGHT
    // above still opens the fullscreen reader. Every other cell pauses/plays.
    if (dx < -40 && Math.abs(dy) < Math.abs(dx)) {
      if (cell._salSect) { if (window._gridSectionKey) window._gridSectionKey('ArrowRight', cell); return; }
      gridTogglePauseCell(cellStr);
      return;
    }

    // (dev0371) A cut is pending → any plain (non-Ctrl) press-release on a cell
    // completes the swap, even if it ran a little long or drifted slightly. The
    // old path only pasted inside the <500ms / <15px short-click gate below,
    // which dropped a chunk of deliberate destination clicks. Swipes are already
    // handled above; a real drag (>40px) still falls through to nothing.
    if (_gridCutCell && !ctrl && Math.abs(dx) < 40 && Math.abs(dy) < 40) {
      if (_gridCutCell === cellStr) { gridClearCut(); toast('Cut cancelled', 800); }
      else gridPaste(cellStr);
      return;
    }

    // Short click. (dev0669) Embed cells get the tripled budget — a press-release
    // that ran 600ms used to fall through this gate entirely and never arm.
    if (Math.abs(dx) < 15 && Math.abs(dy) < 15
        && ms < (_gridIsEmbedCell(cell) ? EMBED_CLICK_MS : 500)) {
      // (zip0142) Ctrl+left-click is dev-only — user mode (Gu) treats it
      // as an ordinary tap (sets last row, does not open the editor).
      if (ctrl && leftBtn && cell._rowData && !userMode) {
        _lastGridRow = cell._rowData;
        _cameFromGrid = true;
        gridCleanupPlayers();
        document.getElementById('gridOverlay').style.display = 'none';
        if (isVideoRow(cell._rowData)) {
          if (window.openVideoEditor) window.openVideoEditor(cell._rowData);
        } else if (_gridIsTextRow(cell._rowData) && typeof gridOpenTextEditor === 'function') {
          // (dev0350) X (html-teXt) cell → Xe editor, mirroring video → E.
          // _cameFromGrid (set above) makes Xe's Esc return here to G.
          gridOpenTextEditor(cell._rowData.cell || '', cell._rowData);
        } else {
          openBrowseForRow(cell._rowData);
        }
        return;
      }
      
      if (cell._rowData) _lastGridRow = cell._rowData;
      _gridCardFrontOthers(cell);          // (dev0888) one card face-up at a time

      // (dev0860) FLASH CARD: a plain tap turns it over to the display copy,
      // and the next one turns it back. The double-tap clock is reset so
      // tap-tap reads as turn-and-turn-back instead of opening Xe on the second
      // one; Ctrl+click is still the way into the editor.
      // (dev1485) Two things come first. The RIGHT button belongs to the menu
      // (the contextmenu listener below): it used to turn the card as well,
      // under the menu it was opening, which left "Another view" with no
      // picture to change. And a tap on the "another view" chip changes the
      // picture and does not turn the card.
      if (e.button === 2 && _gridCardParts(cell._rowData)) { _lastShortTapT = 0; return; }
      if (_gridCardAltHit(cell, e.clientX, e.clientY)) { _gridCardAltNext(cell); _lastShortTapT = 0; return; }
      if (_gridCardTurn(cell, 0)) { _lastShortTapT = 0; return; }

      // (dev0604 IG · dev0606 TikTok) Embed cell + plain left-click: arm it so
      // the NEXT click reaches the play caret (nothing else can start a
      // cross-origin embed). Returns before the double-tap check, which costs
      // these rows nothing — _runDoubleTapAction only acts on quiz/text rows.
      // Touch is excluded on purpose (see _gridEmbedArm). Ctrl+click returned
      // above; alt-click (COI) never gets here — pointerdown handles it and
      // clears pStart.
      if (e.pointerType === 'mouse' && leftBtn && _gridIsEmbedCell(cell)) {
        _gridEmbedArm(cell);
        return;
      }

      // (dev0588) Tap on a summary line of the sectioned 1a text slide toggles
      // that collapsible (both modes). Reset the double-tap clock so click-click
      // on a summary keeps toggling instead of ALSO opening the editor —
      // double-click on any non-summary part of the cell still edits.
      if (cell._salSect) {
        const _sum = _gridSectionSummaryAt(cell, e.clientX, e.clientY);
        if (_sum) { _gridSectionToggleSummary(cell, _sum); _lastShortTapT = 0; return; }
      }

      // (zip0142) Manual double-tap detection. Calling preventDefault on
      // pointerdown (above) suppresses the browser's synthesized dblclick
      // in many browsers — that's why the dblclick listener below stopped
      // firing for HTML cells in dev mode. We rebuild it here from
      // pointerup timestamps so it works on mouse, touch, and pen alike.
      // Threshold matches the standard 400ms double-click window.
      const nowT = Date.now();
      if (nowT - _lastShortTapT < 400 && !userMode) {
        _lastShortTapT = 0;
        _runDoubleTapAction(cell, cellStr);
        return;
      }
      _lastShortTapT = nowT;
      _gridClickPlayPause(cellStr);
    }
  }, true);

  interactor.addEventListener('pointercancel', () => {
    if (_szActive) { _szCancel(); return; }  // (dev0364) abort Shift zoom/pan gesture
    clearTimeout(holdTmr);
    pStart = null; didHold = false; wasCtrl = false; wasLeftBtn = false;
    cell.style.transform = '';
    cell.style.opacity = '';
  }, true);

  // (dev0364) Suppress the right-click menu during a Shift+RMB zoom-out (and any
  // time the gesture is mid-flight) so the ramp isn't interrupted by a context menu.
  // (dev0759) The AHK replay (see _szEnd) can deliver contextmenu AFTER pointerup
  // has already cleared _szActive, and the synthesized click does not reliably
  // carry the held Shift — so a short trailing window covers both. Firefox is
  // still beyond reach: it force-shows the native menu on Shift+right-click and
  // ignores preventDefault, which is why Ctrl+Shift+hold-LMB exists (dev0368).
  interactor.addEventListener('contextmenu', ev => {
    if (ev.shiftKey || _szActive || (Date.now() - _szLastAt) < 600) ev.preventDefault();
  }, true);
  
  // (zip0143) TOUCH FALLBACK for browsers that don't fire pointer events
  // reliably on touch (Opera Mini's compressed mode, some Brave shields
  // configs, older Android WebViews). Pointer events are tried first; if
  // pointerdown actually fires for this gesture, _ptrSawDown becomes
  // true and the touch handlers below bow out so we never double-handle.
  // Both code paths share gesture dispatch via _dispatchGesture().
  let _ptrSawDown = false;
  let _tStart = null;
  
  interactor.addEventListener('pointerdown', () => { _ptrSawDown = true; }, true);
  
  interactor.addEventListener('touchstart', e => {
    if (_ptrSawDown) return;            // pointer events are working — bow out
    if (!e.touches || !e.touches.length) return;
    const t = e.touches[0];
    // (zip0174) Translate physical screen coords to wrap-local coords.
    const _p = window.rotateXY ? window.rotateXY(t) : { x: t.clientX, y: t.clientY };
    _tStart = { x: _p.x, y: _p.y, t: Date.now() };
    e.preventDefault();
  }, { passive: false, capture: true });
  
  interactor.addEventListener('touchmove', e => {
    if (_ptrSawDown || !_tStart) return;
    // Just preventDefault to keep the browser from claiming the gesture
    // for a back-swipe. We don't actually track movement here — the
    // delta is computed at touchend.
    e.preventDefault();
  }, { passive: false, capture: true });
  
  interactor.addEventListener('touchend', e => {
    if (_ptrSawDown) { _ptrSawDown = false; return; }
    if (!_tStart) return;
    // changedTouches has the lifted finger; touches is empty by now.
    const t = (e.changedTouches && e.changedTouches[0]) || null;
    if (!t) { _tStart = null; return; }
    const _p = window.rotateXY ? window.rotateXY(t) : { x: t.clientX, y: t.clientY };
    const dx = _p.x - _tStart.x;
    const dy = _p.y - _tStart.y;
    const ms = Date.now() - _tStart.t;
    _tStart = null;
    e.preventDefault();
    _dispatchGesture(dx, dy, ms, t.clientX, t.clientY);
  }, { passive: false, capture: true });
  
  interactor.addEventListener('touchcancel', () => {
    _tStart = null;
    _ptrSawDown = false;
  }, true);
  
  // (zip0143) Single source of truth for what a touch/pointer gesture
  // does on a cell. Used by the pointer-event path AND the touch
  // fallback. Keeps swipe/tap/double-tap semantics consistent. NOTE:
  // this intentionally does NOT handle hold-to-cut or right-click —
  // those only apply on devices with proper pointer/contextmenu events.
  function _dispatchGesture(dx, dy, ms, endX, endY) {
    // Swipe RIGHT → fullscreen view. (dev0587) Dev-mode forward-swipe on a text
    // cell opens Xe (same as double-click), mirroring the pointer path above.
    if (dx > 40 && Math.abs(dy) < Math.abs(dx)) {
      if (cell._rowData) {
        _lastGridRow = cell._rowData;
        _gridCardFrontOthers(cell);        // (dev0888) one card face-up at a time
        // (dev1487) Card → full screen, on the face it shows. Touch mirror of the pointer path.
        if (_gridCardParts(cell._rowData)) {
          window._vpSectStart = 0;                       // (dev1488) the picture
          window._vpCardView = cell._salAltShown | 0;
          gridOpenFullscreen(cell._rowData);
          return;
        }
        if (!userMode && _gridIsTextRow(cell._rowData)) _runDoubleTapAction(cell, cellStr);
        else {
          // (dev0617) mirror of the pointer path — open on the cell's current section
          window._vpSectStart = _gridCardSectionIdx(cell);
          gridOpenFullscreen(cell._rowData);
        }
      }
      return;
    }
    // (dev0895) Swipe UP → full window (touch mirror of the pointer path).
    if (dy < -40 && Math.abs(dx) < Math.abs(dy)) {
      if (_gridExpandCell(cell)) return;
    }
    // Swipe LEFT → (dev0369; dev0699 USER MODE ONLY) a swipe that crosses into
    // another cell returns to the Main Page; one that stays inside the cell
    // pauses it. This is the touch-fallback mirror of the overlay-level
    // pointer handler in gridShow(), for browsers without pointer events —
    // including its dev-mode exclusion, or the two paths would disagree.
    if (dx < -40 && Math.abs(dy) < Math.abs(dx)) {
      if (endX != null && userMode) {
        const el = document.elementFromPoint(endX, endY);
        const endCell = (el && el.closest) ? el.closest('.grid-cell') : null;
        if (!endCell || (endCell.dataset && endCell.dataset.cell !== cellStr)) {
          // (dev0384) Same shared return-to-menu path as Esc / the pointer swipe.
          if (typeof window._returnToMenuFromGrid === 'function') window._returnToMenuFromGrid();
          else {
            if (typeof gridCleanupPlayers === 'function') gridCleanupPlayers();
            const ov = document.getElementById('gridOverlay');
            if (ov) ov.style.display = 'none';
            if (typeof _showShareableMenu === 'function') _showShareableMenu();
          }
          return;
        }
      }
      // (dev0643) Within-cell swipe left on the sectioned 1a text slide advances
      // a section (touch mirror of the pointer path above).
      if (cell._salSect) { if (window._gridSectionKey) window._gridSectionKey('ArrowRight', cell); return; }
      gridTogglePauseCell(cellStr);
      return;
    }
    // Short tap
    if (Math.abs(dx) < 15 && Math.abs(dy) < 15 && ms < 500) {
      if (_gridCutCell && !userMode) {
        if (_gridCutCell === cellStr) { gridClearCut(); toast('Cut cancelled', 800); }
        else                          { gridPaste(cellStr); }
        return;
      }
      if (cell._rowData) _lastGridRow = cell._rowData;
      _gridCardFrontOthers(cell);          // (dev0888) one card face-up at a time
      // (dev0860) Card → turn it over. Touch mirror of the pointer path.
      // (dev1485) …and of the chip: a tap on "another view" changes the picture.
      if (_gridCardAltHit(cell, endX, endY)) { _gridCardAltNext(cell); _lastShortTapT = 0; return; }
      if (_gridCardTurn(cell, 0)) { _lastShortTapT = 0; return; }
      // (dev0588) Summary tap on the sectioned 1a text slide — touch mirror of
      // the pointer path above.
      if (cell._salSect && endX != null) {
        const _sum = _gridSectionSummaryAt(cell, endX, endY);
        if (_sum) { _gridSectionToggleSummary(cell, _sum); _lastShortTapT = 0; return; }
      }
      // Manual double-tap detection (same threshold as pointer path)
      const nowT = Date.now();
      if (nowT - _lastShortTapT < 400 && !userMode) {
        _lastShortTapT = 0;
        _runDoubleTapAction(cell, cellStr);
        return;
      }
      _lastShortTapT = nowT;
      _gridClickPlayPause(cellStr);
    }
  }

  // Right-click → show context menu OR Ctrl+right-click → View mode
  interactor.addEventListener('contextmenu', e => {
    e.preventDefault();
    e.stopPropagation();

    // (dev0762) A Shift+right-click is the zoom-OUT gesture (dev0364), never a
    // menu request. The dev0364 suppressor above already killed the NATIVE menu,
    // but stopPropagation does not stop a second listener on the same element,
    // so this one still ran and popped SLAM's own cell menu — which is what a
    // Shift+right-click actually raised on Chromium. Same compound test as the
    // suppressor: the AHK-replayed click may land after pointerup has cleared
    // _szActive and may not carry the held Shift.
    if (e.shiftKey || _szActive || (Date.now() - _szLastAt) < 600) return;

    // (dev0355) Swallow the right-click that just navigated C→G (cMakeActive
    // mounts the grid synchronously inside that same contextmenu); without this
    // the menu would pop on the cell the cursor landed on. Guard is short-lived.
    if (window._cRclickNavGuard && (Date.now() - window._cRclickNavGuard) < 700) {
      window._cRclickNavGuard = 0;
      return;
    }

    // (dev0738) Both menus mount inside #rotateWrap now, so they position in the
    // wrap's frame — map the press point out of the physical frame to match, or
    // a portrait phone opens the menu nowhere near the finger.
    const _mp = window.rotateXY ? window.rotateXY(e) : { x: e.clientX, y: e.clientY };

    // (dev1485) Caps Lock ON + right-click on a card that keeps other pictures
    // = the next picture, no menu. Caps Lock is read as a state and not as a
    // held key: a browser is told whether it is on, which is all this needs,
    // and Shift, Ctrl and Alt + right-click each mean something here already.
    // False on a card that is turned over or has one picture, and then the
    // menu opens as before.
    if (e.getModifierState && e.getModifierState('CapsLock') && !e.ctrlKey && _gridCardAltNext(cell)) return;

    // (zip0141) In user mode (Gu): no cut/paste/edit menu. Ctrl+right-click
    // still opens View directly. (dev0419) Plain right-click / long-press pops a
    // lean viewer menu — see gridShowUserContextMenu for the item list.
    if (userMode) {
      if (e.ctrlKey && cell._rowData) {
        _lastGridRow = cell._rowData;
        gridOpenFullscreen(cell._rowData);
        return;
      }
      gridShowUserContextMenu(_mp.x, _mp.y, cellStr, cell._rowData);
      return;
    }

    // Ctrl+right-click = View mode (VP fullscreen)
    if (e.ctrlKey && cell._rowData) {
      _lastGridRow = cell._rowData;
      gridOpenFullscreen(cell._rowData);
      return;
    }

    // Plain right-click = context menu
    gridShowContextMenu(_mp.x, _mp.y, cellStr, cell._rowData);
  }, true);
  
  // Double-click on text slide → open large text editor
  // (zip0142) Shared body for the dblclick event listener AND the manual
  // double-tap detector in pointerup. Mirrors the original dblclick
  // semantics exactly:
  //   - quiz/JSON ftext rows  → fullscreen view
  //   - text/HTML ftext rows  → open the text editor
  //   - empty cell            → open the text editor with a fresh row
  function _runDoubleTapAction(cellEl, cellS) {
    // (dev0820 → dev0938) THE FOLD NO LONGER CLAIMS A DOUBLE-CLICK. Two routes
    // used to be tested here first: a double-tap near a fold CIRCLE
    // (_fold16ClaimDoubleTap — this path is the manual pointerup detector, which
    // never fires a dblclick event, so fold16's own listener could not see it),
    // and a double-click on a folded back face, which unfolded that block. The
    // fold runs its own cycle now (dev0937), so both are gone along with the
    // circles themselves, and a double-click on a folding grid means what it
    // means on any other grid.
    if (userMode) return; // dev-only path; user mode never edits from G
    const row = cellEl._rowData;
    if (row) {
      const isQuizRow = !!(row.qfile || String(row.ltype || '').trim().toLowerCase() === 'q');   // (dev1462) a question row
      if (isQuizRow) {
        _lastGridRow = row;
        gridOpenFullscreen(row);
      } else if (_gridIsTextRow(row)) {
        // (dev0581) Was `row.ftext || row.VidRange==='text'`, which missed a blank
        // Shift+T text row (empty ftext) — _gridIsTextRow now covers ltype='t' too.
        // (dev0587) Mark the return-to-grid flag so Xe's close path calls
        // gridShow() and the edited cell repaints. Without it, Xe closed and the
        // grid overlay (never hidden) just reappeared showing the STALE cell.
        _lastGridRow = row;
        _cameFromGrid = true;
        gridOpenTextEditor(cellS, row);
      }
    } else {
      // (dev0587) New text row from an empty cell — same fresh-grid return.
      _cameFromGrid = true;
      gridOpenTextEditor(cellS, null);
    }
  }
  
  // Legacy dblclick listener (kept as fallback for browsers that DO
  // dispatch dblclick despite pointerdown.preventDefault — desktop
  // Firefox and a few others). Manual detection in pointerup catches
  // everything else.
  interactor.addEventListener('dblclick', e => {
    e.preventDefault();
    e.stopPropagation();
    _runDoubleTapAction(cell, cellStr);
  }, true);
}

// ══════════════════════════════════════════════════════════════════════════════
// GRID CONTEXT MENU
// ══════════════════════════════════════════════════════════════════════════════
let _gridContextMenu = null;

// (dev0571) Keep the right-click menu fully ON-SCREEN. Right-clicking a
// bottom-row (or right-edge) cell used to push the menu partly past the viewport
// so its lowest item(s) were clipped — worst on the public Gu menu and on small
// phone screens (the user report). Call this AFTER the menu is in the DOM so its
// real size is measurable: cap its height (scroll if still taller than the
// screen), then flip it up/left off the cursor and clamp inside a small margin.
// Shared by BOTH the user (Gu) and dev (Gd) menus.
function _gridClampContextMenu(menu, x, y) {
  if (!menu) return;
  // (dev0738) Measure in the VISUAL frame. The menu now lives inside
  // #rotateWrap, so on a portrait phone the box it must stay inside is the
  // wrap's rotated box — window.innerWidth/innerHeight are the physical device
  // and had width and height the wrong way round there.
  const _vp = (typeof window.salViewport === 'function')
    ? window.salViewport() : { w: window.innerWidth, h: window.innerHeight };
  const m = 6, vw = _vp.w, vh = _vp.h;
  menu.style.maxHeight = (vh - 2 * m) + 'px';
  menu.style.overflowY = 'auto';
  const r = menu.getBoundingClientRect();
  let left = x, top = y;
  if (left + r.width  > vw - m) left = Math.max(m, x - r.width);        // flip left off cursor
  if (left + r.width  > vw - m) left = Math.max(m, vw - m - r.width);   // else clamp
  if (top  + r.height > vh - m) top  = Math.max(m, y - r.height);       // flip up off cursor
  if (top  + r.height > vh - m) top  = Math.max(m, vh - m - r.height);  // else clamp
  menu.style.left = left + 'px';
  menu.style.top  = top  + 'px';
}

// (dev0419) Lean user-mode (Gu) long-press / right-click menu: viewing actions
// only, no edit/cut/delete/write. Shares the dev menu's chrome + close/keyboard
// plumbing (gridHideContextMenu) but builds its own short item list.
//
// (dev0738) Items are now: View full window · Slideshow · Go author site ·
// Play steps. "Play steps All" is off the menu (the function survives for the
// dev paths that call it) — on a phone it acted on every mounted cell at once,
// which is not something you reach for from a single cell's press. "Go author
// site" is the same answer desktop `g` gives, now reachable by touch.
// "Play steps" routes by link type exactly like Gd (in cell for Vimeo/direct,
// in V for YouTube).
//
// x/y arrive in the VISUAL frame (the caller maps them through rotateXY), and
// the menu mounts inside #rotateWrap, so on a portrait phone it opens at the
// point of the hold and reads the same way round as the grid under it.
function gridShowUserContextMenu(x, y, cellStr, row) {
  gridHideContextMenu();

  // (dev0738) Touch needs a bigger target than a mouse. The rows were 13px text
  // in 8px padding — fine for a cursor, a poke for a fingertip, and with four
  // items the whole menu still has to fit a phone's short side.
  const touch = (typeof _isMobileDevice === 'function') ? _isMobileDevice() : false;
  const padCSS   = touch ? '13px 20px' : '8px 16px';
  const fsCSS    = touch ? '16px' : '13px';
  const minW     = touch ? 220 : 160;

  _gridContextMenu = document.createElement('div');
  _gridContextMenu.id = 'gridContextMenu';
  _gridContextMenu.style.cssText = `
    position:fixed; left:${x}px; top:${y}px; z-index:30000;
    background:#1a1a2e; border:1px solid #444; border-radius:6px;
    padding:4px 0; min-width:${minW}px; box-shadow:0 4px 12px rgba(0,0,0,0.5);
  `;

  const mkItem = (html, onclick) => {
    const b = document.createElement('div');
    b.innerHTML = html;
    b.style.cssText = 'padding:' + padCSS + '; color:#8ef; cursor:pointer;'
      + 'font-size:' + fsCSS + '; white-space:nowrap;';
    b.onmouseenter = () => b.style.background = '#2a2a4e';
    b.onmouseleave = () => b.style.background = '';
    b.onclick = onclick;
    return b;
  };

  const doView = () => { if (row) { _lastGridRow = row; gridOpenFullscreen(row); } gridHideContextMenu(); };
  const doSteps = () => { if (window._gridPlayStepsRoute) window._gridPlayStepsRoute(cellStr, row); gridHideContextMenu(); };
  // (dev0738) Same resolution desktop `g` does — recorded linkpage, else the
  // link when it is itself a page, else (dev1506) the page worked out from the
  // picture's address, else a reverse-image search. Takes the row
  // explicitly because there is no hovered cell behind a long-press.
  const doAuthor = () => {
    gridHideContextMenu();
    if (window._gridOpenRowSource) window._gridOpenRowSource(row);
  };
  // (dev0516) Slideshow — play the whole active grid as a full-window slideshow
  // (same as the bare-'s' hotkey from G / the hamburger Slideshow item).
  // (dev0968) ...starting on the cell this menu was opened on.
  const doSlideshow = () => { gridHideContextMenu(); if (window.slideshowOpenGrid) window.slideshowOpenGrid(cellStr); };

  // (dev0669) New embed — same view-only reload the dev menu offers, on the
  // rows that need it (one inline play per IG/TikTok embed).
  const isEmbedRow = !!(row && row.link
    && ((window.isInstagramLink && window.isInstagramLink(row.link))
     || (window.isTikTokLink && window.isTikTokLink(row.link))
     || (window.isPinterestLink && window.isPinterestLink(row.link))   // (dev0693)
     || (window.isTibLink && window.isTibLink(row.link))               // (dev1192)
     || (window.is3dLink && window.is3dLink(row.link))));              // (dev1504)
  const doNewEmbed = () => {
    gridHideContextMenu();
    const c = document.querySelector('#gridOverlay [data-cell="' + cellStr + '"]');
    if (c && _gridEmbedReload(c)) _gridToast('↻ new embed — click ▶ in the middle to play', 1800);
  };

  // (dev1485) Another view: the card's next picture. First in the list, and only
  // on a card that keeps other pictures and is showing its front.
  const _altCell = document.querySelector('#gridOverlay [data-cell="' + cellStr + '"]');
  const hasAlt = !!(row && _altCell && _gridCardViews(row).length > 1 && _gridCardFaceIdx(_altCell) < 0);
  const doAlt = () => { gridHideContextMenu(); _gridCardAltNext(_altCell); };
  if (hasAlt) _gridContextMenu.appendChild(mkItem('An<u>o</u>ther view', doAlt));
  if (row) _gridContextMenu.appendChild(mkItem('<u>V</u>iew full window', doView));
  _gridContextMenu.appendChild(mkItem('<u>S</u>lideshow', doSlideshow));
  if (row) _gridContextMenu.appendChild(mkItem('<u>G</u>o author site', doAuthor));
  _gridContextMenu.appendChild(mkItem('<u>P</u>lay steps', doSteps));
  if (isEmbedRow) _gridContextMenu.appendChild(mkItem('↻ <u>N</u>ew embed', doNewEmbed));
  // (dev0978) Only on a grid that has captions to hide.
  const hasCtext = !!(window._salAnnotOn && window._salAnnotOn());
  const doCtext = () => { gridHideContextMenu(); if (window._salToggleCtext) window._salToggleCtext(); };
  if (hasCtext) _gridContextMenu.appendChild(mkItem('Toggle <u>c</u>text', doCtext));

  // (dev0738) Inside the wrap — see salOverlayRoot in index.html.
  (window.salOverlayRoot ? window.salOverlayRoot() : document.body)
    .appendChild(_gridContextMenu);
  _gridClampContextMenu(_gridContextMenu, x, y);   // (dev0571) keep on-screen (bottom row / phones)

  const handleKey = e => {
    if ((e.key === 'v' || e.key === 'V') && row) { e.preventDefault(); doView(); }
    else if (e.key === 'p' || e.key === 'P')     { e.preventDefault(); doSteps(); }
    else if ((e.key === 'g' || e.key === 'G') && row) { e.preventDefault(); doAuthor(); }
    else if (e.key === 's' || e.key === 'S')     { e.preventDefault(); doSlideshow(); }
    else if (isEmbedRow && /^[nN]$/.test(e.key))   { e.preventDefault(); doNewEmbed(); }
    else if (hasCtext && /^[cC]$/.test(e.key))     { e.preventDefault(); doCtext(); }
    else if (hasAlt && /^[oO]$/.test(e.key))       { e.preventDefault(); doAlt(); }   // (dev1485)
    else if (e.key === 'Escape')                 { gridHideContextMenu(); }
  };
  document.addEventListener('keydown', handleKey, true);
  _gridContextMenu._keyHandler = handleKey;

  setTimeout(() => {
    document.addEventListener('click', gridHideContextMenu, { once: true });
  }, 10);
}

function gridShowContextMenu(x, y, cellStr, row) {
  gridHideContextMenu();
  
  _gridContextMenu = document.createElement('div');
  _gridContextMenu.id = 'gridContextMenu';
  _gridContextMenu.style.cssText = `
    position:fixed; left:${x}px; top:${y}px; z-index:30000;
    background:#1a1a2e; border:1px solid #444; border-radius:6px;
    padding:4px 0; min-width:160px; box-shadow:0 4px 12px rgba(0,0,0,0.5);
  `;
  
  // (dev1485) Another view: the card's next picture. Same item, same letter
  // and same place (first) as in the viewer menu; a is Add row here, hence o.
  const _altCell = document.querySelector('#gridOverlay [data-cell="' + cellStr + '"]');
  let altBtn = null;
  if (row && _altCell && _gridCardViews(row).length > 1 && _gridCardFaceIdx(_altCell) < 0) {
    altBtn = document.createElement('div');
    altBtn.innerHTML = 'An<u>o</u>ther view';
    altBtn.style.cssText = 'padding:8px 16px; color:#fd8; cursor:pointer; font-size:13px;';
    altBtn.onmouseenter = () => altBtn.style.background = '#2a2a4e';
    altBtn.onmouseleave = () => altBtn.style.background = '';
    altBtn.onclick = () => { gridHideContextMenu(); _gridCardAltNext(_altCell); };
    _gridContextMenu.appendChild(altBtn);
  }

  // Text slide option
  const textBtn = document.createElement('div');
  textBtn.innerHTML = '<u>T</u>ext slide';
  textBtn.style.cssText = 'padding:8px 16px; color:#ff8; cursor:pointer; font-size:13px;';
  textBtn.onmouseenter = () => textBtn.style.background = '#2a2a4e';
  textBtn.onmouseleave = () => textBtn.style.background = '';
  textBtn.onclick = () => {
    gridOpenTextEditor(cellStr, row);
    gridHideContextMenu();
  };
  _gridContextMenu.appendChild(textBtn);

  // Quiz file option — set qfile field on this row
  const quizBtn = document.createElement('div');
  quizBtn.innerHTML = '📋 <u>Q</u>uiz file…';
  quizBtn.style.cssText = 'padding:8px 16px; color:#8f8; cursor:pointer; font-size:13px;';
  quizBtn.onmouseenter = () => quizBtn.style.background = '#1a2e1a';
  quizBtn.onmouseleave = () => quizBtn.style.background = '';
  quizBtn.onclick = () => {
    gridHideContextMenu();
    const current = row ? (row.qfile || '') : '';
    const fname = prompt('Quiz / HTML filename (in project folder):\ne.g. caprellid.html', current);
    if (fname === null) return; // cancelled
    // Find or create a row for this cell
    let targetRow = row;
    if (!targetRow) {
      // Create a minimal row for this cell
      let maxUID = 0;
      data.forEach(r => { const n = parseInt(r.UID||'0',10); if(n>maxUID) maxUID=n; });
      targetRow = { UID: String(maxUID+1), cell: cellStr, VidRange:'text', qfile:'', n1:'' };
      data.push(targetRow);
    }
    targetRow.qfile = fname.trim();
    if (!targetRow.n1) targetRow.n1 = fname.replace(/\.[^.]+$/, ''); // use filename as n1
    targetRow.DateModified = isoNow();
    save();
    gridShow();
    toast(fname.trim() ? '✓ Quiz file set: ' + fname.trim() : '✓ Quiz file cleared', 1500);
  };
  _gridContextMenu.appendChild(quizBtn);

  // (dev1169) Add row — put an ml.json row in this cell, picked from the
  // most-recently-used list or by typing its UID. See gridOpenAddPicker.
  const addBtn = document.createElement('div');
  addBtn.innerHTML = '<u>A</u>dd row…';
  addBtn.style.cssText = 'padding:8px 16px; color:#8f8; cursor:pointer; font-size:13px;';
  addBtn.onmouseenter = () => addBtn.style.background = '#1a2e1a';
  addBtn.onmouseleave = () => addBtn.style.background = '';
  addBtn.onclick = () => {
    gridHideContextMenu();
    gridOpenAddPicker(x, y, cellStr);
  };
  _gridContextMenu.appendChild(addBtn);

  // View option (if has content)
  if (row) {
    const viewBtn = document.createElement('div');
    viewBtn.innerHTML = '<u>V</u>iew';
    viewBtn.style.cssText = 'padding:8px 16px; color:#8ef; cursor:pointer; font-size:13px;';
    viewBtn.onmouseenter = () => viewBtn.style.background = '#2a2a4e';
    viewBtn.onmouseleave = () => viewBtn.style.background = '';
    viewBtn.onclick = () => {
      _lastGridRow = row;
      gridOpenFullscreen(row);
      gridHideContextMenu();
    };
    _gridContextMenu.appendChild(viewBtn);
  }

  // (dev0413 / dev0416) Play steps — replay the saved frame-step window
  // (rate x, start s, duration d from row.steps). Routed by link type:
  // Vimeo/direct step in the cell; YouTube opens V, plays in at normal speed
  // from 4s before s, then drops the fsc at s. Always shown; no steps → no-op.
  const stepsBtn = document.createElement('div');
  stepsBtn.innerHTML = '<u>P</u>lay steps';
  stepsBtn.style.cssText = 'padding:8px 16px; color:#8ef; cursor:pointer; font-size:13px;';
  stepsBtn.onmouseenter = () => stepsBtn.style.background = '#2a2a4e';
  stepsBtn.onmouseleave = () => stepsBtn.style.background = '';
  stepsBtn.onclick = () => {
    if (window._gridPlayStepsRoute) window._gridPlayStepsRoute(cellStr, row);
    gridHideContextMenu();                     // no steps → silent no-op
  };
  _gridContextMenu.appendChild(stepsBtn);

  // (dev0516) Slideshow — play the whole active grid as a full-window slideshow
  // (same as the bare-'s' hotkey from G / the hamburger Slideshow item).
  const slideBtn = document.createElement('div');
  slideBtn.innerHTML = '<u>S</u>lideshow';
  slideBtn.style.cssText = 'padding:8px 16px; color:#8ef; cursor:pointer; font-size:13px;';
  slideBtn.onmouseenter = () => slideBtn.style.background = '#2a2a4e';
  slideBtn.onmouseleave = () => slideBtn.style.background = '';
  slideBtn.onclick = () => {
    gridHideContextMenu();
    if (window.slideshowOpenGrid) window.slideshowOpenGrid(cellStr);   // (dev0968) start here
  };
  _gridContextMenu.appendChild(slideBtn);

  // (dev0669) New embed — only on IG/TikTok cells, where one inline play is all
  // the provider gives. Mouse-reachable twin of the z hotkey / the ↻ chip.
  const _embCell = document.querySelector('#gridOverlay [data-cell="' + cellStr + '"]');
  const isEmbedRow = !!(row && row.link
    && ((window.isInstagramLink && window.isInstagramLink(row.link))
     || (window.isTikTokLink && window.isTikTokLink(row.link))
     || (window.isPinterestLink && window.isPinterestLink(row.link))   // (dev0693)
     || (window.isTibLink && window.isTibLink(row.link))               // (dev1192)
     || (window.is3dLink && window.is3dLink(row.link))));              // (dev1504)
  let newEmbedBtn = null;
  if (isEmbedRow) {
    newEmbedBtn = document.createElement('div');
    newEmbedBtn.innerHTML = '↻ <u>N</u>ew embed';
    newEmbedBtn.title = 'Reload this post so it can play in the cell again';
    newEmbedBtn.style.cssText = 'padding:8px 16px; color:#f8c; cursor:pointer; font-size:13px;';
    newEmbedBtn.onmouseenter = () => newEmbedBtn.style.background = '#2a2a4e';
    newEmbedBtn.onmouseleave = () => newEmbedBtn.style.background = '';
    newEmbedBtn.onclick = () => {
      gridHideContextMenu();
      if (_embCell && _gridEmbedReload(_embCell)) _gridToast('↻ new embed — click ▶ in the middle to play', 1800);
    };
    _gridContextMenu.appendChild(newEmbedBtn);
  }

  // (dev0978) Toggle ctext — only on a grid that has captions to hide.
  let ctextBtn = null;
  if (window._salAnnotOn && window._salAnnotOn()) {
    ctextBtn = document.createElement('div');
    ctextBtn.innerHTML = 'Toggle <u>c</u>text';
    ctextBtn.style.cssText = 'padding:8px 16px; color:#8ef; cursor:pointer; font-size:13px;';
    ctextBtn.onmouseenter = () => ctextBtn.style.background = '#2a2a4e';
    ctextBtn.onmouseleave = () => ctextBtn.style.background = '';
    ctextBtn.onclick = () => {
      gridHideContextMenu();
      if (window._salToggleCtext) window._salToggleCtext();
    };
    _gridContextMenu.appendChild(ctextBtn);
  }

  // Delete option
  const deleteBtn = document.createElement('div');
  deleteBtn.innerHTML = '<u>D</u>elete cell';
  deleteBtn.style.cssText = 'padding:8px 16px; color:#f88; cursor:pointer; font-size:13px;';
  deleteBtn.onmouseenter = () => deleteBtn.style.background = '#2a2a4e';
  deleteBtn.onmouseleave = () => deleteBtn.style.background = '';
  deleteBtn.onclick = () => {
    gridDeleteCell(cellStr);
    gridHideContextMenu();
  };
  _gridContextMenu.appendChild(deleteBtn);

  // Separator
  const sep = document.createElement('div');
  sep.style.cssText = 'height:1px; background:#333; margin:4px 0;';
  _gridContextMenu.appendChild(sep);

  // Write to T option
  const writeBtn = document.createElement('div');
  writeBtn.innerHTML = '<u>W</u>rite to T';
  writeBtn.style.cssText = 'padding:8px 16px; color:#fc8; cursor:pointer; font-size:13px;';
  writeBtn.onmouseenter = () => writeBtn.style.background = '#2e2a1a';
  writeBtn.onmouseleave = () => writeBtn.style.background = '';
  writeBtn.onclick = () => { gridWriteToT(); };
  _gridContextMenu.appendChild(writeBtn);

  // (dev0738) Inside the wrap, so a portrait phone gets the menu in the same
  // (landscape) frame as the grid under it. See salOverlayRoot in index.html.
  (window.salOverlayRoot ? window.salOverlayRoot() : document.body)
    .appendChild(_gridContextMenu);
  _gridClampContextMenu(_gridContextMenu, x, y);   // (dev0571) keep on-screen (bottom row / phones)

  // Handle keyboard shortcuts
  const handleKey = e => {
    // (dev0669) n = new embed, when offered. No q alias here — this menu's q is
    // "Quiz file…", and no z alias — z is the grid's zoom reset.
    if (newEmbedBtn && (e.key === 'n' || e.key === 'N')) {
      e.preventDefault();
      newEmbedBtn.onclick();
      return;
    }
    if (ctextBtn && (e.key === 'c' || e.key === 'C')) {
      e.preventDefault();
      ctextBtn.onclick();
      return;
    }
    if (altBtn && (e.key === 'o' || e.key === 'O')) {   // (dev1485)
      e.preventDefault();
      e.stopImmediatePropagation();
      altBtn.onclick();
      return;
    }
    if (e.key === 'a' || e.key === 'A') {
      // (dev1169) preventDefault keeps this "a" out of the picker's input, and
      // the stop keeps it from reaching G's own a hotkey now the menu is gone.
      e.preventDefault();
      e.stopImmediatePropagation();
      addBtn.onclick();
      return;
    }
    if (e.key === 't' || e.key === 'T') {
      e.preventDefault();
      gridOpenTextEditor(cellStr, row);
      gridHideContextMenu();
    } else if (e.key === 'q' || e.key === 'Q') {
      e.preventDefault();
      quizBtn.onclick();
    } else if (e.key === 'd' || e.key === 'D') {
      e.preventDefault();
      gridDeleteCell(cellStr);
      gridHideContextMenu();
    } else if ((e.key === 'v' || e.key === 'V') && row) {
      e.preventDefault();
      _lastGridRow = row;
      gridOpenFullscreen(row);
      gridHideContextMenu();
    } else if (e.key === 'p' || e.key === 'P') {
      e.preventDefault();
      if (window._gridPlayStepsRoute) window._gridPlayStepsRoute(cellStr, row);   // route by link type
      gridHideContextMenu();                   // no steps → silent no-op
    } else if (e.key === 's' || e.key === 'S') {
      e.preventDefault();
      gridHideContextMenu();
      // (dev0516) play grid as slideshow, (dev0968) from this cell
      if (window.slideshowOpenGrid) window.slideshowOpenGrid(cellStr);
    } else if (e.key === 'w' || e.key === 'W') {
      e.preventDefault();
      gridWriteToT();
    } else if (e.key === 'Escape') {
      gridHideContextMenu();
    }
  };
  document.addEventListener('keydown', handleKey, true);
  _gridContextMenu._keyHandler = handleKey;
  
  // Click outside to close
  setTimeout(() => {
    document.addEventListener('click', gridHideContextMenu, { once: true });
  }, 10);
}

function gridHideContextMenu() {
  if (_gridContextMenu) {
    if (_gridContextMenu._keyHandler) {
      document.removeEventListener('keydown', _gridContextMenu._keyHandler, true);
    }
    _gridContextMenu.remove();
    _gridContextMenu = null;
  }
}

// (dev1169) ADD ROW. An input over a list of recent rows ("UID -- VidTitle").
// The cell it fills: the one right-clicked if empty, otherwise the grid's first
// empty cell, so Add can never overwrite anything. Typing filters the list, and a
// UID that isn't recent still resolves against all of ml.json.
function _gridAddLabel(row) {
  const t = String(row.VidTitle || row.n1 || row.link || '').trim();
  return row.UID + ' -- ' + (t || '(untitled)');
}

function _gridAddTargetCell(cellStr, list) {
  if (!getRowByCellForGrid(cellStr)) return cellStr;
  const free = list.find(s => !getRowByCellForGrid(s.cs));
  return free ? free.cs : null;
}

function gridOpenAddPicker(x, y, cellStr) {
  const list = _gridCellList(_gridGsize, _gridCurrentLayout());
  const target = _gridAddTargetCell(cellStr, list);
  if (!target) { toast('Grid is full — delete a cell first', 1800); return; }

  const rows = window.teMlRows ? window.teMlRows() : data;
  const byUid = new Map();
  rows.forEach(r => { if (r && r.UID !== undefined) byUid.set(String(r.UID), r); });
  const inGrid = {};   // uid → the cell already holding it, shown as a hint only
  list.forEach(s => {
    const r = getRowByCellForGrid(s.cs);
    if (r && r.UID !== undefined) inGrid[String(r.UID)] = s.cs;
  });
  const recent = window._salMruGet().map(u => byUid.get(u)).filter(Boolean);

  const box = document.createElement('div');
  box.id = 'gridAddPicker';
  box.style.cssText = 'position:fixed; left:' + x + 'px; top:' + y + 'px; z-index:30000;'
    + 'width:440px; max-width:90vw; background:#1a1a2e; border:1px solid #444; border-radius:6px;'
    + 'padding:8px; box-shadow:0 4px 12px rgba(0,0,0,0.5); font-size:13px; color:#ccc;';
  const head = document.createElement('div');
  head.textContent = 'Add to cell ' + target + (target !== cellStr ? ' (' + cellStr + ' is taken)' : '');
  head.style.cssText = 'color:#8f8; margin-bottom:6px;';
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.placeholder = 'Type a UID, or pick a recent row';
  inp.style.cssText = 'width:100%; box-sizing:border-box; padding:5px 8px; background:#0d0d1a;'
    + 'color:#fff; border:1px solid #555; border-radius:4px; font-size:13px;';
  const ul = document.createElement('div');
  ul.style.cssText = 'margin-top:6px; max-height:300px; overflow-y:auto;';
  box.append(head, inp, ul);

  let shown = [], sel = 0;
  const paint = () => {
    ul.innerHTML = '';
    if (!shown.length) {
      const q = inp.value.trim();
      const none = document.createElement('div');
      none.textContent = q ? 'No row matches "' + q + '" (' + byUid.size + ' rows loaded)'
                           : 'No recent rows yet — type a UID';
      none.style.cssText = 'padding:6px 8px; color:#888;';
      ul.appendChild(none);
      return;
    }
    shown.forEach((r, i) => {
      const d = document.createElement('div');
      const uid = String(r.UID);
      d.textContent = _gridAddLabel(r) + (inGrid[uid] ? '  · already in ' + inGrid[uid] : '');
      d.title = d.textContent;
      d.style.cssText = 'padding:4px 8px; cursor:pointer; white-space:nowrap; overflow:hidden;'
        + 'text-overflow:ellipsis; border-radius:3px;'
        + (i === sel ? 'background:#2a2a4e; color:#fff;' : '');
      d.onmouseenter = () => { if (sel !== i) { sel = i; paint(); } };
      d.onmousedown = e => e.preventDefault();   // keep the caret in the input
      d.onclick = () => { close(); _gridAddRowToCell(target, r); };
      ul.appendChild(d);
    });
    const on = ul.children[sel];
    if (on) on.scrollIntoView({ block: 'nearest' });
  };
  const refilter = () => {
    const q = inp.value.trim().toLowerCase();
    shown = !q ? recent.slice() : recent.filter(r => _gridAddLabel(r).toLowerCase().includes(q));
    const exact = byUid.get(q);
    if (exact) shown = [exact].concat(shown.filter(r => r !== exact));
    sel = 0;
    paint();
  };
  // On window in capture, so it sees every key before G's own handlers, none of
  // which should act while this is open. Typing still lands: stopping an event
  // doesn't cancel its default.
  const onKey = e => {
    e.stopImmediatePropagation();
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (shown.length) { sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length; paint(); }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const r = shown[sel];
      if (r) { close(); _gridAddRowToCell(target, r); }
      return;
    }
    if (document.activeElement !== inp) inp.focus();   // core's Esc-blur, a list click
  };
  const onDown = e => { if (!box.contains(e.target)) close(); };
  function close() {
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('pointerdown', onDown, true);
    box.remove();
  }
  inp.addEventListener('input', refilter);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('pointerdown', onDown, true);
  (window.salOverlayRoot ? window.salOverlayRoot() : document.body).appendChild(box);
  refilter();
  _gridClampContextMenu(box, x, y);
  inp.focus();
}

// Put a row in an empty cell and save it. A c.json collection stores the UID in
// its own row and writes c.json straight away; ml.json is not touched, since the
// row itself didn't change. A grid loaded from T has no c.json row, so there
// row.cell is the store and the save goes to ml.json.
async function _gridAddRowToCell(cellStr, row) {
  const uid = String(row.UID);
  const std = parseGridCell(cellStr) ? cellStr : '';
  let msg = '➕ UID ' + uid + ' → ' + cellStr;
  let ok = true;

  if (_gridSource === 'C' && _gridActiveConfig) {
    const cfg = _gridActiveConfig;
    cfg[cellStr] = uid;
    cfg.DateModified = isoNow();
    row.cell = std;
    gridUpdateCell(cellStr, row);
    // cSaveToFile writes _cData, so the edit must be on the row in there.
    await _cEnsureLoaded();
    const live = _cData.indexOf(cfg) >= 0 ? cfg : _cData.find(c => c.gname === cfg.gname);
    if (live) {
      if (live !== cfg) { live[cellStr] = uid; live.DateModified = cfg.DateModified; }
      ok = await cSaveToFile();
      msg += ok ? ' · saved to c.json' : ' · ⚠ localStorage only — re-grant project folder';
    } else {
      ok = false;
      msg += ' · ⚠ NOT saved: "' + (cfg.gname || '?') + '" is not in c.json';
    }
  } else {
    const was = row.cell;
    row.cell = cellStr;
    row.DateModified = isoNow();
    if (was && was !== cellStr) { gridUpdateCell(was, null); msg += ' (moved from ' + was + ')'; }
    gridUpdateCell(cellStr, row);
    save();
    msg += ' · T grid, saved to ml.json';
  }

  window._salMruNote(uid);
  // Same counter gridShow writes: "… · 12/25 cells".
  const info = document.getElementById('gridInfo');
  if (info) {
    const list = _gridCellList(_gridGsize, _gridCurrentLayout());
    const n = list.filter(s => getRowByCellForGrid(s.cs)).length;
    info.textContent = info.textContent.replace(/\d+\/(\d+) cells/, n + '/$1 cells');
  }
  toast(msg, ok ? 1800 : 3500);
}

function gridDeleteCell(cellStr) {
  const row = getRowByCell(cellStr);
  if (!row) {
    toast('Cell ' + cellStr + ' is empty', 800);
    return;
  }

  // Clear the cell value
  row.cell = '';
  row.DateModified = isoNow();
  save();

  // Update visual immediately
  gridUpdateCell(cellStr, null);
  toast('🗑 Deleted ' + cellStr, 1000);
}

function gridWriteToT() {
  // Snapshot which row currently occupies each grid slot BEFORE clearing —
  // in T-source mode getRowByCellForGrid() resolves rows BY r.cell, so we must
  // resolve every slot first or clearing erases the lookup (dev0353 bug:
  // cleared first → loop found nothing → all cells wiped).
  const assignments = []; // { row, cellStr }
  for (let r = 1; r <= _gridGsize; r++) {
    for (let c = 1; c <= _gridGsize; c++) {
      const cellStr = mkGridCell(r, c);
      const row = getRowByCellForGrid(cellStr);
      if (row) assignments.push({ row, cellStr });
    }
  }
  // Clear all existing T cell assignments, then stamp the snapshot back in.
  const now = isoNow();
  data.forEach(r => { r.cell = ''; });
  assignments.forEach(({ row, cellStr }) => { row.cell = cellStr; row.DateModified = now; });
  save();
  // Navigate to T
  gridCleanupPlayers();
  gridClearCut();
  gridHideContextMenu();
  document.getElementById('gridOverlay').style.display = 'none';
  window._cameFromGrid = false;
  // (dev1052) Land in T sorted on `cell`, so the rows just written sit together
  // at the top in grid order (1a, 1b …) ready to work on, with the focus on the
  // first of them (the first one the active filter lets through).
  sortCol = 'cell'; sortDir = 'asc'; pending = null;
  buildSort();
  focus = null;
  for (let vi = 0; vi < (sortedIdx ? sortedIdx.length : data.length); vi++) {
    if (rowMatchesFilter(data[vr(vi)])) { focus = { r: vi, c: 0 }; break; }
  }
  buildTable();
  if (focus !== null && typeof _tScrollRowIntoView === 'function') _tScrollRowIntoView(focus.r);
  toast('✓ Written to T — sorted on cell', 1400);
}

// ── (dev1206) "s" SHOW — (dev1210) a PRESENTATION, ltype "p" ────────────────
// A row with ltype "p" (or any row whose text starts "5*", "4*" or "3*") is a
// presentation: ONE video of the whole script (made on the dev machine by
// make_show.py, which mirrors the parsing here — keep the two in step) fills
// the whole screen, and small RIM cells (the top row and the left column of an
// N×N grid, N from the 5*/4*/3* first line, else 5) lie OVER it when something
// is put in them; an empty rim cell shows the video through. Only the part
// above the first section separator counts.
//   (2563 1b)            under a line: UID 2563 in rim cell 1b during that line,
//                        silent, gone when the line ends
//   … at 40              appears 40% of the way through the line
//   … sound              plays with its sound
//   … keep               stays until something else is put in that cell
//   (clear 1b)           empties 1b
//   (2563 main) (black main)   the big block — baked into the video, not done here
//   ( )  /  (5)          no line: nobody speaks (3 s, or the number of seconds)
//   Calypso: from zoea (2842 1c) to megalopa    a command INSIDE a line starts
//                        when that word is reached
//   (dev1207) a command line belongs to the line BELOW it; "play 15 seconds" /
//   "for 15" = its own no-line stretch; (wait 6); "with sound", "muted", "loop";
//   (clear 1b 1c), (clear all); (interviewer main), (tank main); ";" = off
//   (dev1210) "close" = "clear"
//   (dev1214) a command with NO cell = the whole screen (main, baked into the
//   video); a small cell now STAYS until closed, ended or replaced ("duration
//   next line" = that line only, "6 seconds" = that long); sound is ON unless
//   "muted"; "noloop" = plays once and holds its last frame; (2873 end) ends
//   that UID wherever it is; "show" = keep; 15s = 15 seconds; (I) (C) = shots;
//   words in "quotes" inside a command are spoken, not read as command words.
// The rim follows the video's clock, so pause, scrub and replay stay in step.
// Line times + the video: row.sstimes ("0.6-2.93,3.73-10.61,…") and row.link
// when set; otherwise, on the dev machine, show_local.json beside index.html.
// Opens from: a C config whose 1a holds the show row, or ?show=UID.
//
// (dev1218) OVERLAY LINES. The baked video of a presentation is also an
// ordinary video row, played in the regular viewer (V). Lines in THAT row's
// ftext lay other rows over the picture, timed in seconds of the video:
//   (2842 1d 32.5-36.6 muted noloop)   row 2842 in cell 1d from 32.5 s to 36.6 s
//   (2870 1e 32.9-36.6)                a picture in 1e
//   (2873 1d- double 53.8-60.2)        "1d-": 1d is only the anchor, the whole
//                                      picture is shown; "double" = twice as big
// Cells are those of a 5×5 grid over the video (1a = top left). Sound is on
// unless "muted" (and off while the viewer itself is muted); "noloop" = once.
// This is the ONE form the viewer reads: the plain-English commands above are
// read only by make_show.py, which prints these lines after a render. See
// salOvMount below; the cells are filled by the same code as the show's.
(function () {
  var PARA_SPLIT = /<\/p>|<br\s*\/?>|<\/h\d>|<\/li>|<\/div>/i;
  var HEAD_RE = /^[A-Za-z]?\s*([345])\s*\*/;   // a stray letter before 5* is forgiven
  var WHOLE_RE = /^\(([^()]*)\)$/;
  var SHOTS = { black: 1, interviewer: 1, calypso: 1, tank: 1, crab: 1, room: 1, wide: 1 };
  var INLINE_RE = /\(\s*((?:\d[\w-]*|clear|close|black|calypso|crab|interviewer|room|tank|wide)\b[^()]*)\)/gi;
  var WAIT_RE = /^(?:wait\s+)?(\d+(?:\.\d+)?)(?:\s*(?:seconds?|secs?|s))?$/i;
  var SPK_RE = /^\s*([A-Za-z][A-Za-z .'-]{0,24}?)\s*:\s+([\s\S]*)$/;
  var CELL_RE = /^\d[a-z]-?$/;   // (dev1216) "2d-" = the cell is only the anchor: the whole picture is shown
  var NUM_RE = /^\d+(\.\d+)?$/;
  var SEC_TOK = /^\d+(\.\d+)?(s|secs?|seconds?)?$/;
  var st = null;

  function rowByUid(uid) {
    if (!uid || typeof data === "undefined" || !Array.isArray(data)) return null;
    return data.find(function (r) { return r && String(r.UID) === String(uid); }) || null;
  }
  function plain(htmlPiece) {
    var ta = document.createElement("textarea");
    ta.innerHTML = String(htmlPiece).replace(/<[^>]+>/g, " ");
    return ta.value.replace(/\s+/g, " ").trim();
  }
  // (dev1207) One "( … )" → a list of commands (several for "clear 1b 1c"),
  // [] when it is not a command. Plain words are understood: "play 15 seconds",
  // "for 15", "with sound", "muted", "loop" / "keep" / "stay".
  function parseCmds(inner) {
    // (dev1214) quoted words are for the voice, not command words
    var tok = String(inner).replace(/["“][^"”]*["”]/, " ").replace(/,/g, " ").trim().split(/\s+/)
      .map(function (w) { return w.replace(/^[.;:!]+|[.;:!]+$/g, ""); }).filter(Boolean);   // (dev1216) "end." = "end"
    if (!tok[0]) return [];
    var first = tok[0].toLowerCase();
    if (first === "i") first = "interviewer"; else if (first === "c") first = "calypso";   // (dev1214) (I) (C)
    var mk = function (o) {
      var c = { uid: "", cell: "", at: 0, sound: true, keep: false, clear: false, secs: 0, line: false, noloop: false, end: false };
      for (var k in o) c[k] = o[k];
      return c;
    };
    if (first === "clear" || first === "close") {
      return tok.slice(1).map(function (w) { return w.toLowerCase(); })
        .filter(function (w) { return CELL_RE.test(w) || w === "main" || w === "all"; })
        .map(function (w) { return mk({ cell: w.replace(/-$/, ""), clear: true }); });
    }
    var c;
    if (SHOTS[first]) c = mk({ uid: first });
    else if (/^\d[\w-]*$/.test(tok[0]) && !CELL_RE.test(first)) c = mk({ uid: tok[0] });
    else return [];
    for (var i = 1; i < tok.length; i++) {
      var w = tok[i].toLowerCase();
      var nxt = (i + 1 < tok.length) ? tok[i + 1].toLowerCase() : "";
      // (dev1217) "8s" is 8 seconds, not a cell
      if (w === "main" || (CELL_RE.test(w) && !/^\d+s$/.test(w))) { c.cell = w.replace(/-$/, ""); c.free = /-$/.test(w); }
      // (dev1217) "starts at 6 seconds", "start 1sec end 5 seconds" = places in
      // the clip or sound (used when the video is baked): not a length, not "end"
      else if (/^(start|starts|starting|from)$/.test(w) || (/^(end|ends|to)$/.test(w) && SEC_TOK.test(nxt))) {
        var j = i + 1;
        if (j < tok.length && tok[j].toLowerCase() === "at") j++;
        if (j < tok.length && SEC_TOK.test(tok[j].toLowerCase())) {
          i = j;
          if (i + 1 < tok.length && /^(seconds?|secs?|s)$/.test(tok[i + 1].toLowerCase())) i++;
        }
      }
      else if (w === "through" || w === "thru") break;   // (dev1217) "through C and I and 2875": names, not commands
      else if (w === "double" || w === "2x") c.scale = 2;   // (dev1217) "2d- double size"
      else if (w === "triple") c.scale = 3;
      else if (w === "at" && NUM_RE.test(nxt)) { c.at = Math.max(0, Math.min(100, parseFloat(nxt))); i++; }
      else if (w === "for" && NUM_RE.test(nxt)) { c.secs = parseFloat(nxt); i++; }
      else if (NUM_RE.test(w) && /^(seconds?|secs?|s)$/.test(nxt)) { c.secs = parseFloat(w); i++; }
      else if (/^\d+(\.\d+)?(s|secs?|seconds?)$/.test(w)) c.secs = parseFloat(w);   // (dev1214) 15s
      else if (w === "sound") c.sound = true;
      else if (w === "muted" || w === "mute" || w === "silent") c.sound = false;
      else if (w === "keep" || w === "loop" || w === "stay" || w === "stays" || w === "show") c.keep = true;
      else if (w === "noloop" || w === "once") c.noloop = true;
      else if (w === "duration") c.line = true;
      else if ((w === "till" || w === "until" || w === "to") && nxt === "end") { c.full = true; i++; }   // (dev1215) clip plays to its own end (baked)
      else if (w === "end" || w === "ends" || w === "stop" || w === "off") c.end = true;
    }
    if (c.secs > 0) c.line = false;
    if (!c.cell) c.cell = "main";   // (dev1214) no cell = the whole screen
    return [c];
  }
  // → { n, beats:[{ kind:"line"|"gap", text, cmds:[cmd] }] } or null. A command
  // line belongs to the beat BELOW it; a command with its own seconds is a
  // no-line stretch of that length. A line starting ";" is switched off.
  // (dev1210) defN = the grid size when there is no 5*/4*/3* first line.
  function parseScript(ftext, defN) {
    var src = String(ftext || "").split(/<hr/i)[0];
    var out = { n: 0, beats: [] }, first = true, pending = [];
    src.split(PARA_SPLIT).forEach(function (p) {
      var t = plain(p);
      if (!t) return;
      if (first) {
        first = false;
        var hm = HEAD_RE.exec(t);
        if (hm) { out.n = parseInt(hm[1], 10); return; }
      }
      if (t.charAt(0) === ";") return;
      // (dev1217) a command line may hold brackets of its own: "( … (10 pixel margin) … )"
      var wm = null;
      if (t.charAt(0) === "(" && t.charAt(t.length - 1) === ")") {
        var depth = 0, okWhole = true;
        for (var ci = 0; ci < t.length; ci++) {
          depth += (t.charAt(ci) === "(") - (t.charAt(ci) === ")");
          if (depth === 0 && ci < t.length - 1) { okWhole = false; break; }
        }
        if (okWhole && depth === 0) wm = [t, t.slice(1, -1).replace(/[()]/g, " ")];
      }
      if (wm) {
        var inner = wm[1].trim();
        // (dev1216) "(2875)" alone = a row, not a 2875-second wait
        if (inner === "" || (WAIT_RE.test(inner) && !/^\d{4,}$/.test(inner))) {
          out.beats.push({ kind: "gap", text: "", cmds: pending });
          pending = [];
          return;
        }
        var cs = parseCmds(inner);
        if (cs.length === 1 && cs[0].secs > 0) {
          out.beats.push({ kind: "gap", text: "", cmds: pending.concat(cs) });
          pending = [];
        } else if (cs.length === 1 && cs[0].full && !pending.length && out.beats.length
            && out.beats[out.beats.length - 1].cmds.some(function (x) {
              return x.cell === "main" && !x.clear && !x.end && x.uid === cs[0].uid; })) {
          // (dev1217) "(2876 full volume to end)" under the line 2876 played over:
          // the clip carries on alone to its end, a stretch of its own
          out.beats.push({ kind: "gap", text: "", cmds: cs });
        } else pending = pending.concat(cs);
        return;
      }
      var sm = SPK_RE.exec(t);
      var body = (sm ? sm[2] : t).replace(/\s*\[[^\]]*\]\s*/g, " ").trim();   // (dev1216) [a cue] is not part of the line
      var cmds = [], clean = "", last = 0, m;
      INLINE_RE.lastIndex = 0;
      while ((m = INLINE_RE.exec(body))) {
        clean += body.slice(last, m.index);
        var ics = parseCmds(m[1]);
        if (ics.length) {
          var sofar = clean.replace(/\s+/g, " ").trim();   // (dev1209) the START of the word before it
          var pos = sofar.length - ((/\S+$/.exec(sofar) || [""])[0]).length;
          ics.forEach(function (x) { x.pos = pos; cmds.push(x); });
        } else clean += m[0];
        last = m.index + m[0].length;
      }
      clean = (clean + body.slice(last)).replace(/\s+/g, " ").trim().replace(/\s+([.,!?;:])/g, "$1");
      cmds.forEach(function (x) { x.at = 100 * Math.min(1, x.pos / Math.max(1, clean.length)); });
      out.beats.push({ kind: "line", text: clean, cmds: pending.concat(cmds) });
      pending = [];
    });
    if (pending.length) out.beats.push({ kind: "gap", text: "", cmds: pending });
    out.n = out.n || defN || 0;
    return out.n ? out : null;
  }
  function isPres(row) { return !!row && String(row.ltype == null ? "" : row.ltype).trim() === "p"; }
  function isShowRow(row) {
    if (!row || typeof row.ftext !== "string") return false;
    return isPres(row) || HEAD_RE.test(plain(row.ftext.split(PARA_SPLIT)[0] || ""));
  }
  window._salIsShowRow = isShowRow;

  function cellName(r, c) { return r + String.fromCharCode(96 + c); }
  function rimNames(n) {
    // (dev1215) every cell of the N×N grid can hold something (Phil put a
    // picture in 2d), not only the top row and the left column.
    var out = [], r, c;
    for (r = 1; r <= n; r++) for (c = 1; c <= n; c++) out.push(cellName(r, c));
    return out;
  }

  // Per rim cell: [{t0, t1, uid, sound}] sorted by t0. uid "" = empty.
  function buildEvents(script, times) {
    var by = {};
    var add = function (cell, e) { (by[cell] = by[cell] || []).push(e); };
    // (dev1214) in time order, so (UID end) can find the cell its UID is in. A
    // cell stays until closed, ended or replaced, unless it has its own seconds
    // or "duration next line".
    var all = [], where = {};
    script.beats.forEach(function (b, i) {
      var tm = times[i];
      if (!tm) return;
      b.cmds.forEach(function (c) {
        if (c.cell === "main" && !c.end) return;
        all.push({ t0: tm[0] + (c.at / 100) * (tm[1] - tm[0]), lineEnd: tm[1], c: c, k: all.length });
      });
    });
    all.sort(function (x, y) { return (x.t0 - y.t0) || (x.k - y.k); });
    all.forEach(function (a) {
      var c = a.c;
      if (c.end) {
        if (where[c.uid]) add(where[c.uid], { t0: a.t0, t1: Infinity, uid: "", sound: false });
        delete where[c.uid];
        return;
      }
      var t1 = c.clear ? Infinity : (c.secs > 0 ? a.t0 + c.secs : (c.line ? a.lineEnd : Infinity));
      (c.cell === "all" ? rimNames(script.n) : [c.cell]).forEach(function (cell) {
        add(cell, { t0: a.t0, t1: t1, uid: c.clear ? "" : c.uid, sound: c.sound, noloop: c.noloop, free: !!c.free, scale: c.scale || 1 });
        if (!c.clear) where[c.uid] = cell;
      });
    });
    return noOverlap(by);
  }
  // Each cell's list in time order; one that is still up when the next begins
  // ends there.
  function noOverlap(by) {
    Object.keys(by).forEach(function (cell) {
      var a = by[cell].sort(function (x, y) { return x.t0 - y.t0; });
      for (var i = 0; i < a.length - 1; i++) if (a[i].t1 > a[i + 1].t0) a[i].t1 = a[i + 1].t0;
    });
    return by;
  }

  function css() {
    if (document.getElementById("salShowCss")) return;
    var s = document.createElement("style");
    s.id = "salShowCss";
    // (dev1218) The cell rules serve two homes: the show (#salShow) and the
    // overlay layer of the regular viewer (.sal-ov). :is() keeps one copy of
    // each rule, at the weight it had.
    var W = ":is(#salShow,.sal-ov)";
    s.textContent =
        "#salShow{position:fixed;inset:0;z-index:2147483000;background:#000;display:flex;"
      + "align-items:center;justify-content:center;font-family:Arial,sans-serif;}"
      + "#salShow .ss-stage{width:min(100vw,calc(100vh * 16 / 9));aspect-ratio:16/9;display:grid;gap:2px;background:#000;}"
      // (dev1218) the overlay layer: laid over the picture of the viewer's video
      // (salOvMount gives it the place and size), see-through, never clicked
      + ".sal-ov{position:absolute;z-index:3;display:grid;gap:2px;pointer-events:none;font-family:Arial,sans-serif;}"
      + W + " .ss-cell{position:relative;overflow:hidden;min-width:0;min-height:0;}"
      + W + " .ss-cell video," + W + " .ss-cell img," + W + " .ss-cell iframe{position:absolute;inset:0;"
      + "width:100%;height:100%;object-fit:cover;border:0;}"
      // (dev1210) the main video fills the stage; rim cells lie over it, see-through
      // while empty.
      + "#salShow .ss-main{z-index:0;background:#000;}"
      + "#salShow .ss-main video{object-fit:contain;background:#000;}"
      + W + " .ss-rim{z-index:1;pointer-events:none;background:transparent;}"
      + W + " .ss-rim.ss-on{background:#0b0f14;box-shadow:0 0 0 1px rgba(0,0,0,0.85);}"
      + W + " .ss-rim.ss-free{overflow:visible;z-index:2;background:transparent;box-shadow:none;}"
      + W + " .ss-free video," + W + " .ss-free img," + W + " .ss-free iframe{inset:0 auto auto 0;object-fit:fill;}"
      + W + " .ss-free .ss-tag{display:none;}"
      // (dev1307) the whole-picture cell of (OverlayAtEnd: UID, 5)
      // (dev1310) under W like the rules above: :is() weighs as much as its
      // heaviest name (#salShow), so a plain ".sal-ov .ss-full" lost to them
      // and the whole picture was cropped to fill instead of fitted.
      + W + " .ss-full{z-index:3;}"
      + W + " .ss-full.ss-on{background:#000;box-shadow:none;}"
      + W + " .ss-full video," + W + " .ss-full img{object-fit:contain;}"
      + W + " .ss-tag{position:absolute;left:4px;top:3px;z-index:2;font:10px monospace;color:rgba(255,255,255,0.4);pointer-events:none;}"
      + W + " .ss-rim:not(.ss-on) .ss-tag{display:none;}"
      + W + " .ss-note{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;"
      + "padding:8%;text-align:center;color:#9ab;font-size:15px;line-height:1.4;}"
      // (dev1329) a text row as an overlay: its pictures stay in the text
      + W + " .ss-cell .sal-ovtxt img{position:static;inset:auto;width:auto;height:auto;max-width:100%;object-fit:contain;}"
      + "#salShow .ss-start{position:absolute;inset:0;z-index:3;display:flex;align-items:center;justify-content:center;"
      + "background:rgba(0,0,0,0.45);cursor:pointer;}"
      + "#salShow .ss-start span{font-size:28px;color:#fff;border:2px solid #fff;border-radius:40px;padding:12px 30px;}"
      + "#salShow .ss-x{position:absolute;right:10px;top:8px;z-index:5;width:34px;height:34px;border-radius:17px;"
      + "border:1px solid rgba(255,255,255,0.5);background:rgba(0,0,0,0.5);color:#fff;font-size:18px;cursor:pointer;}";
    document.head.appendChild(s);
  }

  function ytId(link) {
    var m = /(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/)([\w-]{11})/.exec(String(link || ""));
    return m ? m[1] : "";
  }
  // (dev1211) YouTube in a rim cell never shows its play/pause furniture. A
  // paused, just-loaded or just-rewound YouTube player always draws it, so the
  // dev1209 rewind-at-the-moment could not work. The cell now uses the grid's
  // two-copy player (video.js mountYouTubeClipBuffered, the Ctrl+B "clean"
  // player): a copy only ever comes on screen after it has been PLAYING out of
  // sight for a few seconds, and the loop is a swap to a second such copy.
  //  - it is mounted YT_WARM s before its moment, out of sight;
  //  - at its moment it is shown only once a copy is playing clean (or after
  //    YT_WAIT s, whatever is there), so the cell stays see-through until then;
  //  - the price: a clip is first seen a few seconds in (from its VidRange
  //    start when that is later than the warm-up).
  // YouTube will not start a player under 200 px, so in a smaller cell the
  // player is made 204 px and its edges are cut off by the cell.
  var YT_WARM = 7, YT_WAIT = 8, YT_MIN = 204, ytSeq = 0;
  function ytCmd(frame, func, args) {
    try {
      frame.contentWindow.postMessage(JSON.stringify({ event: "command", func: func, args: args || [] }), "*");
    } catch (_) {}
  }
  function ytMake(cellEl, row, sound, ev) {
    var host = document.createElement("div");
    host.id = "salShowYt" + (++ytSeq);
    var cw0 = Math.max(1, cellEl.clientWidth), ch0 = Math.max(1, cellEl.clientHeight);
    if (ev && ev.free) {
      // (dev1221) "1a-" / "1a- double" on YouTube: a 16:9 player, top-left on
      // the cell's corner, just big enough to cover the cell (times "double").
      var u = Math.max(cw0 / 16, ch0 / 9, YT_MIN / 9) * (ev.scale || 1);
      host.style.cssText = "position:absolute;left:0;top:0;width:" + (100 * 16 * u / cw0).toFixed(2) + "%;height:"
        + (100 * 9 * u / ch0).toFixed(2) + "%;opacity:0;pointer-events:none;background:#000;";
    } else {
    var k = Math.max(1, YT_MIN / cw0, YT_MIN / ch0);
    host.style.cssText = "position:absolute;left:50%;top:50%;width:" + (k * 100).toFixed(2) + "%;height:"
      + (k * 100).toFixed(2) + "%;transform:translate(-50%,-50%);opacity:0;pointer-events:none;background:#000;";
    }
    cellEl.appendChild(host);
    var y = { host: host, sound: !!sound, due: 0, shown: false, front: null };
    try {
      var segs = (window.parseVideoAsset && window.parseVideoAsset(row.VidRange)) || [{ start: 0, dur: 99999 }];
      var pr = window.mountYouTubeClipBuffered(host, row.link, segs, true, "cut", 3.5);
      // dropped again before the player had finished mounting: stop what it then set up
      if (pr && pr.then) pr.then(function () { if (y.dead) { try { window.stopCellVideoLoop(host.id); } catch (_) {} } });
    } catch (_) {}
    return y;
  }
  // The copy that is on screen inside the player = one that is playing clean.
  function ytFront(y) {
    var ls = y.host.querySelectorAll(".sal-buf-layer");
    for (var i = 0; i < ls.length; i++) if (ls[i].style.opacity === "1") return ls[i];
    return null;
  }
  function ytKill(y) {
    if (!y) return;
    y.dead = true;
    try { window.stopCellVideoLoop(y.host.id); } catch (_) {}
    try { y.host.remove(); } catch (_) {}
  }
  // (dev1218) S = whose cells these are: the show's `st`, or the overlay layer
  // of the regular viewer. Both are { cells, shown, cur, warm, events, video },
  // plus muted() where the main video's own mute silences the cells too.
  function ytTick(S, y, cellEl) {
    var front = ytFront(y);
    if (y.due && !y.shown && (front || performance.now() - y.due > YT_WAIT * 1000)) {
      y.shown = true;
      y.host.style.opacity = "1";
      cellEl.classList.add("ss-on");
    }
    var snd = y.sound && !(S.muted && S.muted());
    // sound follows the copy on screen, (dev1218) and the main video's mute
    if (y.shown && front && (snd || y.snd) && (front !== y.front || snd !== y.snd)) {
      y.front = front; y.snd = snd;
      Array.prototype.forEach.call(y.host.querySelectorAll(".sal-buf-layer"), function (l) {
        var f = l.querySelector("iframe");
        if (!f) return;
        if (l === front && snd) { ytCmd(f, "unMute"); ytCmd(f, "setVolume", [100]); }
        else ytCmd(f, "mute");
      });
    }
  }
  function ytPause(y, on) {
    var pl = y && window.seeLearnVideoPlayers && window.seeLearnVideoPlayers[y.host.id];
    if (!pl) return;
    try { if (on) pl.pauseVideo(); else pl.playVideo(); } catch (_) {}
  }

  function rowYt(uid) {
    var row = rowByUid(uid);
    return row ? ytId(row.link) : "";
  }
  // Empties a cell, leaving its name tag and (when given) a warming frame.
  function wipe(el, keep) {
    Array.prototype.slice.call(el.querySelectorAll("video")).forEach(function (v) {
      try { v.pause(); v.removeAttribute("src"); v.load(); } catch (_) {}
    });
    Array.prototype.slice.call(el.children).forEach(function (ch) {
      if (ch !== keep && !(ch.classList && ch.classList.contains("ss-tag"))) ch.remove();
    });
  }
  // (dev1223, dev1227) One plain YouTube iframe for an overlay line, in its
  // place in the cell, starting at second `from` of the clip. hidden = put
  // in out of sight (opacity 0) to play through YouTube's start-up furniture.
  var YT_LEAD = 6;
  function ytPlain(S, el, row, ev, from, hidden) {
    var id = ytId(row.link);
    var node = document.createElement("iframe");
    node.src = "https://www.youtube.com/embed/" + id + "?autoplay=1&controls=0&disablekb=1&fs=0&rel=0"
      + "&modestbranding=1&playsinline=1&iv_load_policy=3&start=" + Math.floor(Math.max(0, from))
      + "&mute=" + ((!ev.sound || (S.muted && S.muted())) ? 1 : 0)
      + (ev.noloop ? "" : "&loop=1&playlist=" + id);
    node.setAttribute("allow", "autoplay; encrypted-media");
    node.style.pointerEvents = "none";
    var cw = Math.max(1, el.clientWidth), ch = Math.max(1, el.clientHeight);
    if (ev.free) {
      // top-left on the cell's corner, 16:9, just covering the cell, times double/triple
      var u = Math.max(cw / 16, ch / 9) * (ev.scale || 1);
      node.style.width = (100 * 16 * u / cw).toFixed(2) + "%";
      node.style.height = (100 * 9 * u / ch).toFixed(2) + "%";
    } else {
      // YouTube will not play under 200 px: oversize, centred, edges cut off
      var k = Math.max(1, YT_MIN / cw, YT_MIN / ch);
      node.style.cssText += "left:50%;top:50%;transform:translate(-50%,-50%);width:"
        + (k * 100).toFixed(2) + "%;height:" + (k * 100).toFixed(2) + "%;";
    }
    if (hidden) node.style.opacity = "0";
    return node;
  }
  // (dev1329) TEXT ROWS AS OVERLAYS (Phil). A row with words in its ftext and
  // no video or picture link shows as a page: white (or the slide's own
  // colours), the whole text scaled to fill the box, as G's text cells do. The
  // box is one fifth of the screen times the line's size; the transparency,
  // fade and travel work on it as on a picture.
  function ovIsText(row) {
    return typeof _gridIsTextRow === "function" && _gridIsTextRow(row) && !!String(row.ftext || "").trim();
  }
  function ovText(row, ev) {
    var wrap = document.createElement("div");
    wrap.className = "sal-ovtxt";
    var size = function () {
      var k = ev.free ? (ev.scale || 1) : 1;
      wrap.style.width = wrap.style.height = (100 * k).toFixed(2) + "%";
    };
    wrap.style.cssText = "position:absolute;left:0;top:0;overflow:hidden;background:#fff;pointer-events:none;border-radius:4px";
    size();
    var inner = document.createElement("div");
    inner.className = "grid-html-thumb";
    inner.style.cssText = "position:absolute;top:0;left:0;width:600px;transform-origin:top left;"
      + "font-family:Arial,sans-serif;color:#222;padding:16px;box-sizing:border-box;";
    var src = typeof _rowFtext === "function" ? _rowFtext(row) : String(row.ftext || "");
    try { inner.innerHTML = typeof renderFtext === "function" ? renderFtext(src) : src; } catch (_) { inner.textContent = src; }
    // nothing in it plays (a video in the text would start in the box)
    Array.prototype.forEach.call(inner.querySelectorAll("video,audio,iframe"), function (m) { m.remove(); });
    try { _ensureGridThumbTableCss(); _gridThumbApplySlideColors(wrap, inner); } catch (_) {}
    wrap.appendChild(inner);
    // the canvas width whose words come out biggest in this box
    var WS = [900, 680, 550, 465, 395, 335, 285, 240];
    var fit = function () {
      if (!wrap.isConnected) return;
      var cw = wrap.clientWidth, ch = wrap.clientHeight;
      if (!cw || !ch) return;
      inner.style.transform = "";
      var best = null;
      WS.forEach(function (w) {
        inner.style.width = w + "px";
        var h = Math.max(1, inner.scrollHeight), sc = Math.min(cw / w, ch / h);
        if (!best || sc > best.s + 1e-6) best = { w: w, h: h, s: sc };
      });
      inner.style.width = best.w + "px";
      inner.style.transform = "scale(" + best.s + ")";
      inner.style.left = Math.max(0, (cw - best.w * best.s) / 2) + "px";
      inner.style.top = Math.max(0, (ch - best.h * best.s) / 2) + "px";
    };
    wrap._salFit = function () { size(); fit(); };   // _salOvTweak: its size changed
    requestAnimationFrame(fit);
    setTimeout(fit, 60);
    setTimeout(fit, 500);   // pictures in the text that came in late
    if (typeof ResizeObserver !== "undefined") { try { new ResizeObserver(fit).observe(wrap); } catch (_) {} }
    return wrap;
  }
  function fillCell(S, cell, ev) {
    var el = S.cells[cell];
    if (S.cur[cell]) { ytKill(S.cur[cell]); S.cur[cell] = null; }
    var w = S.warm[cell];
    wipe(el, w ? w.y.host : null);
    // (dev1210) an empty rim cell is see-through; (dev1211) so is a YouTube
    // cell until it is playing clean — ytTick shows it then.
    el.classList.toggle("ss-on", !!(ev && ev.uid) && !rowYt(ev.uid));
    el.classList.toggle("ss-free", !!(ev && ev.uid && ev.free));   // (dev1216)
    el.style.opacity = (ev && ev.uid && ev.alpha > 0) ? String(1 - ev.alpha / 100) : "";   // (dev1310) transparency25
    if (!ev || !ev.uid) return;
    if (w && w.ev === ev && w.y.simple) {
      // (dev1227) a plain YouTube player that has been playing out of sight
      // for YT_LEAD s: its start-up furniture is gone, show it now
      S.warm[cell] = null;
      w.y.host.style.opacity = "1";
      if (!ev.free) el.classList.add("ss-on");
      return;
    }
    if (w && w.ev === ev) {               // warmed up in advance: its moment has come
      S.cur[cell] = w.y; S.warm[cell] = null;
      w.y.due = performance.now();
      return;
    }
    var row = rowByUid(ev.uid);
    // (dev1310) ev.link = the picture of a named block of the ftext (%p%), no row
    var link = ev.link != null ? String(ev.link) : (row ? String(row.link || "") : "");
    var node;
    if (/\.(mp4|m4v|mov|webm|ogv)([?#]|$)/i.test(link)) {
      node = document.createElement("video");
      // (dev1214) noloop: once, last frame held
      node.src = link; node.loop = !ev.noloop;
      node.muted = !ev.sound || !!(S.muted && S.muted());
      node.playsInline = true;
      node.setAttribute("playsinline", "");
      // (dev1218) reached by a jump while the main video is paused: it waits,
      // and starts with the main video (insetsRun)
      if (!(S.video && S.video.paused)) { var p = node.play(); if (p && p.catch) p.catch(function () {}); }
    } else if (/\.(jpe?g|png|gif|webp|avif|bmp)([?#]|$)/i.test(link) || /^data:image\//i.test(link)) {
      node = document.createElement("img");
      node.src = link; node.alt = "";
    } else if (ev.vname) {
      node = document.createElement("div");
      node.className = "ss-note";
      node.textContent = "There is no picture named " + ev.vname + " in this text";
    } else if (row && !ytId(link) && ovIsText(row)) {
      node = ovText(row, ev);   // (dev1329) a TEXT row: its words, the whole text fitted into the box
    } else if (ytId(link) && S.simpleYt) {
      // (dev1223) Overlay lines in V: no warm-up, no two-copy player. One plain
      // YouTube player is put in at the line's moment, in its place, starting
      // at the right frame: the clip's VidRange start (else 0) plus however far
      // into the line the main video already is. YouTube may show its own
      // start-up furniture for a moment; that is the price of simple.
      // (dev1227) …reached by a jump into the line: no time to warm up, so
      // YouTube's furniture shows for a moment. From the start of the video
      // it was warmed up YT_LEAD s ahead instead (syncCells).
      var segs0 = (window.parseVideoAsset && window.parseVideoAsset(row.VidRange)) || null;
      var from = (segs0 && segs0[0] && +segs0[0].start) || 0;
      if (S.video) from += Math.max(0, S.video.currentTime - ev.t0);
      node = ytPlain(S, el, row, ev, from);
      if (!ev.free) el.classList.add("ss-on");
    } else if (ytId(link)) {
      S.cur[cell] = ytMake(el, row, ev.sound, ev);   // not warmed (a jump): it appears once playing clean
      S.cur[cell].due = performance.now();
      return;
    } else {
      node = document.createElement("div");
      node.className = "ss-note";
      node.textContent = row ? ("UID " + ev.uid + " cannot play in a small cell yet") : ("UID " + ev.uid + " is not in T");
    }
    // (dev1216) "2d-": the cell is only the anchor. The picture keeps its own
    // shape, its top-left corner on the cell's, just big enough to cover the
    // cell, and whatever is wider or taller than the cell runs on past it.
    if (ev.free && (node.tagName === "IMG" || node.tagName === "VIDEO")) {
      var tries = 0;
      var fit = function () {
        var w = node.naturalWidth || node.videoWidth, h = node.naturalHeight || node.videoHeight;
        var cw = el.clientWidth, ch = el.clientHeight;
        // (dev1221) not ready yet (cell not laid out, picture not in): try again
        // next frame rather than leaving it at cell size, which hid "double"
        if (!w || !h || !cw || !ch) { if (++tries < 120 && node.isConnected) requestAnimationFrame(fit); return; }
        var k = Math.max(cw / w, ch / h) * (ev.scale || 1);   // (dev1217) "double size"
        node.style.width = (100 * w * k / cw).toFixed(2) + "%";
        node.style.height = (100 * h * k / ch).toFixed(2) + "%";
      };
      node.addEventListener("load", fit);
      node.addEventListener("loadedmetadata", fit);
      node._salFit = fit;   // (dev1310) again when its size changes while it is up (_salOvTweak)
    }
    el.appendChild(node);
  }

  // Puts in every cell of S what belongs there at second t of the main video.
  // canWarm = a YouTube clip due within YT_WARM s may start out of sight now.
  function syncCells(S, t, canWarm) {
    Object.keys(S.cells).forEach(function (cell) {
      var list = S.events[cell] || [], want = null, next = null;
      for (var i = 0; i < list.length; i++) {
        if (list[i].t0 <= t && t < list[i].t1) want = list[i];
        else if (!next && list[i].t0 > t && list[i].t0 - t <= (S.ytWarm || YT_WARM) && list[i].uid && rowYt(list[i].uid)) next = list[i];
      }
      var w = S.warm[cell];
      if (w && w.ev !== want && w.ev !== next) { ytKill(w.y); S.warm[cell] = null; w = null; }
      if (next && !w && canWarm) {
        if (S.simpleYt) {
          // (dev1227) the plain player goes in YT_LEAD s early, out of sight,
          // from YT_LEAD s before the clip's start (0 at the earliest)
          var nrow = rowByUid(next.uid), nsegs = (window.parseVideoAsset && window.parseVideoAsset(nrow.VidRange)) || null;
          var nfrom = ((nsegs && nsegs[0] && +nsegs[0].start) || 0) - (next.t0 - t);
          var fr = ytPlain(S, S.cells[cell], nrow, next, nfrom, true);
          S.cells[cell].appendChild(fr);
          S.warm[cell] = { ev: next, y: { host: fr, simple: true } };
        } else S.warm[cell] = { ev: next, y: ytMake(S.cells[cell], rowByUid(next.uid), next.sound, next) };
      }
      if (S.shown[cell] !== want) {
        S.shown[cell] = want;
        fillCell(S, cell, want);
      }
      // (dev1311) fade: in over its first seconds, out over its last (only an
      // overlay line of the viewer carries one; a show's cells have none)
      // (dev1322) how far along a line that travels is (0 at From, 1 at To)
      var M = want && want.mv, q = 0;
      if (M) { var sp = M.t1 - M.t0; q = sp > 0 ? Math.max(0, Math.min(1, (t - M.t0) / sp)) : 0; }
      // (dev1323) …its transparency goes from the start's to the end's
      if (want && want.uid && (want.fade > 0 || M)) {
        // (dev1317) a video standing still shows it whole: G and a click on a
        // time land ON its first frame, where the fade would still be at 0
        var fk = (canWarm && want.fade > 0) ? Math.min(1, (t - want.t0) / want.fade, (want.t1 - t) / want.fade) : 1;
        var fa = M ? M.a0 + (M.a1 - M.a0) * q : (want.alpha > 0 ? want.alpha : 0);
        var fo = (1 - (fa > 0 ? fa : 0) / 100) * (fk > 0 ? fk : 0);
        var fs = fo >= 0.999 ? "" : String(Math.round(fo * 1000) / 1000);
        if (S.cells[cell].style.opacity !== fs) S.cells[cell].style.opacity = fs;
      }
      // (dev1322) a line that travels: ONE transform a frame moves its box from
      // where it starts to where it ends and sizes it (the box is laid out at
      // its largest, so this only ever makes it smaller). Never left / top /
      // width per frame: that would lay the page out again every frame.
      var ce = S.cells[cell];
      if (want && M && S.layer) {
        var lw = S.layer.clientWidth, lh = S.layer.clientHeight;
        var tf = "translate(" + ((M.x1 - M.x0) * q * lw / 100).toFixed(1) + "px," + ((M.y1 - M.y0) * q * lh / 100).toFixed(1)
          + "px) scale(" + ((M.s0 + (M.s1 - M.s0) * q) / (M.big || 1)).toFixed(4) + ")";
        if (ce._salTf !== tf) { ce._salTf = tf; ce.style.transformOrigin = "0 0"; ce.style.transform = tf; }
      } else if (ce._salTf) { ce._salTf = ""; ce.style.transform = ""; }
      if (S.cur[cell]) ytTick(S, S.cur[cell], S.cells[cell]);
    });
  }
  // Clips in the cells stop and go with the main video. One that has played to
  // its end ("noloop") stays on its last frame. ytToo = YouTube cells as well.
  function insetsRun(S, fn, ytToo) {
    Object.keys(S.cells).forEach(function (k) {
      var rv = S.cells[k].querySelector("video");
      if (rv && !(fn === "play" && rv.ended)) {
        try { var q = rv[fn](); if (q && q.catch) q.catch(function () {}); } catch (_) {}
      }
      if (ytToo) ytPause(S.cur[k], fn === "pause");
    });
  }
  // Empties every cell and stops whatever was warming up for one.
  function emptyCells(S) {
    Object.keys(S.cells).forEach(function (c) {
      if (S.warm[c]) { ytKill(S.warm[c].y); S.warm[c] = null; }
      S.shown[c] = null;
      fillCell(S, c, null);
    });
  }
  // The N×N cells, see-through while empty. tags = each wears its name ("1d").
  function mkCells(parent, n, tags) {
    var cells = {};
    for (var r = 1; r <= n; r++) for (var c = 1; c <= n; c++) {
      var el = document.createElement("div");
      el.className = "ss-cell ss-rim";
      el.style.gridRow = String(r); el.style.gridColumn = String(c);
      if (tags) {
        var tag = document.createElement("span");
        tag.className = "ss-tag"; tag.textContent = cellName(r, c);
        el.appendChild(tag);
      }
      parent.appendChild(el);
      cells[cellName(r, c)] = el;
    }
    return cells;
  }
  function sync() {
    if (!st) return;
    syncCells(st, (st.video && st.started) ? st.video.currentTime : -0.5, st.started);
  }
  function loop() {
    if (!st) return;
    sync();
    st.raf = requestAnimationFrame(loop);
  }

  // (dev1211) Full screen under whichever name the browser has for it (older
  // Safari: webkit…). Every browser allows it only from a click or a key press,
  // never by itself on load; iPhone Safari has none for a page at all.
  function fsEl() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsOn(el) {
    try {
      if (fsEl()) return;
      var f = el.requestFullscreen || el.webkitRequestFullscreen || el.webkitRequestFullScreen;
      var p = f && f.call(el);
      if (p && p.catch) p.catch(function () {});
    } catch (_) {}
  }
  function fsOff(el) {
    try {
      if (fsEl() !== el) return;
      var f = document.exitFullscreen || document.webkitExitFullscreen;
      var p = f && f.call(document);
      if (p && p.catch) p.catch(function () {});
    } catch (_) {}
  }

  function close() {
    if (!st) return;
    fsOff(st.root);
    cancelAnimationFrame(st.raf);
    window.removeEventListener("keydown", onKey, true);
    try { if (st.video) { st.video.pause(); st.video.removeAttribute("src"); st.video.load(); } } catch (_) {}
    emptyCells(st);
    st.root.remove();
    st = null;
  }
  function onKey(e) {
    if (!st) return;
    if (e.ctrlKey || e.metaKey || e.key === "F5" || e.key === "F12") return;   // reload etc. still work
    if (e.key === "Escape") close();
    else if ((e.key === " " || e.key === "Enter") && st.startEl && st.startEl.isConnected) st.startEl.click();
    else if (e.key === " " && st.video) { if (st.video.paused) st.video.play(); else st.video.pause(); }
    else if (e.key === "ArrowLeft" && st.video) st.video.currentTime = Math.max(0, st.video.currentTime - 3);
    else if (e.key === "ArrowRight" && st.video) st.video.currentTime = st.video.currentTime + 3;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  function parseTimes(s) {
    return String(s || "").split(",").map(function (x) {
      var m = /^\s*([\d.]+)\s*-\s*([\d.]+)\s*$/.exec(x);
      return m ? [parseFloat(m[1]), parseFloat(m[2])] : null;
    }).filter(Boolean);
  }
  // Where the video and the line times come from: the row itself, else (dev
  // machine only) the generator's show_local.json.
  async function findMedia(row) {
    var times = parseTimes(row.sstimes);
    if (times.length && String(row.link || "").trim()) return { src: String(row.link).trim(), times: times };
    var local = (typeof window._salIsLocalHost === "function") && window._salIsLocalHost();
    if (!local) return null;
    try {
      var r = await fetch("show_local.json?t=" + Date.now(), { cache: "no-store" });
      if (!r.ok) return null;
      var j = (await r.json())[String(row.UID)];
      if (!j || !j.file) return null;
      return { src: "http://127.0.0.1:8081/localfile?p=" + encodeURIComponent(j.file) + "&t=" + Date.now(), times: j.times || [] };
    } catch (_) { return null; }
  }

  window.salShowOpen = async function (uid) {
    var row = rowByUid(uid);
    var script = row ? parseScript(row.ftext, isPres(row) ? 5 : 0) : null;
    if (!script) {
      if (typeof _gridToast === "function") _gridToast("UID " + uid + " is not a presentation (ltype p, or text starting 5*, 4* or 3*)", 2500);
      return false;
    }
    if (st) close();
    css();
    var n = script.n;
    var root = document.createElement("div");
    root.id = "salShow";
    var stage = document.createElement("div");
    stage.className = "ss-stage";
    stage.style.gridTemplateColumns = "repeat(" + n + ",1fr)";
    stage.style.gridTemplateRows = "repeat(" + n + ",1fr)";
    var main = document.createElement("div");
    main.className = "ss-cell ss-main";
    main.style.gridRow = "1 / -1"; main.style.gridColumn = "1 / -1";   // (dev1210) the whole screen
    stage.appendChild(main);
    var cells = mkCells(stage, n, true);   // (dev1215) all cells, see-through while empty
    var x = document.createElement("button");
    x.className = "ss-x"; x.textContent = "✕"; x.title = "Close (Esc)";
    x.addEventListener("click", close);
    root.appendChild(stage); root.appendChild(x);
    document.body.appendChild(root);
    st = { root: root, cells: cells, shown: {}, cur: {}, warm: {}, events: {}, video: null, started: false, raf: 0 };
    window.addEventListener("keydown", onKey, true);

    var media = await findMedia(row);
    if (!st || st.root !== root) return true;   // closed while waiting
    if (!media) {
      var note = document.createElement("div");
      note.className = "ss-note";
      note.textContent = "No video has been made for show " + uid + " yet.";
      main.appendChild(note);
      st.events = buildEvents(script, []);
      sync();
      return true;
    }
    st.events = buildEvents(script, media.times);
    var v = document.createElement("video");
    // (dev1211) no control bar: a presentation just plays (Space and the arrow
    // keys still pause and jump 3 s, for working on it)
    v.src = media.src; v.controls = false; v.playsInline = true; v.preload = "auto";
    v.disablePictureInPicture = true;
    v.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    v.setAttribute("playsinline", "");
    main.appendChild(v);
    st.video = v;
    var start = document.createElement("div");
    start.className = "ss-start";
    start.innerHTML = "<span>▶ Start</span>";
    st.startEl = start;
    start.addEventListener("click", function () {
      start.remove();
      st.started = true;
      fsOn(root);   // (dev1210) the whole screen, not just the browser window (Esc leaves it)
      var p = v.play(); if (p && p.catch) p.catch(function () {});
    });
    main.appendChild(start);
    // Rim videos stop and go with the main video.
    var rim = function (fn) { if (st) insetsRun(st, fn, true); };
    v.addEventListener("play", function () {
      if (!st) return;
      st.started = true;
      if (start.isConnected) start.remove();
      rim("play");
    });
    v.addEventListener("pause", function () { if (!v.ended) rim("pause"); });
    loop();
    return true;
  };

  // ── (dev1218) OVERLAY LINES in the regular viewer (V) ─────────────────────
  // The line form is at the head of this section. vp.js calls
  // salOvMount(host, video, row) when it has put a video FILE in V, and
  // salOvClose() when V closes. A row whose ftext holds no overlay line
  // gets nothing at all: no layer, no timer.
  //  - The layer is a child of the viewer's host (#grid-fs-video), laid exactly
  //    over the picture. The viewer's hold-to-enlarge moves and scales the
  //    HOST, so the cells grow, pan and reset with the picture and need no
  //    zoom code of their own.
  //  - Everything follows the video's currentTime, so a pause, a scrub and the
  //    loop of a cut keep the cells in step.
  //  - When the video pauses (enlarging past 1.05× pauses it, vp.js
  //    _vpZoomStopPlayback), clips in the cells pause with it. A YouTube cell
  //    plays on: a paused YouTube player draws its symbols.
  var OV_N = 5;
  // (dev1310) In place of the row number a line may name a picture kept in the
  // same ftext: (%p% 1a- 53.9-60.4) shows the picture of the block
  //   [p
  //   (a pasted picture, or the address of one)
  //   ]
  // (grid.js VIDEO COMMANDS reads those blocks: _salVcPics). More words a line
  // may carry, each a word with its number:
  //   x31.5 y12        where the top-left corner goes, in % of the screen across
  //                    and down (both are needed). The cell stays in the line,
  //                    but the box, still one cell in size, sits there instead.
  //   size130          130 % of the usual size, for a whole-picture line ("1a-").
  //                    double = size200, triple = size300.
  //   transparency25   25 % see-through; 0 = solid.
  //   fade0.5          (dev1311) half a second to fade in when it comes up and
  //                    out when it goes. Not said = 0.1 s; fade0 = none.
  var OV_FADE = 0.1;
  var OV_FADE_RE = /(^|[\s,])fade\s*[=:]?\s*(\d+(?:\.\d+)?)s?(?=[\s,]|$)/i;
  // (dev1316) The cell is no longer needed: (2842 x0 y0 double 32.6-45) = the
  // whole picture in a box of one cell's size (times its size word) with its
  // top-left corner at x y. Without a cell both x and y must be there.
  var OV_LINE_RE = /\(\s*(\d[\w-]*|%\s*[a-z]\w*\s*%)\s+(?:([1-9])([a-z])(-?)\s+)?([^()]*)\)/gi;
  var OV_X_RE = /(^|[\s,])x\s*[=:]?\s*(\d+(?:\.\d+)?)%?(?=[\s,]|$)/i;
  var OV_Y_RE = /(^|[\s,])y\s*[=:]?\s*(\d+(?:\.\d+)?)%?(?=[\s,]|$)/i;
  var OV_SIZE_RE = /(^|[\s,])size\s*[=:]?\s*(\d+(?:\.\d+)?)%?(?=[\s,]|$)/i;
  var OV_CLEAR_RE = /(^|[\s,])(?:transparen\w*?|clear|see-?through)\s*[=:]?\s*(\d+(?:\.\d+)?)%?(?=[\s,]|$)/i;
  // The words of a line → { x, y (null = in its cell), scale (0 = not said),
  // alpha (0-100), rest = the words without those }.
  function ovOpts(s) {
    var o = { x: null, y: null, scale: 0, alpha: 0, fade: null, rest: String(s).replace(/\{[^{}]*\}/g, " ") };
    var take = function (re) {
      var m = re.exec(o.rest);
      if (!m) return null;
      o.rest = o.rest.slice(0, m.index) + m[1] + " " + o.rest.slice(m.index + m[0].length);
      return parseFloat(m[2]);
    };
    var fd = take(OV_FADE_RE);                                       // (dev1311) null = not said
    var a = take(OV_CLEAR_RE), z = take(OV_SIZE_RE), x = take(OV_X_RE), y = take(OV_Y_RE);
    if (fd != null && isFinite(fd)) o.fade = Math.max(0, Math.min(30, fd));
    if (a != null) o.alpha = Math.max(0, Math.min(100, a));
    if (z != null && z > 0) o.scale = Math.max(0.1, Math.min(10, z / 100));
    if (x != null && y != null) { o.x = Math.min(100, x); o.y = Math.min(100, y); }
    return o;
  }
  // (dev1322) TRAVEL: (2873 x0 y0 size80 10.7-20.1 to x60 y20 size150) = it
  // starts at x0 y0 at 80 % and goes in a straight line, at an even speed, to
  // x60 y20 at 150 % by 20.1 s. After "to": how it ends (x, y, size and
  // (dev1323) transparency; one not said = as at the start). s = the words of
  // a line without its time → { s: the words without the end ones, end:
  // { x, y, scale, alpha } or null }.
  var OV_TO_RE = /(^|[\s,])to(?=[\s,]|$)/i;
  function ovTo(s) {
    s = String(s).replace(/\{[^{}]*\}/g, " ");
    var m = OV_TO_RE.exec(s);
    if (!m) return { s: s, end: null };
    var tail = s.slice(m.index + m[0].length), e = { x: null, y: null, scale: 0, alpha: null };
    var take = function (re) {
      var k = re.exec(tail);
      if (!k) return null;
      tail = tail.slice(0, k.index) + k[1] + " " + tail.slice(k.index + k[0].length);
      return parseFloat(k[2]);
    };
    var a = take(OV_CLEAR_RE), z = take(OV_SIZE_RE), x = take(OV_X_RE), y = take(OV_Y_RE);
    if (z == null) {
      var dm = /(^|[\s,])(double|2x|triple|3x)(?=[\s,]|$)/i.exec(tail);
      if (dm) { z = /^(double|2x)$/i.test(dm[2]) ? 200 : 300; tail = tail.slice(0, dm.index) + dm[1] + " " + tail.slice(dm.index + dm[0].length); }
    }
    if (x != null) e.x = Math.min(100, x);
    if (y != null) e.y = Math.min(100, y);
    if (z != null && z > 0) e.scale = Math.max(0.1, Math.min(10, z / 100));
    if (a != null) e.alpha = Math.max(0, Math.min(100, a));
    return { s: s.slice(0, m.index) + m[1] + " " + tail, end: (e.x != null || e.y != null || e.scale || e.alpha != null) ? e : null };
  }
  // A box of one cell's size with its top-left corner at x % / y % of the layer.
  function ovAt(el, x, y) {
    var side = "calc(" + (100 / OV_N) + "% - " + (2 * (OV_N - 1) / OV_N) + "px)";
    el.style.position = "absolute";
    el.style.left = x + "%"; el.style.top = y + "%";
    el.style.width = side; el.style.height = side;
  }
  // 32.5-36.6; also 1:02-1:10, "to", and the dashes an editor may put for "-"
  var OV_TIME_RE = /(?:^|\s)((?:\d+:)?\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*((?:\d+:)?\d+(?:\.\d+)?)(?=\s|$)/i;
  // (dev1307) (OverlayAtEnd: 2873, 5) = row 2873 from 5 s before the END of
  // the video, staying up until it plays again. With no cell it takes the whole
  // picture; a cell and the words of an overlay line may follow the row number:
  // (OverlayAtEnd: 2873 4e- double, 6.5). Words in { } are notes to yourself.
  // A line whose first word is not a row number (the "xxxx" template) is left alone.
  // (dev1309) A { note } inside it may hold brackets of its own.
  var OV_END_RE = /\(\s*overlay\s*at\s*end\s*:\s*((?:\{[^{}]*\}|[^(){}])*)\)/gi;
  var ovCache = new Map();
  function ovSecs(s) {
    var p = String(s).split(":");
    return p.length > 1 ? parseInt(p[0], 10) * 60 + parseFloat(p[1]) : parseFloat(p[0]);
  }
  // ftext → [{ uid, cell, free, scale, t0, t1, sound, noloop, src }], [] when it
  // holds no overlay line. src = the line as written. A bracket without a UID,
  // a cell of the 5×5 grid and a from-to in seconds is not an overlay line, so
  // "(filmed 2019)" in a description is left alone.
  // (dev1308) The reading itself works on plain words (ovScan), so the command
  // builder at the end of this file can read one line of an editor the same
  // way. Each hit also says where it sits (idx, len), the times as typed (ts),
  // and whether a ";" right in front of it on the same line switches it off
  // (off; sidx = where that ";" is). ovParse leaves the switched-off ones out.
  // (dev1350) THE ONE-LINE LAYOUT (Phil, 12-12: "the first character is always
  // the frame, next the type of overlay, and next the referent … one line
  // each is better"). A command is a line of its own in the video's ftext:
  //
  //   when         type       referent, then its words
  //   start        popup      %a%                      the named text a, before the video starts
  //   f41          quiz       3303.3                   question [3] of question row 3303
  //   f321-602     overlay    %q% x0 y0 to x19.5 y0    a picture of this text, or a row number,
  //                                                    laid over those frames
  //   f3135        textarrow  pause1 | arrow … | message …    the video waits there
  //   f3687-3860   textarrow  | text …                        …or plays on meanwhile
  //   end-99       overlay    %x% transparency80       from 99 frames before the end
  //   end          choices    Repeat, End, Explain 3266
  //   start        lock       overlay                  (or quiz) what viewers get to see
  //
  // f3126.1 quiz 3307.1, f3126.2 quiz 3307.2 = two questions on one frame, in
  // the order they are asked (dev1352; no number = the order of the lines).
  //
  // Frames count from 0, 30 to a second unless said (f642-1204/60). f321-602
  // = from frame 321 to frame 602, BOTH shown. A question and a TextArrow that
  // waits stop on the middle of their frame, so the picture there is never in
  // doubt. The words after the referent are those of the older lines; ";" in
  // front switches a line off; { } is a note. The older lines, "(3272 x0 y0
  // 32.6-36.9 muted)", "(Ask 8.6 3303.4)" and so on, are still read.
  //
  // start popup, end choices and "end-99 overlay %x%" are read further down
  // (VIDEO COMMANDS), the rest here.
  //
  // (dev1354) A PICTURE OR A TEXT PAGE has no frames. Its commands say f0000 in
  // place of one (exactly four zeros), and its questions are numbered in the
  // order they are asked, the first one too (Phil: "0000.nn, no more than 99"):
  //   f0000.01  quiz       3307.5
  //   f0000.02  quiz       3307.6
  //   f0000     overlay    3272 x0 y0 size150       there as long as the page is
  //   f0000     textarrow  | arrow … | text …       the same
  var NL_FPS = 30, NL_STILL = 99999999;   // (dev1354) "as long as the page is", in seconds
  var NL_ANY = /overlay|text\s*arrow|quiz|popup|choices|lock/i;
  var NL_RE = /^(;\s*)?(?:(start)|(end)(?:\s*(?:-|–|—)\s*f?(\d+)(?:\/(\d+(?:\.\d+)?))?)?|f\s?(\d+)(?:\.(\d{1,2}))?(?:\s*(?:-|–|—|to)\s*f?(\d+))?(?:\/(\d+(?:\.\d+)?))?)\s+(overlay|text\s*arrow|quiz|popup|choices|lock)\b\s*:?\s*(.*)$/i;
  var NL_REF = /^(?:\[\s*)?(?:UID\s*)?(\d[\w-]*|%\s*[a-z]\w*\s*%)(?:\s*\])?(?=\s|$)\s*(.*)$/i;
  var NL_FITS = { start: /^(popup|lock)$/, end: /^(overlay|choices)$/, at: /^(quiz|textarrow)$/, span: /^(overlay|textarrow)$/, still: /^(overlay|quiz|textarrow)$/ };
  // One line → { off, semi (how long its ";" is), when: 'start' | 'end' | 'at'
  // (one frame) | 'span' (from-to), f0, f1, fe (frames before the end), fps,
  // said ("f321-602"), type, body (what follows the type), fits (this type can
  // come with that when) }, or null: not a line of this layout.
  function nlSplit(line) {
    var t = String(line == null ? "" : line).replace(/\s+/g, " ").trim(), m = NL_RE.exec(t);
    if (!m) return null;
    var N = { off: !!m[1], semi: (m[1] || "").length, when: m[2] ? "start" : (m[3] ? "end" : (m[8] != null ? "span" : "at")),
      f0: m[6] != null ? +m[6] : null, f1: m[8] != null ? +m[8] : null, fe: m[3] ? (m[4] != null ? +m[4] : null) : null,
      fps: NL_FPS, type: m[10].replace(/\s+/g, "").toLowerCase(), body: m[11].trim(), src: t.slice((m[1] || "").length) };
    N.ord = N.type === "quiz" && +m[7] > 0 ? +m[7] : null;   // (dev1352) f3126.2
    var r = +(m[9] || m[5] || 0);
    if (r > 1 && r < 1000) N.fps = r;
    N.still = N.when === "at" && m[6] === "0000";            // (dev1354)
    if (N.still) N.fps = NL_FPS;
    N.said = nlSay(N);
    N.fits = NL_FITS[N.still ? "still" : N.when].test(N.type);
    return N;
  }
  function nlNn(n) { return "." + (n < 10 ? "0" : "") + n; }   // (dev1354) .01 … .99
  // The "when" of a line as it is written
  function nlSay(N) {
    var r = N.fps && N.fps !== NL_FPS ? "/" + N.fps : "";
    if (N.when === "start") return "start";
    if (N.when === "end") return "end" + (N.fe != null ? "-" + N.fe + r : "");
    if (N.still) return "f0000" + (N.ord ? nlNn(N.ord) : "");   // (dev1354)
    return "f" + N.f0 + (N.ord ? "." + N.ord : "") + (N.when === "span" ? "-" + N.f1 : "") + r;
  }
  // (dev1352) SEVERAL QUESTIONS ON ONE FRAME: f3126.1, f3126.2 … say which is
  // asked first. A = things in the order they stand in the text, ord(x) = the
  // number said (none = the places left over, in that order). → in asking order.
  function nlOrder(A, ord) {
    var out = [], said = A.filter(function (x) { return ord(x) > 0; });
    said.map(function (x, i) { return { x: x, i: i }; })
      .sort(function (a, b) { return ord(a.x) - ord(b.x) || a.i - b.i; })
      .forEach(function (a) { var k = ord(a.x) - 1; while (out[k]) k++; out[k] = a.x; });
    var k = 0;
    A.forEach(function (x) { if (ord(x) > 0) return; while (out[k]) k++; out[k] = x; });
    return out.filter(Boolean);
  }
  // the line s with the number n after its frame (n = 0: without one)
  function nlNumber(s, n) { return String(s).replace(/^(\s*f\s?\d+)(?:\.\d{1,2})?/i, function (m, f) { return f + (!n ? "" : /\D0000$/.test(f) ? nlNn(n) : "." + n); }); }   // (dev1354) f0000.01
  // Frames → seconds. from = where frame f begins; to = where the one after
  // the last begins (both a hair early, never late: a frame on the screen says
  // its own start as the time). mid = the middle of frame f.
  function nlFrom(f, fps) { return Math.floor(f / (fps || NL_FPS) * 1e5 + 1e-3) / 1e5; }
  function nlMid(f, fps) { return Math.round((f + 0.5) / (fps || NL_FPS) * 1e4) / 1e4; }
  // …and seconds → frames: the frame showing at t (an older line's From, a
  // single spot), and the last frame shown before t (an older line's To).
  function nlFrAt(t, fps) { return Math.max(0, Math.floor(t * (fps || NL_FPS) + 0.01)); }
  function nlFrLast(t, fps) { return Math.max(0, Math.ceil(t * (fps || NL_FPS) - 0.001) - 1); }
  // A line of this layout as a hit of ovScan, or null (not one of those read
  // here, or not complete). It goes through the same reading as the older lines.
  function nlHit(N) {
    var h = null, m, rest, c, k, add = "";
    if (!N || !N.fits) return null;
    if (N.type === "overlay") {
      m = NL_REF.exec(N.body.replace(/\{[^{}]*\}/g, " ").replace(/\s+/g, " ").trim());
      if (!m || (N.when === "span" && !(N.f1 >= N.f0))) return null;
      rest = m[2]; c = /^[1-9][a-z]-?(?=\s|$)/i.exec(rest);          // a cell may still follow the row number
      if (c) rest = rest.slice(c[0].length).trim();
      if (N.when === "end") {
        if (m[1].charAt(0) === "%") return null;                      // a named text: VIDEO COMMANDS
        h = ovScan("(OverlayAtEnd: " + m[1] + " " + (c ? c[0] + " " : "") + rest + " 5)")[0];
        if (h) h.fromEnd = (N.fe != null ? N.fe : 5 * N.fps) / N.fps;
      } else {
        if (!c) {                                                     // no place said: the top left corner
          k = OV_TO_RE.exec(rest); k = k ? rest.slice(0, k.index) : rest;
          add = (OV_X_RE.test(k) ? "" : "x0 ") + (OV_Y_RE.test(k) ? "" : "y0 ");
        }
        if (N.still) {                                                // (dev1354) it stays where it is
          k = OV_TO_RE.exec(rest); if (k) rest = rest.slice(0, k.index);
          h = ovScan("(" + m[1] + " " + (c ? c[0] + " " : "") + "0-" + NL_STILL + " " + add + rest + ")")[0];
        } else
        h = ovScan("(" + m[1] + " " + (c ? c[0] + " " : "") + nlFrom(N.f0, N.fps) + "-" + nlFrom(N.f1 + 1, N.fps) + " " + add + rest + ")")[0];
      }
    } else if (N.type === "textarrow" || N.type === "quiz") {
      if (N.when === "span" && !(N.f1 >= N.f0)) return null;
      var ask = N.type === "quiz", pz = pzRead((N.when === "span" ? nlFrom(N.f0, N.fps) + "-" + nlFrom(N.f1 + 1, N.fps) : N.still && !ask ? "0-" + NL_STILL : nlMid(N.f0, N.fps)) + " "
        + (N.still && !ask ? N.body.replace(/^pause\s*\d*(?:\.\d+)?\s*/i, "") : N.body), true, ask);   // (dev1354) a still does not wait
      if (pz) h = pzHit(pz, true);
    }
    if (!h) return null;
    h.nl = true; h.when = N.said; h.ord = N.ord; h.f0 = N.f0; h.f1 = N.f1; h.fe = N.when === "end" ? (N.fe != null ? N.fe : Math.round(5 * N.fps)) : null; h.fps = N.fps;
    h.src = N.src;
    if (N.still) h.still = true;   // (dev1354)
    return h;
  }
  // The lines of this layout in txt, put into out; → txt with those lines
  // blanked (the same length), for the older reading that follows.
  function nlTake(txt, out) {
    if (!NL_ANY.test(txt)) return txt;
    var at = 0;
    return txt.split("\n").map(function (l) {
      var i = at, N = nlSplit(l), h = nlHit(N);
      at += l.length + 1;
      if (!h) return l;
      var lead = l.search(/\S/), b = lead + (N.off ? /^;\s*/.exec(l.slice(lead))[0].length : 0);
      h.sidx = i + lead; h.idx = i + b; h.len = l.replace(/\s+$/, "").length - b; h.off = N.off;
      out.push(h);
      return new Array(l.length + 1).join(" ");
    }).join("\n");
  }
  // What is wrong with a line of this layout that was not read, in words.
  function nlWhy(N) {
    if (N.type === "overlay") {
      if ((N.when === "at" && !N.still) || N.when === "start") return "an overlay needs its first and last frame, like f321-602";
      if (N.when === "span" && !(N.f1 >= N.f0)) return "the last frame has to come after the first one";
      if (!NL_REF.test(N.body)) return 'after "overlay" comes a row number or the name of a picture, like 3272 or %q%';
      return "no brackets in this line, please";
    }
    if (N.type === "quiz") return N.when === "at" ? "after \"quiz\" comes a question of a question row, like 3307.4" : "a question is asked on one frame, like f258 quiz 3303.4";
    if (N.type === "textarrow") {
      if (N.when === "span" && !(N.f1 >= N.f0)) return "the last frame has to come after the first one";
      return N.when === "at" || N.when === "span" ? "like f3135 textarrow pause4 | text 10,80 Look here, or f3687-3860 textarrow | …" : "a TextArrow needs a frame, like f3135";
    }
    if (N.type === "popup") return N.when === "start" ? "the name of the text comes first, between % signs, then its place, like start popup %a% top" : "it has to be: start popup %a%";
    if (N.type === "choices") return N.when === "end" ? "no button understood" : "it has to be: end choices Repeat, End";
    return "it has to be: start lock overlay, or start lock quiz";
  }
  window._salNl = { split: nlSplit, say: nlSay, why: nlWhy, from: nlFrom, mid: nlMid, frAt: nlFrAt, frLast: nlFrLast, fps: NL_FPS, any: NL_ANY, order: nlOrder, number: nlNumber, nn: nlNn, forever: NL_STILL };
  // What pzRead gave, as a hit of ovScan (its place in the text is the caller's)
  function pzHit(pz, ta) {
    return { pause: true, ta: ta, ask: !!pz.ask, once: !!pz.once, ref: pz.ref || null,   // (dev1343) (dev1344) ref
      tries: pz.tries != null ? pz.tries : null,   // (dev1348)
      say: pz.say || null,                                                               // (dev1346)
      t0: pz.t0, dur: pz.dur, t1: pz.t1, ts: pz.ts, items: pz.items, msg: pz.msg };
  }
  function ovScan(txt) {
    var out = [], m;
    txt = nlTake(txt, out);                                            // (dev1350)
    var semi = function (i) {
      var k = /;[^\S\n]*$/.exec(txt.slice(0, i));
      return k ? k.index : -1;
    };
    OV_LINE_RE.lastIndex = 0;
    while ((m = OV_LINE_RE.exec(txt))) {
      var tm = OV_TIME_RE.exec(m[5]);
      if (!tm || (m[2] && (+m[2] > OV_N || m[3].toLowerCase().charCodeAt(0) - 96 > OV_N))) continue;
      var t0 = ovSecs(tm[1]), t1 = ovSecs(tm[2]);
      if (!(t1 > t0)) continue;
      var tw = ovTo(m[5].replace(tm[0], " "));                       // (dev1322) "to …" = where it ends
      var po = ovOpts(tw.s);                                         // (dev1310) x, y, size, transparency
      if (!m[2] && po.x == null) continue;                           // (dev1316) no cell: a Location is a must
      var cellLess = !m[2];
      var words = po.rest.toLowerCase().split(/\s+/);
      var has = function (re) { return words.some(function (w) { return re.test(w); }); };
      var s0 = semi(m.index);
      var vn = m[1].charAt(0) === "%" ? m[1].replace(/[%\s]/g, "").toLowerCase() : "";   // (dev1310) %p%
      var sc0 = po.scale || (has(/^(double|2x)$/) ? 2 : (has(/^(triple|3x)$/) ? 3 : 1));
      // (dev1322) travel needs a place to start from (x y); an end the same as the start is none
      var to = null;
      if (tw.end && po.x != null) {
        to = { x: tw.end.x != null ? tw.end.x : po.x, y: tw.end.y != null ? tw.end.y : po.y, scale: tw.end.scale || sc0,
          alpha: tw.end.alpha != null ? tw.end.alpha : po.alpha };   // (dev1323)
        if (to.x === po.x && to.y === po.y && to.scale === sc0 && to.alpha === po.alpha) to = null;
      }
      out.push({
        uid: vn ? "%" + vn + "%" : m[1], vname: vn, cell: cellLess ? "" : m[2] + m[3].toLowerCase(),
        free: cellLess || m[4] === "-", t0: t0, t1: t1,
        sound: !has(/^(muted?|silent)$/), noloop: has(/^(noloop|once)$/),
        scale: sc0, to: to,
        x: po.x, y: po.y, alpha: po.alpha, fade: po.fade,
        src: m[0].replace(/\s+/g, " "),
        ts: [tm[1], tm[2]], idx: m.index, len: m[0].length, off: s0 >= 0, sidx: s0 >= 0 ? s0 : m.index
      });
    }
    // (dev1307) (OverlayAtEnd: UID [cell] [words], seconds): timed from the end
    OV_END_RE.lastIndex = 0;
    while ((m = OV_END_RE.exec(txt))) {
      var pe = ovOpts(m[1]);                                         // (dev1310) the same words here
      var tk = pe.rest.split(/[\s,]+/).filter(Boolean);
      if (!tk.length || !/^\d[\w-]*$/.test(tk[0])) continue;
      var s1 = semi(m.index);
      var e = { uid: tk[0], vname: "", cell: "full", free: false, t0: 0, t1: 0, fromEnd: 5, sound: true, noloop: false,
        scale: 1, x: pe.x, y: pe.y, alpha: pe.alpha, fade: pe.fade, src: m[0].replace(/\s+/g, " "),
        idx: m.index, len: m[0].length, off: s1 >= 0, sidx: s1 >= 0 ? s1 : m.index };
      for (var i = 1; i < tk.length; i++) {
        var w = tk[i].toLowerCase(), cm = /^([1-9])([a-z])(-?)$/.exec(w);
        if (cm && +cm[1] <= OV_N && cm[2].charCodeAt(0) - 96 <= OV_N) { e.cell = cm[1] + cm[2]; e.free = cm[3] === "-"; }
        else if (/^\d+(\.\d+)?s?$/.test(w)) e.fromEnd = parseFloat(w);
        else if (/^(muted?|silent)$/.test(w)) e.sound = false;
        else if (/^(noloop|once)$/.test(w)) e.noloop = true;
        else if (/^(double|2x)$/.test(w)) e.scale = 2;
        else if (/^(triple|3x)$/.test(w)) e.scale = 3;
      }
      if (pe.scale) e.scale = pe.scale;
      if (e.x != null && e.cell === "full") e.free = true;   // no cell: the whole picture, its corner at x y
      out.push(e);
    }
    // (dev1311) (Pause 45.2 5 | arrow … | text …): the video waits
    OV_PAUSE_RE.lastIndex = 0;
    while ((m = OV_PAUSE_RE.exec(txt))) {
      var ta = !/^pause$/i.test(m[1]), bd = m[2];   // (dev1316) TextArrow or the older Pause
      var askW = /^(ask|quiz)$/i.test(m[1]);         // (dev1343) a question
      var whole = m[0], pz = pzRead(bd, ta, askW), k1 = bd.indexOf(")");
      if (!pz && k1 >= 0) {            // something else follows on its line: up to its first ")"
        pz = pzRead(bd.slice(0, k1), ta, askW);
        whole = m[0].slice(0, m[0].length - bd.length - 1) + bd.slice(0, k1) + ")";
        OV_PAUSE_RE.lastIndex = m.index + whole.length;
      }
      if (!pz) continue;
      var s2 = semi(m.index);
      var ph = pzHit(pz, ta);
      ph.src = whole.replace(/\s+/g, " ");
      ph.idx = m.index; ph.len = whole.length; ph.off = s2 >= 0; ph.sidx = s2 >= 0 ? s2 : m.index;
      out.push(ph);
    }
    // (dev1351) as they stand in the text: what comes later lies on top, in a
    // row with older lines and one-line commands mixed too
    out.sort(function (a, b) { return a.idx - b.idx; });
    return out;
  }
  // (dev1311) PAUSE. The video stops at a moment, waits, and goes on by itself:
  //
  //   (Pause 45.2 5)          at 45.2 s the video waits 5 s (Space or a tap
  //                           goes on at once).
  //   (Pause 45.2 5 | arrow block yellow 30,40 50,60 | text 10,80 Look at the claw)
  //                           …and while it waits these show on the picture.
  //                           Each one comes after a "|":
  //     arrow block yellow 30,40 50,60    from its tail to its tip. The kinds
  //                           are block, line, curve (flip = bowed the other
  //                           way) and ring (the two points are opposite
  //                           corners of its box). Colours: white, yellow,
  //                           red, black, grey. size130 = 130 % as thick.
  //     text 10,80 Look at the claw       a box of words, its top-left corner
  //                           there. size130 = 130 % of the usual letters.
  //
  // The points are per cent of the PICTURE, across then down (not of the
  // screen: an arrow has to stay on what it points at when the bars around
  // the picture change). A Pause takes its line to that line's last ")", so
  // the words of a text box may hold brackets; they cannot hold "|".
  // The arrows are VECT's (vp.js _vpArrowGeom), so they look the same.
  //
  // (dev1316) TEXTARROW, the newer name, with a choice of how it runs:
  //   (TextArrow 145.2 pause4 | …)    at 145.2 s the video waits 4 s, as Pause
  //   (TextArrow 145.2 | …)           the same: a wait of 4 s unless said
  //   (TextArrow 145.2-152 | …)       shown from 145.2 to 152 s while the video
  //                                   plays on (no wait)
  // (Pause 45.2 5 | …) is still read: = (TextArrow 45.2 pause5 | …).
  //
  // (dev1343) ASK: a question. The video stops and waits for an answer.
  //   (Ask 45.2 | text 30,20 Which animal built these plates?
  //             | right 30,40 A barnacle // Yes, barnacles build plates
  //             | wrong 30,52 A tube worm // Tube worms build tubes)
  //   (Ask 62 | message Click on the megalopa | right 40,35 60,65 Yes, that is her
  //           | wrong 10,10 30,30 That is the zoea)
  // (written on ONE line). Each answer comes after a "|" and starts with right
  // or wrong:
  //     right 30,40 Words // What is said     an ANSWER BOX at that place (the
  //                           letters A, B, C… go by the order written; the key
  //                           picks it too). Words after " // " = what the
  //                           viewer is told on picking it. No place = the boxes
  //                           stand in a column in the middle. size130 as a text.
  //     right 40,35 60,65 What is said        a CLICK AREA: the oval inside
  //                           those two corners, not seen until it is hit. A
  //                           click outside every area = "Not there".
  // Arrows, text boxes and a message go with it as in a TextArrow. After a
  // wrong answer the viewer tries again; the word "once" after the time =
  // one try, then the right one is shown. Playing the video (Space, a tap
  // beside the picture) goes on without an answer. Every answer is kept
  // (window._salCoChoices: ask, right, tries, answer).
  // An answer whose words start with a number like 10,000 needs its place first.
  var OV_PAUSE_RE = /\(\s*(pause|text\s*arrows?|ask|quiz)\b\s*:?([^\n]*)\)/gi;
  var ASK_OK = "Right!", ASK_NO = "Not that one.", ASK_MISS = "Not there.", ASK_AGAIN = "Try again.";
  // (dev1356) THE COUNTDOWN beside Next question / Continue (Phil: "5 second
  // countdown square … clickable / tappable on phone so that it can be reset
  // 1 - 20 seconds, holds for that person till reset"). Kept on the viewer's
  // own device; where nothing can be stored, until the page is left.
  // (dev1467) the key is new, so a number picked before this version is dropped
  // and everyone starts at 5 again (Phil: "5 seconds instead of 20").
  var ASK_SECS = 5, ASK_SECS_MAX = 20, ASK_SECS_KEY = "sal-quiz-secs2", askSecsN = null;
  // (dev1467) SOURCE LINKS (Phil: "Make the references clickable (open up in
  // default browser, in a new window)"). A web address in an explanatory text
  // is shown as its site's name and opens in a window of its own; onOpen is
  // told, so a countdown can wait while the source is read.
  window._salSrcOpen = function (u) {
    var w = Math.max(700, Math.round((screen.availWidth || 1200) * 0.8)), h = Math.max(500, Math.round((screen.availHeight || 800) * 0.85));
    try { window.open(u, "_blank", "noopener,noreferrer,width=" + w + ",height=" + h); } catch (_) {}
  };
  window._salSrcFill = function (el, text, onOpen) {
    var re = /https?:\/\/[^\s<>"']+/g, last = 0, m;
    text = String(text == null ? "" : text);
    el.textContent = "";
    while ((m = re.exec(text))) {
      var u = m[0].replace(/[.,;:!?)\]]+$/, ""), host = u;
      try { host = new URL(u).hostname.replace(/^www\./, ""); } catch (_) { continue; }
      if (m.index > last) el.appendChild(document.createTextNode(text.slice(last, m.index)));
      var a = document.createElement("a");
      a.href = u; a.target = "_blank"; a.rel = "noopener noreferrer"; a.title = u; a.textContent = host;
      a.style.cssText = "color:#9cc7ff;text-decoration:underline;cursor:pointer;pointer-events:auto;";
      a.addEventListener("click", function (e) {
        e.preventDefault(); e.stopPropagation();
        if (onOpen) { try { onOpen(); } catch (_) {} }
        window._salSrcOpen(this.href);
      });
      el.appendChild(a);
      last = m.index + u.length; re.lastIndex = last;
    }
    if (last < text.length) el.appendChild(document.createTextNode(text.slice(last)));
  };
  // A question is up this long (ms) before Space or a tap may play the video
  // past it: one meant for the question before, that had just gone on by
  // itself, would otherwise drop every question still to come.
  var ASK_FRESH = 800;
  function askSecs() {
    var n = askSecsN;
    if (n == null) { try { n = parseInt(localStorage.getItem(ASK_SECS_KEY), 10); } catch (_) {} }
    return n >= 0 && n <= ASK_SECS_MAX ? n : ASK_SECS;   // (dev1469) 0 = it does not go on by itself
  }
  function askSecsSet(n) {
    askSecsN = null;
    try { localStorage.setItem(ASK_SECS_KEY, String(n)); } catch (_) { askSecsN = n; }
  }
  var ASK_SLACK = 1.2;   // a click this little outside an area's oval still counts
  var PZ_WAIT = 4;   // (dev1316) the seconds a TextArrow waits when not said
  var PZ_KINDS = ["block", "line", "curve", "ring"];
  var PZ_COLORS = ["white", "yellow", "red", "black", "grey"];
  var PZ_TEXT = 0.04;   // the usual letters of a text box: this part of the picture's height
  function pzNum(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  // (dev1330) A TEXT BOX's look (Phil: "choice of fonts, sizes, and colors,
  // transparency"). Words in the line, before the box's own words:
  //   text 10,80 size130 font-book letters-yellow box-blue transparency60 Look here
  // font-  plain (not written) · book (serif) · typewriter · hand · poster
  // letters- / box-  one of PZ_TCOLORS; not said = white letters on a black box
  // transparency = the BOX's (0 = solid, 100 = no box, the words alone with a
  // glow of the box's colour around them); not said = 20, the look before
  var PZ_FONTS = { plain: "system-ui,'Segoe UI',Arial,sans-serif", book: "Georgia,'Times New Roman',serif",
    typewriter: "Consolas,'Courier New',monospace", hand: "'Segoe Print','Comic Sans MS','Bradley Hand',cursive",
    poster: "Impact,'Arial Black',sans-serif" };
  var PZ_FONT_ORDER = ["plain", "book", "typewriter", "hand", "poster"];
  var PZ_TCOLORS = { white: [255, 255, 255], yellow: [255, 214, 0], orange: [255, 140, 0], red: [232, 50, 43],
    green: [46, 190, 74], blue: [40, 120, 255], grey: [128, 128, 128], black: [12, 14, 20] };
  var PZ_TCOLOR_ORDER = ["white", "yellow", "orange", "red", "green", "blue", "grey", "black"];
  var PZ_BOX_T = 20;   // the box's transparency when not said
  function pzRgba(name, a) { var c = PZ_TCOLORS[name] || PZ_TCOLORS.black; return "rgba(" + c.join(",") + "," + (Math.round(a * 1000) / 1000) + ")"; }
  // The look words at the start of a text box's rest → { look, rest }
  function pzLook(rest) {
    var o = {}, w = String(rest).split(" "), i = 0, m;
    for (; i < w.length; i++) {
      var t = w[i].toLowerCase();
      if ((m = /^size(\d+(?:\.\d+)?)%?$/.exec(t))) o.size = pzNum(+m[1], 20, 600);
      else if ((m = /^font-([a-z]+)$/.exec(t)) && PZ_FONTS[m[1] === "serif" ? "book" : m[1]]) o.font = m[1] === "serif" ? "book" : m[1];
      else if ((m = /^(letters|box)-([a-z]+)$/.exec(t)) && PZ_TCOLORS[m[2] === "gray" ? "grey" : m[2]]) o[m[1] === "box" ? "box" : "color"] = m[2] === "gray" ? "grey" : m[2];
      else if ((m = /^(?:transparency|clear|see-through)(\d+(?:\.\d+)?)%?$/.exec(t))) o.alpha = pzNum(+m[1], 0, 100);
      else break;
    }
    return { look: o, rest: w.slice(i).join(" ") };
  }
  // (dev1318) the message's words: " // " in the line = a new line
  var PZ_GO_ON = "Spacebar or tap to continue";   // the message of a wait 0 that has none of its own
  function pzLines(s) {
    // a web address's "//" has no space before it, so it stays
    return String(s || "").split(/\s+\/\/(?=\s|$)/).map(function (l) { return l.replace(/\s+/g, " ").trim(); })
      .join("\n").replace(/^\n+|\n+$/g, "");
  }
  // (dev1344) QUESTIONS KEPT IN A ROW OF THEIR OWN (ltype q; Phil's row 3303).
  // Such a row is a store of questions, each a section that starts with its
  // number in brackets alone on a line and runs to the next divider line (or
  // the next number):
  //     [1]
  //     Does a hermit crab have a nauplius stage?      the first line: the question
  //     No, it completely bypasses that stage          then one answer per line
  //     *Yes, but that stage occurs in the egg         * in front = the right one
  //     ; a note, not part of the question             ; in front = a note
  // (THE OLDER FORMS of such a section; the one in use now is under "THE NEWER
  // FORM" below.)
  //   ──────────────
  //     [2]
  //     [3257] 45.2                                    the row and the second its picture is from
  //     Click on the antennules
  //     40 35 60 65 tilt30 // Yes, those are they      a CLICK ZONE: two corners (per cent of
  //                                                    the picture), a rectangle; tilt30 = turned
  //                                                    30 degrees clockwise; "oval" = the oval
  //                                                    inside; words after " // " = what is said.
  //                                                    With no * on any zone, every zone is right.
  // An answer too may end in " // what the viewer is told". (dev1350) A video
  // asks one with a line of its own ftext: "f1356 quiz 3307.2" = on frame 1356,
  // section [2] of row 3307 ("once" after it = one try; the older line is
  // (Ask 45.2 3307.2)). The words live only in the question row, so other
  // videos, and later a quiz, can use the same question.
  var QQ_REF = /^([A-Za-z0-9_]+)[.#]([A-Za-z0-9_-]+)$/;
  var QQ_HEAD = /^\[\s*([A-Za-z0-9_-]+)\s*\]$/;
  var QQ_SRC = /^\[\s*(\d[\w-]*)\s*\]\s*(frame\s+)?((?:\d+:)?\d+(?:\.\d+)?)s?$/i;
  var QQ_ZONE = /^(\*?)\s*(-?\d+(?:\.\d+)?)[\s,]+(-?\d+(?:\.\d+)?)[\s,]+(-?\d+(?:\.\d+)?)[\s,]+(-?\d+(?:\.\d+)?)(?:\s+(.*))?$/;
  var QQ_CUT = "\u0001";
  // (dev1346) THE NEWER FORM of a kept question (Phil's row 3303, 12-12). The
  // FIRST line under the number says what kind it is, which row its picture
  // is from, and where in that video:
  //     [1]
  //     m [3305] f3126 20 15 80 85         m = multiple choice · [3305] = the video
  //                                        (or picture) row · f3126 = at frame 3126
  //                                        (t104.2 = at 104.2 s is read too; a picture
  //                                        row has none) · four numbers = the box the
  //                                        question and its answers are fitted into
  //                                        (two corners, per cent of the picture;
  //                                        none = the middle of the picture)
  //     q                                              LETTERS part the sections
  //     Does a hermit crab have a nauplius stage?      (dev1347), each alone on its
  //     Think carefully.                               line. q = the question, as many
  //     h                                              lines as it needs · h = a hint
  //     Remember the usual order of the stages         (optional: a Hint button) ·
  //     a                                              a = the answers: one per line,
  //     No, it bypasses that stage // why would it?    * = right, " // " = what is said ·
  //     *Yes, in the egg                               e = explanatory text (optional),
  //     e                                              shown after the right answer,
  //     Optional explanatory text                      with a Next / Continue button.
  //                                                    An empty line parts nothing.
  //   ──────────────
  //     [2]
  //     c [3305] f3126 35.8 43.4 44.5 49.9 tilt17      c = click · the four numbers are
  //                                        the zone to click (a rectangle; tilt17 =
  //                                        turned 17 degrees; "oval" = the oval inside)
  //     bc                                 before the click: the message
  //     Click on the antennule
  //     Look closely for it!
  //     ac                                 after the click (optional), line by line:
  //     Yes, that is it                    said when right
  //     Not there, try again               · after a wrong click
  //     We will come back to this          · when the tries are used up. An empty
  //                                        line, a line left out, or one holding
  //                                        only a { note } = the usual words (Correct
  //                                        / Try again / Come back to this later).
  //                                        h and e work in a click question too.
  // (dev1355) GENERAL OR SPECIFIC (Phil): a G or an S after the m, in front of
  // the row: "m G [3312] f0000" makes sense without its picture, any row may ask
  // it; "m S [3310] f0000" ("What is this?") belongs to the row it names. It is
  // said per question, as one question row holds both. With no letter: general
  // when it names its own question row, else specific (qqGs). A click question
  // is always specific: its zone is on one picture.
  // What follows a letter after a ";" is a note ("q ; question"), and so is
  // what follows " ;" at the end of any line here ("No // why? ; needs work").
  // (dev1346's own first form, with EMPTY LINES between the sections instead of
  // letters, is still read when a section has no letter line at all.)
  // (dev1350) What asks it is the VIDEO's own line, "f3126 quiz 3307.1", and
  // only that (Phil: "the pointer to quiz questions should be in the ftext of
  // the video"); row and frame on the first line say which picture its box or
  // zone was drawn on. Two questions at one spot are
  // asked one after the other. (dev1348, Phil) A CLICK question: three wrong
  // tries and the viewer is sent on. MULTIPLE CHOICE: as many tries as they
  // want. "once" on the first line = one try, tries5 = five, tries0 = no end. A
  // ";" and what follows it on the first line is a note. A section may start
  // with more than one first line, one for each picture a box or zone was drawn
  // on: the one that names the row (and the frame) it is asked on counts.
  // A section with no such first line is read the older way (qqParseOld).
  var QQ_TYPE = /^([mc])(?:\s*([gs]))?\s*\[\s*(\d[\w-]*)\s*\](.*)$/i;
  var QQ_OK = "Correct", QQ_AGAIN = "Try again", QQ_LATER = "Come back to this later", QQ_TRIES = 3;
  // (dev1348) the wrong tries a question takes when its first line says none:
  // three for a click, no end (0) for multiple choice
  function qqTriesOf(type) { return type === "c" ? QQ_TRIES : 0; }
  var QQ_HOLE = "\u0002";   // a line that held only a { note }: nothing typed there
  var QQ_NOTE = /(?:^|\s)(;(?!-?\)).*)$/;   // (dev1347) a note at the end of a line (a ";)" is not one)
  // (dev1347) THE LETTERS between the sections (Phil: "single letters between
  // sections. I made a mistake with the blank lines"). For every line of L the
  // letter it is, "" when it is none: q h a e bc ac alone on the line, or with
  // a "; note" after it. What could also be an answer is not taken for one:
  //   · once "a" has begun, a line that is just "a" ("a", "an", "the");
  //   · a bare CAPITAL: it parts sections only as the first thing (Q, BC),
  //     under another letter than a, or when that a was a capital itself;
  //   · a bare letter among answers of one letter each (a, *e, h).
  var QQ_MARK = /^(bc|ac|q|h|a|e)$/i, QQ_MARK_NOTE = /^(bc|ac|q|h|a|e)\s*;\s*(.*)$/i;
  var QQ_ONE = /^\*?\s*[A-Za-z](?:\s+\/\/.*)?$/;   // an answer of one letter
  function qqMarks(L) {
    var T = (L || []).map(function (raw) { return String(raw == null ? "" : raw).replace(/\s+/g, " ").trim(); });
    var is = function (l) { return QQ_MARK_NOTE.exec(l) || QQ_MARK.exec(l); };
    var next = function (i) {   // the next line of words, past the notes and the letters
      for (i++; i < T.length; i++) if (T[i] && T[i].charAt(0) !== ";" && !is(T[i])) return T[i];
      return "";
    };
    var twice = function (i) {   // the same letter again as the next thing: then that one is the letter, this one an answer
      for (var j = i + 1; j < T.length; j++) if (T[j] && T[j].charAt(0) !== ";") {
        var x = is(T[j]);
        return !!x && x[1].toLowerCase() === T[i].toLowerCase();
      }
      return false;
    };
    var cur = "", caps = false, prev = "";   // prev = the line of words before this one, in the same section
    return T.map(function (l, i) {
      var m = is(l), bare = !!m && l === m[1], big = bare && l !== l.toLowerCase();
      var no = !m || (cur === "a" && bare && l.toLowerCase() === "a");
      if (!no && big) no = cur ? cur === "a" && !caps : !/^(q|bc)$/i.test(l) || !!(prev && !qqHead(prev) && !QQ_SRC.test(prev) && !QQ_ZONE.test(prev));
      if (!no && bare && l.length === 1) {
        var n1 = QQ_ONE.test(next(i)), p1 = QQ_ONE.test(prev);
        no = cur ? cur === "a" && p1 && (n1 || twice(i)) : !/^q$/i.test(l) && (n1 || p1);
      }
      if (no) { if (l && l.charAt(0) !== ";") prev = l; return ""; }
      prev = "";
      cur = m[1].toLowerCase();
      if (cur === "a") caps = m[1] !== "a";   // ("A ; answers" is a capital too)
      return cur;
    });
  }
  // The words beside each letter in the builder's text box: GUIDES, put there
  // when the text is shown and taken away before it is kept (Phil: "can strip
  // off ; explanations"). A note of one's own after a letter stays.
  var QQ_GUIDE = {
    q: "question, as many lines as it needs",
    h: "hint (optional)",
    a: "answers, one per line: * before the right one, // before what is said",
    e: "explanatory text (optional), shown after the right answer",
    bc: "before the click: what to click on",
    ac: "after the click (optional), line by line: right, wrong, tries used up. Empty = Correct, Try again, Come back to this later"
  };
  // …and the explanations as Phil wrote them in row 3303: taken for guides too
  var QQ_GUIDE_HIS = {
    q: "question", h: "hint (optional)", a: "answers * before correct answer, // is response", e: "optional explanatory text",
    bc: "before click", ac: "after click, three optional lines, optional, defaults if no ac section -->>"
  };
  function qqGuided(text) {
    var L = String(text == null ? "" : text).split("\n"), M = qqMarks(L);
    return L.map(function (l, i) {
      if (!M[i]) return l;
      var w = l.indexOf(";") < 0 ? "" : l.slice(l.indexOf(";") + 1).replace(/\s+/g, " ").trim();
      return !w || w === QQ_GUIDE_HIS[M[i]] ? M[i] + " ; " + QQ_GUIDE[M[i]] : l;
    }).join("\n");
  }
  function qqBare(text) {
    var L = String(text == null ? "" : text).split("\n"), M = qqMarks(L);
    return L.map(function (l, i) {
      var m = M[i] ? QQ_MARK_NOTE.exec(l.replace(/\s+/g, " ").trim()) : null;
      if (!m) return M[i] || l;
      var g = QQ_GUIDE[M[i]], w = m[2];
      // words typed right behind the guide are not lost: they go on a line of
      // their own (a comma or the like there = the guide made into a note: it stays)
      if (w.slice(0, g.length) === g && !/^\s*[,;:.\/-]/.test(w.slice(g.length))) {
        w = w.slice(g.length).trim();
        return M[i] + (w ? "\n" + qqBare(w) : "");   // (that may be the next letter, its line joined to this one)
      }
      return g.slice(0, w.length) === w || w === QQ_GUIDE_HIS[M[i]] ? M[i] : l;   // (the first: the guide partly rubbed out)
    }).join("\n");
  }
  // An empty question of a kind, to be typed into: its letters with an empty line under each.
  var QQ_PARTS = { m: ["q", "h", "a", "e"], c: ["bc", "ac"] };
  function qqBlank(type) { return QQ_PARTS[type === "c" ? "c" : "m"].map(function (id) { return id + "\n"; }).join("\n"); }
  // The text of a lettered question for the other kind: q and bc change
  // places, the letters the new kind lacks are put in, the empty ones it does
  // not use go. Nothing that was typed is dropped (the answers of a question
  // turned into a click stay there, unused, until it is turned back).
  function qqTurn(text, type) {
    var L = qqBare(text).split("\n"), M = qqMarks(L), want = QQ_PARTS[type === "c" ? "c" : "m"], i = 0, S = [];
    if (!M.some(Boolean)) return L.join("\n");
    while (!M[i]) i++;
    var pre = L.slice(0, i);
    for (; i < L.length; i++) {
      if (M[i]) S.push({ id: M[i], L: [L[i]] }); else S[S.length - 1].L.push(L[i]);
    }
    S.forEach(function (s) {
      if (s.id !== "q" && s.id !== "bc") return;
      s.L[0] = s.L[0].replace(/^(\s*)(?:bc|q)/i, function (_, sp) { return sp + want[0]; });
      s.id = want[0];
    });
    // a click zone typed under bc would be read as words under q: it goes in
    // front of the letters, where it waits for the question to be a click again
    if (want[0] === "q") S.forEach(function (s) {
      if (s.id === "q") s.L = s.L.filter(function (l, k) {
        var z = k ? QQ_ZONE.exec(l.replace(/\s+/g, " ").trim()) : null;
        if (!z || !(z[1] || z[6])) return true;
        pre.push(l);
        return false;
      });
    });
    S = S.filter(function (s) {   // (one with a note of his own beside its letter stays)
      return want.indexOf(s.id) >= 0 || s.L[0].trim() !== s.id || s.L.slice(1).some(function (l) { return !!l.trim(); });
    });
    want.forEach(function (id, k) {
      if (S.some(function (s) { return s.id === id; })) return;
      var at = 0;
      S.forEach(function (s, j) { if (k && s.id === want[k - 1]) at = j + 1; });
      S.splice(at, 0, { id: id, L: [id, ""] });
    });
    S.forEach(function (s) { pre = pre.concat(s.L); });
    return pre.join("\n");
  }
  function pzTilt(d) {   // degrees, -90 < d <= 90 (a rectangle turned half round is itself)
    d = ((+d || 0) % 180 + 180) % 180;
    if (d > 90) d -= 180;
    return Math.round(d * 10) / 10;
  }
  // How far a click (px, py: per cent of the picture, which is W × H pixels)
  // is from the middle of a click area, 1 = on its edge; Infinity = a miss.
  function pzAreaHit(q, px, py, W, H) {
    var hw = Math.abs(q.x2 - q.x1) / 200 * W, hh = Math.abs(q.y2 - q.y1) / 200 * H;
    if (!(hw > 0 && hh > 0)) return Infinity;
    var dx = (px - (q.x1 + q.x2) / 2) / 100 * W, dy = (py - (q.y1 + q.y2) / 2) / 100 * H;
    var a = (q.tilt || 0) * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a);
    var u = dx * c + dy * sn, w = -dx * sn + dy * c;
    if (q.shape === "rect") {
      var pad = Math.max(6, Math.min(W, H) * 0.015);   // a thin zone still takes a finger
      if (Math.abs(u) > hw + pad || Math.abs(w) > hh + pad) return Infinity;
      return Math.max(Math.abs(u) / hw, Math.abs(w) / hh);
    }
    var d = (u / hw) * (u / hw) + (w / hh) * (w / hh);
    return d <= ASK_SLACK ? d : Infinity;
  }
  function qqLines(html) {
    return ovPlain(String(html == null ? "" : html).replace(/<hr\b[^>]*>/gi, "\n" + QQ_CUT + "\n"))
      .split("\n").map(function (l) { return l.replace(/\s+/g, " ").trim(); });
  }
  // The sections of a question row: [{ id, lines }] (the lines as typed,
  // without the number line; empty ones at either end left out)
  function qqSections(html) {
    var out = [], cur = null;
    qqLines(html).forEach(function (l) {
      if (l === QQ_CUT) { cur = null; return; }
      var m = QQ_HEAD.exec(l);
      if (m) { cur = { id: m[1], lines: [] }; out.push(cur); return; }
      if (cur) cur.lines.push(l);
    });
    out.forEach(function (x) {
      while (x.lines.length && !x.lines[x.lines.length - 1]) x.lines.pop();
      while (x.lines.length && !x.lines[0]) x.lines.shift();
    });
    return out;
  }
  // The lines of one section → { q (the question), items (answer boxes and
  // click zones, each with li = its line), src ({ uid, t, frame, li } or
  // null), nAns, nZone, right (how many are right) }
  // (dev1346) The first line of the newer form → { type ("m" | "c"), uid, t
  // (seconds, or the frame number when frame), ts (as typed), frame, rect
  // ({ x1, y1, x2, y2 } or null), tilt, shape, tries, note (its "; …") } or
  // null when the line is not one.
  function qqHead(l) {
    var m = QQ_TYPE.exec(String(l == null ? "" : l).replace(/\s+/g, " ").trim());
    if (!m) return null;
    var h = { type: m[1].toLowerCase(), gs: (m[2] || "").toLowerCase(), uid: m[3], t: null, ts: "", frame: false, fps: 0, rect: null, tilt: 0, shape: "rect", tries: qqTriesOf(m[1].toLowerCase()), note: "" };
    var rest = m[4].replace(/\{[^{}]*\}/g, " "), nt = /(?:^|\s)(;.*)$/.exec(rest);
    if (nt) { h.note = nt[1].trim(); rest = rest.slice(0, nt.index); }
    var w = rest.split(/[\s,]+/).filter(Boolean), bare = [], x;
    for (var k = 0; k < w.length; k++) {
      if ((x = /^t((?:\d+:)?\d+(?:\.\d+)?)s?$/i.exec(w[k]))) { h.ts = x[1]; h.t = ovSecs(x[1]); h.frame = false; }
      // f3126 = frame 3126 of a video of 30 frames a second; f6252/60 = of one of 60
      else if ((x = /^f(?:rame)?(\d+)(?:\/(\d+(?:\.\d+)?))?$/i.exec(w[k]))) { h.ts = x[1]; h.t = +x[1]; h.frame = true; h.fps = x[2] ? +x[2] : 0; }
      else if (/^f(?:rame)?$/i.test(w[k]) && /^\d+$/.test(w[k + 1] || "")) { h.ts = w[k + 1]; h.t = +w[k + 1]; h.frame = true; h.fps = 0; k++; }
      else if (/^\d+:\d+(?:\.\d+)?$/.test(w[k])) { if (h.t == null) { h.ts = w[k]; h.t = ovSecs(w[k]); } }
      else if (/^-?\d+(?:\.\d+)?$/.test(w[k])) bare.push(w[k]);
      else if ((x = /^tilt(-?\d+(?:\.\d+)?)$/i.exec(w[k]))) h.tilt = pzTilt(+x[1]);
      else if (/^oval$/i.test(w[k])) h.shape = "oval";
      else if (/^(box|rect)$/i.test(w[k])) h.shape = "rect";
      else if (/^(once|onetry)$/i.test(w[k])) h.tries = 1;
      else if ((x = /^tries(\d+)$/i.exec(w[k]))) h.tries = +x[1];
      // any other word is passed over (a slip of the keys should not turn the line into the question)
    }
    // a time written without its t: the first of five numbers, or a number alone
    if (h.t == null && (bare.length === 5 || bare.length === 1)) { h.ts = bare.shift(); h.t = ovSecs(h.ts); }
    if (bare.length >= 4) h.rect = { x1: +bare[0], y1: +bare[1], x2: +bare[2], y2: +bare[3] };
    return h;
  }
  // (dev1346) A SPOT BY ITS FRAME (Phil: "frame would be better than nn.n
  // seconds because it would be more precise"). f3126 = frame 3126, counted
  // from 0 at 30 frames a second unless the rate is said (f6252/60). The spot
  // is the MIDDLE of that frame, so the picture shown there is never in
  // doubt (the rule of V's marks, dev1060): seconds = (frame + 0.5) / rate.
  var QQ_FPS = 30;
  function qqFps(h) { return h && h.fps > 1 && h.fps < 1000 ? h.fps : QQ_FPS; }
  function qqHeadSecs(h) {
    if (!h || h.t == null || !isFinite(h.t)) return null;
    return h.frame ? (h.t + 0.5) / qqFps(h) : h.t;
  }
  // …and a first line as it is written.
  function qqHeadLine(h) {
    var n = function (v) { return String(Math.round(v * 10) / 10); };
    return h.type + (h.gs ? " " + h.gs.toUpperCase() : "") + " [" + h.uid + "]" + (h.t != null && h.ts !== "" ? (h.frame ? " f" + h.ts + (qqFps(h) !== QQ_FPS ? "/" + qqFps(h) : "") : " t" + h.ts) : "")
      + (h.rect ? " " + n(h.rect.x1) + " " + n(h.rect.y1) + " " + n(h.rect.x2) + " " + n(h.rect.y2) : "")
      + (h.rect && h.tilt ? " tilt" + n(h.tilt) : "") + (h.rect && h.shape === "oval" ? " oval" : "")   // (dev1351) kept by m too: K back finds them
      + (h.tries === 1 ? " once" : (h.tries !== qqTriesOf(h.type) ? " tries" + h.tries : "")) + (h.note ? " " + h.note : "");
  }
  // (dev1355) Is it general ("g") or specific ("s")? P = the question as read,
  // own = the question row it is kept in.
  function qqGs(P, own) {
    if (!P) return "";
    if (P.type === "c" || (P.nZone && !P.nAns)) return "s";
    if (P.form !== 2) return "g";   // it names no picture
    var lc = String(own == null ? "" : own).toLowerCase(), said = P.heads.filter(function (h) { return h.gs; })[0];
    return said ? said.gs : (P.heads.every(function (h) { return String(h.uid).toLowerCase() === lc; }) ? "g" : "s");
  }
  // The lines of one section → { q, items, … } (see qqParseOld), and for the
  // newer form also form 2, type, heads (its first lines, each with li), head
  // (the one read: the first that names row `pick`, or number `pick` of them,
  // else the first), box (m: where it is fitted, or null), expl (explanatory
  // text), okW / againW / laterW (what is said; "" = the usual words), tries;
  // (dev1347) with letters between its sections also what qqLettered adds.
  function qqParse(lines, pick) {
    var L = (lines || []).map(function (raw) { return String(raw == null ? "" : raw).replace(/\s+/g, " ").trim(); });
    var f = 0, M = qqMarks(L), lettered = M.some(Boolean);   // (dev1347)
    while (f < L.length && (!L[f] || L[f].charAt(0) === ";")) f++;
    if (f >= L.length || !qqHead(L[f])) {
      if (!lettered) return qqParseOld(lines);
      // (dev1347) letters, but no first line: the words are read, no row asks it
      var P1 = { form: 1, type: M.indexOf("bc") >= 0 && M.indexOf("a") < 0 ? "c" : "m", q: "", qli: -1, items: [], src: null, nAns: 0, nZone: 0, right: 0 };
      return qqLettered(L, 0, M, P1, P1.type);
    }
    var heads = [], li = f, h;
    for (; li < L.length; li++) {
      if (L[li].charAt(0) === ";") continue;
      if (!L[li]) { if (lettered) continue; break; }   // (dev1347) with letters an empty line parts nothing
      if (!(h = qqHead(L[li]))) break;
      h.li = li; heads.push(h);
    }
    var head = heads[0];
    if (typeof pick === "number") head = heads[pick] || head;
    else if (pick != null && pick !== "") {
      var lc = String(pick).toLowerCase();
      for (var hk = 0; hk < heads.length; hk++) if (String(heads[hk].uid).toLowerCase() === lc) { head = heads[hk]; break; }
    }
    var P = { form: 2, type: head.type, heads: heads, head: head, q: "", qli: -1, items: [], nAns: 0, nZone: 0, right: 0,
      src: { uid: head.uid, t: head.t, frame: head.frame, li: head.li }, box: null, expl: "", okW: "", againW: "", laterW: "", tries: head.tries };
    if (head.type === "m" && head.rect) P.box = { x1: head.rect.x1, y1: head.rect.y1, x2: head.rect.x2, y2: head.rect.y2 };
    // the zone to click is on the first line; it is the right one
    if (head.type === "c" && head.rect) {
      P.items.push({ type: "area", shape: head.shape, tilt: head.tilt, ok: true, star: true, head: true,
        x1: head.rect.x1, y1: head.rect.y1, x2: head.rect.x2, y2: head.rect.y2, fb: "", li: head.li });
      P.nZone++;
    }
    if (lettered) return qqLettered(L, li, M, P, head.type);   // (dev1347)
    // what is under the first lines: notes (;) left out, a line of nothing but a { note } = a hole
    var B = [];
    for (; li < L.length; li++) {
      var l = L[li];
      if (l.charAt(0) === ";") continue;
      if (QQ_SRC.test(l) && !B.some(function (x) { return !!x.s; })) continue;   // (dev1347) an older question's picture line
      var s = l.replace(/\{[^{}]*\}/g, " ").replace(/\s+/g, " ").trim();
      B.push({ s: l && !s ? QQ_HOLE : s, li: li });
    }
    var blocks = function (from, holes) {   // runs of lines with empty lines between them
      var out = [], cur = null;
      for (var i = from; i < B.length; i++) {
        if (B[i].s === "") { cur = null; continue; }
        if (B[i].s === QQ_HOLE && !holes) continue;
        if (!cur) { cur = []; out.push(cur); }
        cur.push(B[i]);
      }
      return out;
    };
    var words = function (bl) { return bl.map(function (b) { return b.map(function (x) { return x.s; }).join("\n"); }).join("\n\n"); };
    var isStar = function (x) { return x.s.charAt(0) === "*"; };
    if (head.type === "m") {
      var bl = blocks(0, false), qL = [], aL = [], rest = [];
      if (bl.length) {
        // the question's lines, an empty line, the answers. With no empty line
        // between them (the older habit) the first line is the question.
        if (bl.length > 1 && !bl[0].some(isStar)) { qL = bl[0]; aL = bl[1]; rest = bl.slice(2); }
        else { qL = isStar(bl[0][0]) ? [] : [bl[0][0]]; aL = bl[0].slice(qL.length); rest = bl.slice(1); }
      }
      if (qL.length) { P.q = qL.map(function (x) { return pzLines(x.s); }).join("\n"); P.qli = qL[0].li; }
      aL.forEach(function (x) { qqAnswer(P, x.s, x.li); });
      P.expl = words(rest);
    } else {
      var k = 0, mL = [];
      while (k < B.length && B[k].s === "") k++;
      for (; k < B.length && B[k].s !== "" && B[k].s !== QQ_HOLE; k++) {
        var z = QQ_ZONE.exec(B[k].s);
        // a further zone, as a line of four numbers: * = right too, none = a wrong
        // place with words of its own
        if (z) { P.items.push(qqZoneRead(z, B[k].li, true)); P.nZone++; }
        else mL.push(B[k]);
      }
      if (mL.length) { P.q = mL.map(function (x) { return pzLines(x.s); }).join("\n"); P.qli = mL[0].li; }
      while (k < B.length && B[k].s === "") k++;
      // up to three lines: said when right · after a wrong click · when the tries are used up
      var fb = [];
      for (; k < B.length && fb.length < 3 && B[k].s !== ""; k++) fb.push(B[k].s === QQ_HOLE ? "" : pzLines(B[k].s));
      P.okW = fb[0] || ""; P.againW = fb[1] || ""; P.laterW = fb[2] || "";
      P.expl = words(blocks(k, false));
    }
    P.items.forEach(function (it) { if (it.ok) P.right++; });
    return P;
  }
  // A line as an answer of P: * = right, "Answer // what is said"
  function qqAnswer(P, s, li) {
    var star = s.charAt(0) === "*", parts = (star ? s.slice(1) : s).split(/\s+\/\/(?=\s|$)/), w = parts[0].replace(/\s+/g, " ").trim();
    if (!w) return;
    P.items.push({ type: "ans", ok: star, x: null, y: null, size: 100, text: w, fb: pzLines(parts.slice(1).join(" // ")), li: li });
    P.nAns++;
  }
  // (dev1347) The sections between the letters, read into P (see qqParse). L =
  // all lines, from = the first one under the first lines, M = their letters
  // (qqMarks). q and bc are the same place, and so is what stands before the
  // first letter. Also P.lettered, P.hint, P.extra (lines under ac past its
  // three: not used) and P.idle (answers in a click question: not used).
  function qqLettered(L, from, M, P, type) {
    var sec = { q: [], h: [], a: [], e: [], ac: [] }, cur = "q", lead = true, starZ = false;
    P.lettered = true; P.hint = ""; P.extra = 0; P.idle = false;
    for (var i = from; i < L.length; i++) {
      if (M[i]) { cur = M[i] === "bc" ? "q" : M[i]; lead = false; continue; }
      var l = L[i];
      if (l.charAt(0) === ";") continue;
      if (lead && QQ_SRC.test(l)) continue;   // an older question's picture line
      // Answer // {"Correct"} and so on: the usual words, and the rest a note
      if (cur === "a") l = l.replace(/\s\/\/\s*\{\s*["“”][^{}]*\}.*$/, "");
      var s = l.replace(/\{[^{}]*\}/g, " ").replace(/\s+/g, " ").trim(), nt = QQ_NOTE.exec(s);
      if (nt) s = s.slice(0, nt.index).trim();
      var z = cur === "q" && (type === "c" || lead) ? QQ_ZONE.exec(s) : null;
      if (z) {
        // a further click zone: * = right too, none = a wrong place with words
        // of its own. (In a multiple choice they wait for K: click.)
        if (type !== "c") continue;
        var zi = qqZoneRead(z, i, P.form === 2);
        if (nt) zi.note = nt[1];   // written back with it (qqZone)
        P.items.push(zi); P.nZone++;
        if (z[1]) starZ = true;
        continue;
      }
      sec[cur].push({ s: L[i] && !s ? QQ_HOLE : s, li: i });
    }
    // a section's words: its lines, one empty line kept between two parts of it
    var text = function (rows) {
      var out = [], gap = false;
      rows.forEach(function (x) {
        if (x.s === QQ_HOLE) return;
        if (!x.s) { gap = out.length > 0; return; }
        if (gap) out.push("");
        gap = false;
        out.push(pzLines(x.s));
      });
      return out.join("\n");
    };
    var some = function (rows) { return rows.filter(function (x) { return x.s && x.s !== QQ_HOLE; }); };
    P.q = text(sec.q); P.hint = text(sec.h); P.expl = text(sec.e);
    if (P.q) P.qli = some(sec.q)[0].li;
    if (type === "c") P.idle = some(sec.a).length > 0;
    else some(sec.a).forEach(function (x) { qqAnswer(P, x.s, x.li); });
    // line by line: said when right · after a wrong try · when the tries are used up
    var fb = sec.ac.map(function (x) { return x.s === QQ_HOLE ? "" : pzLines(x.s); });
    P.okW = fb[0] || ""; P.againW = fb[1] || ""; P.laterW = fb[2] || "";
    P.extra = fb.slice(3).filter(Boolean).length;
    // (an older question's zones: with no * on any, every one is right)
    if (P.form === 1 && !starZ) P.items.forEach(function (it) { if (it.type === "area") it.ok = true; });
    P.items.forEach(function (it) { if (it.ok) P.right++; });
    return P;
  }
  // A line of four numbers as a click zone (z = what QQ_ZONE found in it)
  function qqZoneRead(z, li, strict) {
    var it = { type: "area", shape: "rect", tilt: 0, ok: !!z[1], star: !!z[1], x1: +z[2], y1: +z[3], x2: +z[4], y2: +z[5], fb: "", li: li };
    var rest = String(z[6] || "").split(" "), k = 0, tm;
    for (; k < rest.length; k++) {
      if ((tm = /^tilt(-?\d+(?:\.\d+)?)$/i.exec(rest[k]))) it.tilt = pzTilt(+tm[1]);
      else if (/^oval$/i.test(rest[k])) it.shape = "oval";
      else if (/^(box|rect)$/i.test(rest[k])) it.shape = "rect";
      else break;
    }
    it.fb = pzLines(rest.slice(k).join(" ").replace(/^\/\/\s*/, ""));
    if (strict) it.strict = true;
    return it;
  }
  function qqParseOld(lines) {
    var P = { form: 1, q: "", qli: -1, items: [], src: null, nAns: 0, nZone: 0, right: 0 }, zstar = false;
    (lines || []).forEach(function (raw, li) {
      var l = String(raw == null ? "" : raw).replace(/\s+/g, " ").trim();
      if (!l || l.charAt(0) === ";") return;
      var sm = QQ_SRC.exec(l);
      if (sm) { if (!P.src) P.src = { uid: sm[1], frame: !!sm[2], t: sm[2] ? +sm[3] : ovSecs(sm[3]), li: li }; return; }
      var z = QQ_ZONE.exec(l);
      if (z) {
        var it = { type: "area", shape: "rect", tilt: 0, ok: !!z[1], star: !!z[1], x1: +z[2], y1: +z[3], x2: +z[4], y2: +z[5], fb: "", li: li };
        var rest = String(z[6] || "").split(" "), k = 0, tm;
        for (; k < rest.length; k++) {
          if ((tm = /^tilt(-?\d+(?:\.\d+)?)$/i.exec(rest[k]))) it.tilt = pzTilt(+tm[1]);
          else if (/^oval$/i.test(rest[k])) it.shape = "oval";
          else if (/^(box|rect)$/i.test(rest[k])) it.shape = "rect";
          else break;
        }
        it.fb = pzLines(rest.slice(k).join(" ").replace(/^\/\/\s*/, ""));
        if (it.star) zstar = true;
        P.items.push(it); P.nZone++;
        return;
      }
      var star = l.charAt(0) === "*";
      if (P.qli < 0 && !star) { P.q = pzLines(l); P.qli = li; return; }
      var parts = (star ? l.slice(1) : l).split(/\s+\/\/(?=\s|$)/), w = parts[0].replace(/\s+/g, " ").trim();
      if (!w) return;
      P.items.push({ type: "ans", ok: star, x: null, y: null, size: 100, text: w, fb: pzLines(parts.slice(1).join(" // ")), li: li });
      P.nAns++;
    });
    if (!zstar) P.items.forEach(function (it) { if (it.type === "area") it.ok = true; });
    P.items.forEach(function (it) { if (it.ok) P.right++; });
    return P;
  }
  // A click zone as its line in the section.
  function qqZone(it, star) {
    var n = function (v) { return String(Math.round(v * 10) / 10); };
    var fb = String(it.fb || "").split(/\n/).map(function (l) { return l.replace(/\s+/g, " ").trim(); }).filter(Boolean).join(" // ");
    return (star ? "*" : "") + n(it.x1) + " " + n(it.y1) + " " + n(it.x2) + " " + n(it.y2)
      + (it.tilt ? " tilt" + n(it.tilt) : "") + (it.shape === "oval" ? " oval" : "") + (fb ? " // " + fb : "") + (it.note ? " " + it.note : "");
  }
  // What the viewer shows for it: with answer boxes the question heads their
  // column; with click zones alone it is the message at the bottom.
  // (dev1346) say = what the newer form adds ({ ok, again, later: the words
  // said; expl: explanatory text; tries }), null for the older form. A box
  // the question and answers are fitted into goes first, as a "qbox" item.
  function qqItems(P) {
    var items = [], msg = null;
    if (P.form === 2 && P.type === "m" && P.box)
      items.push({ type: "qbox", x1: P.box.x1, y1: P.box.y1, x2: P.box.x2, y2: P.box.y2 });
    if (P.q) {
      if (P.nAns) items.push({ type: "q", text: P.q });
      else msg = { text: P.q, size: 100, x: null, y: null };
    }
    if (P.hint) items.push({ type: "hint", text: P.hint });   // (dev1347)
    return { items: items.concat(P.items), msg: msg, say: P.form === 2 || P.lettered ? qqSay(P.okW, P.againW, P.laterW, P.expl, P.tries != null ? P.tries : qqTriesOf(P.type)) : null };
  }
  function qqSay(ok, again, later, expl, tries) {
    return { ok: ok || QQ_OK, again: again || QQ_AGAIN, later: later || QQ_LATER, expl: expl || "",
      tries: tries != null && isFinite(tries) && tries >= 0 ? Math.round(tries) : 0 };
  }
  function qqRow(uid) {
    var r = null, lc = String(uid).toLowerCase(), rows = null;
    try { if (typeof window._salUidRow === "function") r = window._salUidRow(uid); } catch (_) {}
    if (r) return r;
    try { rows = typeof window.teMlRows === "function" ? window.teMlRows() : (typeof data !== "undefined" ? data : null); } catch (_) {}
    if (!Array.isArray(rows)) return null;
    for (var i = 0; i < rows.length; i++) if (rows[i] && rows[i].UID != null && String(rows[i].UID).toLowerCase() === lc) return rows[i];
    return null;
  }
  // ref = { uid, n } → { items, msg, P, lines } or null (no such row or
  // section, or nothing in it that can be answered rightly)
  // (dev1346) the sections of a question row, kept until its text changes
  var qqCache = {};
  function qqSecsOf(r) {
    var k = String(r.UID), c = qqCache[k];
    if (!c || c.src !== r.ftext) c = qqCache[k] = { src: r.ftext, secs: qqSections(r.ftext) };
    return c.secs;
  }
  // (dev1350) Which of the first lines of a question counts when row uid asks
  // it at t0 seconds: the one that names this row at that frame, else one that
  // names this row, else the first. P = the question as read. → its number, or -1 (none).
  function qqPick(P, uid, t0) {
    var lc = String(uid == null ? "" : uid).toLowerCase(), own = -1, hit = -1;
    (P && P.form === 2 ? P.heads : []).forEach(function (h, i) {
      if (!lc || String(h.uid).toLowerCase() !== lc) return;
      if (own < 0) own = i;
      var s = qqHeadSecs(h);
      if (hit < 0 && t0 != null && s != null && Math.abs(s - t0) < 0.05) hit = i;
    });
    return hit >= 0 ? hit : (own >= 0 ? own : (P && P.form === 2 ? 0 : -1));
  }
  // (dev1346) forUid = the row it is asked in (picks which first line is read);
  // (dev1350) t0 = the second it is asked at there
  // (dev1469) How hard a quiz row says it is, in its ttxt or the first line of
  // its text: 1 easy, 2 intermediate, 3 hard; 0 = it does not say.
  function qqLevel(uid) {
    var r = qqRow(uid);
    if (!r) return 0;
    var w = (String(r.ttxt || "") + " " + String(r.ftext || "").slice(0, 600).replace(/<[^>]*>/g, " ").slice(0, 200)).toLowerCase();
    if (/\b(intermediate|medium)\b/.test(w)) return 2;
    if (/\b(hard|harder|hardest|advanced|difficult|expert)\b/.test(w)) return 3;
    if (/\b(easy|easier|easiest|beginner|simple)\b/.test(w)) return 1;
    return 0;
  }
  function qqFind(ref, forUid, t0) {
    var r = ref ? qqRow(ref.uid) : null;
    if (!r || typeof r.ftext !== "string" || r.ftext.indexOf("[") < 0) return null;
    var secs = qqSecsOf(r), id = String(ref.n).toLowerCase(), sec = null;
    for (var i = 0; i < secs.length && !sec; i++) if (secs[i].id.toLowerCase() === id) sec = secs[i];
    if (!sec) return null;
    var P = qqParse(sec.lines, forUid);
    var hk = P.form === 2 && P.heads.length > 1 && forUid != null ? qqPick(P, forUid, t0) : -1;
    if (hk >= 0 && P.heads[hk] !== P.head) P = qqParse(sec.lines, hk);
    if (!(P.nAns + P.nZone) || !P.right) return null;
    var v = qqItems(P);
    return { items: v.items, msg: v.msg, say: v.say, P: P, lines: sec.lines.slice() };
  }
  // (dev1357) A QUESTION ROW PLAYED BY ITSELF (Phil: "play qq rows with
  // control-V"; vp.js _vpPlayQqFromT, _vpQqStage). Every question of the row
  // that can be answered, in the order it stands there. → { row (a stand-in
  // whose text asks them one after the other), n (how many), left (click
  // questions whose picture cannot be shown here), pics ({ "3307.1": { kind
  // ("image" | "video"), link, t } }: what a question is about, when its first
  // line names a picture row, or a video FILE row and a frame of it) }
  function qqPlay(r) {
    var out = { row: null, n: 0, left: 0, pics: {} }, L = [], had = {};
    if (!r || r.UID == null || String(r.ltype || "").trim().toLowerCase() !== "q" || typeof r.ftext !== "string") return out;
    var uid = String(r.UID);
    qqSecsOf(r).forEach(function (sec) {
      var id = (uid + "." + sec.id).toLowerCase(), q = had[id] ? null : qqFind({ uid: uid, n: sec.id }, uid, 0);
      if (!q) return;
      had[id] = 1;
      var pic = qqPic(q.P, uid);
      if (q.P.nZone && !pic) { out.left++; return; }
      if (pic) out.pics[id] = pic;
      L.push("f0000 quiz " + uid + "." + sec.id);
    });
    out.n = L.length;
    out.row = { UID: r.UID, ftext: L.join("<br>") };
    return out;
  }
  function qqPic(P, own) {
    var h = P ? (P.form === 2 ? P.head : P.src) : null;
    if (!h || h.uid == null || String(h.uid).toLowerCase() === String(own).toLowerCase()) return null;
    var r = qqRow(h.uid), link = r ? String(r.link || "").trim() : "";
    if (!link) return null;
    if (typeof window.isDirectVideoLink === "function" && window.isDirectVideoLink(link)) return { kind: "video", link: link, t: qqHeadSecs(h) || 0 };
    return typeof window.rowMediaKind === "function" && window.rowMediaKind(r) === "image" ? { kind: "image", link: link, t: 0 } : null;
  }
  // (dev1350) What ASKS a question is the line of the video that names it
  // ("f258 quiz 3303.4"), and nothing else. The first line of the question
  // (m or c, a row, a frame, four numbers) says what kind it is and which
  // picture its box or click zone was drawn on. The list below is for the
  // ControlOverlay panel only: it offers those the video does not ask.
  // (dev1346) THE QUESTIONS KEPT FOR A ROW: every section of every question
  // row (ltype q) whose first line names row uid, in the order they stand:
  // [{ ref ({ uid, n }), t0 (seconds; null = no spot: a picture row), ts,
  // P, items, msg, say }]. Only those that can be answered rightly.
  // all = those that cannot be answered yet too (open true): the builder lists them.
  function qqFor(uid, all) {
    var out = [], rows = null, lc = String(uid == null ? "" : uid).toLowerCase();
    if (!lc) return out;
    try { rows = typeof window.teMlRows === "function" ? window.teMlRows() : (typeof data !== "undefined" ? data : null); } catch (_) {}
    if (!Array.isArray(rows)) return out;
    rows.forEach(function (r) {
      if (!r || r.UID == null || String(r.ltype || "").trim().toLowerCase() !== "q") return;
      if (typeof r.ftext !== "string" || r.ftext.indexOf("[") < 0) return;
      qqSecsOf(r).forEach(function (sec) {
        var P0 = qqParse(sec.lines, uid);
        if (P0.form !== 2) return;
        P0.heads.forEach(function (h, hi) {
          if (String(h.uid).toLowerCase() !== lc) return;
          var P = h === P0.head ? P0 : qqParse(sec.lines, hi);
          var open = !(P.nAns + P.nZone) || !P.right;
          if (open && !all) return;
          var v = qqItems(P);
          out.push({ ref: { uid: String(r.UID), n: sec.id }, t0: qqHeadSecs(h), hi: hi, frame: h.frame, fr: h.frame ? h.ts : "",
            ts: h.frame ? "" : h.ts, P: P, items: v.items, msg: v.msg, say: v.say, open: open });
        });
      });
    });
    // (dev1347) THE SAME QUESTION, word for word, at the same spot (a question
    // row that was copied): asked once, by the first. With all, the others are
    // there too, with twin = the ref of the one that asks it.
    var seen = {};
    return out.filter(function (k) {
      var id = JSON.stringify([k.t0 == null ? null : Math.round(k.t0 * 100), k.items, k.msg, k.say],
        function (key, x) { return key === "li" || key === "note" ? undefined : x; });
      if (!seen[id]) { seen[id] = k.ref; return true; }
      k.twin = seen[id];
      return !!all;
    });
  }
  // lines of words as one line: " // " between them (an empty line = " // // ")
  function pzFlat(s) {
    return String(s || "").split(/\n/).map(function (l) { return l.replace(/\s+/g, " ").trim(); }).join(" // ");
  }
  // What stands between "(Pause" and ")" → { t0, dur, ts, items } or null.
  // (dev1316) ta = it is a TextArrow: { t0, dur (0 when it plays on), t1
  // (null when it waits), ts, items }.
  function pzRead(body, ta, ask) {
    var parts = String(body).split("|"), isT = function (w) { return /^(?:\d+:)?\d+(?:\.\d+)?s?$/i.test(w); };
    var ts, ds, t0, dur, t1 = null, te = null, once = false, nAns = 0, ref = null;
    var say = null, triesSaid = false, sayOf = function () { return say || (say = qqSay("", "", "", "", 0)); };   // (dev1346)
    if (ask) {
      // (dev1343) (Ask 45.2 [once] | …): a time, and nothing else but "once"
      var hq = parts[0].replace(/\{[^{}]*\}/g, " ").split(/[\s,]+/).filter(Boolean);
      if (!hq.length || !isT(hq[0])) return null;
      for (var qk = 1; qk < hq.length; qk++) {
        var rq;
        if (/^(once|onetry)$/i.test(hq[qk])) once = true;
        // (dev1346) tries3 = sent on after three wrong tries (0 = no end)
        else if ((rq = /^tries(\d+)$/i.exec(hq[qk]))) { sayOf().tries = +rq[1]; triesSaid = true; }
        else if (/^(?:pause|wait)\d*(?:\.\d+)?s?$/i.test(hq[qk])) continue;
        // (dev1344) 3303.2 = the question kept as section [2] of row 3303
        else if (!ref && (rq = QQ_REF.exec(hq[qk]))) ref = { uid: rq[1], n: rq[2] };
        else return null;
      }
      ts = hq[0].replace(/s$/i, ""); t0 = ovSecs(ts); ds = "0"; dur = 0;
      if (!isFinite(t0)) return null;
    } else if (ta) {
      var head = parts[0].replace(/\{[^{}]*\}/g, " ").replace(/\s*(?:-|–|—|\bto\b)\s*/gi, "-");
      var hv = head.split(/[\s,]+/).filter(Boolean), rm, wm;
      if (!hv.length) return null;
      if ((rm = /^((?:\d+:)?\d+(?:\.\d+)?)-((?:\d+:)?\d+(?:\.\d+)?)$/.exec(hv[0]))) {
        ts = rm[1]; te = rm[2]; t0 = ovSecs(ts); t1 = ovSecs(te); dur = 0;
        if (!isFinite(t0) || !(t1 > t0) || hv.length > 1) return null;
      } else {
        if (!isT(hv[0])) return null;
        ts = hv[0].replace(/s$/i, ""); t0 = ovSecs(ts); ds = String(PZ_WAIT);
        for (var hk = 1; hk < hv.length; hk++) {
          if ((wm = /^(?:pause|wait)(\d+(?:\.\d+)?)s?$/i.exec(hv[hk]))) ds = wm[1];
          else if (/^(pause|wait)$/i.test(hv[hk]) && hv[hk + 1] && isT(hv[hk + 1])) { ds = hv[hk + 1].replace(/s$/i, ""); hk++; }
          else return null;
        }
        dur = ovSecs(ds);
        // (dev1318) pause0 = waits until the viewer goes on (Space or a tap)
        if (!isFinite(t0) || !(dur >= 0)) return null;
      }
    } else {
      var hw = parts[0].split(/[\s,]+/).filter(Boolean), tk = hw.filter(isT);
      // two numbers and nothing else (but "at", "for", "seconds"): "(pause 3 or 4 times)"
      // in a description is left alone
      if (tk.length !== 2 || hw.some(function (w) { return !isT(w) && !/^(at|for|from|s|secs?|seconds?)$/i.test(w); })) return null;
      ts = tk[0].replace(/s$/i, ""); ds = tk[1].replace(/s$/i, ""); t0 = ovSecs(ts); dur = ovSecs(ds);
      if (!isFinite(t0) || !(dur > 0)) return null;
    }
    var items = [], msg = null;
    parts.slice(1).forEach(function (p) {
      p = p.replace(/\s+/g, " ").trim();
      // (dev1318) | message size130 Words // next line   the message box at the
      // bottom of the picture; " // " = a new line (a line of ftext has none)
      // (dev1319) | message x5 y70 size130 Words   x y = its top-left corner,
      // per cent of the picture (moved there by a drag in the builder); not
      // said = across the bottom, in the middle. Words with only a place = the
      // "Spacebar or tap to continue" of a wait 0, put there.
      var mm = /^(?:message|msg)\b\s*(?:x(-?\d+(?:\.\d+)?)\s+y(-?\d+(?:\.\d+)?)(?:\s+|$))?(?:size\s*(\d+(?:\.\d+)?)%?(?:\s+|$))?(.*)$/i.exec(p);
      if (mm) {
        var mt = pzLines(mm[4]), mxy = mm[1] != null && mm[2] != null;
        if (mt || mxy) msg = { text: mt, size: mm[3] ? pzNum(+mm[3], 20, 600) : 100,
          x: mxy ? pzNum(+mm[1], 0, 100) : null, y: mxy ? pzNum(+mm[2], 0, 100) : null };
        return;
      }
      // (dev1343) an answer of a question: right / wrong, then a place and
      // words (an answer box) or two corners (a click area)
      var qa = ask ? /^(right|wrong)\b\s*(.*)$/i.exec(p) : null;
      if (qa) {
        var qok = qa[1].toLowerCase() === "right", NUM = "(-?\\d+(?:\\.\\d+)?)";
        // (dev1344) "box" in front = a rectangle (not said, or "oval" = the oval
        // inside the two corners); tiltN after the corners = turned N degrees
        // clockwise about its middle
        var q2 = new RegExp("^(?:(box|rect|oval)\\s+)?" + NUM + "\\s*,\\s*" + NUM + "\\s+" + NUM + "\\s*,\\s*" + NUM
          + "(?:\\s+tilt(-?\\d+(?:\\.\\d+)?))?(?:\\s+(.*))?$", "i").exec(qa[2]);
        if (q2) {
          items.push({ type: "area", ok: qok, x1: +q2[2], y1: +q2[3], x2: +q2[4], y2: +q2[5],
            shape: q2[1] && !/^oval$/i.test(q2[1]) ? "rect" : "oval", tilt: q2[6] ? pzTilt(+q2[6]) : 0,
            fb: pzLines(String(q2[7] || "").replace(/^\/\/\s*/, "")) });
          nAns++;
          return;
        }
        var q1 = new RegExp("^(?:" + NUM + "\\s*,\\s*" + NUM + "\\s+)?(?:size\\s*(\\d+(?:\\.\\d+)?)%?\\s+)?(\\S.*)$", "i").exec(qa[2]);
        if (!q1) return;
        var qs = q1[4].split(/\s+\/\/(?=\s|$)/), qw = qs[0].replace(/\s+/g, " ").trim();
        if (!qw) return;
        items.push({ type: "ans", ok: qok, x: q1[1] != null ? +q1[1] : null, y: q1[1] != null ? +q1[2] : null,
          size: q1[3] ? pzNum(+q1[3], 20, 600) : 100, text: qw, fb: pzLines(qs.slice(1).join(" // ")) });
        nAns++;
        return;
      }
      // (dev1344) the question itself, as the heading of the column of answers
      var qh = ask ? /^question\b\s*(\S.*)$/i.exec(p) : null;
      if (qh) { items.push({ type: "q", text: pzLines(qh[1]) }); return; }
      // (dev1346) what a kept question of the newer form carries when it is
      // written out in full: the box it is fitted into, the words said (when
      // right · after a wrong try · when the tries are used up) and the
      // explanatory text
      var qb = ask ? /^box\s+(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/i.exec(p) : null;
      if (qb) { items.push({ type: "qbox", x1: +qb[1], y1: +qb[2], x2: +qb[3], y2: +qb[4] }); return; }
      // (dev1347) its hint, shown when the viewer asks for it
      var qn = ask ? /^hint\b\s*(\S.*)$/i.exec(p) : null;
      if (qn) { items.push({ type: "hint", text: pzLines(qn[1]) }); return; }
      var qs2 = ask ? /^(ok|again|later|explain)\b\s*(.*)$/i.exec(p) : null;
      if (qs2) {
        var sk = qs2[1].toLowerCase(), sw = pzLines(qs2[2]);
        if (sk === "explain") sayOf().expl = sw; else if (sw) sayOf()[sk] = sw;
        return;
      }
      var m = /^(arrow|ring|text)\b\s*(.*)$/i.exec(p);
      if (!m) return;
      var kind = m[1].toLowerCase(), rest = m[2];
      if (kind === "text") {
        var tm = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*(?:size\s*(\d+(?:\.\d+)?)%?\s+)?(\S.*)$/i.exec(rest);
        if (!tm) return;
        // (dev1330) its look (font, colours, transparency) before its words
        var lk = pzLook(tm[4]), tl = lk.look;
        if (!lk.rest) { tl = {}; lk.rest = tm[4]; }   // nothing after them: they are its words, as before
        items.push({ type: "text", x: +tm[1], y: +tm[2], size: tl.size != null ? tl.size : (tm[3] ? pzNum(+tm[3], 20, 600) : 100),
          font: tl.font || "plain", color: tl.color || "white", box: tl.box || "black", alpha: tl.alpha != null ? tl.alpha : PZ_BOX_T,
          text: lk.rest });
        return;
      }
      var a = { type: "arrow", style: kind === "ring" ? "ring" : "block", color: "yellow", size: 100, bend: 1 }, pts = [];
      rest.replace(/\s*,\s*/g, ",").split(" ").forEach(function (w) {
        var c = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(w), z;
        w = w.toLowerCase();
        if (c) pts.push([+c[1], +c[2]]);
        else if ((z = /^size(\d+(?:\.\d+)?)%?$/.exec(w))) a.size = pzNum(+z[1], 30, 400);
        else if (w === "flip") a.bend = -1;
        else if (PZ_KINDS.indexOf(w) >= 0) a.style = w;
        else if (PZ_COLORS.indexOf(w) >= 0) a.color = w;
        else if (w === "gray") a.color = "grey";
      });
      if (pts.length < 2) return;
      a.x1 = pts[0][0]; a.y1 = pts[0][1]; a.x2 = pts[1][0]; a.y2 = pts[1][1];
      items.push(a);
    });
    if (ask && !nAns && !ref) return null;   // (dev1343) no answer: not a question, left alone
    // (dev1348) no triesN said: three for a click question, no end for one with answer boxes
    if (say && !triesSaid) say.tries = qqTriesOf(nAns && !items.some(function (it) { return it.type === "ans"; }) ? "c" : "m");
    return { t0: t0, dur: dur, t1: t1, ts: t1 != null ? [ts, te] : [ts, ds], items: items, msg: msg, ask: !!ask, once: once, ref: ref,
      say: ask ? say : null, tries: ask && triesSaid ? say.tries : null };   // (dev1346) (dev1348) tries: as the line says
  }
  // One of them as it is written in the line.
  function pzWord(it) {
    var n = function (v) { return String(Math.round(v * 10) / 10); };
    var sz = Math.round(it.size || 100) === 100 ? "" : " size" + Math.round(it.size);
    // (dev1343) an answer box / a click area of a question
    var fbW = function (s) { return String(s || "").split(/\n/).map(function (l) { return l.replace(/\s+/g, " ").trim(); }).filter(Boolean).join(" // "); };
    // (dev1344) an answer with no place whose words start like a place ("10,000
    // years") gets its size said, so the number is not read as where it stands
    var aw = String(it.text == null ? "" : it.text).replace(/\s+/g, " ").trim();
    if (it.type === "ans") return (it.ok ? "right" : "wrong") + (it.x != null && it.y != null ? " " + n(it.x) + "," + n(it.y)
      : (!sz && /^-?\d+(?:\.\d+)?\s*,\s*-?\d/.test(aw) ? " size100" : "")) + sz
      + " " + aw + (fbW(it.fb) ? " // " + fbW(it.fb) : "");
    if (it.type === "area") return ((it.ok ? "right " : "wrong ") + (it.shape === "rect" ? "box " : "")
      + n(it.x1) + "," + n(it.y1) + " " + n(it.x2) + "," + n(it.y2)
      + (it.tilt ? " tilt" + n(it.tilt) : "") + " " + fbW(it.fb)).trim();   // (dev1344) box, tilt
    if (it.type === "q") return "question " + pzFlat(it.text);               // (dev1344) (dev1347) its empty lines too
    if (it.type === "hint") return "hint " + pzFlat(it.text);                // (dev1347)
    if (it.type === "qbox") return "box " + n(it.x1) + "," + n(it.y1) + " " + n(it.x2) + "," + n(it.y2);   // (dev1346)
    if (it.type === "msg") return ("message" + (it.x != null && it.y != null ? " x" + n(it.x) + " y" + n(it.y) : "")   // (dev1319) its place
      + sz + " " + String(it.text || "").split(/\n/)   // (dev1318)
      .map(function (l) { return l.replace(/\s+/g, " ").trim(); }).join(" // ")).trim();
    if (it.type === "text") return "text " + n(it.x) + "," + n(it.y) + sz
      // (dev1330) its look, only what differs from white words on a black box
      + (it.font && it.font !== "plain" && PZ_FONTS[it.font] ? " font-" + it.font : "")
      + (it.color && it.color !== "white" && PZ_TCOLORS[it.color] ? " letters-" + it.color : "")
      + (it.box && it.box !== "black" && PZ_TCOLORS[it.box] ? " box-" + it.box : "")
      + (it.alpha != null && Math.round(it.alpha) !== PZ_BOX_T ? " transparency" + Math.round(it.alpha) : "")
      + " " + String(it.text).replace(/\s+/g, " ").trim();
    return (it.style === "ring" ? "ring " : "arrow " + it.style + " ") + it.color + " "
      + n(it.x1) + "," + n(it.y1) + " " + n(it.x2) + "," + n(it.y2) + sz + (it.style === "curve" && it.bend === -1 ? " flip" : "");
  }
  // Where the picture itself is inside the viewer's box (the video is fitted
  // into it, with bars beside or above it when their shapes differ).
  function pzBox(host, vid) {
    var W = host.clientWidth, H = host.clientHeight, ox = 0, oy = 0;
    if (vid.offsetParent === host && vid.offsetWidth > 0 && vid.offsetHeight > 0) {
      W = vid.offsetWidth; H = vid.offsetHeight; ox = vid.offsetLeft; oy = vid.offsetTop;
    }
    if (!(W > 0 && H > 0)) return null;
    var vw = vid.videoWidth, vh = vid.videoHeight;
    if (!(vw > 0 && vh > 0)) return { x: ox, y: oy, w: W, h: H };
    var k = Math.min(W / vw, H / vh), w = vw * k, h = vh * k;
    return { x: ox + (W - w) / 2, y: oy + (H - h) / 2, w: w, h: h };
  }
  // Draws them into box, which is W × H pixels and lies on the picture.
  // Returns the thing made for each one (an SVG group, or the box of words).
  // (dev1318) msg = { text, size } or null: the message box at the bottom
  // (dev1343) THE ANSWERS OF A QUESTION, put into box (W × H, on the picture):
  // the answer boxes (lettered A, B, C… in the order written; those with no
  // place stand in a column in the middle) and the click areas. st = how far
  // the viewer is: { marks: { item number: "ok" | "no" }, done }. ed = the
  // builder's copy: the areas show (dashed, green = right, red = wrong).
  // Returns the thing made for each item, by its number.
  function pzAsk(box, items, W, H, st, ed) {
    var els = [], stack = null, n = 0, marks = (st && st.marks) || {}, qb = null, hEl = null;
    var col = function () {
      if (!stack) { stack = document.createElement("div"); stack.className = "sal-pz-stack"; box.appendChild(stack); }
      return stack;
    };
    (items || []).forEach(function (it, i) {
      // (dev1346) the box the question and its answers are fitted into (the
      // builder's copy shows its edge, to be dragged)
      if (it.type === "qbox") {
        qb = it;
        if (ed) {
          var fr = document.createElement("div");
          fr.className = "sal-pz-qbox";
          fr.style.left = Math.min(it.x1, it.x2) + "%"; fr.style.top = Math.min(it.y1, it.y2) + "%";
          fr.style.width = Math.abs(it.x2 - it.x1) + "%"; fr.style.height = Math.abs(it.y2 - it.y1) + "%";
          box.appendChild(fr);
          els[i] = fr;
        }
        return;
      }
      // (dev1344) the question, as the heading of the column of answers
      if (it.type === "q") {
        var qd = document.createElement("div");
        qd.className = "sal-pz-q";
        qd.textContent = it.text;
        qd.style.fontSize = Math.max(12, H * PZ_TEXT * 1.25).toFixed(1) + "px";
        col().classList.add("hasq");
        stack.insertBefore(qd, stack.firstChild);
        els[i] = qd;
        return;
      }
      // (dev1347) THE HINT: a button under the question; pressed, its words stand there
      if (it.type === "hint") {
        var open = !!(st && st.hint), hw = document.createElement("span");
        hEl = document.createElement("div");
        hEl.className = "sal-pz-hint" + (open ? " open" : "") + (st && st.done ? " dim" : "");
        hEl.setAttribute("role", "button");
        hEl.style.fontSize = Math.max(11, H * PZ_TEXT).toFixed(1) + "px";
        if (open) {
          var hb = document.createElement("b");
          hb.textContent = "Hint";
          hEl.appendChild(hb);
          hw.textContent = it.text;
        } else hw.textContent = "Hint";
        hEl.appendChild(hw);
        els[i] = hEl;
        return;
      }
      if (it.type === "area") {
        var a = document.createElement("div");
        a.className = "sal-pz-area" + (it.shape === "rect" ? " rect" : "") + (ed ? " ed " + (it.ok ? "right" : "wrong") : "") + (marks[i] ? " " + marks[i] : "");
        if (it.tilt) a.style.transform = "rotate(" + it.tilt + "deg)";   // (dev1344)
        a.style.left = Math.min(it.x1, it.x2) + "%"; a.style.top = Math.min(it.y1, it.y2) + "%";
        a.style.width = Math.abs(it.x2 - it.x1) + "%"; a.style.height = Math.abs(it.y2 - it.y1) + "%";
        a.setAttribute("data-i", i);
        box.appendChild(a);
        els[i] = a;
        return;
      }
      if (it.type !== "ans") return;
      var d = document.createElement("div"), cap = document.createElement("b"), w = document.createElement("span");
      d.className = "sal-pz-ans" + (marks[i] ? " " + marks[i] : "") + (st && st.done && !marks[i] ? " dim" : "")
        + (ed ? " ed " + (it.ok ? "right" : "wrong") : "");
      d.setAttribute("data-i", i);
      d.setAttribute("role", "button");
      cap.textContent = String.fromCharCode(65 + n); n++;
      w.textContent = it.text;
      d.appendChild(cap); d.appendChild(w);
      d.style.fontSize = Math.max(11, H * PZ_TEXT * 1.1 * (it.size || 100) / 100).toFixed(1) + "px";
      if (it.x != null && it.y != null) {
        d.style.left = it.x + "%"; d.style.top = it.y + "%";
        box.appendChild(d);
      } else {
        col().appendChild(d);
      }
      els[i] = d;
    });
    // (dev1347) the hint right under the question, where what is said after a
    // wrong try (at the bottom of the picture) does not cover it; with no column
    // (a click question) in the top right corner, clear of the message
    if (hEl) {
      var hq = stack ? stack.querySelector(".sal-pz-q") : null;
      if (stack) stack.insertBefore(hEl, hq ? hq.nextSibling : stack.firstChild);
      else { hEl.classList.add("corner"); box.appendChild(hEl); }
    }
    if (qb && stack) pzFit(stack, qb, W, H);
    return els;
  }
  // (dev1346) The column of a question and its answers FITTED INTO A BOX
  // (Phil: "text boundaries"): as wide as the box, its letters as large as
  // still lets everything stand inside it, between 45 % and 250 % of the
  // usual size. A box too small for letters that can be read is not obeyed:
  // the column then keeps the smallest letters, grows to a width that reads,
  // and stays centred on the box.
  function pzFit(stack, qb, W, H) {
    var x1 = Math.min(qb.x1, qb.x2), y1 = Math.min(qb.y1, qb.y2), bw = Math.abs(qb.x2 - qb.x1) / 100 * W, bh = Math.abs(qb.y2 - qb.y1) / 100 * H;
    var base = Math.max(11, H * PZ_TEXT * 1.1), lo = Math.max(9, base * 0.45), hi = base * 2.5;
    stack.classList.add("inbox");
    stack.style.left = x1 + "%"; stack.style.top = y1 + "%";
    stack.style.width = Math.max(1, bw) + "px";
    var set = function (px) {
      stack.style.fontSize = px.toFixed(1) + "px";
      Array.prototype.forEach.call(stack.children, function (c) { c.style.fontSize = c.classList.contains("sal-pz-q") ? "1.14em" : "1em"; });
    };
    set(base);
    if (!(bw > 0 && bh > 0) || !(stack.offsetWidth > 0)) return;   // not laid out (or a box of no size): the usual letters
    var fits = function () { return stack.scrollHeight <= bh + 0.5 && stack.scrollWidth <= bw + 0.5; };
    set(lo);
    if (!fits()) {
      // even the smallest letters do not fit
      var w = Math.min(W * 0.92, Math.max(bw, Math.min(W * 0.6, lo * 26)));
      stack.style.width = w + "px";
      var cx = x1 / 100 * W + bw / 2, cy = y1 / 100 * H + bh / 2, h = stack.offsetHeight || bh;
      stack.style.left = Math.max(0, Math.min(W - w, cx - w / 2)) + "px";
      stack.style.top = Math.max(0, Math.min(Math.max(0, H - h), cy - h / 2)) + "px";
      return;
    }
    var a = lo, b = hi;
    for (var i = 0; i < 9; i++) {
      var mid = (a + b) / 2;
      set(mid);
      if (fits()) a = mid; else b = mid;
    }
    set(a);
  }
  // The answer boxes of a question, by their item numbers, in letter order.
  function pzAnsList(items) {
    var out = [];
    (items || []).forEach(function (it, i) { if (it.type === "ans") out.push(i); });
    return out;
  }
  // (dev1343) ed = the builder's copy: a question's answers are drawn too
  // (the viewer draws them in a layer of its own, beside the video box)
  function pzDraw(box, items, W, H, msg, ed) {
    var NS = "http://www.w3.org/2000/svg", els = [];
    box.textContent = "";
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.setAttribute("class", "sal-pz-svg");
    box.appendChild(svg);
    if (msg && msg.text) {
      var md = document.createElement("div");
      md.className = "sal-pz-msg";
      md.textContent = msg.text;
      md.style.fontSize = Math.max(11, H * PZ_TEXT * 1.1 * (msg.size || 100) / 100).toFixed(1) + "px";
      if (msg.x != null && msg.y != null) {   // (dev1319) put where it was dragged
        md.style.left = msg.x + "%"; md.style.top = msg.y + "%";
        md.style.bottom = "auto"; md.style.transform = "none";
      }
      box.appendChild(md);
    }
    (items || []).forEach(function (it, i) {
      if (it.type === "ans" || it.type === "area" || it.type === "q" || it.type === "qbox" || it.type === "hint") return;   // (dev1343) pzAsk's (dev1344) q (dev1346) qbox (dev1347) hint
      if (it.type === "text") {
        var d = document.createElement("div");
        d.className = "sal-pz-text";
        d.textContent = it.text;
        d.style.left = it.x + "%"; d.style.top = it.y + "%";
        d.style.fontSize = Math.max(9, H * PZ_TEXT * (it.size || 100) / 100).toFixed(1) + "px";
        // (dev1330) its look: font, letters, box and how see-through the box is
        var bt = it.alpha != null ? pzNum(+it.alpha, 0, 100) : PZ_BOX_T, bo = 1 - bt / 100, bx = it.box || "black";
        d.style.fontFamily = PZ_FONTS[it.font] || PZ_FONTS.plain;
        d.style.color = pzRgba(it.color || "white", 1);
        d.style.background = pzRgba(bx, bo);
        d.style.borderColor = bx === "black" ? "rgba(255,255,255," + (0.35 * bo).toFixed(3) + ")" : pzRgba(bx, bo);
        d.style.boxShadow = bo > 0.02 ? "0 3px 12px rgba(0,0,0," + (0.55 * bo).toFixed(3) + ")" : "none";
        // the clearer the box, the more its colour lies around the letters, so they still read
        d.style.textShadow = bt > 0 ? "0 0 .2em " + pzRgba(bx, bt / 100) + ",0 .05em .12em " + pzRgba(bx, bt / 100) : "none";
        box.appendChild(d);
        els[i] = d;
        return;
      }
      if (typeof _vpArrowGeom !== "function" || typeof _vpArrowSvgMarkup !== "function") return;
      var g = document.createElementNS(NS, "g");
      try {
        var G = _vpArrowGeom({ style: it.style, k: (it.size || 100) / 100, bend: it.bend,
          x1: it.x1 / 100, y1: it.y1 / 100, x2: it.x2 / 100, y2: it.y2 / 100 }, W, H);
        g.innerHTML = _vpArrowSvgMarkup(G, _vpArrowColor(it.color));
      } catch (_) {}
      svg.appendChild(g);
      els[i] = g;
    });
    if (ed) pzAsk(box, items, W, H, null, true).forEach(function (e, i) { if (e) els[i] = e; });   // (dev1343)
    return els;
  }
  function pzCss() {
    if (document.getElementById("salPzCss")) return;
    var s = document.createElement("style");
    s.id = "salPzCss";
    s.textContent =
        ".sal-pz{position:absolute;z-index:6;pointer-events:none;opacity:0;transition:opacity .12s linear;}"
      + ".sal-pz-svg{position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;}"
      + ".sal-ov .sal-pz path{pointer-events:none;}"   // the wide line an arrow is grabbed by (VECT) takes no press here
      + ".sal-pz-text{position:absolute;max-width:70%;box-sizing:border-box;padding:.22em .6em;border-radius:.35em;"
      + "background:rgba(12,14,20,.8);color:#fff;border:1px solid rgba(255,255,255,.35);line-height:1.3;"
      + "font-family:system-ui,Segoe UI,Arial,sans-serif;white-space:pre-wrap;overflow-wrap:anywhere;"
      + "box-shadow:0 3px 12px rgba(0,0,0,.55);}"
      // (dev1318) the message: across the bottom of the picture, as long as it needs
      // (dev1319) words to the left; as wide as its longest line (not squeezed by left:50%)
      + ".sal-pz-msg{position:absolute;left:50%;bottom:4%;transform:translateX(-50%);width:max-content;max-width:90%;max-height:80%;overflow:hidden;"
      + "box-sizing:border-box;padding:.35em .9em;border-radius:.45em;background:rgba(12,14,20,.84);color:#fff;"
      + "border:1px solid rgba(255,255,255,.35);line-height:1.35;text-align:left;pointer-events:none;"
      + "font-family:system-ui,Segoe UI,Arial,sans-serif;white-space:pre-wrap;overflow-wrap:anywhere;box-shadow:0 3px 12px rgba(0,0,0,.55);}"
      // (dev1343) a question: its layer lies beside the video box (inside it V's
      // own press catcher would cover the answers), its box on the picture
      + ".sal-ask{position:absolute;inset:0;z-index:58;pointer-events:none;display:none;}"
      + ".sal-ask-box{position:absolute;pointer-events:none;}"
      + ".sal-ask-box.sal-ask-click{pointer-events:auto;cursor:crosshair;touch-action:none;}"
      + ".sal-pz-ans{position:absolute;max-width:70%;box-sizing:border-box;display:flex;gap:.5em;align-items:baseline;"
      + "padding:.28em .8em .28em .45em;border-radius:.45em;background:rgba(245,247,252,.96);color:#10131a;"
      + "border:2px solid #2563eb;line-height:1.3;font-family:system-ui,Segoe UI,Arial,sans-serif;overflow-wrap:anywhere;"
      + "cursor:pointer;pointer-events:auto;user-select:none;-webkit-user-select:none;box-shadow:0 3px 12px rgba(0,0,0,.55);}"
      + ".sal-pz-ans b{flex:none;min-width:1.3em;text-align:center;padding:0 .25em;border-radius:.3em;background:#2563eb;color:#fff;font-weight:700;}"
      + ".sal-ask .sal-pz-ans:hover{background:#fff;border-color:#1d4ed8;}"
      + ".sal-pz-ans.ok{background:#16a34a;border-color:#bbf7d0;color:#fff;}"
      + ".sal-pz-ans.no{background:#dc2626;border-color:#fecaca;color:#fff;}"
      + ".sal-pz-ans.ok b,.sal-pz-ans.no b{background:rgba(0,0,0,.3);}"
      + ".sal-pz-ans.dim{opacity:.5;}"
      + ".sal-pz-stack{position:absolute;left:50%;top:38%;transform:translateX(-50%);display:flex;flex-direction:column;gap:.45em;"
      + "width:max-content;max-width:84%;}"
      + ".sal-pz-stack .sal-pz-ans{position:static;max-width:none;}"
      + ".sal-pz-area{position:absolute;box-sizing:border-box;border-radius:50%;pointer-events:none;}"
      // (dev1344) a rectangle; the question over the column of answers
      + ".sal-pz-area.rect{border-radius:.25em;}"
      + ".sal-pz-stack.hasq{top:50%;transform:translate(-50%,-50%);max-height:96%;}"
      + ".sal-pz-q{box-sizing:border-box;padding:.35em .8em;margin-bottom:.25em;border-radius:.45em;background:rgba(12,14,20,.88);color:#fff;"
      + "border:1px solid rgba(255,255,255,.4);line-height:1.3;font-weight:600;white-space:pre-wrap;overflow-wrap:anywhere;"
      + "font-family:system-ui,Segoe UI,Arial,sans-serif;box-shadow:0 3px 12px rgba(0,0,0,.55);max-width:34em;}"
      + ".sal-pz-stack.hasq .sal-pz-ans{max-width:34em;}"
      // (dev1346) fitted into a box (pzFit); the explanatory text and the
      // Next / Continue button in the box of what is said
      + ".sal-pz-stack.inbox{transform:none;max-width:none;max-height:none;box-sizing:border-box;}"
      + ".sal-pz-stack.inbox .sal-pz-q,.sal-pz-stack.inbox .sal-pz-ans{max-width:none;}"
      + ".sal-pz-qbox{position:absolute;box-sizing:border-box;pointer-events:none;}"
      // (dev1347) the hint: a button, then its words
      + ".sal-pz-hint{align-self:flex-start;box-sizing:border-box;max-width:34em;padding:.2em .8em;border-radius:.45em;"
      + "background:rgba(12,14,20,.88);color:#ffe98a;border:1px solid #ffe98a;line-height:1.3;white-space:pre-wrap;overflow-wrap:anywhere;"
      + "font-family:system-ui,Segoe UI,Arial,sans-serif;box-shadow:0 3px 12px rgba(0,0,0,.55);"
      + "cursor:pointer;pointer-events:auto;user-select:none;-webkit-user-select:none;}"
      + ".sal-pz-hint.open{color:#fff;}"
      + ".sal-pz-hint.open b{color:#ffe98a;margin-right:.6em;}"
      + ".sal-ask .sal-pz-hint:hover{border-color:#fff;}"
      + ".sal-pz-hint.dim{opacity:.5;}"
      + ".sal-pz-hint.corner{position:absolute;right:2%;top:max(4%,40px);max-width:45%;}"
      + ".sal-pz-stack.inbox .sal-pz-hint{max-width:none;}"
      + ".sal-pz-fb.more{pointer-events:auto;max-height:70%;overflow:auto;cursor:default;}"
      + ".sal-pz-expl{margin-top:.5em;padding-top:.5em;border-top:1px solid rgba(255,255,255,.3);font-size:.92em;white-space:pre-wrap;}"
      // (dev1357) No more quizzes: over the question, a colour nothing else
      // here has, and the picture shows through it
      + ".sal-pz-quit{position:absolute;box-sizing:border-box;width:max-content;display:flex;align-items:center;min-height:30px;padding:.2em .9em;border-radius:1.2em;"
      + "background:rgba(134,25,143,.5);color:#fff;border:1px solid rgba(245,208,254,.85);line-height:1.2;font-weight:600;text-shadow:0 0 3px #000,0 1px 2px #000;"
      + "font-family:system-ui,Segoe UI,Arial,sans-serif;cursor:pointer;pointer-events:auto;user-select:none;-webkit-user-select:none;touch-action:manipulation;}"
      + ".sal-pz-quit:hover{background:rgba(134,25,143,.92);border-color:#fff;}"
      + ".sal-pz-quit.top{left:50%;top:max(2%,8px);transform:translateX(-50%);}"
      // (dev1356) the button, the countdown square to its right (they stay in
      // sight while a long text is scrolled), and the numbers 1-20 under them
      + ".sal-pz-gorow{display:flex;gap:.5em;align-items:stretch;margin-top:.6em;position:sticky;bottom:0;}"
      + ".sal-pz-go{display:flex;align-items:center;padding:.25em .9em;border-radius:.4em;background:#2563eb;color:#fff;font-weight:600;"
      + "cursor:pointer;pointer-events:auto;user-select:none;-webkit-user-select:none;}"
      + ".sal-pz-go:hover{background:#1d4ed8;}"
      + ".sal-pz-sq{box-sizing:border-box;flex:none;display:flex;align-items:center;justify-content:center;width:1.95em;height:1.95em;min-width:34px;min-height:34px;"
      + "border:2px solid #93c5fd;border-radius:.3em;background:#0c0e14;color:#fff;font-weight:700;font-variant-numeric:tabular-nums;line-height:1;"
      + "cursor:pointer;user-select:none;-webkit-user-select:none;touch-action:manipulation;}"
      + ".sal-pz-sq:hover,.sal-pz-sq.on{background:#1e3a8a;border-color:#fff;}"
      + ".sal-pz-fb.more.pick{max-height:96%;}"
      + ".sal-pz-secs{margin-top:.5em;white-space:normal;}"
      + ".sal-pz-secs>div{display:flex;flex-wrap:wrap;gap:4px;max-width:376px;margin-top:.3em;}"
      + ".sal-pz-secs span{box-sizing:border-box;flex:none;display:flex;align-items:center;justify-content:center;width:34px;height:34px;font-size:15px;font-weight:600;line-height:1;"
      + "border:1px solid rgba(255,255,255,.45);border-radius:5px;cursor:pointer;user-select:none;-webkit-user-select:none;touch-action:manipulation;}"
      + ".sal-pz-secs span:hover{border-color:#fff;background:#1e3a8a;}"
      + ".sal-pz-secs span.on{background:#2563eb;border-color:#93c5fd;}"
      + ".sal-pz-area.ok{border:.28em solid #22c55e;box-shadow:0 0 0 2px rgba(0,0,0,.55),0 0 16px #22c55e;}"
      + ".sal-pz-area.no{border:.28em solid #ef4444;box-shadow:0 0 0 2px rgba(0,0,0,.55),0 0 16px #ef4444;}"
      + ".sal-pz-miss{position:absolute;transform:translate(-50%,-50%);color:#ef4444;font:700 2.2em/1 system-ui,Arial,sans-serif;"
      + "text-shadow:0 0 4px #000,0 0 4px #000;pointer-events:none;}"
      + ".sal-pz-fb{position:absolute;left:50%;bottom:4%;transform:translateX(-50%);width:max-content;max-width:90%;"
      + "box-sizing:border-box;padding:.4em 1em;border-radius:.45em;background:rgba(12,14,20,.92);color:#fff;"
      + "border:2px solid #fff;line-height:1.35;text-align:left;pointer-events:none;white-space:pre-wrap;overflow-wrap:anywhere;"
      + "font-family:system-ui,Segoe UI,Arial,sans-serif;box-shadow:0 3px 12px rgba(0,0,0,.55);}"
      + ".sal-pz-fb.ok{border-color:#22c55e;}.sal-pz-fb.no{border-color:#ef4444;}";
    document.head.appendChild(s);
  }
  // (dev1318) the message a TextArrow shows: its own, or for a wait 0 the
  // "Spacebar or tap to continue" line
  function pzMsg(P) {
    if (P.msg && P.msg.text) return P.msg;
    if (P.ask) return null;   // (dev1343) a question waits for its answer, not for "any key"
    var m0 = P.msg || {};   // (dev1319) a message with only a place puts this line there
    return (P.t1 == null && P.dur === 0) ? { text: PZ_GO_ON, size: m0.size || 100, x: m0.x, y: m0.y } : null;
  }
  // For the command builder (grid.js VIDEO COMMANDS section).
  window._salPz = { read: pzRead, word: pzWord, box: pzBox, draw: pzDraw, css: pzCss, kinds: PZ_KINDS, colors: PZ_COLORS,
    askOk: ASK_OK, askNo: ASK_NO, askMiss: ASK_MISS,   // (dev1343) what a question says when no words were given
    // (dev1344) questions kept in a row of their own
    qq: { sections: qqSections, parse: qqParse, items: qqItems, find: qqFind, zone: qqZone, tilt: pzTilt, head: QQ_HEAD,
      // (dev1347) the letters between its sections, and the guides beside them
      marks: qqMarks, guided: qqGuided, bare: qqBare, blank: qqBlank, turn: qqTurn,
      // (dev1346) the newer form: its first line read / written, the questions kept for a row, the usual words
      type: qqHead, typeLine: qqHeadLine, secs: qqHeadSecs, fps: qqFps, forRow: qqFor, pickOf: qqPick, ok: QQ_OK, again: QQ_AGAIN, later: QQ_LATER, triesOf: qqTriesOf, gs: qqGs, play: qqPlay },
    holding: function () { return !!(ov && ov.hold); },
    // (dev1352) for the panel: what is held now, and one put up / taken away by it
    held: function () { return ov && ov.hold ? ov.hold.p : null; },
    showNow: function (src, ref, t0, still) { return !!(ov && ov.showNow && ov.showNow(src, ref, t0, still)); },
    showOff: function () { if (ov && ov.showOff) ov.showOff(); },
    // (dev1347) a key while a question is up: true = the question used it (an
    // answer's letter or number, H or ? for the hint). asking = how many
    // answers those letters stand for now (0 = none, or no question is up).
    askKey: function (e) { return !!(ov && ov.hold && ov.hold.p.ask && ov.askKey && ov.askKey(e)); },
    asking: function () { return ov && ov.askN ? ov.askN() : 0; },
    // (dev1316) the builder draws its own copy while the video stands still:
    // the viewer's drawing stays out of sight meanwhile
    quiet: function (on) { if (ov) ov.quiet = !!on; },
    wait: PZ_WAIT, msg: pzMsg, goOn: PZ_GO_ON,
    fonts: PZ_FONT_ORDER, tcolors: PZ_TCOLOR_ORDER, boxT: PZ_BOX_T, rgba: pzRgba,   // (dev1330) a text box's look
    fontCss: function (f) { return PZ_FONTS[f] || PZ_FONTS.plain; } };
  // HTML → its words with the line ends kept, so ";" only switches off a
  // command on its own line.
  function ovPlain(html) {
    var ta = document.createElement("textarea");
    ta.innerHTML = String(html)
      .replace(/<br\s*\/?>|<\/(p|div|h[1-6]|li|blockquote|pre)>/gi, "\n")
      .replace(/<[^>]+>/g, " ");
    return ta.value.replace(/[^\S\n]+/g, " ");
  }
  // A paragraph begins a line as well: bare words may stand right in front of
  // one (a lead like "0.2 /lj" in the public file).
  function ovBreaks(html) { return String(html).replace(/<(?=(?:p|div|h[1-6]|li|blockquote|pre)\b)/gi, "<br><"); }
  function ovParse(ftext) {
    var src = typeof ftext === "string" ? ftext : "";
    if (src.indexOf("(") < 0 && !NL_ANY.test(src)) return [];   // (dev1350) a one-line command has no bracket
    var hit = ovCache.get(src);
    if (hit) return hit;
    // (dev1309) what lies under a cut line of the editor is not read
    var vis = typeof _salApplyCutBelow === "function" ? _salApplyCutBelow(src) : src;
    var out = ovScan(ovPlain(ovBreaks(vis))).filter(function (x) { return !x.off; });
    // (dev1310) a line that names a picture (%p%) gets that picture's address
    var pics = null;
    out.forEach(function (x) {
      if (!x.vname) return;
      if (!pics) pics = (typeof window._salVcPics === "function" && window._salVcPics(vis)) || {};
      x.link = pics[x.vname] || "";
    });
    if (src.length > 50000) return out;   // a text that holds pictures: not kept, it is long and seldom asked twice
    if (ovCache.size > 500) ovCache.clear();
    ovCache.set(src, out);
    return out;
  }
  // (dev1348) THE LOCK (Phil: "Lock means that on 8080: and slam.com, if
  // overlay locked, only overlay will show"): a line of its own in the video's
  // ftext, "start lock overlay" = everything but the questions, "start lock
  // quiz" = the questions alone. Written by the ControlOverlay panel's Lock
  // tab; ";" in front switches it off like any command. → "overlay", "quiz" or
  // "" (none). (dev1350: the older "(Lock: Overlay)" is still read.)
  var OV_LOCK = /^(?:\(\s*lock\s*[:,]?\s*(overlays?|quiz|quizzes|questions?)\s*\)|start\s+lock\s*:?\s*(overlays?|quiz|quizzes|questions?))$/i;
  function ovLockOf(ftext) {
    var src = typeof ftext === "string" ? ftext : "", m;
    if (!/\block\b/i.test(src)) return "";
    var L = ovPlain(ovBreaks(typeof _salApplyCutBelow === "function" ? _salApplyCutBelow(src) : src)).split("\n");
    for (var i = 0; i < L.length; i++) if ((m = OV_LOCK.exec(L[i].trim()))) return /^overlay/i.test(m[1] || m[2]) ? "overlay" : "quiz";
    return "";
  }
  function ovLockLine(k) { return k === "overlay" ? "start lock overlay" : "start lock quiz"; }
  window._salOvLock = { of: ovLockOf, line: ovLockLine, re: OV_LOCK };
  // For the command builder: every overlay command in one line of plain words,
  // the switched-off ones too.
  window._salOvScan = function (text) { return ovScan(String(text == null ? "" : text)); };
  // dur = the video's length, needed by lines timed from its end (fromEnd):
  // until it is known those lines wait.
  function ovEvents(list, dur) {
    var by = {};
    list.forEach(function (x, i) {
      if (x.pause) return;                       // (dev1311) a Pause has no cell
      var t0 = x.t0, t1 = x.t1;
      if (x.fromEnd != null) {
        if (!(dur > 0) || !isFinite(dur)) return;
        t0 = Math.max(0, dur - x.fromEnd); t1 = dur + 86400;   // still up once the video has ended
      }
      // (dev1310) a line with x y has a box of its own ("@" + its number, made
      // in salOvMount); li = which line, for _salOvTweak
      var key = x.x != null ? "@" + i : x.cell;
      // (dev1322) one that travels is laid out at its largest size and made
      // smaller by a transform (syncCells), so a picture that grows stays sharp
      (by[key] = by[key] || []).push({ t0: t0, t1: t1, uid: x.uid, sound: x.sound,
        noloop: x.noloop, free: x.free, scale: ovBig(x), alpha: x.alpha || 0, link: x.link, vname: x.vname, li: i,
        fade: x.fade != null ? x.fade : OV_FADE,   // (dev1311)
        mv: ovMv(x, x.to, x.scale) });
    });
    return noOverlap(by);
  }
  // (dev1322) the largest size a line has, and how it travels (null = it stays)
  function ovBig(x) { return x.to ? Math.max(x.scale, x.to.scale) : x.scale; }
  function ovMv(x, to, sc) {
    return to ? { x0: x.x, y0: x.y, s0: sc, x1: to.x, y1: to.y, s1: to.scale, t0: x.t0, t1: x.t1, big: Math.max(sc, to.scale),
      a0: x.alpha || 0, a1: to.alpha != null ? to.alpha : (x.alpha || 0) } : null;   // (dev1323) transparency too
  }
  // For core.js _mlPublicRows: the overlay lines of an ftext, as written. They
  // are the part of a video row's ftext the public file has to keep.
  // (dev1310) A picture one of them names goes along, as a block with the
  // picture's address written out: core.js makes one <p> of each line, and
  // _salVcPics reads an address in words the same as a pasted picture.
  // (dev1350) A line that names a question goes out as it stands too: the
  // question rows (ltype q) are in the public file themselves.
  // (dev1354) still = a picture row: only its f0000 commands
  window._salOvLines = function (ftext, still) {
    var list = ovParse(ftext).filter(function (x) { return !still || x.still; }), out = list.map(function (x) { return x.src; }).filter(Boolean), done = {};
    list.forEach(function (x) {
      if (!x.vname || !x.link || done[x.vname]) return;
      done[x.vname] = 1;
      out.push("[" + x.vname, x.link, "]");
    });
    // (dev1348) …and the lock, so the site shows what 8080 shows
    var lk = still && !out.length ? "" : ovLockOf(ftext);
    return (lk ? [ovLockLine(lk)] : []).concat(out);
  };
  // For a caption made of the same ftext (_salAnnotParts): the HTML without them.
  // (dev1308) A switched-off line goes too, with its ";".
  window._salOvStrip = function (html) {
    var drop = function (m) { return ovScan(ovPlain(m.replace(/^;[^\S\n]*/, ""))).length ? "" : m; };
    // (dev1311) a Pause first: it runs to the last ")" of its line, and the
    // words of its text boxes may hold brackets of their own
    var h = String(html == null ? "" : html);
    // (dev1350) a command of the one-line layout is a whole line: out it goes.
    // (The first line of a popup written out, "start popup (", is left for
    // _salVcStrip, which takes its other lines along.)
    if (NL_ANY.test(h)) h = h.split(/(<br\s*\/?>|<\/?(?:p|div|h[1-6]|li|ul|ol|blockquote|pre|hr)\b[^>]*>)/i).map(function (s, i) {
      if (i % 2 || !NL_ANY.test(s)) return s;
      var N = nlSplit(ovPlain(s));
      return N && N.fits && !(N.type === "popup" && N.body.indexOf("(") >= 0) ? "" : s;
    }).join("");
    return h
      .replace(/(?:;[^\S\n]*)?\(\s*(?:pause|text\s*arrows?|ask|quiz)\b[^<\n]*\)/gi, drop)   // (dev1343) Ask too
      .replace(/(?:;[^\S\n]*)?\((?:\s|&nbsp;)*lock(?:\s|&nbsp;)*[:,]?(?:\s|&nbsp;)*(?:overlays?|quiz|quizzes|questions?)(?:\s|&nbsp;)*\)/gi, "")   // (dev1348)
      .replace(/(?:;[^\S\n]*)?\([^()<>]*\)/g, drop);
  };

  // (dev1354) A PICTURE OR A TEXT PAGE IN V takes the same commands (f0000).
  // Everything here is built on a video, so such a page gets a stand-in for
  // one: an object with the few things salOvMount and the ControlOverlay panel
  // ask of a video. It "plays" on a clock of its own, which starts when the
  // page is there; the first moment is when its questions come up. box() says
  // where the picture lies in the host, { x, y, w, h, nw, nh } (null = the
  // whole host: a text page); ready() = the page is there.
  window._salStill = function (host, box, ready) {
    var t = 0, last = 0, stood = false, B = function () { return (box && box()) || null; };
    var nop = function () {};
    var v = {
      still: true, muted: false, ended: false, seeking: false, duration: 0, playbackRate: 1,
      addEventListener: nop, removeEventListener: nop, pause: nop, play: nop,
      // stood: the panel is open, the page stands on its one moment
      stand: function (on) { stood = !!on; },
      again: function () { t = 0; last = performance.now(); },
      getBoundingClientRect: function () { return host.getBoundingClientRect(); }
    };
    var get = function (k, f) { Object.defineProperty(v, k, { get: f, set: nop }); };
    get("isConnected", function () { return host.isConnected; });
    get("paused", function () { return stood; });
    get("currentTime", function () {
      if (stood) return nlMid(0, NL_FPS);
      var n = performance.now();
      if (ready && !ready()) { last = n; return t; }
      // a step is never long: a tab that was out of sight does not jump over the questions
      if (last) t += Math.min(0.1, Math.max(0, (n - last) / 1000));
      last = n;
      return t;
    });
    get("offsetParent", function () { return host; });
    get("offsetLeft", function () { var b = B(); return b ? b.x : 0; });
    get("offsetTop", function () { var b = B(); return b ? b.y : 0; });
    get("offsetWidth", function () { var b = B(); return b ? b.w : host.clientWidth; });
    get("offsetHeight", function () { var b = B(); return b ? b.h : host.clientHeight; });
    get("videoWidth", function () { var b = B(); return b ? b.nw : 0; });
    get("videoHeight", function () { var b = B(); return b ? b.nh : 0; });
    return v;
  };

  // (dev1354) The text of a picture or a text page without its f0000 commands
  // (and the lock): the lines go whole, with the paragraph they stand in, so
  // the page has no holes. Only a text that holds such a command is touched.
  // A picture kept in the text under a name ([p … ]) goes too when an f0000
  // line lays it over the page.
  window._salStillStrip = function (html) {
    var src = String(html == null ? "" : html), names = {};
    if (src.indexOf("f0000") < 0) return src;
    var any = false, isCmd = function (s) {
      if (!NL_ANY.test(s)) return false;
      var N = nlSplit(ovPlain(s)), m;
      if (!N || !N.fits || !(N.still || N.type === "lock")) return false;
      if (N.still) any = true;
      if (N.still && (m = /^%\s*([a-z]\w*)\s*%/i.exec(N.body)) && N.type === "overlay") names[m[1].toLowerCase()] = 1;
      return true;
    };
    var cut = function (inner) {   // the lines of one block → what is left, or null: nothing
      var L = inner.split(/<br\s*\/?>/i), K = L.filter(function (l) { return !isCmd(l); });
      return K.length === L.length ? inner : (K.some(function (l) { return /<(?:img|video|iframe)\b/i.test(l) || ovPlain(l).trim(); }) ? K.join("<br>") : null);
    };
    var B = "p|div|h[1-6]|li|blockquote|pre|ul|ol|hr|table|tr|td|th|details|summary";
    var out = src.replace(new RegExp("<(p|div|h[1-6]|li|blockquote|pre)\\b[^>]*>((?:(?!<\\/?(?:" + B + ")\\b)[\\s\\S])*)<\\/\\1>", "gi"), function (all, tag, inner) {
      var r = cut(inner);
      return r === inner ? all : (r == null ? "" : all.slice(0, all.indexOf(">") + 1) + r + "</" + tag + ">");
    });
    if (out === src && !/<(?:p|div|h[1-6]|li)\b/i.test(src)) { var r0 = cut(src); out = r0 == null ? "" : r0; }   // plain words, no paragraphs
    if (!any) return src;
    if (Object.keys(names).length) {
      var tpl = document.createElement("template");
      tpl.innerHTML = out;
      var kids = Array.prototype.slice.call(tpl.content.childNodes), T = kids.map(function (n) { return (n.textContent || "").replace(/\s+/g, " ").trim(); });
      for (var i = 0; i < kids.length; i++) {
        var m = /^\[\s*([a-z]\w*)$/i.exec(T[i]), j = m && names[m[1].toLowerCase()] ? T.indexOf("]", i) : -1;
        if (j < 0) continue;
        for (; i <= j; i++) kids[i].remove();
        i--;
      }
      out = tpl.innerHTML;
    }
    return out;
  };
  // The rows whose page takes f0000 commands in V: a picture, or a text page
  // (no link, or a web page's words). Not a video of any kind, not a question row.
  window._salStillRow = function (row) {
    if (!row || String(row.ltype || "").trim().toLowerCase() === "q") return false;
    var k = typeof window.rowMediaKind === "function" ? window.rowMediaKind(row) : "";
    if (k === "video") return false;
    return k === "image" || !String(row.link || "").trim() || (typeof window._salLinkTextRow === "function" && !!window._salLinkTextRow(row));
  };

  var ov = null;
  function ovClose() {
    var S = ov;
    if (!S) return;
    ov = null;
    cancelAnimationFrame(S.raf);
    try { if (S.ro) S.ro.disconnect(); } catch (_) {}
    S.off.forEach(function (f) { try { f(); } catch (_) {} });
    emptyCells(S);
    S.layer.remove();
  }
  window.salOvClose = ovClose;
  // (dev1346) the questions of one spot, each handing on to the next
  function ovAskChain(run) {
    run.sort(function (a, b) { return a.i - b.i; });
    // (dev1352) those on the very same frame go by their number, f3126.1 f3126.2
    run.map(function (a) { return a.P.t0; }).filter(function (t, i, A) { return A.indexOf(t) === i; }).forEach(function (t) {
      var at = [], A = run.filter(function (a, i) { if (a.P.t0 !== t) return false; at.push(i); return true; });
      if (A.length > 1) nlOrder(A, function (a) { return a.P.ord; }).forEach(function (a, i) { run[at[i]] = a; });
    });
    // (dev1469) QUESTIONS OF TWO QUIZ ROWS AT ONE SPOT (Phil: "give it both
    // quizzes, with chip at top easier quiz or harder quiz to shift quizzes"):
    // one quiz is asked, the first one written; each question carries a chip
    // per other quiz, which starts that one from its first question. After the
    // last question of the quiz in hand the video plays on.
    var uids = [];
    if (run.length > 1 && run.every(function (a) { return a.P.ref; })) run.forEach(function (a) { var u = String(a.P.ref.uid).toLowerCase(); if (uids.indexOf(u) < 0) uids.push(u); });
    if (uids.length > 1) {
      var G = uids.map(function (u) { return run.filter(function (a) { return String(a.P.ref.uid).toLowerCase() === u; }); });
      var info = G.map(function (g, i) { return { P: g[0].P, level: qqLevel(uids[i]) }; });
      G.forEach(function (g, gi) {
        for (var k = 0; k + 1 < g.length; k++) { g[k].P.next = g[k + 1].P; g[k + 1].P.chained = true; }
        if (gi > 0) g[0].P.chained = true;
        var alts = [];
        info.forEach(function (x, xi) {
          if (xi === gi) return;
          var mine = info[gi].level;
          alts.push({ P: x.P, label: x.level && mine && x.level !== mine ? (x.level > mine ? "Harder quiz" : "Easier quiz") : "Other quiz" });
        });
        g.forEach(function (a) { a.P.alts = alts; });
      });
      return;
    }
    for (var j = 0; j + 1 < run.length; j++) { run[j].P.next = run[j + 1].P; run[j + 1].P.chained = true; }
  }
  window.salOvMount = function (host, vid, row) {
    ovClose();
    var all = (host && vid && row) ? ovParse(row.ftext) : [];
    if (vid && vid.still) all = all.filter(function (x) { return x.still; });   // (dev1354) no frames there: the f0000 ones alone
    var lock = all.length || (row && row.ftext) ? ovLockOf(row.ftext) : "";   // (dev1348)
    // (dev1311) the Pause lines are kept apart: they have no cell
    var list = all.filter(function (x) { return !x.pause; });
    // (dev1346) the row the questions are looked up for (the builder's stand-in
    // row has no UID of its own: it says which row it stands in for)
    var forUid = row ? (row.UID != null ? row.UID : row.qqUid) : null;
    var asked = [];   // (dev1350) the same question named twice at one spot: asked once
    var pauses = all.filter(function (x) { return x.pause && x.t1 == null; })
      .filter(function (x) {
        if (!x.ref) return true;
        var id = (x.ref.uid + "." + x.ref.n).toLowerCase();
        if (asked.some(function (a) { return a.id === id && Math.abs(a.t0 - x.t0) < 0.05; })) return false;
        asked.push({ id: id, t0: x.t0 });
        return true;
      })
      .map(function (x) {
        var P = { t0: x.t0, dur: x.dur, items: x.items, msg: x.msg, armed: true, ask: !!x.ask, once: !!x.once, say: x.say || null, ord: x.ord || 0, src: x.src };   // (dev1343) ask (dev1352) ord, src
        if (x.ref) {                       // (dev1344) its words are in a question row
          var q = qqFind(x.ref, forUid, x.t0);   // (dev1350) t0: which of its first lines counts
          if (!q) return null;             // no such question (any more): the video plays on
          P.items = q.items.concat(x.items); P.msg = x.msg || q.msg; P.ref = x.ref;
          // (dev1348) a triesN on the line that names it counts, as "once" does
          P.say = q.say && x.tries != null ? qqSay(q.say.ok, q.say.again, q.say.later, q.say.expl, x.tries) : q.say || P.say;
        }
        return P;
      }).filter(Boolean);
    // (dev1346) questions at one spot are asked one after the other: the
    // first holds the video, each next one comes up when the one before is done
    var askList = pauses.filter(function (P) { return P.ask; })
      .map(function (P, i) { return { P: P, i: i }; })
      .sort(function (a, b) { return a.P.t0 - b.P.t0 || a.i - b.i; });
    // One spot = those within 0.05 s of the first of them (a spot written as
    // t104.2 and one written as f3126 are the same picture). Inside a spot
    // they come in the order they are written, not by that hair of time.
    var askRun = null;
    askList.forEach(function (a) {
      if (askRun && a.P.t0 - askRun[0].P.t0 < 0.05) askRun.push(a);
      else {
        if (askRun) ovAskChain(askRun);
        askRun = [a];
      }
    });
    if (askRun) ovAskChain(askRun);
    // (dev1316) TextArrows that show from-to while the video plays on
    var shows = all.filter(function (x) { return x.pause && x.t1 != null; })
      .map(function (x, i) { return { t0: x.t0, t1: x.t1, items: x.items, msg: x.msg, id: i }; });
    // (dev1348) locked to one kind: the other is left out, for every viewer
    if (lock === "overlay") pauses = pauses.filter(function (P) { return !P.ask; });
    else if (lock === "quiz") { pauses = pauses.filter(function (P) { return P.ask; }); list = []; shows = []; }
    if (!list.length && !pauses.length && !shows.length) return false;
    // (dev1310) row.pv = the line the command builder is working on: its place,
    // size and transparency may change while it is up (_salOvTweak), so this
    // mount gets its own copy of the lines
    var pvI = -1;
    if (row.pv) {
      list = list.map(function (x) { var c = {}; for (var k in x) c[k] = x[k]; return c; });
      for (var pi = list.length - 1; pi >= 0; pi--) if (list[pi].src === row.pv) { pvI = pi; break; }
    }
    css();
    var layer = document.createElement("div");
    layer.className = "sal-ov";
    layer.style.gridTemplateColumns = "repeat(" + OV_N + ",1fr)";
    layer.style.gridTemplateRows = "repeat(" + OV_N + ",1fr)";
    var hasEnd = list.some(function (x) { return x.fromEnd != null; });
    var S = {
      layer: layer, cells: mkCells(layer, OV_N, false), shown: {}, cur: {}, warm: {},
      events: ovEvents(list, vid.duration), video: vid, raf: 0, ro: null, off: [],
      muted: function () { return vid.muted; },   // the viewer's own mute silences the cells too
      // (dev1223) YouTube insets: one plain player at the moment, no warm-up
      // (Phil: simple first, to debug place and timing); see fillCell
      simpleYt: true, ytWarm: YT_LEAD,  // (dev1227) warmed YT_LEAD s ahead, out of sight
      list: list, pvI: pvI
    };
    // (dev1310) a line with x y: a box of its own, one cell in size, there
    list.forEach(function (x, i) {
      if (x.x == null) return;
      var at = document.createElement("div");
      at.className = "ss-cell ss-rim";
      ovAt(at, x.x, x.y);
      layer.appendChild(at);
      S.cells["@" + i] = at;
    });
    // (dev1221) Over the whole visible screen (the host), not just the picture:
    // Phil's cells are places on the screen, bars included.
    var place = function () {
      layer.style.left = "0px";
      layer.style.top = "0px";
      layer.style.width = "100%";
      layer.style.height = "100%";
    };
    var on = function (type, fn) {
      vid.addEventListener(type, fn);
      S.off.push(function () { vid.removeEventListener(type, fn); });
    };
    // (dev1307) (OverlayAtEnd: UID, 5) with no cell: one more cell, the size of
    // the whole layer, over the others. Its picture is fitted, not cropped.
    if (list.some(function (x) { return x.cell === "full"; })) {
      var fullEl = document.createElement("div");
      fullEl.className = "ss-cell ss-rim ss-full";
      fullEl.style.gridRow = "1 / -1"; fullEl.style.gridColumn = "1 / -1";
      layer.appendChild(fullEl);
      S.cells.full = fullEl;
    }
    // …and lines timed from the end get their seconds once the length is known
    var retime = function () { if (hasEnd) S.events = ovEvents(list, vid.duration); };
    on("loadedmetadata", function () { place(); retime(); });
    on("durationchange", retime);
    on("play", function () { insetsRun(S, "play", false); });
    on("pause", function () {                                      // YouTube cells play on
      // (dev1307) the pause that IS the end of the video leaves the cells running
      if (hasEnd && (vid.ended || (vid.duration > 0 && vid.currentTime >= vid.duration - 0.3))) return;
      insetsRun(S, "pause", false);
    });
    on("volumechange", function () {
      Object.keys(S.cells).forEach(function (k) {
        var rv = S.cells[k].querySelector("video");
        if (rv && S.shown[k]) rv.muted = !S.shown[k].sound || vid.muted;
      });
    });
    host.appendChild(layer);
    place();
    if (typeof ResizeObserver !== "undefined") {
      try { S.ro = new ResizeObserver(place); S.ro.observe(host); } catch (_) {}
    }
    ov = S;
    // (dev1311) PAUSE lines. When the video plays across the moment of one, it
    // is stopped here, the arrows and words of that line come up on the
    // picture, and after its seconds the video goes on. Space, ▶ or a tap on
    // the picture (anything that plays it) goes on at once; a jump lets go too.
    // A line that has just held does not hold again until the video is 0.3 s
    // away from it, so going on from there never stops a second time.
    var pzEl = null, pzKey = "";
    // (dev1316) items = what to draw; id = which of them, so a change of set redraws
    var pzPlace = function (P, id) {
      var b = pzBox(host, vid);
      if (!b) return;
      var key = [b.x, b.y, b.w, b.h].map(Math.round).join(",") + "|" + (id || "");
      if (key === pzKey) return;
      pzKey = key;
      pzEl.style.left = b.x + "px"; pzEl.style.top = b.y + "px";
      pzEl.style.width = b.w + "px"; pzEl.style.height = b.h + "px";
      pzDraw(pzEl, P.items, b.w, b.h, pzMsg(P));
    };
    var pzHas = function (P) { return !!(P.items.length || pzMsg(P)); };   // (dev1318) anything to show
    var pzShowing = "";   // (dev1316) the from-to TextArrows up now ("" = none)
    var pzMake = function () {
      if (!pzEl) { pzCss(); pzEl = document.createElement("div"); pzEl.className = "sal-pz"; layer.appendChild(pzEl); }
    };
    var btnFix = function () { try { if (typeof vpUpdatePlayBtn === "function") vpUpdatePlayBtn(); } catch (_) {} };
    // (dev1343) A QUESTION (Ask). Its answer boxes and click areas are in a
    // layer of their own BESIDE the video box (like the opening popup: inside
    // it, V's own press catcher would lie over them), with a box that sits on
    // the picture. askSt = how far the viewer is with the one that is up.
    var askL = null, askB = null, askSt = null, askKey = "";
    var askPlace = function () {
      var b = pzBox(host, vid);
      if (!b || !askB) return false;
      var hx = host.offsetParent === askL.parentNode ? host.offsetLeft : 0, hy = host.offsetParent === askL.parentNode ? host.offsetTop : 0;
      var key = [b.x + hx, b.y + hy, b.w, b.h].map(Math.round).join(",");
      if (key === askKey) return false;
      askKey = key;
      askB.style.left = (b.x + hx) + "px"; askB.style.top = (b.y + hy) + "px";
      askB.style.width = b.w + "px"; askB.style.height = b.h + "px";
      return true;
    };
    var askDraw = function () {
      var st = askSt;
      if (!st || !askB) return;
      askKey = ""; askPlace();
      var P = st.P, W = askB.clientWidth || parseFloat(askB.style.width) || 0, H = askB.clientHeight || parseFloat(askB.style.height) || 0;
      askB.textContent = "";
      var areas = P.items.some(function (q) { return q.type === "area"; });
      askB.classList.toggle("sal-ask-click", areas && !st.done);
      pzAsk(askB, P.items, W, H, st, false);
      if (st.miss) {
        var x = document.createElement("div");
        x.className = "sal-pz-miss"; x.textContent = "✕";
        x.style.left = st.miss.x + "%"; x.style.top = st.miss.y + "%";
        askB.appendChild(x);
      }
      // what the viewer is told, where the message would be; a message at the
      // bottom makes room for it
      var mEl = pzEl ? pzEl.querySelector(".sal-pz-msg") : null, placed = !!(P.msg && P.msg.x != null && P.msg.y != null);
      if (mEl) mEl.style.visibility = st.fb && !placed ? "hidden" : "";
      askQuit(st, H);
      if (st.fb) {
        var f = document.createElement("div");
        f.className = "sal-pz-fb " + (st.fb.ok ? "ok" : "no");
        f.textContent = st.fb.text;
        f.style.fontSize = Math.max(11, H * PZ_TEXT * 1.1).toFixed(1) + "px";
        // (dev1346) once it is answered: the explanatory text (after the right
        // answer only: it would give the answer away), and a button to go on
        // when there is that text to read or another question waits here
        var mo = askMore(st), ex = mo.ex, scr = null;
        st.sq = null;
        if (mo.go) {
          f.classList.add("more");
          if (ex) { var xd = document.createElement("div"); xd.className = "sal-pz-expl"; window._salSrcFill(xd, ex, function () { st.stay = true; }); f.appendChild(xd); }   // (dev1467) a source opened: the countdown waits
          var gw = document.createElement("div"), go = document.createElement("span"), sq = document.createElement("span");
          gw.className = "sal-pz-gorow";
          go.className = "sal-pz-go"; go.setAttribute("role", "button");
          go.textContent = P.next ? "Next question" : "Continue";
          // (dev1356) the seconds left; a click or a tap on it = choose how many
          sq.className = "sal-pz-sq" + (st.pick ? " on" : ""); sq.setAttribute("role", "button");
          sq.setAttribute("aria-label", "Seconds before it goes on by itself: " + askSecs() + ". Change");
          sq.textContent = st.pick ? String(askSecs()) : askLeft(st);
          gw.appendChild(go); gw.appendChild(sq);
          // (dev1470) said beside the number on the first question of a series
          // (Phil: "click number to change wait time")
          if (!S.tipSt) S.tipSt = st;
          if (S.tipSt === st && !st.pick) {
            var tp = document.createElement("span");
            tp.textContent = "click number to change wait time";
            tp.style.cssText = "margin-left:.6em;font-size:.72em;font-weight:400;opacity:.85;align-self:center;";
            gw.appendChild(tp);
          }
          f.appendChild(gw);
          if (st.pick) {
            f.classList.add("pick");
            var pk = document.createElement("div"), pr = document.createElement("div");
            pk.className = "sal-pz-secs"; pk.textContent = "Seconds before it goes on by itself (0 = it waits for you)";
            for (var n = 0; n <= ASK_SECS_MAX; n++) {   // (dev1469) from 0
              var ns = document.createElement("span");
              ns.setAttribute("role", "button"); ns.setAttribute("data-s", n);
              if (n === askSecs()) ns.className = "on";
              ns.textContent = n; pr.appendChild(ns);
            }
            pk.appendChild(pr); f.appendChild(pk);
            scr = f;
          } else st.sq = sq;
        }
        askB.appendChild(f);
        if (scr) scr.scrollTop = scr.scrollHeight;   // a long text: the numbers are under it
      }
    };
    // (dev1357) NO MORE QUIZZES (Phil: "different-color and maybe transparent
    // button above each question"), right over the question. With no room over
    // it the column is moved down for it, as far as there is room under it; a
    // click question, which has no column, has it at the top of the picture.
    // All in the page's own measures, so a phone held upright is right too.
    var askQuit = function (st, H) {
      var x = document.createElement("div"), k = askB.querySelector(".sal-pz-stack"), b = pzBox(host, vid);
      x.className = "sal-pz-quit"; x.setAttribute("role", "button");
      x.textContent = "No more quizzes";
      x.style.fontSize = Math.max(12, Math.min(22, H * PZ_TEXT * 0.8)).toFixed(1) + "px";
      if (!st.pick) x.style.zIndex = "1";   // over a long explanatory text, not over the numbers 1-20
      askB.appendChild(x);
      // (dev1469) a chip per other quiz asked at this spot, to the right of it
      var alt = function () {
        var L = st.P.alts || [], left = x.offsetLeft + (x.classList.contains("top") ? x.offsetWidth / 2 : x.offsetWidth) + 8;
        L.forEach(function (a, i) {
          var c = document.createElement("div");
          c.className = "sal-pz-quit sal-pz-alt"; c.setAttribute("role", "button"); c.setAttribute("data-g", i);
          c.textContent = a.label;
          c.style.fontSize = x.style.fontSize; c.style.zIndex = x.style.zIndex;
          c.style.background = "rgba(13,110,120,.6)"; c.style.borderColor = "rgba(165,243,252,.85)";
          c.style.top = x.offsetTop + "px"; c.style.left = left + "px";
          askB.appendChild(c);
          left += c.offsetWidth + 8;
        });
        // (dev1470) …and one for the whole quiz on one page (vp.js), when the
        // question is kept in a quiz row
        if (st.P.ref && typeof window._salQuizAll === "function") {
          var c2 = document.createElement("div");
          c2.className = "sal-pz-quit sal-pz-all"; c2.setAttribute("role", "button");
          c2.textContent = "All at once";
          c2.style.fontSize = x.style.fontSize; c2.style.zIndex = x.style.zIndex;
          c2.style.background = "rgba(30,64,140,.6)"; c2.style.borderColor = "rgba(191,219,254,.85)";
          c2.style.top = x.offsetTop + "px"; c2.style.left = left + "px";
          askB.appendChild(c2);
        }
      };
      if (!k || !b) { x.classList.add("top"); alt(); return; }
      var inb = k.classList.contains("inbox"), kh = k.offsetHeight, kt = k.offsetTop - (!inb && k.classList.contains("hasq") ? kh / 2 : 0);
      var kl = k.offsetLeft - (inb ? 0 : k.offsetWidth / 2), xh = x.offsetHeight + 6, lo = 4 - b.y, hi = host.clientHeight - b.y - 4;
      var down = Math.max(0, Math.min(lo + xh - kt, hi - kt - kh));
      if (down > 0) k.style.marginTop = down.toFixed(1) + "px";
      x.style.top = Math.max(lo, kt + down - xh).toFixed(1) + "px";
      x.style.left = Math.max(4 - b.x, kl).toFixed(1) + "px";
      alt();
    };
    // …pressed: this question goes and the ones still to come here with it. A
    // video plays on and asks nothing more while it is open, a picture or a
    // page is left as it is, a question row played by itself is left (vid.onAskEnd).
    var askNone = function () {
      var st = askSt;
      if (!S.hold || !S.hold.p.ask || !st) return;
      if (!st.done) choose(S.hold.p, "quit", { ask: true, right: false, tries: st.tries, skipped: true, quit: true });
      // with the ControlOverlay panel open they are still wanted there
      if (!(window.salCb && window.salCb.isOpen && window.salCb.isOpen())) S.noAsk = true;
      holdEnd(true, true);
    };
    // (dev1356) what stands under "Correct": ex = the explanatory text, go =
    // whether there is a button to go on (with its countdown)
    var askMore = function (st) {
      var ex = st.done && st.fb && st.fb.ok && st.P.say && st.P.say.expl ? st.P.say.expl : "";
      return { ex: ex, go: !!(st.done && (ex || st.P.next)) };
    };
    var askLeft = function (st) { return st.wait ? "0" : String(Math.max(1, Math.ceil(st.left / 1000))); };   // (dev1469) wait: 0 was picked
    // One step of the countdown, with every picture of the screen. true = it
    // ran out and went on. It stands still while the numbers are up, while the
    // panel draws its own copy, and in a tab that is out of sight (a step is
    // never long).
    var askTick = function () {
      var st = askSt, now = performance.now(), d = Math.min(250, Math.max(0, now - st.lt));
      st.lt = now;
      if (S.quiet || st.pick || st.stay || st.wait) return false;   // (dev1467) stay: a source was opened
      st.left -= d;
      if (st.left <= 0) { askOn(); return true; }
      if (st.sq) { var w = askLeft(st); if (st.sq.textContent !== w) st.sq.textContent = w; }
      return false;
    };
    // The numbers 1-20 shown, or shut again; n = the one picked. The countdown
    // then starts over.
    var askPick = function (n) {
      var st = askSt;
      if (!st || st.left == null) return;
      if (n != null && n >= 0 && n <= ASK_SECS_MAX) askSecsSet(n);
      st.pick = !(st.pick || n);
      if (!st.pick) { st.left = askSecs() * 1000; st.wait = !st.left; st.lt = performance.now(); }
      askDraw();
    };
    var askOpen = function (P) {
      if (!askL) {
        pzCss();
        askL = document.createElement("div"); askL.className = "sal-ask";
        askB = document.createElement("div"); askB.className = "sal-ask-box";
        askL.appendChild(askB);
        (host.parentNode || host).appendChild(askL);
        S.off.push(function () { askL.remove(); });
        // presses on an answer (or, with click areas, anywhere on the picture)
        // are the question's alone: V's tap, hold and swipe never see them
        ["pointerdown", "mousedown", "touchstart", "dblclick"].forEach(function (t) {
          askB.addEventListener(t, function (e) { e.stopPropagation(); });
        });
        askB.addEventListener("click", function (e) {
          e.stopPropagation();
          var st = askSt;
          if (!st || !S.hold) return;
          e.preventDefault();
          if (e.target && e.target.closest && e.target.closest(".sal-pz-all")) { try { window._salQuizAll(st.P.ref.uid); } catch (_) {} return; }   // (dev1470) the whole quiz on one page
          var ag = e.target && e.target.closest ? e.target.closest(".sal-pz-alt") : null;   // (dev1469) the other quiz
          if (ag) { askAlt(+ag.getAttribute("data-g")); return; }
          if (e.target && e.target.closest && e.target.closest(".sal-pz-quit")) { askNone(); return; }   // (dev1357)
          if (st.done) {                                    // a tap once it is over: on (dev1346: to the next question here, else the video)
            var at = e.target && e.target.closest ? e.target : null, sn = at && at.closest(".sal-pz-secs span");   // (dev1356)
            if (sn) { askPick(+sn.getAttribute("data-s")); return; }
            if (at && at.closest(".sal-pz-sq")) { askPick(); return; }
            if (st.pick && !(at && at.closest(".sal-pz-go"))) return;   // beside a number: not a choice
            askOn(); return;
          }
          if (performance.now() - st.at < ASK_FRESH / 2) return;   // (dev1356) meant for the question before
          if (e.target && e.target.closest && e.target.closest(".sal-pz-hint")) { askHint(); return; }   // (dev1347)
          var a = e.target && e.target.closest ? e.target.closest(".sal-pz-ans") : null;
          if (a) { askGive(+a.getAttribute("data-i"), null); return; }
          var r = askB.getBoundingClientRect();
          if (!(r.width > 0 && r.height > 0)) return;
          var px = (e.clientX - r.left) / r.width * 100, py = (e.clientY - r.top) / r.height * 100, hit = -1, best = Infinity, any = false;
          st.P.items.forEach(function (q, i) {
            if (q.type !== "area") return;
            any = true;
            var d = pzAreaHit(q, px, py, r.width, r.height);   // (dev1344) rectangles and tilt too
            if (d < best) { best = d; hit = i; }
          });
          if (any) askGive(hit, { x: px, y: py });
        });
      }
      askSt = { P: P, marks: {}, fb: null, miss: null, done: false, tries: 0, at: performance.now() };   // (dev1356) at; then doneAt, left / lt (the countdown), pick, sq
      askL.style.bottom = host.style.bottom || "0px";
      askL.style.display = S.quiet ? "none" : "block";
      askDraw();
    };
    // (dev1347) the hint opened, or shut again
    var askHint = function () {
      var st = askSt;
      if (!st || st.done) return;
      st.hint = !st.hint;
      if (st.hint) { st.hinted = true; st.fb = null; }   // what was said about the last try makes room for it
      askDraw();
    };
    // The viewer's answer: i = the item picked (an answer box or a click area),
    // -1 = a click on no area (pt = where, per cent of the picture).
    var askGive = function (i, pt) {
      var st = askSt;
      if (!st || st.done || !S.hold) return;
      var P = st.P, it = i >= 0 ? P.items[i] : null, ok = !!(it && it.ok), isBox = !!it && it.type === "ans";
      st.tries++;
      st.miss = it ? null : pt;
      if (it) st.marks[i] = ok ? "ok" : "no";
      var words, out = false, sy = P.say;
      if (sy) {
        // (dev1346) the newer form: its own words; after the last wrong try
        // the viewer is sent on, and the right answer is NOT shown (it is to
        // be come back to)
        var lim = P.once ? 1 : sy.tries, own = it && it.fb ? it.fb : "";
        out = !ok && lim > 0 && st.tries >= lim;
        words = ok ? (own || sy.ok) : (own ? own + "\n" : "") + (out ? sy.later : sy.again);
      } else {
        words = it && it.fb ? it.fb : (ok ? ASK_OK : (it && isBox ? ASK_NO : ASK_MISS));
        out = !ok && !!P.once;
        if (out) {                                          // one try: the right one is shown
          P.items.forEach(function (q, k) { if ((q.type === "ans" || q.type === "area") && q.ok) st.marks[k] = "ok"; });
        } else if (!ok) words += (/\n/.test(words) || words.length > 40 ? "\n" : " ") + ASK_AGAIN;
      }
      st.fb = { text: words, ok: ok };
      var letter = isBox ? String.fromCharCode(65 + pzAnsList(P.items).indexOf(i)) : (it ? "area" : "miss");
      var rec = { ask: true, right: ok, tries: st.tries, answer: isBox ? it.text : (pt ? Math.round(pt.x) + "," + Math.round(pt.y) : "") };
      if (out) rec.gaveUp = true;                           // (dev1346) no tries left
      if (st.hinted) rec.hint = true;                       // (dev1347) it was answered with the hint read
      if (P.ref) rec.q = P.ref.uid + "." + P.ref.n;         // (dev1346) which kept question it was
      choose(P, letter, rec);
      if (ok || out) {
        st.done = true;
        st.doneAt = performance.now();
        // long enough to read what was said; any key or a tap goes on at once.
        // (dev1356) With a button to go on, the viewer's own countdown does it.
        var btn = askMore(st).go;
        if (btn) { st.left = askSecs() * 1000; st.wait = !st.left; st.lt = st.doneAt; }
        S.hold.until = btn ? Infinity
          : st.doneAt + Math.max(1800, Math.min(9000, 1200 + words.length * 60)) + (ok ? 0 : 1200);
      }
      askDraw();
    };
    // (dev1346) On from a question that is done: the next one at this spot,
    // or else the video plays on.
    // (dev1469) the other quiz asked at this spot, from its first question
    var askAlt = function (i) {
      var st = askSt, a = st && st.P.alts ? st.P.alts[i] : null;
      if (!a || !S.hold) return;
      S.hold = null;
      askSt = null;
      if (askB) askB.textContent = "";
      holdStart(a.P);
    };
    var askOn = function () {
      var nx = S.hold && askSt && askSt.done ? S.hold.p.next : null;
      if (!nx) { holdEnd(true); return; }
      S.hold = null;
      askSt = null;
      if (askB) askB.textContent = "";
      holdStart(nx);
    };
    var holdStart = function (P) {
      P.armed = false;
      // (dev1318) a wait of 0 = until the viewer goes on: Space, a tap or any key
      S.hold = { p: P, until: P.dur > 0 ? performance.now() + P.dur * 1000 : Infinity };
      try { vid.pause(); } catch (_) {}
      btnFix();
      pzShowing = "";
      if (P.ask || pzHas(P)) {
        // (dev1346) The video is put ON the spot: by the time it has
        // been stopped it is a frame or two past it, and a click zone was
        // drawn on that one frame. (The seeking this raises must not end the
        // hold: S.hold.snap says where it goes.)
        if (isFinite(P.t0) && Math.abs(vid.currentTime - P.t0) > 0.0005 && Math.abs(vid.currentTime - P.t0) < 0.5) {
          S.hold.snap = P.t0;
          try { vid.currentTime = P.t0; } catch (_) {}
        }
      }                                                     // (dev1351) …for a TextArrow that waits too
      if (P.ask) {                                          // (dev1343)
        S.hold.until = Infinity;
        if (pzHas(P)) { pzMake(); pzKey = ""; pzPlace(P, "hold"); pzEl.style.opacity = S.quiet ? "0" : "1"; }
        else if (pzEl) pzEl.style.opacity = "0";
        if (vid.onAsk) { try { vid.onAsk(P); } catch (_) {} }   // (dev1357) a question row played by itself: its picture
        askOpen(P);
        return;
      }
      if (!pzHas(P)) { if (pzEl) pzEl.style.opacity = "0"; return; }
      pzMake();
      pzKey = "";
      pzPlace(P, "hold");
      pzEl.style.opacity = S.quiet ? "0" : "1";
    };
    var holdEnd = function (goOn, quit) {
      if (!S.hold) return;
      var asked = !!S.hold.p.ask;
      S.hold = null;
      if (pzEl) pzEl.style.opacity = "0";
      if (askSt) { askSt = null; if (askL) askL.style.display = "none"; if (askB) askB.textContent = ""; }   // (dev1343)
      if (goOn && vid.isConnected && vid.paused && !vid.ended) {
        var p = vid.play(); if (p && p.catch) p.catch(function () {});
        btnFix();
      }
      if (goOn && asked && vid.onAskEnd) { try { vid.onAskEnd(!!quit); } catch (_) {} }   // (dev1357)
    };
    // (dev1318) what the viewer did to go on from a wait 0 is kept as their
    // choice: window._salCoChoices (newest last), window._salCoChoice, and a
    // "salCoChoice" event on window. key = the key's name ("Space", "a", "Enter"…)
    // or "tap" (anything else that played the video). Nothing uses it yet.
    // (dev1343) An answer to a question is kept the same way, with more said:
    // ask true, right (true / false), tries (which try this was), answer (the
    // words of the box, or where the click was); key = the box's letter,
    // "area", "miss", or "skip" (the video was played on without an answer).
    var choose = function (P, key, more) {
      var c = { key: key, t: P.t0, uid: row.UID != null ? String(row.UID) : "", at: Date.now() };
      if (more) for (var mk in more) c[mk] = more[mk];
      try {
        (window._salCoChoices = window._salCoChoices || []).push(c);
        window._salCoChoice = c;
        window.dispatchEvent(new CustomEvent("salCoChoice", { detail: c }));
      } catch (_) {}
    };
    // (dev1352) The ControlOverlay panel's Go, and a command held with the
    // mouse: the question (or waiting TextArrow) of line src, or the one that
    // names ref at t0, comes up now, as when the video had played into it.
    // still = it stays until it is taken away. false = it is not among them.
    S.showNow = function (src, ref, t0, still) {
      var id = ref ? (ref.uid + "." + ref.n).toLowerCase() : "";
      var P = pauses.filter(function (q) { return src && q.src === src; })[0]
        || pauses.filter(function (q) { return id && q.ref && (q.ref.uid + "." + q.ref.n).toLowerCase() === id && Math.abs(q.t0 - t0) < 0.05; })[0];
      if (!P) return false;
      holdEnd(false);
      try { vid.pause(); if (Math.abs(vid.currentTime - P.t0) > 0.0005) vid.currentTime = P.t0; } catch (_) {}
      holdStart(P);
      S.hold.snap = P.t0;
      if (still) S.hold.until = Infinity;
      return true;
    };
    S.showOff = function () { holdEnd(false); };
    if (pauses.length) {
      S.hold = null; S.lastT = null;
      // (dev1324) where the video was last started or put: a wait does not
      // hold a video started right at its moment (G, then Space)
      S.playAt = null;
      on("play", function () {
        S.playAt = vid.currentTime;
        // (dev1346) a question that is done, with another one waiting at this
        // spot: Space (or ▶) brings that one up, the video stays where it is
        if (S.hold && S.hold.p.ask && askSt && askSt.done && S.hold.p.next) { askOn(); return; }
        // (dev1356) …and one that came up this moment stays
        if (S.hold && S.hold.p.ask && askSt && !askSt.done && performance.now() - askSt.at < ASK_FRESH) {
          try { vid.pause(); } catch (_) {}
          btnFix();
          return;
        }
        if (S.hold && S.hold.until === Infinity && !(askSt && askSt.done)) {
          if (S.hold.p.ask) choose(S.hold.p, "skip", { ask: true, right: false, tries: askSt ? askSt.tries : 0, skipped: true });   // (dev1343)
          else choose(S.hold.p, "tap");
        }
        holdEnd(false);
      });
      on("seeking", function () {
        // (dev1346) the hold's own move onto its spot is not a jump away from it
        if (S.hold && S.hold.snap != null && Math.abs(vid.currentTime - S.hold.snap) < 0.002) return;
        S.playAt = vid.currentTime; holdEnd(false);
      });
      // (dev1318) a wait 0: any key goes on (and is the choice). Esc, keys
      // with Ctrl / Alt / Win, F1-F12 and typing in a box keep their own work.
      var anyKey = function (e) {
        if (ov !== S || !S.hold) return;
        if (!S.hold.p.ask && S.hold.until !== Infinity) return;
        var k = e.key || "", tg = e.target, tn = tg && tg.tagName;
        var eat = function () { e.preventDefault(); e.stopImmediatePropagation(); return true; };
        if (k === "Escape" && S.hold.p.ask && askSt && askSt.pick && !S.quiet) { askPick(); return eat(); }   // (dev1356) the numbers 1-20 are shut first
        if (!k || k === "Escape" || e.ctrlKey || e.altKey || e.metaKey) return;
        if (/^(Shift|Control|Alt|Meta|CapsLock|NumLock|ScrollLock|Fn|OS|Dead|Unidentified|F\d{1,2})$/.test(k)) return;
        if (tn === "INPUT" || tn === "TEXTAREA" || tn === "SELECT" || (tg && tg.isContentEditable)) return;
        // (dev1343) a question: only the letter (or number) of an answer box is
        // its key. Everything else keeps its own work, so Space still plays
        // the video on (= no answer given).
        if (S.hold.p.ask) {
          if (!askSt || S.quiet) return;
          // (dev1356) once it is answered ANY key goes on, as the button does
          // (Phil: "Enter key, space bar, or any keyboard activity"). Not the
          // answer's own letter still held down, nor the volume keys. With the
          // ControlOverlay panel open the panel's keys stay the panel's: there
          // Space and Enter go on, and in its Go view every key but G.
          if (askSt.done) {
            var C = window.salCb, up = !!(C && C.isOpen && C.isOpen());
            if (/^(Audio|Media|Volume|Microphone|Brightness|Launch|Browser|Print)/.test(k)) return;
            if (up && k !== " " && k !== "Enter" && !(C.seeing && C.seeing() && !/^g$/i.test(k))) return;
            if (!e.repeat && performance.now() - askSt.doneAt > 250) askOn();
            return eat();
          }
          var age = performance.now() - askSt.at;
          if ((k === " " || k === "Enter") && (e.repeat || age < ASK_FRESH)) return eat();   // (dev1356) it was meant for the question before
          // (dev1354) a picture or a text page has no ▶: Space goes on, and
          // without an answer it skips the question
          if (vid.still && k === " ") {
            choose(S.hold.p, "skip", { ask: true, right: false, tries: askSt.tries, skipped: true });
            askSt.done = true;
            askOn();
            return eat();
          }
          var al = pzAnsList(S.hold.p.items);
          // (dev1347) H or ? = the hint (H is an answer's letter only when there are eight)
          if ((k === "?" || (/^h$/i.test(k) && al.length < 8)) && S.hold.p.items.some(function (q) { return q.type === "hint"; })) {
            e.preventDefault(); e.stopImmediatePropagation();
            askHint();
            return true;
          }
          var an = /^[a-h]$/i.test(k) ? k.toLowerCase().charCodeAt(0) - 97 : (/^[1-9]$/.test(k) ? +k - 1 : -1);
          if (an < 0 || an >= al.length) return;
          if (!e.repeat && age > 300) askGive(al[an], null);   // (dev1356)
          return eat();
        }
        e.preventDefault(); e.stopImmediatePropagation();
        var P = S.hold.p;
        choose(P, k === " " ? "Space" : k);
        holdEnd(true);
      };
      window.addEventListener("keydown", anyKey, true);
      // (dev1347) helpfloat.js takes H, and the command panel every letter,
      // before this listener has them: both ask the question first (_salPz.askKey)
      S.askKey = anyKey;
      S.askN = function () { return S.hold && S.hold.p.ask && askSt && !askSt.done && !S.quiet ? pzAnsList(S.hold.p.items).length : 0; };
      S.off.push(function () { window.removeEventListener("keydown", anyKey, true); });
    }
    var tick = function () {
      if (ov !== S) return;
      if (!layer.isConnected || !vid.isConnected) { ovClose(); return; }   // the viewer has moved on
      var t = vid.currentTime;
      if (pauses.length) {
        if (S.hold) {
          if (S.hold.p.ask && askSt && askSt.done && askSt.left != null && askTick()) { /* (dev1356) the countdown ran out: it went on */ }
          else if (performance.now() >= S.hold.until) { if (S.hold.p.ask) askOn(); else holdEnd(true); }   // (dev1346) a next question here first
          else {
            if (pzEl && pzHas(S.hold.p)) {
              pzPlace(S.hold.p, "hold");                                // the window changed size
              pzEl.style.opacity = S.quiet ? "0" : "1";
            }
            if (askSt && askL) {                                        // (dev1343) the question follows it
              var ab = host.style.bottom || "0px";
              if (askL.style.bottom !== ab) askL.style.bottom = ab;
              askL.style.display = S.quiet ? "none" : "block";
              if (!S.quiet && askPlace()) askDraw();
            }
          }
        } else {
          var go = !vid.paused && !vid.seeking && !vid.ended && S.lastT != null && t - S.lastT < 1;
          for (var hi = 0; hi < pauses.length; hi++) {
            var P = pauses[hi];
            if (P.chained) continue;   // (dev1346) comes up after the question before it, not by itself
            if (P.ask && S.noAsk) continue;   // (dev1357) No more quizzes
            if (!P.armed) { if (Math.abs(t - P.t0) > 0.3) P.armed = true; continue; }
            // (dev1316) only when it comes from BEFORE the moment: started right
            // at it (G, then Space), the video plays on.
            // (dev1324) That was "the frame before was over 0.02 s earlier",
            // but frames come every 0.017 s, so a wait almost never held (Phil:
            // "video is not pausing"). Now: it crosses the moment, and it was
            // not started within 0.05 s of it.
            if (go && S.lastT < P.t0 && t >= P.t0 && !(S.playAt != null && Math.abs(S.playAt - P.t0) < 0.05)) { holdStart(P); break; }
          }
        }
        S.lastT = t;
      }
      // (dev1316) from-to TextArrows: up while the video is inside their
      // seconds, playing or not; a Pause that holds comes first
      // (dev1354) on a still they wait for its questions, which come up at once
      if (shows.length && !S.hold && !(vid.still && pauses.length && !vid.paused && t < 0.02)) {
        var act = shows.filter(function (q) { return t >= q.t0 && t < q.t1; });
        var aid = act.map(function (q) { return q.id; }).join(",");
        if (aid) {
          pzMake();
          if (aid !== pzShowing) { pzShowing = aid; pzKey = ""; }
          var its = [], ams = null;
          act.forEach(function (q) { its = its.concat(q.items); if (q.msg) ams = q.msg; });   // (dev1318) the last message wins
          pzPlace({ items: its, msg: ams, t1: 1 }, "s" + aid);
          pzEl.style.opacity = S.quiet ? "0" : "1";
        } else if (pzShowing) {
          pzShowing = "";
          if (pzEl) pzEl.style.opacity = "0";
        }
      }
      syncCells(S, t, !vid.paused);
      S.raf = requestAnimationFrame(tick);
    };
    tick();
    return true;
  };
  // (dev1310) For the command builder. The line it is working on (salOvMount
  // was given row.pv = that line) follows its numbers at once, with the same
  // picture: o = { x, y (null = in its cell), scale, alpha, fade }. false = not that
  // way, mount it again (no such line up, in / out of a cell, a YouTube size).
  window._salOvTweak = function (o) {
    var S = ov;
    if (!S || S.pvI < 0 || !o) return false;
    var x = S.list[S.pvI], key = x.x != null ? "@" + S.pvI : x.cell, el = S.cells[key];
    var sc = o.scale > 0 ? o.scale : 1, al = o.alpha > 0 ? Math.min(100, o.alpha) : 0;
    // (dev1322) o.to = how it ends ({ x, y, scale, alpha }) or null: it stays
    var to = o.to && o.x != null ? o.to : null;
    if (!el || (o.x != null) !== (x.x != null) || !!to !== !!x.to) return false;
    var big = to ? Math.max(sc, to.scale) : sc;
    if (big !== ovBig(x) && el.querySelector("iframe")) return false;
    if (o.x != null) { x.x = o.x; x.y = o.y; ovAt(el, x.x, x.y); }
    var fd = (o.fade != null && isFinite(o.fade) && o.fade >= 0) ? o.fade : OV_FADE;   // (dev1311)
    x.scale = sc; x.alpha = al; x.fade = fd; x.to = to;
    el._salTf = "?";   // (dev1322) the next frame puts its transform right
    (S.events[key] || []).forEach(function (ev) {
      if (ev.li !== S.pvI) return;
      ev.scale = big; ev.alpha = al; ev.fade = fd; ev.mv = ovMv(x, to, sc);
      if (S.shown[key] !== ev) return;
      el.style.opacity = al > 0 ? String(1 - al / 100) : "";
      var n = el.querySelector(".sal-ovtxt") || el.querySelector("img,video");   // (dev1329) a text box too
      if (n && typeof n._salFit === "function") n._salFit();
    });
    return true;
  };
  // (dev1322) For the command builder's drag frame: the box on the picture of
  // the line it is working on → { el (its box), node (the picture in it),
  // shown (up now) }, or null. src = that line as written: after a write the
  // row itself is up (no row.pv), so the line is found by its words, or else
  // by its row and times.
  window._salOvPv = function (src, uid, ts) {
    var S = ov;
    if (!S) return null;
    var i = S.pvI, j;
    if (i < 0 && src) for (j = S.list.length - 1; j >= 0; j--) if (S.list[j].src === src) { i = j; break; }
    if (i < 0 && uid && ts) {
      for (j = S.list.length - 1; j >= 0; j--) {
        var y = S.list[j];
        // (dev1350) by the clock, not by how the times are written: f321-602 or 10.7-20.1
        if (String(y.uid) === String(uid) && (y.fromEnd != null ? ts === "end"
          : (ts !== "end" && Math.abs(y.t0 - ovSecs(ts[0])) < 0.06 && Math.abs(y.t1 - ovSecs(ts[1])) < 0.06))) { i = j; break; }
      }
    }
    if (i < 0) return null;
    var x = S.list[i], el = S.cells[x.x != null ? "@" + i : x.cell];
    if (!el) return null;
    var ev = S.shown[x.x != null ? "@" + i : x.cell];
    return { el: el, node: el.querySelector("img,video,iframe,.ss-note"), shown: !!(ev && ev.uid && ev.li === i) };
  };

  // gridShow hook: a C config whose 1a holds a show row opens the show, once
  // per activation (see _gridApplyConfigToRows).
  window._salShowGridHook = function () {
    var cfg = window._salShowPending;
    if (!cfg || _gridSource !== "C") return;
    window._salShowPending = null;
    var uid = _gridParseCellVal(cfg["1a"]).uid;
    if (isShowRow(rowByUid(uid))) window.salShowOpen(uid);
  };

  // (dev1207) In the Xe editor, pointing at a UID inside a ( command ) shows a
  // small picture of that row beside the pointer; moving off it or typing closes it.
  function thumbHide() {
    var p = document.getElementById("salShowThumb");
    if (!p) return;
    Array.prototype.slice.call(p.querySelectorAll("video")).forEach(function (v) {
      try { v.pause(); v.removeAttribute("src"); v.load(); } catch (_) {}
    });
    p.remove();
  }
  function thumbShow(row, x, y) {
    var link = String(row.link || "");
    var p = document.createElement("div");
    p.id = "salShowThumb";
    p.style.cssText = "position:fixed;z-index:2147483600;width:320px;background:#111;color:#ddd;"
      + "border:1px solid #6af;border-radius:6px;box-shadow:0 6px 24px rgba(0,0,0,0.6);"
      + "font:12px Arial,sans-serif;overflow:hidden;";
    var box = document.createElement("div");
    box.style.cssText = "position:relative;width:100%;aspect-ratio:16/9;background:#000;";
    var fit = "position:absolute;inset:0;width:100%;height:100%;object-fit:contain;";
    var node = null, id = ytId(link);
    if (/\.(mp4|m4v|mov|webm|ogv)([?#]|$)/i.test(link)) {
      node = document.createElement("video");
      node.src = link; node.muted = true; node.loop = true; node.autoplay = true; node.playsInline = true;
    } else if (/\.(jpe?g|png|gif|webp|avif|bmp)([?#]|$)/i.test(link)) {
      node = document.createElement("img"); node.src = link;
    } else if (id) {
      node = document.createElement("img"); node.src = "https://img.youtube.com/vi/" + id + "/hqdefault.jpg";
    }
    if (node) { node.style.cssText = fit; box.appendChild(node); p.appendChild(box); }
    var cap = document.createElement("div");
    cap.style.cssText = "padding:5px 8px;line-height:1.35;word-break:break-word;";
    var name = row.n1 || row.VidTitle || row.t1 || link.split("/").pop().split("?")[0] || "";
    cap.textContent = "UID " + row.UID + (row.vidLength ? " · " + row.vidLength : "") + (name ? " · " + name : "")
      + (node ? "" : " · no picture for this kind of row");
    p.appendChild(cap);
    document.body.appendChild(p);
    var w = 320, h = p.offsetHeight || 220;
    p.style.left = Math.max(6, Math.min(x + 12, window.innerWidth - w - 6)) + "px";
    p.style.top = Math.max(6, (y + 18 + h > window.innerHeight) ? y - h - 12 : y + 18) + "px";
  }
  // (dev1208) No click needed: resting the pointer on the UID is enough.
  var thumbKey = "";
  function thumbProbe(e) {
    var ed = (e.target && e.target.closest) ? e.target.closest("#xe2Overlay .ProseMirror") : null;
    if (!ed) return null;
    var node = null, off = 0;
    if (document.caretRangeFromPoint) {
      var r = document.caretRangeFromPoint(e.clientX, e.clientY);
      if (r) { node = r.startContainer; off = r.startOffset; }
    } else if (document.caretPositionFromPoint) {
      var cp = document.caretPositionFromPoint(e.clientX, e.clientY);
      if (cp) { node = cp.offsetNode; off = cp.offset; }
    }
    if (!node || node.nodeType !== 3) return null;
    var s = node.nodeValue || "";
    var a = s.lastIndexOf("(", Math.max(0, off - 1)), z = s.indexOf(")", off);
    if (nlSplit(s)) { a = -1; z = s.length; }   // (dev1350) a command on a line of its own has no brackets
    else {
      if (a < 0 || z < 0 || s.slice(a, off).indexOf(")") >= 0) return null;
      if (!parseCmds(s.slice(a + 1, z)).length) return null;
    }
    var ws = off, we = off;
    while (ws > a + 1 && /[\w-]/.test(s.charAt(ws - 1))) ws--;
    while (we < z && /[\w-]/.test(s.charAt(we))) we++;
    var word = s.slice(ws, we);
    if (!/^\d[\w-]*$/.test(word) || CELL_RE.test(word) || (ws > 0 && /[.,]/.test(s.charAt(ws - 1)))) return null;   // (dev1350) not the .4 of 3303.4
    // The pointer must really be over the word, not just nearest to it.
    try {
      var rg = document.createRange();
      rg.setStart(node, ws); rg.setEnd(node, we);
      var bx = rg.getBoundingClientRect();
      if (e.clientX < bx.left - 3 || e.clientX > bx.right + 3 || e.clientY < bx.top - 3 || e.clientY > bx.bottom + 3) return null;
    } catch (_) {}
    return rowByUid(word);
  }
  var thumbBusy = false;
  document.addEventListener("mousemove", function (e) {
    if (thumbBusy) return;
    if (!document.getElementById("xe2Overlay")) { if (thumbKey) { thumbKey = ""; thumbHide(); } return; }
    thumbBusy = true;
    requestAnimationFrame(function () {
      thumbBusy = false;
      var row = thumbProbe(e);
      var key = row ? String(row.UID) : "";
      if (key === thumbKey) return;
      thumbKey = key;
      thumbHide();
      if (row) thumbShow(row, e.clientX, e.clientY);
    });
  }, true);
  document.addEventListener("keydown", function () { thumbKey = ""; thumbHide(); }, true);

  // ?show=UID opens it once the rows are in.
  try {
    var want = new URLSearchParams(window.location.search).get("show");
    if (want && /^[\w-]+$/.test(want)) {
      var tries = 0;
      var iv = setInterval(function () {
        if (rowByUid(want)) { clearInterval(iv); window.salShowOpen(want); }
        else if (++tries > 120) clearInterval(iv);
      }, 250);
    }
  } catch (_) {}
})();

// ── (dev1277) CREDIT LINES ──────────────────────────────────────────────────
// A video FILE row can carry credit lines in its ftext, each its own line or
// paragraph. The viewer (V, here and on slam.com) shows them over the video:
//
//   credit: Polka "Jigsaw" | nickpanek | Pixabay        FIRST line of the ftext:
//        shown for 1.5 s before the video starts, and again when it ends.
//   credit 3: …        the same, held 3 s at the start.
//   credit 203-: …     shown from 203 s of the video to its end (and after);
//   credit 10-14: …    shown 10-14 s. Timed lines can go anywhere in the ftext
//                      and stack, one under the other.
// When the video ends, every credit line of the row shows until it plays again.
// Phil, 2026-12-01: "credit: description | author | site", one line if possible.
// A plain "credit:" counts ONLY as the first line, so a harvested description
// that says "Credit: …" further down stays words.
(function () {
  var PLAIN_RE = /^credits?\s*(\d+(?:\.\d+)?)?\s*:\s*(\S.*)$/i;
  var TIMED_RE = /^credits?\s+(\d+(?::\d+)?(?:\.\d+)?)\s*-\s*(\d+(?::\d+)?(?:\.\d+)?)?\s*:\s*(\S.*)$/i;
  var DEFAULT_HOLD = 1.5;
  var cache = new Map();
  function secs(s) {
    var p = String(s).split(':');
    return p.length > 1 ? parseInt(p[0], 10) * 60 + parseFloat(p[1]) : parseFloat(p[0]);
  }
  function lines(html) {
    var ta = document.createElement('textarea');
    ta.innerHTML = String(html)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|h[1-6]|li|blockquote|pre)>/gi, '\n')
      .replace(/<[^>]+>/g, '');
    return ta.value.split('\n').map(function (l) { return l.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
  }
  // ftext → { start: {text, hold} | null, timed: [{text, t0, t1}], all: [text…] } or null
  function parse(ftext) {
    var src = typeof ftext === 'string' ? ftext : '';
    if (!/credit/i.test(src)) return null;
    if (cache.has(src)) return cache.get(src);
    // (dev1309) credit lines under a cut line of the editor are switched off
    var vis = typeof _salApplyCutBelow === 'function' ? _salApplyCutBelow(src) : src;
    var L = lines(window._salFtextLead ? window._salFtextLead(vis).html : vis);
    var out = { start: null, timed: [], all: [] };
    L.forEach(function (l, i) {
      var m = TIMED_RE.exec(l);
      if (m) {
        var t0 = secs(m[1]), t1 = m[2] ? secs(m[2]) : Infinity;
        if (t1 > t0) { out.timed.push({ text: m[3], t0: t0, t1: t1 }); out.all.push(m[3]); }
        return;
      }
      if (i === 0 && (m = PLAIN_RE.exec(l))) {
        out.start = { text: m[2], hold: m[1] ? Math.min(30, parseFloat(m[1])) : DEFAULT_HOLD };
        out.all.push(m[2]);
      }
    });
    if (!out.all.length) out = null;
    if (cache.size > 500) cache.clear();
    cache.set(src, out);
    return out;
  }
  function isCreditText(t, first) {
    return TIMED_RE.test(t) || (first && PLAIN_RE.test(t));
  }
  // For core.js _mlPublicRows: the credit lines as written, one <p> each.
  window._salCreditLines = function (ftext) {
    var c = parse(ftext);
    if (!c) return [];
    var out = [];
    if (c.start) out.push('credit' + (c.start.hold !== DEFAULT_HOLD ? ' ' + c.start.hold : '') + ': ' + c.start.text);
    c.timed.forEach(function (x) {
      out.push('credit ' + x.t0 + '-' + (x.t1 === Infinity ? '' : x.t1) + ': ' + x.text);
    });
    return out;
  };
  // For a caption made of the same ftext (_salAnnotParts): the HTML without them.
  window._salCreditStrip = function (html) {
    var src = String(html == null ? '' : html);
    if (!/credit/i.test(src)) return src;
    var tpl = document.createElement('template');
    tpl.innerHTML = src;
    var kids = Array.prototype.slice.call(tpl.content.childNodes);
    var first = true;
    kids.forEach(function (n) {
      var t = (n.textContent || '').replace(/\s+/g, ' ').trim();
      if (!t) return;
      if (isCreditText(t, first)) n.parentNode.removeChild(n);
      first = false;
    });
    return tpl.innerHTML;
  };

  function css() {
    if (document.getElementById('salCreditCss')) return;
    var s = document.createElement('style');
    s.id = 'salCreditCss';
    s.textContent =
      '.sal-credit{position:absolute;left:50%;bottom:7%;transform:translateX(-50%);z-index:30;' +
      'max-width:92%;pointer-events:none;display:none;text-align:center;' +
      'background:rgba(0,0,0,.62);color:#fff;border-radius:6px;padding:6px 14px;' +
      'font:600 clamp(12px,2.1vw,22px)/1.35 system-ui,Segoe UI,Arial,sans-serif;text-shadow:0 1px 2px #000}' +
      '.sal-credit div{overflow-wrap:anywhere}' +
      '.sal-credit.sal-credit-many{font-size:clamp(11px,1.6vw,18px)}';
    document.head.appendChild(s);
  }
  var cur = null;
  function close() {
    var S = cur;
    if (!S) return;
    cur = null;
    clearTimeout(S.timer);
    cancelAnimationFrame(S.raf);
    S.off.forEach(function (f) { try { f(); } catch (_) {} });
    S.band.remove();
  }
  window.salCreditClose = close;
  // host = the viewer's video box (vp.js vpMountDirectVideo), vid = its <video>.
  // seeked = true when the viewer opens part-way (a segment): no start hold then.
  window.salCreditMount = function (host, vid, row, seeked) {
    close();
    var c = (host && vid && row) ? parse(row.ftext) : null;
    if (!c) return false;
    css();
    var band = document.createElement('div');
    band.className = 'sal-credit';
    host.appendChild(band);
    var S = { band: band, off: [], timer: 0, raf: 0, holding: false, ended: false, key: '' };
    var show = function (texts) {
      var k = texts.join('\n');
      if (k === S.key) return;
      S.key = k;
      band.innerHTML = '';
      texts.forEach(function (t) { var d = document.createElement('div'); d.textContent = t; band.appendChild(d); });
      band.classList.toggle('sal-credit-many', texts.length > 3);
      band.style.display = texts.length ? 'block' : 'none';
    };
    var on = function (type, fn) {
      vid.addEventListener(type, fn);
      S.off.push(function () { vid.removeEventListener(type, fn); });
    };
    on('ended', function () { S.ended = true; show(c.all); });
    on('play', function () { if (!S.holding) S.ended = false; });
    on('seeking', function () { S.ended = false; });
    cur = S;
    // Start hold: the credit first, then the video. Only when the viewer was
    // going to start it on its own; a ?t= link that waits for Space keeps
    // waiting, with the credit up until it plays.
    if (c.start && !seeked) {
      S.holding = true;
      show([c.start.text]);
      if (vid.autoplay) {
        vid.autoplay = false;
        try { vid.pause(); } catch (_) {}
        S.timer = setTimeout(function () {
          S.holding = false;
          if (cur !== S || !vid.isConnected) return;
          var p = vid.play(); if (p && p.catch) p.catch(function () {});
        }, c.start.hold * 1000);
      } else {
        on('play', function () { S.holding = false; });
      }
    }
    var tick = function () {
      if (cur !== S) return;
      if (!band.isConnected || !vid.isConnected) { close(); return; }
      if (S.ended) show(c.all);
      else if (S.holding) show([c.start.text]);
      else {
        var t = vid.currentTime;
        show(c.timed.filter(function (x) { return t >= x.t0 && t < x.t1; }).map(function (x) { return x.text; }));
      }
      S.raf = requestAnimationFrame(tick);
    };
    tick();
    return true;
  };
})();

// ── (dev1307) VIDEO COMMANDS: opening popup, choices at the end ─────────────
// More lines a video FILE row's ftext can carry for the viewer (V, here and on
// slam.com). Row 3308 is the worked example.
//
// (dev1350) THE ONE-LINE LAYOUT (its reader is in the SHOW section, "THE
// ONE-LINE LAYOUT"): when, type, referent, each command a line of its own:
//   start popup %a%                   the opening popup shows the named text a;
//                                     "top" / "bottom" move it, transparency30
//                                     = its box 30 % see-through
//   end-99 overlay %x% transparency80    the named text x comes up 99 frames
//                                     before the end of the video and stays
//   end choices Repeat, End, Explain 3266    the buttons at the end
//   start popup center (              a popup with its lines written out, up to
//   … its lines …                     a line that is just ")"
//   )
// The older forms, below, are still read and do the same.
//
//   [popup center (
//   Click here if you know about hermit crabs, video will start
//   Click here to learn useful facts before the video [3258]
//
//   During video:
//   Spacebar or click or tap pauses )]
//
//     The OPENING POPUP. Everything between "[popup center (" and ")]", one
//     line each, shows in a box over the picture before the video starts, and
//     the video waits. "top" / "bottom" in place of "center" move the box.
//       - a line with a row number in [ ] (or UIDnnnn) is a button that opens
//         that row; closing that row comes back to this popup;
//       - any other line that starts with Click or Tap is a button that
//         starts the video;
//       - the rest are plain words; an empty line is a gap.
//     Space, or a click / tap on the picture, starts the video too. The popup
//     takes the place of the three-line hint a ?t= link used to put at the top
//     of the screen (boot.js _openItemByUid).
//
//   (OptionsAtEnd: Repeat, End, Explain 3183)
//     Buttons shown when the video has played to its end; it stops there
//     instead of going round again. Repeat = from the start. End = leave the
//     viewer. Any other words followed by a row number = a button with those
//     words that opens that row; closing it comes back to these buttons.
//     "(AtEnd: …)" is read the same way.
//
//   (OverlayAtEnd: 2873, 5) is read with the overlay lines (the SHOW section).
//
// Words in { } inside a command are notes to yourself. ";" in front of a
// command switches it off. vp.js vpMountDirectVideo mounts this and hands in
// the things only the viewer can do (api: play, replay, end, openRow, once,
// onceAt, setOnceAt, resumeEnd).
(function () {
  // (dev1350) a quick look before anything is read: the second half is loose on
  // purpose (the text is HTML here), a needless look costs one kept reading
  var HAS_RE = /\[\s*pop|at\s*en[dg]\s*:|\b(?:popup|choices|overlay)\b/i;
  var OPEN_RE = /^(?:\[\s*pop[a-z]*|start\s+popup)\b([^("“”\]]*)\((.*)$/i;
  var CLOSE_RE = /\)\s*\]\s*$/, CLOSE_NEW = /^\)\s*\]?$/;   // "[popup center (" … ")]"; "start popup (" … ")" alone on a line
  function closeRe(open) { return /^;?\s*start\b/i.test(open) ? CLOSE_NEW : CLOSE_RE; }
  // (dev1350) one line of the one-line layout, or null (an older line, or switched off)
  function nlOf(l) { var N = window._salNl ? window._salNl.split(l) : null; return N && N.fits && !N.off ? N : null; }
  var ENDOPT_RE = /^\(\s*(?:options?\s*)?at\s*en[dg]\s*:\s*([^()]*)\)$/i;
  var OVEND_RE = /^\(\s*overlay\s*at\s*end\s*:[^()]*\)$/i;   // read by the SHOW section; here so a caption drops it
  var BTN_RE = /^(click|tap)\b/i;
  var UID_RE = /\[\s*(?:UID\s*)?(\d[\w-]*)\s*\]|\bUID\s*(\d[\w-]*)/i;
  var MAX_BLOCK = 40;   // lines an opening popup may run before its ")]"
  var cache = new Map();
  // (dev1309) NAMED TEXTS and CHOICES (row 3264 is the worked example).
  //
  //   [a                      a text named "a": the lines between a line that
  //   c Click here, start     is just "[a" and a line that is just "]".
  //   c Learn first, [3259]   A line that starts with an UNDERLINED c (or the
  //   Spacebar pauses         typed letters _c_) is a CHOICE, a button; what it
  //   ]                       does comes after its last comma: start (play the
  //                           video), a row number (open that row), repeat, end.
  //                           The other lines are plain words; an empty line is a gap.
  //
  //   [popup, center, %a%]    the opening popup shows the text named a. "top" /
  //                           "bottom" move it; a number = how see-through its
  //                           box is (0 solid … 100 clear).
  //   (OverlayAtEnd: %x%, 3.3, 80, centered)
  //                           the text named x comes up 3.3 s before the end of
  //                           the video and stays; 80 = see-through as above.
  //
  // (dev1311) A ROW READ INTO A NAMED TEXT (row 3265 is the worked example).
  //   [3267]                  a line of a named text that is just a row number
  //                           in [ ] is replaced by that row's own text, line
  //                           for line (its choices work too). A picture or
  //                           clip row gives its picture.
  //   [3267|3268cell]         row 3267 on a desktop, row 3268cell on a phone
  //                           (3267 there too while there is no such row).
  // Both rows are named as targets, so their text is published with the video's.
  var INC_RE = /^\[\s*(?:UID\s*)?(\d[\w-]*)\s*(?:\|\s*(?:UID\s*)?(\d[\w-]*)\s*)?\]$/i;
  var INC_DEEP = 3;     // a row read in may read in another, this many deep
  var POPVAR_RE = /^\[\s*pop[a-z]*\b([^(\]%]*)%\s*([a-z]\w*)\s*%([^(\]%]*)\]$/i;
  var OVTXT_RE = /^\(\s*overlay\s*at\s*end\s*:\s*%\s*([a-z]\w*)\s*%([^()]*)\)$/i;
  var VAR_RE = /^\[\s*([a-z]\w*)$/i;
  var CH_RE = /^_c_\s*/i;
  var MAX_VAR = 60;     // lines a named text may run before its "]"
  function isVarOpen(l) { var m = VAR_RE.exec(l); return (m && !/^pop/i.test(m[1])) ? m[1].toLowerCase() : ''; }
  function varClose(L, i) {
    for (var j = i + 1; j < L.length && j <= i + MAX_VAR; j++) {
      if (L[j] === ']') return j;
      if (isVarOpen(L[j])) return -1;
    }
    return -1;
  }
  function placeOf(s) { var m = /\b(top|bottom)\b/i.exec(s); return m ? m[1].toLowerCase() : 'center'; }
  function numsOf(s) {
    return String(s).split(/[\s,]+/).filter(function (w) { return /^\d+(\.\d+)?[s%]?$/i.test(w); }).map(parseFloat);
  }
  function clearOf(n) { return n == null || !isFinite(n) ? 0 : Math.max(0, Math.min(100, n)); }
  // "%a% top transparency30" of a line of the one-line layout → { vname, pos, alpha }
  function readNamed(body) {
    var m = /^%\s*([a-z]\w*)\s*%(.*)$/i.exec(note(body)), a;
    if (!m) return null;
    a = /(?:transparen\w*?|clear|see-?through)\s*[=:]?\s*(\d+(?:\.\d+)?)/i.exec(m[2]);
    return { vname: m[1].toLowerCase(), pos: placeOf(m[2]), alpha: clearOf(a ? +a[1] : numsOf(m[2])[0]) };
  }
  function readPopv(l) {
    var N = nlOf(l);
    if (N) return N.type === 'popup' ? readNamed(N.body) : null;   // (dev1350)
    var m = POPVAR_RE.exec(note(l));
    if (!m) return null;
    var o = m[1] + ' ' + m[3];
    return { vname: m[2].toLowerCase(), pos: placeOf(o), alpha: clearOf(numsOf(o)[0]) };
  }
  function readOvtxt(l) {
    var N = nlOf(l);
    if (N) {                                                       // (dev1350) fe = frames before the end
      var o = N.type === 'overlay' && N.when === 'end' ? readNamed(N.body) : null;
      if (o) { o.fe = N.fe != null ? N.fe : Math.round(5 * N.fps); o.fps = N.fps; o.when = N.said; o.fromEnd = o.fe / N.fps; }
      return o;
    }
    var m = OVTXT_RE.exec(note(l));
    if (!m) return null;
    var n = numsOf(m[2]);
    return { vname: m[1].toLowerCase(), pos: placeOf(m[2]), fromEnd: n.length ? n[0] : 5, alpha: clearOf(n[1]) };
  }
  // the buttons of an end-choices line, as written ("Repeat, End, Explain 3266"), or null
  function readEnd(l) {
    var N = nlOf(l), m;
    if (N) return N.type === 'choices' && N.body && !/[()]/.test(N.body) ? N.body : null;   // (dev1350)
    m = ENDOPT_RE.exec(l);
    return m ? m[1] : null;
  }
  // one line of a named text → an item of a box
  function varItem(raw) {
    var t = note(raw);
    if (!t) return { kind: 'gap' };
    if (!CH_RE.test(t)) return { kind: 'text', text: t };
    var body = t.replace(CH_RE, ''), k = body.lastIndexOf(',');
    var label = k >= 0 ? body.slice(0, k).trim() : body, act = k >= 0 ? body.slice(k + 1).trim() : '';
    var u = /^\[?\s*(?:UID\s*)?(\d[\w-]*)\s*\]?$/i.exec(act);
    if (u) return { kind: 'uid', uid: u[1], text: label || ('UID ' + u[1]) };
    if (/^(start|play|go|continue)$/i.test(act)) return { kind: 'start', text: label || act };
    if (/^(repeat|replay|again|play again)$/i.test(act)) return { kind: 'repeat', text: label || act };
    if (/^(end|close|exit|done|quit|leave)$/i.test(act)) return { kind: 'end', text: label || act };
    return { kind: 'start', text: body };   // no action named: it starts the video
  }

  // (dev1310) PICTURES IN A NAMED BLOCK (row 3265 is the worked example).
  //
  //   [p                      a block that holds a pasted picture is a picture
  //   (a pasted picture)      named p. The address of a picture or clip, alone
  //   ]                       on its line, counts the same (the public file
  //                           carries a pasted picture that way).
  //
  //   (%p% 1a- 53.9-60.4)     an overlay line shows it, in place of a row number
  //                           (the SHOW section asks _salVcPics for it);
  //   [popup, center, %p%]    in a popup or in the text shown at the end it
  //                           shows in the box, with whatever words the block has.
  var PIC_DATA_RE = /data:image\/[a-z0-9.+-]+;base64,[a-z0-9+\/=]+/i;
  var PIC_LINE_RE = /^https?:\/\/\S+\.(?:jpe?g|png|gif|webp|avif|bmp|mp4|m4v|mov|webm|ogv)(?:[?#]\S*)?$/i;
  // one line → { text: its words, pics: [the addresses of its pictures] }
  function picSplit(t) {
    var o = { text: String(t), pics: [] }, m;
    if (PIC_LINE_RE.test(o.text)) return { text: '', pics: [o.text] };
    if (o.text.indexOf('data:image/') < 0) return o;
    while ((m = PIC_DATA_RE.exec(o.text)) && o.pics.length < 20) {
      o.pics.push(m[0]);
      o.text = (o.text.slice(0, m.index) + ' ' + o.text.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
    }
    return o;
  }
  // The items of one line: its words as `one` reads them, then its pictures.
  function withPics(raw, one) {
    var p = picSplit(note(raw));
    if (!p.pics.length) return [one(raw)];
    var out = p.text ? [one(p.text)] : [];
    p.pics.forEach(function (s) { out.push({ kind: 'img', src: s }); });
    return out;
  }
  // lines → { name: address } for every named block that holds a picture
  // (the first block of a name is the one that counts, as for a named text).
  function picVars(L) {
    var out = {}, seen = {};
    for (var i = 0; i < L.length; i++) {
      var n = isVarOpen(L[i]);
      if (!n) continue;
      var j = varClose(L, i);
      if (j < 0) continue;
      if (!seen[n]) {
        seen[n] = 1;
        for (var k = i + 1; k < j; k++) {
          var p = picSplit(note(L[k]));
          if (p.pics.length) { out[n] = p.pics[0]; break; }
        }
      }
      i = j;
    }
    return out;
  }
  // For the overlay lines (SHOW section, ovParse) and the command builder.
  window._salVcPics = function (html) {
    var s = String(html == null ? '' : html);
    return s.indexOf('[') < 0 ? {} : picVars(lines(s, true));
  };

  // ftext → its lines as plain words, empty lines kept (they are gaps in the popup)
  // (dev1310) pics = a picture reads as its address, on the line it is in
  function lines(html, pics) {
    var ta = document.createElement('textarea'), h = String(html);
    if (pics) {
      h = h.replace(/<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi,
        function (m0, a, b) { return ' ' + (a || b || '') + ' '; });
    }
    ta.innerHTML = h
      .replace(/<u\b[^>]*>(?:\s|<[^>]+>)*c(?:\s|<[^>]+>)*<\/u>/gi, ' _c_ ')   // (dev1309) the underlined c of a choice
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|h[1-6]|li|blockquote|pre)>/gi, '\n')
      .replace(/<[^>]+>/g, '');
    return ta.value.split('\n').map(function (l) { return l.replace(/\s+/g, ' ').trim(); });
  }
  function note(t) { return String(t).replace(/\{[^{}]*\}/g, ' ').replace(/\s+/g, ' ').trim(); }
  // Where the popup that opens on line i closes, or -1 (never closed, or
  // another one opens first: then it is left alone as ordinary words).
  function closeAt(L, i) {
    var CL = closeRe(L[i]);
    for (var j = i; j < L.length && j < i + MAX_BLOCK; j++) {
      if (j > i && OPEN_RE.test(L[j].replace(/^;\s*/, ''))) return -1;
      if (CL.test(L[j])) return j;
    }
    return -1;
  }
  function item(raw) {
    var t = note(raw);
    if (!t) return { kind: 'gap' };
    var u = UID_RE.exec(t);
    if (u) {
      var uid = u[1] || u[2];
      return { kind: 'uid', uid: uid, text: t.replace(u[0], ' ').replace(/\s+/g, ' ').trim() || ('UID ' + uid) };
    }
    if (BTN_RE.test(t)) return { kind: 'start', text: t };
    return { kind: 'text', text: t };
  }
  // ftext → { open: { pos, items:[{kind:'text'|'gap'|'start'|'uid', text, uid}] } | null,
  //           end: [{ kind:'repeat'|'end'|'uid', label, uid }], src: [line…], targets: [uid…] } or null
  // (dev1308) The reading works on a list of lines (scan), so the command
  // builder below can read the lines of an editor the same way. found = every
  // popup and end-choices line it met, with its line numbers: off = switched
  // off with ";", used = the one the viewer acts on (only the first of each).
  function isPhone() {
    try { return typeof _isMobileDevice === 'function' && !!_isMobileDevice(); } catch (_) { return false; }
  }
  // The row a [3267] names. A row number may end in letters (Phil's phone
  // rows: 3268cell); however its capitals are typed, it is found.
  function rowInc(uid) {
    var r = rowOf(uid), rows = null, lc = String(uid).toLowerCase();
    if (r) return r;
    try { rows = typeof window.teMlRows === 'function' ? window.teMlRows() : (typeof data !== 'undefined' ? data : null); } catch (_) {}
    if (!Array.isArray(rows)) return null;
    for (var i = 0; i < rows.length; i++) if (rows[i] && rows[i].UID != null && String(rows[i].UID).toLowerCase() === lc) return rows[i];
    return null;
  }
  function ftextOf(uid) { var r = rowInc(uid); return (r && typeof r.ftext === 'string') ? r.ftext : null; }
  // (dev1311) raw = one line of a named text. If it is just [3267] or
  // [3267|3268], the items of that row; else null. out.inc notes what was
  // read (parse checks it before trusting what it kept), out.targets the rows
  // that have to be published.
  function incItems(raw, out, deep) {
    var m = INC_RE.exec(note(raw));
    if (!m) return null;
    [m[1], m[2]].forEach(function (u) {
      if (!u) return;
      var tr = rowInc(u), id = tr ? String(tr.UID) : u;   // as the row itself spells it
      if (out.targets.indexOf(id) < 0) out.targets.push(id);
    });
    var uid = m[1];
    if (m[2] && isPhone()) {
      out.inc.push([m[2], ftextOf(m[2])]);
      if (rowInc(m[2])) uid = m[2];
    }
    var r = rowInc(uid), ft = ftextOf(uid);
    out.inc.push([uid, ft]);
    if (!r) {
      var user = false;
      try { user = typeof _isUserMode === 'function' && !!_isUserMode(); } catch (_) {}
      return user ? [] : [{ kind: 'text', text: 'There is no row ' + uid }];
    }
    var link = String(r.link || '').trim();
    if (PIC_LINE_RE.test(link)) return [{ kind: 'img', src: link }];
    if (!ft || deep >= INC_DEEP) return [];
    var it = [];
    // (dev1315) the row's lines keep the row's own alignment: left, as in the
    // editor, unless the row centres (or right-aligns) a line itself.
    var h = (typeof _salApplyCutBelow === 'function' ? _salApplyCutBelow(ft) : ft);
    h = String(h).replace(/<(p|div|h[1-6]|li|blockquote|pre)\b([^>]*)>/gi, function (m0, tg, at) {
      var a = /text-align\s*:\s*(center|right)|\balign\s*=\s*["']?(center|right)/i.exec(at || '');
      return a ? m0 + '\u0002' + (a[1] || a[2]).toLowerCase().charAt(0) : m0;
    });
    lines(h, true).forEach(function (l2) {
      var al = 'left', mk = /^\u0002([cr])\s*/.exec(l2);
      if (mk) { al = mk[1] === 'c' ? 'center' : 'right'; l2 = l2.slice(mk[0].length); }
      l2 = l2.replace(/\u0002[cr]/g, '');
      var got = incItems(l2, out, deep + 1);
      if (got) { it = it.concat(got); return; }
      withPics(l2, varItem).forEach(function (x) {
        if (x.kind === 'text' && !x.align) x.align = al;
        it.push(x);
      });
    });
    while (it.length && it[0].kind === 'gap') it.shift();
    while (it.length && it[it.length - 1].kind === 'gap') it.pop();
    return it;
  }
  function scan(L) {
    var out = { open: null, end: [], endText: null, src: [], targets: [], found: [], inc: [] };
    // (dev1309) the named texts first: their lines are not commands themselves
    var vars = {}, skip = {}, vi, vj, vn;
    for (vi = 0; vi < L.length; vi++) {
      vn = isVarOpen(L[vi]);
      if (!vn) continue;
      vj = varClose(L, vi);
      if (vj < 0) continue;
      var vf = { kind: 'var', name: vn, i0: vi, i1: vj, off: false, used: false, dupName: !!vars[vn] };
      out.found.push(vf);
      if (!vars[vn]) vars[vn] = { f: vf, src: L.slice(vi, vj + 1), items: null, sent: false };
      for (var vk = vi; vk <= vj; vk++) skip[vk] = 1;
      vi = vj;
    }
    // the items of a named text, or null (no such text, or nothing in it)
    var useVar = function (name) {
      var V = vars[name];
      if (!V) return null;
      if (!V.items) {
        var it = [];
        // (dev1310) pictures too; (dev1311) [3267] = that row's text, read in here
        V.src.slice(1, -1).forEach(function (l0) { it = it.concat(incItems(l0, out, 0) || withPics(l0, varItem)); });
        while (it.length && it[0].kind === 'gap') it.shift();
        while (it.length && it[it.length - 1].kind === 'gap') it.pop();
        V.items = it;
      }
      if (!V.items.length) return null;
      V.f.used = true;
      if (!V.sent) {
        V.sent = true;
        out.src = out.src.concat(V.src);
        V.items.forEach(function (x) { if (x.kind === 'uid') out.targets.push(x.uid); });
      }
      return V.items;
    };
    for (var i = 0; i < L.length; i++) {
      var l = L[i];
      if (!l || skip[i]) continue;
      if (l.charAt(0) === ';') {                 // switched off: skip it, block and all
        var l2 = l.replace(/^;\s*/, ''), g2;
        if (OPEN_RE.test(l2)) {
          var z = closeAt(L, i);
          if (z >= 0) { out.found.push({ kind: 'popup', i0: i, i1: z, off: true, used: false }); i = z; }
        } else if (readEnd(l2) != null) out.found.push({ kind: 'end', i0: i, i1: i, off: true, used: false });
        else if ((g2 = readPopv(l2))) out.found.push({ kind: 'popup', i0: i, i1: i, off: true, used: false, v: g2 });
        else if ((g2 = readOvtxt(l2))) out.found.push({ kind: 'ovtxt', i0: i, i1: i, off: true, used: false, v: g2 });
        continue;
      }
      // (dev1309) start popup %a% and end-99 overlay %x% (older: [popup, center, %a%], (OverlayAtEnd: %x%, 3.3, 80, centered))
      var pv = readPopv(l), tv = pv ? null : readOvtxt(l);
      if (pv || tv) {
        var nf = { kind: pv ? 'popup' : 'ovtxt', i0: i, i1: i, off: false, used: false, v: pv || tv };
        out.found.push(nf);
        if (pv ? !out.open : !out.endText) {
          var its = useVar((pv || tv).vname);
          if (!its) nf.why = 'there is no text named ' + (pv || tv).vname + ' (a line "[' + (pv || tv).vname + '", its lines, then a line "]")';   // (said in the builder's list)
          else {
            if (pv) out.open = { pos: pv.pos, alpha: pv.alpha, items: its };
            else out.endText = { pos: tv.pos, alpha: tv.alpha, fromEnd: tv.fromEnd, items: its };
            out.src.push(l);
            nf.used = true;
          }
        }
        continue;
      }
      var m = OPEN_RE.exec(l);
      if (m) {
        var j = closeAt(L, i);
        if (j < 0) continue;
        var f = { kind: 'popup', i0: i, i1: j, off: false, used: false };
        out.found.push(f);
        if (!out.open) {
          var body = L.slice(i, j + 1);
          body[0] = m[2];
          body[body.length - 1] = body[body.length - 1].replace(closeRe(l), '');
          var items = [];
          body.forEach(function (l0) { items = items.concat(withPics(l0, item)); });   // (dev1310) pictures too
          while (items.length && items[0].kind === 'gap') items.shift();
          while (items.length && items[items.length - 1].kind === 'gap') items.pop();
          if (items.length) {
            var pm = /\b(top|bottom)\b/i.exec(m[1]);
            out.open = { pos: pm ? pm[1].toLowerCase() : 'center', items: items };
            out.src = out.src.concat(L.slice(i, j + 1));
            items.forEach(function (it) { if (it.kind === 'uid') out.targets.push(it.uid); });
            f.used = true;
          }
        }
        i = j;
        continue;
      }
      var e = readEnd(l);
      if (e != null) out.found.push({ kind: 'end', i0: i, i1: i, off: false, used: false });
      if (e != null && !out.end.length) {
        var opts = [];
        e.split(',').forEach(function (part) {
          var tk = note(part).split(' ').filter(Boolean);
          if (!tk.length) return;
          var last = tk[tk.length - 1];
          if (/^\d[\w-]*$/.test(last)) {         // words + a row number: a button that opens that row
            opts.push({ kind: 'uid', uid: last, label: tk.slice(0, -1).join(' ') || ('UID ' + last) });
            return;
          }
          var w = tk.join(' ').toLowerCase();
          if (/^(repeat|replay|again|play again)$/.test(w)) opts.push({ kind: 'repeat', label: tk.join(' ') });
          else if (/^(end|close|exit|done|quit|leave)$/.test(w)) opts.push({ kind: 'end', label: tk.join(' ') });
        });
        if (opts.length) {
          out.end = opts;
          out.src.push(l);
          opts.forEach(function (o) { if (o.kind === 'uid') out.targets.push(o.uid); });
          out.found[out.found.length - 1].used = true;
        }
      }
    }
    return out;
  }
  function parse(ftext) {
    var src = typeof ftext === 'string' ? ftext : '';
    if (!HAS_RE.test(src)) return null;
    // (dev1311) what was kept holds only while the rows it read in ([3267]) still say the same
    // (and while it is still the same kind of device, for [3267|3268cell])
    var hit = cache.get(src);
    if (hit && (!hit.inc.length || (hit.phone === isPhone() && hit.inc.every(function (p) { return ftextOf(p[0]) === p[1]; })))) return hit.out;
    // (dev1309) what lies under a cut line of the editor is not read
    var out = scan(lines(typeof _salApplyCutBelow === 'function' ? _salApplyCutBelow(src) : src, true));
    var inc = out.inc;
    if (!out.open && !out.end.length && !out.endText) out = null;
    if (cache.size > 500) cache.clear();
    cache.set(src, { out: out, inc: inc, phone: inc.length ? isPhone() : false });
    return out;
  }
  // (dev1348) locked to its questions: no opening popup, no text or choices at the end
  function quizOnly(row) { return !!(row && window._salOvLock && window._salOvLock.of(row.ftext) === 'quiz'); }
  // boot.js: this row brings its own opening popup, so no hint at the top.
  window.salVcHasOpen = function (row) { var c = row ? parse(row.ftext) : null; return !!(c && c.open) && !quizOnly(row); };
  // For core.js _mlPublicRows: the command lines as written (one <p> each there)…
  window._salVcLines = function (ftext) { var c = parse(ftext); return c ? c.src.slice() : []; };
  // …and the rows their buttons open, whose text has to be published too.
  window._salVcTargets = function (ftext) { var c = parse(ftext); return c ? c.targets.slice() : []; };
  // (dev1350) A row's ftext without any of its commands (overlays, questions,
  // popup, choices, named texts), for a place that shows or searches its
  // WORDS. The credits stay (dev1351): they are what a search for a piece of
  // music finds. A row that is not a video file has none: as it is.
  window._salCoWords = function (row) {
    var ft = row && typeof row.ftext === 'string' ? row.ftext : '';
    if (!ft || !/[.](mp4|mov|webm|ogv|ogg|avi|mkv|m4v)([?#]|$)/i.test(String(row.link || '').trim()))
      return ft && window._salStillStrip ? window._salStillStrip(ft) : ft;   // (dev1354) a picture's or a text page's f0000 lines
    ['_salVcStrip', '_salOvStrip'].forEach(function (f) {
      try { if (typeof window[f] === 'function') ft = window[f](ft); } catch (_) {}
    });
    return ft;
  };
  // For a caption made of the same ftext (_salAnnotParts): the HTML without them.
  window._salVcStrip = function (html) {
    var src = String(html == null ? '' : html);
    // (dev1310) …or a named block: a line that is just "[p" (a picture an
    // overlay line shows needs no popup or end line in the text)
    if (!HAS_RE.test(src) && !/(?:^|>)\s*\[\s*[a-z]\w*\s*(?:<|$)/i.test(src)) return src;
    var tpl = document.createElement('template');
    tpl.innerHTML = src;
    var kids = Array.prototype.slice.call(tpl.content.childNodes);
    var T = kids.map(function (n) { return (n.textContent || '').replace(/\s+/g, ' ').trim(); });
    for (var i = 0; i < kids.length; i++) {
      var t = T[i].replace(/^;\s*/, '');
      if (OPEN_RE.test(t)) {
        var j = closeAt(T, i);
        if (j >= 0) {
          for (var k = i; k <= j; k++) kids[k].parentNode.removeChild(kids[k]);
          i = j;
          continue;
        }
      }
      // (dev1309) a named text, and the two lines that show one
      if (isVarOpen(t)) {
        var vz = varClose(T, i);
        if (vz >= 0) {
          for (var q = i; q <= vz; q++) kids[q].parentNode.removeChild(kids[q]);
          i = vz;
          continue;
        }
      }
      var tn = note(t);
      if (readEnd(t) != null || OVEND_RE.test(tn) || readPopv(t) || readOvtxt(t)) kids[i].parentNode.removeChild(kids[i]);
    }
    return tpl.innerHTML;
  };

  function css() {
    if (document.getElementById('salVcCss')) return;
    var s = document.createElement('style');
    s.id = 'salVcCss';
    s.textContent =
      '.sal-vc{position:absolute;inset:0;z-index:60;pointer-events:none;display:flex;flex-direction:column;' +
      'align-items:center;justify-content:center;padding:3% 4%;box-sizing:border-box;' +
      'font-family:system-ui,Segoe UI,Arial,sans-serif}' +
      '.sal-vc.sal-vc-top{justify-content:flex-start}' +
      '.sal-vc.sal-vc-bottom{justify-content:flex-end}' +
      '.sal-vc-box{pointer-events:auto;max-width:min(94%,980px);max-height:100%;overflow:auto;box-sizing:border-box;' +
      'background:rgba(12,14,20,.9);color:#fff;border:1px solid rgba(255,255,255,.28);border-radius:12px;' +
      'padding:.9em 1.4em;text-align:center;font-size:clamp(13px,2.1vw,24px);line-height:1.45;' +
      'box-shadow:0 8px 30px rgba(0,0,0,.6)}' +
      '.sal-vc-gap{height:.8em}' +
      '.sal-vc-pic{display:block;max-width:100%;max-height:45vh;margin:.4em auto;border-radius:6px}' +
      '.sal-vc-btn{display:block;width:fit-content;max-width:100%;box-sizing:border-box;margin:.4em auto;' +
      'padding:.3em .9em;border-radius:8px;background:#2563eb;color:#fff;border:1px solid #93c5fd;' +
      'cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.45);user-select:none}' +
      '.sal-vc-btn:hover{background:#1d4ed8}' +
      '.sal-vc-bar{pointer-events:auto;display:none;gap:.8em;flex-wrap:wrap;justify-content:center;' +
      'margin:16vh auto auto;font-size:clamp(15px,2.4vw,26px)}' +
      '.sal-vc-bar .sal-vc-btn{margin:0}' +
      '.sal-vc-bar.sal-vc-under{margin:.8em auto 0;flex:none}' +   // (dev1309) under the text shown at the end
      '.sal-vc-box{flex:0 1 auto;min-height:0}';
    document.head.appendChild(s);
  }
  function rowOf(uid) {
    if (typeof window._salUidRow === 'function') return window._salUidRow(uid);
    if (typeof data === 'undefined' || !Array.isArray(data)) return null;
    return data.find(function (r) { return r && String(r.UID) === String(uid); }) || null;
  }
  // Presses on the popup and the buttons are theirs alone: V's tap (play /
  // pause), hold (enlarge) and swipe never see them.
  function shield(el) {
    ['pointerdown', 'mousedown', 'touchstart', 'dblclick', 'click'].forEach(function (t) {
      el.addEventListener(t, function (e) { e.stopPropagation(); });
    });
  }
  function mkBtn(text, fn) {
    var b = document.createElement('div');   // a div, not a <button>: it must never hold the focus Space acts on
    b.className = 'sal-vc-btn';
    b.setAttribute('role', 'button');
    b.textContent = text;
    b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); fn(); });
    return b;
  }

  var cur = null;
  function close() {
    var S = cur;
    if (!S) return;
    cur = null;
    cancelAnimationFrame(S.raf);
    S.off.forEach(function (f) { try { f(); } catch (_) {} });
    S.layer.remove();
  }
  window.salVcClose = close;
  // host = the viewer's video box, vid = its <video>. The layer goes beside the
  // host (not inside it, where V's gesture catcher would cover its buttons).
  window.salVcMount = function (host, vid, row, api) {
    close();
    api = api || {};
    var c = (host && vid && row) ? parse(row.ftext) : null;
    if (!c || quizOnly(row)) return false;   // (dev1348)
    css();
    var layer = document.createElement('div');
    layer.className = 'sal-vc';
    (host.parentNode || host).appendChild(layer);
    var S = { layer: layer, off: [], raf: 0, box: null, bar: null, opening: false, barOn: false, resume: false, hb: null };
    var on = function (type, fn) {
      vid.addEventListener(type, fn);
      S.off.push(function () { vid.removeEventListener(type, fn); });
    };
    var openUid = function (uid, atEnd) {
      var t = rowOf(uid);
      if (!t) { if (typeof toast === 'function') toast('No row UID' + uid, 1400); return; }
      if (typeof api.openRow === 'function') api.openRow(t, atEnd);
    };
    var setPos = function (pos) {
      ['top', 'bottom', 'center'].forEach(function (p) { layer.classList.toggle('sal-vc-' + p, p === pos); });
    };
    var hideOpen = function () {
      if (!S.opening) return;
      S.opening = false;
      if (S.box) { S.box.remove(); S.box = null; }
      if (c.endText) setPos(c.endText.pos);
    };
    // (dev1309) The lines of a box. atEnd = it is the text shown at the end,
    // where "start" plays the video again. clear = how see-through (0-100).
    var fillBox = function (box, items, atEnd, clear) {
      var btns = 0;
      items.forEach(function (it) {
        if (it.kind === 'img') {                 // (dev1310) a picture of the text (a clip plays silent, round and round)
          var clip = /\.(mp4|m4v|mov|webm|ogv)([?#]|$)/i.test(it.src);
          var im = document.createElement(clip ? 'video' : 'img');
          im.className = 'sal-vc-pic';
          if (clip) { im.muted = true; im.loop = true; im.autoplay = true; im.playsInline = true; im.setAttribute('playsinline', ''); }
          else im.alt = '';
          im.src = it.src;
          box.appendChild(im);
          return;
        }
        if (it.kind === 'gap' || it.kind === 'text') {
          var d = document.createElement('div');
          if (it.kind === 'gap') d.className = 'sal-vc-gap'; else d.textContent = it.text;
          if (it.align) d.style.textAlign = it.align;   // (dev1315) a row read in keeps its own alignment
          box.appendChild(d);
          return;
        }
        btns++;
        box.appendChild(mkBtn(it.text, function () {
          if (it.kind === 'uid') openUid(it.uid, atEnd);
          else if (it.kind === 'end') { if (typeof api.end === 'function') api.end(); }
          else if (it.kind === 'repeat' || atEnd) again();
          else start();
        }));
      });
      if (clear > 0) {
        box.style.background = 'rgba(12,14,20,' + (Math.round((100 - clear) * 0.9) / 100) + ')';
        if (clear >= 40) {
          box.style.boxShadow = 'none';
          box.style.textShadow = '0 0 4px #000,0 0 4px #000,0 1px 2px #000';
          box.style.borderColor = 'rgba(255,255,255,' + (clear >= 80 ? 0.12 : 0.2) + ')';
        }
      }
      return btns;
    };
    var again = function () {
      hideOpen();
      S.resume = false; setBar(false);
      if (typeof api.replay === 'function') api.replay();
      else { try { vid.currentTime = 0; } catch (_) {} start(); }
    };
    var start = function () {
      hideOpen();
      if (typeof api.play === 'function') api.play();
      else { var p = vid.play(); if (p && p.catch) p.catch(function () {}); }
    };
    var setBar = function (show) {
      if (!S.bar || S.barOn === show) return;
      S.barOn = show;
      S.bar.style.display = show ? 'flex' : 'none';
    };

    // The opening popup: up until the video plays, however that is started.
    if (c.open && !api.resumeEnd && !api.skipOpen) {   // (dev1317) skipOpen: put back without it
      S.opening = true;
      layer.classList.add('sal-vc-' + c.open.pos);
      var box = document.createElement('div');
      box.className = 'sal-vc-box';
      shield(box);
      fillBox(box, c.open.items, false, c.open.alpha || 0);
      layer.appendChild(box);
      S.box = box;
      vid.autoplay = false;
      try { vid.pause(); } catch (_) {}
      on('play', hideOpen);
    }

    // (dev1309) The text shown at the end: in the layer from the start, out of
    // sight until the last seconds (tick). A box with no button in it lets
    // presses through to the video.
    if (c.endText) {
      var ebox = document.createElement('div');
      ebox.className = 'sal-vc-box';
      ebox.style.display = 'none';
      if (fillBox(ebox, c.endText.items, true, c.endText.alpha || 0)) shield(ebox);
      else ebox.style.pointerEvents = 'none';
      layer.appendChild(ebox);
      S.ebox = ebox; S.eboxOn = false;
      if (!S.opening) setPos(c.endText.pos);
    }

    // The choices at the end.
    if (c.end.length) {
      var bar = document.createElement('div');
      bar.className = 'sal-vc-bar' + (c.endText ? ' sal-vc-under' : '');
      shield(bar);
      c.end.forEach(function (o) {
        bar.appendChild(mkBtn(o.label, function () {
          if (o.kind === 'repeat') again();
          else if (o.kind === 'end') { if (typeof api.end === 'function') api.end(); }
          else openUid(o.uid, true);
        }));
      });
      layer.appendChild(bar);
      S.bar = bar;
      if (typeof api.once === 'function') api.once();   // the video stops at its end
      if (api.resumeEnd) {
        // Back from a row one of these buttons opened: the video waits on its
        // last frame with the buttons up.
        S.resume = true;
        vid.autoplay = false;
        try { vid.pause(); } catch (_) {}
        var park = function () {
          if (!S.resume || !(vid.duration > 0) || !isFinite(vid.duration)) return;
          var t = Math.max(0, vid.duration - 0.05);
          try { vid.currentTime = t; } catch (_) {}
          if (typeof api.setOnceAt === 'function') api.setOnceAt(t);   // the next ▶ / Space starts over
        };
        if (vid.readyState >= 1) park(); else on('loadedmetadata', park);
        on('play', function () { S.resume = false; });
      }
    }

    cur = S;
    var tick = function () {
      if (cur !== S) return;
      if (!layer.isConnected || !vid.isConnected) { close(); return; }
      var hb = host.style.bottom || '0px';   // the room V leaves for its toolbar
      if (hb !== S.hb) { S.hb = hb; layer.style.bottom = hb; }
      // (dev1319) the opening popup goes once the video is off its first
      // frame (a step, a jump, a wheel), not only when it plays
      if (S.opening && vid.currentTime >= 0.03) hideOpen();
      if (S.ebox) {
        var du = vid.duration;
        var eon = !S.opening && (S.resume || vid.ended
          || (du > 0 && isFinite(du) && vid.currentTime >= du - c.endText.fromEnd));
        if (eon !== S.eboxOn) { S.eboxOn = eon; S.ebox.style.display = eon ? '' : 'none'; }
      }
      if (S.bar) {
        var at = (typeof api.onceAt === 'function') ? api.onceAt() : null;
        setBar(!S.opening && (vid.ended || (vid.paused
          && (S.resume || (at != null && Math.abs(vid.currentTime - at) < 0.3)))));
      }
      S.raf = requestAnimationFrame(tick);
    };
    tick();
    return true;
  };

  // ── (dev1308) COMMAND BUILDER ───────────────────────────────────────────────
  // Writes the command lines for you, so their spelling need not be remembered.
  //
  //   Alt+V in the Xe editor (or its 🎬 button): a list of the commands, a
  //   number picks one, a small form asks for its parts, Enter writes the line
  //   at the cursor. With the cursor ON a command line, Alt+V opens that line
  //   to change it.
  //
  //   Alt+V in V, on a video FILE row: a panel beside the video with the row's
  //   commands in time order. A adds one, a number opens one to change it.
  //   For an overlay: Q / W set from / to = where the video is now, the
  //   Location screen puts it in place (dev1316: no cell picker any more),
  //   Enter writes it into the row's ftext and the picture shows it at once.
  //   U undoes. (dev1316) Phil calls these ControlOverlay (CO) commands.
  //
  // Both write through the Xe editor's own document (in V a hidden one), so a
  // line lands in the ftext exactly as if it had been typed in Xe. While a
  // form is up it owns the keyboard (helpfloat.js calls _salCbKey ahead of
  // every other key handler).
  //
  // A NEW KIND of command = its reader above, one more entry in KIND (name,
  // blank, read, make), its place in KIND_ORDER and its fields in cbForm.
  //
  // (dev1310) The overlay forms: G sends the video to From and leaves it
  // waiting there. The Row box also takes the name of a picture kept in the
  // text (p writes %p%). (dev1322) The overlay is dragged on the picture to
  // put its top-left corner anywhere (x.. y.. in the line; the small Location
  // screen is gone), and D + drag sets where it ends (to x.. y.. size..).
  // The mouse wheel over the Size card = 10 % a notch (size130), over
  // the Transparency card = 5 % a notch (transparency25). While only those
  // three change, the picture on the video follows at once (_salOvTweak).
  //
  // (dev1350) Every line it writes is one of THE ONE-LINE LAYOUT (its reader
  // is in the SHOW section): when, type, referent: "f321-602 overlay %q% …",
  // "f258 quiz 3307.4", "end choices Repeat, End". So the forms count in
  // FRAMES (f0, f1, fe of the values), with the seconds beside them; t0, t1 and
  // secs of the values are made from those (cbTimes). An older line, with its
  // seconds, is read as frames, and written the new way once it is changed
  // here. A command goes in by its time, so the text reads as a list in the
  // order things happen (cbVAt).
  var CB_COLS = 'abcde';
  var UID_TOK = /^\d[\w-]*$/;
  var TIME_TOK = /^(?:\d+:)?\d+(?:\.\d+)?$/;
  var REPEAT_W = /^(repeat|replay|again|play again)$/i;
  var END_W = /^(end|close|exit|done|quit|leave)$/i;
  // lines that look like a command the viewer did not understand
  var BAD_OV = /^;?\s*\(\s*(\d[\w-]*|%\s*[a-z]\w*\s*%)\s+(\d[a-z]-?)(?=[\s)])/i;
  var BAD_OVEND = /^;?\s*\(\s*overlay\s*at\s*end\s*:/i;
  var BAD_END = /^;?\s*\(\s*(?:options?\s*)?at\s*en[dg]\s*:/i;
  var BAD_POP = /^;?\s*\[\s*pop/i;
  var BAD_PAUSE = /^;?\s*\(\s*(?:pause|text\s*arrows?|(?:ask|quiz)\s+\d)\b/i;   // (dev1311) (dev1316) TextArrow too (dev1343) Ask
  function cbSecs(s) {
    var p = String(s).split(':');
    return p.length > 1 ? parseInt(p[0], 10) * 60 + parseFloat(p[1]) : parseFloat(p[0]);
  }
  function cbT(t) { return String(Math.round(t * 10) / 10); }
  // (dev1350) FRAMES. fps of the values = how many go to a second there (30
  // when the line does not say).
  function cbDig(s) { return /^\d+$/.test(String(s)); }
  function cbRate(v) { return v && v.fps > 1 ? +v.fps : 30; }
  // f321, f321-602, f642-1204/60: the first word of a line
  function cbFWord(v, a, b) {
    if (v && v.still) return 'f0000';   // (dev1354)
    return 'f' + (+a) + (b != null ? '-' + (+b) : '') + (cbRate(v) !== 30 ? '/' + cbRate(v) : '');
  }
  // the last frame of a video of d seconds
  function cbLastFr(d, fps) { return d > 0 && isFinite(d) ? Math.max(0, Math.ceil(d * fps - 1e-6) - 1) : Infinity; }
  // the middle of frame f, in seconds: where the video stands to show it
  function cbMid(v, f) { return window._salNl.mid(+f, cbRate(v)); }
  // the rate a new command counts with, and an older line is read with
  // (dev1354) A PICTURE OR A TEXT PAGE (Phil: "goal is to allow control V to
  // bring up overlay commands that would allow quiz. Difference from video: no
  // frames … consider 0000.nn"). There the panel offers overlays, TextArrows and
  // questions; nothing of it has a from-to, and every line starts with f0000.
  function cbStill() {
    if (!cb || !cb.tgt) return false;
    if (cb.mode === 'v') return !!cb.tgt.still;
    return !!(cb.tgt.row && window._salStillRow && window._salStillRow(cb.tgt.row));
  }
  function cbFitsHere(id) { return !cbStill() || /^(ov|pause|ask)$/.test(id); }
  function cbNameOf(K) { return cbStill() && K.stName ? K.stName : K.name; }
  var CB_MAX_Q = 99;   // .01 to .99
  function cbQFull(S) {
    return cbStill() && cbAll(S).filter(function (c) { return !c.bad && c.ov && c.ov.ask; }).length >= CB_MAX_Q;
  }
  function cbFpsHere() { return cb && cb.mode === 'v' ? cbFps() : 30; }
  // t0 / t1 / secs of a form's values, made from its frames ('' = not there
  // yet). Both frames of a from-to show; a question, and a TextArrow that
  // waits, stand on the middle of theirs.
  function cbTimes(kind, v) {
    var NL = window._salNl, r = cbRate(v);
    if (!NL || !v) return v;
    if (v.still && (kind === 'ov' || kind === 'pause')) {   // (dev1354) there as long as the page is; a question at once
      var sh = kind === 'ov' || (v.plays && !v.qq);
      v.f0 = '0'; if ('f1' in v) v.f1 = '0';
      v.t0 = sh ? '0' : String(NL.mid(0, r)); v.t1 = sh ? String(NL.forever) : '';
      return v;
    }
    if (kind === 'ov' || (kind === 'pause' && v.plays && !v.qq)) {
      v.t0 = cbDig(v.f0) ? String(NL.from(+v.f0, r)) : '';
      v.t1 = cbDig(v.f1) ? String(NL.from(+v.f1 + 1, r)) : '';
    } else if (kind === 'pause') { v.t0 = cbDig(v.f0) ? String(NL.mid(+v.f0, r)) : ''; v.t1 = ''; }
    else if (kind === 'ovend' || kind === 'ovtxt') v.secs = cbDig(v.fe) ? String(Math.round(+v.fe / r * 1000) / 1000) : '';
    return v;
  }
  // where a command belongs in the time order (docCmds gives the ones in the text the same)
  function cbTOf(kind, v) {
    if (kind === 'ov' || kind === 'pause') return TIME_TOK.test(v.t0) ? cbSecs(v.t0) : null;
    if (kind === 'popup' || kind === 'popv') return -1;
    if (kind === 'ovend' || kind === 'ovtxt') return 3e9 - (+v.secs || 0);
    return kind === 'end' ? 4e9 : null;
  }
  function cbCellOk(c) { return /^[1-5][a-e]$/.test(c); }
  // (dev1316) the top-left corner of a cell, in % of the screen (null = not a cell)
  function cbCellAt(c) {
    c = String(c || '').toLowerCase();
    return cbCellOk(c) ? { x: CB_COLS.indexOf(c.charAt(1)) * 20, y: (+c.charAt(0) - 1) * 20 } : null;
  }
  // (dev1310) size is a per cent now: 100 says nothing (dev1350: always size200, no "double" any more)
  function cbSizeWord(p) { return p === 100 ? '' : 'size' + p; }
  function cbPct(n) { return String(Math.round(n * 10) / 10); }
  // "p" or "%p%" in the Row box → p, the name of a picture; '' for a row number
  function cbPicName(s) {
    var m = /^%?\s*([a-z]\w*)\s*%?$/i.exec(cbTidy(s));
    return (m && !/^pop/i.test(m[1])) ? m[1].toLowerCase() : '';
  }
  // The Location of a form → { tok: "x31.5 y12" or "" } or { err, at }.
  function cbLoc(v) {
    if (v.x === '' && v.y === '') return { tok: '' };
    var ok = function (s) { return /^\d+(\.\d+)?$/.test(s) && +s <= 100; };
    if (!ok(v.x)) return { err: 'Place: x is 0 to 100, per cent of the screen across (or empty both)', at: 'x' };
    if (!ok(v.y)) return { err: 'Place: y is 0 to 100, per cent of the screen down (or empty both)', at: 'y' };
    return { tok: 'x' + v.x + ' y' + v.y };
  }
  function cbClearTok(v) { return +v.alpha > 0 ? 'transparency' + Math.min(100, Math.round(+v.alpha)) : ''; }
  // (dev1311) the fade of an overlay, in seconds: 0.1 says nothing, 0 = none
  var CB_FADE = 0.1;
  function cbFadeNum(n) { return Math.round(Math.max(0, Math.min(30, +n || 0)) * 10) / 10; }
  function cbFadeTok(v) { var f = cbFadeNum(v.fade); return f === CB_FADE ? '' : 'fade' + f; }
  // (dev1322) How an overlay ends up (x2 y2 size2 alpha2 of the form) → what
  // of it differs from the start { x, y, size, alpha }, or null: it stays as
  // it starts. (dev1323) Each end value is '' until it is set itself, and
  // then it no longer follows the start.
  function cbSet(s) { return s != null && s !== '' && isFinite(+s); }
  function cbTo(v) {
    if (v.still || v.x2 == null || v.x === '' || v.y === '') return null;   // (dev1354) nothing travels on a still
    var ok = function (s) { return /^\d+(\.\d+)?$/.test(String(s)) && +s <= 100; }, o = {}, any = false;
    if (ok(v.x2) && ok(v.y2) && (+v.x2 !== +v.x || +v.y2 !== +v.y)) { o.x = +v.x2; o.y = +v.y2; any = true; }
    if (cbSet(v.size2) && +v.size2 > 0 && Math.round(+v.size2) !== Math.round(+v.size || 100)) { o.size = Math.round(+v.size2); any = true; }
    if (cbSet(v.alpha2) && Math.round(+v.alpha2) !== Math.round(+v.alpha || 0)) { o.alpha = Math.max(0, Math.min(100, Math.round(+v.alpha2))); any = true; }
    return any ? o : null;
  }
  // The "to …" words of an overlay line (dev1323: only what differs)
  function cbToTok(v) {
    var o = cbTo(v);
    if (!o) return '';
    return 'to' + (o.x != null ? ' x' + cbPct(o.x) + ' y' + cbPct(o.y) : '') + (o.size != null ? ' size' + o.size : '')
      + (o.alpha != null ? ' transparency' + o.alpha : '');
  }
  // (dev1322) The last moment an overlay from t0 to t1 still shows: inside the
  // last frame that starts before t1. Chrome shows the frame with the largest
  // start at or below the time, and the overlay is up while the time is below
  // t1, so a seek to t1 itself lands where it has just gone.
  function cbLastShown(t0, t1) {
    var fs = typeof _vpFrameSec === 'function' ? _vpFrameSec() : 1 / 30;
    if (!(fs > 0 && fs < 1)) fs = 1 / 30;
    var f = (Math.ceil(t1 / fs - 1e-6) - 1) * fs;
    return Math.max(t0, Math.min(t1 - 1e-4, f + Math.min(fs / 2, (t1 - f) / 2)));
  }
  // What of an overlay form the picture can follow at once (_salOvTweak)…
  function cbLive(v) {
    var loc = v.x !== '' && v.y !== '', to = cbTo(v), sc = (+v.size || 100) / 100, al = +v.alpha || 0;
    return { x: loc ? +v.x : null, y: loc ? +v.y : null, scale: sc, alpha: al, fade: cbFadeNum(v.fade),
      to: to ? { x: to.x != null ? to.x : +v.x, y: to.y != null ? to.y : +v.y,   // (dev1322)
        scale: to.size != null ? to.size / 100 : sc, alpha: to.alpha != null ? to.alpha : al } : null };
  }
  // …and all the rest of it as one string: while that stays the same, the
  // picture on the video need not be put in again.
  function cbShape(kind, v) {
    var c = {}, loc = v.x !== '' && v.y !== '', tr = !!cbTo(v);
    for (var k in v) c[k] = v[k];
    c.x = loc ? '1' : ''; c.y = loc ? '1' : ''; c.size = 100; c.alpha = 0; c.fade = CB_FADE;
    // (dev1322) travel or not is part of the shape; where it ends is not
    if ('x2' in v) { c.x2 = tr ? '2' : ''; c.y2 = tr ? '2' : ''; c.size2 = ''; c.alpha2 = ''; }
    var r = KIND[kind].make(c);
    return r.lines ? r.lines[0] : '';
  }
  function cbNorm(raw) { return String(raw).replace(/￼/g, ' ').replace(/\s+/g, ' ').trim(); }
  function cbTidy(s) { return String(s).replace(/\s+/g, ' ').trim(); }
  function cbToast(msg, ms) { if (typeof toast === 'function') toast(msg, ms || 1800); }
  // (dev1348) what a write did; when it did not reach the disk, that instead
  // (there is one toast: the later words cover the earlier ones)
  function cbSaid(msg, ms) {
    var stale = false;
    try { stale = (typeof _mlStale !== 'undefined') && !!_mlStale; } catch (_) {}
    if (stale) cbToast('NOT ON DISK: another tab saved ml.json. Reload with Ctrl+R and do it again', 6000);
    else cbToast(msg, ms);
  }
  function cbEsc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  // blank(tgt) → the values of a new one; read(cmd) → the values of one that
  // is in the text; make(values) → { lines: [...] } to write, or { err, at }.
  var KIND = {
    ov: {
      name: 'Overlay during the video', stName: 'Overlay', stEg: 'f0000 overlay 3272 x0 y0 size220',   // (dev1354) on a picture or a text page
      stHelp: 'A picture or clip of another row, or a picture kept in this text under a name, laid over this page as long as it is open. Drag it on the page to put it in place. Size 100% = a fifth of the window.',
      eg: 'f978-1106 overlay 3272 x0 y0 size220 muted',
      help: 'A picture or clip of another row, or a picture kept in this text under a name, laid over the video from one frame to another (both show). Drag it on the picture to put it in place. Size 100% = a fifth of the screen.',
      blank: function (tgt) {
        // (dev1322) x2 y2 size2 = where it ends ('' = where it starts); side =
        // which of the two dragging and the size set (not written)
        var v = { uid: '', size: 100, alpha: 0, fade: CB_FADE, x: '0', y: '0', f0: '', f1: '', fps: cbFpsHere(), t0: '', t1: '', muted: false, once: false,
          x2: '', y2: '', size2: '', alpha2: '', side: 'start', still: cbStill() };   // (dev1323) alpha2; '' = as at the start
        var now = tgt && tgt.now ? tgt.now() : null, dur = tgt && tgt.dur ? tgt.dur() : 0;
        if (now != null && isFinite(now)) {   // (dev1350) the frame on the screen, for five seconds
          v.f0 = cbFrIn(now, v.fps, tgt);
          v.f1 = String(Math.max(+v.f0, Math.min(cbLastFr(dur, v.fps), +v.f0 + Math.round(5 * v.fps) - 1)));
        }
        return cbTimes('ov', v);
      },
      read: function (c) {
        // (dev1316) an older line with a cell: the cell's corner becomes the Location
        var x = c.ov, at = cbCellAt(x.cell), fps = x.nl ? x.fps : cbFpsHere(), NL = window._salNl;
        var r = { uid: x.uid, size: Math.round((x.scale || 1) * 100), alpha: Math.round(x.alpha || 0),
          fade: x.fade != null ? cbFadeNum(x.fade) : CB_FADE,
          x: x.x != null ? cbPct(x.x) : (at ? cbPct(at.x) : '0'), y: x.y != null ? cbPct(x.y) : (at ? cbPct(at.y) : '0'),
          // (dev1350) an older line's seconds as the frames they show
          fps: fps, f0: String(x.nl ? x.f0 : NL.frAt(x.t0, fps)), f1: String(x.nl ? x.f1 : Math.max(NL.frAt(x.t0, fps), NL.frLast(x.t1, fps))),
          muted: !x.sound, once: !!x.noloop, side: 'start', still: !!x.still || cbStill() };
        // (dev1322) how it ends; (dev1323) an end value the same as the start's
        // reads as not set, so it follows the start
        var T2 = x.to, sw = Math.round((x.scale || 1) * 100), aw = Math.round(x.alpha || 0);
        var mv = T2 && (T2.x !== x.x || T2.y !== x.y);
        r.x2 = mv ? cbPct(T2.x) : ''; r.y2 = mv ? cbPct(T2.y) : '';
        r.size2 = T2 && Math.round(T2.scale * 100) !== sw ? Math.round(T2.scale * 100) : '';
        r.alpha2 = T2 && Math.round(T2.alpha || 0) !== aw ? Math.round(T2.alpha || 0) : '';
        return cbTimes('ov', r);
      },
      make: function (v) {
        // (dev1310) a row number, or the name of a picture kept in this text
        var pn = UID_TOK.test(v.uid) ? '' : cbPicName(v.uid);
        if (!UID_TOK.test(v.uid) && !pn) return { err: 'Row: the number (UID) of the row to lay over the video, or the name of a picture in this text, like p', at: 'uid' };
        if (!cbDig(v.f0)) return { err: 'From: the first frame it shows on, a whole number like 321', at: 'f0' };
        if (!cbDig(v.f1)) return { err: 'To: the last frame it shows on, a whole number like 602', at: 'f1' };
        if (+v.f1 < +v.f0) return { err: 'To cannot be before From', at: 'f1' };
        var loc = cbLoc(v);
        if (loc.err) return loc;
        if (!loc.tok) return { err: 'Place: x and y, per cent of the screen across and down', at: 'x' };
        // (dev1350) frames, "overlay", what it shows, then its place and looks
        // (dev1323) how it ends LAST: every word after "to" is the end's
        // (to x60 y20 size150 transparency40, only what differs from the start)
        return { lines: [[cbFWord(v, v.f0, v.f1), 'overlay', pn ? '%' + pn + '%' : v.uid, loc.tok, cbSizeWord(v.size),
          v.muted ? 'muted' : '', v.once ? 'noloop' : '', cbClearTok(v), cbFadeTok(v), cbToTok(v)].filter(Boolean).join(' ')] };
      }
    },
    ovend: {
      name: 'Overlay at the end', eg: 'end-150 overlay 2873',
      help: 'A picture or clip of another row that comes up this many frames before the video ends and stays until it plays again. Until you drag it somewhere it takes the whole picture.',
      blank: function () {
        var fps = cbFpsHere();
        return cbTimes('ovend', { uid: '', size: 100, alpha: 0, fade: CB_FADE, x: '', y: '', fe: String(Math.round(5 * fps)), fps: fps, muted: false, once: false });
      },
      read: function (c) {
        // (dev1316) an older line with a cell: the cell's corner becomes the Location
        var x = c.ov, at = x.cell === 'full' ? null : cbCellAt(x.cell), fps = x.nl ? x.fps : cbFpsHere();
        return cbTimes('ovend', { uid: x.uid, size: Math.round((x.scale || 1) * 100),
          alpha: Math.round(x.alpha || 0), fade: x.fade != null ? cbFadeNum(x.fade) : CB_FADE,
          x: x.x != null ? cbPct(x.x) : (at ? cbPct(at.x) : ''), y: x.y != null ? cbPct(x.y) : (at ? cbPct(at.y) : ''),
          fps: fps, fe: String(x.nl ? x.fe : Math.round(x.fromEnd * fps)), muted: !x.sound, once: !!x.noloop });
      },
      make: function (v) {
        if (!UID_TOK.test(v.uid)) {
          return { err: cbPicName(v.uid) ? 'Row: a row number here. A picture variable is shown at the end with "Variable shown at the end"'
            : 'Row: the number (UID) of the row to show at the end', at: 'uid' };
        }
        if (!cbDig(v.fe) || !+v.fe) return { err: 'Frames before the end: a whole number, like 150', at: 'fe' };
        var loc = cbLoc(v);
        if (loc.err) return loc;
        // (dev1316) no cell any more: x y, or nothing for the whole picture
        // (a size counts with a Location; the whole picture has none)
        return { lines: [[cbEndWord(v), 'overlay', v.uid, loc.tok, loc.tok ? cbSizeWord(v.size) : '',
          v.muted ? 'muted' : '', v.once ? 'noloop' : '', cbClearTok(v), cbFadeTok(v)].filter(Boolean).join(' ')] };
      }
    },
    end: {
      name: 'Choices at the end', eg: 'end choices Repeat, End, Explain 3266',
      help: 'Buttons shown when the video has played to its end. One button per line: Repeat, End, or your own words then a row number (that button opens the row).',
      blank: function () { return { text: 'Repeat\nEnd' }; },
      read: function (c) {
        var e = readEnd(String(c.text[0]).replace(/^;\s*/, ''));   // (dev1350) either layout
        return { text: e ? e.split(',').map(cbTidy).filter(Boolean).join('\n') : '' };
      },
      make: function (v) {
        var parts = String(v.text).split('\n').map(cbTidy).filter(Boolean);
        if (!parts.length) return { err: 'One button per line: Repeat, End, or words then a row number', at: 'text' };
        for (var i = 0; i < parts.length; i++) {
          var p = parts[i];
          if (/[(),\[\]]/.test(p)) return { err: '"' + p + '": no commas or brackets in a button', at: 'text' };
          var tk = note(p).split(' ').filter(Boolean), last = tk[tk.length - 1] || '';
          if (!UID_TOK.test(last) && !REPEAT_W.test(tk.join(' ')) && !END_W.test(tk.join(' '))) {
            return { err: '"' + p + '": Repeat, End, or words then a row number (Explain 3259)', at: 'text' };
          }
        }
        return { lines: ['end choices ' + parts.join(', ')] };
      }
    },
    popup: {
      name: 'Opening popup', eg: 'start popup ( … its lines … )',
      help: 'A box over the picture before the video starts; the video waits. One line each. A line that starts Click or Tap = a button that starts the video. A line with a row number in [ ] = a button that opens that row. An empty line = a gap.',
      blank: function () { return { pos: 'center', text: 'Click here to start the video' }; },
      read: function (c) {
        var B = c.text.slice();
        B[0] = B[0].replace(/^;\s*/, '');
        var m = OPEN_RE.exec(B[0]) || ['', '', ''];
        var pm = /\b(top|bottom)\b/i.exec(m[1]), cl = closeRe(B[0]);   // (dev1350) how it closes goes by how it opens
        B[0] = m[2];
        B[B.length - 1] = B[B.length - 1].replace(cl, '');
        while (B.length && !B[0]) B.shift();
        while (B.length && !B[B.length - 1]) B.pop();
        return { pos: pm ? pm[1].toLowerCase() : 'center', text: B.join('\n') };
      },
      make: function (v) {
        var B = String(v.text).split('\n').map(cbTidy);
        while (B.length && !B[0]) B.shift();
        while (B.length && !B[B.length - 1]) B.pop();
        if (!B.length) return { err: 'Type the lines of the popup', at: 'text' };
        for (var i = 0; i < B.length; i++) {
          if (CLOSE_NEW.test(B[i]) || OPEN_RE.test(B[i].replace(/^;\s*/, ''))) {
            return { err: 'Line ' + (i + 1) + ' cannot start a popup or be a ) alone', at: 'text' };
          }
        }
        if (B.length + 2 > MAX_BLOCK) return { err: 'Too long: at most ' + (MAX_BLOCK - 2) + ' lines', at: 'text' };
        return { lines: ['start popup' + (v.pos === 'center' ? '' : ' ' + v.pos) + ' ('].concat(B, [')']) };
      }
    }
  };
  // (dev1350) "end-99": the first word of a line that counts from the end
  function cbEndWord(v) { return 'end-' + (+v.fe) + (cbRate(v) !== 30 ? '/' + cbRate(v) : ''); }
  // (dev1309) the three kinds that work with a named text
  var NAME_OK = /^[a-z]\w*$/i;
  var PLACE_W = { center: 'center', top: 'top', bottom: 'bottom' };
  function cbNameErr(v) {
    if (!NAME_OK.test(v.name) || /^pop/i.test(v.name)) return { err: 'Name: a letter or a short word, like a or credits', at: 'name' };
    return null;
  }
  function cbClearErr(v) {
    if (v.alpha !== '' && !(/^\d+$/.test(v.alpha) && +v.alpha <= 100)) return { err: 'See-through: 0 (solid) to 100 (clear), or empty', at: 'alpha' };
    return null;
  }
  KIND.var = {
    name: 'Variable: a text or picture, with choices', eg: '[a  …lines…  ]',   // (dev1317) Phil: "variable", not "named text"
    help: 'Words (or a picture) kept under a name, for a popup or for the end of the video. One line each. A line that starts with _c_ is a choice (a button); what it does comes after its last comma: start, a row number, repeat or end. Written into the text, _c_ becomes an underlined c. A line that is just a row number in brackets, [3267], is replaced by that row’s own text; [3267|3268] reads row 3267 on a desktop and row 3268 on a phone.',
    blank: function () { return { name: 'a', text: '_c_ Click here to start the video, start' }; },
    read: function (c) { return { name: c.f.name, text: c.text.slice(1, -1).join('\n') }; },
    make: function (v) {
      var e = cbNameErr(v);
      if (e) return e;
      var B = String(v.text).split('\n').map(cbTidy);
      while (B.length && !B[0]) B.shift();
      while (B.length && !B[B.length - 1]) B.pop();
      if (!B.length) return { err: 'Type the lines of the text', at: 'text' };
      if (B.length > MAX_VAR - 2) return { err: 'Too long: at most ' + (MAX_VAR - 2) + ' lines', at: 'text' };
      for (var i = 0; i < B.length; i++) {
        if (B[i] === ']' || isVarOpen(B[i])) return { err: 'Line ' + (i + 1) + ' cannot be a bracket alone', at: 'text' };
      }
      return { lines: ['[' + v.name.toLowerCase()].concat(B, [']']) };
    }
  };
  // (dev1350) the words after the name: where it is, how see-through its box
  function cbNamedTail(v) {
    return (v.pos === 'center' ? '' : ' ' + PLACE_W[v.pos]) + (+v.alpha > 0 ? ' transparency' + (+v.alpha) : '');
  }
  KIND.popv = {
    name: 'Opening popup showing a variable', eg: 'start popup %a%',
    help: 'Before the video starts, a box over the picture shows the variable with this name; the video waits. The choices in it are its buttons.',
    blank: function () { return { name: 'a', pos: 'center', alpha: '' }; },
    read: function (c) { return { name: c.f.v.vname, pos: c.f.v.pos, alpha: c.f.v.alpha ? String(c.f.v.alpha) : '' }; },
    make: function (v) {
      var e = cbNameErr(v) || cbClearErr(v);
      if (e) return e;
      return { lines: ['start popup %' + v.name.toLowerCase() + '%' + cbNamedTail(v)] };
    }
  };
  KIND.ovtxt = {
    name: 'Variable shown at the end', eg: 'end-99 overlay %x% transparency80',
    help: 'The variable with this name comes up this many frames before the video ends and stays until it plays again. Good for credits.',
    blank: function () { var fps = cbFpsHere(); return cbTimes('ovtxt', { name: 'x', fe: String(Math.round(5 * fps)), fps: fps, pos: 'center', alpha: '' }); },
    read: function (c) {
      var x = c.f.v, fps = x.fe != null ? x.fps : cbFpsHere();
      return cbTimes('ovtxt', { name: x.vname, fps: fps, fe: String(x.fe != null ? x.fe : Math.round(x.fromEnd * fps)), pos: x.pos, alpha: x.alpha ? String(x.alpha) : '' });
    },
    make: function (v) {
      var e = cbNameErr(v);
      if (e) return e;
      if (!cbDig(v.fe) || !+v.fe) return { err: 'Frames before the end: a whole number, like 150', at: 'fe' };
      e = cbClearErr(v);
      if (e) return e;
      return { lines: [cbEndWord(v) + ' overlay %' + v.name.toLowerCase() + '%' + cbNamedTail(v)] };
    }
  };
  // (dev1311) PAUSE: the video waits, with arrows and text boxes on the picture
  // (the reader and the drawing are in the SHOW section: window._salPz).
  var PZ_STEPS = [50, 75, 100, 150, 200];   // what Z steps a size through
  var PZ_WAIT_B = 4;                         // (dev1316) a new TextArrow waits 4 s (SHOW section PZ_WAIT)
  function cbPzNew(v, type) {
    var n = v.items.length, d = (n % 5) * 4, last = null;
    for (var i = n - 1; i >= 0 && !last; i--) if (v.items[i].type === 'arrow') last = v.items[i];
    if (type === 'text') {
      // (dev1330) a new text box looks like the last one
      var lt = null;
      for (var j = n - 1; j >= 0 && !lt; j--) if (v.items[j].type === 'text') lt = v.items[j];
      var bt = window._salPz ? window._salPz.boxT : 20;
      return { type: 'text', x: 30 + d, y: 70 - d, size: lt ? lt.size : 100, text: 'Text',
        font: lt && lt.font ? lt.font : 'plain', color: lt && lt.color ? lt.color : 'white', box: lt && lt.box ? lt.box : 'black',
        alpha: lt && lt.alpha != null ? lt.alpha : bt };
    }
    // (dev1343) an answer box / a click area of a question. The first one is
    // the right one; a new answer box goes under the last, in its size.
    if (type === 'ans' || type === 'area') {
      var hasRight = v.items.some(function (q) { return (q.type === 'ans' || q.type === 'area') && q.ok; });
      if (type === 'area') return { type: 'area', ok: !hasRight, x1: 38 + d, y1: 32 + d, x2: 58 + d, y2: 60 + d, fb: '' };
      var la = null;
      for (var a = n - 1; a >= 0 && !la; a--) if (v.items[a].type === 'ans') la = v.items[a];
      return { type: 'ans', ok: !hasRight, x: la && la.x != null ? la.x : 30, y: la && la.y != null ? Math.min(92, la.y + 10) : 42,
        size: la ? la.size : 100, text: 'Answer', fb: '' };
    }
    return { type: 'arrow', style: last ? last.style : 'block', color: last ? last.color : 'yellow', size: last ? last.size : 100,
      bend: 1, x1: 35 + d, y1: 30 + d, x2: 48 + d, y2: 46 + d };
  }
  // (dev1316) now TEXTARROW: the video either waits (as Pause did) or plays on
  // while they show from Start to End. Its id stays 'pause'.
  KIND.pause = {
    name: 'TextArrow: arrows and text boxes', stEg: 'f0000 textarrow | arrow block yellow 30,40 50,60 | text 10,80 Look here',   // (dev1354)
    stHelp: 'Arrows and boxes of words on the picture or the page, there as long as it is open (while a question waits they are out of the way). A text box (B) is put anywhere and has its own font, colours and transparency; the Message is one box of words of its own, across the bottom unless dragged.',
    eg: 'f1356 textarrow pause4 | arrow block yellow 30,40 50,60 | text 10,80 Look here',
    help: 'Arrows and boxes of words on the picture. Either the video stops at Start and waits these seconds (Space or a tap goes on at once; Wait 0 = until the viewer presses a key or taps), or they show from Start to End while the video plays on. A text box (B) is put anywhere and has its own font, colours and transparency; the Message is one box of words of its own, across the bottom unless dragged, the place for a caption or a "press a key" line.',
    blank: function (tgt) {
      var now = tgt && tgt.now ? tgt.now() : null, ok = now != null && isFinite(now), fps = cbFpsHere(), f0 = ok ? cbFrOf(now, fps) : '';
      return { f0: f0, f1: ok ? String(+f0 + Math.round(PZ_WAIT_B * fps)) : '', fps: fps, t0: f0 !== '' ? cbFrSecs(f0, fps) : '', t1: '',   // (dev1350) frames
        dur: String(PZ_WAIT_B), plays: cbStill(), still: cbStill(), items: [], sel: -1,
        msg: '', msgSize: 100, msgX: null, msgY: null, ask: false, askKind: false, once: false };
    },
    read: function (c) {
      var x = c.ov, plays = x.t1 != null;
      if (x.ref) return KIND.ask.read(c);   // (dev1344) a question kept in a question row
      var NL = window._salNl, fps = x.nl ? x.fps : cbFpsHere(), f0 = x.nl ? x.f0 : NL.frAt(x.t0, fps);   // (dev1350)
      var st = !!x.still || cbStill();   // (dev1354)
      if (st) plays = !x.ask;
      return cbTimes('pause', { f0: String(f0), fps: fps, plays: plays, still: st,
        f1: String(st ? 0 : plays ? (x.nl ? x.f1 : Math.max(f0, NL.frLast(x.t1, fps))) : f0 + Math.round((x.dur || PZ_WAIT_B) * fps)),
        ask: !!x.ask, askKind: !!x.ask, once: !!x.once,   // (dev1343) a question
        msg: x.msg ? x.msg.text : '', msgSize: x.msg ? x.msg.size : 100,   // (dev1318)
        msgX: x.msg && x.msg.x != null ? x.msg.x : null, msgY: x.msg && x.msg.y != null ? x.msg.y : null,   // (dev1319)
        dur: plays || x.dur == null ? String(PZ_WAIT_B) : String(Math.round(x.dur * 100) / 100),
        sel: x.items.length ? 0 : -1,
        items: x.items.map(function (it) { var o = {}; for (var k in it) o[k] = it[k]; return o; }) });
    },
    make: function (v) {
      var Z = window._salPz;
      if (!Z) return { err: 'The TextArrow command did not load', at: 'f0' };
      if (v.qq) return KIND.ask.make(v);   // (dev1344)
      if (!cbDig(v.f0)) return { err: 'Start: the frame of the video, a whole number like 1356', at: 'f0' };
      // (dev1343) a question: it waits for its answer, so no Wait and no End
      if (v.ask) {
        var qa = v.items.filter(function (q) { return q.type === 'ans' || q.type === 'area'; });
        if (!qa.length) return { err: 'A question needs an answer box (S) or a click area (H)', at: 'f0' };
        if (!qa.some(function (q) { return q.ok; })) return { err: 'None of them is the right one yet: pick it and press Y', at: 'f0' };
      } else if (v.plays) {
        if (!cbDig(v.f1)) return { err: 'End: the last frame they show on, a whole number like 1476', at: 'f1' };
        if (+v.f1 < +v.f0) return { err: 'End cannot be before Start', at: 'f1' };
      } else if (!/^\d+(\.\d+)?$/.test(v.dur) || !(parseFloat(v.dur) >= 0)) return { err: 'Wait: how many seconds the video waits, like 4 (0 = until the viewer goes on)', at: 'dur' };
      var parts = [];
      // (dev1318) the message box: its lines are joined with " // " in the line
      var mw = String(v.msg || '').split('\n').map(cbTidy).join('\n').replace(/^\n+|\n+$/g, '');
      if (mw.indexOf('|') >= 0) return { err: 'Message: the words cannot hold the | character', at: 'msg' };
      if (/(^|\s)\/\/(\s|$)/.test(mw)) return { err: 'Message: " // " is how a new line is written; press Enter for a new line instead', at: 'msg' };
      for (var i = 0; i < v.items.length; i++) {
        var it = v.items[i];
        if (it.type === 'text') {
          var w = cbTidy(it.text);
          if (!w) return { err: 'Text box ' + (i + 1) + ' has no words. Type some, or remove it (D)', at: 'words' };
          if (w.indexOf('|') >= 0) return { err: 'Text box ' + (i + 1) + ': the words cannot hold the | character', at: 'words' };
        }
        // (dev1343) an answer box / a click area: only in a question
        if (it.type === 'ans' || it.type === 'area') {
          if (!v.ask) continue;
          var nm = (it.type === 'ans' ? 'Answer ' : 'Click area ') + (i + 1), aw = cbTidy(it.text || ''), af = cbTidy(it.fb || '');
          if (it.type === 'ans' && !aw) return { err: nm + ' has no words. Type some, or remove it (D)', at: 'words' };
          if ((aw + af).indexOf('|') >= 0) return { err: nm + ': the words cannot hold the | character', at: 'words' };
          if (/(^|\s)\/\/(\s|$)/.test(aw + ' ' + af)) return { err: nm + ': " // " cannot be in the words (it is what parts the answer from what is said)', at: 'words' };
          if (it.type === 'area' && /^\/\//.test(af)) return { err: nm + ': what is said cannot start with //', at: 'fb' };
        }
        parts.push(Z.word(it));
      }
      // (dev1319) its place, when dragged; a place alone is kept for a wait 0's "Spacebar or tap" line
      var mxy = v.msgX != null && v.msgY != null;
      if (mw || (mxy && !v.ask && !v.plays && parseFloat(v.dur) === 0))
        parts.push(Z.word({ type: 'msg', text: mw, size: v.msgSize || 100, x: mxy ? v.msgX : null, y: mxy ? v.msgY : null }));
      var tail = parts.map(function (p) { return ' | ' + p; }).join('');
      if (v.ask) return { lines: [cbFWord(v, v.f0) + ' quiz' + (v.once ? ' once' : '') + tail] };   // (dev1343) (dev1350)
      return { lines: [v.plays ? cbFWord(v, v.f0, v.f1) + ' textarrow' + tail : cbFWord(v, v.f0) + ' textarrow pause' + v.dur + tail] };
    }
  };
  // (dev1343) QUESTION: in the list its kind stays 'pause'.
  // (dev1344) Phil: an easier entry, and questions that can be used again. A
  // question is KEPT IN A QUESTION ROW (ltype q: the SHOW section's
  // "QUESTIONS KEPT IN A ROW OF THEIR OWN") and typed in a box over the
  // picture. (dev1350) The video's line says when it is asked and names it,
  // "f258 quiz 3307.4", and that line alone asks it (dev1346 to dev1348 the
  // question's own first line did). That first line still says the kind (m or
  // c) and which picture its box or click zone was drawn on. Its vals: qq
  // true, f0, fps, once / tries (said on the video's line; null = the
  // question's own), qrow (the question row), qn (its number there; '' = a new
  // one, numbered at its first write), text (its lines), extra (arrows and text
  // boxes the line carries as well), wrote (it is in the question row), lk (the
  // frame its first line was last in step with). A question with its answers
  // written out in the video's line keeps the TextArrow form.
  // (dev1351) …and never one after the video's last (it stands at its end)
  function cbFrIn(now, fps, tgt) { return String(Math.min(cbLastFr(tgt && tgt.dur ? tgt.dur() : 0, fps), +cbFrOf(now, fps))); }
  function cbQqIs(r) { return !!r && String(r.ltype || '').trim().toLowerCase() === 'q'; }
  // The video's frames a second, as far as V knows it (30 until it has asked)
  function cbFps() {
    if (cbStill()) return 30;   // (dev1354)
    var fs = typeof _vpFrameSec === 'function' ? _vpFrameSec() : 1 / 30;
    if (!(fs > 0 && fs < 1)) fs = 1 / 30;
    var f = Math.round(1000 / fs) / 1000;
    return Math.abs(f - Math.round(f)) < 0.005 ? Math.round(f) : f;
  }
  function cbFrSecs(fr, fps) { return String(Math.round((+fr + 0.5) / (fps > 1 ? fps : 30) * 10000) / 10000); }
  function cbFrOf(secs, fps) { return String(Math.max(0, Math.floor(secs * (fps > 1 ? fps : 30) + 0.01))); }
  // (dev1350) The questions a question row keeps for this video (their first
  // line names it) that no line of the video asks, also not a switched-off one:
  // the panel's list offers them. [{ ref, fr, fps, t0, q }]
  function cbLoose(S) {
    var Z = window._salPz, T = S && S.tgt, out = [], own = {};
    if (!S || S.mode !== 'v' || !Z || !Z.qq || !Z.qq.forRow || !T || !T.row || T.row.UID == null) return out;
    var idOf = function (ref) { return (ref.uid + '.' + ref.n).toLowerCase(); };
    docCmds(T.editor.state.doc).forEach(function (c) { if (c.ov && c.ov.ref) own[idOf(c.ov.ref)] = 1; });
    try {
      Z.qq.forRow(T.row.UID, true).forEach(function (k) {
        var id = idOf(k.ref);
        if (own[id]) return;
        own[id] = 1;   // (once, however many first lines it has for this row)
        var fps = k.frame && k.P && k.P.form === 2 ? Z.qq.fps(k.P.head) : cbFps();
        out.push({ still: cbStill(), ref: k.ref, fps: fps, t0: k.t0, fr: k.frame ? String(k.fr) : (k.t0 != null && isFinite(k.t0) ? cbFrOf(k.t0, fps) : ''), q: cbTidy((k.P && k.P.q) || '') });
      });
    } catch (e) { console.warn('[cb] questions not asked', e); }
    return out;
  }
  // (dev1355) The GENERAL questions of every question row that this row does
  // not ask and that are not offered above (loose): [{ ref, fr: '', q, … }],
  // in the order of the rows. One with no right answer yet is left out.
  function cbGeneral(S, loose) {
    var Z = window._salPz, T = S && S.tgt, out = [], own = {};
    if (!S || S.mode !== 'v' || !Z || !Z.qq || !Z.qq.gs || !T || !T.row) return out;
    var idOf = function (ref) { return (ref.uid + '.' + ref.n).toLowerCase(); };
    docCmds(T.editor.state.doc).forEach(function (c) { if (c.ov && c.ov.ref) own[idOf(c.ov.ref)] = 1; });
    (loose || []).forEach(function (k) { own[idOf(k.ref)] = 1; });
    (cbQqRows() || []).forEach(function (r) {
      if (!cbQqIs(r) || r.UID == null || typeof r.ftext !== 'string' || r.ftext.indexOf('[') < 0) return;
      try {
        Z.qq.sections(r.ftext).forEach(function (x) {
          var ref = { uid: String(r.UID), n: x.id }, id = idOf(ref), P;
          if (own[id]) return;
          own[id] = 1;
          P = Z.qq.parse(x.lines);
          if (!P.right || Z.qq.gs(P, r.UID) !== 'g') return;
          out.push({ still: cbStill(), ref: ref, fps: cbFps(), t0: null, fr: '', q: cbTidy(P.q || '') });
        });
      } catch (e) { console.warn('[cb] row ' + r.UID + ' not read', e); }
    });
    return out;
  }
  // One of those put into the video's text, at its frame (none said: the one on the screen).
  function cbLooseIn(k) {
    if (cbQFull(cb)) { cbToast('99 questions is the most one page takes', 2800); return; }   // (dev1354)
    var S = cb, ed = S.tgt.editor, v = { still: cbStill(), fps: k.fr !== '' ? k.fps : cbFps() }, f = k.fr !== '' ? k.fr : cbFrOf(S.tgt.now(), v.fps);
    if (S.lock) { cbToast('Nothing can be written from here: ' + S.lock, 2800); return; }
    var l = cbFWord(v, f) + ' quiz ' + k.ref.uid + '.' + k.ref.n;
    try { S.activePos = cbPlace(ed, null, [l], cbMid(v, f)); }
    catch (e) { cbBadWrite(S, e); return; }
    cbCommit('pause');
    cbListView();
    cbSaid('In the text now: ' + l, 2600);
  }
  // Where question n of row uid is asked: every line of every row that names
  // it → [{ uid, t0, off }]. Read the way the viewer reads them.
  function cbQqUses(uid, n) {
    var lc = function (s) { return String(s).toLowerCase(); }, ta = document.createElement('textarea'), out = [];
    (cbQqRows() || []).forEach(function (r) {
      if (!r || typeof r.ftext !== 'string' || lc(r.ftext).indexOf(lc(uid)) < 0 || !/ask|quiz/i.test(r.ftext)) return;
      ta.innerHTML = r.ftext.replace(/<br\s*\/?>|<\/?(?:p|div|h[1-6]|li|blockquote|pre)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ');
      window._salOvScan(ta.value.replace(/[^\S\n]+/g, ' ')).forEach(function (x) {
        if (x.ref && lc(x.ref.uid) === lc(uid) && lc(x.ref.n) === lc(n)) out.push({ uid: String(r.UID), t0: x.t0, off: x.off });
      });
    });
    return out;
  }
  // Every command of the row, as its text has them.
  function cbAll(S) { return docCmds(S.tgt.editor.state.doc); }
  function cbQqRows() {
    var rows = null;
    try { rows = typeof window.teMlRows === 'function' ? window.teMlRows() : (typeof data !== 'undefined' ? data : null); } catch (_) {}
    return Array.isArray(rows) ? rows : null;
  }
  // The question row a new question goes to: the one used last, else the first there is.
  function cbQqLast() {
    var u = '';
    try { u = localStorage.getItem('sal-co-qqrow') || ''; } catch (_) {}
    if (u && cbQqIs(rowInc(u))) return u;
    var rows = cbQqRows() || [];
    for (var i = 0; i < rows.length; i++) if (cbQqIs(rows[i]) && rows[i].UID != null) return String(rows[i].UID);
    return '';
  }
  // The lines of question n of row uid as the row has them, or null.
  function cbQqLines(uid, n) {
    var Z = window._salPz, r = uid ? rowInc(uid) : null;
    if (!Z || !Z.qq || !r || typeof r.ftext !== 'string' || !n) return null;
    var id = String(n).toLowerCase(), secs = Z.qq.sections(r.ftext);
    for (var i = 0; i < secs.length; i++) if (secs[i].id.toLowerCase() === id) return secs[i].lines.slice();
    return null;
  }
  // A question row made ready for writing (through a hidden editor of its
  // own, so its text comes out as Xe would write it): { row, api, holder,
  // base, lock } or { err }.
  function cbQqOpen(S, uid) {
    var X = window.XE2, r = uid ? rowInc(uid) : null, rows = cbQqRows();
    if (!uid) return { err: 'Type the number of the question row (a row whose ltype is q)' };
    if (!r) return { err: 'There is no row ' + uid };
    if (!cbQqIs(r)) return { err: 'Row ' + r.UID + ' is not a question row: its ltype has to be q' };
    if (S.tgt && r === S.tgt.row) return { err: 'That is this row itself' };
    if (!rows || rows.indexOf(r) < 0) return { err: 'Row ' + r.UID + ' is not a row of ml.json' };
    if (typeof _cMode !== 'undefined' && _cMode) return { err: 'The C screen is open. Close it first.' };
    if (!X || typeof X.createEditor !== 'function') return { err: 'The Xe editor did not load' };
    var holder = cbEl('div'), api, lost = null;
    holder.style.cssText = 'position:fixed;left:-99999px;top:0;width:600px;height:20px;overflow:hidden;visibility:hidden;';
    document.body.appendChild(holder);
    try { api = X.createEditor(holder, r.ftext || ''); }
    catch (e) { holder.remove(); return { err: 'Could not read row ' + r.UID }; }
    try { lost = typeof X._lossReport === 'function' ? X._lossReport(r.ftext || '', api.getFtext(), 'ftext') : null; } catch (_) {}
    return { row: r, api: api, holder: holder, base: r.ftext || '',
      lock: lost ? 'Row ' + r.UID + ' holds something the editor cannot keep (' + lost.join(', ') + '), so nothing is written to it. Open it in Xe to see.' : '' };
  }
  function cbQqNext(Q) {
    var Z = window._salPz, mx = 0;
    Z.qq.sections(Q.row.ftext || '').forEach(function (x) { if (/^\d+$/.test(x.id)) mx = Math.max(mx, +x.id); });
    mx++;
    while (cbQqUses(Q.row.UID, mx).length) mx++;   // (dev1350) a number some video still names is not given to another question
    return String(mx);
  }
  // The lines L as question [id] of the row: in place of what it holds, or a
  // new one at the end (a divider line before and after it). Only that
  // question's lines are touched. '' = done, else what went wrong.
  function cbQqPut(Q, id, L) {
    var Z = window._salPz, HEAD = Z.qq.head, row = Q.row;
    try {
      // changed somewhere else since it was read: read again, then put this one question in
      if ((row.ftext || '') !== Q.base) { Q.api.editor.commands.setContent(row.ftext || '', false); Q.base = row.ftext || ''; }
      var ed = Q.api.editor, st = ed.state, doc = st.doc, sch = st.schema, hrT = sch.nodes.horizontalRule, pT = sch.nodes.paragraph;
      if (!hrT || !pT) return 'The editor has no divider line to part the questions with';
      var para = function (t) { return pT.create(null, t ? sch.text(t) : null); };
      var X = cbQqBlocks(doc, id), B = X.B, hi = X.hi, j = X.j, lc = String(id).toLowerCase();
      var tr = st.tr, nodes = L.map(para);
      if (hi >= 0) {
        tr.replaceWith(B[hi].to, j > hi + 1 ? B[j - 1].to : B[hi].to, nodes);
      } else {
        if (Z.qq.sections(row.ftext || '').some(function (x) { return x.id.toLowerCase() === lc; }))
          return 'Question [' + id + '] of row ' + row.UID + ' is written in a way this box cannot change. Mend it in Xe: its number on a line of its own.';
        var e = B.length;
        while (e > 0 && B[e - 1].empty) e--;
        var add = [];
        if (e > 0 && !B[e - 1].hr) add.push(hrT.create());
        add.push(para('[' + id + ']'));
        add = add.concat(nodes);
        add.push(hrT.create());
        if (e === 0) { add.push(para('')); tr.replaceWith(0, doc.content.size, add); }
        else tr.replaceWith(B[e - 1].to, B[e - 1].to, add);
      }
      ed.view.dispatch(tr);
    } catch (err) {
      console.warn('[cb] question row write failed', err);
      return 'Could not write the question: ' + ((err && err.message) || err);
    }
    return cbQqSave(Q);
  }
  // (dev1348) The blocks of a question row's document, and where question [id]
  // is in them: hi = its number line (-1 = not there), j = the first block past it.
  function cbQqBlocks(doc, id) {
    var HEAD = window._salPz.qq.head, B = [], hi = -1, m, lc = String(id).toLowerCase(), j;
    doc.forEach(function (node, off) {
      // its lines, as the reader sees them (a line break, a list, a quote): num =
      // one of them starts a question, lead = the first one does
      var T = node.textBetween(0, node.content.size, '\n', function (n) { return n.type.name === 'hardBreak' ? '\n' : ' '; })
        .split('\n').map(function (t) { return t.replace(/\s+/g, ' ').trim(); }).filter(Boolean), inHr = false;
      node.descendants(function (n) { if (n.type.name === 'horizontalRule') inHr = true; });
      B.push({ from: off, to: off + node.nodeSize, hr: node.type.name === 'horizontalRule',
        text: node.isTextblock ? node.textContent.replace(/\s+/g, ' ').trim() : null,
        num: T.some(function (t) { return HEAD.test(t); }), lead: !!T.length && HEAD.test(T[0]), inHr: inHr,
        empty: node.type.name === 'paragraph' && !node.content.size });
    });
    for (var i = 0; i < B.length && hi < 0; i++) if (B[i].text != null && (m = HEAD.exec(B[i].text)) && m[1].toLowerCase() === lc) hi = i;
    j = hi + 1;
    while (hi >= 0 && j < B.length && !B[j].hr && !B[j].num && !B[j].inHr) j++;
    // the next question starts inside a block that also holds a line of this
    // one: they cannot be parted here, so nothing is written
    if (hi >= 0 && j < B.length && !B[j].hr && !B[j].lead) hi = -1;
    return { B: B, hi: hi, j: j };
  }
  // What the hidden editor holds now, kept in the question row and on disk.
  function cbQqSave(Q) {
    var row = Q.row, html = Q.api.getFtext();
    if (html === (row.ftext || '')) return '';
    row.ftext = html; Q.base = html;
    if (typeof isoNow === 'function') row.DateModified = isoNow();
    try { if (typeof window.save === 'function') window.save(); } catch (e2) { console.warn('[cb] save failed', e2); }
    var stale = false;
    try { stale = (typeof _mlStale !== 'undefined') && !!_mlStale; } catch (_) {}
    if (stale) cbToast('NOT ON DISK: another tab saved ml.json. Reload with Ctrl+R and do it again', 6000);
    return '';
  }
  KIND.ask = {
    name: 'Question: the video waits for an answer', stName: 'Question', stEg: 'f0000.01 quiz 3307.5 = question 5 of question row 3307, asked first on this page',   // (dev1354)
    stHelp: 'The question comes up as soon as the page is open; with several they come one after the other, in the order of their numbers, f0000.01, f0000.02 and so on (99 at most). This row’s text gets one line, "f0000.01 quiz 3307.5". The question itself lives in a question row (ltype q) and other rows can ask it too. It is typed in a box over the page (E, or a double-click on it), where letters alone on a line part the sections. Multiple choice: q the question, h a hint (may be left out), a the answers, one per line with * in front of the right one, e explanatory text. Click on the picture: bc before the click, ac after it.',
    eg: 'f258 quiz 3307.4 = question 4 of question row 3307, asked on frame 258',
    help: 'The video stops on the Start frame and waits for the viewer’s answer. This row’s text gets one line, "f258 quiz 3307.4": the frame, and which question. The question itself lives in a question row (ltype q) and can be asked by other videos too. It is typed in a box over the picture (E, or a double-click on it), where letters alone on a line part the sections. Multiple choice: q the question, h a hint (optional: the viewer gets a Hint button, key H), a the answers, one per line with * in front of the right one, "Answer // words" = what the viewer is told, e explanatory text shown after the right answer (optional). Click: bc the message before the click, ac up to three lines said when right / after a wrong click / when the tries are used up (optional). What stands after a letter’s ; is only a guide. A line starting with ; is a note. Its first line says the kind (m = multiple choice, c = click) and the picture its box or click zone was drawn on. The yellow frame (B) is the box the question and answers are fitted into; a click zone is a rectangle not seen until it is hit: drag them, their corners size them, the green dot turns a zone. A click: three wrong tries and the viewer is sent on; multiple choice: as many tries as they want (J = one try). Two questions on the same frame are asked one after the other. Playing the video (Space) goes on without an answer.',
    blank: function (tgt) {
      var now = tgt && tgt.now ? tgt.now() : null, ok = now != null && isFinite(now), fps = cbFpsHere(), f0 = ok ? cbFrOf(now, fps) : '';
      return cbTimes('pause', { qq: true, ask: true, f0: f0, fps: fps, dur: '0', plays: false, once: false, tries: null,
        still: cbStill(),   // (dev1354)
        qrow: cbQqLast(), qn: '', text: '', extra: [], wrote: false, zsel: 0, lk: f0 !== '' ? f0 + '/' + fps : '' });
    },
    read: function (c) {
      var x = c.ov, L = cbQqLines(x.ref.uid, x.ref.n), r = rowInc(x.ref.uid);
      var fps = x.nl ? x.fps : cbFpsHere(), f0 = String(x.nl ? x.f0 : window._salNl.frAt(x.t0, fps));
      return cbTimes('pause', { qq: true, ask: true, f0: f0, fps: fps, dur: '0', plays: false, once: !!x.once,
        still: !!x.still || cbStill(),   // (dev1354)
        tries: x.tries,   // (dev1348) triesN on this row's own line (null = not said)
        ord: x.ord || c.ordN || 0, ordF: f0 + '/' + fps,   // (dev1352) f3126.2: asked second on that frame
        qrow: r ? String(r.UID) : String(x.ref.uid), qn: String(x.ref.n), text: L ? L.join('\n') : '', wrote: !!L, had: true, zsel: 0, lk: f0 + '/' + fps,
        extra: (x.items || []).map(function (it) { var o = {}; for (var k in it) o[k] = it[k]; return o; }) });
    },
    // (dev1350) the line is made as soon as the question is in its row; warn =
    // what it still needs before a viewer is asked it
    make: function (v) {
      var Z = window._salPz;
      if (!Z || !Z.qq) return { err: 'The question command did not load', at: 'f0' };
      if (!cbDig(v.f0)) return { err: 'Start: the frame of the video, a whole number like 3126', at: 'f0' };
      if (!UID_TOK.test(v.qrow)) return { err: 'Kept in: the number of the question row (a row whose ltype is q)', at: 'qrow' };
      if (v.qn && !/^[A-Za-z0-9_-]+$/.test(v.qn)) return { err: 'Question: its number in that row, like 2 (empty = a new one)', at: 'qn' };
      var P = Z.qq.parse(String(v.text || '').split('\n')), w = '';
      if (!P.q && !P.items.length) w = 'No question yet: press E and type it';
      else if (!P.items.length) w = P.type === 'c' ? 'It has no click zone yet: H puts one on the picture' : 'It has no answers yet: under the letter a, one answer per line, * in front of the right one';
      else if (!P.right) w = 'No answer is marked right yet: put * in front of it';
      if (!v.qn || (!v.had && !cbQqLines(v.qrow, v.qn))) return { err: w || 'Not kept in the question row yet', at: w ? 'text' : 'qrow' };
      var on = v.ord && v.ordF === v.f0 + '/' + cbRate(v) ? v.ord : 0;   // (dev1352) moved to another frame: that one's numbers
      return { warn: w, lines: [window._salNl.number(cbFWord(v, v.f0), on) + ' quiz ' + v.qrow + '.' + v.qn + (v.once ? ' once' : (v.tries != null ? ' tries' + v.tries : ''))
        + (v.extra || []).map(function (it) { return ' | ' + Z.word(it); }).join('')] };
    }
  };
  var KIND_ORDER = ['ov', 'ovend', 'end', 'popup', 'var', 'popv', 'ovtxt', 'pause', 'ask'];

  // The text lines of an editor document, each with where it sits. from / to
  // are positions in the document; raw has exactly one character per position
  // (a picture or other non-text thing counts as "￼"), so a place in raw
  // is a place in the document. first / last = it starts / ends its paragraph.
  function docLines(doc) {
    var out = [];
    doc.descendants(function (node, pos) {
      if (!node.isTextblock) return true;
      var base = pos + 1, end = pos + node.nodeSize, raw = '', from = base, first = true;
      var cho = false, head = true;   // (dev1309) cho = the line starts with an underlined c: a choice
      var img = [];                   // (dev1310) the addresses of the pictures on the line
      node.forEach(function (ch, off) {
        if (ch.type.name === 'hardBreak') {
          out.push({ raw: raw, from: from, to: base + off, bpos: pos, bend: end, first: first, last: false, cho: cho, img: img });
          raw = ''; from = base + off + ch.nodeSize; first = false; cho = false; head = true; img = [];
        } else {
          if (head && ch.isText && ch.text.trim()) {
            head = false;
            cho = ch.text.trim().toLowerCase() === 'c' && ch.marks.some(function (m) { return m.type.name === 'underline'; });
          }
          if (ch.type.name === 'image' && ch.attrs && typeof ch.attrs.src === 'string' && ch.attrs.src) img.push(ch.attrs.src);
          raw += ch.isText ? ch.text : new Array(ch.nodeSize + 1).join('￼');
        }
      });
      out.push({ raw: raw, from: from, to: end - 1, bpos: pos, bend: end, first: first, last: true, cho: cho, img: img });
      return false;
    });
    return out;
  }
  // Every command in a document: { kind, i0, i1 (its lines), a, b (its place),
  // off (";" in front), whole (it is all of its line), text, t (for the time
  // order) } plus ov (an overlay, as ovScan read it), dup (a second popup or
  // second end choices: only the first counts), bad + why (it looks like a
  // command but the viewer does not understand it), noform (no form can mend it).
  function docCmds(doc) {
    var DL = docLines(doc), L = DL.map(function (d) {
      var t = cbNorm(d.raw);
      if (d.cho) t = t.replace(/^c\s*/i, '_c_ ');   // as lines() gives it to the viewer
      // (dev1310) …and a picture as its address. pic = the block holds a
      // picture (a named picture); hasImg = a pasted one, which no form can
      // write back; picOk = the picture an overlay line names is there.
      return d.img.length ? cbTidy(t + ' ' + d.img.join(' ')) : t;
    });
    var cmds = [], taken = {}, seen = {}, pics = picVars(L);
    var lead = function (d) { var n = d.raw.search(/[^\s￼]/); return n < 0 ? 0 : n; };
    scan(L).found.forEach(function (f) {
      for (var k = f.i0; k <= f.i1; k++) taken[k] = 1;
      // (dev1309) popv = the popup that shows a named text; var = a named text;
      // ovtxt = a named text shown at the end. f = what the reader made of it.
      var c = { kind: (f.kind === 'popup' && f.v) ? 'popv' : f.kind, f: f, i0: f.i0, i1: f.i1, off: f.off, whole: true, scanned: true,
        a: DL[f.i0].from + lead(DL[f.i0]), b: DL[f.i1].to, text: L.slice(f.i0, f.i1 + 1),
        t: f.kind === 'popup' ? -1 : (f.kind === 'var' ? 4.5e9 + f.i0 : (f.kind === 'ovtxt' ? 3e9 - f.v.fromEnd : 4e9)) };
      if (f.kind === 'var') {
        c.dup = f.dupName; c.idle = !f.used && !f.dupName;
        c.pic = !f.dupName && !!pics[f.name];
        for (var q = f.i0; q <= f.i1; q++) if (DL[q].img.length) c.hasImg = true;
      }
      else if (!f.off) {
        if (f.used) seen[f.kind] = true;
        else if (seen[f.kind]) c.dup = true;
        else { c.bad = true; c.why = f.why || (f.kind === 'popup' ? 'it holds no lines' : 'no button understood'); }
      }
      cmds.push(c);
    });
    DL.forEach(function (d, i) {
      var rawS = d.raw.replace(/￼/g, ' ');
      var hits = typeof window._salOvScan === 'function' ? window._salOvScan(rawS) : [];
      hits.forEach(function (x) {
        if (!taken[i]) taken[i] = 2;
        cmds.push({ kind: x.pause ? 'pause' : (x.fromEnd != null ? 'ovend' : 'ov'), i0: i, i1: i, off: x.off, ov: x,
          whole: !d.raw.slice(0, x.sidx).trim() && !d.raw.slice(x.idx + x.len).trim(),   // (dev1351) a picture in the line counts
          a: d.from + x.sidx, b: d.from + x.idx + x.len, text: [x.src],
          t: x.fromEnd != null ? 3e9 - x.fromEnd : x.t0 });
      });
    });
    // (dev1310) a named picture that an overlay line shows is in use
    var shown = {};
    cmds.forEach(function (c) {
      if (!c.ov || !c.ov.vname) return;
      c.picOk = !!pics[c.ov.vname];
      if (!c.off) shown[c.ov.vname] = 1;
    });
    cmds.forEach(function (c) { if (c.kind === 'var' && c.pic && shown[c.f.name]) c.idle = false; });
    cmds.pics = pics;
    L.forEach(function (l, i) {
      if (taken[i] || !l) return;
      var g = '', why = '', N = window._salNl ? window._salNl.split(l) : null;
      // (dev1350) a line of the one-line layout that was not read (a lock is one, but has no form)
      if (N) {
        if (N.type === 'lock' && window._salOvLock && window._salOvLock.re.test(l.replace(/^;\s*/, ''))) return;
        g = { popup: N.body.indexOf('(') >= 0 ? 'popup' : 'popv', choices: 'end', quiz: 'pause', textarrow: 'pause', lock: 'lock',
          overlay: N.when === 'end' ? (N.body.charAt(0) === '%' ? 'ovtxt' : 'ovend') : 'ov' }[N.type];
        why = g === 'popup' ? 'no line after it is just a )' : window._salNl.why(N);
      }
      else if (BAD_POP.test(l)) { g = 'popup'; why = 'no line after it ends with )]'; }
      else if (BAD_OVEND.test(l)) { g = 'ovend'; why = 'it needs a row number first'; }
      else if (BAD_END.test(l)) { g = 'end'; why = 'no button understood'; }
      else if (BAD_PAUSE.test(l)) { g = 'pause'; why = 'it needs a start, like (TextArrow 45.2 pause4) or (TextArrow 45.2-50)'; }
      else if (BAD_OV.test(l)) { g = 'ov'; why = 'it needs a from-to in seconds, and x y for its place'; }
      if (!g) return;
      cmds.push({ kind: g, bad: true, why: why, noform: g === 'popup' || g === 'lock', i0: i, i1: i, off: l.charAt(0) === ';',
        whole: true, a: DL[i].from + lead(DL[i]), b: DL[i].to, text: [l], t: 5e9 + i });
    });
    return cmds;
  }
  function cbSame(a, b) {
    return !!a && !!b && a.kind === b.kind && a.i0 === b.i0 && a.i1 === b.i1 && a.a === b.a && a.b === b.b
      && a.text.join('\n') === b.text.join('\n');
  }
  // The same command in the document as it is now, or null if the text moved.
  function cbFind(ed, c) {
    var cs = docCmds(ed.state.doc);
    for (var i = 0; i < cs.length; i++) if (cbSame(cs[i], c)) return cs[i];
    return null;
  }
  // The command the editor's cursor is on, if any.
  function cbAtCursor(ed) {
    var doc = ed.state.doc, pos = ed.state.selection.from, DL = docLines(doc);
    var cs = docCmds(doc).filter(function (c) {
      return !c.noform && !c.hasImg && pos >= DL[c.i0].from && pos <= DL[c.i1].to;
    });
    return cs.filter(function (c) { return pos >= c.a && pos <= c.b; })[0] || cs[0] || null;
  }

  // (dev1309) A line written as "_c_ words" goes in as an underlined c and the words.
  function cbText(sch, t) {
    if (!t) return [];
    var m = /^_c_\s*(.*)$/i.exec(t), u = sch.marks && sch.marks.underline;
    if (!m || !u) return [sch.text(t)];
    return [sch.text('c', [u.create()]), sch.text(' ' + m[1])];
  }
  function cbParas(sch, L) {
    return L.map(function (t) { return sch.nodes.paragraph.create(null, cbText(sch, t)); });
  }
  function cbInline(sch, L) {
    var out = [], hb = sch.nodes.hardBreak;
    L.forEach(function (t, i) {
      if (i && hb) out.push(hb.create());
      out = out.concat(cbText(sch, t));
    });
    return out;
  }
  // The whole paragraphs a command fills, when it fills them exactly:
  // { from, to, all (they are everything their parent holds) }, else null.
  function cbBlockSpan(doc, DL, c) {
    if (!c.whole) return null;
    var a = DL[c.i0], b = DL[c.i1];
    if (!a || !b || !a.first || !b.last) return null;
    var $a = doc.resolve(a.bpos), $b = doc.resolve(b.bpos);
    if ($a.depth !== $b.depth || $a.start() !== $b.start()) return null;
    for (var i = c.i0; i <= c.i1; i++) {
      var n = doc.nodeAt(DL[i].bpos);
      if (!n || n.type.name !== 'paragraph') return null;
    }
    return { from: a.bpos, to: b.bend, all: ($b.index() - $a.index() + 1) >= $a.parent.childCount };
  }
  // (dev1352) QUESTIONS ON ONE FRAME (Phil: "f3126.1, f3126.2 … the order the
  // quiz questions were presented"). cs = commands → the sets of two or more
  // that share a frame, each in asking order; c.ordN = its number there (0 = alone).
  function cbSpots(cs) {
    var by = {}, out = [];
    cs.forEach(function (c) {
      c.ordN = 0;
      if (c.bad || c.off || !c.ov || !c.ov.nl || !c.ov.ask || c.ov.t1 != null) return;
      var k = c.ov.f0 + '/' + c.ov.fps;
      (by[k] = by[k] || []).push(c);
    });
    Object.keys(by).forEach(function (k) {
      if (by[k].length < 2) { if (by[k][0].ov.still) by[k][0].ordN = 1; return; }   // (dev1354) f0000.01 also when it is the only one
      var A = window._salNl.order(by[k].sort(function (a, b) { return a.a - b.a; }), function (c) { return c.ov.ord || 0; });
      A.forEach(function (c, i) { c.ordN = i + 1; });
      out.push(A);
    });
    return out;
  }
  // The numbers written into the lines: .1 .2 … where questions share a frame,
  // none on one that stands alone. → where the place `at` is afterwards.
  function cbRenum(ed, at) {
    var doc = ed.state.doc, cut = cbCutAt(doc), tr = ed.state.tr, n = 0;
    var cs = docCmds(doc).filter(function (c) { return cut < 0 || c.a < cut; });
    cbSpots(cs);
    cs.filter(function (c) { return c.ov && c.ov.nl && c.ov.ask && !c.off && !c.bad && (c.ov.ord || 0) !== c.ordN; })
      .sort(function (a, b) { return b.a - a.a; })
      .forEach(function (c) {
        var m = /^(f\s?\d+)(\.\d{1,2})?/i.exec(doc.textBetween(c.a, Math.min(c.b, c.a + 16), '', '￼'));
        if (!m) return;
        var p = c.a + m[1].length, q = p + (m[2] || '').length;
        if (c.ordN) tr.insertText(c.ov.still ? window._salNl.nn(c.ordN) : '.' + c.ordN, p, q); else tr.delete(p, q);
        n++;
      });
    if (n) ed.view.dispatch(tr);
    return n && at != null ? tr.mapping.map(at, -1) : at;
  }
  // The questions of one frame asked in the order A (the same commands as they
  // stand in the text): their lines change places, numbers and all.
  function cbReorder(A) {
    var S = cb, ed = S.tgt.editor, doc = ed.state.doc, tr = ed.state.tr;
    if (S.lock) { cbToast('Nothing can be written from here: ' + S.lock, 2800); return; }
    var now = A.map(function (c) { return cbFind(ed, c); });
    if (now.some(function (c) { return !c; })) { cbListView(); cbToast('The text changed underneath. Try again', 2600); return; }
    var L = now.map(function (c, i) { return window._salNl.number(doc.textBetween(c.a, c.b, '', ' '), i + 1); });
    var at = now.slice().sort(function (a, b) { return a.a - b.a; });
    for (var i = at.length - 1; i >= 0; i--) tr.insertText(L[i], at[i].a, at[i].b);
    ed.view.dispatch(tr);
    cbCommit('ov');
    cbListView();
    cbSaid('Order changed: ' + now.map(function (c) { return c.ov.ref ? c.ov.ref.uid + '.' + c.ov.ref.n : 'the question'; }).join(', then ') + '. Ctrl+Z = back', 3200);
  }
  // (dev1351) A note in the line of command c ({ … }, or what follows " ;") stays in it.
  function cbNotes(c, L) {
    if (!c || L.length !== 1 || !(/^(ov|ovend|popv|ovtxt)$/.test(c.kind) || (c.ov && c.ov.ref))) return L;
    var t = String(c.text[0] || '').replace(/^\s*;\s*/, ''), m = /\s;.*$/.exec(t), end = m ? m[0] : '';
    var add = ((m ? t.slice(0, m.index) : t).match(/\{[^{}]*\}/g) || []).map(function (x) { return ' ' + x; });
    if (end) add.push(end);
    add = add.filter(function (x) { return L[0].indexOf(x.trim()) < 0; });
    return add.length ? [L[0] + add.join('')] : L;
  }
  // The lines L in place of command c; or, c = null, as a new command at `at`.
  // → where it starts, when that is not where c did.
  function cbPut(ed, c, L, at) {
    var st = ed.state, sch = st.schema, tr = st.tr;
    if (c) {
      L = cbNotes(c, L);
      if (c.off) L = [';' + L[0]].concat(L.slice(1));   // it stays switched off
      // (dev1351) an older command that shares its line with words or another
      // command: the new one is only read on a line of its own, so it gets one
      if (!c.whole && c.i0 === c.i1 && L.length === 1 && window._salNl && window._salNl.split(L[0])) {
        var e0 = st.doc.resolve(c.a).after();
        tr.insert(e0, cbParas(sch, L));
        tr.delete(c.a, c.b);
        ed.view.dispatch(tr.scrollIntoView());
        return e0 - (c.b - c.a);
      }
      var bs = (L.length > 1 || c.i1 > c.i0) ? cbBlockSpan(st.doc, docLines(st.doc), c) : null;
      if (bs) tr.replaceWith(bs.from, bs.to, cbParas(sch, L));
      else if (L.length === 1) tr.insertText(L[0], c.a, c.b);
      else tr.replaceWith(c.a, c.b, cbInline(sch, L));
    } else tr.replaceWith(at.from, at.to, cbParas(sch, L));
    ed.view.dispatch(tr.scrollIntoView());
  }
  function cbDrop(ed, c) {
    var st = ed.state, tr = st.tr, bs = cbBlockSpan(st.doc, docLines(st.doc), c);
    if (bs && bs.all) tr.replaceWith(bs.from, bs.to, st.schema.nodes.paragraph.create());
    else if (bs) tr.delete(bs.from, bs.to);
    else tr.delete(c.a, c.b);
    ed.view.dispatch(tr);
  }
  // ";" in front switches a command off; taking it away switches it on again.
  function cbFlip(ed, c) {
    var st = ed.state, tr = st.tr;
    if (c.off) {
      var txt = st.doc.textBetween(c.a, Math.min(c.b, c.a + 12), '', '￼'), n = 1;
      if (txt.charAt(0) !== ';') return false;
      while (/\s/.test(txt.charAt(n))) n++;
      tr.delete(c.a, c.a + n);
    } else tr.insertText(';', c.a);
    ed.view.dispatch(tr);
    return true;
  }
  // Where a new command goes. Xe: under the line the cursor is on (an empty
  // line is taken over). V: under the last command the row already has.
  function cbXeAt(ed) {
    var st = ed.state, $f = st.selection.$from;
    for (var d = $f.depth; d >= 1; d--) {
      var n = $f.node(d);
      if (!n.isTextblock) continue;
      if (n.type.name === 'paragraph' && !n.content.size) return { from: $f.before(d), to: $f.after(d) };
      return { from: $f.after(d), to: $f.after(d) };
    }
    return { from: st.doc.content.size, to: st.doc.content.size };
  }
  // (dev1350) …and by its time t (cbTOf; null = it has none): after the command
  // that comes before it in time, so the text stays a list in time order.
  function cbVAt(ed, t) {
    var doc = ed.state.doc, DL = docLines(doc), end = -1, cut = cbCutAt(doc), prev = null, next = null;
    if (t != null) {
      cbTimed(doc).forEach(function (c) {
        if (c.t <= t) { if (!prev || c.t >= prev.t) prev = c; }
        else if (!next || c.t < next.t) next = c;
      });
      if (prev) return { from: DL[prev.i1].bend, to: DL[prev.i1].bend };
      if (next) return { from: DL[next.i0].bpos, to: DL[next.i0].bpos };
    }
    docCmds(doc).forEach(function (c) { if (!c.bad && DL[c.i1] && (cut < 0 || c.a < cut)) end = Math.max(end, DL[c.i1].bend); });
    if (end >= 0) return { from: end, to: end };
    if (cut >= 0) return { from: cut, to: cut };
    var only = doc.childCount === 1 ? doc.firstChild : null;
    if (only && only.type.name === 'paragraph' && !only.content.size) return { from: 0, to: doc.content.size };
    return { from: doc.content.size, to: doc.content.size };
  }
  // where a cut line is (what stands under it is not read), or -1
  function cbCutAt(doc) {
    var cut = -1;
    doc.descendants(function (node, off) { if (cut < 0 && node.attrs && node.attrs.below) cut = off; return cut < 0; });
    return cut;
  }
  // the commands that have a time, in the order they stand in the text
  function cbTimed(doc) {
    var cut = cbCutAt(doc);
    return docCmds(doc).filter(function (c) { return !c.bad && c.kind !== 'var' && (cut < 0 || c.a < cut); })
      .sort(function (a, b) { return a.a - b.a; });
  }
  // (dev1350) THE WRITE: the lines L in place of command c, or as a new one
  // (c null) by its time t. A command whose new time puts it out of the order
  // of its neighbours moves to where it belongs. → where it now starts.
  function cbPlace(ed, c, L, t) {
    var w, n;
    if (c) {
      // (dev1351) same time = same place: what lies on top is in the text's order
      var A = t == null || Math.abs(t - c.t) < 0.02 || !c.whole || c.i0 !== c.i1 || L.length !== 1 ? [] : cbTimed(ed.state.doc), i = -1, p, q;
      A.forEach(function (x, k) { if (cbSame(x, c)) i = k; });
      p = A[i - 1]; q = A[i + 1];
      if (i < 0 || ((!p || p.t <= t) && (!q || t <= q.t)) || !cbBlockSpan(ed.state.doc, docLines(ed.state.doc), c)) { return cbPut(ed, c, L, null) || c.a; }
      L = cbNotes(c, L);
      if (c.off) L = [';' + L[0]];   // it stays switched off
      cbDrop(ed, c);
    }
    try { w = cbVAt(ed, t); cbPut(ed, null, L, w); }
    catch (_) { n = ed.state.doc.content.size; w = { from: n, to: n }; cbPut(ed, null, L, w); }
    return w.from;
  }
  // A write that failed half-way: the panel's hidden copy goes back to what the row holds.
  function cbBadWrite(S, e) {
    console.warn('[cb] write failed', e);
    if (S.mode === 'v') { try { S.api.editor.commands.setContent(S.base, false); } catch (_) {} }
    cbToast('Could not write the line: ' + ((e && e.message) || e), 3000);
  }

  function cbCss() {
    if (document.getElementById('salCbCss')) return;
    var s = document.createElement('style');
    s.id = 'salCbCss';
    s.textContent =
      '.sal-cb{font-family:system-ui,Segoe UI,Arial,sans-serif;font-size:14px;line-height:1.4;color:#e8ecf4;' +
      'background:#141a26;border:1px solid #4a6fa5;box-sizing:border-box;text-align:left}' +
      '.sal-cb *{box-sizing:border-box}' +
      '.sal-cb-float{position:fixed;left:50%;top:84px;transform:translateX(-50%);z-index:35500;width:min(600px,94vw);' +
      'max-height:calc(100vh - 110px);overflow:auto;border-radius:10px;box-shadow:0 10px 40px rgba(0,0,0,.7);padding:12px 14px}' +
      '.sal-cb-panel{position:absolute;top:0;right:0;bottom:0;width:380px;z-index:70;overflow:auto;border-width:0 0 0 2px;padding:10px 12px}' +
      // (dev1347) the Add card: at the top, and it stays there when the panel is
      // scrolled (top:-10px = the panel's own padding, which would show above it)
      '.sal-cb-top{position:sticky;top:-10px;z-index:5;display:flex;flex-direction:column;gap:7px;margin:-10px -12px 8px;padding:7px 12px 8px;' +
      'background:#141a26;border-bottom:1px solid #33425c}' +
      // (dev1348) the tabs, and the two cards under them
      '.sal-cb-tabs{display:flex;gap:4px;border-bottom:2px solid #4a6fa5}' +
      '.sal-cb-tab{padding:3px 11px 2px;border:1px solid #33425c;border-bottom:0;border-radius:7px 7px 0 0;background:#1a2231;color:#b8c6da;' +
      'cursor:pointer;user-select:none;white-space:nowrap}' +
      '.sal-cb-tab:hover{border-color:#ffe98a;color:#fff}' +
      '.sal-cb-tab.on{background:#4a6fa5;border-color:#4a6fa5;color:#fff;font-weight:600}' +
      '.sal-cb-tab.lock{margin-left:auto}' +
      '.sal-cb-tab.lock.on{background:#b45309;border-color:#b45309}' +
      '.sal-cb-acts{display:flex;flex-wrap:wrap;gap:6px}' +
      '.sal-cb-acts .sal-cb-btn{padding-right:8px;gap:5px;font-size:13.5px}' +
      '.sal-cb-btn.del{background:#4c1d1d;border-color:#f87171}' +
      '.sal-cb-btn.see{background:#1e3a5f;border-color:#60a5fa}' +   // (dev1352) Go
      '.sal-cb-btn.see.on{background:#ffe98a;border-color:#ffe98a;color:#151b28;font-weight:600}' +
      '.sal-cb-seen{color:#ffe98a}' +
      '.sal-cb-item{user-select:none;-webkit-user-select:none}' +
      '.sal-cb-item.held{background:#1e3a5f;border-color:#60a5fa;cursor:grabbing}' +
      '.sal-cb-which{color:#fecaca;font-weight:600}' +
      '.sal-cb.delpick .sal-cb-item:hover{background:#4c1d1d;border-color:#f87171}' +
      // (dev1348) DIRECTIONS are out of sight until the ? button (or the ? key) asks for them
      '.sal-cb:not(.help) .sal-cb-dir,.sal-cb-qbox:not(.help) .sal-cb-dir{display:none!important}' +
      '.sal-cb-q{margin-left:auto;align-self:flex-start;margin-top:1px;flex:none;width:19px;height:19px;border:1px solid #6b7c96;border-radius:50%;text-align:center;' +
      'cursor:pointer;user-select:none;color:#c9d5e6;font:600 12px/17px system-ui,Segoe UI,Arial,sans-serif}' +
      '.sal-cb-q:hover{border-color:#ffe98a;color:#ffe98a}' +
      '.help .sal-cb-q{background:#ffe98a;border-color:#ffe98a;color:#141a26}' +
      '.sal-cb-q+.sal-cb-x{margin-left:0}' +
      '.sal-cb-h{display:flex;align-items:baseline;gap:8px;margin:0 0 6px;font-weight:600;font-size:15px;color:#ffe98a}' +
      '.sal-cb-h span{font-weight:400;color:#9fb0c8;font-size:12px}' +
      '.sal-cb-x{margin-left:auto;cursor:pointer;color:#9fb0c8;padding:0 4px}' +
      '.sal-cb-item{display:flex;gap:8px;align-items:baseline;padding:5px 6px;border-radius:6px;cursor:pointer;border:1px solid transparent}' +
      '.sal-cb-item:hover{background:#1f2a3d;border-color:#4a6fa5}' +
      '.sal-cb-key{flex:none;display:inline-block;min-width:1.6em;text-align:center;padding:0 .4em;border:1px solid #6b7c96;' +
      'border-bottom-width:2px;border-radius:4px;background:#243044;color:#fff;font:600 12px/1.5 ui-monospace,Consolas,monospace}' +
      '.sal-cb-when{flex:none;min-width:6.4em;color:#8fd0ff;font:12px/1.6 ui-monospace,Consolas,monospace}' +
      '.sal-cb-when.go{text-decoration:underline dotted}' +
      '.sal-cb-what{flex:1;min-width:0;overflow-wrap:anywhere}' +
      '.sal-cb-what small{display:block;color:#9fb0c8;font-size:12px}' +
      '.sal-cb-off{opacity:.55}' +
      '.sal-cb-warn,.sal-cb-what small.sal-cb-warn{color:#ffb86b}' +
      '.sal-cb-row{display:flex;align-items:center;gap:8px;margin:7px 0;flex-wrap:wrap}' +
      '.sal-cb-row>label{flex:none;width:4.6em;color:#9fb0c8}' +
      '.sal-cb input,.sal-cb textarea{background:#0b0f17;color:#fff;border:1px solid #4a6fa5;border-radius:5px;padding:4px 7px;' +
      'font:14px/1.35 ui-monospace,Consolas,monospace;outline:none}' +
      '.sal-cb input:focus,.sal-cb textarea:focus{border-color:#ffe98a}' +
      '.sal-cb textarea{width:100%;resize:vertical}' +
      '.sal-cb-note{color:#9fb0c8;font-size:12px;margin:3px 0}' +
      '.sal-cb-chip,.sal-cb-btn{display:inline-flex;align-items:center;gap:6px;padding:3px 10px 3px 4px;border:1px solid #4a6fa5;' +
      'cursor:pointer;user-select:none;background:#1a2231}' +
      '.sal-cb-chip{border-radius:14px}' +
      '.sal-cb-chip.on{background:#2563eb;border-color:#93c5fd;color:#fff}' +
      '.sal-cb-btn{border-radius:6px;background:#243044;border-color:#6b7c96}' +
      '.sal-cb-btn:hover,.sal-cb-chip:hover{border-color:#ffe98a}' +
      '.sal-cb-btn.go{background:#14532d;border-color:#4ade80}' +
      '.sal-cb-line{margin:8px 0 4px;padding:6px 8px;border-radius:6px;background:#0b0f17;border:1px dashed #4a6fa5;' +
      'font:13px/1.45 ui-monospace,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere;color:#c9f7c2}' +
      '.sal-cb-err{color:#ff8a8a;min-height:1.3em;margin:4px 0}' +
      '.sal-cb-mini{display:grid;grid-template-columns:repeat(5,18px);grid-template-rows:repeat(5,12px);gap:2px}' +
      '.sal-cb-mini div{background:#243044;border:1px solid #4a6fa5;cursor:pointer}' +
      '.sal-cb-mini div.on{background:#ffe98a;border-color:#fff}' +
      '.sal-cb-pick{position:absolute;inset:0;z-index:61;display:grid;grid-template-columns:repeat(5,1fr);' +
      'grid-template-rows:repeat(5,1fr);pointer-events:none}' +
      '.sal-cb-pick div{pointer-events:auto;cursor:crosshair;border:1px dashed rgba(255,255,255,.35);color:rgba(255,255,255,.75);' +
      'font:600 13px/1 ui-monospace,Consolas,monospace;padding:4px;text-shadow:0 0 3px #000,0 0 3px #000}' +
      '.sal-cb-pick div:hover{background:rgba(255,233,138,.14)}' +
      '.sal-cb-pick div.on{border:2px solid #ffe98a;background:rgba(255,233,138,.18);color:#ffe98a}' +
      // (dev1322) the frame over an overlay on the picture, dragged to place it
      // (the small Location screen of dev1310 is gone)
      '.sal-cb-ovd{position:absolute;box-sizing:border-box;pointer-events:auto;cursor:move;touch-action:none;user-select:none;' +
      'border:2px dashed #ffe98a;box-shadow:0 0 0 1px rgba(0,0,0,.65)}' +
      '.sal-cb-ovd:hover{background:rgba(255,233,138,.12)}' +
      // (dev1311) the Pause form: the picked one in its list, and its drawing on the picture
      '.sal-cb-item.sal-cb-sel{background:#1f2a3d;border-color:#ffe98a}' +
      '.sal-cb-pz{position:absolute;inset:0;z-index:62;pointer-events:none}' +
      '.sal-cb-pzbox{transition:none}' +
      '.sal-cb-pzbox .sal-pz-text{pointer-events:auto;cursor:move;user-select:none;touch-action:none}' +
      '.sal-cb-pzbox .sal-pz-msg{pointer-events:auto;cursor:move;user-select:none;touch-action:none}' +   // (dev1319)
      '.sal-cb-pzbox .sal-pz-text.sal-cb-pzsel{outline:2px dashed #ffe98a;outline-offset:2px}' +
      '.sal-cb-sw{display:inline-block;width:.9em;height:.9em;margin-left:.45em;border-radius:.2em;border:1px solid rgba(255,255,255,.5);vertical-align:-.1em}' +   // (dev1330) a colour card's colour
      '.sal-cb-pzbox g{cursor:move;touch-action:none}' +
      '.sal-cb-pzh{position:absolute;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;pointer-events:auto;' +
      'cursor:crosshair;touch-action:none;background:#ffe98a;border:2px solid #000;box-shadow:0 0 0 1px #fff}' +
      '.sal-cb-pzh.tail{background:#fff}' +
      // (dev1343) a question's answers in the builder: dragged like a text box;
      // a click area shows as a dashed oval (green = right, red = wrong)
      '.sal-cb-pzbox .sal-pz-ans{cursor:move;touch-action:none}' +
      '.sal-cb-pzbox .sal-pz-ans.right{border-color:#22c55e}' +
      '.sal-cb-pzbox .sal-pz-ans.wrong{border-color:#ef4444}' +
      '.sal-cb-pzbox .sal-pz-ans.sal-cb-pzsel{outline:2px dashed #ffe98a;outline-offset:2px}' +
      '.sal-cb-pzbox .sal-pz-area{pointer-events:auto;cursor:move;touch-action:none;border:2px dashed #ef4444;background:rgba(239,68,68,.12)}' +
      '.sal-cb-pzbox .sal-pz-area.right{border-color:#22c55e;background:rgba(34,197,94,.14)}' +
      '.sal-cb-pzbox .sal-pz-area.sal-cb-pzsel{box-shadow:0 0 0 2px #ffe98a}' +
      // (dev1344) a kept question: the text box over the picture, the handle that
      // turns a click zone, the question and answers taking a double-click
      '.sal-cb-qback{position:absolute;inset:0;z-index:7;pointer-events:auto;background:rgba(0,0,0,.3)}' +
      '.sal-cb-qbox{position:absolute;z-index:8;display:flex;flex-direction:column;gap:8px;pointer-events:auto;box-sizing:border-box;' +
      'padding:10px 12px;background:#101826;border:2px solid #ffe98a;border-radius:10px;box-shadow:0 10px 40px rgba(0,0,0,.75);' +
      'color:#c9d5e6;font:13px/1.4 system-ui,Segoe UI,Arial,sans-serif}' +
      '.sal-cb-qbox b{color:#ffe98a;font-weight:600}' +
      '.sal-cb-qbox textarea{flex:1;min-height:0;width:100%;box-sizing:border-box;resize:none;background:#0b111c;color:#fff;' +
      'border:1px solid #33425c;border-radius:6px;padding:10px 12px;font:18px/1.5 system-ui,Segoe UI,Arial,sans-serif;outline:none}' +
      '.sal-cb-qbox textarea:focus{border-color:#ffe98a}' +
      '.sal-cb-pzh.rot{background:#4ade80;margin-left:12px;cursor:grab}' +
      '.sal-cb-pzbox .sal-pz-q{pointer-events:auto}' +
      // (dev1346) the box a question and its answers are fitted into: its edge shows, over them, to be dragged
      '.sal-cb-pzbox .sal-pz-qbox{pointer-events:auto;cursor:move;touch-action:none;z-index:3;border:2px dashed #ffe98a;background:rgba(255,233,138,.05);border-radius:.25em}' +
      '.sal-cb-pzbox.qq .sal-pz-q,.sal-cb-pzbox.qq .sal-pz-ans,.sal-cb-pzbox.qq .sal-pz-msg{cursor:text}' +
      '.sal-cb-qsum{margin:4px 0 6px;padding:6px 8px;border:1px solid #33425c;border-radius:6px;background:#0f1724;cursor:text}' +
      '.sal-cb-qsum .q{color:#fff;font-weight:600;margin-bottom:3px;white-space:pre-wrap}' +
      '.sal-cb-qsum .ok{color:#86efac}.sal-cb-qsum .no{color:#fca5a5}' +
      // (dev1325) the sheet of recently opened rows (C in an overlay form)
      '.sal-cb-recit{display:flex;gap:9px;align-items:flex-start;padding:5px;margin:2px 0;border-radius:6px;cursor:pointer;border:1px solid transparent}' +
      '.sal-cb-recit:hover{background:#1f2a3d;border-color:#ffe98a}' +
      '.sal-cb-recit.on{border-color:#4ade80}' +
      '.sal-cb-recth{flex:none;width:128px;height:72px;background:#000;border-radius:4px;overflow:hidden;display:flex;' +
      'align-items:center;justify-content:center;color:#6b7c96;font-size:11px;text-align:center}' +
      '.sal-cb-recth img,.sal-cb-recth video{width:100%;height:100%;object-fit:contain;display:block;pointer-events:none}' +
      '.sal-cb-rectx{flex:1;min-width:0;font-size:13px;line-height:1.3}' +
      '.sal-cb-rectop{display:flex;align-items:center;gap:6px;flex-wrap:wrap;color:#9fb0c8;font-size:12px}' +
      '.sal-cb-rectop b{color:#ffe98a;font-weight:600;font-size:13px}' +
      '.sal-cb-rectt{margin-top:2px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow-wrap:anywhere}' +
      '.sal-cb-rectx small{display:block;color:#9fb0c8;font-size:11.5px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}' +
      // (dev1328) A / S / D / F filter bar; a text row's "thumbnail" = its first words
      '.sal-cb-recf{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 4px}' +
      '.sal-cb-rectxt{display:block;width:100%;height:100%;box-sizing:border-box;padding:4px 6px;background:#f4f1e8;color:#222;' +
      'font:10.5px/1.25 Georgia,serif;overflow:hidden;text-align:left}';
    document.head.appendChild(s);
  }
  function cbEl(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function cbCap(k) { return cbEl('span', 'sal-cb-key', k); }
  // (dev1348) a line of DIRECTIONS (Phil: "explanations at top take up too much
  // space, small help button for it → for all these directions in CO"): shown
  // only while the ? button is on. What is wrong, and how things stand, is
  // never one of these.
  function cbDir(text, tag) { return cbEl(tag || 'div', 'sal-cb-note sal-cb-dir', text); }
  function cbHelp() {
    var S = cb;
    if (!S) return;
    S.help = !S.help;
    [S.wrap, S.rec && S.rec.el, S.qbox].forEach(function (el) { if (el) el.classList.toggle('help', S.help); });
  }
  function cbHelpBtn(byKey) {
    var q = cbEl('div', 'sal-cb-q', '?');
    q.setAttribute('role', 'button');
    q.title = 'Directions: show or hide' + (byKey === false ? '' : ' (key ?)');
    q.addEventListener('mousedown', function (e) { e.preventDefault(); });   // a box that is being typed in keeps the keyboard
    q.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); cbHelp(); });
    return q;
  }
  function cbBtn(key, text, fn, cls) {
    var b = cbEl('div', 'sal-cb-btn' + (cls ? ' ' + cls : ''));   // a div: it must never hold the focus Space acts on
    b.setAttribute('role', 'button');
    if (key) b.appendChild(cbCap(key));
    b.appendChild(document.createTextNode(text));
    b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); fn(); });
    return b;
  }
  function cbRowName(r) {
    var s = r.VidTitle || r.ttxt || '';
    if (!s) { var m = /([^\/?#]+)(?:[?#].*)?$/.exec(String(r.link || '')); s = m ? m[1] : ''; }
    if (!s && r.ftext) s = lines(r.ftext).filter(Boolean)[0] || '';
    s = String(s);
    return s.length > 46 ? s.slice(0, 45) + '…' : s;
  }
  function cbWhen(c) {
    if (c.bad) return '?';
    if (c.kind === 'popup' || c.kind === 'popv') return 'start';
    if (c.kind === 'var') return 'variable ' + c.f.name;   // (dev1317)
    // (dev1350) as the line says it: f321-602, f258, end-99 (an older line: its seconds)
    if (c.kind === 'ovtxt' && c.f.v.when) return c.f.v.when;
    if (c.ov && c.ov.nl) return (c.ov.ask ? window._salNl.number(c.ov.when, c.ordN || 0) : c.ov.when) + (   // (dev1352) f3126.2
      c.kind === 'pause' && c.ov.t1 == null ? (c.ov.ask ? ' ?' : ' ⏸') : '');
    if (c.kind === 'ovtxt') return 'last ' + c.f.v.fromEnd + ' s';
    if (c.kind === 'end') return 'at the end';
    if (c.kind === 'ovend') return 'last ' + c.ov.fromEnd + ' s';
    if (c.kind === 'pause') {   // (dev1311) (dev1316) a TextArrow that plays on shows its from-to
      if (c.ov.t1 != null) return c.ov.ts ? c.ov.ts[0] + '–' + c.ov.ts[1] : cbT(c.ov.t0) + '–' + cbT(c.ov.t1);
      return (c.ov.ts ? c.ov.ts[0] : cbT(c.ov.t0)) + (c.ov.ask ? ' ?' : ' ⏸');   // (dev1343) a question
    }
    return c.ov.ts ? c.ov.ts[0] + '–' + c.ov.ts[1] : cbT(c.ov.t0) + '–' + cbT(c.ov.t1);
  }
  function cbWhat(c) {
    if (c.bad) return c.text[0];
    if (c.kind === 'popup') {
      var pv = KIND.popup.read(c), n = pv.text.split('\n').filter(Boolean).length;
      return 'Opening popup, ' + n + ' line' + (n === 1 ? '' : 's') + (pv.pos !== 'center' ? ', ' + pv.pos : '');
    }
    if (c.kind === 'popv') return 'Opening popup: variable ' + c.f.v.vname + (c.f.v.pos !== 'center' ? ', ' + c.f.v.pos : '');
    if (c.kind === 'ovtxt') return 'Variable ' + c.f.v.vname + (c.f.v.alpha ? ', ' + c.f.v.alpha + ' see-through' : '');
    if (c.kind === 'var') {
      var vl = c.text.slice(1, -1).filter(Boolean), vc = vl.filter(function (x) { return CH_RE.test(x); }).length;
      // (dev1310) a block that holds a picture; its words, if any, are counted without it
      var vw = c.pic ? vl.filter(function (x) { return !!picSplit(note(x)).text; }).length : vl.length;
      if (c.pic && !vw) return 'Variable ' + c.f.name + ': a picture';
      return 'Variable ' + c.f.name + ': ' + vw + ' line' + (vw === 1 ? '' : 's')
        + (vc ? ', ' + vc + ' choice' + (vc === 1 ? '' : 's') : '') + (c.pic ? ', a picture' : '');
    }
    if (c.kind === 'end') return 'Choices: ' + KIND.end.read(c).text.split('\n').join(' · ');
    if (c.kind === 'pause') {                    // (dev1311)
      var na = c.ov.items.filter(function (q) { return q.type === 'arrow'; }).length;
      var nt = c.ov.items.filter(function (q) { return q.type === 'text'; }).length;
      if (c.ov.ref) {                            // (dev1344) kept in a question row
        var qf = cbQqFind(c);
        return 'Question ' + c.ov.ref.uid + '.' + c.ov.ref.n
          + (qf ? ' ' + window._salPz.qq.gs(qf.P, c.ov.ref.uid).toUpperCase() : '')   // (dev1355) G general, S specific
          + (qf ? (qf.P.nAns ? ' · ' + qf.P.nAns + ' answer' + (qf.P.nAns === 1 ? '' : 's') : '') + (qf.P.nZone ? ' · ' + qf.P.nZone + ' click zone' + (qf.P.nZone === 1 ? '' : 's') : '') : '')
          + (c.ov.once || (c.ov.tries == null && qf && qf.P.tries === 1) ? ' · one try' : '');
      }
      if (c.ov.ask) {                            // (dev1343)
        var nb = c.ov.items.filter(function (q) { return q.type === 'ans'; }).length, nc = c.ov.items.filter(function (q) { return q.type === 'area'; }).length;
        return 'Question' + (nb ? ' · ' + nb + ' answer' + (nb === 1 ? '' : 's') : '') + (nc ? ' · ' + nc + ' click area' + (nc === 1 ? '' : 's') : '')
          + (c.ov.once ? ' · one try' : '') + (na ? ' · ' + na + ' arrow' + (na === 1 ? '' : 's') : '');
      }
      return 'TextArrow' + (c.ov.still ? '' : ', ') + (c.ov.still ? '' : c.ov.t1 != null ? 'video plays on' : (c.ov.dur === 0 ? 'waits for the viewer'   // (dev1318)
        : 'waits ' + (Math.round(c.ov.dur * 100) / 100) + ' s'))
        + (na ? ' · ' + na + ' arrow' + (na === 1 ? '' : 's') : '') + (nt ? ' · ' + nt + ' text box' + (nt === 1 ? '' : 'es') : '')
        + (c.ov.msg ? ' · a message' : '');
    }
    var x = c.ov, a = [x.vname ? 'picture ' + x.vname : 'row ' + x.uid];
    // (dev1316) where it is: x y, or (an older line) its cell
    if (x.x != null) a.push('at ' + cbPct(x.x) + ', ' + cbPct(x.y));   // (dev1310)
    else a.push(x.cell === 'full' ? 'whole picture' : 'cell ' + x.cell + (x.free ? '-' : ''));
    var sp = Math.round((x.scale || 1) * 100);
    if (sp !== 100) a.push(sp === 200 ? 'double' : (sp === 300 ? 'triple' : sp + '%'));
    if (x.to) a.push('ends at ' + cbPct(x.to.x) + ', ' + cbPct(x.to.y) + ' ' + Math.round(x.to.scale * 100) + '%'   // (dev1322)
      + (Math.round(x.to.alpha || 0) !== Math.round(x.alpha || 0) ? ' ' + Math.round(x.to.alpha || 0) + '% transparent' : ''));   // (dev1323)
    if (x.alpha > 0) a.push(Math.round(x.alpha) + '% transparent');
    if (x.fade != null && cbFadeNum(x.fade) !== CB_FADE) a.push(cbFadeNum(x.fade) ? 'fade ' + cbFadeNum(x.fade) + ' s' : 'no fade');   // (dev1311)
    if (!x.sound) a.push('muted');
    if (x.noloop) a.push('once');
    return a.join(' · ');
  }
  // (dev1350) the question a command names, as it is read in this row at that frame
  function cbQqFind(c) {
    var Z = window._salPz, r = cb && cb.tgt && cb.tgt.row;
    return Z && Z.qq ? Z.qq.find(c.ov.ref, r && r.UID != null ? r.UID : undefined, c.ov.t0) : null;
  }
  // …and, when its click zone (or its box) was drawn on another picture than
  // the one it is asked on, which one that was: "frame 258 of row 3305". '' = this one.
  function cbDrawnOn(h, uid, t0) {
    var QA = window._salPz && window._salPz.qq, s = h && QA ? QA.secs(h) : null;
    if (!h || !h.rect) return '';
    var same = String(h.uid).toLowerCase() === String(uid == null ? '' : uid).toLowerCase();
    if (same && (s == null || t0 == null || Math.abs(s - t0) < 0.05)) return '';
    if (h.frame && h.ts === '0000') s = null;   // (dev1354) a picture or a page has no frame to name
    return (s == null ? '' : (h.frame ? 'frame ' + h.ts : h.ts + ' s') + (same ? '' : ' of ')) + (same ? '' : 'row ' + h.uid);
  }
  // What the list says under a command: the row it shows, or what is wrong.
  function cbSub(c) {
    if (c.bad) return { text: 'Not understood: ' + c.why, warn: true };
    if (c.off) return { text: 'switched off', warn: false };
    // (dev1354) a command of a video in the text of a picture or a page
    if (cbStill() && c.kind !== 'var' && !(c.ov && c.ov.still)) return { text: 'Only a video acts on this line' + (cbFitsHere(c.kind) ? ': open it and change something, and it is written with f0000' : ''), warn: true };
    if (c.dup) return { text: 'Ignored: only the first one counts', warn: true };
    if (c.idle) return { text: c.pic ? 'not shown: no line names it' : 'not shown: no popup or end line names it', warn: false };
    if (c.kind === 'pause' && c.ov.ref) {   // (dev1344) the question itself, or that it is not there
      var qf = cbQqFind(c);
      if (!qf) return { text: 'Row ' + c.ov.ref.uid + ' has no question [' + c.ov.ref.n + '] with a right answer: ' + (cbStill() ? 'it is not asked' : 'the video plays on'), warn: true };
      // (dev1350) a click zone drawn on another picture may be in the wrong place here
      var qd = qf.P.form === 2 && qf.P.type === 'c' && cb ? cbDrawnOn(qf.P.head, cb.tgt.row && cb.tgt.row.UID, c.ov.t0) : '';
      if (qd) return { text: 'its click zone was drawn on ' + qd + ': open it and look', warn: true };
      var qw = cbTidy(qf.P.q || '');
      // (dev1355) a specific question that names another row, not this one
      var qu = cb && cb.tgt.row ? String(cb.tgt.row.UID).toLowerCase() : '';
      if (qu && window._salPz.qq.gs(qf.P, c.ov.ref.uid) === 's' && qf.P.form === 2 && !qf.P.heads.some(function (h) { return String(h.uid).toLowerCase() === qu; }))
        return { text: 'made for row ' + qf.P.head.uid + ': ' + (qw.length > 46 ? qw.slice(0, 45) + '…' : qw), warn: true };
      return qw ? { text: qw.length > 46 ? qw.slice(0, 45) + '…' : qw, warn: false } : null;
    }
    if (c.kind === 'pause') {   // (dev1311) the words of its first text box
      var tb = c.ov.items.filter(function (q) { return q.type === 'text'; })[0];
      return tb ? { text: tb.text.length > 46 ? tb.text.slice(0, 45) + '…' : tb.text, warn: false } : null;
    }
    if (c.ov && c.ov.vname) {   // (dev1310) it shows a picture kept in this text
      return c.picOk ? { text: 'the picture named ' + c.ov.vname + ', in this text', warn: false }
        : { text: 'There is no picture named ' + c.ov.vname + ' in this text', warn: true };
    }
    if (c.ov) {
      var r = rowOf(c.ov.uid);
      return r ? { text: cbRowName(r), warn: false } : { text: 'There is no row ' + c.ov.uid, warn: true };
    }
    return null;
  }
  function cbVals(kind, cmd, tgt) {
    // (dev1350) a question's line that was not understood: the question's form
    var K = KIND[kind], v = (kind === 'pause' && cmd && cmd.bad && cbIsQuiz(cmd) ? KIND.ask : K).blank(tgt);
    if (!cmd) return v;
    try {
      if (cmd.ov || cmd.scanned) return K.read(cmd);
      // (dev1350) …with what could be read of it
      var N = window._salNl ? window._salNl.split(cmd.text[0]) : null, m;
      if (N) {
        if (N.when !== 'start') v.fps = N.fps;
        // (dev1351) only its frames are wrong (one alone, or the wrong way
        // round): the rest is read, and the frames stay as they were typed
        if (N.f0 != null && (N.type === 'overlay' || N.type === 'textarrow') && (N.f1 == null || N.f1 < N.f0)) {
          var f9 = N.f1 != null ? N.f1 : N.f0 + Math.round(5 * N.fps) - 1;
          var hit = window._salOvScan('f' + Math.min(N.f0, f9) + '-' + Math.max(N.f0, f9) + (N.fps !== 30 ? '/' + N.fps : '') + ' ' + N.type + ' ' + N.body)[0];
          if (hit) {
            var v9 = K.read({ kind: kind, off: cmd.off, ov: hit, text: [hit.src] });
            v9.f0 = String(N.f0); v9.f1 = String(f9);
            return cbTimes(kind, v9);
          }
        }
        if (N.f0 != null && 'f0' in v) { v.f0 = String(N.f0); if ('f1' in v) v.f1 = String(N.f1 != null ? N.f1 : N.f0 + Math.round(5 * N.fps)); if (N.type === 'textarrow') v.plays = N.f1 != null; }
        if (N.fe != null && 'fe' in v) v.fe = String(N.fe);
        if ('uid' in v && (m = /^\[?\s*(?:UID\s*)?(\d[\w-]*|%\s*[a-z]\w*\s*%)/i.exec(N.body))) v.uid = m[1];
        if ('name' in v && (m = /%\s*([a-z]\w*)\s*%/i.exec(N.body) || /^%?\s*([a-z]\w*)/i.exec(N.body))) v.name = m[1].toLowerCase();
        if (kind === 'end') v.text = N.body.split(',').map(cbTidy).filter(Boolean).join('\n') || v.text;
        if (v.qq) { if ((m = /(\d[\w-]*)(?:\s*\.\s*([\w-]+))?/.exec(N.body))) { v.qrow = m[1]; v.qn = m[2] || ''; } v.lk = v.f0 + '/' + v.fps; }
        return cbTimes(kind, v);
      }
      var g = kind === 'ov' ? BAD_OV.exec(cmd.text[0]) : null;
      if (g) {
        v.uid = g[1];
        var at = cbCellAt(g[2].replace('-', ''));   // (dev1316) the cell's corner as the Location
        if (at) { v.x = cbPct(at.x); v.y = cbPct(at.y); }
      }
    } catch (_) {}
    return v;
  }

  // (dev1317) The first variable (named text or picture) of this name in the
  // text, or null.
  function cbVarOf(name) {
    var S = cb, n = String(name || '').toLowerCase();
    if (!S || !n) return null;
    return docCmds(S.tgt.editor.state.doc).filter(function (x) { return x.kind === 'var' && !x.dup && x.f.name === n; })[0] || null;
  }
  // (dev1317) G in a popup form: the video to its first frame with the popup
  // up as the form has it now (its variables go along). The row's own popup
  // goes back when the form is left (cbPopBack), unless it was written.
  // (dev1348) stay = the video is left where it is
  function cbPopGo(stay) {
    var S = cb, T = S && S.tgt;
    if (!S || S.mode !== 'v' || typeof T.vcShow !== 'function') return;
    var r = KIND[S.kind].make(S.vals);
    if (r.err) { S.err = true; cbPaint(); return; }
    var P = function (l) { return '<p>' + cbEsc(l) + '</p>'; }, html = '';
    docCmds(T.editor.state.doc).forEach(function (c) {
      if (c.kind === 'var' && !c.off && !c.dup) html += c.text.map(P).join('');
    });
    html += r.lines.map(P).join('');
    var fake = Object.create(T.row);
    fake.ftext = html;
    if (!stay) T.seek(0);
    try { T.vcShow(fake, false); S.vcFake = true; } catch (e) { console.warn('[cb] popup preview failed', e); }
  }
  function cbPopBack(S) {
    if (!S || !S.vcFake) return;
    S.vcFake = false;
    var T = S.tgt, vd = T.vid;
    if (!vd || !vd.isConnected || typeof T.vcShow !== 'function') return;
    // the opening box again only while the video still stands at its start
    try { T.vcShow(null, !(vd.paused && vd.currentTime < 0.05)); } catch (_) {}
  }
  // (dev1317) X / C / V in the list: cut / copy / paste (after the command the
  // mouse is on). The copy is kept while the page is up, so it can go into
  // another row too.
  var cbClip = null;
  // (dev1354) The copy as it is written here. On a picture or a text page its
  // frames become f0000 (and it travels nowhere); one copied there gets the
  // frame the video stands on (five seconds for what shows from-to). null = it
  // cannot be used here.
  function cbPasteAs(clip) {
    var NL = window._salNl, st = cbStill(), N = clip.lines.length === 1 && NL ? NL.split(clip.lines[0]) : null, b, k, f, r;
    if (clip.kind === 'var') return clip.lines;
    if (st === !!(N && N.still)) return clip.lines;
    if (!N || !/^(overlay|textarrow|quiz)$/.test(N.type) || N.when === 'end') return null;
    b = N.body;
    if (st) {
      if (N.type === 'overlay' && (k = /\sto(?=\s)/i.exec(b))) b = b.slice(0, k.index);
      if (N.type === 'textarrow') b = b.replace(/^pause\s*\d*(?:\.\d+)?\s*/i, '');
      return [(N.off ? ';' : '') + 'f0000 ' + N.type + ' ' + b];
    }
    r = cbFps(); f = +cbFrIn(cb.tgt.now(), r, cb.tgt);
    return [(N.off ? ';' : '') + cbFWord({ fps: r }, f, N.type === 'quiz' ? null : f + Math.round(5 * r) - 1) + ' ' + N.type + ' ' + b];
  }
  function cbCopy(cut) {
    var S = cb;
    if (!S || S.view !== 'list') return;
    var c = S.active && cbFind(S.tgt.editor, S.active);
    if (!c) { cbToast('Point the mouse at a command first', 2200); return; }
    if (c.hasImg) { cbToast('Variable ' + c.f.name + ' holds a pasted picture: copy it in the Xe editor', 3200); return; }
    if (cut && S.lock) { cbToast('Nothing can be written from here: ' + S.lock, 2800); return; }
    var L = c.text.slice();
    if (c.off && L[0].charAt(0) !== ';') L[0] = ';' + L[0];   // it stays switched off
    cbClip = { lines: L, kind: c.kind, what: c.bad ? L[0] : cbWhat(c), t: c.bad || c.kind === 'var' ? null : c.t };
    if (!cut) { cbToast('Copied: ' + cbClip.what + '. V pastes it after the one the mouse is on', 2600); return; }
    try { cbDrop(S.tgt.editor, c); }
    catch (e) { cbToast('Could not cut it: ' + ((e && e.message) || e), 3000); return; }
    S.active = null;
    cbCommit(c.kind);
    cbListView();
    cbSaid('Cut: ' + cbClip.what + '. V puts it back after the one the mouse is on', 2600);
  }
  function cbPaste() {
    var S = cb;
    if (!S || S.view !== 'list') return;
    if (S.lock) { cbToast('Nothing can be written from here: ' + S.lock, 2800); return; }
    if (!cbClip) { cbToast('Nothing copied yet: C copies the command the mouse is on, X cuts it', 2600); return; }
    var ed = S.tgt.editor, c = S.active && cbFind(ed, S.active), at;
    var L = cbPasteAs(cbClip);   // (dev1354) from a video to a page without frames, and the other way
    if (!L) { cbToast('That one is for a video only', 2600); return; }
    if (cbQFull(S) && /\bquiz\b/i.test(L[0])) { cbToast('99 questions is the most one page takes', 2800); return; }
    if (c) { var e0 = docLines(ed.state.doc)[c.i1].bend; at = { from: e0, to: e0 }; }
    else at = cbVAt(ed, cbClip.t);   // (dev1350) no mouse on one: by its time
    try { cbPut(ed, null, L, at); }
    catch (e1) {
      var n = ed.state.doc.content.size;
      at = { from: n, to: n };
      try { cbPut(ed, null, L, at); }
      catch (e2) { cbToast('Could not paste it: ' + ((e2 && e2.message) || e2), 3000); return; }
    }
    S.activePos = at.from;   // the pasted one is the one the list marks
    cbCommit(cbClip.kind);
    // (dev1348) a tab that would hide it gives way to All
    var pc = null;
    docCmds(ed.state.doc).forEach(function (x) { if (x.a >= at.from && (!pc || x.a < pc.a)) pc = x; });
    if (pc && !cbInTab(pc)) cbTab = 'all';
    cbListView();
  }

  // (dev1348) THE TABS at the top of the panel (Phil): All, Overlay (everything
  // but the questions), Quiz (the questions). The one picked says which
  // commands the list shows, and so which ones the numbers, the wheel and the
  // playing video go through. It stays while the page is open.
  var cbTab = 'all';
  function cbIsQuiz(c) {
    return !!c && (c.kind === 'ask' || (c.kind === 'pause' && (c.ov ? !!c.ov.ask : /^;?\s*(?:\(\s*(?:ask|quiz)\b|(?:f\s?\d|start\b|end\b)[^|]*?\squiz\b)/i.test((c.text && c.text[0]) || ''))));
  }
  function cbInTab(c) { return cbTab === 'all' || (cbTab === 'quiz') === cbIsQuiz(c); }
  // the commands of the tab, in time order
  function cbShown(S) {
    var cs = cbAll(S);
    cbSpots(cs);   // (dev1352) questions on one frame: as they are asked
    return cs.filter(cbInTab).sort(function (a, b) { return a.t - b.t || (a.ordN || 0) - (b.ordN || 0); });
  }
  function cbTabGo(id) {
    var S = cb;
    if (!S || S.mode !== 'v') return;
    if (cbTab !== id) S.listTop = 0;
    if (S.view === 'list' && cbTab !== id) S.wrap.scrollTop = 0;
    cbTab = id;
    cbListView();
  }
  // THE LOCK (fourth tab): "overlay" = viewers, on 8080 and on slam.com, see
  // everything but the questions; "quiz" = they see the questions alone; "" =
  // no lock. It is this row's, a line in its ftext: start lock overlay.
  function cbLockOf(S) { var K = window._salOvLock; return K && S && S.tgt.row ? K.of(S.tgt.row.ftext) : ''; }
  function cbLockHides(c, lk) { return !!lk && (lk === 'quiz') !== cbIsQuiz(c); }
  // The picture made again after a write that may change the popup or the end
  // choices: the opening box comes back only while the video stands at its start.
  function cbRemountAll(S) {
    var T = S.tgt, vd = T.vid;
    try { if (typeof T.remount === 'function') T.remount(typeof T.vcShow === 'function' ? 'ov' : 'all'); } catch (_) {}
    try { if (typeof T.vcShow === 'function') T.vcShow(null, !(vd && vd.paused && vd.currentTime < 0.05)); } catch (_) {}
  }
  // The Lock tab: on Overlay or Quiz it locks the row to that one; pressed
  // again (or on All) it takes the lock off.
  function cbLockGo() {
    var S = cb, K = window._salOvLock;
    if (!S || S.mode !== 'v' || !K) return;
    if (S.lock) { cbToast('Nothing can be written from here: ' + S.lock, 2800); return; }
    if (S.view !== 'list') cbListView();   // a change still waiting in a form is written first
    var lk = cbLockOf(S), want = cbTab === 'all' || cbTab === lk ? '' : cbTab;
    if (!lk && !want) { cbToast('Pick the Overlay or the Quiz tab first: Lock then shows viewers only that kind', 3400); return; }
    var ed = S.tgt.editor, n = S.undo.length;
    try {
      // the lines there are (a switched-off one, with its ;, is left alone), from the last one up
      // and those under a cut line too: what is there is not read
      var DL = docLines(ed.state.doc), at = [], cut = cbCutAt(ed.state.doc);
      DL.forEach(function (d, i) { if ((cut < 0 || d.from < cut) && K.re.test(cbNorm(d.raw))) at.push(i); });
      for (var i = at.length - 1; i >= (want ? 1 : 0); i--) {
        var d = DL[at[i]];
        cbDrop(ed, { i0: at[i], i1: at[i], a: d.from, b: d.to, whole: true });
      }
      if (want && at.length) ed.view.dispatch(ed.state.tr.insertText(K.line(want), DL[at[0]].from, DL[at[0]].to));
      else if (want) {
        cbPut(ed, null, [K.line(want)], cbVAt(ed, -2));   // (dev1350) in front of the first command
      }
    } catch (e) {
      console.warn('[cb] lock failed', e);
      try { S.api.editor.commands.setContent(S.base, false); } catch (_) {}
      cbToast('Could not write the lock: ' + ((e && e.message) || e), 3400);
      return;
    }
    cbCommit('ov');
    if (S.undo.length === n) { cbListView(); return; }   // not written: cbCommit said why
    cbRemountAll(S);
    cbListView();
    if (cbLockOf(S) !== want) cbToast('The lock line is in the text, but it stands where it is not read. Look in Xe', 4500);
    else cbSaid(want ? 'Locked: only ' + (want === 'quiz' ? 'the questions show' : 'overlays show, no questions') + ', here and on slam.com' : 'Lock off: everything shows', 3000);
  }

  var cb = null;   // the builder that is up: { mode: 'xe' | 'v', tgt, wrap, view: 'list' | 'pick' | 'form', … }
  function cbPaint() { if (cb) cb.paint.forEach(function (f) { f(); }); }
  // V: while an overlay is being filled in, the picture shows the row's other
  // overlay lines plus the one in the form. line = null puts the saved lines back.
  function cbPreview(line) {
    var S = cb, T = S && S.tgt;
    if (!S || S.mode !== 'v' || typeof window.salOvMount !== 'function') return;
    if (line == null) {
      S.pvShape = '';
      // (dev1346) qqDirty: a question's words were changed, so the viewer reads them again
      if (!S.pv && !S.qqDirty) return;
      S.pv = false; S.pvLine = null; S.qqDirty = false;
      try { window.salOvMount(T.host, T.vid, T.row); } catch (_) {}
      return;
    }
    if (S.pvLine === line) return;
    S.pvLine = line; S.pv = true;
    var cs = docCmds(T.editor.state.doc), pics = cs.pics || {};
    cbSpots(cs);   // (dev1352) with the numbers of those that share a frame
    var html = cs
      .filter(function (c) { return c.ov && !c.off && !cbSame(c, S.cmd); })
      .map(function (c) { return '<p>' + cbEsc(c.ordN ? window._salNl.number(c.ov.src, c.ordN) : c.ov.src) + '</p>'; }).join('');
    // (dev1310) the named pictures go along, each as a block with its address
    // (the lines may name them); pv = the line being built, so it can be moved
    // and sized on the picture without being put in again (_salOvTweak)
    Object.keys(pics).forEach(function (n) { html += '<p>[' + n + '</p><p>' + cbEsc(pics[n]) + '</p><p>]</p>'; });
    // (dev1346) qqUid = this row, for which of a question's first lines counts
    // (dev1348) with the row's lock, unless it would hide the one in the form
    var lk = cbLockOf(S);
    if (lk && !cbLockHides(S.cmd || { kind: S.kind, text: [line] }, lk)) html += '<p>' + window._salOvLock.line(lk) + '</p>';
    try { window.salOvMount(T.host, T.vid, { ftext: html + '<p>' + cbEsc(line) + '</p>', pv: line, qqUid: T.row.UID }); } catch (_) {}
  }
  function cbPreviewSoon() {
    var S = cb;
    if (!S || S.mode !== 'v' || (S.kind !== 'ov' && S.kind !== 'ovend' && S.kind !== 'pause')) return;
    // (dev1323) a form the playing video opened (cbFollow): the row's own
    // picture is right as it is. Putting it in again would start its clips
    // over and end a TextArrow's wait, so nothing until a change is made.
    if (S.pvKeep != null) {
      var pk = S.made && S.made.lines ? S.made.lines.join('\n') : '';
      if (pk === S.pvKeep) return;
      S.pvKeep = null;
    }
    clearTimeout(S.pvT);
    var ok = !!(S.made && S.made.lines) && !(S.cmd && S.cmd.off);
    // (dev1316) a TextArrow: the viewer gets the line being built too, so it
    // shows while the video plays (the form draws its own copy while it stands
    // still). Put in again only once the mouse or the typing has stopped.
    if (S.kind === 'pause') {
      S.pvT = setTimeout(function () {
        if (cb !== S || S.view !== 'form' || S.kind !== 'pause') return;
        if (S.made && S.made.lines && !(S.cmd && S.cmd.off)) cbPreview(S.made.lines[0]);
      }, 300);
      return;
    }
    // (dev1310) only the place, the size or the transparency changed: the
    // picture that is up follows at once
    if (ok && S.pv && S.pvShape && S.pvLine !== S.made.lines[0] && typeof window._salOvTweak === 'function') {
      var shape = cbShape(S.kind, S.vals), live = false;
      try { live = shape === S.pvShape && window._salOvTweak(cbLive(S.vals)); } catch (_) {}
      if (live) { S.pvLine = S.made.lines[0]; return; }
    }
    S.pvT = setTimeout(function () {
      if (cb !== S || S.view !== 'form') return;
      if (S.made && S.made.lines && !(S.cmd && S.cmd.off)) {
        cbPreview(S.made.lines[0]);
        S.pvShape = cbShape(S.kind, S.vals);
      }
    }, S.pvFast ? 0 : 300);   // pvFast: the mouse is doing it (Location, a wheel), no typing to wait out
  }
  function cbClose() {
    var S = cb;
    if (!S) return;
    var qf = false;                                                                    // (dev1344) a question's words still waiting
    if (S.qqFlush && S.view === 'form') { try { qf = !!S.qqFlush(); } catch (_) {} }
    if (S.aw && (S.aw.t || qf) && S.view === 'form') { try { cbAutoWrite(); } catch (_) {} }   // (dev1321)
    if (S.aw) clearTimeout(S.aw.t);
    clearTimeout(S.pvT);
    if (S.press) cbHoldEnd(true);   // (dev1352)
    cbSeeEnd(S);
    if (S.mode === 'v' && (S.pv || S.qqDirty) && S.tgt.vid.isConnected) cbPreview(null);   // (dev1346) qqDirty
    cbPopBack(S);   // (dev1317)
    cb = null;
    cancelAnimationFrame(S.raf);
    S.off.forEach(function (f) { try { f(); } catch (_) {} });
    if (S.pick) S.pick.remove();
    cbRecentOff(S);   // (dev1325)
    if (S.pzOff) { try { S.pzOff(); } catch (_) {} S.pzOff = null; S.pzTick = null; }   // (dev1311)
    S.qbox = null; S.qboxClose = null; S.qqFlush = null;   // (dev1344)
    S.wrap.remove();
    if (S.mode === 'v') {
      if (S.content) S.content.style.right = S.contentRight;
      try { S.api.editor.destroy(); } catch (_) {}
      if (S.holder) S.holder.remove();
      // T behind the viewer still shows the old ftext of this row
      if (S.wrote) setTimeout(function () { try { if (typeof window.render === 'function') window.render(); } catch (_) {} }, 60);
      if (typeof S.tgt.onClose === 'function') { try { S.tgt.onClose(); } catch (_) {} }   // (dev1354)
    } else {
      try { if (!S.tgt.editor.isDestroyed) S.tgt.editor.commands.focus(); } catch (_) {}
    }
  }
  function cbReset(view) {
    var S = cb;
    var qf = false;                                                                    // (dev1344) a question's words still waiting
    if (S.qqFlush && S.view === 'form') { try { qf = !!S.qqFlush(); } catch (_) {} }
    if (S.aw && (S.aw.t || qf) && S.view === 'form') { try { cbAutoWrite(); } catch (_) {} }   // (dev1321) a change still waiting
    if (S.aw) clearTimeout(S.aw.t);
    S.aw = null; S.go = null; S.goAt = null; S.goLast = undefined;
    S.goEnd = null; S.goEndLast = undefined;   // (dev1330)
    if (S.view === 'list' && S.wrap) S.listTop = S.wrap.scrollTop;   // (dev1329) where the list was scrolled to
    if (S.press) cbHoldEnd(true);   // (dev1352)
    cbSeeEnd(S);
    S.see = null; S.goBtn = null; S.seeEl = null;
    S.view = view; S.keys = {}; S.paint = []; S.focusMap = {}; S.names = {};
    S.kind = ''; S.cmd = null; S.vals = null; S.made = null; S.err = false;
    S.nowEl = null; S.nowTxt = ''; S.moveCell = null; S.onDelete = null; S.list = null;
    S.moveLoc = null; S.pics = null; S.pvFast = false;   // (dev1310)
    S.pvKeep = null;                                     // (dev1323)
    cbRecentOff(S);                                      // (dev1325)
    if (S.pzOff) { try { S.pzOff(); } catch (_) {} }     // (dev1311) the Pause form's drawing on the picture
    S.pzOff = null; S.pzTick = null;
    S.qbox = null; S.qboxClose = null; S.qqFlush = null; S.lkGo = null;   // (dev1344) (dev1351) lkGo
    S.capTick = null;                                                      // (dev1347)
    S.delPick = false; S.topEl = null; S.wrap.classList.remove('delpick');   // (dev1348)
    if (S.pick) { S.pick.remove(); S.pick = null; }
    clearTimeout(S.pvT);
    cbPreview(null);
    cbPopBack(S);   // (dev1317)
    S.wrap.textContent = '';
  }
  function cbHead(title, sub, num) {
    var h = cbEl('div', 'sal-cb-h');
    if (num) { var nc = cbCap(String(num)); nc.style.marginRight = '.45em'; h.appendChild(nc); }   // (dev1320)
    h.appendChild(document.createTextNode(title));
    if (sub) h.appendChild(cbEl('span', '', sub));
    h.appendChild(cbHelpBtn());   // (dev1348)
    var x = cbEl('div', 'sal-cb-x', '✕');
    x.title = 'Close';
    x.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); cbClose(); });
    h.appendChild(x);
    return h;
  }
  // (dev1347) ADD AT THE TOP of the panel (Phil), over the list and over every
  // form, and it stays there when the panel is scrolled. Its key is A; in the
  // TextArrow form A is "add an arrow", so there it is Shift+A (which works
  // everywhere). Leaving a form this way is like Esc: what was typed is kept.
  function cbTopBar() {
    var S = cb;
    if (S.mode !== 'v') return;
    var d = S.topEl = cbEl('div', 'sal-cb-top'), b = cbBtn('A', 'AddCommand', cbAdd, 'go'), cap = b.firstChild;
    // (dev1348) the tabs, with DeleteCommand beside AddCommand under them
    var tabs = cbEl('div', 'sal-cb-tabs'), acts = cbEl('div', 'sal-cb-acts'), lk = cbLockOf(S);
    var tab = function (text, on, title, fn) {
      var t = cbEl('div', 'sal-cb-tab' + (on ? ' on' : ''), text);
      t.setAttribute('role', 'button');
      t.title = title;
      t.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); fn(); });
      tabs.appendChild(t);
      return t;
    };
    tab('All', cbTab === 'all', 'Every command of this row', function () { cbTabGo('all'); });
    tab('Overlay', cbTab === 'overlay', 'Everything but the questions', function () { cbTabGo('overlay'); });
    tab('Quiz', cbTab === 'quiz', 'The questions', function () { cbTabGo('quiz'); });
    tab(lk ? '🔒 ' + (lk === 'quiz' ? 'Quiz only' : 'Overlay only') : '🔓 Lock', !!lk,
      lk ? 'Viewers (8080 and slam.com) see only ' + (lk === 'quiz' ? 'the questions' : 'the overlays, no questions') + '. Click: ' + (cbTab === 'all' || cbTab === lk ? 'lock off' : 'lock to ' + cbTab + ' instead')
        : 'On the Overlay or the Quiz tab: viewers (8080 and slam.com) then see only that kind', cbLockGo).classList.add('lock');
    acts.appendChild(b);
    acts.appendChild(cbBtn('Del', 'DeleteCommand', function () { cbDelete(false); }, 'del'));
    // (dev1352) GO: one place and one key for every kind (Phil), here at the top
    S.goBtn = null;
    if (S.view === 'list' || S.view === 'form') {
      S.goBtn = cbBtn('G', 'Go', function () { cbGo(false); }, 'see');
      S.goBtn.title = 'Show it at once as a viewer sees it. Again = back to the developer’s view';
      acts.appendChild(S.goBtn);
      S.seeEl = cbEl('div', 'sal-cb-note sal-cb-seen', 'As a viewer sees it. G or Esc = back to the developer’s view.');
      S.seeEl.style.display = 'none';
    }
    d.appendChild(tabs);
    d.appendChild(acts);
    if (S.goBtn) d.appendChild(S.seeEl);
    S.wrap.appendChild(d);
    // while a question waits for its answer here, A is that answer's letter
    S.capTick = function () {
      var Z = window._salPz, t = S.keys.a || ((S.view === 'form' || S.view === 'list') && Z && Z.asking && Z.asking() > 0) ? 'Shift+A' : 'A';
      if (cap.textContent !== t) cap.textContent = t;
    };
    S.paint.push(S.capTick);
  }
  function cbNowLine() {
    if (cbStill()) return cbDir('A picture or a text page has no frames: its commands start with f0000. Questions come up as soon as it is opened, f0000.01 first, then f0000.02 and so on. They are asked again when this panel is closed.');   // (dev1354)
    var S = cb, d = cbEl('div', 'sal-cb-note');
    d.appendChild(document.createTextNode('The video is at '));
    S.nowEl = cbEl('b', '', '');
    // (dev1329) always as wide: a time that grew and shrank as it played
    // (12 s, 12.1 s) could wrap the line and move the list below up and down
    // (dev1350) its frame, then the second: f321 (10.7 s)
    S.nowEl.style.cssText = 'display:inline-block;min-width:8em;white-space:nowrap;font-variant-numeric:tabular-nums';
    d.appendChild(S.nowEl);
    d.appendChild(cbEl('span', 'sal-cb-dir', '. Space and the arrows still work the video.'));
    return d;
  }
  // Xe: said once when the row being written is not one the viewer reads commands from.
  function cbRowNote() {
    var S = cb, r = S.mode === 'xe' ? S.tgt.row : null;
    if (!r || r.UID == null || cbStill()) return null;   // (dev1354) pictures and text pages take f0000 commands
    var link = String(r.link || '');
    if (/\.(mp4|webm|mov|m4v|ogv)(?:[?#]|$)/i.test(link) || /[?&]type=(mp4|webm|mov)\b/i.test(link)) return null;
    return cbEl('div', 'sal-cb-note sal-cb-warn',
      'Note: the viewer acts on these lines only in the ftext of a video FILE (an mp4), a picture or a text page. This row is none of them.');
  }

  // V: the row's commands in time order.
  function cbListView() {
    var S = cb, T = S.tgt, W = S.wrap;
    cbReset('list');
    cbTopBar();   // (dev1347)
    W.appendChild(cbHead('ControlOverlay commands', 'row ' + T.row.UID));   // (dev1316) Phil's name for them
    W.appendChild(cbNowLine());
    if (S.lock) W.appendChild(cbEl('div', 'sal-cb-err', 'Nothing can be written from here: ' + S.lock));
    var cmds = cbShown(S), lk = cbLockOf(S);   // (dev1348) those of the tab
    S.list = cmds;
    // (dev1317) the one X / C / V act on: the one the mouse was last on, or
    // the one just pasted (the first that starts where it went in)
    var act = null;
    if (S.activePos != null) {
      cmds.forEach(function (c) { if (c.a >= S.activePos && (!act || c.a < act.a)) act = c; });
    } else if (S.active) act = cmds.filter(function (c) { return cbSame(c, S.active); })[0] || null;
    S.activePos = null; S.active = act; S.activeEl = null;
    if (!cmds.length) W.appendChild(cbEl('div', 'sal-cb-note', 'This row has no ' + (cbTab === 'all' ? 'commands' : (cbTab === 'quiz' ? 'questions' : 'overlay commands')) + ' yet.'));
    cmds.forEach(function (c, i) {
      var shut = cbLockHides(c, lk);   // (dev1348)
      var it = cbEl('div', 'sal-cb-item' + (c.off || shut ? ' sal-cb-off' : ''));
      it.appendChild(cbCap(i < 9 ? String(i + 1) : '·'));
      var when = cbEl('div', 'sal-cb-when', cbWhen(c));
      if (c.ov && !c.off && typeof T.seek === 'function' && !cbStill()) {
        when.classList.add('go');
        when.title = 'Go to this moment of the video' + (c.ov.t0 != null ? ' (' + cbT(c.ov.t0) + (c.ov.t1 != null ? '-' + cbT(c.ov.t1) : '') + ' s)' : '');   // (dev1350) its seconds
        when.addEventListener('click', function (e) {
          if (S.delPick) return;   // (dev1348) the one to delete is being picked: the row's own click
          e.preventDefault(); e.stopPropagation();
          var d = T.dur ? T.dur() : 0;
          T.seek(c.ov.fromEnd != null ? Math.max(0, (d > 0 && isFinite(d) ? d : 0) - c.ov.fromEnd) : (c.ov.nl ? cbMid(c.ov, c.ov.f0) : c.ov.t0));
        });
      }
      it.appendChild(when);
      var what = cbEl('div', 'sal-cb-what' + (c.bad ? ' sal-cb-warn' : ''), cbWhat(c)), sub = cbSub(c);
      if (sub) what.appendChild(cbEl('small', sub.warn ? 'sal-cb-warn' : '', sub.text));
      if (shut && !c.off) what.appendChild(cbEl('small', '', 'locked out: viewers do not see it'));   // (dev1348)
      it.appendChild(what);
      it.title = 'Click: change it. Hold: see it on the video' + (c.ordN ? '; hold and drag over another question of this frame: asked before or after it' : '') + '. X cut, C copy, V paste after it, Del delete';
      if (S.mode === 'v') { it._cmd = c; it._when = when; it.addEventListener('pointerdown', function (e) { cbHoldStart(e, c, it); }); }   // (dev1352)
      it.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); if (S.delPick) cbDelCmd(c); else cbEdit(c); });
      if (c === act) { it.classList.add('sal-cb-sel'); S.activeEl = it; }
      it.addEventListener('mouseenter', function () {   // (dev1317)
        if (S.activeEl && S.activeEl !== it) S.activeEl.classList.remove('sal-cb-sel');
        it.classList.add('sal-cb-sel'); S.activeEl = it; S.active = c;
      });
      W.appendChild(it);
    });
    // (dev1350) questions a question row keeps for this video that it does not
    // ask: a line typed straight into the question row asks nothing by itself
    var loose = cbTab === 'overlay' || S.lock ? [] : cbLoose(S);
    if (loose.length) {
      W.appendChild(cbEl('div', 'sal-cb-note sal-cb-loose', 'Kept for this video but not asked in it. Click one to put its line in:'));
      loose.forEach(function (k) {
        var li = cbEl('div', 'sal-cb-item sal-cb-off'), lw = cbEl('div', 'sal-cb-what', 'Question ' + k.ref.uid + '.' + k.ref.n);
        li.appendChild(cbCap('+'));
        li.appendChild(cbEl('div', 'sal-cb-when', k.fr !== '' ? cbFWord(k, k.fr) : 'no frame'));
        if (k.q) lw.appendChild(cbEl('small', '', k.q.length > 46 ? k.q.slice(0, 45) + '…' : k.q));
        li.appendChild(lw);
        li.title = 'Ask it here: ' + (k.fr !== '' ? cbFWord(k, k.fr) : 'this frame') + ' quiz ' + k.ref.uid + '.' + k.ref.n;
        li.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); if (!S.delPick) cbLooseIn(k); });
        W.appendChild(li);
      });
    }
    // (dev1355) the general questions of all question rows: any row may ask them
    var gen = cbTab === 'overlay' || S.lock ? [] : cbGeneral(S, loose);
    S.genGo = gen.length ? function () { S.genOpen = !S.genOpen; S.listTop = W.scrollTop; cbListView(); } : null;
    if (gen.length) {
      var gBar = cbEl('div', 'sal-cb-row'), gRow = '';
      gBar.appendChild(cbBtn('Q', (S.genOpen ? 'Hide the ' : 'Show ') + gen.length + ' general question' + (gen.length === 1 ? '' : 's') + ' not asked here', S.genGo));
      W.appendChild(gBar);
      if (S.genOpen) gen.forEach(function (k) {
        if (gRow !== k.ref.uid) { gRow = k.ref.uid; W.appendChild(cbEl('div', 'sal-cb-note sal-cb-loose', 'From question row ' + gRow + '. Click one to ask it here:')); }
        var li = cbEl('div', 'sal-cb-item sal-cb-off'), lw = cbEl('div', 'sal-cb-what', 'Question ' + k.ref.uid + '.' + k.ref.n + ' G');
        li.appendChild(cbCap('+'));
        li.appendChild(cbEl('div', 'sal-cb-when', cbStill() ? 'f0000' : 'this frame'));
        if (k.q) lw.appendChild(cbEl('small', '', k.q.length > 90 ? k.q.slice(0, 89) + '…' : k.q));
        li.appendChild(lw);
        li.title = k.q;
        li.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); if (!S.delPick) { S.listTop = W.scrollTop; cbLooseIn(k); } });
        W.appendChild(li);
      });
    }
    var bar = cbEl('div', 'sal-cb-row');   // (dev1347) Add is at the top now (cbTopBar)
    if (S.undo.length) bar.appendChild(cbBtn('U', 'Undo', cbUndo));
    bar.appendChild(cbBtn('Esc', 'Close', cbClose));
    W.appendChild(bar);
    if (cbClip) W.appendChild(cbEl('div', 'sal-cb-note', 'Copied: ' + cbClip.what));
    W.appendChild(cbDir('A number opens that command to change it. A click on a time goes there. '
      + 'X / C / V: cut / copy the one the mouse is on (yellow edge), paste after it. '
      + 'Del deletes that one; the DeleteCommand card asks which. Ctrl+Z (or U) takes the last change back, a deletion too. '
      + 'G (Go) shows the one the mouse is on as a viewer sees it, at once; G again = back (no mouse on one: the next one from where the video is). '
      + 'Hold the mouse down on a command: its frame and what it shows, until you let go. '
      + 'Q shows the general questions of every question row, to ask them here too; G after a question’s number = general, S = specific to its own picture or video. '
      + 'Questions on one frame are numbered in the order they are asked, f3126.1, f3126.2: hold one and drag it over another to change the order.'));
    W.appendChild(cbDir('Tabs: All, Overlay (everything but the questions), Quiz; the Tab key goes from one to the next. '
      + 'Lock (a click, or L here), on the Overlay or the Quiz tab: viewers of this row, on 8080 and on slam.com, see only that kind. Lock again on that tab, or on All = everything; on the other tab it locks to the other kind.'));
    // (dev1329) back to where it was scrolled (the playing video switches between
    // the list and a form; the list no longer jumps to its top each time)
    if (S.listTop) W.scrollTop = S.listTop;
  }
  function cbEdit(c) {
    var S = cb;
    if (S.lock) { cbToast('Nothing can be written from here: ' + S.lock, 2800); return; }
    if (c.noform) { cbToast((c.kind === 'lock' ? 'Not a lock: ' : 'This popup never closes: ') + c.why + '. Mend it in the Xe editor', 3400); return; }
    // (dev1310) the form writes words only: it would drop the picture
    if (c.hasImg) { cbToast('The block named ' + c.f.name + ' holds a pasted picture. Change it in the Xe editor.', 3600); return; }
    if (!cbFitsHere(c.kind)) { cbToast('Only a video acts on this line', 2600); return; }   // (dev1354)
    cbForm(c.kind, c);
  }
  function cbAdd() {
    var S = cb;
    if (S.lock) { cbToast('Nothing can be written from here: ' + S.lock, 2800); return; }
    cbPickView();
  }
  // The list of kinds: a number picks one.
  function cbPickView() {
    var S = cb, W = S.wrap;
    cbReset('pick');
    W.appendChild(cbHead('New ControlOverlay command', 'press its number'));
    KIND_ORDER.forEach(function (id, i) {
      var K = KIND[id], it = cbEl('div', 'sal-cb-item');
      it.appendChild(cbCap(String(i + 1)));
      if (!cbInTab({ kind: id }) && S.mode === 'v') return;   // (dev1348) the tab's kinds (a number still makes any of them)
      if (!cbFitsHere(id)) return;   // (dev1354) the kinds keep their numbers
      var what = cbEl('div', 'sal-cb-what', cbNameOf(K));
      what.appendChild(cbEl('small', 'sal-cb-dir', cbStill() && K.stEg || K.eg));
      it.appendChild(what);
      it.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); cbForm(id, null); });
      W.appendChild(it);
    });
    var rn = cbRowNote();
    if (rn) W.appendChild(rn);
    W.appendChild(cbDir(S.mode === 'v' ? 'Esc goes back to the list.'
      : 'The line is written under the line the cursor is on. Esc closes this.'));
  }
  // (dev1325) RECENT ROWS (Phil): the video and picture rows opened in V / P,
  // newest first, kept in this browser (localStorage, UIDs only). In an
  // overlay form C (Alt+C in the Row box), or the card beside the Row box,
  // opens a sheet of the latest 20: a thumbnail with its description beside
  // it. A click, or its number key (0 = the 10th), puts that UID in the Row
  // box. A slideshow running through its slides adds nothing.
  // (dev1328) TEXT rows too (a row with ftext and no video / picture link), opened
  // in V or in Xe. On the sheet A all, S text, D video, F picture (Phil).
  var REC_KEY = 'sal-co-recent', REC_KEEP = 100, REC_SHOW = 20;
  var recFilter = 'a';   // the sheet's filter, kept while the page is open
  function recRead() {
    try { var a = JSON.parse(localStorage.getItem(REC_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (_) { return []; }
  }
  // 'video' | 'image' | 'text' | '' (not kept)
  function recType(r) {
    var k = typeof window.rowMediaKind === 'function' ? window.rowMediaKind(r) : '';
    if (k === 'video' || k === 'image') return k;
    return String(r.ftext || '').replace(/<[^>]*>/g, '').trim() ? 'text' : '';
  }
  window._salCoRecentAdd = function (row) {
    try {
      if (!row || row.UID == null || row.UID === '' || row._directVideoFile) return;
      if (typeof _slideshowState !== 'undefined' && _slideshowState) return;
      if (!recType(row)) return;
      var u = String(row.UID), a = recRead().filter(function (x) { return x && String(x.u) !== u; });
      a.unshift({ u: u, t: Date.now() });
      localStorage.setItem(REC_KEY, JSON.stringify(a.slice(0, REC_KEEP)));
    } catch (_) {}
  };
  function recKind(r) {
    var link = String(r.link || ''), k = recType(r);
    if (k === 'image') return 'picture';
    if (k === 'text') return 'text';   // (dev1328)
    var w = 'video';
    if (window.isYouTubeLink ? window.isYouTubeLink(link) : /youtu\.be|youtube\.com/i.test(link)) w = 'YouTube video';
    else if (/vimeo\.com/i.test(link)) w = 'Vimeo video';
    else if (window.isInstagramLink && window.isInstagramLink(link)) w = 'Instagram video';
    else if (window.isTikTokLink && window.isTikTokLink(link)) w = 'TikTok video';
    else if (window.is3dLink && window.is3dLink(link)) w = '3D model';   // (dev1504)
    return w + (r.vidLength ? ' ' + r.vidLength : '');
  }
  function recDesc(r) {
    var t = r.VidTitle || r.ttxt || r.n1 || '';
    if (!t && r.ftext) { try { t = lines(r.ftext).filter(Boolean)[0] || ''; } catch (_) {} }
    if (!t) {
      var m = /([^\/?#]+)(?:[?#].*)?$/.exec(String(r.link || ''));
      t = m ? m[1] : '';
      try { t = decodeURIComponent(t); } catch (_) {}
    }
    t = String(t);
    return t.length > 160 ? t.slice(0, 159) + '…' : t;
  }
  // the thumbnail's picture, put in only once it scrolls into view (load())
  function recThumb(r) {
    var link = String(r.link || ''), k = recType(r);
    if (k === 'text') {   // (dev1328) its first words, as on a page
      var tb = cbEl('div', 'sal-cb-rectxt', '');
      return { el: tb, load: function () {
        var w = '';
        try { w = lines(r.ftext).filter(Boolean).slice(0, 6).join(' · '); } catch (_) {}
        tb.textContent = w.length > 220 ? w.slice(0, 219) + '…' : w;
      } };
    }
    var img = function (src) {
      var m = cbEl('img');
      m.alt = ''; m.decoding = 'async';
      return { el: m, load: function () { if (src) m.src = src; } };
    };
    if (k === 'image') return img(link);
    var id = typeof window.getYouTubeId === 'function' ? window.getYouTubeId(link) : '';
    if (id) return img('https://img.youtube.com/vi/' + id + '/mqdefault.jpg');
    if (/vimeo\.com/i.test(link) && typeof fetchVimeoThumb === 'function') {
      var vm = img('');
      vm.load = function () {
        var c = typeof _vimeoThumbCache !== 'undefined' ? _vimeoThumbCache[link] : null;
        if (c && c.state === 'ok') vm.el.src = c.src;
        else fetchVimeoThumb(link, function (src) { if (src) vm.el.src = src; });
      };
      return vm;
    }
    if ((window.isDirectVideoLink && window.isDirectVideoLink(link)) || /\.(mp4|m4v|mov|webm|ogv)([?#]|$)/i.test(link)) {
      // a frame half a second in (only the start of the file is fetched)
      var vd = cbEl('video');
      vd.muted = true; vd.playsInline = true; vd.preload = 'metadata';
      return { el: vd, load: function () { vd.src = link.split('#')[0] + '#t=0.5'; } };
    }
    return null;
  }
  function cbRecentOff(S) {
    var R = S && S.rec;
    if (!R) return;
    S.rec = null;
    try { if (R.io) R.io.disconnect(); } catch (_) {}
    Array.prototype.slice.call(R.el.querySelectorAll('video')).forEach(function (vd) {
      try { vd.removeAttribute('src'); vd.load(); } catch (_) {}
    });
    R.el.remove();
  }
  function cbRecent() {
    var S = cb;
    if (!S || S.view !== 'form' || (S.kind !== 'ov' && S.kind !== 'ovend')) return;
    if (S.rec) { cbRecentOff(S); return; }
    var self = S.tgt && S.tgt.row && S.tgt.row.UID != null ? String(S.tgt.row.UID) : '';
    var all = [], seen = {};   // (dev1328) every kept row with its type; the filter picks 20
    recRead().forEach(function (x) {
      if (!x) return;
      var u = String(x.u);
      if (u === self || seen[u]) return;
      var r = rowOf(u), ty = r ? recType(r) : '';
      if (!ty) return;
      seen[u] = 1;
      all.push({ r: r, ty: ty });
    });
    var FIL = { a: { name: 'all', ty: '' }, s: { name: 'text', ty: 'text' }, d: { name: 'video', ty: 'video' }, f: { name: 'picture', ty: 'image' } };
    var list = [];
    var inV = S.mode === 'v';
    var el = cbEl('div', 'sal-cb sal-cb-rec ' + (inV ? 'sal-cb-panel' : 'sal-cb-float'));
    el.style.zIndex = inV ? '71' : '35501';   // over the panel / the Xe box
    shield(el);
    var h = cbEl('div', 'sal-cb-h');
    h.appendChild(document.createTextNode('Recent rows'));
    h.appendChild(cbEl('span', '', 'pick the overlay’s row'));
    h.appendChild(cbHelpBtn());   // (dev1348)
    if (S.help) el.classList.add('help');
    var x = cbEl('div', 'sal-cb-x', '✕');
    x.title = 'Close (C or Esc)';
    x.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); cbRecentOff(S); });
    h.appendChild(x);
    el.appendChild(h);
    var none = cbEl('div', 'sal-cb-note', ''), note = cbDir('');   // (dev1348) nothing there / the directions
    el.appendChild(none);
    el.appendChild(note);
    // (dev1328) A all · S text · D video · F picture
    var bar = cbEl('div', 'sal-cb-recf'), chips = {};
    Object.keys(FIL).forEach(function (f) {
      var n = FIL[f].ty ? all.filter(function (o) { return o.ty === FIL[f].ty; }).length : all.length;
      var c = cbEl('div', 'sal-cb-chip');
      c.setAttribute('role', 'button');
      c.appendChild(cbCap(f.toUpperCase()));
      c.appendChild(cbEl('span', '', FIL[f].name + ' (' + n + ')'));
      c.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); R.filter(f); });
      chips[f] = c;
      bar.appendChild(c);
    });
    el.appendChild(bar);
    var body = cbEl('div', '');
    el.appendChild(body);
    var R = { el: el, io: null, pick: null, loads: [], filter: null };
    var pick = R.pick = function (i) {
      var r = list[i];
      if (!r || cb !== S || S.rec !== R || S.view !== 'form') return;
      S.vals.uid = String(r.UID);
      cbRecentOff(S);
      S.pvFast = true; cbPaint(); S.pvFast = false;
    };
    R.filter = function (f) {
      if (!FIL[f]) return;
      recFilter = f;
      Object.keys(chips).forEach(function (k) { chips[k].classList.toggle('on', k === f); });
      // the last filter's rows go: their videos stop fetching
      try { if (R.io) R.io.disconnect(); } catch (_) {}
      R.io = null;
      Array.prototype.slice.call(body.querySelectorAll('video')).forEach(function (vd) {
        try { vd.removeAttribute('src'); vd.load(); } catch (_) {}
      });
      body.innerHTML = '';
      R.loads = [];
      var ty = FIL[f].ty;
      list = all.filter(function (o) { return !ty || o.ty === ty; }).slice(0, REC_SHOW).map(function (o) { return o.r; });
      var what = ty ? FIL[f].name + ' rows' : 'rows (text, video and picture)';
      none.textContent = list.length ? '' : 'No ' + what + ' opened yet.';
      none.style.display = list.length ? 'none' : '';
      note.textContent = list.length
        ? 'The last ' + list.length + ' ' + what + ' opened in V, P or Xe, newest first' + (self ? ' (this row left out)' : '')
          + '. A click, or its number key (0 = the 10th), puts its UID in the Row box. A S D F = all / text / video / picture. C or Esc closes this.'
        : 'Text rows are kept from dev1328 on. A S D F = all / text / video / picture. C or Esc closes this.';
      fill();
      el.scrollTop = 0;
    };
    var fill = function () {
    list.forEach(function (r, i) {
      var it = cbEl('div', 'sal-cb-recit' + (String(r.UID) === String(S.vals.uid) ? ' on' : ''));
      var th = cbEl('div', 'sal-cb-recth'), m = null;
      try { m = recThumb(r); } catch (_) { m = null; }
      if (m) { th.appendChild(m.el); m.el.setAttribute('data-rec', String(R.loads.length)); R.loads.push(m.load); }
      else th.textContent = 'no picture';
      it.appendChild(th);
      var tx = cbEl('div', 'sal-cb-rectx'), top = cbEl('div', 'sal-cb-rectop');
      if (i < 10) top.appendChild(cbCap(String((i + 1) % 10)));
      top.appendChild(cbEl('b', '', 'UID ' + r.UID));
      top.appendChild(document.createTextNode(' · ' + recKind(r)));
      tx.appendChild(top);
      tx.appendChild(cbEl('div', 'sal-cb-rectt', recDesc(r)));
      var more = [r.tags, r.VidAuthor].filter(Boolean).join(' · ');
      if (more) tx.appendChild(cbEl('small', '', more));
      it.appendChild(tx);
      it.title = 'Put ' + r.UID + ' in the Row box';
      it.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); pick(i); });
      body.appendChild(it);
    });
    // the pictures load as they scroll into view
    var go = function (n) { var i = +n.getAttribute('data-rec'); if (R.loads[i]) { R.loads[i](); R.loads[i] = null; } };
    var ms = body.querySelectorAll('[data-rec]');
    if (typeof IntersectionObserver === 'function') {
      var io = R.io = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) { go(e.target); io.unobserve(e.target); } });
      }, { root: el, rootMargin: '200px 0px' });
      Array.prototype.forEach.call(ms, function (n) { io.observe(n); });
    } else Array.prototype.forEach.call(ms, go);
    };
    (inV ? S.wrap.parentNode : document.body).appendChild(el);
    S.rec = R;
    // a box that has the keyboard gives it up, so the number and filter keys work
    var ae = document.activeElement;
    if (ae && S.wrap.contains(ae) && typeof ae.blur === 'function') ae.blur();
    R.filter(FIL[recFilter] ? recFilter : 'a');   // after it is in the page: the observer's root must be laid out
  }

  // The form of one command. cmd = the one being changed, or null for a new one.
  // (dev1321) opt = { vals, aw }: put back by Ctrl+Z / Ctrl+Shift+Z (the
  // values as they were, and the write history kept)
  function cbForm(kind, cmd, opt) {
    var S = cb, T = S.tgt, W = S.wrap, inV = S.mode === 'v';
    // (dev1343) a new question: the TextArrow form, started with a question
    // box and two answers
    var askNew = kind === 'ask';
    if (askNew && !cmd && cbQFull(S)) { cbToast('99 questions is the most one page takes', 2800); return; }   // (dev1354)
    if (askNew) kind = 'pause';
    var K = KIND[kind];
    // (dev1351) what still waits is written now, and can move this command:
    // it is found again by its words (the nth of those that say the same)
    var like = function () { return docCmds(T.editor.state.doc).filter(function (c) { return c.kind === cmd.kind && c.text.join('\n') === cmd.text.join('\n'); }); }, nth = 0;
    if (cmd) like().forEach(function (c, i) { if (cbSame(c, cmd)) nth = i; });
    cbReset('form');
    if (cmd && !cbFind(T.editor, cmd)) cmd = like()[nth] || cmd;
    S.kind = kind; S.cmd = cmd || null;
    if (cmd && cmd.ov && cmd.ov.ask) {   // (dev1352) which of the questions on its frame it is
      var spotCs = cbAll(S);
      cbSpots(spotCs);
      spotCs.forEach(function (c) { if (cbSame(c, cmd)) cmd.ordN = c.ordN; });
    }
    var v = S.vals = (opt && opt.vals) ? opt.vals : (askNew && !cmd ? KIND.ask.blank(inV ? T : null) : cbVals(kind, cmd, inV ? T : null));
    // its heading and help (dev1344) a question with its answers written in the line: the older form
    var KH = kind === 'pause' && v.qq ? KIND.ask : (kind === 'pause' && v.ask ? { name: 'Question (its answers written in the line)',
      help: 'An older question: its answer boxes (S) and click areas (H) are written in the video’s own line and are put in place here, as in a TextArrow. Y marks the picked one right or wrong; "Says" is what the viewer is told. A new question (9 in the list of kinds) is kept in a question row and typed in a box over the picture.' } : K);
    var hasCell = kind === 'ov' || kind === 'ovend', words = kind === 'end' || kind === 'popup' || kind === 'var';
    if (v.still) KH = { name: cbNameOf(KH), help: KH.stHelp || KH.help };   // (dev1354)
    if (opt && opt.follow) { var mk0 = K.make(v); S.pvKeep = mk0.lines ? mk0.lines.join('\n') : ''; }   // (dev1323)
    var named = kind === 'var' || kind === 'popv' || kind === 'ovtxt';
    // (dev1320) its number in the list, before the heading
    var num = 0;
    // (dev1348) a command the tab does not show (a number in the list of kinds
    // makes any of them): the tab goes to All, so it is there afterwards
    if (inV && !cbInTab({ kind: kind === 'pause' && (v.qq || v.ask) ? 'ask' : kind, text: [''] })) cbTab = 'all';
    if (cmd && inV) {
      cbShown(S).forEach(function (c, i) { if (!num && cbSame(c, cmd)) num = i + 1; });   // (dev1348) in the tab's list
    }
    S.paint.push(function () { cbTimes(kind, v); });   // (dev1350) first of all: the seconds of the frames as they now are
    cbTopBar();   // (dev1347)
    W.appendChild(cbHead(KH.name, cmd ? (cmd.bad ? 'not understood as written: fill it in again' : 'change') : 'new', num));
    W.appendChild(cbDir(KH.help));   // (dev1348) behind the ? button
    if (inV && hasCell) W.appendChild(cbNowLine());
    // (dev1321) No G any more (Phil): the video goes by itself to where the
    // command shows, when it is opened and whenever its time changes.
    // S.goAt() = that moment (null = not known yet).
    var vDur = function () { var d = inV && T.dur ? T.dur() : 0; return d > 0 && isFinite(d) ? d : null; };
    var isNum = function (x) { return /^\d+(\.\d+)?$/.test(String(x)); };
    if (inV && typeof T.seek === 'function') {
      // (dev1322) an overlay being set where it ENDS: the last frame it shows
      // (dev1350) …and a start: the middle of its frame
      if (kind === 'ov') S.goAt = function () {
        if (!cbDig(v.f0)) return null;
        var a = cbMid(v, v.f0);
        return v.side === 'end' && TIME_TOK.test(v.t1) && cbSecs(v.t1) > a ? cbLastShown(a, cbSecs(v.t1)) : a;
      };
      else if (kind === 'pause') S.goAt = function () { return cbDig(v.f0) ? cbMid(v, v.f0) : null; };
      else if (kind === 'ovend' || kind === 'ovtxt') S.goAt = function () { var d = vDur(); return d != null && isNum(v.secs) ? Math.max(0, Math.min(d, d - parseFloat(v.secs) + 0.5 / cbRate(v))) : null; };
      else if (kind === 'end') S.goAt = function () { return vDur(); };
      // (dev1330) THE END RULE (Phil: "should show as soon as end values are
      // changed (video goes to that point and overlay shows), that should be the
      // rule for all overlays"). S.goEnd() = the end time; when it changes, by
      // typing, wheel or "is now", the video goes to the last frame the overlay
      // still shows (at the end time itself it has just gone: cbLastShown).
      if (kind === 'ov') S.goEnd = function () { return TIME_TOK.test(v.t1) ? cbSecs(v.t1) : null; };
      else if (kind === 'pause') S.goEnd = function () { return v.plays && TIME_TOK.test(v.t1) ? cbSecs(v.t1) : null; };
      // An overlay that travels: the side D sets (drag, size) follows the time
      // changed last, so a drag moves what the picture shows. With no travel the
      // side stays (a drag at the end would start one).
      if (kind === 'ov') {
        var sideT0 = v.t0, sideT1 = v.t1;
        S.paint.push(function () {
          if (v.t1 !== sideT1 && TIME_TOK.test(v.t1) && cbTo(v)) v.side = 'end';
          else if (v.t0 !== sideT0 && TIME_TOK.test(v.t0)) v.side = 'start';
          sideT0 = v.t0; sideT1 = v.t1;
        });
      }
    }
    // a mouse wheel over a card: up = more, down = less. step(n, ten): n = 1 or
    // -1; ten = 10 with Shift held, else 1 (dev1350: the frame rows use it)
    var wheel = function (el, step) {
      var acc = 0, last = 0;
      el.addEventListener('wheel', function (e) {
        var dy = e.deltaY || (e.shiftKey ? e.deltaX : 0);   // (the browser turns Shift + wheel sideways)
        var px = e.deltaMode === 1 ? dy * 33 : (e.deltaMode === 2 ? dy * 100 : dy), n = 0;
        if (!px) return;
        e.preventDefault(); e.stopPropagation();
        if (Math.abs(px) >= 30) { n = px < 0 ? 1 : -1; acc = 0; }             // one notch of a wheel
        else {                                                                // a touchpad: many small moves
          if (e.timeStamp - last > 400) acc = 0;
          acc += px;
          if (Math.abs(acc) >= 60) { n = acc < 0 ? 1 : -1; acc = 0; }
        }
        last = e.timeStamp;
        if (!n) return;
        step(n, e.shiftKey ? 10 : 1);
        S.pvFast = true; cbPaint(); S.pvFast = false;
      }, { passive: false });
      el.title = 'Turn the mouse wheel here: up = more, down = less';
    };

    var row = function (label) {
      var r = cbEl('div', 'sal-cb-row');
      r.appendChild(cbEl('label', '', label));
      for (var i = 1; i < arguments.length; i++) if (arguments[i]) r.appendChild(arguments[i]);
      W.appendChild(r);
      return r;
    };
    var box = function (key, kindAttr, width, ph, fix) {
      var i = cbEl('input');
      i.type = 'text'; i.value = v[key]; i.spellcheck = false; i.autocomplete = 'off';
      i.setAttribute('data-kind', kindAttr);
      i.style.width = width;
      if (ph) i.placeholder = ph;
      i.addEventListener('input', function () { v[key] = fix ? fix(i.value.trim()) : i.value.trim(); cbPaint(); });
      S.focusMap[key] = i;
      S.paint.push(function () { if (i.value.trim() !== String(v[key])) i.value = v[key]; });
      return i;
    };
    var chip = function (letter, text, isOn, flip) {
      var c = cbEl('div', 'sal-cb-chip'), tx = cbEl('span', '', '');
      c.setAttribute('role', 'button');
      c.appendChild(cbCap(letter.toUpperCase()));
      c.appendChild(tx);
      var run = function () { flip(); S.pvFast = true; cbPaint(); S.pvFast = false; };   // (dev1310) the picture follows at once
      c.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); run(); });
      S.keys[letter] = run;
      S.paint.push(function () { c.classList.toggle('on', !!isOn()); tx.textContent = typeof text === 'function' ? text() : text; });
      return c;
    };
    // (dev1350) A FRAME ROW: the frame, "is now" (its letter), the second it is
    // beside it. The wheel over the row = one frame a notch, with Shift ten; the
    // video goes to that frame. Frames before the end have no "is now".
    var canGo = inV && typeof T.seek === 'function';
    var frSet = function (key, n) { v[key] = String(Math.max(0, Math.min(cbLastFr(vDur(), cbRate(v)), Math.round(n)))); cbTimes(kind, v); };
    var frGo = function (key) { if (canGo && cbDig(v[key])) T.seek(cbMid(v, v[key])); };
    var frRow = function (label, key, letter, dir) {
      var note = cbEl('span', 'sal-cb-note', '');
      var now = function () { frSet(key, +cbFrOf(T.now(), cbRate(v))); frGo(key); cbPaint(); };
      if (inV) S.keys[letter] = now;
      var r = row(label, cbEl('span', 'sal-cb-note', 'f'), box(key, 'num', '5em', 'frame'), inV ? cbBtn(letter.toUpperCase(), 'is now', now) : null, note,
        cbDir((dir ? dir + ' · ' : '') + 'wheel: 1 frame, with Shift 10', 'span'));
      wheel(r, function (n, ten) { frSet(key, (cbDig(v[key]) ? +v[key] : (inV ? +cbFrOf(T.now(), cbRate(v)) : 0)) + n * ten); frGo(key); });
      S.paint.push(function () {
        note.textContent = cbDig(v[key]) ? '= ' + (Math.round(+v[key] / cbRate(v) * 10) / 10) + ' s' + (cbRate(v) !== 30 ? ' · ' + cbRate(v) + ' a second' : '') : '';
      });
      return r;
    };
    var feRow = function () {
      var note = cbEl('span', 'sal-cb-note', '');
      var r = row('Frames', box('fe', 'num', '5em', '150'), note, cbDir('wheel: 1 frame, with Shift 10', 'span'));
      wheel(r, function (n, ten) { v.fe = String(Math.max(1, Math.min(cbLastFr(vDur(), cbRate(v)), (cbDig(v.fe) ? +v.fe : 0) + n * ten))); });
      S.paint.push(function () {
        note.textContent = 'before the end of the video' + (cbDig(v.fe) ? ' = ' + (Math.round(+v.fe / cbRate(v) * 10) / 10) + ' s' : '') + (cbRate(v) !== 30 ? ' · ' + cbRate(v) + ' a second' : '');
      });
      return r;
    };
    var area = function (rows, ph) {
      var t = cbEl('textarea');
      t.rows = rows; t.value = v.text; t.spellcheck = false;
      t.setAttribute('data-kind', 'words');
      if (ph) t.placeholder = ph;
      t.addEventListener('input', function () { v.text = t.value; cbPaint(); });
      S.focusMap.text = t;
      W.appendChild(t);
      return t;
    };

    if (hasCell) {
      // the row to show, with its name beside it as a check on the number
      var nm = cbEl('span', 'sal-cb-note', '');
      // (dev1325) C = the sheet of recently opened video and picture rows
      row('Row', box('uid', 'words', '7em', kind === 'ov' ? 'number or name' : 'row number'), cbBtn('C', 'recent rows', cbRecent), nm);
      S.keys.c = cbRecent;
      try { S.pics = docCmds(T.editor.state.doc).pics || {}; } catch (_) { S.pics = {}; }
      S.paint.push(function () {
        if (!v.uid) { nm.textContent = ''; return; }
        // (dev1310) a name = a picture kept in this text ([p, the picture, ])
        var pn = UID_TOK.test(v.uid) ? '' : cbPicName(v.uid);
        if (pn && kind === 'ov') {
          var pk = !!S.pics[pn];
          nm.textContent = pk ? 'the picture named ' + pn + ', in this text' : 'no picture named ' + pn + ' in this text yet';
          nm.className = 'sal-cb-note' + (pk ? '' : ' sal-cb-warn');
          return;
        }
        if (!(v.uid in S.names)) { var r = rowOf(v.uid); S.names[v.uid] = r ? cbRowName(r) : null; }
        var n = S.names[v.uid];
        nm.textContent = n == null ? 'There is no row ' + v.uid : n;
        nm.className = 'sal-cb-note' + (n == null ? ' sal-cb-warn' : '');
      });
      // (dev1322) PLACE (Phil): no Location screen any more. In V the overlay
      // itself is dragged on the picture: a yellow frame lies over it whenever
      // it shows and the video stands still (_salOvPv says where its box is).
      // A double-click on it puts it in that fifth of the screen at 100%; the
      // mouse wheel over it is its size, 10% a notch. In Xe (no picture there)
      // x and y are typed. TRAVEL (an overlay during the video): D says whether
      // dragging and the size set where it STARTS (the video stands at From) or
      // where it ENDS (the video stands on the last frame it shows before To).
      var hasLoc = function () { return v.x !== '' && v.y !== '' && isFinite(+v.x) && isFinite(+v.y); };
      var fast = function () { S.pvFast = true; cbPaint(); S.pvFast = false; };
      var endSide = function () { return kind === 'ov' && v.side === 'end'; };
      // (dev1323) only the place: the end's size and transparency are set on their own cards
      var endInit = function () { if (v.x2 == null || v.x2 === '' || v.y2 === '') { v.x2 = v.x; v.y2 = v.y; } };
      var placeOf = function () {
        if (endSide() && v.x2 !== '' && v.y2 !== '') return { x: +v.x2, y: +v.y2 };
        return hasLoc() ? { x: +v.x, y: +v.y } : null;
      };
      var placeTo = function (px, py) {
        px = cbPct(Math.max(0, Math.min(100, px))); py = cbPct(Math.max(0, Math.min(100, py)));
        if (endSide()) { endInit(); v.x2 = px; v.y2 = py; } else { v.x = px; v.y = py; }
      };
      // (dev1323) size and transparency of the start or of the end (end = the
      // side D picks when not said); an end value not set is the start's
      var szGet = function (end) { if (end == null) end = endSide(); return end && cbSet(v.size2) ? +v.size2 : v.size; };
      var szSet = function (n, end) { if (end == null) end = endSide(); if (end) v.size2 = n; else v.size = n; };
      var alGet = function (end) { if (end == null) end = endSide(); return end && cbSet(v.alpha2) ? +v.alpha2 : v.alpha; };
      var alSet = function (n, end) { if (end == null) end = endSide(); if (end) v.alpha2 = n; else v.alpha = n; };
      var szStep = function (sz) { return sz >= 300 ? 100 : (sz >= 200 ? 300 : 200); };
      var alStep = function (a) { return a >= 75 ? 0 : (Math.floor(a / 25) + 1) * 25; };
      var noLoc = function () { v.x = ''; v.y = ''; cbPaint(); };
      if (kind === 'ovend') S.keys.r = noLoc;
      if (inV) {
        var placeNote = cbEl('span', 'sal-cb-note', '');
        row('Place', placeNote, kind === 'ovend' ? cbBtn('R', 'whole picture', noLoc) : null);
        S.paint.push(function () {
          var tr = kind === 'ov' ? cbTo(v) : null, mvs = !!(tr && tr.x != null);
          placeNote.textContent = !hasLoc() ? 'the whole picture'
            : (mvs ? 'starts at ' : 'at ') + v.x + ', ' + v.y + (mvs ? ' → ends at ' + cbPct(tr.x) + ', ' + cbPct(tr.y) : '');
        });
        if (kind === 'ov' && !v.still) {   // (dev1354) a still: no From and To to travel between
          var noTravel = function () { v.x2 = ''; v.y2 = ''; v.size2 = ''; v.alpha2 = ''; v.side = 'start'; fast(); };
          S.keys.r = noTravel;
          row('Travel', chip('d', function () { return v.side === 'end' ? 'setting where it ENDS (at To)' : 'setting where it STARTS (at From)'; },
            function () { return v.side === 'end'; }, function () { v.side = v.side === 'end' ? 'start' : 'end'; }),
            cbBtn('R', 'no travel', noTravel));
        }
        W.appendChild(cbDir('Drag the overlay on the picture to put it in place (its top-left corner is the place, per cent of the screen). '
          + 'A double-click on it puts it in that fifth of the screen at 100%. The mouse wheel over it = its size.'
          + (kind === 'ov' && !v.still ? ' D, then drag or size it: where it ends. It goes there in a straight line at an even speed, From to To.' : '')));
      } else {
        row('Place', cbEl('span', 'sal-cb-note', 'x'), box('x', 'loc', '3.8em', '–'), cbEl('span', 'sal-cb-note', 'y'), box('y', 'loc', '3.8em', '–'),
          kind === 'ovend' ? cbBtn('R', 'whole picture', noLoc) : null);
        W.appendChild(cbDir('x and y: the top-left corner, per cent of the screen across and down; the arrow keys in those boxes move it by half a per cent.'
          + ' In V it is dragged on the picture.' + (kind === 'ovend' ? ' Both empty = the whole picture.' : '')));
        S.moveLoc = function (dx, dy) {
          var at = hasLoc() ? { x: +v.x, y: +v.y } : { x: 0, y: 0 };
          v.x = cbPct(Math.max(0, Math.min(100, at.x + dx * 0.5)));
          v.y = cbPct(Math.max(0, Math.min(100, at.y + dy * 0.5)));
          fast();
        };
      }
      // (dev1322) the frame over the overlay on the picture, dragged
      if (inV && S.content && typeof window._salOvPv === 'function') {
        var lay = cbEl('div', 'sal-cb-pz'), fr = cbEl('div', 'sal-cb-ovd');
        lay.appendChild(fr);
        S.content.appendChild(lay);
        shield(fr);
        var drag = null, frOn = null, frKey = '', lastDn = null;
        var ovInfo = function () {
          var ln = S.made && S.made.lines ? S.made.lines[0] : null;
          var pn = UID_TOK.test(v.uid) ? '' : cbPicName(v.uid);
          try { return window._salOvPv(ln, pn ? '%' + pn + '%' : v.uid, kind === 'ovend' ? 'end' : [v.t0, v.t1]); } catch (_) { return null; }
        };
        var hostPt = function (e) {
          var r = T.host.getBoundingClientRect();
          return (r.width > 0 && r.height > 0)
            ? { x: (e.clientX - r.left) / r.width * 100, y: (e.clientY - r.top) / r.height * 100, w: r.width, h: r.height } : null;
        };
        fr.addEventListener('pointerdown', function (e) {
          if (e.button) return;
          e.preventDefault();
          var p = hostPt(e);
          if (!p) return;
          // two presses close together in time and place = a double-click
          var dbl = !!lastDn && e.timeStamp - lastDn.t < 400 && Math.abs(e.clientX - lastDn.x) < 8 && Math.abs(e.clientY - lastDn.y) < 8;
          lastDn = dbl ? null : { t: e.timeStamp, x: e.clientX, y: e.clientY };
          if (dbl) {
            drag = null;
            placeTo(Math.min(4, Math.floor(p.x / 20)) * 20, Math.min(4, Math.floor(p.y / 20)) * 20);
            szSet(100);
            fast();
            return;
          }
          var at = placeOf();
          if (!at) { at = { x: p.x, y: p.y }; placeTo(at.x, at.y); fast(); }   // the whole picture (at the end): it gets a place
          drag = { x: e.clientX, y: e.clientY, w: p.w, h: p.h, o: at };
        });
        var mv = function (e) {
          if (!drag) return;
          if (cb !== S) { drag = null; return; }
          e.preventDefault();
          placeTo(drag.o.x + (e.clientX - drag.x) / drag.w * 100, drag.o.y + (e.clientY - drag.y) / drag.h * 100);
          fast();
        };
        var up = function () { drag = null; };
        window.addEventListener('pointermove', mv, true);
        window.addEventListener('pointerup', up, true);
        window.addEventListener('pointercancel', up, true);
        wheel(fr, function (n) { szSet(Math.max(10, Math.min(1000, szGet() + n * 10))); });
        fr.title = 'Drag it where it should be · double-click: into that fifth of the screen at 100% · mouse wheel: its size';
        S.pzOff = function () {
          window.removeEventListener('pointermove', mv, true);
          window.removeEventListener('pointerup', up, true);
          window.removeEventListener('pointercancel', up, true);
          lay.remove();
        };
        // each frame (cbOpenV's tick): over the overlay while it shows and the
        // video stands still; kept on the screen when the picture runs past it
        S.pzTick = function () {
          var i = ovInfo(), on = !!i && !S.seen && (!!drag || (!!T.vid.paused && i.shown));
          if (on) {
            var r = i.node && i.node.getBoundingClientRect();
            if (!r || !(r.width > 1 && r.height > 1)) r = i.el.getBoundingClientRect();
            var H = T.host.getBoundingClientRect(), L = lay.getBoundingClientRect();
            var x0 = Math.max(r.left, H.left), y0 = Math.max(r.top, H.top);
            var w = Math.max(24, Math.min(r.right, H.right) - x0), h = Math.max(24, Math.min(r.bottom, H.bottom) - y0);
            x0 = Math.min(x0, H.right - w); y0 = Math.min(y0, H.bottom - h);
            var k = [x0 - L.left, y0 - L.top, w, h].map(Math.round).join(',');
            if (k !== frKey) {
              frKey = k;
              fr.style.left = Math.round(x0 - L.left) + 'px'; fr.style.top = Math.round(y0 - L.top) + 'px';
              fr.style.width = Math.round(w) + 'px'; fr.style.height = Math.round(h) + 'px';
            }
          }
          if (on !== frOn) { frOn = on; fr.style.display = on ? '' : 'none'; }
        };
      }
      if (kind === 'ov' && !v.still) {
        // (dev1350) frames; To = the last frame it shows on
        frRow('From', 'f0', 'q', 'the first frame it shows on');
        frRow('To', 'f1', 'w', 'the last frame it shows on');
      } else if (kind !== 'ov') feRow();
      row('Options',
        chip('s', 'sound off', function () { return v.muted; }, function () { v.muted = !v.muted; }),
        chip('x', 'once, no loop', function () { return v.once; }, function () { v.once = !v.once; }));
      // (dev1310) Size and Transparency: the mouse wheel over the card, 10 %
      // and 5 % a notch. Z and E step through the round values.
      // (dev1316) the picture is always whole now: no "whole picture" card
      // (dev1323) An overlay during the video, in V: a Start row and an End row,
      // each with its own Size and Transparency card (Phil). Wheel over a card
      // = that card; Z / E step the side D picks (its row label is yellow). An
      // end card says "as at the start" until it is set itself.
      var szTxt = function (sz) { return sz + '%' + (sz === 100 ? ' (a fifth of the screen)' : (sz === 200 ? ' (double)' : (sz === 300 ? ' (triple)' : ''))); };
      if (inV && kind === 'ov' && !v.still) {
        var card = function (cap, text, isOn, click) {
          var c = cbEl('div', 'sal-cb-chip'), k = cbCap(cap), tx = cbEl('span', '', '');
          c.setAttribute('role', 'button');
          c.appendChild(k); c.appendChild(tx);
          c.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); click(); fast(); });
          S.paint.push(function () { c.classList.toggle('on', !!isOn()); tx.textContent = text(); });
          return { el: c, cap: k };
        };
        var sideRow = function (end) {
          // (dev1324) lit = the side D picks, the one the video shows now
          // (Phil: a lit End card of 40% read as what the start showed)
          var mineNow = function () { return (v.side === 'end') === end; };
          // (dev1330) a change on a card = the video to that side (an End card:
          // the last frame the overlay shows), so the change shows at once
          var toSide = function () {
            v.side = end ? 'end' : 'start';
            var g = S.goAt ? S.goAt() : null;   // not there yet (the video was moved away): the paint takes it there
            if (g != null && isFinite(g) && Math.abs(T.now() - g) > 0.02) S.goLast = NaN;
          };
          var szc = card('Z', function () {
            return 'size: ' + (end && !cbSet(v.size2) ? 'as at the start (' + szGet(end) + '%)' : szTxt(szGet(end)));
          }, mineNow, function () { toSide(); szSet(szStep(szGet(end)), end); });
          wheel(szc.el, function (n) { toSide(); szSet(Math.max(10, Math.min(1000, szGet(end) + n * 10)), end); });
          var alc = card('E', function () {
            return 'transparency: ' + (end && !cbSet(v.alpha2) ? 'as at the start (' + alGet(end) + '%)' : alGet(end) + '%');
          }, mineNow, function () { toSide(); alSet(alStep(alGet(end)), end); });
          wheel(alc.el, function (n) { toSide(); alSet(Math.max(0, Math.min(100, alGet(end) + n * 5)), end); });
          var r = row(end ? 'End' : 'Start', szc.el, alc.el);
          S.paint.push(function () {
            var mine = (v.side === 'end') === end;
            r.firstChild.style.color = mine ? '#ffe98a' : '';
            szc.cap.style.opacity = alc.cap.style.opacity = mine ? '' : '.35';
          });
        };
        sideRow(false);
        sideRow(true);
        S.keys.z = function () { szSet(szStep(szGet())); fast(); };
        S.keys.e = function () { alSet(alStep(alGet())); fast(); };
        W.appendChild(cbDir('Start = at From, End = at To; it changes evenly between them. Mouse wheel over a card: '
          + 'size 10%, transparency 5% a notch (0 = solid). Z / E step the yellow side (D switches it).'));
      } else {
        var whole = function () {};
        var sizeChip = chip('z', function () { return 'size: ' + szTxt(szGet()); }, function () { return szGet() !== 100; },
          function () { szSet(szStep(szGet())); whole(); });
        wheel(sizeChip, function (n) { szSet(Math.max(10, Math.min(1000, szGet() + n * 10))); whole(); });
        var clearChip = chip('e', function () { return 'transparency: ' + alGet() + '%'; }, function () { return alGet() > 0; },
          function () { alSet(alStep(alGet())); });
        wheel(clearChip, function (n) { alSet(Math.max(0, Math.min(100, alGet() + n * 5))); });
        row('Size', sizeChip, cbDir('mouse wheel: 10% a notch', 'span'));
        row('Transparency', clearChip, cbDir('mouse wheel: 5% a notch, 0 = solid', 'span'))
          .firstChild.style.width = 'auto';   // a longer word than the other labels
      }
      // (dev1311) Fade: the seconds it takes to come up and to go. The mouse
      // wheel over the card = 0.1 s a notch; F steps 0, 0.1, 0.5, 1.
      var fadeChip = chip('f', function () { return 'fade: ' + cbFadeNum(v.fade) + ' s' + (cbFadeNum(v.fade) ? '' : ' (none)'); },
        function () { return cbFadeNum(v.fade) !== CB_FADE; },
        function () { var f = cbFadeNum(v.fade); v.fade = f < 0.1 ? 0.1 : (f < 0.5 ? 0.5 : (f < 1 ? 1 : 0)); });
      wheel(fadeChip, function (n) { v.fade = cbFadeNum(Math.min(5, cbFadeNum(v.fade) + n * 0.1)); });
      row('Fade', fadeChip, cbDir(kind === 'ov' && !v.still ? 'in at the start, out at the end · mouse wheel: 0.1 s a notch'
        : 'in as it comes up · mouse wheel: 0.1 s a notch', 'span'));
    } else if (kind === 'pause' && v.qq) {
      // (dev1344) A QUESTION KEPT IN A QUESTION ROW (Phil: "an easier multiple
      // choice entry, and one that could be re-used … a text box opened up over
      // the video"). The form holds Start, one try or many, and where it is
      // kept; the words are typed in a box over the picture (E, a double-click
      // on the question or an answer; a new question opens it at once). Enter =
      // a new line; Esc, Ctrl+Enter or a click beside the box closes it. What is
      // typed goes into the question row half a second after the last key, and
      // the video's line, "f258 quiz 3307.4", follows by itself. Click zones (H)
      // are rectangles on the picture: dragged, sized by two corners, turned by
      // the green dot; each is a line of numbers in the question's text.
      var Zq = window._salPz, QA = Zq && Zq.qq, fastQ = function () { S.pvFast = true; cbPaint(); S.pvFast = false; };
      var qT0 = function () { return TIME_TOK.test(v.t0) ? cbSecs(v.t0) : null; };
      var qSeek = inV && typeof T.seek === 'function';
      var QQ = null, qqT = 0, qqKey = '', boxEl = null, boxTa = null, backEl = null, boxOpen = function () {}, boxClose = function () {};
      if (!v.extra) v.extra = [];
      if (v.zsel == null) v.zsel = 0;
      var rowUid = T.row && T.row.UID != null ? String(T.row.UID) : '';
      var sameRow = function (u) { return String(u).toLowerCase() === rowUid.toLowerCase(); };
      var qNorm = function (t) {
        var L = String(t || '').split('\n').map(cbTidy);
        while (L.length && !L[L.length - 1]) L.pop();
        while (L.length && !L[0]) L.shift();
        return L;
      };
      var qKeyOf = function (t) { return v.qrow + '|' + v.qn + '|' + qNorm(t).join('\n'); };
      var qRowText = function () {
        var L = QQ && !QQ.err && v.qn ? cbQqLines(QQ.row.UID, v.qn) : null;
        return L ? L.join('\n') : '';
      };
      var qDetach = function () {
        if (QQ && QQ.api) { try { QQ.api.editor.destroy(); } catch (_) {} }
        if (QQ && QQ.holder) QQ.holder.remove();
        QQ = null;
      };
      var qAttach = function () {
        qDetach();
        QQ = QA ? cbQqOpen(S, v.qrow) : { err: 'The question command did not load' };
        qqKey = qKeyOf(qRowText());   // what the row holds: only a difference from it is written
      };
      // (dev1350) the question as it is read here: of its first lines the one
      // that names this row at Start's frame counts, else one that names this
      // row, else the first (QA.pickOf)
      var pKey = null, pVal = null;
      var parsed = function () {
        var k = v.t0 + '|' + v.text, L, n;
        if (pKey !== k) {
          pKey = k;
          L = String(v.text || '').split('\n');
          pVal = QA ? QA.parse(L) : { q: '', items: [], nAns: 0, nZone: 0, right: 0, src: null };
          n = QA ? QA.pickOf(pVal, rowUid, qT0()) : -1;
          if (n > 0) pVal = QA.parse(L, n);
        }
        return pVal;
      };
      var qGs = function () { return QA ? QA.gs(parsed(), v.qrow) : ''; };   // (dev1355) 'g' general, 's' specific
      var headCopy = function (h) {
        var c = {};
        for (var k in h) c[k] = h[k];
        if (h.rect) c.rect = { x1: h.rect.x1, y1: h.rect.y1, x2: h.rect.x2, y2: h.rect.y2 };
        return c;
      };
      // …said of this row, at Start's frame
      var headMine = function (c) { c.uid = rowUid; c.t = +v.f0; c.ts = v.still ? '0000' : String(+v.f0); c.frame = true; c.fps = cbRate(v) === 30 ? 0 : cbRate(v); return c; };
      // asked by another line than this one (another video, or this one at another frame)
      var elsewhere = function () {
        var t = qT0();
        return !!v.qn && !!QQ && !QQ.err && cbQqUses(QQ.row.UID, v.qn).some(function (u) { return !(sameRow(u.uid) && t != null && Math.abs(u.t0 - t) < 0.05); });
      };
      // (dev1346) that first line, changed by fn and written back (a question
      // with letters but no first line gets one). (dev1350) drawn = its box or
      // its zone was moved on the picture, so it is now drawn on THIS one: the
      // line says so, and when others ask the question too they keep theirs (a
      // line of this row's own goes in under it).
      var headEdit = function (fn, drawn) {
        var P = parsed(), h = P.form === 2 ? P.head : null, add = !h, c, L, s;
        if (!QA || (!h && (!rowUid || !cbDig(v.f0) || (!P.lettered && String(v.text || '').trim())))) return false;
        c = h ? headCopy(h) : headMine({ type: P.type || 'm', rect: null, tilt: 0, shape: 'rect', tries: QA.triesOf(P.type || 'm'), note: '' });
        if (fn(c) === false) return false;
        if (drawn && h && !c.gs && c.type === 'm') c.gs = qGs();   // (dev1355) the row it names may change below: what it is does not
        s = h ? QA.secs(h) : null;
        if (drawn && h && rowUid && cbDig(v.f0) && !(sameRow(h.uid) && s != null && Math.abs(s - qT0()) < 0.05)) {
          headMine(c);
          if ((add = elsewhere())) c.note = '';
        }
        L = String(v.text || '').split('\n');
        if (add) L.splice(h ? h.li + 1 : 0, 0, QA.typeLine(c)); else L[h.li] = QA.typeLine(c);
        v.text = L.join('\n');
        return true;
      };
      // its kind and its tries are the question's: every first line says the same
      var headsEdit = function (fn) {
        var P = parsed(), L = String(v.text || '').split('\n');
        if (P.form !== 2) return headEdit(fn);
        P.heads.forEach(function (h) { var c = headCopy(h); fn(c, h === P.head); L[h.li] = QA.typeLine(c); });
        v.text = L.join('\n');
        return true;
      };
      // Start was moved: the first line that named this row at the old frame
      // goes along (v.lk = the frame it was last in step with). (dev1351) In Xe
      // only with Enter: Esc there leaves the question as it was.
      S.lkGo = function () {
        if (!QA || !cbDig(v.f0)) return;
        var now = (+v.f0) + '/' + cbRate(v), was = String(v.lk || '').split('/'), P, t, k = -1, kd = 1, L;
        if (now === v.lk) return;
        P = parsed();
        // (dev1351) another place's first line stands on this frame (Start is
        // only passing over it): ours goes along from the next frame on
        if (P.form === 2 && P.heads.some(function (h) { var s2 = QA.secs(h); return sameRow(h.uid) && s2 != null && Math.abs(s2 - qT0()) < 0.02; })) return;
        v.lk = now;
        t = cbDig(was[0]) ? window._salNl.mid(+was[0], +was[1] || 30) : null;
        // (dev1351) …and it stays when another line of this video still asks the question there
        if (t != null && cbAll(S).some(function (c) {
          return c.ov && c.ov.ref && !cbSame(c, S.cmd) && String(c.ov.ref.uid).toLowerCase() === String(v.qrow).toLowerCase()
            && String(c.ov.ref.n).toLowerCase() === String(v.qn).toLowerCase() && Math.abs(c.ov.t0 - t) < 0.02;
        })) return;
        (P.form === 2 ? P.heads : []).forEach(function (h, i) {
          var s = QA.secs(h);
          var d = s == null ? 0.05 : (t != null ? Math.abs(s - t) : 1);   // (dev1351) the nearest, not the first near enough
          if (sameRow(h.uid) && d <= 0.05 && d < kd) { k = i; kd = d; }
        });
        if (k < 0) return;
        L = String(v.text || '').split('\n');
        L[P.heads[k].li] = QA.typeLine(headMine(headCopy(P.heads[k])));
        v.text = L.join('\n');
      };
      if (inV) S.paint.push(S.lkGo);
      var zones = function () { return parsed().items.filter(function (it) { return it.type === 'area'; }); };
      var setLine = function (li, text) {
        var L = String(v.text || '').split('\n');
        if (text == null) L.splice(li, 1); else L[li] = text;
        v.text = L.join('\n');
      };
      // (dev1346) the zone on the first line is written back there
      var zPut = function (it) {
        if (it.head) headEdit(function (h) { h.rect = { x1: it.x1, y1: it.y1, x2: it.x2, y2: it.y2 }; h.tilt = it.tilt || 0; h.shape = it.shape === 'oval' ? 'oval' : 'rect'; }, true);
        else setLine(it.li, QA.zone(it, it.star));
      };
      // a new question starts with its first line (multiple choice, this row,
      // the frame the video stands on) and the letters of its sections, each
      // with an empty line to type on
      var fresh = function () {
        return QA && rowUid ? 'm S [' + rowUid + ']' + (cbDig(v.f0) ? ' ' + cbFWord(v, v.f0) : '') + '\n' + QA.blank('m') : '';
      };
      // the text as it is shown where it is typed (a guide beside each letter),
      // and whether the box holds something else than the question does
      var qShow = function () { return QA ? QA.guided(v.text) : v.text; };
      var qOther = function (ta) { return QA ? QA.bare(ta.value) !== QA.bare(v.text) : ta.value !== v.text; };
      qAttach();
      if (!v.text) {   // (a number typed in the text that is there already: that question's words)
        v.text = qRowText() || fresh();
        if (qRowText()) v.wrote = true;
      }
      // the words into the question row
      var qWrite = function (quiet) {
        clearTimeout(qqT); qqT = 0;
        if (!QQ || QQ.err || QQ.lock || S.lock) return false;
        var L = qNorm(v.text), P = QA.parse(L);
        // nothing typed yet (the first line alone, with or without its zone, is nothing)
        // (dev1347) a hint, explanatory text or the words said count as typed; and
        // a question that is in the row already is changed there whatever it
        // holds, as long as its first line stands (a box rubbed out altogether
        // does not wipe it)
        if (!(v.wrote && (P.form === 2 || P.lettered)) && !P.q && !P.items.some(function (it) { return !it.head; })
          && !(P.lettered && (P.hint || P.expl || P.okW || P.againW || P.laterW || P.extra || P.idle))) return false;
        var isNew = !v.qn;
        if (isNew) v.qn = cbQqNext(QQ);
        var bad = cbQqPut(QQ, v.qn, L);
        if (bad) { if (isNew) v.qn = ''; cbToast(bad, 4500); return false; }
        v.wrote = true; v.got = v.text;   // (dev1351) got: these are that number's words
        qqKey = qKeyOf(v.text);
        try { localStorage.setItem('sal-co-qqrow', String(QQ.row.UID)); } catch (_) {}
        S.wrote = true; S.pv = false; S.pvLine = null; S.pvKeep = null;   // the picture reads the question again
        S.qqDirty = true;
        if (!quiet) cbPaint();
        return true;
      };
      S.qqFlush = function () { return qqT ? qWrite(true) : false; };

      if (inV) W.appendChild(cbNowLine());
      if (qSeek) {
        var qTry = function () {
          if (qqT) qWrite(true);
          var r = K.make(v), t = qT0();
          if (r.err || r.warn || t == null) { S.err = true; cbPaint(); return false; }
          return true;
        };
        S.see = qTry;   // (dev1352) Go
      }
      // (dev1346) FRAME (Phil: more precise than nn.n seconds, and no harder
      // here). The spot is the middle of that frame.
      if (!v.still) frRow('Start', 'f0', 'q');   // (dev1354) a still: at once
      // its kind, and where a multiple choice stands (an older question, with
      // neither a first line nor letters, has no say in them)
      var kindRow = row('Kind', chip('k', function () { return parsed().type === 'c' ? 'click on the picture' : 'multiple choice'; },
        function () { return parsed().type === 'c'; },
        function () {
          var to = parsed().type === 'c' ? 'm' : 'c';
          if (!headsEdit(function (h, mine) {
            var usual = h.tries === QA.triesOf(h.type);   // (dev1348) the number of tries its kind has goes with the kind
            h.type = to;
            if (to === 'c') h.gs = '';   // (dev1355) a click is on one picture: always specific
            if (usual) h.tries = QA.triesOf(h.type);
            // (dev1351) only this video's; another's is put in place there
            if (h.type === 'c' && !h.rect && mine) h.rect = { x1: 38, y1: 40, x2: 62, y2: 52 };
          })) { cbToast('An older question: its kind follows from what is typed', 2600); return; }
          // (dev1347) its letters follow: q h a e ↔ bc ac
          var Pn = parsed();
          if (Pn.form === 2) v.text = QA.turn(v.text, Pn.type);
          v.zsel = 0;
        }),
        chip('b', function () {
          var P = parsed();
          if (P.type === 'c') return 'its zone is the click';
          return P.box ? 'fitted into the yellow box' : 'in the middle of the picture';
        }, function () { var P = parsed(); return P.type === 'm' && !!P.box; },
        function () {
          if (parsed().type === 'c') { cbToast('A click question has its zone, not a box. K makes it a multiple choice', 2800); return; }
          if (!headEdit(function (h) { h.rect = h.rect ? null : { x1: 20, y1: 15, x2: 80, y2: 85 }; }, true)) cbToast('An older question: its first line is missing, m [row] f(frame)', 2800);
        }));
      S.paint.push(function () { var P = parsed(); kindRow.style.display = P.form === 2 || P.lettered ? '' : 'none'; });
      // (dev1355) GENERAL OR SPECIFIC: the letter on the question's first line
      row('Belongs to', chip('s', function () {
        var P = parsed(), g = qGs() === 'g', u = P.form === 2 ? P.head.uid : rowUid;
        return g ? 'G: general, any row can ask it' : 'S: specific to row ' + u;
      }, function () { return qGs() === 'g'; }, function () {
        if (parsed().type === 'c') { cbToast('A click question belongs to the picture its zone is on', 2800); return; }
        var to = qGs() === 'g' ? 's' : 'g', U = parsed();
        // specific says to which row: to this one, when its first line names only the question row
        var bare = to === 's' && rowUid && U.form === 2 && U.heads.every(function (h) { return String(h.uid).toLowerCase() === String(v.qrow).toLowerCase(); });
        if (!headsEdit(function (h, mine) { h.gs = to; if (bare && mine !== false) headMine(h); })) cbToast('Type the question first', 2400);
      }));
      // (dev1350) its zone or its box was drawn on another picture than the one it is asked on
      var drawnEl = cbEl('div', 'sal-cb-note sal-cb-warn', '');
      W.appendChild(drawnEl);
      S.paint.push(function () {
        var P = parsed(), w = inV && P.form === 2 ? cbDrawnOn(P.head, rowUid, qT0()) : '';
        drawnEl.textContent = w ? (P.type === 'c' ? 'Its click zone' : 'Its box') + ' was drawn on ' + w + '. If it is not in the right place here, drag it: then it is this picture’s.' : '';
        drawnEl.style.display = w ? '' : 'none';
      });
      // (dev1348) a click: three wrong tries, then sent on; multiple choice: as many as they want
      var triesNow = function () {   // on this row's line, else the question's own
        var P = parsed();
        return v.once ? 1 : (v.tries != null ? v.tries : (P.form === 2 ? P.head.tries : (QA ? QA.triesOf(P.type) : 0)));
      };
      row('Answering', chip('j', function () {
        var P = parsed(), n = triesNow();
        if (P.form !== 2 && !P.lettered && v.tries == null) return v.once ? 'one try, then the right one is shown' : 'the viewer tries until right';
        return n === 0 ? 'as many tries as they want' : (n === 1 ? 'one try' : (n === 3 ? 'three' : n) + ' wrong tries') + ', then sent on';
      }, function () { return triesNow() === 1; }, function () {
        // (dev1350) it goes on the question's first line; what this row's own line said is taken off
        var one = triesNow() === 1;
        if (headsEdit(function (h) { h.tries = one ? QA.triesOf(h.type) : 1; })) { v.once = false; v.tries = null; }
        else { v.once = !one; v.tries = null; }
      }),
        cbDir('the video waits for the answer', 'span'));
      // KEPT IN: the question row and the question's number there. Both can be
      // typed until the question has been written; a number that is there
      // already brings that question's words into the form (= use it again).
      var mkIn = function (key, width, ph) {
        var i = cbEl('input');
        i.type = 'text'; i.value = v[key]; i.spellcheck = false; i.autocomplete = 'off';
        i.setAttribute('data-kind', 'words');
        i.style.width = width; i.placeholder = ph;
        i.addEventListener('input', function () {
          if (i.readOnly) return;
          if (qqT) qWrite(true);   // (dev1351) the words belong to the number that was there
          v[key] = i.value.trim();
          v.pick = true;   // (dev1350) typed by hand: the boxes stay open (12 begins with a 1)
          if (key === 'qrow') qAttach();
          var has = qRowText();
          if (v.qn && has) { v.text = v.got = has; v.wrote = true; }
          else {
            if (v.got != null) v.text = fresh();   // the words of the number typed before are not this one's
            v.got = null; v.wrote = false;
          }
          qqKey = qKeyOf(has);
          cbPaint();
        });
        S.focusMap[key] = i;
        S.paint.push(function () {
          if (i.value.trim() !== String(v[key])) i.value = v[key];
          i.readOnly = !v.pick && !!v.wrote;   // (dev1351) a number that is not there can be put right
          i.style.opacity = i.readOnly ? '.6' : '';
        });
        return i;
      };
      row('Kept in', cbEl('span', 'sal-cb-note', 'row'), mkIn('qrow', '5.5em', 'q row'),
        cbEl('span', 'sal-cb-note', 'question'), mkIn('qn', '3.6em', 'new'));
      var keptNote = cbEl('div', 'sal-cb-note', '');
      W.appendChild(keptNote);
      S.paint.push(function () {
        var t = '', warn = false;
        if (!QQ || QQ.err) { t = QQ ? QQ.err : ''; warn = true; }
        else if (QQ.lock) { t = QQ.lock; warn = true; }
        else {
          var nq = QA.sections(QQ.row.ftext || '').length;
          t = 'Row ' + QQ.row.UID + ' keeps ' + nq + ' question' + (nq === 1 ? '' : 's') + '. '
            + (v.qn ? (qRowText() ? 'This is its question ' + v.qn + '.' : 'Question ' + v.qn + ' is made there when you type it.')
              : 'A new question: it gets the next number there. To ask one that is there already, type its number.');
        }
        keptNote.textContent = t;
        keptNote.className = 'sal-cb-note' + (warn ? ' sal-cb-warn' : ' sal-cb-dir');   // (dev1348)
      });
      // (dev1348) other rows ask it too: that is said, not put away behind the ?
      var both = cbEl('div', 'sal-cb-note'), bothKey = null;
      W.appendChild(both);
      S.paint.push(function () {
        var k = v.qn && qRowText() ? v.qrow + '.' + v.qn : '', L = [];
        if (bothKey === k) return;
        bothKey = k;
        if (k) {
          try { L = cbQqUses(QQ.row.UID, v.qn).map(function (u) { return u.uid; }); } catch (_) {}
          L = L.filter(function (u, i) { return u && L.indexOf(u) === i && !sameRow(u); });
        }
        both.textContent = L.length ? 'Row ' + L.join(', ') + ' ' + (L.length > 1 ? 'ask' : 'asks') + ' it too: a change here changes it there.' : '';
        both.style.display = L.length ? '' : 'none';
      });
      // THE WORDS. V: shown here as they read, typed in the box over the
      // picture. Xe (no picture): typed here.
      var sumEl = cbEl('div', 'sal-cb-qsum'), sumKey = null;
      if (inV) {
        S.keys.e = function () { boxOpen(); };
        row('Question', cbBtn('E', 'type the question and its answers', S.keys.e, 'go'),
          cbDir('or double-click it', 'span'));
        sumEl.title = 'Double-click to type the question and its answers';
        sumEl.addEventListener('dblclick', function (e) { e.preventDefault(); e.stopPropagation(); boxOpen(); });
        W.appendChild(sumEl);
        S.focusMap.text = { focus: function () { boxOpen(); }, tagName: '' };
      } else {
        var xta = cbEl('textarea');
        xta.rows = 14; xta.value = qShow(); xta.spellcheck = true;
        xta.setAttribute('data-kind', 'words');
        xta.style.width = '100%'; xta.style.boxSizing = 'border-box';
        xta.placeholder = 'm G [row] f(frame)\nq\nThe question\na\nA wrong answer\n*The right answer\n; a note';
        xta.addEventListener('input', function () { v.text = QA ? QA.bare(xta.value) : xta.value; cbPaint(); });
        S.focusMap.text = xta;
        W.appendChild(xta);
        S.paint.push(function () { if (qOther(xta)) xta.value = qShow(); });
        W.appendChild(sumEl);
      }
      S.paint.push(function () {
        if (sumKey === v.text) return;
        sumKey = v.text;
        var P = parsed();
        sumEl.textContent = '';
        sumEl.appendChild(cbEl('div', 'q', P.q || '(no question yet)'));
        P.items.forEach(function (it) {
          if (it.type !== 'ans') return;
          var fb = cbTidy(it.fb || '');
          sumEl.appendChild(cbEl('div', it.ok ? 'ok' : 'no', (it.ok ? '✔ ' : '✘ ') + it.text + (fb ? '   → ' + fb : '')));
        });
        if (P.form === 2 && P.type === 'c') {
          // (dev1346) a click question: what is said
          var sy = QA.items(P).say;
          sumEl.appendChild(cbEl('div', 'sal-cb-note', 'right: ' + cbTidy(sy.ok) + ' · wrong: ' + cbTidy(sy.again) + ' · tries used up: ' + cbTidy(sy.later)));
        }
        else if (!P.items.length) {
          var nn = cbEl('div', 'sal-cb-note', 'no answers yet');
          nn.appendChild(cbDir(P.form === 2 ? ': under the letter a, one answer per line, * in front of the right one'
            : ': one per line under the question, * in front of the right one', 'span'));
          sumEl.appendChild(nn);
        }
        else if (!P.right) sumEl.appendChild(cbEl('div', 'sal-cb-warn', 'none is marked right: put * in front of the right one'));
        // (dev1347) its hint, and what is typed but not used
        if (P.hint) sumEl.appendChild(cbEl('div', 'sal-cb-note', 'hint: ' + cbTidy(P.hint)));
        if (P.extra) sumEl.appendChild(cbEl('div', 'sal-cb-warn', 'under ac only the first three lines are used (right, wrong, tries used up)'));
        if (P.idle) sumEl.appendChild(cbEl('div', 'sal-cb-note', 'the answers under a are kept, but a click question does not show them'));
        if (P.form === 2 && P.expl) {
          var xw = cbTidy(P.expl);
          sumEl.appendChild(cbEl('div', 'sal-cb-note', 'then, after the right answer: ' + (xw.length > 70 ? xw.slice(0, 69) + '…' : xw)));
        }
      });
      // CLICK ZONES
      var zList = cbEl('div'), zBar = cbEl('div', 'sal-cb-row'), zSel = cbEl('div'), zSig = null;
      W.appendChild(zList); W.appendChild(zBar); W.appendChild(zSel);
      var zLabel = function (it) {
        var n1 = function (x) { return String(Math.round(x)); }, fb = cbTidy(it.fb || '');
        return (it.head ? '✔ the zone to click (first line)' : (it.ok ? '✔ right' : '✘ wrong') + ' click zone') + ' · ' + (it.shape === 'oval' ? 'oval' : 'rectangle')
          + ' ' + n1(it.x1) + ',' + n1(it.y1) + ' to ' + n1(it.x2) + ',' + n1(it.y2) + (it.tilt ? ' · turned ' + n1(it.tilt) + '°' : '')
          + (fb ? ' · ' + (fb.length > 24 ? fb.slice(0, 23) + '…' : fb) : '');
      };
      var zAdd = function () {
        if (!QA) return;
        var zs = zones(), d = (zs.length % 5) * 4;
        if (zs.length >= 9) { cbToast('At most 9 click zones in one question'); return; }
        var nz = QA.zone({ x1: 38 + d, y1: 40 + d, x2: 62 + d, y2: 52 + d, tilt: 0, shape: 'rect', fb: '' }, false);
        var Pz = parsed();
        if (Pz.form === 2) {
          // (dev1346) the newer form: a further zone is a line right under the
          // first line (a wrong place with words of its own until Y makes it right)
          if (Pz.type !== 'c') { cbToast('Click zones belong to a click question: K changes the kind', 2800); return; }
          // (dev1351) the first one is the right one, on the first line
          if (!Pz.right && !Pz.head.rect) { headEdit(function (h) { h.rect = { x1: 38, y1: 40, x2: 62, y2: 52 }; }, true); v.zsel = 0; return; }
          var Lz = String(v.text || '').split('\n');
          Lz.splice(Pz.heads[Pz.heads.length - 1].li + 1, 0, nz);   // under the last of its first lines
          v.text = Lz.join('\n');
          v.zsel = zs.some(function (z) { return z.head; }) ? 1 : 0;
          return;
        }
        if (Pz.lettered) {
          // (dev1347) letters, but no first line: in front of the first letter
          if (Pz.type !== 'c') { cbToast('Click zones belong to a click question (bc, ac)', 2800); return; }
          var Ll = String(v.text || '').split('\n'), Ml = QA.marks(Ll), il = 0;
          while (il < Ml.length && !Ml[il]) il++;
          Ll.splice(il, 0, nz);
          v.text = Ll.join('\n');
          v.zsel = zs.filter(function (z) { return z.li < il; }).length;
          return;
        }
        var L = String(v.text || '').replace(/\n+$/, '');
        // with a starred zone already there, a new one is a wrong one until Y says otherwise
        v.text = (L ? L + '\n' : '') + nz;
        v.zsel = zs.length;
      };
      S.keys.h = function () { zAdd(); fastQ(); };
      zBar.appendChild(cbBtn('H', 'add a click zone', S.keys.h));
      zBar.appendChild(cbDir(inV ? 'a rectangle on the picture: drag it, its corners size it, the green dot turns it'
        : 'put in place on the picture in V (Alt+V there)', 'span'));
      var zBuild = function () {
        var zs = zones(), sig = v.zsel + '|' + zs.map(function (z) { return QA.zone(z, z.star) + (z.ok ? '+' : '-'); }).join('|');
        if (sig === zSig) return;
        zSig = sig;
        var oldFb = S.focusMap.fb, hadFb = !!oldFb && document.activeElement === oldFb, caret = hadFb ? oldFb.selectionStart : 0;
        zList.textContent = ''; zSel.textContent = '';
        ['y', 'o', 'r', 'd', 'n', '1', '2', '3', '4', '5', '6', '7', '8', '9'].forEach(function (k2) { delete S.keys[k2]; });   // (dev1348) r, was l: L is the Lock
        S.focusMap.fb = null;
        if (v.zsel >= zs.length) v.zsel = zs.length - 1;
        if (v.zsel < 0 && zs.length) v.zsel = 0;
        zs.forEach(function (z, i) {
          var e = cbEl('div', 'sal-cb-item' + (i === v.zsel ? ' sal-cb-sel' : ''));
          e.appendChild(cbCap(String(i + 1)));
          e.appendChild(cbEl('div', 'sal-cb-what', zLabel(z)));
          e.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); v.zsel = i; fastQ(); });
          zList.appendChild(e);
          S.keys[String(i + 1)] = function () { v.zsel = i; fastQ(); };
        });
        if (zs.length > 1) S.keys.n = function () { v.zsel = (v.zsel + 1) % zs.length; fastQ(); };
        var it = zs[v.zsel];
        if (!it) return;
        var zChip = function (letter, text, fn, on) {
          var c = cbEl('div', 'sal-cb-chip' + (on ? ' on' : ''));
          c.setAttribute('role', 'button');
          c.appendChild(cbCap(letter.toUpperCase()));
          c.appendChild(cbEl('span', '', text));
          var run = function () { fn(); fastQ(); };
          c.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); run(); });
          S.keys[letter] = run;
          return c;
        };
        var cur = function () { return zones()[v.zsel]; };
        var r1 = cbEl('div', 'sal-cb-row'), r2 = cbEl('div', 'sal-cb-row');
        r1.appendChild(cbEl('label', '', 'Zone ' + (v.zsel + 1)));
        // Y: right or wrong. A zone with * is right; with no * at all, every zone is.
        r1.appendChild(zChip('y', it.ok ? '✔ a right one' : '✘ a wrong one', function () {
          var all = zones(), okNow = all.map(function (z) { return !!z.ok; });
          if (all[v.zsel] && all[v.zsel].head) { cbToast('The zone on the first line is the one to click: it is always right'); return; }   // (dev1346)
          okNow[v.zsel] = !okNow[v.zsel];
          if (!okNow.some(Boolean)) { cbToast('One zone has to be a right one'); return; }
          var every = okNow.every(Boolean);
          // (dev1346) the newer form: a further zone is right only with its *
          if (parsed().form === 2) { all.forEach(function (z, k3) { if (!z.head) { z.star = okNow[k3]; setLine(z.li, QA.zone(z, z.star)); } }); return; }
          all.forEach(function (z, k3) { z.star = !every && okNow[k3]; setLine(z.li, QA.zone(z, z.star)); });
        }, !!it.ok));
        r1.appendChild(zChip('o', it.shape === 'oval' ? 'oval' : 'rectangle', function () {
          var z = cur(); if (!z) return;
          z.shape = z.shape === 'oval' ? 'rect' : 'oval'; zPut(z);
        }));
        var tC = zChip('r', 'turned ' + Math.round(it.tilt || 0) + '°' + (it.tilt ? ' (R = level)' : ''), function () {
          var z = cur(); if (!z) return;
          z.tilt = 0; zPut(z);
        }, !!it.tilt);
        wheel(tC, function (n) { var z = cur(); if (!z) return; z.tilt = QA.tilt(Math.round(z.tilt || 0) + n); zPut(z); });
        r2.appendChild(cbEl('label', '', ''));
        r2.appendChild(tC);
        r2.appendChild(cbDir('wheel: 1° a notch', 'span'));
        r2.appendChild(zChip('d', 'remove it', function () {
          var z = cur();
          if (z && z.head) { cbToast('It is the question’s own zone (its first line). K makes the question a multiple choice', 3200); return; }   // (dev1346)
          if (z) setLine(z.li, null);
        }));
        if (it.head) {   // (dev1346) what is said for it are the lines under the message
          zSel.appendChild(r1); zSel.appendChild(r2);
          zSel.appendChild(cbDir('What is said: up to three lines under the letter ac (right · wrong click · tries used up). E opens the text.'));
          return;
        }
        var rf = cbEl('div', 'sal-cb-row'), fi = cbEl('input');
        rf.appendChild(cbEl('label', '', 'Says'));
        fi.type = 'text'; fi.value = String(it.fb || '').replace(/\n/g, ' // ') + (it.note ? ' ' + it.note : ''); fi.spellcheck = false; fi.autocomplete = 'off';
        fi.setAttribute('data-kind', 'words');
        fi.style.flex = '1'; fi.style.minWidth = '0';
        fi.placeholder = 'Empty = "' + (it.ok ? Zq.askOk : Zq.askMiss) + '"';
        fi.addEventListener('input', function () { var z = cur(); if (!z) return; z.fb = fi.value; z.note = ''; zPut(z); fastQ(); });   // (dev1347) its "; note" is typed here too
        rf.appendChild(fi);
        S.focusMap.fb = fi;
        zSel.appendChild(r1); zSel.appendChild(r2); zSel.appendChild(rf);
        if (hadFb) { try { fi.focus(); fi.setSelectionRange(caret, caret); } catch (_) {} }
      };
      S.paint.push(zBuild);
      // the words go to the question row once the typing has stopped
      S.paint.push(function () {
        if (!QQ || QQ.err || QQ.lock || S.lock) return;
        clearTimeout(qqT); qqT = 0;
        if (qKeyOf(v.text) === qqKey) return;
        qqT = setTimeout(function () { if (cb === S && S.vals === v) qWrite(false); }, 500);
      });
      S.pzOff = function () { clearTimeout(qqT); qqT = 0; qDetach(); };

      // In V: the question as the viewer will see it, on the picture; the
      // zones with their handles; the text box.
      if (inV && S.content && Zq) {
        Zq.css();
        var layQ = cbEl('div', 'sal-cb-pz'), pbq = cbEl('div', 'sal-pz sal-cb-pzbox qq');
        pbq.style.opacity = '1';
        layQ.appendChild(pbq);
        S.content.appendChild(layQ);
        var dragQ = null, bKey = '', lOn = true, lHb = null, curB = null;
        var rr = function (x) { return Math.round(x * 10) / 10; };
        var boxPlace = function () {
          if (!boxEl || !curB) return;
          var b = curB, w = Math.max(Math.min(440, b.w), b.w * 0.74), h = Math.max(Math.min(300, b.h), b.h * 0.7);
          boxEl.style.left = (b.x + (b.w - w) / 2) + 'px'; boxEl.style.top = (b.y + (b.h - h) / 2) + 'px';
          boxEl.style.width = w + 'px'; boxEl.style.height = h + 'px';
        };
        boxClose = function () {
          if (!boxEl) return;
          boxEl.remove(); backEl.remove();
          boxEl = boxTa = backEl = null;
          S.qbox = null; S.qboxClose = null;
          if (qqT) qWrite(false); else fastQ();
        };
        boxOpen = function () {
          if (boxEl || cb !== S || S.vals !== v) return;
          if (S.lock) { cbToast('Nothing can be written from here: ' + S.lock, 2800); return; }
          if (!QQ || QQ.err || QQ.lock) {
            cbToast((QQ && (QQ.err || QQ.lock)) || 'No question row', 3200);
            if (S.focusMap.qrow) { try { S.focusMap.qrow.focus(); } catch (_) {} }
            return;
          }
          // the picture behind it = the frame the question is asked on
          var p0 = qT0();
          try { if (qSeek && p0 != null && Math.abs(T.now() - p0) > 0.01) T.seek(p0); else if (!T.vid.paused) T.vid.pause(); } catch (_) {}
          backEl = cbEl('div', 'sal-cb-qback');
          shield(backEl);
          backEl.title = 'Click here to close the box';
          backEl.addEventListener('click', function (e) { e.preventDefault(); boxClose(); });
          boxEl = cbEl('div', 'sal-cb-qbox');
          shield(boxEl);
          boxEl.addEventListener('wheel', function (e) { e.stopPropagation(); });
          // (dev1348) its heading, and the directions behind its ? button
          var Pb = parsed(), newer = Pb.form === 2 || !!Pb.lettered;   // (dev1350) else: an older question, without letters
          var hh = cbEl('div', 'sal-cb-h', 'Question' + (v.qn ? ' ' + v.qrow + '.' + v.qn : ', new in row ' + v.qrow));
          hh.style.margin = '0';
          hh.appendChild(cbHelpBtn(false));   // (every key is typing here)
          var hx = cbEl('div', 'sal-cb-x', '✕');
          hx.title = 'Close (Esc). It is saved as you type';
          hx.addEventListener('click', function (e) { e.preventDefault(); boxClose(); });
          hh.appendChild(hx);
          if (S.help) boxEl.classList.add('help');
          var hd = cbEl('div', 'sal-cb-dir');
          hd.innerHTML = newer
            ? '<b>First line: m [row] f(frame)</b> = multiple choice, <b>c [row] f(frame) and four numbers</b> = click (the numbers follow what you drag on the picture; row and frame = the picture they were drawn on). '
              + 'Then type <b>under each letter</b>; the words after its <b>;</b> are only a guide. Leave empty what you do not need. '
              + 'In the answers <b>*</b> = right and <b>Answer // words</b> = what is said. A line starting with <b>;</b> is a note.<br>'
              + 'Saved as you type. <b>Esc</b>, Ctrl+Enter or a click beside the box closes it.'
            : '<b>First line: the question.</b> Then one answer per line, <b>*</b> in front of the right one. '
            + '<b>Answer // words</b> = what the viewer is told on picking it. A line starting with <b>;</b> is a note. '
            + 'A line of four numbers is a click zone (H makes one; move it on the picture). '
            + '<b>[row] seconds</b> = the picture the question is from.<br>'
            + 'Saved as you type. <b>Esc</b>, Ctrl+Enter or a click beside the box closes it.';
          boxTa = cbEl('textarea');
          // (dev1347) a letter with nothing under it gets a line to type on
          // (that alone is not a change to be written)
          if (newer) {
            var asWas = qKeyOf(v.text) === qqKey, Lm = v.text.split('\n'), Mm = QA.marks(Lm);
            for (var im = Lm.length - 1; im >= 0; im--) if (Mm[im] && (im === Lm.length - 1 || Mm[im + 1])) Lm.splice(im + 1, 0, '');
            v.text = Lm.join('\n');
            if (asWas) qqKey = qKeyOf(v.text);
          }
          boxTa.spellcheck = true; boxTa.value = qShow();
          boxTa.setAttribute('data-kind', 'words');
          boxTa.placeholder = newer ? 'm S [' + rowUid + '] f3126\nq\nDoes a hermit crab have a nauplius stage?\nh\nA hint\na\nNo, it bypasses that stage // why would it?\n*Yes, in the egg\ne\nExplanatory text\n; a note for yourself'
            : 'Does a hermit crab have a nauplius stage?\nNo, it bypasses that stage\n*Yes, in the egg // Right: it is passed inside the egg\n; a note for yourself';
          boxTa.addEventListener('input', function () { v.text = QA.bare(boxTa.value); fastQ(); });
          boxEl.appendChild(hh); boxEl.appendChild(hd); boxEl.appendChild(boxTa);
          layQ.appendChild(backEl); layQ.appendChild(boxEl);
          S.qbox = boxEl; S.qboxClose = boxClose;
          lOn = true; layQ.style.display = '';
          boxPlace();
          // (dev1347) the cursor: after the question's words (under q or bc), or
          // on the empty line there; with no letters at the end, as before
          var bL = boxTa.value.split('\n'), bM = QA.marks(bL), b0 = -1, bj, bAt = boxTa.value.length;
          for (bj = 0; bj < bL.length && b0 < 0; bj++) if (bM[bj] === 'q' || bM[bj] === 'bc') b0 = bj;
          if (b0 >= 0) {
            var bEnd = Math.min(b0 + 1, bL.length - 1);
            for (bj = b0 + 1; bj < bL.length && !bM[bj]; bj++) if (bL[bj].trim()) bEnd = bj;
            bAt = bL.slice(0, bEnd + 1).join('\n').length;
          }
          try { boxTa.focus(); boxTa.setSelectionRange(bAt, bAt); } catch (_) {}
        };
        S.paint.push(function () { if (boxTa && qOther(boxTa)) boxTa.value = qShow(); });
        var grabZ = function (el, zi, mode) {
          shield(el);
          el.addEventListener('pointerdown', function (e) {
            if (e.button) return;
            e.preventDefault();
            var r = pbq.getBoundingClientRect(), it = zi === 'box' ? parsed().box : zones()[zi];
            if (!it || !(r.width > 0 && r.height > 0)) return;
            dragQ = { zi: zi, mode: mode, x: e.clientX, y: e.clientY, w: r.width, h: r.height, l: r.left, t: r.top,
              o: { x1: Math.min(it.x1, it.x2), y1: Math.min(it.y1, it.y2), x2: Math.max(it.x1, it.x2), y2: Math.max(it.y1, it.y2), tilt: it.tilt || 0 } };
            if (zi !== 'box' && v.zsel !== zi) { v.zsel = zi; fastQ(); }
          });
        };
        var dblOpen = function (el) {
          shield(el);
          el.title = 'Double-click to type the question and its answers';
          el.addEventListener('dblclick', function (e) { e.preventDefault(); boxOpen(); });
        };
        var qRedraw = function () {
          var b = Zq.box(T.host, T.vid);
          if (!b) return;
          curB = b;
          bKey = [b.x, b.y, b.w, b.h].map(Math.round).join(',');
          pbq.style.left = b.x + 'px'; pbq.style.top = b.y + 'px';
          pbq.style.width = b.w + 'px'; pbq.style.height = b.h + 'px';
          var view = QA.items(parsed()), items = view.items.concat(v.extra || []);
          var els = Zq.draw(pbq, items, b.w, b.h, view.msg, true), zi = -1;
          items.forEach(function (it, i) {
            var el = els[i];
            if (it.type === 'area') zi++;
            if (!el) return;
            if (it.type === 'area') {
              var z0 = zi;
              grabZ(el, z0, 'move');
              el.title = 'Drag it. Its two round corners size it, the green dot turns it';
              if (z0 === v.zsel) {
                el.classList.add('sal-cb-pzsel');
                [['tl', 'tail', 'left:0;top:0', 'a corner: drag it'], ['br', 'tip', 'left:100%;top:100%', 'a corner: drag it'],
                  ['rot', 'rot', 'left:100%;top:50%', 'drag round to turn it']].forEach(function (q) {
                  var h = cbEl('div', 'sal-cb-pzh ' + q[1]);
                  h.style.cssText = q[2];
                  h.title = q[3];
                  el.appendChild(h);
                  grabZ(h, z0, q[0]);
                });
              }
            } else if (it.type === 'qbox') {
              // (dev1346) the box the question and answers are fitted into
              grabZ(el, 'box', 'move');
              dblOpen(el);
              el.title = 'The box the question and its answers are fitted into: drag it, its two corners size it. Double-click to type';
              [['tl', 'tail', 'left:0;top:0'], ['br', 'tip', 'left:100%;top:100%']].forEach(function (q) {
                var h = cbEl('div', 'sal-cb-pzh ' + q[1]);
                h.style.cssText = q[2];
                h.title = 'a corner: drag it';
                el.appendChild(h);
                grabZ(h, 'box', q[0]);
              });
            } else if (it.type === 'q' || it.type === 'ans' || it.type === 'hint') dblOpen(el);   // (dev1347) hint
          });
          var mEl = pbq.querySelector('.sal-pz-msg');
          if (mEl) dblOpen(mEl);
          boxPlace();
        };
        var mvQ = function (e) {
          if (!dragQ) return;
          var isBox = dragQ.zi === 'box', it = isBox ? parsed().box : zones()[dragQ.zi], o = dragQ.o;
          if (cb !== S || S.vals !== v || !it) { dragQ = null; return; }
          e.preventDefault();
          var Wp = dragQ.w, Hp = dragQ.h, px = e.clientX - dragQ.x, py = e.clientY - dragQ.y;
          var a = o.tilt * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a);
          var cx = (o.x1 + o.x2) / 200 * Wp, cy = (o.y1 + o.y2) / 200 * Hp, hw = (o.x2 - o.x1) / 200 * Wp, hh = (o.y2 - o.y1) / 200 * Hp;
          var nx1 = o.x1, ny1 = o.y1, nx2 = o.x2, ny2 = o.y2, nt = o.tilt;
          if (dragQ.mode === 'move') {
            var dx = px / Wp * 100, dy = py / Hp * 100, mx = (o.x1 + o.x2) / 2, my = (o.y1 + o.y2) / 2;
            dx = Math.max(-mx, Math.min(100 - mx, dx)); dy = Math.max(-my, Math.min(100 - my, dy));   // its middle stays on the picture
            nx1 += dx; nx2 += dx; ny1 += dy; ny2 += dy;
          } else if (dragQ.mode === 'rot') {
            var ang = QA.tilt(Math.atan2(e.clientY - (dragQ.t + cy), e.clientX - (dragQ.l + cx)) * 180 / Math.PI);
            if (Math.abs(ang) < 3) ang = 0; else if (Math.abs(Math.abs(ang) - 90) < 3) ang = 90;
            nt = Math.round(ang);
          } else {
            // the corner held goes with the mouse; the one opposite stays where it is
            var sg = dragQ.mode === 'br' ? 1 : -1, ox = hw * c - hh * sn, oy = hw * sn + hh * c;
            var fx = cx - sg * ox, fy = cy - sg * oy, gx = cx + sg * ox + px, gy = cy + sg * oy + py;
            var vx = sg * (gx - fx), vy = sg * (gy - fy);
            var nhw = Math.max(3, Math.abs(vx * c + vy * sn) / 2), nhh = Math.max(3, Math.abs(-vx * sn + vy * c) / 2);
            var ncx = (fx + gx) / 2, ncy = (fy + gy) / 2;
            nx1 = (ncx - nhw) / Wp * 100; nx2 = (ncx + nhw) / Wp * 100; ny1 = (ncy - nhh) / Hp * 100; ny2 = (ncy + nhh) / Hp * 100;
          }
          if (isBox) {   // (dev1346) the first line's four numbers
            headEdit(function (h) { h.rect = { x1: rr(nx1), y1: rr(ny1), x2: rr(nx2), y2: rr(ny2) }; }, true);
            fastQ();
            return;
          }
          it.x1 = rr(nx1); it.y1 = rr(ny1); it.x2 = rr(nx2); it.y2 = rr(ny2); it.tilt = nt;
          zPut(it);
          fastQ();
        };
        var upQ = function () { dragQ = null; };
        window.addEventListener('pointermove', mvQ, true);
        window.addEventListener('pointerup', upQ, true);
        window.addEventListener('pointercancel', upQ, true);
        S.pzOff = function () {
          clearTimeout(qqT); qqT = 0;
          if (Zq.quiet) Zq.quiet(false);
          window.removeEventListener('pointermove', mvQ, true);
          window.removeEventListener('pointerup', upQ, true);
          window.removeEventListener('pointercancel', upQ, true);
          layQ.remove();
          boxEl = boxTa = backEl = null;
          qDetach();
        };
        S.paint.push(qRedraw);
        // each frame: shown only where a viewer would see it (the video standing
        // at Start), or while the text box is up
        S.pzTick = function () {
          var hb = T.host.style.bottom || '0px';
          if (T.still) layQ.style.top = T.host.offsetTop + 'px';   // (dev1354) a text page starts under its bar
          if (hb !== lHb) { lHb = hb; layQ.style.bottom = hb; }
          var on = !S.seen && !!T.vid.paused && !(Zq.holding && Zq.holding());
          var p0 = qT0();
          if (on && p0 != null) on = Math.abs(T.vid.currentTime - p0) < 0.01;
          if (boxEl) on = true;
          if (on !== lOn) { lOn = on; layQ.style.display = on ? '' : 'none'; }
          if (Zq.quiet) Zq.quiet(on);
          var b = Zq.box(T.host, T.vid), key = b ? [b.x, b.y, b.w, b.h].map(Math.round).join(',') : '';
          if (key && key !== bKey) qRedraw();
        };
        // a new question: straight into the box
        if (!cmd && !(opt && opt.vals)) setTimeout(function () { if (cb === S && S.vals === v) boxOpen(); }, 0);
      }
    } else if (kind === 'pause') {
      // (dev1311) PAUSE. Start and Duration (mouse wheel over their rows), then
      // what shows on the picture while the video waits: arrows and boxes of
      // words. In V they are drawn on the picture here and moved with the mouse.
      var Z = window._salPz, fastP = function () { S.pvFast = true; cbPaint(); S.pvFast = false; };
      var pzT0 = function () { return TIME_TOK.test(v.t0) ? cbSecs(v.t0) : null; };
      var canSeek = inV && typeof T.seek === 'function';
      if (inV) W.appendChild(cbNowLine());
      if (canSeek) {
        // (dev1321) no G: the video is at Start by itself
        // (dev1352) Go (at the top) shows it as a viewer sees it
      }
      // (dev1350) its frame; the drawing shows while the video stands on it
      var still0 = !!v.still, startRow = frRow('Start', 'f0', 'q');   // (dev1354) a still has neither a start, a wait nor an end
      if (still0) { startRow.style.display = 'none'; delete S.keys.q; }
      // (dev1316) the video waits, or plays on while they show (W flips it)
      var vidRow = row('Video', chip('w', function () { return v.plays ? 'plays on, shown Start to End' : 'waits at Start'; },
        function () { return v.plays; }, function () {
          if (v.ask) return;   // (dev1343) a question always waits
          v.plays = !v.plays;
          if (v.plays && !(cbDig(v.f1) && cbDig(v.f0) && +v.f1 >= +v.f0)) frSet('f1', (cbDig(v.f0) ? +v.f0 : 0) + PZ_WAIT_B * cbRate(v));
        }));
      // (dev1343) A QUESTION: this row in place of Video / Wait / End. J = one
      // try only (the right one is then shown) or as many as it takes.
      var askRow = row('Answering', chip('j', function () { return v.once ? 'one try, then the right one is shown' : 'the viewer tries until right'; },
        function () { return !!v.once; }, function () { if (v.ask) v.once = !v.once; }),
        cbDir('the video waits for the answer', 'span'));
      S.paint.push(function () { vidRow.style.display = v.ask || still0 ? 'none' : ''; askRow.style.display = v.ask ? '' : 'none'; });
      var durNote = cbEl('span', 'sal-cb-note', '');
      var durRow = row('Wait', box('dur', 'num', '6em', String(PZ_WAIT_B)), durNote,
        cbDir('0 = until the viewer goes on (a key or a tap; the key is kept as their choice) · wheel: 0.5 s', 'span'));
      wheel(durRow, function (n) {
        var d = parseFloat(v.dur);
        if (!(d >= 0)) d = PZ_WAIT_B;
        v.dur = String(Math.round(Math.max(0, Math.min(600, d + n * 0.5)) * 10) / 10);   // (dev1318) down to 0
      });
      // (dev1318) 0 = it waits until the viewer presses a key or taps
      var waitsForViewer = function () { return !v.plays && parseFloat(v.dur) === 0; };
      S.paint.push(function () {
        durNote.textContent = waitsForViewer() ? 'until the viewer presses a key or taps' : 'seconds';
      });
      // (dev1330) End: the paint takes the video to the last frame the drawing still shows
      var endRow = frRow('End', 'f1', 'e', 'the last frame they show on'), nowE = S.keys.e;
      if (inV) S.keys.e = function () { if (v.plays) nowE(); };
      if (still0) { delete S.keys.e; delete S.keys.w; }   // (dev1354)
      S.paint.push(function () {
        if (still0) { v.plays = !v.ask; durRow.style.display = endRow.style.display = 'none'; return; }   // (dev1354)
        durRow.style.display = v.plays || v.ask ? 'none' : '';             // (dev1343) a question has neither
        endRow.style.display = v.plays && !v.ask ? '' : 'none';
      });

      // (dev1318) MESSAGE: a box of words across the bottom of the picture, as
      // many lines as wanted (Enter = a new line, Ctrl+Enter writes the command).
      // Empty + Wait 0 = "Spacebar or tap to continue".
      if (v.msgSize == null) v.msgSize = 100;
      if (v.msg == null) v.msg = '';
      var mta = cbEl('textarea');
      mta.rows = 3; mta.value = v.msg; mta.spellcheck = false;
      mta.setAttribute('data-kind', 'words');
      mta.style.width = '100%'; mta.style.boxSizing = 'border-box';
      mta.addEventListener('input', function () { v.msg = mta.value; fastP(); });
      S.focusMap.msg = mta;
      var msgChip = chip('l', function () { return 'letters: ' + Math.round(v.msgSize) + '%'; }, function () { return Math.round(v.msgSize) !== 100; },
        function () { var k = 0; while (k < PZ_STEPS.length && PZ_STEPS[k] <= Math.round(v.msgSize)) k++; v.msgSize = PZ_STEPS[k % PZ_STEPS.length]; });
      wheel(msgChip, function (n) { v.msgSize = Math.max(20, Math.min(600, Math.round(v.msgSize) + n * 10)); });
      // (dev1319) dragged on the picture = put there; R = back to the bottom
      var msgHome = function () { v.msgX = null; v.msgY = null; };
      S.keys.r = function () { msgHome(); cbPaint(); };
      var msgR = cbBtn('R', 'back to the bottom', S.keys.r);
      var msgNote = cbEl('span', 'sal-cb-note', '');
      row('Message', msgChip, msgR, msgNote, cbDir((inV ? 'drag it on the picture · ' : '') + 'wheel: 10% a notch', 'span'));
      S.paint.push(function () {
        var placed = v.msgX != null && v.msgY != null;
        msgR.style.display = placed ? '' : 'none';
        msgNote.textContent = placed ? 'where you put it' : 'at the bottom';
      });
      W.appendChild(mta);
      S.paint.push(function () {
        if (mta.value !== v.msg) mta.value = v.msg;
        mta.placeholder = v.ask ? 'The question, or what to do ("Click on the megalopa"), at the bottom of the picture'   // (dev1343)
          : (waitsForViewer() ? 'Empty = "' + (Z ? Z.goOn : 'Spacebar or tap to continue') + '"' : 'Words at the bottom of the picture (Enter = a new line)');
      });

      W.appendChild(cbDir(inV
        ? 'On the picture: drag an arrow or a text box to move it; drag the two round ends of the picked arrow to turn or stretch it.'
        : 'Open this row in V and press Alt+V there to put these in place on the picture.'));
      var listEl = cbEl('div'), selEl = cbEl('div'), labels = [];
      W.appendChild(listEl);
      var addBar = cbEl('div', 'sal-cb-row');
      W.appendChild(addBar);
      W.appendChild(selEl);
      var KN = { block: 'block arrow', line: 'line arrow', curve: 'curved arrow', ring: 'ring' };
      var pzLabel = function (it) {
        if (it.type === 'text') { var w = cbTidy(it.text); return 'text box: ' + (w.length > 40 ? w.slice(0, 39) + '…' : (w || '(no words yet)')); }
        // (dev1343) a question's answer box / click area
        if (it.type === 'ans') { var aw = cbTidy(it.text); return (it.ok ? '✔ right answer: ' : '✘ wrong answer: ') + (aw.length > 34 ? aw.slice(0, 33) + '…' : (aw || '(no words yet)')); }
        if (it.type === 'area') return (it.ok ? '✔ right' : '✘ wrong') + ' click area' + (cbTidy(it.fb || '') ? ': ' + cbTidy(it.fb).slice(0, 30) : '');
        return (KN[it.style] || it.style) + ' · ' + it.color;
      };
      // (dev1343) with an answer in it, it is a question; without one it is a
      // TextArrow again (unless it was begun as a question)
      var askFix = function () {
        if (v.items.some(function (q) { return q.type === 'ans' || q.type === 'area'; })) { v.ask = true; v.plays = false; }
        else if (!v.askKind) v.ask = false;
      };
      var pzSizeStep = function (it) {
        var k = 0;
        while (k < PZ_STEPS.length && PZ_STEPS[k] <= Math.round(it.size)) k++;
        it.size = PZ_STEPS[k % PZ_STEPS.length];
      };
      var pzBuild = function () {
        var old = S.focusMap.words, had = !!old && document.activeElement === old, caret = had ? old.selectionStart : 0;
        var oldFb = S.focusMap.fb, hadFb = !!oldFb && document.activeElement === oldFb, caretFb = hadFb ? oldFb.selectionStart : 0;   // (dev1343)
        listEl.textContent = ''; selEl.textContent = ''; labels = [];
        ['k', 'c', 'z', 'x', 'd', 'n', 'f', 'o', 'y', '1', '2', '3', '4', '5', '6', '7', '8', '9'].forEach(function (k) { delete S.keys[k]; });   // (dev1330) f, o (dev1343) y
        S.focusMap.words = null; S.focusMap.fb = null;
        if (v.sel >= v.items.length) v.sel = v.items.length - 1;
        if (v.sel < 0 && v.items.length) v.sel = 0;
        var pick = function (i) { v.sel = i; pzBuild(); fastP(); };
        v.items.forEach(function (it, i) {
          var e = cbEl('div', 'sal-cb-item' + (i === v.sel ? ' sal-cb-sel' : ''));
          e.appendChild(cbCap(i < 9 ? String(i + 1) : '·'));
          labels[i] = cbEl('div', 'sal-cb-what', pzLabel(it));
          e.appendChild(labels[i]);
          e.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); pick(i); });
          listEl.appendChild(e);
          if (i < 9) S.keys[String(i + 1)] = function () { pick(i); };
        });
        if (!v.items.length) listEl.appendChild(cbEl('div', 'sal-cb-note', v.still ? 'Nothing on the page yet.' : 'Nothing on the picture yet: the video just waits.'));
        if (v.items.length > 1) S.keys.n = function () { pick((v.sel + 1) % v.items.length); };
        var it = v.items[v.sel];
        if (!it) return;
        var pzChip = function (letter, text, fn) {
          var c = cbEl('div', 'sal-cb-chip');
          c.setAttribute('role', 'button');
          c.appendChild(cbCap(letter.toUpperCase()));
          c.appendChild(cbEl('span', '', text));
          var run = function () { fn(); pzBuild(); fastP(); };
          c.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); run(); });
          S.keys[letter] = run;
          return c;
        };
        var r1 = cbEl('div', 'sal-cb-row'), r2 = cbEl('div', 'sal-cb-row');
        var isAns = it.type === 'ans', isArea = it.type === 'area', wordy = it.type === 'text' || isAns;   // (dev1343)
        r1.appendChild(cbEl('label', '', it.type === 'text' ? 'Words' : (isAns ? 'Answer' : (isArea ? 'Area' : 'Arrow'))));
        var lo = wordy ? 20 : 30, hi = wordy ? 600 : 400;
        var sizeC = null;
        if (!isArea) {
          sizeC = pzChip('z', 'size: ' + Math.round(it.size) + '%', function () { pzSizeStep(it); });
          wheel(sizeC, function (n) { it.size = Math.max(lo, Math.min(hi, Math.round(it.size) + n * 10)); pzBuild(); });
        }
        // (dev1343) Y: this answer / area is the right one, or a wrong one
        var okChip = function () {
          var c = pzChip('y', it.ok ? '✔ the right one' : '✘ a wrong one', function () { it.ok = !it.ok; });
          c.classList.toggle('on', !!it.ok);
          return c;
        };
        if (isArea) {
          r1.appendChild(okChip());
          r1.appendChild(cbDir('drag it; its two round corners size it', 'span'));
        } else if (wordy) {
          var wi = cbEl('input');
          wi.type = 'text'; wi.value = it.text; wi.spellcheck = false; wi.autocomplete = 'off';
          wi.setAttribute('data-kind', 'words');
          wi.style.flex = '1'; wi.style.minWidth = '0';
          wi.addEventListener('input', function () { it.text = wi.value; if (labels[v.sel]) labels[v.sel].textContent = pzLabel(it); fastP(); });
          r1.appendChild(wi);
          S.focusMap.words = wi;
          if (had) { try { wi.focus(); wi.setSelectionRange(caret, caret); } catch (_) {} }
          if (isAns) r1.appendChild(okChip());
        } else {
          r1.appendChild(pzChip('k', KN[it.style] || it.style, function () {
            it.style = Z.kinds[(Z.kinds.indexOf(it.style) + 1) % Z.kinds.length];
          }));
          r1.appendChild(pzChip('c', it.color, function () {
            it.color = Z.colors[(Z.colors.indexOf(it.color) + 1) % Z.colors.length];
          }));
        }
        r2.appendChild(cbEl('label', '', ''));
        if (sizeC) {
          r2.appendChild(sizeC);
          r2.appendChild(cbDir('mouse wheel: 10% a notch', 'span'));
        }
        if (it.type === 'arrow' && it.style === 'curve') {
          r2.appendChild(pzChip('x', 'bow the other way', function () { it.bend = it.bend === -1 ? 1 : -1; }));
        }
        r2.appendChild(pzChip('d', 'remove it', function () { v.items.splice(v.sel, 1); askFix(); }));
        selEl.appendChild(r1);
        // (dev1343) what the viewer is told on picking this answer / hitting this area
        if (isAns || isArea) {
          var rf = cbEl('div', 'sal-cb-row'), fi = cbEl('input');
          rf.appendChild(cbEl('label', '', 'Says'));
          fi.type = 'text'; fi.value = it.fb || ''; fi.spellcheck = false; fi.autocomplete = 'off';
          fi.setAttribute('data-kind', 'words');
          fi.style.flex = '1'; fi.style.minWidth = '0';
          fi.placeholder = 'Empty = "' + (Z ? (it.ok ? Z.askOk : (isAns ? Z.askNo : Z.askMiss)) : '') + '"';
          fi.addEventListener('input', function () { it.fb = fi.value; if (labels[v.sel]) labels[v.sel].textContent = pzLabel(it); fastP(); });
          rf.appendChild(fi);
          S.focusMap.fb = fi;
          if (hadFb) { try { fi.focus(); fi.setSelectionRange(caretFb, caretFb); } catch (_) {} }
          selEl.appendChild(rf);
        }
        // (dev1330) a text box's LOOK (Phil: "choice of fonts, sizes, and colors,
        // transparency"): F font, C letters, K box, O how see-through the box is.
        // Click or the key = the next one; the mouse wheel over a card goes both ways.
        if (it.type === 'text' && Z && Z.fonts) {
          var cyc = function (list, cur, n) { var k = list.indexOf(cur); if (k < 0) k = 0; return list[((k + n) % list.length + list.length) % list.length]; };
          var FN = { plain: 'plain', book: 'book (serif)', typewriter: 'typewriter', hand: 'handwriting', poster: 'poster' };
          if (!it.font) it.font = 'plain';
          if (!it.color) it.color = 'white';
          if (!it.box) it.box = 'black';
          if (it.alpha == null) it.alpha = Z.boxT;
          var swatch = function (c, name) {
            var s = cbEl('span', 'sal-cb-sw');
            s.style.background = Z.rgba(name, 1);
            c.appendChild(s);
            return c;
          };
          var fC = pzChip('f', 'font: ' + (FN[it.font] || it.font), function () { it.font = cyc(Z.fonts, it.font, 1); });
          fC.style.fontFamily = Z.fontCss(it.font);
          wheel(fC, function (n) { it.font = cyc(Z.fonts, it.font, n); pzBuild(); });
          var lC = swatch(pzChip('c', 'letters: ' + it.color, function () { it.color = cyc(Z.tcolors, it.color, 1); }), it.color);
          wheel(lC, function (n) { it.color = cyc(Z.tcolors, it.color, n); pzBuild(); });
          var bC = swatch(pzChip('k', 'box: ' + it.box, function () { it.box = cyc(Z.tcolors, it.box, 1); }), it.box);
          wheel(bC, function (n) { it.box = cyc(Z.tcolors, it.box, n); pzBuild(); });
          var aT = Math.round(it.alpha);
          var aC = pzChip('o', 'transparency: ' + aT + '%' + (aT === 0 ? ' (solid)' : (aT === 100 ? ' (no box)' : '')), function () {
            var st = [0, 20, 50, 80, 100], k = 0;
            while (k < st.length && st[k] <= Math.round(it.alpha)) k++;
            it.alpha = st[k % st.length];
          });
          wheel(aC, function (n) { it.alpha = Math.max(0, Math.min(100, Math.round(it.alpha) + n * 5)); pzBuild(); });
          var lr = function (label) {
            var r = cbEl('div', 'sal-cb-row');
            r.appendChild(cbEl('label', '', label));
            for (var q = 1; q < arguments.length; q++) r.appendChild(arguments[q]);
            selEl.appendChild(r);
          };
          lr('Font', fC);
          lr('Colours', lC, bC);
          lr('Box', aC, cbDir('of the box; the words stay solid · wheel: 5%', 'span'));
        }
        selEl.appendChild(r2);
      };
      var pzAdd = function (type) {
        if (!Z) return;
        if (v.items.length >= 12) { cbToast('At most 12 arrows and text boxes in one Pause'); return; }
        v.items.push(cbPzNew(v, type));
        v.sel = v.items.length - 1;
        askFix();   // (dev1343) an answer makes it a question
        pzBuild(); fastP();
        if ((type === 'text' || type === 'ans') && S.focusMap.words) { try { S.focusMap.words.focus(); S.focusMap.words.select(); } catch (_) {} }
      };
      S.keys.a = function () { pzAdd('arrow'); };
      S.keys.b = function () { pzAdd('text'); };
      S.keys.s = function () { pzAdd('ans'); };    // (dev1343)
      S.keys.h = function () { pzAdd('area'); };
      addBar.appendChild(cbBtn('A', 'add an arrow', S.keys.a));
      addBar.appendChild(cbBtn('B', 'add a text box', S.keys.b));
      addBar.appendChild(cbBtn('S', 'add an answer', S.keys.s));
      addBar.appendChild(cbBtn('H', 'add a click area', S.keys.h));
      pzBuild();

      // In V: the same drawing the viewer makes, on the picture, with handles.
      if (inV && S.content && Z) {
        Z.css();
        var lay = cbEl('div', 'sal-cb-pz'), pbox = cbEl('div', 'sal-pz sal-cb-pzbox');
        pbox.style.opacity = '1';
        lay.appendChild(pbox);
        S.content.appendChild(lay);
        var drag = null, boxKey = '', layOn = true, layHb = null;
        var lim = function (n) { return Math.round(Math.max(0, Math.min(100, n)) * 10) / 10; };
        var grab = function (el, i, mode) {
          shield(el);
          el.addEventListener('pointerdown', function (e) {
            if (e.button) return;
            e.preventDefault();
            var r = pbox.getBoundingClientRect(), it = v.items[i], o = {};
            if (!it || !(r.width > 0 && r.height > 0)) return;
            for (var k in it) o[k] = it[k];
            // (dev1343) an answer box with no place yet (it stood in the column): it starts from where it is
            if (it.type === 'ans' && (o.x == null || o.y == null)) {
              var er = el.getBoundingClientRect();
              o.x = (er.left - r.left) / r.width * 100; o.y = (er.top - r.top) / r.height * 100;
            }
            drag = { i: i, mode: mode, x: e.clientX, y: e.clientY, w: r.width, h: r.height, o: o };
            if (v.sel !== i) { v.sel = i; pzBuild(); }
            fastP();
          });
        };
        var pzRedraw = function () {
          var b = Z.box(T.host, T.vid);
          if (!b) return;
          boxKey = [b.x, b.y, b.w, b.h].map(Math.round).join(',');
          pbox.style.left = b.x + 'px'; pbox.style.top = b.y + 'px';
          pbox.style.width = b.w + 'px'; pbox.style.height = b.h + 'px';
          // (dev1318) the message too, as the viewer will show it
          var mt = String(v.msg || '').split('\n').map(cbTidy).join('\n').replace(/^\n+|\n+$/g, '');
          var mxy = v.msgX != null && v.msgY != null;   // (dev1319) and where it was put
          var els = Z.draw(pbox, v.items, b.w, b.h, Z.msg ? Z.msg({ msg: (mt || mxy) ? { text: mt, size: v.msgSize || 100,
            x: mxy ? v.msgX : null, y: mxy ? v.msgY : null } : null,
            t1: v.plays ? 1 : null, dur: parseFloat(v.dur), ask: !!v.ask }) : null, true);   // (dev1343) a question's answers too
          // (dev1319) the message box is dragged like a text box
          var mEl = pbox.querySelector('.sal-pz-msg');
          if (mEl) {
            shield(mEl);
            mEl.title = 'Drag it where it should be. R puts it back at the bottom';
            mEl.addEventListener('pointerdown', function (e) {
              if (e.button) return;
              e.preventDefault();
              var r = pbox.getBoundingClientRect(), m = mEl.getBoundingClientRect();
              if (!(r.width > 0 && r.height > 0)) return;
              drag = { mode: 'msg', x: e.clientX, y: e.clientY, w: r.width, h: r.height,
                o: { x: (m.left - r.left) / r.width * 100, y: (m.top - r.top) / r.height * 100 } };
            });
          }
          v.items.forEach(function (it, i) {
            if (!els[i]) return;
            grab(els[i], i, 'move');
            if ((it.type === 'text' || it.type === 'ans' || it.type === 'area') && i === v.sel) els[i].classList.add('sal-cb-pzsel');   // (dev1343)
          });
          var s = v.items[v.sel];
          if (s && (s.type === 'arrow' || s.type === 'area')) {   // (dev1343) a click area has two corners, as a ring
            [['x1', 'y1', 'tail'], ['x2', 'y2', 'tip']].forEach(function (q) {
              var h = cbEl('div', 'sal-cb-pzh ' + q[2]);
              h.style.left = s[q[0]] + '%'; h.style.top = s[q[1]] + '%';
              h.title = s.type === 'area' ? 'a corner of the click area: drag it'
                : (s.style === 'ring' ? 'a corner of the ring’s box: drag it' : ('the ' + q[2] + ': drag it'));
              pbox.appendChild(h);
              grab(h, v.sel, q[2]);
            });
          }
        };
        var mv = function (e) {
          if (!drag) return;
          if (drag.mode === 'msg') {   // (dev1319)
            if (cb !== S) { drag = null; return; }
            e.preventDefault();
            v.msgX = lim(drag.o.x + (e.clientX - drag.x) / drag.w * 100);
            v.msgY = lim(drag.o.y + (e.clientY - drag.y) / drag.h * 100);
            fastP();
            return;
          }
          var it = v.items[drag.i], o = drag.o;
          if (cb !== S || !it) { drag = null; return; }
          e.preventDefault();
          var dx = (e.clientX - drag.x) / drag.w * 100, dy = (e.clientY - drag.y) / drag.h * 100;
          if (it.type === 'text' || it.type === 'ans') { it.x = lim(o.x + dx); it.y = lim(o.y + dy); }   // (dev1343) an answer box too
          else if (drag.mode === 'tail') { it.x1 = lim(o.x1 + dx); it.y1 = lim(o.y1 + dy); }
          else if (drag.mode === 'tip') { it.x2 = lim(o.x2 + dx); it.y2 = lim(o.y2 + dy); }
          else {                                   // the whole arrow, kept inside the picture
            dx = Math.max(-Math.min(o.x1, o.x2), Math.min(100 - Math.max(o.x1, o.x2), dx));
            dy = Math.max(-Math.min(o.y1, o.y2), Math.min(100 - Math.max(o.y1, o.y2), dy));
            it.x1 = lim(o.x1 + dx); it.y1 = lim(o.y1 + dy); it.x2 = lim(o.x2 + dx); it.y2 = lim(o.y2 + dy);
          }
          fastP();
        };
        var up = function () { drag = null; };
        window.addEventListener('pointermove', mv, true);
        window.addEventListener('pointerup', up, true);
        window.addEventListener('pointercancel', up, true);
        S.pzOff = function () {
          if (Z.quiet) Z.quiet(false);   // (dev1316)
          window.removeEventListener('pointermove', mv, true);
          window.removeEventListener('pointerup', up, true);
          window.removeEventListener('pointercancel', up, true);
          lay.remove();
        };
        S.paint.push(pzRedraw);
        // each frame (cbOpenV's tick): out of the way while the video plays or
        // waits in a Pause of its own; drawn again when the picture's box changes
        S.pzTick = function () {
          var hb = T.host.style.bottom || '0px';
          if (T.still) lay.style.top = T.host.offsetTop + 'px';   // (dev1354)
          if (hb !== layHb) { layHb = hb; lay.style.bottom = hb; }
          var on = !S.seen && !!T.vid.paused && !(Z.holding && Z.holding());
          // (dev1320) only where a viewer would see it: a wait at its Start (that
          // one frame), a plays-on from Start to End
          var pt = T.vid.currentTime, p0 = pzT0();
          if (on && p0 != null) {
            if (v.plays) { var p1 = TIME_TOK.test(v.t1) ? cbSecs(v.t1) : null; on = pt >= p0 - 0.005 && (p1 == null || pt < p1); }
            else on = Math.abs(pt - p0) < 0.01;
          }
          if (on !== layOn) { layOn = on; lay.style.display = on ? '' : 'none'; }
          // (dev1316) while this copy is up, the viewer's own drawing stays hidden
          if (Z.quiet) Z.quiet(on);
          var b = Z.box(T.host, T.vid), key = b ? [b.x, b.y, b.w, b.h].map(Math.round).join(',') : '';
          if (key && key !== boxKey) pzRedraw();
        };
      }
    } else if (kind === 'popup') {
      var places = ['center', 'top', 'bottom'];
      if (inV && typeof T.vcShow === 'function') S.go = cbPopGo;   // (dev1321) up by itself, no G
      row('Place', chip('z', function () { return v.pos; }, function () { return v.pos !== 'center'; },
        function () { v.pos = places[(places.indexOf(v.pos) + 1) % 3]; }));
      area(9, 'one line of the popup per line');
    } else if (named) {
      // (dev1309) the name; for the two lines that SHOW a text, whether it exists
      var has = cbEl('span', 'sal-cb-note', ''), lower = function (s) { return s.toLowerCase(); };
      row(kind === 'var' ? 'Name' : 'Variable', box('name', 'words', '7em', kind === 'ovtxt' ? 'x' : 'a', lower), has);
      if (kind === 'var') {
        has.textContent = 'show it with "Opening popup showing a variable" or "Variable shown at the end"';
        has.classList.add('sal-cb-dir');   // (dev1348)
        area(11, '_c_ Click here to start, start');
      } else {
        S.paint.push(function () {
          var ok = !!cbVarOf(v.name);
          has.textContent = !v.name ? '' : (ok ? 'variable ' + v.name + ' is in this row' : 'no variable ' + v.name + ' yet: V makes it');
          has.className = 'sal-cb-note' + (v.name && !ok ? ' sal-cb-warn' : '');
        });
        // (dev1317) V: to the variable this line shows, to change it (a new
        // one with this name if the row has none yet)
        var toVar = function () {
          if (!NAME_OK.test(v.name)) { cbToast('Type the name of the variable first'); return; }
          var vc = cbVarOf(v.name), nm = v.name.toLowerCase();
          if (vc) { cbEdit(vc); return; }
          cbForm('var', null);
          if (cb && cb.kind === 'var') { cb.vals.name = nm; cbPaint(); }
        };
        S.keys.v = toVar;
        var vtop = cbEl('div', 'sal-cb-row');
        vtop.appendChild(cbBtn('V', 'change this variable', toVar));
        // (dev1321) the opening popup over the first frame, as this form has it: by itself
        if (kind === 'popv' && inV && typeof T.vcShow === 'function') S.go = cbPopGo;
        W.insertBefore(vtop, W.querySelector('.sal-cb-h').nextSibling.nextSibling);   // (dev1347) under the line below the heading
        if (kind === 'ovtxt') feRow();
        row('Clear', box('alpha', 'num', '6em', '0'), cbDir('how see-through the box is: 0 solid, 100 clear', 'span'));
        var places2 = ['center', 'top', 'bottom'];
        row('Place', chip('z', function () { return v.pos; }, function () { return v.pos !== 'center'; },
          function () { v.pos = places2[(places2.indexOf(v.pos) + 1) % 3]; }));
      }
    } else {
      area(5, 'one button per line');
    }

    var lineEl = cbEl('div', 'sal-cb-line', ''), errEl = cbEl('div', 'sal-cb-note', '');
    W.appendChild(lineEl);
    W.appendChild(errEl);
    S.paint.push(function () {
      var r = S.made = K.make(v);
      if (S.seen && S.seen.key !== cbSeeKey(S)) cbGoOff(true);   // (dev1352) something was changed: the developer's view
      lineEl.textContent = r.lines ? r.lines.join('\n') : '…';
      if (!r.err && !r.warn) S.err = false;
      errEl.textContent = r.err || r.warn || '';   // (dev1350) warn: it is written, but a viewer is not asked it yet
      errEl.className = S.err ? 'sal-cb-err' : 'sal-cb-note' + (r.warn ? ' sal-cb-warn' : '');   // red once Enter has been tried
      cbPreviewSoon();
      // (dev1330) an END time changed: the video to the last frame the overlay
      // still shows. The last good end is kept while one is being typed ("12."),
      // so "12.5" still moves it; switching a TextArrow to "plays on" does not.
      var e1 = S.goEnd ? S.goEnd() : null, endMoved = false;
      if (e1 != null && isFinite(e1)) {
        endMoved = S.goEndLast != null && e1 !== S.goEndLast;
        S.goEndLast = e1;
      }
      var a0 = endMoved && TIME_TOK.test(v.t0) ? cbSecs(v.t0) : null;
      if (endMoved && a0 != null && e1 > a0) {
        if (S.goAt) S.goLast = S.goAt();   // the start rule below has nothing more to do
        T.seek(cbLastShown(a0, e1));
      } else if (S.goAt) {
        // (dev1321) the video follows a change of the command's time
        var g = S.goAt();
        if (g != null && isFinite(g) && g !== S.goLast) { var was = S.goLast; S.goLast = g; if (was !== undefined) T.seek(g); }
      }
      cbAwSoon();   // (dev1321) written by itself once the changes stop
    });

    var bar = cbEl('div', 'sal-cb-row');
    bar.appendChild(cbBtn(words ? 'Ctrl+Enter' : 'Enter', inV && !S.lock ? 'Done' : 'Write it', cbWrite, 'go'));
    if (inV) S.keys.g = function () { cbGo(true); };   // (dev1352) its card is at the top
    if (cmd && !cmd.bad && kind !== 'var') {
      S.keys.t = cbTurn;
      bar.appendChild(cbBtn('T', cmd.off ? 'Switch on' : 'Switch off', cbTurn));
    }
    if (cmd && !inV) {   // (dev1348) V: DeleteCommand, at the top
      S.onDelete = cbRemove;
      bar.appendChild(cbBtn('Del', 'Remove', cbRemove));
    }
    bar.appendChild(cbBtn('Esc', inV ? 'Back' : 'Cancel', cbBack));
    W.appendChild(bar);
    W.appendChild(cbDir(hasCell
      ? 'In the Row box a letter is typed; hold Alt with it there. Everywhere else the letter alone works.'
      : 'Hold Alt with a letter key while typing in the box.'));
    var rn = cbRowNote();
    if (rn) W.appendChild(rn);
    cbPaint();
    // Xe: straight into the first box. V: only a new overlay needs typing (its row number).
    var first = hasCell ? S.focusMap.uid : (kind === 'var' && cmd ? S.focusMap.text : (S.focusMap.name || S.focusMap.text));
    if (kind === 'pause') first = inV ? null : S.focusMap.f0;   // (dev1311) in V nothing has to be typed
    if (first && (!inV || !cmd || words)) { try { first.focus(); if (cmd && first.select && hasCell) first.select(); } catch (_) {} }
    // (dev1319) a command opened in V takes the video to its place at once
    // (dev1321) and every change is written by itself; Ctrl+Z = back one
    // change, Ctrl+Shift+Z = back to how it was when it was opened
    if (inV) {
      S.goLast = S.goAt ? S.goAt() : null;
      if (cmd && !cmd.bad && !opt) {
        try { if (S.go) S.go(); else if (S.goLast != null && isFinite(S.goLast)) T.seek(S.goLast); } catch (_) {}
      }
      // (dev1329) a NEW overlay / TextArrow on a standing video: the video onto
      // its From, so it shows on the picture as soon as it has a row (Phil: "it
      // didn't show up immediately, though it did save and play later")
      if (!cmd && (kind === 'ov' || kind === 'pause') && T.vid && T.vid.paused && typeof T.seek === 'function'
          && S.goLast != null && isFinite(S.goLast) && Math.abs(T.now() - S.goLast) > 0.001) {
        try { T.seek(S.goLast); } catch (_) {}
      }
      if (!S.lock) {
        var st0 = { ftext: T.row.ftext || '', vals: cbCopyVals(v), cmd: S.cmd };
        S.aw = (opt && opt.aw) ? opt.aw : { hist: [], orig: st0, t: 0 };
        S.aw.cur = st0; S.aw.key = cbAwKey(S);
        W.appendChild(cbDir('Every change is written by itself. Ctrl+Z = back one change, Ctrl+Shift+Z = back to how it was when opened.'
          // (dev1350)
          + (v.qq ? ' That goes for the line above, which is all this row’s text gets. The words are kept in the question row as you type them; DeleteCommand takes the line out and leaves the words there.' : '')));
      }
    }
  }
  // (dev1321) AUTO-WRITE (V): the form's line goes into the row's text by
  // itself, 0.45 s after the last change, when it reads right.
  function cbCopyVals(v) { return JSON.parse(JSON.stringify(v)); }
  function cbAwKey(S) { var r = KIND[S.kind].make(S.vals); return r.err ? null : r.lines.join('\n'); }
  function cbAwSoon() {
    var S = cb;
    if (!S || !S.aw || S.view !== 'form') return;
    clearTimeout(S.aw.t); S.aw.t = 0;
    var k = cbAwKey(S);
    if (k == null || k === S.aw.key) return;
    // (dev1351) longer while a frame or a question's number is being typed
    // (3, 31, 310): half a number would move the line, or ask another question
    var ae = document.activeElement, F = S.focusMap, typing = !!ae && (ae === F.f0 || ae === F.f1 || ae === F.fe || ae === F.qn || ae === F.qrow);
    S.aw.t = setTimeout(function () { if (cb === S) cbAutoWrite(); }, typing ? 1500 : 450);
  }
  // The command of this kind that starts at or after `at` (where one was written).
  function cbNear(ed, kind, at) {
    var best = null;
    docCmds(ed.state.doc).forEach(function (c) { if (c.kind === kind && c.a >= at - 1 && (!best || c.a < best.a)) best = c; });
    return best;
  }
  function cbAutoWrite() {
    var S = cb;
    if (!S || !S.aw || S.view !== 'form') return;
    clearTimeout(S.aw.t); S.aw.t = 0;
    var kind = S.kind, r = KIND[kind].make(S.vals);
    if (r.err) return;
    var key = r.lines.join('\n');
    if (key === S.aw.key) return;
    var ed = S.tgt.editor, row = S.tgt.row, c = S.cmd, at;
    try {
      if (c) {
        c = cbFind(ed, c);
        if (!c) { cbToast('The text changed underneath. Esc, and open the command again', 3000); return; }
      }
      at = cbPlace(ed, c, r.lines, cbTOf(kind, S.vals));   // (dev1350) by its time
      at = cbRenum(ed, at);   // (dev1352)
    } catch (e) { cbBadWrite(S, e); return; }
    var prev = S.aw.cur, html = S.api.getFtext();
    cbCommit(kind);
    if ((row.ftext || '') !== html) return;   // not written (changed somewhere else): cbCommit said so
    S.cmd = cbNear(ed, kind, at);
    S.aw.hist.push(prev);
    S.aw.cur = { ftext: row.ftext || '', vals: cbCopyVals(S.vals), cmd: S.cmd };
    S.aw.key = key;
    // (dev1348) the picture put in again keeps to the row's lock: the command in
    // this form stays up all the same (a form that closes now stops the timer)
    if (!cbLockHides({ kind: kind, text: r.lines }, cbLockOf(S))) return;
    if (S.go) S.pvT = setTimeout(function () { if (cb === S && S.view === 'form' && S.go) S.go(true); }, 0);
    else { S.pvFast = true; cbPreviewSoon(); S.pvFast = false; }
  }
  // Ctrl+Z (orig false) / Ctrl+Shift+Z (orig true)
  function cbAwBack(orig) {
    var S = cb;
    if (!S || !S.aw || S.view !== 'form') return;
    var aw = S.aw, pending = !!aw.t, cv = S.vals;
    clearTimeout(aw.t); aw.t = 0;
    // (dev1350) a question's words are in its own row: they are kept, also the last ones typed
    if (S.qqFlush) { try { S.qqFlush(); } catch (_) {} clearTimeout(aw.t); aw.t = 0; }
    var st;
    if (orig) { st = aw.orig; aw.hist = []; }
    else if (pending) st = aw.cur;                 // the change not written yet
    else if (aw.hist.length) st = aw.hist.pop();
    else { cbToast('Nothing to undo: ' + (cv.qq ? 'the line is as it was when opened (the question’s words are kept as you type them)' : 'this is how it was when opened'), cv.qq ? 3200 : 0); return; }
    var T = S.tgt, row = T.row, ed = T.editor;
    // (dev1348) (changed somewhere else, and the command is not where it was: no other one is taken for it)
    if (st.moved && st.cmd && (row.ftext || '') === st.ftext && !cbFind(ed, st.cmd)) { cbToast('The text changed underneath. Esc, and open the command again', 3000); return; }
    if ((row.ftext || '') !== st.ftext) {
      if ((row.ftext || '') !== S.base) { cbToast('This row’s text was changed somewhere else. Esc and open it again', 3500); return; }
      // (dev1348) back to what the last change began from: that change is undone,
      // not one more; else Ctrl+Z in the list would do it again
      var top = S.undo[S.undo.length - 1];
      if (!orig && top && (top.ftext || '') === st.ftext) S.undo.pop();
      else S.undo.push({ ftext: row.ftext, mod: row.DateModified });
      row.ftext = st.ftext;
      S.base = row.ftext;
      if (typeof isoNow === 'function') row.DateModified = isoNow();
      S.wrote = true;
      try { if (typeof window.save === 'function') window.save(); } catch (_) {}
      try { S.api.editor.commands.setContent(row.ftext, false); } catch (_) {}
      S.pv = false; S.pvLine = null; S.vcFake = false;
      try { if (typeof T.remount === 'function') T.remount(S.kind); } catch (_) {}
    }
    var c = st.cmd ? (cbFind(ed, st.cmd) || cbNear(ed, st.cmd.kind, st.cmd.a)) : null;
    var nv = cbCopyVals(st.vals);
    if (nv.qq && cv.qq) {
      // (dev1350) the line goes back, the question's words do not; its first line
      // goes along with the frame (lk). Back to another question: that one's words.
      if (nv.qn && (nv.qn !== cv.qn || nv.qrow !== cv.qrow)) { nv.text = (cbQqLines(nv.qrow, nv.qn) || []).join('\n'); nv.lk = nv.f0 + '/' + nv.fps; }
      else ['text', 'qn', 'qrow', 'wrote', 'got', 'pick', 'lk', 'zsel'].forEach(function (k) { nv[k] = cv[k]; });
    }
    aw.cur = { ftext: st.ftext, vals: nv, cmd: st.cmd };
    cbForm(S.kind, c, { vals: cbCopyVals(nv), aw: aw });
    // the video to where it now is
    try { if (S.go) S.go(); else if (S.goAt) { var g = S.goAt(); if (g != null) S.tgt.seek(g); } } catch (_) {}
    cbToast(orig ? 'Back to how it was when opened' : 'Back one change', 1400);
  }
  // (dev1319) Alt+wheel in V: the next (dir 1) / previous (-1) command of this
  // row in time order, opened in its form (which goes to its place). From the
  // list: the first one after / before where the video stands.
  function cbStep(dir) {
    var S = cb;
    if (!S || S.mode !== 'v') return;
    var T = S.tgt;
    var cmds = cbShown(S).filter(function (c) { return !c.bad && !c.noform && !c.hasImg; });   // (dev1348) of the tab
    if (!cmds.length) { cbToast('This row has no ' + (cbTab === 'all' ? 'commands' : (cbTab === 'quiz' ? 'questions' : 'overlay commands')) + ' yet'); return; }
    var i = -1;
    if (S.view === 'form' && S.cmd) {
      for (var k = 0; k < cmds.length; k++) if (cbSame(cmds[k], S.cmd)) { i = k; break; }
    }
    var n;
    if (i >= 0) n = i + dir;
    else {
      var now = T.now ? T.now() : 0;
      n = -1;
      if (cbStill()) n = dir > 0 ? 0 : cmds.length - 1;   // (dev1354) no time to go by: the first / the last
      else if (dir > 0) { for (var a = 0; a < cmds.length; a++) if (cmds[a].t > now + 0.05) { n = a; break; } if (n < 0) n = cmds.length; }
      else { for (var b2 = cmds.length - 1; b2 >= 0; b2--) if (cmds[b2].t < now - 0.05) { n = b2; break; } }
    }
    if (n < 0 || n >= cmds.length) { cbToast(dir > 0 ? 'That was the last command' : 'That was the first command'); return; }
    cbTabFit(S);
    cbEdit(cmds[n]);
  }
  // (dev1348) a TextArrow that got an answer box is a question now: the tab it
  // is not in gives way to All before the list comes up
  function cbTabFit(S) {
    if (!S || S.mode !== 'v' || S.view !== 'form' || !S.vals) return;
    var v = S.vals;
    if (!cbInTab({ kind: S.kind === 'pause' && (v.qq || v.ask) ? 'ask' : S.kind, text: [''] })) cbTab = 'all';
  }
  function cbBack() {
    var S = cb;
    if (S.mode === 'v' && S.view !== 'list') { cbTabFit(S); cbListView(); return; }
    cbClose();
  }
  // V: the hidden editor's text into the row, onto disk and onto the picture.
  function cbCommit(kind) {
    var S = cb, T = S.tgt, row = T.row, html = S.api.getFtext();
    if (html === (row.ftext || '')) return;
    try { cbRenum(T.editor); html = S.api.getFtext(); } catch (e0) { console.warn('[cb] numbers', e0); }   // (dev1352)
    // Something else changed this row's text since the panel read it: writing
    // now would put the old text back over that change.
    if ((row.ftext || '') !== S.base) {
      try { S.api.editor.commands.setContent(row.ftext || '', false); } catch (_) {}
      S.base = row.ftext || '';
      // (dev1348) the steps back belong to the old text: Ctrl+Z would put that over the other change
      S.undo = [];
      if (S.aw) { S.aw.hist = []; S.aw.orig = S.aw.cur = { ftext: S.base, vals: S.aw.cur.vals, cmd: S.aw.cur.cmd, moved: true }; }
      cbToast('This row’s text was changed somewhere else, so nothing was written. Do it again', 4000);
      return;
    }
    S.undo.push({ ftext: row.ftext, mod: row.DateModified });
    row.ftext = html;
    S.base = html;
    if (typeof isoNow === 'function') row.DateModified = isoNow();
    S.wrote = true;
    try { if (typeof window.save === 'function') window.save(); } catch (e) { console.warn('[cb] save failed', e); }
    var stale = false;
    try { stale = (typeof _mlStale !== 'undefined') && !!_mlStale; } catch (_) {}
    if (stale) cbToast('NOT ON DISK: another tab saved ml.json. Reload with Ctrl+R and do it again', 6000);
    S.pv = false; S.pvLine = null;
    S.vcFake = false;   // (dev1317) the remount puts up the row's own popup
    try { if (typeof T.remount === 'function') T.remount(kind); } catch (e2) { console.warn('[cb] remount failed', e2); }
  }
  function cbDone(kind) {
    var S = cb;
    if (S.mode === 'xe') { cbClose(); return; }   // the editor saves by itself
    cbTabFit(S);
    cbCommit(kind);
    cbListView();
  }
  function cbWrite() {
    var S = cb;
    if (!S || S.view !== 'form') return;
    if (S.mode === 'xe' && S.kind === 'pause' && S.lkGo) { S.lkGo(); cbPaint(); }   // (dev1351) its first line goes along with Start
    if (S.qqFlush) { try { S.qqFlush(); } catch (_) {} }   // (dev1344) a question's words first: its line needs their number
    if (S.aw) { clearTimeout(S.aw.t); S.aw.t = 0; }   // (dev1321) Enter writes it now
    var kind = S.kind, r = KIND[kind].make(S.vals), ed = S.tgt.editor, c = S.cmd;
    if (r.err) {
      S.err = true;
      cbPaint();
      var f = S.focusMap[r.at];
      if (f) { try { f.focus(); if (f.tagName === 'INPUT') f.select(); } catch (_) {} }
      return;
    }
    // (dev1351) nothing was changed: an older line stays as it is
    if (S.mode === 'v' && c && !c.bad && S.aw && S.aw.key === r.lines.join('\n')) { cbDone(kind); return; }
    try {
      if (c) {
        c = cbFind(ed, c);
        if (!c) { cbToast('The text changed underneath. Close this and open the command again', 3000); return; }
      }
      if (S.mode === 'v') cbPlace(ed, c, r.lines, cbTOf(kind, S.vals));   // (dev1350) by its time
      else if (c) cbPut(ed, c, r.lines, null);
      else {
        try { cbPut(ed, null, r.lines, cbXeAt(ed)); }
        catch (e1) { var n = ed.state.doc.content.size; cbPut(ed, null, r.lines, { from: n, to: n }); }
      }
    } catch (e) { cbBadWrite(S, e); return; }
    cbDone(kind);
  }
  function cbChange(fn) {
    var S = cb;
    if (!S || S.view !== 'form' || !S.cmd) return;
    if (S.qqFlush) { try { S.qqFlush(); } catch (_) {} }   // (dev1350) words still waiting go to the question row
    if (S.aw && S.aw.t) cbAutoWrite();                // (dev1351) a change still waiting is written first
    if (S.aw) { clearTimeout(S.aw.t); S.aw.t = 0; }   // (dev1321)
    var kind = S.kind, c = cbFind(S.tgt.editor, S.cmd);
    if (!c) { cbToast('The text changed underneath. Close this and open the command again', 3000); return; }
    try { if (fn(S.tgt.editor, c) === false) return; }
    catch (e) { console.warn('[cb] change failed', e); cbToast('Could not change the line: ' + ((e && e.message) || e), 3000); return; }
    cbDone(kind);
  }
  function cbRemove() { cbChange(cbDrop); }
  function cbTurn() { cbChange(cbFlip); }
  // (dev1348) DELETECOMMAND (Phil: "will erase command, make control z undo
  // this"), beside AddCommand. In a form it erases the command that is open. In
  // the list the Del key erases the one the mouse is on (yellow edge); the card
  // itself asks which one, since the mouse crosses others on its way up to it.
  function cbDelete(byKey) {
    var S = cb;
    if (!S || S.mode !== 'v') return;
    if (S.lock) { cbToast('Nothing can be written from here: ' + S.lock, 2800); return; }
    if (S.view === 'form') { cbDelForm(); return; }
    if (S.view !== 'list') return;
    if (byKey && S.active) { cbDelCmd(S.active); return; }
    if (S.delPick) { cbListView(); return; }   // pressed again: never mind
    cbListView();
    if (!S.list.length) { cbToast('Nothing here to delete', 2000); return; }
    S.delPick = true;
    S.wrap.classList.add('delpick');
    S.topEl.appendChild(cbEl('div', 'sal-cb-which', 'Delete which one? Click it, or press its number. Esc = none.'));
  }
  function cbDelForm() {
    var S = cb, v = S.vals, c = null;
    // (dev1350) a question that is in its row already: its line first, then it can go
    if (!S.cmd && v && v.qq && v.wrote && S.aw && S.aw.t) { try { cbAutoWrite(); } catch (_) {} }
    if (!S.cmd) {
      // a new one that is nowhere yet: what waits to be written is let go
      if (S.aw) { clearTimeout(S.aw.t); S.aw = null; }
      S.qqFlush = null;
      cbListView();
      cbToast(v && v.qq && v.wrote ? 'Not asked here. Its words are in row ' + v.qrow + ', question ' + v.qn : 'Nothing of it had been written: gone', 2600);
      return;
    }
    // a change still waiting is written first, so Ctrl+Z brings back the latest
    if (S.qqFlush) { try { S.qqFlush(); } catch (_) {} }
    if (S.aw && S.aw.t) { try { cbAutoWrite(); } catch (_) {} }
    if (S.cmd) c = cbFind(S.tgt.editor, S.cmd);
    if (!c) { cbToast('The text changed underneath. Esc, and open the command again', 3000); return; }
    cbDelCmd(c);
  }
  function cbDelCmd(c0) {
    var S = cb, T = S.tgt, ed = T.editor, c = cbFind(ed, c0);
    if (S.lock) { cbToast('Nothing can be written from here: ' + S.lock, 2800); return; }
    if (!c) { cbListView(); cbToast('The text changed underneath. Try again', 2600); return; }
    var name = c.bad ? c.text[0] : cbWhat(c);
    name = name.length > 60 ? name.slice(0, 59) + '…' : name;
    if (S.aw) { clearTimeout(S.aw.t); S.aw.t = 0; }
    var n = S.undo.length, vc = !c.ov;   // (a popup, a variable, the end choices: the opening box must not come up mid-video)
    try { cbDrop(ed, c); }
    catch (e) {
      console.warn('[cb] delete failed', e);
      try { S.api.editor.commands.setContent(S.base, false); } catch (_) {}
      cbListView();
      cbToast('Could not delete it: ' + ((e && e.message) || e), 3000);
      return;
    }
    cbCommit('ov');
    var u = S.undo.length > n ? S.undo[S.undo.length - 1] : null;
    if (!u) { cbListView(); return; }   // not written: cbCommit said why
    u.del = name; u.cmd = c;
    if (vc) cbRemountAll(S);
    S.active = null;
    cbListView();
    cbSaid('Deleted: ' + name + (c.ov && c.ov.ref ? ', here. Its words stay in row ' + c.ov.ref.uid : '') + '. Ctrl+Z brings it back', c.ov && c.ov.ref ? 4200 : 3200);
  }
  // (dev1351) A question's Start went back with Ctrl+Z in the list: its first
  // line goes back too. was / now = the commands before and after.
  function cbHeadsBack(S, was, now) {
    var Z = window._salPz, lc = function (s) { return String(s).toLowerCase(); }, uid = lc(S.tgt.row.UID);
    var key = function (c) { return lc(c.ov.ref.uid + '.' + c.ov.ref.n); };
    var refs = function (A) { return A.filter(function (c) { return c.ov && c.ov.ref && c.ov.nl; }); };
    var not = function (A, B) { return refs(A).filter(function (a) { return !refs(B).some(function (b) { return key(a) === key(b) && Math.abs(a.ov.t0 - b.ov.t0) < 0.02; }); }); };
    var gone = not(was, now);
    not(now, was).forEach(function (a) {
      var b = gone.filter(function (g) { return key(g) === key(a); })[0], L = b && cbQqLines(a.ov.ref.uid, a.ov.ref.n), P = L && Z.qq.parse(L);
      var h = P && P.form === 2 ? P.heads.filter(function (x) { var t = Z.qq.secs(x); return lc(x.uid) === uid && t != null && Math.abs(t - b.ov.t0) < 0.02; })[0] : null;
      if (!h) return;
      h.t = +a.ov.f0; h.ts = String(a.ov.f0); h.frame = true; h.fps = a.ov.fps === 30 ? 0 : a.ov.fps;
      L[h.li] = Z.qq.typeLine(h);
      var Q = cbQqOpen(S, a.ov.ref.uid);
      if (Q.err) return;
      if (!Q.lock) cbQqPut(Q, a.ov.ref.n, L);
      try { Q.api.editor.destroy(); } catch (_) {}
      Q.holder.remove();
    });
  }
  function cbUndo() {
    var S = cb, T = S.tgt, u = S.undo[S.undo.length - 1];
    if (!u) { cbToast('Nothing to undo'); return; }
    // (dev1348) changed somewhere else since: the old text must not go over that
    if ((T.row.ftext || '') !== S.base) {
      S.undo = [];
      S.base = T.row.ftext || '';
      try { S.api.editor.commands.setContent(S.base, false); } catch (_) {}
      cbListView();
      cbToast('This row’s text was changed somewhere else, so nothing was undone', 4000);
      return;
    }
    var was = cbAll(S);   // (dev1351)
    S.undo.pop();
    T.row.ftext = u.ftext == null ? '' : u.ftext;   // '' and not absent: an absent ftext reads as "stripped"
    S.base = T.row.ftext;
    T.row.DateModified = u.mod;
    try { if (typeof window.save === 'function') window.save(); } catch (_) {}
    try { S.api.editor.commands.setContent(T.row.ftext, false); } catch (_) {}
    try { cbHeadsBack(S, was, cbAll(S)); } catch (e) { console.warn('[cb] first lines', e); }
    S.pv = false; S.pvLine = null;
    if (S.aw) { clearTimeout(S.aw.t); S.aw = null; }   // (Ctrl+Z from a form the video opened)
    cbRemountAll(S);   // (dev1348) the opening box does not come up in the middle of the video
    if (u.cmd) {       // (dev1348) the one that is back is marked
      if (!cbInTab(u.cmd)) cbTab = 'all';
      S.active = u.cmd;
    }
    cbListView();
    cbSaid(u.del ? 'Back: ' + u.del : 'Back one change', 2400);
  }

  function cbOpenXe(editor, info) {
    cbClose();
    if (!editor || !editor.state) return false;
    cbCss();
    var wrap = cbEl('div', 'sal-cb sal-cb-float');
    wrap.id = 'salCbBox';
    shield(wrap);
    document.body.appendChild(wrap);
    var S = cb = { mode: 'xe', tgt: { editor: editor, row: info && info.row }, wrap: wrap, off: [], raf: 0, undo: [],
      keys: {}, paint: [], view: '' };
    // a press anywhere else closes it
    var away = function (e) { if (cb === S && !wrap.contains(e.target) && !(S.rec && S.rec.el.contains(e.target))) cbClose(); };   // (dev1325) the recent-rows sheet is part of it
    document.addEventListener('pointerdown', away, true);
    S.off.push(function () { document.removeEventListener('pointerdown', away, true); });
    // The text gives up the keyboard while the box is up (its cursor place is
    // kept), so no key can land in it; closing the box hands it back.
    try { editor.view.dom.blur(); } catch (_) {}
    if (S.tgt.row && cbQqIs(S.tgt.row)) { cbQqView(); return true; }   // (dev1347) no video here: a question is what it takes
    var c = cbAtCursor(editor);
    if (c) cbForm(c.kind, c); else cbPickView();
    return true;
  }
  // (dev1347) Alt+V in Xe on a QUESTION ROW (ltype q): an empty question is put
  // in at the end of its text, with the next number, the letters of its
  // sections and the guides beside them (Phil: "Lines for me to insert quiz
  // questions should have letters between sections (with ; explanation as
  // guides)"). It is the editor's own text from then on: its undo and its save.
  function cbQqView() {
    var S = cb, W = S.wrap;
    cbReset('qnew');
    W.appendChild(cbHead('New question in this row', 'press its number'));
    S.list = [['m', 'Multiple choice', 'q question · h hint · a answers · e explanatory text'],
      ['c', 'Click on the picture', 'bc before the click · ac after it']].map(function (q, i) {
      var it = cbEl('div', 'sal-cb-item'), what = cbEl('div', 'sal-cb-what', q[1]);
      it.appendChild(cbCap(String(i + 1)));
      what.appendChild(cbEl('small', 'sal-cb-dir', q[2]));
      it.appendChild(what);
      it.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); cbQqNew(q[0]); });
      W.appendChild(it);
      return q[0];
    });
    W.appendChild(cbDir('It goes in at the end of the text, with the next number. Type under each letter; '
      + 'what follows its ; is only a guide and can stay. The video asks it with a line of its own in ITS text, like "f3126 quiz 3307.5": '
      + 'open the video’s ControlOverlay panel (Alt+V), where it is listed as not asked yet, and click it. Esc closes this.'));   // (dev1350)
  }
  function cbQqNew(type) {
    var S = cb, ed = S.tgt.editor, Z = window._salPz;
    if (!Z || !Z.qq) { cbToast('The question command did not load', 2800); return; }
    try {
      var st = ed.state, sch = st.schema, hrT = sch.nodes.horizontalRule, pT = sch.nodes.paragraph, mx = 0, uid = '', B = [], m, h;
      st.doc.forEach(function (node, off) {
        B.push({ to: off + node.nodeSize, hr: node.type === hrT, empty: node.type === pT && !node.content.size });
        // the next number, and the row the last question was asked in
        if (node.isTextblock) node.textBetween(0, node.content.size, '\n', '\n').split('\n').forEach(function (t) {
          t = t.replace(/\s+/g, ' ').trim();
          if ((m = Z.qq.head.exec(t)) && /^\d+$/.test(m[1])) mx = Math.max(mx, +m[1]);
          if ((h = Z.qq.type(t))) uid = h.uid;
        });
      });
      var e = B.length, at = 0, n = [], cur = 0;
      while (e > 0 && B[e - 1].empty) e--;
      if (e > 0) at = B[e - 1].to;
      if (e > 0 && !B[e - 1].hr && hrT) n.push(hrT.create());
      // (dev1351) a number a video still names is not used again
      if (S.tgt.row) while (cbQqUses(S.tgt.row.UID, mx + 1).length) mx++;
      var gs = type === 'c' ? '' : (uid && S.tgt.row && uid === String(S.tgt.row.UID) ? ' G' : ' S');   // (dev1355)
      var L = ['[' + (mx + 1) + ']', type + gs + ' [' + (uid || 'row') + '] f ; '
        + (type === 'c' ? 'row of the video, f + frame, four numbers = the zone to click, tilt17 turns it'
          : 'G general or S specific, row of the video, f + frame, then four numbers = the box it is fitted into (optional)')]
        .concat(Z.qq.guided(Z.qq.blank(type)).split('\n'));
      L.forEach(function (t) { n.push(pT.create(null, t ? sch.text(t) : null)); });
      // the cursor: on the first line, behind its f when the row is known, else in the empty line under q / bc
      var pos = at, k = 0;
      for (; k < n.length; k++) {
        if (n[k].isTextblock && n[k].textContent === L[1]) { cur = pos + 1 + L[1].indexOf('] f') + 3; break; }
        pos += n[k].nodeSize;
      }
      ed.view.dispatch(st.tr.insert(at, n));
      ed.commands.setTextSelection(uid ? cur : { from: cur - 6, to: cur - 3 });   // (no row known yet: the word row, to be typed over)
    } catch (err) {
      console.warn('[cb] new question failed', err);
      cbToast('Could not put the question in: ' + ((err && err.message) || err), 3500);
      return;
    }
    cbClose();
    try { ed.commands.scrollIntoView(); } catch (_) {}
  }
  // tgt = what only the viewer can give: { row, host, vid, live(), now(), dur(),
  // togglePlay(), seek(t), remount(kind) }.
  // (dev1323) FOLLOW. While the video plays (or a TextArrow holds it), the
  // panel shows the form of the overlay that is up; with none up it shows the
  // numbered list. Two or more up at once: the one that came up last (latest
  // start; Phil: "newest opened one is the one that shows"). Left alone: a
  // new command being made, the list of kinds, typing in a box, a row that
  // cannot be written. A form keeps its place while its own overlay is up or
  // less than 3 s ahead.
  // Windows: an overlay From-To; a TextArrow that plays on Start-End, one that
  // waits from its moment for 0.3 s (the video stands there while it waits);
  // the end ones from their seconds before the end on.
  // Where a command starts, in seconds (null = it has no moment of its own).
  // d = the video's length.
  function cbStartOfCmd(c, d) {
    if (!c || c.bad) return null;
    if (c.kind === 'ov' || c.kind === 'pause') return c.ov.t0;
    if (c.kind === 'popup' || c.kind === 'popv') return 0;
    if (!(d > 0 && isFinite(d))) return null;
    if (c.kind === 'ovend') return Math.max(0, d - c.ov.fromEnd);
    if (c.kind === 'ovtxt') return c.f && c.f.v ? Math.max(0, d - c.f.v.fromEnd) : null;
    if (c.kind === 'end') return d;
    return null;
  }
  function cbStartOfVals(kind, v, d) {
    var num = function (x) { return /^\d+(\.\d+)?$/.test(String(x)) ? parseFloat(x) : null; };
    if (kind === 'ov' || kind === 'pause') return TIME_TOK.test(v.t0) ? cbSecs(v.t0) : null;
    if (kind === 'popup' || kind === 'popv') return 0;
    if (!(d > 0 && isFinite(d))) return null;
    if ((kind === 'ovend' || kind === 'ovtxt') && num(v.secs) != null) return Math.max(0, d - num(v.secs));
    if (kind === 'end') return d;
    return null;
  }
  // (dev1352) GO (Phil: "immediately show quiz on that screen, toggling between
  // as user would see it and developer version. No need for 2 seconds before").
  // S.seen = { key, at, pop } while the picture is as a viewer sees it: the
  // question is up and can be answered, the form's handles and yellow frames
  // are gone. Nothing is written by it. G again, or Esc = back.
  function cbSeeKey(S) { return S.view === 'form' && S.vals ? (S.made && S.made.lines ? S.made.lines.join('\n') : '') + '|' + (S.vals.qq ? S.vals.text : '') : ''; }
  function cbSeePaint(S) {
    if (S.goBtn) S.goBtn.classList.toggle('on', !!S.seen && !S.press);
    if (S.seeEl) S.seeEl.style.display = S.seen && !S.press ? '' : 'none';
  }
  // the viewer's view taken away, the video left where it is
  function cbSeeEnd(S) {
    var Z = window._salPz, was = S.seen;
    if (!was) return;
    S.seen = null;
    if (Z && Z.showOff) Z.showOff();
    if (was.pop && S.view === 'list') { try { S.tgt.vcShow(null, true); } catch (_) {} }
    cbSeePaint(S);
  }
  // …and, for Go, the video back on the spot (it may have played on); stay = not that
  function cbGoOff(stay) {
    var S = cb, was = S && S.seen;
    if (!was) return;
    cbSeeEnd(S);
    if (!stay && was.at != null) S.tgt.seek(was.at);
  }
  // Command c of the row's text, put up as a viewer sees it. still = until it is
  // taken away. → '' , or why it cannot be shown.
  function cbSeeCmd(c, still) {
    var S = cb, T = S.tgt, Z = window._salPz, d = T.dur ? T.dur() : 0, at = cbStartOfCmd(c, d), pop = false;
    if (c.bad) return 'This line is not understood, so a viewer sees nothing of it';
    if (c.off) return 'Switched off: a viewer does not see it';
    if (c.dup) return 'Only the first one counts: a viewer does not see this one';
    if (cbLockHides(c, cbLockOf(S))) return 'Locked out: viewers do not see it';
    if (at == null) return 'It has no moment of its own in the video';
    if (c.ov && c.ov.nl && c.ov.f0 != null) at = cbMid(c.ov, c.ov.f0);
    else if (c.kind === 'ovend' || c.kind === 'ovtxt') at = Math.min(d, at + 0.5 / 30);
    cbSeeEnd(S);
    T.seek(at);
    if ((c.kind === 'popup' || c.kind === 'popv') && typeof T.vcShow === 'function') { pop = true; T.vcShow(null, false); }
    else if (typeof T.vcShow === 'function') T.vcShow(null, true);   // the opening box is not over it
    if (c.kind === 'pause' && c.ov.t1 == null && !(Z && Z.showNow && Z.showNow(c.ov.src, c.ov.ref, c.ov.t0, still)))
      return c.ov.ref ? 'Row ' + c.ov.ref.uid + ' has no question [' + c.ov.ref.n + '] with a right answer yet: a viewer is not asked it' : 'Nothing to show';
    S.seen = { key: cbSeeKey(S), at: at, pop: pop };
    cbSeePaint(S);
    return '';
  }
  // byKey = G was pressed. In the list it is then the command the mouse is on; a
  // click on the card takes the one last held or the next from where the video
  // is (the mouse crosses others on its way up to the card).
  function cbGo(byKey) {
    var S = cb;
    if (!S || S.mode !== 'v' || S.press || (S.view !== 'form' && S.view !== 'list')) return;
    if (S.delPick) cbListView();
    if (S.seen) { cbGoOff(); return; }
    var T = S.tgt, Z = window._salPz, d = T.dur ? T.dur() : 0, why = '', now = T.now();
    if (S.view === 'list') {
      var c = byKey ? S.active : null;
      if (!c && S.heldCmd && (S.list || []).some(function (x) { return cbSame(x, S.heldCmd); }) && Math.abs(cbStartOfCmd(S.heldCmd, d) - now) < 0.05) c = S.heldCmd;
      // (dev1354) a page without frames: what a viewer meets first is its first question
      if (!c && cbStill()) c = (S.list || []).filter(function (x) { return !x.off && !x.bad && x.ov && x.ov.still && x.ov.ask; })[0] || null;
      if (!c) (S.list || []).forEach(function (x) {
        var a = cbStartOfCmd(x, d);
        if (a != null && !x.off && a >= now - 0.05 && (!c || a < cbStartOfCmd(c, d))) c = x;
      });
      why = c ? cbSeeCmd(c, false) : cbStill() ? 'Nothing to show yet' : 'No command from here to the end of the video';
      if (why) cbToast(why, 3000);
      return;
    }
    if (S.kind === 'var') { cbToast('A named text has no moment of its own: Go on the popup or the line that shows it', 3000); return; }
    if (S.qbox && S.qboxClose) S.qboxClose();
    if (S.see && !S.see()) { var rw = S.made || {}; cbToast(rw.err || rw.warn || 'This question is not complete yet', 3000); return; }
    if (S.aw) { try { cbAutoWrite(); } catch (_) {} }   // what is shown is what is written
    cbPaint();
    var line = S.made && !S.made.err && S.made.lines ? S.made.lines[0] : null;
    if (!line) { S.err = true; cbPaint(); return; }
    if (S.cmd && S.cmd.off) { cbToast('Switched off: a viewer does not see it (T switches it on)', 3000); return; }
    var at = S.goAt ? S.goAt() : cbStartOfVals(S.kind, S.vals, d);
    if (S.kind === 'ov' && S.vals.side === 'end') at = cbMid(S.vals, S.vals.f0);
    if (S.kind === 'ov' || S.kind === 'ovend' || S.kind === 'pause') {
      clearTimeout(S.pvT);
      S.pvKeep = null; S.pvLine = null;
      cbPreview(line);                       // the picture with the line as the form has it
      S.pvShape = S.kind === 'pause' ? '' : cbShape(S.kind, S.vals);
    }
    if (S.go) S.go(); else if (at != null && isFinite(at)) T.seek(at);
    if (!/^pop/.test(S.kind) && !S.vcFake && typeof T.vcShow === 'function') T.vcShow(null, true);   // the opening box is not over it
    if (S.kind === 'pause' && !S.vals.plays) {
      if (Z.quiet) Z.quiet(false);
      var ref = S.vals.qq ? { uid: String(S.vals.qrow), n: String(S.vals.qn) } : null;
      if (!(Z.showNow && Z.showNow(line, ref, cbSecs(S.vals.t0), false))) { cbToast('Nothing to show yet', 2400); return; }
    }
    S.seen = { key: cbSeeKey(S), at: at, pop: false };
    if (S.pzTick) { try { S.pzTick(); } catch (_) {} }
    cbSeePaint(S);
    if (cbLockHides({ kind: S.kind, text: [line], ov: S.kind === 'pause' ? { ask: !!(S.vals.qq || S.vals.ask) } : null }, cbLockOf(S))) cbToast('The row’s Lock keeps this kind from viewers just now', 2800);
  }
  // (dev1352) HOLD THE MOUSE ON A COMMAND (Phil): its frame and what it shows,
  // until the mouse is let go; the video stays on that frame. Dragged over
  // another question of the same frame, it is asked before / after that one: the
  // numbers f3126.1 f3126.2 change under the mouse, and are written on letting go.
  var CB_HOLD = 280;
  function cbHoldStart(e, c, it) {
    var S = cb;
    if (!S || e.button || S.view !== 'list' || S.delPick || S.press) return;
    var p = S.press = { c: c, it: it, on: false, x: e.clientX, y: e.clientY, set: null, was: null, t: 0 };
    p.mv = function (ev) { if (S.press === p) cbHoldMove(p, ev); };
    p.up = function () { if (S.press === p) cbHoldEnd(false); };
    p.no = function () { if (S.press === p) cbHoldEnd(true); };
    window.addEventListener('pointermove', p.mv, true);
    window.addEventListener('pointerup', p.up, true);
    window.addEventListener('pointercancel', p.no, true);
    p.t = setTimeout(function () { if (cb === S && S.press === p && S.view === 'list') cbHoldOn(p); }, CB_HOLD);
  }
  function cbHoldOn(p) {
    var S = cb, why;
    p.on = true;
    p.it.classList.add('held');
    if (cbHoldSet(p)) p.was = p.set.slice();
    why = cbSeeCmd(p.c, true);
    if (why) cbToast(why, 2600);
    else S.heldCmd = p.c;
  }
  // the items of the questions that share its frame, as they stand in the list
  function cbHoldSet(p) {
    var f = p.c.ov;
    if (!p.c.ordN) return false;
    p.set = Array.from(cb.wrap.querySelectorAll('.sal-cb-item')).filter(function (x) {
      return x._cmd && x._cmd.ordN && x._cmd.ov.f0 === f.f0 && x._cmd.ov.fps === f.fps;
    });
    return p.set.length > 1;
  }
  function cbHoldMove(p, e) {
    if (!p.on) {   // moved before it counts as a hold: an ordinary press
      if (Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y) > 12) { clearTimeout(p.t); p.t = 0; }
      return;
    }
    if (!p.was || cb.lock) return;
    e.preventDefault();
    var i = p.set.indexOf(p.it), up = p.set[i - 1], dn = p.set[i + 1], mid = function (x) { var r = x.getBoundingClientRect(); return (r.top + r.bottom) / 2; };
    if (up && e.clientY < mid(up)) { up.parentNode.insertBefore(p.it, up); p.set.splice(i, 1); p.set.splice(i - 1, 0, p.it); }
    else if (dn && e.clientY > mid(dn)) { dn.parentNode.insertBefore(p.it, dn.nextSibling); p.set.splice(i, 1); p.set.splice(i + 1, 0, p.it); }
    else return;
    p.set.forEach(function (x, k) { x._when.textContent = window._salNl.number(x._when.textContent, k + 1); });
  }
  function cbHoldEnd(drop) {
    var S = cb, p = S && S.press;
    if (!p) return;
    S.press = null;
    clearTimeout(p.t);
    window.removeEventListener('pointermove', p.mv, true);
    window.removeEventListener('pointerup', p.up, true);
    window.removeEventListener('pointercancel', p.no, true);
    p.it.classList.remove('held');
    if (!p.on) return;
    S.eatClick = true;
    setTimeout(function () { S.eatClick = false; }, 60);
    cbSeeEnd(S);
    var moved = p.was && p.set.some(function (x, k) { return x !== p.was[k]; });
    if (!moved) return;
    if (drop) { if (S.view === 'list') setTimeout(function () { if (cb === S && S.view === 'list') cbListView(); }, 0); return; }
    cbReorder(p.set.map(function (x) { return x._cmd; }));
  }
  function cbTimeline(doc, d) {
    var out = [];
    docCmds(doc).forEach(function (c) {
      if (c.off || c.bad || c.dup || c.hasImg) return;
      var a = null, b = null;
      if (c.kind === 'ov') { a = c.ov.t0; b = c.ov.t1; }
      else if (c.kind === 'pause') { a = c.ov.t1 != null ? c.ov.t0 : c.ov.t0 - 0.02; b = c.ov.t1 != null ? c.ov.t1 : c.ov.t0 + 0.3; }
      else if ((c.kind === 'ovend' || c.kind === 'ovtxt') && d > 0 && isFinite(d)) {
        var fe = c.kind === 'ovend' ? c.ov.fromEnd : (c.f && c.f.v ? c.f.v.fromEnd : null);
        if (fe != null && isFinite(fe)) { a = Math.max(0, d - fe); b = d + 1; }
      }
      if (a != null && b > a) out.push({ c: c, a: a, b: b });
    });
    return out;
  }
  function cbFollow(S) {
    var T = S.tgt, vd = T.vid, Z = window._salPz;
    if (!vd || !(!vd.paused || (Z && Z.holding && Z.holding()))) return;
    if (S.seen || S.press) return;   // (dev1352) Go, or a command held with the mouse: the panel stays as it is
    if (S.view === 'pick' || S.lock || S.rec || S.qbox || S.delPick || (S.view === 'form' && !S.cmd)) return;   // (dev1325) not while a row is being picked (dev1344) or a question typed
    var ae = document.activeElement;
    if (ae && S.wrap.contains(ae) && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) return;
    var doc = T.editor.state.doc, d = T.dur ? T.dur() : 0;
    if (!S.fw || S.fw.doc !== doc || S.fw.d !== d || S.fw.tab !== cbTab) {
      // (dev1348) those of the tab, without what the lock keeps from showing
      // (all = every one: the form that is open may be of a command the lock hides)
      var lk = cbLockOf(S), tl = cbTimeline(doc, d);
      S.fw = { doc: doc, d: d, tab: cbTab, all: tl, list: tl.filter(function (w) { return cbInTab(w.c) && !cbLockHides(w.c, lk); }) };
    }
    var t = vd.currentTime, best = null, cur = S.view === 'form' ? S.cmd : null;
    S.fw.list.forEach(function (w) {
      if (t >= w.a && t < w.b && (!best || w.a > best.a || (w.a === best.a && w.c.a > best.c.a))) best = w;
    });
    // (dev1352) several questions on one frame: the one that is up now
    var hp = Z && Z.held ? Z.held() : null;
    if (hp && hp.ref) S.fw.list.forEach(function (w) {
      var f = w.c.ov && w.c.ov.ref;
      if (f && f.uid === hp.ref.uid && f.n === hp.ref.n && Math.abs(w.c.ov.t0 - hp.t0) < 0.02) best = w;
    });
    if (best) {
      if (!cur || !cbSame(cur, best.c)) { cbTabFit(S); cbForm(best.c.kind, best.c, { follow: true }); }
      return;
    }
    if (S.view !== 'form') return;
    if (cur) {
      var own = S.fw.all.filter(function (w) { return cbSame(w.c, cur); })[0];
      if (own && t >= own.a - 3 && t < own.b) return;
    }
    cbTabFit(S);
    cbListView();
  }
  // (dev1323) opt.first = open on the first overlay of the row (time order),
  // if it has one (Alt+V)
  function cbOpenV(tgt, opt) {
    cbClose();
    var X = window.XE2, row = tgt && tgt.row;
    var fs = document.getElementById('gridFullscreen'), content = tgt && tgt.host && tgt.host.parentNode;
    if (!row || !fs || !content || !tgt.vid) return false;
    if (!X || typeof X.createEditor !== 'function') { cbToast('ControlOverlay commands need the Xe editor, and it did not load', 2800); return false; }
    cbCss();
    var holder = cbEl('div');
    holder.style.cssText = 'position:fixed;left:-99999px;top:0;width:600px;height:20px;overflow:hidden;visibility:hidden;';
    document.body.appendChild(holder);
    var api;
    try { api = X.createEditor(holder, row.ftext || ''); }
    catch (e) { holder.remove(); cbToast('Could not read this row’s text', 2800); return false; }
    var wrap = cbEl('div', 'sal-cb sal-cb-panel');
    wrap.id = 'salCbPanel';
    shield(wrap);
    fs.appendChild(wrap);
    var S = cb = { mode: 'v', tgt: tgt, api: api, holder: holder, wrap: wrap, off: [], raf: 0, undo: [],
      keys: {}, paint: [], view: '', content: content, contentRight: content.style.right,
      wrote: false, pv: false, pvLine: null, lock: '', base: row.ftext || '' };
    tgt.editor = api.editor;
    wrap.addEventListener('click', function (e) {   // (dev1352) the click that ends a hold opens nothing
      if (S.eatClick) { S.eatClick = false; e.preventDefault(); e.stopPropagation(); }
    }, true);
    content.style.right = '380px';   // the video, its toolbar and its overlays move over; the panel stands beside them
    // What stops a write: a row that is not in ml.json, the C screen (its rows
    // are in `data` then, and save() would write them), or text the editor
    // cannot keep whole (it would be lost on the first write).
    var rows = null;
    try { rows = typeof window.teMlRows === 'function' ? window.teMlRows() : (typeof data !== 'undefined' ? data : null); } catch (_) {}
    var lost = null;
    try { lost = typeof X._lossReport === 'function' ? X._lossReport(row.ftext || '', api.getFtext(), 'ftext') : null; } catch (_) {}
    if (row.UID == null || !Array.isArray(rows) || rows.indexOf(row) < 0) S.lock = 'this row is not a row of ml.json.';
    else if (typeof _cMode !== 'undefined' && _cMode) S.lock = 'the C screen is open. Close it first.';
    else if (lost) S.lock = 'the editor cannot keep everything in this row’s text (' + lost.join(', ') + '). Open the row in Xe to see.';
    cbListView();
    var tick = function () {
      if (cb !== S) return;
      if (!tgt.vid.isConnected || fs.style.display === 'none' || (tgt.live && !tgt.live())) { cbClose(); return; }
      if (S.nowEl) {
        var tn = tgt.now(), t = 'f' + cbFrOf(tn, S.view === 'form' && S.vals && S.vals.fps > 1 ? S.vals.fps : cbFps())   // (dev1350) its frame
          + ' (' + (Math.round(tn * 10) / 10).toFixed(1) + ' s)';   // (dev1329) one decimal always
        if (t !== S.nowTxt) { S.nowTxt = t; S.nowEl.textContent = t; }
      }
      if (S.pick) {
        var hb = tgt.host.style.bottom || '0px';   // the room V leaves for its toolbar
        if (hb !== S.pickHb) { S.pickHb = hb; S.pick.style.bottom = hb; }
      }
      if (S.pzTick) { try { S.pzTick(); } catch (_) {} }   // (dev1311)
      if (S.capTick) S.capTick();                          // (dev1347)
      try { cbFollow(S); } catch (e) { console.warn('[cb] follow', e); }   // (dev1323)
      if (cb !== S) return;
      S.raf = requestAnimationFrame(tick);
    };
    // (dev1323) Alt+V: straight into the row's first command, the video there.
    // (dev1324) The first in the list (an opening popup = at the start), not
    // the first overlay (Phil: it opened at the second one, not at the start).
    if (opt && opt.first && !S.lock) {
      var c1 = cbShown(S).filter(function (c) {   // (dev1348) of the tab
        return !c.off && !c.bad && !c.dup && !c.hasImg && !c.noform && c.kind !== 'var';
      })[0];
      if (c1) cbEdit(c1);
    }
    // (dev1464) …or straight into the line that asks one given question (vp.js
    // _vpQzPicture: a double click on its card of the quiz page). opt.qq =
    // "3307.2", opt.at = the second its first line names. No line of this row
    // asks it: the list, where it is offered, and a word on why.
    if (opt && opt.qq && !S.lock) {
      var wantQ = String(opt.qq).toLowerCase(), cq = cbAll(S).filter(function (c) {
        return c.ov && c.ov.ref && !c.bad && !c.noform && (c.ov.ref.uid + '.' + c.ov.ref.n).toLowerCase() === wantQ;
      });
      var cq1 = cq.filter(function (c) { return !c.off; })[0] || cq[0];
      if (cq1) cbEdit(cq1);
      else {
        if (cbTab === 'overlay') cbTabGo('all');
        if (opt.at != null && isFinite(opt.at) && !tgt.still && typeof tgt.seek === 'function') { try { tgt.seek(opt.at); } catch (_) {} }
        cbToast('No line of this row asks question ' + opt.qq + ' yet. It is in this list, under "Kept for this video but not asked in it": a click there puts its line in', 6000);
      }
    }
    tick();
    return true;
  }

  // Every key press comes here first while the builder is up (helpfloat.js).
  // What it does not let through, no screen underneath gets to act on.
  window._salCbKey = function (e) {
    var S = cb;
    if (!S) return;
    if (!S.wrap.isConnected) { cbClose(); return; }
    var t = e.target, tag = t && t.tagName;
    var mine = !!(t && t.nodeType === 1 && (S.wrap.contains(t) || (S.qbox && S.qbox.contains(t))));   // (dev1344) the question's text box too
    var field = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!(t && t.isContentEditable);
    if (S.mode === 'v' && field && !mine) return;   // typing in one of the viewer's own boxes
    var inBox = mine && field, dk = inBox ? (t.getAttribute('data-kind') || 'words') : '';
    var k = e.key || '', ctrl = e.ctrlKey || e.metaKey;
    var letter = /^Key[A-Z]$/.test(e.code || '') ? e.code.slice(3).toLowerCase() : (k.length === 1 ? k.toLowerCase() : '');
    var eat = function () { e.preventDefault(); e.stopImmediatePropagation(); };
    // (dev1347) a letter in a form: A (Shift+A where the form has an A of its
    // own) = Add a command, the card at the top; else the form's own button
    var isAdd = function () { return letter === 'a' && S.mode === 'v' && (e.shiftKey || !S.keys.a); };
    var press = function () { if (isAdd()) cbAdd(); else if (S.keys[letter]) S.keys[letter](); };

    // (dev1344) the question's text box over the picture: Esc (or Ctrl+Enter)
    // closes it; in it every key is typing (Enter = a new line, Ctrl+Z its own undo)
    if (S.qbox) {
      if (k === 'Escape' || (k === 'Enter' && ctrl)) { eat(); if (S.qboxClose) S.qboxClose(); return; }
      if (t && t.nodeType === 1 && S.qbox.contains(t)) { e.stopImmediatePropagation(); return; }
    }
    // (dev1325) the sheet of recent rows: Esc or C closes it, 1-9 and 0 pick
    if (S.rec) {
      if (k === 'Escape' || (letter === 'c' && !inBox && !ctrl)) { eat(); cbRecentOff(S); return; }
      if (!inBox && !ctrl && !e.altKey && /^[0-9]$/.test(k)) { eat(); S.rec.pick(k === '0' ? 9 : +k - 1); return; }
      // (dev1328) A all · S text · D video · F picture
      if (!inBox && !ctrl && !e.altKey && /^[asdf]$/.test(letter)) { eat(); S.rec.filter(letter); return; }
    }
    // (dev1347) a question is up and waits (P, or the video played into it):
    // its answers' letters and numbers and H (the hint) are the question's, as
    // for a viewer. Shift+A still adds a command.
    if (S.press && k !== 'Escape') { eat(); return; }   // (dev1352) a command is held with the mouse
    if (S.mode === 'v' && (S.view === 'form' || (S.view === 'list' && !S.delPick)) && !S.qbox && !inBox && !ctrl && !e.altKey && (k !== 'Enter' || S.seen)
      && !(e.shiftKey && letter === 'a') && window._salPz && window._salPz.askKey && window._salPz.askKey(e)) return;
    // (dev1348) ? = the directions, shown or hidden (in a box of words it is typed)
    if (k === '?' && !ctrl && !e.altKey && !(inBox && dk === 'words')) { eat(); cbHelp(); return; }
    if (k === 'Escape' && S.delPick) { eat(); cbListView(); return; }   // (dev1348) none of them
    if (k === 'Escape' && S.seen) { eat(); if (S.press) cbHoldEnd(true); else cbGoOff(); return; }   // (dev1352)
    if (k === 'Escape') { eat(); cbBack(); return; }
    if (k === 'Enter' && S.seen && !inBox) { eat(); return; }   // (dev1352) the question's own (Next question, Continue)
    if (k === 'Enter') {
      if (S.view === 'form' && (ctrl || tag !== 'TEXTAREA')) { eat(); cbWrite(); return; }
      if (!(mine && tag === 'TEXTAREA')) e.preventDefault();   // only a words box takes a new line
      e.stopImmediatePropagation();
      return;
    }
    if (ctrl) {
      if (letter === 's') { eat(); return; }
      // (dev1321) Ctrl+Z = back one change, Ctrl+Shift+Z = back to how it was when opened
      // (dev1348) …and in the list the last change of all (as U), a deleted
      // command too; in a form with nothing of its own to take back, that deletion
      if (letter === 'z' && S.mode === 'v') {
        var ul = S.undo[S.undo.length - 1], gone = !!(ul && ul.del) && !e.shiftKey;
        if (S.view !== 'form') { if (!inBox) { eat(); if (!e.shiftKey) cbUndo(); return; } }
        else if (S.aw) {
          eat();
          // (words typed that do not read right yet are not written: they are not thrown away)
          // (which item, zone or side is picked is no change; (dev1350) nor are a question's words, which are in its own row)
          var qv = !!(S.vals && S.vals.qq), asIs = function (o) { return JSON.stringify(o, function (n, x) { return /^(sel|zsel|side)$/.test(n) || (qv && /^(text|lk|wrote|got|pick)$/.test(n)) ? undefined : x; }); };
          if (gone && !S.aw.t && !S.aw.hist.length && asIs(S.vals) === asIs(S.aw.cur.vals)) cbUndo(); else cbAwBack(!!e.shiftKey);
          return;
        } else if (!(inBox && dk === 'words')) {   // (a question's form: its words have the box's own undo)
          eat();
          if (gone) cbUndo(); else cbToast('Nothing to undo here', 1600);
          return;
        }
      }
      // (dev1317) Ctrl+X / C / V in the list = X / C / V
      if (S.mode === 'v' && S.view === 'list' && !inBox && /^[xcv]$/.test(letter)) {
        eat();
        if (e.repeat) return;   // (dev1348) held down: once
        if (letter === 'v') cbPaste(); else cbCopy(letter === 'x');
        return;
      }   // not the editor's "save and close" under the box
      if (S.mode === 'xe' || inBox) e.stopImmediatePropagation();
      return;
    }
    if (e.altKey) {
      if (letter === 'v' && !(S.view === 'form' && S.keys.v)) { eat(); cbClose(); return; }   // (dev1317) a form's own V wins
      if (S.view === 'form' && letter && (S.keys[letter] || isAdd())) { eat(); press(); return; }
      e.stopImmediatePropagation();
      return;
    }
    if (k === 'Tab') {
      if (S.mode === 'v' && S.view === 'list' && !inBox && !S.rec) {   // (dev1348) the next tab
        var tb = ['all', 'overlay', 'quiz'];
        eat();
        cbTabGo(tb[(tb.indexOf(cbTab) + (e.shiftKey ? 2 : 1)) % 3]);
        return;
      }
      if (S.view === 'form' && !inBox) {
        var f0 = S.wrap.querySelector('input,textarea');
        if (f0) { eat(); f0.focus(); return; }
      }
      e.stopImmediatePropagation();
      return;
    }
    if (inBox) {
      e.stopImmediatePropagation();
      if (dk === 'words') return;   // every key is a character here
      if (dk === 'cell' && /^Arrow/.test(k)) {
        e.preventDefault();
        if (S.moveCell) S.moveCell(k === 'ArrowLeft' ? -1 : (k === 'ArrowRight' ? 1 : 0), k === 'ArrowUp' ? -1 : (k === 'ArrowDown' ? 1 : 0));
        return;
      }
      if (dk === 'loc' && /^Arrow/.test(k)) {   // (dev1310) the x and y boxes of Location: the corner moves
        e.preventDefault();
        if (S.moveLoc) S.moveLoc(k === 'ArrowLeft' ? -1 : (k === 'ArrowRight' ? 1 : 0), k === 'ArrowUp' ? -1 : (k === 'ArrowDown' ? 1 : 0));
        return;
      }
      if (k === ' ') {
        e.preventDefault();
        if (S.mode === 'v' && S.tgt.togglePlay) S.tgt.togglePlay();
        return;
      }
      // a number or cell box takes no other letters: there they are the keys of the buttons
      if (k.length === 1 && /^[a-z]$/.test(letter) && !(dk === 'cell' && /^[a-e]$/.test(letter))) {
        e.preventDefault();
        press();
      }
      return;
    }
    // no box has the keyboard
    if (S.mode === 'v' && !cbStill() && (k === ' ' || /^Arrow/.test(k) || letter === 'm')) return;   // the video's own keys
    e.stopImmediatePropagation();
    // Xe: nothing may reach the text underneath (F5 and the like still work)
    if (k.length === 1 || (S.mode === 'xe' && !/^F\d+$/.test(k))) e.preventDefault();
    // (dev1348) held down too long, a key that changes the text does it once
    if (e.repeat && S.mode === 'v' && (k === 'Delete' || (S.view === 'list' && /^[lxvu]$/.test(letter)))) return;
    if (S.view === 'list') {
      if (/^[1-9]$/.test(k) && S.list && S.list[+k - 1]) { if (S.delPick) cbDelCmd(S.list[+k - 1]); else cbEdit(S.list[+k - 1]); }
      else if (k === 'Delete') cbDelete(true);   // (dev1348)
      else if (letter === 'l' && S.mode === 'v') cbLockGo();
      else if (letter === 'q' && S.mode === 'v' && S.genGo) { if (!e.repeat) S.genGo(); }   // (dev1355)
      else if (letter === 'a') cbAdd();
      else if (letter === 'u') cbUndo();
      else if (letter === 'x') cbCopy(true);    // (dev1317)
      else if (letter === 'c') cbCopy(false);
      else if (letter === 'v') cbPaste();
      else if (letter === 'g' && S.mode === 'v' && !e.repeat) cbGo(true);   // (dev1324) (dev1352)
    } else if (S.view === 'pick') {
      if (/^[1-9]$/.test(k) && KIND_ORDER[+k - 1] && cbFitsHere(KIND_ORDER[+k - 1])) cbForm(KIND_ORDER[+k - 1], null);
    } else if (S.view === 'qnew') {   // (dev1347)
      if (/^[1-9]$/.test(k) && S.list && S.list[+k - 1]) cbQqNew(S.list[+k - 1]);
    } else if (S.view === 'form') {
      if (letter && (S.keys[letter] || isAdd())) press();
      else if (k === 'Delete' && S.mode === 'v') { if (!S.qbox && !S.rec) cbDelete(true); }   // (dev1348) not while a sheet or the question's box is open
      else if (k === 'Delete' && S.onDelete) S.onDelete();
    }
  };

  window.salCb = {
    openXe: cbOpenXe, openV: cbOpenV, close: cbClose, step: cbStep,   // (dev1319) step
    isOpen: function () { return !!cb; },
    seeing: function () { return !!(cb && cb.seen); },   // (dev1356) Go is on: the question is there as a viewer sees it
    mode: function () { return cb ? cb.mode : ''; },   // (dev1327) 'v' = the panel beside V, 'xe' = the box in Xe
    sheetUp: function () { return !!(cb && (cb.rec || cb.qbox)); },   // (dev1327) the recent-rows sheet is up (dev1344) or the question's text box
    // for the headless check of the reading and writing
    _docLines: docLines, _docCmds: docCmds, _put: cbPut, _drop: cbDrop, _flip: cbFlip, _kinds: KIND,
    _xeAt: cbXeAt, _vAt: cbVAt, _find: cbFind, _atCursor: cbAtCursor,
    _state: function () { return cb; }, _tab: function () { return cbTab; }   // (dev1348)
  };
})();
