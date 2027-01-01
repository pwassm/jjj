
// ══════════════════════════════════════════════════════════════════════════════
// GRID FULLSCREEN VIDEO PLAYER (VP)
// ══════════════════════════════════════════════════════════════════════════════

let _vpState = null; // { row, player, segs, segIdx, isSelected, speed, muted, ccOn, aPoint, bPoint }

// (dev1462) The old quiz builder is gone (a quiz written as JSON in ftext, the
// form NotebookLM gives). A quiz is a question row (ltype q), played by
// _vpQqStage below.


// (dev0741) Keep the video host's bottom inset equal to the toolbar's REAL
// height. It used to be the literal `inset:0 0 80px 0` — the toolbar's fixed 70
// plus a 10px breather — which stopped being true the moment the bar was allowed
// to grow: a wrapped control row on a narrow phone, or the extra "↗ Open on …"
// row the Instagram / TikTok / Pinterest mounts insert into it.
//
// (dev0949) ── SLIM CHROME: the Vss dressing of this same player ────────────
// The grid slideshow (Vss) hands every video slide to V, and there the 70-140px
// transport bar is the wrong object entirely: a slideshow is a picture with a
// way to nudge the time, not an editing session. Slim chrome keeps the player
// exactly as it is and re-dresses it — the control ROW goes, the picture takes
// the whole window, and #vp-timeline is restyled into a thin translucent strip
// lying over the bottom of it.
//
// Deliberately a RESTYLE of the real timeline rather than a second bar of our
// own: the scrub handlers, the segment markers, the A-B lines and
// vpUpdateTimeline's per-tick painting all address that one element by id, so a
// parallel strip would have to duplicate every one of them — and would drift
// the first time one of them changed. The mute button is MOVED into the strip
// for the same reason: it keeps its vpToggleMute wiring and its icon sync.
//
// Set per-open from window._vpSlimChrome (read-and-cleared like every other
// one-shot open flag) and cleared by vpClose, so an ordinary V is untouched.
let _vpSlimActive = false;

// A ResizeObserver rather than a one-shot measure, because most of the causes
// land AFTER this runs: those mounts fire on a 50ms timeout, wrapping changes on
// an orientation flip, and the rotated wrap's width itself moves whenever the
// phone's URL bar hides or returns. Falls back to a couple of delayed measures
// where ResizeObserver is missing. The observer dies with the element.
function _vpSyncToolbarHeight(host, toolbar) {
  if (!host || !toolbar) return;
  const apply = () => {
    if (!host.isConnected || !toolbar.isConnected) return;
    // (dev0913) COLLAPSED: the bar is display:none and measures 0, so the `|| 70`
    // fallback below would put a 70px black band back where it used to be. The
    // whole point of collapsing it is that the picture takes the space.
    if (toolbar.style.display === 'none') { host.style.bottom = '0'; return; }
    // (dev0949) Slim chrome: the bar is transparent and lies OVER the picture,
    // so it reserves nothing. Without this the observer would put the 70px
    // black band back the moment the bar measured itself.
    if (_vpSlimActive) { host.style.bottom = '0'; return; }
    const h = toolbar.offsetHeight || 70;
    host.style.bottom = (h + 10) + 'px';
  };
  apply();
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(apply);
    ro.observe(toolbar);
    // vpClose blows away content.innerHTML; disconnect then so the observer
    // isn't left holding a detached node for the rest of the session.
    if (_vpState) _vpState.toolbarRO = ro;
  } else {
    setTimeout(apply, 120);
    setTimeout(apply, 400);
  }
}

// (dev0913) HIDE THE CONTROLS, KEEP THE PLAYER. The V control bar is 70-140px
// of a phone's short side (it wraps to two rows on a narrow frame -- see
// _vpSyncToolbarHeight), and there are times when the transport is not what you
// came for: a quiz peek at a picture, a frame worth looking at properly, a
// screenshot. This hides the bar and leaves one small tab in the corner to bring
// it back. NOTHING about playback changes -- the player keeps running, the keys
// all still work, and the swipe-to-close gesture is extended over the strip the
// bar used to occupy so it stays reachable down there.
//
// Written against the LIVE DOM by id rather than over captured references, so it
// can be called from outside vp.js (quizcells.js's openBig) and from a later
// GUI button without either of them holding a piece of the player.
// (dev0932) FULL-WINDOW PEEK — the Welcome page's picture of the day opens V on
// a right swipe, and it wants the picture and nothing else: controls collapsed,
// NO way to bring them back, video looping, and one line at the bottom saying
// how to get out. `_vpNoExpandActive` is module state rather than an argument
// because vpCollapseControls is also called by the ⌄ button and by the open
// path, and every one of them must agree about whether the ⌃ tab may exist.
let _vpNoExpandActive = false;

// The bottom caption: a plain strip over the media, pointer-events:none so it
// can never sit between a thumb and the swipe it is describing.
function _vpSetPeekCaption(text) {
  const content = document.getElementById('gridFsContent');
  let cap = document.getElementById('vp-peek-cap');
  if (!text) { if (cap) cap.remove(); return; }
  if (!content) return;
  if (!cap) {
    cap = document.createElement('div');
    cap.id = 'vp-peek-cap';
    cap.style.cssText = 'position:absolute;left:0;right:0;bottom:0;z-index:72;'
      + 'padding:10px 16px calc(10px + env(safe-area-inset-bottom,0px));'
      + 'text-align:center;font:14px/1.4 system-ui,-apple-system,Segoe UI,sans-serif;'
      + 'color:#dfe9f4;background:linear-gradient(to top,rgba(0,0,0,0.62),rgba(0,0,0,0));'
      + 'pointer-events:none;';
    content.appendChild(cap);
  }
  cap.textContent = text;
}

// Applied a frame after the open, once V has built whatever it is going to
// build — this runs for images and video alike, so it cannot live in either
// branch of gridOpenFullscreen.
function _vpApplyPeek(loopWhole, capText) {
  const fs = document.getElementById('gridFullscreen');
  if (!fs || fs.style.display !== 'flex') return;   // open failed; nothing to dress
  if (loopWhole) {
    const v = fs.querySelector('video');
    if (v) v.loop = true;
  }
  _vpSetPeekCaption(capText);
}

// (dev0967) The "+" annotation, full-screen: the same strip the grid cell
// carries, but sized against the WINDOW and held clear of the transport bar so
// it can never cover the scrubber. Mounted a frame after the open for the same
// reason the peek caption is — it has to run for images and video alike, so it
// cannot live in either branch of gridOpenFullscreen.
//
// Skipped when V was forced open from T: that path opens the grid overlay
// underneath purely as scaffolding, so the collection showing there says nothing
// about the row on screen.
function _vpMountAnnot(row) {
  const fs      = document.getElementById('gridFullscreen');
  const content = document.getElementById('gridFsContent');
  if (!fs || fs.style.display !== 'flex' || !content) return;
  if (window._vpForcedGridFromT) return;
  if (typeof window._salAnnotMount !== 'function') return;
  const el = window._salAnnotMount(content, row, fs);
  if (!el) return;
  // Ride on top of the toolbar, whatever height it has wrapped to — and drop
  // back to the floor when it collapses (a display:none bar measures 0, and the
  // observer fires on that too).
  const lift = () => {
    const bar = document.getElementById('vp-toolbar');
    const h = (bar && bar.style.display !== 'none') ? (bar.offsetHeight || 0) : 0;
    el.style.bottom = h + 'px';
  };
  lift();
  const bar = document.getElementById('vp-toolbar');
  if (bar && typeof ResizeObserver !== 'undefined') {
    try { el._salBarRO = new ResizeObserver(lift); el._salBarRO.observe(bar); } catch (_) {}
  }
}

// (dev1510) Whose picture or video file it is, small at the bottom (grid.js
// _salPicCreditMount), above the toolbar; at the top when a caption has the bottom.
function _vpMountCredit(row) {
  const fs      = document.getElementById('gridFullscreen');
  const content = document.getElementById('gridFsContent');
  if (!fs || fs.style.display !== 'flex' || !content) return;
  if (window._vpCurrentRow !== row || typeof window._salPicCreditMount !== 'function') return;
  const top = !!content.querySelector('.sal-annot') || _vpNoExpandActive;
  const el = window._salPicCreditMount(content, row, { top: top });
  const bar = document.getElementById('vp-toolbar');
  if (!el || top || !bar) return;
  const lift = () => {
    el.style.bottom = ((bar.style.display !== 'none' ? (bar.offsetHeight || 0) : 0) + 4) + 'px';
  };
  lift();
  if (typeof ResizeObserver !== 'undefined') {
    try { el._salBarRO = new ResizeObserver(lift); el._salBarRO.observe(bar); } catch (_) {}
  }
}

function vpCollapseControls(hide) {
  const bar     = document.getElementById('vp-toolbar');
  const content = document.getElementById('gridFsContent');
  if (!bar || !content) return;
  bar.style.display = hide ? 'none' : 'flex';

  const host    = document.getElementById('grid-fs-video');
  const catcher = document.getElementById('vp-swipe-catcher');
  if (host)    host.style.bottom    = hide ? '0' : ((bar.offsetHeight || 70) + 10) + 'px';
  if (catcher) catcher.style.bottom = hide ? '0' : '80px';

  let tab = document.getElementById('vp-collapse-tab');
  if (!hide) { if (tab) tab.remove(); return; }
  // (dev0932) Peek mode: collapsed with no way back. Without this the ⌃ tab is
  // the one control still on screen, which is exactly the control this mode is
  // meant not to offer.
  if (_vpNoExpandActive) { if (tab) tab.remove(); return; }
  if (tab) return;
  tab = document.createElement('button');
  tab.id = 'vp-collapse-tab';
  tab.className = 'vp-btn';
  tab.innerHTML = '⌃';
  tab.title = 'Bring the controls back';
  tab.style.cssText = 'position:absolute;bottom:8px;right:12px;z-index:70;'
    + 'background:rgba(0,20,45,0.72);border-color:#69c;color:#9cf;'
    + 'padding:5px 14px;font-size:15px;line-height:1;touch-action:manipulation;';
  tab.addEventListener('click', e => { e.stopPropagation(); vpCollapseControls(false); });
  content.appendChild(tab);
}
window.vpCollapseControls = vpCollapseControls;

// (dev0949) Put the control row away and turn #vp-timeline into the thin
// translucent strip described above.
//
// (dev0970) BOTH WAYS NOW. dev0949 made this a one-way trip decided at open
// time, for Vss only. V now OPENS slim for any video with a real timeline, and
// `v` or a corner button flips between the two dressings as often as you like
// — so every change made here is recorded as a closure that puts the old value
// back. Recording the value at the moment of change, rather than writing the
// full bar's styles out a second time, is what stops the two dressings drifting
// apart the next time the full bar's look changes.
//
// The hit area is the problem a 7px bar always has. Rather than make the bar
// itself fat, a transparent child stretches 11px above and below it; pointer
// events on that child BUBBLE to the same pointerdown listener on the bar, and
// the scrub math reads clientX, so a thumb anywhere in the 29px band scrubs
// exactly as a hit on the visible 7px would.
let _vpSlimUndo = null;   // null = the full toolbar is showing

// (dev0949→0970) Direct file, YouTube and Vimeo are the three mounts with a JS
// API — the ones that answer a mute, and the ones with a timeline worth slimming
// (Instagram / TikTok / an unresolved Pinterest pin hide the seek bar outright).
// Read from the row, because slim is decided at open, before the mount exists.
function _vpRowAnswersApi(row) {
  row = row || {};
  const lnk = row.link || '';
  return !!(row._directVideoFile
    || /\.(mp4|mov|webm|ogv|ogg|avi|mkv|m4v)(\?|#|$)/i.test(lnk)
    || (window.isYouTubeLink && window.isYouTubeLink(lnk))
    || (window.isVimeoLink   && window.isVimeoLink(lnk)));
}

function _vpApplySlimChrome() {
  if (_vpSlimUndo) return;
  const bar = document.getElementById('vp-toolbar');
  const tl  = document.getElementById('vp-timeline');
  if (!bar || !tl) return;
  const row     = tl.parentNode;
  const ctrl    = document.getElementById('vp-ctrlrow');
  const host    = document.getElementById('grid-fs-video');
  const catcher = document.getElementById('vp-swipe-catcher');
  const mute    = document.getElementById('vp-mute');
  const prog    = document.getElementById('vp-progress');
  const head    = document.getElementById('vp-playhead');
  const content = document.getElementById('gridFsContent');

  const undo = [];
  const set = (el, prop, val) => {
    if (!el) return;
    const old = el.style[prop];
    undo.push(() => { el.style[prop] = old; });
    el.style[prop] = val;
  };

  set(ctrl, 'display', 'none');

  // The bar now lies OVER the picture, so it has to out-rank #vp-swipe-catcher
  // (z 50) or the catcher would swallow every scrub. pointer-events:none makes
  // the rest of it invisible to hit-testing, so gestures aimed at the picture
  // still reach the catcher underneath.
  set(bar, 'background',    'transparent');
  set(bar, 'borderTop',     'none');
  set(bar, 'minHeight',     '0');
  set(bar, 'padding',       '0 0 calc(8px + env(safe-area-inset-bottom,0px)) 0');
  set(bar, 'pointerEvents', 'none');
  set(bar, 'zIndex',        '60');

  set(row, 'height',        'auto');
  set(row, 'alignItems',    'center');
  set(row, 'padding',       '0 12px');
  set(row, 'gap',           '10px');
  set(row, 'pointerEvents', 'none');

  set(tl, 'height',        '7px');
  set(tl, 'background',    'rgba(255,255,255,0.18)');
  set(tl, 'border',        'none');
  set(tl, 'borderRadius',  '4px');
  set(tl, 'boxShadow',     '0 1px 6px rgba(0,0,0,0.55)');
  set(tl, 'pointerEvents', 'auto');
  set(prog, 'background', 'rgba(255,255,255,0.62)');
  set(head, 'background', '#fff');
  set(head, 'width',      '2px');
  if (!document.getElementById('vp-tl-hit')) {
    const hit = document.createElement('div');
    hit.id = 'vp-tl-hit';
    hit.style.cssText = 'position:absolute;left:0;right:0;top:-11px;bottom:-11px;'
      + 'z-index:0;background:transparent;';
    tl.appendChild(hit);
    // Must go with the slim dressing: under the full bar it would reach 11px
    // down over the control row and take clicks meant for its buttons.
    undo.push(() => hit.remove());
  }

  // (dev0950) Mute goes to the TOP-RIGHT of the picture, not into the strip.
  // In the strip it sat in the bottom-right corner, which is where Vss puts
  // its next-cell arrow — and that arrow is chrome at z-42000, outside this
  // player's stacking context, so it covered the button completely and a
  // press aimed at mute stepped the show. Up here nothing else is competing:
  // the close button is top-left and the [N] box is mid-right.
  //
  // (dev0970) It shares that corner — in a plain V, where the toolbar's ✕ is
  // the only close button there is — with a ✕. Vss has its own close top-left, and closing V there means
  // "next slide", so it gets no second one.
  let corner = null;
  if (content) {
    corner = document.createElement('div');
    corner.id = 'vp-slim-corner';
    corner.style.cssText = 'position:absolute;top:10px;right:12px;z-index:70;'
      + 'display:flex;align-items:center;gap:6px;pointer-events:none;';
    content.appendChild(corner);
    undo.push(() => corner.remove());
  }
  const cornerCss = ';pointer-events:auto;min-width:0;width:auto;padding:5px 10px;'
    + 'font-size:13px;line-height:1;background:rgba(0,0,0,0.5);'
    + 'border:1px solid rgba(255,255,255,0.32);border-radius:6px;'
    + 'color:#fff;opacity:0.85;touch-action:manipulation;';
  // (dev0981) The ☰ that lived here is gone: the ▴ above the strip's end
  // (_vpMountBarToggle) is the one switch for both directions now.

  // Still the LIVE button, only re-parented — vpWireControls' onclick and
  // vpToggleMute's icon swap both address it by id, so the speaker/red-slash
  // symbol keeps tracking the real player state.
  // …unless this mount cannot actually mute. Instagram / TikTok / an
  // unresolved Pinterest pin are cross-origin embeds whose player stub has no
  // setMuted, so vpToggleMute's call throws into its own catch: the symbol
  // would flip and the sound would carry on. A button that lies is worse than
  // no button.
  if (mute && !_vpRowAnswersApi(window._vpCurrentRow)) set(mute, 'display', 'none');
  else if (mute && corner) {
    const oldCss = mute.style.cssText, parent = mute.parentNode, next = mute.nextSibling;
    undo.push(() => { mute.style.cssText = oldCss; if (parent) parent.insertBefore(mute, next); });
    mute.style.cssText += cornerCss;
    corner.appendChild(mute);
  }

  if (corner && !document.getElementById('slideshowOverlay')) {
    const close = document.createElement('button');
    close.id = 'vp-slim-close';
    close.className = 'vp-btn';
    close.textContent = '✕';
    close.title = 'Close (Esc)';
    close.style.cssText += cornerCss;
    close.addEventListener('click', e => { e.stopPropagation(); vpCloseX(); });   // (dev1254)
    corner.appendChild(close);
  }

  _vpSlimUndo = undo;
  _vpSlimActive = true;
  if (host)    host.style.bottom = '0';
  if (catcher) catcher.style.inset = '0';
  // At open this runs before the mount, which reads _vpSlimActive for itself;
  // flipped later, the direct file's native control bar has to go by hand.
  const pv = _vpState && _vpState.player;
  if (pv && pv.isDirectVideo && pv.el) pv.el.controls = false;
  _vpSyncBarToggle();
}

// (dev0970) Put back everything _vpApplySlimChrome changed, newest first.
// The host inset and the catcher are recomputed rather than restored: at open
// the slim dressing lands BEFORE the mount, so the values it saw then were not
// the full player's.
function _vpRemoveSlimChrome() {
  if (!_vpSlimUndo) return;
  const undo = _vpSlimUndo;
  _vpSlimUndo = null;
  _vpSlimActive = false;
  for (let i = undo.length - 1; i >= 0; i--) { try { undo[i](); } catch (_) {} }
  const bar     = document.getElementById('vp-toolbar');
  const host    = document.getElementById('grid-fs-video');
  const catcher = document.getElementById('vp-swipe-catcher');
  const pv = _vpState && _vpState.player;
  if (pv && pv.isDirectVideo && pv.el) pv.el.controls = true;
  // Same numbers the mount and the catcher's own creation use (dev0253: the
  // direct file leaves 136px clear for its native controls).
  if (catcher) catcher.style.inset = (pv && pv.isDirectVideo) ? '0 0 136px 0' : '0 0 80px 0';
  if (host && bar) host.style.bottom = ((bar.offsetHeight || 70) + 10) + 'px';
  _vpSyncBarToggle();
}

// (dev0981) ONE SWITCH FOR BOTH DRESSINGS: a small ▴ / ▾ just above the right
// end of the timeline, thin or full. It is a child of #vp-toolbar anchored to
// the bar's top edge, so it follows that edge through a wrapped control row and
// the slim restyle alike, and a collapsed bar (display:none) takes it along —
// nothing has to move it. It replaces the slim corner's ☰ and the full bar's ⌄,
// which were this same switch in two different places. Ctrl+V and bare v press
// it from the keyboard (vpKeyHandler).
//
// pointer-events:auto because the slim bar sets none on itself; z-index 5 puts
// it over the timeline's 11px hit band, which reaches up underneath it.
function _vpMountBarToggle(toolbar) {
  if (!toolbar || document.getElementById('vp-bar-toggle')) return;
  const b = document.createElement('button');
  b.id = 'vp-bar-toggle';
  b.style.cssText = 'position:absolute;right:12px;bottom:calc(100% + 6px);z-index:5;'
    + 'pointer-events:auto;margin:0;padding:3px 9px;min-width:0;'
    + 'font:13px/1 system-ui,-apple-system,Segoe UI,sans-serif;color:#fff;'
    + 'background:rgba(0,0,0,0.5);border:1px solid rgba(255,255,255,0.32);'
    + 'border-radius:5px;opacity:0.85;cursor:pointer;touch-action:manipulation;';
  b.addEventListener('click', e => { e.stopPropagation(); vpToggleSlimChrome(); });
  toolbar.appendChild(b);
  _vpSyncBarToggle();
}

// The glyph says where a press goes: ▴ brings the full controls up, ▾ puts
// them away to the thin strip.
function _vpSyncBarToggle() {
  const b = document.getElementById('vp-bar-toggle');
  if (!b) return;
  const slim = !!_vpSlimUndo;
  b.textContent = slim ? '▴' : '▾';
  b.title = slim ? 'Full controls — speed, A-B, frame steps (Ctrl+V)'
                 : 'Thin bar over the picture (Ctrl+V)';
}

// (dev0970) Can this V change dressing? Not a picture, not the peek mode that
// promises no controls at all, not a bar that is collapsed out of sight — and
// only a player with a timeline to show (or one already dressed slim, which Vss
// does to every video).
function _vpSlimToggleable() {
  const fs = document.getElementById('gridFullscreen');
  if (!fs || fs.style.display !== 'flex') return false;
  if (!_vpState || _vpNoExpandActive) return false;
  const bar = document.getElementById('vp-toolbar');
  if (!bar || bar.style.display === 'none') return false;
  return !!_vpSlimUndo || _vpRowAnswersApi(window._vpCurrentRow);
}
window._vpSlimToggleable = _vpSlimToggleable;

// slim: true / false, or leave it out to flip.
function vpToggleSlimChrome(slim) {
  if (typeof slim !== 'boolean') slim = !_vpSlimUndo;
  if (slim) _vpApplySlimChrome(); else _vpRemoveSlimChrome();
}
window.vpToggleSlimChrome = vpToggleSlimChrome;

// (dev0949) Centre a media point at a magnification, clamped so the scaled
// media still covers the frame — the grid's COI rule (see _gridAnchoredTransform
// in grid.js), expressed in pixels for a centre-origin transform. cw/ch is the
// frame, bw/bh the media's box inside it at zoom 1, coi the point in the MEDIA's
// own frame. The clamp is what stops a near-edge point dragging a blank margin
// into view; it is also why an edge point only reaches the centre once there is
// magnification enough to carry it there.
function _vpFramePan(cw, ch, bw, bh, coi, S) {
  const fx = (coi && isFinite(coi.fx)) ? coi.fx : 0.5;
  const fy = (coi && isFinite(coi.fy)) ? coi.fy : 0.5;
  const dx = (fx - 0.5) * bw * S;
  const dy = (fy - 0.5) * bh * S;
  const mx = Math.max(0, (bw * S - cw) / 2);
  const my = Math.max(0, (bh * S - ch) / 2);
  return {
    tx: Math.max(-mx, Math.min(mx, -dx)),
    ty: Math.max(-my, Math.min(my, -dy))
  };
}
window._vpFramePan = _vpFramePan;

function gridOpenFullscreen(row, contained) {
  // (dev0709) V gets the speakers to itself. The grid is still mounted behind
  // this overlay, and a cross-origin IG embed on it keeps playing (and talking)
  // there is no way to mute — grid.js stops them the only way the wall allows,
  // by swapping in fresh iframes. They come back primed, so nothing is lost.
  if (typeof window._gridStopEmbedAudio === 'function') window._gridStopEmbedAudio();

  // (zip0122) Update last-record memory
  if (row && row.UID && typeof window.setLastUID === 'function') {
    window.setLastUID(row.UID);
  }
  // (dev1325) the CO panel's list of recently opened video and picture rows (grid.js)
  if (typeof window._salCoRecentAdd === 'function') { try { window._salCoRecentAdd(row); } catch (_) {} }

  const fs = document.getElementById('gridFullscreen');
  const content = document.getElementById('gridFsContent');
  const info = document.getElementById('gridFsInfo');

  // (dev1308) The command panel of the video that was here goes first (it
  // gives the viewer its full width back).
  if (window.salCb && typeof window.salCb.close === 'function') { try { window.salCb.close(); } catch (_) {} }
  // (dev1218) Insets laid over the video that was here (grid.js
  // salOvMount) stop before their host is thrown away.
  if (typeof window.salOvClose === 'function') { try { window.salOvClose(); } catch (_) {} }
  if (typeof window.salVcClose === 'function') { try { window.salVcClose(); } catch (_) {} }   // (dev1307)
  content.innerHTML = '';
  // (zip0144) Reset content's inline style. The image-fullscreen branch
  // (below) mutates content.style with display:flex centering; without
  // this reset, that style would leak into the next call (e.g. opening
  // a video right after closing an image). Restore the original
  // absolute-positioning that <div id="gridFsContent"> ships with in
  // the HTML.
  content.style.cssText = 'position:absolute;inset:0;';
  // (dev0636) Drop a leftover "G page" transparency (see the sectioned text
  // branch) so the next open — possibly a different row — gets its normal
  // opaque backdrop back. NB: #gridFullscreen's #000 ships as an INLINE style
  // (index.html), so restore the value — '' would strip it for good.
  fs.style.background = '#000';
  // (dev0637) Stale section-page arrows from a previous sectioned open — every
  // open starts clean; the sectioned branch re-adds them when it needs them.
  const _staleArr = fs.querySelector('#vpSectArrows');
  if (_staleArr) _staleArr.remove();
  info.innerHTML = '';
  info.style.cssText = '';
  _vpState = null;
  window._vpStill = null; window._vpStillPage = 0;   // (dev1354) the picture / text page that was here
  window._vpSectNav = null;   // (dev0617) reset section pager from a previous text open
  window._vpTextReader = false; // (dev0644) reset; the text branch re-sets it

  // (zip0178) Track current row so vpKeyHandler can navigate from Iu/Ie.
  window._vpCurrentRow = row;

  // (dev0667) USER LOOP arming. The menu's "My Loops" tab sets
  // window._vpPendingLoop = {uid, link, a, b, name} immediately before opening
  // V, because the loop's A→B lives in the viewer's own storage (loops.js) and
  // must never be written into the ml.json row. Read-and-CLEAR on EVERY open —
  // matching row or not — so an arming that misses can't leak into the next V.
  const _pendLoop = window._vpPendingLoop || null;
  window._vpPendingLoop = null;

  // (dev0913) OPEN WITH THE CONTROLS ALREADY COLLAPSED -- one shot, set by a
  // caller that wants the picture and not the transport (quizcells.js's
  // swipe-right peek). Read-and-CLEARED on EVERY open, the way the loop arming
  // above is, so an arming that misses its branch cannot leak into the next V.
  const _hideCtl = !!window._vpHideControls;
  window._vpHideControls = false;
  // (dev0932) Peek mode's companions to _hideCtl, read-and-CLEARED on every
  // open for the same reason: a flag that misses its branch must not leak into
  // the next, ordinary V.
  const _noExpand  = !!window._vpNoExpand;
  const _loopWhole = !!window._vpLoopWhole;
  const _peekCap   = String(window._vpBottomCaption || '');
  window._vpNoExpand = false; window._vpLoopWhole = false; window._vpBottomCaption = '';
  _vpNoExpandActive = _noExpand;
  // (dev0949) Vss's two: the slim dressing, and the framing the grid cell this
  // slide came from was showing. Read-and-CLEARED on every open for the same
  // reason as the peek flags above — a flag that misses its branch must not
  // leak into the next, ordinary V.
  // (dev0970) …and an ordinary V is slim too now, whenever the video has a
  // timeline to slim (Vss still asks for it on every video, embeds included).
  // Never over a peek: that mode wants no controls at all, and slim would put
  // the mute and ☰ buttons back on the picture it promised to leave bare.
  // (dev0981) …except V opened from T, which starts with the FULL toolbar: the
  // Table is where rows get edited, and speed / A-B / frame steps are what you
  // opened it for. "From T" is the forced-grid backdrop that T's v sets up —
  // but the Welcome menu forces that same backdrop, so it is ruled out by name.
  const _fromT = !!window._vpForcedGridFromT && !window._fromShareableMenu;
  const _slim = !_hideCtl && !_noExpand
    && (!!window._vpSlimChrome || (!_fromT && _vpRowAnswersApi(row)));
  window._vpSlimChrome = false;
  _vpSlimActive = _slim;
  _vpSlimUndo = null;   // the last player's dressing died with its DOM
  const _framing = window._vpCellFraming || null;
  window._vpCellFraming = null;
  if (_noExpand || _loopWhole || _peekCap) {
    requestAnimationFrame(() => _vpApplyPeek(_loopWhole, _peekCap));
  }
  // (dev0967) ...and the "+" annotation, on the same one-frame delay, for the
  // same reason: it has to land after V has built whatever it is going to build.
  requestAnimationFrame(() => _vpMountAnnot(row));
  requestAnimationFrame(() => _vpMountCredit(row));   // (dev1510) after the caption: it looks for one
  const _armLoop = (_pendLoop && window.salLoops
                    && window.salLoops.matchRow(_pendLoop, row)) ? _pendLoop : null;

  // (dev1131) A YouTube or video-file SingleFrame row (a zero-length segment)
  // opens as a picture (Iu below): its player frozen on the frame, video.js
  // mountVideoFreeze. Vimeo still plays.
  const _sfT = window.salSingleFrameT ? window.salSingleFrameT(row) : null;
  const _sfFreeze = _sfT != null && !!window.mountVideoFreeze
    && (window.isYouTubeLink(row.link) || !!(window.isDirectVideoLink && window.isDirectVideoLink(row.link)));
  const isVid = !_sfFreeze && isVideoRow(row);
  let _qqPlay = window._vpQqPlay === row ? window._vpQqGo : null;   // (dev1357) this open only
  window._vpQqPlay = null; window._vpQqGo = null;
  // (dev1462) A question row opened from a grid cell, a link or the menu, or by
  // any viewer, is PLAYED: it took the place of the old JSON quiz. Opened from T
  // by the developer it shows as its text, where Ctrl+V plays it.
  if (!_qqPlay && _vpIsQq(row) && (!_fromT || (typeof _isUserMode === 'function' && _isUserMode()))) {
    const _go = _vpQqList(row);
    if (_go.n) { _go.back = ''; _qqPlay = _go; }
  }

  if (_qqPlay) {
    _vpQqStage(row, _qqPlay, content);
    info.innerHTML = ''; info.style.cssText = 'display:none;';
    fs.onclick = null;
  } else if (isVid && row.link) {
    // VIDEO PLAYER
    // Default to playing from start if no VidRange defined
    const segs = window.parseVideoAsset(row.VidRange) || [{ start: 0, dur: 99999 }];
    if (!segs || segs.length === 0) return;
    // (dev0258) Pull VidComment labels (comma-separated, one per seg —
    // matches video.js writer) so timeline bands can render their labels.
    const _vpComments = (row.VidComment || '').split(',').map(s => s.trim());
    segs.forEach((s, i) => { s.comment = _vpComments[i] || ''; });
    
    _vpState = {
      row: row,
      player: null,
      segs: segs,
      segIdx: 0,
      // (dev0667) A user loop opens in FULL mode: its A→B is in real video
      // time, and Selected mode's timeline maps to the concatenated VidRange
      // segments instead — the playhead would sit at 0 the whole way round.
      // (The A-B branch in vpUpdateTimeline already outranks the seg walk.)
      isSelected: !_armLoop, // Start in "Selected" mode (segment only)
      // (dev0971) A collection row's ftext can open with its playback rate
      // (grid.js _salRowRate). Not when V was forced open from T — the grid
      // under it then is scaffolding and its collection says nothing about
      // this row. rowRate is kept so Vss can tell an authored rate from a
      // chosen one. The direct-file mount applies `speed`.
      rowRate: (!window._vpForcedGridFromT && window._salRowRate) ? window._salRowRate(row) : null,
      speed: 1.0,
      muted: row.Mute !== '0',
      ccOn: _vpCcStored(),   // (dev0982) sticky, applied on player ready
      aPoint: _armLoop ? _armLoop.a : null,
      bPoint: _armLoop ? _armLoop.b : null,
      abSuspended: false,   // (dev0701) set by a manual scrub outside A→B
      // (dev0925) x = eXpand: the timeline bar spans the A→B cut instead of the
      // whole video. tlWin is the {t0,t1} it spans, frozen when x is pressed.
      abExpand: false,
      tlWin: null,
      // (dev1278) onePlay = stop at the end instead of looping (sticky, in
      // localStorage). reverse = play backward (kept for this page visit).
      onePlay: _vpOnePlayStored(),
      reverse: !!window._vpReverseOn,
      _rev: null,
      // (dev1279) backward sound: off until the speaker is clicked while set
      // to backward; then kept for this page visit.
      revSound: !!window._vpRevSoundOn,

      duration: 0,
      currentTime: 0
    };
    if (_vpState.rowRate) _vpState.speed = _vpState.rowRate;   // (dev0971)

    // Video host
    // (zip0144) Extends to the top edge — the old 50px info bar
    // ("cell · title") was removed in 0144 to recover screen height on
    // phones. Bottom 80px is the controls toolbar.
    // (zip0177) overflow:hidden clips the scaled iframe to the video area
    // when the user hold-zooms on desktop. transform-origin:center locks
    // scale to the visual center of the video frame.
    const host = document.createElement('div');
    host.id = 'grid-fs-video';
    host.style.cssText = 'position:absolute;inset:0 0 80px 0;background:#000;'
      + 'overflow:hidden;transform-origin:center center;';
    content.appendChild(host);
    _gridPlayers[host.id] = true;
    
    // Transparent swipe-catcher: sits above the video iframe, below any overlay
    // UI elements we add later. Blocks native YT hover/click UI and captures
    // right-to-left swipe to close V. Matches host geometry exactly so the
    // bottom toolbar still receives its own clicks.
    // (zip0175) touch-action:none (was pan-y). In CSS-rotated portrait mode a
    // visual R→L swipe is a PHYSICAL upward swipe — a vertical gesture. With
    // pan-y the browser claims vertical gestures and fires pointercancel
    // instead of pointerup, silently dropping the swipe. touch-action:none
    // prevents browser gesture-claim entirely; our pointer handlers get
    // everything. Video fullscreen has no scrollable content, so this is safe.
    const swipeCatcher = document.createElement('div');
    swipeCatcher.id = 'vp-swipe-catcher';
    swipeCatcher.style.cssText = 'position:absolute;inset:0 0 80px 0;z-index:50;background:transparent;cursor:pointer;touch-action:none;';
    content.appendChild(swipeCatcher);
    
    // ── V interaction: touch + mouse ──────────────────────────────────────────
    // Touch path (zip0174–0175): R→L swipe to close; tap = play/pause toggle.
    // Mouse path (zip0177 — Vud/Vdd desktop):
    //   • Hold LMB → zoom in (slow→fast, up to 8×). Same acceleration curve as
    //     Iu. 180 ms settle so quick clicks don't trigger zoom.
    //   • Drag while holding → cancels zoom and enters pan (at >1×) or swipe
    //     tracking (at 1×).
    //   • R→L drag release at 1× → close.
    //   • Double-click → reset zoom to 1×.
    //   • Click-to-play-pause removed on mouse; Space bar handles it.
    // The swipeCatcher sits above the host (iframe) and receives all events.
    // Zoom is applied as transform on host so the iframe is visually magnified
    // and clipped by host's overflow:hidden. No coordinate translation of
    // iframe content needed — CSS transform handles everything.

    // Shared zoom / pan state for host transform
    let _vScale = 1, _vTx = 0, _vTy = 0;
    // (dev0765) Latch for the zoom-stops-playback rule — see _vpZoomStopPlayback.
    // Every zoom and pan write goes through _vApply, so this is the one place
    // both gestures (desktop hold-LMB, phone pinch-out) can be caught at once.
    let _vZoomStopped = false;
    function _vApply() {
      host.style.transform = `translate(${_vTx}px,${_vTy}px) scale(${_vScale})`;
      swipeCatcher.style.cursor = _vScale > 1.05 ? 'grab' : 'zoom-in';
      if (_vScale > 1.05) {
        if (!_vZoomStopped) { _vZoomStopped = true; _vpZoomStopPlayback(); }
      } else _vZoomStopped = false;
    }
    function _vpxy(e) {
      return window.rotateXY ? window.rotateXY(e) : { x: e.clientX, y: e.clientY };
    }

    // (dev0949) Open at a framing chosen elsewhere — the grid cell the Vss
    // slide came from. This is the SAME transform the hold-LMB zoom writes, so
    // a later gesture continues from here rather than snapping back to 1x.
    //
    // _vZoomStopped is latched true first: a carried-over framing is not a zoom
    // GESTURE, and _vApply would otherwise read it as one and pause the show
    // (dev0765) before the first frame had played.
    window._vpSetFraming = function (scale, coi) {
      const S = Number(scale);
      if (!isFinite(S) || S <= 1.02) return;
      // (dev0950) clientWidth/Height, not getBoundingClientRect: on a portrait
      // phone the page is CSS-rotated 90 degrees inside #rotateWrap, and a
      // rect reports PHYSICAL screen coords — width and height arrive swapped,
      // so the fit and both clamps came out against the wrong axes. Layout
      // dimensions ignore transforms, which is exactly what is wanted here.
      const cw = host.clientWidth, ch = host.clientHeight;
      if (!cw || !ch) return;
      // A <video> is object-fit:contain, so its box is the natural aspect
      // letterboxed inside the host; an iframe mount (YT/Vimeo) has already
      // been sized to fill the host, so there the host IS the box.
      let bw = cw, bh = ch;
      const v = host.querySelector('video');
      if (v && v.videoWidth && v.videoHeight) {
        const k = Math.min(cw / v.videoWidth, ch / v.videoHeight);
        bw = v.videoWidth * k; bh = v.videoHeight * k;
      }
      const f = _vpFramePan(cw, ch, bw, bh, coi, S);
      _vScale = S; _vTx = f.tx; _vTy = f.ty;
      _vZoomStopped = true;
      _vApply();
    };

    // ── TOUCH (dev0262): two-finger spread/pinch = zoom, two-finger pan,
    //     double-tap = return to G. Single tap = play/pause toggle.
    //     R→L one-finger swipe still closes (legacy escape hatch).
    (function wireTouchV() {
      const _ptrs = new Map();
      let _pinch = null, _drag = null, _swipe = null;
      let _lastTap = 0, _lastTapP = null;

      swipeCatcher.addEventListener('pointerdown', e => {
        if (e.pointerType === 'mouse') return;
        try { swipeCatcher.setPointerCapture(e.pointerId); } catch(_) {}
        const p = _vpxy(e);
        _ptrs.set(e.pointerId, p);

        if (_ptrs.size >= 2) {
          // Begin pinch / two-finger pan
          _swipe = null;
          const [a, b] = [..._ptrs.values()];
          _pinch = {
            scale: _vScale, tx: _vTx, ty: _vTy,
            dist: Math.hypot(b.x - a.x, b.y - a.y),
            mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2
          };
          _drag = null;
        } else {
          _pinch = null;
          _drag  = null;
          _swipe = { x: p.x, y: p.y, t: Date.now() };
        }
      }, true);

      swipeCatcher.addEventListener('pointermove', e => {
        if (e.pointerType === 'mouse' || !_ptrs.has(e.pointerId)) return;
        const p = _vpxy(e);
        _ptrs.set(e.pointerId, p);

        if (_ptrs.size >= 2 && _pinch) {
          const [a, b] = [..._ptrs.values()];
          const dist = Math.hypot(b.x - a.x, b.y - a.y);
          const mx   = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
          // Spread → scale up; pinch → scale down. Clamp [0.9, 8].
          _vScale = Math.min(8, Math.max(0.9, _pinch.scale * dist / _pinch.dist));
          // Two-finger pan: track centroid movement.
          _vTx    = _pinch.tx + (mx - _pinch.mx);
          _vTy    = _pinch.ty + (my - _pinch.my);
          _vApply();
          _swipe = null;
        }
      }, true);

      swipeCatcher.addEventListener('pointerup', e => {
        if (e.pointerType === 'mouse' || !_ptrs.has(e.pointerId)) return;
        const p = _vpxy(e);
        _ptrs.delete(e.pointerId);

        if (_ptrs.size === 0) {
          // All fingers lifted
          if (_swipe) {
            const dx = p.x - _swipe.x, dy = p.y - _swipe.y;
            const ms = Date.now() - _swipe.t;
            const horiz = Math.abs(dx) > 40 && Math.abs(dy) < Math.abs(dx) && ms < 800 && _vScale < 1.1;
            // (dev0703) One shared rule — see _vpHorizSwipe. Touch has no Shift,
            // so a phone gets plain ← = leave, plain → = next slide.
            if (horiz && _vpHorizSwipe(dx, e.shiftKey)) { _swipe = null; return; }
            // (dev1255) Up / down swipe = volume, the phone's ↑ / ↓: one 10% step
            // per 60px of travel, at least one.
            const vert = Math.abs(dy) > 40 && Math.abs(dx) < Math.abs(dy) && ms < 1200 && _vScale < 1.1;
            if (vert) {
              const steps = Math.max(1, Math.round(Math.abs(dy) / 60));
              _vpNudgeVolume((dy < 0 ? 1 : -1) * steps / 10);
              _swipe = null; return;
            }
            // Quick stationary tap
            if (Math.abs(dx) < 14 && Math.abs(dy) < 14 && ms < 300) {
              const now = Date.now();
              if (now - _lastTap < 350 && _lastTapP &&
                  Math.abs(p.x - _lastTapP.x) < 30 &&
                  Math.abs(p.y - _lastTapP.y) < 30) {
                // Double-tap → return to G
                _lastTap = 0; _lastTapP = null;
                _swipe = null; vpClose(); return;
              }
              _lastTap = now; _lastTapP = p;
              _swipe = null;
              if (typeof vpTogglePlay === 'function') vpTogglePlay();
              return;
            }
          }
          _swipe = null; _pinch = null; _drag = null;
        } else if (_ptrs.size === 1 && _pinch) {
          // One finger left after pinch — drop pinch state
          _pinch = null;
        }
      }, true);

      swipeCatcher.addEventListener('pointercancel', e => {
        if (e.pointerType === 'mouse') return;
        _ptrs.delete(e.pointerId);
        if (_ptrs.size === 0) { _swipe = null; _pinch = null; _drag = null; }
      }, true);
    })();

    // ── MOUSE: hold-LMB zoom + drag-pan + R→L swipe close + dblclick reset ─
    (function wireMouseV() {
      let mDown = false, mDragging = false;
      let mStart = null, mPanBase = null;
      let mAt = null;   // (dev1087) where the pointer is now — the zoom's fixed point
      let vzDelay = null;
      let hz = null;    // (dev1088) the running _vpHoldZoom, if any
      // (dev1279) Up / down drag = volume, when the press began at 1× and the
      // picture hasn't visibly magnified yet (≤1.05×, below the zoom-pauses
      // latch). Any small zoom this press made is undone. Zoomed in, a drag
      // still pans as before. mZ0 = the framing at the press; mVol = the drag.
      let mZ0 = null, mVol = null;

      function vzStop() {
        if (vzDelay) { clearTimeout(vzDelay); vzDelay = null; }
        if (hz) { hz.stop(); hz = null; }
      }

      swipeCatcher.addEventListener('pointerdown', e => {
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        e.preventDefault();
        vzStop();   // (dev1088) a press stops a ⇧ zoom still running on its own
        swipeCatcher.setPointerCapture(e.pointerId);
        const p = _vpxy(e);
        mDown = true; mDragging = false;
        mStart = { x: p.x, y: p.y, t: Date.now() };
        mAt = p;
        mPanBase = null;
        mZ0 = { s: _vScale, tx: _vTx, ty: _vTy };   // (dev1279)
        mVol = null;
        // (dev1088) ⇧ = glide to the middle and grow to 8× by itself; Ctrl = glide
        // to the middle while held; plain = grow from the mouse. See _vpHoldZoom.
        const mode = e.shiftKey ? 'shift' : e.ctrlKey ? 'ctrl' : 'plain';
        // 180 ms settle — quick clicks don't zoom
        // (dev1279) 300 ms: room to start an up/down volume drag first.
        vzDelay = setTimeout(() => {
          vzDelay = null;
          // host's own rect centre is C + t (the scale is about its centre)
          const hc = _vpCenterOf(host);
          hz = _vpHoldZoom({
            mode, m: mAt, max: 8,
            c: { x: hc.x - _vTx, y: hc.y - _vTy },
            get: () => ({ s: _vScale, tx: _vTx, ty: _vTy }),
            set: (s, tx, ty) => { _vScale = s; _vTx = tx; _vTy = ty; _vApply(); },
            alive: () => host.isConnected
          });
        }, 300);
      }, true);

      swipeCatcher.addEventListener('pointermove', e => {
        if (e.pointerType !== 'mouse' || !mDown) return;
        const p = _vpxy(e);
        if (!mDragging) { mAt = p; if (hz) hz.move(p); }
        if (!mDragging && Math.hypot(p.x - mStart.x, p.y - mStart.y) > 8) {
          mDragging = true;
          vzStop();
          mPanBase = { tx: _vTx, ty: _vTy, px: p.x, py: p.y };
          // (dev1279) Mostly up/down, from 1×, not yet visibly zoomed → volume.
          const ddx = p.x - mStart.x, ddy = p.y - mStart.y;
          if (mZ0 && mZ0.s <= 1.02 && _vScale <= 1.05 && Math.abs(ddy) > Math.abs(ddx)) {
            if (_vScale !== mZ0.s || _vTx !== mZ0.tx || _vTy !== mZ0.ty) {
              _vScale = mZ0.s; _vTx = mZ0.tx; _vTy = mZ0.ty; _vApply();
            }
            mVol = { y: mStart.y, v0: _vpVolNow() };
            swipeCatcher.style.cursor = 'ns-resize';
          }
        }
        if (mVol) {
          // 2 px = 1%; up = louder.
          _vpSetVolume(mVol.v0 + (mVol.y - p.y) / 200, true, p.y < mVol.y);
          return;
        }
        if (mDragging && _vScale > 1.05) {
          _vTx = mPanBase.tx + (p.x - mPanBase.px);
          _vTy = mPanBase.ty + (p.y - mPanBase.py);
          _vApply();
          swipeCatcher.style.cursor = 'grabbing';
        }
      }, true);

      swipeCatcher.addEventListener('pointerup', e => {
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        // (dev1088) Letting go ends the growing; a Ctrl glide still finishes
        // and a ⇧ zoom carries on to 8× (_vpHoldZoom's release).
        if (vzDelay) { clearTimeout(vzDelay); vzDelay = null; }
        if (hz) hz.release();
        const p = _vpxy(e);
        const wasDragging = mDragging;
        mDown = false; mDragging = false;
        if (mVol) {   // (dev1279) a volume drag: say where it ended
          mVol = null; mStart = null; mPanBase = null; _vApply();
          if (typeof toast === 'function') toast('Volume ' + Math.round(_vpVolNow() * 100) + '%', 800);
          return;
        }
        if (wasDragging && _vScale < 1.1 && mStart) {
          const dx = p.x - mStart.x, dy = p.y - mStart.y;
          const horiz = Math.abs(dx) > 60 && Math.abs(dy) < Math.abs(dx) &&
                        Date.now() - mStart.t < 1500;
          // (dev0703) One shared rule — see _vpHorizSwipe. ⇧+drag pages the deck
          // / the show; a plain R→L drag leaves the page, as it does everywhere.
          if (horiz && _vpHorizSwipe(dx, e.shiftKey)) {
            mStart = null; mPanBase = null; _vApply(); return;
          }
        }
        mStart = null; mPanBase = null;
        _vApply(); // restore cursor
      }, true);

      swipeCatcher.addEventListener('pointercancel', e => {
        if (e.pointerType !== 'mouse') return;
        vzStop(); mDown = false; mDragging = false;
        mStart = null; mPanBase = null; mVol = null;
      }, true);

      swipeCatcher.addEventListener('dblclick', () => {
        vzStop();
        _vScale = 1; _vTx = 0; _vTy = 0; _vApply();
      });
    })();

    // ── (dev0410) FLOATING STEP BUTTON (fsb) ─────────────────────────────
    // (dev1345) CTRL+right-click (was plain right-click, which kept popping it
    // by accident) on the V video area pops ONE small floating panel AT THE CURSOR
    // (it never centers and never moves itself). It has NOTHING to do with the
    // A-B select feature — Row 3 carries its OWN start/duration. Rows:
    //   (dev1070) Set AB / Save AB on top are the one bridge, and one-way and
    //         on demand: the window → V's A and B, or straight to My Loops.
    //   Row 1 PLAY-IN-STEPS:  ◀ [secs] ▶  ◀ free-runs backward / ▶ forward,
    //         one frame every `secs` s (wheel secs ±0.05, range 0–10;
    //         (dev0555) wheeling down to 0 FREEZES on the current frame,
    //         wheel back up to resume).
    //   Row 2 SINGLE STEP:    ◀ [▶/⏸] ▶  ◀/▶ nudge one frame; center = normal
    //         play / pause toggle.
    //   Row 3 FRAME WINDOW:   ⇄ [s] [d] ▶  two boxes define the window in
    //         frames — s (start, seeded to the frame under the playhead at
    //         right-click, wheel ±1) and d (duration in frames, init 10,
    //         wheel ±1). ⇄ plays the window then reverses (ping-pong loop);
    //         ▶ plays the window then restarts from s (forward loop). Both
    //         step one frame every Row-1 `secs`.
    //   Row 4: Choose (screen-record) / Save (row.steps + steps/*.mp4).
    // Changing `secs` re-rates a running loop IMMEDIATELY; (dev1070) changing s
    // or d stops everything and shows the first / last frame of the window.
    // Right-click while a loop runs → stop it (panel stays, two-stage); a
    // further right-click closes the panel and resumes play.
    // Wired ONCE on #gridFsContent (it persists across opens); handlers read
    // live globals so they keep working for every later V.
    (function wireFloatingStepButton() {
      if (content._fsbWired) return;
      content._fsbWired = true;

      const FRAME = 1 / 30;     // ~1 video frame (matches the arrow-key step)
      // (dev1073) Frame f is shown by parking MID-frame, (f+0.5)/30: at f/30
      // exactly, which frame a player shows hangs on float rounding and the
      // source's real rate (29.97 shows f-1 there). The proxy's step-clip cut
      // takes the frame on screen at the same mid-frame time, so the panel and
      // the saved clip agree frame for frame.
      const atFrame = f => (f + 0.5) * FRAME;
      const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

      // ── shared, stateless UI + player helpers ──────────────────────────
      function hl(btn, on) {
        btn.style.background  = on ? '#07c' : '#113';
        btn.style.borderColor = on ? '#0cf' : '#06f';
      }
      function mkBtn(html, title, minW) {
        const b = document.createElement('button');
        b.className = 'vp-btn';
        b.innerHTML = html;
        if (title) b.title = title;
        b.style.cssText += 'height:30px;font-size:15px;min-width:' + (minW || 34) + 'px;';
        b.addEventListener('pointerdown', e => e.stopPropagation());
        return b;
      }
      function mkBox(text, title) {
        const d = document.createElement('div');
        d.textContent = text;
        if (title) d.title = title;
        d.style.cssText = 'min-width:50px;height:30px;display:flex;align-items:center;'
          + 'justify-content:center;background:#001;color:#fd6;border:1px solid #08a;'
          + 'border-radius:4px;font:bold 15px monospace;';
        return d;
      }
      function mkRow() {
        const r = document.createElement('div');
        r.style.cssText = 'display:flex;align-items:center;gap:6px;justify-content:center;';
        return r;
      }
      function mkPanel() {
        const p = document.createElement('div');
        p.id = 'vp-fsb';
        p.style.cssText = 'position:absolute;z-index:200;background:#000;border:2px solid #06f;'
          + 'border-radius:9px;padding:8px;display:flex;flex-direction:column;gap:6px;'
          + 'box-shadow:0 4px 18px rgba(0,0,0,0.7);user-select:none;touch-action:none;';
        p.addEventListener('pointerdown', e => e.stopPropagation());
        return p;
      }
      function placePanel(panel, clientX, clientY) {
        // Pin the panel's top-left to the cursor, clamped inside the content
        // rect so it stays fully on screen. Never centers; never moves later.
        // Desktop/mouse oriented (V isn't CSS-rotated when a mouse is in play).
        const cr = content.getBoundingClientRect();
        const pw = panel.offsetWidth || 180, ph = panel.offsetHeight || 200;
        let lx = (clientX == null) ? 12 : clientX - cr.left;
        let ly = (clientY == null) ? 12 : clientY - cr.top;
        lx = clamp(lx, 4, Math.max(4, cr.width  - pw - 4));
        ly = clamp(ly, 4, Math.max(4, cr.height - ph - 4));
        panel.style.left = lx + 'px';
        panel.style.top  = ly + 'px';
        return { x: cr.left + lx, y: cr.top + ly };
      }
      function seekAbs(t) {
        const p = _vpState && _vpState.player; if (!p) return;
        try { if (_vpState.isYT) p.seekTo(t, true); else p.setCurrentTime(t); } catch (_) {}
      }
      function curT() {
        // Real current time. Disk/direct videos expose a synchronous <video>
        // via `.el`; YT/Vimeo fall back to the poller-maintained value.
        const p = _vpState && _vpState.player;
        if (p && p.el && Number.isFinite(p.el.currentTime)) return p.el.currentTime;
        return _vpState ? (_vpState.currentTime || 0) : 0;
      }
      function seekBusy() {
        // Disk/direct video exposes a real <video> via `.el`. While it is still
        // seeking, assigning currentTime again ABORTS the in-flight seek before
        // it renders — so at fast rates the frame never lands and the window
        // loop looks frozen. Callers skip a tick when this is true, letting the
        // prior seek complete first; the effective rate then honestly tracks how
        // fast the decoder can seek. YT/Vimeo have no `.el` → never busy here.
        const p = _vpState && _vpState.player;
        return !!(p && p.el && p.el.seeking);
      }

      // (dev0564/0565) After Save, pre-build the saved steps as a LOCAL clip via
      // the proxy (/frame/grab → yt-dlp -g + ffmpeg → steps/<VidTitle>.<x_s_d>.mp4,
      // stepped playback baked in; freeze = 5s still clip). G's step-frame mode
      // (hotkey A on the grid) loops it in a plain muted <video> — the only
      // chrome-free way to display YT frames in a cell. steps/ is gitignored
      // (grabbed material stays on this machine, never the public site). Web-video
      // rows only — disk/FSA rows have no URL the proxy can fetch. Fire-and-forget:
      // the steps themselves are already saved; G can also re-grab on demand.
      async function grabStepFrames(row, secs, startFrame, numFrames) {
        const name = (typeof window.stepClipName === 'function') ? window.stepClipName(row) : '';
        if (!name) return;
        if (!/^https?:\/\//i.test(row.link || '')) {
          if (typeof toast === 'function') toast('Step clip not grabbed — web videos only.', 2200);
          return;
        }
        if (typeof toast === 'function') toast('⏳ Building step clip for G…', 2600);
        try {
          const r = await fetch(PROXY_BASE + '/frame/grab', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: row.link, name, x: secs, s: startFrame, d: numFrames })
          });
          const j = await r.json().catch(() => ({}));
          if (!r.ok || !j.ok) throw new Error(j.error || ('HTTP ' + r.status));
          if (typeof toast === 'function')
            toast('✓ steps/' + j.file + ' (' + j.frames + ' frame' + (j.frames === 1 ? '' : 's')
              + (j.client ? ' · ' + j.client + ' — YT throttles this video\'s full-res streams' : '')
              + ') — press A on the grid to show it.', j.client ? 4600 : 3200);
        } catch (e) {
          if (typeof toast === 'function')
            toast('Step clip failed: ' + (e && e.message ? e.message : e)
              + ' — proxy restarted on 8081? Off VPN?', 4200);
        }
      }

      // ── the floating step button: one A-B-free frame-window panel ──────
      function buildFSB(clientX, clientY, init) {
        init = init || {};
        // (dev0415) Optional seed: saved x/s/d replayed from G "Play steps".
        let secs = isFinite(init.secs) ? clamp(+(+init.secs).toFixed(2), 0, 10) : 0.50;  // Row-1 rate: 1 frame / secs (0 = frozen)
        let startFrame = isFinite(init.startFrame) ? Math.max(0, init.startFrame | 0)
                                                   : Math.max(0, Math.floor(curT() / FRAME + 1e-6));  // box "s" (dev1073: the frame ON screen)
        let numFrames  = isFinite(init.numFrames) ? Math.max(0, init.numFrames | 0) : 10;      // box "d" (0 = hold start frame)
        let activeStart = startFrame, activeDur = numFrames;       // what a running loop uses
        let autoTimer = null, autoDir = 0;            // Row-1 free-run step
        let playTimer = null, playMode = null;        // Row-3: 'fwd' | 'boom'
        let playPos = 0, playDir = 1;                 // frame offset + direction
        let lastTickFrame = -1;                       // (dev0555) last frame tickPlay seeked — lets d=0 hold without re-seeking
        let recording = false;                        // (dev0418) Row-4 "Choose" screen-record toggle

        const intervalMs = () => Math.max(16, Math.round(secs * 1000));

        function syncBtns() {
          hl(r1back, autoDir === -1); hl(r1fwd, autoDir === 1);
          hl(r3boom, playMode === 'boom'); hl(r3fwd, playMode === 'fwd');
          r2play.innerHTML = _vpIsPlaying() ? '⏸' : '▶';
        }
        function refreshPendingMarks() {              // amber box = change waiting for cycle end
          r3sBox.style.borderColor = (startFrame !== activeStart) ? '#fa0' : '#08a';
          r3dBox.style.borderColor = (numFrames  !== activeDur)   ? '#fa0' : '#08a';
        }

        // ── Row 1: free-running frame step (◀ back / ▶ fwd) ──
        function armAuto() {
          if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
          if (!autoDir) return;
          if (secs === 0) return;                    // (dev0555) rate 0 = freeze on the current frame; wheel up re-arms
          autoTimer = setInterval(() => {
            if (seekBusy()) return;                    // let the prior seek land first
            try { vpSeekRelative(autoDir * FRAME); } catch (_) {}
          }, intervalMs());
        }
        function startAuto(dir) {
          if (autoDir === dir) { autoDir = 0; armAuto(); syncBtns(); return; }
          stopPlay();
          if (_vpIsPlaying()) _vpPauseNow();
          autoDir = dir; armAuto(); syncBtns();
        }

        // ── Row 3: window loop over [activeStart .. activeStart+activeDur] ──
        function stopPlay() {
          if (playTimer) { clearInterval(playTimer); playTimer = null; }
          playMode = null;
        }
        function applyPending() {                     // commit s/d at a cycle boundary
          activeStart = startFrame; activeDur = numFrames; refreshPendingMarks();
        }
        function tickPlay() {
          if (seekBusy()) return;                      // honest rate: wait for the frame to render
          const span = Math.max(0, activeDur);
          playPos += playDir;
          if (playMode === 'boom') {                  // ⇄ play to end, reverse, repeat
            if (playPos >= span) { playPos = span; playDir = -1; }
            else if (playPos <= 0) { playPos = 0; playDir = 1; applyPending(); }  // full cycle
          } else if (playPos > span) {                // ▶ play to end, restart from s
            playPos = 0; applyPending();
          }
          const f = activeStart + playPos;
          if (span === 0 && f === lastTickFrame) return;   // (dev0555) d=0 → hold the start frame, don't re-seek every tick
          lastTickFrame = f;
          seekAbs(atFrame(f));
        }
        function armPlay() {                           // (re)start ticking at the current rate
          if (playTimer) { clearInterval(playTimer); playTimer = null; }
          if (!playMode) return;
          if (secs === 0) return;                      // (dev0555) rate 0 = freeze in place; wheel up re-arms
          playTimer = setInterval(tickPlay, intervalMs());
        }
        function startPlay(mode) {
          if (playMode === mode) { stopPlay(); syncBtns(); return; }   // toggle off
          if (autoDir) { autoDir = 0; armAuto(); }
          if (_vpIsPlaying()) _vpPauseNow();
          applyPending();                              // begin from the shown s/d
          playMode = mode; playDir = 1; playPos = 0;
          seekAbs(atFrame(activeStart));
          armPlay(); syncBtns();
        }

        const panel = mkPanel();

        // Row 1 — play in steps (free-running)
        const r1 = mkRow();
        const r1back = mkBtn('◀', 'Play backward in steps');
        const r1box  = mkBox(secs.toFixed(2), 'Seconds per step (wheel; down to 0 = freeze frame)');
        const r1fwd  = mkBtn('▶', 'Play forward in steps');
        r1back.onclick = e => { e.stopPropagation(); startAuto(-1); };
        r1fwd.onclick  = e => { e.stopPropagation(); startAuto(1); };
        r1.append(r1back, r1box, r1fwd);
        r1.addEventListener('wheel', e => {
          e.preventDefault(); e.stopPropagation();
          // Fine 0.01 steps at/below 0.10, coarse 0.05 steps above; floor 0.00.
          // (At exactly 0.10: scrolling up coarsens to 0.15, down refines to 0.09.)
          // (dev0555) Wheeling down THROUGH 0.01 lands on 0.00 = FREEZE FRAME
          // (armAuto/armPlay skip the timer at 0); wheel up resumes at 0.01.
          const up = e.deltaY < 0;
          const step = (up ? secs < 0.10 : secs <= 0.10) ? 0.01 : 0.05;
          secs = clamp(+(secs + (up ? step : -step)).toFixed(2), 0, 10);
          r1box.textContent = secs.toFixed(2);
          if (autoDir) armAuto();                      // x value re-rates the loop IMMEDIATELY
          if (playMode) armPlay();
        }, { passive: false });

        // Row 2 — single frame step + play/pause
        const r2 = mkRow();
        const r2back = mkBtn('◀', 'Step back one frame');
        const r2play = mkBtn('▶', 'Play / pause');
        const r2fwd  = mkBtn('▶', 'Step forward one frame');
        r2back.onclick = e => { e.stopPropagation(); if (_vpIsPlaying()) _vpPauseNow(); vpSeekRelative(-FRAME); syncBtns(); };
        r2fwd.onclick  = e => { e.stopPropagation(); if (_vpIsPlaying()) _vpPauseNow(); vpSeekRelative(FRAME); syncBtns(); };
        r2play.onclick = e => { e.stopPropagation(); vpTogglePlay(); setTimeout(syncBtns, 60); };
        r2.append(r2back, r2play, r2fwd);

        // Row 3 — frame window: ⇄ [s] [d] ▶  (its own self-defined range)
        const r3 = mkRow();
        const r3boom = mkBtn('⇄', 'Loop the window back-and-forth (ping-pong)');
        const r3sBox = mkBox(String(startFrame), 'Start frame (wheel ±1)');
        const r3dBox = mkBox(String(numFrames),  'Frames to play (wheel ±1; 0 = hold the start frame)');
        const r3fwd  = mkBtn('▶', 'Loop the window forward (restart from start)');
        r3boom.onclick = e => { e.stopPropagation(); startPlay('boom'); };
        r3fwd.onclick  = e => { e.stopPropagation(); startPlay('fwd'); };
        r3.append(r3boom, r3sBox, r3dBox, r3fwd);
        // (dev1070) Wheeling s or d STOPS everything (both loops and native play)
        // and parks on the frame the box names — s shows the window's first
        // frame, d its last (s+d, the last one the loop plays). The old rule
        // (a running loop took the change at the end of its cycle, box amber
        // meanwhile) left you watching a loop instead of the frame you were
        // choosing.
        function stopAndShow(frame) {
          stopPlay();
          if (autoDir) { autoDir = 0; armAuto(); }
          if (_vpIsPlaying()) _vpPauseNow();
          applyPending();
          lastTickFrame = -1;
          seekAbs(atFrame(frame));
          syncBtns();
          _vpUpdateABLines();                          // (dev1071) the green/red pair follows s / d
        }
        r3sBox.addEventListener('wheel', e => {        // s = start frame, ±1
          e.preventDefault(); e.stopPropagation();
          // (dev1072) The END stays put: s forward N → d down N, back N → d up N.
          // s can't pass the end (d floors at 0, the hold-one-frame case).
          const endFrame = startFrame + numFrames;
          startFrame = clamp(startFrame + (e.deltaY < 0 ? 1 : -1), 0, endFrame);
          numFrames = endFrame - startFrame;
          r3sBox.textContent = String(startFrame);
          r3dBox.textContent = String(numFrames);
          stopAndShow(startFrame);
        }, { passive: false });
        r3dBox.addEventListener('wheel', e => {        // d = # frames, ±1; (dev0555) floor 0 = hold the start frame
          e.preventDefault(); e.stopPropagation();
          numFrames = clamp(numFrames + (e.deltaY < 0 ? 1 : -1), 0, 100000);
          r3dBox.textContent = String(numFrames);
          stopAndShow(startFrame + numFrames);
        }, { passive: false });

        // ── (dev1070) Row 0b — Set AB / Save AB: the window as V's A→B ──
        // Set AB puts V's A on the window's first frame (s) and B on its last
        // (s+d), then parks on A. Each mark goes mid-frame, and on a disk video
        // _vpSnapMark moves it to the middle of the real frame there (dev1060).
        // Save AB is the toolbar's AB💾 (a "My Loops" entry); with A or B unset it
        // takes them from the window first, so one click saves the window.
        function setABFromWindow(quiet) {
          if (!_vpState || !_vpState.player) return false;
          stopAndShow(startFrame);
          _vpState.aPoint = (startFrame + 0.5) * FRAME;
          _vpState.bPoint = (startFrame + numFrames + 0.5) * FRAME;
          vpUpdateABStyle();
          _vpSnapMark('aPoint'); _vpSnapMark('bPoint');
          if (!quiet && typeof toast === 'function')
            toast('A→B = frames ' + startFrame + '–' + (startFrame + numFrames)
              + (numFrames ? '' : ' (d is 0: A and B on one frame)'), 1800);
          return true;
        }
        const rAB = mkRow();
        const setABBtn  = mkBtn('Set AB', 'Set V\'s A to the start frame (s) and B to the last frame (s+d)', 64);
        const saveABBtn = mkBtn('Save AB', 'Save A→B as a loop in My Loops, like the toolbar\'s AB💾 (unset A/B come from this window first)', 64);
        setABBtn.style.cssText  += 'font-size:13px;background:#530;border-color:#f80;color:#f80;';
        saveABBtn.style.cssText += 'font-size:13px;background:#350;border-color:#8f0;color:#8f0;';
        setABBtn.onclick  = e => { e.stopPropagation(); setABFromWindow(false); };
        saveABBtn.onclick = e => { e.stopPropagation();
          if (_vpState && (_vpState.aPoint == null || _vpState.bPoint == null)) setABFromWindow(true);
          vpSaveAB(); };
        rAB.append(setABBtn, saveABBtn);

        // ── (dev0419) "Choose" = record JUST the V video region to an .mp4 ──
        // gdigrab can crop to a screen rect, so instead of the whole desktop we
        // capture only #grid-fs-video (the video area, above the 80px toolbar).
        // To keep the capture clean: on record we HIDE this fsc panel and show a
        // small ⏹ stop button down in the toolbar strip — BELOW the captured
        // region, so neither the panel nor the button ever lands in the frame.
        // The step loop is timer-driven, so it keeps playing while the panel is
        // hidden; if nothing is looping yet we auto-start the forward window loop
        // so "Choose" always yields a stepped clip. Click ⏹ to stop & save.
        let recStopBtn = null;

        // Crop to the ACTUAL video pixels and map them to desktop DEVICE pixels
        // (what gdigrab's -offset_x/-offset_y/-video_size want). screenX/Y +
        // getBoundingClientRect are CSS px, so scale by devicePixelRatio. Assumes
        // a single primary, unzoomed monitor (true for the step-record workflow);
        // the viewport's screen-top is approximated as window.screenY + the top
        // chrome height. Clamped to the viewport + >=0 so the crop stays on the
        // primary desktop.
        //
        // (dev0421) dev0419 cropped to #grid-fs-video, but that host is
        // `inset:0 0 80px 0` — the WHOLE viewport minus the toolbar — so the clip
        // came out ~full-screen. The disk <video> is object-fit:contain, i.e.
        // letterboxed, so the real frame is a centered sub-rect; reuse
        // _vpCropRenderRect to find it.
        //
        // (dev0422) YT/Vimeo are cross-origin iframes — can't read the inner
        // <video>, and oEmbed only reports thumbnail dims (≈4:3/16:9, never the
        // true aspect). So assume 16:9 (landscape) / 9:16 (portrait — from a
        // /shorts/ URL or the row's P/S field), which is what virtually all
        // YT/Vimeo content is, and contain-fit that aspect inside the host.
        // Anything else (no video, no iframe) → host rect.
        function vRegionDevicePx() {
          const host = document.getElementById('grid-fs-video');
          if (!host) return null;
          const hr = host.getBoundingClientRect();
          const dpr = window.devicePixelRatio || 1;
          const chromeTop = Math.max(0, (window.outerHeight || 0) - (window.innerHeight || 0));

          // Default = whole host; shrink to the real video frame per media type.
          let left = hr.left, top = hr.top, right = hr.right, bottom = hr.bottom;
          const vid = host.querySelector('video');
          if (vid && vid.videoWidth > 0 && vid.videoHeight > 0) {
            // Disk <video> (object-fit:contain) — exact letterbox from intrinsic dims.
            const rr = _vpCropRenderRect(host, vid);   // host-local contain rect
            left  = hr.left + rr.rx;   top    = hr.top + rr.ry;
            right = left    + rr.rw;   bottom = top    + rr.rh;
          } else if (host.querySelector('iframe')) {
            // YT/Vimeo — contain-fit an assumed 16:9 / 9:16 inside the host.
            const row  = window._vpCurrentRow;
            const link = String((row && row.link) || '');
            const portrait =
                 /youtube\.com\/shorts\//i.test(link)
              || (window.isInstagramLink && window.isInstagramLink(link) && /\/reel\//i.test(link))
              || (window.rowMode && window.rowMode(row) === 'P')
              || (window.rowPSValue && window.rowPSValue(row) === 'P');
            const ar = portrait ? (9 / 16) : (16 / 9);   // width / height
            let rw = hr.width, rh = rw / ar;
            if (rh > hr.height) { rh = hr.height; rw = rh * ar; }
            left  = hr.left + (hr.width  - rw) / 2;   top    = hr.top + (hr.height - rh) / 2;
            right = left    + rw;                     bottom = top    + rh;
            // (dev0423) Landscape YT/Vimeo still paint a bottom control bar (seek
            // bar + icons + the gradient/spacing above it) while paused/stepped,
            // even with controls off — it sits at the bottom of the iframe (=host).
            // When the video fills the host height that bar overlays the video
            // bottom and lands in the crop, so pull the crop's bottom edge up out
            // of the chrome zone — but only where it WOULD overlap (a letterboxed
            // video that already ends above the bar is untouched). Portrait
            // (Shorts) shows no such bar, so leave it alone.
            if (!portrait) {
              const CHROME = 0.12;   // fraction of host height the bottom chrome spans
              bottom = Math.min(bottom, hr.bottom - hr.height * CHROME);
            }
          }

          // Clamp to the on-screen viewport so the crop stays on the desktop.
          left   = Math.max(0, left);
          top    = Math.max(0, top);
          right  = Math.min(window.innerWidth,  right);
          bottom = Math.min(window.innerHeight, bottom);
          if (right - left < 2 || bottom - top < 2) return null;
          return {
            x: Math.max(0, Math.round((window.screenX + left) * dpr)),
            y: Math.max(0, Math.round((window.screenY + chromeTop + top) * dpr)),
            w: Math.max(2, Math.round((right - left) * dpr)),
            h: Math.max(2, Math.round((bottom - top) * dpr))
          };
        }

        function showStopButton() {
          if (recStopBtn) return;
          const b = document.createElement('button');
          b.id = 'vp-rec-stop';
          // Far bottom-right corner, over the toolbar strip (below the captured
          // video region) so it never appears in the recording. z-index tops all.
          b.style.cssText = 'position:absolute;right:12px;bottom:20px;z-index:100000;'
            + 'height:40px;min-width:104px;padding:0 16px;border-radius:8px;'
            + 'border:2px solid #f44;background:#a00;color:#fff;font:bold 15px sans-serif;'
            + 'cursor:pointer;box-shadow:0 3px 14px rgba(0,0,0,0.7);';
          b.innerHTML = '⏹ Stop';
          b.title = 'Stop & save the recording';
          b.addEventListener('pointerdown', e => e.stopPropagation());
          b.onclick = e => { e.stopPropagation(); stopRecording(); };
          content.appendChild(b);
          recStopBtn = b;
        }
        function hideStopButton() {
          if (recStopBtn && recStopBtn.parentNode) recStopBtn.parentNode.removeChild(recStopBtn);
          recStopBtn = null;
        }

        async function startRecording() {
          if (recording) return;
          const region = vRegionDevicePx();
          panel.style.display = 'none';                 // out of frame before capture
          showStopButton();
          if (!playMode && !autoDir) startPlay('fwd');  // ensure the steps are running
          try {
            const r = await fetch(PROXY_BASE + '/rec/start', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(region ? { fps: 30, region } : { fps: 30 })
            });
            const j = await r.json().catch(() => ({}));
            if (!r.ok || !j.ok) throw new Error(j.error || ('HTTP ' + r.status));
            recording = true;
            if (typeof toast === 'function')
              toast('● Recording the V video — click ⏹ Stop (bottom-right) to save.', 2600);
          } catch (e) {
            // Most likely the proxy isn't running — restore the panel + clean up.
            recording = false;
            hideStopButton();
            panel.style.display = '';
            if (typeof toast === 'function')
              toast('Record failed: ' + (e && e.message ? e.message : e)
                + ' — is proxy.js running on 8081?', 3600);
          }
        }

        async function stopRecording() {
          hideStopButton();
          panel.style.display = '';                     // bring the fsc panel back
          if (!recording) return;
          recording = false;
          try {
            const r = await fetch(PROXY_BASE + '/rec/stop', {
              method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
            });
            const j = await r.json().catch(() => ({}));
            if (j && j.output) {
              const name = String(j.output).split(/[\\/]/).pop();
              const dur = j.durationMs ? ' · ' + (j.durationMs / 1000).toFixed(1) + 's' : '';
              if (typeof toast === 'function') toast('✓ Saved ' + name + dur, 3000);
            } else if (typeof toast === 'function') {
              toast('Recording stopped' + (j && j.error ? ': ' + j.error : '') + '.', 2400);
            }
          } catch (e) {
            if (typeof toast === 'function')
              toast('Stop failed: ' + (e && e.message ? e.message : e), 3000);
          }
        }

        // Row 4 — Choose (screen-record toggle) / Save
        const r4 = mkRow();
        const chooseBtn = mkBtn('Choose', 'Record just the V video region to an .mp4 (panel hides; ⏹ Stop bottom-right)', 64);
        const saveBtn   = mkBtn('Save', 'Save these steps to the current row', 64);
        chooseBtn.onclick = e => { e.stopPropagation(); if (!recording) startRecording(); else stopRecording(); };
        // (dev0413) Save x/s/d to the current row's `steps` field in ml.json as a
        // compact "x,s,d" string (x = secs/frame rate, s = start frame, d = frames).
        // G's "Play steps" reads it back. String keeps the auto-discovered T column
        // readable (an object would render as [object Object]).
        saveBtn.onclick = e => { e.stopPropagation();
          const row = window._vpCurrentRow;
          if (!row) { if (typeof toast === 'function') toast('Save — no current row.', 1500); return; }
          row.steps = secs.toFixed(2) + ',' + startFrame + ',' + numFrames;
          if (typeof isoNow === 'function') row.DateModified = isoNow();
          if (typeof save === 'function') save();
          if (typeof toast === 'function')
            toast('✓ Steps saved: start ' + startFrame + ' · ' + numFrames
              + 'f @ ' + secs.toFixed(2) + 's', 1800);
          grabStepFrames(row, secs, startFrame, numFrames); };  // (dev0564) pre-grab jpgs for G's A toggle
        r4.append(chooseBtn, saveBtn);

        // (dev0725) Close ✕, top right. Right-clicking anywhere already dismissed
        // the panel, but that is not something the panel says about itself —
        // and on a touchpad it isn't much of an offer either. Its own row rather
        // than an absolutely-placed corner, so it can never sit over Row 1.
        const r0 = mkRow();
        r0.style.justifyContent = 'flex-end';
        r0.style.margin = '-4px -2px -4px 0';
        const closeX = document.createElement('span');
        closeX.textContent = '✕';
        closeX.title = 'Close the step panel (right-click anywhere does it too)';
        closeX.style.cssText = 'cursor:pointer;color:#9ab;padding:0 3px;font:13px ui-monospace,Consolas,monospace;';
        closeX.onmouseenter = () => { closeX.style.color = '#fff'; };
        closeX.onmouseleave = () => { closeX.style.color = '#9ab'; };
        closeX.onclick = ev => { ev.stopPropagation(); removeFSB(false); };
        r0.append(closeX);

        panel.append(r0, rAB, r1, r2, r3, r4);
        content.appendChild(panel);
        const pos = placePanel(panel, clientX, clientY);
        syncBtns();
        if (init.autoPlay) startPlay('fwd');         // (dev0415) replay saved steps on open

        return {
          el: panel, pos,
          // (dev1071) The window as times, for the timeline's green/red pair
          // (_vpUpdateABLines shows these instead of A/B while the panel is open).
          // Mid-frame, the same as Set AB puts the marks.
          marks() { return { a: (startFrame + 0.5) * FRAME, b: (startFrame + numFrames + 0.5) * FRAME }; },
          cleanup() {
            // (dev0418) Dismissed mid-record → tell the proxy to finalize the
            // mp4 (fire-and-forget; the file is still saved even as V closes).
            if (recording) {
              recording = false;
              try { fetch(PROXY_BASE + '/rec/stop', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
              }); } catch (_) {}
            }
            hideStopButton();
            if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
            if (playTimer) { clearInterval(playTimer); playTimer = null; }
            if (panel.parentNode) panel.parentNode.removeChild(panel);
          }
        };
      }

      function removeFSB(resumePlay) {
        const f = window._vpFSB;
        if (!f) return;
        try { f.cleanup(); } catch (_) {}
        window._vpFSB = null;
        _vpUpdateABLines();                            // (dev1071) green/red back to A/B
        if (resumePlay && _vpState && _vpState.player && !_vpIsPlaying()) {
          try { vpTogglePlay(); } catch (_) {}
        }
      }

      // (dev0415) Open the panel programmatically (not from a right-click),
      // seeded with saved x/s/d and optionally auto-running the forward loop.
      // Pinned to the lower-right corner above the 80px V toolbar. Used by G's
      // "Play steps" YouTube path so YT replays in V — the V path seeks it
      // cleanly (no in-cell paused-frame giant play button). Persists across V
      // opens (this IIFE wires once; handlers read live globals).
      window._vpOpenStepsPanel = function(secs0, startFrame0, numFrames0, autoPlay) {
        if (window._vpFSB) { try { window._vpFSB.cleanup(); } catch (_) {} window._vpFSB = null; }
        const f = buildFSB(null, null, { secs: secs0, startFrame: startFrame0,
                                         numFrames: numFrames0, autoPlay: !!autoPlay });
        window._vpFSB = f;
        _vpUpdateABLines();                            // (dev1071) its window on the bar
        try {
          const cr = content.getBoundingClientRect();
          const pw = f.el.offsetWidth || 180, ph = f.el.offsetHeight || 200;
          f.el.style.left = Math.max(4, cr.width  - pw - 8) + 'px';
          f.el.style.top  = Math.max(4, cr.height - 80 - ph - 8) + 'px';
        } catch (_) {}
        return f;
      };

      // (dev1345) Opening takes Ctrl. Windows raises contextmenu on button
      // RELEASE, so Ctrl is also noted at the press, in case it is let go first.
      let _fsbCtrlDown = false;
      content.addEventListener('pointerdown', e => {
        _fsbCtrlDown = e.button === 2 && e.ctrlKey;
      }, true);
      content.addEventListener('contextmenu', e => {
        const withCtrl = e.ctrlKey || _fsbCtrlDown;
        _fsbCtrlDown = false;
        // Only over an active video player; leave images/quiz/etc. alone.
        if (!_vpState || !_vpState.player) return;
        e.preventDefault(); e.stopPropagation();
        // (dev0725) Inside a crop text box the right-click is about the TEXT, so
        // that case never reaches here: (dev0750) the box carries its own
        // contextmenu listener and stops the event there, which is what makes
        // the same menu work on a still, where there is no V around this at all.
        if (window._vpFSB) {
          removeFSB(true);                                       // right-click anywhere → dismiss + resume
          return;
        }
        // (dev1345) A plain right-click opens nothing (and no browser menu). A
        // phone's long-press has no Ctrl to hold, so it still opens the panel.
        if (!withCtrl && e.pointerType !== 'touch') return;
        window._vpFSB = buildFSB(e.clientX, e.clientY);          // open AT the cursor
        _vpUpdateABLines();                                      // (dev1071) its window on the bar
        if (_vpIsPlaying()) _vpPauseNow();                       // pause so stepping shows
      });
    })();

    // Reset zoom state when V closes (vpClose calls this implicitly via
    // content.innerHTML = '' on next open, but reset here too for safety).
    const _vResetZoom = () => { _vScale = 1; _vTx = 0; _vTy = 0; };
    // Expose on host so vpClose can call it if needed
    host._resetZoom = _vResetZoom;
    
    // Build controls toolbar
    //
    // (dev0741) height:70px was a FIXED height, and the control row inside it a
    // single non-wrapping flex line. Measured, that line needs 725px: three
    // transport buttons + mute (80px) + the speed slider + Selected/Full + CC +
    // the seven-button A-B cluster + close. A phone's landscape frame is often
    // narrower than that — and its width MOVES, because in portrait the rotated
    // wrap's width is window.innerHeight, which grows and shrinks as the URL bar
    // hides and returns. So the same row would fit on one open and overflow on
    // the next, which is exactly the "some cells, not all" symptom: A-B sits
    // second from the right, so it is the first thing pushed off the edge.
    //
    // min-height, not height: the bar is anchored at bottom:0 and now grows
    // UPWARD as its rows wrap, so nothing it contains can leave the screen.
    // _vpSyncToolbarHeight (below) keeps the video host clear of it.
    const toolbar = document.createElement('div');
    toolbar.id = 'vp-toolbar';
    toolbar.style.cssText = 'position:absolute;bottom:0;left:0;right:0;min-height:70px;background:#000;border-top:2px solid #06f;display:flex;flex-direction:column;padding:4px 12px;box-sizing:border-box;';
    
    // Timeline row
    const timelineRow = document.createElement('div');
    timelineRow.style.cssText = 'display:flex;align-items:center;gap:8px;height:24px;';
    
    // Timeline bar
    const timeline = document.createElement('div');
    timeline.id = 'vp-timeline';
    // (dev0262) touch-action:none — without this the rotated portrait page
    // treats a visual horizontal drag as a physical vertical gesture and the
    // browser fires pointercancel before our scrub handler can run.
    timeline.style.cssText = 'flex:1;height:16px;background:#113;border:1px solid #06f;border-radius:3px;position:relative;cursor:pointer;touch-action:none;';
    
    // Segment markers on timeline (drawn first, under progress)
    const markers = document.createElement('div');
    markers.id = 'vp-markers';
    markers.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:1;';
    timeline.appendChild(markers);
    
    // Progress bar (semi-transparent so segments show through)
    const progress = document.createElement('div');
    progress.id = 'vp-progress';
    progress.style.cssText = 'position:absolute;left:0;top:0;bottom:0;background:rgba(0,102,255,0.5);border-radius:2px;pointer-events:none;z-index:2;';
    timeline.appendChild(progress);
    
    // Playhead
    const playhead = document.createElement('div');
    playhead.id = 'vp-playhead';
    playhead.style.cssText = 'position:absolute;top:-2px;bottom:-2px;width:3px;background:#ff0;border-radius:2px;pointer-events:none;z-index:3;';
    timeline.appendChild(playhead);
    
    timelineRow.appendChild(timeline);
    toolbar.appendChild(timelineRow);
    
    // Controls row
    // (dev0741) Wraps. On a frame wide enough for all 725px this is the single
    // line it has always been; on a narrower one the A-B cluster drops to a
    // second line instead of running off the right edge. height→min-height so
    // the row can actually be two lines tall, and row-gap keeps them apart.
    const ctrlRow = document.createElement('div');
    ctrlRow.id = 'vp-ctrlrow';
    // (dev1278) justify-content:flex-end — the buttons sit at the RIGHT end of
    // the bar (a wrapped second line too), not the left.
    ctrlRow.style.cssText = 'display:flex;align-items:center;flex-wrap:wrap;justify-content:flex-end;'
      + 'gap:6px;row-gap:4px;min-height:36px;margin-top:4px;';
    
    // Prev/Next buttons
    const btnPrev = document.createElement('button');
    btnPrev.id = 'vp-prev';
    btnPrev.className = 'vp-btn';
    btnPrev.innerHTML = '◀';
    btnPrev.title = 'Frame back (←)';
    
    const btnPlay = document.createElement('button');
    btnPlay.id = 'vp-play';
    btnPlay.className = 'vp-btn';
    btnPlay.innerHTML = '▶';
    btnPlay.title = 'Play/Pause (Space)';
    
    const btnNext = document.createElement('button');
    btnNext.id = 'vp-next';
    btnNext.className = 'vp-btn';
    btnNext.innerHTML = '▶';
    btnNext.title = 'Frame forward (→)';

    // (dev1278) Direction: forward / backward. Backward plays by stepping the
    // picture back in time (disk and direct videos; YouTube/Vimeo can't).
    const dirBtn = document.createElement('button');
    dirBtn.id = 'vp-dir';
    dirBtn.className = 'vp-btn';
    // (dev1278) Loop (default) / OnePlay: at the end of A→B, the selection or
    // the whole video, go round again or stop there.
    const loopBtn = document.createElement('button');
    loopBtn.id = 'vp-loopmode';
    loopBtn.className = 'vp-btn';

    // (zip0148) Mute button moved here, into what used to be the time
    // display slot. The "0.0s / 99999.0s" text was eliminated — the
    // segment markers and progress bar already show position visually,
    // and the numeric readout took toolbar space without earning it.
    // Putting mute here also tests a hypothesis about Opera Mini Android:
    // when mute lived next to the AB caret cluster, tapping it sometimes
    // appeared to pause the video. Moving it well away from any other
    // tap target lets us isolate whether the symptom follows the button
    // or stays anchored to that physical screen location.
    const muteBtn = document.createElement('button');
    muteBtn.id = 'vp-mute';
    muteBtn.className = 'vp-btn';
    // (zip0143) SVG icon (helper defined late in the script). Defaults
    // to unmuted; toggle code below replaces with the muted variant
    // once the player has been mounted with its initial mute state.
    muteBtn.innerHTML = (window.muteIconHTML ? window.muteIconHTML(false) : '🔊');
    muteBtn.title = 'Mute (M)';
    // (zip0148) Slightly wider/taller to occupy the freed time-display
    // real estate and give Opera Mini a generous tap target.
    muteBtn.style.cssText += 'min-width:80px;padding:4px 12px;';

    // (dev1279) Volume % box beside the speaker. Wheel over it = ±5%; ↑/↓ and
    // an up/down drag on the picture change it too (_vpSetVolume repaints it).
    const volBox = document.createElement('span');
    volBox.id = 'vp-vol';
    volBox.title = 'Volume: mouse wheel over this box, ↑ / ↓, or drag up / down on the picture';
    volBox.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;'
      + 'min-width:44px;height:28px;padding:0 6px;box-sizing:border-box;border:1px solid #06f;'
      + 'border-radius:4px;background:#113;color:#8cf;font:12px monospace;cursor:ns-resize;'
      + 'user-select:none;flex:0 0 auto;';
    volBox.textContent = '100%';

    // Speed control
    const speedWrap = document.createElement('div');
    // (dev0741) flex:0 0 auto — in a wrapping row a shrinkable group squeezes
    // to an unusable width rather than moving to the next line. Whole or moved.
    speedWrap.style.cssText = 'display:flex;align-items:center;gap:4px;flex:0 0 auto;';
    const speedLbl = document.createElement('span');
    speedLbl.style.cssText = 'color:#888;font-size:11px;';
    speedLbl.textContent = 'Spd';
    // (dev0970) A menu, not the 0.5–2x slider: 1/16x to 16x is a range a slider
    // can only cover in steps too coarse at the bottom or too fine at the top.
    // Each player's real range is applied when the menu is opened — see
    // _vpSpeedFit — since the mount that decides it hasn't happened yet.
    const speedSel = document.createElement('select');
    speedSel.id = 'vp-speed';
    speedSel.title = 'Playback speed';
    speedSel.style.cssText = 'background:#113;color:#8cf;border:1px solid #06f;'
      + 'border-radius:3px;font-size:11px;padding:1px 2px;cursor:pointer;';
    VP_SPEEDS.forEach(s => {
      const o = document.createElement('option');
      o.value = String(s);
      o.textContent = _vpSpeedLabel(s);
      if (s === 1) o.selected = true;
      speedSel.appendChild(o);
    });
    speedWrap.appendChild(speedLbl);
    speedWrap.appendChild(speedSel);
    
    // Selected/Full toggle
    const toggleBtn = document.createElement('button');
    toggleBtn.id = 'vp-toggle';
    toggleBtn.className = 'vp-btn';
    toggleBtn.style.cssText += 'font-size:10px;padding:4px 8px;min-width:60px;';
    toggleBtn.innerHTML = '● Selected<br><span style="font-size:9px;color:#666;">Full</span>';
    toggleBtn.title = 'Toggle Selected/Full';
    // (dev0667) Opened from a user loop → the state above starts in Full, so
    // the button must say so or the first click toggles the wrong way.
    if (_armLoop) toggleBtn.innerHTML = '<span style="font-size:9px;color:#666;">Selected</span><br>● Full';
    
    // CC button
    const ccBtn = document.createElement('button');
    ccBtn.id = 'vp-cc';
    ccBtn.className = 'vp-btn';
    ccBtn.textContent = 'CC';
    ccBtn.title = 'Closed Captions (Shift+C)';
    if (_vpState && _vpState.ccOn) { ccBtn.style.background = '#050'; ccBtn.style.borderColor = '#0f0'; }
    
    // (zip0148) Mute button used to be defined here; moved earlier in
    // the toolbar where the time display used to live. See comment by
    // its new definition for the reasoning.
    
    // A-B buttons with carets
    // (dev0741) flex:0 0 auto for the same reason as speedWrap — these seven are
    // the whole point of the bar on a phone and must never be shaved.
    const abWrap = document.createElement('div');
    abWrap.id = 'vp-abwrap';
    abWrap.style.cssText = 'display:flex;align-items:center;gap:2px;flex:0 0 auto;';
    
    // A- caret
    const aMinusBtn = document.createElement('button');
    aMinusBtn.id = 'vp-a-minus';
    aMinusBtn.className = 'vp-btn';
    aMinusBtn.textContent = '◀';
    aMinusBtn.title = 'A one frame back';
    aMinusBtn.style.cssText += 'background:#530;border-color:#f80;color:#f80;padding:4px 6px;font-size:10px;min-width:20px;';
    
    const aBtn = document.createElement('button');
    aBtn.id = 'vp-a';
    aBtn.className = 'vp-btn';
    aBtn.textContent = 'A';
    aBtn.title = 'Set A point (click again to clear)';
    // (dev1070) Fixed width, set or not — _vpSizeABBtns fits it to the video.
    aBtn.style.cssText += 'background:#530;border-color:#f80;color:#f80;' + VP_AB_BTN_CSS;
    
    // A+ caret
    const aPlusBtn = document.createElement('button');
    aPlusBtn.id = 'vp-a-plus';
    aPlusBtn.className = 'vp-btn';
    aPlusBtn.textContent = '▶';
    aPlusBtn.title = 'A one frame on';
    aPlusBtn.style.cssText += 'background:#530;border-color:#f80;color:#f80;padding:4px 6px;font-size:10px;min-width:20px;';
    
    // ABsave button
    const abSaveBtn = document.createElement('button');
    abSaveBtn.id = 'vp-ab-save';
    abSaveBtn.className = 'vp-btn';
    abSaveBtn.textContent = 'AB💾';
    // (dev0667) Now saves a user loop (loops.js → menu "My Loops"), not a field.
    abSaveBtn.title = 'Save A→B as a loop in My Loops (L)';
    abSaveBtn.style.cssText += 'background:#350;border-color:#8f0;color:#8f0;font-size:10px;';
    
    // B- caret
    const bMinusBtn = document.createElement('button');
    bMinusBtn.id = 'vp-b-minus';
    bMinusBtn.className = 'vp-btn';
    bMinusBtn.textContent = '◀';
    bMinusBtn.title = 'B one frame back';
    bMinusBtn.style.cssText += 'background:#530;border-color:#f80;color:#f80;padding:4px 6px;font-size:10px;min-width:20px;';
    
    const bBtn = document.createElement('button');
    bBtn.id = 'vp-b';
    bBtn.className = 'vp-btn';
    bBtn.textContent = 'B';
    bBtn.title = 'Set B point (click again to clear)';
    bBtn.style.cssText += 'background:#530;border-color:#f80;color:#f80;' + VP_AB_BTN_CSS;
    
    // B+ caret
    const bPlusBtn = document.createElement('button');
    bPlusBtn.id = 'vp-b-plus';
    bPlusBtn.className = 'vp-btn';
    bPlusBtn.textContent = '▶';
    bPlusBtn.title = 'B one frame on';
    bPlusBtn.style.cssText += 'background:#530;border-color:#f80;color:#f80;padding:4px 6px;font-size:10px;min-width:20px;';
    
    abWrap.appendChild(aMinusBtn);
    abWrap.appendChild(aBtn);
    abWrap.appendChild(aPlusBtn);
    abWrap.appendChild(abSaveBtn);
    abWrap.appendChild(bMinusBtn);
    abWrap.appendChild(bBtn);
    abWrap.appendChild(bPlusBtn);
    
    // (dev0913) Collapse button -- next to Close, and the margin-left:auto that
    // pushes the pair to the right end of the row moves here with it.
    const hideBtn = document.createElement('button');
    hideBtn.id = 'vp-collapse';
    hideBtn.className = 'vp-btn';
    hideBtn.innerHTML = '⌄';
    // (dev0970) On a video with a timeline this goes to the SLIM dressing (the
    // thin strip over the picture, ☰ to come back) rather than hiding the bar
    // outright. Only the embeds with no timeline still collapse the old way.
    const _hideSlims = _vpRowAnswersApi(window._vpCurrentRow);
    hideBtn.title = _hideSlims
      ? 'Slim controls: a thin timeline over the picture (v)'
      : 'Hide these controls for more picture (the ⌃ tab brings them back)';
    hideBtn.style.cssText += 'background:#123;border-color:#69c;color:#9cf;';   // (dev1278) no margin-left:auto: the row is right-justified
    hideBtn.addEventListener('click', e => {
      e.stopPropagation();
      if (_hideSlims) vpToggleSlimChrome(true); else vpCollapseControls(true);
    });

    // Close button
    const closeBtn = document.createElement('button');
    closeBtn.id = 'vp-close';
    closeBtn.className = 'vp-btn';
    closeBtn.innerHTML = '✕';
    closeBtn.title = 'Close (Esc)';
    closeBtn.style.cssText += 'background:#500;border-color:#f00;color:#f44;';
    
    ctrlRow.appendChild(btnPrev);
    ctrlRow.appendChild(btnPlay);
    ctrlRow.appendChild(btnNext);
    ctrlRow.appendChild(dirBtn);    // (dev1278)
    ctrlRow.appendChild(loopBtn);   // (dev1278)
    // (zip0148) muteBtn now occupies the slot that used to hold the
    // numeric time display.
    ctrlRow.appendChild(muteBtn);
    ctrlRow.appendChild(volBox);   // (dev1279)
    ctrlRow.appendChild(speedWrap);
    ctrlRow.appendChild(toggleBtn);
    ctrlRow.appendChild(ccBtn);
    ctrlRow.appendChild(abWrap);
    // (dev0981) A video with a timeline gets the ▴/▾ switch above the bar's end
    // instead (_vpMountBarToggle), so ⌄ stays only for the embeds that collapse.
    if (!_hideSlims) ctrlRow.appendChild(hideBtn);
    ctrlRow.appendChild(closeBtn);

    toolbar.appendChild(ctrlRow);
    if (_hideSlims) _vpMountBarToggle(toolbar);
    content.appendChild(toolbar);

    // (dev0741) The host's bottom inset was the literal 80px that matched the
    // toolbar's old fixed 70. Now that the bar grows — a wrapped control row, or
    // the extra "↗ Open on Instagram / TikTok / Pinterest" row those three mounts
    // insert into it — the gap has to be measured rather than assumed, or a
    // two-line bar covers the bottom of the video. A ResizeObserver catches every
    // cause at once: wrap, orientation flip, URL bar, late-inserted rows.
    _vpSyncToolbarHeight(host, toolbar);

    // (dev0913) After the bar is built and measured, not before: collapsing it
    // sets the host's inset, and _vpSyncToolbarHeight would overwrite that on
    // the way past.
    if (_hideCtl) vpCollapseControls(true);
    // (dev0949) Same reason, same place: slim chrome moves the mute button and
    // sets the host's inset, and _vpSyncToolbarHeight would undo the inset on
    // the way past if this ran before it.
    if (_slim) _vpApplySlimChrome();

    // (zip0144) No info bar for video — video extends to the top edge.
    // The cell label / title was removed because it took meaningful
    // screen height on phones and added little value (the user knows
    // what they tapped). Image and quiz cases below still set their
    // info bars since they're useful there.
    info.style.cssText = 'display:none;';
    info.innerHTML = '';
    
    // Mount video
    setTimeout(() => {
      // (dev0667) A user loop mounts at its own A point (every mount path seeks
      // to seg.start), so the loop is already running on the first frame rather
      // than after one full lap from the row's first VidRange segment.
      const seg = _armLoop ? { start: _armLoop.a, dur: _armLoop.b - _armLoop.a } : segs[0];
      const muted = _vpState.muted;
      
      // For "Selected" mode, we loop the segment
      // For "Full" mode, we play from start to end of video
      if (window.isYouTubeLink && window.isYouTubeLink(row.link)) {
        vpMountYouTube(host, row.link, seg, muted);
      } else if (window.isVimeoLink && window.isVimeoLink(row.link)) {
        // (dev1403) A local add-on may answer with another address for this link;
        // it plays in the plain video player. The site has none: Vimeo's player.
        const _vst = _vpState;
        const _own = window._salOwnVideoSrc ? window._salOwnVideoSrc(row.link) : null;
        if (!_own) vpMountVimeo(host, row.link, seg, muted);
        else _own.then(src => {
          if (_vpState !== _vst || !host.isConnected) return;   // closed or moved on meanwhile
          if (src) vpMountDirectVideo(host, src, seg, _vst.muted);
          else vpMountVimeo(host, row.link, seg, _vst.muted);
        });
      } else if (row._directVideoFile || /\.(mp4|mov|webm|ogv|ogg|avi|mkv|m4v)(\?|#|$)/i.test(row.link)) {
        // (dev0285) `_directVideoFile` = slideshow disk video (blob: URL, no ext).
        vpMountDirectVideo(host, row.link, seg, muted);
      } else if (window.isInstagramLink && window.isInstagramLink(row.link)) {
        vpMountInstagram(host, row.link);
      } else if (window.isTikTokLink && window.isTikTokLink(row.link)) {
        vpMountTikTok(host, row.link);
      } else if (window.isPinterestLink && window.isPinterestLink(row.link)) {
        // (dev0693) Only HLS-only / unresolved pins get here — a resolved pin's
        // link is a .mp4 and the direct-video branch above already took it.
        vpMountPinterest(host, row.link);
      } else if (window.isTibLink && window.isTibLink(row.link)) {
        vpMountTib(host, row.link);   // (dev1192) TIB AV-Portal player
      } else if (window.is3dLink && window.is3dLink(row.link)) {
        vpMount3d(host, row.link, row);   // (dev1504) 3D model
      }
    }, 50);
    
    // (dev0949) The framing needs the media's real dimensions, which arrive
    // with metadata — after the mount above, which itself runs on a timeout.
    // Fire once metadata lands, and once unconditionally for the iframe mounts
    // that never report any (they are cover-fitted to the host already).
    if (_framing && _framing.zoom > 1.02) {
      setTimeout(() => {
        if (typeof window._vpSetFraming !== 'function') return;
        const v = host.querySelector('video');
        if (v && !v.videoWidth) {
          v.addEventListener('loadedmetadata', () => {
            if (typeof window._vpSetFraming === 'function') {
              window._vpSetFraming(_framing.zoom, _framing.coi);
            }
          }, { once: true });
        }
        window._vpSetFraming(_framing.zoom, _framing.coi);
      }, 140);
    }

    // Wire up controls
    vpWireControls();
    // (dev0667) Paint the armed loop onto the A/B buttons + timeline markers.
    // The YT and Vimeo mounts don't call this themselves (only the direct-video
    // one does), and either way it has to run after the buttons exist.
    if (_armLoop) {
      try { vpUpdateABStyle(); } catch (_) {}
      if (typeof toast === 'function') {
        toast('🔁 ' + _armLoop.name + '  ('
          + (window.salLoops ? window.salLoops.fmt(_armLoop.a) + ' → ' + window.salLoops.fmt(_armLoop.b)
                             : _armLoop.a.toFixed(1) + 's → ' + _armLoop.b.toFixed(1) + 's') + ')', 2400);
      }
    }

  } else if ((row.ftext && !row.link) || row.qfile
             || (typeof window._salLinkTextRow === 'function' && window._salLinkTextRow(row))) {
    // (dev0530) ftext must NEVER win over a media link: a row that carries
    // BOTH ftext and an image/video link should show the MEDIA, not the text.
    // The video branch above already claimed real video rows (isVideoRow), and
    // the image branch below claims any remaining `row.link`; so ftext only
    // renders when there is no link at all. (qfile quizzes have no link.)
    // (dev1061) …or when the link is a web PAGE (ltype 'w', not a picture or
    // video) and the ftext is words only — 2450's quote. The image branch
    // showed such a link as a broken picture. grid.js _salLinkTextRow decides;
    // no length cap here, since the reader scrolls.
    // (dev0644) Mark this open as the TEXT READER: ↓ closes it back to the
    // grid (vpKeyHandler), pairing with the grid's ↑ = expand-t-cell. The
    // designation-page re-entries re-arm this flag after gridOpenFullscreen
    // resets it, so ↓ returns to the grid from a media page too.
    window._vpTextReader = true;
    // QUIZ / HTML FULLSCREEN via srcdoc iframe
    //
    // (zip0174) Iframes capture keyboard focus, so once the user
    // interacts with the HTML content, Esc and hotkeys no longer reach
    // the document — vpKeyHandler stops responding. Swipe-to-close
    // wasn't wired here either (only on the video branch), so on
    // mobile there was no escape route at all. Fix: add a fixed top
    // bar over the iframe with (1) visible "swipe to return" hint,
    // (2) explicit ✕ close button, (3) R→L swipe handler that uses
    // the rotated-coord helper so it works in CSS-rotated portrait.
    const topBar = document.createElement('div');
    topBar.id = 'vp-html-topbar';
    topBar.style.cssText = 'position:absolute;top:0;left:0;right:0;height:48px;'
      + 'display:flex;align-items:center;justify-content:space-between;'
      + 'padding:0 14px;background:#3a4d75;border-bottom:2px solid #6af;z-index:60;'
      + 'touch-action:none;user-select:none;';
    // (dev1334) Aa = the text card (two columns, long page scrolls), _salTextCard.
    // (dev1336) No ‹ › in this bar. dev1334 put them here on a phone and hid the
    // floating ones: Phil could not turn a page ("usual arrows have
    // disappeared"). The floating ‹ › ✕ are the way to page, on every screen.
    topBar.innerHTML = '<span style="display:flex;gap:6px;align-items:center;min-width:0;">'
      + '<span id="vp-html-hint" style="font-family:monospace;font-size:13px;color:#cde;'
      + 'pointer-events:none;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">'
      + '← Swipe right-to-left on this bar to return · Esc</span></span>'
      + '<span style="display:flex;gap:8px;align-items:center;flex:0 0 auto;">'
      + '<button id="vp-html-text" style="display:none;background:#1a2e4a;'
      + 'border:1px solid #6af;color:#9cf;padding:4px 10px;border-radius:4px;'
      + 'cursor:pointer;font-family:monospace;font-size:13px;" title="Text layout on this'
      + ' device: two columns, and whether a long page scrolls">Aa</button>'
      + '<button id="vp-html-cbmode" style="display:none;background:#1a2e4a;'
      + 'border:1px solid #6af;color:#9cf;padding:4px 12px;border-radius:4px;'
      + 'cursor:pointer;font-family:monospace;font-size:13px;">\u2610 Boxes</button>'
      + '<button id="vp-html-close" style="background:#1a1a2e;border:1px solid #888;'
      + 'color:#ccc;padding:4px 12px;border-radius:4px;cursor:pointer;'
      + 'font-family:monospace;font-size:13px;">✕ Close</button></span>';
    content.appendChild(topBar);
    // (dev0902) Which of off / on / only this reader is in. Read by the iframe
    // onload below, because every section page builds a brand-new document and
    // the class has to be re-stamped on each one.
    let _vpCbMode = 'off';

    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:absolute;top:48px;left:0;right:0;bottom:0;'
      + 'width:100%;height:calc(100% - 48px);border:none;background:#fff;';
    // (dev0852) allow-popups + allow-popups-to-escape-sandbox. EVERY anchor in
    // ftext carries target="_blank" (both _linkifyTextSegment and the Xe link
    // tool write it), and a sandboxed frame WITHOUT allow-popups silently
    // refuses to open one - so no link in ANY text slide worked on slam.com,
    // while the same slide's links worked in Xe's Xs preview, which is a plain
    // div in this document rather than a sandboxed frame. Same "works on
    // localhost via Xs, never on slam.com" shape as dev0636.
    // -to-escape-sandbox matters too: without it the opened tab INHERITS this
    // sandbox (opaque origin, no storage) and most sites break on arrival.
    iframe.setAttribute('sandbox', 'allow-scripts allow-forms allow-same-origin allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox');
    content.appendChild(iframe);
    // (dev1334) A SMALL SCREEN gets a thinner bar. A phone's frame is always
    // wide and short (held upright, #rotateWrap turns the site sideways), and
    // the 48 px bar plus the page's 24 px margins took a quarter of its height.
    // The page's own margins and spacing are trimmed by _smallCss below, on the
    // same test from inside the frame.
    const _rdSmall = () => {
      const v = (typeof window.salViewport === 'function') ? window.salViewport()
        : { w: window.innerWidth, h: window.innerHeight };
      return v.h <= 530 || v.w <= 500;   // 530 - the 30 px bar = the frame's 500
    };
    // (dev1488) _rdPic = a flash card's PICTURE page is up: the picture has the
    // whole screen, so the bar is put away (the floating ‹ › ✕ stay).
    let _rdPic = false;
    const _rdBarDisp = topBar.style.display;
    const _rdBar = () => {
      const sm = _rdSmall();
      const bh = _rdPic ? 0 : (sm ? 30 : 48);
      topBar.style.display = _rdPic ? 'none' : _rdBarDisp;
      topBar.style.height = bh + 'px';
      topBar.style.padding = sm ? '0 8px' : '0 14px';
      iframe.style.top = bh + 'px';
      iframe.style.height = 'calc(100% - ' + bh + 'px)';
      if (window._vpStill && window._vpStill.kind === 'text') window._vpStill.host.style.top = bh + 'px';   // (dev1354)
      return sm;
    };
    _rdBar();
    // (dev1334) THE TEXT CARD (Aa in the bar). Two switches to try, kept on this
    // device (vp.js _salReaderOpts): two columns, and "long page scrolls"
    // (letters never below 13 px; a page that still does not fit scrolls). The
    // page re-fits at once, and the card says what size the letters came out.
    // It stays up from page to page and row to row until it is closed.
    const _txtBtn = topBar.querySelector('#vp-html-text');
    // (dev1336) The card itself is _salTextCard below, shared with the Xs preview.
    const _rdCard = _salTextCard(content, () => topBar.offsetHeight + 6, () => window._vpFitCtl);
    _txtBtn.addEventListener('click', e => { e.stopPropagation(); _rdCard.toggle(); });
    // (dev1487) LETTER SIZE ON A PHONE: + over − at the right of a text page (the
    // pill is built with the floating arrows, below). + takes the next size above
    // the letters now showing, − the next one down, and below the smallest the
    // page goes back to its automatic size. The size is kept on the device
    // (_salReaderPxSet) and holds for every text page until it is changed.
    const _RD_SIZES = [12, 14, 16, 18, 20, 23, 26, 30];
    const _rdPhone = () => _rdSmall() || (typeof _isMobileDevice === 'function' && _isMobileDevice());
    const _rdFont = (dir) => {
      const ctl = window._vpFitCtl;
      const shown = () => { const i = (ctl && ctl.info) ? ctl.info() : null; return i ? i.px : 0; };
      const set = (px) => { _salReaderPxSet(px); if (ctl && ctl.refit) ctl.refit(); };
      const say = (m) => { if (typeof toast === 'function') toast(m, 1100); };
      let px = _salReaderOpts().px;
      const was = shown();
      if (dir > 0) {
        const cur = Math.max(px, was);
        const next = _RD_SIZES.find(z => z > cur);
        if (!next) { say('Largest letters'); return; }
        set(next);
      } else {
        if (!px) { say('Letters are at their automatic size'); return; }
        // down until this page shows a change, or the size is automatic again
        do {
          px = _RD_SIZES.slice().reverse().find(z => z < px) || 0;
          set(px);
        } while (px && was && shown() === was);
      }
      _rdCard.sync();
      const now = _salReaderOpts().px;
      say(now ? 'Letters ' + (shown() || now) + ' px' : 'Letters: automatic size');
    };
    // (dev0350) The srcdoc HTML grabs keyboard focus, so a top-level Esc never
    // reaches vpKeyHandler and Xs (the slide an X-cell swipe opens from G) felt
    // stuck. Forward Esc from inside the same-origin iframe to vpClose so Escape
    // returns to G (or wherever V opened from), matching video/image fullscreen.
    let _rdSwipeAt = 0;   // (dev1336) when a swipe last turned the page or closed (pointer or touch)
    iframe.addEventListener('load', function () {
      try {
        var idoc = iframe.contentDocument;
        if (idoc) idoc.addEventListener('keydown', function (ev) {
          // (dev1357) a question row shown as its text: Ctrl+V plays it
          if (ev.code === 'KeyV' && ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.shiftKey && _vpIsQq(window._vpCurrentRow)) {
            ev.preventDefault();
            if (!ev.repeat) { try { iframe.blur(); window.focus(); } catch (_) {} _vpQqToggle(); }
            return;
          }
          // (dev1463) …and Alt+V opens its quiz page
          if (ev.code === 'KeyV' && ev.altKey && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && _vpIsQq(window._vpCurrentRow)
              && !(typeof _isUserMode === 'function' && _isUserMode())) {
            ev.preventDefault();
            if (!ev.repeat) { try { iframe.blur(); window.focus(); } catch (_) {} _vpQuizFromV(); }
            return;
          }
          // (dev1354) the ControlOverlay panel, or a question over the page, is
          // asked first, as on the rest of the site
          if (window._vpStill && window._vpStill.kind === 'text') {
            if (window.salCb && window.salCb.isOpen()) { window._salCbKey(ev); return; }
            if (window._salPz && window._salPz.askKey && !ev.ctrlKey && !ev.altKey && !ev.metaKey && window._salPz.askKey(ev)) return;
            const ft = ev.target, fn = ft && ft.tagName;
            if (ev.code === 'KeyV' && !ev.metaKey && !ev.shiftKey && ev.altKey !== ev.ctrlKey
                && !(fn === 'INPUT' || fn === 'TEXTAREA' || (ft && ft.isContentEditable))
                && !(typeof _isUserMode === 'function' && _isUserMode())) {
              ev.preventDefault(); _vpCmdPanel({ first: true }); return;
            }
          }
          // (dev1519) S = the check box "Add to my SRS": of the card that is
          // up, or on the ordinary page of the line the mouse is over or that
          // was last clicked (window._vpSrsKey, set by the page; true = taken).
          // The same key with the focus outside the page: hotkeys.js.
          // (dev1520) On a flashcard also F = the following card, A = the card
          // before, E = leave the cards (Phil: "(f)ollowing to go to next card
          // and (a) to go to previous card and e) to l(E)ave small flashcards
          // and return to main flashcard display"). The page says which of
          // the four it takes: the ordinary page takes S alone.
          if (!ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.shiftKey && typeof window._vpSrsKey === 'function') {
            const _sk = String(ev.key || '').toLowerCase();
            if (_sk === 's' || _sk === 'f' || _sk === 'a' || _sk === 'e') {
              const _st = ev.target, _sn = _st && _st.tagName;
              if (!(_sn === 'INPUT' || _sn === 'TEXTAREA' || _sn === 'SELECT' || (_st && _st.isContentEditable))) {
                // a held S or E acts once; a held F or A runs through the cards
                if (ev.repeat && (_sk === 's' || _sk === 'e')) { ev.preventDefault(); return; }
                if (window._vpSrsKey(_sk)) { ev.preventDefault(); return; }
              }
            }
          }
          if (ev.key === 'Escape') { ev.preventDefault(); vpClose(); }
          // (dev1267) Space = play / pause the page's video, when it has one.
          else if (ev.key === ' ' && window._vpReaderMedia && window._vpReaderMedia.toggle()) {
            ev.preventDefault();
          }
          // (dev0617) The srcdoc document owns keyboard focus once clicked, so
          // section paging must also be forwarded from inside the iframe.
          else if ((ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') && window._vpSectNav) {
            ev.preventDefault();
            window._vpSectNav(ev.key === 'ArrowRight' ? 1 : -1);
          }
        }, true);
        // (dev0643) Swipe left / right inside the reader pages sections too —
        // swipe left = next, swipe right = previous. A small drag (a tap on the
        // triangle or a link) stays under the threshold, so those still work.
        // (dev0895) A RAPID downward swipe closes the reader and hands back the
        // grid — the gesture twin of ↓. Rapid (<400ms) so an ordinary slow drag
        // to scroll the text is never mistaken for "get me out of here".
        if (idoc) {
          let _ss = null;
          idoc.addEventListener('pointerdown', function (ev) {
            _ss = { x: ev.clientX, y: ev.clientY, t: Date.now() };
          }, true);
          idoc.addEventListener('pointerup', function (ev) {
            if (!_ss) return;
            var dx = ev.clientX - _ss.x, dy = ev.clientY - _ss.y, ms = Date.now() - _ss.t;
            _ss = null;
            if (Date.now() - _rdSwipeAt < 400) return;   // (dev1336) the touch path took it
            if (dy > 60 && Math.abs(dx) < Math.abs(dy) && ms < 400) {
              ev.preventDefault();
              _rdSwipeAt = Date.now();
              vpClose();
              return;
            }
            if (Math.abs(dx) > 55 && Math.abs(dy) < Math.abs(dx) && ms < 800 && window._vpSectNav) {
              ev.preventDefault();
              _rdSwipeAt = Date.now();
              window._vpSectNav(dx < 0 ? 1 : -1, true);
            }
          }, true);
          // (dev1488) DRAG THE PAGE. Phil: every page must "allow finger swipe or
          // mouse swipe up to move the page down, and vice versa". A finger did
          // not do it on the phone: held upright the site is turned on its side
          // (#rotateWrap), and the browser's own scrolling follows the finger
          // across the GLASS, which is across the page, not along it. (My reading
          // of the cause, not seen on his phone.) So a drag that runs along the
          // page moves the page here, in the page's own coordinates, for a finger
          // and for the mouse alike:
          //   - only a page that is longer than the screen,
          //   - not while the page is magnified (a drag pans it then),
          //   - not from a player's time bar, a text box, or a box that scrolls
          //     by itself,
          //   - a drag that moved the page is not also a swipe (_rdSwipeAt), so
          //     the rapid swipe down never closes a page that was being scrolled,
          //     and the click that ends a mouse drag is swallowed.
          const _dg = { on: null, vy: 0, raf: 0, ate: 0 };
          const _dgSe = () => idoc.scrollingElement || idoc.documentElement;
          const _dgCan = (el) => {
            const se = _dgSe();
            if (se.scrollHeight <= se.clientHeight + 1) return false;
            if (window._vpReaderMedia && window._vpReaderMedia.zoomed && window._vpReaderMedia.zoomed()) return false;
            if (el && el.closest && el.closest('video[controls],audio,input,textarea,select')) return false;
            for (let n = el; n && n.nodeType === 1 && n !== idoc.body; n = n.parentElement) {
              const cs = idoc.defaultView.getComputedStyle(n);
              if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && n.scrollHeight > n.clientHeight + 1) return false;
            }
            return true;
          };
          const _dgStop = () => { if (_dg.raf) { idoc.defaultView.cancelAnimationFrame(_dg.raf); _dg.raf = 0; } };
          const _dgDown = (x, y, el, kind) => {
            _dgStop();
            _dg.on = _dgCan(el) ? { x: x, y: y, ly: y, lt: performance.now(), moved: false, kind: kind } : null;
            _dg.vy = 0;
          };
          // returns true when the move was taken as a scroll
          const _dgMove = (x, y) => {
            const g = _dg.on;
            if (!g) return false;
            if (!g.moved) {
              const dx = x - g.x, dy = y - g.y;
              if (Math.hypot(dx, dy) < 8) return false;
              if (Math.abs(dy) <= Math.abs(dx)) { _dg.on = null; return false; }   // sideways: a page turn
              g.moved = true;
              if (g.kind === 'mouse') {
                idoc.body.style.userSelect = 'none';
                try { idoc.getSelection().removeAllRanges(); } catch (_) {}
              }
            }
            const now = performance.now(), step = y - g.ly;
            _dgSe().scrollTop -= step;
            const dt = Math.max(1, now - g.lt);
            _dg.vy = 0.7 * (step / dt) + 0.3 * _dg.vy;
            g.ly = y; g.lt = now;
            _rdSwipeAt = Date.now();
            return true;
          };
          const _dgUp = () => {
            const g = _dg.on; _dg.on = null;
            if (!g || !g.moved) return false;
            if (g.kind === 'mouse') idoc.body.style.userSelect = '';
            _rdSwipeAt = Date.now();
            _dg.ate = Date.now();
            // a finger lets go of a moving page: it runs on a little
            if (g.kind === 'touch' && performance.now() - g.lt < 80 && Math.abs(_dg.vy) > 0.25) {
              let v = _dg.vy, t0 = performance.now();
              const run = (t) => {
                const dt = Math.min(40, t - t0); t0 = t;
                const se = _dgSe(), was = se.scrollTop;
                se.scrollTop -= v * dt;
                v *= Math.pow(0.995, dt);
                _dg.raf = (Math.abs(v) > 0.03 && se.scrollTop !== was) ? idoc.defaultView.requestAnimationFrame(run) : 0;
              };
              _dg.raf = idoc.defaultView.requestAnimationFrame(run);
            }
            return true;
          };
          idoc.addEventListener('pointerdown', function (ev) {
            if (ev.pointerType === 'mouse' && ev.button === 0
                && !(ev.target && ev.target.closest && ev.target.closest('a,summary,button,.te-xall,.te-cb,.sal-v2'))) {
              _dgDown(ev.clientX, ev.clientY, ev.target, 'mouse');
            }
          }, true);
          idoc.addEventListener('pointermove', function (ev) {
            if (ev.pointerType !== 'mouse' || !_dg.on || _dg.on.kind !== 'mouse') return;
            if (!(ev.buttons & 1)) { _dgUp(); return; }
            if (_dgMove(ev.clientX, ev.clientY)) ev.preventDefault();
          }, true);
          idoc.addEventListener('pointerup', function (ev) {
            if (ev.pointerType === 'mouse' && _dg.on && _dg.on.kind === 'mouse') _dgUp();
          }, true);
          idoc.addEventListener('click', function (ev) {
            if (Date.now() - _dg.ate < 350) { ev.preventDefault(); ev.stopPropagation(); }
          }, true);
          idoc.addEventListener('touchstart', function (ev) {
            if (ev.touches.length === 1) _dgDown(ev.touches[0].clientX, ev.touches[0].clientY, ev.target, 'touch');
            else { _dgStop(); _dg.on = null; }
          }, { capture: true, passive: true });
          idoc.addEventListener('touchmove', function (ev) {
            if (!_dg.on || _dg.on.kind !== 'touch' || ev.touches.length !== 1) return;
            // The browser already has this finger for its own scrolling: leave it.
            if (!ev.cancelable) { _dg.on = null; return; }
            // Taken from the first move, before the direction is known: once the
            // browser starts its own scroll the later moves cannot be stopped.
            ev.preventDefault();
            _dgMove(ev.touches[0].clientX, ev.touches[0].clientY);
          }, { capture: true, passive: false });
          idoc.addEventListener('touchend', function () { if (_dg.on && _dg.on.kind === 'touch') _dgUp(); }, { capture: true, passive: true });
          idoc.addEventListener('touchcancel', function () { _dgStop(); _dg.on = null; }, { capture: true, passive: true });
          // (dev1336) THE SIDEWAYS SWIPE FROM TOUCH EVENTS TOO. Phil on the
          // phone: "swipe is not working". A browser that takes the finger for
          // its own scrolling ends the pointer events there (pointercancel, no
          // pointerup), so the swipe above never ran: always in some browsers,
          // and in the others as soon as the page can scroll. Touch events go
          // on to the lift, so the page turn is read from them as well
          // (_rdSwipeAt stops the two paths both turning it). One finger, and:
          //   - not while the page is magnified (a drag moves it then),
          //   - not where the swipe is a sideways scroll of the page or of a
          //     box in it (a wide table),
          //   - only the page turn. The rapid swipe down that closes stays
          //     with the pointer events: on a page that scrolls, a quick
          //     flick down is how the page is scrolled back up.
          let _ts = null;
          const _scrollsX = (t) => {
            const se = idoc.scrollingElement || idoc.documentElement;
            const rx = idoc.defaultView.getComputedStyle(idoc.documentElement).overflowX;
            if (rx !== 'hidden' && rx !== 'clip' && se.scrollWidth > se.clientWidth + 1) return true;
            for (let n = t; n && n.nodeType === 1 && n !== idoc.body; n = n.parentElement) {
              const cs = idoc.defaultView.getComputedStyle(n);
              if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && n.scrollWidth > n.clientWidth + 1) return true;
            }
            return false;
          };
          idoc.addEventListener('touchstart', function (ev) {
            const t = ev.touches;
            _ts = (t.length === 1) ? { x: t[0].clientX, y: t[0].clientY, t: Date.now(), el: ev.target } : null;
          }, { capture: true, passive: true });
          idoc.addEventListener('touchcancel', function () { _ts = null; }, { capture: true, passive: true });
          idoc.addEventListener('touchend', function (ev) {
            const g = _ts; _ts = null;
            const c = ev.changedTouches && ev.changedTouches[0];
            if (!g || !c || ev.touches.length) return;
            if (Date.now() - _rdSwipeAt < 400 || !window._vpSectNav) return;
            if (window._vpReaderMedia && window._vpReaderMedia.zoomed && window._vpReaderMedia.zoomed()) return;
            // a drag along a player's own time bar, or in a text box, is not a page turn
            if (g.el && g.el.closest && g.el.closest('video[controls],audio,input,textarea,select')) return;
            const dx = c.clientX - g.x, dy = c.clientY - g.y, ms = Date.now() - g.t;
            if (!(Math.abs(dx) > 55 && Math.abs(dy) < Math.abs(dx) && ms < 800)) return;
            if (_scrollsX(g.el)) return;
            _rdSwipeAt = Date.now();
            window._vpSectNav(dx < 0 ? 1 : -1, true);
          }, { capture: true, passive: true });
        }
      } catch (_) {}
    });

    // Wire close button
    topBar.querySelector('#vp-html-close').addEventListener('click', vpClose);

    // R→L swipe on top bar closes (mirrors the video branch's
    // swipeCatcher behavior). Uses rotateXY for portrait rotation.
    (function wireHtmlSwipeClose() {
      let sStart = null;
      topBar.addEventListener('pointerdown', e => {
        const _p = window.rotateXY ? window.rotateXY(e) : { x: e.clientX, y: e.clientY };
        sStart = { x: _p.x, y: _p.y, t: Date.now() };
      });
      topBar.addEventListener('pointerup', e => {
        if (!sStart) return;
        const _p = window.rotateXY ? window.rotateXY(e) : { x: e.clientX, y: e.clientY };
        const dx = _p.x - sStart.x;
        const dy = _p.y - sStart.y;
        const ms = Date.now() - sStart.t;
        sStart = null;
        if (dx < -40 && Math.abs(dy) < Math.abs(dx) && ms < 800) vpClose();
      });
      topBar.addEventListener('pointercancel', () => { sStart = null; });
    })();

    // Listen for exitQuiz postMessage from inside the iframe
    const quizMsgHandler = (e) => {
      if (e.data && e.data.type === 'quizExit') {
        window.removeEventListener('message', quizMsgHandler);
        vpClose();
        // Re-focus document body so single-letter hotkeys work immediately
        setTimeout(() => { document.body.focus(); }, 50);
      }
    };
    window.addEventListener('message', quizMsgHandler);

    // (dev0763) srcdoc is same-origin, so the ▼▼/▶▶ icons get their click
    // handler wired from here rather than by injecting a script into every
    // slide we build. onload (assignment, not addEventListener) so paging
    // through sections re-wires the new document without stacking listeners.
    // (dev0888) READER GESTURES, wired into the srcdoc document (same origin,
    // so the parent can listen on it directly rather than injecting a script).
    //
    // DOUBLE CLICK ANYWHERE opens or shuts every collapsible on the page. The
    // Show all button does the same thing and says so in its own label, but a
    // button is a thing you have to find and aim at, and on a card you are
    // flicking through you want the whole page open in one gesture wherever the
    // pointer happens to be.
    //
    // WHEEL DOWN closes the reader — the counterpart of the wheel up in G that
    // opened it. Only at the bottom of the page, or on a page too short to
    // scroll: a wheel that dismissed a half-read page would make a long card
    // unreadable. The ↓ key still closes unconditionally, because a key press
    // is deliberate in a way a wheel is not.
    function _vpWireReaderGestures(doc) {
      if (!doc || doc._vpGesturesWired) return;
      doc._vpGesturesWired = true;

      doc.addEventListener('dblclick', function (ev) {
        const t = ev.target;
        // Controls that own the gesture themselves: the button (its own click
        // already toggled twice, so leave it alone), a summary (the reader is
        // opening that one block on purpose), and links.
        if (t && t.closest && t.closest('.te-xall, .sal-v2, summary, a')) return;
        const all = [...doc.querySelectorAll('details')];
        if (!all.length) return;
        ev.preventDefault();
        const anyClosed = all.some(d => !d.hasAttribute('open'));
        all.forEach(d => { if (anyClosed) d.setAttribute('open', ''); else d.removeAttribute('open'); });
        // Keep the button honest about what it will do next.
        const btn = doc.querySelector('.te-xall[data-xall-toggle]');
        const L = window._SAL_XALL_LABELS;
        if (btn && L) {
          btn.setAttribute('data-xall', anyClosed ? 'close' : 'open');
          // (dev0933) Same reason as the injected label above: translate the
          // rewrite, not the constant.
          const _lab = anyClosed ? L.close : L.open;
          btn.textContent = (typeof window.T === 'function') ? window.T(_lab) : _lab;
        }
      }, true);

      // (dev0984) CTRL+wheel down closes the reader back to the grid, from any
      // scroll position; a bare wheel only scrolls.
      doc.addEventListener('wheel', function (ev) {
        if (!ev.ctrlKey || ev.shiftKey || ev.altKey || ev.metaKey) return;
        if (!window._vpTextReader) return;
        ev.preventDefault();                              // no browser zoom
        if (ev.deltaY <= 0) return;
        vpClose();
      }, { passive: false });

      // (dev1332) A PLAIN wheel in the text never reached the window's row
      // wheel (_salRowWheel): the text is its own document, so V was "stuck"
      // on a text row (3289). It is handed on as a wheel over the frame itself
      // (next / previous row, or the CO command if the panel is up).
      // (dev1333) Phil: the page scrolls "only when window clicked (active),
      // and otherwise wheel goes to previous/next". A QUICK click in the page
      // (not a held-button magnify, not a drag) makes it active until a press
      // outside it in V or a new open; active = a page that still scrolls the
      // way the wheel turns keeps the wheel (at its end it steps rows, as Xe).
      doc.addEventListener('pointerdown', function (ev) {
        doc._vpDown = ev.button === 0 ? { x: ev.clientX, y: ev.clientY, t: performance.now() } : null;
      }, true);
      doc.addEventListener('pointerup', function (ev) {
        const d = doc._vpDown; doc._vpDown = null;
        if (!d || performance.now() - d.t > 350 || Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 6) return;
        window._vpReaderActive = iframe;
      }, true);
      // (dev1436) Ctrl+Alt+WheelDown over the text = delete this row (core.js)
      doc.addEventListener('wheel', function (ev) {
        if (ev.ctrlKey && ev.altKey) window._tDeleteWheel(ev);
      }, { passive: false });
      doc.addEventListener('wheel', function (ev) {
        if (ev.defaultPrevented || ev.ctrlKey || ev.altKey || ev.shiftKey || ev.metaKey) return;
        const t = ev.target;
        if (t && t.closest && t.closest('input,textarea,select')) return;
        if (window._vpReaderActive === iframe) {
        const se = doc.scrollingElement || doc.documentElement;
        if (ev.deltaY > 0 && se.scrollTop + se.clientHeight < se.scrollHeight - 1) return;
        if (ev.deltaY < 0 && se.scrollTop > 0) return;
        for (let n = t; n && n.nodeType === 1 && n !== doc.body; n = n.parentElement) {
          const cs = doc.defaultView.getComputedStyle(n);
          if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && n.scrollHeight > n.clientHeight + 1) return;
        }
        }
        _salRowWheel({
          defaultPrevented: false, altKey: false, ctrlKey: false, shiftKey: false, metaKey: false,
          target: iframe, deltaMode: ev.deltaMode, deltaY: ev.deltaY, timeStamp: performance.now(),
          preventDefault: function () { ev.preventDefault(); }, stopPropagation: function () {}
        });
      }, { passive: false });
    }

    const loadIframe = (html, after) => {
      iframe.onload = function () {
        // (dev1293) per-page hook (popup lines), run first so timers start at open
        if (typeof after === 'function') { try { after(iframe.contentDocument); } catch (_) {} }
        try {
          _vpWireReaderGestures(iframe.contentDocument);
        } catch (_) {}
        // (dev1267) Video click/Space play-pause, Start on open, hold/pinch
        // magnify, volume swipe on a video (grid.js _salSlideMedia). No page
        // callback: this reader already pages on its own swipe. Every page is a
        // new document, so a fresh one per load and nothing to tear down.
        try {
          window._vpReaderMedia = (typeof window._salSlideMedia === 'function' && iframe.contentDocument.body)
            ? window._salSlideMedia(iframe.contentDocument.body, {}) : null;
          if (window._vpReaderMedia) window._vpReaderMedia.startOnOpen();
        } catch (_) {}
        try {
          // (dev0902) …and the tick boxes, for the same reason: this srcdoc is a
          // separate document, so core.js's document-level .te-cb listener never
          // sees a click in here. Re-stamp the view mode too — showSect rebuilds
          // the whole document for every page.
          if (typeof window._salWireCheckboxes === 'function') window._salWireCheckboxes(iframe.contentDocument);
          if (typeof window._salCbSetMode === 'function') {
            window._salCbSetMode(iframe.contentDocument.body, _vpCbMode);
          }
          if (typeof window._salWireXAll === 'function') window._salWireXAll(iframe.contentDocument);
          // (dev0771) …and the same for in-collection links (v.709 / c.gname).
          // Without this they are inert on a full-window slide: the srcdoc is a
          // separate document, so the main page's handler never sees the click.
          if (typeof window._salWireLinks === 'function') window._salWireLinks(iframe.contentDocument);
          // (dev1283) ...and UIDnnnn: the mouse on it pops up that row (core.js _salWireUidHover).
          if (typeof window._salWireUidHover === 'function') window._salWireUidHover(iframe.contentDocument, iframe);
        } catch (_) {}
      };
      iframe.srcdoc = html;
    };

    if (row.qfile) {
      (async () => {
        const dir = await _getDir();
        if (!dir) { iframe.srcdoc = '<body style="font:14px monospace;padding:20px;color:#f44;">No project folder set — cannot load ' + escH(row.qfile) + '</body>'; return; }
        try {
          const fh   = await dir.getFileHandle(row.qfile);
          const file = await fh.getFile();
          loadIframe(await file.text());
        } catch(e) {
          iframe.srcdoc = '<body style="font:14px monospace;padding:20px;color:#f44;">Could not load "' + escH(row.qfile) + '": ' + escH(e.message) + '</body>';
        }
      })();
    } else {
      // (dev0933) The reader shows the Spanish copy of this row's prose when
      // the viewer is in Spanish and ftext.es.json has one for this UID —
      // salFtext falls back to row.ftext for everything else, so this is the
      // same string it always was on every other path. READ ONLY: the tick-box
      // write-back below deliberately keeps using row.ftext.
      const ft = ((typeof window.salFtext === 'function' ? window.salFtext(row) : row.ftext) || '').trim();
      {   // (dev1462) the old JSON quiz text is no longer read: a quiz is a question row (ltype q), played by _vpQqStage
        // (zip0168) Linkify URL patterns at render time so old ftext also
        // gets clickable links, not just freshly-pasted articles.
        const ftLink = (typeof renderFtext === 'function') ? renderFtext(ft) : ft;
        // (dev0902) TICK BOXES in the reader.
        //
        // The control appears only when this slide has boxes and this viewer is
        // allowed to see them. A tick is written back to row.ftext and saved — but
        // only in dev: on the public site window._salCbApply stays null, and
        // core.js's toggle then leaves the change in the DOM, where it dies on
        // reload. That is the whole dev0902 bargain — a reviewer's flag reaching
        // Phil from a stranger's browser is a backend job, and this is not it.
        //
        // renderFtext stamped every box with data-cbi BEFORE the slide was split
        // into pages, so the index a click carries addresses the right box in the
        // full row even though only one section is ever on screen.
        const _cbBtn = topBar.querySelector('#vp-html-cbmode');
        const _cbOk = !!_cbBtn && typeof window._salCbAllowed === 'function'
                   && window._salCbAllowed()
                   && typeof window._salCbHasBoxes === 'function'
                   && window._salCbHasBoxes(ftLink);
        if (_cbOk) {
          _cbBtn.style.display = '';
          _cbBtn.title = 'Show or hide the quiz/review tick boxes on this page.'
            + ' Third press leaves only the lines that are ticked.';
          _cbBtn.onclick = () => {
            _vpCbMode = (typeof window._salCbNextMode === 'function')
              ? window._salCbNextMode(_vpCbMode) : 'on';
            const L = window._SAL_CB_LABELS || {};
            _cbBtn.textContent = L[_vpCbMode] || '\u2610 Boxes';
            try { window._salCbSetMode(iframe.contentDocument.body, _vpCbMode); } catch (_) {}
          };
        }
        // (dev0933) ...and not while the slide on screen is the Spanish copy.
        // A tick carries the INDEX of its box in the rendered HTML, and that
        // index addresses ftext.es.json's markup, not ml.json's. The two agree
        // today only by luck of the translation keeping every box in place, and
        // saving the wrong box is exactly the silent data change that
        // _salSetCbInFtext's own miss-check exists to refuse. Switch to English
        // to tick.
        const _cbEs = !!(window.salLang && window.salLang.esActive()
                         && window.salFtextEs && window.salFtextEs.has(row && row.UID));
        const _cbDev = _cbOk && row && row.UID != null && !_cbEs
                    && (typeof _isUserMode !== 'function' || !_isUserMode());
        window._salCbApply = _cbDev ? function (idx, checked) {
          const next = window._salSetCbInFtext(row.ftext, idx, checked);
          // A miss means the on-screen index did not resolve in the source. Say
          // so and write NOTHING — silently saving the wrong box would be a data
          // change nobody asked for.
          if (next == null) {
            if (typeof toast === 'function') toast('\u26A0 Tick not saved — box not found in this row', 1600);
            return false;
          }
          row.ftext = next;
          row.DateModified = (typeof isoNow === 'function') ? isoNow() : new Date().toISOString();
          if (typeof save === 'function') { try { save(); } catch (e) { console.warn('[cb] save failed', e); } }
          return true;
        } : null;
        // (dev0249) Iframe gets its own document — global CSS from index.html
        // does NOT reach it. Inject the cross-context rules explicitly:
        //   • .te-cut → hidden (matches the AHK-style "/*" cut behavior)
        //   • <summary> + anchor children → a STRONG explicit color (not
        //     inherit) so a summary whose only child is an <a> stays
        //     readable even when the slide's .te-slide wrapper paints a
        //     dark background (inherit would pick up the body's default
        //     black, which is invisible on dark slides). Royal blue
        //     contrasts well on both light and dark backgrounds.
        const _ftStyles =
            'a{color:#5bf!important;}'
          + '.te-cut{display:none!important;}'
          + '.te-media p{margin:0!important;}'   // (dev1031) see index.html
          + '.te-frame img,.te-frame video{max-height:85vh;object-fit:contain;}'   // (dev1044) see index.html
          // (dev0763) ▼▼/▶▶ expand-all icons — this iframe has its own document,
          // so the index.html rule doesn't reach it. Clicks are wired from the
          // parent in loadIframe (srcdoc is same-origin).
          // (dev0953) White chip, fixed blue ink - see the long note on the
          // index.html copy. The slide-colour inherit rule went with it: on a
          // white chip it is what paints a white-on-dark slide's icons white
          // on white.
          + '.te-xall{display:inline-block;letter-spacing:-0.40em;'
          + 'padding:0 calc(0.40em + 5px) 1px 5px;'
          + 'font-size:1.15em;line-height:1;vertical-align:-0.06em;color:#2563eb;'
          + 'background:#fff;border:1px solid #2563eb;border-radius:4px;'
          + 'box-shadow:0 1px 3px rgba(0,0,0,0.35);'
          + 'cursor:pointer;user-select:none;-webkit-user-select:none;}'
          // (dev0902) Tick boxes. core.js is the single source for these rules —
          // the te-xall block above is hand-copied from index.html and the two have
          // already drifted once, which is the mistake not repeated here.
          + (window._SAL_CB_CSS || '')
          // (dev0907) @@@ citation markers — same single-source rule, and this
          // iframe is the one place a reader is most likely to click one.
          + (window._SAL_CITE_CSS || '')
          + 'table{border-collapse:collapse;margin:12px 0;max-width:100%;}'
          + 'th,td{border:1px solid #999;padding:6px 10px;text-align:left;vertical-align:top;}'
          + 'th{font-weight:bold;}'
          // (dev0592) Working, consistent heading ladder (same em values as the
          // editor + Xs). This iframe has its OWN document; global index.html rules
          // don't reach it, so re-declare sizes + summary>heading inline.
          + 'h1{font-size:2em;}h2{font-size:1.5em;}h3{font-size:1.25em;}h4{font-size:1.1em;}h5{font-size:1em;}h6{font-size:0.9em;}'
          + 'h1,h2,h3,h4,h5,h6{font-weight:bold;margin:0 0 8px;}'
          + 'summary>h1,summary>h2,summary>h3,summary>h4,summary>h5,summary>h6{display:inline;}'
          // (dev0591) Details under a centered summary: shrink+center the block so
          // the body left-aligns under the ▼ arrow instead of running full width.
          + 'details:has(> summary[style*="center"]){width:fit-content;max-width:100%;margin:8px auto;text-align:left;}'
          + 'summary{color:#2563eb!important;background:transparent!important;font-weight:bold;}'
          + 'summary a,summary a:visited{color:#2563eb!important;text-decoration:underline;}'
          // (dev0619) Slide-wide text color (inline on the .te-slide wrapper)
          // wins over the forced summary blue — matches Xe/Xs/G behavior.
          + '.te-slide[style*="color:"] summary{color:inherit!important;}'
          // (dev0643) Large rotating blue triangle — the same prominent
          // disclosure control the grid uses (index.html), re-declared here
          // because this iframe has its own document.
          + 'summary{list-style:none;cursor:pointer;}'
          + 'summary::-webkit-details-marker{display:none;}'
          + 'summary::before{content:"\\25B6";display:inline-block;font-size:1.6em;'
          + 'line-height:0;vertical-align:-0.16em;margin-right:0.32em;color:#2563eb;'
          + 'text-shadow:0 0 3px rgba(255,255,255,0.95);transition:transform 0.15s ease;}'
          + 'details[open]>summary::before{transform:rotate(90deg);}'
          // (dev0882) The auto Show all / Hide all control. It is a .te-xall,
          // so core.js's existing delegated handler drives it and there is no
          // new wiring; these rules only undo the icon styling (the triangles
          // are overlapped by a negative letter-spacing) and make it read as a
          // button. currentColor for the border so it survives a slide that
          // sets its own text colour.
          + '.sal-xall-bar{display:flex;flex-wrap:wrap;align-items:center;'
          + 'gap:10px;margin:0 0 18px;}'
          // (dev0954) Scoped to the TOGGLE. It used to hit every .te-xall in the
          // bar, which was harmless while the bar held one — but the bare pair
          // beside it must keep the ordinary chip look, and letter-spacing:normal
          // in particular would un-overlap the two triangles that are the whole
          // point of the glyph.
          + '.sal-xall-bar .te-xall[data-xall-toggle]{letter-spacing:normal;'
          + 'padding:5px 13px 6px;border-radius:999px;font-size:0.78em;'
          + 'font-weight:bold;opacity:0.85;}'
          // (dev1488) the view 2 switch: a green double circle, filled when on
          // (dev1489) now a green capital A = Anki mode (the class kept its name)
          // (dev1519) now a green F = the flashcard format (vp.js window.salSrs)
          + '.sal-v2{display:inline-block;padding:1px 6px 2px;font-size:1.15em;line-height:1;'
          + 'font-family:Arial,sans-serif;font-weight:bold;'
          + 'vertical-align:-0.06em;color:#15803d;background:#fff;border:1px solid #15803d;'
          + 'border-radius:4px;box-shadow:0 1px 3px rgba(0,0,0,0.35);'
          + 'cursor:pointer;user-select:none;-webkit-user-select:none;}'
          + '.sal-v2.on{color:#fff;background:#15803d;}';
        const _aStyle = '<style>' + _ftStyles + '</style>';
        // (dev0249) Body scaffold for fragment-style ftext: cap content and
        // auto-center so desktop has reasonable side margins without forcing
        // tight margins on mobile.
        // (dev0882) BOTH the column and the base size now follow the viewport.
        // The reader ran at the iframe's default 16px inside a fixed 880px
        // column, which on a 1900px screen is a thin ribbon of small type in a
        // sea of white — "in full screen, the text is too small". clamp()
        // floors leave phones exactly where they were: 1.15vw at 375px is 4px,
        // so the 16px floor wins there and only desktop grows.
        const _bodyCss = 'body{font-family:Arial,sans-serif;line-height:1.55;'
          + 'font-size:clamp(16px, 1.15vw + 9px, 25px);'
          + 'max-width:min(1180px, 94vw);margin:0 auto;padding:24px;'
          + 'box-sizing:border-box;}';
        // (dev1334) A SMALL SCREEN (the frame under 500 px high or wide, so a
        // phone either way up): thin top and bottom margins, tighter lines and
        // smaller gaps, so more of the screen is words. Goes last, to win over
        // _ftStyles.
        // (dev1336) 48 px at the sides, where the words began before: the
        // floating ‹ › ✕ (46 px, 10 px in) stay on every screen and must not
        // sit on the words. dev1334 ran the words to the edges (10 px) and
        // moved the arrows into the bar instead; that is what went wrong.
        const _smallCss = '@media (max-height:500px),(max-width:500px){'
          + 'body{max-width:100%;padding:8px 48px;line-height:1.38;}'
          + 'p{margin:0.45em 0;}li p{margin:0.15em 0;}'
          + 'ul,ol{margin:0.35em 0;padding-left:1.4em;}'
          + 'h1,h2,h3,h4,h5,h6{margin:0 0 4px;}'
          + 'hr{margin:6px 0;}'
          + 'table{margin:6px 0;}th,td{padding:3px 6px;}'
          + '.sal-xall-bar{margin:0 0 8px;gap:8px;}'
          + '}';
        if (ftLink.includes('<html')) {
          // Full-document ftext can't be sectioned (splitting would strip its
          // head/body scaffold) — show it whole, as before.
          loadIframe(ftLink.replace(/<\/head>/i, _aStyle + '</head>'));
        } else {
          // (dev0617) SECTIONED text slide — split at each top-level <hr>
          // (same splitter as the 1a grid cell / Xs) and show ONE section per
          // "page". →/← page through sections (forwarded from inside the
          // iframe too); the top-bar hint doubles as the page counter.
          const sects = (typeof window._salSplitSections === 'function')
            ? window._salSplitSections(ftLink) : [ftLink];
          let sIdx = 0;
          if (sects.length > 1 && typeof window._vpSectStart === 'number') {
            sIdx = Math.max(0, Math.min(window._vpSectStart, sects.length - 1));
          }
          window._vpSectStart = null;
          const hintEl = topBar.querySelector('#vp-html-hint');
          // (dev0636) Cell-designation sections — the dev0624 Xs rule, now in V
          // (the fullscreen viewer Gu/slam.com actually uses; until now it
          // rendered "1b"/"g" pages as literal letters, which is why the
          // feature "worked on localhost" — the dev previews via Xs — "but
          // never on slam.com"). A section whose entire content is a bare cell
          // designation shows that cell's row as REAL fullscreen media, by
          // re-entering gridOpenFullscreen with the designated row and
          // re-arming _vpSectNav after (the re-entry nulls it; vpKeyHandler
          // consults _vpSectNav before any video keys, so ←/→ stay slide
          // paging — same precedence Xs settled on in dev0626). Paging from a
          // media page to a text/G page re-enters with the ORIGINAL row at the
          // target index (_vpSectStart), rebuilding this viewer. "G" pages go
          // transparent so the live grid behind shows through, view-only (the
          // overlay still swallows pointer events); Esc/✕ close back to it for
          // real. A designation pointing at a text-only row (no link, not a
          // video) falls through and renders as text, as before.
          const _desigCleanup = () => {
            // Mini vpClose: stop the CURRENT media player/timers before a
            // re-entry wipes its DOM (gridOpenFullscreen never cleans up the
            // previous open — vpClose normally does that).
            if (_vpState && _vpState.interval) clearInterval(_vpState.interval);
            if (_vpState && _vpState.player) {
              try {
                if (_vpState.isYT) { _vpState.player.stopVideo(); _vpState.player.destroy(); }
                else if (typeof _vpState.player.destroy === 'function') _vpState.player.destroy();
              } catch (_) {}
            }
            if (window.stopCellVideoLoop) window.stopCellVideoLoop('grid-fs-video');
            fs.style.background = '#000';   // drop a G-page transparency (inline style — restore, don't clear)
          };
          // (dev0637) Floating ‹ › page arrows — touch users had NO way to page
          // sections (paging was arrow-key only). Appended to fs, NOT content,
          // so they sit above a designation page's media viewer too; the
          // top-of-open reset removes them on every gridOpenFullscreen, so the
          // media path re-adds them after its re-entry returns.
          // (dev1334) What the bar shows for the page that is up: its height
          // (thin on a small screen) and Aa, which is there on a text page that
          // is fitted. _rdText = a text page is showing.
          // (dev1336) It no longer touches the floating ‹ › ✕ (see the bar).
          let _rdText = false;
          // (dev1489) ANKI MODE (window.salAnki, further down this file). The
          // green A in a page's bar switches it on for this page and every page
          // after it (window._salReaderView2, the dev1488 switch): a page with
          // collapsed lines then shows them one at a time as cards.
          //   _rdAnki  = such a card page is up
          //   _ak      = its controller (step = next / previous card)
          //   _akEnter = the card a page opens on: its last one when the reader
          //              pages back into it
          //   _akDeck  = this "row" is a review opened from the menu's Anki tab
          //              (salAnki.reviewRow): its cards come from the viewer's
          //              list, not from the page, and there is no A to switch off
          // (dev1519) SRS PAIRS (window.salSrs; the names _ak… are dev1489's).
          // Anki mode is the FLASHCARD FORMAT now and the chip is a green F.
          // Phil: "planned switch of pages 3 and on to flashcard format ... let
          // the users go through either the Xs or Flashcard format". So:
          //   - a flash card's pages 3 and on open as flashcards (_srsCardsOn),
          //     one line of the page at a time: heading on one side, what it
          //     hides on the other;
          //   - the F changes to the ordinary page and back, for every page,
          //     and the choice is kept in the viewer's browser (salSrs.fmt):
          //     'c' = cards on every page that has lines, 'p' = never;
          //   - both formats have the check box "Add to my SRS", and S ticks
          //     it (window._vpSrsKey: the card that is up, or on the ordinary
          //     page the line the mouse is over or that was last clicked).
          //   _akDeck = a review opened from the menu's SRS pairs tab
          //             (salSrs.reviewRow)
          let _rdAnki = false, _ak = null, _akEnter = 'first';
          const _hint0 = hintEl ? hintEl.textContent : '';
          const _akDeck = (row && row._salSrsDeck && window.salSrs) ? row._salSrsDeck : null;
          const _srsCardRow = typeof _gridCardParts === 'function' && !!_gridCardParts(row);
          const _srsCardsOn = () => {
            if (!window.salSrs) return false;
            const f = window.salSrs.fmt();
            return f === 'c' || (f !== 'p' && _srsCardRow && sIdx >= 2);
          };
          const _akPageCards = (html) => _akDeck ? _akDeck.cards
            : (_srsCardsOn() ? window.salSrs.cardsFrom(html, row) : []);
          const _rdChrome = () => {
            _rdBar();
            const fits = _rdText && !((row.ltype === 'w' || row.ltype === 'wiki') && row.link);   // (dev1480) wiki as w
            // (dev1489) the Aa card's two switches do nothing on a card page
            _txtBtn.style.display = (fits && !_rdAnki) ? '' : 'none';
            if (fits && !_rdAnki && window._vpTextCardOpen) _rdCard.show();
            const card = _rdCard.el();
            if (card) card.style.display = (fits && !_rdAnki) ? 'flex' : 'none';
            // (dev1489) a row of ONE page has no ‹ › of its own: it gets a pair
            // while its cards are up, and only then (see _addSectArrows)
            fs.querySelectorAll('#vpSectArrows [data-ak-only]').forEach(b => { b.style.display = _rdAnki ? '' : 'none'; });
            // (dev1487) the + / − letter-size pill: a phone, on a fitted text page
            const _fz = fs.querySelector('#vpFontBtns');
            if (_fz) _fz.style.display = (fits && _rdPhone()) ? 'flex' : 'none';
            _picBtns();   // (dev1488) the 1 2 3 view buttons of a card's picture page
          };
          // (dev1488) A FLASH CARD'S PICTURE PAGE. Phil: "make it actually full
          // screen with the credit in small letters at the bottom: switch to
          // alternate views will be allowed by a right-sided vertical row of
          // transparent buttons, spaced 1 - 2 - 3 above the > and x in circle,
          // no need for font adjustment chip on that screen."
          // The card's first page is its picture and the link lines to its other
          // pictures (grid.js _gridCardViews). Here it is the picture alone on
          // black, as large as the screen takes, the bar put away (_rdPic), whose
          // picture it is along the bottom, and one button per picture in the
          // arrows' column above the ›. More buttons than fit start a second
          // column to the left. The view chosen holds while the reader is open.
          const _picViews = (typeof _gridCardParts === 'function' && typeof _gridCardViews === 'function'
                             && _gridCardParts(row) && /<img\b/i.test(sects[0] || '')) ? _gridCardViews(row) : [];
          let _picIdx = 0;
          if (_picViews.length && typeof window._vpCardView === 'number') {
            _picIdx = Math.max(0, Math.min(window._vpCardView, _picViews.length - 1));
          }
          window._vpCardView = null;
          const _picMark = () => {
            const box = fs.querySelector('#vpViewBtns');
            if (!box) return;
            [...box.children].forEach((b, i) => {
              const on = i === _picIdx;
              b.style.background = on ? 'rgba(31,170,60,0.55)' : 'rgba(0,0,0,0.22)';
              b.style.borderColor = on ? '#fff' : 'rgba(255,255,255,0.45)';
            });
          };
          const _picShow = (i) => {
            if (i === _picIdx || !_picViews[i]) return;
            const v = _picViews[i];
            const probe = new Image();
            probe.onload = () => {
              if (!_rdPic) return;
              let d = null;
              try { d = iframe.contentDocument; } catch (_) {}
              const im = d && d.getElementById('salPic'), cr = d && d.getElementById('salPicCr');
              if (!im) return;
              _picIdx = i;
              im.src = v.url;
              if (cr) cr.textContent = v.credit || '';
              if (window._vpReaderMedia && window._vpReaderMedia.reset) window._vpReaderMedia.reset();
              _picMark();
            };
            probe.onerror = () => { if (typeof toast === 'function') toast('View ' + (i + 1) + ' did not open', 1600); };
            probe.src = v.url;
          };
          const _picBtns = () => {
            const holder = fs.querySelector('#vpSectArrows');
            let box = fs.querySelector('#vpViewBtns');
            if (!holder || !_rdPic || _picViews.length < 2) { if (box) box.style.display = 'none'; return; }
            if (!box) {
              box = document.createElement('div');
              box.id = 'vpViewBtns';
              // from 6 px under the top down to 8 px above the › (46 px, centred)
              box.style.cssText = 'position:absolute;right:10px;top:6px;height:calc(50% - 37px);'
                + 'display:flex;flex-direction:column;flex-wrap:wrap-reverse;justify-content:flex-end;'
                + 'align-content:flex-start;gap:7px;pointer-events:none;';
              _picViews.forEach((v, i) => {
                const b = document.createElement('button');
                b.textContent = String(i + 1);
                b.title = 'View ' + (i + 1) + (v.credit ? ': ' + v.credit : '');
                b.style.cssText = 'width:46px;height:38px;flex:0 0 auto;border-radius:10px;'
                  + 'border:1px solid rgba(255,255,255,0.45);background:rgba(0,0,0,0.22);'
                  + 'color:#fff;font:bold 17px/1 system-ui,-apple-system,Segoe UI,sans-serif;'
                  + 'text-shadow:0 0 3px #000,0 0 3px #000;padding:0;pointer-events:auto;cursor:pointer;'
                  + 'touch-action:manipulation;user-select:none;-webkit-user-select:none;';
                b.addEventListener('pointerdown', e => e.stopPropagation());
                b.addEventListener('click', e => { e.stopPropagation(); _picShow(i); });
                box.appendChild(b);
              });
              holder.appendChild(box);
            }
            box.style.display = 'flex';
            _picMark();
          };
          const _addSectArrows = () => {
            if (fs.querySelector('#vpSectArrows')) { _rdChrome(); return; }
            const holder = document.createElement('div');
            holder.id = 'vpSectArrows';
            holder.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:70;';
            const _mkBtn = (txt, side, topCss, extra) => {
              const b = document.createElement('button');
              b.textContent = txt;
              b.style.cssText = 'position:absolute;top:' + topCss + ';' + side + ':10px;'
                + 'transform:translateY(-50%);pointer-events:auto;width:46px;height:46px;'
                + 'border-radius:50%;border:1px solid rgba(255,255,255,0.35);'
                + 'background:rgba(0,0,0,0.45);color:#fff;font-size:26px;line-height:1;'
                + 'cursor:pointer;touch-action:manipulation;user-select:none;-webkit-user-select:none;'
                + (extra || '');
              // Swallow the gesture start so the image/video swipe catchers
              // underneath never treat a button tap as a swipe.
              b.addEventListener('pointerdown', e => e.stopPropagation());
              holder.appendChild(b);
              return b;
            };
            // (dev1489) A row of one page had no ‹ › and still has none, except
            // while its Anki cards are up: that pair is made here, marked, and
            // shown only then by _rdChrome. The pair of a paged row is as it was.
            {
              const _lone = sects.length < 2;
              const _bl = _mkBtn('‹', 'left',  '50%');
              _bl.addEventListener('click', e => {
                e.stopPropagation();
                if (typeof window._vpSectNav === 'function') window._vpSectNav(-1);
              });
              const _br = _mkBtn('›', 'right', '50%');
              _br.addEventListener('click', e => {
                e.stopPropagation();
                if (typeof window._vpSectNav === 'function') window._vpSectNav(1);
              });
              if (_lone) [_bl, _br].forEach(b => { b.setAttribute('data-ak-only', '1'); b.style.display = 'none'; });
            }
            // (dev0638) Red ✕ just below the › — one thumb-reachable exit from
            // fullscreen text, on every page kind (text / media / G), shown
            // even on single-page slides.
            _mkBtn('✕', 'right', 'calc(50% + 58px)',
              'background:rgba(60,0,0,0.65);border-color:#f44;color:#f88;font-size:20px;')
              .addEventListener('click', e => { e.stopPropagation(); vpCloseX(); });   // (dev1254)
            // (dev1487) LETTER SIZE: + over −, one pill above the ›, in the same
            // column. An addition to this holder (so it goes when the arrows go);
            // the ‹ › ✕ themselves are not moved or restyled. Shown by _rdChrome.
            const _fz = document.createElement('div');
            _fz.id = 'vpFontBtns';
            _fz.style.cssText = 'position:absolute;right:10px;top:calc(50% - 77px);'
              + 'transform:translateY(-50%);pointer-events:auto;display:none;flex-direction:column;'
              + 'width:46px;border-radius:12px;overflow:hidden;'
              + 'border:1px solid rgba(255,255,255,0.35);background:rgba(0,0,0,0.45);';
            _fz.addEventListener('pointerdown', e => e.stopPropagation());
            [['+', 1, 'Larger letters'], ['−', -1, 'Smaller letters']].forEach((d, i) => {
              const b = document.createElement('button');
              b.textContent = d[0];
              b.title = d[2];
              b.style.cssText = 'width:46px;height:45px;border:0;background:transparent;color:#fff;'
                + 'font-size:26px;line-height:1;cursor:pointer;touch-action:manipulation;'
                + 'user-select:none;-webkit-user-select:none;padding:0;'
                + (i ? 'border-top:1px solid rgba(255,255,255,0.35);' : '');
              b.addEventListener('click', e => { e.stopPropagation(); _rdFont(d[1]); });
              _fz.appendChild(b);
            });
            holder.appendChild(_fz);
            fs.appendChild(holder);
            _rdChrome();   // (dev1334)
          };
          const showSect = () => {
            _rdText = false;   // (dev1334) set again below when this page is text
            _rdPic = false;    // (dev1488) set again below on a card's picture page
            _rdAnki = false; _ak = null;   // (dev1489) set again below on a page of cards
            window._vpSrsKey = null;       // (dev1519) the S key: set again below by a page that has pairs
            const _akFrom = _akEnter; _akEnter = 'first';
            // a row of one page: the bar says what it said at the open again
            // (the card page writes its count there)
            if (hintEl && sects.length < 2) hintEl.textContent = _hint0;
            _vpStillTurn(sIdx);   // (dev1354) its overlays and questions are on the first page
            const spec = (typeof window._salSectCellSpec === 'function')
              ? window._salSectCellSpec(sects[sIdx]) : null;
            const dRow = (spec && spec !== 'G' && typeof getRowByCellForGrid === 'function')
              ? getRowByCellForGrid(spec) : null;
            if (dRow && (dRow.link || (typeof isVideoRow === 'function' && isVideoRow(dRow)))) {
              const nav = window._vpSectNav;   // survive the re-entry's reset
              _desigCleanup();
              gridOpenFullscreen(dRow);
              window._vpSectNav = nav;
              window._vpTextReader = true;  // (dev0644) still the reader — ↓ closes
              _addSectArrows();   // (dev0637) re-entry's top reset removed them
              return;
            }
            if (!iframe.isConnected) {
              // Returning from a media page — this viewer's DOM is gone.
              // Re-enter with the original row at the target page.
              _desigCleanup();
              window._vpSectStart = sIdx;
              gridOpenFullscreen(row);
              return;
            }
            // (dev1489) the Anki cards of this page: none on a grid page, on a
            // card's picture page, or while Anki mode is off
            const _akCards = (spec === 'G' || (sIdx === 0 && _picViews.length)) ? [] : _akPageCards(sects[sIdx]);
            // a row of one page pages only while its cards are up (see _navFn)
            if (sects.length < 2) window._vpSectNav = _akCards.length ? _navFn : null;
            if (spec === 'G') {
              // Grid page: viewer goes transparent; the live grid shows
              // through. Top bar stays for the counter / swipe-back.
              fs.style.background = 'transparent';
              iframe.style.visibility = 'hidden';
              _rdChrome();   // (dev1334)
            } else if (_akCards.length) {
              // (dev1489) ANKI CARDS: the page's collapsed lines one at a time,
              // each a card (salAnki.mount). The reader's own ‹ ›, swipes and
              // arrow keys go from card to card (_navFn asks _ak first), then on
              // to the next page. The page is not shrunk to fit: a long story
              // makes it longer and the drag moves it.
              fs.style.background = '#000';
              iframe.style.visibility = '';
              _rdText = true;
              _rdAnki = true;
              _rdChrome();
              if (window._vpPopCtl) { window._vpPopCtl.destroy(); window._vpPopCtl = null; }
              if (window._vpFitCtl) { window._vpFitCtl.destroy(); window._vpFitCtl = null; }
              loadIframe('<!DOCTYPE html><html><head><meta charset="UTF-8">'
                + '<style>' + _bodyCss + _ftStyles + _smallCss + window.salSrs.css() + '</style></head>'
                + '<body></body></html>', (idoc) => {
                  if (!idoc || !idoc.body) return;
                  // An error in this hook is swallowed by loadIframe and would
                  // leave a blank page: a card page that cannot be built says
                  // so, and the ordinary page comes back.
                  try {
                    _ak = window.salSrs.mount(idoc, {
                      cards: _akCards, start: _akFrom, review: !!_akDeck,
                      onShow: (i, n) => {
                        if (!hintEl) return;
                        const _Tp = (typeof window.T === 'function') ? window.T : (x => x);
                        hintEl.textContent = (_akDeck ? 'SRS review' : 'Card')
                          + (i < 0 ? '' : ' ' + (i + 1) + '/' + n)
                          + (sects.length > 1 ? ' · ' + _Tp('Page') + ' ' + (sIdx + 1) + '/' + sects.length : '');
                      },
                      next: () => { if (typeof window._vpSectNav === 'function') window._vpSectNav(1); },
                      off: _akToggle,
                      close: () => vpClose()
                    });
                    window._vpFitCtl = _ak.fit;   // what the + and − of a phone work on
                    // (dev1519) S = the check box of the card that is up
                    // (dev1520) F = the following card and A = the card before
                    // (the reader's own pager, as › ‹ and → ←: after a page's
                    // last card the next page), E = leave the cards: the reader
                    // closes, back to the flash card on its grid, and from a
                    // review back to the SRS pairs tab. true = the key is taken.
                    const _akNow = _ak;
                    window._vpSrsKey = (k) => {
                      if (_ak !== _akNow || !iframe.isConnected) return false;
                      if (k === 'f' || k === 'a') {
                        if (typeof window._vpSectNav === 'function') window._vpSectNav(k === 'f' ? 1 : -1);
                        return true;
                      }
                      if (k === 'e') { vpClose(); return true; }
                      return (k === 's' || k == null) ? _akNow.key() : false;
                    };
                  } catch (e) {
                    console.warn('[srs] card page', e);
                    _ak = null;
                    if (typeof toast === 'function') toast('The cards could not be shown', 2200);
                    if (_akDeck) vpClose();
                    else { window.salSrs.setFmt('p', true); showSect(); }   // the page, for this visit
                  }
                });
            } else if (sIdx === 0 && _picViews.length) {
              // (dev1488) the card's picture, full screen (see _picViews above)
              fs.style.background = '#000';
              iframe.style.visibility = '';
              _rdPic = true;
              _rdChrome();
              if (window._vpPopCtl) { window._vpPopCtl.destroy(); window._vpPopCtl = null; }
              if (window._vpFitCtl) { window._vpFitCtl.destroy(); window._vpFitCtl = null; }
              const _pv = _picViews[_picIdx] || _picViews[0];
              loadIframe('<!DOCTYPE html><html><head><meta charset="UTF-8"><style>'
                + 'html,body{margin:0;height:100%;background:#000;overflow:hidden;}'
                + '#salPic{position:fixed;left:0;top:0;width:100%;height:100%;object-fit:contain;}'
                + '#salPicCr{position:fixed;left:60px;right:60px;bottom:3px;text-align:center;'
                + 'font:11px/1.2 system-ui,-apple-system,Segoe UI,Arial,sans-serif;'
                + 'color:rgba(255,255,255,0.92);text-shadow:0 0 3px #000,0 0 3px #000,1px 1px 2px #000;'
                + 'pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
                + '</style></head><body><img id="salPic" src="' + escH(_pv.url) + '" alt="">'
                + '<div id="salPicCr">' + escH(_pv.credit || '') + '</div></body></html>');
            } else {
              fs.style.background = '#000';
              iframe.style.visibility = '';
              _rdText = true;   // (dev1334)
              _rdChrome();
              // (dev0882) A page whose points are collapsed is the whole idea
              // — you try to remember before you open one — but it needs a way
              // to open them all at once, and expecting the AUTHOR to place an
              // icon means most pages never get one. Injected only when there
              // is something to open, and it is a real toggle (see
              // _salXAllToggle's data-xall-toggle branch).
              // (dev0888) Wording comes from core.js's _SAL_XALL_LABELS, the
              // same constant _salXAllToggle rewrites the button with — two
              // copies of the string would drift on the first edit.
              let _xLbl = (window._SAL_XALL_LABELS && window._SAL_XALL_LABELS.open)
                          || '\u25BC\u25BC Show all';
              // (dev0933) Translated HERE, not at the constant: core.js builds
              // _SAL_XALL_LABELS at parse time, while the dictionary is still in
              // flight, so a T() up there would freeze the English in.
              // _salXAllToggle translates its own rewrite for the same reason.
              if (typeof window.T === 'function') _xLbl = window.T(_xLbl);
              // (dev0954) The pill is followed by the bare pair, everywhere the
              // pill appears. The pill alone is a TOGGLE — it opens everything,
              // then relabels itself to close everything — so which of the two
              // jobs it will do next depends on what you last did with it. The
              // pair does not: ▼▼ always reveals and ▶▶ always hides, whatever
              // state the page is in. They are the same two controls the
              // Introduction and Greeting texts have carried by hand for a long
              // time (author-placed spans in c.json ctxt), now on every reader
              // page that earns a bar rather than only on the pages someone
              // remembered to type them into.
              //
              // No new wiring: core.js's delegated _salWireXAll handler already
              // drives any .te-xall, and a span WITHOUT data-xall-toggle takes
              // _salXAllToggle's fixed-action branch — exactly what the hand-
              // placed ones in ctxt have always used.
              // (dev1488) THE GREEN DOUBLE CIRCLE, after the ▶▶. Phil: "Tapping
              // that will change that and all the subsequent pages from current
              // view to view2, which will be built in another round." So this
              // round it is the switch alone: window._salReaderView2 holds for
              // every page until it is tapped again (or the site is reloaded),
              // the page's body gets the class sal-view2, and the chip fills in.
              // Nothing reads that class yet. A card's text page without
              // collapsed lines gets a bar for the chip alone.
              // (dev1489) The chip is a green capital A now, and view 2 is ANKI
              // MODE (Phil: "A stands for Anki mode"). On, a page with collapsed
              // lines shows them as cards (the branch above), so this branch
              // then has a page with none: it still gets the A, filled, so the
              // mode can be switched off from any text page.
              // (dev1519) The chip is a green F now (Phil: "The little 'A' box
              // will become 'F' (for flashcard) box"): the flashcard format on
              // or off. It is filled on a page that would be cards if it had
              // lines that open.
              const _fOn = _srsCardsOn();
              const _v2 = '<span class="sal-v2' + (_fOn ? ' on' : '')
                + '" title="' + (_fOn ? 'Flashcard format is on. Tap for the ordinary page'
                                      : 'Flashcard format: each line of the page as a card') + '">F</span>';
              const _xbar = /<details[\s>]/i.test(sects[sIdx])
                ? '<div class="sal-xall-bar"><span class="te-xall" data-xall="open"'
                  + ' data-xall-toggle="1">' + escH(_xLbl) + '</span>'
                  + '<span class="te-xall" data-xall="open" title="Reveal every line">\u25BC\u25BC</span>'
                  + '<span class="te-xall" data-xall="close" title="Hide every line">\u25B6\u25B6</span>' + _v2 + '</div>'
                : ((_picViews.length || _fOn) ? '<div class="sal-xall-bar">' + _v2 + '</div>' : '');
              if (window._vpPopCtl) { window._vpPopCtl.destroy(); window._vpPopCtl = null; }
              if (window._vpFitCtl) { window._vpFitCtl.destroy(); window._vpFitCtl = null; }   // (dev1294)
              const _pIdx = sIdx;
              loadIframe('<!DOCTYPE html><html><head><meta charset="UTF-8">'
                + '<style>' + _bodyCss + _ftStyles + _smallCss
                + (window.salSrs ? window.salSrs.pickCss() : '') + '</style></head>'
                + '<body>' + _xbar + sects[sIdx] + '</body></html>', (idoc) => {
                  // (dev1293) [popup ...] lines (_salSlidePopups above).
                  if (!idoc || !idoc.body) return;
                  // (dev1488) the view 2 switch (the green double circle in the bar)
                  // (dev1489) the green A: Anki mode on or off, and the page is
                  // drawn again in the other view (_akToggle)
                  // (dev1519) the green F: the flashcard format
                  idoc.body.classList.toggle('sal-view2', _fOn);
                  idoc.addEventListener('click', (ev) => {
                    const c = ev.target && ev.target.closest && ev.target.closest('.sal-v2');
                    if (!c) return;
                    ev.preventDefault(); ev.stopPropagation();
                    _akToggle();
                  });
                  // (dev1519) THE CHECK BOXES "Add to my SRS", at the right of
                  // each line of the page that is a pair (salSrs.markPage), and
                  // the S key for the line the mouse is over or that was last
                  // clicked. Before the thumbnails and the fit, which then
                  // measure the page with the boxes in it. A page without
                  // pairs gets none, and S is not taken there.
                  try {
                    const _mk = window.salSrs ? window.salSrs.markPage(idoc, sects[_pIdx], row) : null;
                    // (dev1520) S alone here: F, A and E are keys of the flashcards
                    window._vpSrsKey = _mk ? ((k) => ((k === 's' || k == null) && iframe.isConnected
                      && iframe.contentDocument === idoc) ? _mk.key() : false) : null;
                  } catch (e) { console.warn('[srs] check boxes', e); }
                  try { _salDetailThumbs(idoc.body); } catch (_) {}   // (dev1297)
                  // (dev1294) the whole page in view unless it says [mayscroll]
                  // (dev1333) …or it is a web page's saved article (ltype w with a
                  // link, 3286): shrunk to fit, its first picture filled the
                  // window and the words were specks. It reads as a page instead.
                  if (!((row.ltype === 'w' || row.ltype === 'wiki') && row.link)) window._vpFitCtl = _salSlideFit(idoc.body, () => {
                    const cs = idoc.defaultView.getComputedStyle(idoc.body);
                    return idoc.documentElement.clientHeight
                      - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
                  }, (i) => _rdCard.sync(i));   // (dev1334) the Aa card shows the letter size
                  _rdCard.sync();
                  window._salPopDoneV = window._salPopDoneV || {};
                  window._vpPopCtl = window._salSlidePopups(idoc.body, {
                    key: row.UID + ':' + _pIdx, done: window._salPopDoneV,
                    next: () => { if (typeof window._vpSectNav === 'function') window._vpSectNav(1); },
                    openUid: (uid, cont) => {
                      const t = (typeof _salUidRow === 'function') ? _salUidRow(uid) : null;
                      if (!t) { if (typeof toast === 'function') toast('No row UID' + uid, 1400); return; }
                      if (window._vpPopCtl) { window._vpPopCtl.destroy(); window._vpPopCtl = null; }
                      _desigCleanup();
                      window._vpReturnTo = { row: row, sIdx: cont ? Math.min(_pIdx + 1, sects.length - 1) : _pIdx };
                      gridOpenFullscreen(t);
                    }
                  });
                });
            }
            if (hintEl && sects.length > 1) {
              // (dev0933) Three separate keys, not one sentence: the arrows and
              // the page numbers are the same in both languages, and a single
              // long key would have to be retranslated whenever the counter or
              // the gesture list changed.
              const _Tp = (typeof window.T === 'function') ? window.T : (x => x);
              // (dev1334) a small screen: the counter alone (the thin bar has
              // little room, and the keys are no use on a phone)
              hintEl.textContent = _Tp('Page') + ' ' + (sIdx + 1) + '/' + sects.length
                + (_rdSmall() ? '' : ' · → ' + _Tp('next') + ' · ← ' + _Tp('prev')
                + ' · ' + _Tp('Esc / swipe ← on this bar to return'));
            }
          };
          // (dev1489) The pager has a name (_navFn) so that a row of ONE page can
          // have it too while its Anki cards are up (showSect sets and clears
          // window._vpSectNav for such a row). A paged row has it always, as before.
          const _navFn = (dir, swipe) => {
            // (dev1489) Anki cards: the next / previous card of this page first.
            // false = it was the last (or first) card, so the page turns.
            if (_ak && _ak.step(dir)) return;
            // (dev1293) a page with an unclicked action popup holds forward paging
            if (dir > 0 && window._vpPopCtl && window._vpPopCtl.blocks()) { _salPopBlockedToast(); return; }
            // (dev1296) [popup end ...] lines show for their stay, then the page turns
            if (dir > 0 && window._vpPopCtl && window._vpPopCtl.atEnd(() => window._vpSectNav(1))) return;
            const ni = sIdx + dir;
            // (dev1488) a swipe right on a card's picture page goes back to the
            // grid (it said "First page"); ‹ and ← still say so
            if (ni < 0 && swipe && _rdPic) { vpClose(); return; }
            if (ni < 0 || ni >= sects.length) {
              if (typeof toast === 'function') toast(dir > 0 ? 'Last page' : 'First page', 900);
              return;
            }
            sIdx = ni;
            _akEnter = dir < 0 ? 'last' : 'first';   // (dev1489) paged back = the page's last card
            // (dev0643) Remember where the reader is so returning to the grid
            // resumes on the same section (see grid.js _salSectIdxByUid).
            if (row && row.UID != null) {
              window._salSectIdxByUid = window._salSectIdxByUid || {};
              window._salSectIdxByUid[row.UID] = sIdx;
            }
            showSect();
          };
          if (sects.length > 1) window._vpSectNav = _navFn;
          // (dev1489) THE GREEN A: Anki mode on or off, for this page and every
          // page after it until it is tapped again (or the site is reloaded).
          // The page is drawn again in the other view.
          // (dev1519) THE GREEN F: the flashcard format, changed from what the
          // page that is up shows, for every page from now on, and kept in the
          // viewer's browser for the next visit (salSrs.setFmt).
          const _akToggle = () => {
            if (!window.salSrs) return;
            const on = !_srsCardsOn();
            window.salSrs.setFmt(on ? 'c' : 'p');
            if (typeof toast === 'function') {
              const none = on && !window.salSrs.cardsFrom(sects[sIdx] || '', row).length;
              toast(!on ? 'The ordinary page. Tap F for flashcards'
                : (none ? 'Flashcard format is on. This page has no lines that open to make cards of'
                        : 'Flashcard format: one card for each line. Tap the card to turn it'), none ? 2600 : 1900);
            }
            _akEnter = 'first';
            showSect();
          };
          showSect();
          _addSectArrows();   // (dev0637/38) ‹ › when multi-page; red ✕ always
        }
      }
    }

    // (dev1354) f0000 commands: overlays and questions over the page
    if (iframe.isConnected) {
      const t0 = Date.now();
      const st = _vpStillStart(row, 'text', content, {
        ready: () => {
          if (Date.now() - t0 > 2500) return true;   // a page with nothing on it but its commands
          try { const d = iframe.contentDocument; return !d || (d.readyState === 'complete' && !!d.body && d.body.childNodes.length > 0); }
          catch (_) { return true; }
        },
        blur: () => { try { iframe.blur(); window.focus(); } catch (_) {} }
      });
      if (st) st.host.style.top = iframe.style.top;
    }

    // (zip0174) info bar hidden — top bar provides the close affordance
    info.textContent = '';
    info.style.cssText = 'display:none;';
    fs.onclick = null;

  } else if (row.link) {
    // ── Iu — IMAGE FULLSCREEN ────────────────────────────────────────────────
    // zip0175: touch pinch-zoom, drag-pan, R→L swipe close, double-tap reset.
    // zip0176: desktop mouse (Iud/Idd) — hold-LMB zooms in (slow→fast, up to
    //   8×); drag pans when zoomed; R→L drag at 1× closes; double-click resets.
    //   Click-to-close removed on desktop too. Both paths share one transform
    //   state and one _iApply(). Pointer events are branched by e.pointerType
    //   so touch and mouse never interfere.

    content.style.cssText = 'position:absolute;inset:0;overflow:hidden;background:#000;';

    const ivWrap = document.createElement('div');
    ivWrap.style.cssText = 'position:absolute;inset:0;touch-action:none;overflow:hidden;'
      + 'display:flex;align-items:center;justify-content:center;';
    content.appendChild(ivWrap);

    // (dev1131) A frozen SingleFrame player takes the picture's place: a div the
    // zoom/pan transforms below move exactly as they would an <img>.
    const img = document.createElement(_sfFreeze ? 'div' : 'img');
    img.setAttribute('draggable', 'false');
    img.style.cssText = 'max-width:100%;max-height:100%;object-fit:contain;'
      + 'transform-origin:center center;will-change:transform;'
      + 'user-select:none;-webkit-user-drag:none;pointer-events:none;';
    ivWrap.appendChild(img);
    if (_sfFreeze) {
      img.id = 'vp-sf-host';
      img.style.position = 'relative';
      img.style.width = '100%';
      img.style.height = '100%';
      window.mountVideoFreeze(img, row.link, _sfT);
    } else img.src = row.link;

    // ✕ always accessible at top-right regardless of zoom
    const closeBtn = document.createElement('button');
    closeBtn.className = 'vp-btn';
    closeBtn.innerHTML = '✕';
    closeBtn.style.cssText = 'position:absolute;top:12px;right:14px;z-index:60;'
      + 'background:rgba(60,0,0,0.75);border-color:#f44;color:#f88;'
      + 'padding:6px 14px;font-size:16px;touch-action:manipulation;';
    closeBtn.addEventListener('click', () => vpCloseX());   // (dev1254)
    content.appendChild(closeBtn);

    info.style.cssText = 'display:none;'; info.innerHTML = '';
    fs.onclick = null; // no tap/click-to-close — interferes with pan

    // ── Shared transform state ───────────────────────────────────────────────
    let _iScale = 1, _iTx = 0, _iTy = 0;
    const MAX_SCALE = 8, MIN_SCALE = 0.9;

    // (dev0765) Same latch as the video branch. There is no player to pause
    // here, but a slideshow that is showing this picture full-window still has
    // a clock running, and magnifying should stop it.
    let _iZoomStopped = false;
    // (dev1354) f0000 commands: overlays and questions over the picture. They
    // lie in a box of their own above it, which is enlarged and moved with it.
    const _ivSt = _sfFreeze ? null : _vpStillStart(row, 'image', content, {
      box: () => {
        const W = content.clientWidth, H = content.clientHeight, w = img.offsetWidth, h = img.offsetHeight;
        return w > 0 && h > 0 ? { x: (W - w) / 2, y: (H - h) / 2, w: w, h: h, nw: img.naturalWidth, nh: img.naturalHeight } : null;
      },
      ready: () => img.complete && img.naturalWidth > 0,
      reset: () => { _iScale = 1; _iTx = 0; _iTy = 0; _iApply(); }
    });
    function _iApply() {
      img.style.transform = `translate(${_iTx}px,${_iTy}px) scale(${_iScale})`;
      if (_ivSt) _ivSt.host.style.transform = img.style.transform;
      // Cursor hints: zoom-in at 1×, grab when zoomed (no button held)
      ivWrap.style.cursor = _iScale > 1.05 ? 'grab' : 'zoom-in';
      if (_iScale > 1.05) {
        if (!_iZoomStopped) { _iZoomStopped = true; _vpZoomStopPlayback(); }
      } else _iZoomStopped = false;
    }
    function _pxy(e) {
      return window.rotateXY ? window.rotateXY(e) : { x: e.clientX, y: e.clientY };
    }

    // ════════════════════════════════════════════════════════════════════════
    // TOUCH PATH — pinch-zoom + one-finger pan + R→L swipe + double-tap reset
    // ════════════════════════════════════════════════════════════════════════
    const _ptrs = new Map(); // active touch pointers (pointerId → {x,y})
    let _tDrag = null, _tPinch = null, _tSwipe = null;

    ivWrap.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse') return;
      e.preventDefault();
      ivWrap.setPointerCapture(e.pointerId);
      _ptrs.set(e.pointerId, _pxy(e));

      if (_ptrs.size >= 2) {
        _tSwipe = null; _tDrag = null;
        const [a, b] = [..._ptrs.values()];
        _tPinch = {
          scale: _iScale, tx: _iTx, ty: _iTy,
          dist: Math.hypot(b.x - a.x, b.y - a.y),
          mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2
        };
      } else {
        _tPinch = null;
        const p = _pxy(e);
        _tDrag  = { tx: _iTx, ty: _iTy, px: p.x, py: p.y };
        _tSwipe = { x: p.x, y: p.y, t: Date.now() };
      }
    }, true);

    ivWrap.addEventListener('pointermove', e => {
      if (e.pointerType === 'mouse' || !_ptrs.has(e.pointerId)) return;
      e.preventDefault();
      _ptrs.set(e.pointerId, _pxy(e));
      const p = _pxy(e);

      if (_ptrs.size >= 2 && _tPinch) {
        const [a, b] = [..._ptrs.values()];
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        _iScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE,
                    _tPinch.scale * dist / _tPinch.dist));
        _iTx = _tPinch.tx + (mx - _tPinch.mx);
        _iTy = _tPinch.ty + (my - _tPinch.my);
        _iApply();
      } else if (_ptrs.size === 1 && _tDrag && _iScale > 1.05) {
        _iTx = _tDrag.tx + (p.x - _tDrag.px);
        _iTy = _tDrag.ty + (p.y - _tDrag.py);
        _iApply();
        _tSwipe = null; // moved: no longer a swipe candidate
      }
    }, true);

    ivWrap.addEventListener('pointerup', e => {
      if (e.pointerType === 'mouse' || !_ptrs.has(e.pointerId)) return;
      e.preventDefault();
      const p = _pxy(e);
      _ptrs.delete(e.pointerId);

      if (_ptrs.size === 0) {
        if (_tSwipe && _iScale < 1.1) {
          const dx = p.x - _tSwipe.x, dy = p.y - _tSwipe.y;
          if (dx < -50 && Math.abs(dy) < Math.abs(dx) &&
              Date.now() - _tSwipe.t < 800) { vpClose(); return; }
        }
        _tSwipe = null; _tDrag = null; _tPinch = null;
      } else if (_ptrs.size === 1 && _tPinch) {
        _tPinch = null; _tSwipe = null;
        const rem = [..._ptrs.values()][0];
        _tDrag = { tx: _iTx, ty: _iTy, px: rem.x, py: rem.y };
      }
    }, true);

    ivWrap.addEventListener('pointercancel', e => {
      if (e.pointerType === 'mouse') return;
      _ptrs.delete(e.pointerId);
      if (_ptrs.size === 0) { _tDrag = null; _tPinch = null; _tSwipe = null; }
    }, true);

    // Touch double-tap → reset zoom
    let _tLastTap = 0, _tLastTapP = null;
    ivWrap.addEventListener('pointerup', e => {
      if (e.pointerType === 'mouse' || _ptrs.size > 0) return;
      const now = Date.now(), p = _pxy(e);
      if (now - _tLastTap < 350 && _tLastTapP &&
          Math.abs(p.x - _tLastTapP.x) < 24 && Math.abs(p.y - _tLastTapP.y) < 24) {
        _iScale = 1; _iTx = 0; _iTy = 0; _iApply();
        _tLastTap = 0; _tLastTapP = null; return;
      }
      _tLastTap = now; _tLastTapP = p;
    }, true);

    // ════════════════════════════════════════════════════════════════════════
    // MOUSE PATH (Iud / Idd) — hold LMB zooms in, drag pans/swipes
    //
    // Zoom behaviour: press-and-hold LMB. After a 180ms settle delay (to
    // avoid accidental zooms on quick clicks), scale ramps up from slow
    // (~0.3×/s) to fast (~2.4×/s) over ~2 seconds of holding, stopping
    // at 8×. Moving the mouse > 8 px cancels the zoom and enters drag
    // mode: pan at >1× scale, or track for R→L swipe-to-close at 1×.
    // Double-click resets to 1×.  No click-to-close.
    // ════════════════════════════════════════════════════════════════════════
    let _mDown = false, _mDragging = false;
    let _mStart = null;    // { x,y,t } at pointerdown
    let _mPanBase = null;  // { tx,ty,px,py } when drag starts
    let _mAt = null;       // (dev1087) where the pointer is now — the zoom's fixed point
    let _zoomDelay = null;
    let _hz = null;        // (dev1088) the running _vpHoldZoom, if any

    function _mStopZoom() {
      if (_zoomDelay) { clearTimeout(_zoomDelay); _zoomDelay = null; }
      if (_hz) { _hz.stop(); _hz = null; }
    }
    // (dev1088) The ramp itself lives in _vpHoldZoom, shared with the video
    // branch and the slideshow. The img is flex-centred in ivWrap, so ivWrap's
    // centre is the img's untransformed centre.
    function _mStartZoom(mode) {
      _zoomDelay = null;
      _hz = _vpHoldZoom({
        mode, m: _mAt, max: MAX_SCALE,
        c: _vpCenterOf(ivWrap),
        get: () => ({ s: _iScale, tx: _iTx, ty: _iTy }),
        set: (s, tx, ty) => {
          _iScale = s; _iTx = tx; _iTy = ty; _iApply();
          if (_mDown) ivWrap.style.cursor = 'zoom-in'; // keep cursor during zoom
        },
        alive: () => img.isConnected
      });
    }

    ivWrap.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      e.preventDefault();
      _mStopZoom();   // (dev1088) a press stops a ⇧ zoom still running on its own
      ivWrap.setPointerCapture(e.pointerId);
      const p = _pxy(e);
      _mDown = true; _mDragging = false;
      _mStart   = { x: p.x, y: p.y, t: Date.now() };
      _mAt      = p;
      _mPanBase = null;
      // (dev1088) ⇧ / Ctrl / plain — see _vpHoldZoom
      const mode = e.shiftKey ? 'shift' : e.ctrlKey ? 'ctrl' : 'plain';
      // 180 ms settle delay — quick clicks don't trigger zoom
      _zoomDelay = setTimeout(() => _mStartZoom(mode), 180);
    }, true);

    ivWrap.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse' || !_mDown) return;
      const p = _pxy(e);
      if (!_mDragging) { _mAt = p; if (_hz) _hz.move(p); }
      if (!_mDragging && Math.hypot(p.x - _mStart.x, p.y - _mStart.y) > 8) {
        // User started dragging — cancel zoom, enter drag mode
        _mDragging = true;
        _mStopZoom();
        _mPanBase = { tx: _iTx, ty: _iTy, px: p.x, py: p.y };
      }
      if (_mDragging) {
        if (_iScale > 1.05) {
          // Pan
          _iTx = _mPanBase.tx + (p.x - _mPanBase.px);
          _iTy = _mPanBase.ty + (p.y - _mPanBase.py);
          _iApply();
          ivWrap.style.cursor = 'grabbing';
        }
        // At 1× scale we just track movement for swipe detection at release
      }
    }, true);

    ivWrap.addEventListener('pointerup', e => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      e.preventDefault();
      // (dev1088) Letting go ends the growing; a Ctrl glide still finishes and
      // a ⇧ zoom carries on to the maximum (_vpHoldZoom's release).
      if (_zoomDelay) { clearTimeout(_zoomDelay); _zoomDelay = null; }
      if (_hz) _hz.release();
      const p   = _pxy(e);
      const wasDragging = _mDragging;
      _mDown = false; _mDragging = false;

      if (wasDragging && _iScale < 1.1 && _mStart) {
        // R→L swipe-to-close (at 1× scale)
        const dx = p.x - _mStart.x, dy = p.y - _mStart.y;
        const ms = Date.now() - _mStart.t;
        if (dx < -60 && Math.abs(dy) < Math.abs(dx) && ms < 1500) {
          vpClose(); return;
        }
      }
      _mStart = null; _mPanBase = null;
      _iApply(); // restore correct grab/zoom-in cursor
    }, true);

    ivWrap.addEventListener('pointercancel', e => {
      if (e.pointerType !== 'mouse') return;
      _mStopZoom(); _mDown = false; _mDragging = false;
      _mStart = null; _mPanBase = null;
    }, true);

    // Double-click → reset zoom (works for both LMB dblclick and fast taps)
    ivWrap.addEventListener('dblclick', e => {
      if (e.pointerType === 'touch') return; // touch uses double-tap handler above
      _mStopZoom();
      _iScale = 1; _iTx = 0; _iTy = 0; _iApply();
    });
  }
  
  fs.style.display = 'flex';
  
  // Keyboard handler
  document.addEventListener('keydown', vpKeyHandler, true);
  window.addEventListener('wheel', _vpAltWheel, { capture: true, passive: false });   // (dev1319)
  window.addEventListener('keyup', _vpAltWheelKeyUp, true);
}

// (dev1254) The site's front page, for a locked share link's way out:
// /jjj/ on the github.io project address, / everywhere else.
function _salHomeUrl() {
  return location.origin + (/^\/jjj(\/|$)/.test(location.pathname) ? '/jjj/' : '/');
}
window._salHomeUrl = _salHomeUrl;

// (dev1254) A ✕ button. On a locked share link (/calypso, ?i=NNN) vpClose
// refuses on purpose, so the ✕ did nothing: there it closes the browser tab
// instead. A browser only lets a page close a tab a script opened, so when the
// tab is still there a moment later it says how to close it.
// (dev1293) POPUP LINES in a text slide (Xs preview and the V reader). A line of
// ftext that is only  [popup delay 5 stay 2 "words" UID3169 continue]  is not
// shown as typed: its place on the page holds the words as a popup.
//   delay N   = appears N s after the page opens (default 0)
//   stay N    = an ordinary popup vanishes N s after appearing (default: stays)
//   UIDnnnn   = ACTION: a click opens that row; closing it comes back here
//   continue  = ACTION: a click goes to the next page (with UIDnnnn: after the
//               row is closed)
// A page with an action popup will not turn forward (→, swipe, ›) until one is
// clicked; once clicked it stays open for this visit (opts.done). Font: an
// ordinary popup copies the line above, an action popup the line below.
// "popus" etc. also count (any word starting "pop"), and the words need quotes.
// (dev1296) end      = instead of delay: shown when the page is about to turn
//               forward (→, Space, swipe, ›, a continue click); it shows for
//               its stay (default 2 s), then the page turns. Pressing forward
//               again while it shows turns at once.
// (dev1296) A command line starting with ;  e.g.  ;[popup ...]  is switched
//               off: it does nothing and does not show.
// (dev1465) free     = with UIDnnnn or continue: the page turns forward without
//               a click on this popup (a lesson's "try it" button: the pages
//               can be read through, and read again, without opening the row).
const _SAL_POP_OFF_RE = /^;\s*\[/;
const _SAL_POP_RE = /^\[\s*pop[a-z]*\b([\s\S]*)\]$/i;
function _salPopLineText(el) {
  return (el.textContent || '').replace(/ /g, ' ').trim();
}
function _salPopNeighbour(el, dir) {
  let n = el[dir];
  while (n) {
    const t = _salPopLineText(n);
    if ((t && !_SAL_POP_RE.test(t)) || n.querySelector('img,video,iframe')) return n;
    n = n[dir];
  }
  return null;
}
function _salSlidePopups(root, opts) {
  opts = opts || {};
  const done = opts.done || {};
  const key = opts.key || '';
  const win = (root.ownerDocument && root.ownerDocument.defaultView) || window;
  const timers = [];
  let nAction = 0;
  let unlocked = !!(key && done[key]);
  const lines = [...root.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,div')]
    .filter(el => !el.querySelector('p,h1,h2,h3,h4,h5,h6,li,div,img,video,iframe'));
  const ends = [];   // (dev1296) { span, stay } of the page's end popups
  let endState = 0;  // 0 not shown, 1 showing, 2 done
  for (const el of lines) {
    if (_SAL_POP_OFF_RE.test(_salPopLineText(el))) { el.remove(); continue; }   // (dev1296)
    const m = _SAL_POP_RE.exec(_salPopLineText(el));
    if (!m) continue;
    const q = /["“”]([^"“”]*)["“”]/.exec(m[1]);
    if (!q) continue;
    const words = q[1].trim();
    const rest = m[1].slice(0, q.index) + ' ' + m[1].slice(q.index + q[0].length);
    const num = (w) => { const r = new RegExp('\\b' + w + '\\s*(\\d+(?:\\.\\d+)?)', 'i').exec(rest); return r ? parseFloat(r[1]) : null; };
    const delay = num('delay') || 0, stay = num('stay');
    const um = /\bUID\s*(\d+)/i.exec(rest);
    const cont = /\bcontinue\b/i.test(rest);
    const isAct = !!um || cont;
    if (isAct && !/\bfree\b/i.test(rest)) nAction++;   // (dev1465) free: this one does not hold the page
    const nb = _salPopNeighbour(el, isAct ? 'nextElementSibling' : 'previousElementSibling');
    const span = el.ownerDocument.createElement('span');
    span.className = 'sal-pop' + (isAct ? ' sal-pop-act' : '');
    span.textContent = words;
    span.style.cssText = 'display:inline-block;padding:0.12em 0.65em;border-radius:6px;'
      + 'box-shadow:0 2px 8px rgba(0,0,0,0.45);visibility:hidden;opacity:0;transition:opacity 0.35s;'
      + (isAct ? 'background:#2563eb;color:#fff;border:1px solid #93c5fd;cursor:pointer;'
               : 'background:#fff7c2;color:#222;border:1px solid #d4b200;');
    if (nb) {
      try {
        const cs = win.getComputedStyle(nb);
        span.style.fontFamily = cs.fontFamily; span.style.fontSize = cs.fontSize;
        span.style.fontWeight = cs.fontWeight; span.style.fontStyle = cs.fontStyle;
        el.style.textAlign = cs.textAlign;
      } catch (_) {}
    }
    el.textContent = '';
    el.classList.add('sal-pop-slot');
    el.appendChild(span);
    if (!isAct && /\bend\b/i.test(rest)) {   // (dev1296) waits for the page turn
      ends.push({ span: span, stay: stay != null ? stay : 2 });
      continue;
    }
    timers.push(setTimeout(() => { span.style.visibility = 'visible'; span.style.opacity = '1'; }, delay * 1000));
    if (!isAct && stay != null) {
      timers.push(setTimeout(() => {
        span.style.opacity = '0';
        timers.push(setTimeout(() => { span.style.visibility = 'hidden'; }, 400));
      }, (delay + stay) * 1000));
    }
    if (isAct) {
      span.addEventListener('pointerdown', e => e.stopPropagation(), true);
      span.addEventListener('click', e => {
        e.preventDefault(); e.stopPropagation();
        unlocked = true;
        if (key) done[key] = 1;
        if (um) { if (typeof opts.openUid === 'function') opts.openUid(um[1], cont); }
        else if (typeof opts.next === 'function') opts.next();
      });
    }
  }
  return {
    blocks: () => nAction > 0 && !unlocked,
    // (dev1296) Called before a forward page turn. true = the end popups are
    // showing and go() will turn the page after their stay; false = turn now.
    atEnd: (go) => {
      if (!ends.length || endState === 2) return false;
      if (endState === 1) { endState = 2; return false; }   // forward again = skip the wait
      endState = 1;
      let longest = 0;
      ends.forEach(e => {
        e.span.style.visibility = 'visible'; e.span.style.opacity = '1';
        longest = Math.max(longest, e.stay);
      });
      timers.push(setTimeout(() => {
        if (endState !== 1) return;
        endState = 2;
        if (typeof go === 'function') go();
      }, longest * 1000));
      return true;
    },
    destroy: () => { timers.forEach(clearTimeout); timers.length = 0; }
  };
}
window._salSlidePopups = _salSlidePopups;
// (dev1294) FIT THE PAGE TO THE WINDOW (Xs preview and the V reader). A page
// taller than the room it has is shrunk (scaled around its top centre) until it
// all shows, never below 30% (past that it scrolls). (dev1334: it is re-wrapped
// as it shrinks, see _salSlideFit below.) It re-fits when it changes
// height: a collapsible opened, a picture or video loaded, the window resized.
// A line that is only [mayscroll] (hidden) leaves THAT page at full size,
// scrolling as before. availFn() = the height the page may use, in px.
// (dev1297) [scroll] and [scrollallowed] do the same as [mayscroll].
const _SAL_MAYSCROLL_RE = /^\[\s*(?:may\s*)?scroll(?:\s*allowed)?\s*\]$/i;
// (dev1297) THUMBNAILS ON A DETAILS LINE (Xs preview and the V reader). A
// collapsed <details> whose hidden part holds pictures (an <img>, a link to a
// .jpg/.png/.gif/.webp, or a UIDnnnn of a picture row) shows small copies of
// them side by side at the end of its summary line. They hide while it is open.
const _SAL_IMG_URL_RE = /^https?:\/\/[^\s"'<>]+\.(?:jpe?g|png|gif|webp|avif)(?:[?#][^\s"'<>]*)?$/i;
function _salDetailThumbs(root) {
  const doc = root.ownerDocument || document;
  [...root.querySelectorAll('details')].forEach(det => {
    const sum = [...det.children].find(c => c.tagName === 'SUMMARY');
    if (!sum || sum.querySelector('.sal-dthumbs')) return;
    const urls = [];
    const add = (u) => { if (u && urls.indexOf(u) < 0) urls.push(u); };
    const inBody = (n) => !sum.contains(n);
    det.querySelectorAll('img[src]').forEach(im => { if (inBody(im)) add(im.getAttribute('src')); });
    det.querySelectorAll('a[href]').forEach(a => {
      const h = a.getAttribute('href') || '';
      if (inBody(a) && _SAL_IMG_URL_RE.test(h)) add(h);
    });
    let body = '';
    [...det.childNodes].forEach(n => { if (n !== sum) body += ' ' + (n.textContent || ''); });
    (body.match(/https?:\/\/[^\s"'<>]+/g) || []).forEach(u => { if (_SAL_IMG_URL_RE.test(u)) add(u); });
    if (typeof _salUidRow === 'function') {
      (body.match(/\bUID\s*\d+/gi) || []).forEach(t => {
        const r = _salUidRow(t.replace(/\D/g, ''));
        const l = r && (r.link || '');
        if (l && _SAL_IMG_URL_RE.test(l)) add(l);
      });
    }
    if (!urls.length) return;
    const box = doc.createElement('span');
    box.className = 'sal-dthumbs';
    box.style.cssText = 'display:inline-flex;gap:4px;vertical-align:middle;margin-left:0.6em;flex-wrap:wrap;';
    urls.slice(0, 8).forEach(u => {
      const im = doc.createElement('img');
      im.src = u; im.alt = ''; im.loading = 'lazy';
      im.style.cssText = 'height:56px;width:auto;max-width:110px;object-fit:cover;border-radius:4px;'
        + 'float:none;margin:0;box-shadow:0 1px 4px rgba(0,0,0,0.4);';
      im.onerror = () => im.remove();
      box.appendChild(im);
    });
    sum.appendChild(box);
    const sync = () => { box.style.display = det.open ? 'none' : 'inline-flex'; };
    det.addEventListener('toggle', sync);
    sync();
  });
}
window._salDetailThumbs = _salDetailThumbs;
// (dev1334) RE-WRAP. The dev1294 fit shrank the page as one piece, its width
// too, so a long page became small letters in the middle of the screen with a
// blank strip each side (worst on a phone, whose frame is wide and short). Now
// the page is laid out WIDER by the same factor it is shrunk by, so the lines
// wrap again and the shrunk page still fills the width: the same page fits at
// clearly larger letters. Pictures sized in % of the line do not get smaller
// that way, so the old plain shrink is still worked out and the one that gives
// the LARGER letters wins (never smaller than dev1294).
// Two options a reader can switch on, per device (the Aa card in the V reader,
// localStorage 'sal-reader-opts'):
//   cols   = two columns on a wide page of words only (no picture, video, table)
//   scroll = letters never below _SAL_FIT_MIN_PX; a page that still does not
//            fit scrolls instead (a "more" mark shows while there is more below)
// onFit(info) is called after every fit: { s, px, cols, scrolls }.
const _SAL_FIT_MIN_PX = 13;
function _salReaderOpts() {
  let o = null;
  try { o = JSON.parse(localStorage.getItem('sal-reader-opts') || 'null'); } catch (_) {}
  return { cols: !!(o && o.cols), scroll: !!(o && o.scroll),
           px: (o && +o.px > 0) ? Math.min(40, Math.max(8, Math.round(+o.px))) : 0 };   // (dev1487)
}
function _salReaderOptSet(key, on) {
  const o = _salReaderOpts();
  o[key] = !!on;
  try { localStorage.setItem('sal-reader-opts', JSON.stringify(o)); } catch (_) {}
  return o;
}
window._salReaderOpts = _salReaderOpts;
window._salReaderOptSet = _salReaderOptSet;
// (dev1487) px = THE READER'S OWN LETTER SIZE, 0 = none. Set by the + / − a phone
// has at the right of a text page (the V reader). Kept on the device with the two
// switches. With it, letters are never smaller than px: a page that would be
// shrunk further is set at px and scrolls, and a page whose own letters are
// smaller is set larger (the page's font size, so pictures keep their size).
function _salReaderPxSet(px) {
  const o = _salReaderOpts();
  o.px = px > 0 ? Math.round(px) : 0;
  try { localStorage.setItem('sal-reader-opts', JSON.stringify(o)); } catch (_) {}
  return o;
}
window._salReaderPxSet = _salReaderPxSet;
// (dev1336) THE TEXT CARD, one for the V reader and the Xs preview (Aa in each
// one's top bar opens it). host = the element it is put in: it sits at the top
// right of it, topFn() px down. getCtl() = the fit controller of the page that
// is showing. Open or shut is remembered in window._vpTextCardOpen, so the card
// stays up from page to page and row to row until its ✕ (or Aa again).
function _salTextCard(host, topFn, getCtl) {
  const find = () => host.querySelector(':scope > .sal-textcard');
  const sync = (info) => {
    const c = find();
    if (!c) return;
    const o = _salReaderOpts();
    const set = (sel, on, label) => {
      const b = c.querySelector(sel);
      b.textContent = label + ': ' + (on ? 'on' : 'off');
      b.style.background = on ? '#2563eb' : '#1a2e4a';
      b.style.color = on ? '#fff' : '#9cf';
    };
    set('.sal-tc-cols', o.cols, 'Two columns');
    set('.sal-tc-scroll', o.scroll, 'Long page scrolls');
    const ctl = getCtl();
    const i = info || ((ctl && ctl.info) ? ctl.info() : null);
    c.querySelector('.sal-tc-info').textContent = i
      ? ('letters ' + i.px + ' px' + (i.cols ? ' · 2 columns' : '') + (i.scrolls ? ' · scrolls' : ''))
      : 'this page is kept at full size';
  };
  const hide = () => { const c = find(); if (c) c.remove(); };
  const show = () => {
    if (find()) return;
    const c = document.createElement('div');
    c.className = 'sal-textcard';
    c.style.cssText = 'position:absolute;top:' + topFn() + 'px;right:8px;z-index:65;'
      + 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;max-width:calc(100% - 16px);'
      + 'background:#16233c;border:1px solid #6af;border-radius:8px;padding:6px 8px;'
      + 'font-family:monospace;font-size:13px;color:#cde;box-shadow:0 4px 14px rgba(0,0,0,0.5);'
      + 'user-select:none;-webkit-user-select:none;';
    const bcss = 'border:1px solid #6af;padding:4px 10px;border-radius:4px;cursor:pointer;'
      + 'font-family:monospace;font-size:13px;touch-action:manipulation;';
    c.innerHTML = '<button class="sal-tc-cols" style="' + bcss + '" title="A wide page of words only'
      + ' (no picture, video or table) is set in two columns, where it then shows whole">Two columns</button>'
      + '<button class="sal-tc-scroll" style="' + bcss + '" title="Letters are never made smaller than '
      + _SAL_FIT_MIN_PX + ' px; a page that still does not fit scrolls">Long page scrolls</button>'
      + '<span class="sal-tc-info"></span>'
      + '<button class="sal-tc-x" style="' + bcss + 'background:#1a1a2e;border-color:#888;color:#ccc;"'
      + ' title="Close this card">✕</button>';
    c.addEventListener('pointerdown', e => e.stopPropagation());
    const flip = (key) => {
      _salReaderOptSet(key, !_salReaderOpts()[key]);
      const ctl = getCtl();
      if (ctl && ctl.refit) ctl.refit();
      sync();
    };
    c.querySelector('.sal-tc-cols').addEventListener('click', e => { e.stopPropagation(); flip('cols'); });
    c.querySelector('.sal-tc-scroll').addEventListener('click', e => { e.stopPropagation(); flip('scroll'); });
    c.querySelector('.sal-tc-x').addEventListener('click', e => {
      e.stopPropagation(); window._vpTextCardOpen = false; hide();
    });
    host.appendChild(c);
    sync();
  };
  const toggle = () => {
    window._vpTextCardOpen = !find();
    if (window._vpTextCardOpen) show(); else hide();
  };
  return { show: show, hide: hide, sync: sync, toggle: toggle, el: find };
}
window._salTextCard = _salTextCard;
function _salFitCss(doc) {
  if (doc.getElementById('salFitCss')) return;
  const st = doc.createElement('style');
  st.id = 'salFitCss';
  st.textContent = '.sal-fit.sal-cols{column-count:2;column-gap:2em;}'
    + '.sal-fit.sal-cols :is(h1,h2,h3,h4,h5,h6,summary){break-after:avoid;break-inside:avoid;}'
    + '.sal-fit.sal-cols li{break-inside:avoid;}'
    + '.sal-fit.sal-cols .sal-xall-bar{column-span:all;}'
    + '.sal-more{position:fixed;left:50%;bottom:6px;transform:translateX(-50%);z-index:50;'
    + 'pointer-events:none;font:bold 12px/1 Arial,sans-serif;color:#fff;'
    + 'background:rgba(37,99,235,0.88);padding:5px 12px;border-radius:999px;}';
  (doc.head || doc.documentElement).appendChild(st);
}
function _salSlideFit(root, availFn, onFit) {
  const doc = root.ownerDocument || document;
  const win = doc.defaultView || window;
  let may = false;
  [...root.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,div')].forEach(el => {
    if (el.querySelector('p,h1,h2,h3,h4,h5,h6,li,div,img,video,iframe')) return;
    if (_SAL_MAYSCROLL_RE.test(_salPopLineText(el))) { el.remove(); may = true; }
  });
  if (may) return { destroy: () => {}, refit: () => {}, info: () => null };
  _salFitCss(doc);
  const fs0 = root.style.fontSize;   // (dev1487) the page's own inline size, put back before each fit
  // box = what the page takes up on screen. While the page is laid out wider it
  // clips sideways: the wider layout sticks out of it until the shrink brings it
  // back, and must never give the page a sideways scroll. (Not clipped at other
  // times, so a table wider than the page can still be scrolled to.)
  const box = doc.createElement('div');
  box.className = 'sal-fit-box';
  box.style.cssText = 'display:flow-root;';
  const wrap = doc.createElement('div');
  wrap.className = 'sal-fit';
  wrap.style.cssText = 'display:flow-root;transform-origin:top center;';
  while (root.firstChild) wrap.appendChild(root.firstChild);
  box.appendChild(wrap);
  root.appendChild(box);
  // The "more" mark, only where the page is the whole document (the V reader).
  const isBody = (root === doc.body);
  let more = null;
  const moreSync = () => {
    if (!more) return false;
    const sc = doc.scrollingElement || doc.documentElement;
    const on = (sc.scrollHeight - sc.scrollTop - sc.clientHeight) > 8;
    more.style.display = on ? '' : 'none';
    return on;
  };
  if (isBody) {
    more = doc.createElement('div');
    more.className = 'sal-more';
    more.textContent = '▼ ' + ((typeof window.T === 'function') ? window.T('more') : 'more');
    more.style.display = 'none';
    root.appendChild(more);
    doc.addEventListener('scroll', moreSync, { passive: true });
  }
  let raf = 0, last = null;
  const fit = () => {
    raf = 0;
    const o = _salReaderOpts();
    const a = availFn();
    const st = wrap.style;
    st.transform = ''; st.width = ''; st.marginLeft = ''; st.marginBottom = '';
    box.style.overflowX = '';
    if (isBody) doc.documentElement.style.overflowX = '';
    wrap.classList.remove('sal-cols');
    // (dev1487) The reader's own letter size (see _salReaderPxSet). Read and
    // applied BEFORE the page is measured: a larger font changes its height.
    root.style.fontSize = fs0;
    let base = parseFloat(win.getComputedStyle(root).fontSize) || 16;
    if (o.px > base) { root.style.fontSize = o.px + 'px'; base = o.px; }
    // keep = the size letters are never made smaller than (0 = no such size)
    const keep = o.px || (o.scroll ? _SAL_FIT_MIN_PX : 0);
    const w0 = wrap.offsetWidth;
    const h0 = wrap.offsetHeight;
    const floor = keep ? Math.min(1, Math.max(0.3, keep / base)) : 0.3;
    // Laid out wider by 1/x, then shrunk by x. In % of the room it has, so a
    // scrollbar coming or going cannot leave it too wide; -1 px so rounding
    // never pokes out of the side.
    const at = (x) => {
      st.width = 'calc(' + (100 / x).toFixed(3) + '% - 1px)';
      return wrap.offsetHeight;
    };
    // The size for the page as it is laid out now (one column or two); hNat =
    // its height at full size. fits = it all shows at that size.
    const plan = (hNat) => {
      if (!(hNat > 0 && a > 0 && w0 > 0 && hNat > a)) return { s: 1, wide: false, fits: true };
      const sOld = (a / hNat >= floor) ? a / hNat : 0;   // the page as it is, smaller (dev1294)
      let sNew = 0;
      if (floor * at(floor) <= a) {
        let lo = floor, hi = 1;
        for (let i = 0; i < 8; i++) {
          const mid = (lo + hi) / 2;
          if (mid * at(mid) <= a) lo = mid; else hi = mid;
        }
        sNew = lo;
      }
      if (sNew > 0 && sNew >= sOld) return { s: sNew, wide: true, fits: true };
      if (sOld > 0) return { s: sOld, wide: false, fits: true };
      return { s: floor, wide: !!keep, fits: false };   // not at the smallest size either: it scrolls
    };
    let cols = false, p = null;
    if (o.cols && a > 0 && w0 >= 560 && h0 > a * 0.6
        && !wrap.querySelector('video,iframe,table')
        && ![...wrap.querySelectorAll('img')].some(im => !im.closest('.sal-dthumbs'))) {
      wrap.classList.add('sal-cols');
      p = plan(wrap.offsetHeight);
      // (dev1336) A page that scrolls is read straight down, so it stays one
      // column: two columns only where the page then shows whole.
      if (p.fits || !keep) cols = true;
      else { wrap.classList.remove('sal-cols'); st.width = ''; p = null; }
    }
    if (!p) p = plan(h0);
    let s = p.s;
    if (s < 1 || !p.fits) {
      const wide = p.wide;
      s = Math.floor(s * 1000) / 1000;
      let h;
      if (wide) {
        h = at(s);
        // centred: half of what it is wider than its room, to the left
        st.marginLeft = 'calc(' + ((1 - 1 / s) * 50).toFixed(3) + '% + 0.5px)';
        box.style.overflowX = 'clip';
        // (dev1336) ...and the page itself cannot be pushed sideways by a
        // finger, whatever a browser makes of the clip: a page that scrolls
        // sideways is one the swipe does not turn (the reader's _scrollsX).
        if (isBody) doc.documentElement.style.overflowX = 'hidden';
      } else {
        st.width = '';
        h = wrap.offsetHeight;
      }
      st.transform = 'scale(' + s + ')';
      st.marginBottom = (-(1 - s) * h).toFixed(1) + 'px';
    }
    last = { s: s, px: Math.round(base * s), cols: cols, scrolls: moreSync() };
    if (typeof onFit === 'function') { try { onFit(last); } catch (_) {} }
  };
  const later = () => { if (!raf) raf = win.requestAnimationFrame(fit); };
  let ro = null;
  try { ro = new win.ResizeObserver(later); ro.observe(wrap); } catch (_) {}
  win.addEventListener('resize', later);
  fit();
  return {
    refit: () => { if (raf) { win.cancelAnimationFrame(raf); raf = 0; } fit(); },
    info: () => last,
    destroy: () => {
      if (ro) ro.disconnect();
      win.removeEventListener('resize', later);
      if (isBody) doc.removeEventListener('scroll', moreSync);
      if (raf) win.cancelAnimationFrame(raf);
      root.style.fontSize = fs0;   // (dev1487)
    }
  };
}
window._salSlideFit = _salSlideFit;
// (dev1519) SRS PAIRS, with FSRS. dev1489 built this as "Anki mode"; Phil,
// 2027-01-01: "slam.com flashcards: planned switch of pages 3 and on to
// flashcard format. My idea is to present heading/hidden as two sides of
// flashcards; let the users go through either the Xs or Flashcard format and
// choose which they want to work on. chosen pairs are promoted to Anki status
// and act like anki decks. Saved as cookies on slam.com, long term storage for
// registered users a longterm (not now) option." "instead of Anki, Make tab
// 'SRS pairs'. anki is just one SRS. Want to build in FSRS." "As user goes
// through Xs (expanded) or cards, need check boxes choose 'Add to my SRS'.
// Leave in the other rating system for now, but this will probably supplant
// it. The little 'A' box will become 'F' (for flashcard) box." "Check boxes
// along R side of expanded pairs (in Xs) and flashcards; also hotkey 's' to
// select active row or card." "Xs active means clicked or mouse over it."
//
// A PAIR = a line of a reader page that opens, with what it hides: the heading
// is one side of a flashcard, the hidden part the other. The viewer meets the
// pairs in either format, the ordinary page (Xs) or one card at a time (the
// green F in the page's bar changes between them), and ticks "Add to my SRS"
// on the ones to learn. Only a ticked pair is an SRS pair: it is listed under
// "SRS pairs" on the main screen, grouped by the card it came from (a deck),
// and it comes back for review on the days FSRS works out.
// THE OTHER RATING SYSTEM (dev1489: the buttons 0 to 10 and the three answers
// under a card) is left in for now, as he said. It is kept with the card
// ("marks" below) and shown again; it no longer lists or schedules anything.
//
// window.salSrs is the whole of it apart from the reader's own page code
// (gridOpenFullscreen, the sectioned text branch) and the menu's tab (boot.js):
//   cardsFrom(html, row)      the pairs of one reader page
//   markPage(doc, html, row)  the check boxes of the ordinary page
//   css(), pickCss()          the CSS of the card page / of those check boxes
//   mount(doc, opts)          the card page itself, built in the reader's frame
//   reviewRow(mode, deck)     a made-up row the reader opens as a review
//   renderTab(host, api)      the list under SRS pairs on the main screen
//   fmt(), setFmt(v)          the format the viewer chose: 'c' cards, 'p' page
//
// WHERE IT IS KEPT: this browser's own storage on this device (localStorage
// 'sal-srs'), for anyone, with no sign-in. Nothing is sent anywhere. It does
// for the viewer what he meant by cookies, but it is not a cookie: a cookie
// holds 4 KB and travels to the server with every request. Keeping the pairs
// for a signed-in viewer on the site's server is NOT built (his "not now").
// ?srsday=N in the address looks N days ahead (for trying the days out).
(function () {
  const KEY = 'sal-srs', OLD_KEY = 'sal-anki';
  const DAY = 86400000;
  let memOnly = false, mem = null, told = false, shift = 0, fmtMem;
  try {
    const qs = new URLSearchParams(location.search);
    const n = parseInt(qs.get('srsday') != null ? qs.get('srsday') : qs.get('ankiday'), 10);
    if (isFinite(n)) shift = n;
  } catch (_) {}
  // the day, as a whole number (the viewer's own midnight starts a new one)
  const today = () => {
    const d = new Date();
    return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / DAY) + shift;
  };
  const esc = (s) => String(s == null ? '' : s).replace(/[<>&"]/g,
    c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const say = (m, ms) => { if (typeof window.toast === 'function') window.toast(m, ms || 1500); };
  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  // a div that loads nothing while it is parsed (core.js _salInertDiv)
  const inert = () => (typeof window._salInertDiv === 'function') ? window._salInertDiv()
    : document.implementation.createHTMLDocument('').createElement('div');
  const hash = (s) => {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  };

  // ── FSRS ────────────────────────────────────────────────────────────────
  // The Free Spaced Repetition Scheduler, version 6 (open-spaced-repetition,
  // MIT licence). The formulas and the 21 default weights are those of its
  // reference scheduler (py-fsrs, fsrs/scheduler.py), read on 2027-01-01 and
  // checked against that project's own test values.
  // It keeps two numbers for a pair: st = stability, the gap in days after
  // which the pair is recalled 9 times in 10, and d = difficulty, 1 to 10.
  // An answer is 1 Again (forgot it), 2 Hard, 3 Good, 4 Easy.
  // Used here in whole days and with no learning steps (FSRS's own case for a
  // scheduler that has none): every answer gives a day, at least one day on,
  // because a viewer of the site does not wait ten minutes for a card to come
  // round. A second answer on the same day goes through FSRS's same-day
  // formula. No random "fuzz" on the gap, so the day a button shows is the day
  // the pair comes back. RETAIN = how surely a pair should still be known when
  // it comes back (FSRS's default, 9 in 10).
  const W = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796,
             1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542];
  const RETAIN = 0.9, MAX_IV = 36500, S_MIN = 0.001;
  const DECAY = -W[20], FACTOR = Math.pow(0.9, 1 / DECAY) - 1;
  const clampD = (d) => Math.min(10, Math.max(1, d));
  const d0 = (g, clamp) => { const d = W[4] - Math.exp(W[5] * (g - 1)) + 1; return clamp ? clampD(d) : d; };
  // how likely the pair is still known, so many days after its last review
  const retr = (st, days) => Math.pow(1 + FACTOR * Math.max(0, days) / st, DECAY);
  const ivOf = (st) => Math.min(MAX_IV, Math.max(1,
    Math.round(st / FACTOR * (Math.pow(RETAIN, 1 / DECAY) - 1))));
  const nextD = (d, g) => clampD(W[7] * d0(4, false)
    + (1 - W[7]) * (d + (10 - d) * (-W[6] * (g - 3)) / 9));
  const sameDayS = (st, g) => {
    let inc = Math.exp(W[17] * (g - 3 + W[18])) * Math.pow(st, -W[19]);
    if (g >= 2) inc = Math.max(inc, 1);
    return st * inc;
  };
  const forgetS = (d, st, r) => Math.min(
    W[11] * Math.pow(d, -W[12]) * (Math.pow(st + 1, W[13]) - 1) * Math.exp((1 - r) * W[14]),
    st / Math.exp(W[17] * W[18]));
  const recallS = (d, st, r, g) => st * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(st, -W[9])
    * (Math.exp((1 - r) * W[10]) - 1) * (g === 2 ? W[15] : 1) * (g === 4 ? W[16] : 1));
  // One review. p = the pair as it is ({ d, st, la }; no st = never reviewed),
  // g = the answer, t = the day. Returns what it becomes: { d, st, iv }, iv =
  // the days until it comes back.
  const fsrsNext = (p, g, t) => {
    let d, st;
    if (!(p.st > 0) || !(p.d > 0)) {
      st = W[g - 1];
      d = d0(g, true);
    } else {
      const days = Math.max(0, t - (p.la != null ? p.la : t));
      if (days < 1) st = sameDayS(p.st, g);
      else {
        const r = retr(p.st, days);
        st = g === 1 ? forgetS(p.d, p.st, r) : recallS(p.d, p.st, r, g);
      }
      d = nextD(p.d, g);
    }
    st = Math.max(S_MIN, st);
    return { d: d, st: st, iv: ivOf(st) };
  };

  // ── the store ───────────────────────────────────────────────────────────
  // { v: 1, fmt: 'c' | 'p' (the format the viewer chose, when they chose one),
  //   pairs: { '<UID>:<hash of the heading>': {       ticked "Add to my SRS"
  //     u UID, t the row's title (its deck), s the page's heading,
  //     f the heading (HTML), b the hidden side (HTML), add when ticked (ms),
  //     off 1 = unticked again after reviews (its days are kept for a new tick),
  //     d, st  FSRS difficulty and stability (none = new, never reviewed),
  //     la day of the last review, iv the gap it was given, due the day it
  //     comes back (a new pair: the day it was ticked), n reviews so far,
  //     lp how often it was forgotten, log [[day, answer], ...] the last 60 } },
  //   marks: { key: { w wanted 0-10, g last of the three answers (2 well,
  //     1 some, 0 not) } }                            the other rating system
  // }
  // A browser that refuses storage (private mode, blocked) keeps it in memory
  // until the page is closed, and the viewer is told so.
  const blank = () => ({ v: 1, pairs: {}, marks: {} });
  const load = () => {
    if (memOnly) return mem || (mem = blank());
    let o = null, raw = null;
    try { raw = localStorage.getItem(KEY); o = JSON.parse(raw || 'null'); } catch (_) {}
    if (!isObj(o)) {
      o = blank();
      // The answers given under dev1489 ('sal-anki') come along as marks, so a
      // card still shows them. None of them is a chosen pair.
      if (raw == null) {
        try {
          const old = JSON.parse(localStorage.getItem(OLD_KEY) || 'null');
          if (isObj(old) && isObj(old.cards)) {
            Object.keys(old.cards).forEach(k => {
              const c = old.cards[k];
              if (!isObj(c)) return;
              const m = { w: (c.w >= 0 && c.w <= 10) ? c.w : 5 };
              if (c.n > 0 && c.g >= 0 && c.g <= 2) m.g = c.g;
              o.marks[k] = m;
            });
          }
        } catch (_) {}
      }
    }
    if (!isObj(o.pairs)) o.pairs = {};
    if (!isObj(o.marks)) o.marks = {};
    return o;
  };
  const save = (o) => {
    if (!memOnly) {
      try { localStorage.setItem(KEY, JSON.stringify(o)); return; } catch (_) { memOnly = true; }
    }
    mem = o;
  };
  // the format the viewer chose: 'c' = flashcards, 'p' = the page, '' = not
  // chosen yet (the reader then decides by the page). visitOnly = not kept.
  const fmt = () => {
    if (fmtMem === undefined) { const f = load().fmt; fmtMem = (f === 'c' || f === 'p') ? f : ''; }
    return fmtMem;
  };
  const setFmt = (v, visitOnly) => {
    fmtMem = (v === 'c' || v === 'p') ? v : '';
    if (visitOnly) return;
    const o = load();
    if (fmtMem) o.fmt = fmtMem; else delete o.fmt;
    save(o);
  };
  // What is kept is shown again later, outside the page it came from: nothing
  // that runs or frames another page goes into the store or comes out of it.
  const cleanHtml = (html) => {
    const d = inert();
    d.innerHTML = String(html || '');
    d.querySelectorAll('script,style,iframe,object,embed,link,meta,base,form,.te-cut,.sal-dthumbs,.sal-pick')
      .forEach(n => n.remove());
    d.querySelectorAll('*').forEach(n => {
      [...n.attributes].forEach(a => {
        const nm = a.name.toLowerCase();
        if (nm.indexOf('on') === 0
            || ((nm === 'href' || nm === 'src' || nm === 'xlink:href')
                && /^\s*(javascript:|data:text\/html)/i.test(a.value))) n.removeAttribute(a.name);
      });
    });
    return d.innerHTML;
  };
  const dueLabel = (dd) => {
    const n = dd - today();
    if (n <= 0) return 'today';
    if (n === 1) return 'tomorrow';
    if (n < 14) return 'in ' + n + ' days';
    const d = new Date();
    d.setDate(d.getDate() + n);
    try { return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: n > 300 ? 'numeric' : undefined }); }
    catch (_) { return d.toDateString(); }
  };
  const gapLabel = (n) => {
    if (n < 2) return '1 day';
    if (n < 31) return n + ' days';
    if (n < 365) { const m = Math.round(n / 30.4 * 10) / 10; return m + (m === 1 ? ' month' : ' months'); }
    const y = Math.round(n / 365 * 10) / 10;
    return y + (y === 1 ? ' year' : ' years');
  };
  const r4 = (x) => Math.round(x * 1e4) / 1e4;
  // the pair of a key, when it is ticked
  const pairOf = (key) => { const p = load().pairs[key]; return (p && !p.off) ? p : null; };
  const has = (key) => !!pairOf(key);
  // TICK: the pair is an SRS pair from now on, ready for its first review. A
  // pair that was unticked after reviews gets its days back.
  const pick = (card) => {
    const o = load();
    let p = o.pairs[card.key];
    if (!p) p = o.pairs[card.key] = { add: Date.now(), n: 0, due: today() };
    delete p.off;
    if (!(p.due >= 0)) p.due = today();
    if (!card.kept) {
      p.u = card.u; p.t = card.t; p.s = card.s;
      p.f = cleanHtml(card.f); p.b = cleanHtml(card.b);
    }
    save(o);
    return p;
  };
  // UNTICK: off the list. One that was reviewed keeps its days, out of sight,
  // so a slip of the finger does not lose them.
  const unpick = (key) => {
    const o = load(), p = o.pairs[key];
    if (!p) return;
    if (p.n > 0) p.off = 1; else delete o.pairs[key];
    save(o);
  };
  // a ticked pair whose page is seen again: what it says is brought up to date
  const touch = (cards) => {
    const o = load();
    let ch = false;
    cards.forEach(c => {
      const p = o.pairs[c.key];
      if (!p || c.kept) return;
      const f = cleanHtml(c.f), b = cleanHtml(c.b);
      if (p.f !== f || p.b !== b || p.t !== c.t || p.s !== c.s) {
        p.u = c.u; p.t = c.t; p.s = c.s; p.f = f; p.b = b;
        ch = true;
      }
    });
    if (ch) save(o);
  };
  // AN ANSWER AT A REVIEW: FSRS gives the pair its new numbers and its day
  const rate = (key, g) => {
    const o = load(), p = o.pairs[key];
    if (!p || !(g >= 1 && g <= 4)) return null;
    const t = today(), nx = fsrsNext(p, g, t);
    if (p.st > 0 && g === 1) p.lp = (p.lp || 0) + 1;
    p.d = r4(nx.d); p.st = r4(nx.st); p.iv = nx.iv;
    p.la = t; p.due = t + nx.iv; p.n = (p.n || 0) + 1;
    if (!Array.isArray(p.log)) p.log = [];
    p.log.push([t, g]);
    if (p.log.length > 60) p.log.splice(0, p.log.length - 60);
    save(o);
    return p;
  };
  // the gap each of the four answers would give now, Again first
  const preview = (key) => {
    const p = load().pairs[key] || {}, t = today();
    return [1, 2, 3, 4].map(g => fsrsNext(p, g, t).iv);
  };
  const clear = () => { const o = load(); o.pairs = {}; save(o); };
  const all = () => {
    const o = load(), t = today();
    return Object.keys(o.pairs).filter(k => isObj(o.pairs[k]) && !o.pairs[k].off)
      .map(k => Object.assign({ key: k }, o.pairs[k], { due: o.pairs[k].due >= 0 ? o.pairs[k].due : t }));
  };
  // kept = ticked pairs; due = of those, to review today; fresh = never reviewed
  const counts = () => {
    const t = today();
    let kept = 0, due = 0, fresh = 0, next = null;
    all().forEach(c => {
      kept++;
      if (!c.n) fresh++;
      if (c.due <= t) due++;
      else if (next == null || c.due < next) next = c.due;
    });
    return { kept: kept, due: due, fresh: fresh, next: next };
  };
  // the other rating system (dev1489): kept with the card, nothing more
  const markOf = (key) => load().marks[key] || null;
  const setMark = (key, name, val) => {
    const o = load(), m = o.marks[key] || (o.marks[key] = { w: 5 });
    m[name] = val;
    save(o);
  };
  // true = it said where the pairs are kept (once a visit), so the caller's
  // own short note is not needed
  const toldOnce = () => {
    if (told) return false;
    told = true;
    say(memOnly ? 'This browser does not let the site keep it: your SRS pairs last until this page is closed'
                : 'Added. Your SRS pairs are kept on this device and listed under SRS pairs on the main screen', 3600);
    return true;
  };

  // ── the pairs of one reader page ────────────────────────────────────────
  // One pair for each collapsed line that is not inside another one: its
  // summary is the heading, what it hides is the other side. Left out: hidden
  // review notes (te-cut), a line with nothing under it, and the list of
  // sources. walk() reads an inert copy and the live page the same way, so
  // the check boxes of the page land on the same pairs as the cards.
  const SKIP = /^(sources?|references?|credits?|fuentes?|referencias?)$/i;
  const walk = (root) => {
    const out = [];
    [...root.querySelectorAll('details')].forEach(d => {
      if (d.closest('.te-cut')) return;
      if (d.parentElement && d.parentElement.closest('details')) return;
      const sum = [...d.children].find(c => c.tagName === 'SUMMARY');
      if (!sum) return;
      const sc = sum.cloneNode(true);
      sc.querySelectorAll('.te-cut,.sal-pick,.sal-dthumbs').forEach(n => n.remove());
      const st = sc.textContent.replace(/\s+/g, ' ').trim();
      if (!st || SKIP.test(st)) return;
      const body = d.cloneNode(true);
      const bs = [...body.children].find(c => c.tagName === 'SUMMARY');
      if (bs) bs.remove();
      body.querySelectorAll('.te-cut').forEach(n => n.remove());
      if (!body.textContent.trim() && !body.querySelector('img,video,audio,iframe,table')) return;
      out.push({ det: d, sum: sum, st: st, f: sc.innerHTML, b: body.innerHTML });
    });
    return out;
  };
  const uidOf = (row) => (row && row.UID != null && row.UID !== '') ? String(row.UID) : 'x';
  const keysOf = (list, row) => {
    const uid = uidOf(row), seen = {};
    return list.map(it => {
      let key = uid + ':' + hash(it.st.toLowerCase());
      if (seen[key]) key += '~' + (++seen[key]); else seen[key] = 1;
      return key;
    });
  };
  function cardsFrom(html, row) {
    const host = inert();
    host.innerHTML = String(html || '');
    host.querySelectorAll('.te-cut').forEach(n => n.remove());
    const title = String((row && row.VidTitle) || '').replace(/\s+/g, ' ').trim();
    const hd = [...host.querySelectorAll('h1,h2,h3,h4,h5,h6')].find(h => !h.closest('details'));
    const sect = hd ? hd.textContent.replace(/\s+/g, ' ').trim() : '';
    const list = walk(host), keys = keysOf(list, row), uid = uidOf(row);
    return list.map((it, i) => ({ key: keys[i], u: uid, t: title, s: sect, f: it.f, b: it.b }));
  }

  // ── the check boxes of the ordinary page ────────────────────────────────
  // Each line of the page that is a pair gets a check box "Add to my SRS" at
  // the right of its heading. It shows while the line is open (Phil: "along R
  // side of expanded pairs"); a ticked one shows on a closed line as well, so
  // the viewer sees what is chosen. A tap on it ticks or unticks and does not
  // open or close the line.
  // THE S KEY acts on the line the mouse is over, or else the line last
  // clicked (Phil: "Xs active means clicked or mouse over it"); that line's
  // box has a blue ring. Returns { key() } for the reader's S key, or null
  // when the page has no pairs (or is not the page the pairs were read from).
  function pickCss() {
    return '.sal-pick{display:none;float:right;align-items:center;gap:0.4em;margin:0 0 0.15em 0.9em;'
      + 'padding:0.3em 0.45em;font:normal 0.62em/1.2 Arial,sans-serif;color:#334155;background:#fff;'
      + 'border-radius:5px;cursor:pointer;text-shadow:none;letter-spacing:normal;white-space:nowrap;'
      + 'touch-action:manipulation;user-select:none;-webkit-user-select:none;}'
      + 'details[open]>summary>.sal-pick,.sal-pick.on{display:inline-flex;}'
      + '.sal-pick-b{flex:none;width:1.35em;height:1.35em;box-sizing:border-box;border:2px solid #15803d;'
      + 'border-radius:3px;background:#fff;color:#fff;display:inline-flex;align-items:center;'
      + 'justify-content:center;font-weight:bold;line-height:1;}'
      + '.sal-pick.on .sal-pick-b{background:#15803d;}'
      + '.sal-pick.on .sal-pick-b::after{content:"\\2713";}'
      + '.sal-pick.act{box-shadow:0 0 0 2px #60a5fa;}';
  }
  function markPage(doc, html, row) {
    const cards = cardsFrom(html, row);
    if (!cards.length || !doc || !doc.body) return null;
    const live = walk(doc.body), keys = keysOf(live, row);
    if (live.length !== cards.length || keys.some((k, i) => k !== cards[i].key)) return null;
    touch(cards);
    const dets = live.map(it => it.det), boxes = [];
    live.forEach((it, i) => {
      const b = doc.createElement('span');
      b.className = 'sal-pick';
      b.setAttribute('role', 'checkbox');
      b.setAttribute('data-k', cards[i].key);
      b.title = 'Add this pair to my SRS pairs (key S with the mouse on the line)';
      b.innerHTML = '<span class="sal-pick-b"></span><span>Add to my SRS</span>';
      // first in the line: a box floated right then sits on the heading's first line
      it.sum.insertBefore(b, it.sum.firstChild);
      boxes.push(b);
    });
    let hov = null, last = null;
    const active = () => (hov && hov.isConnected) ? hov : ((last && last.isConnected) ? last : null);
    const paint = () => {
      const act = active();
      boxes.forEach((b, i) => {
        const on = has(cards[i].key);
        b.classList.toggle('on', on);
        b.classList.toggle('act', dets[i] === act);
        b.setAttribute('aria-checked', on ? 'true' : 'false');
      });
    };
    // the pair line an event is on: the outermost one around its target
    const lineOf = (t) => {
      let d = (t && t.closest) ? t.closest('details') : null, hit = null;
      while (d) {
        if (dets.indexOf(d) >= 0) hit = d;
        d = d.parentElement ? d.parentElement.closest('details') : null;
      }
      return hit;
    };
    const toggle = (det) => {
      const i = dets.indexOf(det);
      if (i < 0) return;
      if (has(cards[i].key)) { unpick(cards[i].key); say('Taken off your SRS pairs', 1100); }
      else { pick(cards[i]); if (!toldOnce()) say('Added to your SRS pairs', 1100); }
      paint();
    };
    doc.addEventListener('click', (ev) => {
      const t = ev.target, det = lineOf(t);
      if (det && det !== last) { last = det; paint(); }
      if (!t || !t.closest || !t.closest('.sal-pick')) return;
      ev.preventDefault(); ev.stopPropagation();   // the line itself stays as it is
      if (det) toggle(det);
    }, true);
    doc.addEventListener('mouseover', (ev) => {
      const det = lineOf(ev.target);
      if (det !== hov) { hov = det; paint(); }
    }, true);
    doc.documentElement.addEventListener('mouseleave', () => { if (hov) { hov = null; paint(); } });
    paint();
    return {
      key: () => {
        const det = active();
        if (!det) { say('Put the mouse on a line, or click one, then press S', 2200); return true; }
        toggle(det);
        return true;
      }
    };
  }

  // ── the card page ───────────────────────────────────────────────────────
  // Sizes are in em, so the reader's own letter size (the + and − a phone has)
  // moves the whole page. 62 px at the sides keeps it clear of the floating
  // ‹ › ✕. A short card fills the screen with the buttons at the foot, where
  // they stay from card to card; a long one makes the page longer, and the
  // reader's drag moves it.
  function css() {
    return 'body.ak-body{max-width:none;margin:0;padding:10px 62px;min-height:100vh;'
      + 'box-sizing:border-box;display:flex;flex-direction:column;background:#fff;color:#111;}'
      + '.ak{display:flex;flex-direction:column;gap:0.55em;width:100%;max-width:46em;margin:auto;'
      + 'min-height:min(calc(100vh - 20px), 26em);}'
      + '.ak-top{display:flex;align-items:center;gap:0.6em;font-size:0.8em;color:#475569;}'
      + '.ak-rev{flex:none;font-weight:bold;color:#15803d;}'
      + '.ak-ctx{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
      + '.ak-n{flex:none;font-weight:bold;}'
      + '.ak-row{flex:1 1 auto;display:flex;align-items:stretch;gap:0.6em;min-height:4.2em;min-width:0;}'
      + '.ak-card{flex:1 1 auto;display:flex;flex-direction:column;justify-content:center;'
      + 'border:1px solid #c5d3e6;border-radius:12px;background:#f5f8fc;padding:0.7em 1em;'
      + 'cursor:pointer;overflow-wrap:anywhere;min-width:0;}'
      + '.ak-front{font-size:1.3em;font-weight:bold;color:#1d4ed8;text-align:center;line-height:1.3;}'
      + '.ak-turn{text-align:center;font-size:0.8em;color:#64748b;margin-top:0.7em;}'
      + '.ak-back{display:none;border-top:1px solid #c5d3e6;margin-top:0.6em;padding-top:0.5em;}'
      + '.ak-open .ak-back{display:block;}.ak-open .ak-turn{display:none;}'
      + '.ak-back p{margin:0.3em 0;}'
      + '.ak-back h1,.ak-back h2,.ak-back h3,.ak-back h4,.ak-back h5,.ak-back h6{font-size:1em;margin:0 0 0.3em;color:#334155;}'
      + '.ak-back img,.ak-back video{max-width:100%;max-height:50vh;height:auto;}'
      // the check box "Add to my SRS", along the right side of the card
      + '.ak-pk{flex:none;width:6.4em;display:flex;flex-direction:column;align-items:center;'
      + 'justify-content:center;gap:0.4em;border:1px solid #c5d3e6;border-radius:12px;background:#fff;'
      + 'color:#334155;padding:0.4em 0.3em;font:bold 0.72em/1.2 Arial,sans-serif;text-align:center;'
      + 'cursor:pointer;touch-action:manipulation;user-select:none;-webkit-user-select:none;}'
      + '.ak-box{width:1.9em;height:1.9em;box-sizing:border-box;border:2px solid #15803d;border-radius:4px;'
      + 'background:#fff;color:#fff;display:flex;align-items:center;justify-content:center;'
      + 'font-size:1.25em;line-height:1;}'
      + '.ak-pk.on{background:#ecfdf3;border-color:#15803d;color:#166534;}'
      + '.ak-pk.on .ak-box{background:#15803d;}'
      + '.ak-pk.on .ak-box::after{content:"\\2713";}'
      + '.ak-want{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:0.3em 0.7em;}'
      + '.ak-lab{font-size:0.8em;color:#475569;}'
      + '.ak-dots{display:flex;flex-wrap:wrap;gap:0.3em;justify-content:center;}'
      + '.ak-dots button{width:2.1em;height:2.1em;min-width:30px;min-height:30px;border-radius:50%;'
      + 'border:1.5px solid #64748b;background:#fff;color:#1e293b;font:bold 0.85em/1 Arial,sans-serif;'
      + 'padding:0;cursor:pointer;touch-action:manipulation;user-select:none;-webkit-user-select:none;}'
      + '.ak-dots button.on{background:#15803d;border-color:#15803d;color:#fff;}'
      + '.ak-ans,.ak-ans4{display:flex;gap:0.5em;justify-content:center;flex-wrap:wrap;}'
      + '.ak-ans button,.ak-ans4 button{flex:1 1 9em;max-width:16em;padding:0.6em 0.5em;border-radius:10px;border:0;'
      + 'color:#fff;font:bold 0.9em/1.15 Arial,sans-serif;cursor:pointer;touch-action:manipulation;'
      + 'user-select:none;-webkit-user-select:none;}'
      + '.ak-ans button[data-g="2"]{background:#15803d;}'
      + '.ak-ans button[data-g="1"]{background:#b45309;}'
      + '.ak-ans button[data-g="0"]{background:#b91c1c;}'
      + '.ak-ans button.was{box-shadow:0 0 0 3px #fff,0 0 0 6px #0f172a;}'
      // a review: "Show the other side", then the four FSRS answers, each with its gap
      + '.ak-ans4{display:none;}.ak-turned .ak-ans4{display:flex;}'
      + '.ak-ans4 button{flex:1 1 5em;max-width:11em;padding:0.5em 0.3em;display:flex;flex-direction:column;'
      + 'align-items:center;gap:0.2em;}'
      + '.ak-ans4 button i{font:normal 0.82em/1 Arial,sans-serif;opacity:0.95;}'
      + '.ak-ans4 button[data-g="1"]{background:#b91c1c;}'
      + '.ak-ans4 button[data-g="2"]{background:#b45309;}'
      + '.ak-ans4 button[data-g="3"]{background:#15803d;}'
      + '.ak-ans4 button[data-g="4"]{background:#1d4ed8;}'
      + '.ak-show{display:flex;justify-content:center;}.ak-turned .ak-show{display:none;}'
      + '.ak-note{text-align:center;font-size:0.75em;color:#64748b;min-height:1.2em;}'
      + '.ak-done{display:none;flex:1 1 auto;flex-direction:column;align-items:center;justify-content:center;'
      + 'gap:0.6em;text-align:center;}'
      + '.ak-done-h{font-size:1.5em;font-weight:bold;color:#15803d;}'
      + '.ak-close,.ak-show button{padding:0.6em 1.4em;border-radius:10px;border:0;background:#1d4ed8;'
      + 'color:#fff;font:bold 1em/1.15 Arial,sans-serif;cursor:pointer;touch-action:manipulation;}'
      + '.ak-close{margin-top:0.6em;}'
      + '.ak-fin .ak-row,.ak-fin .ak-want,.ak-fin .ak-ans,.ak-fin .ak-ans4,.ak-fin .ak-show,.ak-fin .ak-note,'
      + '.ak-fin .ak-ctx,.ak-fin .ak-n{display:none;}'
      + '.ak-fin .ak-done{display:flex;}'
      + '@media (max-height:500px){body.ak-body{padding:6px 62px;}.ak{gap:0.35em;min-height:calc(100vh - 12px);}'
      + '.ak-card{padding:0.45em 0.8em;}.ak-turn{margin-top:0.4em;}.ak-row{min-height:3.4em;}}';
  }
  const GRADES = ['Again', 'Hard', 'Good', 'Easy'];
  // opts: cards, start ('last' = open on the last card), review (a review of
  // SRS pairs, not a page), onShow(i, n) (i = -1 on the closing panel), next()
  // = go on after an answer, off() = the F was tapped, close() = Back to the
  // list. Returns { step(dir), fit, key() }: step is true when it took the
  // move itself (another card of this page), false = the reader turns the
  // page; key = the S key (tick or untick the card that is up).
  // A PAGE'S CARDS: the card, the check box "Add to my SRS" at its right, and
  // under it the other rating system (0 to 10, the three answers).
  // A REVIEW: the heading alone; the card is turned (a tap, or Show the other
  // side), then one of Again / Hard / Good / Easy, each with the gap FSRS
  // would give. A pair answered Again comes round once more in the same
  // review, twice at most.
  function mount(doc, opts) {
    const cards = (opts.cards || []).slice();
    const review = !!opts.review;
    const body = doc.body, win = doc.defaultView;
    body.classList.add('ak-body');
    // never a sideways scroll: a page that scrolls sideways is one the
    // reader's swipe does not turn (its _scrollsX), as _salSlideFit notes
    try { doc.documentElement.style.overflowX = 'hidden'; } catch (_) {}
    const root = doc.createElement('div');
    root.className = 'ak' + (review ? ' ak-rv' : '');
    let h = '<div class="ak-top">'
      + (review ? '<span class="ak-rev">SRS review</span>'
                : '<span class="sal-v2 on" title="Flashcard format is on. Tap for the ordinary page">F</span>')
      + '<span class="ak-ctx"></span><span class="ak-n"></span></div>'
      + '<div class="ak-row"><div class="ak-card"><div class="ak-front"></div>'
      +   '<div class="ak-turn">tap the card for the other side</div>'
      +   '<div class="ak-back"></div></div>'
      + (review ? '' : '<button type="button" class="ak-pk" role="checkbox" aria-checked="false"'
          + ' title="Add this pair to my SRS pairs (key S)"><span class="ak-box"></span>'
          + '<span>Add to my SRS</span></button>')
      + '</div>';
    if (review) {
      h += '<div class="ak-show"><button type="button">Show the other side</button></div><div class="ak-ans4">';
      GRADES.forEach((nm, k) => {
        h += '<button type="button" data-g="' + (k + 1) + '"><b>' + nm + '</b><i></i></button>';
      });
      h += '</div>';
    } else {
      let dots = '';
      for (let w = 0; w <= 10; w++) dots += '<button type="button" data-w="' + w + '">' + w + '</button>';
      h += '<div class="ak-want"><span class="ak-lab" title="How much you want to remember it. It is kept'
        + ' with the card; only the check box adds a pair to your SRS pairs.">Want to remember:</span>'
        + '<span class="ak-dots">' + dots + '</span></div>'
        + '<div class="ak-ans">'
        +   '<button type="button" data-g="2">I already know this well</button>'
        +   '<button type="button" data-g="1">I know this some</button>'
        +   '<button type="button" data-g="0">I didn\'t know this</button></div>';
    }
    h += '<div class="ak-note"></div><div class="ak-done"></div>';
    root.innerHTML = h;
    body.appendChild(root);
    const q = (s) => root.querySelector(s);
    let i = 0, busy = false, done = false, turned = false;
    const tally = [0, 0, 0, 0, 0];
    if (!review) touch(cards);
    const paint = () => {
      const card = cards[i], p = pairOf(card.key);
      if (review) {
        const iv = preview(card.key);
        root.querySelectorAll('.ak-ans4 button').forEach(b => {
          b.querySelector('i').textContent = gapLabel(iv[+b.dataset.g - 1]);
        });
        q('.ak-note').textContent = (p && p.n)
          ? 'Reviewed ' + p.n + (p.n === 1 ? ' time' : ' times') + ' so far' : 'A new pair: its first review';
        return;
      }
      const m = markOf(card.key), w = m ? m.w : 5;
      root.querySelectorAll('.ak-dots button').forEach(b => b.classList.toggle('on', +b.dataset.w === w));
      root.querySelectorAll('.ak-ans button').forEach(b =>
        b.classList.toggle('was', !!m && m.g != null && +b.dataset.g === m.g));
      const pk = q('.ak-pk');
      pk.classList.toggle('on', !!p);
      pk.setAttribute('aria-checked', p ? 'true' : 'false');
      q('.ak-note').textContent = !p ? 'Not in your SRS pairs'
        : 'In your SRS pairs · ' + (p.n ? 'next review ' + dueLabel(p.due) : 'ready for its first review');
    };
    const show = (k) => {
      i = Math.max(0, Math.min(k, cards.length - 1));
      const card = cards[i];
      turned = false;
      q('.ak-ctx').textContent = [card.t, card.s].filter(Boolean).join(' · ');
      q('.ak-n').textContent = (i + 1) + ' / ' + cards.length;
      q('.ak-front').innerHTML = card.f;
      q('.ak-back').innerHTML = card.b;
      q('.ak-card').classList.remove('ak-open');
      root.classList.remove('ak-turned');
      paint();
      try { (doc.scrollingElement || doc.documentElement).scrollTop = 0; } catch (_) {}
      if (typeof opts.onShow === 'function') opts.onShow(i, cards.length);
    };
    // once a review card has been turned its answers stay, whichever side is up
    const flip = () => {
      if (done) return;
      if (q('.ak-card').classList.toggle('ak-open')) { turned = true; root.classList.add('ak-turned'); }
    };
    const finish = () => {
      done = true;
      const n = tally[1] + tally[2] + tally[3] + tally[4], cn = counts();
      q('.ak-done').innerHTML = '<div class="ak-done-h">Review finished</div>'
        + '<div>' + (n ? n + (n === 1 ? ' answer: ' : ' answers: ')
                         + GRADES.map((nm, k) => tally[k + 1] + ' ' + nm.toLowerCase()).join(', ')
                       : 'No pair was answered, so nothing changed') + '</div>'
        + '<div>' + (cn.due ? cn.due + ' still to review today'
                            : (cn.next != null ? 'Next review: ' + esc(dueLabel(cn.next)) : '')) + '</div>'
        + '<button type="button" class="ak-close">Back to the list</button>';
      root.classList.add('ak-fin');
      if (typeof opts.onShow === 'function') opts.onShow(-1, cards.length);
    };
    const step = (dir) => {
      if (done) {
        if (dir < 0) { done = false; root.classList.remove('ak-fin'); show(cards.length - 1); }
        return true;
      }
      const nj = i + dir;
      if (nj >= 0 && nj < cards.length) { show(nj); return true; }
      if (!review) return false;
      if (dir > 0) finish(); else say('First card', 900);
      return true;
    };
    const goOn = () => {
      busy = true;
      win.setTimeout(() => { busy = false; if (typeof opts.next === 'function') opts.next(); }, 220);
    };
    // the other rating system: one of the three answers, then the next card
    const doAnswer = (g) => {
      if (review || busy || done) return;
      setMark(cards[i].key, 'g', g);
      paint();
      goOn();
    };
    // a review: one of the four FSRS answers, once the card has been turned
    const doRate = (g) => {
      if (!review || busy || done || !turned) return;
      const card = cards[i];
      if (!rate(card.key, g)) return;
      tally[g]++;
      if (g === 1 && (card._again = (card._again || 0) + 1) <= 2) cards.push(card);
      goOn();
    };
    const pickToggle = () => {
      if (review || done) return false;
      const card = cards[i];
      if (has(card.key)) { unpick(card.key); say('Taken off your SRS pairs', 1100); }
      else { pick(card); if (!toldOnce()) say('Added to your SRS pairs', 1100); }
      paint();
      return true;
    };
    // A mouse swipe ends in a click where it was let go, on the card the swipe
    // has just brought up: a click that travelled is not a tap on the card.
    let dn = null;
    root.addEventListener('pointerdown', (ev) => { dn = { x: ev.clientX, y: ev.clientY }; }, true);
    root.addEventListener('click', (ev) => {
      const t = ev.target;
      if (!t || !t.closest) return;
      let b;
      if (t.closest('.sal-v2')) {
        ev.preventDefault(); ev.stopPropagation();
        if (typeof opts.off === 'function') opts.off();
        return;
      }
      if (t.closest('.ak-pk')) { ev.stopPropagation(); pickToggle(); return; }
      if ((b = t.closest('.ak-dots button'))) {
        ev.stopPropagation();
        if (!done) { setMark(cards[i].key, 'w', +b.dataset.w); paint(); }
        return;
      }
      if ((b = t.closest('.ak-ans button'))) { ev.stopPropagation(); doAnswer(+b.dataset.g); return; }
      if ((b = t.closest('.ak-ans4 button'))) { ev.stopPropagation(); doRate(+b.dataset.g); return; }
      if (t.closest('.ak-show button')) { ev.stopPropagation(); if (!q('.ak-card').classList.contains('ak-open')) flip(); return; }
      if (t.closest('.ak-close')) { ev.stopPropagation(); if (typeof opts.close === 'function') opts.close(); return; }
      if (t.closest('.ak-card') && !t.closest('a,summary,button,video,audio,input,textarea,select')) {
        if (dn && Math.hypot(ev.clientX - dn.x, ev.clientY - dn.y) > 10) return;
        flip();
      }
    });
    // Keys, once the page has been clicked in: Space or Enter turns the card.
    // A page's cards: 1 2 3 are the three answers from left to right. A review:
    // 1 2 3 4 are Again, Hard, Good, Easy. (← → and S are the reader's, and
    // (dev1520) so are F = the following card, A = the card before, E = leave.)
    doc.addEventListener('keydown', (ev) => {
      if (ev.defaultPrevented || ev.ctrlKey || ev.altKey || ev.metaKey) return;
      const tg = ev.target && ev.target.tagName;
      if (tg === 'INPUT' || tg === 'TEXTAREA' || tg === 'SELECT') return;
      if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); flip(); }
      else if (review && (ev.key === '1' || ev.key === '2' || ev.key === '3' || ev.key === '4')) {
        ev.preventDefault(); doRate(+ev.key);
      } else if (!review && (ev.key === '1' || ev.key === '2' || ev.key === '3')) {
        ev.preventDefault(); doAnswer(3 - (+ev.key));
      }
    });
    // What the reader's + and − work on (as _salSlideFit's controller): the
    // letters are never smaller than the size kept on the device.
    const fit = {
      refit: () => {
        body.style.fontSize = '';
        const o = (typeof _salReaderOpts === 'function') ? _salReaderOpts() : { px: 0 };
        const base = parseFloat(win.getComputedStyle(body).fontSize) || 16;
        if (o.px > base) body.style.fontSize = o.px + 'px';
      },
      info: () => {
        const se = doc.scrollingElement || doc.documentElement;
        return { s: 1, px: Math.round(parseFloat(win.getComputedStyle(body).fontSize) || 16),
                 cols: false, scrolls: se.scrollHeight > se.clientHeight + 8 };
      },
      destroy: () => {}
    };
    fit.refit();
    show(opts.start === 'last' ? cards.length - 1 : 0);
    return { step: step, fit: fit, key: pickToggle };
  }

  // ── a review, as a row the reader can open ──────────────────────────────
  // mode 'due' = the pairs to review today; 'all' = every pair, whatever its
  // day (an early review: FSRS takes the shorter wait into account). deck =
  // only the pairs of that card (its title); left out = every deck. Soonest
  // first. null = there is none.
  function reviewRow(mode, deck) {
    const t = today();
    const list = all().filter(c => c.f && (mode === 'all' || c.due <= t)
                                   && (deck == null || String(c.t || '') === String(deck)))
      .sort((a, b) => (a.due - b.due) || ((a.add || 0) - (b.add || 0)));
    if (!list.length) return null;
    return {
      ltype: 'srs', VidTitle: 'SRS review', ftext: '<p>SRS review</p>', _userLink: true,
      _salSrsDeck: { mode: mode, cards: list.map(c => ({
        key: c.key, u: c.u, t: c.t, s: c.s, f: cleanHtml(c.f), b: cleanHtml(c.b), kept: true })) }
    };
  }

  // ── the list under SRS pairs on the main screen ─────────────────────────
  // host = the element it fills (again on every call); api.open(row) opens a
  // review row in the reader and comes back to this tab. The pairs are grouped
  // by the card they came from: each group is a deck, with its own count and,
  // when there is more than one deck, its own review button.
  const TAB_CSS = '.akt{color:#eef4fa;font-size:15px;line-height:1.45;}'
    + '.akt-h{font-size:20px;font-weight:600;margin:6px 0 4px;}'
    + '.akt-sum{color:#cfe0f0;margin:0 0 12px;}'
    + '.akt-none{font-size:17px;color:#eef4fa;margin:10px 0 14px;}'
    + '.akt-btns{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 12px;}'
    + '.akt-btns .sm-chbtn{font-size:15px;padding:11px 18px;}'
    + '.akt-btns .akt-due{background:#2e8b3d;border-color:#4caf50;font-weight:600;}'
    + '.akt-btns .sm-chbtn[disabled]{opacity:0.45;cursor:default;}'
    + '.akt-keep{font-size:13px;color:#b9c9da;margin:0 0 16px;}'
    + '.akt-grp{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;margin:18px 0 4px;}'
    + '.akt-gn{font-weight:600;color:#bfe3ff;}'
    + '.akt-gc{font-size:13px;color:#b9c9da;}'
    + '.akt-grp .akt-gdue{font-size:13px;padding:5px 12px;background:#2e8b3d;border-color:#4caf50;}'
    + '.akt-it{border-top:1px solid rgba(255,255,255,0.14);}'
    + '.akt-it>summary{display:flex;align-items:center;gap:10px;padding:8px 2px;cursor:pointer;list-style:none;}'
    + '.akt-it>summary::-webkit-details-marker{display:none;}'
    + '.akt-f{flex:1 1 auto;min-width:0;}'
    + '.akt-d{flex:none;font-size:13px;color:#b9c9da;white-space:nowrap;}'
    + '.akt-d.now{color:#ffd66b;font-weight:600;}'
    + '.akt-b{margin:0 0 8px 12px;color:#dbe7f3;}'
    + '.akt-b p{margin:3px 0;}'
    + '.akt-b h1,.akt-b h2,.akt-b h3,.akt-b h4,.akt-b h5,.akt-b h6{font-size:1em;margin:0 0 3px;color:#cfe0f0;}'
    + '.akt-b img,.akt-b video{max-width:100%;height:auto;}'
    + '.akt-ctl{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;margin:0 0 12px 12px;font-size:13px;color:#b9c9da;}'
    + '.akt-ctl button.akt-rm{height:30px;border-radius:7px;padding:0 12px;border:1px solid #e8413f;'
    + 'background:transparent;color:#ffb3b1;font:bold 12px/1 Arial,sans-serif;cursor:pointer;}'
    + '.akt-how{margin:22px 0 10px;color:#cfe0f0;}'
    + '.akt-how summary{cursor:pointer;font-weight:600;}'
    + '.akt-how p,.akt-howopen p{margin:6px 0;}'
    + '.akt-howopen{color:#cfe0f0;margin:0 0 14px;}'
    + '.akt-foot{margin:14px 0 30px;}'
    + '.akt-foot .akt-clear{border-color:#e8413f;color:#ffb3b1;}';
  const HOW = '<p>SRS stands for spaced repetition system: what you chose to learn comes back for review'
    + ' at growing gaps, each time shortly before you would forget it.</p>'
    + '<p><b>Choosing.</b> Open the text of a flash card (swipe up on the card). From its third page on,'
    + ' each line is a flashcard: the heading on one side, what it hides on the other. Tap the card to turn it.'
    + ' The green <b>F</b> at the top left changes between the flashcards and the ordinary page.'
    + ' Tick <b>Add to my SRS</b> at the right of a card, or at the right of an opened line on the ordinary page.'
    + ' With a keyboard, <b>S</b> ticks the card that is up, or the line the mouse is on.'
    + ' On a flashcard, <b>Space</b> turns it, <b>F</b> is the following card, <b>A</b> the card before,'
    + ' and <b>E</b> leaves the cards. Only what you tick is listed here.</p>'
    + '<p><b>Reviewing.</b> A pair you ticked is ready at once. Try to recall the other side, turn the card,'
    + ' and say how it went: <b>Again</b> (you forgot it), <b>Hard</b>, <b>Good</b> or <b>Easy</b>.'
    + ' Each button shows when the pair will come back. The days are worked out by FSRS,'
    + ' the free scheduler that Anki also uses.</p>';
  function renderTab(host, api) {
    if (!host) return;
    const doc = host.ownerDocument;
    if (!doc.getElementById('aktCss')) {
      const st = doc.createElement('style');
      st.id = 'aktCss';
      st.textContent = TAB_CSS;
      (doc.head || doc.documentElement).appendChild(st);
    }
    const open = {};
    host.querySelectorAll('.akt-it[open]').forEach(d => { open[d.dataset.k] = 1; });
    const t = today(), cn = counts();
    const list = all().filter(c => c.f)
      .sort((a, b) => String(a.t || '').localeCompare(String(b.t || '')) || (a.due - b.due) || ((a.add || 0) - (b.add || 0)));
    const keep = '<div class="akt-keep">' + (memOnly
        ? 'This browser does not let the site keep it: your SRS pairs last until this page is closed.'
        : 'Kept in this browser, on this device only. They are not on your other devices, and clearing'
          + ' the browser\'s site data removes them. No sign-in is needed.') + '</div>';
    let h = '<div class="akt"><div class="akt-h">SRS pairs</div>';
    if (!list.length) {
      host.innerHTML = h + '<div class="akt-none">No SRS pairs yet.</div>'
        + '<div class="akt-howopen">' + HOW + '</div>' + keep + '</div>';
      return;
    }
    h += '<div class="akt-sum"><b>' + cn.kept + '</b> ' + (cn.kept === 1 ? 'pair' : 'pairs')
      + ' · <b>' + cn.due + '</b> to review today' + (cn.fresh ? ' (' + cn.fresh + ' new)' : '')
      + (!cn.due && cn.next != null ? ' · next review ' + esc(dueLabel(cn.next)) : '') + '</div>'
      + '<div class="akt-btns">'
      +   '<button type="button" class="sm-chbtn akt-due"' + (cn.due ? '' : ' disabled') + '>▶ Review today\'s '
      +     cn.due + '</button>'
      +   '<button type="button" class="sm-chbtn akt-all">Review all ' + cn.kept + ' now</button>'
      + '</div>' + keep;
    const decks = [], by = {};
    list.forEach(c => {
      const g = String(c.t || '');
      if (!by[g]) decks.push(by[g] = { name: g, items: [], due: 0 });
      by[g].items.push(c);
      if (c.due <= t) by[g].due++;
    });
    decks.forEach(dk => {
      h += '<div class="akt-grp"><span class="akt-gn">' + esc(dk.name || 'Other pages') + '</span>'
        + '<span class="akt-gc">' + dk.items.length + (dk.items.length === 1 ? ' pair' : ' pairs')
        +   (dk.due ? ' · ' + dk.due + ' to review' : '') + '</span>'
        + ((dk.due && decks.length > 1)
            ? '<button type="button" class="sm-chbtn akt-gdue" data-deck="' + esc(dk.name) + '">▶ Review '
              + dk.due + '</button>' : '')
        + '</div>';
      dk.items.forEach(c => {
        const now = c.due <= t;
        h += '<details class="akt-it" data-k="' + esc(c.key) + '"' + (open[c.key] ? ' open' : '') + '>'
          + '<summary><span class="akt-f">' + cleanHtml(c.f) + '</span>'
          + '<span class="akt-d' + (now ? ' now' : '') + '">' + (c.n ? '' : 'new · ') + esc(dueLabel(c.due)) + '</span></summary>'
          + '<div class="akt-b">' + cleanHtml(c.b) + '</div>'
          + '<div class="akt-ctl"><span>' + (c.n
              ? 'Reviewed ' + c.n + (c.n === 1 ? ' time' : ' times') + ' · last gap ' + esc(gapLabel(c.iv || 1))
              : 'Not reviewed yet') + '</span>'
          +   '<button type="button" class="akt-rm">Remove</button></div>'
          + '</details>';
      });
    });
    h += '<details class="akt-how"><summary>How this works</summary>' + HOW + '</details>'
      + '<div class="akt-foot"><button type="button" class="sm-chbtn akt-clear">Forget all my SRS pairs</button></div>'
      + '</div>';
    host.innerHTML = h;
    if (host._aktWired) return;
    host._aktWired = true;
    host.addEventListener('click', (ev) => {
      const tg = ev.target;
      if (!tg || !tg.closest) return;
      const it = tg.closest('.akt-it');
      let b;
      if ((b = tg.closest('.akt-due,.akt-all,.akt-gdue'))) {
        if (b.disabled) return;
        const row = b.classList.contains('akt-gdue') ? reviewRow('due', b.getAttribute('data-deck') || '')
          : reviewRow(b.classList.contains('akt-due') ? 'due' : 'all');
        if (row && api && typeof api.open === 'function') api.open(row);
        return;
      }
      if (it && tg.closest('.akt-rm')) { unpick(it.dataset.k); renderTab(host, api); return; }
      if ((b = tg.closest('.akt-clear'))) {
        // the second tap does it: the button itself says what will go
        if (b.dataset.armed) { clear(); renderTab(host, api); return; }
        b.dataset.armed = '1';
        b.textContent = 'Tap again to forget all ' + all().length + ' pairs';
        setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = 'Forget all my SRS pairs'; } }, 4000);
      }
    });
  }

  window.salSrs = {
    cardsFrom: cardsFrom, markPage: markPage, css: css, pickCss: pickCss, mount: mount,
    reviewRow: reviewRow, renderTab: renderTab, fmt: fmt, setFmt: setFmt,
    counts: counts, all: all, today: today, has: has, pick: pick, unpick: unpick, rate: rate,
    _fsrs: { W: W, next: fsrsNext, retr: retr, ivOf: ivOf }
  };
})();
// (dev1294) V is showing a row a popup line opened (from the V reader:
// _vpReturnTo; from Xs: _vpEndClose). Its video plays once, and the end closes
// V, which goes back to the slide instead of looping.
function _vpPopEndClose() {
  return !!(window._vpReturnTo || window._vpEndClose) && !window._vpTextReader;
}
function _salPopBlockedToast() {
  if (typeof toast === 'function') toast('Click the blue line to continue', 1400);
}
// (dev1307) VIDEO COMMANDS (grid.js salVcMount). A button of a video row's
// opening popup, or one of its choices at the end, opens another row. The
// video on screen is put away the way vpClose's return branch does it, and
// closing the other row comes back: ret = what _vpReturnTo is to hold,
// { row, sIdx, vcEnd } (vcEnd = come back to the end choices, not the start).
function _vpOpenRowAndReturn(target, ret) {
  if (!target) return;
  try { _vpRevStop(); } catch (_) {}
  if (_vpState && _vpState.interval) clearInterval(_vpState.interval);
  if (_vpState && _vpState.player) {
    try {
      if (_vpState.isYT) { _vpState.player.stopVideo(); _vpState.player.destroy(); }
      else if (typeof _vpState.player.destroy === 'function') _vpState.player.destroy();
    } catch (_) {}
  }
  if (window.stopCellVideoLoop) window.stopCellVideoLoop('grid-fs-video');
  if (typeof window.salOvClose === 'function') { try { window.salOvClose(); } catch (_) {} }
  if (typeof window.salVcClose === 'function') { try { window.salVcClose(); } catch (_) {} }
  window._vpReturnTo = ret;
  gridOpenFullscreen(target);
}
// The Repeat choice: again from the start of what plays (the first segment, or 0).
function _vpVcReplay() {
  const st = _vpState;
  if (!st || !st.player) return;
  try { _vpRevStop(); } catch (_) {}
  st._onceAt = null;
  if (st.isSelected && st.segs && st.segs.length) st.segIdx = 0;
  const sp = _vpPlaySpan(st);
  _vpSeekAbsolute(sp.lo || 0);
  st.player.play();
  vpUpdatePlayBtn();
}
window._salPopBlockedToast = _salPopBlockedToast;

// (dev1308) The opening popup and the end choices of the row V is showing
// (grid.js VIDEO COMMANDS), with the things only the viewer can do. Called
// when the video is mounted, and again by the command panel the moment it has
// written one of them into the row. Only for the row V itself is showing: not
// in a slideshow, a peek, or a row that another row's button opened.
function _vpVcMountRow(host, vid, row, resume, skipOpen, retRow) {
  if (typeof window.salVcMount !== 'function' || !row || !host || host.id !== 'grid-fs-video') return;
  if (_vpNoExpandActive || _vpPopEndClose()
      || document.getElementById('slideshowOverlay') || (_vpState && _vpState.slideshowNoLoop)) return;
  const st = _vpState;
  const live = () => !!st && _vpState === st;
  try {
    window.salVcMount(host, vid, row, {
      resumeEnd: !!resume,
      skipOpen: !!skipOpen,   // (dev1317) the panel puts them back after a preview: no opening box mid-video
      // the end choices need the video to stop at its end (this open only, not stored)
      once: () => { if (live()) { st.onePlay = true; try { _vpPaintPlayModeBtns(); } catch (_) {} } },
      onceAt: () => (live() ? st._onceAt : null),
      setOnceAt: (t) => { if (live()) st._onceAt = t; },
      play: () => {
        const mb = document.getElementById('vp-mute');
        if (mb && !vid.muted) mb.innerHTML = window.muteIconHTML ? window.muteIconHTML(false) : '🔊';
        const p = vid.play(); if (p && p.catch) p.catch(() => {});
      },
      replay: () => { if (live()) _vpVcReplay(); },
      end: () => vpCloseX(),
      openRow: (t, atEnd) => _vpOpenRowAndReturn(t, { row: retRow || row, sIdx: 0, vcEnd: !!atEnd })   // (dev1317) a preview comes back to the real row
    });
  } catch (_) {}
}

// (dev1308) Alt+V = the video commands panel (grid.js COMMAND BUILDER): beside
// the video, this row's commands in time order, to add, change, switch off and
// remove. Dev only, and only on a video FILE (the commands are read nowhere else).
// (dev1323) opt.first = open on the row's first overlay (Alt+V)
// (dev1354) A PICTURE OR A TEXT PAGE IN V takes ControlOverlay commands too
// (Phil: "Overlays on images and text screens"). It has no frames: its lines
// start with f0000, its questions are f0000.01, f0000.02 … They come up as soon
// as the page is there. host = a box over the picture / the page, vid = the
// stand-in for a video that grid.js works with (_salStill). window._vpStill =
// the one that is up now. Not in a peek and not in a slideshow.
function _vpStillStart(row, kind, content, o) {
  window._vpStill = null;
  if (_vpNoExpandActive || document.getElementById('slideshowOverlay')) return null;
  if (typeof window._salStill !== 'function' || !window._salStillRow || !(o.src || window._salStillRow(row))) return null;
  const host = document.createElement('div');
  host.id = 'vp-still-host';
  host.style.cssText = 'position:absolute;top:0;left:0;right:0;bottom:0;overflow:hidden;pointer-events:none;'
    + 'z-index:5;transform-origin:center center;';
  content.appendChild(host);
  const ready = () => host.clientWidth > 0 && host.clientHeight > 0 && (!o.ready || o.ready());
  const st = { row: row, kind: kind, host: host, vid: window._salStill(host, o.box || null, ready), away: false,
    reset: o.reset || (() => {}), blur: o.blur || (() => {}) };
  if (o.src) { st.play = true; st.vid.onAsk = o.onAsk; st.vid.onAskEnd = o.onAskEnd; }   // (dev1357) a question row played by itself
  st.mount = () => { try { if (typeof window.salOvMount === 'function') window.salOvMount(host, st.vid, o.src || row); } catch (e) { console.warn('[still]', e); } };
  window._vpStill = st;
  if (window._vpStillPage) st.away = true; else st.mount();
  return st;
}
// (dev1357) A QUESTION ROW (ltype q) PLAYED BY ITSELF (Phil: "play qq rows
// with control-V"). Ctrl+V on T plays the focused one and comes back to T;
// Ctrl+V in V, where such a row shows as its text, plays it and comes back to
// the text. All its questions are asked one after the other, as on a picture
// (Space skips one). Behind a question is what it is about, when its first line
// names a picture row or a frame of a video file; else a plain page. It ends
// with the last one, with No more quizzes, ✕, Esc, or Ctrl+V again.
function _vpIsQq(row) { return !!row && String(row.ltype || '').trim().toLowerCase() === 'q'; }
function _vpQqList(row) {
  const qq = window._salPz && window._salPz.qq;
  return qq && typeof qq.play === 'function' ? qq.play(row) : { n: 0, left: 0 };
}
function _vpQqOpen(row, go) {
  window._vpQqPlay = row; window._vpQqGo = go;
  gridOpenFullscreen(row);
  if (go.left && typeof toast === 'function') toast(go.left + (go.left > 1 ? ' click questions are' : ' click question is')
    + ' left out: the picture to click on cannot be shown here', 3200);
}
const _VP_QQ_NONE = 'No question in this row has a right answer yet';
// true = the key was used; false = not a question row (Ctrl+V keeps its paste)
function _vpPlayQqFromT() {
  let row = null;
  if (typeof focus !== 'undefined' && focus !== null && typeof vr === 'function') {
    const di = vr(focus.r);
    if (di >= 0 && di < data.length) row = data[di];
  }
  if (!_vpIsQq(row)) return false;
  const go = _vpQqList(row);
  if (!go.n) {
    // still being written: on the highlighted ftext cell the key pastes, as on any row
    if (typeof visCols === 'function' && visCols()[focus.c] === 'ftext') return false;
    if (typeof toast === 'function') toast(_VP_QQ_NONE, 2400);
    return true;
  }
  const gOvl = document.getElementById('gridOverlay');
  if (gOvl && gOvl.style.display !== 'flex') {
    gOvl.style.display = 'flex';
    window._vpForcedGridFromT = true;   // as V does: vpClose hides it again
  }
  go.back = '';
  _vpQqOpen(row, go);
  return true;
}
window._vpPlayQqFromT = _vpPlayQqFromT;
// Ctrl+V in V: play the row that shows, or stop playing it
function _vpQqToggle() {
  const sl = window._vpStill, row = window._vpCurrentRow;
  if (sl && sl.play) { sl.quit(); return; }
  const go = _vpQqList(row);
  if (!go.n) { if (typeof toast === 'function') toast(_VP_QQ_NONE, 2400); return; }
  if (window._vpPopCtl) { try { window._vpPopCtl.destroy(); } catch (_) {} window._vpPopCtl = null; }
  if (window._vpFitCtl) { try { window._vpFitCtl.destroy(); } catch (_) {} window._vpFitCtl = null; }
  window._vpReaderMedia = null;
  go.back = 'v';
  _vpQqOpen(row, go);
}
// The page it is played on (gridOpenFullscreen)
function _vpQqStage(row, go, content) {
  content.style.background = '#0d1b26';
  let el = null, key = '', st = null;
  // (dev1463) THE SCORE of this run: every answer, as the questions record them
  // (grid.js choose → the salCoChoice event). first = right on the first try.
  const tally = {};
  const onChoice = (ev) => {
    const c = ev && ev.detail;
    if (!c || !c.ask || !c.q) return;
    const id = String(c.q).toLowerCase(), r = tally[id] || (tally[id] = { first: false, right: false });
    if (c.right) { r.right = true; if (c.tries === 1) r.first = true; }
  };
  window.addEventListener('salCoChoice', onChoice);
  const drop = () => {
    if (el && el.tagName === 'VIDEO') { try { el.pause(); el.removeAttribute('src'); el.load(); } catch (_) {} }
    if (el) el.remove();
    el = null; key = '';
  };
  const show = (P) => {
    const p = P.ref ? go.pics[(P.ref.uid + '.' + P.ref.n).toLowerCase()] : null;
    if (!p) { drop(); return; }
    if (p.link !== key) {
      drop();
      key = p.link;
      el = document.createElement(p.kind === 'video' ? 'video' : 'img');
      if (p.kind === 'video') { el.muted = true; el.playsInline = true; el.preload = 'auto'; if (window.salLockDownVideo) window.salLockDownVideo(el); }
      el.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;';
      el.src = p.link;
      content.insertBefore(el, content.firstChild);
    }
    if (p.kind === 'video') {
      const v = el, seek = () => { try { v.currentTime = p.t; } catch (_) {} };
      if (v.readyState >= 1) seek(); else v.addEventListener('loadedmetadata', seek, { once: true });
    }
  };
  const leave = () => {
    window.removeEventListener('salCoChoice', onChoice);
    if (!st || window._vpStill !== st) return;   // V shows something else by now
    drop();
    if (go.back === 'v') gridOpenFullscreen(row);
    else {
      vpCloseX();
      if (typeof go.after === 'function') setTimeout(go.after, 0);   // (dev1463) back to the quiz page it was played from
    }
  };
  // (dev1463) Once more from the first question
  const again = () => {
    if (!st || window._vpStill !== st) return;
    const g2 = _vpQqList(row);
    if (!g2.n) { leave(); return; }
    window.removeEventListener('salCoChoice', onChoice);
    drop();
    g2.back = go.back; g2.after = go.after;
    _vpQqOpen(row, g2);
  };
  // (dev1463) After the last question: the score, and what to do next. The page
  // stays (it used to close with a toast), so the score can be read.
  const ended = () => {
    if (!st || window._vpStill !== st) return;
    try { if (typeof window.salOvClose === 'function') window.salOvClose(); } catch (_) {}
    drop();
    const ids = String(go.row.ftext || '').split('<br>').map(l => (/quiz\s+(\S+)/i.exec(l) || [])[1]).filter(Boolean);
    let first = 0, later = 0;
    ids.forEach(id => { const r = tally[String(id).toLowerCase()]; if (r && r.first) first++; else if (r && r.right) later++; });
    const rest = ids.length - first - later;
    _vpQzCss();
    const card = document.createElement('div');
    card.className = 'sqz-end';
    const add = (cls, text) => { const d = document.createElement('div'); d.className = cls; d.textContent = text; card.appendChild(d); return d; };
    add('n', first + ' of ' + ids.length);
    add('w', 'right on the first try');
    const more = [];
    if (later) more.push(later + ' more after another try');
    if (rest) more.push(rest + ' left without the right answer');
    if (more.length) add('m', more.join(' · '));
    const bb = add('b', '');
    const btn = (label, cls, fn) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'sqz-btn' + (cls ? ' ' + cls : ''); b.textContent = label;
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
      bb.appendChild(b);
    };
    btn('↻ Again', '', again);
    btn('☰ All at once', '', () => _vpQuizOpen(row, { mode: 'take' }));
    btn('✕ Close', 'x', leave);
    ['pointerdown', 'mousedown', 'touchstart', 'dblclick'].forEach(t => card.addEventListener(t, e => e.stopPropagation(), { passive: true }));
    content.appendChild(card);
  };
  const x = document.createElement('button');
  x.className = 'vp-btn';
  x.innerHTML = '✕';
  x.style.cssText = 'position:absolute;top:12px;right:14px;z-index:60;background:rgba(60,0,0,0.75);border-color:#f44;color:#f88;'
    + 'padding:6px 14px;font-size:16px;touch-action:manipulation;';
  x.addEventListener('click', leave);
  content.appendChild(x);
  // (dev1463) The whole quiz on one page (the quiz page below), for any viewer:
  // an answer per question, Check answers, the score, the time, Print.
  const all = document.createElement('button');
  all.className = 'vp-btn';
  all.textContent = '☰ All at once';
  all.title = 'The whole quiz on one page, with a score';
  all.style.cssText = 'position:absolute;top:12px;right:72px;z-index:60;background:rgba(10,20,45,0.8);border-color:#6af;color:#cfe3ff;'
    + 'padding:6px 12px;font-size:15px;touch-action:manipulation;';
  all.addEventListener('click', (e) => { e.stopPropagation(); _vpQuizOpen(row, { mode: 'take' }); });
  content.appendChild(all);
  st = _vpStillStart(row, 'qq', content, {
    src: go.row,
    // the whole page; its shape is the picture's, or a wide screen's, so the
    // letters have a sensible size in any window
    box: () => ({ x: 0, y: 0, w: content.clientWidth, h: content.clientHeight,
      nw: (el && (el.naturalWidth || el.videoWidth)) || 16, nh: (el && (el.naturalHeight || el.videoHeight)) || 9 }),
    onAsk: show,
    onAskEnd: (quit) => {
      // the question's own click or key is finished first. (dev1463) The last
      // question answered: the score. No more quizzes: out, as before.
      setTimeout(quit ? leave : ended, 0);
    }
  });
  if (st) st.quit = leave; else x.addEventListener('click', () => vpCloseX());
}
// (dev1463) A given question row played one by one (from its quiz page); after =
// what is done once it is left. false = it has nothing to ask yet.
function _vpQqPlayRow(row, after) {
  const go = _vpQqList(row);
  if (!go.n) { if (typeof toast === 'function') toast(_VP_QQ_NONE, 2400); return false; }
  const gOvl = document.getElementById('gridOverlay');
  if (gOvl && gOvl.style.display !== 'flex') {
    gOvl.style.display = 'flex';
    window._vpForcedGridFromT = true;   // as V does: vpClose hides it again
  }
  go.back = ''; go.after = after || null;
  _vpQqOpen(row, go);
  return true;
}

// ══════════════════════════════════════════════════════════════════════════
// (dev1463) THE QUIZ PAGE of a question row (ltype q). Phil: "!v on a row q
// should show a quiz on a blank background (I'd probably make it black) … a
// format that could be either played or altered … a split screen, the text on
// one side and the rendering on the other. And a button to make quiz all at
// once (like the google quiz format)."
//   · Alt+V on T, or in V where the row shows, opens it (developer): the row's
//     text in the real Xe editor on the left half, its questions as cards on
//     the right, redrawn as the text changes. The card of the question the
//     cursor is in is lit; a click on a card puts the cursor on that question.
//     What keeps a question from being asked is said on its card.
//   · All at once = the whole quiz on one page, to be taken: an answer per
//     question, Show all hints, Check answers, the time, the score, Try
//     again, Print (what the JSON quiz had, retired in dev1462). Any viewer
//     gets it from the button over a question row being played.
//   · Play = one by one, as a viewer meets it (_vpQqStage); it comes back here.
// The editor is Xe itself (xe2.js), only narrower: its saves, its Revert and
// its own Alt+V (a new question) are untouched. Keys: window._salQuizKey,
// asked first by helpfloat.js. All text is put in with textContent.
// ══════════════════════════════════════════════════════════════════════════
let _vpQz = null;
// (dev1470) the chip "All at once" on a question (grid.js): the whole quiz of
// that question's row on one page, over whatever asked it
window._salQuizAll = function (uid) {
  let row = null;
  try { if (typeof window._salUidRow === 'function') row = window._salUidRow(uid); } catch (_) {}
  if (!row) {
    let rows = null;
    try { rows = typeof window.teMlRows === 'function' ? window.teMlRows() : (typeof data !== 'undefined' ? data : null); } catch (_) {}
    if (Array.isArray(rows)) row = rows.find(r => r && r.UID != null && String(r.UID).toLowerCase() === String(uid).toLowerCase()) || null;
  }
  if (!row || !_vpQuizOpen(row, { mode: 'take' })) { if (typeof toast === 'function') toast('That quiz could not be opened', 2200); }
};
let _vpQzRet = null;   // (dev1464) a question's picture is up, opened from its card: { row, id, text } to come back to
function _vpQzCss() {
  if (document.getElementById('salQzCss')) return;
  const s = document.createElement('style');
  s.id = 'salQzCss';
  s.textContent = [
    '#salQuizPage{position:fixed;inset:0;z-index:34990;background:#000;color:#e8ecf4;font-family:system-ui,Segoe UI,Arial,sans-serif;line-height:1.35;-webkit-text-size-adjust:100%;}',
    '#salQuizPage *{box-sizing:border-box;}',
    '#salQuizPage .sqz-pane{position:absolute;top:0;bottom:0;left:0;right:0;display:flex;flex-direction:column;min-width:0;}',
    '#salQuizPage.split .sqz-pane{left:50%;border-left:1px solid #2a3444;}',
    '.sqz-bar{flex:none;display:flex;flex-wrap:wrap;gap:8px 10px;align-items:center;padding:10px 14px;border-bottom:1px solid #2a3444;background:#05070b;}',
    '.sqz-title{flex:1 1 10em;min-width:0;font-weight:700;font-size:19px;color:#ffe98a;overflow-wrap:anywhere;}',
    '.sqz-title small{display:block;font-weight:400;font-size:12.5px;color:#93a0b4;margin-top:1px;}',
    '.sqz-btns{display:flex;flex-wrap:wrap;gap:6px;align-items:center;}',
    '.sqz-btn{font-family:inherit;font-size:14px;line-height:1.3;padding:6px 11px;border-radius:7px;border:1px solid #47566e;background:#141a25;color:#e8ecf4;cursor:pointer;touch-action:manipulation;white-space:nowrap;}',
    '.sqz-btn:hover{background:#1d2636;border-color:#7d93b5;}',
    '.sqz-btn.on{background:#1e3a8a;border-color:#93c5fd;color:#fff;}',
    '.sqz-btn.go{background:#14532d;border-color:#4ade80;color:#fff;font-weight:600;}',
    '.sqz-btn.x{border-color:#f87171;color:#fca5a5;background:#2a0f12;}',
    '.sqz-btn kbd{font-family:inherit;font-size:11px;color:#9fb0c8;margin-left:6px;padding:0 4px;border:1px solid #3a475b;border-radius:4px;}',
    '.sqz-take{flex:none;display:none;flex-wrap:wrap;gap:8px 12px;align-items:center;padding:8px 14px;border-bottom:1px solid #2a3444;background:#080b11;font-size:15px;}',
    '#salQuizPage.take .sqz-take{display:flex;}',
    '.sqz-time{font-variant-numeric:tabular-nums;font-weight:700;color:#93c5fd;min-width:3.2em;}',
    '.sqz-count{color:#aeb9c9;}',
    '.sqz-score{font-weight:700;font-size:17px;color:#86efac;}',
    '.sqz-list{flex:1 1 auto;min-height:0;overflow-y:auto;padding:16px 14px 90px;touch-action:pan-y;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;}',
    '.sqz-in{max-width:46em;margin:0 auto;display:flex;flex-direction:column;gap:14px;font-size:17px;}',
    '@media (min-width:1500px){#salQuizPage:not(.split) .sqz-in{font-size:19px;}}',
    '.sqz-note{color:#aeb9c9;font-size:.88em;}',
    '.sqz-card{border:1px solid #2a3444;border-radius:10px;background:#0b0e14;padding:12px 14px;display:flex;flex-direction:column;gap:7px;}',
    '#salQuizPage.edit.split .sqz-card{cursor:pointer;}',
    '.sqz-card.bad{border-color:#b91c1c;}',
    '.sqz-card.lit{border-color:#facc15;box-shadow:0 0 0 1px #facc15;}',
    '.sqz-head{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:.8em;color:#93a0b4;}',
    '.sqz-head b{color:#ffe98a;font-size:1.15em;margin-right:2px;}',
    '.sqz-chip{padding:1px 7px;border-radius:99px;border:1px solid #3a475b;color:#b8c4d6;}',
    '.sqz-why{font-size:.84em;padding:4px 8px;border-radius:6px;background:#2b2108;color:#fde68a;border:1px solid #a16207;}',
    '.sqz-why.stop{background:#2a0f12;color:#fecaca;border-color:#b91c1c;}',
    '.sqz-q{font-weight:600;color:#fff;white-space:pre-wrap;overflow-wrap:anywhere;}',
    '.sqz-hint{color:#ffe98a;font-size:.9em;white-space:pre-wrap;overflow-wrap:anywhere;padding:3px 9px;border-left:3px solid #ffe98a;}',
    '.sqz-hintb{align-self:flex-start;font-family:inherit;font-size:.84em;padding:2px 10px;border-radius:7px;border:1px solid #ffe98a;background:transparent;color:#ffe98a;cursor:pointer;touch-action:manipulation;}',
    '.sqz-ans{display:flex;gap:.55em;align-items:baseline;padding:.32em .8em .32em .45em;border-radius:.45em;background:#f5f7fc;color:#10131a;border:2px solid #2563eb;overflow-wrap:anywhere;}',
    '.sqz-ans b{flex:none;min-width:1.4em;text-align:center;padding:0 .25em;border-radius:.3em;background:#2563eb;color:#fff;font-weight:700;}',
    '#salQuizPage.take:not(.checked) .sqz-ans{cursor:pointer;user-select:none;-webkit-user-select:none;touch-action:manipulation;}',
    // (dev1464) not over the picked answer: its white letters went onto the white of the hover (Phil: "text disappears till mouse moves away")
    '#salQuizPage.take:not(.checked) .sqz-ans:not(.sel):hover{background:#fff;border-color:#1d4ed8;}',
    '#salQuizPage .sqz-ans.sel{background:#1d4ed8;border-color:#bfdbfe;color:#fff;}',
    '.sqz-btn.wait{opacity:.6;}',
    '.sqz-btn small{font-size:.82em;font-weight:400;opacity:.85;margin-left:6px;}',
    '.sqz-card.miss{border-color:#f87171;box-shadow:0 0 0 2px #f87171;}',
    '#salQuizPage .sqz-ans.ok{background:#16a34a;border-color:#bbf7d0;color:#fff;}',
    '#salQuizPage .sqz-ans.no{background:#dc2626;border-color:#fecaca;color:#fff;}',
    '.sqz-ans.sel b,.sqz-ans.ok b,.sqz-ans.no b{background:rgba(0,0,0,.3);}',
    '.sqz-ans.key{border-color:#22c55e;box-shadow:0 0 0 2px #22c55e;}',
    '.sqz-ans.dim{opacity:.55;}',
    '.sqz-says{font-size:.86em;color:#aeb9c9;white-space:pre-wrap;overflow-wrap:anywhere;margin:-3px 0 2px 2.2em;}',
    '.sqz-says.ok{color:#86efac;}',
    '.sqz-says.no{color:#fca5a5;}',
    '.sqz-expl{font-size:.9em;color:#d5dceb;white-space:pre-wrap;overflow-wrap:anywhere;padding:5px 9px;border-left:3px solid #60a5fa;background:#0f1522;border-radius:0 6px 6px 0;}',
    // the score after a quiz played one by one (_vpQqStage)
    '.sqz-end{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:61;width:max-content;max-width:92%;padding:20px 26px;border-radius:14px;background:rgba(8,11,17,.96);border:1px solid #47566e;color:#e8ecf4;text-align:center;font-family:system-ui,Segoe UI,Arial,sans-serif;box-shadow:0 10px 40px rgba(0,0,0,.6);}',
    '.sqz-end .n{font-size:44px;font-weight:800;color:#86efac;line-height:1.1;}',
    '.sqz-end .w{font-size:17px;margin:4px 0 2px;}',
    '.sqz-end .m{font-size:14px;color:#aeb9c9;}',
    '.sqz-end .b{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-top:16px;}'
  ].join('\n');
  document.head.appendChild(s);
}
// (dev1467) an explanatory text: its web addresses are links (grid.js)
function _vpQzExpl(text) {
  const e = _vpQzEl('div', 'sqz-expl');
  if (window._salSrcFill) window._salSrcFill(e, text); else e.textContent = text;
  return e;
}
function _vpQzEl(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function _vpQzFmt(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
// Its name: the note the row's text opens with (";Chiton Quiz, made …"), up to its first comma
function _vpQzTitle(row, html) {
  const m = /^\s*(?:<p[^>]*>)?\s*;\s*([^<]+)/i.exec(String(html || ''));
  let t = m ? m[1] : '';
  if (t) { const d = document.createElement('textarea'); d.innerHTML = t; t = d.value; }   // &amp; and the like (no tag can be in it)
  t = t.split(',')[0].replace(/\s+/g, ' ').trim();
  return t || String(row.VidTitle || row.n1 || row.ttxt || '').trim() || 'Quiz';
}
// The questions of the text, in the order they stand: [{ id, kind (m | c), q,
// hint, expl, ans, zones, gs, at, ok (it is asked when the row is played),
// stop (why it is not), note (what else looks wrong) }]
function _vpQzRead(html, uid) {
  const qq = window._salPz && window._salPz.qq, out = [], seen = {};
  if (!qq) return out;
  let secs = [];
  try { secs = qq.sections(html) || []; } catch (_) {}
  secs.forEach(sec => {
    let P = null;
    try { P = qq.parse(sec.lines, uid); } catch (_) {}
    if (!P) return;
    const ans = [], zones = [];
    (P.items || []).forEach(x => { if (x.type === 'ans') ans.push(x); else if (x.type === 'area') zones.push(x); });
    const kind = P.type || (zones.length && !ans.length ? 'c' : 'm');
    const it = { id: String(sec.id), kind: kind, q: P.q || '', hint: P.hint || '', expl: P.expl || '', ans: ans, zones: zones,
      gs: '', at: '', row: '', t: null, ok: false, stop: [], note: [], say: [P.okW || '', P.againW || '', P.laterW || ''] };
    const idl = it.id.toLowerCase(), h = P.form === 2 ? P.head : null;
    if (kind === 'm') { try { it.gs = String(qq.gs(P, uid) || '').toUpperCase(); } catch (_) {} }
    if (h) it.at = '[' + h.uid + ']' + (h.t != null && h.ts !== '' ? ' ' + (h.frame ? 'f' : 't') + h.ts : '');
    // (dev1464) the row its first line names (its picture), and the second of it
    if (h && h.uid != null) { it.row = String(h.uid); try { it.t = qq.secs(h); } catch (_) {} }
    if (seen[idl]) it.stop.push('the number [' + it.id + '] is used twice in this row, and the first one is the one asked');
    seen[idl] = 1;
    if (kind === 'm') {
      if (!ans.length) it.stop.push('it has no answers yet (they go under the letter a, one per line)');
      else if (!P.right) it.stop.push('no answer is marked right (a * in front of the right one)');
      else if (P.right > 1) it.note.push(P.right + ' answers are marked right');
      if (ans.length === 1) it.note.push('Only one answer to choose from');
    } else if (!zones.length) it.stop.push('it has no zone to click yet');
    if (!it.q) it.note.push(kind === 'c' ? 'Nothing says what to click (the words under bc)' : 'It has no question (the words under q)');
    if (P.lettered && P.form !== 2) it.note.push('No first line under its number, like m G [' + uid + '] f0000');
    it.ok = !it.stop.length && (P.nAns + P.nZone) > 0 && P.right > 0;
    out.push(it);
  });
  return out;
}
// The lines of the text that are a question's number ([1] alone on a line), in
// order: each(pos of its paragraph), false ends it. Same lines as the reader's.
function _vpQzHeads(ed, each) {
  const RE = /^\[\s*[A-Za-z0-9_-]+\s*\]$/;
  let go = true;
  ed.state.doc.descendants((node, pos) => {
    if (!go) return false;
    if (!node.isTextblock) return true;
    node.textBetween(0, node.content.size, '\n', '\n').split('\n').forEach(l => {
      if (go && RE.test(l.replace(/\s+/g, ' ').trim()) && each(pos) === false) go = false;
    });
    return false;
  });
}
// Which question the cursor is in (-1 = above the first one)
function _vpQzCursor(ed) {
  let n = -1;
  try { const at = ed.state.selection.from; _vpQzHeads(ed, pos => { if (pos > at) return false; n++; }); } catch (_) {}
  return n;
}
// The cursor put on question k of the text
function _vpQzGoto(k) {
  const Q = _vpQz;
  if (!Q || !Q.edit || Q.mode !== 'edit') return;
  if (!Q.textOn) _vpQzText(true);
  const ed = _vpQz === Q && Q.xe ? Q.xe.editor : null;
  if (!ed) return;
  let n = -1, hit = -1;
  try {
    _vpQzHeads(ed, pos => { if (++n === k) { hit = pos; return false; } });
    if (hit < 0) return;
    ed.commands.setTextSelection(hit + 1);
    ed.commands.focus();   // (it also brings the cursor's line into sight)
  } catch (_) {}
}
function _vpQzLit(scroll) {
  const Q = _vpQz;
  if (!Q || Q.mode !== 'edit') return;
  const k = Q.xe && Q.textOn ? _vpQzCursor(Q.xe.editor) : -1, moved = k !== Q.lit;
  Q.lit = k;
  Q.el.querySelectorAll('.sqz-card').forEach(c => c.classList.toggle('lit', +c.getAttribute('data-k') === k));
  if (scroll && moved && k >= 0) {
    const c = Q.el.querySelector('.sqz-card[data-k="' + k + '"]');
    if (c && c.scrollIntoView) { try { c.scrollIntoView({ block: 'nearest' }); } catch (_) {} }
  }
}
// opt: edit (the developer's page, with the text), mode 'take' (All at once
// from the start), text false (the text put aside), after (done when it closes)
function _vpQuizOpen(row, opt) {
  opt = opt || {};
  if (!_vpIsQq(row) || !(window._salPz && window._salPz.qq)) return false;
  if (_vpQz) _vpQuizClose();
  _vpQzRet = null;   // (dev1464)
  _vpQzCss();
  const dev = !(typeof _isUserMode === 'function' && _isUserMode()) && !window._lockedUid;
  let inMl = false;
  try { inMl = typeof data !== 'undefined' && Array.isArray(data) && data.indexOf(row) >= 0 && !(typeof _cMode !== 'undefined' && _cMode); } catch (_) {}
  const edit = !!opt.edit && dev && inMl;
  const el = document.createElement('div');
  el.id = 'salQuizPage';
  const Q = _vpQz = { row: row, uid: String(row.UID), el: el, edit: edit, mode: edit && opt.mode !== 'take' ? 'edit' : 'take',
    textOn: false, textWas: opt.text !== false, xe: null, list: [], title: '', lit: -1, take: null, tick: 0, upT: 0, parked: false, after: opt.after || null };
  el.innerHTML = '<div class="sqz-pane"><div class="sqz-bar"><div class="sqz-title"></div><div class="sqz-btns"></div></div>'
    + '<div class="sqz-take"></div><div class="sqz-list"><div class="sqz-in"></div></div></div>';
  // what is pressed or turned here is the page's alone
  ['pointerdown', 'mousedown', 'touchstart', 'dblclick', 'wheel', 'contextmenu'].forEach(t => el.addEventListener(t, e => e.stopPropagation(), { passive: true }));
  el.addEventListener('click', _vpQzClick);
  el.addEventListener('dblclick', _vpQzDbl);   // (dev1464)
  document.body.appendChild(el);
  if (Q.mode === 'take') _vpQzTakeNew();
  else if (opt.text !== false) _vpQzText(true, true);
  if (_vpQz !== Q) return false;   // the older editor came up in its place: the page went
  _vpQzDraw();
  return true;
}
// The page taken away; the editor stays as it is
function _vpQzDrop() {
  const Q = _vpQz;
  if (!Q) return;
  _vpQz = null;
  clearInterval(Q.tick); clearTimeout(Q.upT);
  if (Q.xe && Q.xe.mo) { try { Q.xe.mo.disconnect(); } catch (_) {} }
  if (Q.xe && Q.xe.ro) { try { Q.xe.ro.disconnect(); } catch (_) {} }
  Q.el.remove();
  const pr = document.getElementById('salQzPrint');
  if (pr) pr.remove();
  if (typeof Q.after === 'function') { try { Q.after(); } catch (_) {} }
}
// …and with its editor, which writes its last second first (xe2.js close)
function _vpQuizClose() {
  const Q = _vpQz;
  if (!Q) return;
  const x = Q.xe;
  _vpQzDrop();
  if (x && x.ov.isConnected && window.XE2 && typeof window.XE2._live === 'function') {
    const lv = window.XE2._live();
    if (lv && lv.editor === x.editor) { try { window.XE2.close(); } catch (_) {} }
  }
}
// Esc: from All at once back to the text; else out
function _vpQzBack() {
  const Q = _vpQz;
  if (!Q) return;
  if (Q.mode === 'take' && Q.edit) _vpQzMode('edit'); else _vpQuizClose();
}
// The row's text in Xe, on the left half. false = it did not come up.
function _vpQzXeOn() {
  const Q = _vpQz;
  if (!Q || !window.XE2 || typeof window.XE2._live !== 'function' || typeof gridOpenTextEditor !== 'function') {
    if (typeof toast === 'function') toast('The text editor did not load', 2200);
    return false;
  }
  try { gridOpenTextEditor(Q.row.cell || '', Q.row); } catch (e) { console.warn('[quiz page]', e); }
  const lv = window.XE2._live(), ov = document.getElementById('xe2Overlay');
  if (!lv || lv.row !== Q.row || !ov) {
    // the older editor came up in its place (xe.js says why on screen): it has the screen
    if (!ov && document.getElementById('textEditorOverlay')) _vpQzDrop();
    return false;
  }
  return _vpQzXeTake(lv, ov);
}
function _vpQzXeTake(lv, ov) {
  const Q = _vpQz, ed = lv.editor;
  ov.style.right = '50%';
  ov.style.padding = '10px';
  const x = Q.xe = { editor: ed, ov: ov, html: lv.html, mo: null };
  ed.on('update', () => {
    if (_vpQz !== Q || Q.xe !== x) return;
    clearTimeout(Q.upT);
    Q.upT = setTimeout(() => { if (_vpQz === Q && Q.xe === x && Q.mode === 'edit') _vpQzDraw(); }, 250);
  });
  ed.on('selectionUpdate', () => { if (_vpQz === Q && Q.xe === x) _vpQzLit(true); });
  ed.on('destroy', () => setTimeout(() => _vpQzXeGone(x), 0));
  // Xe's Tag chip puts the editor aside and shows D (which lies under this
  // page): the page steps aside with it, and comes back with it
  try {
    x.mo = new MutationObserver(() => {
      if (_vpQz !== Q || Q.xe !== x) return;
      Q.parked = !!(window.XE2._isParked && window.XE2._isParked());
      Q.el.style.display = Q.parked ? 'none' : '';
    });
    x.mo.observe(ov, { attributes: true, attributeFilter: ['style'] });
  } catch (_) {}
  // (dev1464) the bars of either half wrap as the window is resized: the two
  // halves are brought level again (_vpQzLevel)
  try {
    if (typeof ResizeObserver === 'function') {
      x.ro = new ResizeObserver(() => { if (_vpQz === Q && Q.xe === x) _vpQzLevel(); });
      [ov.querySelector('#xe2HeaderBar'), ov.querySelector('#xe2Toolbar'), Q.el.querySelector('.sqz-bar')].forEach(n => { if (n) x.ro.observe(n); });
    }
  } catch (_) {}
  return true;
}
// (dev1464) Phil: "In dual pane, rendered should be at same level as raw (it is
// a little low)". The halves have bars of their own, of different heights, so
// the first card and the first line of the text are brought level by measuring
// where each stands with its half at the top: the cards move up as far as
// their own gap allows, the text moves down for the rest; cards that stand
// higher move down. Nothing is taken away to measure (a text scrolled to its
// end would jump): what was added before is counted off.
function _vpQzLevel() {
  const Q = _vpQz;
  if (!Q) return;
  const list = Q.el.querySelector('.sqz-list'), x = Q.xe;
  const ed = x && x.ov.isConnected ? x.ov.querySelector('#xe2Editor') : null;
  const set = (n, v) => { if (n && n.style.paddingTop !== v) n.style.paddingTop = v; };
  if (!list || !ed || !(Q.mode === 'edit' && Q.textOn) || Q.parked) { set(list, ''); return; }
  const pm = ed.querySelector('.ProseMirror'), line = pm && (pm.firstElementChild || pm), card = list.querySelector('.sqz-in > *');
  if (!line || !card) return;
  const a = line.getBoundingClientRect(), b = card.getBoundingClientRect();
  if (!(a.width > 0) || !(b.width > 0)) return;   // not laid out
  const lpNow = parseFloat(getComputedStyle(list).paddingTop) || 0, epNow = parseFloat(getComputedStyle(ed).paddingTop) || 0;
  if (Q.lp0 == null || !list.style.paddingTop) Q.lp0 = lpNow;   // the gaps as the style sheets have them
  if (x.ep0 == null || !ed.style.paddingTop) x.ep0 = epNow;
  const lp = Q.lp0, ep = x.ep0;
  const d = Math.round((b.top + list.scrollTop - (lpNow - lp)) - (a.top + ed.scrollTop - (epNow - ep)));
  if (Math.abs(d) > 400) return;
  if (d <= 0) { set(list, d ? (lp - d) + 'px' : ''); set(ed, ''); return; }
  const up = Math.min(d, Math.max(0, lp - 4));
  set(list, up ? (lp - up) + 'px' : '');
  set(ed, d > up ? (ep + d - up) + 'px' : '');
}
// The editor is gone. Closed (Esc, ✕, Save, Revert): the page goes too. Gone on
// to another question row (the row wheel): the page shows that one.
function _vpQzXeGone(x) {
  const Q = _vpQz;
  if (!Q || Q.xe !== x) return;
  try { if (x.mo) x.mo.disconnect(); } catch (_) {}
  try { if (x.ro) x.ro.disconnect(); } catch (_) {}   // (dev1464)
  Q.xe = null; Q.textOn = false; Q.parked = false;
  const lv = window.XE2 && typeof window.XE2._live === 'function' ? window.XE2._live() : null, ov = document.getElementById('xe2Overlay');
  if (lv && ov && _vpIsQq(lv.row) && Q.mode === 'edit') {
    Q.row = lv.row; Q.uid = String(lv.row.UID); Q.lit = -1;
    Q.el.style.display = '';
    if (_vpQzXeTake(lv, ov)) { Q.textOn = true; _vpQzDraw(); return; }
  }
  _vpQzDrop();
}
// The text shown beside the quiz, or put aside (the editor stays open underneath)
function _vpQzText(on, quiet) {
  const Q = _vpQz;
  if (!Q || !Q.edit || (on && Q.mode !== 'edit')) return;
  if (on && !Q.xe && !_vpQzXeOn()) {
    if (_vpQz === Q) { Q.textOn = false; if (!quiet) _vpQzDraw(); }
    return;
  }
  if (_vpQz !== Q) return;
  Q.textOn = !!on;
  if (Q.xe) {
    Q.xe.ov.style.display = on ? 'flex' : 'none';
    try {
      if (on) Q.xe.editor.commands.focus();
      else if (document.activeElement && Q.xe.ov.contains(document.activeElement)) document.activeElement.blur();
    } catch (_) {}
  }
  if (!quiet) _vpQzDraw();
}
function _vpQzTakeNew() {
  const Q = _vpQz;
  clearInterval(Q.tick);
  Q.take = { pick: {}, hint: {}, all: false, usedAll: false, done: false, t0: Date.now(), t1: 0, right: 0, n: 0 };
  Q.tick = setInterval(() => {
    if (_vpQz !== Q) { clearInterval(Q.tick); return; }
    const c = Q.el.querySelector('.sqz-time');
    if (c && Q.take && !Q.take.done) c.textContent = _vpQzFmt(Date.now() - Q.take.t0);
  }, 500);
}
// 'take' = All at once (the text put aside, a fresh start); 'edit' = back to the cards and the text
function _vpQzMode(m) {
  const Q = _vpQz;
  if (!Q || m === Q.mode || (m === 'edit' && !Q.edit)) return;
  if (m === 'take') {
    Q.textWas = Q.textOn;
    if (Q.textOn) _vpQzText(false, true);
    Q.mode = 'take';
    _vpQzTakeNew();
  } else {
    clearInterval(Q.tick); Q.take = null;
    Q.mode = 'edit';
    if (Q.textWas !== false) _vpQzText(true, true);
    if (_vpQz !== Q) return;
  }
  _vpQzDraw();
  const L = Q.el.querySelector('.sqz-list');
  if (L) L.scrollTop = 0;
  if (Q.mode === 'edit') _vpQzLit(true);
}
function _vpQzPlay() {
  const Q = _vpQz;
  if (!Q || !Q.edit) return;
  if (!Q.list.some(it => it.ok)) { if (typeof toast === 'function') toast(_VP_QQ_NONE, 2400); return; }
  const row = Q.row, back = { edit: true, text: Q.mode === 'edit' ? Q.textOn : Q.textWas !== false };
  _vpQuizClose();   // the editor writes what was typed last, so that is what is played
  if (!_vpQqPlayRow(row, () => _vpQuizOpen(row, back))) _vpQuizOpen(row, back);
}
function _vpQzCheck() {
  const Q = _vpQz, T = Q && Q.take;
  if (!T || T.done) return;
  // (dev1464) every question answered first (Phil). Those still open get a red
  // edge until they have an answer, and the first of them comes into sight.
  const open = [];
  Q.list.forEach((it, k) => { if (it.ok && it.kind === 'm' && T.pick[k] == null) open.push(k); });
  if (open.length) {
    T.miss = true;
    _vpQzList();
    if (typeof toast === 'function') toast(open.length === 1 ? 'One question has no answer yet' : open.length + ' questions have no answer yet', 2600);
    const c = Q.el.querySelector('.sqz-card[data-k="' + open[0] + '"]');
    if (c && c.scrollIntoView) { try { c.scrollIntoView({ block: 'center' }); } catch (_) {} }
    return;
  }
  T.done = true; T.t1 = Date.now();
  clearInterval(Q.tick);
  let n = 0, right = 0;
  Q.list.forEach((it, k) => {
    if (!it.ok || it.kind !== 'm') return;
    n++;
    const a = T.pick[k] != null ? it.ans[T.pick[k]] : null;
    if (a && a.ok) right++;
  });
  T.n = n; T.right = right;
  _vpQzDraw();
  const L = Q.el.querySelector('.sqz-list');
  if (L) L.scrollTop = 0;
}
function _vpQzDo(a) {
  const Q = _vpQz;
  if (!Q) return;
  if (a === 'close') _vpQuizClose();
  else if (a === 'text') _vpQzText(!Q.textOn);
  else if (a === 'take') _vpQzMode(Q.mode === 'take' ? 'edit' : 'take');
  else if (a === 'play') _vpQzPlay();
  else if (a === 'one') { if (Q.edit) _vpQzPlay(); else _vpQuizClose(); }   // (dev1470)
  else if (a === 'print') _vpQzPrint();
  else if (a === 'check') _vpQzCheck();
  else if (a === 'hints' && Q.take) { Q.take.all = !Q.take.all; if (Q.take.all) Q.take.usedAll = true; _vpQzDraw(); }
  else if (a === 'again' && Q.take) {
    _vpQzTakeNew(); _vpQzDraw();
    const L = Q.el.querySelector('.sqz-list');
    if (L) L.scrollTop = 0;
  }
}
function _vpQzClick(e) {
  e.stopPropagation();
  const Q = _vpQz, t = e.target;
  if (!Q || !t || !t.closest) return;
  const b = t.closest('[data-a]');
  if (b) { _vpQzDo(b.getAttribute('data-a')); return; }
  const T = Q.take;
  if (Q.mode === 'take' && T) {
    const hb = t.closest('.sqz-hintb');
    if (hb) { T.hint[+hb.getAttribute('data-k')] = true; _vpQzList(); return; }
    const a = t.closest('.sqz-ans');
    if (a && !T.done) {
      const k = +a.getAttribute('data-k'), i = +a.getAttribute('data-i');
      if (T.pick[k] === i) delete T.pick[k]; else T.pick[k] = i;   // pressed again: no answer
      _vpQzList(); _vpQzStrip();
    }
    return;
  }
  const c = t.closest('.sqz-card');
  if (c) _vpQzGoto(+c.getAttribute('data-k'));
}
// (dev1464) Phil: "How about doubleclick on a locate the image opens it for
// review/change, escape comes back to the editor". A double click on the card
// of a question whose first line names another row (c [3308] f3126: the
// picture its zone or its box was drawn on): that row opens in V with the
// ControlOverlay panel on the line that asks this question (grid.js cbOpenV,
// opt.qq), where the zone is drawn and can be changed. The quiz page and its
// editor close first: the panel writes the zone into this very row. Esc there
// (_vpQzRetKey), or V closed in any other way (vpClose), brings the page back
// with the cursor on that question (_vpQzBackFrom).
function _vpQzHasPic(Q, it) {
  return !!(Q && Q.edit && it && it.row && it.row.toLowerCase() !== Q.uid.toLowerCase());
}
function _vpQzDbl(e) {
  const Q = _vpQz, t = e.target;
  if (!Q || !Q.edit || Q.mode !== 'edit' || !t || !t.closest || t.closest('[data-a]')) return;
  const c = t.closest('.sqz-card');
  if (!c) return;
  e.preventDefault();
  _vpQzPicture(+c.getAttribute('data-k'));
}
function _vpQzPicture(k) {
  const Q = _vpQz, it = Q && Q.list[k];
  const say = (m) => { if (typeof toast === 'function') toast(m, 3600); };
  if (!Q || !it) return;
  if (!_vpQzHasPic(Q, it)) {
    say(it.row ? 'This question is asked on its own: no picture belongs to it' : 'This question names no picture yet: its first line says which row, like c [3308] f3126');
    return;
  }
  const lc = it.row.toLowerCase();
  let prow = null;
  try { prow = (typeof data !== 'undefined' && Array.isArray(data) ? data : []).find(r => r && r.UID != null && String(r.UID).toLowerCase() === lc) || null; } catch (_) {}
  if (!prow) { say('There is no row ' + it.row); return; }
  if (!window.salCb || typeof window.salCb.openV !== 'function') { say('The ControlOverlay panel did not load'); return; }
  const ret = { row: Q.row, id: it.id, text: Q.textOn }, ref = Q.uid + '.' + it.id, at = it.t;
  _vpQuizClose();   // the editor writes what was typed last
  try { _vpCoOpenRow(prow, { qq: ref, at: at }); } catch (e) { console.warn('[quiz page]', e); }
  const fs = document.getElementById('gridFullscreen');
  if (fs && fs.style.display === 'flex') { _vpQzRet = ret; say('Question ' + ref + ' on row ' + it.row + '. Esc comes back to the quiz page'); return; }
  say('Row ' + it.row + ' did not open');
  _vpQzBackFrom(ret);
}
// Back on the quiz page, the cursor on the question that was looked at
function _vpQzBackFrom(R) {
  // something else has the screen by now (E pressed in V, a slideshow): it keeps it
  const fs = document.getElementById('gridFullscreen');
  if (_vpQz || (fs && fs.style.display === 'flex') || document.getElementById('video-editor-overlay') || document.getElementById('textEditorOverlay')
      || document.getElementById('dictOverlay') || document.getElementById('slideshowOverlay')) return;
  if (!_vpQuizOpen(R.row, { edit: true, text: R.text })) return;
  const Q = _vpQz, want = String(R.id).toLowerCase();
  // (the editor puts its own cursor at the start 30 ms after it opens)
  setTimeout(() => {
    if (_vpQz !== Q || Q.mode !== 'edit') return;
    const k = Q.list.findIndex(it => it.id.toLowerCase() === want);
    if (k < 0) return;
    if (Q.textOn) { _vpQzGoto(k); return; }
    const c = Q.el.querySelector('.sqz-card[data-k="' + k + '"]');
    if (c && c.scrollIntoView) { try { c.scrollIntoView({ block: 'center' }); } catch (_) {} }
  }, 120);
}
// Esc while that picture is up, the panel beside it: straight back to the quiz
// page (the panel's two steps back, to its list and out, are left out). What
// the panel has open over the picture closes first, as ever. With the panel
// shut, V's own Esc closes V, and vpClose comes back. true = used here.
function _vpQzRetKey(e) {
  if (!_vpQzRet || e.key !== 'Escape' || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return false;
  const fs = document.getElementById('gridFullscreen'), cbx = window.salCb;
  if (!fs || fs.style.display !== 'flex') { _vpQzRet = null; return false; }
  if (!cbx || !cbx.isOpen() || cbx.mode() !== 'v' || cbx.sheetUp() || cbx.seeing()) return false;
  const S = typeof cbx._state === 'function' ? cbx._state() : null;
  if (S && (S.delPick || S.press)) return false;
  if (document.getElementById('teSlideOverlay') || document.getElementById('textEditorOverlay') || document.getElementById('video-editor-overlay')) return false;
  e.preventDefault(); e.stopImmediatePropagation();
  if (!e.repeat) vpClose();
  return true;
}
// Everything drawn again from the text as it stands (the editor's, while it is open)
function _vpQzDraw() {
  const Q = _vpQz;
  if (!Q) return;
  let html = String(Q.row.ftext || '');
  if (Q.xe) { try { html = String(Q.xe.html() || ''); } catch (_) {} }
  Q.list = _vpQzRead(html, Q.uid);
  Q.title = _vpQzTitle(Q.row, html);
  Q.el.className = Q.mode + (Q.mode === 'edit' && Q.textOn && Q.xe ? ' split' : '') + (Q.take && Q.take.done ? ' checked' : '');
  _vpQzBar(); _vpQzStrip(); _vpQzList();
  try { _vpQzLevel(); } catch (_) {}   // (dev1464)
}
function _vpQzBtn(box, a, label, key, cls, tip) {
  const b = _vpQzEl('button', 'sqz-btn' + (cls ? ' ' + cls : ''), label);
  b.type = 'button';
  b.setAttribute('data-a', a);
  if (tip) b.title = tip;
  if (key) b.appendChild(_vpQzEl('kbd', '', key));
  box.appendChild(b);
}
function _vpQzBar() {
  const Q = _vpQz, tt = Q.el.querySelector('.sqz-title'), bb = Q.el.querySelector('.sqz-btns');
  const nOk = Q.list.filter(it => it.ok).length, nNo = Q.list.length - nOk;
  tt.textContent = Q.title;
  tt.appendChild(_vpQzEl('small', '', (Q.edit ? 'row ' + Q.uid + ' · ' : '') + nOk + (nOk === 1 ? ' question' : ' questions')
    + (Q.edit && nNo ? ' · ' + nNo + ' not asked yet (marked red)' : '')));
  bb.textContent = '';
  if (Q.edit) {
    if (Q.mode === 'edit') _vpQzBtn(bb, 'text', '✎ Text', 'Alt+T', Q.textOn ? 'on' : '', 'The row’s text beside the quiz, in the editor. In the text, Alt+V puts in a new question');
    _vpQzBtn(bb, 'take', Q.mode === 'take' ? '← Back' : '☰ All at once', 'Alt+A', Q.mode === 'take' ? 'on' : '',
      Q.mode === 'take' ? 'Back to the questions with their answers shown, and the text' : 'The whole quiz on one page, to be taken: Check answers, score, time, Print');
    // (dev1464) on the All at once page Alt+G is Check answers
    _vpQzBtn(bb, 'play', '▶ Play', Q.mode === 'edit' ? 'Alt+G' : '', '', 'One question after the other, as a viewer meets them. It comes back here');
  }
  // (dev1470) from the whole quiz on one page to its questions one at a time
  // (Phil): the developer's page plays them; a viewer's page closes, and the
  // question it was opened from is still there
  if (Q.mode === 'take') _vpQzBtn(bb, 'one', '① One at a time', '', '', 'The questions one after the other');
  _vpQzBtn(bb, 'print', '🖨 Print', '', '', Q.mode === 'edit' ? 'The questions with their answers' : 'The quiz on paper; after Check answers, the result');
  _vpQzBtn(bb, 'close', '✕', '', 'x', Q.edit && Q.mode === 'take' ? 'Close the quiz page (Esc goes back to the text)' : 'Close (Esc)');
}
function _vpQzStrip() {
  const Q = _vpQz, T = Q.take, s = Q.el.querySelector('.sqz-take');
  s.textContent = '';
  if (Q.mode !== 'take' || !T) return;
  const m = [];
  Q.list.forEach((it, k) => { if (it.ok && it.kind === 'm') m.push(k); });
  if (!T.done) {
    s.appendChild(_vpQzEl('span', 'sqz-time', _vpQzFmt(Date.now() - T.t0)));
    s.appendChild(_vpQzEl('span', 'sqz-count', m.filter(k => T.pick[k] != null).length + ' of ' + m.length + ' answered'));
    if (m.some(k => Q.list[k].hint)) _vpQzBtn(s, 'hints', T.all ? 'Hide the hints' : 'Show all hints', '', T.all ? 'on' : '');
    if (m.length) {
      // (dev1464) Phil: 'Green chip "Check answers", add (must answer all and alt-G)'
      const left = m.filter(k => T.pick[k] == null).length;
      _vpQzBtn(s, 'check', '✓ Check answers', 'Alt+G', 'go' + (left ? ' wait' : ''),
        left ? 'Every question needs an answer first: ' + left + ' to go' : 'The score, the time and the right answers');
      const cb = s.lastChild;
      cb.insertBefore(_vpQzEl('small', '', '(must answer all)'), cb.querySelector('kbd'));
    }
  } else {
    const hints = T.usedAll ? 'all hints shown' : (Object.keys(T.hint).length ? Object.keys(T.hint).length + (Object.keys(T.hint).length === 1 ? ' hint read' : ' hints read') : '');
    s.appendChild(_vpQzEl('span', 'sqz-score', 'Score: ' + T.right + ' of ' + T.n + (T.n ? ' (' + Math.round(T.right / T.n * 100) + ' %)' : '')));
    s.appendChild(_vpQzEl('span', 'sqz-count', 'time ' + _vpQzFmt(T.t1 - T.t0) + (hints ? ' · ' + hints : '')));
    _vpQzBtn(s, 'again', '↻ Try again', '', '');
    _vpQzBtn(s, 'print', '🖨 Print the result', '', '');
  }
}
function _vpQzAns(a, i) {
  const row = _vpQzEl('div', 'sqz-ans');
  row.appendChild(_vpQzEl('b', '', String.fromCharCode(65 + i)));
  row.appendChild(_vpQzEl('span', '', a.text));
  return row;
}
function _vpQzList() {
  const Q = _vpQz, box = Q.el.querySelector('.sqz-in'), T = Q.take, take = Q.mode === 'take' && !!T;
  const OK = (window._salPz && window._salPz.qq && window._salPz.qq.ok) || 'Correct';
  box.textContent = '';
  let num = 0, clicks = 0;
  Q.list.forEach((it, k) => {
    if (take && !it.ok) return;
    if (take && it.kind !== 'm') { clicks++; return; }
    const c = _vpQzEl('div', 'sqz-card' + (!take && !it.ok ? ' bad' : '') + (take && T.miss && !T.done && T.pick[k] == null ? ' miss' : ''));
    c.setAttribute('data-k', k);
    const head = _vpQzEl('div', 'sqz-head');
    c.appendChild(head);
    if (take) {
      head.appendChild(_vpQzEl('b', '', String(++num)));
      if (it.q) c.appendChild(_vpQzEl('div', 'sqz-q', it.q));
      if (it.hint) {
        if (T.all || T.hint[k]) c.appendChild(_vpQzEl('div', 'sqz-hint', it.hint));
        else if (!T.done) { const hb = _vpQzEl('button', 'sqz-hintb', 'Hint'); hb.type = 'button'; hb.setAttribute('data-k', k); c.appendChild(hb); }
      }
      it.ans.forEach((a, i) => {
        const row = _vpQzAns(a, i), sel = T.pick[k] === i;
        row.setAttribute('data-k', k); row.setAttribute('data-i', i);
        if (!T.done) { row.setAttribute('role', 'button'); row.tabIndex = 0; if (sel) row.classList.add('sel'); }
        else row.classList.add(sel ? (a.ok ? 'ok' : 'no') : (a.ok ? 'key' : 'dim'));
        c.appendChild(row);
        if (T.done && sel) c.appendChild(_vpQzEl('div', 'sqz-says ' + (a.ok ? 'ok' : 'no'), a.fb || (a.ok ? OK : 'Not right')));
      });
      if (T.done && T.pick[k] == null) c.appendChild(_vpQzEl('div', 'sqz-says no', 'Not answered'));
      if (T.done && it.expl) c.appendChild(_vpQzExpl(it.expl));
    } else {
      // the developer's card: everything the question holds, the right answer green
      head.appendChild(_vpQzEl('b', '', Q.uid + '.' + it.id));
      head.appendChild(_vpQzEl('span', 'sqz-chip', it.kind === 'c' ? 'click' : 'multiple choice'));
      if (it.gs) head.appendChild(_vpQzEl('span', 'sqz-chip', it.gs === 'S' ? 'S specific' : 'G general'));
      if (it.at) head.appendChild(_vpQzEl('span', 'sqz-chip', it.at));
      it.stop.forEach(w => c.appendChild(_vpQzEl('div', 'sqz-why stop', 'Not asked: ' + w)));
      it.note.forEach(w => c.appendChild(_vpQzEl('div', 'sqz-why', w)));
      if (it.q) c.appendChild(_vpQzEl('div', 'sqz-q', it.q));
      if (it.hint) c.appendChild(_vpQzEl('div', 'sqz-hint', 'Hint: ' + it.hint));
      it.ans.forEach((a, i) => {
        const row = _vpQzAns(a, i);
        if (a.ok) row.classList.add('ok');
        c.appendChild(row);
        if (a.fb) c.appendChild(_vpQzEl('div', 'sqz-says', a.fb));
      });
      if (it.kind === 'c') {
        it.zones.forEach(z => c.appendChild(_vpQzEl('div', 'sqz-says', (z.ok ? 'Right zone: ' : 'Wrong zone: ') + [z.x1, z.y1, z.x2, z.y2].join(' ')
          + (z.tilt ? ' tilt' + z.tilt : '') + (z.shape === 'oval' ? ' oval' : '') + (z.fb ? ' — ' + z.fb : ''))));
        const sy = it.say.filter(Boolean);
        if (sy.length) c.appendChild(_vpQzEl('div', 'sqz-says', 'Said after the click: ' + sy.join(' / ')));
        c.appendChild(_vpQzEl('div', 'sqz-note', 'Answered by a click on its picture: it is asked by Play, not on the All at once page.'));
      }
      // (dev1464) said in the card, not in a balloon over it
      if (_vpQzHasPic(Q, it)) c.appendChild(_vpQzEl('div', 'sqz-note', 'Double-click: ' + (it.kind === 'c' ? 'its picture (row ' + it.row + ')' : 'row ' + it.row + ', which it is about,')
        + ' opens with this question, to look at or change. Esc comes back here.'));
      if (it.expl) c.appendChild(_vpQzExpl(it.expl));
    }
    box.appendChild(c);
  });
  if (!Q.list.length) {
    box.appendChild(_vpQzEl('div', 'sqz-note', take ? 'This quiz has no questions yet.'
      : 'No question in this row yet. A question starts with its number alone on a line, like [1]. In the text, Alt+V puts in an empty one with its letters.'));
  } else if (take && !num) box.appendChild(_vpQzEl('div', 'sqz-note', 'No question of this quiz can be answered on one page yet.'));
  if (take && clicks) {
    box.appendChild(_vpQzEl('div', 'sqz-note', clicks + (clicks === 1 ? ' more question is' : ' more questions are')
      + ' answered by a click on a picture: ' + (clicks === 1 ? 'it comes' : 'they come') + ' when the quiz is played one by one, and ' + (clicks === 1 ? 'is' : 'are') + ' not counted here.'));
  }
  if (!take) _vpQzLit(false);
}
// On paper. The developer's page: the questions with their answers. All at
// once: the empty quiz; after Check answers, the result with the score.
function _vpQzPrint() {
  const Q = _vpQz;
  if (!Q) return;
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const br = s => esc(s).replace(/\n/g, '<br>');
  const T = Q.take, take = Q.mode === 'take' && !!T, done = take && T.done, day = new Date().toLocaleDateString();
  const P = ['<h1>' + esc(Q.title) + '</h1>'];
  if (done) P.push('<p class="sc">Score: ' + T.right + ' of ' + T.n + (T.n ? ' (' + Math.round(T.right / T.n * 100) + ' %)' : '') + ' · time ' + _vpQzFmt(T.t1 - T.t0) + ' · ' + esc(day) + '</p>');
  else if (take) P.push('<p class="sc">Name ______________________________ &nbsp; Date ______________</p>');
  else P.push('<p class="sc">The questions with their answers · row ' + esc(Q.uid) + ' · ' + esc(day) + '</p>');
  let num = 0;
  Q.list.forEach((it, k) => {
    if (take && (!it.ok || it.kind !== 'm')) return;
    num++;
    const L = ['<div class="q"><p class="qt"><b>' + (take ? num : esc(it.id)) + '.</b> ' + br(it.q) + '</p>'];
    if (!take && it.stop.length) L.push('<p class="h">Not asked: ' + esc(it.stop.join('; ')) + '</p>');
    if (!take && it.hint) L.push('<p class="h">Hint: ' + br(it.hint) + '</p>');
    if (!take && it.kind === 'c') L.push('<p class="h">Answered by a click on its picture.</p>');
    it.ans.forEach((a, i) => {
      const sel = take && T.pick[k] === i;
      const mark = done ? (sel ? (a.ok ? '✔' : '✘') : (a.ok ? '➜' : '○')) : (take ? '○' : (a.ok ? '✔' : '○'));
      L.push('<p class="a' + ((done || !take) && a.ok ? ' ok' : '') + '"><span class="m">' + mark + '</span> <b>' + String.fromCharCode(65 + i) + '</b> ' + esc(a.text) + '</p>');
      if (a.fb && (!take || (done && sel))) L.push('<p class="s">' + br(a.fb) + '</p>');
    });
    if (done && T.pick[k] == null) L.push('<p class="s">Not answered</p>');
    if (it.expl && (done || !take)) L.push('<p class="e">' + br(it.expl).replace(/https?:\/\/[^\s<>"']+?(?=[.,;:!?)\]]*(?:\s|<|$))/g, u => '<a href="' + u + '">' + u + '</a>') + '</p>');   // (dev1467)
    L.push('</div>');
    P.push(L.join(''));
  });
  if (done) P.push('<p class="sc">✔ your answer, right · ✘ your answer, wrong · ➜ the right answer</p>');
  const css = 'body{font-family:Georgia,"Times New Roman",serif;font-size:12pt;line-height:1.35;color:#000;margin:14mm;}'
    + 'h1{font-size:18pt;margin:0 0 4pt;}.sc{color:#333;margin:0 0 14pt;}'
    + '.q{break-inside:avoid;page-break-inside:avoid;margin:0 0 13pt;}.qt{margin:0 0 4pt;}'
    + '.a{margin:2pt 0 2pt 14pt;}.a.ok{font-weight:bold;}.m{display:inline-block;width:1.3em;}'
    + '.s{margin:0 0 3pt 36pt;font-size:10pt;color:#444;}.h{margin:0 0 4pt 14pt;font-size:10.5pt;font-style:italic;color:#333;}'
    + '.e{margin:5pt 0 0 14pt;font-size:10.5pt;border-left:2pt solid #888;padding-left:6pt;}';
  const old = document.getElementById('salQzPrint');
  if (old) old.remove();
  const fr = document.createElement('iframe');
  fr.id = 'salQzPrint';
  fr.setAttribute('aria-hidden', 'true');
  fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(fr);
  try {
    const d = fr.contentDocument;
    d.open();
    d.write('<!doctype html><html><head><meta charset="utf-8"><title>' + esc(Q.title) + '</title><style>' + css + '</style></head><body>' + P.join('') + '</body></html>');
    d.close();
    setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); setTimeout(() => { try { window.focus(); } catch (_) {} }, 0);   /* (dev1468) the keyboard back to the page: left in the hidden print frame, Alt+G and every other key went nowhere */ } catch (_) { if (typeof toast === 'function') toast('Printing did not start', 2200); } }, 200);
  } catch (_) { if (typeof toast === 'function') toast('Printing did not start', 2200); }
}
// The keys while the page is up; asked before every other listener
// (helpfloat.js). With the text in sight the editor has them, Esc too (it
// closes the editor, and the page goes with it); else nothing under the page
// gets a key. true = used here.
window._salQuizKey = function (e) {
  const Q = _vpQz;
  if (!Q) return _vpQzRetKey(e);   // (dev1464)
  if (Q.xe && !Q.xe.ov.isConnected) { _vpQzXeGone(Q.xe); if (_vpQz !== Q) return false; }
  if (Q.parked || document.getElementById('teSlideOverlay')) return false;
  if (window.salCb && typeof window.salCb.isOpen === 'function' && window.salCb.isOpen()) return false;
  const used = () => { e.preventDefault(); e.stopImmediatePropagation(); return true; };
  const xeUp = !!(Q.xe && Q.textOn && Q.mode === 'edit');
  // (dev1464) Alt+G on the All at once page = Check answers, for any viewer (on the developer's page it stays Play)
  if (Q.mode === 'take' && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyG') { if (!e.repeat) _vpQzCheck(); return used(); }
  if (Q.edit && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
    if (e.code === 'KeyA') { if (!e.repeat) _vpQzMode(Q.mode === 'take' ? 'edit' : 'take'); return used(); }
    if (e.code === 'KeyG') { if (!e.repeat) _vpQzPlay(); return used(); }
    if (e.code === 'KeyT' && Q.mode === 'edit') { if (!e.repeat) _vpQzText(!Q.textOn); return used(); }
    if (e.code === 'KeyV' && !xeUp) {   // the text again (with it in sight, Alt+V is the editor's: a new question)
      if (!e.repeat) { if (Q.mode === 'take') _vpQzMode('edit'); if (_vpQz === Q && !Q.textOn) _vpQzText(true); }
      return used();
    }
  }
  if (xeUp) return false;
  if (e.key === 'Escape') { if (!e.repeat) _vpQzBack(); return used(); }
  if ((e.key === 'Enter' || e.key === ' ') && !e.ctrlKey && !e.altKey && !e.metaKey) {
    const a = document.activeElement;
    if (a && a.classList && a.classList.contains('sqz-ans') && Q.el.contains(a)) { if (!e.repeat) a.click(); return used(); }
  }
  // Ctrl+V and Ctrl+X would still reach T's highlighted cell as a paste or a cut
  if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.code === 'KeyV' || e.code === 'KeyX')) return used();
  e.stopImmediatePropagation();
  return true;
};
window._vpQuizOpen = _vpQuizOpen;
window._vpQuizClose = _vpQuizClose;
// Alt+V in V on a question row (shown as its text, or being played): V is left
// and the quiz page opens. Where V cannot be left, the page goes over it.
function _vpQuizFromV() {
  const row = window._vpCurrentRow;
  if (!_vpIsQq(row)) return;
  if (window._lockedUid || window._vpReturnTo || window._fromShareableMenu) { _vpQuizOpen(row, { mode: 'take' }); return; }
  _vpQzRet = null;   // (dev1464) this row's page, not the one V was opened from
  vpClose();
  setTimeout(() => _vpQuizOpen(row, { edit: true }), 0);
}

// A text page of several pages: they belong to the first one.
function _vpStillTurn(page) {
  window._vpStillPage = page;
  const st = window._vpStill;
  if (!st || st.kind !== 'text' || st.away === page > 0) return;
  st.away = page > 0;
  if (window.salCb && window.salCb.isOpen()) window.salCb.close();
  if (typeof window.salOvClose === 'function') window.salOvClose();
  if (!st.away) { st.vid.again(); st.mount(); }
}
// …and its panel: as beside a video, without the frames.
function _vpStillPanel(st, opt) {
  if (st.away) {
    if (typeof toast === 'function') toast('Overlays and questions belong to the first page: go there (←) first', 2600);
    return;
  }
  const live = () => window._vpStill === st && st.host.isConnected;
  const off = () => {
    st.vid.stand(false);
    st.host.style.pointerEvents = 'none';
    if (live() && !st.away) { st.vid.again(); st.mount(); }   // as a viewer opens it
  };
  st.reset(); st.blur();
  st.vid.stand(true);
  st.host.style.pointerEvents = 'auto';   // no zoom, no swipe and no typing underneath
  st.mount();
  const up = window.salCb.openV({
    row: st.row, host: st.host, vid: st.vid, still: true, live: live,
    now: () => st.vid.currentTime, dur: () => 0,
    togglePlay: () => {}, seek: () => {}, play: () => {},
    remount: () => { if (live()) st.mount(); },
    onClose: off
  }, opt || null);
  if (up === false) off();
}

function _vpCmdPanel(opt) {
  const cbx = window.salCb;
  if (!cbx || typeof cbx.openV !== 'function') return;
  if (cbx.isOpen()) { cbx.close(); return; }
  if (typeof _isUserMode === 'function' && _isUserMode()) return;
  if (window._vpStill && !window._vpStill.play) { _vpStillPanel(window._vpStill, opt); return; }   // (dev1354)
  const st = _vpState, row = window._vpCurrentRow;
  const host = document.getElementById('grid-fs-video');
  const vid = st && st.player && st.player.el;
  if (!st || !row || !host || !vid || vid.tagName !== 'VIDEO' || st.isYT
      || st.slideshowNoLoop || document.getElementById('slideshowOverlay') || _vpNoExpandActive) {
    if (typeof toast === 'function') toast('ControlOverlay commands: open a video FILE, a picture or a text page in V first', 2200);   // (dev1316) renamed
    return;
  }
  const live = () => _vpState === st && vid.isConnected;
  cbx.openV({
    row: row, host: host, vid: vid, live: live,
    now: () => vid.currentTime || 0,
    dur: () => vid.duration || 0,
    togglePlay: () => { if (live()) vpTogglePlay(); },
    seek: (t) => { if (live()) { if (_vpIsPlaying()) _vpPauseNow(); _vpSeekAbsolute(t); } },
    // (dev1311) the Pause form's "play it from 2 s before"
    play: () => {
      if (!live()) return;
      try { const p = vid.play(); if (p && p.catch) p.catch(() => {}); } catch (_) {}
      vpUpdatePlayBtn();
    },
    // the picture follows what was just written: the overlay lines always, the
    // popup and the end choices when one of those changed (a Pause is read
    // with the overlay lines)
    remount: (kind) => {
      if (!live()) return;
      try { if (typeof window.salOvMount === 'function') window.salOvMount(host, vid, row); } catch (_) {}
      if (kind !== 'ov' && kind !== 'ovend' && kind !== 'pause') _vpVcMountRow(host, vid, row, false);
    },
    // (dev1317) the popup forms' G: their popup, as the form has it, over the
    // first frame (r = a stand-in row with the form's text); r = null puts the
    // row's own back, its opening box only while the video still stands at 0
    vcShow: (r, skipOpen) => {
      if (!live()) return;
      _vpVcMountRow(host, vid, r || row, false, !!skipOpen, row);
    }
  }, opt || null);
}

// (dev1323) Alt+V on T: the focused row opens in V with the ControlOverlay
// panel beside it, on the row's first overlay (the panel waits on its list
// when there is none). Phil: no V first. The panel needs the video element,
// so it waits for V to have mounted it (3 s at most).
function _vpOpenCoFromT() {
  let row = null;
  if (typeof focus !== 'undefined' && focus !== null && typeof vr === 'function') {
    const di = vr(focus.r);
    if (di >= 0 && di < data.length) row = data[di];
  }
  if (!row) { if (typeof toast === 'function') toast('Select a row first', 1500); return; }
  // (dev1463) a question row (ltype q): its quiz page, the text beside the quiz
  if (_vpIsQq(row)) { _vpQuizOpen(row, { edit: true }); return; }
  _vpCoOpenRow(row, { first: true });
}
// A row in V with the ControlOverlay panel beside it. opt = what the panel
// opens on (grid.js cbOpenV): first = the row's first command, (dev1464) qq =
// the line that asks that question ("3307.2").
function _vpCoOpenRow(row, opt) {
  const gOvl = document.getElementById('gridOverlay');
  if (gOvl && gOvl.style.display !== 'flex') {
    gOvl.style.display = 'flex';
    window._vpForcedGridFromT = true;   // as V does: vpClose hides it again
  }
  gridOpenFullscreen(row);
  let n = 0;
  const wait = () => {
    const st = _vpState, el = st && st.player && st.player.el, sl = window._vpStill;
    if ((sl && sl.row === row && sl.host.clientWidth > 0) || st && st.row === row && (st.isYT || st.imageMode || el)) {
      if (window.salCb && !window.salCb.isOpen()) _vpCmdPanel(opt);
      return;
    }
    if (++n < 180 && document.getElementById('gridFullscreen').style.display === 'flex') requestAnimationFrame(wait);
  };
  requestAnimationFrame(wait);
}
window._vpOpenCoFromT = _vpOpenCoFromT;

// (dev1319) On a video FILE in V:
//   Ctrl+Alt+wheel = one frame on (down) / back (up), the video paused.
//   Alt+wheel = the earlier (down) / later (up) ControlOverlay command of this
//   row, opened in the panel (the panel opens if it is shut), the video at its
//   place. AutoHotkey's own Ctrl+Alt+wheel lets it through in the SLAM tab.
// A touchpad's many small moves add up to one notch.
let _vpAwAcc = 0, _vpAwLast = 0, _vpAwAlt = false;
function _vpAltWheel(e) {
  if (!e.altKey || e.shiftKey || e.metaKey) return;
  const fs = document.getElementById('gridFullscreen');
  if (!fs || fs.style.display !== 'flex') return;
  const st = _vpState, vid = st && st.player && st.player.el;
  if (window._vpStill) { if (e.ctrlKey || window._vpStill.play) return; }   // (dev1354) a picture or a text page: its commands, no frames
  else if (!st || st.isYT || !vid || vid.tagName !== 'VIDEO') return;
  const px = e.deltaMode === 1 ? e.deltaY * 33 : (e.deltaMode === 2 ? e.deltaY * 100 : e.deltaY);
  if (!px) return;
  e.preventDefault(); e.stopImmediatePropagation();   // not the page zoom of Ctrl+wheel
  _vpAwAlt = true;
  let dir = 0;
  if (Math.abs(px) >= 30) { dir = px > 0 ? 1 : -1; _vpAwAcc = 0; }
  else {
    if (e.timeStamp - _vpAwLast > 400) _vpAwAcc = 0;
    _vpAwAcc += px;
    if (Math.abs(_vpAwAcc) >= 60) { dir = _vpAwAcc > 0 ? 1 : -1; _vpAwAcc = 0; }
  }
  _vpAwLast = e.timeStamp;
  if (!dir) return;
  if (e.ctrlKey) {
    if (_vpIsPlaying()) _vpPauseNow();
    vpSeekRelative(dir * _vpFrameSec());
    return;
  }
  if (typeof _isUserMode === 'function' && _isUserMode()) return;
  const cbx = window.salCb;
  if (!cbx || typeof cbx.step !== 'function') return;
  if (!cbx.isOpen()) { _vpCmdPanel(); if (!cbx.isOpen()) return; }
  cbx.step(-dir);   // (dev1353) down = the earlier command, up = the later one (Phil)
}
// Alt let go after a wheel: not the browser's "Alt alone = its menu"
function _vpAltWheelKeyUp(e) {
  if (e.key !== 'Alt' || !_vpAwAlt) return;
  _vpAwAlt = false;
  e.preventDefault();
}

// (dev1326) ROW WHEEL (Phil). With T underneath, the plain mouse wheel = the
// next (down) / previous (up) row of T's list (its filter and order):
//   V opened from T  -> that row in V (any kind), T's focus follows;
//   Ie, Xe and E     -> that row in the editor for its kind, as N / J and the
//                       arrows do there (the arrows cannot in Xe: they move the cursor).
// A wheel over something that scrolls (a long text, the CO panel, a list) or
// over a box that uses the wheel itself stays theirs. One row a notch, at
// most one every 0.3 s. Not from G, not in a slideshow, not in user mode.
// (dev1327) Context first (Phil):
//   CO panel open in V -> the wheel = the next / previous CO command (as
//                         Alt+wheel), not the next row; a long list in the
//                         panel still scrolls, the recent-rows sheet too.
//   Xe                 -> the wheel scrolls a long text only once it has been
//                         CLICKED IN since this row opened (Xe puts the caret
//                         there by itself, so focus alone says nothing); a
//                         click elsewhere in Xe but the toolbar ends that.
//                         Not clicked in: the wheel over the text = rows.
let _salRwAcc = 0, _salRwLast = 0, _salRwAt = 0;
let _salXeTextOv = null;   // (dev1327) the Xe overlay whose text was last clicked in
window.addEventListener('pointerdown', function (e) {
  // (dev1333) a press in V outside the text frame: the V text page is no longer clicked in
  if (window._vpReaderActive && e.target !== window._vpReaderActive) window._vpReaderActive = null;
  const t = e.target, xo = document.getElementById('xe2Overlay');
  if (!xo || !t || !t.closest || !xo.contains(t)) return;
  if (t.closest('#xe2Editor')) _salXeTextOv = xo;
  else if (!t.closest('#xe2Toolbar')) _salXeTextOv = null;
}, true);
function _salWheelScrolls(t, stop) {
  for (let n = t; n && n.nodeType === 1; n = n.parentElement) {
    if (n.matches('input,textarea,select')) return true;
    const s = getComputedStyle(n);
    if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && n.scrollHeight > n.clientHeight + 1) return true;
    if (n === stop) break;
  }
  return false;
}
function _salRowWheel(e) {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.shiftKey || e.metaKey) return;
  if (typeof _isUserMode === 'function' && _isUserMode()) return;
  if (window._lockedUid || (typeof _slideshowState !== 'undefined' && _slideshowState)) return;
  if (typeof data === 'undefined' || typeof brGetVisibleRows !== 'function') return;
  const t = e.target;
  if (!t || !t.closest) return;
  const fromG = typeof _cameFromGrid !== 'undefined' && !!_cameFromGrid;
  const xo = document.getElementById('xe2Overlay');
  const eo = document.getElementById('video-editor-overlay');
  const fs = document.getElementById('gridFullscreen');
  const cbx = window.salCb;
  let ctx = '', stop = null, skipScroll = false;
  if (xo && xo.contains(t)) {
    if (fromG || !window.XE2 || typeof window.XE2.currentRow !== 'function' || !window.XE2.currentRow()) return;
    if (document.getElementById('teSlideOverlay') || (cbx && cbx.isOpen())) return;
    // (dev1327) over the text: clicked in = a long text scrolls (as before);
    // not clicked in = the row wheel, however long the text
    if (t.closest('#xe2Editor') && _salXeTextOv !== xo) skipScroll = true;
    ctx = 'xe'; stop = xo;
  } else if (eo && eo.contains(t) && eo.style.display !== 'none') {
    if (fromG || typeof eo._veStep !== 'function') return;
    ctx = 'e'; stop = eo;
  } else if (fs && fs.style.display === 'flex' && fs.contains(t)
             && cbx && cbx.isOpen() && typeof cbx.mode === 'function' && cbx.mode() === 'v') {
    // (dev1327) the CO panel is open: the wheel steps its commands
    if (typeof cbx.step !== 'function' || (cbx.sheetUp && cbx.sheetUp())) return;
    ctx = 'co'; stop = fs;
  } else if (fs && fs.style.display === 'flex' && fs.contains(t)) {
    if (window._fromShareableMenu || window._vpReturnTo || t.closest('.sal-cb')) return;
    const fromT = !!window._vpForcedGridFromT;
    const gOvl = document.getElementById('gridOverlay');
    if (!fromT && (fromG || (gOvl && gOvl.style.display === 'flex'))) return;   // G is underneath
    const cur = window._vpCurrentRow;
    if (!cur || cur._userLink) return;
    ctx = fromT ? 'v' : 'ie'; stop = fs;
  } else return;
  if (!skipScroll && !(ctx === 'e' && t.id === 've-swipe-catcher') && _salWheelScrolls(t, stop)) return;
  const px = e.deltaMode === 1 ? e.deltaY * 33 : (e.deltaMode === 2 ? e.deltaY * 100 : e.deltaY);
  if (!px) return;
  e.preventDefault(); e.stopPropagation();
  let dir = 0;
  if (Math.abs(px) >= 30) { dir = px > 0 ? 1 : -1; _salRwAcc = 0; }
  else {                                            // a touchpad: many small moves
    if (e.timeStamp - _salRwLast > 400) _salRwAcc = 0;
    _salRwAcc += px;
    if (Math.abs(_salRwAcc) >= 60) { dir = _salRwAcc > 0 ? 1 : -1; _salRwAcc = 0; }
  }
  _salRwLast = e.timeStamp;
  if (!dir || e.timeStamp - _salRwAt < 300) return;
  _salRwAt = e.timeStamp;
  if (ctx === 'co') { cbx.step(-dir); return; }   // (dev1327) (dev1353) down = earlier, up = later
  // (dev1352) What the FIRST notch is turned on counts for the whole run (Phil):
  // begun in Xe, every row that has ftext opens in Xe, a video too, also on the
  // way back; one without ftext opens in its own editor and the run goes on.
  if (ctx !== 'v') {
    const up = ctx === 'xe' ? window.XE2.currentRow()
      : (ctx === 'ie' ? window._vpCurrentRow : data[(window._brRows || [])[window._brIdx]]);
    if (!window._salXeRun || window._salXeRun.row !== up) window._salXeRun = { row: up, xe: ctx === 'xe' };
  }
  if (ctx === 'e') { eo._veStep(dir); return; }
  // the row of T next to the one up now
  const cur = ctx === 'xe' ? window.XE2.currentRow() : window._vpCurrentRow;
  const rows = brGetVisibleRows();
  window._brRows = rows;
  const di = data.indexOf(cur), fi = di >= 0 ? rows.indexOf(di) : -1;
  if (fi < 0) { if (typeof toast === 'function') toast('This row is not in T’s list (its filter?)', 1600); return; }
  const target = fi + dir;
  if (target < 0 || target >= rows.length) {
    if (typeof toast === 'function') toast('No more rows ' + (dir > 0 ? 'below' : 'above') + '.', 1400);
    return;
  }
  const next = data[rows[target]];
  if (!next) return;
  window._brIdx = target;
  if (ctx === 'v') { _vpSwapRow(next); return; }
  if (typeof window._veShowHopCover === 'function') window._veShowHopCover();
  if (ctx === 'xe') window.XE2.close(); else vpClose();
  if (typeof window.openEditorForRow === 'function') window.openEditorForRow(next);
}
window.addEventListener('wheel', _salRowWheel, { passive: false });
// (dev1326) V shows another row in place (V stays up, nothing of T shows
// through): the player that was up stops the way vpClose's "back to the row
// that opened this one" does, then the row opens. T's focus goes with it.
function _vpSwapRow(row) {
  try { _vpRevStop(); } catch (_) {}
  _vpSlimUndo = null;
  window._vpSetFraming = null;
  const st = _vpState;
  if (st && st.interval) clearInterval(st.interval);
  if (st && st.toolbarRO) { try { st.toolbarRO.disconnect(); } catch (_) {} st.toolbarRO = null; }
  if (st && st.player) {
    try {
      if (st.isYT) { st.player.stopVideo(); st.player.destroy(); }
      else if (typeof st.player.destroy === 'function') st.player.destroy();
    } catch (_) {}
  }
  if (window.stopCellVideoLoop) { window.stopCellVideoLoop('grid-fs-video'); window.stopCellVideoLoop('vp-sf-host'); }
  if (window._vpFSB && typeof window._vpFSB.cleanup === 'function') { try { window._vpFSB.cleanup(); } catch (_) {} window._vpFSB = null; }
  if (window._vpPopCtl) { try { window._vpPopCtl.destroy(); } catch (_) {} window._vpPopCtl = null; }
  if (window._vpFitCtl) { try { window._vpFitCtl.destroy(); } catch (_) {} window._vpFitCtl = null; }
  if (typeof window._setFocusToRow === 'function') { window._setFocusToRow(row); window._vpRwMoved = true; }
  gridOpenFullscreen(row);
}

function vpCloseX() {
  if (window._vpReturnTo) { vpClose(); return; }   // (dev1293) back to the slide that opened this row
  if (!window._lockedUid) { vpClose(); return; }
  // (dev1258) Opened from slam.com/play: go back to that list instead.
  if (typeof window._salBackToPlay === 'function' && window._salBackToPlay()) return;
  try { window.close(); } catch (_) {}
  setTimeout(() => {
    if (window.closed) return;
    if (typeof toast === 'function') toast(_salCloseTabMsg(), 3000);
  }, 250);
}
// (dev1258) Mac says Command+W; a phone has no keys, so it points at the tabs.
function _salCloseTabMsg() {
  const ua = navigator.platform || navigator.userAgent || '';
  if (typeof _isMobileDevice === 'function' && _isMobileDevice()) return 'Close this tab from your browser’s tab list';
  return /Mac|iPhone|iPad/i.test(ua) ? 'Press ⌘ Command+W to close this tab' : 'Press Ctrl+W to close this tab';
}
window._salCloseTabMsg = _salCloseTabMsg;
window.vpCloseX = vpCloseX;

function vpClose() {
  try { _vpRevStop(); } catch (_) {}   // (dev1278) no backward stepper outliving V
  // (dev0932) Peek mode ends with the viewer it dressed. Left set, the next V
  // opened from anywhere would silently lose its ⌃ tab.
  _vpNoExpandActive = false;
  // (dev0949) Slim chrome and the framing setter belong to the player that was
  // just torn down; left set, the next ordinary V would inherit a dressing it
  // never asked for and a closure over a dead host.
  _vpSlimActive = false;
  _vpSlimUndo = null;   // (dev0970) its closures hold the torn-down toolbar
  window._vpSetFraming = null;
  _vpSetPeekCaption('');
  // (dev1293) A popup line's UIDnnnn opened this row from a reader page:
  // closing it goes back to that page instead of out of V.
  window._vpEndClose = false;   // (dev1294) set by Xs for a popup line's row
  const _ret = window._vpReturnTo;
  if (_ret) {
    window._vpReturnTo = null;
    if (_vpState && _vpState.interval) clearInterval(_vpState.interval);
    if (_vpState && _vpState.player) {
      try {
        if (_vpState.isYT) { _vpState.player.stopVideo(); _vpState.player.destroy(); }
        else if (typeof _vpState.player.destroy === 'function') _vpState.player.destroy();
      } catch (_) {}
    }
    if (window.stopCellVideoLoop) window.stopCellVideoLoop('grid-fs-video');
    if (typeof window.salOvClose === 'function') { try { window.salOvClose(); } catch (_) {} }
    if (typeof window.salVcClose === 'function') { try { window.salVcClose(); } catch (_) {} }   // (dev1307)
    // (dev1307) Back to a video whose END choice opened this row: it comes
    // back on its last frame with the choices up (read in vpMountDirectVideo).
    window._salVcResume = _ret.vcEnd ? String(_ret.row.UID) : '';
    window._vpSectStart = _ret.sIdx;
    gridOpenFullscreen(_ret.row);
    return;
  }
  // (dev0902) The reader owned the tick write-back while it was up; anything
  // opened after it must not inherit a closure over this row. UNLESS Xs is on
  // top: a designation page tears this viewer down mid-preview, and Xs owns the
  // hook then (it pushes ticks into the live editor, and restores whatever it
  // displaced on its own close).
  if (!document.getElementById('teSlideOverlay')) window._salCbApply = null;
  // (dev0249) Locked-link mode: V was opened via ?i=NNN without /unlock.
  // Refuse to close — viewer can only see the one shared item; no path to
  // T/G/C.
  // (dev0315) Silently refuse. The old toast hinted "add /unlock to the
  // URL" — that's private dev info that gives away the unlock mechanism,
  // so it must not be shown to the public.
  if (window._lockedUid) {
    return;
  }
  // (zip0186) Close Annotate panel alongside Ie/V — it auto-opened with them,
  // so it should close too when returning to T. Arrow-hop navigation will
  // reopen A immediately in the next editor, so no visible gap.
  const _vpAnEl = document.getElementById('browseOverlay');
  if (_vpAnEl && _vpAnEl.style.display === 'flex') {
    if (typeof brSave === 'function') brSave();
    _vpAnEl.style.display = 'none';
    const _wrapEl = document.getElementById('wrap');
    if (_wrapEl) _wrapEl.style.marginRight = '';
    if (typeof brClearThumb === 'function') brClearThumb();
  }

  // Stop interval
  if (_vpState && _vpState.interval) clearInterval(_vpState.interval);
  // (dev1131) A SingleFrame freeze still warming up stops with the viewer.
  if (window.stopCellVideoLoop) window.stopCellVideoLoop('vp-sf-host');

  // (dev0741) Drop the toolbar-height observer with the toolbar it watched.
  if (_vpState && _vpState.toolbarRO) {
    try { _vpState.toolbarRO.disconnect(); } catch (_) {}
    _vpState.toolbarRO = null;
  }

  // (dev0406) Tear down the floating step button + its live intervals.
  if (window._vpFSB && typeof window._vpFSB.cleanup === 'function') {
    try { window._vpFSB.cleanup(); } catch (_) {}
    window._vpFSB = null;
  }

  window._vpCurrentRow = null; // (zip0178) clear tracked row
  window._vpSectNav = null;    // (dev0617) drop the text-slide section pager
  if (window._vpPopCtl) { window._vpPopCtl.destroy(); window._vpPopCtl = null; }   // (dev1293)
  if (window._vpFitCtl) { window._vpFitCtl.destroy(); window._vpFitCtl = null; }   // (dev1294)
  window._vpReaderMedia = null; // (dev1267)
  window._vpTextReader = false; // (dev0644) leaving the reader (if we were in it)
  
  // Stop/destroy YouTube or Vimeo player
  if (_vpState && _vpState.player) {
    try {
      if (_vpState.isYT) {
        _vpState.player.stopVideo();
        _vpState.player.destroy();
      } else if (typeof _vpState.player.destroy === 'function') {
        _vpState.player.destroy();
      }
    } catch(e) {}
  }
  
  // Also use stopCellVideoLoop as backup
  if (window.stopCellVideoLoop) window.stopCellVideoLoop('grid-fs-video');
  // (dev1308) the command panel beside this video
  if (window.salCb && typeof window.salCb.close === 'function') { try { window.salCb.close(); } catch (_) {} }
  // (dev1218) …and the insets laid over this video (grid.js salOvMount)
  if (typeof window.salOvClose === 'function') { try { window.salOvClose(); } catch (_) {} }
  if (typeof window.salVcClose === 'function') { try { window.salVcClose(); } catch (_) {} }   // (dev1307)
  window._vpStill = null;   // (dev1354)
  window._salVcResume = '';

  // (dev0281) If this V was driven by the slideshow, hand its final mute/speed/
  // A-B state back so the choices persist to the next video this session.
  if (_vpState && _vpState.slideshowNoLoop && typeof window._slideshowCaptureVp === 'function') {
    try { window._slideshowCaptureVp(_vpState); } catch (_) {}
  }

  // (dev0288) Tear down crop overlay listeners (ResizeObserver + document
  // pointermove/up) before dropping _vpState — otherwise they leak per V open.
  if (_vpState && _vpState.crop && typeof _vpState.crop.dispose === 'function') {
    try { _vpState.crop.dispose(); } catch (_) {}
  }

  _vpState = null;
  const fs = document.getElementById('gridFullscreen');
  fs.style.display = 'none';
  fs.onclick = null;
  // (dev0637) Tear down the floating section-page arrows (they live on fs,
  // outside content, so the content wipe never reaches them).
  const _sectArr = fs.querySelector('#vpSectArrows');
  if (_sectArr) _sectArr.remove();
  // If V forced gridOverlay open from T (no real grid underneath), hide it
  // again so we land back on T instead of a blank dark overlay.
  if (window._vpForcedGridFromT) {
    const _gOvl = document.getElementById('gridOverlay');
    if (_gOvl) _gOvl.style.display = 'none';
    window._vpForcedGridFromT = false;
    // (dev1326) the wheel moved V to other rows: T shows the last one
    if (window._vpRwMoved) {
      window._vpRwMoved = false;
      try {
        if (typeof render === 'function') render();
        if (typeof focus !== 'undefined' && focus !== null && typeof _tScrollRowIntoView === 'function') _tScrollRowIntoView(focus.r);
      } catch (_) {}
    }
  }
  document.removeEventListener('keydown', vpKeyHandler, true);
  window.removeEventListener('wheel', _vpAltWheel, { capture: true });   // (dev1319)
  window.removeEventListener('keyup', _vpAltWheelKeyUp, true);
  // (dev0644) Re-sync sectioned grid cells to the reader's last page
  // (_salSectIdxByUid) so ↓/Esc lands with the t cell "back in frame".
  if (typeof window._gridSectionSyncAll === 'function') window._gridSectionSyncAll();
  // Restore focus to main document so hotkeys work immediately
  document.body.setAttribute('tabindex', '-1');
  document.body.focus();
  // (dev0316) Return-to-menu hook. When V was launched from the user-
  // mode shareable menu ("I"), there's no real G underneath — vpClose's
  // _vpForcedGridFromT branch already hid the empty gridOverlay above.
  // Re-mount the menu so the viewer lands back on home instead of a
  // black screen. Direct /tshare links never set this flag (they run
  // in locked-mode and refuse to close).
  if (window._fromShareableMenu) {
    window._fromShareableMenu = false;
    if (typeof window._showShareableMenu === 'function') {
      setTimeout(() => window._showShareableMenu(), 50);
    }
  }
  // (dev1464) V was showing the picture of a question, opened by a double click
  // on its card of the quiz page: back to that page (_vpQzBackFrom)
  if (_vpQzRet) { const _qr = _vpQzRet; _vpQzRet = null; setTimeout(() => _vpQzBackFrom(_qr), 0); }
  // Note: we stay on grid (don't close it)
}

function vpKeyHandler(e) {
  if (document.getElementById('gridFullscreen').style.display !== 'flex') return;

  // (dev1357) A question row: Ctrl+V plays its questions, and stops playing
  // them; Esc while they are played goes back to where that was started.
  if (e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && e.code === 'KeyV' && _vpIsQq(window._vpCurrentRow)) {
    const _t = e.target, _tag = _t && _t.tagName;
    if (!(_tag === 'INPUT' || _tag === 'TEXTAREA' || (_t && _t.isContentEditable))) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat) _vpQqToggle();
      return;
    }
  }
  if (e.key === 'Escape' && window._vpStill && window._vpStill.play) {
    e.preventDefault(); e.stopImmediatePropagation();
    window._vpStill.quit();
    return;
  }
  // (dev1463) Alt+V on a question row, shown as its text or being played: its
  // quiz page (_vpQuizFromV), the text beside the quiz
  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyV' && _vpIsQq(window._vpCurrentRow)
      && !(typeof _isUserMode === 'function' && _isUserMode())) {
    const _t = e.target, _tag = _t && _t.tagName;
    if (!(_tag === 'INPUT' || _tag === 'TEXTAREA' || (_t && _t.isContentEditable))) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat) _vpQuizFromV();
      return;
    }
  }

  // (dev1308) Alt+V = the video commands panel beside the video. While it is
  // up it takes the keys itself (grid.js _salCbKey, called ahead of this
  // handler), Alt+V included, which closes it again.
  // (dev1354) …and on a picture or a text page Ctrl+V as well (on a video that
  // is the toolbar's switch, below)
  if (((e.altKey && !e.ctrlKey) || (e.ctrlKey && !e.altKey && window._vpStill && !(typeof _isUserMode === 'function' && _isUserMode())))
      && !e.metaKey && !e.shiftKey && e.code === 'KeyV') {
    const _t = e.target, _tag = _t && _t.tagName;
    if (!(_tag === 'INPUT' || _tag === 'TEXTAREA' || (_t && _t.isContentEditable))) {
      e.preventDefault(); e.stopImmediatePropagation();
      _vpCmdPanel({ first: true });   // (dev1323) on the first overlay
      return;
    }
  }

  // (dev1474) Alt+C on a video opened from disk into VECT: the same file in
  // the lossless Cutter (LLC), with A, B and the playhead. v there comes back.
  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyC' && _vectCutterPath(window._vpCurrentRow)) {
    const _t = e.target, _tag = _t && _t.tagName;
    if (!(_tag === 'INPUT' || _tag === 'TEXTAREA' || (_t && _t.isContentEditable))) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat) _vectToCutter();
      return;
    }
  }

  // (dev0724) A crop text box being typed into owns the keyboard: ↑ / ↓ resize
  // the text, Esc ends the entry, everything else is a character. The test is
  // e.target and NOT an "am I editing" flag on purpose — core.js's "Esc blurs
  // the focused field" rule runs first (window-capture beats this document one)
  // and would clear such a flag before we ever saw the key, letting Escape fall
  // through to vpClose and take the whole video down mid-sentence.
  if (e.target && e.target.classList
      && e.target.classList.contains('vp-crop-text-input')) {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault(); e.stopImmediatePropagation();
      _vpTextNudgeSize(e.key === 'ArrowUp' ? 1 : -1);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopImmediatePropagation();
      _vpTextEndEdit();
      return;
    }
    return;
  }

  // (dev0969) A selected STOPWATCH takes the same two arrows, from one step
  // further out: it never holds the caret, so the block above cannot see them.
  // Placed before the menu guard on purpose — the menu is where you turn a
  // stopwatch on, and resizing it the moment it appears should not need the
  // menu dismissed first.
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && _vpTextClockSelected()) {
    e.preventDefault(); e.stopImmediatePropagation();
    _vpTextNudgeSize(e.key === 'ArrowUp' ? 1 : -1);
    return;
  }
  // (dev1086) …and a selected ARROW takes them as thicker / thinner, the keys a
  // caption sizes its type with. Above the menu guard for the stopwatch's
  // reason: the menu is where the arrow was just restyled.
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && _vpArrowSelected()) {
    e.preventDefault(); e.stopImmediatePropagation();
    _vpArrowNudge(e.key === 'ArrowUp' ? 1 : -1);
    return;
  }

  // (dev0749) A text box's own menu, or the saved-text list, owns the keyboard
  // while it is up: its letters are answers to the question on screen. Both
  // register their handlers AFTER this one, so without standing down here the
  // key would be acted on twice — picking "1 second" for a pause would also
  // stamp a clip mark, and Escape would close the whole video rather than the
  // menu in front of it.
  if (document.getElementById(VP_TEXT_MENU_ID) ||
      document.getElementById(VP_TEXT_PICK_ID)) return;

  // (dev0867) The colour panel owns the keyboard while one of its controls has
  // focus: ← / → nudge a slider and must not also frame-step the video, and Esc
  // must shut the panel rather than the whole player. This handler is on
  // document-capture, so it is the one that has to stand down — the panel's own
  // listener then gets the key.
  if (e.target && e.target.closest && e.target.closest('#vp-color-panel')) return;

  // (dev1086) A selected arrow: Delete / Backspace remove it, and Esc lets go
  // of it — rather than closing the whole player under a half-placed arrow.
  if (_vpArrowSelected()) {
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault(); e.stopImmediatePropagation();
      _vpArrowDeleteSelected();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopImmediatePropagation();
      _vpArrowDeselect();
      return;
    }
  }

  // (dev1436) Delete in V opened from T = delete this row, as on T (core.js).
  if (e.key === 'Delete' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && window._vpForcedGridFromT) {
    const _t = e.target, _tag = _t && _t.tagName;
    if (!(_tag === 'INPUT' || _tag === 'TEXTAREA' || _tag === 'SELECT' || (_t && _t.isContentEditable))
        && (e.repeat || window._tDeleteShown())) {
      e.preventDefault(); e.stopImmediatePropagation();
      return;
    }
  }

  // (dev0344) Esc closes V / Ie back to T (re-enabled — was removed in zip0186).
  // vpClose() handles teardown and silently refuses in locked-share mode, so no
  // separate guard is needed here.
  if (e.key === 'Escape') {
    e.preventDefault(); e.stopImmediatePropagation();
    vpClose();
    return;
  }

  // (dev0981) Ctrl+V = the ▴/▾ switch above the timeline's end: thin strip ↔
  // full toolbar, in V and Vss alike. Nothing upstream takes it — core.js's
  // dispatcher bails on modifiers, Vss's handler stands down while a video
  // slide is up, and the grid's Ctrl+V paste-source bails whenever V is open.
  // Above the no-player return, so it works before the mount lands; and a
  // focused field keeps its paste.
  if ((e.key === 'v' || e.key === 'V' || e.code === 'KeyV') && e.ctrlKey
      && !e.altKey && !e.metaKey && !e.shiftKey) {
    const _t = e.target, _tag = _t && _t.tagName;
    const _inField = _tag === 'INPUT' || _tag === 'TEXTAREA' || !!(_t && _t.isContentEditable);
    if (!_inField && _vpSlimToggleable()) {
      e.preventDefault(); e.stopPropagation();
      vpToggleSlimChrome();
      return;
    }
  }

  // (dev0617) ←/→ page through a sectioned fullscreen text slide. Only set for
  // multi-section text opens.
  // (dev0644) Slide paging WINS everywhere — including a designation page with
  // a live video (dev0643 frame-stepped there; user verdict: moving the slide
  // takes priority). Frame-stepping a video page is Shift+←/→ — shifted arrows
  // skip this block and fall through to the frame-step block below, which
  // doesn't care about modifiers.
  // (dev0701) …with one exception: a video page whose video is PAUSED. Pausing
  // is the deliberate "I want to look at this frame" act, so there the plain
  // arrows frame-step (falling through to the block below). Playing video, or
  // no video at all (text / image / G page) → the arrows page the slide.
  if (window._vpSectNav && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      && !e.shiftKey && !_vpIsPausedNow()) {
    e.preventDefault(); e.stopPropagation();
    window._vpSectNav(e.key === 'ArrowRight' ? 1 : -1);
    return;
  }

  // (dev0644) In the text reader (a t cell expanded via ↑ / swipe-right), ↓
  // returns to the grid — vpClose re-syncs the sectioned cell so it lands
  // "back in frame" on the reader's last page. Applies on designation media
  // pages too (the flag is re-armed there). ↑ is consumed but inert, so it
  // can't fall through to the Iu/Ie row-navigation below (which would hop to
  // an unrelated row from inside a lesson).
  if (window._vpTextReader && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'ArrowDown') vpClose();
    return;
  }

  // (zip0178) ArrowUp / ArrowDown — navigate filtered rows while in image
  // fullscreen (Iu / Ie).  Skipped when a video player is active (video
  // Left/Right frame-step is the relevant key there, and the video editor
  // handles its own ArrowUp/Down navigation separately).
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    if (_vpState && _vpState.player) {
      // (dev0286) During a slideshow video, ↑ / ↓ mark / un-mark the current
      // slide for deletion — same as image slides. The slideshow's own key
      // handler stands down while a video plays, so route it here. Standalone
      // V (no slideshowNoLoop) keeps ignoring vertical arrows.
      if (_vpState.slideshowNoLoop && typeof window._slideshowMarkCurrent === 'function') {
        e.preventDefault(); e.stopPropagation();
        window._slideshowMarkCurrent(e.key === 'ArrowUp');
        return;
      }
      // (dev1224) ↑ / ↓ = volume, 10% a press; ↑ also lifts a mute
      e.preventDefault(); e.stopPropagation();
      _vpNudgeVolume(e.key === 'ArrowUp' ? 0.1 : -0.1);
      return; // video — image-row nav doesn't apply
    }
    e.preventDefault(); e.stopPropagation();
    // (dev0668) A link the viewer added themselves ("Add your own") is NOT in
    // `data`, so data.indexOf below returns -1 and ↑/↓ would hop to an
    // unrelated collection row. There is no row list to walk here — stand down.
    if (window._vpCurrentRow && window._vpCurrentRow._userLink) return;
    // (zip0185) Always reseed _brRows from the current filter so navigation
    // walks the live filtered T (not a stale snapshot).
    window._brRows = (typeof brGetVisibleRows === 'function')
      ? brGetVisibleRows() : (window._brRows || []);
    const rows = window._brRows;
    const curRow = window._vpCurrentRow;
    const di = (curRow && typeof data !== 'undefined') ? data.indexOf(curRow) : -1;
    const curFi = di >= 0 ? rows.indexOf(di) : -1;
    const step = e.key === 'ArrowDown' ? 1 : -1;
    let target = curFi + step;
    // (dev1350) a viewer does not walk into a question row (it holds the answers)
    if (typeof _isUserMode === 'function' && _isUserMode()) {
      while (rows[target] != null && data[rows[target]] && String(data[rows[target]].ltype || '').trim().toLowerCase() === 'q') target += step;
    }
    if (target < 0 || target >= rows.length) {
      if (typeof toast === 'function')
        toast('No more rows ' + (step > 0 ? 'below' : 'above') + '.', 1400);
      return;
    }
    window._brIdx = target;
    const nextRow = (typeof data !== 'undefined') ? data[rows[target]] : null;
    if (!nextRow) return;
    // (zip0185) Cover so T doesn't flash through during the close→open swap.
    if (typeof window._veShowHopCover === 'function') window._veShowHopCover();
    vpClose();
    openEditorForRow(nextRow);
    return;
  }
  
  // (dev1267) Text reader: Space plays / pauses the page's video (the reader
  // has no player of its own, so the block below would ignore it).
  if (e.key === ' ' && window._vpReaderMedia && iframeReaderUp()
      && window._vpReaderMedia.toggle()) {
    e.preventDefault(); e.stopPropagation();
    return;
  }
  function iframeReaderUp() {
    const f = document.querySelector('#gridFullscreen iframe');
    return !!(f && f.isConnected && f.style.visibility !== 'hidden');
  }

  if (!_vpState || !_vpState.player) return;
  
  // Space = play/pause
  if (e.key === ' ') {
    e.preventDefault();
    vpTogglePlay();
    return;
  }
  
  // (dev0286) Left / Right:
  //   • Playing slideshow video → close and move to prev / next slide
  //     (mirrors the L↔R swipe gesture).
  //   • Otherwise → step one frame (~1/30 s). If the video is playing, pause
  //     it first so the single-frame step is actually visible.
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    // (dev1078) Ctrl+← / Ctrl+→ = previous / next keyframe (disk video).
    if (e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
      e.stopPropagation();
      _vpKeyframeJump(e.key === 'ArrowRight' ? 1 : -1);
      return;
    }
    // (dev0725) ⇧← / ⇧→ jump to the START / END of the clip — the A and B marks,
    // or the ends of the video when they aren't set yet. Crop-overlay-only, so
    // shifted arrows keep their frame-step meaning on a PM lesson page (dev0644).
    if (e.shiftKey && _vpCropHolding()) {
      e.stopPropagation();
      if (_vpIsPlaying()) _vpPauseNow();
      const el  = _vpState.player && _vpState.player.el;
      const dur = (el && Number.isFinite(el.duration)) ? el.duration : 0;
      const at  = (e.key === 'ArrowLeft')
        ? ((_vpState.aPoint != null) ? _vpState.aPoint : 0)
        : ((_vpState.bPoint != null) ? _vpState.bPoint : dur);
      _vpSeekAbsolute(at);
      if (typeof toast === 'function') {
        toast((e.key === 'ArrowLeft' ? '⏮ start' : '⏭ end') + ' of clip · ' +
              at.toFixed(2) + 's' +
              ((e.key === 'ArrowLeft' ? _vpState.aPoint : _vpState.bPoint) == null
                 ? ' (no mark — the video’s own end)' : ''), 1600);
      }
      return;
    }
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    // (dev0718) A crop in progress pins the show to this video, so the arrows
    // keep their frame-step meaning — which is what you want when nudging a
    // crop's in/out points anyway.
    if (_vpState.slideshowNoLoop && _vpIsPlaying() && !_vpCropHolding()) {
      if (window._slideshowVideoSwipe) window._slideshowVideoSwipe(dir);
      if (typeof vpClose === 'function') vpClose();
      return;
    }
    if (_vpIsPlaying()) _vpPauseNow();   // pause so the frame-step shows
    vpSeekRelative(dir / 30);
    return;
  }
  
  // M = mute toggle
  // (dev0719) …except while the crop overlay is open, where M belongs to the
  // OUTPUT: it decides whether the rendered clip carries a soundtrack (the bar
  // says which). Muting the PLAYER during a crop is still one click away on the
  // V toolbar's 🔇, so nothing is lost by handing the key over.
  if (e.key === 'm' || e.key === 'M') {
    e.preventDefault();
    if (_vpCropHolding()) { _vpCropToggleAudio(); return; }
    vpToggleMute();
    return;
  }

  // (dev0789) V = deshake strength, but only while the crop overlay is open —
  // that is the only place the setting means anything, and it is where the bar
  // chip showing it lives. Left-hand key, next to C.
  if ((e.key === 'v' || e.key === 'V') && _vpCropHolding()) {
    e.preventDefault();
    _vpCropCycleDeshake();
    return;
  }

  // (dev0970) …and everywhere else on a video, v flips between the slim strip
  // and the full toolbar. It used to close V (the registry's V toggle), which
  // Esc, ✕ and the swipe all still do; core.js stands down for this letter
  // whenever _vpSlimToggleable says yes, so the two can't both fire. Pictures
  // and the timeline-less embeds keep the old close.
  if ((e.key === 'v' || e.key === 'V') && !e.ctrlKey && !e.metaKey && !e.altKey
      && _vpSlimToggleable()) {
    e.preventDefault(); e.stopPropagation();
    vpToggleSlimChrome();
    return;
  }

  // (dev0867) B = the colour panel, while the crop overlay is open. B is the one
  // free left-hand letter here: core.js claims it only when the GRID is open and
  // V is not, and it is deliberately absent from that file's letter-dispatch
  // list, so nothing upstream eats it. (This note used to say `x` was taken by
  // the X screen. It IS in core.js's letter-dispatch list, but that whole
  // handler bails on an open crop since dev0747, so `x` reaches us too — it is
  // eXpand as of dev0925.)
  // (dev0925) x = eXpand, while the crop overlay is open: zoom the timeline onto
  // the A→B cut. core.js's window-capture dispatcher normally routes `x` to
  // the X screen, but dev0747 made that whole handler bail on an open crop, so
  // the letter arrives here untouched — no per-letter bail is needed.
  if ((e.key === 'x' || e.key === 'X') && _vpCropHolding()) {
    e.preventDefault(); e.stopPropagation();
    _vpCropToggleExpand();
    return;
  }

  if ((e.key === 'b' || e.key === 'B') && _vpCropHolding()) {
    e.preventDefault(); e.stopPropagation();
    if (typeof window.vpColorToggle === 'function') window.vpColorToggle();
    return;
  }

  // (dev0287→0749) R used to toggle the disk-info caption. It is now simply
  // always on — it is the answer to "what am I looking at", which is not a
  // question that comes and goes — so the key is gone and R is free again.

  // (dev0288) C = toggle crop overlay. T = swap landscape↔portrait aspect
  // (only while overlay is visible). Both no-op when no crop state exists.
  // (dev0982) ⇧C = captions on a YouTube / Vimeo video (sticky, silent). A disk
  // video has no such captions and keeps ⇧C as the crop toggle below.
  if (e.key === 'C' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey
      && _vpState && !_vpState.crop
      && !(_vpState.player && _vpState.player.isDirectVideo)) {
    e.preventDefault(); e.stopPropagation();
    vpToggleCC();
    return;
  }
  if (e.key === 'c' || e.key === 'C') {
    if (!_vpState || !_vpState.crop) return;
    e.preventDefault(); e.stopPropagation();
    _vpCropToggle();
    return;
  }
  // (dev0790) ⇧T = let go of the ratio lock (or take the current shape as the
  // new lock). Bare t still swaps the two locked ratios, and is the one press
  // back from free — see _vpCropSwapAspect.
  if (e.key === 't' || e.key === 'T') {
    if (!_vpState || !_vpState.crop) return;
    if (_vpState.crop.el.container.style.display === 'none') return;
    e.preventDefault(); e.stopPropagation();
    if (e.shiftKey) _vpCropToggleFree(); else _vpCropSwapAspect();
    return;
  }

  // (dev0724) W = widen/narrow the cheat-sheet · E = drop a text box on the
  // frame. Both gated to a visible crop overlay, like T above, so the letters
  // stay free elsewhere. (The zoom box moved off K onto Z — see below.)
  //
  // E also needs a bail in core.js's window-capture dispatcher, which runs
  // FIRST and would otherwise open the row editor: `e` is a registry hotkey and
  // — unlike `w` — its fn doesn't stand down while V is up.
  if (e.key === 'w' || e.key === 'W') {
    if (!_vpCropHolding()) return;
    e.preventDefault(); e.stopPropagation();
    _vpCropHelpToggleWidth();
    return;
  }

  // (dev1086) ⇧E drops an ARROW — the shape twin of E's text box. core.js bails
  // whole while the crop is open, so the capital reaches here untouched. Above
  // the E test below, which would otherwise take either case.
  if (e.key === 'E' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
    if (!_vpCropHolding()) return;
    e.preventDefault(); e.stopPropagation();
    _vpArrowAdd();
    return;
  }

  // (dev0724) E drops a text box on the frame. (dev0864) With the overlay CLOSED
  // it used to open a saved `.edit`; that whole feature is gone, so E outside a
  // crop session is nobody's key again.
  if (e.key === 'e' || e.key === 'E') {
    if (!_vpCropHolding()) return;
    e.preventDefault(); e.stopPropagation();
    _vpTextAdd();
    return;
  }

  // (dev0725) ⇧F = the whole frame, no crop. Capital only — bare f still walks
  // the playhead +5 frames below. Like `e`/`w` it needs a core.js bail, which
  // otherwise spends ⇧F on "clear all filters".
  if (e.key === 'F') {
    if (!_vpCropHolding()) return;
    e.preventDefault(); e.stopPropagation();
    _vpCropFullFrame();
    return;
  }

  // (dev0672) z toggles the ⤢ embed-zoom arm — the keyboard twin of the toolbar
  // button. Gated on that button existing, so it only ever fires on a
  // cross-origin embed (IG/TikTok) and leaves z free everywhere else — including
  // the crop-rotate below, which is why this sits ABOVE it: that block returns
  // outright when there is no crop overlay, so anything after it never runs.
  //
  // dev0612 ruled out a key gate here because the play click moves focus into
  // the frame and the parent stops seeing keydown. That is no longer true: the
  // IG mount recaptures focus (dev0671), so the key survives a play.
  if ((e.key === 'z' || e.key === 'Z') && document.getElementById('vp-embed-zoom')) {
    e.preventDefault(); e.stopPropagation();
    _vpEmbedZoomArm(!window._vpEmbedZoomArmed);
    if (typeof toast === 'function') {
      toast(window._vpEmbedZoomArmed
        ? '⤢ zoom armed — hold to enlarge · drag to pan · double-click = usual size · z to hand it back'
        : '⤢ zoom off — the picture is the player’s again', 1800);
    }
    return;
  }

  // (dev0724) Z = arm / disarm the zoom box (was K in dev0720). It sits BELOW
  // the embed-zoom block above, which returns outright when its toolbar button
  // exists — and it never does here, since the crop overlay only mounts on disk
  // videos while ⤢ only exists on a cross-origin embed. Nothing is shadowed.
  // (dev0919) ⇧Z = where the move STARTS, stamped at the playhead (press it
  // again to take it away). It has to come first: `e.key` is the capital 'Z'
  // when shift is down, and the arm/disarm below accepts either case.
  if (e.key === 'Z' && e.shiftKey) {
    if (!_vpCropHolding()) return;
    e.preventDefault(); e.stopPropagation();
    _vpKenStampFrom();
    return;
  }
  if (e.key === 'z' || e.key === 'Z') {
    if (!_vpCropHolding()) return;
    e.preventDefault(); e.stopPropagation();
    _vpKenToggle();
    return;
  }

  // (dev0777) R = stamp a track keyframe · ⇧R = clear the track. R has been free
  // since dev0749 retired the disk-info toggle, and neither case is claimed
  // elsewhere, so no core.js bail is needed the way `e` and `w` needed one.
  if (e.key === 'r') {
    if (!_vpCropHolding()) return;
    e.preventDefault(); e.stopPropagation();
    _vpTrackStamp();
    return;
  }
  if (e.key === 'R') {
    if (!_vpCropHolding()) return;
    e.preventDefault(); e.stopPropagation();
    _vpTrackClear();
    return;
  }

  // (dev0777) Q = let the rect grow past the edge of the picture · ⇧Q = grow it
  // until the source's short axis is fully inside.
  if (e.key === 'q') {
    if (!_vpCropHolding()) return;
    e.preventDefault(); e.stopPropagation();
    _vpCropBleedToggle();
    return;
  }
  if (e.key === 'Q') {
    if (!_vpCropHolding()) return;
    e.preventDefault(); e.stopPropagation();
    _vpCropBleedFit();
    return;
  }

  // (dev0318/dev0724) 1 / 2 = rotate the crop frame −/+ 0.5° (straighten) —
  // they took this over from Z / X so Z could become the zoom. Gated to a
  // visible crop overlay like T, so they pass through in any other context
  // (core.js only claims digits for the grid when V is NOT on top of it).
  if (e.key === '1' || e.key === '2') {
    if (!_vpCropHolding()) return;
    e.preventDefault(); e.stopPropagation();
    const s = _vpState.crop;
    if (s.setAngle) s.setAngle(s.angle + (e.key === '1' ? -0.5 : 0.5));
    return;
  }

  // (dev0908) − / + / 0 — the MAGNIFIER, and only while the crop overlay is up.
  // Not letters: 1 and 2 are the tilt here, and every free left-hand letter in
  // this handler is already spoken for. These three are what every other viewer
  // in the world uses for the same thing, and nothing else in V wants them.
  if (_vpCropHolding() &&
      (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_' || e.key === '0')) {
    e.preventDefault(); e.stopPropagation();
    _vpCropStepZoom(e.key === '0' ? 0 : ((e.key === '+' || e.key === '=') ? 1 : -1));
    return;
  }

  // (dev0749) a / f — the clip's start / end at the frame you are on (again to
  // clear), the keyboard twins of the A and B buttons. They took this over from
  // ⇧A / ⇧B, which no longer mark anything: one row of left-hand keys now does
  // the whole job, with the two marks on the outside and the frame-step between
  // them.
  //
  // s / d — one frame back / forward, the ← / → twins. (dev0719's ±5 jumps are
  // gone with a and f; the toolbar ◀ ▶ still nudge a mark in place, one frame a click since dev1059.)
  //
  // All four are gated to an OPEN crop overlay, which is exactly when the
  // cheat-sheet listing them is on screen. Outside it the letters stay free,
  // and they must: review mode rates with a/s/d/f and a plain slideshow uses d
  // for the folder picker.
  // (dev0790) ⇧A — the whole video as the clip: A on the first frame, B on the
  // last. Most of what comes through here is "take this file and re-encode /
  // crop it", and hunting for both ends with a and f to say so was silly.
  //
  // NOT gated on the crop overlay, unlike a / f below: a plain lossless trim of
  // a whole file is exactly the case this saves the most work on. core.js has a
  // matching bail so ⇧A doesn't open the Annotate screen when crop is closed.
  if (e.key === 'A') {
    const pel = _vpState && _vpState.player && _vpState.player.el;
    if (!pel) return;                                     // YT/embed — leave it alone
    if (!document.getElementById('vp-a') || !document.getElementById('vp-b')) return;
    e.preventDefault(); e.stopPropagation();
    _vpMarkWholeVideo();
    return;
  }

  if (e.key === 'a' || e.key === 'f') {
    if (!_vpCropHolding()) return;
    // The buttons themselves must be mounted — vpUpdateABStyle writes straight
    // into them, and an embed-only toolbar (IG/TikTok) has no A/B pair.
    if (!document.getElementById('vp-a') || !document.getElementById('vp-b')) return;
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'a') vpToggleA(); else vpToggleB();
    return;
  }
  if (e.key === 's' || e.key === 'd') {
    if (!_vpCropHolding()) return;
    e.preventDefault(); e.stopPropagation();
    if (_vpIsPlaying()) _vpPauseNow();   // pause so the step is actually visible
    vpSeekRelative((e.key === 's' ? -1 : 1) / 30);
    return;
  }

  // (dev0667) L — save the current A→B as a user loop (same as the AB💾 button).
  // Follows the ASDF/G convention: inert unless BOTH points are set, so the key
  // stays free everywhere else.
  if (e.key === 'l' || e.key === 'L') {
    if (!_vpState || _vpState.aPoint == null || _vpState.bPoint == null) return;
    e.preventDefault(); e.stopPropagation();
    vpSaveAB();
    return;
  }

  // (dev0293) G — Go: save the A→B segment of the current disk video.
  // No crop overlay visible → lossless stream copy. Crop overlay visible →
  // crop+scale re-encode (current crop path). Prompts for an ID; filename
  // template `Base~id~YYYYMMDD-HHMMSS~{full | size~aspect~crop}~.mp4`.
  // No-op (passes through) when AB not set OR not a disk video.
  if (e.key === 'g' || e.key === 'G') {
    if (!_vpState || _vpState.aPoint == null || _vpState.bPoint == null) return;
    const row = window._vpCurrentRow;
    if (!row || !row._directVideoFile) return;
    e.preventDefault(); e.stopPropagation();
    _vpGoSave();
    return;
  }

  // (dev0943) J — this frame as a JPEG (the JPG button's key). No A/B test: a
  // photograph has no span, only a moment, so what it saves is whatever is
  // under the playhead. It does need the crop box OPEN, since "the outlined
  // area" is the whole instruction — _vpFrameSave says so rather than guessing
  // when it isn't.
  if (e.key === 'j' || e.key === 'J') {
    if (!_vpState || !_vpState.crop) return;
    const row = window._vpCurrentRow;
    if (!row || !row._directVideoFile) return;
    e.preventDefault(); e.stopPropagation();
    _vpFrameSave({ fromButton: true });
    return;
  }
}

// (dev0286) Synchronous play-state probe. Both player shapes expose a sync
// getPlayerState() (YT native; the direct-video wrapper at vpMountDirectVideo).
// State 1 = playing for both. Used by the keyboard handler to decide between
// frame-step (paused) and slide-navigate (playing slideshow video).
// (dev0703) ── THE horizontal-swipe rule, V/PM side ──────────────────────────
// Twin of slideshow.js _slideshowHorizSwipe, so one sentence covers the whole
// app: plain ← = PREVIOUS VIEW, plain → = next slide, ⇧← / ⇧→ = previous / next
// slide. "Slide" means whatever this page is paging: a PM lesson deck section
// (window._vpSectNav) or, for a video opened from the slideshow, a show slide.
//
// Before dev0703 a plain horizontal swipe on a PM page paged the deck and never
// closed V, which is exactly the inconsistency this rule removes — plain ← now
// leaves, the same as on every other fullscreen page.
//
// Callers have already established a real horizontal swipe at ~1× zoom.
// Returns true when it acted (the caller then stops).
function _vpHorizSwipe(dx, shift) {
  const right = dx > 0;
  const inSS  = !!(_vpState && _vpState.slideshowNoLoop);

  if (window._vpSectNav) {                       // PM — a paged lesson deck
    if (shift || right) { window._vpSectNav(right ? 1 : -1); return true; }
    // plain ← falls through to the exit below
  } else if (inSS) {                             // a slideshow video
    if (shift || right) {
      if (window._slideshowVideoSwipe) window._slideshowVideoSwipe(right ? 1 : -1);
      vpClose();
      return true;
    }
  } else if (right) {
    return false;                                // ordinary V: nothing "forward"
  }

  // plain ← — leave for the previous view. Inside a slideshow that means the
  // whole show, not just this video (slideshowClose tears V down with it).
  if (inSS && typeof slideshowClose === 'function') { slideshowClose(); return true; }
  vpClose();
  return true;
}

function _vpIsPlaying() {
  if (!_vpState || !_vpState.player) return false;
  if (_vpState._rev) return true;   // (dev1278) playing backward counts as playing
  try { return _vpState.player.getPlayerState() === 1; } catch (_) { return false; }
}

// (dev0701) The strict counterpart: TRUE only when a video is genuinely paused
// — not merely "not playing". YT's unstarted (-1), ended (0) and buffering (3)
// states must NOT read as paused, or a PM page would frame-step the arrows
// before the viewer ever pressed play. Vimeo has no sync state getter (its
// getPaused() is a promise), so it answers false and keeps paging the slides;
// Shift+←/→ still frame-steps there.
// (dev0701) Best duration available RIGHT NOW, in seconds, or 0. The poller's
// cached _vpState.duration first (one tick old at worst), then the media
// element for a direct/disk video, then YT's sync getDuration(). Vimeo's is a
// promise, so it only ever answers through the cache.
// (dev0925) ── The timeline's scale ──────────────────────────────────────────
//
// Normally the bar spans the whole video. With eXpand armed (x, crop overlay)
// it spans the A→B cut plus a margin, so a short trim gets the full width of
// the screen to be adjusted in: A:2.7 to B:4.9 in a 2:01 clip is 1.8% of the
// bar, about thirty pixels, in which no mark can be placed to better than a
// tenth of a second. Zoomed, those 2.2 seconds get the whole bar.
//
// While zoomed the bar is a LINEAR ruler over that window and nothing else —
// in particular the Selected/segment concatenation stands down, because video
// time is not linear across a concatenated bar and the marks being placed are
// in video time. Every conversion between time and pixels on the bar goes
// through here, so there is one definition of the scale rather than five:
//   _tlTimeAt         Ctrl / Alt click → a time
//   _vpScrubTo        a plain drag → a seek
//   place()           the A, B and zoom lines → a position
//   vpUpdateTimeline  the playhead, the progress fill, the segment bands
const VP_TL_PAD = 0.15;   // margin each side, as a fraction of the cut's length

// The window x freezes onto. Frozen, not re-fitted as the marks move: a
// magnifier that slid while you nudged under it would defeat the point. The
// marks travel across a fixed ruler and the shaded ends show how much of it
// the cut still fills. The margin is what keeps both marks ON the bar with
// room outside them — pinned exactly to A and B they would sit on the two end
// pixels and there would be no way left to drag either one outward.
function _vpTlFitWindow() {
  const dur = _vpDurNow() || 0;
  if (!dur || !_vpState) return null;
  const ap = _vpState.aPoint, bp = _vpState.bPoint;
  if (ap == null || bp == null) return null;
  const a = Math.min(ap, bp), b = Math.max(ap, bp);
  if (b - a < 0.05) return null;
  const pad = (b - a) * VP_TL_PAD;
  const t0 = Math.max(0, a - pad), t1 = Math.min(dur, b + pad);
  return (t1 - t0 >= 0.05) ? { t0: t0, t1: t1 } : null;
}

// What the bar spans right now. Tied to an OPEN crop overlay: that is where x
// lives and where the chip naming the scale lives, so closing the crop hands
// the bar back at full scale rather than leaving it magnified with nothing on
// screen owning the state. The flag survives, so re-opening picks it up again.
function _vpTlWindow() {
  const dur = _vpDurNow() || 0;
  const full = { t0: 0, t1: dur, span: dur, zoomed: false };
  if (!dur || !_vpState || !_vpState.abExpand || !_vpState.tlWin) return full;
  if (!_vpCropHolding()) return full;
  const t0 = Math.max(0, _vpState.tlWin.t0);
  const t1 = Math.min(dur, _vpState.tlWin.t1);
  if (t1 - t0 < 0.05) return full;
  return { t0: t0, t1: t1, span: t1 - t0, zoomed: true };
}

// Time → percent across the bar. Can land outside 0–100 when zoomed; callers
// decide whether to clamp (the playhead) or hide (a mark that is off the bar).
function _vpTlPctOf(t) {
  const w = _vpTlWindow();
  return (w.span > 0) ? ((t - w.t0) / w.span) * 100 : 0;
}

// Fraction across the bar (0–1) → time.
function _vpTlTimeAtFrac(f) {
  const w = _vpTlWindow();
  return w.t0 + Math.max(0, Math.min(1, f)) * w.span;
}

// (dev1070) The bar AS DRAWN. In Selected mode (unzoomed) the bar lays the
// segments end to end — the playhead and the bands have used that layout since
// dev0258 — but the A/B lines and Ctrl-click still went through the linear
// whole-video scale, so a B set on the playhead drew where that time sits in
// the FULL video, nowhere near the playhead. These two put marks and clicks
// through the same concatenation. A time outside every segment has no place on
// that bar: null, and its line hides.
function _vpBarConcat() {
  return !!(_vpState && _vpState.isSelected && _vpState.segs && _vpState.segs.length
    && !_vpTlWindow().zoomed);
}
function _vpBarPctOf(t) {
  if (!_vpBarConcat()) return _vpTlPctOf(t);
  const total = _vpSelectedTotal(), pos = _vpSelectedPos(t);
  return (pos != null && total > 0) ? (pos / total) * 100 : null;
}
function _vpBarTimeAtFrac(f) {
  if (!_vpBarConcat()) return _vpTlTimeAtFrac(f);
  const segs = _vpState.segs;
  const pos = Math.max(0, Math.min(1, f)) * _vpSelectedTotal();
  let cumul = 0;
  for (let i = 0; i < segs.length; i++) {
    if (pos < cumul + segs[i].dur || i === segs.length - 1)
      return segs[i].start + Math.max(0, Math.min(segs[i].dur, pos - cumul));
    cumul += segs[i].dur;
  }
  return _vpTlTimeAtFrac(f);
}

function _vpDurNow() {
  if (!_vpState || !_vpState.player) return 0;
  if (_vpState.duration > 0) return _vpState.duration;
  const p = _vpState.player;
  try {
    if (p.el && isFinite(p.el.duration) && p.el.duration > 0) return p.el.duration;
    if (_vpState.isYT) { const d = p.getDuration(); if (d > 0) return d; }
  } catch (_) {}
  return 0;
}

function _vpIsPausedNow() {
  if (!_vpState || !_vpState.player) return false;
  try { return _vpState.player.getPlayerState() === 2; } catch (_) { return false; }
}

function _vpPauseNow() {
  if (!_vpState || !_vpState.player) return;
  const p = _vpState.player;
  _vpRevStop();   // (dev1278) a backward play stops too
  try { if (_vpState.isYT) p.pauseVideo(); else p.pause(); } catch (_) {}
  vpUpdatePlayBtn();
}

// (dev0765) ── ZOOM MEANS "HOLD IT THERE" ──────────────────────────────────
// Magnifying is a request to STUDY one frame, and everything that was moving
// under it fights that: the video plays on past the very thing being looked at,
// and if a slideshow put the video on screen its clock keeps ticking toward the
// next slide. So the first push past the zoom threshold stops both — which is
// the rule the show already applies to its own images (slideshow.js dev0268),
// now extended to V, the one place a zoom did not stop anything.
//
// Callers own the "only once" latch (see _vApply / _iApply): after this fires
// the reader is free to press play again and pan around a running video, and
// each pan re-enters _vApply — re-pausing there would make a zoomed video
// impossible to watch. Dropping back to 1× re-arms the latch.
function _vpZoomStopPlayback() {
  try { if (_vpIsPlaying()) _vpPauseNow(); } catch (_) {}
  try {
    if (typeof window._slideshowZoomPause === 'function') window._slideshowZoomPause();
  } catch (_) {}
}

// (dev1087) ── HOLD-ZOOM GROWS FROM THE MOUSE ────────────────────────────────
// Both V branches draw a zoom as translate(t) scale(s) about the element's own
// centre C, so the picture point under the pointer m sits at (m − C − t) / s.
// Growing s → s2 with only s changing slides that point outward, away from the
// mouse. Keeping it put needs t2 = (m − C) − (s2 / s)·(m − C − t).
// `c` and `m` must be in the same frame: _vpCenterOf maps a rect's centre
// through rotateXY, the same mapping the pointer goes through.
function _vpZoomAt(c, m, s, tx, ty, s2) {
  const k = s2 / s, dx = m.x - c.x, dy = m.y - c.y;
  return { tx: dx - k * (dx - tx), ty: dy - k * (dy - ty) };
}
function _vpCenterOf(el) {
  const r = el.getBoundingClientRect();
  const p = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
  return window.rotateXY ? window.rotateXY(p) : { x: p.clientX, y: p.clientY };
}

// (dev1088) ── ONE HOLD-ZOOM, THREE PRESSES ──────────────────────────────────
// The engine behind every desktop hold-to-enlarge: V video (host), V picture
// (img) and slideshow stills (slideshow.js). The press picks the mode:
//   plain  hold LMB        grows from the mouse (dev1087); stops on release
//   ctrl   Ctrl+hold LMB   the spot under the mouse glides to the middle over
//                          VP_HZ_GLIDE_MS while it grows. Letting go stops the
//                          growing; the glide always finishes.
//   shift  Shift+hold LMB  the same glide, and it carries on growing to the
//                          maximum by itself after you let go. Any new press or
//                          a double-click stops it.
// Space+hold was asked for first and can't work as a held modifier: Space is
// play/pause on key-DOWN and auto-repeats, and Phil's AHK script turns
// `LButton & Space` into Backspace.
//
// o = { mode, c, m, max, get() → {s,tx,ty}, set(s,tx,ty), alive() }
//   c  the zoomed element's untransformed centre, in the pointer's frame. In all
//      three places that is also the middle of the view, which is where the
//      glide lands.
//   m  the pointer when the zoom starts.
// Same ramp as before: 0.015/tick rising by 0.003 to 0.12, 20 ticks a second.
const VP_HZ_GLIDE_MS = 1500;   // (dev1090) was 500
function _vpHoldZoom(o) {
  const z0 = o.get();
  // The picture point under the pointer: screen = c + t + s·q.
  const q = { x: (o.m.x - o.c.x - z0.tx) / z0.s, y: (o.m.y - o.c.y - z0.ty) / z0.s };
  const glide = o.mode === 'ctrl' || o.mode === 'shift';
  const toMax = o.mode === 'shift';
  const t0 = performance.now();
  let m = o.m, held = true, step = 0.015, u = glide ? 0 : 1, id = null;
  function stop() { if (id) { clearInterval(id); id = null; } }
  function tick() {
    if (o.alive && !o.alive()) { stop(); return; }
    const z = o.get();
    const growing = (held || toMax) && z.s < o.max;
    const s2 = growing ? Math.min(o.max, z.s + step) : z.s;
    if (growing) step = Math.min(0.12, step + 0.003);
    let tx, ty;
    if (glide) {
      u = Math.min(1, (performance.now() - t0) / VP_HZ_GLIDE_MS);
      const e = u * u * (3 - 2 * u);                  // eases in and out
      const px = o.m.x + (o.c.x - o.m.x) * e;          // where q belongs now
      const py = o.m.y + (o.c.y - o.m.y) * e;
      tx = px - o.c.x - s2 * q.x;
      ty = py - o.c.y - s2 * q.y;
    } else {
      const t = _vpZoomAt(o.c, m, z.s, z.tx, z.ty, s2);
      tx = t.tx; ty = t.ty;
    }
    o.set(s2, tx, ty);
    if (!growing && u >= 1) stop();
  }
  id = setInterval(tick, 50);
  return {
    move(p) { m = p; },                                // plain mode follows the pointer
    release() { held = false; if (!toMax && u >= 1) stop(); },
    running: () => id !== null,
    stop
  };
}
window._vpHoldZoom = _vpHoldZoom;
window._vpCenterOf = _vpCenterOf;

function vpTogglePlay() {
  if (!_vpState || !_vpState.player) return;
  const p = _vpState.player;
  // (dev1278) Backward: ▶ / Space start and stop the reverse stepper instead.
  if (_vpState._rev) { _vpRevStop(); vpUpdatePlayBtn(); return; }
  if (_vpState.reverse && _vpRevCan()) {
    p.getPaused().then(paused => {
      if (!paused) { p.pause(); return; }
      _vpRevStart();
    });
    return;
  }
  if (_vpState.isYT) {
    const state = p.getPlayerState();
    if (state === 1) p.pauseVideo();
    else { _vpOnceRestart(p.getCurrentTime(), false); _vpSeekIntoLoop(p.getCurrentTime()); _vpYtNudgePlay(p); }   // (dev0642)
  } else {
    p.getPaused().then(paused => {
      if (!paused) { p.pause(); return; }
      return Promise.resolve(p.getCurrentTime()).then(ct => {
        ct = _vpOnceRestart(ct, false);   // (dev1278) OnePlay stopped at the end → from the start
        _vpSeekIntoLoop(ct); p.play();
      });
    });
  }
  vpUpdatePlayBtn();
}

// (dev1278) ── LOOP / ONEPLAY and FORWARD / BACKWARD ─────────────────────────
// Loop (the default) goes round again at the end of what is playing: A→B, the
// Selected segments, or (new) the whole video in Full. OnePlay stops there
// instead; the next ▶ starts it again from the beginning (from the END when
// playing backward). Not in a slideshow — that still closes V at the end.
//
// Backward needs a <video> element (disk / R2 / direct files): HTML video has
// no negative playback rate in Chrome, so the picture is stepped back by
// seeking, on a clock that runs at the chosen speed. A seek still decoding is
// waited for, so a heavy file drops frames rather than slowing down. YouTube,
// Vimeo and the social embeds can only go forward.
function _vpOnePlayStored() {
  try { return localStorage.getItem('vpOnePlay') === '1'; } catch (_) { return false; }
}
function _vpPaintPlayModeBtns() {
  const st = _vpState;
  const lb = document.getElementById('vp-loopmode');
  const db = document.getElementById('vp-dir');
  if (lb) {
    const once = !!(st && st.onePlay);
    lb.innerHTML = once ? '⇥' : '🔁';   // (dev1279) play once to the end: an arrow to a stop bar
    lb.title = once
      ? 'OnePlay: stops at the end (click for Loop)'
      : 'Loop: goes round again at the end (click for OnePlay)';
    lb.style.fontSize = once ? '18px' : '';
    lb.style.background = once ? '#330' : '';
    lb.style.borderColor = once ? '#fc0' : '';
    lb.style.color = once ? '#fc0' : '';
  }
  if (db) {
    const back = !!(st && st.reverse);
    db.innerHTML = back ? '⏪' : '⏩';
    db.title = back
      ? 'Playing BACKWARD (click for forward)' + (_vpRevCan() ? '' : ' — this player can only go forward')
      : 'Playing forward (click for backward)';
    db.style.background = back ? '#303' : '';
    db.style.borderColor = back ? '#f6f' : '';
    db.style.color = back ? '#f6f' : '';
  }
}
function vpToggleLoopMode() {
  if (!_vpState) return;
  _vpState.onePlay = !_vpState.onePlay;
  try { localStorage.setItem('vpOnePlay', _vpState.onePlay ? '1' : '0'); } catch (_) {}
  _vpPaintPlayModeBtns();
}
function vpToggleDirection() {
  const st = _vpState;
  if (!st) return;
  if (!st.reverse && !_vpRevCan()) {
    if (typeof toast === 'function') toast('Backward play works on disk and direct videos only, not on this player');
    return;
  }
  st.reverse = !st.reverse;
  window._vpReverseOn = st.reverse;
  _vpPaintPlayModeBtns();
  _vpPaintMuteBtn();   // (dev1279) the speaker now speaks for this direction
  // Playing now → carry on playing, the other way.
  const p = st.player;
  if (!p) return;
  if (st._rev) { _vpRevStop(); p.play(); vpUpdatePlayBtn(); return; }
  if (st.reverse) {
    Promise.resolve(p.getPaused()).then(paused => {
      if (paused) return;
      p.pause();
      _vpRevStart();
    });
  }
}
function _vpRevCan() {
  return !!(_vpState && _vpState.player && _vpState.player.el && !_vpState.isYT);
}
// What a forward play runs from / a backward play runs back to, and the other end.
function _vpPlaySpan(st) {
  const r = _vpLoopRange(st);
  if (r) return { lo: r.a, hi: r.b, ab: true };
  const dur = st.duration || (st.player && st.player.el && st.player.el.duration) || 0;
  if (st.isSelected && st.segs && st.segs.length && !_vpTlWindow().zoomed) {
    const s = st.segs[Math.min(st.segIdx || 0, st.segs.length - 1)];
    return { lo: s.start, hi: Math.min(s.start + s.dur, dur || Infinity), seg: true };
  }
  return { lo: 0, hi: dur };
}
// A OnePlay that stopped at the end and a ▶ on the same spot: start over.
// Returns the time play should start from.
function _vpOnceRestart(ct, backward) {
  const st = _vpState;
  if (!st || st._onceAt == null) return ct;
  const at = st._onceAt;
  st._onceAt = null;
  if (Math.abs(ct - at) > 0.25) return ct;          // moved since: play from there
  if (st.isSelected && st.segs && st.segs.length && !_vpLoopRange(st) && !_vpTlWindow().zoomed) {
    st.segIdx = backward ? st.segs.length - 1 : 0;
  }
  const sp = _vpPlaySpan(st);
  const t = backward ? Math.max(sp.lo, sp.hi - 0.01) : sp.lo;
  _vpSeekAbsolute(t);
  return t;
}
function _vpOnceStop(st, t) {
  st._onceAt = t;
  vpUpdatePlayBtn();
}
function _vpRevStart() {
  const st = _vpState;
  if (!_vpRevCan()) return;
  const vid = st.player.el;
  try { vid.pause(); } catch (_) {}
  let t = _vpOnceRestart(vid.currentTime, true);
  const sp = _vpPlaySpan(st);
  // At (or before) the start of the span there is nothing behind: begin at its end.
  if (t <= sp.lo + 0.02 || t > sp.hi) t = Math.max(sp.lo, sp.hi - 0.01);
  if (Math.abs(vid.currentTime - t) > 0.001) vid.currentTime = t;
  const rv = { t: t, set: t, last: performance.now(), raf: 0 };
  st._rev = rv;
  const tick = (now) => {
    if (_vpState !== st || st._rev !== rv || !st.player || st.player.el !== vid) return;
    const dt = Math.min(0.25, (now - rv.last) / 1000);
    rv.last = now;
    // A scrub, frame step or A/B nudge moved the playhead: carry on from there.
    if (!vid.seeking && Math.abs(vid.currentTime - rv.set) > 0.3) rv.t = vid.currentTime;
    rv.t -= dt * (st.speed || 1);
    const s = _vpPlaySpan(st);
    if (rv.t > s.hi) rv.t = s.hi;
    if (rv.t <= s.lo) {
      if (s.seg && !s.ab && st.segs.length > 1 && (st.segIdx > 0 || !st.onePlay)) {
        // Back into the previous segment (round to the last after the first).
        st.segIdx = (st.segIdx - 1 + st.segs.length) % st.segs.length;
        const p = st.segs[st.segIdx];
        rv.t = p.start + p.dur - 0.01;
      } else if (st.onePlay) {
        rv.set = s.lo;
        vid.currentTime = s.lo;
        st._rev = null;
        _vpRevAudioStop(st);   // (dev1279)
        _vpOnceStop(st, s.lo);
        return;
      } else {
        rv.t = Math.max(s.lo, s.hi - 0.01);
      }
    }
    if (!vid.seeking && Math.abs(vid.currentTime - rv.t) > 0.0005) {
      rv.set = rv.t;
      try { vid.currentTime = rv.t; } catch (_) {}
    }
    _vpRevAudioSync(st, rv.t);   // (dev1279) backward sound, if it's on
    rv.raf = requestAnimationFrame(tick);
  };
  // (dev1279) A slideshow reuses the state: a buffer from another video is dropped.
  if (st._revBuf && st._revBufSrc !== (vid.currentSrc || vid.src)) st._revBuf = null;
  if (st.revSound) _vpRevAudioLoad(st);
  rv.raf = requestAnimationFrame(tick);
  vpUpdatePlayBtn();
}
function _vpRevStop() {
  const st = _vpState;
  if (!st || !st._rev) return;
  try { cancelAnimationFrame(st._rev.raf); } catch (_) {}
  st._rev = null;
  _vpRevAudioStop(st);   // (dev1279)
}

// (dev1279) ── BACKWARD SOUND ─────────────────────────────────────────────────
// A <video> stepped backward plays no audio. For sound, the file's audio track
// is fetched once, decoded and reversed (Web Audio), then played from the spot
// matching the picture at the chosen speed (pitch drops / rises with it). Each
// tick compares where the sound is with where the picture is; a jump (a wrap,
// the next segment, a scrub, a new speed) restarts the sound at the picture.
// Videos over VP_REV_AUDIO_MAX_SEC are refused: decoded audio is ~0.4 MB a
// second. A file whose server doesn't allow the page to read it (no CORS)
// can't have backward sound; it says so and stays silent.
const VP_REV_AUDIO_MAX_SEC = 20 * 60;
const _vpRevBufCache = {};   // src → Promise<AudioBuffer> (reversed)
let _vpAudioCtx = null;
function _vpGetAudioCtx() {
  if (!_vpAudioCtx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    _vpAudioCtx = new C();
  }
  if (_vpAudioCtx.state === 'suspended') { try { _vpAudioCtx.resume(); } catch (_) {} }
  return _vpAudioCtx;
}
function _vpRevAudioBuf(vid) {
  const src = vid.currentSrc || vid.src;
  if (!src) return Promise.reject(new Error('no source'));
  if (_vpRevBufCache[src]) return _vpRevBufCache[src];
  const ctx = _vpGetAudioCtx();
  if (!ctx) return Promise.reject(new Error('no Web Audio'));
  const pr = fetch(src)
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
    .then(ab => new Promise((res, rej) => ctx.decodeAudioData(ab, res, rej)))
    .then(buf => {
      for (let c = 0; c < buf.numberOfChannels; c++) buf.getChannelData(c).reverse();
      return buf;
    });
  _vpRevBufCache[src] = pr;
  pr.catch(() => { delete _vpRevBufCache[src]; });
  return pr;
}
function _vpToggleRevSound() {
  const st = _vpState;
  if (!st) return;
  if (!st.revSound) {
    const vid = st.player && st.player.el;
    if (!vid || st.isYT) {
      if (typeof toast === 'function') toast('Backward sound works on disk and direct videos only');
      return;
    }
    if ((vid.duration || 0) > VP_REV_AUDIO_MAX_SEC) {
      if (typeof toast === 'function') toast('Too long for backward sound (over ' + (VP_REV_AUDIO_MAX_SEC / 60) + ' min)');
      return;
    }
    st.revSound = true;
    window._vpRevSoundOn = true;
    _vpGetAudioCtx();          // inside the click, so the browser lets it sound
    _vpRevAudioLoad(st);
  } else {
    st.revSound = false;
    window._vpRevSoundOn = false;
    _vpRevAudioStop(st);
  }
  _vpPaintMuteBtn();
}
function _vpRevAudioLoad(st) {
  const vid = st.player && st.player.el;
  if (!vid || st._revBuf || st._revLoading) return;
  st._revLoading = true;
  if (typeof toast === 'function') toast('Getting the sound ready to play backward…', 1500);
  const src = vid.currentSrc || vid.src;
  _vpRevAudioBuf(vid).then(buf => {
    st._revLoading = false;
    st._revBuf = buf;
    st._revBufSrc = src;
  }).catch(err => {
    st._revLoading = false;
    if (_vpState === st) {
      st.revSound = false;
      window._vpRevSoundOn = false;
      _vpPaintMuteBtn();
    }
    if (typeof toast === 'function') toast('No backward sound for this video (' + (err && err.message || 'could not read its audio') + ')', 3000);
  });
}
function _vpRevAudioStop(st) {
  if (!st || !st._revSrc) return;
  try { st._revSrc.node.stop(); } catch (_) {}
  try { st._revSrc.node.disconnect(); } catch (_) {}
  st._revSrc = null;
}
// Called every backward tick with the picture's time t.
function _vpRevAudioSync(st, t) {
  if (!st.revSound || !st._revBuf) { _vpRevAudioStop(st); return; }
  const ctx = _vpGetAudioCtx();
  if (!ctx) return;
  const rate = st.speed || 1;
  const s = st._revSrc;
  if (s) {
    const heard = s.t0 - (ctx.currentTime - s.c0) * s.rate;
    if (s.rate === rate && Math.abs(heard - t) < 0.15) return;
    _vpRevAudioStop(st);
  }
  const buf = st._revBuf;
  const off = buf.duration - t;              // reversed: video time t sits here
  if (off < 0 || off >= buf.duration) return;
  if (!st._revGain) {
    st._revGain = ctx.createGain();
    st._revGain.connect(ctx.destination);
  }
  st._revGain.gain.value = _vpVolNow();
  const node = ctx.createBufferSource();
  node.buffer = buf;
  node.playbackRate.value = rate;
  node.connect(st._revGain);
  try { node.start(0, off); } catch (_) { return; }
  st._revSrc = { node: node, t0: t, c0: ctx.currentTime, rate: rate };
}

// (dev1071) ── WHAT PLAY LOOPS OVER ─────────────────────────────────────────
// Nudging A or B never starts playback (it pauses and parks on the mark); play
// starts with Space / ▶, and what it loops over depends on the last thing done:
//   nudged A  → A … A+2 s   (stops short at B)
//   nudged B  → B−2 s … B   (starts no earlier than A)
//   otherwise → A … B, until a click on the bar OUTSIDE A→B; then free play over
//               what the bar shows (its zoomed window, the Selected segments,
//               or the whole video) until a click lands back inside A→B.
// Setting, clearing or Ctrl-clicking a mark, or any click on the bar, ends a
// nudge's 2 s mode (vpUpdateABStyle / _vpScrubTo clear abLastAdj). The step
// panel runs its own seeks, so everything stands down while it is open.
const VP_NUDGE_PLAY_SEC = 2;
function _vpLoopRange(st) {
  if (!st || window._vpFSB) return null;
  const A = st.aPoint, B = st.bPoint;
  const both = (A != null && B != null && B > A);
  if (st.abLastAdj === 'a' && A != null) {
    let b = both ? Math.min(A + VP_NUDGE_PLAY_SEC, B) : A + VP_NUDGE_PLAY_SEC;
    if (st.duration > 0) b = Math.min(b, st.duration);
    return (b > A) ? { a: A, b: b } : null;
  }
  if (st.abLastAdj === 'b' && B != null) {
    const a = both ? Math.max(B - VP_NUDGE_PLAY_SEC, A) : Math.max(0, B - VP_NUDGE_PLAY_SEC);
    return (B > a) ? { a: a, b: B } : null;
  }
  if (!both) return null;
  if (!st.abSuspended) return { a: A, b: B };
  const w = _vpTlWindow();
  return w.zoomed ? { a: w.t0, b: w.t1 } : null;
}
// A play that starts outside the range starts at its beginning — so after a
// B nudge (playhead parked ON B) Space plays the 2 s leading up to B.
function _vpSeekIntoLoop(ct) {
  const r = _vpLoopRange(_vpState);
  if (r && !(ct >= r.a - 0.01 && ct < r.b - 0.01)) _vpSeekAbsolute(r.a);
}

// (dev0725) Seek to an ABSOLUTE time, both player shapes. The FSB has had its
// own copy of this since dev0410; ⇧←/⇧→ needed one outside that closure.
function _vpSeekAbsolute(t) {
  if (!_vpState || !_vpState.player) return;
  const p = _vpState.player;
  const at = Math.max(0, +t || 0);
  try {
    if (_vpState.isYT) p.seekTo(at, true);
    else p.setCurrentTime(at);
  } catch (_) {}
}

function vpSeekRelative(delta) {
  if (!_vpState || !_vpState.player) return;
  const p = _vpState.player;
  if (_vpState.isYT) {
    const t = p.getCurrentTime() + delta;
    p.seekTo(t, true);
  } else {
    p.getCurrentTime().then(ct => p.setCurrentTime(ct + delta));
  }
}

// (dev0416) G "Play steps" — YouTube path. Opens this row in V and plays at
// NORMAL speed starting LEAD_IN seconds before the saved start frame `s`, with
// NO floating step control visible. When playback reaches `s`, it drops the fsc
// seeded with the saved x/s/d and auto-runs the forward loop — exactly as if the
// user had right-clicked V to open the fsc, only with the saved values. (Vimeo
// and direct-link cells step in place via gridPlaySteps; YT can't, because a
// paused in-cell YT iframe shows YouTube's own centre play button.) row.steps is
// "x,s,d". Silent no-op if it doesn't parse. Routed here by _gridPlayStepsRoute.
function _vpPlayStepsInV(row) {
  if (!row || !row.steps) return;
  const parts = String(row.steps).split(',');
  const x = parseFloat(parts[0]), s = parseInt(parts[1], 10), d = parseInt(parts[2], 10);
  if (!isFinite(x) || !isFinite(s) || !isFinite(d) || d < 0 || x < 0) return;  // (dev0555) d=0 / x=0 = saved freeze-frame
  const FRAME = 1 / 30;
  const LEAD_IN = 5;                              // seconds of normal-speed run-up to `s` (floored at video start)
  const sT = s * FRAME, leadInT = Math.max(0, sT - LEAD_IN);
  try { gridOpenFullscreen(row); } catch (_) { return; }

  // Wait for the player to be live (YT/Vimeo set _vpState.player on their ready
  // callback; disk sets it synchronously but needs metadata to seek).
  let tries = 0;
  (function whenReady() {
    const p = _vpState && _vpState.player;
    const ready = p && (!p.el || (p.el.readyState >= 1 && isFinite(p.el.duration)));
    if (!ready) { if (tries++ > 80) return; setTimeout(whenReady, 100); return; }

    // Non-YT fallback (shouldn't arrive here via the router): open the fsc at once.
    if (!_vpState.isYT) {
      if (typeof window._vpOpenStepsPanel === 'function') window._vpOpenStepsPanel(x, s, d, true);
      return;
    }

    // YT lead-in: normal-speed playback from LEAD_IN secs before `s`, no fsc yet.
    try { if (typeof p.setPlaybackRate === 'function') p.setPlaybackRate(1); } catch (_) {}
    try { p.seekTo(leadInT, true); } catch (_) {}
    try { p.playVideo(); } catch (_) {}

    // Poll playback; at `s`, hand off to the fsc (auto forward loop from `s`).
    let handed = false, ticks = 0;
    const poll = setInterval(function() {
      if (!_vpState || _vpState.player !== p) { clearInterval(poll); return; }  // V closed / changed
      let ct = NaN;
      try { ct = p.getCurrentTime(); } catch (_) {}
      if (typeof ct !== 'number' || !isFinite(ct)) ct = (_vpState.currentTime || 0);
      if (!handed && (ct >= sT || ticks++ > 300)) {        // reached s (or ~18s safety)
        handed = true; clearInterval(poll);
        if (typeof window._vpOpenStepsPanel === 'function')
          window._vpOpenStepsPanel(x, s, d, true);
      }
    }, 60);
  })();
}
window._vpPlayStepsInV = _vpPlayStepsInV;

// (dev1224) ↑ / ↓ in V: the player's volume in steps of 10%, shown in a toast.
// (dev1279) The wheel on the % box (5%) and an up/down drag on the picture
// (1%) come through here too, so the rounding is to whole percent.
function _vpNudgeVolume(d, quiet) {
  if (!_vpState) return;
  const v0 = (typeof _vpState.volume === 'number') ? _vpState.volume : 1;
  _vpSetVolume(v0 + d, quiet, d > 0);
}
function _vpVolNow() {
  return (_vpState && typeof _vpState.volume === 'number') ? _vpState.volume : 1;
}
function _vpPaintVolBox() {
  const b = document.getElementById('vp-vol');
  if (b) b.textContent = Math.round(_vpVolNow() * 100) + '%';
}
function _vpSetVolume(v, quiet, up) {
  if (!_vpState || !_vpState.player) return;
  const p = _vpState.player;
  const d = up ? 1 : -1;
  v = Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
  _vpState.volume = v;
  _vpPaintVolBox();
  if (_vpState._revGain) { try { _vpState._revGain.gain.value = v; } catch (_) {} }   // (dev1279)
  // (dev1225) 0% is volume 0, NOT a mute: the direct-video setVolume(0) also
  // muted the element behind _vpState's back, so Up never brought sound back.
  try {
    if (_vpState.isYT) p.setVolume(Math.round(v * 100));
    else if (p.el) p.el.volume = v;
    else if (p.setVolume) p.setVolume(v);
  } catch (_) {}
  if (d > 0 && v > 0 && _vpState.reverse) {
    if (!_vpState.revSound) _vpToggleRevSound();   // (dev1279) up = hear it, backward too
  } else if (d > 0 && v > 0) {
    if (_vpState.muted) vpToggleMute();
    else if (p.el && p.el.muted) p.el.muted = false;
  }
  // (dev1255) An iPhone ignores a page setting the volume (it stays 100%), so
  // say so rather than show a number that did not happen.
  if (p.el && !_vpState.isYT && Math.abs(p.el.volume - v) > 0.01) {
    if (typeof toast === 'function') toast('Use the phone\'s volume buttons', 1500);
    return;
  }
  if (!quiet && typeof toast === 'function') toast('Volume ' + Math.round(v * 100) + '%', 800);
}

// (dev1279) The speaker icon: slashed when the sound you'd hear is off. Set
// to backward, that is the BACKWARD sound (off until you turn it on), since
// stepping a video backward plays no audio of its own.
function _vpPaintMuteBtn() {
  const b = document.getElementById('vp-mute');
  if (!b || !_vpState) return;
  const off = _vpState.reverse ? !_vpState.revSound : !!_vpState.muted;
  b.innerHTML = window.muteIconHTML ? window.muteIconHTML(off) : (off ? '🔇' : '🔊');
  b.title = _vpState.reverse
    ? (off ? 'Backward sound is off (click to hear it backward)' : 'Backward sound is on (click to turn it off)')
    : 'Mute (M)';
}

function vpToggleMute() {
  if (!_vpState || !_vpState.player) return;
  // (dev1279) Set to backward, the button is the backward sound's.
  if (_vpState.reverse) { _vpToggleRevSound(); return; }
  _vpState.muted = !_vpState.muted;
  const p = _vpState.player;
  // (zip0151) Simple API call. The 0150 in-gesture remount-on-unmute
  // approach was an attempt to make Opera Mini Android play sound on
  // unmute, since its autoplay policy refuses to permit unmute via
  // postMessage on a player that started muted. The remount worked on
  // some Opera Mini configurations but caused a screen flash on every
  // unmute everywhere. User abandoned Opera Mini after finding Firefox
  // Android's fullscreen extension working, so we no longer need the
  // remount workaround. Back to clean API toggle — no flash, no
  // playback position drift, instant response.
  try {
    if (_vpState.isYT) {
      if (_vpState.muted) p.mute(); else p.unMute();
    } else {
      p.setMuted(_vpState.muted);
    }
  } catch (_) {}
  // (zip0143) Use the SVG icon helper for a high-contrast slash.
  document.getElementById('vp-mute').innerHTML =
    (window.muteIconHTML ? window.muteIconHTML(_vpState.muted)
                         : (_vpState.muted ? '🔇' : '🔊'));
}

function vpUpdatePlayBtn() {
  if (!_vpState || !_vpState.player) return;
  const btn = document.getElementById('vp-play');
  if (!btn) return;
  if (_vpState._rev) { btn.innerHTML = '⏸'; return; }   // (dev1278) playing backward
  if (_vpState.isYT) {
    const state = _vpState.player.getPlayerState();
    btn.innerHTML = (state === 1) ? '⏸' : '▶';
  } else {
    _vpState.player.getPaused().then(paused => { btn.innerHTML = paused ? '▶' : '⏸'; });
  }
}

// (dev0970) The speed menu's steps. A plain <video> — the R2 videos, any direct
// .mp4, a disk file — takes 1/16x to 16x (Chrome's hard limits; outside them it
// throws). YouTube only offers 0.25x-2x and Vimeo 0.5x-2x, and the
// Instagram / TikTok / Pinterest embeds have no speed to set at all.
const VP_SPEEDS = [0.0625, 0.125, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 8, 16];
function _vpSpeedLabel(s) {
  return (s < 0.5 ? '1/' + Math.round(1 / s) : String(s)) + 'x';
}
// [min, max] for the mounted player; null = nothing to set; undefined = not
// mounted yet, so nothing is known.
function _vpSpeedRange() {
  const p = _vpState && _vpState.player;
  if (!p) return undefined;
  if (p.isDirectVideo) return [0.0625, 16];
  if (_vpState.isYT)   return [0.25, 2];
  if (typeof p.setPlaybackRate === 'function') return [0.5, 2];   // Vimeo
  return null;
}
// Hide the steps this player can't do. Run as the menu opens, which is the
// first moment the answer is sure to be known.
function _vpSpeedFit() {
  const sel = document.getElementById('vp-speed');
  const r = _vpSpeedRange();
  if (!sel || r === undefined) return;
  sel.disabled = !r;
  sel.title = r ? ('Playback speed (' + _vpSpeedLabel(r[0]) + ' to ' + _vpSpeedLabel(r[1]) + ' on this player)')
                : 'This player has no speed control';
  for (const o of sel.options) {
    const v = parseFloat(o.value);
    o.hidden = o.disabled = !!r && (v < r[0] || v > r[1]);
  }
}
// Point the menu at a speed, adding a step for one it doesn't list (a value a
// slideshow carried over from the old slider, say) so it never shows blank.
function _vpSpeedShow(spd) {
  const sel = document.getElementById('vp-speed');
  if (!sel) return;
  const val = String(spd);
  if (![...sel.options].some(o => o.value === val)) {
    const o = document.createElement('option');
    o.value = val;
    o.textContent = _vpSpeedLabel(spd);
    sel.appendChild(o);
  }
  sel.value = val;
}

function vpSetSpeed(spd) {
  if (!_vpState || !_vpState.player) return;
  const r = _vpSpeedRange();
  if (!r) return;
  spd = Math.max(r[0], Math.min(r[1], spd));
  _vpState.speed = spd;
  // Vimeo's setter returns a promise that REJECTS out of range; the clamp above
  // should keep it from ever doing so, and the catch keeps a miss quiet.
  try {
    const pr = _vpState.player.setPlaybackRate(spd);
    if (pr && typeof pr.catch === 'function') pr.catch(() => {});
  } catch (_) {}
  _vpSpeedShow(spd);
}

function vpToggleSelectedFull() {
  if (!_vpState) return;
  _vpState.isSelected = !_vpState.isSelected;
  _vpState.markersToken = null;            // force marker redraw for new layout
  const btn = document.getElementById('vp-toggle');
  if (_vpState.isSelected) {
    btn.innerHTML = '● Selected<br><span style="font-size:9px;color:#666;">Full</span>';
  } else {
    btn.innerHTML = '<span style="font-size:9px;color:#666;">Selected</span><br>● Full';
  }
  vpRestartInMode();
}

function vpRestartInMode() {
  if (!_vpState || !_vpState.player) return;
  const p = _vpState.player;
  if (_vpState.isSelected && _vpState.segs && _vpState.segs.length) {
    // (dev0258) Selected mode now walks ALL segments from beginning to end
    // (vpUpdateTimeline advances segIdx on each seg's end and loops back to
    // 0 after the last). Restart at seg 0 so a fresh toggle replays the
    // full selection sequence rather than restarting whichever seg was last.
    _vpState.segIdx = 0;
    const seg = _vpState.segs[0];
    if (_vpState.isYT) p.seekTo(seg.start, true);
    else p.setCurrentTime(seg.start);
  }
  // Full mode: no snap — keep playing wherever the user is; they can click
  // anywhere on the timeline to seek.
}

function vpSetAPoint() {
  if (!_vpState || !_vpState.player) return;
  if (_vpState.isYT) {
    _vpState.aPoint = _vpState.player.getCurrentTime();
  } else {
    // (dev1060) …then parked mid-frame (disk videos): the frame on screen, exactly.
    _vpState.player.getCurrentTime().then(t => { _vpState.aPoint = t; vpUpdateABStyle(); _vpSnapMark('aPoint'); });
    return;
  }
  vpUpdateABStyle();
}

function vpSetBPoint() {
  if (!_vpState || !_vpState.player) return;
  if (_vpState.isYT) {
    _vpState.bPoint = _vpState.player.getCurrentTime();
  } else {
    _vpState.player.getCurrentTime().then(t => { _vpState.bPoint = t; vpUpdateABStyle(); _vpSnapMark('bPoint'); });
    return;
  }
  vpUpdateABStyle();
}

// (dev1060) A mark's label. A disk-video mark sits mid-frame, so it shows that
// frame's own start to the millisecond — the same number LosslessCut shows for
// it (6.267 for frame 188 of a 30fps clip). Elsewhere, the mark to 1/100 s.
function _vpMarkLabel(v) {
  if (!_vpDiskAbsPath()) return v.toFixed(2);
  return Math.max(0, v - _vpFrameSec() / 2).toFixed(3);
}

// (dev1070) A and B keep ONE width whether a mark is set or not, so setting or
// clearing one no longer shoves the rest of the cluster along the bar. The
// width is the longest label this video can show — its duration's — and the
// font is monospace, so `ch` counts it exactly (+22px = padding and border).
// Until the duration is known it assumes three whole-second digits.
const VP_AB_BTN_CSS = 'box-sizing:border-box;white-space:nowrap;overflow:hidden;width:calc(9ch + 22px);';
function _vpSizeABBtns() {
  const dur = _vpDurNow();
  const n = ('A:' + _vpMarkLabel(dur > 0 ? dur : 100)).length;
  ['vp-a', 'vp-b'].forEach(id => {
    const b = document.getElementById(id);
    if (b) b.style.width = 'calc(' + n + 'ch + 22px)';
  });
}

function vpUpdateABStyle() {
  const aBtn = document.getElementById('vp-a');
  const bBtn = document.getElementById('vp-b');
  _vpSizeABBtns();
  // (dev0701) Setting/clearing/nudging A or B is a fresh arming — drop any
  // scrub-suspension so the new window loops immediately.
  // (dev1071) …and it ends a nudge's 2 s play mode; vpAdjustAB sets that again
  // straight after calling this.
  if (_vpState) { _vpState.abSuspended = false; _vpState.abLastAdj = null; }
  // (dev0925) Losing a mark takes the timeline zoom with it — there is nothing
  // left for the bar to span. MOVING one deliberately does not re-fit: a ruler
  // that slides while you nudge against it is the thing x exists to avoid.
  if (_vpState) {
    if (_vpState.aPoint == null || _vpState.bPoint == null) {
      _vpState.abExpand = false;
      _vpState.tlWin = null;
    }
    if (_vpState.crop && _vpState.crop.paintExpand) _vpState.crop.paintExpand();
  }
  if (_vpState.aPoint !== null) {
    aBtn.style.background = '#080';
    aBtn.style.borderColor = '#0f0';
    aBtn.textContent = 'A:' + _vpMarkLabel(_vpState.aPoint);   // (dev1060)
  } else {
    aBtn.style.background = '#530';
    aBtn.style.borderColor = '#f80';
    aBtn.textContent = 'A';
  }
  if (_vpState.bPoint !== null) {
    bBtn.style.background = '#080';
    bBtn.style.borderColor = '#0f0';
    bBtn.textContent = 'B:' + _vpMarkLabel(_vpState.bPoint);
  } else {
    bBtn.style.background = '#530';
    bBtn.style.borderColor = '#f80';
    bBtn.textContent = 'B';
  }
  // (dev0292) Vertical line markers on the timeline at A and B positions.
  // Lazily created — added inside #vp-timeline above the playhead (z:4) so
  // they stay visible no matter what's painted underneath. Sync duration
  // is available for direct/disk videos via player.el; for YT/Vimeo, fall
  // back to hiding the markers (AB still works, just no line).
  _vpUpdateABLines();
}

function _vpUpdateABLines() {
  const tl = document.getElementById('vp-timeline');
  // (dev0919) …and no player state: this is called from the crop overlay now
  // (paintKen, and the close in _vpCropToggle), not only from vpUpdateABStyle.
  if (!tl || !_vpState) return;
  let dur = 0;
  const p = _vpState && _vpState.player;
  if (p && p.el && Number.isFinite(p.el.duration)) dur = p.el.duration;
  // (dev0667) YT/Vimeo have no `el` to read a duration off, so the A/B lines
  // used to be permanently hidden there. vpUpdateTimeline has been stashing the
  // real duration on _vpState every tick — use it, and the markers show for
  // embedded players too (which is where user loops mostly live).
  if (!(dur > 0) && _vpState && Number.isFinite(_vpState.duration)) dur = _vpState.duration;
  function ensureLine(id, color) {
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      el.style.cssText = 'position:absolute;top:-3px;bottom:-3px;width:2px;background:' +
        color + ';pointer-events:none;z-index:4;box-shadow:0 0 3px ' + color + ';';
      tl.appendChild(el);
    }
    return el;
  }
  const aEl = ensureLine('vp-ab-line-a', '#0f0');
  const bEl = ensureLine('vp-ab-line-b', '#f44');
  // (dev0919) The zoom's two moments, in the amber the zoom box already uses:
  // solid where the move starts, half-lit where it lands. Both hide themselves
  // when no zoom is armed, so an ordinary trim sees exactly the two lines it
  // always did.
  const kFrom = ensureLine('vp-ken-line-from', '#fb0');
  const kLand = ensureLine('vp-ken-line-land', '#fb0');
  kLand.style.opacity = '0.5';
  function place(el, point) {
    if (point == null || dur <= 0) { el.style.display = 'none'; return; }
    // (dev0925) A zoomed bar shows a slice of the video, so a mark can fall off
    // the end of it. Hide it rather than clamping — a line pinned to the edge
    // claims a time it is not at.
    const pct = _vpBarPctOf(point);   // (dev1070) Selected mode = the concatenated bar
    if (pct == null || pct < -0.5 || pct > 100.5) { el.style.display = 'none'; return; }
    el.style.left = 'calc(' + Math.max(0, Math.min(100, pct)) + '% - 1px)';
    el.style.display = '';
  }
  // (dev1071) While the step panel is open the green/red pair is ITS window
  // (s and s+d), moving as s / d are wheeled; closing it hands them back to A/B.
  // One pair, not two: identical colours for two ranges would be unreadable.
  const fsbM = (window._vpFSB && typeof window._vpFSB.marks === 'function')
    ? window._vpFSB.marks() : null;
  place(aEl, fsbM ? fsbM.a : _vpState.aPoint);
  place(bEl, fsbM ? fsbM.b : _vpState.bPoint);
  // (dev0925) A zoomed bar has to LOOK zoomed. Nothing about a rescaled bar is
  // self-evident — it is the same blue rectangle either way, and if it reads as
  // unchanged then the feature reads as broken. Three cues: the ends outside
  // the cut go near-solid, the cut gets an amber floor, and the bar's own
  // border turns amber because it has stopped measuring the video.
  const w = _vpTlWindow();
  function ensureBand(id, css) {
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      el.style.cssText = 'position:absolute;top:0;bottom:0;pointer-events:none;' + css;
      tl.appendChild(el);
    }
    return el;
  }
  const padL = ensureBand('vp-tl-pad-l', 'background:rgba(0,0,0,0.82);z-index:3;');
  const padR = ensureBand('vp-tl-pad-r', 'background:rgba(0,0,0,0.82);z-index:3;');
  // Under everything the bar draws (z-index 0) so the progress fill, the
  // playhead and the marks all still read on top of it.
  const cutBand = ensureBand('vp-tl-cut', 'background:rgba(255,179,51,0.32);z-index:0;');
  if (w.zoomed && _vpState.aPoint != null && _vpState.bPoint != null) {
    const lo = Math.min(_vpState.aPoint, _vpState.bPoint);
    const hi = Math.max(_vpState.aPoint, _vpState.bPoint);
    const aPct = Math.max(0, Math.min(100, _vpTlPctOf(lo)));
    const bPct = Math.max(0, Math.min(100, _vpTlPctOf(hi)));
    padL.style.left  = '0';
    padL.style.width = aPct + '%';
    padL.style.display = (aPct > 0.2) ? '' : 'none';
    padR.style.left  = bPct + '%';
    padR.style.width = (100 - bPct) + '%';
    padR.style.display = ((100 - bPct) > 0.2) ? '' : 'none';
    cutBand.style.left  = aPct + '%';
    cutBand.style.width = Math.max(0, bPct - aPct) + '%';
    cutBand.style.display = '';
    tl.style.borderColor = '#fb3';
  } else {
    padL.style.display = 'none';
    padR.style.display = 'none';
    cutBand.style.display = 'none';
    tl.style.borderColor = '#06f';
  }
  const ken = (_vpCropHolding() && !_vpState.crop.imageMode) ? _vpState.crop.ken : null;
  place(kFrom, (ken && ken.on) ? ken.fromSec : null);
  place(kLand, (ken && ken.on) ? ken.atSec   : null);
  _vpKenCardPaint();   // (dev1080) A/B moved → the Z card's strip re-times
}

function vpWireControls() {
  document.getElementById('vp-prev').onclick = () => vpSeekRelative(-0.1);
  document.getElementById('vp-play').onclick = vpTogglePlay;
  document.getElementById('vp-next').onclick = () => vpSeekRelative(0.1);
  // (dev0970) The speed menu. Fitted to the player as it opens; blurred once a
  // step is picked so Space, the arrows and v go back to the player.
  const _spd = document.getElementById('vp-speed');
  _spd.onpointerdown = _vpSpeedFit;
  _spd.onfocus = _vpSpeedFit;
  _spd.onchange = e => { vpSetSpeed(parseFloat(e.target.value)); e.target.blur(); };
  document.getElementById('vp-toggle').onclick = vpToggleSelectedFull;
  document.getElementById('vp-dir').onclick = vpToggleDirection;       // (dev1278)
  document.getElementById('vp-loopmode').onclick = vpToggleLoopMode;   // (dev1278)
  _vpPaintPlayModeBtns();
  document.getElementById('vp-cc').onclick = vpToggleCC;
  document.getElementById('vp-mute').onclick = vpToggleMute;
  // (zip0143) Reflect the player's actual starting mute state in the
  // icon. _vpState.muted is set by setupVP earlier in the open flow,
  // before the buttons are wired up here.
  if (window.muteIconHTML && _vpState) {
    document.getElementById('vp-mute').innerHTML = window.muteIconHTML(!!_vpState.muted);
  }
  _vpPaintMuteBtn();   // (dev1279) set to backward → the backward sound's state
  // (dev1279) The volume % box: wheel up / down = ±5%.
  const _vol = document.getElementById('vp-vol');
  if (_vol) {
    _vpPaintVolBox();
    _vol.addEventListener('wheel', e => {
      e.preventDefault(); e.stopPropagation();
      if (e.deltaY) _vpNudgeVolume(e.deltaY < 0 ? 0.05 : -0.05, true);
    }, { passive: false });
  }
  document.getElementById('vp-a').onclick = vpToggleA;
  document.getElementById('vp-b').onclick = vpToggleB;
  // (dev1059) One frame per click, not 0.1s — see vpAdjustAB.
  document.getElementById('vp-a-minus').onclick = () => vpAdjustAB('a', -1);
  document.getElementById('vp-a-plus').onclick = () => vpAdjustAB('a', 1);
  document.getElementById('vp-b-minus').onclick = () => vpAdjustAB('b', -1);
  document.getElementById('vp-b-plus').onclick = () => vpAdjustAB('b', 1);
  document.getElementById('vp-ab-save').onclick = vpSaveAB;
  document.getElementById('vp-close').onclick = vpClose;
  
  // Timeline scrubbing — click + drag in both modes.
  // (dev0258) Selected mode: pct → position in concatenated selections →
  //   seek into the corresponding segment. segIdx updates so seg-walk
  //   resumes from the new spot.
  // Full mode: pct → position in full video time. segIdx is irrelevant.
  const timeline = document.getElementById('vp-timeline');
  let _vpScrubActive = false;
  // (dev0262) Wrap-local rect: in portrait phone mode the page is CSS-rotated
  // 90° CW inside #rotateWrap. getBoundingClientRect() returns physical screen
  // coords (timeline appears vertical), but pointer math wants wrap-local space
  // (timeline appears horizontal). Transform the rect's corners through the
  // same rotateXY mapping used for the event.
  const _vpWrapLocalRect = (el) => {
    const r = el.getBoundingClientRect();
    if (!window._salRotated) return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    const vw = window.innerWidth;
    // 90°CW: physical (cx,cy) → wrap-local (cy, vw-cx)
    const p1x = r.top,    p1y = vw - r.left;
    const p2x = r.bottom, p2y = vw - r.right;
    const left = Math.min(p1x, p2x), right  = Math.max(p1x, p2x);
    const top  = Math.min(p1y, p2y), bottom = Math.max(p1y, p2y);
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  };
  const _vpScrubTo = (e) => {
    // (dev0701) Duration read LIVE, not off the poller's last tick. It used to
    // bail on `!_vpState.duration`, which is 0 until vpUpdateTimeline has run
    // with a player that answers — so an early click on the bar (and every
    // click on a player whose duration the poller never managed to read) was a
    // silent no-op instead of a seek.
    const dur = _vpDurNow();
    if (!_vpState || !dur) return;
    // (dev1071) Any click on the bar ends a nudge's 2 s play mode, and decides
    // the A→B loop in BOTH layouts: outside A→B suspends it (free play over
    // what the bar shows), inside re-arms it. See _vpLoopRange.
    _vpState.abLastAdj = null;
    const _abAt = t => {
      if (_vpState.aPoint !== null && _vpState.bPoint !== null)
        _vpState.abSuspended = (t < _vpState.aPoint || t >= _vpState.bPoint);
    };
    const p = (typeof window.rotateXY === 'function')
      ? window.rotateXY(e)
      : { x: e.clientX, y: e.clientY };
    const rect = _vpWrapLocalRect(timeline);
    const pct  = Math.max(0, Math.min(1, (p.x - rect.left) / rect.width));
    // (dev0925) A zoomed bar is a linear ruler over the window, so the
    // concatenated segment walk below stands down for as long as it is up.
    if (!_vpTlWindow().zoomed &&
        _vpState.isSelected && _vpState.segs && _vpState.segs.length) {
      const total = _vpSelectedTotal();
      const pos   = pct * total;
      const segs  = _vpState.segs;
      let cumul = 0;
      for (let i = 0; i < segs.length; i++) {
        if (pos < cumul + segs[i].dur || i === segs.length - 1) {
          _vpState.segIdx = i;
          const t = segs[i].start + Math.max(0, Math.min(segs[i].dur - 0.05, pos - cumul));
          _abAt(t);
          if (_vpState.isYT) _vpState.player.seekTo(t, true);
          else _vpState.player.setCurrentTime(t);
          return;
        }
        cumul += segs[i].dur;
      }
    } else {
      const t = _vpTlTimeAtFrac(pct);   // (dev0925) zoomed bar = finer scrub
      // (dev0701) A manual scrub OUTSIDE an armed A→B window used to be undone
      // within one poller tick: the A-B branch in vpUpdateTimeline sees ct past
      // B and yanks the playhead back to A, so on any row with a loop armed
      // (every "My Loops" open — those start in FULL mode) clicking the far end
      // of the bar looked like the timeline was dead. The click wins now.
      // (dev1071) The loop re-arms on a click INSIDE A→B, no longer by itself.
      _abAt(t);
      if (_vpState.isYT) _vpState.player.seekTo(t, true);
      else _vpState.player.setCurrentTime(t);
    }
  };
  // (dev0919) Time under the pointer, in seconds. Both modifier gestures below
  // read the CLICK position rather than the playhead, which is the whole point
  // of putting a mark on the bar instead of parking on the frame first.
  const _tlTimeAt = e => {
    const p = (typeof window.rotateXY === 'function')
      ? window.rotateXY(e) : { x: e.clientX, y: e.clientY };
    const r = _vpWrapLocalRect(timeline);
    // (dev0925) through the window, so a Ctrl-click on a zoomed bar sets the
    // mark it is pointing at. Identity while the bar spans the whole video.
    // (dev1070) …and through the segment concatenation in Selected mode.
    return _vpBarTimeAtFrac((p.x - r.left) / r.width);
  };
  timeline.addEventListener('pointerdown', e => {
    // (dev0919) Alt+click sets where an armed zoom BEGINS — Alt because Ctrl
    // has meant A/B on this bar since dev0293 and a moving crop needs its marks
    // more than it needs this one. Alt-clicking with no zoom armed falls
    // through to an ordinary scrub, so the gesture costs nothing when unused.
    if (e.altKey && !e.ctrlKey && _vpState && _vpDurNow() &&
        _vpCropHolding() && _vpState.crop.ken && _vpState.crop.ken.on &&
        !_vpState.crop.imageMode) {
      e.preventDefault(); e.stopPropagation();
      _vpKenSetFrom(_tlTimeAt(e));
      return;
    }
    // (dev0293) Ctrl+click on timeline sets A/B alternating: first Ctrl-click
    // sets A, second sets B, third resets both and starts a new pair. Plain
    // click still scrubs. Computes time from click position (not playhead).
    if (e.ctrlKey && _vpState && _vpDurNow()) {
      e.preventDefault(); e.stopPropagation();
      const t = _tlTimeAt(e);   // (dev0919) same math, hoisted into _tlTimeAt
      if (_vpState.aPoint == null) {
        _vpState.aPoint = t;
      } else if (_vpState.bPoint == null) {
        _vpState.bPoint = t;
      } else {
        // Both set — start a new pair.
        _vpState.aPoint = t;
        _vpState.bPoint = null;
      }
      vpUpdateABStyle();
      return;
    }
    _vpScrubActive = true;
    try { timeline.setPointerCapture(e.pointerId); } catch (_) {}
    _vpScrubTo(e);
  });
  timeline.addEventListener('pointermove', e => {
    if (_vpScrubActive) _vpScrubTo(e);
  });
  const _endScrub = e => {
    _vpScrubActive = false;
    try { timeline.releasePointerCapture(e.pointerId); } catch (_) {}
  };
  timeline.addEventListener('pointerup', _endScrub);
  timeline.addEventListener('pointercancel', _endScrub);
}

// Toggle A point - set or clear
function vpToggleA() {
  if (!_vpState || !_vpState.player) return;
  if (_vpState.aPoint !== null) {
    // Clear A point
    _vpState.aPoint = null;
    vpUpdateABStyle();
    toast('A point cleared', 800);
    return;
  }
  vpSetAPoint();
}

// Toggle B point - set or clear
function vpToggleB() {
  if (!_vpState || !_vpState.player) return;
  if (_vpState.bPoint !== null) {
    // Clear B point
    _vpState.bPoint = null;
    vpUpdateABStyle();
    toast('B point cleared', 800);
    return;
  }
  vpSetBPoint();
}

// (dev0790) ⇧A — mark the WHOLE video: A on the first frame, B on the last.
// Reads the media element's own duration rather than the player wrapper, which
// is why it stands down on YT/Vimeo embeds (there is no `el` there and no ffmpeg
// job at the end of it either).
//
// B lands on `duration` exactly, which is what every other path here means by
// "the end": the trim passes it to ffmpeg as -to, and ffmpeg reads to EOF.
function _vpMarkWholeVideo() {
  const el = _vpState && _vpState.player && _vpState.player.el;
  const dur = (el && Number.isFinite(el.duration) && el.duration > 0) ? el.duration : 0;
  if (!dur) {
    if (typeof toast === 'function') toast('⇧A: no duration yet — give the video a moment to load', 2400);
    return;
  }
  _vpState.aPoint = 0;
  _vpState.bPoint = dur;
  vpUpdateABStyle();
  _vpSnapMark('aPoint'); _vpSnapMark('bPoint');   // (dev1060) the first and last frames
  if (typeof toast === 'function') {
    toast('⇧A whole video — A 0.0s → B ' + dur.toFixed(1) + 's (' + _vpDurStr(dur) + ')', 2200);
  }
}

// (dev1059) One frame of THIS video, for the ◀ ▶ nudges beside A and B. The
// rate is ffprobe's, asked once per mount (vpMountDirectVideo starts it) when
// the file's disk path is known without prompting — VECT always knows it. Until
// the answer lands, and on YouTube / Vimeo, a frame is 1/30 s like the s/d keys.
function _vpFrameSec() {
  const st = _vpState;
  if (!st) return 1 / 30;
  if (st.frameSec) return st.frameSec;
  if (!st._fpsAsked) {
    st._fpsAsked = true;
    const abs = _vpDiskAbsPath();
    if (abs) _vpProbeFps(abs).then(f => {
      const m = /^(\d+)\/(\d+)$/.exec(String(f || ''));
      const fps = m ? (+m[1] / +m[2]) : parseFloat(f);
      if (fps > 1 && fps < 1000) st.frameSec = 1 / fps;
    });
  }
  return 1 / 30;
}
// The disk path of the video V is showing, when it is known without asking.
function _vpDiskAbsPath() {
  const row = window._vpCurrentRow;
  return (row && row._directVideoFile)
    ? _vpCropResolveAbsPathCached(row.comment || row.VidTitle || '') : null;
}

// (dev1060) ── A mark is THE FRAME YOU SEE AT IT ─────────────────────────────
// Measured 2026-09-30 on UID 2447's segment: Chrome shows the frame with the
// largest pts ≤ currentTime, and ffmpeg keeps frames with pts ≥ start and < end.
// So a mark between two frames made A DROP the frame on screen, and a mark on a
// frame edge could land either side of it after the proxy's 3-decimal rounding —
// the stray frame or two at the end of the stargazer clips. Now, on a disk video:
//   A = the first frame kept, B = the last frame kept — both exactly what is on
//       screen when the playhead sits on the mark;
//   every mark is parked in the MIDDLE of its frame, so what Chrome shows there
//       is never in doubt;
//   the render cuts half a frame OUTSIDE A's and B's frames (_vpCutTimes).
// Frame times are the file's own (ffprobe packets, the LLC keyframes probe), so
// a variable frame rate phone clip is as exact as a steady one. Without them
// (YouTube / Vimeo in V, proxy down) frames are taken as a k/fps grid from 0.
async function _vpFrameTable(t) {
  const st = _vpState;
  const abs = _vpDiskAbsPath();
  if (!st || !abs) return null;
  const el = st.player && st.player.el;
  const dur = (el && Number.isFinite(el.duration)) ? el.duration : Infinity;
  const ok = c => {
    if (!c || c.abs !== abs || c.times.length < 2) return false;
    const i = _vpShownIdx(c.times, t);
    if (i < 0) return false;
    // Room either side, unless the table genuinely reaches that end of the file.
    return (i >= 1 || c.fromTop) && (i <= c.times.length - 2 || c.times[c.times.length - 1] >= dur - 0.5);
  };
  if (ok(st._ft)) return st._ft;
  // (dev1111) An AVI's packets mostly carry no pts; its stand-in's are ffmpeg's
  // own times for the same frames (see vectStandin in proxy.js).
  const row = window._vpCurrentRow;
  const probeIn = (row && row._vectStandin && row.comment === abs) ? row._vectStandin : abs;
  const read = async (fromSec, spanSec) => {
    try {
      const r = await fetch(PROXY_BASE + '/exec/ffprobe', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: probeIn, keyframes: { fromSec, spanSec } })
      });
      const j = await r.json();
      const pk = j && j.result && j.result.packets;
      if (!Array.isArray(pk)) return null;
      const times = pk.filter(p => p && !/D/.test(String(p.flags || '')))
        .map(p => parseFloat(p.pts_time)).filter(Number.isFinite).sort((x, y) => x - y);
      return { abs, times, fromTop: fromSec < 1 };
    } catch (_) { return null; }
  };
  const from = Math.max(0, t - 3);
  let c = await read(from, 6);
  // A seek can land past the keyframe wanted (a seek to 0 on an edit-listed mp4
  // did): read from the top of the file instead.
  if (!ok(c)) c = await read(0, t + 3);
  if (!ok(c)) return null;
  if (st === _vpState) st._ft = c;
  return c;
}
// The frame on screen at t: the last one whose pts ≤ t (1µs of float slack).
function _vpShownIdx(times, t) {
  let lo = 0, hi = times.length - 1, ans = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (times[m] <= t + 1e-6) { ans = m; lo = m + 1; } else hi = m - 1; }
  return ans;
}
function _vpFrameMid(times, i, fd) {
  return (i + 1 < times.length) ? (times[i] + times[i + 1]) / 2 : times[i] + fd / 2;
}
// The middle of the frame shown at t, moved `step` frames (±1 for the arrows).
// Falls back to the k/fps grid. Never before the first frame.
async function _vpFrameMidAt(t, step) {
  const fd = _vpFrameSec();
  const c = await _vpFrameTable(t);
  if (c) {
    const i = Math.max(0, Math.min(c.times.length - 1, _vpShownIdx(c.times, t) + (step || 0)));
    return _vpFrameMid(c.times, i, fd);
  }
  const k = Math.max(0, Math.floor(t / fd + 1e-6) + (step || 0));
  return (k + 0.5) * fd;
}
// (dev1078) Ctrl+← / Ctrl+→ = previous / next KEYFRAME, disk video only. A
// stream copy can only start on one (llc.js), and on phone footage they are the
// best-coded frames: an I-frame gets more bits than the frames after it
// (measured 2026-10-03, Blackmagic 4K: the sharpest frames were all keyframes).
// Same ffprobe keyframes mode as _vpFrameTable, nothing decoded, in a window
// that widens until a keyframe turns up (GOPs: mcpro 0.5 s, Blackmagic 1 s,
// downloads up to ~10 s). A window is contiguous from the keyframe its seek
// lands on, so the first keyframe after the frame on screen in it IS the next
// one, and the last before it IS the previous one. Previous is taken from the
// frame on screen, so a press ON a keyframe goes back a whole GOP and one
// mid-GOP goes to its start. Parks mid-frame like every mark (dev1060).
let _vpKfBusy = false;
async function _vpKeyframeJump(dir) {
  const st = _vpState;
  const abs = _vpDiskAbsPath();
  const el = st && st.player && st.player.el;
  if (!abs || !el) {
    if (typeof toast === 'function') toast('Keyframes need a video opened from disk (VECT / 📁).', 2000);
    return;
  }
  if (_vpKfBusy) return;
  _vpKfBusy = true;
  try {
    if (_vpIsPlaying()) _vpPauseNow();
    const t = el.currentTime || 0;
    const dur = Number.isFinite(el.duration) ? el.duration : Infinity;
    const read = async (fromSec, spanSec) => {
      try {
        const r = await fetch(PROXY_BASE + '/exec/ffprobe', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ input: abs, keyframes: { fromSec, spanSec } })
        });
        const j = await r.json();
        const pk = j && j.result && j.result.packets;
        if (!Array.isArray(pk)) return null;
        const live = pk.filter(p => p && !/D/.test(String(p.flags || '')));
        const num = p => parseFloat(p.pts_time);
        const times = live.map(num).filter(Number.isFinite).sort((x, y) => x - y);
        const keys = live.filter(p => /K/.test(String(p.flags || ''))).map(num)
          .filter(Number.isFinite).sort((x, y) => x - y);
        return times.length ? { abs, times, keys, fromTop: fromSec < 1 } : null;
      } catch (_) { return null; }
    };
    const find = c => {
      if (!c || c.abs !== abs || !c.times.length) return null;
      const lo = c.times[0], hi = c.times[c.times.length - 1];
      if (t < lo - 1e-6 && !c.fromTop) return null;
      if (t > hi + 1e-6 && hi < dur - 0.5) return null;   // the frame on screen isn't in it
      const i = _vpShownIdx(c.times, t);
      const shown = (i >= 0) ? c.times[i] : lo;
      if (dir > 0) {
        const k = c.keys.find(x => x > shown + 1e-6);
        return (k != null) ? k : null;
      }
      const ks = c.keys.filter(x => x < shown - 1e-6);
      return ks.length ? ks[ks.length - 1] : null;
    };
    let c = st._kf, k = find(c), end = false;
    if (k == null) {
      for (const span of [15, 60, 240, 600]) {
        const from = (dir > 0) ? t : Math.max(0, t - span);
        c = await read(from, (dir > 0) ? span : Math.min(600, (t - from) + span));
        if (!c) break;
        k = find(c);
        if (k != null) break;
        if (dir > 0 ? (c.times[c.times.length - 1] >= dur - 0.5) : (from <= 0)) { end = true; break; }
      }
    }
    if (st !== _vpState) return;
    if (k == null) {
      if (typeof toast === 'function') toast(!c ? '⚠ Keyframes unavailable — is node proxy.js running?'
        : (dir > 0 ? 'No keyframe after this one — last GOP of the file.'
                   : 'Already at the first keyframe.'), 2000);
      return;
    }
    st._kf = c;
    const j = c.times.indexOf(k);
    const at = (j >= 0) ? _vpFrameMid(c.times, j, _vpFrameSec()) : k;
    _vpSeekAbsolute(at);
    const kn = c.keys.find(x => x > k + 1e-6);
    if (typeof toast === 'function')
      toast((dir > 0 ? '⏭' : '⏮') + ' keyframe · ' + k.toFixed(3) + 's' +
            (kn != null ? ' · next in ' + (kn - k).toFixed(2) + 's' : ''), 1600);
  } finally { _vpKfBusy = false; }
}
// A LosslessCut range (keeps pts ≥ start and < end) → the marks' two frames.
async function _vpMarksFromCut(start, end) {
  const fd = _vpFrameSec();
  const ca = await _vpFrameTable(start), cb = await _vpFrameTable(Math.max(start, end - fd));
  let a, b;
  if (ca) {
    let i = _vpShownIdx(ca.times, start);
    if (i < 0 || ca.times[i] < start - 1e-6) i++;               // first frame ≥ start
    a = _vpFrameMid(ca.times, Math.min(i, ca.times.length - 1), fd);
  } else a = (Math.ceil(start / fd - 1e-6) + 0.5) * fd;
  if (cb) {
    const j = _vpShownIdx(cb.times, end - 2e-6);                // last frame < end
    b = _vpFrameMid(cb.times, Math.max(0, j), fd);
  } else b = (Math.ceil(end / fd - 1e-6) - 0.5) * fd;
  return { a, b };
}
// Render times for the frames shown at a … b: half a frame outside each.
async function _vpCutTimes(a, b) {
  const fd = _vpFrameSec();
  const ca = await _vpFrameTable(a), cb = await _vpFrameTable(b);
  let startSec, endSec, aFrame;
  if (ca) {
    const i = _vpShownIdx(ca.times, a);
    startSec = (i > 0) ? (ca.times[i - 1] + ca.times[i]) / 2 : 0;
    aFrame = ca.times[Math.max(0, i)];
  } else {
    startSec = Math.max(0, (Math.floor(a / fd + 1e-6) - 0.5) * fd);
    aFrame = Math.floor(a / fd + 1e-6) * fd;
  }
  if (cb) endSec = _vpFrameMid(cb.times, Math.max(0, _vpShownIdx(cb.times, b)), fd);
  else endSec = (Math.floor(b / fd + 1e-6) + 0.5) * fd;
  // (dev1108) aFrame = the time OF the frame shown at A — what a keyframe cut
  // has to compare keyframes against (see _vpGoSave's LosslessCut note).
  return { startSec, endSec, aFrame };
}
// Park a freshly set mark in the middle of the frame it was set on. Nothing on
// screen moves; it only takes the mark off a frame edge.
async function _vpSnapMark(key) {
  const st = _vpState;
  if (!st || st[key] == null || !_vpDiskAbsPath()) return;
  const was = st[key];
  const mid = await _vpFrameMidAt(was, 0);
  if (st !== _vpState || st[key] !== was) return;   // moved on meanwhile
  st[key] = mid;
  vpUpdateABStyle();
}

// (dev1060) One presented frame of a playing disk video, against the A→B loop.
// B's own frame on screen → jump back once that frame has had its time; any
// later frame → jump now. (A B on the file's last frame ends the video first,
// so a jump that finds it ended plays on from A, as the poll always did.)
function _vpLoopOnFrame(st, vid, mt) {
  if (vid.paused) return;
  // (dev1071) The range is _vpLoopRange's — A→B, a nudge's 2 s, or the zoomed
  // bar — and it already stands down for the step panel / a suspended loop.
  const r = _vpLoopRange(st);
  if (!r) return;
  const a = r.a, b = r.b;
  const fd = _vpFrameSec();
  const jump = () => {
    const r2 = (_vpState === st) ? _vpLoopRange(st) : null;
    if (!r2 || r2.a !== a || r2.b !== b) return;
    if (vid.paused && !vid.ended) return;          // paused by hand meanwhile
    // (dev1278) OnePlay: stop on B instead of going round.
    if (st.onePlay) { vid.pause(); _vpOnceStop(st, vid.currentTime); return; }
    vid.currentTime = a;
    if (vid.paused) vid.play().catch(() => {});
  };
  if (mt > b + 1e-4) { clearTimeout(st._loopT); st._loopT = null; jump(); return; }
  if (mt > b - fd + 1e-4 && !st._loopT) {
    st._loopT = setTimeout(() => { st._loopT = null; jump(); },
                           Math.max(0, fd * 1000 / (vid.playbackRate || 1) - 4));
  }
}

// Move A or B by `dir` frames (-1 / +1).
// (dev1059) Was ±0.1s, three frames at 30fps; a frame is the smallest step there
// is. (dev1060) …and it now PAUSES and puts the playhead on the frame the mark
// means: A's arrows show the first frame the clip keeps, B's the last. Clicks
// queue, so three fast clicks are three frames.
function vpAdjustAB(which, dir) {
  const st = _vpState;
  if (!st) return;
  st._nudgeQ = (st._nudgeQ || Promise.resolve()).then(async () => {
    const key = (which === 'a') ? 'aPoint' : 'bPoint';
    if (st !== _vpState || st[key] == null) return;
    if (_vpIsPlaying()) _vpPauseNow();
    const at = _vpDiskAbsPath()
      ? await _vpFrameMidAt(st[key], dir)
      : Math.max(0, st[key] + dir * _vpFrameSec());
    if (st !== _vpState) return;
    st[key] = at;
    vpUpdateABStyle();
    st.abLastAdj = which;   // (dev1071) Space now plays the 2 s at this mark (_vpLoopRange)
    _vpSeekAbsolute(at);
  }).catch(() => {});
}

// Save A-B range.
//
// (zip0128) It stopped writing to the row: the AB column in ml.json was renamed
// BA (BatchAdd marker for channel-imported rows), so A/B became a runtime-only
// convenience and this button did nothing but toast the numbers.
//
// (dev0667) It now saves the range as a USER LOOP — the viewer's own named A→B
// bookmark, stored in their browser via loops.js and listed on the menu's "My
// Loops" tab. Still nothing is written to ml.json: that file is dev-owned and
// FSA-clobbered on every save, so a viewer's marks could not survive there (and
// would leak into everyone else's data if they did).
function vpSaveAB() {
  if (!_vpState || _vpState.aPoint === null || _vpState.bPoint === null) {
    toast('Set both A and B points first', 1500);
    return;
  }
  const a = Math.min(_vpState.aPoint, _vpState.bPoint);
  const b = Math.max(_vpState.aPoint, _vpState.bPoint);
  const abStr = a.toFixed(2) + ':' + (b - a).toFixed(2);
  const row = (_vpState && _vpState.row) || window._vpCurrentRow;

  // No store, or a row with no identity to key the loop by (a slideshow disk
  // video has no UID) — fall back to the old display-only toast so the numbers
  // are still there to copy.
  if (!window.salLoops || !row || row.UID == null) {
    toast('A:B range = ' + abStr + '\n(not saved — display only)', 2500);
    return;
  }
  // A loop with no width would mount and instantly re-seek to itself.
  if (b - a < 0.05) {
    toast('A and B are at the same point — move one of them first', 2200);
    return;
  }
  const name = prompt('Save this A→B loop as:', _vpLoopDefaultName(row, a, b));
  if (name === null) return;                       // cancelled — nothing saved
  window.salLoops.add({
    uid: String(row.UID), link: String(row.link || ''),
    name: name.trim() || _vpLoopDefaultName(row, a, b), a: a, b: b
  }).then(res => {
    toast((res.created ? '★ Loop saved — see "My Loops"' : '★ Loop updated')
      + '\n' + window.salLoops.fmt(a) + ' → ' + window.salLoops.fmt(b), 2400);
  }).catch(() => {
    toast('Could not save the loop — browser storage may be full', 3000);
  });
}

// (dev0667) Default name offered when saving a loop: what the viewer would call
// this bit of this video. Title first (that's what the search results show),
// then the comment, then a bare UID, with the range appended so several loops
// on one video are told apart at a glance.
function _vpLoopDefaultName(row, a, b) {
  let base = String(row.VidTitle || row.VidComment || '').trim();
  if (!base) base = 'UID ' + row.UID;
  if (base.length > 44) base = base.slice(0, 44).trim() + '…';
  const f = window.salLoops ? window.salLoops.fmt : (s => Number(s).toFixed(1) + 's');
  return base + '  ' + f(a) + '–' + f(b);
}

// (dev0982) Captions are STICKY across V / Vss opens: the choice is kept in
// localStorage and every YT / Vimeo mount applies it once its player is ready.
// Shift+C and the CC button both flip it. Silent — no toast.
const VP_CC_KEY = 'slam-v-cc';
function _vpCcStored() {
  try { return localStorage.getItem(VP_CC_KEY) === '1'; } catch (_) { return false; }
}

// Push _vpState.ccOn into whichever player is mounted, and paint the CC button.
function _vpApplyCC() {
  if (!_vpState) return;
  const on = !!_vpState.ccOn;
  const btn = document.getElementById('vp-cc');
  if (btn) { btn.style.background = on ? '#050' : ''; btn.style.borderColor = on ? '#0f0' : ''; }
  const p = _vpState.player;
  if (!p || p.isDirectVideo) return;
  try {
    if (_vpState.isYT) {
      if (on) { p.loadModule('captions'); p.setOption('captions', 'track', { languageCode: 'en' }); }
      else p.unloadModule('captions');
    } else if (typeof p.enableTextTrack === 'function') {
      // Vimeo rejects a language the video has no track for — fall back to its
      // first track rather than showing nothing.
      if (on) {
        p.enableTextTrack('en').catch(() => p.getTextTracks().then(tr => {
          if (tr && tr[0]) return p.enableTextTrack(tr[0].language, tr[0].kind);
        })).catch(() => {});
      } else {
        p.disableTextTrack().catch(() => {});
      }
    }
  } catch (_) {}
}

function vpToggleCC() {
  if (!_vpState) return;
  _vpState.ccOn = !_vpState.ccOn;
  try { localStorage.setItem(VP_CC_KEY, _vpState.ccOn ? '1' : '0'); } catch (_) {}
  _vpApplyCC();
}

// (dev0258) Selected-mode helpers — the timeline in Selected mode represents
// the concatenated selected dur, not the full video. Position within that
// virtual timeline = (cumulative dur of finished segs) + (ct - currentSeg.start).
function _vpSelectedTotal() {
  return (_vpState && _vpState.segs)
    ? _vpState.segs.reduce((a, s) => a + s.dur, 0) : 0;
}
function _vpSelectedPos(ct) {
  const segs = _vpState.segs;
  let cumul = 0;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (ct >= s.start - 0.05 && ct <= s.start + s.dur + 0.05) {
      return cumul + Math.max(0, ct - s.start);
    }
    cumul += s.dur;
  }
  return null; // ct lies in unselected territory
}

function vpUpdateTimeline() {
  if (!_vpState || !_vpState.player) return;

  const updateUI = (ct, dur, live) => {
    _vpState.currentTime = ct;
    _vpState.duration = dur;
    if (!(dur > 0)) { vpUpdatePlayBtn(); return; }

    // (dev0263) Cap open-ended segments — when a row has no VidRange,
    // segs default to [{start:0, dur:99999}] (see line ~382). Without
    // capping:
    //   • Selected-mode loop never fires (ct never reaches 99998.95),
    //     so single-segment videos play once and stop;
    //   • Timeline scrub computes pct * sum(seg.dur) ≈ pct * 99999,
    //     so a click halfway through tries to seek to 50000 s — the
    //     player clamps to end and looks frozen.
    // Cap once dur is known. seg.dur is mutable so we just lower it
    // in place; the markers redraw via _vpState.markersToken when the
    // (dur.toFixed(1) + segs.length) key changes on first knowledge.
    if (_vpState.segs && _vpState.segs.length) {
      _vpState.segs.forEach(s => {
        if (s.start + s.dur > dur + 0.5) {
          s.dur = Math.max(1, dur - s.start);
        }
      });
    }

    const progress = document.getElementById('vp-progress');
    const playhead = document.getElementById('vp-playhead');
    const markers  = document.getElementById('vp-markers');

    const isSel   = _vpState.isSelected;
    const hasSegs = _vpState.segs && _vpState.segs.length > 0;

    // ── Progress %: Selected = position within concatenated selections;
    //               Full     = position within full video.
    // (dev0925) tlw.zoomed outranks Selected mode: while the bar is a window
    // onto the cut it is a linear ruler, and the concatenated mapping (which
    // is not linear in video time) would put the playhead nowhere real.
    const tlw = _vpTlWindow();
    let pct;
    if (!tlw.zoomed && isSel && hasSegs) {
      const total = _vpSelectedTotal();
      const pos   = _vpSelectedPos(ct);
      pct = (pos !== null && total > 0) ? (pos / total) * 100 : 0;
    } else {
      pct = _vpTlPctOf(ct);
    }
    pct = Math.max(0, Math.min(100, pct));
    progress.style.width = pct + '%';
    playhead.style.left  = 'calc(' + pct + '% - 1px)';

    // ── Markers: redraw whenever mode/seg-count/duration changes ──
    // (dev0925) The window is part of the layout, so it belongs in the cache
    // token — otherwise the bands are drawn once at the old scale and never
    // move again.
    const renderToken = (isSel ? 'sel:' : 'full:') + dur.toFixed(1)
      + ':' + (hasSegs ? _vpState.segs.length : 0)
      + ':' + tlw.t0.toFixed(2) + '-' + tlw.t1.toFixed(2);
    if (_vpState.markersToken !== renderToken) {
      _vpState.markersToken = renderToken;
      // (dev1070) Same layout change moves the A/B lines (Selected ↔ Full
      // re-lays the bar), and a duration just learned fixes the A/B width.
      _vpUpdateABLines();
      _vpSizeABBtns();
      markers.innerHTML = '';
      // (dev0258) Per-segment color palette — matches video.js (E timeline)
      // so a given segment looks the same in V and E.
      const VP_COLOURS = ['#2a6ef5','#e5732a','#2aa87a','#c03ec0','#c0c03e','#e53a3a'];
      const _labelFor = (seg, i) => seg.comment || ('Seg ' + (i + 1));
      const _bandTextCss = 'display:flex;align-items:center;justify-content:center;'
        + 'font-size:10px;color:#fff;font-weight:bold;line-height:1;'
        + 'white-space:nowrap;text-overflow:ellipsis;padding:0 3px;'
        + 'text-shadow:0 1px 1px rgba(0,0,0,0.6);';
      if (hasSegs && isSel && !tlw.zoomed) {
        // Concatenated layout — segments laid out contiguously, each in
        // its own color so the divisions are obvious. Label shown on each.
        const total = _vpSelectedTotal();
        let cumul = 0;
        _vpState.segs.forEach((seg, i) => {
          const startPct = (cumul / total) * 100;
          const widthPct = (seg.dur / total) * 100;
          const colour   = VP_COLOURS[i % VP_COLOURS.length];
          const m = document.createElement('div');
          m.style.cssText = 'position:absolute;top:2px;bottom:2px;'
            + 'left:' + startPct + '%;width:' + widthPct + '%;'
            + 'background:' + colour + ';opacity:0.85;overflow:hidden;'
            + (i < _vpState.segs.length - 1 ? 'border-right:2px solid #fff;' : '')
            + _bandTextCss;
          m.textContent = _labelFor(seg, i);
          m.title = 'Seg ' + (i+1) + (seg.comment ? ' — ' + seg.comment : '')
            + ': ' + seg.start.toFixed(1) + 's - '
            + (seg.start + seg.dur).toFixed(1) + 's';
          markers.appendChild(m);
          cumul += seg.dur;
        });
      } else if (hasSegs) {
        // Full layout — segments at their actual video-time positions,
        // overlaid on the full-video timeline. Same color scheme + labels.
        // (dev0925) Against the WINDOW, not the duration. A band entirely
        // outside it is skipped; one straddling an edge is clipped to it.
        _vpState.segs.forEach((seg, i) => {
          const rawL = _vpTlPctOf(seg.start);
          const rawR = _vpTlPctOf(seg.start + seg.dur);
          if (rawR <= 0 || rawL >= 100) return;
          const startPct = Math.max(0, rawL);
          const widthPct = Math.min(100, rawR) - startPct;
          const colour   = VP_COLOURS[i % VP_COLOURS.length];
          const m = document.createElement('div');
          m.style.cssText = 'position:absolute;top:2px;bottom:2px;'
            + 'left:' + startPct + '%;width:' + widthPct + '%;'
            + 'background:' + colour + ';opacity:0.85;'
            + 'border-radius:2px;border:1px solid #fff;overflow:hidden;'
            + _bandTextCss;
          m.textContent = _labelFor(seg, i);
          m.title = 'Seg ' + (i+1) + (seg.comment ? ' — ' + seg.comment : '')
            + ': ' + seg.start.toFixed(1) + 's - '
            + (seg.start + seg.dur).toFixed(1) + 's';
          markers.appendChild(m);
        });
      }
    }

    // ── A-B looping overrides segment walk ──
    // (dev0263) Follow seek with play(): if ct reached bPoint right at
    // real-video end, YT/direct may already be in ENDED state and a
    // bare seek alone won't resume.
    // (dev0410) Pause this background A-B auto-loop while the manual step panel
    // is open so the two don't fight over seeks. The fsb itself is independent
    // of A-B; this is only a "don't fight the open panel" guard.
    // (dev0701) …and stands down while a manual scrub has parked the playhead
    // outside the window (see _vpScrubTo); it re-arms the moment playback is
    // back inside A→B.
    // (dev1071) …but it no longer re-arms by itself when playback wanders back
    // into A→B: after a click outside, play is free over what the bar shows
    // until a click lands inside A→B again (_vpScrubTo). The range itself —
    // A→B, a nudge's 2 s, or the zoomed bar — is _vpLoopRange's.
    const lr = _vpLoopRange(_vpState);
    if (lr) {
      // (dev1060) A disk video loops per frame (_vpLoopOnFrame); here that is
      // only the safety net — or the end of the file, where frames stop coming.
      const bWrap = _vpState._rvfcLoop
        ? Math.min(lr.b + 0.3, (_vpState.duration || Infinity) - 0.001)
        : lr.b;
      // (dev1071) Only while playing (or ended). A PAUSED playhead parked on B —
      // exactly where nudging B leaves it — counted as "reached B", so the
      // loop jumped to A and started playing on every B nudge.
      if (live && ct >= bWrap && _vpState.onePlay) {
        // (dev1278) OnePlay: stop at B (the poll's share of it; disk videos
        // usually stop in _vpLoopOnFrame first).
        if (_vpState._onceAt == null || Math.abs(_vpState._onceAt - ct) > 0.25) {
          _vpPauseNow();
          _vpOnceStop(_vpState, ct);
        }
      } else if (live && ct >= bWrap) {
        if (_vpState.isYT) {
          _vpState.player.seekTo(lr.a, true);
          if (_vpState.player.playVideo) _vpState.player.playVideo();
        } else {
          _vpState.player.setCurrentTime(lr.a);
          if (_vpState.player.play) _vpState.player.play();
        }
      }
    }
    // ── Selected mode: walk through all segments, loop to first after last ──
    // (dev0410) Likewise paused while the manual step panel is open so the
    // segment walk doesn't fight its seeks.
    // (dev1278) Stands down while playing backward: _vpRevStart walks the
    // segments itself, the other way.
    else if (!window._vpFSB && isSel && hasSegs && !_vpState._rev) {
      const seg = _vpState.segs[_vpState.segIdx];
      // (dev1278) OnePlay: the last segment's end stops there (only while
      // playing — a paused playhead parked on the end is left alone).
      if (_vpState.onePlay && live && !_vpState.slideshowNoLoop &&
          _vpState.segIdx >= _vpState.segs.length - 1 &&
          ct >= seg.start + seg.dur - 0.05) {
        _vpPauseNow();
        _vpOnceStop(_vpState, ct);
      } else if (_vpState.onePlay && !live && _vpState._onceAt != null &&
                 _vpState.segIdx >= _vpState.segs.length - 1 &&
                 ct >= seg.start + seg.dur - 0.05) {
        // stopped at the end: hold, don't walk on
      } else if (ct >= seg.start + seg.dur - 0.05) {
        // (dev0280) Slideshow: when the LAST segment finishes, don't loop —
        // close V so the slideshow advances to the next slide.
        // (dev0718) …unless a crop holds this video, in which case fall through
        // and loop back to the first segment rather than closing.
        // (dev1294) …and a row opened by a slide's popup line returns to the slide.
        if ((_vpState.slideshowNoLoop || _vpPopEndClose()) && !_vpCropHolding() &&
            _vpState.segIdx >= _vpState.segs.length - 1) {
          if (typeof vpClose === 'function') vpClose();
          return;
        }
        const nextIdx = (_vpState.segIdx + 1) % _vpState.segs.length;
        _vpState.segIdx = nextIdx;
        const next = _vpState.segs[nextIdx];
        // (dev0263) See A-B note — play() after seek so the loop
        // restarts even when the segment ran to the very end of the
        // underlying video and the player has parked in ENDED.
        if (_vpState.isYT) {
          _vpState.player.seekTo(next.start, true);
          if (_vpState.player.playVideo) _vpState.player.playVideo();
        } else {
          _vpState.player.setCurrentTime(next.start);
          if (_vpState.player.play) _vpState.player.play();
        }
      } else if (ct < seg.start - 0.5) {
        // ct landed before this seg's window (e.g. after a Full-mode seek
        // followed by toggle back to Selected) — snap forward into seg.
        if (_vpState.isYT) _vpState.player.seekTo(seg.start, true);
        else _vpState.player.setCurrentTime(seg.start);
      }
    }
    // ── Full mode: no auto-seek; user drives playback freely ──
    // (dev1278) …except at the very end: Loop goes back to the start, OnePlay
    // stops (the player has already stopped). Not in a slideshow (its 'ended'
    // advances the show), not while a crop holds the last frame, not backward.
    else if (!window._vpFSB && !_vpState._rev && !_vpState.slideshowNoLoop &&
             !_vpCropHolding() && live && dur > 0 && ct >= dur - 0.08) {
      if (_vpPopEndClose()) {   // (dev1294) popup line's row: back to the slide
        if (typeof vpClose === 'function') vpClose();
        return;
      } else if (_vpState.onePlay) {
        if (_vpState._onceAt == null) _vpOnceStop(_vpState, ct);
      } else if (_vpState.isYT) {
        _vpState.player.seekTo(0, true);
        if (_vpState.player.playVideo) _vpState.player.playVideo();
      } else {
        _vpState.player.setCurrentTime(0);
        if (_vpState.player.play) _vpState.player.play();
      }
    }

    vpUpdatePlayBtn();
  };
  
  // (dev1071) `live` = playing, or ended at the file's end (dev0263: a loop
  // whose B is the very end finds the player ENDED, not playing).
  if (_vpState.isYT) {
    const ct = _vpState.player.getCurrentTime();
    const dur = _vpState.player.getDuration();
    let ps = -1;
    try { ps = _vpState.player.getPlayerState(); } catch (_) {}
    updateUI(ct, dur, ps === 1 || ps === 0);
  } else {
    const p = _vpState.player;
    Promise.all([
      p.getCurrentTime(),
      p.getDuration(),
      p.getPaused ? Promise.resolve(p.getPaused()).catch(() => false) : false,
      p.el ? !!p.el.ended
           : (p.getEnded ? Promise.resolve(p.getEnded()).catch(() => false) : false)
    ]).then(([ct, dur, paused, ended]) => updateUI(ct, dur, !paused || !!ended));
  }
}

// (dev0642) Play with a mute-fallback. Mobile browsers refuse UNMUTED
// play for rows with Mute='0': autoplay at mount is gestureless, and even
// V's ▶ button doesn't help because the tap gesture never crosses into the
// cross-origin iframe (playVideo is just a postMessage). The player then
// sits "unstarted" showing YT's big red button — which is itself dead,
// since V stamps pointer-events:none on the iframe (dev0335). So: try to
// play, and if the player hasn't reached playing/buffering shortly after,
// mute and retry (muted play is always permitted), syncing _vpState.muted
// + the 🔇 icon so one tap on the mute button restores sound (that tap IS
// a real gesture on an already-playing video, which browsers allow).
function _vpYtNudgePlay(p) {
  try { p.playVideo(); } catch (_) {}
  setTimeout(() => {
    if (!_vpState || _vpState.player !== p || _vpState.muted) return;
    try {
      const st = p.getPlayerState();
      if (st === 1 || st === 3) return;   // playing / buffering — all good
      _vpState.muted = true;
      p.mute();
      p.playVideo();
      const mb = document.getElementById('vp-mute');
      if (mb) mb.innerHTML = window.muteIconHTML ? window.muteIconHTML(true) : '🔇';
      if (typeof toast === 'function') toast('started muted — tap 🔇 for sound', 1800);
    } catch (_) {}
  }, 1200);
}

// YouTube mount for VP
// (zip0149) Helper: as soon as YT or Vimeo SDK injects an <iframe> into
// our host div, stamp it with an `allow` attribute that grants autoplay,
// encrypted-media, and fullscreen permissions. This is the documented
// fix (per caniuse / MDN Permissions Policy) for Opera Mini Android,
// which otherwise blocks media — including muted autoplay — inside
// cross-origin iframes that lack an explicit allow grant.
//
// We also set `playsinline` as a property (boolean) since some Webkit
// derivatives still consult it to decide whether to escape to a native
// fullscreen player on tap.
//
// MutationObserver fires synchronously-ish (microtask) after the iframe
// is appended but before its document load completes, so the permission
// policy is applied in time. Falls back to setting the attribute on any
// pre-existing iframe (defensive — should be a no-op).
function vpAllowAutoplayOnIframe(host) {
  if (!host) return;
  const stamp = (ifr) => {
    try {
      ifr.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
      ifr.setAttribute('allowfullscreen', 'true');
      ifr.setAttribute('playsinline', '');
      ifr.setAttribute('webkit-playsinline', '');
    } catch (_) {}
  };
  // Existing iframe (defensive)
  const existing = host.querySelector('iframe');
  if (existing) stamp(existing);
  // Future iframe
  try {
    const obs = new MutationObserver((muts) => {
      for (const m of muts) {
        for (const node of m.addedNodes) {
          if (node && node.tagName === 'IFRAME') stamp(node);
          else if (node && node.querySelector) {
            const nested = node.querySelector('iframe');
            if (nested) stamp(nested);
          }
        }
      }
    });
    obs.observe(host, { childList: true, subtree: true });
    // Auto-disconnect after 5s — by then the iframe is mounted and stamped.
    setTimeout(() => { try { obs.disconnect(); } catch (_) {} }, 5000);
  } catch (_) {}
}

// (dev0287) Format a duration in seconds as H:MM:SS or M:SS.
function _vpFmtDur(s) {
  if (!isFinite(s) || s < 0) return '–:––';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60).toString().padStart(2, '0');
  if (h > 0) return h + ':' + m.toString().padStart(2, '0') + ':' + sec;
  return m + ':' + sec;
}

// (dev0287) Disk-video info overlay — resolution + duration + filename.
// Mounted only when the current row was synthesized from a disk file
// (row._directVideoFile === true, set by slideshow.js). Hotkey R toggles.
// Default ON: this V doubles as a management view for local files, so the
// metadata is the point. Hidden cleanly on next vpClose (host is wiped).
function _vpMountDiskInfoOverlay(host, vid, row) {
  if (!row || !row._directVideoFile) return;
  // (dev0303) Slideshow's review mode owns its own bottom filename + resolution
  // overlay (much bigger fonts) — suppress V's upper-left disk-info overlay
  // when called from there so the two don't compete.
  if (_vpState && _vpState.suppressDiskInfoOverlay) return;
  const ov = document.createElement('div');
  ov.id = 'vp-disk-info';
  // (dev0749) Twice the type, and no longer toggleable — see the note where R
  // used to live. At 24px it reads from across the room, which is the point of
  // a caption that says which file is on screen.
  ov.style.cssText =
    'position:absolute;top:8px;left:8px;z-index:50;pointer-events:none;' +
    'background:rgba(0,0,0,0.55);color:#dfe6f0;padding:6px 9px;border-radius:4px;' +
    'font:24px/1.35 ui-monospace,Consolas,monospace;white-space:pre;' +
    'max-width:60%;overflow:hidden;text-overflow:ellipsis;';
  host.appendChild(ov);
  const fname = row.VidTitle || (row.comment || '').split(/[\\/]/).pop() || '(unnamed)';
  let fps = '';   // (dev1110) filled in when the probe answers
  const render = () => {
    const w = vid.videoWidth, h = vid.videoHeight;
    const res = (w && h) ? (w + '×' + h) : '…';
    const dur = _vpFmtDur(vid.duration);
    ov.textContent = fname + '\n' + res + (fps ? ' · ' + fps + ' fps' : '') + '   ' + dur;
  };
  render();
  vid.addEventListener('loadedmetadata', render);
  vid.addEventListener('durationchange', render);
  if (_vpState) _vpState.diskInfoOverlay = ov;
  // (dev1110) …and the frame rate, which the <video> element cannot tell us.
  _vpSourceFpsLabel(_vpCropResolveAbsPathCached(row.comment || row.VidTitle || ''))
    .then(f => { if (f && ov.isConnected) { fps = f; render(); } });
}

// (dev1110) The source's frame rate for display — "120", "29.97", "30" — from
// the probe the Ken Burns and the frame nudges use (_vpProbeFps: on a Galaxy
// VFR clip that is the snapped average, not the 120 Hz timebase). One probe per
// file per mount, keyed by path because a slideshow reuses _vpState. Null when
// the path is not known without asking.
function _vpSourceFpsLabel(absPath) {
  if (!absPath) return Promise.resolve(null);
  const st = _vpState;
  if (st && st._srcFpsFor === absPath && st._srcFpsP) return st._srcFpsP;
  const p = _vpProbeFps(absPath).then(f => {
    const m = /^(\d+)\/(\d+)$/.exec(String(f || ''));
    const v = m ? (+m[1] / +m[2]) : parseFloat(f);
    if (!(v > 0 && v < 1000)) return null;
    return (Math.abs(v - Math.round(v)) < 0.005) ? String(Math.round(v)) : v.toFixed(2);
  }).catch(() => null);
  if (st) { st._srcFpsFor = absPath; st._srcFpsP = p; }
  return p;
}

// (dev0288) ── CROP OVERLAY (disk videos only) ─────────────────────────────
// Lets the user draw an aspect-locked rectangle over a playing disk video
// and click "Crop" to slice that region with ffmpeg → <name>_crop.<ext>
// in the original file's directory. Aspect: 16:9 (L) or 9:16 (P), swapped
// with T while overlay is up. C toggles the overlay. Default: centered,
// 30% of frame, landscape.
//
// Coord systems:
//   screen  — pointerevent client coords inside the host
//   render  — the visible video rect inside host (after object-fit:contain
//             letterboxing). screen→render = subtract letterbox offset
//   frac    — render coords divided by render size; range [0,1]. The rect's
//             persisted form — survives host resize and orientation flips
//   source  — frac × videoWidth/videoHeight, snapped to even pixels because
//             libx264 requires even dimensions. This is what ffmpeg eats.

function _vpCropRenderRect(host, vid) {
  const HW = host.clientWidth, HH = host.clientHeight;
  const VW = vid.videoWidth || 16, VH = vid.videoHeight || 9;
  const scale = Math.min(HW / VW, HH / VH);
  const rw = VW * scale, rh = VH * scale;
  const rx = (HW - rw) / 2, ry = (HH - rh) / 2;
  return { rx, ry, rw, rh, VW, VH };
}

// Default-size rect (30% of frame) at given aspect, centered. fracRatio is
// frac_w / frac_h — depends on the video's aspect, since the locked ratio
// is 16:9 (or 9:16) in SOURCE pixels, not screen pixels.
function _vpCropFracForAspect(aspect, vid) {
  const VW = vid.videoWidth || 16, VH = vid.videoHeight || 9;
  const srcAR = aspect === 'L' ? 16 / 9 : 9 / 16;
  const fracRatio = srcAR * (VH / VW);
  let fw, fh;
  if (fracRatio >= 1) { fw = 0.3; fh = fw / fracRatio; }
  else                { fh = 0.3; fw = fh * fracRatio; }
  if (fw > 1) { fh /= fw; fw = 1; }
  if (fh > 1) { fw /= fh; fh = 1; }
  return { x: (1 - fw) / 2, y: (1 - fh) / 2, w: fw, h: fh, ratio: fracRatio };
}

// (dev0960) The whole picture, unconstrained. `ratio` is in FRACTION space, so
// 1 here means "the source's own shape" — the same value _vpCropFullFrame has
// always written for ⇧F.
function _vpCropFracFull() { return { x: 0, y: 0, w: 1, h: 1, ratio: 1 }; }

// (dev0318) True when the tilted crop rect has any corner outside the source
// frame → ffmpeg black-fills that wedge on save. Drives the amber dim-label.
// Corners = center ± half-extents rotated by the screen tilt (CW for +angle).
function _vpCropTiltOOB(state, VW, VH) {
  if (!state.angle) return false;
  const cx = (state.frac.x + state.frac.w / 2) * VW;
  const cy = (state.frac.y + state.frac.h / 2) * VH;
  const hw = state.frac.w * VW / 2, hh = state.frac.h * VH / 2;
  const t = state.angle * Math.PI / 180, ct = Math.cos(t), st = Math.sin(t);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const dx = sx * hw, dy = sy * hh;
    const x = cx + dx * ct - dy * st;
    const y = cy + dx * st + dy * ct;
    if (x < 0 || x > VW || y < 0 || y > VH) return true;
  }
  return false;
}

// (dev0777) ── Bleed: a crop rect allowed to outgrow the source frame ─────────
// A 16:9 crop of a portrait clip is capped at the frame's width, and therefore
// at 9/16 of it in height. To take in MORE of a tall subject the rect has to be
// wider than the picture has pixels, and the surplus renders as black bars.
//
// The bars are symmetric by construction rather than by correction: bleed is
// only ever produced by making the rect LARGER than the frame, never by dragging
// a smaller one off the edge. Once an axis is bigger than the frame, dead centre
// is the only position with equal bars, so it pins there — and while the rect
// still fits, the clamp is exactly the one that was always there. Nothing about
// bleed changes behaviour until the rect actually outgrows the picture.
// (dev0778) …and the surplus is DISCARDED, not filled. The rect is a REACH, not
// a frame: what renders is the part of it that is actually picture, so growing a
// locked 16:9 box past the edge of a portrait clip walks the OUTPUT ASPECT
// continuously from 16:9, through square, to the source's own shape — it is an
// aspect dial, not a bar generator. Nothing black is ever encoded.
//
// Why not pillarbox (dev0777 did, for one commit): baked bars are irreversible
// and cost real resolution, V and the slideshow letterbox on their own so bars
// there land inside bars, and in G a bar-padded 16:9 file has NO cover overflow,
// which leaves dev0758's object-position/COI nothing to move. Display-time
// fitting is strictly better than a decision burned into the pixels. The proxy
// keeps its `pad` support for the day something genuinely needs a fixed aspect.
const VP_BLEED_MAX = 4;      // rect may reach 4× the frame on either axis

// What actually renders: the rect clipped to the frame. Identity for any rect
// that fits, so every non-bled path is unchanged.
// (dev1092) The CRF slider shows the number ffmpeg is given, on the scale of
// the encoder that is chosen. x265's scale runs about 5 above x264's for the
// same picture, so H.265 gets 5 more travel; switching the encoder moves the
// value by 5 (see the encoder select) rather than the payload adding it unseen.
const VP_CRF_MAX_H264 = 28;
const VP_CRF_MAX_H265 = 33;
// (dev1110) The GPU encoder (h264_amf) has no CRF: the number is a constant QP,
// and it needs about 3 more than x264's CRF for the same picture (measured on a
// 1080p120 clip: QP 26 ≈ CRF 23, at about twice the bytes).
const VP_CRF_MAX_AMF = 31;
const VP_CRF_OFFSET = { h264: 0, h265: 5, h264amf: 3 };
// Which scale the slider is on. GIF and the LosslessCut modes have no number of
// their own, so they keep whichever scale it was on.
function _vpCrfScale(state) {
  const v = state && state.vcodec;
  return (v === 'h264' || v === 'h265' || v === 'h264amf') ? v : ((state && state._crfScale) || 'h264');
}
function _vpCrfPaint(state, bar) {
  if (!state || !bar) return;
  const sl  = bar.querySelector('#vp-crop-crf');
  const val = bar.querySelector('#vp-crop-crf-val');
  const lbl = bar.querySelector('#vp-crop-crf-lbl');
  const scale = _vpCrfScale(state);
  const max = scale === 'h265' ? VP_CRF_MAX_H265 : scale === 'h264amf' ? VP_CRF_MAX_AMF : VP_CRF_MAX_H264;
  state.crf = Math.max(0, Math.min(max, Math.round(+state.crf || 0)));
  if (sl)  { sl.max = String(max); sl.value = String(state.crf); }
  if (val) val.textContent = String(state.crf);
  if (lbl) lbl.textContent = (scale === 'h264amf') ? 'QP' : 'CRF';   // (dev1110)
}

function _vpEffFrac(state) {
  const f = state.frac;
  if (!state.bleed) return { x: f.x, y: f.y, w: f.w, h: f.h };
  const x0 = Math.max(0, f.x), y0 = Math.max(0, f.y);
  const x1 = Math.min(1, f.x + f.w), y1 = Math.min(1, f.y + f.h);
  return { x: x0, y: y0, w: Math.max(0.01, x1 - x0), h: Math.max(0.01, y1 - y0) };
}

// resHeight is the SHORT side — the proxy scales height for 'L' and width for
// 'P' — so once the output is no longer a locked 16:9 the flag has to come from
// the pixels rather than from what the rect was nominally locked to. Past ~1.78×
// on a portrait source the output goes portrait, and without this it would be
// scaled on the wrong axis.
function _vpEffAspect(sw, sh) { return (sw >= sh) ? 'L' : 'P'; }

// The output's shape, named the way people say it. Even-pixel rounding stops
// 2160×1214 from reducing to 16:9 on its own (it lands on 1080:607), so snap to
// the familiar ratios within half a percent and fall back to cinema notation
// for anything genuinely in between.
const VP_AR_NAMES = [
  [16/9, '16:9'], [9/16, '9:16'], [4/3, '4:3'],  [3/4, '3:4'],
  [3/2,  '3:2'],  [2/3,  '2:3'],  [5/4, '5:4'],  [4/5, '4:5'],
  [1,    '1:1'],  [21/9, '21:9'], [2/1, '2:1'],  [1/2, '1:2']
];
function _vpAspectLabel(sw, sh) {
  if (!sw || !sh) return '';
  const r = sw / sh;
  for (const [v, name] of VP_AR_NAMES) if (Math.abs(r / v - 1) < 0.005) return name;
  return (r >= 1) ? (r.toFixed(2) + ':1') : ('1:' + (1 / r).toFixed(2));
}

function _vpFitAxis(v, size, bleed) {
  if (bleed && size > 1) return (1 - size) / 2;
  return Math.max(0, Math.min(Math.max(0, 1 - size), v));
}

// (dev0790) Per-axis ceiling: 4× the frame, and never a canvas x264 would
// refuse. The free-shape resize uses these directly, since with no locked ratio
// there is nothing to convert one axis's cap through.
function _vpBleedCapAxes(VW, VH) {
  return { w: Math.min(VP_BLEED_MAX, 16384 / Math.max(1, VW)),
           h: Math.min(VP_BLEED_MAX, 16384 / Math.max(1, VH)) };
}

// Largest frac.w the rect may take: 4× the frame, and never a canvas x264 would
// refuse. ratio is frac.w / frac.h, so the height cap converts through it.
function _vpBleedCap(state, VW, VH) {
  const ratio = state.frac.ratio || (state.frac.w / (state.frac.h || 1)) || 1;
  const cap = _vpBleedCapAxes(VW, VH);
  return Math.max(0.05, Math.min(cap.w, cap.h * ratio));
}

// (dev0790) ── The ratio lock ─────────────────────────────────────────────────
// Freeing it costs nothing downstream, which is why this is a UI switch and not
// a new render path: the save already derives L/P from the OUTPUT pixels
// (_vpEffAspect), names whatever shape it lands on (_vpAspectLabel) and puts it
// in the filename. ⇧F's whole-frame crop and Q's reach dial have been producing
// non-16:9 files since dev0725 / dev0778 — this just lets you draw one directly.
//
// What IS lost is the guarantee that the clip drops into a 16:9 / 9:16 grid cell
// without letterboxing, so the lock stays the default and one key brings it back.
function _vpCropSetFree(state, on) {
  if (!state) return;
  state.freeRatio = !!on;
  if (state.freeRatio) state.frac.ratio = state.frac.w / (state.frac.h || 1);
  _vpCropPaintAspectChip(state);
}

// The bar chip is the one place that says what the box is locked to, so it has
// to name a free shape as precisely as a locked one — and it reads the EFFECTIVE
// rect, so under bleed it quotes the shape that will actually be encoded.
function _vpCropPaintAspectChip(state) {
  const lbl = state && state.el && state.el.bar &&
              state.el.bar.querySelector('#vp-crop-aspect');
  if (!lbl) return;
  if (state.freeRatio) {
    const vid = _vpState && _vpState.player && _vpState.player.el;
    const img = _vpState && _vpState._img;
    const VW = (vid && vid.videoWidth)  || (img && img.naturalWidth)  || 16;
    const VH = (vid && vid.videoHeight) || (img && img.naturalHeight) || 9;
    const ef = _vpEffFrac(state);
    lbl.textContent = '⇕ ' + (_vpAspectLabel(ef.w * VW, ef.h * VH) || 'free');
    lbl.style.background = '#3d2a5c';
    lbl.title = 'Any shape — every side and corner drags on its own. ' +
                '⇧T locks this ratio · click for 16:9 / 9:16.';
    return;
  }
  const full = (state.frac.w >= 0.999 && state.frac.h >= 0.999);
  lbl.textContent = full ? 'full' : (state.aspect === 'L' ? '16:9' : '9:16');
  lbl.style.background = '#234';
  lbl.title = 'Locked ratio — the corners scale it. Drag a SIDE (or ⇧T) for any shape.';
}

// ⇧T — lock the shape the box is in now, or let go of the lock it has. Locking
// keeps the current rect exactly; it only changes what the corners do next.
function _vpCropToggleFree() {
  if (!_vpState || !_vpState.crop) return;
  const s = _vpState.crop;
  if (s.track.on && s.track.keys.length) {
    if (typeof toast === 'function') toast('◈ size is locked while a track is armed — ⇧R clears it', 2600);
    return;
  }
  _vpCropSetFree(s, !s.freeRatio);
  if (typeof toast === 'function') {
    toast(s.freeRatio
      ? '⇕ any shape — drag any side or corner on its own. ⇧T locks whatever you land on.'
      : '▭ ratio locked at ' + (s.el.bar.querySelector('#vp-crop-aspect') || {}).textContent +
        ' — the corners scale it', s.freeRatio ? 3400 : 2000);
  }
}

// (dev0777) ── Track: where the crop window sits at time t ────────────────────
// MUST stay the same formula the proxy's buildTrackExpr emits, or the on-screen
// preview is a promise the render does not keep. Hold before the first key,
// interpolate between, hold after the last.
function _vpTrackAt(track, t) {
  const keys = (track && track.keys) || [];
  if (!keys.length) return null;
  const first = keys[0], last = keys[keys.length - 1];
  if (t <= first.t) return { x: first.x, y: first.y };
  if (t >= last.t)  return { x: last.x,  y: last.y  };
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (t < b.t) {
      let p = (b.t - a.t) > 0 ? (t - a.t) / (b.t - a.t) : 0;
      if (track.ease === 'smooth') p = p * p * (3 - 2 * p);
      return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p };
    }
  }
  return { x: last.x, y: last.y };
}

// Resample the track onto the clip A→B. Keys the user stamped outside the marks
// are not simply dropped — the position they imply AT the mark is what the
// render must start and end on, so the ends are evaluated rather than taken.
// Times come back clip-relative, which is what the crop expression reads (`-ss`
// before `-i` rebases the filter clock to 0, same as drawtext's from/to).
function _vpTrackClipKeys(track, startSec, endSec) {
  const dur = endSec - startSec;
  if (!(dur > 0) || !track || !track.keys.length) return [];
  const a = _vpTrackAt(track, startSec), b = _vpTrackAt(track, endSec);
  const out = [{ t: 0, x: a.x, y: a.y }];
  track.keys.forEach(k => {
    if (k.t > startSec + 1e-3 && k.t < endSec - 1e-3) {
      out.push({ t: k.t - startSec, x: k.x, y: k.y });
    }
  });
  out.push({ t: dur, x: b.x, y: b.y });
  // The proxy rejects spans shorter than 0.05s (they divide by zero in the
  // expression), so thin them here rather than fail the render.
  const kept = [out[0]];
  for (let i = 1; i < out.length; i++) {
    if (out[i].t >= kept[kept.length - 1].t + 0.05) kept.push(out[i]);
  }
  // The clip's own end matters more than an interior key that crowded it out.
  const tail = out[out.length - 1];
  if (kept.length > 1 && kept[kept.length - 1].t < tail.t) kept[kept.length - 1] = tail;
  // 8 is the proxy's cap; drop interior keys evenly rather than the ends.
  while (kept.length > 8) kept.splice(Math.floor(kept.length / 2), 1);
  return kept;
}

// (dev0717) How much the chosen output resolution would ENLARGE the crop rect.
// resHeight is the SHORT side either way — the proxy scales height for L
// (`scale=-2:H`) and width for P (`scale=H:-2`) — so it is compared against
// whichever source dimension that is. >1 means ffmpeg upscales: no new detail,
// only a bigger file. Returns 1 for 'Same', which emits no scale filter at all.
// Drives both the live amber dim-label and the save-time confirm.
// (dev0718) True while the crop overlay is open. A crop session HOLDS the
// current video: the slideshow must not advance out from under a half-finished
// crop when the clip ends, and ←/→ frame-step instead of changing slides.
// Consulted by the 'ended' listener, the segment walk, and the arrow keys.
function _vpCropHolding() {
  return !!(_vpState && _vpState.crop &&
            _vpState.crop.el.container.style.display !== 'none');
}

function _vpCropUpscaleFactor(state, sw, sh) {
  const resH = state.resHeight;
  if (!Number.isFinite(resH) || resH <= 0) return 1;
  // (dev0778) sw/sh are the OUTPUT crop — the rect already clipped to the frame
  // — and the aspect flag is derived from them, so this is the genuine short
  // side whatever shape the bleed dial has landed on.
  let srcShort = (_vpEffAspect(sw, sh) === 'P') ? sw : sh;
  // (dev0720) A Ken Burns move ENDS on the inner box, so that — not the whole
  // crop — is the framing that has to carry the output resolution. Judge the
  // enlargement by the tightest moment of the shot.
  // (dev1104) …or the start box, when that is the tighter of the two.
  if (state.ken && state.ken.on && state.ken.frac.w > 0) {
    srcShort *= Math.min(state.ken.frac.w, state.ken.from ? state.ken.from.w : 1);
  }
  if (!srcShort) return 1;
  return resH / srcShort;
}

// (dev0720) Playhead now, in seconds, for a disk video. The crop overlay only
// mounts on those, so the media element is always the source of truth here.
function _vpNowSec() {
  const p = _vpState && _vpState.player;
  if (p && p.el && Number.isFinite(p.el.currentTime)) return p.el.currentTime;
  return 0;
}

// (dev0720/dev0724) Z (was K) — arm / disarm the zoom box. Arming stamps the
// current playhead as the frame the zoom lands on; moving the box re-stamps it.
function _vpKenToggle() {
  if (!_vpState || !_vpState.crop) return;
  const s = _vpState.crop;
  if (!s.ken) return;
  s.ken.on = !s.ken.on;
  // (dev0919) Arming afresh clears any wait: the marker belonged to the move
  // that was just switched off, and a stale one would hold the picture still
  // for a stretch of the NEXT zoom with nothing on screen explaining why.
  if (s.ken.on) { s.ken.atSec = _vpNowSec(); s.ken.fromSec = null; }
  // (dev0745) On a still, arming the zoom is ASKING for a clip — a picture with
  // a move on it and no format to move in is a box that does nothing at save.
  let armed = false;
  if (s.imageMode && s.ken.on && s.motion && s.motion.format === 'still') {
    s.motion.format = 'mp4';
    armed = true;
  }
  if (s.paintKen) s.paintKen();
  if (s.paint) s.paint();   // ⚠ enlargement label depends on the zoom
  // (dev1080) The card replaces the toast: it says on/off, the timing the
  // render will use and the steps, and stays until its ✕ (see _vpKenCardShow).
  _vpKenCardShow();
  if (armed && typeof toast === 'function') {
    toast('🎬 output is now an mp4 clip (M for gif)', 2400);
  }
}

// (dev1104) ── The START box ───────────────────────────────────────────────
// Without it the move always leaves the whole crop. With it, it leaves the
// green box: the same size as the amber one = a pan along the picture, bigger
// = a zoom in while moving, smaller = a zoom out. Turned on from the Z card.
// The first time it is placed as a pan already: the end box's size, on the
// far side of the crop from it. Off and on again brings back where it was.
function _vpKenFromToggle() {
  const s = _vpState && _vpState.crop;
  if (!s || !s.ken) return;
  const k = s.ken;
  if (!k.on) {
    if (typeof toast === 'function') toast('🎬 arm the zoom first (Z) — the start box goes with it', 2400);
    return;
  }
  if (k.from) {
    k._fromWas = k.from;
    k.from = null;
  } else if (k._fromWas) {
    k.from = k._fromWas;
  } else {
    const w = k.frac.w;
    const x = (k.frac.x >= (1 - w) / 2) ? 0 : (1 - w);
    k.from = { x, y: k.frac.y, w, h: w };
  }
  if (s.paintKen) s.paintKen();
  if (s.paint) s.paint();   // ⚠ enlargement label: the start box may be the tighter one
  _vpKenCardShow();
  if (typeof toast === 'function') {
    toast(k.from
      ? '▶ green start box — the move runs from it to the amber box. Same size = a pan.'
      : '▶ start box off — the move starts from the whole crop again', 3200);
  }
}
// (dev1104) Either boomerang: 'boom' shows each turn frame twice, 'boom1'
// once (payload boomEnds:'single').
function _vpIsBoom(l) { return l === 'boom' || l === 'boom1'; }

// What the two boxes add up to, in words.
function _vpKenFromKind(k) {
  if (!k.from) return 'zooms in';
  const d = k.from.w - k.frac.w;
  if (Math.abs(d) < 0.01) return 'pans';
  return d > 0 ? 'zooms in as it moves' : 'zooms out as it moves';
}
function _vpKenFromBtn(k) {
  return '<span id="vp-ken-from-btn" title="A green start box: the move runs from it to the amber box instead of from the whole crop" ' +
    'style="cursor:pointer;padding:0 6px;border-radius:3px;background:' + (k.from ? '#1f4a1f' : '#234') +
    ';color:' + (k.from ? '#8f8' : '#cde') + ';">' +
    (k.from ? '▶ start box ON — click for the whole crop' : '▶ start from a box (pan)') + '</span>';
}

// (dev0919) ── When the move BEGINS ──────────────────────────────────────────
// Until now a Ken Burns started on the first frame of the cut, every time: the
// only time you could choose was where it LANDED. A zoom that means "watch
// this" usually wants a beat of the whole scene first, so the eye has somewhere
// to be moved FROM — this is that beat.
//
// Held in absolute video seconds (the same units atSec and the track keys use)
// so moving A or B re-cuts it at save rather than invalidating it. Clamped into
// [A, landing]: a marker before the cut starts is just "no wait", and one after
// the landing would be a move that runs backwards.
//
// tSec == null clears it. Returns the value that was actually stored.
function _vpKenSetFrom(tSec) {
  if (!_vpState || !_vpState.crop || !_vpState.crop.ken) return null;
  const k = _vpState.crop.ken;
  if (!k.on) {
    if (typeof toast === 'function') toast('🎬 arm the zoom first (Z) — there is no move to delay', 2400);
    return null;
  }
  if (tSec == null) {
    k.fromSec = null;
    if (_vpState.crop.paintKen) _vpState.crop.paintKen();
    if (typeof toast === 'function') {
      toast('🎬 zoom start cleared — the move begins on the first frame of the cut again', 2600);
    }
    return null;
  }
  const aPt = (_vpState.aPoint != null) ? _vpState.aPoint : 0;
  const land = k.atSec;
  if (!(land > aPt)) {
    if (typeof toast === 'function') {
      toast('🎬 the zoom lands at ' + land.toFixed(1) + 's, at or before the start of the cut — ' +
            'place the box again on a later frame, then set the start', 4200);
    }
    return null;
  }
  const clamped = Math.max(aPt, Math.min(land, +tSec));
  k.fromSec = clamped;
  if (_vpState.crop.paintKen) _vpState.crop.paintKen();
  if (typeof toast === 'function') {
    const holdFor = clamped - aPt;
    const moveFor = land - clamped;
    const note = (Math.abs(clamped - +tSec) > 0.05)
      ? ' (pulled back inside the cut)' : '';
    toast('🎬 zoom starts ' + clamped.toFixed(1) + 's' + note + ' — holds the full crop for ' +
          holdFor.toFixed(1) + 's, then moves in over ' + moveFor.toFixed(1) + 's', 4000);
  }
  return clamped;
}

// ⇧Z — stamp the start of the move at the playhead, or take it away again.
function _vpKenStampFrom() {
  if (!_vpState || !_vpState.crop || !_vpState.crop.ken) return;
  const k = _vpState.crop.ken;
  if (k.on && k.fromSec != null) _vpKenSetFrom(null);
  else                           _vpKenSetFrom(_vpNowSec());
}

// (dev1080) ── The zoom card ─────────────────────────────────────────────────
// Z used to answer with a toast: one long sentence for four seconds, gone
// before the box had even been dragged. Phil asked for the whole story on Z,
// up until HE dismisses it. So Z now opens this card, in two halves:
//   · what the render WILL do with the box and the marks as they stand now,
//     repainted from paintKen and _vpUpdateABLines (the two places the box
//     label and the timeline lines are drawn), so it can't drift from them;
//   · how to drive it, which a toast could never hold.
// Only its ✕ takes it down, or the crop closing under it. Every Z brings it
// back, so a dismissed card is one key away. Same look as the cheat-sheet, in
// the zoom box's amber, and parked on the LEFT by default: the cheat-sheet
// lives on the right.
const VP_KEN_CARD_POS_KEY = 'vpKenCardPos';
const VP_KEN_CARD_W = 360;

function _vpKenKbd(k) {
  return '<kbd style="display:inline-block;min-width:13px;padding:1px 5px;margin:0 1px;' +
    'background:#3a2f10;border:1px solid #ffd24a;border-radius:3px;color:#ffe9a8;' +
    'font:11px ui-monospace,Consolas,monospace;text-align:center;">' + k + '</kbd>';
}

function _vpKenCardHide() {
  const el = document.getElementById('vp-ken-card');
  if (el) el.remove();
}

function _vpKenCardShow() {
  let el = document.getElementById('vp-ken-card');
  if (!el) {
    el = document.createElement('div');
    el.id = 'vp-ken-card';
    el.style.cssText = [
      'position:fixed', 'width:' + VP_KEN_CARD_W + 'px', 'max-width:calc(100vw - 8px)',
      'max-height:86vh', 'overflow-y:auto',
      'background:rgba(20,16,8,0.96)', 'border:1px solid #ffd24a', 'border-radius:9px',
      'color:#e8e2d4', 'font:12px/1.45 ui-monospace,Consolas,monospace',
      'box-shadow:0 8px 32px rgba(0,0,0,0.9)', 'z-index:' + (VP_CROP_HELP_Z + 1),
      'user-select:none'
    ].join(';') + ';';
    el.innerHTML =
      '<div id="vp-ken-card-bar" style="position:sticky;top:0;display:flex;align-items:center;' +
        'gap:8px;cursor:move;padding:6px 8px;background:#3a2f10;border-radius:8px 8px 0 0;' +
        'border-bottom:1px solid rgba(255,210,74,0.4);">' +
        '<span style="flex:1;font-weight:bold;color:#ffd24a;">🎬 Zoom into — Ken Burns</span>' +
        '<span id="vp-ken-card-state" style="padding:0 6px;border-radius:3px;font-weight:bold;"></span>' +
        '<span id="vp-ken-card-close" title="Close this card — Z brings it back" ' +
          'style="cursor:pointer;padding:0 4px;color:#ccc;">✕</span>' +
      '</div>' +
      '<div style="padding:8px 11px 11px;">' +
        '<div id="vp-ken-card-now"></div>' +
        '<div id="vp-ken-card-how"></div>' +
      '</div>';
    document.body.appendChild(el);

    let pos = null;
    try { pos = JSON.parse(localStorage.getItem(VP_KEN_CARD_POS_KEY) || 'null'); } catch (_) {}
    el.style.left = ((pos && Number.isFinite(pos.x)) ? pos.x : 12) + 'px';
    el.style.top  = ((pos && Number.isFinite(pos.y)) ? pos.y : 64) + 'px';

    // Clicks must not reach #gridFullscreen's handler (which would close V).
    el.addEventListener('click', e => {
      e.stopPropagation();
      if (e.target.closest && e.target.closest('#vp-ken-from-btn')) _vpKenFromToggle();   // (dev1104)
    });
    el.querySelector('#vp-ken-card-close').addEventListener('click', e => {
      e.stopPropagation();
      _vpKenCardHide();
    });
    const bar = el.querySelector('#vp-ken-card-bar');
    let drag = null;
    bar.addEventListener('pointerdown', e => {
      if (e.target.id === 'vp-ken-card-close') return;
      e.preventDefault(); e.stopPropagation();
      const b = el.getBoundingClientRect();
      drag = { dx: e.clientX - b.left, dy: e.clientY - b.top };
      try { bar.setPointerCapture(e.pointerId); } catch (_) {}
    });
    bar.addEventListener('pointermove', e => {
      if (!drag) return;
      el.style.left = (e.clientX - drag.dx) + 'px';
      el.style.top  = (e.clientY - drag.dy) + 'px';
    });
    bar.addEventListener('pointerup', e => {
      if (!drag) return;
      try { bar.releasePointerCapture(e.pointerId); } catch (_) {}
      drag = null;
      _vpCropHelpClamp(el);
      try {
        localStorage.setItem(VP_KEN_CARD_POS_KEY, JSON.stringify({
          x: parseFloat(el.style.left) || 0, y: parseFloat(el.style.top) || 0
        }));
      } catch (_) {}
    });
  }
  el._sig = null;     // a fresh Z always repaints, even when nothing changed
  _vpKenCardPaint();
  _vpCropHelpClamp(el);
}

// Cheap when the card is down (one getElementById), and it skips the rebuild
// when nothing it shows has moved — _vpUpdateABLines runs on every A/B change
// and paintKen on every pointermove of a box drag.
function _vpKenCardPaint() {
  const el = document.getElementById('vp-ken-card');
  if (!el) return;
  const s = _vpState && _vpState.crop;
  if (!s || !s.ken) return;
  const k = s.ken;
  const sig = JSON.stringify([k.on, k.frac.x, k.frac.y, k.frac.w, k.atSec, k.fromSec,
                              k.from && [k.from.x, k.from.y, k.from.w], s.loop,   // (dev1104)
                              _vpState.aPoint, _vpState.bPoint, !!s.imageMode,
                              s.motion && s.motion.format, s.motion && s.motion.durSec,
                              s.resHeight]);
  if (el._sig === sig) return;
  el._sig = sig;
  const st = el.querySelector('#vp-ken-card-state');
  st.textContent = k.on ? 'ARMED' : 'OFF';
  st.style.background = k.on ? '#ffd24a' : '#444';
  st.style.color      = k.on ? '#2a2000' : '#bbb';
  el.querySelector('#vp-ken-card-now').innerHTML =
    s.imageMode ? _vpKenCardNowImage(s) : _vpKenCardNowVideo(s);
  // The how-to only changes with the mode, so it is not rebuilt per drag.
  const mode = s.imageMode ? 'img' : 'vid';
  if (el._mode !== mode) {
    el._mode = mode;
    el.querySelector('#vp-ken-card-how').innerHTML =
      s.imageMode ? _vpKenCardHowImage() : _vpKenCardHowVideo();
  }
}

function _vpKenCardRow(label, html) {
  return '<div style="display:flex;gap:8px;margin:2px 0;">' +
    '<span style="color:#ffd24a;min-width:46px;flex:none;">' + label + '</span>' +
    '<span>' + html + '</span></div>';
}
function _vpKenCardWarn(html) {
  return '<div style="margin:6px 0 0;padding:4px 7px;border-left:3px solid #fb3;' +
    'background:rgba(255,180,50,0.12);color:#fd9;">⚠ ' + html + '</div>';
}
function _vpKenCardNote(html) {
  return '<div style="margin:6px 0 0;padding:4px 7px;border-left:3px solid #777;' +
    'background:rgba(255,255,255,0.05);color:#cbc4b4;">' + html + '</div>';
}
function _vpKenCardHead(t) {
  return '<div style="margin:11px 0 4px;color:#ffd24a;font-weight:bold;' +
    'border-bottom:1px solid rgba(255,210,74,0.3);">' + t + '</div>';
}
function _vpKenCardSteps(items) {
  return items.map((t, i) =>
    '<div style="display:flex;gap:7px;margin:4px 0;">' +
      '<span style="flex:none;width:17px;height:17px;border-radius:50%;background:#ffd24a;' +
        'color:#2a2000;font-weight:bold;text-align:center;line-height:17px;font-size:11px;">' +
        (i + 1) + '</span>' +
      '<span>' + t + '</span></div>').join('');
}
function _vpKenCardBullets(items) {
  return items.map(t =>
    '<div style="display:flex;gap:7px;margin:4px 0;">' +
      '<span style="flex:none;color:#ffd24a;">•</span><span>' + t + '</span></div>').join('');
}

// Video: the move laid out over the cut exactly as _vpGoSave will send it —
// landing clamped into [A, B], start clamped into [A, landing] — so the strip
// shows what the render does, not what the marks literally say.
function _vpKenCardNowVideo(s) {
  const k = s.ken, K = _vpKenKbd;
  const f2 = t => (+t).toFixed(2) + 's';
  let h = _vpKenCardHead('Right now');
  if (!k.on) {
    return h + _vpKenCardNote('Off — the crop renders with no zoom. ' + K('Z') +
      ' arms the amber box again (it comes back where you left it).');
  }
  h += _vpKenCardRow('Zoom', (1 / k.frac.w).toFixed(2) + '× — the amber box is ' +
                     Math.round(k.frac.w * 100) + '% of the crop’s width');
  // (dev1104) Where the move starts: the whole crop, or the green box.
  h += _vpKenCardRow('Start', (k.from ? (1 / k.from.w).toFixed(2) + '×, the green box — it ' +
                     _vpKenFromKind(k) + ' ' : 'the whole crop ') + _vpKenFromBtn(k));
  const aRaw = _vpState.aPoint, bRaw = _vpState.bPoint;
  if (aRaw == null || bRaw == null) {
    h += _vpKenCardRow('Lands', f2(k.atSec) +
                       (k.fromSec != null ? ' · starts ' + f2(k.fromSec) : ''));
    return h + _vpKenCardWarn('No cut yet — ' + K('a') + ' marks the start, ' + K('f') +
      ' the end (' + K('⇧A') + ' = the whole video). G needs both, and the move is ' +
      'timed inside them.');
  }
  const A = Math.min(aRaw, bRaw), B = Math.max(aRaw, bRaw), len = B - A;
  const land = Math.max(A, Math.min(B, k.atSec));
  const from = (k.fromSec == null) ? A : Math.max(A, Math.min(land, k.fromSec));
  const hold1 = from - A, move = land - from, hold2 = B - land;
  h += _vpKenCardRow('Cut', 'A ' + f2(A) + ' → B ' + f2(B) + ' (' + len.toFixed(2) + 's)');
  const pc = v => (len > 0 ? Math.max(0, v / len * 100) : 0).toFixed(2) + '%';
  h += '<div style="display:flex;height:12px;margin:7px 0 4px;border:1px solid #665a3a;' +
         'border-radius:3px;overflow:hidden;" title="grey = whole crop, held · fade = the move · amber = held on the box">' +
         '<div style="width:' + pc(hold1) + ';background:#3c5068;"></div>' +
         '<div style="width:' + pc(move)  + ';background:linear-gradient(90deg,#3c5068,#ffd24a);"></div>' +
         '<div style="width:' + pc(hold2) + ';background:#c9a43a;"></div>' +
       '</div>';
  const span = (t0, t1) => f2(t0) + '–' + f2(t1);
  if (hold1 > 0.005) {
    h += _vpKenCardRow('Still', span(A, from) + (k.from ? ' start box' : ' whole crop') +
                       ', held (' + hold1.toFixed(2) + 's)');
  }
  if (move > 0.005) {
    h += _vpKenCardRow('Move', span(from, land) + (k.from ? ' ' + _vpKenFromKind(k) + ' to' : ' glides into') +
                       ' the box (' + move.toFixed(2) + 's)');
  }
  if (hold2 > 0.005) {
    h += _vpKenCardRow('Hold', span(land, B) + ' stays on the box (' + hold2.toFixed(2) + 's)');
  }
  if (k.atSec <= A + 0.01) {
    h += _vpKenCardWarn('It lands at ' + f2(k.atSec) + ', at or before A — so there is no ' +
      'move: the clip jumps straight to the box. Park on a frame inside the cut and nudge ' +
      'the box (letting go re-stamps the landing).');
  } else if (k.atSec > B + 0.01) {
    h += _vpKenCardWarn('It lands at ' + f2(k.atSec) + ', after B — the move is squeezed to ' +
      'finish on B’s frame and never settles on the box. Park inside the cut and nudge the box.');
  }
  if (k.fromSec != null && k.fromSec < A - 0.01) {
    h += _vpKenCardWarn('The start mark (' + f2(k.fromSec) + ') is before A, so it does ' +
      'nothing: the move starts at A.');
  } else if (k.fromSec != null && k.fromSec > k.atSec + 0.01) {
    h += _vpKenCardWarn('The start mark (' + f2(k.fromSec) + ') is AFTER the landing (' +
      f2(k.atSec) + ') — the box was re-placed on an earlier frame. The render jumps at the ' +
      'landing. ' + K('⇧Z') + ' clears the mark; set it again before the landing.');
  }
  if (move > 0.005 && move < 0.5) {
    h += _vpKenCardWarn('The move takes only ' + move.toFixed(2) + 's — that reads as a jump, ' +
      'not a zoom. A second or two looks deliberate.');
  }
  return h;
}

function _vpKenCardNowImage(s) {
  const k = s.ken, K = _vpKenKbd;
  let h = _vpKenCardHead('Right now');
  if (!k.on) {
    return h + _vpKenCardNote('Off — the picture is held still. ' + K('Z') +
      ' arms the amber box again (it comes back where you left it).');
  }
  const zoom = 1 / k.frac.w;
  h += _vpKenCardRow('Zoom', zoom.toFixed(2) + '× — the amber box is ' +
                     Math.round(k.frac.w * 100) + '% of the crop’s width');
  h += _vpKenCardRow('Start', (k.from ? (1 / k.from.w).toFixed(2) + '×, the green box ' :
                     'the whole crop ') + _vpKenFromBtn(k));   // (dev1104)
  const fmt = s.motion && s.motion.format, dur = s.motion && s.motion.durSec;
  if (fmt === 'still') {
    return h + _vpKenCardWarn('The output is a still picture, so the box does nothing. ' +
      K('M') + ' switches to an mp4 or a gif.');
  }
  h += _vpKenCardRow('Clip', (fmt === 'gif' ? '🎞 gif, 15fps' : '🎬 mp4, 30fps, silent') +
                     ' · ' + dur + 's');
  h += _vpKenCardRow('Move', 'the whole ' + dur + 's: leaves the ' +
                     (k.from ? 'green box' : 'full crop') + ' on the first frame and ' +
                     (k.from ? _vpKenFromKind(k) + ' to' : 'lands on') +
                     ' the amber box on the last — no hold at either end' +
                     (_vpIsBoom(s.loop) ? ', then back again (⇄ boomerang: ' + (2 * dur) + 's in all)' : ''));
  if (s.resHeight === 'source' && zoom > 1.01) {
    h += _vpKenCardNote('res <i>Same</i>: the clip is the crop’s own size, so its last ' +
      'frame is the box enlarged ' + zoom.toFixed(2) + '×. The ⚠ chip does not count ' +
      'that on a still. A smaller res makes the end sharper and the opening smaller.');
  }
  return h;
}

function _vpKenCardHowVideo() {
  const K = _vpKenKbd;
  return _vpKenCardHead('How to use it') +
    _vpKenCardSteps([
      '<b>Mark the cut</b> — ' + K('a') + ' start, ' + K('f') + ' end (' + K('⇧A') +
        ' = the whole video). The move is timed inside it.',
      '<b>Frame the opening shot</b> with the blue crop box. The zoom starts from ' +
        'the whole crop.',
      '<b>Park on the frame where the zoom should FINISH</b> — ' + K('s') + ' / ' +
        K('d') + ' step one frame, Ctrl+' + K('←') + ' / ' + K('→') + ' jump keyframes.',
      K('Z') + ' arms the amber box (' + K('Z') + ' again = off). <b>Drag it onto ' +
        'the subject</b>: inside = move, a corner = resize. It keeps the crop’s shape, ' +
        'up to 10×. Letting go stamps the frame you are parked on as the landing.',
      '<i>Optional</i> — <b>▶ start from a box</b> (above) adds a green box where the ' +
        'move BEGINS instead of the whole crop. Same size as the amber one = a pan.',
      '<i>Optional</i> — a still beat first: park where the move should BEGIN and ' +
        'press ' + K('⇧Z') + ', or Alt-click the timeline there. Until then the whole ' +
        'crop holds still. ' + K('⇧Z') + ' again clears it.',
      'Check the strip above, then ' + K('G') + ' renders.'
    ]) +
    _vpKenCardHead('Good to know') +
    _vpKenCardBullets([
      'Amber = the END of the move. It starts on the whole crop, or on the green ' +
        'box when there is one (pan, zoom in or zoom out).',
      '<b>Every time you let go of the box, the landing jumps to wherever the playhead ' +
        'is NOW.</b> To nudge the box without moving the landing, park back on the ' +
        'landing first — the faint amber line on the timeline.',
      'Playback here does <b>not</b> show the move; the box sits still. Only the ' +
        'render moves. The timeline lines say when: solid = starts, faint = lands. ' +
        'The box label says both times too.',
      'The move eases — slow away from the still, slow into the box.',
      'The box is the tightest the shot gets, so it decides sharpness: a 2× zoom ' +
        'rendered at 1080p needs a crop at least 2160 source pixels on its short ' +
        'side. The far-left ⚠ chip says “(zoom)” when the box is what is being enlarged.',
      'Moving A or B later is fine — the landing and the start are kept in video ' +
        'time and re-cut at save. ' + K('Z') + ' off and on keeps the box but ' +
        're-stamps the landing at the playhead and clears the start mark.',
      'Captions (' + K('E') + ') stay put while the picture moves under them.'
    ]) +
    '<div style="margin-top:9px;color:#998f78;">Drag this card by its title bar. ' +
      '✕ closes it; ' + K('Z') + ' brings it back. Full key list: ' + K('H') + '.</div>';
}

function _vpKenCardHowImage() {
  const K = _vpKenKbd;
  return _vpKenCardHead('How to use it') +
    _vpKenCardSteps([
      '<b>Draw the crop</b> — that is the OPENING frame of the clip.',
      K('Z') + ' arms the amber box (' + K('Z') + ' again = off), and a still output ' +
        'becomes an mp4. ' + K('M') + ' cycles mp4 → gif → still.',
      '<b>Drag the amber box onto the subject</b>: inside = move, a corner = resize. ' +
        'It keeps the crop’s shape, up to 10×. That is the LAST frame.',
      '<i>Optional</i> — <b>▶ start from a box</b> (above) adds a green FIRST-frame ' +
        'box instead of the whole crop. Same size as the amber one = a pan along the picture.',
      '<b>Pick the length</b> on the bar: 2–10s.',
      K('G') + ' saves it beside the picture.'
    ]) +
    _vpKenCardHead('Good to know') +
    _vpKenCardBullets([
      'Whole crop (or the green box) → amber box, spread over the whole clip and ' +
        'eased at both ends.',
      'Loop menu <b>⇄ boomerang</b>: the move goes there and comes back, so the clip ' +
        'loops smoothly. “single end frames” shows the turn frames once.',
      'gif is 15fps with its own palette — keep it short and small. mp4 is 30fps, ' +
        'h264, silent.',
      'Captions (' + K('E') + ') stay put while the picture moves under them.'
    ]) +
    '<div style="margin-top:9px;color:#998f78;">Drag this card by its title bar. ' +
      '✕ closes it; ' + K('Z') + ' brings it back. Full key list: ' + K('H') + '.</div>';
}

// (dev0724) ── Text boxes ────────────────────────────────────────────────────
// E drops a resizable box on the frame; click inside it and every key is a
// character until you click out again (↑ / ↓ resize the type). What you see
// wrapped in the box is what ffmpeg burns in at G, because drawtext CANNOT
// wrap — the client hands it lines, not a paragraph, and _vpTextWrapLines is
// where the paragraph becomes those lines.
//
// (dev0725) Right-clicking a box opens its own menu instead of V's step panel:
// ⬇ / ⬆ arrows to drop at the caret, and s / e to mark when the caption comes
// and goes (absolute seconds here, enable= times at render).
//
// Geometry is in fractions of the CROP window on every axis, size included, so
// a box means the same thing after a resize, an aspect swap or a change of
// output resolution — and the proxy can turn it into output pixels without
// knowing anything about this screen.
// (dev0725) Segoe UI Symbol, not Arial: it is the one stock Windows text font
// that carries the HEAVY arrows (U+2B07 ⬇ / U+2B06 ⬆) the right-click menu
// inserts — Arial draws them as tofu — and its Latin is Segoe UI, so ordinary
// captions look right. Must stay in step with the proxy's DT_FONT_CANDIDATES,
// or the wrap measured here won't be the wrap ffmpeg draws.
const VP_TEXT_FONT     = '"Segoe UI Symbol","Segoe UI",Arial,sans-serif';
const VP_TEXT_ARROW_DN = '⬇';
const VP_TEXT_ARROW_UP = '⬆';
const VP_TEXT_MIN_SIZE = 0.02;    // of the crop height
const VP_TEXT_MAX_SIZE = 0.40;
const VP_TEXT_STEP     = 0.005;
const VP_TEXT_MIN_W    = 0.06;
// ffmpeg's freetype lays a line out a shade wider than the browser does, so the
// wrap is measured against a slightly narrower box than the one on screen.
const VP_TEXT_WRAP_SAFETY = 0.98;

// (dev0750) ── The font list ─────────────────────────────────────────────────
// One typeface per box, picked off the right-click menu, where every row is
// drawn IN the font it offers — a font list without samples is a list of names.
//
// Each entry carries both halves of the same face: the CSS family the textarea
// and the wrap mirror use, and the .ttf the proxy hands drawtext (its twin is
// DT_FONTS there, and the two lists must stay in step — a mismatch means the
// wrap measured on screen is not the wrap that gets burned in).
//
// FAMILIES, never weights: "Segoe UI Semibold" and "Arial Black" are separate
// families on Windows, so no CSS font-weight is involved and the browser can't
// faux-bold a face ffmpeg would draw plain. All ten are stock Windows fonts.
//
// `arrows` — only Segoe UI Symbol carries U+2B07 ⬇ / U+2B06 ⬆. The others fall
// back to some system font for those glyphs HERE and draw tofu THERE, so
// picking one with an arrow already in the box says so out loud.
const VP_TEXT_FONT_DEF = 'sym';
const VP_TEXT_FONT_KEY = 'salCropFont';
const VP_TEXT_FONTS = [
  { id: 'sym',   key: '1', name: 'Segoe UI Symbol', arrows: true,
    css: VP_TEXT_FONT, note: 'the ⬇ ⬆ arrows live here' },
  { id: 'segoe', key: '2', name: 'Segoe UI',
    css: '"Segoe UI",Arial,sans-serif' },
  { id: 'segoesb', key: '3', name: 'Segoe UI Semibold',
    css: '"Segoe UI Semibold","Segoe UI",sans-serif' },
  { id: 'segoebl', key: '4', name: 'Segoe UI Black',
    css: '"Segoe UI Black","Segoe UI",sans-serif' },
  { id: 'arial', key: '5', name: 'Arial',
    css: 'Arial,Helvetica,sans-serif' },
  { id: 'arialbl', key: '6', name: 'Arial Black',
    css: '"Arial Black",Arial,sans-serif' },
  { id: 'impact', key: '7', name: 'Impact',
    css: 'Impact,"Arial Black",sans-serif', note: 'condensed — poster headlines' },
  { id: 'verdana', key: '8', name: 'Verdana',
    css: 'Verdana,Geneva,sans-serif', note: 'wide — legible when small' },
  { id: 'georgia', key: '9', name: 'Georgia',
    css: 'Georgia,"Times New Roman",serif', note: 'serif' },
  { id: 'times', key: '0', name: 'Times New Roman',
    css: '"Times New Roman",Times,serif', note: 'serif' }
];

function _vpTextFont(id) {
  return VP_TEXT_FONTS.find(f => f.id === id) || VP_TEXT_FONTS[0];
}

// (dev0753) ── The fill colour ────────────────────────────────────────────────
// dev0752 took the outline off a faded box, which is what made it one tone —
// and left white text at 35% almost invisible on a light picture, because a
// white fill can only ever lighten what it covers. So the colour becomes a
// choice: white for a dark picture, black for line art on white, grey for a
// photograph that wants neither. Its twin is DT_COLORS in proxy.js.
//
// `shadow` is the preview's stand-in for the outline an OPAQUE caption gets, and
// it has to oppose the fill or a black caption would be black-on-black in the
// box and ringed in black in the file. `border` is the same decision for the
// render; the two lists must say the same thing.
const VP_TEXT_COLOR_DEF = 'white';
const VP_TEXT_COLOR_KEY = 'salCropColor';
const VP_TEXT_COLORS = [
  { id: 'white', key: '1', name: 'white', css: '#ffffff', shadow: '#000',
    note: 'over a dark picture' },
  { id: 'black', key: '2', name: 'black', css: '#000000', shadow: '#fff',
    note: 'over a light one — line art, paper' },
  { id: 'grey',  key: '3', name: 'grey',  css: '#808080', shadow: '#000',
    note: 'quieter than either' }
];

function _vpTextColor(id) {
  return VP_TEXT_COLORS.find(c => c.id === id) || VP_TEXT_COLORS[0];
}

// The preview's outline. Built from a colour rather than fixed, so it can oppose
// whichever fill the box is set in.
function _vpTextShadow(c) {
  return '0 0 2px ' + c + ',0 0 3px ' + c + ',1px 1px 0 ' + c + ',-1px -1px 0 ' + c;
}

// Same reasoning as the font: a credit line you stamp on every picture should
// not need re-choosing every picture.
function _vpTextColorDefault() {
  try {
    const v = localStorage.getItem(VP_TEXT_COLOR_KEY);
    if (v && VP_TEXT_COLORS.some(c => c.id === v)) return v;
  } catch (_) {}
  return VP_TEXT_COLOR_DEF;
}

function _vpTextSetColor(t, id) {
  const s = _vpState && _vpState.crop;
  if (!s || !t) return;
  const c = _vpTextColor(id);
  t.color = c.id;
  try { localStorage.setItem(VP_TEXT_COLOR_KEY, c.id); } catch (_) {}
  if (s.paintTexts) s.paintTexts();
  if (typeof toast === 'function') {
    // The one thing worth saying out loud: a faded box has no outline to fall
    // back on, so the fill is the whole of what will be visible.
    toast('🎨 ' + c.name + (t.alpha != null && t.alpha < 1
      ? ' — at ' + Math.round(t.alpha * 100) + '% this is the only tone there is'
      : ''), 2000);
  }
}

// Fourth level of the text menu, same in-place trick as the others. Each row is
// its own swatch, for the same reason the font rows are set in their own face.
function _vpTextColorAsk(el, t) {
  el._vpAsking = 'color';
  el.innerHTML = '';
  const head = document.createElement('div');
  head.textContent = 'Which colour?  (1-3)';
  head.style.cssText = 'padding:4px 8px 6px;color:#8ef;font-weight:bold;white-space:nowrap;';
  el.appendChild(head);
  const cur = _vpTextColor(t.color).id;
  VP_TEXT_COLORS.forEach(c => {
    const d = document.createElement('div');
    d.innerHTML =
      '<u>' + c.key + '</u> &nbsp;<span style="display:inline-block;width:13px;height:13px;' +
      'vertical-align:-2px;border:1px solid #789;background:' + c.css + ';"></span>&nbsp; ' +
      _vpEscHtml(c.name) +
      (c.id === cur ? ' <span style="color:#8ef;">·  now</span>' : '') +
      (c.note ? ' <span style="opacity:0.55;">· ' + _vpEscHtml(c.note) + '</span>' : '');
    d.style.cssText = 'padding:4px 8px;border-radius:5px;cursor:pointer;white-space:nowrap;';
    d.onmouseenter = () => { d.style.background = '#12325c'; };
    d.onmouseleave = () => { d.style.background = ''; };
    d.onclick = () => { _vpTextMenuClose(); _vpTextSetColor(t, c.id); };
    el.appendChild(d);
  });
  _vpTextMenuPlace(el);
}

// The same family list, safe to drop into a double-quoted style="" attribute.
// Every family here is spelled with "double quotes", and an innerHTML sample row
// carrying them raw would close the attribute on the first one and lose the rest
// of the row. CSS takes 'single quotes' around a family name just as happily.
function _vpTextFontAttr(f) { return f.css.replace(/"/g, "'"); }

// The last font picked becomes the one a NEW box starts in — the same reasoning
// as the saved-text list: a credit line you stamp on every picture should not
// need re-choosing every picture.
function _vpTextFontDefault() {
  try {
    const v = localStorage.getItem(VP_TEXT_FONT_KEY);
    if (v && VP_TEXT_FONTS.some(f => f.id === v)) return v;
  } catch (_) {}
  return VP_TEXT_FONT_DEF;
}

function _vpTextSetFont(t, id) {
  const s = _vpState && _vpState.crop;
  if (!s || !t) return;
  const f = _vpTextFont(id);
  t.font = f.id;
  try { localStorage.setItem(VP_TEXT_FONT_KEY, f.id); } catch (_) {}
  if (s.paintTexts) s.paintTexts();
  const raw = (t.ta ? t.ta.value : t.text) || '';
  const lost = !f.arrows &&
               (raw.indexOf(VP_TEXT_ARROW_DN) >= 0 || raw.indexOf(VP_TEXT_ARROW_UP) >= 0);
  if (typeof toast === 'function') {
    toast(lost
      // (dev1086) …and the box goes back to Segoe UI Symbol when you click out
      // of it (_vpTextFixArrowFace), so say that rather than let it look like
      // the choice didn't take.
      ? ('🅰 ' + f.name + ' — but it has no ⬇ ⬆, so this box goes back to Segoe UI ' +
         'Symbol when you click out. Take the arrows out first, or use ⇧E for a real arrow.')
      : ('🅰 ' + f.name), lost ? 5600 : 1600);
  }
}

// Third level of the text menu, same in-place trick the pause and strength
// questions use. Each row is a live sample: the name of the font, set in it.
function _vpTextFontAsk(el, t) {
  el._vpAsking = 'font';
  el.innerHTML = '';
  const head = document.createElement('div');
  head.textContent = 'Which font?  (1-9, 0)';
  head.style.cssText = 'padding:4px 8px 6px;color:#8ef;font-weight:bold;white-space:nowrap;';
  el.appendChild(head);
  const cur = _vpTextFont(t.font).id;
  VP_TEXT_FONTS.forEach(f => {
    const d = document.createElement('div');
    d.innerHTML =
      '<u>' + f.key + '</u> &nbsp;' +
      '<span style="font-family:' + _vpTextFontAttr(f) + ';font-size:17px;">' +
        _vpEscHtml(f.name) + '</span>' +
      (f.id === cur ? ' <span style="color:#8ef;">·  now</span>' : '') +
      (f.note ? ' <span style="opacity:0.55;">· ' + f.note + '</span>' : '') +
      (f.arrows ? '' : ' <span style="opacity:0.4;">· no ⬇ ⬆</span>');
    d.style.cssText = 'padding:4px 8px;border-radius:5px;cursor:pointer;white-space:nowrap;';
    d.onmouseenter = () => { d.style.background = '#12325c'; };
    d.onmouseleave = () => { d.style.background = ''; };
    d.onclick = () => { _vpTextMenuClose(); _vpTextSetFont(t, f.id); };
    el.appendChild(d);
  });
  _vpTextMenuPlace(el);
}

// (dev0873) ── The stopwatch box ───────────────────────────────────────
// A text box turned into a running clock: same box, same drag, resize, font,
// colour, strength and on/off marks — only what it says is different. It is a
// mode on the existing box rather than a new kind of object because everything
// a caption knows how to do is something a stopwatch also needs.
//
// The digits are elapsed seconds of the SOURCE footage, counted from the A
// point. On a sped-up render they therefore race and on a slowed one they
// crawl, which is the point of the thing; the proxy gets that for free by
// drawing before the retime (see DT_CLOCK_EXPR in proxy.js).
//
// Always two digits a side. A clock that shrinks from 10:00 to 9:59 twitches
// on the frame, and a watermark that moves is a watermark you keep noticing.
// (dev0969) …and the same rule one place further right for the hundredths
// mode: mm:ss.xx is always eight characters wide, so it never twitches either.
const VP_CLOCK_SAMPLE      = '00:00';      // what the box shows before the playhead is in the clip
const VP_CLOCK_SAMPLE_FRAC = '00:00.00';   // …and in hundredths mode

function _vpClockSample(t) {
  return (t && t.cfrac) ? VP_CLOCK_SAMPLE_FRAC : VP_CLOCK_SAMPLE;
}

// (dev0969) `frac` adds hundredths — for footage slowed right down, where a
// whole second is a long time to sit on one unchanging number. Truncated, not
// rounded, in both modes: ffmpeg's expression floors, and the preview has to
// show the same digit the render will burn in.
function _vpClockStr(sec, frac) {
  const raw = Math.max(0, +sec || 0);
  const v = Math.floor(raw);
  const mm = Math.floor(v / 60), ss = v % 60;   // minutes, NOT mod 60 — an hour reads 60:00
  const base = String(mm).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
  if (!frac) return base;
  const cs = Math.min(99, Math.floor(raw * 100) % 100);
  return base + '.' + String(cs).padStart(2, '0');
}

// The clip's own zero. Both marks down = A (the render trims there); anything
// else = the start of the file, which is what the preview is showing anyway.
function _vpClipStartSec() {
  const st = _vpState;
  if (!st || st.aPoint == null || st.bPoint == null) return 0;
  return Math.min(st.aPoint, st.bPoint);
}

// (dev0969) One entry point for all three states — off, whole seconds, and
// hundredths — because they are one setting with three values, not two
// independent flags that could disagree. `frac` says WHICH stopwatch the menu
// row asked for; clicking the row that is already on turns the clock off, so
// each row is its own toggle and neither can strand the box in a mode its
// label doesn't show.
function _vpTextToggleClock(t, frac) {
  const s = _vpState && _vpState.crop;
  if (!s || !t) return;
  const want = !!frac;
  if (s.imageMode) {                       // a still has no elapsed time to show
    if (typeof toast === 'function') toast('⏱ a stopwatch needs a clip, not a picture', 1800);
    return;
  }
  const off = t.clock && !!t.cfrac === want;   // the row that is already lit = turn it off
  t.clock = !off;
  t.cfrac = off ? false : want;
  if (s.textSetClock) s.textSetClock(t);
  if (typeof toast === 'function') {
    toast(!t.clock ? '⏱ back to ordinary text — the digits are yours to edit now'
        : t.cfrac  ? '⏱ stopwatch in hundredths — counts from A, in real seconds of the footage'
                   : '⏱ stopwatch — counts from A, in real seconds of the footage', 2000);
  }
}

function _vpTextAdd()            { const s = _vpState && _vpState.crop; if (s && s.addText)        s.addText(); }
function _vpTextEndEdit()        { _vpTextMenuClose();
                                  const s = _vpState && _vpState.crop; if (s && s.endTextEdit) s.endTextEdit(); }
function _vpTextNudgeSize(dir)   { const s = _vpState && _vpState.crop; if (s && s.nudgeTextSize)  s.nudgeTextSize(dir); }

// (dev0969) Is the live box a stopwatch? A clock box holds no caret — that is
// deliberate, there is nothing in it to type — so the key handlers' "is the
// event inside a text field?" test, which is how ↑ / ↓ reach the resize, is
// false for it and the arrows were falling through to the row navigation
// instead. This is the test they use in its place.
function _vpTextClockSelected() {
  const s = _vpState && _vpState.crop;
  const t = s && s.selectedText ? s.selectedText() : null;
  return !!(t && t.clock);
}

// (dev0725) ── The text box's own right-click menu ──────────────────────────
// Right-click INSIDE a box is about the text, not about stepping frames, so the
// V step panel stands down (see the contextmenu handler) and this comes up:
// two arrows to drop at the caret, and the two ends of the window this caption
// is on screen for — taken from wherever the playhead is sitting. s / e work as
// keys as well as clicks, which is what the underlines mean.
const VP_TEXT_MENU_ID = 'vp-text-menu';

function _vpTextMenuClose() {
  const el = document.getElementById(VP_TEXT_MENU_ID);
  if (el) el.remove();
  document.removeEventListener('keydown', _vpTextMenuKey, true);
  document.removeEventListener('keydown', _vpArrowMenuKey, true);   // (dev1086) the arrow's menu
}

function _vpTextMenuKey(e) {
  const el = document.getElementById(VP_TEXT_MENU_ID);
  if (!el) { document.removeEventListener('keydown', _vpTextMenuKey, true); return; }
  const k = (e.key || '').toLowerCase();
  const t = el._vpBox;
  // Second level: the menu is asking a follow-up question, so the letters mean
  // what THAT question needs — s no longer means "starts here". (dev0745) There
  // are two such questions now, and they must not answer each other's keys.
  if (el._vpAsking) {
    if (k === 'escape') { e.preventDefault(); e.stopImmediatePropagation(); _vpTextMenuClose(); return; }
    if (el._vpAsking === 'alpha') {
      const i = '123456'.indexOf(k);
      if (i >= 0 && VP_TEXT_ALPHAS[i] != null) {
        e.preventDefault(); e.stopImmediatePropagation();
        _vpTextMenuClose();
        _vpTextSetAlpha(t, VP_TEXT_ALPHAS[i]);
      }
      return;
    }
    if (el._vpAsking === 'font') {
      const f = VP_TEXT_FONTS.find(x => x.key === k);
      if (f) {
        e.preventDefault(); e.stopImmediatePropagation();
        _vpTextMenuClose();
        _vpTextSetFont(t, f.id);
      }
      return;
    }
    if (el._vpAsking === 'color') {
      const c = VP_TEXT_COLORS.find(x => x.key === k);
      if (c) {
        e.preventDefault(); e.stopImmediatePropagation();
        _vpTextMenuClose();
        _vpTextSetColor(t, c.id);
      }
      return;
    }
    if (VP_TEXT_PAUSE_KEYS[k]) {
      e.preventDefault(); e.stopImmediatePropagation();
      _vpTextMenuClose();
      _vpTextSetPause(t, VP_TEXT_PAUSE_KEYS[k]);
    }
    return;
  }
  // (dev0745) On a still, s / e / a have no meaning — those rows aren't on the
  // menu — so the keys stay free rather than silently marking an invisible clip.
  const imgMode = !!(_vpState && _vpState.crop && _vpState.crop.imageMode);
  if (k === 'escape' || (!imgMode && (k === 's' || k === 'e' || k === 'a' || k === 'w' || k === 'd'))) {
    e.preventDefault(); e.stopImmediatePropagation();
    if (k === 'a') { _vpTextPauseAsk(el, t); return; }   // stays open, asks seconds
    _vpTextMenuClose();
    if (k === 's' || k === 'e') _vpTextSetMark(t, k === 's' ? 'start' : 'end');
    else if (k === 'w') _vpTextToggleClock(t, false);    // (dev0873)
    else if (k === 'd') _vpTextToggleClock(t, true);     // (dev0969) hundredths
  }
}

// Stamp the playhead as this caption's in- or out-point. Stored ABSOLUTE (like
// the zoom box's atSec) and turned into clip-relative seconds only at render,
// so moving A or B afterwards doesn't silently shift every caption.
function _vpTextSetMark(t, which) {
  const s = _vpState && _vpState.crop;
  if (!s || !t) return;
  const now = _vpNowSec();
  if (which === 'start') t.atStart = now; else t.atEnd = now;
  if (s.paintTextMarks) s.paintTextMarks(t);
  if (typeof toast === 'function') {
    toast('⏱ text ' + (which === 'start' ? 'starts' : 'ends') + ' at ' + now.toFixed(2) + 's', 1600);
  }
}

function _vpTextClearMarks(t) {
  const s = _vpState && _vpState.crop;
  if (!s || !t) return;
  t.atStart = null; t.atEnd = null; t.pauseSec = null;
  if (s.paintTextMarks) s.paintTextMarks(t);
  if (typeof toast === 'function') toast('⏱ cleared — this text is on for the whole clip', 1600);
}

// (dev0727) ── Pause: hold the picture while the caption is up ──────────────
// The render freezes the last frame before this caption's start, sits there for
// N seconds with the text on it, then holds the SAME frame VP_TEXT_PAUSE_TAIL
// longer with the text already gone, and only then plays on. That half second
// is the point: cutting straight from the last word back to motion reads as a
// glitch, and a beat of still picture after the words land does not.
//
// So a pause REPLACES the caption's end mark — the text ends when the pause
// does. Seconds are picked on the left hand, a s d f g = 1..5, the same row of
// keys the playhead walks on.
const VP_TEXT_PAUSE_TAIL = 0.5;
const VP_TEXT_PAUSE_KEYS = { a: 1, s: 2, d: 3, f: 4, g: 5 };

// (dev0745) ── Saved text ───────────────────────────────────────────────────
// Every caption that gets finished is banked here, most recent first, so the
// next picture can have it back off the bar's ▾ list. This is what makes the
// tool a watermarker: type your credit line once, pick it forever after.
// Kept deliberately dumb — a flat list of strings in localStorage, no naming,
// no editing. The box on the frame is still the editor.
const VP_TEXT_STORE_KEY = 'salCropTexts';
const VP_TEXT_STORE_MAX = 30;
// (dev0749) KEPT entries — the ones right-click starred. They show a `*`, they
// sort to the top, and "forget them all" leaves them alone: a credit line you
// use on every picture should not be a casualty of clearing out the clutter.
// A separate key, so the plain list stays the plain list it has always been.
const VP_TEXT_KEEP_KEY = 'salCropTextsKept';

function _vpTextReadList(key) {
  try {
    const a = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(a) ? a.filter(s => typeof s === 'string' && s.trim()) : [];
  } catch (_) { return []; }
}
function _vpTextWriteList(key, list) {
  try { localStorage.setItem(key, JSON.stringify(list.slice(0, VP_TEXT_STORE_MAX))); } catch (_) {}
}

function _vpTextKept() { return _vpTextReadList(VP_TEXT_KEEP_KEY); }
function _vpTextIsKept(s) { return _vpTextKept().indexOf(s) >= 0; }

// Kept first, then the rest in most-recent order.
function _vpTextSaved() {
  const kept = _vpTextKept();
  const rest = _vpTextReadList(VP_TEXT_STORE_KEY).filter(s => kept.indexOf(s) < 0);
  return kept.concat(rest);
}

function _vpTextRemember(str) {
  const s = String(str == null ? '' : str).trim();
  if (!s || s.length > 400) return;
  if (_vpTextIsKept(s)) return;                        // already held, and held first
  const list = _vpTextReadList(VP_TEXT_STORE_KEY).filter(x => x !== s);  // re-used floats up
  list.unshift(s);
  _vpTextWriteList(VP_TEXT_STORE_KEY, list);
}

function _vpTextToggleKeep(str) {
  const s = String(str == null ? '' : str).trim();
  if (!s) return false;
  const kept = _vpTextKept();
  const i = kept.indexOf(s);
  if (i >= 0) kept.splice(i, 1); else kept.unshift(s);
  _vpTextWriteList(VP_TEXT_KEEP_KEY, kept);
  // A kept entry lives in the keep list only, so it can't be lost to a clear-out
  // of the ordinary one; un-keeping puts it back among the ordinary ones.
  const plain = _vpTextReadList(VP_TEXT_STORE_KEY).filter(x => x !== s);
  if (i >= 0) plain.unshift(s);
  _vpTextWriteList(VP_TEXT_STORE_KEY, plain);
  return i < 0;
}

// Clears the ordinary list. Kept entries survive by construction — they are in
// the other one.
function _vpTextForgetAll() {
  try { localStorage.removeItem(VP_TEXT_STORE_KEY); } catch (_) {}
}

// ── The saved-text list ─────────────────────────────────────────────────────
// A real menu rather than a <select>, because an <option> cannot carry a
// right-click and right-click is how an entry gets kept.
const VP_TEXT_PICK_ID = 'vp-text-pick';

function _vpTextPickClose() {
  const el = document.getElementById(VP_TEXT_PICK_ID);
  if (el) el.remove();
}

function _vpTextPickMenu(x, y, onPick, onChanged) {
  _vpTextPickClose();
  const saved = _vpTextSaved();
  const el = document.createElement('div');
  el.id = VP_TEXT_PICK_ID;
  el.style.cssText =
    'position:fixed;z-index:42600;min-width:230px;max-width:min(620px,92vw);' +
    'max-height:60vh;overflow:auto;background:#000;border:2px solid #06f;' +
    'border-radius:9px;padding:5px;box-shadow:0 4px 18px rgba(0,0,0,0.75);' +
    'font:13px ui-monospace,Consolas,monospace;color:#dfe6f0;user-select:none;';

  const head = document.createElement('div');
  head.innerHTML = saved.length
    ? 'click = put it on the frame &nbsp;·&nbsp; right-click = <span style="color:#ffd24a;">keep</span>'
    : 'Nothing saved yet — finish a text box and it lands here.';
  head.style.cssText = 'padding:4px 8px 6px;color:#8ef;white-space:nowrap;';
  el.appendChild(head);

  saved.forEach(s => {
    const kept = _vpTextIsKept(s);
    const d = document.createElement('div');
    d.textContent = (kept ? '* ' : '') + s.replace(/\n/g, ' ⏎ ');
    d.title = kept ? 'Kept — right-click to release it' : 'Right-click to keep this one';
    d.style.cssText =
      'padding:5px 8px;border-radius:5px;cursor:pointer;white-space:nowrap;' +
      'overflow:hidden;text-overflow:ellipsis;' + (kept ? 'color:#ffd24a;' : '');
    d.onmouseenter = () => { d.style.background = '#12325c'; };
    d.onmouseleave = () => { d.style.background = ''; };
    d.onclick = e => { e.stopPropagation(); _vpTextPickClose(); if (onPick) onPick(s); };
    d.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      const nowKept = _vpTextToggleKeep(s);
      if (onChanged) onChanged();
      if (typeof toast === 'function') {
        toast(nowKept ? '* kept — "forget them all" will leave this one alone'
                      : '· released — this one goes with the next clear-out', 2200);
      }
      _vpTextPickMenu(x, y, onPick, onChanged);   // redraw where it stood
    };
    el.appendChild(d);
  });

  if (saved.length) {
    const hr = document.createElement('div');
    hr.style.cssText = 'height:1px;margin:4px 2px;background:rgba(102,170,255,0.35);';
    el.appendChild(hr);
    const clear = document.createElement('div');
    const nPlain = saved.filter(s => !_vpTextIsKept(s)).length;
    clear.innerHTML = '<span style="opacity:0.75;">— forget them all' +
      (nPlain === saved.length ? '' : ' (the ' + (saved.length - nPlain) + ' kept stay)') + ' —</span>';
    clear.style.cssText = 'padding:5px 8px;border-radius:5px;cursor:pointer;white-space:nowrap;';
    clear.onmouseenter = () => { clear.style.background = '#12325c'; };
    clear.onmouseleave = () => { clear.style.background = ''; };
    clear.onclick = e => {
      e.stopPropagation();
      if (!nPlain) { _vpTextPickClose(); return; }
      if (!confirm('Forget ' + nPlain + ' saved text' + (nPlain === 1 ? '' : 's') + '?')) return;
      _vpTextForgetAll();
      if (onChanged) onChanged();
      _vpTextPickMenu(x, y, onPick, onChanged);
    };
    el.appendChild(clear);
  }

  document.body.appendChild(el);
  const w = el.offsetWidth || 230, h = el.offsetHeight || 120;
  el.style.left = Math.max(4, Math.min(window.innerWidth  - w - 4, x)) + 'px';
  el.style.top  = Math.max(4, Math.min(window.innerHeight - h - 4, y)) + 'px';

  const away = e2 => {
    if (el.contains(e2.target)) return;
    document.removeEventListener('pointerdown', away, true);
    _vpTextPickClose();
  };
  setTimeout(() => document.addEventListener('pointerdown', away, true), 0);
}

function _vpEscHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// (dev0745) ── Opacity ───────────────────────────────────────────────────────
// One number per box, 0..1, dimming the letters AND their outline together
// (drawtext's `alpha`, which is why it reads as a faded stamp rather than
// ghost text in a hard black frame). Null = fully opaque = a plain caption.
const VP_TEXT_ALPHAS = [1, 0.7, 0.5, 0.35, 0.2, 0.1];

function _vpTextSetAlpha(t, a) {
  const s = _vpState && _vpState.crop;
  if (!s || !t) return;
  t.alpha = (a >= 1) ? null : a;
  if (s.paintTexts) s.paintTexts();
  if (typeof toast === 'function') {
    toast(t.alpha == null ? '◼ caption at full strength'
                          : ('◻ watermark at ' + Math.round(a * 100) + '%'), 1600);
  }
}

// Second level of the text menu, same trick the pause question uses: replace
// the rows in place so the click-away and key handlers already live keep working.
function _vpTextAlphaAsk(el, t) {
  el._vpAsking = 'alpha';
  el.innerHTML = '';
  const head = document.createElement('div');
  head.textContent = 'How strong?  (1-6)';
  head.style.cssText = 'padding:4px 8px 6px;color:#8ef;font-weight:bold;white-space:nowrap;';
  el.appendChild(head);
  VP_TEXT_ALPHAS.forEach((a, i) => {
    const pct = Math.round(a * 100);
    const cur = (t.alpha == null ? 1 : t.alpha);
    const d = document.createElement('div');
    d.innerHTML = '<u>' + (i + 1) + '</u> &nbsp;' + pct + '%' +
                  (a === 1 ? ' <span style="opacity:0.55;">(a plain caption)</span>' : '') +
                  (Math.abs(cur - a) < 0.001 ? ' <span style="color:#8ef;">·  now</span>' : '');
    d.style.cssText = 'padding:5px 8px;border-radius:5px;cursor:pointer;white-space:nowrap;';
    d.onmouseenter = () => { d.style.background = '#12325c'; };
    d.onmouseleave = () => { d.style.background = ''; };
    d.onclick = () => { _vpTextMenuClose(); _vpTextSetAlpha(t, a); };
    el.appendChild(d);
  });
  _vpTextMenuPlace(el);
}

// (dev0745) ── Motion (image mode) ───────────────────────────────────────────
// still → mp4 → gif → still. On a still the M key has nothing else to do (the
// audio switch it drives on video isn't there), so it takes this.
function _vpMotionCycle() {
  const s = _vpState && _vpState.crop;
  if (!s || !s.motion) return;
  const order = ['still', 'mp4', 'gif'];
  s.motion.format = order[(order.indexOf(s.motion.format) + 1) % order.length];
  if (s.paint) s.paint();
  if (typeof toast === 'function') {
    const msg = {
      still: '🖼 a still picture',
      mp4:   '🎬 an mp4 clip of ' + s.motion.durSec + 's — Z puts the zoom box where the move ENDS',
      gif:   '🎞 a gif of ' + s.motion.durSec + 's — smaller sizes and shorter runs keep it sane'
    }[s.motion.format];
    toast(msg, 3000);
  }
}

function _vpTextSetPause(t, secs) {
  const s = _vpState && _vpState.crop;
  if (!s || !t) return;
  if (t.atStart == null) t.atStart = _vpNowSec();   // no start yet → here
  t.pauseSec = secs;
  t.atEnd = t.atStart + secs;                       // the pause IS the end
  if (s.paintTextMarks) s.paintTextMarks(t);
  if (typeof toast === 'function') {
    toast('⏸ hold ' + secs + 's on this frame with the text, then ' +
          VP_TEXT_PAUSE_TAIL + 's more without it, then play on', 3400);
  }
}

// Keep the menu on screen wherever it was raised (and after it re-fills with
// the seconds question, which is a different height).
function _vpTextMenuPlace(el, x, y) {
  el._vpX = (x == null) ? el._vpX : x;
  el._vpY = (y == null) ? el._vpY : y;
  const w = el.offsetWidth || 210, h = el.offsetHeight || 120;
  el.style.left = Math.max(4, Math.min(window.innerWidth  - w - 4, el._vpX)) + 'px';
  el.style.top  = Math.max(4, Math.min(window.innerHeight - h - 4, el._vpY)) + 'px';
}

// Second level of the same menu: how long to hold. Replaces the rows in place
// rather than opening a second panel, so the click-away and key handlers that
// are already live keep working.
function _vpTextPauseAsk(el, t) {
  el._vpAsking = 'pause';
  el.innerHTML = '';
  const head = document.createElement('div');
  head.textContent = 'How many seconds?';
  head.style.cssText = 'padding:4px 8px 6px;color:#8ef;font-weight:bold;white-space:nowrap;';
  el.appendChild(head);
  Object.keys(VP_TEXT_PAUSE_KEYS).forEach(k => {
    const secs = VP_TEXT_PAUSE_KEYS[k];
    const d = document.createElement('div');
    d.innerHTML = '<u>' + k + '</u> &nbsp;' + secs + ' second' + (secs === 1 ? '' : 's') +
                  ' <span style="opacity:0.55;">(+ ' + VP_TEXT_PAUSE_TAIL + 's still, no text)</span>';
    d.style.cssText = 'padding:5px 8px;border-radius:5px;cursor:pointer;white-space:nowrap;';
    d.onmouseenter = () => { d.style.background = '#12325c'; };
    d.onmouseleave = () => { d.style.background = ''; };
    d.onclick = () => { _vpTextMenuClose(); _vpTextSetPause(t, secs); };
    el.appendChild(d);
  });
  _vpTextMenuPlace(el);
}

function _vpTextCtxMenu(ev) {
  const s = _vpState && _vpState.crop;
  if (!s || !s.textBoxFor) return;
  const boxEl = ev.target.closest('.vp-crop-text');
  const t = s.textBoxFor(boxEl);
  if (!t) return;
  _vpTextMenuClose();
  // Right-clicking a box that isn't being typed in has no caret to insert at,
  // so open it for editing first — the arrows then land at the end of the text.
  if (s.textBeginEdit) s.textBeginEdit(t);

  const el = document.createElement('div');
  el.id = VP_TEXT_MENU_ID;
  el._vpBox = t;
  el.style.cssText =
    'position:fixed;z-index:42600;min-width:210px;background:#000;border:2px solid #06f;' +
    'border-radius:9px;padding:5px;box-shadow:0 4px 18px rgba(0,0,0,0.75);' +
    'font:13px ui-monospace,Consolas,monospace;color:#dfe6f0;user-select:none;';
  const mk = (html, title) => {
    const d = document.createElement('div');
    d.innerHTML = html;
    if (title) d.title = title;
    d.style.cssText = 'padding:5px 8px;border-radius:5px;cursor:pointer;white-space:nowrap;';
    d.onmouseenter = () => { d.style.background = '#12325c'; };
    d.onmouseleave = () => { d.style.background = ''; };
    el.appendChild(d);
    return d;
  };
  const sep = () => {
    const h = document.createElement('div');
    h.style.cssText = 'height:1px;margin:4px 2px;background:rgba(102,170,255,0.35);';
    el.appendChild(h);
  };
  const now = _vpNowSec();

  mk('<span style="font-size:17px;">' + VP_TEXT_ARROW_DN + '</span>&nbsp; arrow down at the cursor',
     'Inserted as a character — it grows and shrinks with the type size')
    .onclick = () => { _vpTextMenuClose(); if (s.textInsertAt) s.textInsertAt(t, VP_TEXT_ARROW_DN); };
  mk('<span style="font-size:17px;">' + VP_TEXT_ARROW_UP + '</span>&nbsp; arrow up at the cursor',
     'Inserted as a character — it grows and shrinks with the type size')
    .onclick = () => { _vpTextMenuClose(); if (s.textInsertAt) s.textInsertAt(t, VP_TEXT_ARROW_UP); };
  sep();
  // (dev0745) Opacity — the row that turns a caption into a watermark. On both
  // bars: a faded credit line belongs on video as much as on a photograph.
  mk('◻ strength' + (t.alpha == null ? '' :
       ' <span style="opacity:0.6;">· now ' + Math.round(t.alpha * 100) + '%</span>'),
     'Fade the letters and their outline together — a watermark instead of a caption')
    .onclick = () => _vpTextAlphaAsk(el, t);
  // (dev0750) The typeface, on both bars for the same reason strength is: the
  // face a credit line is set in is as much a part of it as how faint it is.
  mk('<span style="font-family:' + _vpTextFontAttr(_vpTextFont(t.font)) + ';font-size:15px;">Aa</span>' +
     ' &nbsp;font <span style="opacity:0.6;">· ' + _vpEscHtml(_vpTextFont(t.font).name) + '</span>',
     'Pick the typeface — every row on that list is drawn in the font it offers')
    .onclick = () => _vpTextFontAsk(el, t);
  // (dev0753) …and the fill. It matters most on exactly the box where the
  // outline is gone: at 35% the colour is the whole of what will be visible.
  mk('<span style="display:inline-block;width:13px;height:13px;vertical-align:-2px;' +
     'border:1px solid #789;background:' + _vpTextColor(t.color).css + ';"></span>' +
     ' &nbsp;colour <span style="opacity:0.6;">· ' + _vpEscHtml(_vpTextColor(t.color).name) + '</span>',
     'White over a dark picture, black over a light one')
    .onclick = () => _vpTextColorAsk(el, t);
  // The rest of this menu is about WHEN the text is on screen, which a still
  // has no answer to. Nothing here is hidden to be tidy — every one of these
  // rows would be a lie on a photograph.
  if (!s.imageMode) {
    sep();
    // (dev0873) The stopwatch. On this menu rather than a handle on the outline:
    // the outline's grips set the wrap width, a fourth small thing to grab there
    // would be fiddly and undiscoverable, and every other property of a box is
    // already chosen from here.
    const secOn  = !!(t.clock && !t.cfrac);
    const fracOn = !!(t.clock && t.cfrac);
    mk('⏱ &nbsp;stop<u>w</u>atch <span style="opacity:0.6;">· 00:00</span>' +
       (secOn ? ' <span style="opacity:0.6;">· on</span>' : ''),
       secOn ? 'Back to ordinary text — the digits stay, and become editable'
             : 'Show elapsed time instead of words — real seconds of the footage, so it runs fast on a sped-up clip')
      .onclick = () => { _vpTextMenuClose(); _vpTextToggleClock(t, false); };
    // (dev0969) The same clock one place further right. Its own row rather than
    // a second click inside the first: on a heavily slowed clip the hundredths
    // ARE the reading, so asking for them should be one choice, not a mode you
    // have to find after turning something else on.
    mk('⏱ &nbsp;stopwatch, hun<u>d</u>redths <span style="opacity:0.6;">· 00:00.00</span>' +
       (fracOn ? ' <span style="opacity:0.6;">· on</span>' : ''),
       fracOn ? 'Back to ordinary text — the digits stay, and become editable'
              : 'Elapsed time to 1/100 s — for footage slowed down, where whole seconds barely move')
      .onclick = () => { _vpTextMenuClose(); _vpTextToggleClock(t, true); };
    mk('<u>s</u>tarts here <span style="opacity:0.6;">· ' + now.toFixed(2) + 's</span>',
       'This text appears from the playhead onward')
      .onclick = () => { _vpTextMenuClose(); _vpTextSetMark(t, 'start'); };
    mk('<u>e</u>nds here <span style="opacity:0.6;">· ' + now.toFixed(2) + 's</span>',
       'This text is gone after the playhead')
      .onclick = () => { _vpTextMenuClose(); _vpTextSetMark(t, 'end'); };
    mk('p<u>a</u>use here' + (t.pauseSec ? ' <span style="opacity:0.6;">· now ' + t.pauseSec + 's</span>' : ''),
       'Freeze the picture while this text is up, then play on without it')
      .onclick = () => _vpTextPauseAsk(el, t);
    if (t.atStart != null || t.atEnd != null || t.pauseSec) {
      mk('<span style="opacity:0.75;">✕ clear — on for the whole clip</span>')
        .onclick = () => { _vpTextMenuClose(); _vpTextClearMarks(t); };
    }
  }

  document.body.appendChild(el);
  _vpTextMenuPlace(el, ev.clientX, ev.clientY);

  // Any press outside closes it. Capture, so it beats the crop overlay's own
  // pointer handling; the box's edit session survives (see onDocDown).
  const away = e2 => {
    if (el.contains(e2.target)) return;
    document.removeEventListener('pointerdown', away, true);
    _vpTextMenuClose();
  };
  setTimeout(() => document.addEventListener('pointerdown', away, true), 0);
  document.addEventListener('keydown', _vpTextMenuKey, true);
}

// The OUTPUT frame, in pixels, for a crop of sw × sh source pixels. Twin of the
// hoisted ow/oh in the proxy's buildFfmpegArgs — text px are derived from this,
// so the two must agree.
// (dev0778) `aspect` is optional and overrides state.aspect — a bled rect's
// output shape comes from its pixels, not from the lock it was drawn with.
function _vpOutputDims(state, sw, sh, aspect) {
  const even = n => Math.max(2, Math.round(n / 2) * 2);
  const resH = +state.resHeight;
  if (!Number.isFinite(resH) || resH <= 0) return { ow: sw, oh: sh };
  return ((aspect || state.aspect) === 'P')
    ? { ow: resH, oh: even(sh * resH / sw) }
    : { oh: resH, ow: even(sw * resH / sh) };
}

// (dev0751) ── Making the preview and the burned-in text agree vertically ─────
//
// Two separate disagreements, both measured against ffmpeg before this changed.
//
// LINE SPACING. The boxes used a fixed line-height of 1.15. drawtext advances by
// the FONT'S OWN line height, read from its hhea table — 1.33em for every Segoe
// face, 1.41 for Arial Black, 1.22 for Impact and Verdana. Only Arial, Times and
// Georgia happen to sit near 1.15, which is why this hid for so long. CSS
// `normal` is that same hhea figure (Chrome takes ascent/descent/lineGap from
// DirectWrite, which reports the hhea values), so the two now advance together
// with no number for either side to get wrong.
const VP_TEXT_LINE_H = 'normal';

// ANCHOR. The textarea puts the top of the first LINE BOX at the top of the box,
// leaving the glyph sitting some way below it — half the line gap, plus the gap
// between the font's ascender and the actual top of the letter. drawtext has no
// such notion: it shrink-wraps, putting the top of the INK exactly at `y`.
// Verified across all ten faces and several strings — 'P', 'x' and 'Hg' at y=200
// every one of them starts its ink at row 200 — so the render always rode high
// by that gap, and at watermark sizes (a letter 30% of the frame tall) it was a
// tenth of the picture out.
//
// So: measure where the ink actually starts inside the box, and hand the proxy a
// `y` already shifted down by it. Nothing on the proxy side has to know — its
// shrink-wrap then lands the ink exactly where the overlay drew it.
//
//   baseline  — straight out of layout: an empty inline-block sits ON the
//               baseline, so its top edge IS the baseline. Measured rather than
//               derived from half-leading, so Chrome's own metric choices are
//               already in the answer.
//   ink       — canvas actualBoundingBoxAscent: baseline to the top of the ink,
//               for THIS string. Same outlines FreeType rasterises, so the two
//               engines agree about where a 'P' begins.
//
// The lowest ink on the block wins, because that is what drawtext wraps to; a
// blank first line has no ink and must not be allowed to claim the anchor.
// Returns 0 (= the old behaviour) on anything it cannot measure.
function _vpTextInkTop(lines, fontPx, cssFont) {
  const css = cssFont || VP_TEXT_FONT;
  const size = Math.max(4, fontPx);
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;left:-99999px;top:0;visibility:hidden;pointer-events:none;' +
    'margin:0;padding:0;border:0;white-space:pre-wrap;' +
    'line-height:' + VP_TEXT_LINE_H + ';font-family:' + css + ';font-size:' + size + 'px;';
  probe.textContent = 'Hg';
  const anchor = document.createElement('span');
  anchor.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline;';
  probe.appendChild(anchor);
  document.body.appendChild(probe);
  let baseline, lineH;
  try {
    const r = probe.getBoundingClientRect();
    baseline = anchor.getBoundingClientRect().top - r.top;
    lineH = r.height;
  } finally { probe.remove(); }
  if (!(lineH > 0)) return 0;

  const cv = _vpTextInkTop._cv || (_vpTextInkTop._cv = document.createElement('canvas'));
  const ctx = cv.getContext('2d');
  if (!ctx) return 0;
  ctx.font = size + 'px ' + css;
  let best = null;
  (lines || []).forEach((ln, i) => {
    if (!ln || !ln.trim()) return;
    let asc;
    try { asc = ctx.measureText(ln).actualBoundingBoxAscent; } catch (_) { return; }
    if (!Number.isFinite(asc)) return;            // pre-Chrome-77 → leave it alone
    const top = i * lineH + baseline - asc;
    if (best === null || top < best) best = top;
  });
  return (best === null || !Number.isFinite(best)) ? 0 : best;
}

// Wrap `text` the way the browser would in a box `widthPx` wide at `fontPx`,
// and return the visual lines. Done with a real hidden element and per-character
// rects rather than a canvas measureText loop, so it reproduces the browser's
// own line breaking exactly — including hard newlines, which are kept by
// splitting into paragraphs first (an empty paragraph is an empty line, and a
// character loop alone would silently drop it).
// (dev0750) cssFont — the box's own face. Measuring every box in the default
// one would hand ffmpeg the wrong line breaks for any box that isn't in it.
function _vpTextWrapLines(text, widthPx, fontPx, cssFont) {
  const mirror = document.createElement('div');
  mirror.style.cssText =
    'position:fixed;left:-99999px;top:0;visibility:hidden;pointer-events:none;' +
    'margin:0;padding:0;border:0;white-space:pre-wrap;overflow-wrap:break-word;' +
    'line-height:' + VP_TEXT_LINE_H + ';font-family:' + (cssFont || VP_TEXT_FONT) + ';' +
    'width:' + Math.max(8, widthPx) + 'px;font-size:' + Math.max(4, fontPx) + 'px;';
  document.body.appendChild(mirror);
  const out = [];
  try {
    const rng = document.createRange();
    String(text == null ? '' : text).split('\n').forEach(para => {
      if (!para.length) { out.push(''); return; }
      mirror.textContent = para;
      const node = mirror.firstChild;
      let cur = '', top = null;
      for (let i = 0; i < para.length; i++) {
        rng.setStart(node, i); rng.setEnd(node, i + 1);
        const t = Math.round(rng.getBoundingClientRect().top);
        if (top === null) top = t;
        if (t - top > 1) { out.push(cur.replace(/\s+$/, '')); cur = ''; top = t; }
        cur += para[i];
      }
      out.push(cur.replace(/\s+$/, ''));
    });
  } finally { mirror.remove(); }
  return out;
}

// The `texts` payload for a render: every non-empty box, wrapped at the size it
// will actually be drawn (so a line that fits here fits there), in crop
// fractions. Empty boxes are dropped rather than sent as blank drawtexts.
//
// (dev0725) startSec/endSec are the clip's own A→B bounds. Per-box marks are
// stored ABSOLUTE and become clip-relative here, because the output starts at 0
// — verified: with `-ss` before `-i`, drawtext's `t` counts from the trim, not
// from the source. Marks outside the clip clamp to its ends; a backwards pair
// is read as the window the user meant and swapped.
function _vpTextRenderList(state, ow, oh, startSec, endSec) {
  if (!state || !Array.isArray(state.texts) || !state.texts.length) {
    return { texts: [], pauses: [] };
  }
  const dur = Math.max(0, (+endSec || 0) - (+startSec || 0));
  const rel = v => Math.max(0, Math.min(dur, v - startSec));

  // (dev0727) The freezes come first, because they bend the timeline everything
  // else is measured against. A pause at `at` makes the output `hold` seconds
  // longer from that point on, so any later time slides by that much — map()
  // is that shift, and every from/to below is expressed in OUTPUT seconds
  // because that is the clock ffmpeg's enable= is read against.
  //
  // The freeze point is nudged off the very ends of the clip: trim=end=0 is an
  // empty segment, and concat refuses to take one.
  const EDGE = 0.05;
  const pauses = [];
  state.texts.forEach(t => {
    if (!t.pauseSec) return;
    const raw = t.clock ? _vpClockSample(t) : ((t.ta ? t.ta.value : t.text) || '');
    if (!raw.trim()) return;                       // an empty box renders nothing to hold for
    const at = Math.max(EDGE, Math.min(Math.max(EDGE, dur - EDGE),
                        rel(t.atStart == null ? startSec : t.atStart)));
    const hold = t.pauseSec + VP_TEXT_PAUSE_TAIL;
    pauses.push({ at: +at.toFixed(3), hold: +hold.toFixed(3), _t: t });
  });
  pauses.sort((p, q) => p.at - q.at);
  const map = x => {
    let out = x;
    pauses.forEach(p => { if (p.at < x) out += p.hold; });
    return out;
  };

  const out = [];
  state.texts.forEach(t => {
    // (dev0873) A stopwatch box sends the digits it is CURRENTLY showing. They
    // are not what gets burned in — the proxy swaps in the expression — but
    // they are the right shape, so the wrap width and the ink-top measurement
    // below are the ones the real clock will need.
    const raw = t.clock ? _vpClockSample(t) : ((t.ta ? t.ta.value : t.text) || '');
    if (!raw.trim()) return;
    const face = _vpTextFont(t.font);
    // The size ffmpeg will actually draw at — buildDrawtextChain rounds the same
    // way, so the wrap, the ink measurement and the burned-in glyphs are all one
    // number rather than three that nearly agree.
    const fontPx = Math.max(6, Math.round(t.size * oh));
    const lines = _vpTextWrapLines(raw, t.w * ow * VP_TEXT_WRAP_SAFETY, fontPx, face.css);
    if (!lines.some(l => l.trim())) return;
    // (dev0751) drawtext anchors the top of the ink; the overlay anchors the top
    // of the line box. Send the y where the ink IS, not where the box starts.
    const inkY = t.y + _vpTextInkTop(lines, fontPx, face.css) / oh;
    const box = { x: t.x, y: Math.max(0, Math.min(1, inkY)),
                  w: t.w, size: t.size, lines: lines.slice(0, 40) };
    // (dev0873) …and the one flag that turns those digits into a running clock.
    // Sent only when true, so an older proxy draws a caption reading 00:00
    // rather than failing the render.
    if (t.clock) box.clock = 1;
    // (dev0969) …and which of the two clocks. Sent only for the hundredths one,
    // so an older proxy still draws the whole-seconds stopwatch it knows about
    // rather than failing the render.
    if (t.clock && t.cfrac) box.cfrac = 1;
    // (dev0745) Only sent when it isn't 1 — an older proxy then behaves exactly
    // as it always did for every ordinary caption.
    if (t.alpha != null && t.alpha < 1) box.alpha = +(+t.alpha).toFixed(3);
    // (dev0750) …and the same for the face: absent means the default one, which
    // is what every box was before this existed.
    if (face.id !== VP_TEXT_FONT_DEF) box.font = face.id;
    // (dev0753) …and the fill. Same rule: white is what every caption was, so it
    // travels as an absence.
    const col = _vpTextColor(t.color);
    if (col.id !== VP_TEXT_COLOR_DEF) box.color = col.id;
    const mine = pauses.find(p => p._t === t);
    if (mine) {
      // On for the freeze, off for its tail. map(at) is where the freeze STARTS
      // in the output (its own hold isn't counted — `p.at < x` is strict).
      box.from = +map(mine.at).toFixed(3);
      box.to   = +(map(mine.at) + t.pauseSec).toFixed(3);
    } else {
      let from = (t.atStart == null) ? null : map(rel(t.atStart));
      let to   = (t.atEnd   == null) ? null : map(rel(t.atEnd));
      if (from != null && to != null && to < from) { const s0 = from; from = to; to = s0; }
      const outDur = map(dur);
      if (from != null && from > 0)      box.from = +from.toFixed(3);
      if (to   != null && to   < outDur) box.to   = +to.toFixed(3);
    }
    out.push(box);
  });
  return { texts: out, pauses: pauses.map(p => ({ at: p.at, hold: p.hold })) };
}

// (dev1086) ── Arrows ─────────────────────────────────────────────────────────
// An arrow is a SHAPE, not a character. The ⬇ ⬆ a text box can hold are glyphs:
// they point two ways, come in one style, size with the type, and exist only in
// Segoe UI Symbol — in any other face the browser borrows the glyph from a
// fallback font while drawtext, which has one font file, burns in an empty box.
// That box is what started this.
//
// One geometry, two painters. _vpArrowGeom turns an arrow into SVG path strings
// for a frame W×H pixels big; the overlay hands those to <path d>, and the
// render hands the SAME strings to canvas Path2D at the output size. The canvas
// becomes a PNG that the proxy lays over the clip with ffmpeg's overlay — so the
// preview and the burned-in arrow are one drawing at two scales, not two
// drawings that have to be kept in step.
//
// Geometry is in fractions of the crop rect, like a caption's, so it survives a
// resize, an aspect swap and a change of output size:
//   x1,y1 → x2,y2   tail → tip. For a ring, two opposite corners of the box
//                   the ellipse sits in.
//   k               weight: a multiplier on the style's own base thickness,
//                   which is a fraction of the crop HEIGHT (a caption's size is too)
//   bend            ±1, the side a curved arrow bows to
//   color / alpha   ids and strength, as on a caption
//   atStart / atEnd absolute seconds, as on a caption; null = the whole clip
const VP_ARROW_MAX = 12;
const VP_ARROW_STYLES = [
  { id: 'block', key: '1', name: 'block arrow',  glyph: '⬇', base: 0.045 },
  { id: 'line',  key: '2', name: 'line arrow',   glyph: '↓', base: 0.012 },
  { id: 'curve', key: '3', name: 'curved arrow', glyph: '⤵', base: 0.012 },
  { id: 'ring',  key: '4', name: 'ring',         glyph: '◯', base: 0.010 }
];
// `edge` is the outline an opaque arrow gets, chosen to oppose the fill — the
// same job a caption's outline does over a moving picture. A faded arrow has
// none, again as a caption doesn't.
const VP_ARROW_COLORS = [
  { id: 'white',  key: '1', name: 'white',  css: '#ffffff', edge: '#000000' },
  { id: 'yellow', key: '2', name: 'yellow', css: '#ffd400', edge: '#000000' },
  { id: 'red',    key: '3', name: 'red',    css: '#ff3030', edge: '#000000' },
  { id: 'black',  key: '4', name: 'black',  css: '#000000', edge: '#ffffff' },
  { id: 'grey',   key: '5', name: 'grey',   css: '#808080', edge: '#000000' }
];
const VP_ARROW_STYLE_KEY = 'salCropArrowStyle';
const VP_ARROW_COLOR_KEY = 'salCropArrowColor';
const VP_ARROW_K_MIN = 0.3, VP_ARROW_K_MAX = 4, VP_ARROW_K_STEP = 1.15;

function _vpArrowStyle(id) { return VP_ARROW_STYLES.find(x => x.id === id) || VP_ARROW_STYLES[0]; }
function _vpArrowColor(id) { return VP_ARROW_COLORS.find(x => x.id === id) || VP_ARROW_COLORS[0]; }

// The last style and colour picked are what the next arrow starts as — the
// font's rule, for the font's reason.
function _vpArrowPref(key, list, def) {
  try {
    const v = localStorage.getItem(key);
    if (v && list.some(x => x.id === v)) return v;
  } catch (_) {}
  return def;
}
function _vpArrowRememberPref(key, v) { try { localStorage.setItem(key, v); } catch (_) {} }

// The arrow as paths, in a frame W×H pixels big.
//   strokes  stroked w wide, round caps — the shafts, and the ring
//   fills    filled — the block outline and the heads
//   hit      the centre line (or the ring), for the overlay to grab by
//   o        outline width, 0 on a faded arrow
//   bbox     every point the drawing can reach, before the widths
function _vpArrowGeom(a, W, H) {
  const st = _vpArrowStyle(a.style);
  const w = Math.max(0.5, st.base * (a.k || 1) * H);
  const faded = a.alpha != null && a.alpha < 1;
  const o = faded ? 0 : Math.max(1, w * (st.id === 'block' ? 0.10 : 0.18));
  const X1 = a.x1 * W, Y1 = a.y1 * H;
  let X2 = a.x2 * W, Y2 = a.y2 * H;
  const f = n => Math.round(n * 100) / 100;          // keeps the strings short
  const P = (x, y) => f(x) + ' ' + f(y);
  const poly = pts => 'M ' + pts.map(p => P(p[0], p[1])).join(' L ') + ' Z';
  const fills = [], strokes = [], pts = [];
  let hit;
  if (st.id === 'ring') {
    const cx = (X1 + X2) / 2, cy = (Y1 + Y2) / 2;
    const rx = Math.max(1, Math.abs(X2 - X1) / 2), ry = Math.max(1, Math.abs(Y2 - Y1) / 2);
    hit = 'M ' + P(cx - rx, cy) +
          ' A ' + f(rx) + ' ' + f(ry) + ' 0 1 0 ' + P(cx + rx, cy) +
          ' A ' + f(rx) + ' ' + f(ry) + ' 0 1 0 ' + P(cx - rx, cy) + ' Z';
    strokes.push(hit);
    pts.push([cx - rx, cy - ry], [cx + rx, cy + ry]);
  } else {
    let dx = X2 - X1, dy = Y2 - Y1;
    let L = Math.hypot(dx, dy);
    if (L < 1) { X2 = X1; Y2 = Y1 + 1; dx = 0; dy = 1; L = 1; }   // a dot still points somewhere
    const ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
    if (st.id === 'block') {
      // The ⬇ glyph's proportions: the head a little over twice the shaft wide.
      const sh = w / 2, hw = w * 1.3, hl = Math.min(w * 1.5, L * 0.6);
      const bx = X2 - ux * hl, by = Y2 - uy * hl;
      const outline = [
        [X1 + nx * sh, Y1 + ny * sh], [bx + nx * sh, by + ny * sh], [bx + nx * hw, by + ny * hw],
        [X2, Y2],
        [bx - nx * hw, by - ny * hw], [bx - nx * sh, by - ny * sh], [X1 - nx * sh, Y1 - ny * sh]
      ];
      fills.push(poly(outline));
      pts.push(...outline);
      hit = 'M ' + P(X1, Y1) + ' L ' + P(X2, Y2);
    } else {
      // Line and curve: a stroked shaft under a filled triangular head. The
      // curve is a quadratic bowed off the chord; its head follows the tangent
      // at the tip, which for a quadratic is the line from the control point.
      const hl = Math.min(w * 4.5, L * 0.5), hw = w * 2;
      let hx = ux, hy = uy, cx = 0, cy = 0;
      const curved = (st.id === 'curve');
      if (curved) {
        const b = (a.bend === -1) ? -1 : 1;
        cx = (X1 + X2) / 2 + nx * b * 0.35 * L;
        cy = (Y1 + Y2) / 2 + ny * b * 0.35 * L;
        const tl = Math.hypot(X2 - cx, Y2 - cy) || 1;
        hx = (X2 - cx) / tl; hy = (Y2 - cy) / tl;
      }
      const bx = X2 - hx * hl, by = Y2 - hy * hl;
      // The shaft runs a little way INTO the head, so no seam shows at the
      // join. On the curve that end point lies on the control→tip line, so
      // the shaft arrives on the head's own heading — no kink.
      const ex = bx + hx * hl * 0.4, ey = by + hy * hl * 0.4;
      const head = [[X2, Y2], [bx - hy * hw, by + hx * hw], [bx + hy * hw, by - hx * hw]];
      fills.push(poly(head));
      strokes.push(curved ? ('M ' + P(X1, Y1) + ' Q ' + P(cx, cy) + ' ' + P(ex, ey))
                          : ('M ' + P(X1, Y1) + ' L ' + P(ex, ey)));
      hit = curved ? ('M ' + P(X1, Y1) + ' Q ' + P(cx, cy) + ' ' + P(X2, Y2))
                   : ('M ' + P(X1, Y1) + ' L ' + P(X2, Y2));
      pts.push([X1, Y1], ...head);
      if (curved) pts.push([cx, cy]);   // a quadratic stays inside its control hull
    }
  }
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return { fills, strokes, hit, w, o,
           bbox: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } };
}

// The overlay's painter: SVG markup for one arrow group. Outline pass first,
// all of it, then the colour on top — so a shaft's outline can never show
// across the head it runs into.
function _vpArrowSvgMarkup(G, col) {
  const lineAttrs = ' fill="none" stroke-linecap="round" stroke-linejoin="round"';
  let h = '';
  if (G.o > 0) {
    G.strokes.forEach(d => {
      h += '<path d="' + d + '"' + lineAttrs + ' stroke="' + col.edge + '" stroke-width="' + (G.w + 2 * G.o) + '"/>';
    });
    G.fills.forEach(d => {
      h += '<path d="' + d + '" fill="' + col.edge + '" stroke="' + col.edge +
           '" stroke-width="' + (2 * G.o) + '" stroke-linejoin="round"/>';
    });
  }
  G.strokes.forEach(d => {
    h += '<path d="' + d + '"' + lineAttrs + ' stroke="' + col.css + '" stroke-width="' + G.w + '"/>';
  });
  G.fills.forEach(d => { h += '<path d="' + d + '" fill="' + col.css + '"/>'; });
  // A fat invisible copy of the centre line to grab, so a thin arrow is not a
  // two-pixel target.
  h += '<path d="' + G.hit + '" fill="none" stroke="transparent" stroke-width="' +
       Math.max(16, G.w + 10) + '" pointer-events="stroke"/>';
  return h;
}

// The render's painter: the same paths on a canvas at OUTPUT size, cut to the
// arrow's own box (and to the frame), as a PNG. `x`/`y` are where that box sits
// in the output frame, which is what overlay= takes. `frame` is the size it was
// drawn for — the proxy refuses an arrow drawn for a frame it is not rendering,
// rather than burning one in at the wrong size.
async function _vpArrowRaster(a, ow, oh) {
  const G = _vpArrowGeom(a, ow, oh);
  const col = _vpArrowColor(a.color);
  const m = G.w / 2 + G.o + 2;
  const X0 = Math.max(0, Math.floor(G.bbox.x0 - m)), Y0 = Math.max(0, Math.floor(G.bbox.y0 - m));
  const X1 = Math.min(ow, Math.ceil(G.bbox.x1 + m)), Y1 = Math.min(oh, Math.ceil(G.bbox.y1 + m));
  if (X1 - X0 < 1 || Y1 - Y0 < 1) return null;      // wholly off the frame
  const mkCanvas = () => {
    const cv = document.createElement('canvas');
    cv.width = X1 - X0; cv.height = Y1 - Y0;
    return cv;
  };
  const draw = ctx => {
    ctx.translate(-X0, -Y0);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (G.o > 0) {
      ctx.strokeStyle = col.edge; ctx.fillStyle = col.edge;
      ctx.lineWidth = G.w + 2 * G.o;
      G.strokes.forEach(d => ctx.stroke(new Path2D(d)));
      ctx.lineWidth = 2 * G.o;
      G.fills.forEach(d => { const p = new Path2D(d); ctx.stroke(p); ctx.fill(p); });
    }
    ctx.strokeStyle = col.css; ctx.fillStyle = col.css;
    ctx.lineWidth = G.w;
    G.strokes.forEach(d => ctx.stroke(new Path2D(d)));
    G.fills.forEach(d => ctx.fill(new Path2D(d)));
  };
  const cv = mkCanvas();
  const ctx = cv.getContext('2d');
  if (!ctx) return null;
  if (a.alpha != null && a.alpha < 1) {
    // Faded as ONE thing, the way the overlay's group opacity fades it — drawn
    // whole first, then laid down at strength, so the shaft doesn't show darker
    // where it runs under the head.
    const off = mkCanvas();
    const octx = off.getContext('2d');
    if (!octx) return null;
    draw(octx);
    ctx.globalAlpha = a.alpha;
    ctx.drawImage(off, 0, 0);
  } else {
    draw(ctx);
  }
  const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
  if (!blob) return null;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return { png: btoa(bin), x: X0, y: Y0, frame: { w: ow, h: oh } };
}

// Output seconds for a clip-relative time, given the freezes a caption's pause
// adds — the same shift _vpTextRenderList applies to its own marks.
function _vpPauseMap(pauses) {
  const ps = (pauses || []).slice();
  return x => { let out = x; ps.forEach(p => { if (p.at < x) out += p.hold; }); return out; };
}

// The `arrows` payload: one PNG per arrow at the output size, plus its window.
// Marks become clip-relative, then pause-shifted, exactly as a caption's do.
// opts.untimed — a still or a single frame, where there is no clock for a
// window to be read against.
async function _vpArrowRenderList(arrows, ow, oh, startSec, endSec, pauses, opts) {
  const out = [];
  if (!Array.isArray(arrows) || !arrows.length) return out;
  const untimed = !!(opts && opts.untimed);
  const dur = Math.max(0, (+endSec || 0) - (+startSec || 0));
  const rel = v => Math.max(0, Math.min(dur, v - startSec));
  const map = _vpPauseMap(pauses);
  const outDur = map(dur);
  for (const a of arrows) {
    let from = null, to = null;
    if (!untimed) {
      from = (a.atStart == null) ? null : map(rel(a.atStart));
      to   = (a.atEnd   == null) ? null : map(rel(a.atEnd));
      if (from != null && to != null && to < from) { const s0 = from; from = to; to = s0; }
      if (from != null && to != null && to - from < 0.001) continue;   // never on screen
    }
    const r = await _vpArrowRaster(a, ow, oh);
    if (!r) continue;
    if (from != null && from > 0)      r.from = +from.toFixed(3);
    if (to   != null && to   < outDur) r.to   = +to.toFixed(3);
    out.push(r);
  }
  return out;
}

// A bled rect renders only its intersection with the frame (`ef`), so arrows —
// fractions of the DRAWN rect — are re-expressed against it, on shallow clones
// so the live ones keep their coordinates. Same remap the captions get.
function _vpArrowsInRect(s, ef) {
  const list = (s && s.arrows) || [];
  if (!ef || !s.bleed || (ef.x === s.frac.x && ef.y === s.frac.y &&
                          ef.w === s.frac.w && ef.h === s.frac.h)) return list;
  const fx = v => (s.frac.x + v * s.frac.w - ef.x) / ef.w;
  const fy = v => (s.frac.y + v * s.frac.h - ef.y) / ef.h;
  return list.map(a => Object.assign(Object.create(a), {
    x1: fx(a.x1), y1: fy(a.y1), x2: fx(a.x2), y2: fy(a.y2),
    k: (a.k || 1) * s.frac.h / ef.h          // weight is a share of the crop's height
  }));
}

function _vpArrowAdd()      { const s = _vpState && _vpState.crop; if (s && s.addArrow) s.addArrow(); }
function _vpArrowSelected() {
  const s = _vpState && _vpState.crop;
  return !!(s && s.selectedArrow && s.selectedArrow());
}
function _vpArrowNudge(dir, a) { const s = _vpState && _vpState.crop; if (s && s.nudgeArrow) s.nudgeArrow(dir, a); }
function _vpArrowDeselect()    { const s = _vpState && _vpState.crop; if (s && s.selectArrow) s.selectArrow(null); }
function _vpArrowDeleteSelected() {
  const s = _vpState && _vpState.crop;
  const a = s && s.selectedArrow ? s.selectedArrow() : null;
  if (a && s.removeArrow) s.removeArrow(a);
}

function _vpArrowSetStyle(a, id) {
  const s = _vpState && _vpState.crop;
  if (!s || !a || !s.arrowRestyle) return;
  const st = _vpArrowStyle(id);
  s.arrowRestyle(a, st.id);
  _vpArrowRememberPref(VP_ARROW_STYLE_KEY, st.id);
  if (typeof toast === 'function') {
    toast(st.glyph + ' ' + st.name + (st.id === 'ring'
      ? ' — its two round grips are opposite corners · hold ⇧ for a circle' : ''), 2000);
  }
}
function _vpArrowFlip(a) {
  const s = _vpState && _vpState.crop;
  if (!s || !a) return;
  a.bend = (a.bend === -1) ? 1 : -1;
  if (s.paintArrows) s.paintArrows();
}
function _vpArrowSetColor(a, id) {
  const s = _vpState && _vpState.crop;
  if (!s || !a) return;
  const c = _vpArrowColor(id);
  a.color = c.id;
  _vpArrowRememberPref(VP_ARROW_COLOR_KEY, c.id);
  if (s.paintArrows) s.paintArrows();
  if (typeof toast === 'function') toast('🎨 ' + c.name + ' arrow', 1400);
}
function _vpArrowSetAlpha(a, v) {
  const s = _vpState && _vpState.crop;
  if (!s || !a) return;
  a.alpha = (v >= 1) ? null : v;
  if (s.paintArrows) s.paintArrows();
  if (typeof toast === 'function') {
    toast(a.alpha == null ? '◼ arrow at full strength'
                          : ('◻ arrow at ' + Math.round(v * 100) + '% — no outline, as on faded text'), 1800);
  }
}
function _vpArrowSetMark(a, which) {
  const s = _vpState && _vpState.crop;
  if (!s || !a) return;
  const now = _vpNowSec();
  if (which === 'start') a.atStart = now; else a.atEnd = now;
  if (s.paintArrows) s.paintArrows();
  if (typeof toast === 'function') {
    toast('⏱ arrow ' + (which === 'start' ? 'starts' : 'ends') + ' at ' + now.toFixed(2) + 's', 1600);
  }
}
function _vpArrowClearMarks(a) {
  const s = _vpState && _vpState.crop;
  if (!s || !a) return;
  a.atStart = null; a.atEnd = null;
  if (s.paintArrows) s.paintArrows();
  if (typeof toast === 'function') toast('⏱ cleared — this arrow is on for the whole clip', 1600);
}

// ── The arrow's right-click menu ───────────────────────────────────────────
// It borrows the text menu's element id, so everything that already stands
// down for that menu — both key handlers, a caption's click-away — stands down
// for this one too. Its own key handler; _vpTextMenuClose takes both off.
function _vpArrowMenuFill(el, a) {
  const s = _vpState && _vpState.crop;
  el._vpAsking = null;
  el.innerHTML = '';
  const mk = (html, title) => {
    const d = document.createElement('div');
    d.innerHTML = html;
    if (title) d.title = title;
    d.style.cssText = 'padding:5px 8px;border-radius:5px;cursor:pointer;white-space:nowrap;';
    d.onmouseenter = () => { d.style.background = '#12325c'; };
    d.onmouseleave = () => { d.style.background = ''; };
    el.appendChild(d);
    return d;
  };
  const sep = () => {
    const h = document.createElement('div');
    h.style.cssText = 'height:1px;margin:4px 2px;background:rgba(102,170,255,0.35);';
    el.appendChild(h);
  };
  VP_ARROW_STYLES.forEach(st => {
    mk('<u>' + st.key + '</u> &nbsp;<span style="display:inline-block;width:20px;text-align:center;font-size:16px;">' +
       st.glyph + '</span> ' + st.name +
       (a.style === st.id ? ' <span style="color:#8ef;">·  now</span>' : ''))
      .onclick = () => { _vpTextMenuClose(); _vpArrowSetStyle(a, st.id); };
  });
  if (a.style === 'curve') {
    mk('↶ &nbsp;<u>b</u>end the other way').onclick = () => { _vpTextMenuClose(); _vpArrowFlip(a); };
  }
  sep();
  const refill = () => { _vpArrowMenuFill(el, a); _vpTextMenuPlace(el); };
  mk('<u>+</u> thicker <span style="opacity:0.6;">· now ×' + (a.k || 1).toFixed(2) + '</span>',
     'Also ↑ / ↓, or the mouse wheel over the arrow')
    .onclick = () => { _vpArrowNudge(1, a); refill(); };
  mk('<u>−</u> thinner').onclick = () => { _vpArrowNudge(-1, a); refill(); };
  mk('◻ strength' + (a.alpha == null ? '' :
       ' <span style="opacity:0.6;">· now ' + Math.round(a.alpha * 100) + '%</span>'),
     'Fade the whole arrow — it loses its outline, as faded text does')
    .onclick = () => _vpArrowAsk(el, a, 'alpha');
  mk('<span style="display:inline-block;width:13px;height:13px;vertical-align:-2px;' +
     'border:1px solid #789;background:' + _vpArrowColor(a.color).css + ';"></span>' +
     ' &nbsp;colour <span style="opacity:0.6;">· ' + _vpEscHtml(_vpArrowColor(a.color).name) + '</span>')
    .onclick = () => _vpArrowAsk(el, a, 'color');
  if (s && !s.imageMode) {
    sep();
    const now = _vpNowSec();
    mk('<u>s</u>tarts here <span style="opacity:0.6;">· ' + now.toFixed(2) + 's</span>',
       'This arrow appears from the playhead onward')
      .onclick = () => { _vpTextMenuClose(); _vpArrowSetMark(a, 'start'); };
    mk('<u>e</u>nds here <span style="opacity:0.6;">· ' + now.toFixed(2) + 's</span>',
       'This arrow is gone after the playhead')
      .onclick = () => { _vpTextMenuClose(); _vpArrowSetMark(a, 'end'); };
    if (a.atStart != null || a.atEnd != null) {
      mk('<span style="opacity:0.75;">✕ clear — on for the whole clip</span>')
        .onclick = () => { _vpTextMenuClose(); _vpArrowClearMarks(a); };
    }
  }
  sep();
  mk('<u>x</u> &nbsp;delete this arrow <span style="opacity:0.6;">(or Delete)</span>')
    .onclick = () => { _vpTextMenuClose(); if (s && s.removeArrow) s.removeArrow(a); };
}

// Second level, in place — the text menu's trick, for the same reason.
function _vpArrowAsk(el, a, kind) {
  el._vpAsking = kind;
  el.innerHTML = '';
  const head = document.createElement('div');
  head.textContent = (kind === 'alpha') ? 'How strong?  (1-6)' : 'Which colour?  (1-5)';
  head.style.cssText = 'padding:4px 8px 6px;color:#8ef;font-weight:bold;white-space:nowrap;';
  el.appendChild(head);
  const row = (html, fn) => {
    const d = document.createElement('div');
    d.innerHTML = html;
    d.style.cssText = 'padding:5px 8px;border-radius:5px;cursor:pointer;white-space:nowrap;';
    d.onmouseenter = () => { d.style.background = '#12325c'; };
    d.onmouseleave = () => { d.style.background = ''; };
    d.onclick = () => { _vpTextMenuClose(); fn(); };
    el.appendChild(d);
  };
  if (kind === 'alpha') {
    const cur = (a.alpha == null) ? 1 : a.alpha;
    VP_TEXT_ALPHAS.forEach((v, i) => {
      row('<u>' + (i + 1) + '</u> &nbsp;' + Math.round(v * 100) + '%' +
          (v === 1 ? ' <span style="opacity:0.55;">(solid, outlined)</span>' : '') +
          (Math.abs(cur - v) < 0.001 ? ' <span style="color:#8ef;">·  now</span>' : ''),
          () => _vpArrowSetAlpha(a, v));
    });
  } else {
    const cur = _vpArrowColor(a.color).id;
    VP_ARROW_COLORS.forEach(c => {
      row('<u>' + c.key + '</u> &nbsp;<span style="display:inline-block;width:13px;height:13px;' +
          'vertical-align:-2px;border:1px solid #789;background:' + c.css + ';"></span>&nbsp; ' +
          _vpEscHtml(c.name) + (c.id === cur ? ' <span style="color:#8ef;">·  now</span>' : ''),
          () => _vpArrowSetColor(a, c.id));
    });
  }
  _vpTextMenuPlace(el);
}

function _vpArrowCtxMenu(ev, a) {
  const s = _vpState && _vpState.crop;
  if (!s || !a) return;
  _vpTextMenuClose();
  if (s.selectArrow) s.selectArrow(a);
  const el = document.createElement('div');
  el.id = VP_TEXT_MENU_ID;
  el._vpArrow = a;
  el.style.cssText =
    'position:fixed;z-index:42600;min-width:210px;background:#000;border:2px solid #06f;' +
    'border-radius:9px;padding:5px;box-shadow:0 4px 18px rgba(0,0,0,0.75);' +
    'font:13px ui-monospace,Consolas,monospace;color:#dfe6f0;user-select:none;';
  _vpArrowMenuFill(el, a);
  document.body.appendChild(el);
  _vpTextMenuPlace(el, ev.clientX, ev.clientY);
  const away = e2 => {
    if (el.contains(e2.target)) return;
    document.removeEventListener('pointerdown', away, true);
    _vpTextMenuClose();
  };
  setTimeout(() => document.addEventListener('pointerdown', away, true), 0);
  document.addEventListener('keydown', _vpArrowMenuKey, true);
}

function _vpArrowMenuKey(e) {
  const el = document.getElementById(VP_TEXT_MENU_ID);
  if (!el || !el._vpArrow) { document.removeEventListener('keydown', _vpArrowMenuKey, true); return; }
  const a = el._vpArrow;
  const k = (e.key || '').toLowerCase();
  const take = () => { e.preventDefault(); e.stopImmediatePropagation(); };
  if (k === 'escape') { take(); _vpTextMenuClose(); return; }
  if (el._vpAsking === 'alpha') {
    const i = '123456'.indexOf(k);
    if (i >= 0 && VP_TEXT_ALPHAS[i] != null) { take(); _vpTextMenuClose(); _vpArrowSetAlpha(a, VP_TEXT_ALPHAS[i]); }
    return;
  }
  if (el._vpAsking === 'color') {
    const c = VP_ARROW_COLORS.find(x => x.key === k);
    if (c) { take(); _vpTextMenuClose(); _vpArrowSetColor(a, c.id); }
    return;
  }
  const st = VP_ARROW_STYLES.find(x => x.key === k);
  if (st) { take(); _vpTextMenuClose(); _vpArrowSetStyle(a, st.id); return; }
  if (k === 'b' && a.style === 'curve') { take(); _vpTextMenuClose(); _vpArrowFlip(a); return; }
  if (k === '+' || k === '=' || k === '-' || k === '_') {
    take();
    _vpArrowNudge((k === '+' || k === '=') ? 1 : -1, a);
    _vpArrowMenuFill(el, a); _vpTextMenuPlace(el);
    return;
  }
  const imgMode = !!(_vpState && _vpState.crop && _vpState.crop.imageMode);
  if (!imgMode && (k === 's' || k === 'e')) {
    take(); _vpTextMenuClose(); _vpArrowSetMark(a, k === 's' ? 'start' : 'end');
    return;
  }
  if (k === 'x' || k === 'delete') {
    take(); _vpTextMenuClose();
    const s = _vpState && _vpState.crop;
    if (s && s.removeArrow) s.removeArrow(a);
  }
}

// (dev1086) The quick fix for the empty square. A box holding ⬇ / ⬆ is moved
// onto Segoe UI Symbol — the one stock face that has them — whenever text lands
// in it (the menu insert, a saved line, finishing a typed or pasted entry).
// Only THIS box changes: the face remembered for new boxes is left alone.
function _vpTextFixArrowFace(t) {
  if (!t || _vpTextFont(t.font).arrows) return false;
  const raw = (t.ta ? t.ta.value : t.text) || '';
  if (raw.indexOf(VP_TEXT_ARROW_DN) < 0 && raw.indexOf(VP_TEXT_ARROW_UP) < 0) return false;
  const was = _vpTextFont(t.font).name;
  t.font = VP_TEXT_FONT_DEF;
  if (typeof toast === 'function') {
    toast('Aa this box is now Segoe UI Symbol — ' + was + ' has no ⬇ ⬆ and would have ' +
          'rendered an empty square. (⇧E makes a real arrow.)', 5200);
  }
  return true;
}

// (dev0744) `opts.image` mounts the SAME overlay over a slideshow still. Only
// three things differ, and none of them are geometry: the source of the pixel
// dimensions (an adapter over the <img> — see _vpImgAdapter), the controls that
// have nothing to say about a still (CRF, Slow, audio, zoom, text), and what
// the Crop button spawns. Everything else — the rect, the aspect lock, the
// tilt, the thirds grid, the enlargement warning — is shared code, because a
// crop rect over a picture is a crop rect over a picture.
function _vpMountCropOverlay(host, vid, row, opts) {
  const imageMode = !!(opts && opts.image);
  if (!row || !(imageMode ? row._directImageFile : row._directVideoFile)) return;

  // Container — pointer-events:none so the native <video controls> at the
  // bottom stay clickable in any area NOT covered by the rect or its bar.
  const c = document.createElement('div');
  c.id = 'vp-crop-overlay';
  c.style.cssText = 'position:absolute;inset:0;z-index:55;pointer-events:none;display:none;';
  host.appendChild(c);

  const rect = document.createElement('div');
  rect.style.cssText =
    'position:absolute;box-sizing:border-box;border:2px solid #6af;' +
    'box-shadow:0 0 0 9999px rgba(0,0,0,0.35);pointer-events:auto;cursor:move;';
  c.appendChild(rect);

  // (dev0293) Source-pixel W×H label inside the rect. Always visible so
  // user can see exact crop dims at rest as well as during drag/resize.
  const dimLbl = document.createElement('div');
  dimLbl.style.cssText =
    'position:absolute;top:4px;left:50%;transform:translateX(-50%);' +
    'background:rgba(0,0,0,0.6);color:#dfe6f0;padding:1px 6px;border-radius:3px;' +
    'font:11px ui-monospace,Consolas,monospace;pointer-events:none;white-space:nowrap;';
  rect.appendChild(dimLbl);

  // Header bar above the rect: aspect toggle + CRF slider + Crop + close.
  const bar = document.createElement('div');
  // (dev0320) Hugs the top of the crop window (left/top set in paint), flipping
  // to just inside the top edge when the window nears the host top. Kept a
  // container child (not the rect) so it stays LEVEL while the rect tilts.
  // (dev0719) min-height + wrap, not a fixed 30px: the audio chip pushed the
  // row past a narrow window's 96% cap, and a clipped Crop button is worse than
  // a two-line bar. paint() reads the real height back when placing it.
  bar.style.cssText =
    'position:absolute;transform:translateX(-50%);min-height:30px;' +
    // (dev0871) ONE line, always. The wrap dev0719 added kept every control
    // reachable but cost a second row over the picture, and the bar sits on the
    // thing being cropped. It scrolls sideways instead — the controls that fall
    // off the end are still there, one flick away, and the crop window keeps
    // the height it had.
    'display:flex;flex-wrap:nowrap;overflow-x:auto;overflow-y:hidden;' +
    'align-items:center;gap:6px;padding:2px 8px;max-width:96%;white-space:nowrap;' +
    'scrollbar-width:thin;' +
    'background:rgba(0,0,0,0.7);color:#dfe6f0;font:12px ui-monospace,Consolas,monospace;' +
    'border-radius:4px;pointer-events:auto;z-index:2;';
  bar.style.gap = '4px';
  bar.className = 'vp-cbar';
  bar.innerHTML =
    // (dev1109) A <select> is as wide as its LONGEST option ('⇄ boomerang,
    // single end frames', the encoder names), so the closed menus alone pushed
    // the bar past the screen and Crop needed a sideways scroll. Capped; the
    // open list still shows each option in full.
    '<style>.vp-cbar select{max-width:7.5em;text-overflow:ellipsis;}</style>' +
    // (dev0921) The enlargement warning, FAR LEFT and always in the same place.
    // It used to live in the W×H label over the picture, which is where the
    // eye is least likely to be at the moment the resolution is chosen — and it
    // said only that something was wrong, in amber, without the number. This
    // says how much: "⚠ 1.50× enlarged" means two output pixels out of every
    // three are invented. Hidden entirely when the crop carries the resolution.
    '<span id="vp-crop-warn" title="The crop — or the zoom box inside it, which is the tightest the shot gets — is SMALLER than the chosen output resolution, so ffmpeg would blow it up. No new detail, just a bigger file. Grow the box or drop the res." ' +
      'style="display:none;cursor:default;user-select:none;padding:2px 6px;background:#5a3a12;' +
      'border:1px solid #fb3;color:#fb3;border-radius:3px;flex:0 0 auto;">⚠</span>' +
    // (dev0957) WHICH FILE. Image mode only, filled in below. _vectOpenImage
    // paints the absolute path across the bottom of its host and then deletes
    // it on load — deliberately, because that caption sits where the bar can
    // end up and would burn into a screenshot of the crop. Right intent, wrong
    // outcome: it left you cropping an unnamed picture. The bar is chrome and
    // is never in the render, so the name is safe HERE. Basename only, since a
    // full path would push the whole toolbar sideways; hover has all of it.
    '<span id="vp-crop-name" ' +
      'style="display:none;cursor:default;user-select:none;padding:2px 6px;' +
      'background:#234;border-radius:3px;flex:0 1 auto;max-width:22ch;' +
      'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:0.85;"></span>' +
    // (dev0925) eXpand (x). What the TIMELINE spans: the whole video, or the
    // A→B cut blown up across the bar for fine adjustment. Says the
    // magnification, because a bar showing two seconds looks exactly like a bar
    // showing two minutes and every instinct about where you are goes wrong.
    '<span id="vp-crop-expand" title="What the TIMELINE spans (x): the whole video, or just the A–B cut, blown up across the whole bar (plus a 15% margin each side) so the marks can be placed properly. Playback and the saved clip are A–B either way." ' +
      'style="cursor:pointer;user-select:none;padding:2px 6px;background:#234;border-radius:3px;flex:0 0 auto;">↔ whole</span>' +
    '<span id="vp-crop-aspect" title="Locked ratio — the corners scale it. Drag a SIDE (or ⇧T) for any shape." ' +
      'style="cursor:pointer;user-select:none;padding:2px 6px;background:#234;border-radius:3px;">16:9</span>' +
    '<span id="vp-crop-crf-lbl" style="opacity:0.7;">CRF</span>' +
    // (dev1092) The number shown IS the number ffmpeg gets. H.265's scale runs
    // about 5 above H.264's for the same picture, so switching the encoder
    // moves this slider by 5 — visibly — instead of adding 5 behind your back.
    '<input id="vp-crop-crf" type="range" min="0" max="28" value="26" ' +
      'title="Quality: lower = better and bigger. Typical: H.264 18–24, H.265 23–29. Switching the encoder moves this by 5, so the picture quality stays the same." ' +
      'style="width:64px;vertical-align:middle;flex:0 0 auto;">' +
    '<span id="vp-crop-crf-val" style="min-width:18px;text-align:right;">26</span>' +
    '<select id="vp-crop-res" title="Output short side. The ⚠ chip at the far left of this bar lights up when the crop — or the zoom box inside it — is smaller than this, because ffmpeg would then enlarge pixels rather than add detail." ' +
      'style="background:#1a1a2e;color:#dfe6f0;border:1px solid #456;border-radius:3px;padding:2px 4px;font:12px ui-monospace,Consolas,monospace;">' +
      '<option value="2160">2160p (4K)</option>' +
      '<option value="1440">1440p (2K)</option>' +
      '<option value="1080">1080p</option>' +
      '<option value="720">720p</option>' +
      // (dev0921) 480p. The ladder stopped at 720, which left nothing to drop
      // to when a tight crop out of a 4K frame still enlarged at 720 — and a
      // clip headed for a grid cell has no use for more.
      '<option value="480">480p</option>' +
      '<option value="source">Same</option>' +
    '</select>' +
    // (dev0719) Output-audio switch. This is about the RENDERED clip, not the
    // player: the crop path re-encodes video and stream-copies audio, and most
    // of these clips are wanted silent, so the default is OFF. M toggles it
    // while the overlay is open (the player's own mute stays on the V toolbar).
    '<span id="vp-crop-audio" title="Does the saved clip keep its soundtrack? (M) — the player&#39;s own mute is the toolbar 🔇" ' +
      'style="cursor:pointer;user-select:none;padding:2px 6px;background:#234;border-radius:3px;">🔇 no audio</span>' +
    '<span id="vp-crop-rot" title="Drag ↕ to straighten · wheel ±0.1° · double-click reset" ' +
      'style="cursor:ns-resize;user-select:none;padding:2px 6px;background:#234;border-radius:3px;">⟲ 0.0°</span>' +
    // (dev0959) Quarter turns, image mode only. A separate control from the
    // tilt chip beside it on purpose: they read alike and are nothing alike.
    // Tilt re-encodes always — it resamples every pixel — whereas a quarter
    // turn is a jpegtran transform that keeps the file lossless, so putting
    // them on one dial would hide the one difference that matters.
    '<span id="vp-crop-turn" title="Quarter turns (R clockwise · ⇧R anti-clockwise · click / ⇧click). Stays lossless on a JPEG. Remembered for this picture." ' +
      'style="display:none;cursor:pointer;user-select:none;padding:2px 6px;' +
      'background:#234;border-radius:3px;flex:0 0 auto;">⟳ 0°</span>' +
    // (dev1113) A clip's lossless turn is a menu: the turn to make, clockwise,
    // from the way it plays now. Video from disk only; see _vpVideoTurn.
    '<select id="vp-crop-vturn" disabled ' +
      'style="display:none;background:#1a1a2e;color:#dfe6f0;border:1px solid #456;border-radius:3px;padding:2px 4px;font:12px ui-monospace,Consolas,monospace;">' +
      '<option value="0">⟳ no change</option>' +
      '<option value="90">⟳ 90° cw</option>' +
      '<option value="180">⟳ 180°</option>' +
      '<option value="270">⟳ 270° cw</option>' +
    '</select>' +
    // (dev1474) Hand this disk video to the lossless cutter; see _vectToCutter.
    '<span id="vp-crop-tollc" title="Open this video in the lossless cutter, with A, B and the playhead (Alt+C). v there comes back." ' +
      'style="display:none;cursor:pointer;user-select:none;padding:2px 6px;background:#062;border-radius:3px;flex:0 0 auto;">✂ cutter</span>' +
    '<label id="vp-crop-slow-lbl" style="display:flex;align-items:center;gap:3px;cursor:pointer;user-select:none;opacity:0.85;">' +
      '<input id="vp-crop-slow" type="checkbox" style="margin:0;vertical-align:middle;">Slow</label>' +
    // (dev0745) Saved text — every caption you finish typing is remembered, and
    // this puts it back on the next picture. Lives on both bars: a watermark is
    // exactly the text you want to type once and never again.
    // (dev0749) A chip, not a <select>: an <option> cannot be right-clicked,
    // and right-click is what keeps an entry (see _vpTextPickMenu).
    '<span id="vp-crop-textpick" title="Text you have used before — click to pick one · right-click an entry to keep it (E types a fresh one)" ' +
      'style="cursor:pointer;user-select:none;padding:2px 6px;background:#234;border-radius:3px;">▾ saved text</span>' +
    // (dev1086) ⇧E's button. One glyph wide, because the bar is one line (dev0871).
    '<span id="vp-crop-arrow" title="Add an arrow (⇧E) — drag its round ends to aim it · right-click it for block / line / curved / ring, colour and timing" ' +
      'style="cursor:pointer;user-select:none;padding:2px 6px;background:#234;border-radius:3px;">➘</span>' +
    // (dev0745) Image mode only: still, or a Ken Burns clip out as mp4 / gif.
    '<span id="vp-crop-motion" title="Still picture · or a moving clip from the zoom box (M)" ' +
      'style="display:none;cursor:pointer;user-select:none;padding:2px 6px;background:#234;border-radius:3px;">🖼 still</span>' +
    '<select id="vp-crop-dur" title="How long the clip runs" ' +
      'style="display:none;background:#1a1a2e;color:#dfe6f0;border:1px solid #456;border-radius:3px;padding:2px 4px;font:12px ui-monospace,Consolas,monospace;">' +
      '<option value="2">2s</option><option value="3" selected>3s</option><option value="4">4s</option>' +
      '<option value="5">5s</option><option value="8">8s</option><option value="10">10s</option></select>' +
    // (dev0744) Image mode only: which of the two engines this save will use.
    // Hidden for video, where there is only ever one.
    '<span id="vp-crop-engine" title="Lossless = jpegtran copies the JPEG blocks across untouched. ' +
      'A tilt, a caption, a resolution change or a clip cannot be done that way — those switch it to a re-encode." ' +
      'style="display:none;padding:2px 6px;border-radius:3px;background:#234;">–</span>' +
    // (dev0867) Colour grade. On BOTH bars — a photograph goes green underwater
    // exactly like the clip shot beside it — and it doubles as the warning light
    // for a grade still loaded from the last clip: the chip turns amber and
    // reads "graded". vpcolor.js paints it and wires the click.
    '<span id="vp-crop-colour" title="Colour grade (B) — warmth, tint, brightness, contrast, saturation, gamma, previewed live on the frame" ' +
      'style="cursor:pointer;user-select:none;padding:2px 6px;background:#234;border-radius:3px;">🎨 colour</span>' +
    // (dev0789) Deshake. Video only — a still has no camera path to smooth.
    // vidstab zooms in slightly to hide the correction, so the strength is a
    // choice rather than a switch: click to cycle off → light → medium → strong.
    '<span id="vp-crop-deshake" title="Steady handheld wobble (V). Costs a small zoom — ' +
      'medium is usually the sweet spot; strong zooms ~2.5x further for little extra." ' +
      'style="cursor:pointer;user-select:none;padding:2px 6px;background:#234;border-radius:3px;">〰 shake off</span>' +
    // (dev1033) De-screen, for video filmed off a monitor or tablet: removes the
    // screen's pixel grid. Same dial shape as deshake. The proxy measures the
    // grid across A→B before the render, so the chip needs no numbers.
    '<span id="vp-crop-descreen" title="De-screen: remove a screen\'s pixel grid from video filmed off a monitor or tablet. ' +
      'Click to cycle off → light → medium → heavy. Medium removes the grid and keeps all real detail; ' +
      'heavy also removes the fine 2-pixel subpixel stripes some tablets show, and is softer. ' +
      'Measured before the render — a clip with no grid is refused rather than blurred." ' +
      'style="cursor:pointer;user-select:none;padding:2px 6px;background:#234;border-radius:3px;">▦ descreen off</span>' +
    // (dev0869) Speed. A signed multiplier baked into the RENDER, not the
    // player: -20x .. +20x, where a negative value plays the clip backwards at
    // that rate. Video only — a still has no timeline to stretch.
    '<select id="vp-crop-speed" title="Speed of the saved clip: 1x = as shot, 2x = twice as fast, 0.5x = slow motion, a negative value plays it backwards. Anything but 1x re-encodes the soundtrack." '
      + 'style="background:#1a1a2e;color:#dfe6f0;border:1px solid #456;border-radius:3px;padding:2px 4px;font:12px ui-monospace,Consolas,monospace;">' +
      '<option value="-20">-20x rev</option>' +
      '<option value="-15">-15x rev</option>' +
      '<option value="-10">-10x rev</option>' +
      '<option value="-8">-8x rev</option>' +
      '<option value="-5">-5x rev</option>' +
      '<option value="-4">-4x rev</option>' +
      '<option value="-3">-3x rev</option>' +
      '<option value="-2">-2x rev</option>' +
      '<option value="-1.5">-1.5x rev</option>' +
      '<option value="-1.25">-1.25x rev</option>' +
      '<option value="-0.75">-0.75x rev</option>' +
      '<option value="-0.5">-0.5x rev</option>' +
      '<option value="-0.33">-0.33x rev</option>' +
      '<option value="-0.25">-0.25x rev</option>' +
      '<option value="-0.2">-0.2x rev</option>' +
      '<option value="-0.15">-0.15x rev</option>' +
      '<option value="-0.1">-0.1x rev</option>' +
      '<option value="1" selected>1x</option>' +
      '<option value="0.1">0.1x</option>' +
      '<option value="0.15">0.15x</option>' +
      '<option value="0.2">0.2x</option>' +
      '<option value="0.25">0.25x</option>' +
      '<option value="0.33">0.33x</option>' +
      '<option value="0.5">0.5x</option>' +
      '<option value="0.75">0.75x</option>' +
      '<option value="1.25">1.25x</option>' +
      '<option value="1.5">1.5x</option>' +
      '<option value="2">2x</option>' +
      '<option value="3">3x</option>' +
      '<option value="4">4x</option>' +
      '<option value="5">5x</option>' +
      '<option value="8">8x</option>' +
      '<option value="10">10x</option>' +
      '<option value="15">15x</option>' +
      '<option value="20">20x</option>' +
      '</select>' +
    // (dev1110) Output frame rate. "same" = as shot, which is what every render
    // did before. Fewer frames = a faster encode and a smaller file; taken AFTER
    // the speed, so a 120 fps clip at 0.25x and 30 fps is smooth slow motion.
    // No 29.97: these are not going to a broadcast or a DVD.
    '<select id="vp-crop-fps" title="Frame rate of the saved clip. same = as shot. Fewer frames = a faster encode and a smaller file. Applied after Speed, so a 120 fps clip at 0.25x and 30 fps plays every frame shot, as smooth slow motion. The LosslessCut modes ignore it." ' +
      'style="background:#1a1a2e;color:#dfe6f0;border:1px solid #456;border-radius:3px;padding:2px 4px;font:12px ui-monospace,Consolas,monospace;flex:0 0 auto;">' +
      '<option value="0" selected>fps same</option>' +
      '<option value="30">30 fps</option>' +
      '<option value="60">60 fps</option>' +
      '<option value="120">120 fps</option>' +
    '</select>' +
    // (dev0871) Encoder. H.264 is what every build before this one wrote, and it
    // stays the default — it plays everywhere. H.265 is roughly half the size
    // for the same picture, and is refused by older players and some editors.
    // (dev1059) GIF — not a codec, a different file: no sound, 256 colours,
    // ≤30fps, and no more than 720 on the short side. For a few seconds only.
    // (dev1108) …and LosslessCut's two modes, under H.264: no encoder at all —
    // the WHOLE frame from A to B, stream-copied, every pixel as the camera
    // wrote it. The crop box, grade, speed and captions do not apply.
    // (dev1110) …and H.264 · GPU: AMD's hardware encoder on the 780M.
    '<select id="vp-crop-enc" title="Video codec of the saved clip. H.264 plays everywhere. H.264 · GPU = the same format made by the graphics chip: several times faster, about twice the file for the same picture, 8-bit only; its number is a QP, about 3 above the CRF that looks the same. LosslessCut modes save the WHOLE frame from A to B without re-encoding (crop box, grade, speed and captions are not applied): keyframe = starts on the keyframe at or before A (may begin a little early, plays the same everywhere); no keyframe = starts exactly at A through an edit list (the lead-in frames stay in the file, hidden; a player that ignores edit lists shows them). H.265 (HEVC) is about half the file for the same picture, but older players and some editors will not open it. GIF: silent, 256 colours, 30fps at most, 720 at most on the short side — for a few seconds." ' +
      'style="background:#1a1a2e;color:#dfe6f0;border:1px solid #456;border-radius:3px;padding:2px 4px;font:12px ui-monospace,Consolas,monospace;flex:0 0 auto;">' +
      '<option value="h264" selected>H.264</option>' +
      '<option value="h264amf">H.264 · GPU</option>' +
      '<option value="llc-key">LosslessCut · keyframe</option>' +
      '<option value="llc-exact">LosslessCut · no keyframe</option>' +
      '<option value="h265">H.265</option>' +
      '<option value="gif">GIF</option>' +
    '</select>' +
    // (dev0871) Loop. Both settings write <clip>.html beside the mp4 — a page
    // that plays it on repeat, which is the only place "looping" can actually
    // live. Boomerang additionally BAKES the ping-pong into the clip, so the
    // join is invisible: the last frame is the first one again.
    '<select id="vp-crop-loop" title="Looping. ▸ loop writes an HTML5 page beside the clip that plays it on repeat. ⇄ boomerang also renders it forward-then-backward, so the loop joins itself seamlessly (silent — a reversed soundtrack is noise). Plain ⇄ shows the first and last frames twice at each turn (a tiny pause); “single end frames” shows them once, so the turn is smooth." ' +
      'style="background:#1a1a2e;color:#dfe6f0;border:1px solid #456;border-radius:3px;padding:2px 4px;font:12px ui-monospace,Consolas,monospace;flex:0 0 auto;">' +
      '<option value="off" selected>no loop</option>' +
      '<option value="fwd">▸ loop</option>' +
      '<option value="boom">⇄ boomerang</option>' +
      '<option value="boom1">⇄ boomerang, single end frames</option>' +
    '</select>' +
    // (dev0908) Magnifier. NOT part of the render — it blows the picture up on
    // screen so the detail inside the box can be judged for focus BEFORE the
    // encode. Drag anywhere outside the box to pan, - / + / 0 on the keyboard,
    // wheel over the picture. The crop box tracks the same source pixels
    // throughout: everything downstream still measures in source fractions.
    '<span id="vp-crop-zoom-lbl" style="opacity:0.7;">🔍</span>' +
    '<select id="vp-crop-zoom" title="Magnify the PICTURE to check focus — this never changes what gets rendered. Drag outside the crop box to pan · wheel over the picture · − + 0 on the keyboard." ' +
      'style="background:#1a1a2e;color:#dfe6f0;border:1px solid #456;border-radius:3px;padding:2px 4px;font:12px ui-monospace,Consolas,monospace;flex:0 0 auto;">' +
      '<option value="1" selected>1x</option>' +
      '<option value="2">2x</option>' +
      '<option value="3">3x</option>' +
      '<option value="4">4x</option>' +
      '<option value="6">6x</option>' +
      '<option value="8">8x</option>' +
    '</select>' +
    '<button id="vp-crop-do" style="margin-left:auto;background:#2a5d9a;border:1px solid #6af;color:#fff;' +
      'padding:3px 10px;border-radius:3px;cursor:pointer;font:12px ui-monospace,Consolas,monospace;min-width:80px;">Crop</button>' +
    // (dev0943) The same rect, as a still. Video only — on a picture the Crop
    // button already writes one, and a second button offering the same thing
    // one quality step down would be a trap rather than a choice.
    '<button id="vp-crop-jpg" title="This frame as a JPEG (J) — the same crop, tilt, resolution and colour grade the clip would get, at quality 90" ' +
      'style="background:#1a1a2e;border:1px solid #6af;color:#9cf;' +
      'padding:3px 10px;border-radius:3px;cursor:pointer;font:12px ui-monospace,Consolas,monospace;min-width:44px;">JPG</button>' +
    '<button id="vp-crop-close" style="background:#1a1a2e;border:1px solid #888;color:#ccc;' +
      'padding:3px 8px;border-radius:3px;cursor:pointer;font:12px ui-monospace,Consolas,monospace;">✕</button>';
  c.appendChild(bar);   // (dev0318) bar lives on the container, not the (tiltable) rect

  // (dev1084) On a clip opened in VECT from disk, the turn reads and turns the
  // FILE's rotation flag (_vpVideoTurn), not a turn kept in this browser — so
  // it shows what every other player will do too.
  // (dev1113) A menu now, not the stills' click chip: no change / 90 / 180 /
  // 270 clockwise. The clip reopens after a turn, so the menu always starts
  // back on "no change".
  if (!imageMode && _vectCutterPath(row)) {   // (dev1474)
    const toLlc = bar.querySelector('#vp-crop-tollc');
    if (toLlc) {
      toLlc.style.display = '';
      toLlc.addEventListener('click', () => _vectToCutter());
    }
  }
  if (!imageMode && _vpVideoTurnPath(row)) {
    const turnSel = bar.querySelector('#vp-crop-vturn');
    if (turnSel) {
      turnSel.style.display = '';
      turnSel.title = 'Turn the clip clockwise from the way it plays now. ' +
        'LOSSLESS: rewrites the rotation flag inside the file, so no pixel is re-encoded. The file date is kept.';
      turnSel.addEventListener('change', () => {
        const t = +turnSel.value;
        turnSel.value = '0';
        turnSel.blur();
        if (t) _vpVideoTurn(t === 270 ? -90 : t);
      });
      _vpVideoTurnPaint(turnSel, _vpVideoTurnPath(row));
    }
  }

  // (dev0744) A still has no bitrate, no encoder preset and no soundtrack, so
  // those controls come off the bar rather than sit there meaning nothing. The
  // engine chip takes their place.
  if (imageMode) {
    // (dev0908) …and the magnifier comes off too: a still already has the
    // slideshow's own hold-zoom under it, and that transform is on the very
    // <img> this overlay maps its screen→source arithmetic through.
    ['vp-crop-crf-lbl', 'vp-crop-crf', 'vp-crop-crf-val',
     'vp-crop-audio', 'vp-crop-slow-lbl', 'vp-crop-deshake', 'vp-crop-descreen', 'vp-crop-expand',
     'vp-crop-speed', 'vp-crop-fps', 'vp-crop-enc', 'vp-crop-jpg',
     'vp-crop-zoom-lbl', 'vp-crop-zoom'].forEach(id => {
      const el = bar.querySelector('#' + id);
      if (el) el.style.display = 'none';
    });
    // (dev1104) The loop menu stays, for a still's mp4/gif: ⇄ boomerang makes
    // the move go there and back. ▸ loop only writes an .html page, which the
    // still path does not do, so it is taken off the list here.
    const fwdOpt = bar.querySelector('#vp-crop-loop option[value="fwd"]');
    if (fwdOpt) fwdOpt.remove();
    const eng = bar.querySelector('#vp-crop-engine');
    if (eng) eng.style.display = '';
    const mo = bar.querySelector('#vp-crop-motion');
    if (mo) mo.style.display = '';
    // (dev0959) Quarter turns, only where we own the <img> outright — the
    // ?vect= standalone host. Inside a slideshow that element belongs to the
    // show, which drives its own transform for zoom and pan and restores it on
    // every slide change; a rotation written there would be fought over and
    // lost. The show's own picture is not turned, so the control is not offered.
    const turnChip = bar.querySelector('#vp-crop-turn');
    if (turnChip && _vpImgRotAllowed()) {
      turnChip.style.display = '';
      turnChip.addEventListener('click', e => {
        e.preventDefault(); e.stopPropagation();
        _vpImgRotate(e.shiftKey ? -90 : 90);
      });
      turnChip.addEventListener('contextmenu', e => {
        e.preventDefault(); e.stopPropagation();
        _vpImgRotate(-90);
      });
    }
    // (dev0957) Name the picture. `comment` is the absolute path on a ?vect=
    // row and on a slideshow row alike, so one line covers both openers.
    const nameChip = bar.querySelector('#vp-crop-name');
    if (nameChip) {
      const full = String((row && (row.comment || row.VidTitle)) || '');
      const base = full.split(/[\\/]/).pop() || full;
      if (base) {
        nameChip.textContent = base;
        nameChip.title = full;
        nameChip.style.display = '';
      }
    }
    // The container is click-through for video so the native <video> controls
    // underneath stay reachable. A still has no controls to protect, and it
    // does have a slideshow underneath whose swipe / pinch / wheel / hold-zoom
    // handlers would otherwise move the picture out from under the rect. So
    // here the container takes the pointer and keeps it: its own children
    // (rect, handles, bar) still work, and nothing reaches the show.
    // (dev0863) This list used to stop only the POINTER events, which left the
    // hole this whole build is about: the slideshow's desktop navigation is
    // wired on mousedown/mousemove/mouseup, and a pointer event's
    // stopPropagation does nothing to the compatibility mouse event that
    // follows it. A drag on a crop handle was therefore also a >50px horizontal
    // swipe, and the show advanced under the live session. (Its pointerup /
    // pointercancel listeners are CAPTURE-phase too, so they ran before this
    // handler could stop them.) The real fix is _ssCropOwnsPointer() in
    // slideshow.js, which makes every one of those handlers stand down; this
    // stays as the second line, and now covers the mouse trio as well.
    c.style.pointerEvents = 'auto';
    ['pointerdown', 'pointermove', 'pointerup', 'pointercancel',
     'mousedown', 'mousemove', 'mouseup',
     'wheel', 'click', 'dblclick'].forEach(ev => {
      c.addEventListener(ev, e => e.stopPropagation());
    });
    // (dev0750) contextmenu is the one that also needs preventDefault. Stopping
    // it only kept it from the slideshow — nothing above was cancelling it, so
    // the browser's own menu opened over the tool. Text boxes swallow it first
    // and show their menu (see addText); this covers the rect, the handles and
    // the bar, where a native menu is never what was meant.
    c.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); });
  }

  const handles = {};
  const HSZ = 14;
  ['nw','ne','sw','se'].forEach(pos => {
    const h = document.createElement('div');
    h.style.cssText =
      'position:absolute;width:' + HSZ + 'px;height:' + HSZ + 'px;' +
      'background:#6af;border:1px solid #fff;pointer-events:auto;' +
      'cursor:' + pos + '-resize;';
    if (pos.includes('n')) h.style.top    = (-HSZ/2) + 'px';
    if (pos.includes('s')) h.style.bottom = (-HSZ/2) + 'px';
    if (pos.includes('w')) h.style.left   = (-HSZ/2) + 'px';
    if (pos.includes('e')) h.style.right  = (-HSZ/2) + 'px';
    rect.appendChild(h);
    handles[pos] = h;
  });

  // (dev0790) ── Side grips ─────────────────────────────────────────────────
  // One per edge, so the box can be pulled to ANY shape rather than only the two
  // locked ones — 8k and 4k footage rarely puts the thing you want inside a 16:9
  // or a 9:16 window. A side moves one edge, which by definition changes the
  // ratio, so grabbing one is also how you enter free mode (see onMove).
  //
  // The strip runs the length of the edge but stops a corner short at each end,
  // so the corner handles keep their own hit area; the visible pip is only the
  // middle of it, because a fully drawn strip reads as part of the border and
  // hides the picture along it.
  const ESZ = 10;
  ['n','s','w','e'].forEach(pos => {
    const vertical = (pos === 'w' || pos === 'e');
    const h = document.createElement('div');
    h.style.cssText =
      'position:absolute;pointer-events:auto;background:transparent;' +
      'cursor:' + (vertical ? 'ew-resize' : 'ns-resize') + ';' +
      (vertical ? ('top:' + HSZ + 'px;bottom:' + HSZ + 'px;width:' + ESZ + 'px;')
                : ('left:' + HSZ + 'px;right:' + HSZ + 'px;height:' + ESZ + 'px;'));
    if (pos === 'n') h.style.top    = (-ESZ/2) + 'px';
    if (pos === 's') h.style.bottom = (-ESZ/2) + 'px';
    if (pos === 'w') h.style.left   = (-ESZ/2) + 'px';
    if (pos === 'e') h.style.right  = (-ESZ/2) + 'px';
    const pip = document.createElement('div');
    pip.style.cssText =
      'position:absolute;background:#6af;border:1px solid #fff;pointer-events:none;' +
      (vertical ? 'left:0;width:' + ESZ + 'px;height:26px;top:50%;margin-top:-13px;'
                : 'top:0;height:' + ESZ + 'px;width:26px;left:50%;margin-left:-13px;');
    h.appendChild(pip);
    rect.appendChild(h);
    handles[pos] = h;
  });

  // (dev0318) Rule-of-thirds grid (child of rect → rotates with it). Hidden at
  // rest; faded in during any drag/rotate to help eyeball a level horizon.
  const grid = document.createElement('div');
  grid.style.cssText = 'position:absolute;inset:0;pointer-events:none;opacity:0;transition:opacity .2s;';
  grid.innerHTML =
    '<div style="position:absolute;top:0;bottom:0;left:33.33%;width:1px;background:rgba(255,255,255,0.5);"></div>' +
    '<div style="position:absolute;top:0;bottom:0;left:66.66%;width:1px;background:rgba(255,255,255,0.5);"></div>' +
    '<div style="position:absolute;left:0;right:0;top:33.33%;height:1px;background:rgba(255,255,255,0.5);"></div>' +
    '<div style="position:absolute;left:0;right:0;top:66.66%;height:1px;background:rgba(255,255,255,0.5);"></div>';
  rect.appendChild(grid);

  // (dev0320) Rotate knob on a stem off the RIGHT edge, vertically centered.
  // Child of rect so it tracks the tilt; drag it up/down (an arc about the rect
  // center) to tilt that side, double-click resets. Right-side placement leaves
  // the top edge free for the control bar.
  const stem = document.createElement('div');
  stem.style.cssText = 'position:absolute;right:-20px;top:50%;width:20px;height:2px;margin-top:-1px;background:#6af;pointer-events:none;';
  rect.appendChild(stem);
  const knob = document.createElement('div');
  knob.title = 'Drag up/down to straighten · double-click to reset';
  knob.style.cssText =
    'position:absolute;right:-32px;top:50%;width:16px;height:16px;margin-top:-8px;' +
    'background:#6af;border:2px solid #fff;border-radius:50%;cursor:grab;' +
    'pointer-events:auto;box-shadow:0 1px 3px rgba(0,0,0,0.6);';
  rect.appendChild(knob);

  // (dev0720) ── Ken Burns box ──────────────────────────────────────────────
  // The END of the zoom, drawn INSIDE the crop window: the render starts on the
  // full crop at A, glides in until this box fills the frame, and holds there
  // to B. A child of `rect`, so it inherits the tilt for free and its geometry
  // stays in fractions OF THE CROP — resize or re-aspect the crop and the move
  // still means the same thing. Sized in %, so paint() never has to touch it.
  const kenBox = document.createElement('div');
  kenBox.style.cssText =
    'position:absolute;box-sizing:border-box;border:2px dashed #ffd24a;' +
    'background:rgba(255,210,74,0.05);cursor:move;pointer-events:auto;display:none;';
  rect.appendChild(kenBox);
  const kenLbl = document.createElement('div');
  kenLbl.style.cssText =
    'position:absolute;left:50%;bottom:3px;transform:translateX(-50%);' +
    'background:rgba(0,0,0,0.62);color:#ffd24a;padding:1px 6px;border-radius:3px;' +
    'font:11px ui-monospace,Consolas,monospace;pointer-events:none;white-space:nowrap;';
  kenBox.appendChild(kenLbl);
  const kenHandles = {};
  const KHSZ = 12;
  ['nw','ne','sw','se'].forEach(pos => {
    const h = document.createElement('div');
    h.style.cssText =
      'position:absolute;width:' + KHSZ + 'px;height:' + KHSZ + 'px;' +
      'background:#ffd24a;border:1px solid #402;pointer-events:auto;' +
      'cursor:' + pos + '-resize;';
    if (pos.includes('n')) h.style.top    = (-KHSZ/2) + 'px';
    if (pos.includes('s')) h.style.bottom = (-KHSZ/2) + 'px';
    if (pos.includes('w')) h.style.left   = (-KHSZ/2) + 'px';
    if (pos.includes('e')) h.style.right  = (-KHSZ/2) + 'px';
    kenBox.appendChild(h);
    kenHandles[pos] = h;
  });
  // (dev1104) The START box: where the move begins, when it should not begin
  // on the whole crop. Green (go) beside the amber end box; same shape rule,
  // same gestures. Two boxes the same size = a pan along the picture.
  const kenFromBox = document.createElement('div');
  kenFromBox.style.cssText =
    'position:absolute;box-sizing:border-box;border:2px dashed #6e6;' +
    'background:rgba(102,238,102,0.05);cursor:move;pointer-events:auto;display:none;';
  rect.appendChild(kenFromBox);
  const kenFromLbl = document.createElement('div');
  kenFromLbl.style.cssText =
    'position:absolute;left:50%;top:3px;transform:translateX(-50%);' +
    'background:rgba(0,0,0,0.62);color:#6e6;padding:1px 6px;border-radius:3px;' +
    'font:11px ui-monospace,Consolas,monospace;pointer-events:none;white-space:nowrap;';
  kenFromBox.appendChild(kenFromLbl);
  const kenFromHandles = {};
  ['nw','ne','sw','se'].forEach(pos => {
    const h = document.createElement('div');
    h.style.cssText =
      'position:absolute;width:' + KHSZ + 'px;height:' + KHSZ + 'px;' +
      'background:#6e6;border:1px solid #031;pointer-events:auto;' +
      'cursor:' + pos + '-resize;';
    if (pos.includes('n')) h.style.top    = (-KHSZ/2) + 'px';
    if (pos.includes('s')) h.style.bottom = (-KHSZ/2) + 'px';
    if (pos.includes('w')) h.style.left   = (-KHSZ/2) + 'px';
    if (pos.includes('e')) h.style.right  = (-KHSZ/2) + 'px';
    kenFromBox.appendChild(h);
    kenFromHandles[pos] = h;
  });

  // (dev1093) ── Detail area ───────────────────────────────────────────────
  // The box Clarity/Sharpen are confined to. A child of `rect` like the zoom
  // box, so it tilts with the crop and its geometry stays in fractions OF THE
  // CROP. Cyan, not amber, so it is never mistaken for the zoom box.
  // (dev1103) Any four-sided shape, not just a rectangle: an SVG polygon over
  // the whole rect (only the polygon itself takes the pointer), a square handle
  // on each corner that moves on its own, and a round one mid-edge that moves
  // that whole side.
  const areaBox = document.createElement('div');
  areaBox.style.cssText =
    'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;display:none;';
  rect.appendChild(areaBox);
  const areaSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  areaSvg.setAttribute('viewBox', '0 0 100 100');
  areaSvg.setAttribute('preserveAspectRatio', 'none');
  areaSvg.style.cssText =
    'position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;pointer-events:none;';
  const areaPoly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
  areaPoly.setAttribute('fill', 'rgba(85,204,255,0.05)');
  areaPoly.setAttribute('fill-rule', 'evenodd');     // = the proxy's crossing count
  areaPoly.setAttribute('stroke', '#5cf');
  areaPoly.setAttribute('stroke-width', '2');
  areaPoly.setAttribute('stroke-dasharray', '7 5');
  areaPoly.setAttribute('vector-effect', 'non-scaling-stroke');
  areaPoly.style.cssText = 'pointer-events:visiblePainted;cursor:move;';
  areaSvg.appendChild(areaPoly);
  areaBox.appendChild(areaSvg);
  const areaTag = document.createElement('div');     // label + ✕, rides the top corner
  areaTag.style.cssText =
    'position:absolute;display:flex;gap:4px;pointer-events:none;white-space:nowrap;' +
    'transform:translate(' + KHSZ + 'px,' + Math.round(KHSZ / 2) + 'px);';
  areaBox.appendChild(areaTag);
  const areaLbl = document.createElement('div');
  areaLbl.textContent = '✦ Clarity / Sharpen area';
  areaLbl.style.cssText =
    'background:rgba(0,0,0,0.62);color:#5cf;' +
    'padding:1px 6px;border-radius:3px;font:11px ui-monospace,Consolas,monospace;';
  areaTag.appendChild(areaLbl);
  const areaX = document.createElement('div');
  areaX.textContent = '✕';
  areaX.title = 'Remove the area — Clarity/Sharpen go back to the whole picture';
  areaX.style.cssText =
    'background:rgba(0,0,0,0.62);color:#5cf;' +
    'padding:0 6px;border-radius:3px;font:12px ui-monospace,Consolas,monospace;' +
    'cursor:pointer;pointer-events:auto;';
  areaTag.appendChild(areaX);
  const areaCorners = [], areaEdges = [];
  for (let i = 0; i < 4; i++) {
    const h = document.createElement('div');
    h.title = 'Drag this corner anywhere';
    h.style.cssText =
      'position:absolute;width:' + KHSZ + 'px;height:' + KHSZ + 'px;' +
      'margin:' + (-KHSZ/2) + 'px 0 0 ' + (-KHSZ/2) + 'px;box-sizing:border-box;' +
      'background:#5cf;border:1px solid #024;pointer-events:auto;cursor:crosshair;';
    areaBox.appendChild(h);
    areaCorners.push(h);
    const m = document.createElement('div');
    const MS = Math.max(6, KHSZ - 2);
    m.title = 'Drag to move this whole side';
    m.style.cssText =
      'position:absolute;width:' + MS + 'px;height:' + MS + 'px;' +
      'margin:' + (-MS/2) + 'px 0 0 ' + (-MS/2) + 'px;box-sizing:border-box;border-radius:50%;' +
      'background:rgba(85,204,255,0.55);border:1px solid #024;pointer-events:auto;cursor:move;';
    areaBox.appendChild(m);
    areaEdges.push(m);
  }

  // (dev0724) ── Text layer ────────────────────────────────────────────────
  // A child of `rect` like the zoom box, so the boxes tilt with the crop —
  // which is right, because the render straightens the picture and leaves the
  // caption level, and a tilted preview is the only honest way to show that.
  const textLayer = document.createElement('div');
  textLayer.style.cssText = 'position:absolute;inset:0;pointer-events:none;';
  rect.appendChild(textLayer);

  // (dev1086) ── Arrow layer ───────────────────────────────────────────────
  // Over the captions — the render lays arrows over them too, and an arrow
  // pointing at a caption must still be grabbable — and, like them, a child of
  // `rect`, so it tilts with the crop. The SVG draws; the HTML layer above it
  // carries the round end grips, the ✕ and the ⏱ badge.
  const arrowSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  arrowSvg.setAttribute('preserveAspectRatio', 'none');
  arrowSvg.style.cssText =
    'position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;pointer-events:none;';
  rect.appendChild(arrowSvg);
  const arrowUi = document.createElement('div');
  arrowUi.style.cssText = 'position:absolute;inset:0;pointer-events:none;';
  rect.appendChild(arrowUi);

  // (dev0777) ── Track ghosts ─────────────────────────────────────────────────
  // Where the window sits at each stamped keyframe, plus the path its centre
  // takes. A child of the CONTAINER, not of `rect` — these are positions in the
  // frame, so they must not move when the live rect does. Inserted before the
  // rect so the thing being dragged stays on top of its own history.
  const trackLayer = document.createElement('div');
  trackLayer.style.cssText = 'position:absolute;inset:0;pointer-events:none;display:none;';
  const trackSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  trackSvg.setAttribute('width', '100%');
  trackSvg.setAttribute('height', '100%');
  trackSvg.style.cssText = 'position:absolute;inset:0;overflow:visible;pointer-events:none;';
  const trackPath = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  trackPath.setAttribute('fill', 'none');
  trackPath.setAttribute('stroke', '#7fffa8');
  trackPath.setAttribute('stroke-width', '2');
  trackPath.setAttribute('stroke-dasharray', '5 4');
  trackSvg.appendChild(trackPath);
  trackLayer.appendChild(trackSvg);
  c.insertBefore(trackLayer, rect);
  // Declared with the layer rather than beside paintTrack: paint() is hoisted
  // and calls paintTrack, so a const further down the file would be in its
  // temporal dead zone if anything ever paints earlier than it does today.
  const trackGhosts = [];

  // (dev0908) ── Pan surface for the magnifier ────────────────────────────────
  // Only in the way once the picture is actually magnified (display:none at 1x,
  // so every gesture that worked before still lands where it did). It is the
  // BOTTOM child of the container, so the crop box, its handles and the toolbar
  // all sit above it and keep their own drags. It can safely run to the bottom
  // edge because the native <video> controls are taken off while magnified —
  // they are part of the element being scaled, so at 4x they would be a giant
  // control bar sliding off the screen. The V toolbar underneath still has the
  // timeline, the transport and the A/B marks.
  const panCatch = document.createElement('div');
  panCatch.style.cssText =
    'position:absolute;inset:0;display:none;' +
    'pointer-events:auto;cursor:grab;touch-action:none;';
  c.insertBefore(panCatch, c.firstChild);

  const state = {
    imageMode,                        // (dev0744) still, not clip
    // (dev0745) Image mode only: 'still' | 'mp4' | 'gif'. Anything but 'still'
    // turns the picture into a clip of durSec seconds — the zoom box (Z) is
    // what makes it move, and without one it is simply held.
    motion: { format: 'still', durSec: 3 },
    // (dev0960) A PICTURE opens WHOLE and unconstrained; a clip keeps the 30%
    // 16:9 box. The clip is usually headed for a grid cell, where the locked
    // pair is the right answer — a photograph is not. It is being cut to
    // whatever the subject is, so a ratio lock is something to fight, and a
    // small box in the middle is never the crop you wanted either. Full frame
    // + free ratio makes the gesture the obvious one: drag a corner to put
    // that corner where you want it, drag the opposite one, and the two drags
    // ARE the outline. T still locks 16:9 / 9:16 for anything headed for G.
    aspect: imageMode ? _vpEffAspect(vid.videoWidth || 16, vid.videoHeight || 9) : 'L',
    crf: 26, slow: false,
    // (dev0957) A STILL defaults to its own pixels, a clip still to 1080p. The
    // video ladder's default was doing real damage on a photograph: a 1200×674
    // box out of a big source came up "⚠ 1.60× enlarged", i.e. ffmpeg would
    // invent two pixels in three on the way to 1920×1080. It also blocks the
    // lossless jpegtran route outright, which requires resHeight 'source'
    // (_vpImgLossless) — so the tool's own headline feature was off by default.
    resHeight: imageMode ? 'source' : 1080, angle: 0,
    // (dev0790) Free ratio: the sides and corners drag independently and the box
    // keeps whatever shape it is pulled to. (dev0960) On from the start for a
    // still — see the aspect note above.
    freeRatio: imageMode,
    audio: false,                     // (dev0719) rendered clip is silent unless asked
    deshake: 'off',                   // (dev0789) off | light | medium | strong
    descreen: 'off',                  // (dev1033) off | light | medium | heavy
    speed: 1,                         // (dev0869) signed render speed, -20..20 (negative = reverse)
    outFps: 0,                        // (dev1110) output frame rate; 0 = as shot
    vcodec: 'h264',                   // (dev0871) h264 | h265; (dev1110) h264amf = GPU
    loop: 'off',                      // (dev0871) off | fwd | boom
    texts: [],                        // (dev0724) burned-in captions, see addText
    arrows: [],                       // (dev1086) burned-in arrows, see addArrow
    // (dev1093) Where Clarity/Sharpen apply: null = the whole picture, else
    // {x,y,w,h} as fractions OF THE CROP RECT (like the zoom box), drawn with
    // the colour panel's ▭ chip. Per crop session; the grade itself is sticky,
    // a box drawn round one clip's subject is not.
    detailArea: null,
    // (dev0720) `on` = armed; frac is inside the CROP rect (fw === fh, since a
    // same-aspect box inside a box has equal fractions on both axes); atSec is
    // the playhead when the box was last placed — where the zoom finishes.
    // (dev0919) fromSec is where the move BEGINS: absolute video seconds like
    // atSec (and like the track's keys), rebased onto A→B at save so moving a
    // mark re-cuts the move instead of invalidating it. null = begin at A,
    // which is what every Ken Burns did before this.
    ken: { on: false, frac: { x: 0.2, y: 0.2, w: 0.6, h: 0.6 }, atSec: 0, fromSec: null,
           from: null },   // (dev1104) start box {x,y,w,h}, or null = the whole crop
    // (dev0777) The rect may outgrow the source frame; the surplus renders as
    // symmetric black bars. Off by default — every existing gesture is unchanged
    // until the rect is actually bigger than the picture.
    bleed: false,
    // (dev0777) A crop window that moves. `keys` are [{t, x, y}] with t in
    // ABSOLUTE video seconds (clip-relative conversion happens at save, so the
    // track survives moving A and B) and x/y as source-frame fractions, the same
    // units frac.x/y use. Size is fixed for the whole track — crop's w/h are
    // configure-time constants in ffmpeg — so the handles lock once armed.
    track: { on: false, keys: [], ease: 'linear' },
    // (dev0908) How the picture is being LOOKED at — magnification and the pan
    // that goes with it. Purely a viewing transform: nothing here reaches the
    // render, and every crop number stays in source fractions, so a box drawn
    // at 4x cuts exactly the pixels it did at 1x. z is the scale, tx/ty the
    // screen-pixel offset of the magnified frame from the host's centre.
    view: { z: 1, tx: 0, ty: 0 },
    frac: imageMode ? _vpCropFracFull() : _vpCropFracForAspect('L', vid),
    el: { container: c, rect, bar, handles, knob, grid, kenBox, textLayer, trackLayer, panCatch }
  };

  // (dev0908) ── The magnifier ───────────────────────────────────────────────
  // A crop is a decision about detail, and until now it had to be made on a
  // picture shrunk to fit the screen — a 4k frame in a 1200px window is a third
  // of its own size, which is far too small to tell a sharp subject from a soft
  // one. The magnifier scales the <video> itself and pans it; the overlay's
  // screen↔source arithmetic all runs through viewRect(), so the crop box, the
  // zoom box, the track ghosts and the captions ride along with the picture and
  // keep meaning exactly the same source pixels.
  //
  // Why on `vid` and not on `host` (which is where V's own hold-zoom puts it):
  // a transform on host makes it a stacking context, and this overlay's z:55
  // then falls BEHIND the swipe-catcher's z:50 in the layer above.
  const zoomSel = bar.querySelector('#vp-crop-zoom');
  const VP_VIEW_STEPS = [1, 2, 3, 4, 6, 8];

  // The on-screen rect of the video frame WITH the magnifier applied. Same
  // shape as _vpCropRenderRect's return (which stays the plain contain-fit —
  // the screen recorder's region maths reads that one and wants it unzoomed).
  function viewRect() {
    const r = _vpCropRenderRect(host, vid);
    const v = state.view;
    if (v.z === 1 && !v.tx && !v.ty) return r;
    const rw = r.rw * v.z, rh = r.rh * v.z;
    return { rx: (host.clientWidth  - rw) / 2 + v.tx,
             ry: (host.clientHeight - rh) / 2 + v.ty,
             rw, rh, VW: r.VW, VH: r.VH };
  }

  // Pan can never open a gap: the clamp is exactly the overhang the magnified
  // frame has on each axis, so at 1x (and on an axis that still fits) it pins
  // to 0 and the picture stays centred where it has always been.
  function clampPan() {
    const r = _vpCropRenderRect(host, vid);
    const v = state.view;
    const mx = Math.max(0, (r.rw * v.z - host.clientWidth)  / 2);
    const my = Math.max(0, (r.rh * v.z - host.clientHeight) / 2);
    v.tx = Math.max(-mx, Math.min(mx, v.tx));
    v.ty = Math.max(-my, Math.min(my, v.ty));
  }

  function applyView() {
    const v = state.view;
    clampPan();
    if (!imageMode && vid && vid.style) {
      vid.style.transformOrigin = 'center center';
      vid.style.transform = (v.z === 1 && !v.tx && !v.ty)
        ? '' : ('translate(' + v.tx + 'px,' + v.ty + 'px) scale(' + v.z + ')');
      // The native controls are part of the element being scaled — at 4x they
      // become a huge bar half off the screen. Off while magnified; the V
      // toolbar below the host keeps the timeline and the transport.
      if (state._ctrls0 === undefined) state._ctrls0 = !!vid.controls;
      vid.controls = (v.z === 1) ? state._ctrls0 : false;
    }
    panCatch.style.display = (v.z > 1) ? '' : 'none';
    if (zoomSel && zoomSel.value !== String(v.z)) zoomSel.value = String(v.z);
    paint();
  }

  // Magnify about the CROP BOX's centre, not the screen's: the box is the thing
  // being judged, so it has to stay where the eye already is. Everything past
  // that is the clamp's problem.
  function setZoom(z) {
    if (imageMode) return;
    const nz = Math.max(1, Math.min(8, +z || 1));
    const v = state.view;
    if (nz === v.z) return;
    const before = viewRect();
    const px = state.frac.x + state.frac.w / 2;
    const py = state.frac.y + state.frac.h / 2;
    const sx = before.rx + px * before.rw;
    const sy = before.ry + py * before.rh;
    const r = _vpCropRenderRect(host, vid);
    v.z = nz;
    v.tx = sx - (host.clientWidth  - r.rw * nz) / 2 - px * r.rw * nz;
    v.ty = sy - (host.clientHeight - r.rh * nz) / 2 - py * r.rh * nz;
    applyView();
    if (typeof toast === 'function') {
      toast(nz === 1
        ? '🔍 1x — whole frame'
        : '🔍 ' + nz + 'x — drag off the box to pan · 0 back to 1x', 1500);
    }
  }

  // dir > 0 in, dir < 0 out, dir === 0 straight back to 1x.
  function stepZoom(dir) {
    if (imageMode) return;
    if (!dir) { setZoom(1); return; }
    const i = VP_VIEW_STEPS.indexOf(state.view.z);
    const j = (i < 0) ? 0 : Math.max(0, Math.min(VP_VIEW_STEPS.length - 1, i + (dir > 0 ? 1 : -1)));
    setZoom(VP_VIEW_STEPS[j]);
  }

  // Put the picture back the way it was found. Called when the overlay closes
  // and when the player is torn down — a transform left on a <video> the
  // slideshow reuses would magnify the next clip too.
  function resetView() {
    state.view.z = 1; state.view.tx = 0; state.view.ty = 0;
    if (!imageMode && vid && vid.style) {
      vid.style.transform = '';
      if (state._ctrls0 !== undefined) vid.controls = state._ctrls0;
    }
    panCatch.style.display = 'none';
    if (zoomSel) zoomSel.value = '1';
  }

  if (zoomSel) {
    zoomSel.addEventListener('change', () => setZoom(+zoomSel.value || 1));
    zoomSel.addEventListener('wheel', e => {
      e.preventDefault(); e.stopPropagation();
      stepZoom(e.deltaY < 0 ? 1 : -1);
    }, { passive: false });
  }

  // Drag the picture under the box; wheel steps the magnification; a
  // double-click anywhere out there goes back to the whole frame.
  let panDrag = null;
  panCatch.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    panDrag = { sx: e.clientX, sy: e.clientY, tx: state.view.tx, ty: state.view.ty };
    try { panCatch.setPointerCapture(e.pointerId); } catch (_) {}
    panCatch.style.cursor = 'grabbing';
  });
  panCatch.addEventListener('pointermove', e => {
    if (!panDrag) return;
    e.preventDefault(); e.stopPropagation();
    state.view.tx = panDrag.tx + (e.clientX - panDrag.sx);
    state.view.ty = panDrag.ty + (e.clientY - panDrag.sy);
    applyView();
  });
  const panEnd = e => {
    if (!panDrag) return;
    try { panCatch.releasePointerCapture(e.pointerId); } catch (_) {}
    panDrag = null; panCatch.style.cursor = 'grab';
  };
  panCatch.addEventListener('pointerup', panEnd);
  panCatch.addEventListener('pointercancel', panEnd);
  panCatch.addEventListener('wheel', e => {
    e.preventDefault(); e.stopPropagation();
    stepZoom(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });
  panCatch.addEventListener('dblclick', e => {
    e.preventDefault(); e.stopPropagation();
    setZoom(1);
  });
  panCatch.addEventListener('contextmenu', e => e.stopPropagation());

  // (dev0318) Rotation helpers. Declared before paint() (which calls
  // updateAngleUI) and before the drag handlers below. setAngle is the single
  // entry point (knob, toolbar grip, wheel, Z/X) — clamps, snaps a 0° detent,
  // quantizes to 0.1°, repaints.
  const rotGrip = bar.querySelector('#vp-crop-rot');
  let _gridTimer = null;
  function showGrid() { if (_gridTimer) { clearTimeout(_gridTimer); _gridTimer = null; } grid.style.opacity = '0.55'; }
  function hideGridSoon() { if (_gridTimer) clearTimeout(_gridTimer); _gridTimer = setTimeout(function () { grid.style.opacity = '0'; _gridTimer = null; }, 600); }
  function updateAngleUI() { if (rotGrip) rotGrip.textContent = '⟲ ' + state.angle.toFixed(1) + '°'; }
  function setAngle(deg) {
    let a = Math.max(-15, Math.min(15, deg));
    if (Math.abs(a) < 0.25) a = 0;          // detent at level
    state.angle = Math.round(a * 10) / 10;  // 0.1° resolution
    paint();
  }

  function paint() {
    const r = viewRect();
    // (dev1091) The colour tool's Clarity/Sharpen preview radius follows the
    // rect's displayed size; this is the one place every drag step passes.
    if (typeof window.vpColorGeom === 'function') window.vpColorGeom();
    const rl = r.rx + state.frac.x * r.rw;
    const rt = r.ry + state.frac.y * r.rh;
    const rw = state.frac.w * r.rw;
    rect.style.left   = rl + 'px';
    rect.style.top    = rt + 'px';
    rect.style.width  = rw + 'px';
    rect.style.height = (state.frac.h * r.rh) + 'px';
    // (dev0318) Tilt the rect; its mask, handles, knob and grid rotate with it.
    rect.style.transform = state.angle ? ('rotate(' + state.angle + 'deg)') : '';
    // (dev0320) Control bar hugs the top of the crop window, centered on it. It's
    // a container child so it stays LEVEL under tilt; clamp horizontally so the
    // Crop button can't run off-screen.
    const bwHalf = (bar.offsetWidth || 0) / 2;
    const bx = Math.max(bwHalf + 4, Math.min(host.clientWidth - bwHalf - 4, rl + rw / 2));
    bar.style.left = bx + 'px';
    // (dev0719) Measured height, so a wrapped two-line bar clears the rect's top
    // edge instead of sitting on it.
    const bh = bar.offsetHeight || 30;
    // (dev0908) ALWAYS above the box — pinned to the top of the frame when there
    // isn't room, never dropped inside it. dev0320 flipped it to just inside the
    // rect near the screen top, which laid the toolbar over the one strip of
    // picture the top edge is about — and a box pushed up there is usually up
    // there BECAUSE of what is along that edge.
    bar.style.top  = Math.max(2, rt - bh - 4) + 'px';
    // (dev0293/dev0318) W×H label in source px (what ffmpeg crops) plus the tilt
    // angle. Counter-rotate so the text stays upright; turn amber when a tilted
    // corner leaves the source frame (ffmpeg will black-fill that wedge on save).
    if (r.VW > 0 && r.VH > 0) {
      const even = n => Math.max(2, Math.floor(n / 2) * 2);
      // (dev0778) Measure what will RENDER — the rect clipped to the frame —
      // so a rect reaching past the edge reads out its true output size and
      // shape rather than the size of the box being dragged.
      const ef = _vpEffFrac(state);
      const sw = even(ef.w * r.VW);
      const sh = even(ef.h * r.VH);
      // (dev0717) Second amber trigger: the rect is smaller than the chosen
      // output resolution, so the proxy's scale filter would ENLARGE it — no
      // new detail, just bigger pixels and a fatter file. Live while dragging
      // so the rect can be grown before committing to an encode.
      const up = _vpCropUpscaleFactor(state, sw, sh);
      // (dev0921) …and the text of that warning now goes to the far-left bar
      // chip rather than into the middle of the picture. The label keeps the
      // amber — its numbers are still the ones being called too small — but
      // the sentence, and the factor, are up on the toolbar.
      const upBad = (up > 1.005);
      const warnChip = bar.querySelector('#vp-crop-warn');
      if (warnChip) {
        warnChip.style.display = upBad ? '' : 'none';
        // (dev0921) Name the zoom when the zoom is what set the factor: with a
        // Ken Burns move armed the crop rect can be plenty big and the warning
        // still stand, because the move ENDS inside it.
        if (upBad) {
          warnChip.textContent = '⚠ ' + up.toFixed(2) + '× enlarged' +
            ((state.ken && state.ken.on) ? ' (zoom)' : '');
        }
      }
      // (dev0778) While the rect is reaching past the edge, the shape of the
      // output is the thing being chosen — so name it. The dial runs from the
      // locked ratio at frame width to the source's own shape at full reach.
      const arTxt = (state.bleed && (state.frac.w > 1.001 || state.frac.h > 1.001))
        ? ('  ·  ' + _vpAspectLabel(sw, sh)) : '';
      dimLbl.textContent = sw + ' × ' + sh +
        (state.angle ? ('  ·  ' + state.angle.toFixed(1) + '°') : '') + arTxt;
      dimLbl.style.transform = 'translateX(-50%) rotate(' + (-state.angle) + 'deg)';
      dimLbl.style.color =
        (upBad || (state.angle && _vpCropTiltOOB(state, r.VW, r.VH))) ? '#fb3' : '#dfe6f0';
      // (dev0957) The resolution options describe THIS box, so they move with it.
      paintResOptions(sw, sh);
    }
    updateAngleUI();
    paintImgRot();     // (dev0959) picture and rect turn together
    paintTurnChip();
    paintEngine();     // (dev0744) tilt or res may have just cost us lossless
    paintKen();
    paintTrack();      // (dev0777) ghosts sit in frame coords — repaint on resize
    paintTexts();
    paintArrows();     // (dev1086) drawn in screen px, so a resize redraws them
  }

  // (dev0957) On a still, "1080p / 720p" is the wrong language. Those rungs
  // describe a video delivery ladder; what a photograph is about is the pixel
  // size it lands at, and the rung NAMES a number the crop may not contain —
  // which is how a 1200×674 box came to be pointed at a 1920×1080 output. So
  // in image mode each option says what it would actually produce for the box
  // as it stands, and marks with ↑ the ones that would invent pixels.
  //
  // resHeight is the SHORT side (see _vpCropUpscaleFactor): the proxy scales
  // height for landscape (`scale=-2:H`) and width for portrait (`scale=H:-2`),
  // so which dimension the rung sets depends on the shape of the CROP, not of
  // the source. Guarded by a signature because paint() runs on every drag frame
  // and this is six DOM writes.
  let _resOptSig = '';
  function paintResOptions(sw, sh) {
    if (!imageMode) return;
    const sel = bar.querySelector('#vp-crop-res');
    if (!sel || !sw || !sh) return;
    const sig = sw + 'x' + sh;
    if (sig === _resOptSig) return;
    _resOptSig = sig;
    const even = n => Math.max(2, Math.floor(n / 2) * 2);
    const portrait = (sw < sh);
    const srcShort = portrait ? sw : sh;
    for (const o of sel.options) {
      if (o.value === 'source') { o.textContent = sw + ' × ' + sh + '  (same)'; continue; }
      const R = +o.value;
      if (!R) continue;
      const ow = portrait ? R : even(Math.round(sw / sh * R));
      const oh = portrait ? even(Math.round(sh / sw * R)) : R;
      o.textContent = ow + ' × ' + oh + ((R > srcShort) ? '  ↑' : '');
    }
  }

  // (dev0959) Lay the <img> out so that what is on screen matches the rotated
  // geometry everything else is now using. The picture is drawn UNROTATED at
  // the swapped size and then turned: a (rh × rw) box given a quarter turn has
  // an (rw × rh) bounding box, which is precisely the rect _vpCropRenderRect
  // just computed from the swapped dimensions. So the rect and the picture
  // agree by construction rather than by a fudge factor.
  //
  // Explicit left/top/width/height with object-fit:fill, NOT the inset:0 +
  // contain the host starts with: contain would re-letterbox inside the box
  // and slide the picture a pixel or two out from under the crop rect. The
  // aspect of dw × dh already equals the picture's own, so fill does not
  // stretch anything.
  function paintImgRot() {
    if (!imageMode || !_vpImgRotAllowed()) return;
    const img = vid && vid._img;
    if (!img) return;
    const rot = _vpImgRotNow();
    const r = _vpCropRenderRect(host, vid);
    const dw = _vpImgRot90(rot) ? r.rh : r.rw;
    const dh = _vpImgRot90(rot) ? r.rw : r.rh;
    const st = img.style;
    st.position = 'absolute';
    st.left   = (r.rx + r.rw / 2 - dw / 2) + 'px';
    st.top    = (r.ry + r.rh / 2 - dh / 2) + 'px';
    st.right  = 'auto';
    st.bottom = 'auto';
    st.width  = dw + 'px';
    st.height = dh + 'px';
    st.objectFit = 'fill';
    st.transformOrigin = '50% 50%';
    st.transform = rot ? ('rotate(' + rot + 'deg)') : '';
  }

  function paintTurnChip() {
    const chip = bar.querySelector('#vp-crop-turn');
    if (!chip || !imageMode || !_vpImgRotAllowed()) return;
    const rot = _vpImgRotNow();
    chip.textContent = '⟳ ' + rot + '°';
    chip.style.background = rot ? '#2a5d9a' : '#234';
    chip.style.color      = rot ? '#fff' : '#dfe6f0';
  }

  // (dev0744) Say which engine the next save will use, and why. Repainted from
  // paint(), so tilting the rect or changing the resolution flips it live —
  // the point being that the cost of losing lossless is visible BEFORE the
  // render, not discovered in the filename afterwards.
  function paintEngine() {
    if (!imageMode) return;
    const chip = bar.querySelector('#vp-crop-engine');
    if (chip) {
      const v = _vpImgLossless(state, row);
      chip.textContent = v.ok ? '⧉ lossless' : ('↻ re-encode · ' + v.why);
      chip.style.background = v.ok ? '#1d5c3a' : '#5c4a1d';
      chip.style.color = '#eaf3ea';
    }
    // (dev0745) The motion chip and its duration, which only exists once the
    // picture is going to move.
    const mo = bar.querySelector('#vp-crop-motion');
    const du = bar.querySelector('#vp-crop-dur');
    const isStill = state.motion.format === 'still';
    if (mo) {
      mo.textContent = isStill ? '🖼 still'
                     : (state.motion.format === 'gif' ? '🎞 gif' : '🎬 mp4');
      mo.style.background = isStill ? '#234' : '#2a5d9a';
      mo.style.color      = isStill ? '#dfe6f0' : '#fff';
    }
    if (du) du.style.display = isStill ? 'none' : '';
  }

  // (dev0720) Place + label the Ken Burns box. Geometry is in % of `rect`, so
  // this only has to run when the box itself changes — or when the tilt does,
  // since the label counter-rotates to stay upright (same trick as dimLbl).
  function paintKen() {
    const k = state.ken;
    _vpKenCardPaint();   // (dev1080) the Z card's live half, if it is up
    kenBox.style.display = k.on ? '' : 'none';
    // (dev1104) …and the start box, when there is one.
    const fb = k.on && k.from;
    kenFromBox.style.display = fb ? '' : 'none';
    if (fb) {
      kenFromBox.style.left   = (fb.x * 100) + '%';
      kenFromBox.style.top    = (fb.y * 100) + '%';
      kenFromBox.style.width  = (fb.w * 100) + '%';
      kenFromBox.style.height = (fb.h * 100) + '%';
      kenFromLbl.textContent = '▶ ' + (1 / fb.w).toFixed(2) + '× · the move starts here' +
        ((!imageMode && k.fromSec != null) ? ' · ' + k.fromSec.toFixed(1) + 's' : '');
      kenFromLbl.style.transform = 'translateX(-50%) rotate(' + (-state.angle) + 'deg)';
    }
    if (!k.on) return;
    kenBox.style.left   = (k.frac.x * 100) + '%';
    kenBox.style.top    = (k.frac.y * 100) + '%';
    kenBox.style.width  = (k.frac.w * 100) + '%';
    kenBox.style.height = (k.frac.h * 100) + '%';
    // (dev0745) A still has no playhead for the move to land on — it lands at
    // the end of the clip, so the label says the zoom and leaves time out of it.
    // (dev0919) …and when it STARTS, once a marker has been set: the wait is
    // invisible on the picture (nothing moves during it), so the label is the
    // only place it can be seen without pressing play.
    kenLbl.textContent = imageMode
      ? ('🎬 ' + (1 / k.frac.w).toFixed(2) + '× · the move ends here')
      : ('🎬 ' + (1 / k.frac.w).toFixed(2) + '× · ' +
         (k.fromSec == null ? '' : 'starts ' + k.fromSec.toFixed(1) + 's → ') +
         'lands ' + k.atSec.toFixed(1) + 's');
    kenLbl.style.transform = 'translateX(-50%) rotate(' + (-state.angle) + 'deg)';
    // The same two times as lines on the player's timeline — see
    // _vpUpdateABLines, which draws them beside A and B.
    if (!imageMode) _vpUpdateABLines();
  }

  // (dev0777) Draw the stamped keyframes and the path between their centres.
  // Ghosts are rebuilt wholesale — there are at most a handful and they change
  // only when a key is stamped or the host resizes, so nothing is gained by
  // diffing them. Green is where the move starts, red where it ends.
  function paintTrack() {
    const tr = state.track;
    const keys = tr.keys;
    trackLayer.style.display = (tr.on && keys.length) ? '' : 'none';
    // Handles lock while a track is armed: the window's SIZE has to hold still
    // for the whole move, because ffmpeg's crop takes constant w/h. Say so in
    // the cursor as well as in the toast the attempted drag produces.
    const locked = !!(tr.on && keys.length);
    Object.entries(handles).forEach(([pos, h]) => {
      h.style.opacity = locked ? '0.35' : '';
      h.style.cursor  = locked ? 'not-allowed' : (pos + '-resize');
    });
    if (!tr.on || !keys.length) return;
    const r = viewRect();
    while (trackGhosts.length > keys.length) trackLayer.removeChild(trackGhosts.pop());
    while (trackGhosts.length < keys.length) {
      const g = document.createElement('div');
      g.style.cssText = 'position:absolute;box-sizing:border-box;border:2px dashed;' +
                        'pointer-events:none;border-radius:2px;';
      const lb = document.createElement('div');
      lb.style.cssText =
        'position:absolute;left:0;top:-17px;padding:0 5px;border-radius:3px;' +
        'background:rgba(0,0,0,0.66);font:11px ui-monospace,Consolas,monospace;' +
        'white-space:nowrap;';
      g.appendChild(lb);
      trackLayer.appendChild(g);
      trackGhosts.push(g);
    }
    const pts = [];
    keys.forEach((k, i) => {
      const g = trackGhosts[i], lb = g.firstChild;
      const gx = r.rx + k.x * r.rw, gy = r.ry + k.y * r.rh;
      const gw = state.frac.w * r.rw, gh = state.frac.h * r.rh;
      g.style.left = gx + 'px';  g.style.top    = gy + 'px';
      g.style.width = gw + 'px'; g.style.height = gh + 'px';
      // First key green, last red, anything between amber — so the direction of
      // travel reads off the picture without counting labels.
      const col = (i === 0) ? '#7fffa8' : (i === keys.length - 1 ? '#ff8a8a' : '#ffd24a');
      g.style.borderColor = col;
      lb.style.color = col;
      lb.textContent = (i + 1) + ' · ' + k.t.toFixed(1) + 's';
      pts.push((gx + gw / 2).toFixed(1) + ',' + (gy + gh / 2).toFixed(1));
    });
    trackPath.setAttribute('points', pts.join(' '));
  }

  // Follow the track during playback so the framing can be judged before the
  // encode. Same interpolator the payload is built from, so what plays here is
  // what renders. Suspended while dragging — the pointer wins over the clock.
  let trackRaf = null;
  function trackTick() {
    trackRaf = state.track.on ? requestAnimationFrame(trackTick) : null;
    if (!state.track.on || state.track.keys.length < 2 || drag) return;
    if (!vid || vid.paused || vid.seeking) return;
    const p = _vpTrackAt(state.track, vid.currentTime);
    if (!p) return;
    if (Math.abs(p.x - state.frac.x) < 1e-5 && Math.abs(p.y - state.frac.y) < 1e-5) return;
    state.frac.x = p.x; state.frac.y = p.y;
    paint();
  }
  function trackStartRaf() { if (!trackRaf && state.track.on) trackRaf = requestAnimationFrame(trackTick); }
  // Scrubbing and frame-stepping move the playhead without playing, so the
  // preview has to be nudged from the seek as well as from the rAF loop.
  function trackSeekSync() {
    if (!state.track.on || state.track.keys.length < 2 || drag) return;
    const p = _vpTrackAt(state.track, vid.currentTime);
    if (!p) return;
    state.frac.x = p.x; state.frac.y = p.y;
    paint();
  }

  // (dev0724) ── Text boxes ──────────────────────────────────────────────────
  // One box = one drawtext at render. The <textarea> is the preview AND the
  // editor: it wraps exactly as the burned-in text will, and it makes core.js's
  // "is a field focused?" test true, so every global letter hotkey stands down
  // while it has focus without a single extra guard.
  let editing = null;              // the box currently taking keystrokes

  // (dev0873) The dashes round a box. Amber for a stopwatch, green for words,
  // brighter while it is the box being worked on — one function so the three
  // places that paint an outline cannot disagree about which box is which.
  function textBorderCss(t, live) {
    if (t.clock) return live ? 'rgba(255,210,74,1)' : 'rgba(255,210,74,0.85)';
    return live ? 'rgba(150,255,200,1)' : 'rgba(120,230,170,0.85)';
  }

  // Point a box at the clock, or take it off it. The digits it shows are
  // written by syncTextWindow from the playhead; the <textarea> stays read-only
  // for as long as it is a clock, because there is nothing in it to type.
  function textSetClock(t) {
    if (t.clock) {
      if (editing === t) endEdit();     // t.clock is already true — endEdit leaves it alone
      t.ta.value = _vpClockStr(_vpNowSec() - _vpClipStartSec(), t.cfrac);
      t.text = t.ta.value;
      t.ta.readOnly = true;
      t.ta.style.pointerEvents = 'none';
    } else if (editing === t) {
      // Coming OFF the clock while the box is still the live one: hand the
      // caret straight back, so the digits can be typed over without having to
      // click away and click in again. They stay as the starting text — they
      // are almost certainly the shape the user wanted.
      t.ta.readOnly = false;
      t.ta.style.pointerEvents = 'auto';
      try { t.ta.focus({ preventScroll: true }); } catch (_) {}
      const n = t.ta.value.length;
      try { t.ta.setSelectionRange(n, n); } catch (_) {}
    }
    t.el.style.borderColor = textBorderCss(t, editing === t);
    t.el.title = t.clock ? 'Stopwatch — ↑ ↓ resize · right-click · w to make it text again' : '';
    growText(t);
    paintTexts();
    if (state.clockTickStart) state.clockTickStart();   // (dev0969)
    paintEngine();                      // a clock is burned-in pixels like any caption
  }

  function paintTexts() {
    const r = viewRect();
    const rectH = Math.max(1, state.frac.h * r.rh);
    state.texts.forEach(t => {
      t.el.style.left  = (t.x * 100) + '%';
      t.el.style.top   = (t.y * 100) + '%';
      t.el.style.width = (t.w * 100) + '%';
      t.ta.style.fontSize = Math.max(5, t.size * rectH) + 'px';
      // (dev0745) Show the opacity, don't just record it — a watermark you
      // cannot see here is a watermark you cannot place.
      t.ta.style.opacity = (t.alpha == null) ? '' : String(t.alpha);
      // (dev0752) …and show that a faded box loses its outline, since that is
      // what the render does. Set to the literal shadow rather than '' — the
      // original came in through cssText, so clearing the property would drop it
      // for good and an opaque caption would never get it back.
      // (dev0753) The fill, and an outline that opposes it.
      const col = _vpTextColor(t.color);
      t.ta.style.color = col.css;
      t.ta.style.textShadow =
        (t.alpha != null && t.alpha < 1) ? 'none' : _vpTextShadow(col.shadow);
      // (dev0750) Same for the face — it is what the box wraps at, so it has to
      // be on screen before the render, not discovered in the file afterwards.
      t.ta.style.fontFamily = _vpTextFont(t.font).css;
      growText(t);
    });
    syncTextWindow();
  }

  // The box hugs its text, so the dashed outline shows the real footprint.
  function growText(t) {
    t.ta.style.height = 'auto';
    t.ta.style.height = Math.max(8, t.ta.scrollHeight) + 'px';
  }

  function updateChip(t) {
    t.chip.textContent = '↑↓ type size · ' + (t.size * 100).toFixed(1) + '% of frame';
  }

  // (dev0725) The amber ⏱ badge under a box that isn't on for the whole clip.
  // Absolute seconds, the same units the timeline shows, so it reads against
  // the playhead; the render turns them into clip-relative enable= times.
  function paintTextMarks(t) {
    const a = t.atStart, b = t.atEnd;
    if (a == null && b == null) { t.tlbl.style.display = 'none'; }
    else {
      t.tlbl.style.display = '';
      t.tlbl.textContent = t.pauseSec
        ? ('⏸ ' + a.toFixed(2) + 's · hold ' + t.pauseSec + 's + ' + VP_TEXT_PAUSE_TAIL + 's')
        : ('⏱ ' + (a == null ? 'clip start' : a.toFixed(2) + 's') +
           ' → ' + (b == null ? 'clip end' : b.toFixed(2) + 's'));
    }
    syncTextWindow();
  }

  // (dev0726) A windowed caption is on screen ONLY between its marks — here as
  // well as in the file. Without this the overlay showed every box at every
  // moment and the window was invisible until the render was already written.
  //
  // `visibility`, not `display`: the box keeps its layout, so growText's
  // scrollHeight still measures, and hidden children can't be clicked either
  // (visibility is inherited, pointer-events:none on the wrapper is not — the
  // grips and ✕ set their own). The box being TYPED IN is always shown; you
  // can't edit what isn't on screen, and the playhead doesn't move while typing.
  function syncTextWindow(now) {
    const t0 = (now == null) ? _vpNowSec() : now;
    // (dev0873) The stopwatch boxes read the playhead here — this already runs
    // on timeupdate and after every scrub and frame-step, which is exactly when
    // a clock has something new to say. Counted from A, so what is on screen is
    // what the render will burn in at that moment of the clip.
    const clipT0 = _vpClipStartSec();
    state.texts.forEach(t => {
      if (!t.clock) return;
      const v = _vpClockStr(t0 - clipT0, t.cfrac);
      if (t.ta.value !== v) { t.ta.value = v; t.text = v; growText(t); }
    });
    state.texts.forEach(t => {
      const on = (editing === t)
              || ((t.atStart == null || t0 >= t.atStart - 0.001)
               && (t.atEnd   == null || t0 <= t.atEnd   + 0.001));
      t.el.style.visibility = on ? '' : 'hidden';
    });
    syncArrowWindow(t0);   // (dev1086) the arrows keep the same clock
  }

  function textBoxFor(el) {
    return state.texts.find(t => t.el === el) || null;
  }

  // Drop a character at the caret (right-click menu arrows). The box is always
  // in edit mode by the time this runs, so selectionStart is real.
  function textInsertAt(t, str) {
    const ta = t.ta;
    const i = (typeof ta.selectionStart === 'number') ? ta.selectionStart : ta.value.length;
    const j = (typeof ta.selectionEnd   === 'number') ? ta.selectionEnd   : i;
    ta.value = ta.value.slice(0, i) + str + ta.value.slice(j);
    t.text = ta.value;
    if (_vpTextFixArrowFace(t)) paintTexts();   // (dev1086) no empty square in the render
    growText(t);
    try { ta.focus({ preventScroll: true }); } catch (_) {}
    const caret = i + str.length;
    try { ta.setSelectionRange(caret, caret); } catch (_) {}
  }

  // opts.silent — build the box but don't open it for typing (the .edit loader
  // restores several at once and opens none of them).
  function addText(opts) {
    opts = opts || {};
    if (state.texts.length >= 12) {
      if (typeof toast === 'function') toast('12 text boxes is the limit', 1800);
      return null;
    }
    const n = state.texts.length;
    // (dev0725) atStart / atEnd — absolute seconds this caption comes and goes,
    // set from the right-click menu. Null = on for the whole clip.
    // (dev0750) `font` — the face this box is set in, id from VP_TEXT_FONTS. A
    // new box opens in whichever one was picked last.
    // (dev0753) `color` — id from VP_TEXT_COLORS, and like the font it opens in
    // whichever one was picked last.
    const t = { x: Math.min(0.60, 0.06 + 0.03 * n), y: Math.min(0.76, 0.06 + 0.11 * n),
                w: 0.55, size: 0.07, text: '', atStart: null, atEnd: null, pauseSec: null,
                clock: false,           // (dev0873) true = a stopwatch, not typed words
                cfrac: false,           // (dev0969) …and that stopwatch counts in hundredths
                font: _vpTextFontDefault(), color: _vpTextColorDefault() };

    const box = document.createElement('div');
    box.className = 'vp-crop-text';
    box.style.cssText =
      'position:absolute;box-sizing:border-box;pointer-events:auto;cursor:move;' +
      'border:1px dashed rgba(120,230,170,0.85);background:rgba(0,0,0,0.10);';

    const ta = document.createElement('textarea');
    ta.className = 'vp-crop-text-input';       // vpKeyHandler's gate — keep in sync
    ta.spellcheck = false;
    ta.readOnly = true;
    ta.rows = 1;
    ta.placeholder = 'type…';
    ta.style.cssText =
      'display:block;box-sizing:border-box;width:100%;margin:0;padding:0;border:0;outline:0;' +
      'background:transparent;resize:none;overflow:hidden;pointer-events:none;' +
      'color:' + _vpTextColor(t.color).css + ';caret-color:#9f9;' +
      'font-family:' + _vpTextFont(t.font).css + ';line-height:' + VP_TEXT_LINE_H + ';' +
      'white-space:pre-wrap;overflow-wrap:break-word;' +
      'text-shadow:' + _vpTextShadow(_vpTextColor(t.color).shadow) + ';';
    ta.addEventListener('input', () => { t.text = ta.value; growText(t); });
    box.appendChild(ta);

    // Side grips set the WRAP width — the one thing the arrows can't do.
    ['l', 'r'].forEach(side => {
      const h = document.createElement('div');
      h.style.cssText =
        'position:absolute;top:0;bottom:0;width:9px;cursor:ew-resize;pointer-events:auto;' +
        'background:rgba(120,230,170,0.28);' + (side === 'l' ? 'left:-5px;' : 'right:-5px;');
      h.addEventListener('pointerdown', e => textStart('tw', side, e, h, t));
      box.appendChild(h);
    });

    const del = document.createElement('div');
    del.textContent = '✕';
    del.title = 'Remove this text box';
    del.style.cssText =
      'position:absolute;top:-10px;right:-10px;width:18px;height:18px;border-radius:50%;' +
      'background:#1a1a2e;color:#f9c;border:1px solid #a67;text-align:center;' +
      'font:11px/16px ui-monospace,Consolas,monospace;cursor:pointer;pointer-events:auto;';
    del.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); });
    del.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); removeText(t); });
    box.appendChild(del);

    const chip = document.createElement('div');
    chip.style.cssText =
      'position:absolute;left:0;top:-17px;background:rgba(0,0,0,0.62);color:#9fb;' +
      'padding:0 5px;border-radius:3px;font:10px ui-monospace,Consolas,monospace;' +
      'pointer-events:none;white-space:nowrap;display:none;';
    box.appendChild(chip);

    // (dev0725) The ⏱ window badge — only there when the caption isn't on for
    // the whole clip. Sits under the box so it can't be mistaken for the text.
    const tlbl = document.createElement('div');
    tlbl.style.cssText =
      'position:absolute;left:0;bottom:-17px;background:rgba(0,0,0,0.62);color:#ffd24a;' +
      'padding:0 5px;border-radius:3px;font:10px ui-monospace,Consolas,monospace;' +
      'pointer-events:none;white-space:nowrap;display:none;';
    box.appendChild(tlbl);

    // A press that doesn't travel is a click = start typing; one that does is a
    // move. Same gesture the zoom box uses, one meaning further.
    box.addEventListener('pointerdown', e => {
      if (editing === t) return;                          // typing — the field owns it
      if (e.target !== box && e.target !== ta) return;     // grips and ✕ have their own
      textStart('tmove', null, e, box, t);
    });

    // (dev0750) The box's own right-click menu, wired HERE rather than on the V
    // screen's content element, where dev0725 put it. A STILL's crop overlay is
    // mounted over the slideshow's <img> — nowhere inside V — so that listener
    // never saw the event, nothing called preventDefault, and right-clicking a
    // caption on a picture raised the browser's native menu instead of ours.
    // On the box it works in both modes; stopping the event is what keeps V's
    // step panel out of the way, since inside a box the click is about the text.
    box.addEventListener('contextmenu', e => {
      e.preventDefault(); e.stopPropagation();
      if (window._vpFSB) {                                // V's step panel stands down
        try { window._vpFSB.cleanup(); } catch (_) {}
        window._vpFSB = null;
      }
      _vpTextCtxMenu(e);
    });

    t.el = box; t.ta = ta; t.chip = chip; t.tlbl = tlbl;
    textLayer.appendChild(box);
    state.texts.push(t);
    paintTexts();
    if (!opts.silent) beginEdit(t);
    return t;
  }

  function removeText(t) {
    if (editing === t) {
      editing = null;
      document.removeEventListener('pointerdown', onDocDown, true);
    }
    const i = state.texts.indexOf(t);
    if (i >= 0) state.texts.splice(i, 1);
    if (t.el && t.el.parentNode) t.el.parentNode.removeChild(t.el);
    paintEngine();   // (dev0745) the last caption leaving can restore lossless
  }

  function beginEdit(t) {
    if (editing === t) return;      // (dev0725) right-click re-entry — already live
    if (editing) endEdit();
    editing = t;
    t.el.style.borderColor = textBorderCss(t, true);
    t.el.style.background  = 'rgba(0,0,0,0.30)';
    t.chip.style.display = '';
    updateChip(t);
    document.addEventListener('pointerdown', onDocDown, true);
    syncTextWindow();               // (dev0726) the box being typed in is always shown
    // (dev0873) A stopwatch is selected, never typed in: it keeps the caret out
    // so the digits can't be edited into something the render won't draw. The
    // arrows still resize it and the right-click menu still owns it.
    if (t.clock) {
      if (typeof toast === 'function') {
        toast('⏱ stopwatch · ↑ ↓ resize · drag to place · right-click for the menu', 2200);
      }
      return;
    }
    t.ta.readOnly = false;
    t.ta.style.pointerEvents = 'auto';
    try { t.ta.focus({ preventScroll: true }); } catch (_) { try { t.ta.focus(); } catch (__) {} }
    const n = t.ta.value.length;
    try { t.ta.setSelectionRange(n, n); } catch (_) {}
    if (typeof toast === 'function') {
      toast('✎ typing — ↑ ↓ resize the type · click outside when done', 2200);
    }
  }

  function endEdit() {
    const t = editing;
    if (!t) return;
    editing = null;
    document.removeEventListener('pointerdown', onDocDown, true);
    t.ta.readOnly = true;
    t.ta.style.pointerEvents = 'none';
    t.el.style.borderColor = textBorderCss(t, false);
    t.el.style.background  = 'rgba(0,0,0,0.10)';
    t.chip.style.display = 'none';
    try { t.ta.blur(); } catch (_) {}
    t.text = t.ta.value;
    // (dev0873) A stopwatch was never typed in, so there is nothing to bank on
    // the saved-text list — and its digits are not "text the user abandoned",
    // so the empty-box rule below must not reach it either.
    if (t.clock) { syncTextWindow(); paintEngine(); return; }
    if (!t.text.trim()) removeText(t);   // an empty box is an abandoned one
    else {
      // (dev1086) A typed or pasted ⬇ / ⬆ needs the face that has it — see
      // _vpTextFixArrowFace.
      if (_vpTextFixArrowFace(t)) paintTexts();
      syncTextWindow();                  // (dev0726) …and it hides again if off-window
      // (dev0745) Finishing a caption is what banks it. Typing is the only way
      // text gets here, so the list can only ever hold things the user wrote.
      _vpTextRemember(t.text);
      paintTextPick();
    }
    paintEngine();   // text present ⇒ no longer a lossless save
  }

  // The first click OUTSIDE the box ends the entry and is swallowed, so it can't
  // also start a crop drag — or land on the backdrop, where V's own click
  // handler would close the player.
  function onDocDown(e) {
    if (!editing) return;
    if (editing.el.contains(e.target)) return;
    // (dev0725) …but the box's own right-click menu is body-mounted, so it is
    // "outside" the box while being entirely about it. Clicking it must not end
    // the entry, or the arrow would land in a box that just lost its caret.
    if (e.target && e.target.closest && e.target.closest('#' + VP_TEXT_MENU_ID)) return;
    e.preventDefault(); e.stopPropagation();
    endEdit();
  }

  function nudgeSize(dir) {
    const t = editing || state.texts[state.texts.length - 1];
    if (!t) return;
    t.size = Math.max(VP_TEXT_MIN_SIZE,
             Math.min(VP_TEXT_MAX_SIZE, +(t.size + dir * VP_TEXT_STEP).toFixed(4)));
    updateChip(t);
    paintTexts();
  }

  function textStart(kind, pos, e, capEl, t) {
    e.preventDefault(); e.stopPropagation();
    if (editing && editing !== t) endEdit();
    const r = viewRect();
    drag = { kind, pos, el: capEl, t, moved: false,
             sx: e.clientX, sy: e.clientY, of: { x: t.x, y: t.y, w: t.w },
             kw: Math.max(1, state.frac.w * r.rw),
             kh: Math.max(1, state.frac.h * r.rh), r };
    try { capEl.setPointerCapture(e.pointerId); } catch (_) {}
  }

  // (dev1086) ── Arrows ──────────────────────────────────────────────────────
  // One arrow = one SVG group here and one PNG overlay at render (see the note
  // on _vpArrowGeom). The selected arrow shows its two round grips — green at
  // the tail, red at the tip, the track's start/end colours — and its ✕; the
  // rest show only themselves, so they can be judged as they will look.
  // Declared above ensureMeta(): paint() reaches paintArrows() the moment the
  // source can be measured, and `selArrow` must exist by then.
  let selArrow = null;

  // The rect's inner size in screen px — the frame the overlay draws in.
  // clientWidth/Height ignore the tilt transform, which is what is wanted:
  // the drawing is in the rect's own axes and the CSS rotation does the rest.
  function arrowWH() {
    const W = rect.clientWidth, H = rect.clientHeight;
    if (W > 0 && H > 0) return { W, H };
    const r = viewRect();
    return { W: Math.max(1, state.frac.w * r.rw), H: Math.max(1, state.frac.h * r.rh) };
  }

  function addArrow() {
    if (state.arrows.length >= VP_ARROW_MAX) {
      if (typeof toast === 'function') toast(VP_ARROW_MAX + ' arrows is the limit', 1800);
      return null;
    }
    if (editing) endEdit();
    const n = state.arrows.length;
    const { W, H } = arrowWH();
    const style = _vpArrowPref(VP_ARROW_STYLE_KEY, VP_ARROW_STYLES, 'block');
    // Each new one a step down and right of the last, so they never stack.
    const cx = Math.min(0.85, 0.5 + 0.06 * n), cy = Math.min(0.75, 0.42 + 0.05 * n);
    const a = { style, k: 1, bend: 1, alpha: null, atStart: null, atEnd: null,
                color: _vpArrowPref(VP_ARROW_COLOR_KEY, VP_ARROW_COLORS, 'white') };
    if (style === 'ring') {
      const hx = 0.14 * H / W;               // a circle, not a crop-shaped oval
      a.x1 = cx - hx; a.x2 = cx + hx; a.y1 = cy - 0.14; a.y2 = cy + 0.14;
    } else {
      a.x1 = a.x2 = cx; a.y1 = cy - 0.16; a.y2 = cy + 0.12;   // pointing down, like ⬇
    }

    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.style.pointerEvents = 'visiblePainted';
    g.style.cursor = 'move';
    arrowSvg.appendChild(g);
    g.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;                       // right-click is the menu's
      arrowStart('amove', 0, e, g, a);
    });
    g.addEventListener('contextmenu', e => {
      e.preventDefault(); e.stopPropagation();
      if (window._vpFSB) {                              // V's step panel stands down
        try { window._vpFSB.cleanup(); } catch (_) {}
        window._vpFSB = null;
      }
      _vpArrowCtxMenu(e, a);
    });
    g.addEventListener('wheel', e => {
      e.preventDefault(); e.stopPropagation();
      selectArrow(a);
      nudgeArrow(e.deltaY < 0 ? 1 : -1, a);
    }, { passive: false });

    const grip = which => {
      const h = document.createElement('div');
      h.title = (which === 1 ? 'Tail' : 'Tip') + ' — drag to aim and size · hold ⇧ to snap to 15°';
      h.style.cssText =
        'position:absolute;width:13px;height:13px;margin:-7px 0 0 -7px;border-radius:50%;' +
        'box-sizing:border-box;border:2px solid #000;pointer-events:auto;cursor:crosshair;display:none;' +
        'background:' + (which === 1 ? '#7fffa8' : '#ff8a8a') + ';';
      h.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        arrowStart('aend', which, e, h, a);
      });
      arrowUi.appendChild(h);
      return h;
    };
    const del = document.createElement('div');
    del.textContent = '✕';
    del.title = 'Remove this arrow (Delete)';
    del.style.cssText =
      'position:absolute;margin:-28px 0 0 -28px;width:18px;height:18px;border-radius:50%;' +
      'background:#1a1a2e;color:#f9c;border:1px solid #a67;text-align:center;display:none;' +
      'font:11px/16px ui-monospace,Consolas,monospace;cursor:pointer;pointer-events:auto;';
    del.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); });
    del.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); removeArrow(a); });
    arrowUi.appendChild(del);
    // The ⏱ badge, only when the arrow is windowed — the caption's badge, by
    // the tail grip.
    const tlbl = document.createElement('div');
    tlbl.style.cssText =
      'position:absolute;margin:12px 0 0 8px;background:rgba(0,0,0,0.62);color:#ffd24a;' +
      'padding:0 5px;border-radius:3px;font:10px ui-monospace,Consolas,monospace;' +
      'pointer-events:none;white-space:nowrap;display:none;';
    arrowUi.appendChild(tlbl);

    a.g = g; a.h1 = grip(1); a.h2 = grip(2); a.del = del; a.tlbl = tlbl;
    state.arrows.push(a);
    selArrow = a;
    paintArrows();
    paintEngine();   // an arrow is new pixels — a still can no longer save lossless
    if (typeof toast === 'function') {
      toast('➘ arrow · drag it to move · drag the round ends to aim it · ↑ ↓ or wheel = ' +
            'thicker / thinner · right-click for style, colour and timing', 3600);
    }
    return a;
  }

  function removeArrow(a) {
    const i = state.arrows.indexOf(a);
    if (i >= 0) state.arrows.splice(i, 1);
    [a.g, a.h1, a.h2, a.del, a.tlbl].forEach(el => { if (el && el.parentNode) el.parentNode.removeChild(el); });
    if (selArrow === a) selArrow = null;
    paintEngine();   // the last arrow leaving can restore lossless
  }

  function selectArrow(a) {
    if (selArrow === a) return;
    selArrow = a || null;
    paintArrows();
  }

  function nudgeArrow(dir, a) {
    a = a || selArrow || state.arrows[state.arrows.length - 1];
    if (!a) return;
    const k = (a.k || 1) * (dir > 0 ? VP_ARROW_K_STEP : 1 / VP_ARROW_K_STEP);
    a.k = Math.max(VP_ARROW_K_MIN, Math.min(VP_ARROW_K_MAX, +k.toFixed(3)));
    paintArrows();
  }

  // A style change keeps the two points. Arrow → ring turns them into the
  // corners of the ring's box, which for a straight up-and-down arrow is a box
  // with no width — so a box that thin becomes a circle round the arrow's middle.
  function arrowRestyle(a, id) {
    if (id === 'ring' && a.style !== 'ring') {
      const { W, H } = arrowWH();
      const bw = Math.abs(a.x2 - a.x1) * W, bh = Math.abs(a.y2 - a.y1) * H;
      if (Math.min(bw, bh) < 0.3 * Math.max(bw, bh)) {
        const mx = (a.x1 + a.x2) / 2, my = (a.y1 + a.y2) / 2;
        const rr = Math.max(bw, bh, 20) / 2;
        const c01 = v => Math.max(0, Math.min(1, v));
        a.x1 = c01(mx - rr / W); a.x2 = c01(mx + rr / W);
        a.y1 = c01(my - rr / H); a.y2 = c01(my + rr / H);
      }
    }
    a.style = id;
    paintArrows();
  }

  function paintArrows() {
    const { W, H } = arrowWH();
    arrowSvg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    state.arrows.forEach(a => {
      a.g.innerHTML = _vpArrowSvgMarkup(_vpArrowGeom(a, W, H), _vpArrowColor(a.color));
      a.g.setAttribute('opacity', (a.alpha == null) ? '1' : String(a.alpha));
      const sel = (a === selArrow);
      a.h1.style.left = (a.x1 * 100) + '%'; a.h1.style.top = (a.y1 * 100) + '%';
      a.h2.style.left = (a.x2 * 100) + '%'; a.h2.style.top = (a.y2 * 100) + '%';
      a.del.style.left = a.h1.style.left;   a.del.style.top = a.h1.style.top;
      a.tlbl.style.left = a.h1.style.left;  a.tlbl.style.top = a.h1.style.top;
      a.h1.style.display = a.h2.style.display = a.del.style.display = sel ? '' : 'none';
      if (a.atStart == null && a.atEnd == null) a.tlbl.style.display = 'none';
      else {
        a.tlbl.style.display = '';
        a.tlbl.textContent = '⏱ ' + (a.atStart == null ? 'clip start' : a.atStart.toFixed(2) + 's') +
                             ' → ' + (a.atEnd == null ? 'clip end' : a.atEnd.toFixed(2) + 's');
      }
    });
    syncArrowWindow();
  }

  // An arrow's window, shown here as in the file — the caption rule
  // (syncTextWindow). The selected one always shows: you cannot place what
  // you cannot see. A still has no clock, so everything shows.
  function syncArrowWindow(now) {
    const t0 = imageMode ? 0 : ((now == null) ? _vpNowSec() : now);
    state.arrows.forEach(a => {
      const on = imageMode || (a === selArrow)
              || ((a.atStart == null || t0 >= a.atStart - 0.001)
               && (a.atEnd   == null || t0 <= a.atEnd   + 0.001));
      const v = on ? '' : 'hidden';
      a.g.style.visibility = v;
      a.h1.style.visibility = a.h2.style.visibility = a.del.style.visibility = a.tlbl.style.visibility = v;
    });
  }

  function arrowStart(kind, which, e, capEl, a) {
    e.preventDefault(); e.stopPropagation();
    if (editing) endEdit();
    selectArrow(a);
    const r = viewRect();
    drag = { kind, pos: which, el: capEl, a, moved: false,
             sx: e.clientX, sy: e.clientY,
             of: { x1: a.x1, y1: a.y1, x2: a.x2, y2: a.y2 },
             kw: Math.max(1, state.frac.w * r.rw),
             kh: Math.max(1, state.frac.h * r.rh), r };
    try { capEl.setPointerCapture(e.pointerId); } catch (_) {}
  }

  // A press anywhere that isn't an arrow, its grips or its menu lets the
  // selection go. Not swallowed — it carries on to whatever it landed on.
  function onArrowAway(e) {
    if (!selArrow) return;
    const t = e.target;
    if (t && t.closest && t.closest('#' + VP_TEXT_MENU_ID)) return;
    if (state.arrows.some(a => a.g.contains(t) || t === a.h1 || t === a.h2 || t === a.del)) return;
    selArrow = null;
    paintArrows();
  }
  document.addEventListener('pointerdown', onArrowAway, true);

  // (dev0960) The still's default is not derived from the video dimensions, so
  // it must not be recomputed from them either — this fires once the moment the
  // source can be measured, and on a picture that is immediately.
  const ensureMeta = () => {
    state.frac = imageMode ? _vpCropFracFull() : _vpCropFracForAspect(state.aspect, vid);
    paint();
  };
  if (vid.videoWidth) ensureMeta();
  else vid.addEventListener('loadedmetadata', ensureMeta, { once: true });

  const ro = new ResizeObserver(() => applyView());   // (dev0908) re-clamps the pan too
  ro.observe(host);

  // (dev0726) Keep the windowed captions honest as the playhead moves — during
  // playback (timeupdate, ~4/s) and after every scrub or frame-step (seeked).
  const onTimeTick = () => syncTextWindow();
  vid.addEventListener('timeupdate', onTimeTick);
  vid.addEventListener('seeked',     onTimeTick);
  // (dev0969) A hundredths stopwatch needs more than timeupdate's ~4 a second,
  // or the preview steps in visible jumps while the burned-in one will not. The
  // loop runs only while a box is actually in that mode AND the video is
  // playing; every other second of the session costs nothing.
  let clockRaf = null;
  const clockTick = () => {
    clockRaf = null;
    if (!state.texts.some(t => t.clock && t.cfrac)) return;
    syncTextWindow();
    if (!vid.paused && !vid.ended) clockRaf = requestAnimationFrame(clockTick);
  };
  const clockStart = () => {
    if (clockRaf || vid.paused || vid.ended) return;
    if (!state.texts.some(t => t.clock && t.cfrac)) return;
    clockRaf = requestAnimationFrame(clockTick);
  };
  state.clockTickStart = clockStart;   // textSetClock kicks it when a box becomes a clock
  vid.addEventListener('play', clockStart);
  vid.addEventListener('playing', clockStart);
  // (dev0777) …and the track preview, which has to follow a scrub or a frame
  // step as well as playback.
  const onTrackSeek = () => trackSeekSync();
  vid.addEventListener('seeked', onTrackSeek);

  // ── Drag-to-move (rect body) and corner resize (handles) ────────────────
  let drag = null;
  rect.addEventListener('pointerdown', e => {
    if (e.target !== rect) return;
    e.preventDefault(); e.stopPropagation();
    drag = { kind: 'move', el: rect, sx: e.clientX, sy: e.clientY,
             ox: state.frac.x, oy: state.frac.y, r: viewRect() };
    rect.setPointerCapture(e.pointerId);
  });
  Object.entries(handles).forEach(([pos, h]) => {
    h.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation();
      // (dev0777) A track pins the window's SIZE: ffmpeg's crop takes constant
      // w/h and only its position can move per frame. Refuse the drag rather
      // than let a resize silently invalidate every keyframe already stamped.
      if (state.track.on && state.track.keys.length) {
        if (typeof toast === 'function') {
          toast('◈ size is locked while a track is armed — ⇧R clears it', 2600);
        }
        return;
      }
      drag = { kind: 'resize', pos, el: h, sx: e.clientX, sy: e.clientY,
               of: { ...state.frac }, r: viewRect() };
      h.setPointerCapture(e.pointerId);
    });
  });

  // (dev0720) Ken Burns box — same gestures, one frame down. Its fractions are
  // relative to the crop window, so the pointer delta is measured against the
  // crop's on-screen size and un-rotated into the crop's own axes first
  // (dragging a tilted box by screen-x must slide it along the box's x).
  function kenStart(kind, pos, e, capEl, box) {
    e.preventDefault(); e.stopPropagation();
    const r = viewRect();
    // (dev1104) box = 'from' for the green start box, else the amber end box.
    const fromBox = (box === 'from' && state.ken.from);
    drag = { kind, pos, el: capEl, sx: e.clientX, sy: e.clientY, box: fromBox ? 'from' : 'end',
             of: { ...(fromBox ? state.ken.from : state.ken.frac) },
             kw: Math.max(1, state.frac.w * r.rw),
             kh: Math.max(1, state.frac.h * r.rh), r };
    try { capEl.setPointerCapture(e.pointerId); } catch (_) {}
  }
  kenBox.addEventListener('pointerdown', e => {
    if (e.target !== kenBox) return;      // corner handles have their own
    kenStart('kmove', null, e, kenBox);
  });
  Object.entries(kenHandles).forEach(([pos, h]) => {
    h.addEventListener('pointerdown', e => kenStart('kresize', pos, e, h));
  });
  kenFromBox.addEventListener('pointerdown', e => {
    if (e.target !== kenFromBox) return;
    kenStart('kmove', null, e, kenFromBox, 'from');
  });
  Object.entries(kenFromHandles).forEach(([pos, h]) => {
    h.addEventListener('pointerdown', e => kenStart('kresize', pos, e, h, 'from'));
  });

  // (dev1093) ── Detail area: paint + drag ─────────────────────────────────
  // Self-contained, with its own pointer capture, so the crop's own drag state
  // machine (onMove/onUp above) never sees it: every event stops here.
  // (dev1103) state.detailArea = { q: [[x,y] ×4] }, corners in drawing order
  // (top-left, top-right, bottom-right, bottom-left as first drawn), fractions
  // of the crop rect. Corners may cross: the fill is even-odd, as in the render.
  function paintArea() {
    const a = state.detailArea;
    areaBox.style.display = a ? '' : 'none';
    if (!a) return;
    const q = a.q;
    areaPoly.setAttribute('points', q.map(p => (p[0] * 100).toFixed(3) + ',' + (p[1] * 100).toFixed(3)).join(' '));
    q.forEach((p, i) => {
      areaCorners[i].style.left = (p[0] * 100) + '%';
      areaCorners[i].style.top  = (p[1] * 100) + '%';
      const n = q[(i + 1) % 4];
      areaEdges[i].style.left = ((p[0] + n[0]) * 50) + '%';
      areaEdges[i].style.top  = ((p[1] + n[1]) * 50) + '%';
    });
    let top = 0;
    q.forEach((p, i) => { if (p[1] < q[top][1] - 1e-6 || (Math.abs(p[1] - q[top][1]) <= 1e-6 && p[0] < q[top][0])) top = i; });
    areaTag.style.left = (q[top][0] * 100) + '%';
    areaTag.style.top  = (q[top][1] * 100) + '%';
  }
  state.paintArea = paintArea;
  let aDrag = null;
  function areaStart(kind, idx, e, capEl) {
    if (e.button !== 0 || !state.detailArea) return;
    e.preventDefault(); e.stopPropagation();
    const r = viewRect();
    aDrag = { kind, idx, el: capEl, sx: e.clientX, sy: e.clientY,
              of: state.detailArea.q.map(p => p.slice()),
              kw: Math.max(1, state.frac.w * r.rw), kh: Math.max(1, state.frac.h * r.rh) };
    try { capEl.setPointerCapture(e.pointerId); } catch (_) {}
  }
  function areaMove(e) {
    if (!aDrag) return;
    e.preventDefault(); e.stopPropagation();
    // Screen delta → the crop rect's own (possibly tilted) axes, in fractions.
    const dxs = e.clientX - aDrag.sx, dys = e.clientY - aDrag.sy;
    const th = (state.angle || 0) * Math.PI / 180, ct = Math.cos(th), st = Math.sin(th);
    let dx = ( dxs * ct + dys * st) / aDrag.kw;
    let dy = (-dxs * st + dys * ct) / aDrag.kh;
    const o = aDrag.of;
    const c01 = v => Math.max(0, Math.min(1, v));
    // A corner moves alone; a side moves its two corners; the body moves all
    // four. The moved corners stay inside the crop, and a side or the body
    // stops as a whole at the edge rather than squashing.
    const moving = aDrag.kind === 'corner' ? [aDrag.idx]
                 : aDrag.kind === 'edge'   ? [aDrag.idx, (aDrag.idx + 1) % 4] : [0, 1, 2, 3];
    if (aDrag.kind !== 'corner') {
      const xs = moving.map(i => o[i][0]), ys = moving.map(i => o[i][1]);
      dx = Math.max(-Math.min(...xs), Math.min(1 - Math.max(...xs), dx));
      dy = Math.max(-Math.min(...ys), Math.min(1 - Math.max(...ys), dy));
    }
    const q = o.map(p => p.slice());
    moving.forEach(i => { q[i] = [c01(o[i][0] + dx), c01(o[i][1] + dy)]; });
    state.detailArea = { q };
    paintArea();
    _vpDetailAreaChanged();
  }
  function areaEnd(e) {
    if (!aDrag) return;
    e.stopPropagation();
    try { aDrag.el.releasePointerCapture(e.pointerId); } catch (_) {}
    aDrag = null;
  }
  areaPoly.addEventListener('pointerdown', e => areaStart('move', -1, e, areaPoly));
  areaCorners.forEach((h, i) => h.addEventListener('pointerdown', e => areaStart('corner', i, e, h)));
  areaEdges.forEach((h, i) => h.addEventListener('pointerdown', e => areaStart('edge', i, e, h)));
  [areaPoly, ...areaCorners, ...areaEdges].forEach(el => {
    el.addEventListener('pointermove', areaMove);
    el.addEventListener('pointerup', areaEnd);
    el.addEventListener('pointercancel', areaEnd);
    // Nothing in here may reach the player's click-to-close.
    el.addEventListener('click', e => e.stopPropagation());
  });
  areaX.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation();
    state.detailArea = null;
    paintArea();
    _vpDetailAreaChanged();
  });
  areaX.addEventListener('click', e => e.stopPropagation());

  // Un-rotate a screen-space delta into the crop rect's own axes.
  function kenLocal(e) {
    const dxs = e.clientX - drag.sx, dys = e.clientY - drag.sy;
    const th = (state.angle || 0) * Math.PI / 180;
    const ct = Math.cos(th), st = Math.sin(th);
    return { dxF: ( dxs * ct + dys * st) / drag.kw,
             dyF: (-dxs * st + dys * ct) / drag.kh };
  }
  // (dev1112) ── Edge pan while dragging the box ─────────────────────────────
  // Magnified, the frame runs off the screen, and a handle only goes where the
  // pointer can: at 2x on a 4K clip the box stopped at the 1920×1080 that was
  // on screen, its far corner out of reach. Holding the pointer in the band
  // along an edge of the picture (or past it) now pans the view that way, and
  // the box keeps following the pointer, so it can be grown — or carried — to
  // anywhere in the frame. Deeper in the band = faster. Never at 1x.
  const VP_EDGE_PAN_PX  = 40;   // band inside each edge of the picture area
  const VP_EDGE_PAN_MAX = 24;   // px per frame at full depth
  let edgePan = null;           // { x, y, raf } — the last pointer position
  function edgePanVel(px, py) {
    const hb = host.getBoundingClientRect();
    const sp = d => (d > 0) ? Math.min(VP_EDGE_PAN_MAX, 2 + d * 0.5) : 0;
    return { vx: sp(hb.left + VP_EDGE_PAN_PX - px) - sp(px - (hb.right  - VP_EDGE_PAN_PX)),
             vy: sp(hb.top  + VP_EDGE_PAN_PX - py) - sp(py - (hb.bottom - VP_EDGE_PAN_PX)) };
  }
  function edgePanStop() {
    if (edgePan && edgePan.raf) cancelAnimationFrame(edgePan.raf);
    edgePan = null;
  }
  function edgePanTick() {
    edgePan.raf = 0;
    if (!drag || (drag.kind !== 'move' && drag.kind !== 'resize') || state.view.z <= 1) { edgePanStop(); return; }
    const { vx, vy } = edgePanVel(edgePan.x, edgePan.y);
    const v = state.view, tx0 = v.tx, ty0 = v.ty;
    v.tx += vx; v.ty += vy;
    applyView();                   // clamps the pan and repaints
    // Out of the band, or already panned as far as the frame goes: stop until
    // the pointer moves again.
    if (v.tx === tx0 && v.ty === ty0) { edgePanStop(); return; }
    onMove({ clientX: edgePan.x, clientY: edgePan.y, _vpEdgePan: true });
    edgePan.raf = requestAnimationFrame(edgePanTick);
  }
  function edgePanFollow(e) {
    if (state.view.z <= 1) return;
    if (!edgePan) edgePan = { x: 0, y: 0, raf: 0 };
    edgePan.x = e.clientX; edgePan.y = e.clientY;
    if (!edgePan.raf) edgePan.raf = requestAnimationFrame(edgePanTick);
  }

  function onMove(e) {
    if (!drag) return;
    showGrid();   // (dev0318) thirds grid visible while moving/resizing
    if (!e._vpEdgePan && (drag.kind === 'move' || drag.kind === 'resize')) edgePanFollow(e);
    // (dev1112) Measured in FRAME fractions — where the pointer is on the picture
    // now, against where it pressed — rather than as a screen delta, so an edge
    // pan sliding the picture under a still pointer still moves the box. The
    // same number as before whenever the view hasn't moved.
    const rNow = viewRect();
    const dxF = (e.clientX - rNow.rx) / rNow.rw - (drag.sx - drag.r.rx) / drag.r.rw;
    const dyF = (e.clientY - rNow.ry) / rNow.rh - (drag.sy - drag.r.ry) / drag.r.rh;
    if (drag.kind === 'move') {
      // (dev0777) _vpFitAxis is the old clamp for any axis that still fits the
      // frame, and pins a bled axis to dead centre so its bars stay equal.
      state.frac.x = _vpFitAxis(drag.ox + dxF, state.frac.w, state.bleed);
      state.frac.y = _vpFitAxis(drag.oy + dyF, state.frac.h, state.bleed);
      paint();
    } else if (drag.kind === 'resize' && (state.freeRatio || drag.pos.length === 1)) {
      // (dev0790) ── Free-shape resize ────────────────────────────────────────
      // A SIDE grip moves one edge, which cannot be done at all without changing
      // the ratio — so grabbing one frees the box rather than refusing the drag.
      // Once free, the corners move both their edges independently too.
      if (!state.freeRatio) _vpCropSetFree(state, true);
      const of = drag.of, pos = drag.pos;
      let l = of.x, t = of.y, r = of.x + of.w, b = of.y + of.h;
      if (pos.includes('w')) l = of.x + dxF;
      if (pos.includes('e')) r = of.x + of.w + dxF;
      if (pos.includes('n')) t = of.y + dyF;
      if (pos.includes('s')) b = of.y + of.h + dyF;
      // Pulled past its opposite number, an edge flips the box rather than
      // inverting it — same as every other crop tool.
      if (r < l) { const m = l; l = r; r = m; }
      if (b < t) { const m = t; t = b; b = m; }
      if (!state.bleed) {
        l = Math.max(0, Math.min(1, l)); r = Math.max(0, Math.min(1, r));
        t = Math.max(0, Math.min(1, t)); b = Math.max(0, Math.min(1, b));
      }
      // Bleed's ceiling is per-axis here: with no locked ratio there is nothing
      // to convert one cap through, which is what _vpBleedCap does for the
      // locked path.
      const cap = state.bleed ? _vpBleedCapAxes(drag.r.VW, drag.r.VH) : { w: 1, h: 1 };
      const nw = Math.min(cap.w, Math.max(0.05, r - l));
      const nh = Math.min(cap.h, Math.max(0.05, b - t));
      // Whichever side was NOT dragged is the one that stays put.
      const nx = pos.includes('w') ? (r - nw) : l;
      const ny = pos.includes('n') ? (b - nh) : t;
      state.frac.x = _vpFitAxis(nx, nw, state.bleed);
      state.frac.y = _vpFitAxis(ny, nh, state.bleed);
      state.frac.w = nw; state.frac.h = nh;
      state.frac.ratio = nw / nh;      // keeps ⇧Q / bleed converting correctly
      _vpCropPaintAspectChip(state);
      paint();
    } else if (drag.kind === 'resize') {
      const of = drag.of, ratio = state.frac.ratio;
      let ax, ay, px, py;
      if (drag.pos === 'se') { ax = of.x;      ay = of.y;      px = of.x+of.w+dxF; py = of.y+of.h+dyF; }
      if (drag.pos === 'sw') { ax = of.x+of.w; ay = of.y;      px = of.x       +dxF; py = of.y+of.h+dyF; }
      if (drag.pos === 'ne') { ax = of.x;      ay = of.y+of.h; px = of.x+of.w+dxF; py = of.y       +dyF; }
      if (drag.pos === 'nw') { ax = of.x+of.w; ay = of.y+of.h; px = of.x       +dxF; py = of.y       +dyF; }
      const adx = Math.abs(px - ax), ady = Math.abs(py - ay);
      // Aspect lock: pick whichever axis wants the rect larger, derive the other.
      let nw, nh;
      if (adx >= ady * ratio) { nw = adx; nh = nw / ratio; }
      else                    { nh = ady; nw = nh * ratio; }
      nw = Math.max(0.05, nw); nh = Math.max(0.05, nh);
      let nx = (px >= ax) ? ax : ax - nw;
      let ny = (py >= ay) ? ay : ay - nh;
      if (!state.bleed) {
        if (nx < 0)        { nw += nx; nh = nw / ratio; nx = 0; }
        if (ny < 0)        { nh += ny; nw = nh * ratio; ny = 0; }
        if (nx + nw > 1)   { nw = 1 - nx; nh = nw / ratio; }
        if (ny + nh > 1)   { nh = 1 - ny; nw = nh * ratio; }
      } else {
        // (dev0777) Bleed: no frame clamp, just a ceiling that keeps the padded
        // canvas inside what x264 will encode. Whichever axis has outgrown the
        // picture then centres itself, which is what makes the bars equal.
        const cap = _vpBleedCap(state, drag.r.VW, drag.r.VH);
        if (nw > cap) { nw = cap; nh = nw / ratio; }
        nx = _vpFitAxis(nx, nw, true);
        ny = _vpFitAxis(ny, nh, true);
      }
      state.frac.x = nx; state.frac.y = ny; state.frac.w = nw; state.frac.h = nh;
      paint();
    } else if (drag.kind === 'kmove') {
      // (dev0720) Move the Ken Burns box inside the crop window.
      const d = kenLocal(e), of = drag.of;
      const k = (drag.box === 'from' && state.ken.from) ? state.ken.from : state.ken.frac;   // (dev1104)
      k.x = Math.max(0, Math.min(1 - k.w, of.x + d.dxF));
      k.y = Math.max(0, Math.min(1 - k.h, of.y + d.dyF));
      paintKen();
    } else if (drag.kind === 'kresize') {
      // Square in FRACTION space (a same-aspect box inside a box has equal
      // fractions both ways), so one number drives width and height. The
      // opposite corner is the anchor; the box may not leave the crop window.
      const d = kenLocal(e), of = drag.of;
      let ax, ay, px, py;
      if (drag.pos === 'se') { ax = of.x;      ay = of.y;      px = of.x+of.w+d.dxF; py = of.y+of.h+d.dyF; }
      if (drag.pos === 'sw') { ax = of.x+of.w; ay = of.y;      px = of.x     +d.dxF; py = of.y+of.h+d.dyF; }
      if (drag.pos === 'ne') { ax = of.x;      ay = of.y+of.h; px = of.x+of.w+d.dxF; py = of.y     +d.dyF; }
      if (drag.pos === 'nw') { ax = of.x+of.w; ay = of.y+of.h; px = of.x     +d.dxF; py = of.y     +d.dyF; }
      let n = Math.max(Math.abs(px - ax), Math.abs(py - ay));
      n = Math.min(n, (px >= ax) ? (1 - ax) : ax, (py >= ay) ? (1 - ay) : ay);
      // (dev1104) 0.1 → a 10× ceiling. It was 0.08 (12.5×), but ffmpeg's
      // zoompan stops at 10×: past that the render showed a wider window than
      // the box, off-centre (measured on a 0.08 box).
      n = Math.max(0.1, Math.min(1, n));
      const k = (drag.box === 'from' && state.ken.from) ? state.ken.from : state.ken.frac;
      k.w = k.h = n;
      k.x = Math.max(0, Math.min(1 - n, (px >= ax) ? ax : ax - n));
      k.y = Math.max(0, Math.min(1 - n, (py >= ay) ? ay : ay - n));
      paintKen();
      paint();   // the ⚠ enlargement label now depends on the zoom depth
    } else if (drag.kind === 'tmove') {
      // (dev0724) Slide a text box inside the crop window. Same un-rotation as
      // the zoom box — a tilted crop must still move by what the pointer did on
      // screen. The travel test decides click-vs-drag when the press is let go.
      const d = kenLocal(e), t = drag.t, of = drag.of;
      if (Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) > 4) drag.moved = true;
      t.x = Math.max(0, Math.min(1 - t.w, of.x + d.dxF));
      t.y = Math.max(0, Math.min(0.995, of.y + d.dyF));
      paintTexts();
    } else if (drag.kind === 'tw') {
      // Wrap width. The right grip grows the box; the left one moves the edge
      // and keeps the other side pinned.
      const d = kenLocal(e), t = drag.t, of = drag.of;
      drag.moved = true;
      if (drag.pos === 'r') {
        t.w = Math.max(VP_TEXT_MIN_W, Math.min(1 - t.x, of.w + d.dxF));
      } else {
        const nx = Math.max(0, Math.min(of.x + of.w - VP_TEXT_MIN_W, of.x + d.dxF));
        t.x = nx;
        t.w = of.x + of.w - nx;
      }
      paintTexts();
    } else if (drag.kind === 'amove') {
      // (dev1086) Slide a whole arrow. Clamped as a pair, so it stops at the
      // crop's edge instead of being squashed against it.
      const d = kenLocal(e), a = drag.a, of = drag.of;
      if (Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) > 3) drag.moved = true;
      const dx = Math.max(-Math.min(of.x1, of.x2), Math.min(1 - Math.max(of.x1, of.x2), d.dxF));
      const dy = Math.max(-Math.min(of.y1, of.y2), Math.min(1 - Math.max(of.y1, of.y2), d.dyF));
      a.x1 = of.x1 + dx; a.x2 = of.x2 + dx;
      a.y1 = of.y1 + dy; a.y2 = of.y2 + dy;
      paintArrows();
    } else if (drag.kind === 'aend') {
      // (dev1086) Drag one end; the other stays put. ⇧ snaps the arrow to the
      // nearest 15° — or, on a ring, makes the box square, i.e. a circle.
      // Worked in screen px (kw × kh is the crop on screen), since an angle in
      // crop FRACTIONS would be squashed by the crop's own shape.
      const d = kenLocal(e), a = drag.a, of = drag.of;
      drag.moved = true;
      const c01 = v => Math.max(0, Math.min(1, v));
      const tip = (drag.pos === 2);
      const ox = tip ? of.x1 : of.x2, oy = tip ? of.y1 : of.y2;
      let nx = c01((tip ? of.x2 : of.x1) + d.dxF), ny = c01((tip ? of.y2 : of.y1) + d.dyF);
      if (e.shiftKey) {
        let vx = (nx - ox) * drag.kw, vy = (ny - oy) * drag.kh;
        if (a.style === 'ring') {
          const side = Math.max(Math.abs(vx), Math.abs(vy));
          vx = (vx < 0 ? -1 : 1) * side; vy = (vy < 0 ? -1 : 1) * side;
        } else {
          const len = Math.hypot(vx, vy);
          const ang = Math.round(Math.atan2(vy, vx) / (Math.PI / 12)) * (Math.PI / 12);
          vx = Math.cos(ang) * len; vy = Math.sin(ang) * len;
        }
        nx = c01(ox + vx / drag.kw); ny = c01(oy + vy / drag.kh);
      }
      if (tip) { a.x2 = nx; a.y2 = ny; } else { a.x1 = nx; a.y1 = ny; }
      paintArrows();
    }
  }
  function onUp(e) {
    edgePanStop();   // (dev1112)
    if (drag) {
      try { if (drag.el) drag.el.releasePointerCapture(e.pointerId); } catch (_) {}
      // (dev0720) Placing the box also stamps WHEN it lands: the zoom finishes
      // on the frame you were parked on while positioning it, then holds to B.
      // (dev1104) The end box only: the start box has no landing to stamp.
      if ((drag.kind === 'kmove' || drag.kind === 'kresize') && drag.box !== 'from') {
        state.ken.atSec = _vpNowSec();
        paintKen();
      }
      // (dev0724) A press on a text box that never travelled is a click: start
      // typing in it.
      if (drag.kind === 'tmove' && !drag.moved) beginEdit(drag.t);
      hideGridSoon();
    }
    drag = null;
  }
  document.addEventListener('pointermove', onMove, true);
  document.addEventListener('pointerup',   onUp,   true);

  // ── Bar controls ────────────────────────────────────────────────────────
  bar.querySelector('#vp-crop-aspect').addEventListener('click', _vpCropSwapAspect);
  const crfSlider = bar.querySelector('#vp-crop-crf');
  const crfVal    = bar.querySelector('#vp-crop-crf-val');
  crfSlider.addEventListener('input', () => {
    state.crf = +crfSlider.value;
    crfVal.textContent = state.crf;
  });
  _vpCrfPaint(state, bar);   // (dev1092) the encoder's own range
  const slowBox = bar.querySelector('#vp-crop-slow');
  slowBox.addEventListener('change', () => { state.slow = !!slowBox.checked; });
  const resSel = bar.querySelector('#vp-crop-res');
  // (dev0957) 'source' for a still, 1080 for a clip — String() gives 'source',
  // which is the option's own value, so both select cleanly.
  resSel.value = String(state.resHeight);
  resSel.addEventListener('change', () => {
    const v = resSel.value;
    state.resHeight = (v === 'source') ? 'source' : (+v || 1080);
    paint();   // (dev0717) re-evaluate the enlargement warning for the new target
  });

  // (dev0719) Output-audio chip — click or M. Lit blue when the clip will carry
  // sound, so the bar always answers "will this render silent?" at a glance.
  const audioChip = bar.querySelector('#vp-crop-audio');
  function paintAudio() {
    if (!audioChip) return;
    audioChip.textContent    = state.audio ? '🔊 audio' : '🔇 no audio';
    audioChip.style.background = state.audio ? '#2a5d9a' : '#234';
    audioChip.style.color      = state.audio ? '#fff' : '#dfe6f0';
  }
  paintAudio();
  if (audioChip) audioChip.addEventListener('click', _vpCropToggleAudio);

  // (dev0925) eXpand chip — click, or x. Reads the WINDOW, never the flag:
  // those two disagreeing is how an earlier build came to announce a zoom that
  // had been refused. Greyed out with no A/B to zoom onto.
  const expChip = bar.querySelector('#vp-crop-expand');
  function paintExpand() {
    if (!expChip) return;
    const armed = !!(_vpState && _vpState.aPoint != null && _vpState.bPoint != null);
    const w = _vpTlWindow();
    const dur = _vpDurNow() || 0;
    const mag = (w.zoomed && dur > 0 && w.span > 0) ? (dur / w.span) : 0;
    expChip.textContent = w.zoomed
      ? ('↔ A–B' + (mag >= 1.05
          ? ('  ' + (mag >= 10 ? Math.round(mag) : mag.toFixed(1)) + '×')
          : ''))
      : '↔ whole';
    expChip.style.background = w.zoomed ? '#8a5a12' : '#234';
    expChip.style.color      = w.zoomed ? '#fff' : '#dfe6f0';
    expChip.style.opacity    = armed ? '1' : '0.45';
  }
  paintExpand();
  if (expChip) expChip.addEventListener('click', _vpCropToggleExpand);

  // (dev0789) ── Deshake ────────────────────────────────────────────────────
  const dsChip = bar.querySelector('#vp-crop-deshake');
  function paintDeshake() {
    if (!dsChip) return;
    const on = state.deshake && state.deshake !== 'off';
    dsChip.textContent = on ? ('〰 shake ' + state.deshake) : '〰 shake off';
    dsChip.style.background = on ? '#2a5d9a' : '#234';
    dsChip.style.color      = on ? '#fff' : '#dfe6f0';
  }
  paintDeshake();
  state.paintDeshake = paintDeshake;   // so the hotkey can repaint the chip
  if (dsChip) dsChip.addEventListener('click', _vpCropCycleDeshake);

  // (dev1033) ── De-screen ──────────────────────────────────────────────────
  const dscrChip = bar.querySelector('#vp-crop-descreen');
  function paintDescreen() {
    if (!dscrChip) return;
    const on = state.descreen && state.descreen !== 'off';
    dscrChip.textContent = '▦ descreen ' + (on ? state.descreen : 'off');
    dscrChip.style.background = on ? '#2a5d9a' : '#234';
    dscrChip.style.color      = on ? '#fff' : '#dfe6f0';
  }
  paintDescreen();
  state.paintDescreen = paintDescreen;
  if (dscrChip) dscrChip.addEventListener('click', _vpCropCycleDescreen);

  // (dev0869) ── Speed ──────────────────────────────────────────────────────
  const spdSel = bar.querySelector('#vp-crop-speed');
  if (spdSel) {
    spdSel.value = String(state.speed);
    spdSel.addEventListener('change', () => {
      const v = parseFloat(spdSel.value);
      state.speed = (Number.isFinite(v) && v !== 0) ? v : 1;
      if (typeof toast === 'function') {
        toast(state.speed === 1
          ? 'Speed 1x — the clip renders as shot'
          : ('Speed ' + state.speed + 'x' + (state.speed < 0 ? ' (backwards)' : '') +
             ' — applies to the SAVED clip, not this player'), 2200);
      }
    });
  }

  // (dev1110) ── Output fps ─────────────────────────────────────────────────
  // "fps same" names the source's own rate once the probe answers, so the
  // choice is made knowing what it is a choice against.
  const fpsSel = bar.querySelector('#vp-crop-fps');
  if (fpsSel && !imageMode) {
    fpsSel.value = String(state.outFps || 0);
    _vpSourceFpsLabel(_vpDiskAbsPath()).then(f => {
      const o = fpsSel.querySelector('option[value="0"]');
      if (f && o) o.textContent = 'fps same (' + f + ')';
    });
    fpsSel.addEventListener('change', () => {
      const v = parseInt(fpsSel.value, 10);
      state.outFps = (v === 30 || v === 60 || v === 120) ? v : 0;
      if (typeof toast === 'function') {
        toast(state.outFps
          ? ('Saved clip at ' + state.outFps + ' fps — taken after Speed; fewer frames encode faster and make a smaller file')
          : 'fps same — the saved clip keeps the frame rate it was shot at', 2600);
      }
    });
  }

  // (dev0871) ── Encoder · Loop ─────────────────────────────────────────────
  const encSel = bar.querySelector('#vp-crop-enc');
  if (encSel) {
    encSel.value = state.vcodec;
    encSel.addEventListener('change', () => {
      const was = state.vcodec;
      state.vcodec = (['h265', 'h264amf', 'gif', 'llc-key', 'llc-exact'].includes(encSel.value)) ? encSel.value : 'h264';
      // (dev1092) Carry the picture quality across, in the open: x265 reaches
      // the same picture at a CRF about 5 higher than x264. GIF has no CRF, so
      // the H.264/H.265 number is left where it was.
      // Which scale the number is on survives a detour through GIF:
      // H.264 → GIF → H.265 still adds the 5.
      // (dev1108) A LosslessCut mode has no CRF either, and is a detour the
      // same way GIF is.
      const noCrf = v => (v === 'gif' || _vpIsLlc(v));
      let crfNote = '';
      const from = state.crf;
      const fromScale = noCrf(was) ? (state._crfScale || 'h264') : was;
      const toScale = noCrf(state.vcodec) ? fromScale : state.vcodec;
      // (dev1110) Three scales now — x264 CRF, x265 CRF (+5), GPU QP (+3) — so
      // the move is the difference of the two offsets; _vpCrfPaint clamps it.
      if (fromScale !== toScale) state.crf = from - VP_CRF_OFFSET[fromScale] + VP_CRF_OFFSET[toScale];
      state._crfScale = toScale;
      _vpCrfPaint(state, bar);
      const unit = sc => (sc === 'h264amf' ? 'QP' : 'CRF');
      if (state.crf !== from) {
        crfNote = ' · ' + unit(fromScale) + ' ' + from + ' → ' + unit(toScale) + ' ' + state.crf +
                  ' (same picture quality)';
      }
      if (typeof toast === 'function') {
        toast((state.vcodec === 'h265'
          ? 'H.265 — about half the size, slower to encode, and older players will refuse it'
          : state.vcodec === 'h264amf'
          ? 'H.264 · GPU — the 780M encodes it, several times faster; about twice the file for the same picture, 8-bit only'
          : state.vcodec === 'llc-key'
          ? 'LosslessCut · keyframe — the WHOLE frame A→B, not re-encoded; starts on the keyframe at or before A'
          : state.vcodec === 'llc-exact'
          ? 'LosslessCut · no keyframe — the WHOLE frame, exactly A→B, not re-encoded; the lead-in to A is hidden by an edit list'
          : state.vcodec === 'gif'
            ? 'GIF — silent, 256 colours, 30fps at most, 720 at most on the short side. Keep it to a few seconds.'
            : 'H.264 — plays everywhere') + crfNote, crfNote ? 4200 : 3200);
      }
    });
  }
  const loopSel = bar.querySelector('#vp-crop-loop');
  if (loopSel) {
    loopSel.value = state.loop;
    loopSel.addEventListener('change', () => {
      const v = loopSel.value;
      state.loop = (v === 'fwd' || _vpIsBoom(v)) ? v : 'off';
      if (typeof toast === 'function' && state.loop !== 'off') {
        toast(state.loop === 'boom1'
          ? '⇄ boomerang, single end frames — forward then backward, each turn frame shown once'
          : state.loop === 'boom'
          ? '⇄ boomerang — rendered forward then backward, silent, with a looping .html beside it'
          : '▸ loop — a looping .html page is written beside the clip', 3000);
      }
      _vpKenCardPaint();   // (dev1104) a still's card counts the boomerang's length
    });
  }

  // (dev0745) ── Saved text ─────────────────────────────────────────────────
  // The chip counts what is banked; the list itself is built fresh each time it
  // opens, so it is never behind what has just been typed. Picking an entry
  // drops a NEW box carrying that text — the empty box an aborted E left behind
  // removes itself on endEdit, so the two never pile up.
  const textPick = bar.querySelector('#vp-crop-textpick');
  function paintTextPick() {
    if (!textPick) return;
    const n = _vpTextSaved().length;
    textPick.textContent = '▾ saved text' + (n ? ' (' + n + ')' : '');
  }
  function dropSavedText(s) {
    const t = addText({ silent: true });
    if (!t) return;
    t.text = s; t.ta.value = s;
    _vpTextFixArrowFace(t);   // (dev1086) a saved line can carry an arrow
    growText(t); paintTexts();
    beginEdit(t);
  }
  paintTextPick();
  if (textPick) {
    textPick.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      _vpTextPickMenu(e.clientX, e.clientY, dropSavedText, paintTextPick);
    });
  }
  // (dev1086) …and the arrow chip beside it.
  const arrowChip = bar.querySelector('#vp-crop-arrow');
  if (arrowChip) {
    arrowChip.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); addArrow(); });
  }

  // (dev0745) ── Motion (image mode) ────────────────────────────────────────
  const motionChip = bar.querySelector('#vp-crop-motion');
  if (motionChip) motionChip.addEventListener('click', _vpMotionCycle);
  const durSel = bar.querySelector('#vp-crop-dur');
  if (durSel) {
    durSel.value = String(state.motion.durSec);
    durSel.addEventListener('change', () => {
      state.motion.durSec = +durSel.value || 3;
      paint();
    });
  }

  // (dev0318) ── Rotation controls ───────────────────────────────────────────
  // Knob: arc-drag about the rect center (getBoundingClientRect's box center
  // equals the true center even when rotated, since we rotate about center).
  let rotDrag = null;
  knob.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation();
    const b = rect.getBoundingClientRect();
    const ctr = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    const startPtr = Math.atan2(e.clientY - ctr.y, e.clientX - ctr.x) * 180 / Math.PI;
    rotDrag = { ctr, startPtr, startAngle: state.angle };
    try { knob.setPointerCapture(e.pointerId); } catch (_) {}
    knob.style.cursor = 'grabbing';
    showGrid();
  });
  knob.addEventListener('pointermove', e => {
    if (!rotDrag) return;
    const cur = Math.atan2(e.clientY - rotDrag.ctr.y, e.clientX - rotDrag.ctr.x) * 180 / Math.PI;
    let d = cur - rotDrag.startPtr;
    while (d > 180) d -= 360; while (d < -180) d += 360;
    setAngle(rotDrag.startAngle + d);
    showGrid();
  });
  knob.addEventListener('pointerup', e => {
    if (!rotDrag) return;
    try { knob.releasePointerCapture(e.pointerId); } catch (_) {}
    rotDrag = null; knob.style.cursor = 'grab'; hideGridSoon();
  });
  knob.addEventListener('dblclick', e => { e.preventDefault(); e.stopPropagation(); setAngle(0); });

  // Toolbar grip: vertical drag (up = +), wheel ±0.1°, double-click reset.
  let gripDrag = null;
  if (rotGrip) {
    rotGrip.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation();
      gripDrag = { startY: e.clientY, startAngle: state.angle };
      try { rotGrip.setPointerCapture(e.pointerId); } catch (_) {}
      showGrid();
    });
    rotGrip.addEventListener('pointermove', e => {
      if (!gripDrag) return;
      setAngle(gripDrag.startAngle + (gripDrag.startY - e.clientY) * 0.1);
      showGrid();
    });
    rotGrip.addEventListener('pointerup', e => {
      if (!gripDrag) return;
      try { rotGrip.releasePointerCapture(e.pointerId); } catch (_) {}
      gripDrag = null; hideGridSoon();
    });
    rotGrip.addEventListener('wheel', e => {
      e.preventDefault();
      setAngle(state.angle + (e.deltaY < 0 ? 0.1 : -0.1));
      showGrid(); hideGridSoon();
    }, { passive: false });
    rotGrip.addEventListener('dblclick', e => { e.preventDefault(); e.stopPropagation(); setAngle(0); });
  }

  // (dev0296) Crop button now mirrors the G hotkey — prompts for an ID and
  // uses the unified filename template. fromButton=true so missing AB shows
  // a toast instead of the silent no-op G uses (which would be mysterious
  // from a button click).
  bar.querySelector('#vp-crop-do').addEventListener('click',
    () => _vpGoSave({ fromButton: true }));
  // (dev0943) …and its twin: the same rect, this frame, as a JPEG.
  if (!imageMode) {
    bar.querySelector('#vp-crop-jpg').addEventListener('click',
      () => _vpFrameSave({ fromButton: true }));
  }
  bar.querySelector('#vp-crop-close').addEventListener('click', _vpCropToggle);

  // Disposal — called from vpClose to drop document listeners + ResizeObserver.
  state.dispose = () => {
    // (dev0718) Closing V mid-crop must hand the slideshow back its chrome and
    // its autopilot, and take the cheat-sheet down with the player.
    endEdit();   // (dev0724) …and drop the text box's document listener
    _vpCropHelpHide();
    _vpKenCardHide();   // (dev1080) the Z card belongs to this crop too
    resetView();  // (dev0908) never leave a magnifying transform on the <video>
    // (dev0867) Closing V mid-grade strips the preview off the media element
    // too — same reason as _vpCropToggle's.
    if (typeof window.vpColorUnmount === 'function') window.vpColorUnmount();
    if (typeof window._slideshowCropHold === 'function') {
      try { window._slideshowCropHold(false); } catch (_) {}
    }
    try { ro.disconnect(); } catch (_) {}
    try {
      vid.removeEventListener('timeupdate', onTimeTick);
      vid.removeEventListener('seeked',     onTimeTick);
      vid.removeEventListener('seeked',     onTrackSeek);
      vid.removeEventListener('play',       clockStart);
      vid.removeEventListener('playing',    clockStart);
    } catch (_) {}
    // (dev0969) …and the stopwatch's own rAF, for the same reason the track's is
    // stopped here: it would otherwise outlive the player.
    if (clockRaf) { cancelAnimationFrame(clockRaf); clockRaf = null; }
    // (dev0777) Stop the track preview's rAF, or it survives the player.
    state.track.on = false;
    if (trackRaf) { cancelAnimationFrame(trackRaf); trackRaf = null; }
    if (_gridTimer) clearTimeout(_gridTimer);
    edgePanStop();   // (dev1112)
    document.removeEventListener('pointermove', onMove, true);
    document.removeEventListener('pointerup',   onUp,   true);
    document.removeEventListener('pointerdown', onArrowAway, true);   // (dev1086)
  };
  // (dev0318) Exposed for the Z/X keyboard nudges and aspect-swap repaint.
  state.paint = paint;
  state.setAngle = setAngle;
  // (dev0908) − / + / 0 drive the magnifier; _vpCropToggle puts the picture
  // back to 1x at both ends of a session.
  state.setZoom   = setZoom;
  state.stepZoom  = stepZoom;
  state.resetView = resetView;
  state.paintAudio = paintAudio;   // (dev0719) M repaints the audio chip
  state.paintExpand = paintExpand; // (dev0925) x repaints the eXpand chip
  state.paintKen = paintKen;       // (dev0720) Z arms/disarms the zoom box
  // (dev0777) R stamps a keyframe, ⇧R clears the track, Q toggles the bars.
  state.paintTrack    = paintTrack;
  state.trackStartRaf = trackStartRaf;
  // (dev0724) E adds a text box; the key handler resizes and ends the entry.
  state.addText = addText;
  state.textSetClock = textSetClock;   // (dev0873)
  state.paintTexts = paintTexts;
  state.endTextEdit = endEdit;
  state.nudgeTextSize = nudgeSize;
  state.selectedText  = () => editing;   // (dev0969) for the arrow keys — see _vpTextClockSelected
  // (dev0725) …and the right-click menu needs to find a box, type into it and
  // repaint its ⏱ badge.
  state.textBoxFor = textBoxFor;
  state.textInsertAt = textInsertAt;
  state.textBeginEdit = beginEdit;
  state.paintTextMarks = paintTextMarks;
  // (dev1086) The arrows — ⇧E, the menu and the key handlers drive them.
  state.addArrow      = addArrow;
  state.removeArrow   = removeArrow;
  state.paintArrows   = paintArrows;
  state.selectArrow   = selectArrow;
  state.selectedArrow = () => selArrow;
  state.nudgeArrow    = nudgeArrow;
  state.arrowRestyle  = arrowRestyle;

  if (_vpState) _vpState.crop = state;
}

// (dev0288) Toggle crop overlay visibility (C hotkey + ✕ button).
//
// (dev0292) While the overlay is open, neutralize the video's swipe/zoom/pan
// layer (#vp-swipe-catcher) and clear any host transform. Both are needed:
//
//   • swipeCatcher (z:50, sibling of host) would otherwise compete for clicks
//     with the crop rect/handles (z:55, children of host). For most cases the
//     rect wins on stacking order — but the moment host.style.transform is
//     non-empty (even an identity transform left over from a zoom reset),
//     host becomes its own stacking context and z:55 inside it is sandwiched
//     UNDER swipeCatcher z:50. Clicks then hit swipeCatcher; the cursor stays
//     "zoom-in" and the crop UI appears dead. Suppressing swipeCatcher while
//     crop is open removes the ambiguity entirely.
//
//   • Clearing host.style.transform unwinds any lingering stacking context
//     so things look normal again on close, and so multiple open/close
//     cycles don't accumulate state.
// (dev0718) Floating crop cheat-sheet. It stands in for the slideshow chrome
// that the crop hold hides, so the keys are on screen exactly when they apply.
// Dragged by its title bar; the position persists across videos and sessions.
// Body-mounted `position:fixed` at z 42500 — above the slideshow menu layer
// (42000) and the V player (41000) — so no host stacking context clips it.
const VP_CROP_HELP_Z = 42500;
const VP_CROP_HELP_POS_KEY = 'vpCropHelpPos';
// (dev0720) Two widths, toggled by W (or the ⇔ button). Narrow is the original
// 290px — small enough to leave the frame alone. (dev0724) Wide is now the FULL
// window rather than 720px: at 720 the descriptions still wrapped, and a panel
// you flip to for a moment to read may as well use the whole width while it's up.
// (dev0725) …and it is no longer remembered. Full width covers the picture, so
// every crop session STARTS narrow and W is a look-something-up gesture within
// it, not a setting that follows you into the next video.
const VP_CROP_HELP_W_NARROW = '290px';
const VP_CROP_HELP_W_WIDE   = 'calc(100vw - 8px)';
let _vpCropHelpWide = false;

function _vpCropHelpIsWide() { return _vpCropHelpWide; }

// (dev0749) How wide the key column is pinned at full width. Comfortably past
// the widest thing in it ("drag inside / a corner"), so nothing is clipped.
const VP_CROP_HELP_KEYCOL = '186px';

function _vpCropHelpApplyWidth(el) {
  const wide = _vpCropHelpIsWide();
  el.style.width = wide ? VP_CROP_HELP_W_WIDE : VP_CROP_HELP_W_NARROW;
  // (dev0749) The key column, and ONLY at full width.
  //
  //   wide   — table-layout:fixed makes the <col> width an instruction rather
  //            than the hint auto layout is free to ignore (dev0727's
  //            width:1%/99% was exactly such a hint, and at full width the
  //            browser handed the keys half the panel: ~900px of black beside
  //            descriptions still wrapping in what was left).
  //   narrow — nothing set at all, so auto layout behaves as it always has:
  //            the sheet may run past the panel edge, which is what keeps
  //            every hint on one line and the whole thing visible at a glance.
  const tbl = el.querySelector('#vp-crop-help-table');
  const c1  = el.querySelector('#vp-crop-help-c1');
  if (tbl) tbl.style.tableLayout = wide ? 'fixed' : '';
  if (c1)  c1.style.width        = wide ? VP_CROP_HELP_KEYCOL : '';
  // (dev0724) Full width leaves the clamp below nowhere to put the panel but
  // the left edge — so coming back to narrow restores the spot the user
  // actually parked it in, instead of abandoning it there.
  if (!wide) {
    let pos = null;
    try { pos = JSON.parse(localStorage.getItem(VP_CROP_HELP_POS_KEY) || 'null'); } catch (_) {}
    el.style.left = ((pos && Number.isFinite(pos.x)) ? pos.x : (window.innerWidth - 306)) + 'px';
  }
  const btn = el.querySelector('#vp-crop-help-wide');
  if (btn) btn.title = wide ? 'Narrow the panel (W)' : 'Full width (W)';
  _vpCropHelpClamp(el);
}

// W — flip the panel between the two widths. No-op when the sheet isn't up,
// which is the same gate the rest of the crop keys use.
function _vpCropHelpToggleWidth() {
  const el = document.getElementById('vp-crop-help');
  if (!el) return;
  _vpCropHelpWide = !_vpCropHelpWide;
  _vpCropHelpApplyWidth(el);
}

// (dev1517) The video sheet's rows, lifted out of _vpCropHelpShow word for word,
// so that _vpCropHelpData below can read the same text as data.
function _vpCropHelpVideoRows(K, row, head) {
  return (
        head('The frame') +
        // (dev0724) One line each for the two mouse gestures, and 1/2 took the
        // tilt over from Z/X so Z could become the zoom below.
        row('drag inside / a corner', 'move the crop box / resize it (the ratio stays locked)') +
        row('drag a SIDE',   'pull one edge on its own — the box takes any shape you ' +
                             'give it, and the bar chip names the ratio as you go. ' +
                             'Nothing downstream cares: the size, the shape and the ' +
                             'filename all come from the pixels that come out.') +
        row(K('⇧T'),         'let go of the ratio lock (the corners then move both ' +
                             'their edges) — or press it on a shape you like to LOCK ' +
                             'that ratio and scale it from the corners') +
        row(K('T'),          'swap 16:9 ↔ 9:16 · one press back to a lock from any shape') +
        row('which to use',  'lock 16:9 / 9:16 for anything headed for a grid — those ' +
                             'drop into a cell with no letterbox. Free shape for ' +
                             'everything else, which on 4k / 8k footage is most of it.') +
        row(K('⇧F'),         'the WHOLE frame — no crop, the source’s own shape ' +
                             '(' + K('T') + ' goes back to a locked rect)') +
        row(K('1') + K('2'), 'tilt ∓0.5° to straighten a horizon') +
        row('knob / ⟲',      'drag to tilt · wheel ±0.1° · double-click = level') +
        // (dev1084) (dev1113) a menu now; O / ⇧O are gone
        row('⟳ menu',        'a clip playing sideways: turn it 90°, 180° or 270° ' +
                             'clockwise. LOSSLESS — ' +
                             'it rewrites the file’s own rotation flag on disk, so ' +
                             'no pixel is re-encoded and every player, G and the ' +
                             'renders see it the new way. The clip reopens with A/B ' +
                             'kept; the crop box starts over. Files opened from disk ' +
                             'into VECT only') +
        head('Follow a subject') +
        row(K('R'),          'stamp the box where it is NOW. Put the subject in the ' +
                             'box at the start and press ' + K('R') + ', scrub to the ' +
                             'end, drag the box back onto it, press ' + K('R') + ' ' +
                             'again — the render pans between them so a drifting ' +
                             'subject stays framed. More stamps bend the path; ' +
                             'stamping the same frame twice moves that one.') +
        row('the ghosts',    'green = first, red = last, dashed line = the path the ' +
                             'centre takes. Play it back and the box follows the ' +
                             'path, so you can see the framing before the encode.') +
        row(K('⇧R'),         'clear the track') +
        row('size is locked', 'while a track is armed — the window has to keep one ' +
                             'size for the whole move, so the corners, the sides, ' +
                             K('T') + K('⇧T') + ' and ' + K('⇧F') +
                             ' stand down until ' + K('⇧R') + '.') +
        head('Reach past the edge (taller crops)') +
        row(K('Q'),          'let the box grow PAST the edge of the video. A 16:9 crop of ' +
                             'a portrait clip is otherwise capped at the frame’s width, ' +
                             'and so at 9/16 of it in height — this keeps taking in more ' +
                             'height as you widen it.') +
        row('no black',      'only the part of the box that is actually picture gets ' +
                             'rendered. So widening it is really an ASPECT DIAL: 16:9 at ' +
                             'frame width, 4:3 around 1.3×, square at 1.8×, and the ' +
                             'source’s own shape at full reach. The size label names the ' +
                             'ratio as you drag.') +
        row(K('⇧Q'),         'all the way — the full height of the source') +
        row('why not bars',  'black bars can never be taken out again, and they cost real ' +
                             'resolution. V and the slideshow letterbox on their own, and ' +
                             'in G a bar-padded clip leaves the cell framing (COI) nothing ' +
                             'to move. Better to ship the picture and let the screen fit it.') +
        head('See it bigger (before you cut)') +
        row('🔍 on the bar',  '1x · 2x · 3x · 4x · 6x · 8x — magnifies the PICTURE so ' +
                             'you can tell a sharp subject from a soft one before ' +
                             'spending an encode on it. It changes nothing about the ' +
                             'render: the box goes on cutting exactly the source pixels ' +
                             'it was drawn around.') +
        row('drag off the box', 'pan the magnified picture — grab anywhere outside the ' +
                             'crop box. Inside it still moves the box, as always.') +
        row(K('−') + K('+') + ' / wheel', 'step the magnification (wheel anywhere on the ' +
                             'picture once it is above 1x)') +
        row(K('0') + ' / double-click', 'back to the whole frame') +
        row('why 4k needs it', 'a 3840-wide frame in a 1200-wide window is a third of its ' +
                             'own size — far too small to judge focus. At 3x you are ' +
                             'looking at close to real pixels.') +
        head('Zoom into') +
        row(K('Z'),          'amber box on / off — where the zoom ENDS. Each press also ' +
                             'opens the zoom card: the timing the render will use, and ' +
                             'the steps. It stays up until its ✕.') +
        row('drag it',       'move / resize it inside the crop box (always the same ' +
                             'shape, so the shot keeps its aspect) — and it lands on ' +
                             'the frame you are parked on when you place it: the ' +
                             'render glides from the full crop at the start mark ' +
                             'to the box by then, and holds it to the end mark.') +
        row(K('⇧Z'),         'hold the whole shot STILL first, then start the move at ' +
                             'the playhead — press it again to clear the mark and go ' +
                             'back to moving from the first frame. Alt-click the ' +
                             'timeline does the same thing at the point you click ' +
                             '(Ctrl-click there is still A / B).') +
        row('amber lines',   'on the timeline: solid = the move starts, faint = it ' +
                             'lands. The box label says both times as well.') +
        head('Text on the picture') +
        row(K('E'),          'new text box — burned in at render, for the whole clip') +
        row('click inside',  'type. No hotkeys while you do — ' + K('↑') + K('↓') +
                             ' size the type, click outside to finish') +
        row('drag it / ↔',   'move the box / drag a side grip to set the wrap width — ' +
                             'the wrap you see is the wrap you get. ✕ removes it.') +
        row('◻ strength',    '(right-click menu) fade the letters and their outline ' +
                             'together — 100% is a caption, 35% or 20% is a watermark ' +
                             'the picture shows through') +
        row('Aa font',       '(same menu) ten stock faces, each row set in the font it ' +
                             'offers. Per box, and the last one picked is what the next ' +
                             'box opens in. A box holding ⬇ ⬆ is kept in Segoe UI Symbol, ' +
                             'the only face that has them.') +
        row('▾ saved text',  'every caption you finish is remembered; pick one off the ' +
                             'bar to drop it on this clip') +
        row('right-click it', 'drop a ⬇ or ⬆ arrow at the cursor (it sizes with the ' +
                             'type), or set when this text comes and goes: ' +
                             '<u>s</u>tarts / <u>e</u>nds at the playhead — click, or ' +
                             'press ' + K('s') + ' / ' + K('e') + '. An amber ⏱ under ' +
                             'the box means it is windowed; no badge = the whole clip.') +
        row('p<u>a</u>use',  'also on that menu (or ' + K('a') + '): hold the picture ' +
                             'where this text starts — ' + K('a') + K('s') + K('d') +
                             K('f') + K('g') + ' = 1…5 seconds with the text, then ' +
                             VP_TEXT_PAUSE_TAIL + 's more of still picture without it, ' +
                             'then play on. A pause SETS the end. The clip gets that ' +
                             'much longer, so it renders silent.') +
        row('⏱ windowed',    'a windowed box VANISHES here whenever the playhead is ' +
                             'outside its window — same as in the file. It is not ' +
                             'deleted: scrub back inside the window to see or edit it.') +
        // (dev1086)
        head('Arrows') +
        row(K('⇧E') + ' / ➘', 'new arrow — a shape, not a letter, so it points any way, ' +
                             'in any font, and burns in exactly as drawn') +
        row('drag it',       'move it. Drag its round ends to aim and size it (green = ' +
                             'tail, red = tip); hold ' + K('⇧') + ' to snap to 15°') +
        row(K('↑') + K('↓') + ' / wheel', 'thicker / thinner · ' + K('Del') + ' or ✕ removes it · ' +
                             K('Esc') + ' lets go of it') +
        row('right-click it', K('1') + '–' + K('4') + ' block / line / curved / ring (a ' +
                             'ring\'s two ends are opposite corners of its box — ' + K('⇧') +
                             ' makes it a circle) · <u>b</u>end · colour · ◻ strength · ' +
                             '<u>s</u>tarts / <u>e</u>nds at the playhead, like a caption') +
        head('The clip') +
        // (dev0749) One row of left-hand keys: the two marks on the outside,
        // the frame-step between them. ⇧A / ⇧B no longer mark anything.
        row(K('a') + ' / ' + K('f'),
                             'set start / end of clip at the position of the current ' +
                             'frame (again to clear) — same as the A and B buttons') +
        row(K('⇧A'),         'the WHOLE video — A on the first frame, B on the last. ' +
                             'Works with crop closed too, which is the quick way to ' +
                             'trim-copy or re-encode a file end to end.') +
        row(K('s') + ' or ' + K('←') + ' / ' + K('d') + ' or ' + K('→'),
                             'step one frame back or forward (pauses first)') +
        row(K('⇧←') + K('⇧→'), 'jump to the start / end of the clip') +
        row('Ctrl+' + K('←') + ' / Ctrl+' + K('→'),
                             'previous / next keyframe (pauses first). Keyframes are ' +
                             'where a lossless trim can start, and often the ' +
                             'sharpest frames: they get the most bits') +
        row('Ctrl+click',    'set start / end straight off the timeline') +
        row(K('Space'),      'play / pause. The ◀ ▶ beside A and B pause and park on ' +
                             'the mark; then Space plays the 2 s FROM A (after an A ' +
                             'nudge) or the 2 s UP TO B (after a B nudge), looping. ' +
                             'Otherwise it loops A→B until you click the bar outside ' +
                             'A→B; a click back inside re-arms it.') +
        row(K('x'),          'e<u>X</u>pand — blow the timeline up onto the cut, so ' +
                             'the whole bar is A–B (plus 15% either side, so both ' +
                             'marks can still be dragged outward). A:2.7 to B:4.9 ' +
                             'in a two-minute clip is thirty pixels of bar; zoomed ' +
                             'it is the whole screen, and Ctrl-click lands where it ' +
                             'looks like it lands. The bar goes amber-edged with the ' +
                             'cut lit and the margins blacked out, and the chip says ' +
                             'the magnification (↔ A–B 55×). Nothing about playback ' +
                             'or the render changes. The ruler is FIXED once set — ' +
                             'nudge a mark and it moves across it; press ' + K('x') + ' twice ' +
                             'to re-fit onto wherever the cut has got to.') +
        head('Colour') +
        row(K('B'),          'the colour panel — warmth, tint, brightness, contrast, ' +
                             'saturation and gamma, live ON THE FRAME as you drag. ' +
                             'What you see is what gets encoded: the preview and the ' +
                             'render do the same arithmetic in the same colour space.') +
        row('⚖ auto',        'white balance from the picture itself — ffmpeg averages ' +
                             'what is inside the crop box and neutralises the cast. A ' +
                             'starting point for a blue or green dive, not the last ' +
                             'word; tune on from there.') +
        row('◧ before',      'hold to see the picture ungraded') +
        row('presets',       'save a grade under a name and drop it on the next clip — ' +
                             'one dive shares one cast, so this is the point. ' +
                             'Right-click an entry in the list to delete it.') +
        row('HDR footage',   'a phone that shoots HLG or HDR10 (most recent flagships, ' +
                             'by default) is tone-mapped to SDR before the grade, so the ' +
                             'render matches what you graded rather than the violet ' +
                             'ffmpeg sees in raw HDR. The saved clip is then plain ' +
                             'BT.709 that plays anywhere. An UNGRADED crop is untouched ' +
                             'and stays HDR. Preview and file agree to about 2 levels on ' +
                             'ordinary footage, ~15 on HDR — the browser and ffmpeg ' +
                             'disagree slightly about out-of-gamut colour.') +
        row('one light',     'no white balance can invent a colour the camera never ' +
                             'recorded. Under a single-colour lamp — a blue aquarium ' +
                             'LED, say — the red channel is empty, and pulling it up ' +
                             'only amplifies noise. ⚖ says so when it sees it.') +
        row('🎨 graded',     'the bar chip turns amber whenever a grade is loaded. The ' +
                             'grade STAYS as you move between clips and across a ' +
                             'reload, which is what the chip is there to tell you — ' +
                             '↺ in the panel puts it back to neutral.') +
        head('The output') +
        row(K('M'),  'audio on / off in the SAVED clip — the bar says which, ' +
                     'and it starts off. (Muting the player is the toolbar 🔇.)') +
        row('res',   '2160p (4K) · 1440p (2K) · 1080p · 720p · 480p · Same') +
        row('CRF',   'lower = better + bigger · starts at 26 · Slow = smaller, slower') +
        row('⚠',     'the chip at the FAR LEFT of the bar, carrying the factor ' +
                     '(“1.50× enlarged”): the output is bigger than the crop — or ' +
                     'than the zoom box, once armed, since that is the ' +
                     'tightest the shot gets. Pixels would be enlarged: grow ' +
                     'the box or drop the res. It warns, it does not block.') +
        head('Finish') +
        row(K('G'),   'render (or the Crop button) — lands beside the source as ' +
                      '<i>what you call it</i>_<i>name</i>_crop.mp4') +
        row(K('J'),   'this FRAME as a JPEG (or the JPG button) — same crop, tilt, ' +
                      'resolution, grade and captions the clip would get, at ' +
                      'quality 90, beside the source as ' +
                      '<i>what you call it</i>_<i>name</i>_crop.jpg. A/B plays no ' +
                      'part: what you get is the frame under the playhead, so ' +
                      'pause where you want it first.') +
        row('the .xmp', 'each mp4 render gets a sidecar of the same name, carrying ' +
                      'the original’s date, place and camera plus a note saying which ' +
                      'file it was cut from — that is what digiKam reads. (dev0960) ' +
                      'A JPEG does not: ' + K('J') + '’s frame carries all of it ' +
                      'inside the file instead.') +
        row('inside the file', 'the clip itself keeps the capture date, the GPS fix and ' +
                      'the phone’s own keys, and is re-stamped with the camera name and ' +
                      'model afterwards. A cropped picture keeps its whole EXIF block. ' +
                      'So a render that gets separated from its sidecar still knows ' +
                      'when and where it was shot.') +
        row('the dates',  'the file’s modified and created dates are set back to the ' +
                      'original’s, on the render and its sidecar both, so a folder ' +
                      'sorted by date files them beside the footage') +
        row(K('W'),   'this panel: full width / narrow') +
        row(K('C'),   'close crop, hand the show back to the slideshow') +
        row(K('Esc'), 'close the video entirely')
  );
}

// (dev1517) The crop sheet AS DATA, for the Ctrl+K lists (helpfloat.js cpIndex):
// { image, rows: [{ k, d, group }] } while a crop overlay is open, else null.
// Made by the same two functions as the sheet, with callbacks that collect
// text where the sheet's write table rows, so the two cannot drift apart.
function _vpCropHelpData() {
  if (!_vpCropHolding()) return null;
  const rows = [];
  let group = '';
  const M = '\u0001';
  const plain = h => String(h).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const K = k => M + k + M;
  const row = (keys, txt) => {
    rows.push({ k: plain(keys).split(M).join(' ').replace(/\s+/g, ' ').trim(),
                d: plain(txt).split(M).join('').replace(/\s+/g, ' ').trim(), group: group });
    return '';
  };
  const head = t => { group = plain(t).split(M).join('').replace(/\s+/g, ' ').trim(); return ''; };
  const imageMode = !!(_vpState && _vpState.imageMode);
  if (imageMode) _vpCropHelpImageRows(K, row, head); else _vpCropHelpVideoRows(K, row, head);
  return { image: imageMode, rows: rows };
}
window._vpCropHelpData = _vpCropHelpData;

function _vpCropHelpShow() {
  _vpCropHelpWide = false;               // (dev0725) every session starts narrow
  let el = document.getElementById('vp-crop-help');
  if (el) { el.style.display = ''; _vpCropHelpApplyWidth(el); return; }

  const K = k =>
    '<kbd style="display:inline-block;min-width:13px;padding:1px 5px;margin:0 1px;' +
    'background:#1d3149;border:1px solid #6af;border-radius:3px;color:#cfe;' +
    'font:11px ui-monospace,Consolas,monospace;text-align:center;">' + k + '</kbd>';
  // (dev0749) Back to the table, because NARROW has to stay as it was: auto
  // layout lets the sheet run wider than the 290px panel rather than squeezing
  // every description into a column three words across, and that is what keeps
  // the whole cheat-sheet on screen at a glance instead of behind a scrollbar.
  // dev0748's grid forced the wrap and cost exactly that.
  //
  // The full-width gully is fixed where it actually happens — see the
  // table-layout switch in _vpCropHelpApplyWidth, which pins the key column
  // only when the panel is wide enough for pinning to mean anything.
  const row = (keys, txt) =>
    '<tr><td style="padding:2px 9px 2px 0;white-space:nowrap;vertical-align:top;">' + keys +
    '</td><td style="padding:2px 0;color:#b9c6d6;">' + txt + '</td></tr>';
  const head = t =>
    '<tr><td colspan="2" style="padding:9px 0 3px;color:#6af;font-weight:bold;' +
    'border-bottom:1px solid rgba(102,170,255,0.28);">' + t + '</td></tr>';

  // (dev0744) A still gets its own sheet. Half the video one is about time —
  // A/B, frame-stepping, pauses, the zoom's landing frame — and listing keys
  // that do nothing here would be worse than listing nothing.
  const imageMode = !!(_vpState && _vpState.imageMode);

  el = document.createElement('div');
  el.id = 'vp-crop-help';
  // (dev0720) Width comes from _vpCropHelpApplyWidth below (narrow by default,
  // W widens); everything else is fixed.
  el.style.cssText = [
    'position:fixed', 'max-height:86vh', 'overflow-y:auto',
    'background:rgba(14,14,28,0.95)', 'border:1px solid #4af', 'border-radius:9px',
    'color:#dfe6f0', 'font:12px ui-monospace,Consolas,monospace',
    'box-shadow:0 8px 32px rgba(0,0,0,0.9)', 'z-index:' + VP_CROP_HELP_Z,
    'user-select:none'
  ].join(';') + ';';
  el.innerHTML =
    '<div id="vp-crop-help-bar" style="display:flex;align-items:center;gap:6px;cursor:move;' +
      'padding:6px 8px;background:rgba(40,70,110,0.55);border-radius:8px 8px 0 0;' +
      'border-bottom:1px solid rgba(102,170,255,0.35);">' +
      '<span style="flex:1;font-weight:bold;color:#8ef;">' +
        (imageMode ? '✂ Crop this picture' : '✂ Crop &amp; trim') + '</span>' +
      '<span id="vp-crop-help-wide" title="Full width / narrow (W)" ' +
        'style="cursor:pointer;padding:0 4px;color:#ccc;">⇔</span>' +
      '<span id="vp-crop-help-close" title="Close this help (H) — the crop stays open (C closes that)" ' +
        'style="cursor:pointer;padding:0 4px;color:#ccc;">✕</span>' +
    '</div>' +
    '<div style="padding:8px 10px 11px;">' +
      '<div style="color:#8ef;opacity:0.85;margin-bottom:2px;">' +
        'Slideshow is held — it will not advance off this ' +
        (imageMode ? 'picture' : 'video') + ' until ' +
        (imageMode ? K('Esc') : K('C')) + ' closes crop.' +
      '</div>' +
      '<table id="vp-crop-help-table" style="border-collapse:collapse;width:100%;">' +
        '<colgroup><col id="vp-crop-help-c1"><col></colgroup>' +
        (imageMode ? _vpCropHelpImageRows(K, row, head) : '') +
        (imageMode ? '' : _vpCropHelpVideoRows(K, row, head)) +
      '</table>' +
    '</div>';
  document.body.appendChild(el);

  // Restore the last position; default to the upper right, clear of the
  // crop toolbar which centers itself over the rect.
  let pos = null;
  try { pos = JSON.parse(localStorage.getItem(VP_CROP_HELP_POS_KEY) || 'null'); } catch (_) {}
  el.style.left = ((pos && Number.isFinite(pos.x)) ? pos.x : (window.innerWidth - 306)) + 'px';
  el.style.top  = ((pos && Number.isFinite(pos.y)) ? pos.y : 64) + 'px';
  _vpCropHelpApplyWidth(el);   // (dev0720) also clamps

  // Clicks must not reach #gridFullscreen's handler (which would close V).
  el.addEventListener('click', e => e.stopPropagation());
  // (dev0870) ✕ takes the CHEAT-SHEET down, nothing else. It used to call
  // _vpCropToggle, so dismissing the help closed the crop session with it —
  // which is not what a ✕ on a help panel means anywhere else in the app.
  // C still closes the crop; H brings this back.
  el.querySelector('#vp-crop-help-close').addEventListener('click', e => {
    e.stopPropagation();
    _vpCropHelpHide();
  });
  el.querySelector('#vp-crop-help-wide').addEventListener('click', e => {
    e.stopPropagation();
    _vpCropHelpToggleWidth();
  });

  const bar = el.querySelector('#vp-crop-help-bar');
  let drag = null;
  bar.addEventListener('pointerdown', e => {
    if (e.target.id === 'vp-crop-help-close' || e.target.id === 'vp-crop-help-wide') return;
    e.preventDefault(); e.stopPropagation();
    const b = el.getBoundingClientRect();
    drag = { dx: e.clientX - b.left, dy: e.clientY - b.top };
    try { bar.setPointerCapture(e.pointerId); } catch (_) {}
  });
  bar.addEventListener('pointermove', e => {
    if (!drag) return;
    el.style.left = (e.clientX - drag.dx) + 'px';
    el.style.top  = (e.clientY - drag.dy) + 'px';
  });
  bar.addEventListener('pointerup', e => {
    if (!drag) return;
    try { bar.releasePointerCapture(e.pointerId); } catch (_) {}
    drag = null;
    _vpCropHelpClamp(el);
    try {
      localStorage.setItem(VP_CROP_HELP_POS_KEY, JSON.stringify({
        x: parseFloat(el.style.left) || 0, y: parseFloat(el.style.top) || 0
      }));
    } catch (_) {}
  });
}

// (dev0744) The cheat-sheet for a still. Same table helpers the video sheet
// uses (passed in rather than re-derived), so the two panels stay one look.
function _vpCropHelpImageRows(K, row, head) {
  return head('The frame') +
    row('it opens WHOLE', 'the box IS the picture, and nothing is locked to a ratio. ' +
                         'Drag one corner to put that corner where you want it, then ' +
                         'the opposite one — <b>two drags and the crop is drawn</b>.') +
    row('drag inside / a corner', 'move the whole box / pull that corner on its own') +
    row('drag a SIDE',   'pull one edge on its own — the bar chip names the shape ' +
                         'you are landing on as you go') +
    row(K('⇧T'),         'LOCK the shape it is in now, and scale that from the corners ' +
                         '— or press it again to let go') +
    row(K('T'),          'lock 16:9 / 9:16 instead — worth it for a picture headed ' +
                         'for a grid cell, which is the one place a free shape costs ' +
                         'you something') +
    row(K('⇧F'),         'back to the WHOLE picture, if you have drawn a box and want ' +
                         'to start again') +
    row(K('1') + K('2'), 'tilt ∓0.5° to straighten a horizon') +
    row('knob / ⟲',      'drag to tilt · wheel ±0.1° · double-click = level') +
    head('Text on the picture') +
    row(K('E'),          'new text box — burned into the saved file') +
    row('click inside',  'type. No hotkeys while you do — ' + K('↑') + K('↓') +
                         ' size the type, click outside to finish') +
    row('drag it / ↔',   'move the box / drag a side grip to set the wrap width — ' +
                         'the wrap you see is the wrap you get. ✕ removes it.') +
    row('right-click it', 'drop a ⬇ or ⬆ arrow at the cursor, or <b>◻ strength</b>: ' +
                         'fade the letters AND their outline together. 100% is a ' +
                         'caption; 35% or 20% is a watermark you can see through.') +
    row('Aa font',       'on that same menu — ten stock faces, each row set in the ' +
                         'font it offers, so you pick by eye. It is per box, and the ' +
                         'last one picked is what the next box opens in. A box holding ' +
                         '⬇ ⬆ is kept in Segoe UI Symbol, the only face that has them.') +
    row('▾ saved text',  'every caption you finish is remembered. Pick one off the ' +
                         'bar to drop it on this picture — type your credit line ' +
                         'once and it is there for every photograph after.') +
    // (dev1086)
    head('Arrows') +
    row(K('⇧E') + ' / ➘', 'new arrow — a shape, not a letter, so it points any way and ' +
                         'saves exactly as drawn') +
    row('drag it',       'move it. Drag its round ends to aim and size it (green = tail, ' +
                         'red = tip); hold ' + K('⇧') + ' to snap to 15°') +
    row(K('↑') + K('↓') + ' / wheel', 'thicker / thinner · ' + K('Del') + ' or ✕ removes it · ' +
                         K('Esc') + ' lets go of it') +
    row('right-click it', K('1') + '–' + K('4') + ' block / line / curved / ring (a ring\'s ' +
                         'two ends are opposite corners of its box — ' + K('⇧') + ' makes it a ' +
                         'circle) · <u>b</u>end · colour · ◻ strength') +
    head('Or make it move') +
    row(K('M'),          'still → 🎬 mp4 → 🎞 gif → still (the bar chip says which)') +
    row(K('Z'),          'the amber box = where the zoom ENDS. The clip glides from ' +
                         'the whole crop into it, landing on the last frame. Each ' +
                         'press opens the zoom card (steps + what it will do), which ' +
                         'stays up until its ✕.') +
    row('duration',      'next to the chip: 2–10s. Without a zoom box the picture ' +
                         'is simply held for that long.') +
    row('gif vs mp4',    'gif is 15fps and carries its own palette — keep it short ' +
                         'and small. mp4 is 30fps, h264, silent.') +
    head('Colour') +
    row(K('B'),          'the colour panel — warmth, tint, brightness, contrast, ' +
                         'saturation and gamma, live ON THE PICTURE as you drag. What ' +
                         'you see is what gets written.') +
    row('⚖ auto',        'white balance from the picture itself — ffmpeg averages what ' +
                         'is inside the crop box and neutralises the cast.') +
    row('◧ before',      'hold to see it ungraded') +
    row('presets',       'save a grade under a name and drop it on the next picture; ' +
                         'right-click an entry in the list to delete it') +
    row('HDR stills',    'an HLG/HDR photograph is tone-mapped to SDR before the ' +
                         'grade, so what is written matches what you graded') +
    row('🎨 graded',     'the amber bar chip means a grade is loaded — it stays as you ' +
                         'move between pictures, and ↺ in the panel clears it. A graded ' +
                         'save can never be lossless: it is new pixels by definition.') +
    head('The output') +
    row('⧉ lossless',    'jpegtran copies the JPEG’s blocks straight across — the ' +
                         'pixels that survive the crop are the ORIGINAL pixels, not ' +
                         're-compressed ones. The box is snapped to the 16px block ' +
                         'grid so the cut lands exactly where you drew it.') +
    row('↻ re-encode',   'a tilt, a caption, a clip, a resolution other than ' +
                         '<i>Same</i>, a non-JPEG, or an EXIF-rotated original — none ' +
                         'can be done by copying blocks, so ffmpeg redraws the picture ' +
                         'at high quality. The chip on the bar says which one is armed ' +
                         'before you commit.') +
    row('res',           'output size, in PIXELS — each option says what it would ' +
                         'produce for the box as it stands, and marks with ↑ the ' +
                         'ones that would enlarge it. Starts on <i>same</i>, which ' +
                         'is the one that keeps a crop lossless.') +
    row('⚠',             'the FAR-LEFT bar chip, carrying the factor: the output is ' +
                         'BIGGER than the box, so pixels would be enlarged for ' +
                         'nothing. Grow the box or drop the res.') +
    head('Finish') +
    row(K('G'),          'save (or the Crop button) — lands beside the picture as ' +
                         '<i>what you call it</i>_<i>name</i>_crop, numbered if that ' +
                         'name is taken') +
    row('no .xmp',       '(dev0960) a crop gets NO sidecar. It does not need one: the ' +
                         'original’s date, place and camera are written INSIDE the ' +
                         'saved picture, where a copy or an upload cannot separate ' +
                         'them from it. A clip still gets its sidecar — an mp4 ' +
                         'genuinely comes out of ffmpeg knowing none of that.') +
    row(K('W'),          'this panel: full width / narrow') +
    row(K('C'),          'grade OFF / ON, keeping the slider values — the quick ' +
                         '“is it actually better?”, and the switch that decides ' +
                         'whether this crop can be lossless') +
    row(K('R'),          'turn the picture a quarter clockwise (⇧R the other way; ' +
                         'the ⟳ chip clicks too). The crop box and the locked ' +
                         'shape turn with it. Stays LOSSLESS on a JPEG whose ' +
                         'edges are multiples of 16 — otherwise the chip says ' +
                         'so and it re-encodes, because a turn off the block ' +
                         'grid moves the picture rather than failing. Remembered ' +
                         'per file, last 20. Pictures opened from disk only') +
    row(K('Esc'),        'close crop, hand the show back to the slideshow');
}

// Keep the panel on screen — a saved position can outlive the window size that
// produced it, and a drag can park the title bar past an edge (unreachable).
function _vpCropHelpClamp(el) {
  const w = el.offsetWidth || 290, h = el.offsetHeight || 200;
  const x = Math.max(4, Math.min(window.innerWidth  - w - 4, parseFloat(el.style.left) || 0));
  const y = Math.max(4, Math.min(window.innerHeight - h - 4, parseFloat(el.style.top)  || 0));
  el.style.left = x + 'px';
  el.style.top  = y + 'px';
}

function _vpCropHelpHide() {
  const el = document.getElementById('vp-crop-help');
  if (el) el.remove();
}

// (dev0870) H, while a crop overlay is open, is the crop's OWN help — the
// floating context panel would otherwise answer with the video player's keys,
// which are not the ones on screen. helpfloat.js calls this first and stands
// down when it returns true.
function _vpCropHelpToggle() {
  if (!_vpCropHolding()) return false;
  if (document.getElementById('vp-crop-help')) _vpCropHelpHide();
  else _vpCropHelpShow();
  return true;
}
window._vpCropHelpToggle = _vpCropHelpToggle;
window._vpCropHolding    = _vpCropHolding;

// (dev0867) The node the colour preview goes on. In video mode that is the
// <video>; on a still, player.el is _vpImgAdapter's plain object (getters that
// pretend to be a video), so the real element has to come from _img.
function _vpColorMediaEl() {
  if (!_vpState) return null;
  const el = _vpState.imageMode
    ? _vpState._img
    : (_vpState.player && _vpState.player.el);
  // An embed's `player` is the provider's own object and its `el` is not a
  // node — grade nothing there rather than throw.
  return (el && el.nodeType === 1) ? el : null;
}

// (dev0867) What ⚖ auto measures: the source file, the rect on screen, and the
// frame being looked at. Returns null when there is nothing on disk to measure
// — an embed or a row with no path — and the button says so rather than
// guessing.
//
// The rect is clamped into the frame because ffmpeg refuses a crop that runs
// past the edge, and a bled rect (Q) deliberately does. An EXIF-rotated still
// sends NO rect at all: the stored pixels are not the ones on screen, so the
// honest answer there is the average of the whole picture.
window._vpColorAutoContext = function () {
  const s = _vpState && _vpState.crop;
  if (!s) return null;
  const row = window._vpCurrentRow || (_vpState && _vpState.row);
  const rel = String((row && (row.comment || row.VidTitle)) || '');
  if (!rel) return null;
  const abs = _vpCropResolveAbsPath(rel);
  if (!abs) return null;
  const vid = _vpState.player && _vpState.player.el;
  const VW = (vid && vid.videoWidth)  || 0;
  const VH = (vid && vid.videoHeight) || 0;
  const out = { input: abs, atSec: 0 };
  if (!_vpState.imageMode && vid && Number.isFinite(vid.currentTime)) {
    out.atSec = Math.max(0, vid.currentTime);
  }
  if (VW && VH && !(s._exif > 1)) {
    const even = n => Math.max(2, Math.round(n / 2) * 2);
    const x = Math.max(0, Math.min(VW - 2, Math.round(s.frac.x * VW)));
    const y = Math.max(0, Math.min(VH - 2, Math.round(s.frac.y * VH)));
    out.crop = { x, y,
                 w: Math.min(even(s.frac.w * VW), VW - x),
                 h: Math.min(even(s.frac.h * VH), VH - y) };
  }
  return out;
};

// (dev1091) The crop's short side as it is DISPLAYED, in the media element's
// own (untransformed) CSS pixels — the unit the colour tool's preview blur is
// measured in. The render's Clarity/Sharpen radius is a fraction of the output
// frame's short side, so the preview's must be the same fraction of this.
// object-fit: contain, hence the smaller of the two scales. The rect is
// clipped to the frame first (a bled rect renders only its intersection).
window._vpColorCropShortCss = function () {
  const st = _vpState && _vpState.crop;
  const el = _vpColorMediaEl();
  if (!st || !st.frac || !el) return 0;
  const VW = el.videoWidth  || el.naturalWidth  || 0;
  const VH = el.videoHeight || el.naturalHeight || 0;
  const cw = el.clientWidth, ch = el.clientHeight;
  if (!(VW > 0 && VH > 0 && cw > 0 && ch > 0)) return 0;
  const k = Math.min(cw / VW, ch / VH);
  const ef = _vpEffFrac(st);
  return Math.min(ef.w * VW, ef.h * VH) * k;
};

// (dev1093) ── The Clarity/Sharpen area box, as the colour tool sees it ─────
// The box lives in the crop state (state.detailArea, fractions of the crop
// rect); vpcolor.js asks for it in two shapes — the OUTPUT frame's fractions
// for the render payload, and the media element's own CSS pixels for the SVG
// preview — and is told when it moves.
function _vpDetailAreaChanged() {
  if (typeof window.vpColorAreaChanged === 'function') window.vpColorAreaChanged();
}
// ▭ chip in the colour panel: draw a box (a generous middle) or take it away.
window._vpDetailAreaToggle = function () {
  const st = _vpState && _vpState.crop;
  if (!st) return false;
  // (dev1103) Four free corners; it starts as the old generous middle box.
  st.detailArea = st.detailArea ? null : { q: [[0.2, 0.15], [0.8, 0.15], [0.8, 0.85], [0.2, 0.85]] };
  if (st.paintArea) st.paintArea();
  _vpDetailAreaChanged();
  return !!st.detailArea;
};
window._vpDetailAreaOn = function () {
  return !!(_vpState && _vpState.crop && _vpState.crop.detailArea);
};
// (dev1103) A shape squeezed to (nearly) nothing counts as no area at all, in
// the preview and the render alike, so the two cannot disagree about it.
// Shoelace area in crop fractions; 0.0004 = a 2% × 2% square.
function _vpDetailAreaLive(a) {
  if (!a || !Array.isArray(a.q) || a.q.length !== 4) return false;
  let s = 0;
  for (let i = 0; i < 4; i++) {
    const p = a.q[i], n = a.q[(i + 1) % 4];
    s += p[0] * n[1] - n[0] * p[1];
  }
  return Math.abs(s) / 2 >= 0.0004;
}
// For the render: the four corners as fractions of what gets rendered (a bled
// rect renders only its overlap with the frame, so a corner can fall a little
// outside 0..1 there — the proxy's mask simply clips it).
window._vpDetailArea = function () {
  const st = _vpState && _vpState.crop;
  const a = st && st.detailArea;
  if (!_vpDetailAreaLive(a)) return null;
  const f = st.frac, ef = _vpEffFrac(st);
  const r = n => +Math.max(-1, Math.min(2, n)).toFixed(5);
  return { q: a.q.map(p => [r((f.x + p[0] * f.w - ef.x) / ef.w),
                            r((f.y + p[1] * f.h - ef.y) / ef.h)]) };
};
// For the preview: the corners in the media element's own (untransformed) CSS
// pixels, object-fit: contain, plus the element's size — the units the SVG
// filter is read in. (dev1103) A tilted crop's corners are turned with it
// about the rect's centre, as the rect is drawn on screen, so the preview
// shows the area exactly where the straightened render will have it.
window._vpDetailAreaCss = function () {
  const st = _vpState && _vpState.crop;
  const a = st && st.detailArea;
  const el = _vpColorMediaEl();
  if (!_vpDetailAreaLive(a) || !el) return null;
  const VW = el.videoWidth  || el.naturalWidth  || 0;
  const VH = el.videoHeight || el.naturalHeight || 0;
  const cw = el.clientWidth, ch = el.clientHeight;
  if (!(VW > 0 && VH > 0 && cw > 0 && ch > 0)) return null;
  const k = Math.min(cw / VW, ch / VH);
  const ox = (cw - VW * k) / 2, oy = (ch - VH * k) / 2;
  const f = st.frac;
  const th = (st.angle || 0) * Math.PI / 180, ct = Math.cos(th), sn = Math.sin(th);
  const cx = ox + (f.x + f.w / 2) * VW * k, cy = oy + (f.y + f.h / 2) * VH * k;
  const pts = a.q.map(p => {
    const dx = (p[0] - 0.5) * f.w * VW * k, dy = (p[1] - 0.5) * f.h * VH * k;
    return [cx + dx * ct - dy * sn, cy + dx * sn + dy * ct];
  });
  return { pts, cw, ch };
};

// (dev0867) The grade's token for the sidecar description, or ''.
function _vpColorToken() {
  return (typeof window.vpColorDetailToken === 'function') ? window.vpColorDetailToken() : '';
}

function _vpCropToggle() {
  if (!_vpState || !_vpState.crop) return;
  const s = _vpState.crop;
  const isOpening = (s.el.container.style.display === 'none');
  // (dev0724) Closing on top of a half-typed caption must hand the keyboard
  // back, or the next bare letter goes into an invisible field.
  if (!isOpening && s.endTextEdit) s.endTextEdit();
  s.el.container.style.display = isOpening ? '' : 'none';
  // (dev0718) Trade the slideshow's chrome for the crop cheat-sheet, and take
  // the show off autopilot so it can't advance mid-edit. Both directions are
  // driven from here, so C is the single switch between the two modes.
  if (typeof window._slideshowCropHold === 'function') {
    try { window._slideshowCropHold(isOpening); } catch (_) {}
  }
  // (dev0870) The cheat-sheet is now ASKED for, not assumed: opening a crop —
  // especially the automatic one a ?vect= file manager hand-off opens — used to
  // land with a panel over the picture that had to be dismissed every time. H
  // toggles it (see _vpCropHelpToggle), and closing the crop takes it down.
  // (dev0872) …and it says nothing about itself when it opens. H is the help
  // key on every screen in the app, so a crop announcing its own is noise.
  if (!isOpening) { _vpCropHelpHide(); _vpKenCardHide(); }   // (dev1080) + the Z card
  const sc = document.getElementById('vp-swipe-catcher');
  const host = s.el.container.parentElement;
  if (isOpening) {
    if (sc) {
      s._savedSCPE = sc.style.pointerEvents;
      s._savedSCCursor = sc.style.cursor;
      sc.style.pointerEvents = 'none';
      sc.style.cursor = 'default';
    }
    if (host) host.style.transform = '';
    // (dev0908) Every crop session starts on the whole frame. The magnifier is
    // a way of LOOKING at this clip, not a setting that should follow you to
    // the next one.
    if (s.resetView) s.resetView();
    if (s.paint) s.paint();   // (dev0320) reposition bar now it's visible (offsetWidth valid)
    // (dev0867) Hand the colour tool the element it grades — the <video>, or on
    // a still the <img> itself (player.el there is the adapter object, not a
    // node). A sticky grade from the last clip comes back on at this moment.
    if (typeof window.vpColorMount === 'function') window.vpColorMount(_vpColorMediaEl());
  } else {
    // (dev0867) …and take the preview filter off again. Not tidiness: the
    // slideshow REUSES its <img>, so a filter left behind would tint the show.
    if (typeof window.vpColorUnmount === 'function') window.vpColorUnmount();
    if (sc) {
      sc.style.pointerEvents = s._savedSCPE || '';
      sc.style.cursor = s._savedSCCursor || '';
    }
    if (s.resetView) s.resetView();   // (dev0908) hand the picture back at 1x
    // (dev0744) On a still there is nothing left underneath to keep the state
    // alive for — closing the crop IS ending the session, whether it came from
    // C, the bar's ✕ or the cheat-sheet's. _vpImageCropClose guards re-entry.
    if (_vpState.imageMode) window._vpImageCropClose();
  }
  // (dev0919) The zoom's timeline markers belong to an OPEN crop — take them
  // down with it, or a closed overlay leaves two amber lines on the bar with
  // nothing on screen to explain them.
  _vpUpdateABLines();
}

// (dev0719) Toggle whether the RENDERED clip keeps its soundtrack (chip + M).
// Default off: these crops are mostly silent b-roll, and a wrong default that
// costs an audio track is easier to notice than one that smuggles it in.
// Only the crop path honors it — the lossless trim (crop closed) always
// stream-copies audio, and its switch isn't on screen to say otherwise.
function _vpCropToggleAudio() {
  if (!_vpState || !_vpState.crop) return;
  const s = _vpState.crop;
  s.audio = !s.audio;
  if (s.paintExpand) s.paintExpand();   // (dev0925) the bar's scale changed with it
  if (s.paintAudio) s.paintAudio();
  if (typeof toast === 'function') {
    toast(s.audio ? '🔊 saved clip keeps its audio' : '🔇 saved clip will be silent', 1400);
  }
}

// (dev0925) x — eXpand. Blow the timeline up onto the A→B cut so the
// marks can be placed properly, and press it again to get the whole video back.
// The player and the render are untouched: A→B still loops, the save still
// cuts A→B. This is a magnifier over the ruler, nothing more.
function _vpCropToggleExpand() {
  if (!_vpState || !_vpState.crop) return;
  const s = _vpState.crop;
  if (_vpState.abExpand) {
    _vpState.abExpand = false;
    _vpState.tlWin = null;
  } else {
    if (_vpState.aPoint == null || _vpState.bPoint == null) {
      if (typeof toast === 'function') {
        toast('set A and B first — there is nothing to zoom into', 2200);
      }
      return;
    }
    const fit = _vpTlFitWindow();
    if (!fit) {
      if (typeof toast === 'function') {
        toast('A and B are too close together to zoom into', 2200);
      }
      return;
    }
    _vpState.abExpand = true;
    _vpState.tlWin = fit;
  }
  if (s.paintExpand) s.paintExpand();
  // The marks, the shading and the border all live off the window, so re-place
  // them now rather than on the next 250ms tick.
  _vpUpdateABLines();
  _vpState.markersToken = null;   // and redraw any segment bands at the new scale
  // Report what the BAR is doing, never what the flag says.
  const w = _vpTlWindow();
  if (typeof toast === 'function') {
    if (w.zoomed) {
      const dur = _vpDurNow() || 0;
      const mag = (dur > 0) ? (dur / w.span) : 1;
      toast('↔ timeline zoomed to the cut — ' + w.span.toFixed(1) + 's across the bar ('
        + (mag >= 10 ? Math.round(mag) : mag.toFixed(1)) + '×)', 2000);
    } else {
      toast('↔ timeline back to the whole video', 1600);
    }
  }
}

// (dev0789) V — cycle the deshake strength. Every step costs field of view
// (vidstab zooms to hide the correction), so this is a dial rather than a
// switch. Measured on a 4K handheld clip: medium cut the residual wobble 2.1x
// for ~3% zoom, strong only reached 2.3x and took ~7% — hence the hint.
const _VP_DESHAKE_STEPS = ['off', 'light', 'medium', 'strong'];
// (dev0908) The keyboard's way into the magnifier — see setZoom/stepZoom in
// _vpMountCropOverlay. dir > 0 in, dir < 0 out, 0 = straight back to 1x.
function _vpCropStepZoom(dir) {
  if (!_vpState || !_vpState.crop) return;
  const s = _vpState.crop;
  if (s.stepZoom) s.stepZoom(dir);
}

// (dev1033) De-screen strength — see DESCREEN_BANDS in proxy.js for what each
// step removes and what it costs. A dial for the same reason as deshake: every
// step up trades a little sharpness for less of the screen.
const _VP_DESCREEN_STEPS = ['off', 'light', 'medium', 'heavy'];
function _vpCropCycleDescreen() {
  if (!_vpState || !_vpState.crop) return;
  const s = _vpState.crop;
  if (s.imageMode) return;             // stills go through a different renderer
  const i = _VP_DESCREEN_STEPS.indexOf(s.descreen || 'off');
  s.descreen = _VP_DESCREEN_STEPS[(i + 1) % _VP_DESCREEN_STEPS.length];
  if (s.paintDescreen) s.paintDescreen();
  if (typeof toast === 'function') {
    toast(s.descreen === 'off'
      ? '▦ de-screen off'
      : '▦ de-screen ' + s.descreen + ' — the grid is measured across A→B before the render', 1800);
  }
}

function _vpCropCycleDeshake() {
  if (!_vpState || !_vpState.crop) return;
  const s = _vpState.crop;
  if (s.imageMode) return;             // a still has no camera path
  const i = _VP_DESHAKE_STEPS.indexOf(s.deshake || 'off');
  s.deshake = _VP_DESHAKE_STEPS[(i + 1) % _VP_DESHAKE_STEPS.length];
  if (s.paintDeshake) s.paintDeshake();
  if (typeof toast === 'function') {
    toast(s.deshake === 'off'
      ? '〰 deshake off'
      : '〰 deshake ' + s.deshake + ' — adds an analysis pass before the render', 1600);
  }
}

// (dev0725) ⇧F — the whole frame, no crop. Drops the 16:9 / 9:16 lock and takes
// the source's own shape, so the render is a straight trim (plus whatever zoom,
// tilt and text are armed) at the full picture. The aspect flag still has to be
// right either way: it decides which side `resHeight` scales, and it is the
// SHORT one. T afterwards goes back to a locked 16:9 / 9:16 rect.
function _vpCropFullFrame() {
  if (!_vpState || !_vpState.crop) return;
  const s = _vpState.crop;
  const vid = _vpState.player && _vpState.player.el;
  if (!vid) return;
  const VW = vid.videoWidth || 16, VH = vid.videoHeight || 9;
  if (s.track.on && s.track.keys.length) {
    if (typeof toast === 'function') toast('◈ size is locked while a track is armed — ⇧R clears it', 2600);
    return;
  }
  s.aspect = (VW >= VH) ? 'L' : 'P';
  s.frac = { x: 0, y: 0, w: 1, h: 1, ratio: 1 };   // ratio 1 in FRACTION space = the source aspect
  s.freeRatio = false;                             // (dev0790) back to a locked rect
  _vpCropPaintAspectChip(s);
  if (s.paint) s.paint();
  if (typeof toast === 'function') {
    toast('⛶ whole frame — ' + VW + ' × ' + VH + ', no crop (T returns to 16:9 / 9:16)', 2400);
  }
}

// (dev0777) ── R / ⇧R — the tracking window ───────────────────────────────────
// Stamp where the window is NOW, at the frame you are parked on. Two stamps is
// the whole feature: put the subject in the box at the start, scrub to the end,
// drag the box back onto it, stamp again. More stamps bend the path.
//
// Times are absolute video seconds, not clip-relative, so moving A or B later
// re-cuts the same track instead of invalidating it (_vpTrackClipKeys does the
// conversion at save, evaluating the path AT the marks rather than dropping the
// keys outside them).
function _vpTrackStamp() {
  if (!_vpState || !_vpState.crop || _vpState.imageMode) return;
  const s = _vpState.crop;
  const t = _vpNowSec();
  const keys = s.track.keys;
  // Re-stamping the same frame moves that key rather than stacking a second one
  // on top of it — and 0.05s is the proxy's minimum span, so anything closer
  // than that could not be rendered as two keys anyway.
  const hit = keys.findIndex(k => Math.abs(k.t - t) < 0.05);
  if (hit >= 0) {
    keys[hit].x = s.frac.x; keys[hit].y = s.frac.y;
  } else {
    keys.push({ t, x: s.frac.x, y: s.frac.y });
    keys.sort((a, b) => a.t - b.t);
  }
  const first = !s.track.on;
  s.track.on = true;
  if (s.trackStartRaf) s.trackStartRaf();
  if (s.paint) s.paint();
  if (typeof toast === 'function') {
    const n = keys.length;
    toast(first
      ? '◈ track armed — keyframe 1 at ' + t.toFixed(1) + 's. Scrub on, drag the box ' +
        'back onto the subject and press R again. Size is locked from here (⇧R clears).'
      : (hit >= 0 ? '◈ keyframe ' + (hit + 1) + ' moved (' + t.toFixed(1) + 's)'
                  : '◈ keyframe ' + n + ' at ' + t.toFixed(1) + 's — ' +
                    (n >= 2 ? 'play it back to see the framing follow' : '')),
      first ? 5200 : 2600);
  }
}

function _vpTrackClear() {
  if (!_vpState || !_vpState.crop) return;
  const s = _vpState.crop;
  if (!s.track.keys.length && !s.track.on) return;
  s.track.keys.length = 0;
  s.track.on = false;
  if (s.paint) s.paint();
  if (typeof toast === 'function') toast('◈ track cleared — the crop is static again', 2000);
}

// True when a track would be rendered, i.e. it actually moves. One keyframe (or
// several in the same place) is a static crop with extra steps.
function _vpTrackMoves(s) {
  const k = s && s.track && s.track.keys;
  if (!k || !s.track.on || k.length < 2) return false;
  return k.some(p => Math.abs(p.x - k[0].x) > 1e-6 || Math.abs(p.y - k[0].y) > 1e-6);
}

// (dev0777) ── Q — let the rect outgrow the frame ─────────────────────────────
// Turning it off has to put the rect back inside the picture, or the next save
// would still be padding a rect nothing on screen says is oversized.
function _vpCropBleedToggle() {
  if (!_vpState || !_vpState.crop) return;
  // Stills are deliberately out: the proxy's image path takes no `pad`, so a
  // bled rect there would either error or come back quietly mis-cropped. Better
  // no control than one that lies.
  if (_vpState.imageMode) return;
  const s = _vpState.crop;
  s.bleed = !s.bleed;
  if (!s.bleed && (s.frac.w > 1 || s.frac.h > 1)) {
    const ratio = s.frac.ratio || (s.frac.w / (s.frac.h || 1)) || 1;
    let w = s.frac.w, h = s.frac.h;
    if (w > 1) { w = 1; h = w / ratio; }
    if (h > 1) { h = 1; w = h * ratio; }
    s.frac.w = w; s.frac.h = h;
    s.frac.x = _vpFitAxis((1 - w) / 2, w, false);
    s.frac.y = _vpFitAxis((1 - h) / 2, h, false);
  }
  if (s.paint) s.paint();
  if (typeof toast === 'function') {
    toast(s.bleed
      ? '⇱ reach on — drag a corner PAST the edge of the picture and the crop keeps ' +
        'taking in more height. Only what is inside the picture is rendered (no black), ' +
        'so the output shape walks from 16:9 towards the source’s own. ⇧Q = full height.'
      : '⇱ reach off — the crop is back inside the picture',
      s.bleed ? 5600 : 1800);
  }
}

// ⇧Q — the reason bleed exists: grow the rect until the SHORT axis of the
// source is fully inside it. On a portrait clip with a 16:9 rect that is the
// full height of the video, which is the most of a tall subject a landscape
// crop can hold.
function _vpCropBleedFit() {
  if (!_vpState || !_vpState.crop) return;
  const s = _vpState.crop;
  const vid = _vpState.player && _vpState.player.el;
  if (!vid || !vid.videoWidth) return;
  if (s.track.on && s.track.keys.length) {
    if (typeof toast === 'function') toast('◈ size is locked while a track is armed — ⇧R clears it', 2600);
    return;
  }
  s.bleed = true;   // set directly — the toggle would toast over this one
  const ratio = s.frac.ratio || (s.frac.w / (s.frac.h || 1)) || 1;
  const cap = _vpBleedCap(s, vid.videoWidth, vid.videoHeight);
  // Full height = frac.h 1; the locked aspect then decides the width.
  let h = 1, w = Math.min(cap, h * ratio);
  h = w / ratio;
  s.frac.w = w; s.frac.h = h;
  s.frac.x = _vpFitAxis((1 - w) / 2, w, true);
  s.frac.y = _vpFitAxis((1 - h) / 2, h, true);
  if (s.paint) s.paint();
  if (typeof toast === 'function') {
    // What renders is the intersection, which at full reach IS the whole frame.
    const e = _vpEffFrac(s);
    const ow = Math.round(e.w * vid.videoWidth), oh = Math.round(e.h * vid.videoHeight);
    toast('⇱ ' + ow + ' × ' + oh + ' (' + _vpAspectLabel(ow, oh) + ') — the full height ' +
          'of the source. Drag a corner back in for anything between this and 16:9.', 4200);
  }
}

// (dev0288) Swap L↔P aspect, re-center on previous center, redraw.
function _vpCropSwapAspect() {
  if (!_vpState || !_vpState.crop) return;
  const s = _vpState.crop;
  const vid = _vpState.player && _vpState.player.el;
  if (!vid) return;
  // (dev0777) Both of these resize the rect, which a track forbids.
  if (s.track.on && s.track.keys.length) {
    if (typeof toast === 'function') toast('◈ size is locked while a track is armed — ⇧R clears it', 2600);
    return;
  }
  // (dev0790) T is also the way BACK from a free shape: the first press simply
  // re-locks, rather than swapping to the other lock and skipping past the one
  // you were most likely reaching for.
  if (s.freeRatio) {
    s.freeRatio = false;
  } else {
    s.aspect = (s.aspect === 'L') ? 'P' : 'L';
  }
  const prevCx = s.frac.x + s.frac.w / 2;
  const prevCy = s.frac.y + s.frac.h / 2;
  s.frac = _vpCropFracForAspect(s.aspect, vid);
  let nx = prevCx - s.frac.w / 2, ny = prevCy - s.frac.h / 2;
  nx = Math.max(0, Math.min(1 - s.frac.w, nx));
  ny = Math.max(0, Math.min(1 - s.frac.h, ny));
  s.frac.x = nx; s.frac.y = ny;
  _vpCropPaintAspectChip(s);
  // (dev0318) Angle is preserved across L↔P; repaint re-applies position + tilt.
  if (s.paint) s.paint();
}

// (dev0289) Crop button — wired to proxy.js /exec/ffmpeg. Computes the
// source-pixel rect + output path, POSTs it, and streams NDJSON progress
// back into the Crop button label ("45% · 1.2×"). Double-crop stacks the
// suffix (foo_crop_crop.mp4) per user preference — no strip.
//
// Overwrite policy: send overwrite:false; if ffmpeg refuses because the
// output exists (-n + "already exists" stderr), confirm() with the user
// and retry with overwrite:true. No file-exists pre-probe — one request
// path covers both new-file and re-crop.
const PROXY_BASE = 'http://127.0.0.1:8081';

// (dev0291) Resolve a slideshow-style folder-relative path
// (e.g. "MyVideos/sub/clip.mp4") to an absolute disk path.
//
// The File System Access API never hands web JS the absolute path of a
// picked folder (security feature). Slideshow stores `rootName + '/' +
// relPath` in row.comment, where rootName is the picker's display name —
// useful as a label, useless to ffmpeg. To bridge that gap we prompt the
// user once per root folder for its real disk location and cache it in
// localStorage. Subsequent crops from the same folder are silent.
//
// Returns null if the user cancels the prompt — caller aborts the crop.
// (dev0718) The prompt asks for a FOLDER, but the natural gesture is Explorer's
// "Copy as path" on the video itself. Accept either. `rest` is the file's path
// under the slideshow root, so if the answer ends with that, lopping it off
// gives the root exactly — right even when the file sits in a subfolder. If it
// doesn't match (a different file was copied), fall back to dropping a trailing
// segment that carries a media extension. That fallback is deliberately keyed
// to media extensions rather than "any dot", so a real folder like
// "M:\clips.new" is never mistaken for a filename.
//   M:\Candidates\20260803_…use.mp4  →  M:\Candidates
// Explorer wraps its copied path in quotes; those and trailing separators go too.
const _VP_MEDIA_EXT_RE = /\.(mp4|mov|webm|ogv|ogg|avi|mkv|m4v|jpe?g|png|gif|webp|avif|bmp)$/i;
function _vpCropAnswerToRoot(answer, rest) {
  const s = String(answer || '').trim().replace(/^"+|"+$/g, '').trim();
  if (!s) return '';
  const sep  = s.includes('\\') ? '\\' : '/';
  const segs = s.split(/[\\/]+/);
  while (segs.length > 1 && segs[segs.length - 1] === '') segs.pop();  // trailing sep
  const restSegs = String(rest || '').split(/[\\/]+/).filter(Boolean);
  const eq = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  let drop = 0;
  if (restSegs.length && segs.length > restSegs.length &&
      restSegs.every((r, i) => eq(segs[segs.length - restSegs.length + i], r))) {
    drop = restSegs.length;
  } else if (segs.length > 1 && _VP_MEDIA_EXT_RE.test(segs[segs.length - 1])) {
    drop = 1;
  }
  segs.length -= drop;
  let out = segs.join(sep);
  if (/^[A-Za-z]:$/.test(out)) out += sep;   // "M:" alone is CWD-relative — "M:\"
  return out;
}

// (dev0744) The same resolution WITHOUT the prompt — returns null instead of
// asking. For work that is nice to have (the engine chip's EXIF check) rather
// than work the user asked for.
function _vpCropResolveAbsPathCached(relPath) {
  if (!relPath) return null;
  if (/^[A-Za-z]:[\\/]/.test(relPath) || /^\//.test(relPath)) return relPath;
  const slashIdx = relPath.indexOf('/');
  const rootName = (slashIdx >= 0) ? relPath.slice(0, slashIdx) : relPath;
  if (!localStorage.getItem('vpDiskRoot:' + rootName)) return null;
  return _vpCropResolveAbsPath(relPath);
}

function _vpCropResolveAbsPath(relPath) {
  if (!relPath) return null;
  // Already absolute (Windows drive letter or POSIX root) → pass through.
  if (/^[A-Za-z]:[\\/]/.test(relPath) || /^\//.test(relPath)) return relPath;
  const slashIdx = relPath.indexOf('/');
  const rootName = (slashIdx >= 0) ? relPath.slice(0, slashIdx) : relPath;
  const rest     = (slashIdx >= 0) ? relPath.slice(slashIdx + 1) : '';
  const key = 'vpDiskRoot:' + rootName;
  let absRoot = localStorage.getItem(key) || '';
  if (!absRoot) {
    const answer = prompt(
      'Crop needs the absolute disk path of the folder "' + rootName + '"\n' +
      'you picked in the slideshow.\n\nExample: M:\\videos\\' + rootName + '\n\n' +
      "Pasting the VIDEO's full path works too — the file part is trimmed off.",
      ''
    );
    if (!answer) return null;
    absRoot = _vpCropAnswerToRoot(answer, rest);
    if (!absRoot) return null;
    localStorage.setItem(key, absRoot);
  }
  const sep = absRoot.includes('\\') ? '\\' : '/';
  const restSep = rest.replace(/[\\/]/g, sep);
  const joiner  = /[\\/]$/.test(absRoot) ? '' : sep;
  return rest ? (absRoot + joiner + restSep) : absRoot;
}

// (dev0291) Match ffmpeg's "no such file" / ENOENT family on stderr. Used
// to detect the case where the user cached a wrong absRoot for a folder —
// we offer to clear the cache and re-prompt.
// (dev0919) ffmpeg says plenty on stderr that is not an error, and one of those
// lines used to be read as "the file is missing". A Samsung phone clip carries
// an edit list, so the mov demuxer prints
//     st: 0 edit list 1 Cannot find an index entry before timestamp: 9819.
// on EVERY trimmed render — as a warning, about a file it has already opened
// and is reading. The old test was "any line containing 'cannot find'", so on
// footage like that a render that failed for any reason at all came back as
// "ffmpeg could not find <input>", offering to clear a disk root that was never
// wrong, while the real reason went to console.error and nowhere else.
// Measured on 20260831_101741.mp4 (Galaxy S25 Ultra): those three lines are
// printed by a run that exits 0 and writes a perfect file.
const VP_STDERR_BENIGN =
  /index entry|edit list|skipping unhandled metadata|poorly interleaved|max_interleave_delta|deprecated|estimating duration/i;

// The stderr lines that actually say something went wrong.
function _vpCropStderrBad(lines) {
  return (lines || []).filter(l => l && !VP_STDERR_BENIGN.test(l));
}

// A genuinely missing input, in ffmpeg's own words (and node's, when the spawn
// itself is what failed). Benign chatter is filtered out first.
function _vpCropStderrSaysNotFound(lines) {
  return _vpCropStderrBad(lines).some(l =>
    /no such file or directory|error opening input|could not open file|failed to open|enoent|cannot find the (file|path) specified/i.test(l));
}

// (dev0919) The one line worth putting in front of the user when a render
// fails. ffmpeg's real complaint is often NOT the last thing it printed — the
// benign warnings above frequently are — so take the last line that means
// something, and when there is nothing at all, say what the silence itself
// means rather than showing "exit -1".
// (dev1034) …and not ffmpeg 7's AFTERMATH either. When a filter fails to
// configure, the cause comes first ("Invalid too big or non positive size…",
// "cannot open transform file…") and is followed by a cascade of consequences
// ending "Nothing was written into output file, because at least one of its
// streams received no packets" — which is what the toast showed, and which
// names no cause at all.
const VP_STDERR_AFTERMATH =
  /nothing was written into output|output file is empty|task finished with error|terminating (thread|muxer)|could not open encoder before eof|error reinitializing filters|failed to configure (input|output) pad|error while filtering|conversion failed|no filtered frames for output/i;
function _vpCropFailLine(result) {
  const bad = _vpCropStderrBad(result && result.stderr);
  const cause = bad.filter(l => !VP_STDERR_AFTERMATH.test(l));
  if (cause.length) return cause[cause.length - 1];
  if (bad.length) return bad[bad.length - 1];
  if (!result || result.exitCode === -1) {
    return 'the render ended without a result — the proxy stopped answering. ' +
           'Check the "SLAM proxy :8081" window and restart "node proxy.js".';
  }
  return 'ffmpeg exited ' + result.exitCode + ' and printed no error';
}

// (dev0293) Local-time YYYYMMDD-HHMMSS for filename timestamps.
function _vpTimestamp(d) {
  d = d || new Date();
  const pad = n => String(n).padStart(2, '0');
  return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) +
         '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
}

// (dev0295) Duration in seconds → "NNminNNsec" (e.g. 225 → "03min45sec").
// Minutes can exceed 99 for long clips (no hour rollover, by spec).
function _vpDurStr(sec) {
  const total = Math.max(0, Math.round(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return String(m).padStart(2, '0') + 'min' + String(s).padStart(2, '0') + 'sec';
}

// (dev1107) WHERE in the original a save came from, for the sidecar: the trim
// exactly as ffmpeg was sent it, and the rect in the original's pixels spelled
// as ffmpeg's own crop= so it can be pasted straight back. Nothing recorded
// either before this, and finding the place and the moment of a 27-frame crop
// again took an afternoon of picture matching (2026-10-10, the hermit crab
// boomerang) — Phil: "Need to start recording trim points (time) and crop
// points (space) for saves." x/y are the rect's top-left BEFORE any tilt; a
// tilted rect turns about its own centre by the r…deg token beside it.
function _vpTrimTok(startSec, endSec) {
  if (!(isFinite(startSec) && isFinite(endSec))) return '';
  return 'trim ' + (+startSec).toFixed(3) + '-' + (+endSec).toFixed(3) + 's';
}
function _vpRectTok(x, y, w, h, VW, VH) {
  if (![x, y, w, h].every(v => isFinite(v)) || !(w > 0 && h > 0)) return '';
  return 'crop=' + Math.round(w) + ':' + Math.round(h) + ':' + Math.round(x) + ':' + Math.round(y) +
         ((VW && VH) ? (' of ' + Math.round(VW) + 'x' + Math.round(VH)) : '');
}

// (dev1108) The two LosslessCut entries on the encoder menu — not encoders at
// all: the whole frame A→B, stream-copied. See _vpGoSave.
function _vpIsLlc(v) { return v === 'llc-key' || v === 'llc-exact'; }

// (dev1108) Keyframe times near `t` (20 s back, 1 s on), from the same packet
// probe LLC uses (dev0927) — nothing is decoded. null when it can't be read;
// the cut still happens, the toast just can't say where it landed.
async function _vpKeyframesNear(absInput, t) {
  try {
    const from = Math.max(0, t - 20);
    const r = await fetch(PROXY_BASE + '/exec/ffprobe', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: absInput, keyframes: { fromSec: from, spanSec: Math.min(600, t - from + 1) } })
    });
    const j = await r.json();
    const pk = j && j.result && j.result.packets;
    if (!Array.isArray(pk)) return null;
    const ks = pk.filter(p => p && /K/.test(String(p.flags || '')))
                 .map(p => parseFloat(p.pts_time)).filter(v => isFinite(v));
    ks.sort((a, b) => a - b);
    return ks.length ? ks : null;
  } catch (_) { return null; }
}

// (dev0293) Split an absolute path into {dir, base, ext}. Handles both
// Windows and POSIX separators. Returns null if it doesn't look like a
// path with an extension.
function _vpSplitPath(p) {
  const m = p.match(/^(.*)([\\/])([^\\/]+)\.([^.\\/]+)$/);
  if (!m) return null;
  return { dir: m[1], sep: m[2], base: m[3], ext: m[4] };
}

// ══════════════════════════════════════════════════════════════════════════
// (dev0863/0865) WHERE A CROP LANDS, AND WHAT IT IS CALLED
//
//   <source folder>/<what you called it>_<original base>_crop.<ext>
//
//   20260831_150548.jpg  +  "Eel2"  →  Eel2_20260831_150548_crop.jpg
//
// Beside the original, not under it. dev0742 put renders in a dated
// `YYYYMMDD_edited` subfolder to keep them out of the source folder; that
// separated every crop from the picture it came from, which is the one
// relationship a photo library cares about. The dated folder is gone.
//
// (dev0865) YOUR name comes first. These originals are camera datestamps, so
// leading with the original base sorted every crop into the middle of the
// timeline and the folder read as a wall of dates. Leading with the word you
// chose means a folder sorts by SUBJECT, and the datestamp is still right there
// naming the parent — which is what makes the pair findable by eye. `_crop` is
// the suffix, so the shape is: what it is, what it came from, what was done.
//
// The name is deliberately plain. The old template spelled out size, aspect,
// engine, tilt and duration between `~` separators — accurate, unreadable, and
// nothing a photo manager could group on. All of it now lives in the sidecar.
//
// Collisions are resolved by counting, not by asking: …_crop.jpg, then
// …_crop_2.jpg. The proxy picks the number (it is the side that can see the
// folder), and the render still goes out with overwrite:false, so a file that
// appears in between is refused rather than clobbered.
// ══════════════════════════════════════════════════════════════════════════
// The output's name, without directory or extension.
function _vpCropOutStem(base, safeId) {
  return safeId + '_' + base + '_crop';
}

// The name the user typed, made safe for a filename. `~` goes too — it is no
// longer a separator here, but a folder of old-template output is full of them
// and a name that mixes the two schemes reads as neither.
// (dev0921) The last name typed into the save prompt, remembered against the
// source it was typed for. Cropping one picture into a set of variants is the
// normal case — the same base, a name that differs by a word — so the prompt
// now opens with that last name already in it, ready to be edited rather than
// retyped. A DIFFERENT source offers nothing: the old name would be a wrong
// answer sitting in the box, which is worse than an empty one. Kept in
// localStorage so it survives a reload, and best-effort: a browser that
// refuses storage just gets the old empty prompt.
const _VP_LASTNAME_KEY = 'slam-vp-lastcropname';
function _vpLastCropName(base) {
  try {
    const j = JSON.parse(localStorage.getItem(_VP_LASTNAME_KEY) || '{}');
    return (j && j.base === base && typeof j.id === 'string') ? j.id : '';
  } catch (e) { return ''; }
}
function _vpRememberCropName(base, id) {
  try {
    localStorage.setItem(_VP_LASTNAME_KEY, JSON.stringify({ base: base, id: id }));
  } catch (e) { /* private mode / storage off: the prompt just opens empty next time */ }
}

function _vpCropSafeId(id) {
  return String(id || '').replace(/[<>:"/\\|?*~]/g, '_').replace(/^\.+|\.+$/g, '').trim() || 'unnamed';
}

// (dev0959) ── remembered rotations ────────────────────────────────────────
//
// A quarter turn is a property of the PICTURE, not of the session: a photo
// that came off the camera sideways is sideways every time it is opened, and
// re-dialling the same turn on the same file is the kind of small repeated
// insult that makes a tool tiring. So the turn is remembered per absolute path
// and offered again when that file comes back.
//
// Twenty of them, most-recent-first, evicting the oldest — long enough to
// cover the folder being worked through, short enough that it never becomes a
// second database to reason about. A file that has never been turned isn't
// stored at all, and one turned back to 0 is dropped rather than kept as a
// zero: absence and "no rotation" mean the same thing, so only one of them
// should be representable.
const _VP_ROT_KEY = 'slam-vp-imgrot';
const _VP_ROT_MAX = 20;
function _vpRotLoad() {
  try {
    const a = JSON.parse(localStorage.getItem(_VP_ROT_KEY) || '[]');
    return Array.isArray(a) ? a.filter(e => e && typeof e.p === 'string') : [];
  } catch (e) { return []; }
}
function _vpRotFor(absPath) {
  const key = String(absPath || '').toLowerCase();
  if (!key) return 0;
  const hit = _vpRotLoad().find(e => e.p === key);
  const r = hit ? +hit.r : 0;
  return (r === 90 || r === 180 || r === 270) ? r : 0;
}
function _vpRotRemember(absPath, rot) {
  const key = String(absPath || '').toLowerCase();
  if (!key) return;
  try {
    const list = _vpRotLoad().filter(e => e.p !== key);
    if (rot) list.unshift({ p: key, r: rot });
    localStorage.setItem(_VP_ROT_KEY, JSON.stringify(list.slice(0, _VP_ROT_MAX)));
  } catch (e) { /* storage off: the turn just isn't offered next time */ }
}

// Turn the crop box with the picture, so the selection stays on the same
// CONTENT rather than on the same corner of the screen. Fractions are in the
// rotated frame, so a clockwise quarter turn sends (x,y,w,h) to
// (1−y−h, x, h, w) — the old top-left corner becomes the new top-right.
function _vpRotFrac(f, cw) {
  return cw ? { x: 1 - f.y - f.h, y: f.x,             w: f.h, h: f.w }
            : { x: f.y,           y: 1 - f.x - f.w,   w: f.h, h: f.w };
}

// Ask the proxy for the first unused variant of `wantPath`. Returns the path
// unchanged when the proxy is too old to answer — the caller then falls back to
// the overwrite prompt, which is what protected this before numbering existed.
async function _vpCropFreePath(wantPath) {
  if (!(await _vpProxyHasFeature('freename'))) return { path: wantPath, numbered: false, asked: false };
  try {
    const r = await fetch(PROXY_BASE + '/edit/freename', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: wantPath })
    });
    const j = await r.json();
    if (j && j.ok && j.path) return { path: j.path, numbered: (j.n > 1), asked: true };
  } catch (_) {}
  return { path: wantPath, numbered: false, asked: false };
}

// A stable id for a file, derived from its absolute path so every crop of the
// same original quotes the SAME originalDocumentID and a library can group
// them. FNV-1a over four seeds → 32 hex digits, laid out like a UUID because
// that is the shape xmpMM ids are read as.
function _vpXmpId(str) {
  const s = String(str).toLowerCase();
  let out = '';
  for (const seed of [0x811c9dc5, 0x01000193, 0x7fffffff, 0x9e3779b9]) {
    let h = seed >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    out += h.toString(16).padStart(8, '0');
  }
  return out.slice(0, 8) + '-' + out.slice(8, 12) + '-' + out.slice(12, 16) + '-' +
         out.slice(16, 20) + '-' + out.slice(20, 32);
}

// ── The sidecar ────────────────────────────────────────────────────────────
// (dev0864) EXIFTOOL writes it, not us. The first cut of this hand-rolled an
// XMP packet holding only the provenance, which was half a sidecar: an ffmpeg
// re-encode (any tilt, resize, caption or clip) writes a file with NO date, NO
// place and NO camera, so that crop landed in the library as an orphan with a
// note about its parent. What digiKam actually wants — and writes itself — is
// the ORIGINAL's metadata converted to XMP, which is what `-all>xmp:all` does,
// with our xmpMM tags added on top.
//
// Name: `<full output filename>.xmp` — IMG_1234_crop_head.jpg.xmp — digiKam's
// own convention, which keeps it distinct from a sidecar belonging to a file of
// another extension with the same stem.
//
// The one thing NOT carried over is the size: `-all>xmp:all` would copy the
// original's width and height, which are a lie about a crop. Those four tags
// are cleared (an empty value after the copy wins — verified), so a reader
// takes the dimensions off the file itself. Everything else — date, GPS,
// camera, rating, keywords — carries over, which is what you want on a crop.
// (dev0960) …but NOT beside a picture. Phil, looking at a folder of crops with
// a .xmp against every one of them: "No sidecar, .xmp not needed." The argument
// that built them holds for a CLIP and only for a clip — an ffmpeg re-encode
// writes an mp4 with no date, no place and no camera, so without the sidecar it
// really is an orphan. A cropped JPEG is not in that position: dev0910's
// _vpCarryMetadata puts the original's whole EXIF block INSIDE the file, so the
// sidecar was duplicating what the picture already carries, and paying for it
// with a second file in the folder that a copy or an upload leaves behind.
// Decided by the OUTPUT's extension, the same way _vpCarryMetadata decides
// which half of itself to run. localStorage salXmpSidecar = '1' brings it back.
function _vpXmpSidecarWanted(outPath) {
  if (!/\.(jpe?g|png|webp|tiff?)$/i.test(String(outPath))) return true;
  try { return localStorage.getItem('salXmpSidecar') === '1'; } catch (_) { return false; }
}

// (dev1108) The one-line record — "<out> is a crop of <orig>  [detail]" —
// shared by the sidecar and, for a picture that gets no sidecar, the picture.
function _vpCropNote(originalPath, outPath, detail) {
  const origName = String(originalPath).split(/[\\/]/).pop() || originalPath;
  const outName  = String(outPath).split(/[\\/]/).pop() || outPath;
  return outName + ' is a crop of ' + origName + (detail ? ('  [' + detail + ']') : '');
}

async function _vpWriteXmpSidecar(originalPath, outPath, detail) {
  if (!_vpXmpSidecarWanted(outPath)) return '';
  const origName = String(originalPath).split(/[\\/]/).pop() || originalPath;
  const outName  = String(outPath).split(/[\\/]/).pop() || outPath;
  const origId   = 'xmp.did:' + _vpXmpId(originalPath);
  const outHash  = _vpXmpId(outPath);
  const ver      = (window.HELP_VERSION_STR || 'SLAM');
  const sidecar = {
    'XMP-xmpMM:DerivedFromFilePath': originalPath,
    'XMP-xmpMM:DerivedFromDocumentID': origId,
    'XMP-xmpMM:DerivedFromOriginalDocumentID': origId,
    'XMP-xmpMM:OriginalDocumentID': origId,
    'XMP-xmpMM:PreservedFileName': origName,
    'XMP-xmpMM:DocumentID': 'xmp.did:' + outHash,
    'XMP-xmpMM:InstanceID': 'xmp.iid:' + outHash,
    'XMP-xmp:CreatorTool': 'SLAM ' + ver + ' crop tool',
    'XMP-dc:source': origName,
    'XMP-photoshop:Instructions': _vpCropNote(originalPath, outPath, detail),   // (dev1108) shared
    // Cleared, not copied — see the note above.
    'XMP-tiff:ImageWidth': '', 'XMP-tiff:ImageHeight': '',
    'XMP-exif:ExifImageWidth': '', 'XMP-exif:ExifImageHeight': '',
    // (dev0866) …and the ORIENTATION, for the same reason and with sharper
    // teeth. The render comes out of ffmpeg already upright (the tag has been
    // applied by then), so copying the original's "Rotate 90 CW" across tells
    // every reader to turn an upright picture on its side. A sidecar may only
    // describe the file it sits next to.
    'XMP-tiff:Orientation': ''
  };
  try {
    if (!(await _vpProxyHasFeature('xmpsidecar'))) {
      return '  ·  ⚠ no .xmp — restart "node proxy.js"';
    }
    const r = await fetch(PROXY_BASE + '/exec/exiftool', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // (dev0865) `digikam` asks the proxy to add its version history too —
      // xmpMM:DerivedFrom says "came from", digiKam:ImageHistory is what makes
      // it stack the two as versions of one picture.
      body: JSON.stringify({ input: originalPath, output: outPath + '.xmp',
                             sidecar, digikam: true, overwrite: true })
    });
    if (!r.ok) {
      console.warn('[xmp sidecar refused]', r.status, await r.text().catch(() => ''));
      return '  ·  ⚠ no .xmp';
    }
    const j = await r.json();
    // exiftool's exit code carries the verdict — sidecar mode prints nothing.
    if (j && j.exitCode === 0) return '  ·  + .xmp';
    console.warn('[xmp sidecar failed]', j);
    return '  ·  ⚠ no .xmp';
  } catch (err) {
    console.warn('[xmp sidecar failed]', err);
    return '  ·  ⚠ no .xmp';
  }
}

// (dev0910) ── Put the original's tags INSIDE the render ────────────────────
// The .xmp says all this from the outside, and a sidecar is the right answer
// for a video — but a sidecar can be left behind by a copy, a mail attachment
// or an import, and a cropped JPEG that arrives somewhere with no date and no
// camera is an orphan. So the file carries what it can itself.
//
// Which half runs is decided by the OUTPUT's extension, not by which screen
// asked: a still cropped to a jpg wants its whole EXIF block, and the same
// still turned into a Ken Burns mp4 wants the mp4 treatment.
//
// `orient` is the one thing the caller has to know: an ffmpeg re-encode comes
// out upright and must be re-stamped Orientation 1, while a jpegtran crop has
// not touched a pixel and keeps the tag it was born with. Getting this wrong
// lays a picture on its side in every viewer, which is why it is a parameter
// and not a guess.
//
// Best-effort, like the sidecar: a render already on disk is not failed over
// its tags. Returns a toast fragment, '' when it worked.
async function _vpCarryMetadata(sourcePath, outPath, opts) {
  const isVideo = /\.(mp4|m4v|mov)$/i.test(String(outPath));
  const isImage = /\.(jpe?g|png|webp|tiff?)$/i.test(String(outPath));
  if (!isVideo && !isImage) return '';        // gif and friends: nothing to write
  try {
    if (!(await _vpProxyHasFeature('metacarry'))) {
      return '  ·  ⚠ no camera tags — restart "node proxy.js"';
    }
    const carry = isVideo
      ? { kind: 'video' }
      : { kind: 'image', orient: (opts && opts.lossless) ? 'keep' : 'reset' };
    // (dev1108) A picture's crop record goes INSIDE it (XMP-photoshop:
    // Instructions, the sidecar's tag) — a JPG has no .xmp beside it since
    // dev0960, so this is the only place the trim/rect can live. An older
    // proxy would drop it without a word, hence the check.
    let noteWarn = '';
    if (isImage && opts && opts.note) {
      if (await _vpProxyHasFeature('metanote')) carry.note = opts.note;
      else noteWarn = '  ·  ⚠ crop record not in the picture — restart "node proxy.js"';
    }
    const r = await fetch(PROXY_BASE + '/exec/exiftool', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: sourcePath, output: outPath, carry })
    });
    if (!r.ok) {
      console.warn('[carry metadata refused]', r.status, await r.text().catch(() => ''));
      return '  ·  ⚠ no camera tags';
    }
    const j = await r.json();
    // exiftool exits non-zero when it had nothing to write, which on a source
    // with no camera block at all is the honest answer and not a failure worth
    // a warning triangle over.
    if (j && j.exitCode === 0) return noteWarn;
    console.warn('[carry metadata: nothing written]', j);
    return noteWarn;
  } catch (err) {
    console.warn('[carry metadata failed]', err);
    return '  ·  ⚠ no camera tags';
  }
}

// (dev0293) A floating progress pill at the top of the V fullscreen.
// Used by G save (no crop) where there's no Crop button to label with %.
function _vpMakeProgressPill(prefix) {
  const fs = document.getElementById('gridFullscreen');
  if (!fs) return null;
  const pill = document.createElement('div');
  pill.id = 'vp-progress-pill';
  pill.style.cssText =
    'position:absolute;top:10px;left:50%;transform:translateX(-50%);z-index:60;' +
    'background:#2a5d9a;color:#fff;border:1px solid #6af;padding:4px 12px;border-radius:4px;' +
    'font:13px ui-monospace,Consolas,monospace;box-shadow:0 2px 8px rgba(0,0,0,0.6);';
  pill.textContent = (prefix || '') + '...';
  fs.appendChild(pill);
  // Setter writes to textContent prefixed with the action label.
  return {
    get textContent() { return pill.textContent; },
    set textContent(v) { pill.textContent = (prefix || '') + v; },
    dispose() { try { pill.remove(); } catch (_) {} }
  };
}

// ══════════════════════════════════════════════════════════════════════════
// (dev0744) IMAGE CROP — the crop overlay, over a slideshow still
//
// `c` on an image slide opens the same tool the video crop uses. That was the
// whole point of doing it this way: the rect, the 16:9 / 9:16 lock, the tilt
// knob, the thirds grid and the enlargement warning are one implementation,
// and a still is just a source with no clock. What is NOT shared is the
// render, because a JPEG has a lossless answer a video never has.
//
// TWO ENGINES, and the bar always says which one is armed:
//   ⧉ lossless — jpegtran. Copies whole DCT blocks; the surviving pixels are
//     bit-for-bit the original. Available only when nothing else is asked for:
//     a JPEG source, no tilt, resolution "Same", and no EXIF rotation to bake
//     in. The rect is snapped to 16px first (see _vpImgSnapMcu).
//   ↻ re-encode — ffmpeg at -q:v 2. Handles tilt, rescaling and EXIF-rotated
//     originals. Visually indistinguishable, but it is a re-encode and the
//     filename says so.
// ══════════════════════════════════════════════════════════════════════════

// The largest iMCU any JPEG subsampling produces. Snapping the rect to this
// makes the lossless crop EXACT — otherwise jpegtran silently grows the region
// out to the next boundary and hands back something bigger than the box drawn.
const VP_IMG_MCU = 16;

// A duck-typed stand-in for the <video> the overlay was written against. Only
// two properties are ever read (the source pixel dimensions), and an <img>
// spells them differently; the event methods are no-ops because a still never
// fires timeupdate or seeked. Getters, not a snapshot: an <img> that swaps
// src under us reports the new size on the next paint.
function _vpImgAdapter(img) {
  // (dev0959) A quarter turn SWAPS what this reports, and that one fact carries
  // the whole rotation feature. Every piece of crop geometry — the render rect,
  // the fractions, the MCU snap, the W×H readout — is derived from these two
  // numbers, so reporting the ROTATED size puts all of it in rotated space
  // without a line of new arithmetic. That happens to be exactly the space both
  // renderers want the crop rect in: jpegtran applies -crop AFTER -rotate
  // (measured, both size and offset), and the ffmpeg chain puts the transpose
  // ahead of the crop for the same reason.
  const swapped = () => _vpImgRot90(_vpImgRotNow());
  return {
    _img: img,
    get videoWidth()  { return (swapped() ? img.naturalHeight : img.naturalWidth ) || 0; },
    get videoHeight() { return (swapped() ? img.naturalWidth  : img.naturalHeight) || 0; },
    addEventListener()    {},
    removeEventListener() {}
  };
}

// (dev0959) The rotation the image crop session is currently showing, in
// degrees clockwise: 0 / 90 / 180 / 270. Lives on _vpState rather than on
// state.crop because the adapter above is built BEFORE the crop overlay mounts.
function _vpImgRotNow() {
  return (_vpState && _vpState.imageMode) ? (_vpState._rot || 0) : 0;
}
function _vpImgRot90(r) { return r === 90 || r === 270; }

// Only the ?vect= standalone host owns its <img>. A slideshow's element is the
// show's: it drives that transform for zoom and pan and rewrites it on every
// slide, so a rotation written there is fought over and lost. Marked by
// row._ssSlide, which the drift check already relies on for the same reason.
function _vpImgRotAllowed() {
  return !!(_vpState && _vpState.imageMode && _vpState.row && !_vpState.row._ssSlide);
}

// Turn the picture a quarter, taking the crop box and the locked aspect with
// it. Both have to move: leaving the box behind would put the selection on
// different content, and leaving the lock behind would mean a 16:9 box coming
// back 9:16 without being asked.
function _vpImgRotate(delta) {
  if (!_vpImgRotAllowed()) return;
  const s = _vpState.crop;
  if (!s) return;
  const cw = (delta > 0);
  _vpState._rot = (((_vpImgRotNow() + delta) % 360) + 360) % 360;
  s.frac = _vpRotFrac(s.frac, cw);
  if (s.aspect === 'L' || s.aspect === 'P') s.aspect = (s.aspect === 'L') ? 'P' : 'L';
  // A tilt is measured against the frame it was dialled on, so it turns with it
  // — but it is a small correction either way and the sign does not survive a
  // quarter turn intact. Left alone deliberately: the number on the chip is
  // still the number the user set, and re-dialling it is one drag.
  _vpRotRemember(_vpState.row && (_vpState.row.comment || _vpState.row.VidTitle),
                 _vpState._rot);
  if (typeof s.paint === 'function') s.paint();
  if (typeof toast === 'function') toast('⟳ ' + _vpState._rot + '°', 900);
}

// Is the next save lossless, and if not, what cost it? Drives the bar chip and
// the save itself, so the two can never disagree. `_exif` / `_hasJpegtran` are
// filled in by the async probes at open; until they land the answer leans
// optimistic, and the chip corrects itself a moment later.
function _vpImgLossless(state, row) {
  const name = String((row && (row.comment || row.VidTitle)) || '');
  const ext  = name.split('.').pop().toLowerCase();
  // (dev0745) A clip and burned-in text are both new pixels by definition —
  // there is nothing to copy across. Checked first, since they are the choices
  // the user just made and the likeliest reason the chip changed.
  if (state.motion && state.motion.format !== 'still')
                                       return { ok: false, why: 'a clip' };
  if (state.texts && state.texts.some(t => ((t.ta ? t.ta.value : t.text) || '').trim()))
                                       return { ok: false, why: 'text on it' };
  if (state.arrows && state.arrows.length)   // (dev1086) an arrow is new pixels too
                                       return { ok: false, why: 'arrows on it' };
  // (dev0867) A colour grade is new pixels by the same argument — jpegtran
  // copies JPEG blocks across untouched and cannot change one of them.
  if (typeof window.vpColorActive === 'function' && window.vpColorActive())
                                       return { ok: false, why: 'graded' };
  if (ext !== 'jpg' && ext !== 'jpeg') return { ok: false, why: 'not a JPEG' };
  if (state._hasJpegtran === false)    return { ok: false, why: 'no jpegtran' };
  if (state.angle)                     return { ok: false, why: 'tilted' };
  // (dev0959) A quarter turn is lossless in jpegtran — but only when both edges
  // sit on the iMCU grid. MEASURED on a 250x122 JPEG: plain `-rotate 90` came
  // back 122x250 with the content DISPLACED (corners blue/blue/yellow/yellow
  // where the picture says blue/red/yellow/green), exit 0, no warning. `-trim`
  // is correct but silently drops the ragged strip; `-perfect` refuses. So the
  // proxy passes -perfect and this predicts the same answer up front, using 16
  // — the largest iMCU any subsampling produces, and the same constant the crop
  // snap uses. Conservative on a 4:4:4 file, whose true MCU is 8: it will say
  // re-encode where jpegtran could in fact have managed it. Under-promising is
  // the right way round for a chip that claims losslessness.
  if (_vpImgRotNow()) {
    const im = _vpState && _vpState._img;
    const nw = (im && im.naturalWidth) || 0, nh = (im && im.naturalHeight) || 0;
    if (!nw || !nh || (nw % VP_IMG_MCU) || (nh % VP_IMG_MCU)) {
      return { ok: false, why: 'turned, edges off the block grid' };
    }
  }
  if (state.resHeight !== 'source')    return { ok: false, why: 'resized' };
  if (state._exif > 1)                 return { ok: false, why: 'EXIF rotation' };
  return { ok: true };
}

// Snap a source-pixel rect onto the iMCU grid, keeping it inside the frame.
// Origin rounds DOWN and size rounds down to a multiple too — except at the
// right/bottom edge, where the last MCU is partial anyway and the crop is
// allowed to run right to it.
function _vpImgSnapMcu(x, y, w, h, VW, VH) {
  const sx = Math.max(0, Math.floor(x / VP_IMG_MCU) * VP_IMG_MCU);
  const sy = Math.max(0, Math.floor(y / VP_IMG_MCU) * VP_IMG_MCU);
  let sw = Math.floor((x + w - sx) / VP_IMG_MCU) * VP_IMG_MCU;
  let sh = Math.floor((y + h - sy) / VP_IMG_MCU) * VP_IMG_MCU;
  if (sx + sw + VP_IMG_MCU > VW) sw = VW - sx;   // runs to the right edge
  if (sy + sh + VP_IMG_MCU > VH) sh = VH - sy;   // …or the bottom one
  return { x: sx, y: sy, w: Math.max(VP_IMG_MCU, sw), h: Math.max(VP_IMG_MCU, sh) };
}

// EXIF orientation of a disk image, as the 1-8 tag value (1 = as stored).
// This matters more than it looks: an <img> applies the tag and ffmpeg and
// jpegtran do not, so on a rotated phone photo the rect the user dragged and
// the rect the encoder would cut are two different rectangles. Returns 1 when
// the probe fails — the overwhelmingly common case is an image with no tag at
// all, and a failed probe should not block a crop the user can see is upright.
async function _vpProbeExifOrientation(absPath) {
  try {
    const r = await fetch(PROXY_BASE + '/exec/exiftool', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: absPath, probe: 'image' })
    });
    if (!r.ok) return 1;
    const j = await r.json();
    const rec = j && j.result && (Array.isArray(j.result) ? j.result[0] : j.result);
    const o = rec && +rec.Orientation;
    return (Number.isInteger(o) && o >= 1 && o <= 8) ? o : 1;
  } catch (_) { return 1; }
}

// Open the crop overlay on a slideshow still. Called from slideshow.js's `c`,
// which owns the decision that this slide IS an image and has already frozen
// the picture (the show's own zoom/pan is a CSS transform on the <img>, and
// the overlay's screen→source mapping assumes an untransformed contain-fit).
// (dev0746) `onClose` — what to tear down when the session ends, for callers
// that built their own host (the ?vect= standalone opener). The slideshow
// needs none: its picture was already on screen and stays there.
window._vpImageCropOpen = function (host, img, row, onClose) {
  if (_vpState) return false;                 // V is up — its own crop owns C
  if (!host || !img || !img.naturalWidth) return false;
  const vidLike = _vpImgAdapter(img);
  _vpState = { imageMode: true, row, player: { el: vidLike }, crop: null,
               _img: img, _onClose: (typeof onClose === 'function') ? onClose : null };
  // (dev0959) The remembered quarter turn for THIS picture, before the mount —
  // the adapter and the render rect both read it, so it has to be true by the
  // time any geometry is computed. Slideshow slides are never turned, so they
  // never look it up either.
  _vpState._rot = row._ssSlide ? 0 : _vpRotFor(row.comment || row.VidTitle);
  window._vpCurrentRow = row;
  _vpMountCropOverlay(host, vidLike, row, { image: true });
  const s = _vpState.crop;
  if (!s) { _vpState = null; window._vpCurrentRow = null; return false; }
  // (dev0863) Which picture this session is about, as the browser sees it. The
  // save compares against this before it renders — see _vpImageSourceDrifted.
  s._srcUrl  = img.currentSrc || img.src || '';
  s._srcPath = row.comment || row.VidTitle || '';
  s._fromShow = !!row._ssSlide;   // ?vect= has no show to drift against
  _vpCropToggle();                            // mounts hidden; this reveals it
  document.addEventListener('keydown', _vpImgKey, true);
  // The two facts the engine chip needs, neither of which is knowable
  // synchronously. Both repaint it when they land.
  _vpProxyHasFeature('jpegtran').then(has => {
    if (_vpState && _vpState.crop === s) { s._hasJpegtran = has; s.paint(); }
  });
  // The orientation probe needs an ABSOLUTE path, and asking for one is a
  // prompt — too rude to fire just for opening the tool. So it runs now only
  // when the folder's disk root is already cached (the usual case after one
  // crop from that folder); otherwise the save does it, before it matters.
  const abs = _vpCropResolveAbsPathCached(row.comment || row.VidTitle || '');
  if (abs) {
    _vpProbeExifOrientation(abs).then(o => {
      if (_vpState && _vpState.crop === s) { s._exif = o; s.paint(); }
    });
  }
  if (typeof toast === 'function') {
    toast('✂ crop this picture — it starts WHOLE and unlocked: drag a corner, ' +
          'then the opposite one · T locks 16:9↔9:16 · 1/2 tilt · G save · C close', 4800);
  }
  return true;
};

window._vpImageCropClose = function () {
  if (!_vpState || !_vpState.imageMode || _vpState._closing) return;
  _vpState._closing = true;   // _vpCropToggle calls back here — see below
  document.removeEventListener('keydown', _vpImgKey, true);
  const s = _vpState.crop;
  if (s) {
    // Toggling it shut is what hands the slideshow back its chrome and its
    // autopilot (_slideshowCropHold), so it has to happen before disposal.
    if (s.el.container.style.display !== 'none') _vpCropToggle();
    if (typeof s.dispose === 'function') { try { s.dispose(); } catch (_) {} }
    try { s.el.container.remove(); } catch (_) {}
  }
  const onClose = _vpState._onClose;
  _vpState = null;
  window._vpCurrentRow = null;
  // Hand the picture and the clock back to the show.
  if (typeof window._slideshowImageCropDone === 'function') {
    try { window._slideshowImageCropDone(); } catch (_) {}
  }
  // (dev0746) …and take down a host the caller built for us.
  if (onClose) { try { onClose(); } catch (_) {} }
};

// True while a still is being cropped. The slideshow asks before acting on any
// key, since its own handler is registered first and would otherwise advance
// the show out from under the session.
window._vpImageCropActive = function () {
  return !!(_vpState && _vpState.imageMode && _vpState.crop);
};

// (dev0958) Repaint the crop bar from outside vp.js. The engine chip is the
// bar's claim about what the next save will DO — lossless or a re-encode, and
// why — and it is computed in paint(). vpcolor.js can change that answer (a
// grade forces the re-encode) without touching anything the crop overlay knows
// to repaint on, so after ↺ the bar went on saying "graded" over a neutral
// grade. Anything outside this file that changes a save-affecting input calls
// this.
window._vpCropRepaint = function () {
  if (_vpState && _vpState.crop && typeof _vpState.crop.paint === 'function') {
    try { _vpState.crop.paint(); } catch (_) {}
  }
};

// Image-mode keys. A deliberate subset of the video crop's: everything about
// the FRAME is here, everything about time is not. Capture phase + stop, so
// the slideshow underneath doesn't also act on them.
function _vpImgKey(e) {
  if (!_vpState || !_vpState.imageMode || !_vpState.crop) return;
  const take = () => { e.preventDefault(); e.stopImmediatePropagation(); };
  // (dev0745) A caption being typed into owns the keyboard, exactly as it does
  // in the video player: ↑ / ↓ size the type, Esc ends the entry, everything
  // else is a character. Tested on e.target rather than an "am I editing" flag
  // for the same reason vpKeyHandler does — core.js's "Esc blurs the field"
  // rule runs first and would clear such a flag before we saw the key.
  if (e.target && e.target.classList &&
      e.target.classList.contains('vp-crop-text-input')) {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      take(); _vpTextNudgeSize(e.key === 'ArrowUp' ? 1 : -1); return;
    }
    if (e.key === 'Escape') { take(); _vpTextEndEdit(); return; }
    return;
  }
  const ae = document.activeElement, tag = ae && ae.tagName;
  if (ae && (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || ae.isContentEditable)) return;
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  // (dev1086) A selected arrow takes ↑ / ↓ (thicker / thinner) — above the menu
  // guard, as in vpKeyHandler.
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && _vpArrowSelected()) {
    take(); _vpArrowNudge(e.key === 'ArrowUp' ? 1 : -1); return;
  }
  // (dev0749) …and stand down for the two menus, same as vpKeyHandler does —
  // both register after this handler, so their letters would be acted on here
  // first. Escape especially: it should shut the menu, not the whole session.
  if (document.getElementById(VP_TEXT_MENU_ID) ||
      document.getElementById(VP_TEXT_PICK_ID)) return;
  // (dev0867) The colour panel owns the keyboard while it has focus — see the
  // matching guard in vpKeyHandler.
  if (e.target && e.target.closest && e.target.closest('#vp-color-panel')) return;
  if (e.key === 'b' || e.key === 'B') {
    take();
    if (typeof window.vpColorToggle === 'function') window.vpColorToggle();
    return;
  }
  // (dev0958) c switches the GRADE off and on, keeping the numbers — the fast
  // "is this actually better?" check, and the one that also answers "can this
  // save losslessly?", since a grade is what forces the re-encode. It used to
  // be a second way to close; Escape and the ✕ button both still do that, so
  // nothing is lost. Video mode is untouched: there, c is still close.
  if (e.key === 'c' || e.key === 'C') {
    take();
    if (typeof window.vpColorArmToggle !== 'function') return;
    if (typeof window.vpColorHasGrade === 'function' && !window.vpColorHasGrade()) {
      if (typeof toast === 'function') toast('no grade to switch — B opens the colour tool', 2000);
      return;
    }
    const on = window.vpColorArmToggle();
    if (typeof toast === 'function') toast(on ? '🎨 grade ON' : '🎨 grade OFF', 1200);
    return;
  }
  // (dev1086) …Delete / Backspace remove it, and Esc lets go of it before Esc
  // is allowed to close the crop.
  if (_vpArrowSelected()) {
    if (e.key === 'Delete' || e.key === 'Backspace') { take(); _vpArrowDeleteSelected(); return; }
    if (e.key === 'Escape') { take(); _vpArrowDeselect(); return; }
  }
  if (e.key === 'Escape') { take(); window._vpImageCropClose(); return; }
  // (dev0790) ⇧T frees / re-locks the ratio here too — a photograph is if
  // anything the likelier place to want a shape that isn't one of the two.
  if (e.key === 'T' && e.shiftKey)    { take(); _vpCropToggleFree(); return; }
  if (e.key === 't' || e.key === 'T') { take(); _vpCropSwapAspect(); return; }
  if (e.key === 'F')                  { take(); _vpCropFullFrame();  return; }
  if (e.key === '1' || e.key === '2') {
    take();
    const s = _vpState.crop;
    if (s.setAngle) s.setAngle(s.angle + (e.key === '1' ? -0.5 : 0.5));
    return;
  }
  // (dev0745) E text · Z zoom box · M still/mp4/gif — the three the still half
  // of this tool gained. M is free here because the audio switch it drives on
  // video has nothing to say about a photograph.
  if (e.key === 'E' && e.shiftKey)    { take(); _vpArrowAdd();  return; }   // (dev1086)
  if (e.key === 'e' || e.key === 'E') { take(); _vpTextAdd();   return; }
  if (e.key === 'z' || e.key === 'Z') { take(); _vpKenToggle(); return; }
  if (e.key === 'm' || e.key === 'M') { take(); _vpMotionCycle(); return; }
  if (e.key === 'w' || e.key === 'W') { take(); _vpCropHelpToggleWidth(); return; }
  // (dev0959) R turns the picture a quarter, ⇧R the other way. Safe to claim:
  // core.js bails WHOLE while a crop is open (_vpCropHolding, dev0747), so no
  // global R can reach past this.
  if (e.key === 'r' || e.key === 'R') {
    take();
    if (!_vpImgRotAllowed()) {
      if (typeof toast === 'function') toast('quarter turns are for pictures opened from disk', 2400);
      return;
    }
    _vpImgRotate(e.shiftKey ? -90 : 90);
    return;
  }
  if (e.key === 'g' || e.key === 'G') { take(); _vpGoSave({ fromButton: true }); return; }
}

// (dev0863) Has the picture moved under us since the session opened? Two ways
// it could: the <img> we mounted over swapped its own src, or the slideshow
// advanced to a different slide while our element kept the old one (the crop
// overlay is mounted on the show's container, not on the picture, so an advance
// leaves it standing over the wrong one). Both are now prevented upstream —
// this is the assertion that turns a regression into a refusal rather than a
// crop of the wrong file, which is what it silently was before.
function _vpImageSourceDrifted(s, img) {
  if (!s || !img) return '';
  const live = img.currentSrc || img.src || '';
  if (s._srcUrl && live && live !== s._srcUrl) return 'this picture was replaced';
  if (s._fromShow && s._srcUrl && typeof window._slideshowCropStillCurrent === 'function' &&
      !window._slideshowCropStillCurrent(s._srcUrl)) return 'the show moved to another picture';
  return '';
}

// Render the crop. The output is <original>_crop_<name>.<ext>, beside the
// original — see the note above _vpCropFreePath.
async function _vpImageSave(opts) {
  opts = opts || {};
  const s = _vpState && _vpState.crop;
  const img = _vpState && _vpState._img;
  const row = _vpState && _vpState.row;
  if (!s || !img || !row) return;
  // (dev0863) Refuse before anything else if the source drifted — every check
  // below reads `row`, and a stale row is a correct-looking crop of the wrong
  // picture, which is the one failure this tool must never produce.
  const drift = _vpImageSourceDrifted(s, img);
  if (drift) {
    if (typeof toast === 'function') {
      toast('✂ not saved — ' + drift + ' since this crop opened. Close (C) and crop it again.', 5000);
    }
    console.warn('[image save refused: source drift]', { drift, opened: s._srcUrl, path: s._srcPath });
    return;
  }
  const relPath = row.comment || row.VidTitle || '';
  if (!relPath) { if (typeof toast === 'function') toast('save: no file path on this slide', 2400); return; }
  const absInput = _vpCropResolveAbsPath(relPath);
  if (!absInput) { if (typeof toast === 'function') toast('save cancelled (need folder path)', 2200); return; }
  const parts = _vpSplitPath(absInput);
  if (!parts) { if (typeof toast === 'function') toast('save: cannot parse path', 2400); return; }

  // The orientation probe may have been skipped at open (relative path, so the
  // absolute one wasn't known yet without prompting). Do it now — a wrong
  // answer here means cutting the wrong part of the picture.
  if (s._exif == null) { s._exif = await _vpProbeExifOrientation(absInput); s.paint(); }
  if (s._hasJpegtran == null) { s._hasJpegtran = await _vpProxyHasFeature('jpegtran'); s.paint(); }
  if (!(await _vpProxyHasFeature('imagecrop'))) {
    if (typeof toast === 'function') {
      toast('Image crop needs an updated proxy — restart "node proxy.js" and retry', 4200);
    }
    return;
  }
  // (dev0745) The same rule the video path follows for every new payload key:
  // a proxy that doesn't know about it drops it silently and writes a file
  // that LOOKS like a success. Refuse loudly instead.
  const wantsText   = (s.texts || []).some(t => ((t.ta ? t.ta.value : t.text) || '').trim());
  const wantsMotion = !!(s.motion && s.motion.format !== 'still');
  if (wantsText && !(await _vpProxyHasFeature('imagetext'))) {
    if (typeof toast === 'function') {
      toast('Text on a picture needs an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  // (dev0750) A face other than the default one is a separate ask of the proxy:
  // an old one draws every caption in Segoe UI Symbol, silently.
  if (wantsText && (s.texts || []).some(t => _vpTextFont(t.font).id !== VP_TEXT_FONT_DEF) &&
      !(await _vpProxyHasFeature('textfont'))) {
    if (typeof toast === 'function') {
      toast('Choosing the font needs an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  // (dev0751) A caption on a picture whose format can hold an alpha channel: an
  // old proxy lets drawtext punch letter-shaped holes in it, and what comes back
  // is a dark smudge where a faint stamp should be. The file is written and the
  // exit code is 0, so nothing else would tell them.
  if (wantsText && !wantsMotion && /^(png|webp)$/i.test(parts.ext) &&
      !(await _vpProxyHasFeature('textalphakeep'))) {
    if (typeof toast === 'function') {
      toast('Text on a ' + parts.ext.toLowerCase() +
            ' needs an updated proxy — restart "node proxy.js" and retry', 4600);
    }
    return;
  }
  // (dev0752) A faded box is a watermark, and a watermark is drawn without the
  // outline an opaque caption gets — the overlay has already dropped its shadow
  // to say so. An old proxy still rings it in black, at 7% of the type size.
  if (wantsText && (s.texts || []).some(t => t.alpha != null && t.alpha < 1) &&
      !(await _vpProxyHasFeature('textalpha') && await _vpProxyHasFeature('textnoborder'))) {
    if (typeof toast === 'function') {
      toast('Faded text needs an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  // (dev0753) …and a colour it doesn't know about comes back white, which on a
  // light picture is the difference between a watermark and a blank.
  if (wantsText && (s.texts || []).some(t => _vpTextColor(t.color).id !== VP_TEXT_COLOR_DEF) &&
      !(await _vpProxyHasFeature('textcolor'))) {
    if (typeof toast === 'function') {
      toast('Coloured text needs an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  if (wantsMotion && !(await _vpProxyHasFeature('imagemotion'))) {
    if (typeof toast === 'function') {
      toast('Clips from a picture need an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  // (dev1086) Arrows are a new payload key, and an old proxy drops one without
  // a word — a clean picture with no arrow on it, which reads as success.
  if ((s.arrows || []).length && !(await _vpProxyHasFeature('arrows'))) {
    if (typeof toast === 'function') {
      toast('Arrows need an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  // (dev0959) A stale proxy would DROP rotate90 and render the picture the way
  // up it was stored — while the crop rect it is handed was measured on the
  // turned one. That is not a failed save, it is a confident save of the wrong
  // region, which is the worst of the three outcomes. So refuse before the
  // name prompt rather than after the render. Same trap dev0867 hit when an old
  // build silently dropped payload.color.
  if (_vpImgRotNow() && !(await _vpProxyHasFeature('imagerotate'))) {
    if (typeof toast === 'function') {
      toast('Quarter turns need an updated proxy — restart "node proxy.js" and retry', 4800);
    }
    return;
  }

  // (dev0959) ROTATED dimensions, matching the fractions. s.frac was dragged
  // against the turned picture, and both renderers crop AFTER their rotation
  // (jpegtran by its own fixed order — measured — and the ffmpeg chain because
  // the transpose is pushed ahead of the crop), so this is the space the rect
  // has to be expressed in. Reading naturalWidth/Height raw here would put a
  // portrait crop on a landscape frame the moment anything was turned.
  const _rot90 = _vpImgRot90(_vpImgRotNow());
  const VW = (_rot90 ? img.naturalHeight : img.naturalWidth)  || 0;
  const VH = (_rot90 ? img.naturalWidth  : img.naturalHeight) || 0;
  if (!VW || !VH) { if (typeof toast === 'function') toast('save: image not measured yet', 2200); return; }
  const even = n => Math.max(2, Math.floor(n / 2) * 2);
  // (dev0745) A gif is uncompressed-ish frames with a 256-colour palette: a
  // full-resolution one runs to hundreds of megabytes and takes minutes. Say
  // so BEFORE the encode rather than after it, with the number that matters.
  if (wantsMotion && s.motion.format === 'gif') {
    const gw = even(s.frac.w * VW), gh = even(s.frac.h * VH);
    const short = (s.resHeight === 'source') ? Math.min(gw, gh) : +s.resHeight;
    if (short > 720) {
      const ok = confirm('⚠ Big gif\n\nThis one is ' + short + 'p for ' + s.motion.durSec +
        's at 15fps — gifs that size run to hundreds of MB and take minutes.\n\n' +
        'Dropping the resolution to 720p or lower is the usual answer.\n\nEncode anyway?');
      if (!ok) { if (typeof toast === 'function') toast('save cancelled', 1600); return; }
    }
  }
  const id = prompt('Name this crop — it becomes\n\n    <name>_' +
                    parts.base + '_crop.' + parts.ext + '\n',
                    _vpLastCropName(parts.base));   // (dev0921)
  if (!id) { if (typeof toast === 'function') toast('save cancelled', 1600); return; }
  _vpRememberCropName(parts.base, id);   // (dev0921)
  const safeId = _vpCropSafeId(id);

  const verdict = _vpImgLossless(s, row);
  const moving  = !!(s.motion && s.motion.format !== 'still');
  // A clip names its own container; a still keeps the source's format where
  // ffmpeg can write it (png/webp stay lossless), else lands as JPEG.
  const outExt = moving ? s.motion.format
               : (verdict.ok ? parts.ext
                             : (/^(png|webp)$/i.test(parts.ext) ? parts.ext : 'jpg'));
  const outDir = parts.dir;   // (dev0863) beside the original
  // (dev0790) Which way up the OUTPUT is, taken from its pixels rather than from
  // the lock the box was drawn with — resHeight scales the short side, and with
  // a free ratio s.aspect no longer answers which side that is.
  let payload, route, sizeStr, engTok, effAspect = s.aspect;
  let rectTok = '';   // (dev1107) the rect in the picture's pixels, for the sidecar

  if (verdict.ok) {
    // Lossless: no tilt and no scale by definition, so the rect maps straight
    // onto the stored pixels — snapped to the block grid so jpegtran cuts
    // exactly here rather than rounding outward on its own.
    const box = _vpImgSnapMcu(
      Math.round(s.frac.x * VW), Math.round(s.frac.y * VH),
      Math.round(s.frac.w * VW), Math.round(s.frac.h * VH), VW, VH);
    sizeStr = Math.min(box.w, box.h) + 'p';
    engTok  = 'lossless';
    route   = 'jpegtran';
    effAspect = _vpEffAspect(box.w, box.h);
    rectTok = _vpRectTok(box.x, box.y, box.w, box.h, VW, VH);   // (dev1107)
    payload = { input: absInput, crop: box, overwrite: false };
    // (dev0959) The quarter turn rides along. jpegtran rotates first and crops
    // second whatever order the flags are given in (measured), and `box` is
    // already in the rotated frame, so the two simply compose. The proxy adds
    // -perfect: on a source whose edges are off the block grid the transform
    // would otherwise displace the picture silently, and _vpImgLossless has
    // already refused that case here.
    if (_vpImgRotNow()) payload.rotate90 = _vpImgRotNow();
  } else {
    // Re-encode. Tilt is handled exactly as the video path handles it: rotate
    // the whole frame onto an expanded square so the tilted rect is
    // axis-aligned, and express the crop in THAT canvas.
    const sw = even(s.frac.w * VW), sh = even(s.frac.h * VH);
    sizeStr = (s.resHeight === 'source') ? (Math.min(sw, sh) + 'p') : (s.resHeight + 'p');
    engTok  = 'q2';
    route   = 'ffmpeg';
    effAspect = _vpEffAspect(sw, sh);
    const angle = s.angle || 0;
    let cropBox, rotate = null;
    if (!angle) {
      cropBox = { w: sw, h: sh, x: even(s.frac.x * VW), y: even(s.frac.y * VH) };
    } else {
      const a = -angle * Math.PI / 180;
      const D = even(Math.ceil(Math.hypot(VW, VH)));
      const cx = (s.frac.x + s.frac.w / 2) * VW, cy = (s.frac.y + s.frac.h / 2) * VH;
      const u = cx - VW / 2, v = cy - VH / 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const ccx = D / 2 + (ca * u - sa * v), ccy = D / 2 + (sa * u + ca * v);
      cropBox = {
        w: sw, h: sh,
        x: Math.max(0, Math.min(D - sw, even(Math.round(ccx - sw / 2)))),
        y: Math.max(0, Math.min(D - sh, even(Math.round(ccy - sh / 2))))
      };
      rotate = { rad: a, ow: D, oh: D };
    }
    rectTok = _vpRectTok(angle ? s.frac.x * VW : cropBox.x,      // (dev1107)
                         angle ? s.frac.y * VH : cropBox.y, sw, sh, VW, VH);
    payload = {
      image: true, input: absInput, crop: cropBox,
      aspect: effAspect, resHeight: s.resHeight, quality: 2, overwrite: false
    };
    if (rotate) payload.rotate = rotate;
    // (dev0959) The quarter turn, as a transpose the proxy inserts BETWEEN the
    // EXIF correction and the crop. Order is the whole point and it is the same
    // order jpegtran uses: bake the stored orientation so the frame is upright
    // the way the browser showed it, THEN apply the user's turn, and only then
    // cut — because the rect was dragged on the turned picture. Note this is
    // additive to the EXIF transpose, not a replacement: dev0866 is the record
    // of what a double rotation costs, and the two are separate rotations that
    // genuinely both apply.
    if (_vpImgRotNow()) payload.rotate90 = _vpImgRotNow();
    // An EXIF-rotated original is baked upright first, so the rect means what
    // it looked like it meant on screen.
    if (s._exif > 1) payload.exif = s._exif;
    // (dev0867) The colour grade, if one is dialled in. Null when neutral, so an
    // ungraded save sends nothing and takes exactly the path it always has.
    const _colImg = (typeof window.vpColorPayload === 'function') ? window.vpColorPayload() : null;
    if (_colImg) payload.color = _colImg;
    // (dev0745) Captions. Wrapped here at the size ffmpeg will draw them, in
    // the OUTPUT frame's pixels — and always for the whole picture, since a
    // still has no clock to window them against.
    const dims = _vpOutputDims(s, sw, sh);
    const tr = _vpTextRenderList(s, dims.ow, dims.oh, 0, 0);
    const toks = [];
    if (tr.texts.length) {
      payload.texts = tr.texts;
      toks.push('txt' + tr.texts.length);
      // A faded caption is a watermark, and the filename should say so — that
      // is the difference between a file you can publish and one you can't.
      if (tr.texts.some(t => t.alpha != null)) toks.push('wm');
    }
    // (dev1086) Arrows, as PNGs at the size this render will be. The frame is
    // worked out from the aspect and resolution the PAYLOAD carries, because
    // those two are what the proxy derives its own frame from — and it refuses
    // an arrow drawn for any other.
    const aDims = _vpOutputDims({ resHeight: s.resHeight }, sw, sh, effAspect);
    const arrows = await _vpArrowRenderList(s.arrows, aDims.ow, aDims.oh, 0, 0, [], { untimed: true });
    if (arrows.length) { payload.arrows = arrows; toks.push('arw' + arrows.length); }
    // (dev0745) …and the clip, if one was asked for. The zoom box comes along
    // when it is armed; without it the picture is simply held for the duration.
    if (s.motion && s.motion.format !== 'still') {
      const fmt = s.motion.format;
      payload.motion = { durSec: s.motion.durSec, format: fmt,
                         fps: (fmt === 'gif') ? 15 : 30 };
      if (s.ken && s.ken.on) {
        payload.ken = { x: s.ken.frac.x, y: s.ken.frac.y, w: s.ken.frac.w, h: s.ken.frac.h };
        // (dev1104) …from the green start box, when there is one.
        if (s.ken.from) {
          const f = s.ken.from;
          payload.ken.from = { x: f.x, y: f.y, w: f.w, h: f.h };
        }
        toks.push(s.ken.from ? 'kbfrom' : 'kb');
      }
      // (dev1104) Boomerang: there and back.
      if (_vpIsBoom(s.loop)) {
        payload.loop = 'boom';
        if (s.loop === 'boom1') payload.boomEnds = 'single';
        toks.push(s.loop === 'boom1' ? 'boomerang1' : 'boomerang');
      }
      toks.push(fmt + s.motion.durSec + 'sec');
    }
    if (toks.length) engTok = toks.join('~');
  }

  // (dev0863) The name is <original>_crop_<what you called it>; everything the
  // old `~`-separated template spelled out — size, shape, tilt, engine, captions
  // — moves into the sidecar's description, where it is readable prose rather
  // than a filename nobody can scan.
  const angTok = s.angle ? ('r' + s.angle.toFixed(1).replace('.', '_') + 'deg') : '';
  // (dev0959) A quarter turn belongs in the sidecar for the same reason the
  // grade does: the file no longer stands the way the original did, and the
  // description is the only place that says so. Distinct spelling from angTok,
  // which is the fine tilt in degrees — "turn90" and "r1_5deg" are different
  // operations and reading them as one would be misleading.
  const turnTok = _vpImgRotNow() ? ('turn' + _vpImgRotNow()) : '';
  const detail = [sizeStr, effAspect, rectTok, angTok, turnTok,   // (dev1107) rectTok
                  s.freeRatio ? ('ar' + _vpAspectLabel(s.frac.w * VW, s.frac.h * VH)) : '',
                  'img', engTok, _vpColorToken()].filter(Boolean).join(' · ');
  const want = outDir + parts.sep + _vpCropOutStem(parts.base, safeId) + '.' + outExt;
  const free = await _vpCropFreePath(want);
  payload.output = free.path;
  const outName = String(free.path).split(/[\\/]/).pop();

  // (dev0867) A stale proxy drops payload.color and writes the picture
  // ungraded — a clean file that reads as success until you look at it.
  // Refuse up front, the way the deskew and caption gates on the video path do.
  // (dev0871) A stale proxy drops payload.vcodec and writes H.264 under an
  // H.265 filename, and drops payload.loop and writes a one-way clip. Both are
  // quiet wrong answers at the end of a long encode, so refuse them up front.
  if (payload.vcodec === 'h265' && !(await _vpProxyHasFeature('vpcodec'))) {
    if (typeof toast === 'function') {
      toast('H.265 needs an updated proxy — restart "node proxy.js", or pick H.264', 4400);
    }
    return;
  }
  if (payload.loop === 'boom' && !(await _vpProxyHasFeature('vploop'))) {
    if (typeof toast === 'function') {
      toast('A boomerang needs an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  // (dev1104) A still's boomerang, single end frames and the start box are all
  // new to the proxy, and an older one renders a one-way move from the whole
  // crop without a word.
  if ((payload.loop === 'boom' && !(await _vpProxyHasFeature('imgboom'))) ||
      (payload.boomEnds && !(await _vpProxyHasFeature('boomsingle'))) ||
      (payload.ken && payload.ken.from && !(await _vpProxyHasFeature('kenfrom')))) {
    if (typeof toast === 'function') {
      toast('A boomerang or a start box on a picture needs an updated proxy — restart "node proxy.js" and retry', 4600);
    }
    return;
  }
  // (dev0869) A stale proxy drops payload.speed and renders the clip at 1x —
  // the same silent wrong answer at the end of a long encode as a dropped grade.
  if (payload.speed && !(await _vpProxyHasFeature('vpspeed'))) {
    if (typeof toast === 'function') {
      toast('A speed change needs an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  if (payload.color && !(await _vpProxyHasFeature('color'))) {
    if (typeof toast === 'function') {
      toast('A colour grade needs an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  // (dev1091) Same trap one level down: a pre-dev1091 proxy grades the colour
  // and silently drops Clarity/Sharpen.
  if (payload.color && payload.color.detail && !(await _vpDetailFeaturesOk(payload.color.detail))) {
    if (typeof toast === 'function') {
      toast('Clarity/Sharpen need an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }

  const btn = s.el.bar.querySelector('#vp-crop-do');
  const origLabel = btn ? btn.textContent : null;
  const restore = () => { if (btn) { btn.disabled = false; btn.textContent = origLabel; } };
  const run = async () => {
    try {
      // A clip has a real duration to count progress against; a still is done
      // before the label can say anything useful.
      return await _vpCropRun(payload, btn, moving ? s.motion.durSec * 1000 : 0, route);
    } catch (err) {
      // jpegtran has no -n, so the proxy refuses an existing output with a 400
      // rather than a non-zero exit. Same situation, different shape — fold it
      // back into one so the overwrite prompt below covers both engines.
      const msg = (err && err.message) || String(err);
      if (/already exists/i.test(msg)) return { exitCode: 1, stderr: [msg], lastProgress: null };
      throw err;
    }
  };
  try {
    let result = await run();
    // Exit code plays no part — see the note on the video path: an ffmpeg that
    // refuses -n still exits 0. (jpegtran's refusal arrives as a 400, folded
    // into the same shape by run() above.)
    // (dev0863) With numbering on, this can only be a race (or a proxy too old
    // to have numbered the name) — either way the old prompt is still the right
    // question, since the alternative is losing a file that is already there.
    if (_vpCropStderrSaysExists(result.stderr)) {
      restore();
      if (!confirm('"' + outName + '" already exists. Overwrite?' +
                   (free.asked ? '' : '\n\n(Restart "node proxy.js" and the next one gets numbered instead.)'))) {
        if (typeof toast === 'function') toast('save cancelled', 1600);
        return;
      }
      payload.overwrite = true;
      result = await run();
    }
    if (result.exitCode !== 0 && _vpCropStderrSaysNotFound(result.stderr)) {
      restore();
      const slashIdx = relPath.indexOf('/');
      const rootName = (slashIdx >= 0) ? relPath.slice(0, slashIdx) : relPath;
      if (confirm('Could not find:\n  ' + absInput +
                  '\n\n' + _vpCropFailLine(result) +
                  '\n\nClear cached disk path for folder "' + rootName + '" and retry?')) {
        localStorage.removeItem('vpDiskRoot:' + rootName);
        return _vpImageSave(opts);
      }
      if (typeof toast === 'function') toast('save failed: file not found', 2600);
      return;
    }
    restore();
    if (result.exitCode === 0) {
      // (dev0910) The camera's own block, INSIDE the picture. First, because
      // everything after it is either a different file or a timestamp this
      // write would bump. `verdict.ok` is the lossless engine: jpegtran has not
      // touched a pixel, so its orientation tag still describes the file.
      const meta = await _vpCarryMetadata(absInput, payload.output,
        { lossless: verdict.ok, note: _vpCropNote(absInput, payload.output, detail) });   // (dev1108) note
      // (dev0863) The sidecar that says which picture this came out of.
      const xmp = await _vpWriteXmpSidecar(absInput, payload.output, detail);
      // (dev0872 / dev0909) …and the original's dates, on the picture and its
      // sidecar. Reported now, rather than warned about in a console.
      const dates = (await _vpCopySourceTimes(absInput, payload.output))
        ? '' : '  ·  ⚠ dates not copied';
      if (typeof toast === 'function') {
        toast((verdict.ok ? '⧉ saved lossless → ' : '↻ saved → ') + outName + xmp + meta + dates, 3400);
      }
    } else {
      // (dev0919) Same treatment as the video path: the real complaint, not
      // whatever ffmpeg happened to print last.
      const tail = _vpCropFailLine(result);
      if (typeof toast === 'function') toast('save failed: ' + tail, 6000);
      console.error('[image save failed]', { route, exitCode: result.exitCode, payload, stderr: result.stderr });
    }
  } catch (err) {
    restore();
    const msg = (err && err.message) || String(err);
    if (typeof toast === 'function') toast('save error: ' + msg, 3600);
    console.error('[image save error]', err);
  }
}

// (dev0872) Give the render the ORIGINAL's dates. A crop is a new view of an
// old moment, so a folder sorted by date should file it next to the footage it
// came from rather than at "now". Modified always; created too, where exiftool
// can write the Windows filesystem field. Best-effort — a file with the wrong
// date is a nuisance, a failed save is not, and the clip is already on disk.
async function _vpCopySourceTimes(sourcePath, outPath) {
  try {
    if (!(await _vpProxyHasFeature('vptimes'))) return false;
    const r = await fetch(PROXY_BASE + '/vp/copytimes', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: sourcePath, target: outPath })
    });
    const j = await r.json().catch(() => null);
    if (r.ok && j && j.ok) return true;
    console.warn('[copy times failed]', r.status, j);
  } catch (err) {
    console.warn('[copy times failed]', err);
  }
  return false;
}

// (dev0871) Write <clip>.html beside a rendered clip — a page that plays it on
// repeat. The mp4 cannot carry "loop" itself; a page can, and it is the thing
// you hand to someone or drop on a browser. Returns true when it lands.
async function _vpWriteLoopHtml(videoPath, mode) {
  try {
    if (!(await _vpProxyHasFeature('vploop'))) {
      if (typeof toast === 'function') {
        toast('the loop page needs an updated proxy — restart "node proxy.js"', 3600);
      }
      return false;
    }
    const r = await fetch(PROXY_BASE + '/vp/loophtml', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ video: videoPath, mode })
    });
    const j = await r.json().catch(() => null);
    if (r.ok && j && j.ok) return true;
    console.warn('[loop html failed]', r.status, j);
  } catch (err) {
    console.warn('[loop html failed]', err);
  }
  return false;
}

// (dev0293) G hotkey handler — save the A→B segment of the current disk
// video. Crop overlay visible → crop+scale re-encode. Hidden/absent →
// lossless stream copy (-c copy).
//
// (dev0296) Also wired to the Crop button (was _vpCropDoCrop). Both paths
// now prompt for an ID and use the same filename template. _vpCropDoCrop
// retired — its features (overwrite-confirm, not-found→clear-cache→retry,
// progress UI) all live here now.
//
// Filename template (no timestamp — order: base, id, size, aspect, kind, dur):
//   Base~id~SHORTp~L|P~full~NNminNNsec~.mp4    (lossless;    SHORTp from source)
//   Base~id~SIZE~L|P~crop~NNminNNsec~.mp4      (crop+scale;  SIZE from dropdown)
//
// opts.fromButton — when true (Crop-button click), missing AB shows a toast
// rather than silent return. Keeps the G hotkey's passthrough behavior so
// asdf/etc. stay free outside the AB context.
async function _vpGoSave(opts) {
  opts = opts || {};
  // (dev0744) The same button, one screen over: on a still there is no A→B to
  // check and no ffmpeg clip to build, so the image path takes it from here.
  if (_vpState && _vpState.imageMode) return _vpImageSave(opts);
  if (!_vpState || _vpState.aPoint == null || _vpState.bPoint == null) {
    if (opts.fromButton && typeof toast === 'function') toast('Set A and B first', 1800);
    return;
  }
  const row = window._vpCurrentRow;
  if (!row || !row._directVideoFile) {
    if (opts.fromButton && typeof toast === 'function') toast('Save only works for disk videos', 2200);
    return;
  }
  const relPath = row.comment || row.VidTitle || '';
  if (!relPath) {
    if (typeof toast === 'function') toast('save: no source file path on row', 2400);
    return;
  }
  const absInput = _vpCropResolveAbsPath(relPath);
  if (!absInput) {
    if (typeof toast === 'function') toast('save cancelled (need folder path)', 2200);
    return;
  }
  const parts = _vpSplitPath(absInput);
  if (!parts) {
    if (typeof toast === 'function') toast('save: cannot parse path', 2400);
    return;
  }
  // (dev0863) Both paths below write BESIDE the source, as
  // <original base>_crop_<name>.mp4 — see the note above _vpCropFreePath.
  const outDir = parts.dir;
  // Crop overlay visible → crop+scale. Else → lossless trim.
  const cropOn = !!(_vpState.crop && _vpState.crop.el.container.style.display !== 'none');
  const vid = _vpState.player && _vpState.player.el;
  // (dev1108) LosslessCut modes, picked on the encoder menu: the lossless trim
  // below even with the crop box up. 'no keyframe' needs a proxy that can write
  // the edit list — an older one would hand back a keyframe cut under that name.
  const llcMode = (_vpState.crop && _vpIsLlc(_vpState.crop.vcodec)) ? _vpState.crop.vcodec : null;
  if (llcMode === 'llc-exact' && !(await _vpProxyHasFeature('copyexact'))) {
    if (typeof toast === 'function') {
      toast('LosslessCut · no keyframe needs an updated proxy — restart "node proxy.js", or pick LosslessCut · keyframe', 4600);
    }
    return;
  }
  // (dev0717/dev0921) The enlargement preflight used to stop here and ask.
  // It no longer does: the factor is on the toolbar the whole time the box
  // is being drawn (far-left ⚠ chip), so a confirm at save could only
  // repeat what has already been on screen for a minute — one more OK
  // between deciding and rendering. The warning is a reading, not a gate.
  const id = prompt('Name this clip — it becomes\n\n    <name>_' +
                    parts.base + '_crop.mp4\n',
                    _vpLastCropName(parts.base));   // (dev0921)
  if (!id) { if (typeof toast === 'function') toast('save cancelled', 1600); return; }
  _vpRememberCropName(parts.base, id);   // (dev0921)
  const safeId = _vpCropSafeId(id);
  // (dev1060) Frame-exact: the frame shown at A is the first kept and the frame
  // shown at B the last; the cut sits half a frame outside both (_vpCutTimes).
  const _cut = await _vpCutTimes(Math.min(_vpState.aPoint, _vpState.bPoint),
                                 Math.max(_vpState.aPoint, _vpState.bPoint));
  const startSec = _cut.startSec;
  const endSec   = _cut.endSec;
  const durStr = _vpDurStr(endSec - startSec);
  // (dev0720) kenPayload: zoom ramp · (dev0777) trackPayload: moving window
  // (dev0863) detailParts is what the filename used to spell out — size, shape,
  // tilt, zoom, track, captions, duration. It goes in the sidecar now.
  let outName, payload, kenPayload = null, trackPayload = null, detailParts = [];
  let descreenReq = null;   // (dev1033) what the proxy measures the grid on, when armed
  let llcNote = '';         // (dev1108) where a lossless cut really starts, for the toast
  if (cropOn && !llcMode) {
    const s = _vpState.crop;
    let VW = vid.videoWidth, VH = vid.videoHeight;
    // (dev1034) …in the pixels ffmpeg will crop, which are not always the ones
    // the browser reports — see _vpStoredFrameSize.
    const stored = await _vpStoredFrameSize(absInput, VW, VH);
    if (stored) { VW = stored.w; VH = stored.h; }
    const even = n => Math.max(2, Math.floor(n / 2) * 2);
    // (dev0778) What renders is the rect CLIPPED to the frame, so every
    // dimension below is the intersection's. Identity for a rect that fits.
    const ef = _vpEffFrac(s);
    const sw = even(ef.w * VW), sh = even(ef.h * VH);
    // …and the output's shape, not the lock it was drawn with, decides which
    // side resHeight scales.
    const effAspect = _vpEffAspect(sw, sh);
    // (dev0297) When the resolution dropdown is "Same" (no scale), the actual
    // output dims are the crop dims, so report THAT in the filename rather
    // than the literal word 'source' (which was uninformative).
    // (dev1059) A GIF is held to 720 on the short side, whatever the dropdown
    // says: past that the file balloons for a picture 256 colours can't carry.
    let resHeight = s.resHeight;
    if (s.vcodec === 'gif') {
      const shortPx = (resHeight === 'source') ? Math.min(sw, sh) : +resHeight;
      if (shortPx > 720) resHeight = 720;
    }
    const sizeStr = (resHeight === 'source')
      ? (Math.min(sw, sh) + 'p')
      : (resHeight + 'p');
    // (dev0318) Crop position. No tilt → axis-aligned crop (unchanged path).
    // Tilt → rotate the whole frame by -angle onto an expanded D×D canvas so the
    // tilted rect becomes axis-aligned, then crop there. Geometry verified:
    // ffmpeg +rad = clockwise (matches CSS), so a = -angle; the crop center is
    // the source-px center remapped by R(a) about the frame center.
    // (dev0778) Bleed renders the INTERSECTION — sw/sh above already came from
    // _vpEffFrac, so the surplus was discarded rather than filled and there is
    // no pad, no canvas and nothing black. `off` is how far the clipped rect
    // sits inside the drawn one, which is what the caption remap needs.
    const clampI = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
    const toCanvas = (fx, fy) => ({
      x: clampI(Math.max(0, fx) * VW, 0, Math.max(0, VW - sw)),
      y: clampI(Math.max(0, fy) * VH, 0, Math.max(0, VH - sh))
    });
    const angle = s.angle || 0;
    // (dev0777) mapPt turns a rect position in source fractions into the crop's
    // top-left in whatever canvas the chain ends up cropping — rotated or the
    // bare frame. The static rect and every track keyframe both go through it,
    // so a track works under tilt without a second bit of geometry.
    let cropBox, rotate = null, angTok = '', mapPt, canvasW, canvasH;
    if (!angle) {
      mapPt = toCanvas; canvasW = VW; canvasH = VH;
    } else {
      const a = -angle * Math.PI / 180;
      // The rotate canvas already black-fills, so a bled rect just needs it big
      // enough to contain the rect — which hypot() usually already is.
      const D = even(Math.ceil(Math.max(Math.hypot(VW, VH), sw + 2, sh + 2)));
      const ca = Math.cos(a), sa = Math.sin(a);
      mapPt = (fx, fy) => {
        const cx = (Math.max(0, fx) + ef.w / 2) * VW, cy = (Math.max(0, fy) + ef.h / 2) * VH;
        const u = cx - VW / 2, v = cy - VH / 2;
        const ccx = D / 2 + (ca * u - sa * v), ccy = D / 2 + (sa * u + ca * v);
        // Clamp into the canvas so a heavily off-frame tilt black-fills instead
        // of failing the proxy's bounds check (the amber label already warned).
        return {
          x: Math.max(0, Math.min(D - sw, even(Math.round(ccx - sw / 2)))),
          y: Math.max(0, Math.min(D - sh, even(Math.round(ccy - sh / 2))))
        };
      };
      canvasW = canvasH = D;
      rotate = { rad: a, ow: D, oh: D };
      angTok = 'r' + angle.toFixed(1).replace('.', '_') + 'deg';
    }
    const p0 = mapPt(ef.x, ef.y);
    cropBox = { w: sw, h: sh, x: p0.x, y: p0.y };
    // (dev1033) The grid is measured on the SOURCE frame, from the middle of
    // the rect — crop and tilt don't change a pitch, only where to look.
    if (s.descreen && s.descreen !== 'off') {
      descreenReq = {
        input: absInput, trim: { startSec, endSec },
        rect: { cx: (Math.max(0, ef.x) + ef.w / 2) * VW, cy: (Math.max(0, ef.y) + ef.h / 2) * VH,
                w: sw, h: sh },
        frame: { w: VW, h: VH }
      };
    }
    detailParts = [sizeStr, effAspect, 'crop',
                   _vpRectTok(angle ? Math.max(0, ef.x) * VW : cropBox.x,      // (dev1107)
                              angle ? Math.max(0, ef.y) * VH : cropBox.y, sw, sh, VW, VH),
                   _vpTrimTok(startSec, endSec)];
    if (angTok) detailParts.push(angTok);
    // (dev0778) A bled render is no longer 16:9, so the name has to carry the
    // shape — 'L'/'P' alone stops being enough the moment the dial is used.
    // (dev0790) …and a free-shape crop is in exactly the same position.
    if (s.freeRatio || (s.bleed && (s.frac.w > 1.001 || s.frac.h > 1.001))) {
      detailParts.push('ar' + _vpAspectLabel(sw, sh).replace(':', '_'));
    }
    // (dev0720) Ken Burns: the amber box is where the zoom ENDS, reached at the
    // frame it was placed on and held from there to B. Sent as fractions of the
    // crop window plus that landing time relative to A; the proxy turns them
    // into a zoompan ramp. Needs the source frame rate, since zoompan re-times
    // the stream — probe it, and stand down rather than guess if that fails.
    let kenTok = '';
    if (s.ken && s.ken.on) {
      const fps = await _vpProbeFps(absInput);
      if (!fps) {
        if (typeof toast === 'function') {
          toast('Ken Burns needs the source frame rate and ffprobe could not read it — ' +
                'press Z to turn the zoom off, or fix the proxy', 4600);
        }
        return;
      }
      const k = s.ken;
      const landSec = Math.max(0, Math.min(endSec - startSec, k.atSec - startSec));
      // (dev0919) …and when it BEGINS. Rebased onto the cut exactly as the
      // landing is, then clamped inside it: a marker left behind by an A that
      // moved past it means "no wait", never a move that runs backwards.
      const waitSec = (k.fromSec == null)
        ? 0
        : Math.max(0, Math.min(landSec, k.fromSec - startSec));
      kenPayload = {
        x: k.frac.x, y: k.frac.y, w: k.frac.w, h: k.frac.h,
        holdSec: landSec,
        fps: fps
      };
      if (waitSec > 0.01) kenPayload.fromSec = +waitSec.toFixed(3);
      kenTok = 'kb' + (1 / k.frac.w).toFixed(1).replace('.', '_') + 'x';
      if (kenPayload.fromSec) kenTok += 'from' + waitSec.toFixed(1).replace('.', '_') + 's';
      // (dev1104) The green start box, when the move should not start on the
      // whole crop.
      if (k.from) {
        kenPayload.from = { x: k.from.x, y: k.from.y, w: k.from.w, h: k.from.h };
        kenTok += 'box' + (1 / k.from.w).toFixed(1).replace('.', '_') + 'x';
      }
      detailParts.push(kenTok);
    }
    // (dev0777) The tracking window. Keys are held in ABSOLUTE video seconds, so
    // they are re-cut onto the current A→B here — including evaluating the path
    // AT each mark, which is what makes a track survive moving the marks after
    // it was stamped. A track that does not actually move is dropped: it would
    // render an expression whose answer never changes.
    if (_vpTrackMoves(s)) {
      const keys = _vpTrackClipKeys(s.track, startSec, endSec).map(k => {
        const p = mapPt(k.x, k.y);
        return { t: +k.t.toFixed(3), x: p.x, y: p.y };
      });
      if (keys.length >= 2) {
        trackPayload = { keys, ease: s.track.ease, canvas: { w: canvasW, h: canvasH } };
        detailParts.push('trk' + keys.length);
      }
    }
    // (dev0724) Burned-in captions. Wrapped HERE, at the size ffmpeg will draw
    // them (drawtext can't wrap), and dropped entirely when every box is empty.
    // (dev0778) Text boxes are fractions of the DRAWN rect, and a bled rect is
    // wider than what renders — so re-express them against the intersection
    // before the wrap, or every caption sits too far left and wraps too narrow.
    // Identity when nothing is clipped, and done on a shallow clone so the live
    // boxes on screen keep their own coordinates.
    let tsrc = s;
    if (s.bleed && (ef.x !== s.frac.x || ef.y !== s.frac.y ||
                    ef.w !== s.frac.w || ef.h !== s.frac.h)) {
      tsrc = Object.create(s);
      tsrc.texts = s.texts.map(t => Object.assign(Object.create(t), {
        x:    (s.frac.x + t.x * s.frac.w - ef.x) / ef.w,
        y:    (s.frac.y + t.y * s.frac.h - ef.y) / ef.h,
        w:    t.w * s.frac.w / ef.w,
        size: t.size * s.frac.h / ef.h
      }));
    }
    const dims  = _vpOutputDims(s, sw, sh, effAspect);
    const tr    = _vpTextRenderList(tsrc, dims.ow, dims.oh, startSec, endSec);
    const texts = tr.texts, pauses = tr.pauses;
    if (texts.length)  detailParts.push('tx' + texts.length);
    // (dev1086) Arrows, as PNGs at the output size, windowed on the same
    // pause-shifted clock as the captions. Sized from `resHeight` — the one this
    // render actually uses (a GIF caps it) — since the proxy refuses an arrow
    // drawn for a frame it isn't rendering.
    const aDims  = _vpOutputDims({ resHeight }, sw, sh, effAspect);
    const arrows = await _vpArrowRenderList(_vpArrowsInRect(s, ef), aDims.ow, aDims.oh,
                                            startSec, endSec, pauses);
    if (arrows.length) detailParts.push('arw' + arrows.length);
    if (pauses.length) detailParts.push('pz' + pauses.length);
    if (s.deshake && s.deshake !== 'off') detailParts.push('ds-' + s.deshake);  // (dev0789)
    if (s.descreen && s.descreen !== 'off') detailParts.push('dscr-' + s.descreen);  // (dev1033)
    if (_vpColorToken()) detailParts.push(_vpColorToken());                     // (dev0867)
    // (dev0869) Speed goes in the sidecar detail too — a 4x clip is otherwise
    // indistinguishable from a short one at a glance.
    if (s.speed && s.speed !== 1) {
      detailParts.push((s.speed < 0 ? 'rev' : 'spd') +
                       Math.abs(s.speed).toString().replace('.', '_') + 'x');
    }
    // (dev0871) …and the encoder and the loop, for the same reason.
    if (s.vcodec === 'h265' || s.vcodec === 'gif') detailParts.push(s.vcodec);
    if (s.vcodec === 'h264amf') detailParts.push('h264 gpu');   // (dev1110)
    // (dev1092) …and the CRF actually sent, which nothing recorded before. A GIF
    // has none. (dev1110) The GPU's number is a QP and says so.
    if (s.vcodec !== 'gif') detailParts.push((s.vcodec === 'h264amf' ? 'qp' : 'crf') + s.crf);
    if (s.outFps) detailParts.push(s.outFps + 'fps');            // (dev1110)
    if (s.loop === 'boom1') detailParts.push('boomerang1');       // (dev1104) single end frames
    else if (s.loop === 'boom') detailParts.push('boomerang');
    else if (s.loop === 'fwd') detailParts.push('loop');
    detailParts.push(durStr);
    payload = {
      input: absInput,
      output: '',                       // (dev0863) filled in after the branch
      crop: cropBox,
      // (dev0871) CRF is per-encoder: x265 reaches the same picture at a NUMBER
      // a few points above x264's. (dev1092) That +5 now happens on the SLIDER
      // when the encoder is switched (see the encoder select), so the number
      // shown is the number sent — it used to be added here, out of sight.
      crf: s.crf,
      vcodec: s.vcodec || 'h264',
      preset: s.slow ? 'slow' : 'medium',
      aspect: effAspect, resHeight: resHeight,     // (dev0778) derived, see above; (dev1059) GIF cap
      audio: !!s.audio && s.vcodec !== 'gif',   // (dev0719) 🔇/🔊 → -an / -c:a copy; (dev1059) a GIF has none
      trim: { startSec, endSec },
      overwrite: false
    };
    if (rotate) payload.rotate = rotate;
    // (dev0867) The colour grade — see the note on the image path.
    const _colVid = (typeof window.vpColorPayload === 'function') ? window.vpColorPayload() : null;
    if (_colVid) payload.color = _colVid;
    // (dev0869) Speed / reverse. Only sent when it is actually something —
    // 1x means "as shot", and the proxy should take its untouched path.
    if (s.speed && s.speed !== 1) payload.speed = s.speed;
    if (s.outFps) payload.fps = s.outFps;   // (dev1110) absent = as shot
    // (dev0871) Only 'boom' changes the pixels; 'fwd' is purely the .html page
    // written after the render, so the proxy is not told about it at all.
    if (_vpIsBoom(s.loop)) payload.loop = 'boom';
    if (s.loop === 'boom1') payload.boomEnds = 'single';   // (dev1104)
    // (dev0778) No `pad` — a bled rect renders its intersection with the frame,
    // so nothing black is ever encoded. The proxy keeps the capability for the
    // day something genuinely needs a fixed output aspect; sending it is a
    // one-line change here.
    if (trackPayload) payload.track = trackPayload;   // (dev0777)
    if (kenPayload) payload.ken = kenPayload;   // (dev0720)
    if (texts.length) payload.texts = texts;    // (dev0724)
    if (arrows.length) payload.arrows = arrows; // (dev1086)
    // (dev0871) A boomerang plays its own soundtrack backwards halfway through,
    // which is never what is wanted — the render is silent, and saying so here
    // beats discovering it at the end of an encode.
    if (payload.loop === 'boom' && payload.audio) {
      payload.audio = false;
      if (typeof toast === 'function') {
        toast('⇄ a boomerang renders silent — a reversed soundtrack is noise', 3200);
      }
    }
    // (dev0727) Freeze frames. They make the video longer than its soundtrack,
    // so the render goes silent whatever the M switch says — say so rather than
    // hand back a clip that drifts further out of sync the longer it runs.
    if (pauses.length) {
      payload.pauses = pauses;
      if (payload.audio) {
        payload.audio = false;
        if (typeof toast === 'function') {
          toast('⏸ a pause makes the picture longer than the sound — this render is silent', 3600);
        }
      }
    }
  } else {
    // (dev0296) Source dims drive size+aspect for lossless filenames so the
    // resulting name still tells you the resolution at a glance.
    const VW = (vid && vid.videoWidth)  || 0;
    const VH = (vid && vid.videoHeight) || 0;
    const sourceShort = (VW && VH) ? Math.min(VW, VH) : 0;
    const sourceSizeStr = sourceShort ? (sourceShort + 'p') : 'source';
    const sourceAspect  = (VW && VH) ? ((VW >= VH) ? 'L' : 'P') : 'L';
    detailParts = [sourceSizeStr, sourceAspect, 'full', _vpTrimTok(startSec, endSec), durStr];   // (dev1107)
    payload = {
      input: absInput,
      output: '',                       // (dev0863) filled in after the branch
      trim: { startSec, endSec },
      overwrite: false
      // No `crop` → builder takes the lossless -c copy path.
    };
    // (dev1108) LosslessCut modes. 'no keyframe' asks for the edit-list cut:
    // the frame shown at A is the first one PLAYED, and the GOP lead-in rides
    // along hidden. Every other lossless cut — 'keyframe', and the plain one
    // with the crop box down, which always behaved this way — starts on the
    // keyframe at or before A, and now SAYS which one, since ffmpeg moves it
    // there without a word. One catch fixed on the way: the cut time sits half
    // a frame before A's frame (dev1060), so when A is itself a keyframe the
    // seek fell back a whole GOP. Then the cut starts ON that keyframe instead.
    if (llcMode === 'llc-exact') {
      payload.copyMode = 'exact';
      detailParts.splice(3, 0, 'LosslessCut no-keyframe (edit list)');
      llcNote = '  ·  plays from A exactly (lead-in hidden by an edit list)';
    } else {
      if (llcMode) detailParts.splice(3, 0, 'LosslessCut keyframe');
      const ks = await _vpKeyframesNear(absInput, _cut.aFrame);
      if (ks) {
        const onA = ks.find(k => Math.abs(k - _cut.aFrame) < 0.002);
        const kf  = (onA != null) ? onA : ks.filter(k => k <= startSec + 1e-6).pop();
        if (onA != null) {
          // A hair past the keyframe, so the proxy's 3-decimal seek can't round
          // below it and fall back a GOP; still far short of the next frame.
          payload.trim.startSec = onA + 0.0006;
          const ti = detailParts.findIndex(t => /^trim /.test(String(t)));
          if (ti >= 0) detailParts[ti] = _vpTrimTok(payload.trim.startSec, endSec);
        }
        if (kf != null) {
          const early = _cut.aFrame - kf;
          detailParts.splice(detailParts.length - 1, 0, 'from keyframe ' + kf.toFixed(3) + 's');
          llcNote = (early < 0.002)
            ? '  ·  A is a keyframe — starts exactly there'
            : '  ·  starts on the keyframe at ' + kf.toFixed(3) + 's, ' + early.toFixed(2) + 's before A';
        }
      }
    }
    if (llcMode && cropOn) llcNote += '  ·  whole frame — crop box, grade, speed and captions not applied';
  }
  // (dev0863) One name for both paths: beside the original, called after it,
  // numbered by the proxy if that name is taken.
  const detail = detailParts.filter(Boolean).join(' · ');
  const gifOut = (payload.vcodec === 'gif');   // (dev1059)
  const free = await _vpCropFreePath(
    outDir + parts.sep + _vpCropOutStem(parts.base, safeId) + (gifOut ? '.gif' : '.mp4'));
  payload.output = free.path;
  outName = String(free.path).split(/[\\/]/).pop();
  // (dev1059) A stale proxy refuses vcodec 'gif' outright — better said here.
  if (gifOut && !(await _vpProxyHasFeature('vpgif'))) {
    if (typeof toast === 'function') {
      toast('GIF needs an updated proxy — restart "node proxy.js", or pick H.264', 4400);
    }
    return;
  }
  // (dev1110) An older proxy refuses vcodec 'h264amf' outright, and drops
  // payload.fps without a word — a full-rate clip after a long encode.
  if (payload.vcodec === 'h264amf' && !(await _vpProxyHasFeature('h264amf'))) {
    if (typeof toast === 'function') {
      toast('H.264 · GPU needs an updated proxy — restart "node proxy.js", or pick H.264', 4400);
    }
    return;
  }
  if (payload.fps && !(await _vpProxyHasFeature('vpfps'))) {
    if (typeof toast === 'function') {
      toast('An output fps needs an updated proxy — restart "node proxy.js", or set fps same', 4400);
    }
    return;
  }
  // (dev0867) A stale proxy drops payload.color and renders the clip ungraded,
  // which looks like a success at the end of a long encode and is not one.
  if (payload.color && !(await _vpProxyHasFeature('color'))) {
    if (typeof toast === 'function') {
      toast('A colour grade needs an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  // (dev1091) …and a pre-dev1091 one drops Clarity/Sharpen the same way.
  if (payload.color && payload.color.detail && !(await _vpDetailFeaturesOk(payload.color.detail))) {
    if (typeof toast === 'function') {
      toast('Clarity/Sharpen need an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  // (dev1093) On a clip the grade runs AFTER the Ken Burns zoom, so a fixed
  // Clarity/Sharpen box would stay put while the picture slides under it.
  // (A still is graded before its zoom, so the box is right there.)
  if (payload.ken && payload.color && payload.color.detail && payload.color.detail.area) {
    if (typeof toast === 'function') {
      toast('The Clarity/Sharpen box can\'t be combined with a zoom move (Z) yet — remove one of them', 4600);
    }
    return;
  }
  // (dev0319) Deskew preflight — a stale proxy silently ignores payload.rotate
  // and applies the rotated-canvas crop coords to the raw frame (grabs the wrong
  // region, no deskew). Refuse loudly instead of writing a mis-cropped file.
  if (payload.rotate && !(await _vpProxyHasFeature('rotate'))) {
    if (typeof toast === 'function') toast('Deskew needs an updated proxy — restart "node proxy.js" and retry', 4000);
    return;
  }
  // (dev0719) Same for the silent-output switch: a stale proxy ignores
  // payload.audio and stream-copies the soundtrack in anyway. That's a quiet
  // wrong answer on a long encode, so refuse it the same way.
  if (payload.audio === false && !(await _vpProxyHasFeature('noaudio'))) {
    if (typeof toast === 'function') {
      toast('Silent output needs an updated proxy — restart "node proxy.js", ' +
            'or press M for 🔊 audio and retry', 4600);
    }
    return;
  }
  // (dev0777) …and the track, which fails in the worst way there is: a stale
  // proxy drops payload.track and renders a STATIC crop — a clean file that
  // looks like a success until you watch the subject wander out of it. That is
  // a silent wrong answer at the end of a long encode, so refuse it up front.
  // (dev0778) The reach needs no gate of its own: it renders as an ordinary
  // crop rect, which every build back to dev0293 understands.
  if (payload.track && !(await _vpProxyHasFeature('vptrack'))) {
    if (typeof toast === 'function') {
      toast('A tracking crop needs an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  // (dev0720) …and the zoom: an old proxy drops payload.ken and renders a static
  // crop, which looks like a success until you play it back.
  if (payload.ken && !(await _vpProxyHasFeature('kenburns'))) {
    if (typeof toast === 'function') {
      toast('Ken Burns needs an updated proxy — restart "node proxy.js" and retry', 4200);
    }
    return;
  }
  // (dev0919) …and the wait before that zoom starts. An old proxy validates the
  // fields it knows and ignores ken.fromSec, so the render would come back
  // looking finished with the move starting at the wrong moment — the failure
  // mode this whole family of checks exists to prevent. Only asked for when
  // there IS a wait, so an ordinary zoom still renders on an older proxy.
  if (payload.ken && payload.ken.fromSec > 0 && !(await _vpProxyHasFeature('kenwait'))) {
    if (typeof toast === 'function') {
      toast('A zoom that starts partway in needs an updated proxy — restart ' +
            '"node proxy.js" and retry (or ⇧Z to clear the start mark)', 5200);
    }
    return;
  }
  // (dev1104) …and the start box, and a boomerang's single end frames: an old
  // proxy ignores both and renders the dev0720 move / the doubled turn.
  if (payload.ken && payload.ken.from && !(await _vpProxyHasFeature('kenfrom'))) {
    if (typeof toast === 'function') {
      toast('A zoom start box needs an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  if (payload.boomEnds && !(await _vpProxyHasFeature('boomsingle'))) {
    if (typeof toast === 'function') {
      toast('Boomerang single end frames needs an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  // (dev0724) …and the captions: an old proxy ignores payload.texts and writes a
  // clean clip with no text in it, which reads as success until you play it.
  if (payload.texts && !(await _vpProxyHasFeature('drawtext'))) {
    if (typeof toast === 'function') {
      toast('Burned-in text needs an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  // (dev0745) …and a faded caption on a stale proxy comes out at full strength,
  // which is a watermark that ruins the picture it was meant to sit quietly on.
  // (dev0752) Same trigger, second ask: a faded box is drawn with no outline and
  // the overlay has already stopped showing one, so an old proxy rings it in
  // black anyway and the preview turns out to have been a promise it can't keep.
  if ((payload.texts || []).some(t => t.alpha != null) &&
      !(await _vpProxyHasFeature('textalpha') && await _vpProxyHasFeature('textnoborder'))) {
    if (typeof toast === 'function') {
      toast('Faded text needs an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  // (dev0750) …and the same for the face. A stale proxy draws every caption in
  // Segoe UI Symbol whatever was picked, which on a headline font is the wrong
  // wrap as well as the wrong letters.
  // (dev0753) …and the same for the fill, which an old proxy draws white.
  if ((payload.texts || []).some(t => t.color) && !(await _vpProxyHasFeature('textcolor'))) {
    if (typeof toast === 'function') {
      toast('Coloured text needs an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  if ((payload.texts || []).some(t => t.font) && !(await _vpProxyHasFeature('textfont'))) {
    if (typeof toast === 'function') {
      toast('Choosing the font needs an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  // (dev1086) …and the arrows, which an old proxy would drop the same way.
  if (payload.arrows && !(await _vpProxyHasFeature('arrows'))) {
    if (typeof toast === 'function') {
      toast('Arrows need an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  // (dev0727) …and the freeze frames, which an old proxy would drop — leaving a
  // clip that plays straight through with the captions at the wrong moments.
  if (payload.pauses && !(await _vpProxyHasFeature('vpause'))) {
    if (typeof toast === 'function') {
      toast('Pauses need an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  // (dev0727) Freezes lengthen the output, so the progress bar has to count them
  // too or it reads 100% while ffmpeg is still writing.
  const holdMs = (payload.pauses || []).reduce((n, p) => n + p.hold * 1000, 0);
  const totalMs = Math.max(0, (endSec - startSec) * 1000 + holdMs);

  // (dev0789) ── Deshake preflight ──────────────────────────────────────────
  // vidstab needs to measure the camera path before it can smooth it, so an
  // armed deshake turns this into two runs. Everything that could make the
  // render disagree with the measurement is refused here, where the message can
  // say what to turn off, rather than 400-ing out of the builder.
  const deshakeOn = !!(payload.crop && _vpState.crop && _vpState.crop.deshake &&
                       _vpState.crop.deshake !== 'off');
  if (deshakeOn) {
    if (!(await _vpProxyHasFeature('deshake'))) {
      if (typeof toast === 'function') toast('Deshake needs an updated proxy — restart "node proxy.js" and retry', 4400);
      return;
    }
    if (payload.track) {
      if (typeof toast === 'function') toast('Deshake and a moving crop fight each other — turn one off', 4000);
      return;
    }
  }
  // (dev1033) De-screen: a stale proxy would drop payload.descreen and hand
  // back the grid untouched at the end of a long encode.
  const descreenOn = !!(payload.crop && descreenReq);
  if (descreenOn && !(await _vpProxyHasFeature('descreen'))) {
    if (typeof toast === 'function') toast('De-screen needs an updated proxy — restart "node proxy.js" and retry', 4400);
    return;
  }
  const useBtn = cropOn ? _vpState.crop.el.bar.querySelector('#vp-crop-do') : null;
  const origLabel = useBtn ? useBtn.textContent : null;
  const pill = useBtn ? null : _vpMakeProgressPill(cropOn ? '' : 'Saving ');
  const target = useBtn || pill;
  function restoreUI() {
    if (useBtn) { useBtn.disabled = false; useBtn.textContent = origLabel; }
    if (pill) pill.dispose();
  }
  try {
    // (dev1033) Measure the screen grid across A→B first. A clip with no grid
    // is refused, not rendered: the filter is tuned to the grid it found, and
    // with nothing found there is nothing to tune it to but a blur.
    if (descreenOn) {
      if (useBtn) useBtn.disabled = true;
      if (target) target.textContent = '▦ measuring…';
      const strength = _vpState.crop.descreen;
      const m = await _vpDescreenMeasure(descreenReq);
      if (!m.ok) {
        restoreUI();
        if (typeof toast === 'function') toast('▦ ' + (m.error || 'grid measurement failed'), 5200);
        console.warn('[descreen measure]', m);
        return;
      }
      payload.descreen = { strength, samples: m.samples };
      if (typeof toast === 'function') {
        const px = (m.max - m.min < 0.1) ? m.min.toFixed(1) : (m.min.toFixed(1) + '–' + m.max.toFixed(1));
        toast('▦ screen grid ' + px + ' px — de-screening ' + strength, 2600);
      }
    }
    // (dev0789) Pass 1 of a deshake: measure only, no file written. Its id ties
    // the .trf to the render that follows. Bail on failure rather than let the
    // transform run against a missing/stale motion file.
    if (deshakeOn) {
      const dsId = 'ds' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      const preset = _vpState.crop.deshake;
      const detect = await _vpCropRun(
        { input: payload.input, crop: payload.crop, trim: payload.trim,
          deshake: { pass: 'detect', id: dsId, preset } },
        target, totalMs);
      if (detect.exitCode !== 0) {
        restoreUI();
        const tail = _vpCropFailLine(detect);   // (dev1034) the cause, not the last line
        if (typeof toast === 'function') toast('deshake analysis failed: ' + tail, 4200);
        console.error('[deshake detect failed]', detect);
        return;
      }
      payload.deshake = { pass: 'transform', id: dsId, preset };
    }
    let result = await _vpCropRun(payload, target, totalMs);
    // (dev0744) NOT gated on a non-zero exit: ffmpeg refuses -n by printing
    // "already exists" and then exiting 0 (verified on the current build), so
    // requiring a failure code here meant the overwrite prompt never appeared
    // and the toast said "saved" for a render that never happened.
    if (_vpCropStderrSaysExists(result.stderr)) {
      restoreUI();
      if (confirm('"' + outName + '" already exists. Overwrite?' +
                  (free.asked ? '' : '\n\n(Restart "node proxy.js" and the next one gets numbered instead.)'))) {
        // Re-mount pill if we tore it down above (overwrite path re-runs).
        const pill2 = useBtn ? null : _vpMakeProgressPill('Saving ');
        const target2 = useBtn || pill2;
        payload.overwrite = true;
        result = await _vpCropRun(payload, target2, totalMs);
        if (pill2) pill2.dispose();
        if (useBtn) { useBtn.disabled = false; useBtn.textContent = origLabel; }
      } else {
        if (typeof toast === 'function') toast('save cancelled', 1600);
        return;
      }
    }
    // (dev0291 / dev0296) "no such file" usually means cached absRoot is wrong.
    // Offer to clear it so the next attempt re-prompts the user.
    if (result.exitCode !== 0 && _vpCropStderrSaysNotFound(result.stderr)) {
      restoreUI();
      const slashIdx = relPath.indexOf('/');
      const rootName = (slashIdx >= 0) ? relPath.slice(0, slashIdx) : relPath;
      if (confirm('ffmpeg could not find:\n  ' + absInput +
                  '\n\n' + _vpCropFailLine(result) +
                  '\n\nClear cached disk path for folder "' + rootName + '" and retry?')) {
        localStorage.removeItem('vpDiskRoot:' + rootName);
        return _vpGoSave(opts);
      }
      if (typeof toast === 'function') toast('save failed: file not found', 2600);
      console.error('[save not found]', { exitCode: result.exitCode, payload,
        stderr: result.stderr, lastProgress: result.lastProgress });
      return;
    }
    restoreUI();
    if (result.exitCode === 0) {
      // (dev0910) The camera name and model, which ffmpeg's own flags cannot
      // reach. First — everything after it is a different file or a timestamp
      // this write would bump. A clip is always a re-encode, so there is no
      // orientation question to answer here.
      const meta = await _vpCarryMetadata(absInput, payload.output, {});
      // (dev0863) The sidecar that says which clip this came out of.
      const xmp = await _vpWriteXmpSidecar(absInput, payload.output, detail);
      // (dev0872) The original's dates, so the clip files beside its source.
      // After the sidecar, which writes the mp4's own modify time as it goes
      // — and which the proxy now stamps too.
      // (dev0909) SAY when this fails. It had been failing on every render
      // since dev0872 (the proxy's path check rejected backslashes, so every
      // Windows path came back 400) and nothing on screen said so, because the
      // only report was a console.warn nobody had reason to open.
      const dates = (await _vpCopySourceTimes(absInput, payload.output))
        ? '' : '  ·  ⚠ dates not copied';
      // (dev0871) …and, when a loop was asked for, the page that plays it on
      // repeat. A failure here is worth a word but not an alarm: the clip
      // itself is already written and good.
      let loopMode = (cropOn && !llcMode && _vpState.crop) ? _vpState.crop.loop : 'off';   // (dev1108) not on a LosslessCut
      if (loopMode === 'boom1') loopMode = 'boom';   // (dev1104) the page is the same
      let loopNote = '';
      // (dev1059) A GIF loops by itself; the page would only wrap it in a video tag.
      if ((loopMode === 'fwd' || loopMode === 'boom') && !gifOut) {
        loopNote = (await _vpWriteLoopHtml(payload.output, loopMode)) ? ' + .html' : '';
      }
      if (typeof toast === 'function') {
        toast('saved → ' + outName + xmp + meta + loopNote + dates + llcNote, llcNote ? 6000 : 3200);   // (dev1108)
      }
    } else {
      // (dev0919) The REASON, not just the last thing printed — see
      // _vpCropFailLine. Long enough on screen to be read and acted on.
      const tail = _vpCropFailLine(result);
      if (typeof toast === 'function') toast('save failed: ' + tail, 6000);
      console.error('[save failed]', { exitCode: result.exitCode, payload,
        stderr: result.stderr, lastProgress: result.lastProgress });
    }
  } catch (err) {
    restoreUI();
    const msg = (err && err.message) || String(err);
    if (typeof toast === 'function') toast('save error: ' + msg, 3600);
    console.error('[save error]', err);
  }
}

// (dev0943) ── J / the JPG button: this frame, as a still ───────────────────
//
// The rect on screen rendered as a JPEG instead of a clip. Everything that
// shapes the mp4 shapes this too — the crop, the bleed's clip to the frame, the
// tilt, the resolution dropdown, the colour grade, the captions that are up at
// this moment — because the point is a still that MATCHES the clip it was
// pulled out of, not a second way of framing the same footage.
//
// What it deliberately ignores is the clock. A→B, the Ken Burns ramp, the
// tracking window, the freezes, the speed and the loop all describe how a clip
// moves through time, and a photograph does not move: the frame you get is the
// one under the playhead, so pause where you want it and press J.
//
// QUALITY 90, as close as this encoder can be asked to come. ffmpeg's mjpeg has
// no 0-100 dial — it takes `-q:v` on a 1..31 qscale, quantized to whole numbers
// with a floor of 2. Measured by reading the DQT tables back out of its own
// output and matching them against the IJG quality ladder: q:v 2 ≈ 94, 3 ≈ 91,
// 4 ≈ 88, 5 ≈ 85. So 3 is the one, and 2 would be a bigger file than was asked
// for rather than a better picture.
const VP_JPG_QSCALE = 3;

async function _vpFrameSave(opts) {
  opts = opts || {};
  const s = _vpState && _vpState.crop;
  if (!s || s.el.container.style.display === 'none') {
    if (typeof toast === 'function') {
      toast('Press C for the crop box first — J saves what is inside it', 3200);
    }
    return;
  }
  const row = window._vpCurrentRow;
  if (!row || !row._directVideoFile) {
    if (typeof toast === 'function') toast('JPG only works for disk videos', 2200);
    return;
  }
  const vid = _vpState.player && _vpState.player.el;
  const VW = (vid && vid.videoWidth) || 0, VH = (vid && vid.videoHeight) || 0;
  if (!VW || !VH) {
    if (typeof toast === 'function') toast('JPG: the frame size is not known yet', 2400);
    return;
  }
  const relPath = row.comment || row.VidTitle || '';
  if (!relPath) {
    if (typeof toast === 'function') toast('JPG: no source file path on row', 2400);
    return;
  }
  const absInput = _vpCropResolveAbsPath(relPath);
  if (!absInput) {
    if (typeof toast === 'function') toast('save cancelled (need folder path)', 2200);
    return;
  }
  const parts = _vpSplitPath(absInput);
  if (!parts) {
    if (typeof toast === 'function') toast('JPG: cannot parse path', 2400);
    return;
  }
  // (dev0943) A proxy that has never heard of seekSec ignores it and writes
  // FRAME ONE — a clean, correctly-cropped picture of the wrong moment, which
  // is exactly the quiet wrong answer every gate on the clip path exists to
  // prevent. Asked before the name prompt, so a stale proxy costs no typing.
  if (!(await _vpProxyHasFeature('imageframe'))) {
    if (typeof toast === 'function') {
      toast('A frame grab needs an updated proxy — restart "node proxy.js" and retry', 4600);
    }
    return;
  }
  // (dev1086) Same question for the arrows, before the name prompt.
  if ((s.arrows || []).length && !(await _vpProxyHasFeature('arrows'))) {
    if (typeof toast === 'function') {
      toast('Arrows need an updated proxy — restart "node proxy.js" and retry', 4400);
    }
    return;
  }
  // (dev1091) …and Clarity/Sharpen, which a pre-dev1091 proxy drops silently.
  {
    const _c = (typeof window.vpColorPayload === 'function') ? window.vpColorPayload() : null;
    if (_c && _c.detail && !(await _vpDetailFeaturesOk(_c.detail))) {
      if (typeof toast === 'function') {
        toast('Clarity/Sharpen need an updated proxy — restart "node proxy.js" and retry', 4400);
      }
      return;
    }
  }

  const atSec = Math.max(0, +(vid.currentTime || 0));
  const id = prompt('Name this frame — it becomes\n\n    <name>_' +
                    parts.base + '_crop.jpg\n',
                    _vpLastCropName(parts.base));
  if (!id) { if (typeof toast === 'function') toast('save cancelled', 1600); return; }
  _vpRememberCropName(parts.base, id);
  const safeId = _vpCropSafeId(id);

  // ── Geometry, verbatim from the clip path — see the crop branch of
  // _vpGoSave for why each step is the shape it is.
  const even = n => Math.max(2, Math.floor(n / 2) * 2);
  const ef = _vpEffFrac(s);
  const sw = even(ef.w * VW), sh = even(ef.h * VH);
  const effAspect = _vpEffAspect(sw, sh);
  const angle = s.angle || 0;
  let cropBox, rotate = null, angTok = '';
  if (!angle) {
    const clampI = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
    cropBox = { w: sw, h: sh,
                x: clampI(Math.max(0, ef.x) * VW, 0, Math.max(0, VW - sw)),
                y: clampI(Math.max(0, ef.y) * VH, 0, Math.max(0, VH - sh)) };
  } else {
    const a = -angle * Math.PI / 180;
    const D = even(Math.ceil(Math.max(Math.hypot(VW, VH), sw + 2, sh + 2)));
    const ca = Math.cos(a), sa = Math.sin(a);
    const cx = (Math.max(0, ef.x) + ef.w / 2) * VW, cy = (Math.max(0, ef.y) + ef.h / 2) * VH;
    const u = cx - VW / 2, v = cy - VH / 2;
    const ccx = D / 2 + (ca * u - sa * v), ccy = D / 2 + (sa * u + ca * v);
    cropBox = { w: sw, h: sh,
                x: Math.max(0, Math.min(D - sw, even(Math.round(ccx - sw / 2)))),
                y: Math.max(0, Math.min(D - sh, even(Math.round(ccy - sh / 2)))) };
    rotate = { rad: a, ow: D, oh: D };
    angTok = 'r' + angle.toFixed(1).replace('.', '_') + 'deg';
  }
  const sizeStr = (s.resHeight === 'source') ? (Math.min(sw, sh) + 'p') : (s.resHeight + 'p');

  const payload = {
    image: true,
    input: absInput,
    output: '',                    // filled in below, once the free name is known
    crop: cropBox,
    seekSec: +atSec.toFixed(3),    // (dev0943) which frame
    aspect: effAspect, resHeight: s.resHeight,
    quality: VP_JPG_QSCALE,
    overwrite: false
  };
  if (rotate) payload.rotate = rotate;
  // (dev0867) The grade, exactly as the clip gets it.
  const col = (typeof window.vpColorPayload === 'function') ? window.vpColorPayload() : null;
  if (col) payload.color = col;

  // (dev0943) The captions that are actually up at this instant, with their
  // TIMING stripped: a still has no clock for a from/to to be read against, and
  // an `enable=` window on a one-frame render is a caption that silently fails
  // to draw. A bled rect is re-expressed against the intersection first, the
  // same way the clip path does it, and on a shallow clone so the live boxes on
  // screen keep their own coordinates.
  const shown = (s.texts || []).filter(t =>
    (t.atStart == null || t.atStart <= atSec + 0.001) &&
    (t.atEnd   == null || t.atEnd   >= atSec - 0.001));
  if (shown.length) {
    const bled = !!(s.bleed && (ef.x !== s.frac.x || ef.y !== s.frac.y ||
                                ef.w !== s.frac.w || ef.h !== s.frac.h));
    const tsrc = Object.create(s);
    tsrc.texts = shown.map(t => Object.assign(Object.create(t),
      { atStart: null, atEnd: null, pauseSec: 0 },
      bled ? {
        x:    (s.frac.x + t.x * s.frac.w - ef.x) / ef.w,
        y:    (s.frac.y + t.y * s.frac.h - ef.y) / ef.h,
        w:    t.w * s.frac.w / ef.w,
        size: t.size * s.frac.h / ef.h
      } : {}));
    const dims = _vpOutputDims(s, sw, sh, effAspect);
    const tr = _vpTextRenderList(tsrc, dims.ow, dims.oh, 0, 0);
    if (tr.texts.length) payload.texts = tr.texts;
  }
  // (dev1086) …and the arrows up at this instant, untimed for the same reason.
  const shownArrows = _vpArrowsInRect(s, ef).filter(a =>
    (a.atStart == null || a.atStart <= atSec + 0.001) &&
    (a.atEnd   == null || a.atEnd   >= atSec - 0.001));
  if (shownArrows.length) {
    const aDims = _vpOutputDims({ resHeight: s.resHeight }, sw, sh, effAspect);
    const arrows = await _vpArrowRenderList(shownArrows, aDims.ow, aDims.oh, 0, 0, [], { untimed: true });
    if (arrows.length) payload.arrows = arrows;
  }

  // (dev0863) The sidecar's description — what the filename used to spell out.
  // The timestamp is in it because that is the one fact about a frame grab that
  // nothing else records: two stills of the same crop differ only in when.
  const detail = [sizeStr, effAspect, 'jpg q90',
                  _vpRectTok(angle ? Math.max(0, ef.x) * VW : cropBox.x,      // (dev1107)
                             angle ? Math.max(0, ef.y) * VH : cropBox.y, sw, sh, VW, VH),
                  angTok,
                  (s.freeRatio ? ('ar' + _vpAspectLabel(sw, sh).replace(':', '_')) : ''),
                  'at ' + atSec.toFixed(3) + 's',   // (dev1107) to the millisecond, like trim
                  (payload.texts ? ('tx' + payload.texts.length) : ''),
                  (payload.arrows ? ('arw' + payload.arrows.length) : ''),   // (dev1086)
                  _vpColorToken()].filter(Boolean).join(' · ');

  const free = await _vpCropFreePath(
    parts.dir + parts.sep + _vpCropOutStem(parts.base, safeId) + '.jpg');
  payload.output = free.path;
  const outName = String(free.path).split(/[\\/]/).pop();

  const btn = s.el.bar.querySelector('#vp-crop-jpg');
  const origLabel = btn ? btn.textContent : null;
  const restore = () => { if (btn) { btn.disabled = false; btn.textContent = origLabel; } };
  try {
    // One frame: there is no duration to count against, so the label just spins.
    let result = await _vpCropRun(payload, btn, 0);
    // Not gated on the exit code — ffmpeg refuses -n by printing "already
    // exists" and exiting 0. See the same note on the clip path.
    if (_vpCropStderrSaysExists(result.stderr)) {
      restore();
      if (!confirm('"' + outName + '" already exists. Overwrite?' +
                   (free.asked ? '' : '\n\n(Restart "node proxy.js" and the next one gets numbered instead.)'))) {
        if (typeof toast === 'function') toast('save cancelled', 1600);
        return;
      }
      payload.overwrite = true;
      result = await _vpCropRun(payload, btn, 0);
    }
    if (result.exitCode !== 0 && _vpCropStderrSaysNotFound(result.stderr)) {
      restore();
      const slashIdx = relPath.indexOf('/');
      const rootName = (slashIdx >= 0) ? relPath.slice(0, slashIdx) : relPath;
      if (confirm('ffmpeg could not find:\n  ' + absInput +
                  '\n\n' + _vpCropFailLine(result) +
                  '\n\nClear cached disk path for folder "' + rootName + '" and retry?')) {
        localStorage.removeItem('vpDiskRoot:' + rootName);
        return _vpFrameSave(opts);
      }
      if (typeof toast === 'function') toast('JPG failed: file not found', 2600);
      console.error('[frame save not found]', { exitCode: result.exitCode, payload, stderr: result.stderr });
      return;
    }
    restore();
    if (result.exitCode === 0) {
      // (dev0910/0863/0872) The same three finishing passes the clip gets: the
      // camera block inside the file, the sidecar beside it, and the original's
      // dates on both. `orient` is left to reset — ffmpeg has already handed
      // back an upright picture, so carrying "Rotate 90 CW" across would tell
      // every reader to turn it on its side.
      const meta  = await _vpCarryMetadata(absInput, payload.output,
        { note: _vpCropNote(absInput, payload.output, detail) });   // (dev1108) the record, inside the JPG
      const xmp   = await _vpWriteXmpSidecar(absInput, payload.output, detail);
      const dates = (await _vpCopySourceTimes(absInput, payload.output))
        ? '' : '  ·  ⚠ dates not copied';
      if (typeof toast === 'function') {
        toast('🖼 saved → ' + outName + xmp + meta + dates, 3200);
      }
    } else {
      const tail = _vpCropFailLine(result);
      if (typeof toast === 'function') toast('JPG failed: ' + tail, 6000);
      console.error('[frame save failed]', { exitCode: result.exitCode, payload,
        stderr: result.stderr, lastProgress: result.lastProgress });
    }
  } catch (err) {
    restore();
    const msg = (err && err.message) || String(err);
    if (typeof toast === 'function') toast('JPG error: ' + msg, 3600);
    console.error('[frame save error]', err);
  }
}

// (dev0289) Match the ffmpeg "-n refused to overwrite" stderr line. ffmpeg's
// wording varies slightly across versions ("File '...' already exists. Exiting."
// or "Not overwriting - exiting"), so case-insensitive substring is robust.
function _vpCropStderrSaysExists(lines) {
  return lines.some(l => /already exists/i.test(l) || /not overwriting/i.test(l));
}

// (dev0319) Capability check — true only if the proxy advertises the named
// feature at GET /version. A stale proxy (or any without /version) returns
// false, letting the caller refuse the job instead of writing a wrong file.
// (dev0719) Generalized from _vpProxySupportsRotate; 'noaudio' joined 'rotate'.
// (dev1091/1092) Can the running proxy render this color.detail exactly as
// previewed? dev1091 knows Clarity/Sharpen; dev1092 adds Clarity's radius.
async function _vpDetailFeaturesOk(d) {
  if (!d) return true;
  if (!(await _vpProxyHasFeature('vpdetail'))) return false;
  if (d.clarityFrac != null && !(await _vpProxyHasFeature('vpdetailr'))) return false;
  if (d.area && !(await _vpProxyHasFeature('vpdetailarea'))) return false;   // (dev1093)
  if (d.area && d.area.q && !(await _vpProxyHasFeature('vpdetailquad'))) return false;   // (dev1103)
  if (d.threshold && !(await _vpProxyHasFeature('vpdetailt'))) return false;  // (dev1094)
  return true;
}

async function _vpProxyHasFeature(name) {
  try {
    const r = await fetch(PROXY_BASE + '/version', { method: 'GET' });
    if (!r.ok) return false;
    const j = await r.json();
    return !!(j && Array.isArray(j.features) && j.features.includes(name));
  } catch (_) { return false; }
}

// (dev0720) Source frame rate, as ffprobe's exact rational string ("30000/1001",
// "25/1") — handed to zoompan verbatim so the Ken Burns pass re-times the stream
// to exactly what came in. HTMLVideoElement exposes no frame rate, hence the
// round trip. Returns null when the probe fails or answers something unusable;
// the caller refuses the render rather than inventing 30fps and juddering it.
async function _vpProbeFps(absPath) {
  try {
    const r = await fetch(PROXY_BASE + '/exec/ffprobe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: absPath, streams: true })
    });
    if (!r.ok) return null;
    const j = await r.json();
    const st = j && j.result && Array.isArray(j.result.streams) && j.result.streams[0];
    if (!st) return null;
    // r_frame_rate is the container's nominal rate; avg_frame_rate can read 0/0
    // on some captures, so prefer r_ and fall back.
    // (dev1081) …EXCEPT when the two disagree. A Galaxy clip shot in variable
    // frame rate says r_frame_rate=120/1 — its 120 Hz timebase, not a frame
    // rate — while its frames really arrive every 33.3 ms (measured: 718 of 740
    // gaps on 20261002_161056.mp4). zoompan stamps each frame at the rate it is
    // given, so 741 frames at "120" came out a 6.2 s clip of a 24.7 s cut, 4×
    // fast; and the ramp, counted at 120 frames a second, set its start past
    // the last frame, so the zoom never moved at all. avg_frame_rate is the
    // truth on such a file — frames ÷ duration. A constant-rate file gives the
    // same two numbers, so it keeps r_'s exact rational as before.
    const parse = cand => {
      const s = String(cand || '');
      const m = /^(\d+)\/(\d+)$/.exec(s);
      if (m && +m[1] > 0 && +m[2] > 0) return { str: m[1] + '/' + m[2], val: +m[1] / +m[2] };
      const n = parseFloat(s);
      return (Number.isFinite(n) && n > 0) ? { str: String(n), val: n } : null;
    };
    const rf = parse(st.r_frame_rate), af = parse(st.avg_frame_rate);
    if (af && (!rf || Math.abs(rf.val / af.val - 1) > 0.05)) {
      // The average of a jittery clip is a long fraction (33345000/1111537 =
      // 29.9988); snap it to the standard rate it is plainly meant to be. The
      // NEAREST one — 29.9988 is inside 0.5% of 29.97 as well as of 30.
      let best = null, bestErr = 0.005;
      for (const std of ['24000/1001', '24/1', '25/1', '30000/1001', '30/1', '48/1',
                         '50/1', '60000/1001', '60/1', '100/1', '120/1', '240/1']) {
        const err = Math.abs(af.val / parse(std).val - 1);
        if (err < bestErr) { best = std; bestErr = err; }
      }
      return best || af.str;
    }
    return rf ? rf.str : (af ? af.str : null);
  } catch (_) { return null; }
}

// (dev1034) The frame size ffmpeg will actually crop. A video with non-square
// pixels — the tablet screen captures carry SAR 157:158 — is reported by Chrome
// at its DISPLAY size, one axis stretched: 1920×1080 stored reads 1920×1087
// (measured: SAR 99:100 reads 1920×1091). ffmpeg crops STORED pixels, so a rect
// converted with the stretched number and touching the frame edge asked for a
// crop taller than the frame — "Invalid too big or non positive size", and with
// deshake armed the analysis pass hit it first, reported only as "Nothing was
// written into output file". Fractions map onto the stored frame by plain
// scaling, so swapping the size is the whole fix.
// ffprobe gives the CODED size, before any rotation flag, so both orientations
// are tried; the browser keeps one axis exact, which is how the match is made.
// Returns {w,h} to use instead, or null to keep the browser's numbers.
async function _vpStoredFrameSize(absPath, VW, VH) {
  if (!(VW > 0 && VH > 0)) return null;
  try {
    const r = await fetch(PROXY_BASE + '/exec/ffprobe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: absPath, streams: true })
    });
    if (!r.ok) return null;
    const j = await r.json();
    const st = j && j.result && Array.isArray(j.result.streams) && j.result.streams[0];
    const w = st ? +st.width : 0, h = st ? +st.height : 0;
    if (!(w > 0 && h > 0)) return null;
    for (const [cw, ch] of [[w, h], [h, w]]) {
      if (cw === VW && ch === VH) return null;           // square pixels: nothing to fix
      if ((cw === VW || ch === VH) && Math.abs((cw / ch) / (VW / VH) - 1) < 0.2) {
        return { w: cw, h: ch };
      }
    }
  } catch (_) {}
  return null;
}

// (dev1033) Ask the proxy to find the screen grid across A→B. Resolves its
// answer — {ok, samples:[{t,pitch}], min, max} or {ok:false, error} — and
// never throws, so the caller has one shape to read.
async function _vpDescreenMeasure(req) {
  try {
    const r = await fetch(PROXY_BASE + '/edit/descreen', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req)
    });
    const j = await r.json().catch(() => null);
    return j || { ok: false, error: 'grid measurement failed (HTTP ' + r.status + ')' };
  } catch (e) {
    return { ok: false, error: 'proxy unreachable — is "node proxy.js" running?' };
  }
}

// (dev0289) One request/response cycle to /exec/ffmpeg. Resolves with
// {exitCode, stderr[], lastProgress}. Throws only on network/fetch error.
//
// (dev0293) `btn` is now duck-typed: may be a real <button>, a plain <div>,
// or any object with a writable `textContent`. The `disabled` property is
// set only if present — divs don't have it, so they're spared the noise.
// (dev0744) `route` names the /exec binary — 'ffmpeg' unless the image crop
// sends this down the lossless 'jpegtran' path, which streams the same NDJSON
// (no progress lines; the exit code carries the verdict).
async function _vpCropRun(payload, btn, totalMs, route) {
  const setLabel = s => { if (btn) btn.textContent = s; };
  const setDisabled = b => { if (btn && 'disabled' in btn) btn.disabled = b; };
  setDisabled(true);
  setLabel('0%');
  const res = await fetch(PROXY_BASE + '/exec/' + (route || 'ffmpeg'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error('HTTP ' + res.status + (txt ? ': ' + txt.slice(0, 200) : ''));
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const stderr = [];
  let exitCode = -1;
  let lastProgress = null;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
      if (!line) continue;
      let ev;
      try { ev = JSON.parse(line); } catch (_) { continue; }
      if (ev.type === 'progress') {
        lastProgress = ev;
        const pct = (totalMs > 0 && ev.timeMs != null)
          ? Math.min(100, Math.max(0, Math.round(ev.timeMs / totalMs * 100)))
          : null;
        const spd = ev.speed ? (' · ' + ev.speed) : '';
        // (dev0294) Once we hit 100% but `done` hasn't arrived yet, ffmpeg
        // is doing its tail work (finalizing the container, writing moov
        // atom for mp4, flushing buffers). Label it so 100% + still-moving
        // speed doesn't look stuck.
        const label = (pct === 100) ? ('finalizing' + spd)
                                    : ((pct != null ? pct + '%' : '...') + spd);
        setLabel(label);
      } else if (ev.type === 'stderr') {
        stderr.push(ev.line);
      } else if (ev.type === 'done') {
        exitCode = (typeof ev.exitCode === 'number') ? ev.exitCode : -1;
        if (ev.error) stderr.push(ev.error);
      }
    }
  }
  return { exitCode, stderr, lastProgress };
}

// (dev1082) ── A damaged soundtrack blacks out the picture ──────────────────
// One corrupt AAC packet and Chrome fails the WHOLE pipeline: MEDIA_ERR_DECODE,
// "Failed to send audio packet for decoding", the WxH label over black. Half the
// Blackmagic Camera clips of 2026-09/10 have them (ffmpeg only logs "Input
// buffer exhausted before END element found"). Not the HEVC stall, which leaves
// video.error null. V and VECT are for the picture, so the clip is reopened
// ONCE with every sound track's `trak` box renamed `free` (same size, so no
// offset moves, and every demuxer skips a `free` box):
//   /localfile (VECT from disk) → the proxy patches in flight (&noaudio=1)
//   blob: (slideshow disk video) → a Blob stitched from slices of the File
// Nothing on disk changes.
const _vpBlobFiles = new Map();   // blob: URL → File, noted by slideshow.js
window._vpNoteBlobFile = (url, file) => { if (url && file) _vpBlobFiles.set(url, file); };

// The same walk as proxy.js mp4SoundTrakOffsets, over a File: byte offsets of
// each sound trak's 4-byte type field. [] when there is none or it isn't MP4.
async function _vpMp4SoundTrakOffsets(blob) {
  const offs = [];
  try {
    const tag = (dv, at) => String.fromCharCode(dv.getUint8(at), dv.getUint8(at + 1), dv.getUint8(at + 2), dv.getUint8(at + 3));
    let pos = 0, moov = null;
    while (pos + 8 <= blob.size) {
      const h = new DataView(await blob.slice(pos, pos + 16).arrayBuffer());
      let len = h.getUint32(0), hdr = 8;
      if (len === 1) { if (h.byteLength < 16) break; len = Number(h.getBigUint64(8)); hdr = 16; }
      else if (len === 0) len = blob.size - pos;
      if (len < hdr) break;
      if (tag(h, 4) === 'moov') { moov = { pos, len, hdr }; break; }
      pos += len;
    }
    if (!moov || moov.len > 64 * 1024 * 1024) return offs;
    const b = new DataView(await blob.slice(moov.pos, moov.pos + moov.len).arrayBuffer());
    const kids = (s, e) => {
      const out = [];
      let q = s;
      while (q + 8 <= e) {
        let n = b.getUint32(q), hd = 8;
        if (n === 1) { if (q + 16 > e) break; n = Number(b.getBigUint64(q + 8)); hd = 16; }
        else if (n === 0) n = e - q;
        if (n < hd || q + n > e) break;
        out.push({ type: tag(b, q + 4), s: q, d: q + hd, e: q + n });
        q += n;
      }
      return out;
    };
    for (const trak of kids(moov.hdr, b.byteLength).filter(x => x.type === 'trak')) {
      const mdia = kids(trak.d, trak.e).find(x => x.type === 'mdia');
      const hdlr = mdia && kids(mdia.d, mdia.e).find(x => x.type === 'hdlr');
      if (hdlr && hdlr.d + 12 <= hdlr.e && tag(b, hdlr.d + 8) === 'soun') offs.push(moov.pos + trak.s + 4);
    }
  } catch (_) {}
  return offs;
}

async function _vpBlobWithoutAudio(file) {
  const offs = (await _vpMp4SoundTrakOffsets(file)).sort((a, b) => a - b);
  if (!offs.length) return '';
  const parts = [];
  let at = 0;
  for (const off of offs) { parts.push(file.slice(at, off), 'free'); at = off + 4; }
  parts.push(file.slice(at));
  return URL.createObjectURL(new Blob(parts, { type: file.type || 'video/mp4' }));
}

async function _vpRetryWithoutAudio(vid) {
  const err = vid.error;
  if (!err || err.code !== 3 || !/audio/i.test(err.message || '') || vid._vpNoAudio) return;
  vid._vpNoAudio = true;
  const src = vid.currentSrc || vid.src || '';
  let next = '';
  if (/\/localfile\?/.test(src)) {
    if (!(await _vpProxyHasFeature('localnoaudio'))) {
      toast('This clip\'s audio track is damaged, so Chrome shows black.\nRestart node proxy.js (dev1082) and reopen it to see the picture.', 6000);
      return;
    }
    next = src + '&noaudio=1';
  } else if (/^blob:/.test(src) && _vpBlobFiles.has(src)) {
    next = await _vpBlobWithoutAudio(_vpBlobFiles.get(src));
    vid._vpPatchedUrl = next;
  }
  if (!next) { toast('This clip\'s audio track is damaged, so Chrome shows black.', 4000); return; }
  if (!vid.isConnected) { if (vid._vpPatchedUrl) URL.revokeObjectURL(vid._vpPatchedUrl); return; }
  const t = vid.currentTime || 0;
  if (t) vid.addEventListener('loadedmetadata', () => { vid.currentTime = t; }, { once: true });
  vid.src = next;
  toast('Damaged audio track: showing the picture without sound', 2500);
}

function vpMountDirectVideo(host, link, seg, muted) {
  host.innerHTML = '';
  const vid = document.createElement('video');
  vid.src = link;
  vid.addEventListener('error', () => { _vpRetryWithoutAudio(vid); _vectRetryAsStandin(vid); });   // (dev1082, dev1111)
  // (dev0949) Under slim chrome the native control bar is exactly what the Vss
  // dressing exists to remove — the thin strip replaces it.
  vid.controls = !_vpSlimActive;
  vid.autoplay = true;
  vid.playsInline = true;
  vid.muted = !!muted;
  vid.style.cssText = 'width:100%;height:100%;object-fit:contain;background:#000;';
  // (dev0740) No ⤓ and no native "Save video as…" here — this is the viewer's
  // player. See salLockDownVideo: it removes the offer, not the ability.
  if (window.salLockDownVideo) window.salLockDownVideo(vid);
  if (seg && seg.start) vid.currentTime = seg.start;
  // (dev1224) Opened from a ?t= link (boot.js _openItemByUid): the video
  // waits, with sound on, until the visitor presses Space (on a phone: taps
  // the picture, V's own tap = play). That key press or tap is what lets the
  // browser play WITH sound. The hint at the top stays up until then.
  if (window._salDeepPlay) {
    window._salDeepPlay = 0;
    vid.autoplay = false;
    vid.muted = false;
    if (_vpState) _vpState.muted = false;
    const off = () => {
      document.removeEventListener('keydown', onKey, true);
      if (typeof window._salDeepHintOff === 'function') window._salDeepHintOff();
    };
    const go = () => {
      off();
      if (!vid.isConnected) return;
      const mb = document.getElementById('vp-mute');
      if (mb) mb.innerHTML = window.muteIconHTML ? window.muteIconHTML(false) : '🔊';
      const p = vid.play(); if (p && p.catch) p.catch(() => {});
    };
    const onKey = (e) => {
      if (!vid.isConnected) { off(); return; }
      if (e.key !== ' ') return;
      e.preventDefault(); e.stopImmediatePropagation();
      go();
    };
    document.addEventListener('keydown', onKey, true);
    vid.addEventListener('play', off, { once: true });   // started some other way (tap, ▶ button)
  }
  host.appendChild(vid);
  _vpMountDiskInfoOverlay(host, vid, window._vpCurrentRow);
  _vpMountCropOverlay(host, vid, window._vpCurrentRow);
  // (dev1218) Overlay lines. "(2842 1d 32.5-36.6 muted noloop)" in this row's
  // ftext lays row 2842 over the picture, in cell 1d of a 5×5 grid, during
  // those seconds of the video (grid.js, the "s" SHOW section: this is how the
  // baked video of a presentation gets its live insets). The layer goes INSIDE
  // the host, so the transform _vApply writes on the host for hold-to-enlarge,
  // panning and the double-click reset carries the insets with the picture.
  // A row with no such line gets no layer: nothing changes for it.
  if (typeof window.salOvMount === 'function') {
    try { window.salOvMount(host, vid, window._vpCurrentRow); } catch (_) {}
  }
  // (dev1307) Video commands in this row's ftext (grid.js VIDEO COMMANDS): an
  // opening popup the video waits behind, and choices once it has played to
  // its end. Mounted BEFORE the credit lines, so their start hold finds a
  // video that is already waiting. Only for the row V itself is showing: not
  // in a slideshow, a peek, or a row that another row's button opened.
  {
    const _vcRow = window._vpCurrentRow;
    const _vcResume = !!(_vcRow && window._salVcResume && window._salVcResume === String(_vcRow.UID));
    window._salVcResume = '';
    _vpVcMountRow(host, vid, _vcRow, _vcResume);   // (dev1308) a function now: the command panel mounts them again
  }
  // (dev1277) Credit lines, "credit: title | author | site" as the ftext's
  // first line (grid.js CREDIT LINES): shown before the video starts and when
  // it ends; "credit 203-: …" lines show during those seconds.
  if (typeof window.salCreditMount === 'function') {
    try { window.salCreditMount(host, vid, window._vpCurrentRow, !!(seg && seg.start)); } catch (_) {}
  }
  // (dev0747) Opened from the file manager → start cropping straight away. The
  // rect is sized from the video's dimensions, which are not known until
  // metadata arrives, so wait for it (or fire now if it already has).
  // Consumed here, not by the caller: this mount runs on a timeout, so by the
  // time it happens the caller's own line has long since executed.
  const autoCrop = window._vectAutoCrop;
  window._vectAutoCrop = false;
  if (autoCrop && _vpState && _vpState.crop) {
    const open = () => {
      if (_vpState && _vpState.crop &&
          _vpState.crop.el.container.style.display === 'none') _vpCropToggle();
    };
    if (vid.videoWidth) open();
    else vid.addEventListener('loadedmetadata', open, { once: true });
  }
  // (dev0253 / fix) Native <video controls> need pointer events on the
  // bottom strip of the video. Instead of disabling the swipeCatcher
  // entirely (which killed R→L swipe-close AND hold-zoom), shrink it so
  // it leaves the bottom ~56px clear for native controls while still
  // covering the rest of the video for gestures. The toolbar already
  // occupies the bottom 80px of #gridFullscreen; catcher was inset
  // 0 0 80px 0 — bump that to 0 0 136px 0 so native controls (which
  // float at host's bottom edge, i.e. just above the toolbar) get clicks.
  const catcher = document.getElementById('vp-swipe-catcher');
  // (dev0949) …and with no native controls to keep clear of, the catcher goes
  // back to covering the whole picture, so gestures work right to the bottom.
  if (catcher) catcher.style.inset = _vpSlimActive ? '0' : '0 0 136px 0';
  // (dev0253) Wrapper exposes BOTH Vimeo-shape (play/pause/setCurrentTime,
  // promise-returning) AND YT-shape (playVideo/seekTo, sync) methods. The
  // VP toolbar branches on `_vpState.isYT` — when false it calls the
  // Vimeo-style API, so direct video must answer those calls too.
  // Caption module hooks are no-ops; native <track> handles captions.
  _vpState.player = {
    isDirectVideo: true,
    el: vid,
    destroy: () => {
      vid.pause(); vid.src = '';
      if (vid._vpPatchedUrl) { URL.revokeObjectURL(vid._vpPatchedUrl); vid._vpPatchedUrl = ''; }   // (dev1082)
    },
    // Vimeo-shape
    play:    () => vid.play().catch(() => {}),
    pause:   () => { vid.pause(); return Promise.resolve(); },
    getPaused:      () => Promise.resolve(vid.paused),
    getCurrentTime: () => Promise.resolve(vid.currentTime),
    getDuration:    () => Promise.resolve(vid.duration || 0),
    setCurrentTime: (t) => { vid.currentTime = t; return Promise.resolve(t); },
    setVolume: (v) => { vid.volume = v; if (v === 0) vid.muted = true; },
    // (dev0280) vpToggleMute() calls setMuted() on the non-YouTube path. The
    // direct-video wrapper was missing it, so the call threw (swallowed by the
    // caller's try/catch) and the Mute button silently did nothing.
    setMuted: (m) => { vid.muted = !!m; },
    loadModule: () => {}, unloadModule: () => {}, setOption: () => {},
    // YT-shape (kept for any code paths that branch on isYT)
    seekTo:         (t) => { vid.currentTime = t; },
    playVideo:      () => vid.play().catch(() => {}),
    stopVideo:      () => { vid.pause(); vid.currentTime = 0; },
    getPlayerState: () => (vid.paused ? 2 : 1),
    setPlaybackRate: (r) => { vid.playbackRate = r; },
    mute:   () => { vid.muted = true; },
    unMute: () => { vid.muted = false; },
    isMuted: () => Promise.resolve(vid.muted)
  };
  _vpState.isYT = false;
  // (dev1059) This video's frame length for the A/B nudges, asked now so the
  // first click is already exact. Reset first: a slideshow reuses the state.
  _vpState.frameSec = 0;
  _vpState._fpsAsked = false;
  _vpState._ft = null;   // (dev1060) this video's frame times, read on demand
  _vpFrameSec();
  // (dev1060) The A→B loop, frame by frame. The 250ms poll let playback run up
  // to ~7 frames past B before jumping back — the very frames B was placed to
  // leave out, so a right B looked wrong. Each presented frame is checked
  // instead; the poll in vpUpdateTimeline stays as the safety net.
  if (typeof vid.requestVideoFrameCallback === 'function') {
    const st = _vpState;
    st._rvfcLoop = true;
    const onFrame = (now, md) => {
      if (_vpState !== st || !st.player || st.player.el !== vid) return;
      try { _vpLoopOnFrame(st, vid, md.mediaTime); } catch (_) {}
      vid.requestVideoFrameCallback(onFrame);
    };
    vid.requestVideoFrameCallback(onFrame);
  }
  // (dev0280) Slideshow plays each video once then advances. Native 'ended'
  // fires only when nothing is looping the clip (e.g. Full mode) — the
  // Selected-mode end is handled in vpUpdateTimeline. Gated on the slideshow
  // flag so standalone V playback is unaffected.
  // (dev0718) …and not while a crop is open — the clip parks on its last frame
  // instead of the show marching on to the next file mid-edit.
  vid.addEventListener('ended', () => {
    if (_vpCropHolding()) return;
    if (_vpState && (_vpState.slideshowNoLoop || _vpPopEndClose()) && typeof vpClose === 'function') vpClose();
  });
  // (dev0281) Apply a carried-over playback speed (e.g. a slideshow session
  // pref set on a previous video) and reflect it in the speed control.
  if (_vpState.speed && _vpState.speed !== 1) {
    // (dev0970) Clamped: the one carried over may have been set on a YouTube
    // slide, and a <video> throws on a rate outside 1/16x–16x.
    _vpState.speed = Math.max(0.0625, Math.min(16, _vpState.speed));
    vid.playbackRate = _vpState.speed;
    _vpSpeedShow(_vpState.speed);
  }
  // (dev0281) Reflect carried-over A-B points in the toolbar styling.
  if ((_vpState.aPoint != null || _vpState.bPoint != null) && typeof vpUpdateABStyle === 'function') {
    try { vpUpdateABStyle(); } catch (_) {}
  }
  _vpState.interval = setInterval(vpUpdateTimeline, 250);
}

function vpMountYouTube(host, link, seg, muted) {
  const vidId = window.getYouTubeId ? window.getYouTubeId(link) : link.match(/(?:v=|\/embed\/|\/shorts\/|\/live\/|youtu\.be\/)([A-Za-z0-9_-]{11})/)?.[1];
  if (!vidId) return;
  
  host.innerHTML = '';
  const iframe = document.createElement('div');
  iframe.id = 'vp-yt-player';
  // (dev0335) Shield YT's hover/title overlay — V drives playback through its own
  // toolbar (vp-play, scrub timeline, A/B), never through the iframe itself.
  iframe.style.pointerEvents = 'none';
  host.appendChild(iframe);
  
  // (zip0149) Arm the iframe-allow stamper BEFORE YT.Player creates the
  // iframe. The observer is now watching `host` and will fire the
  // moment the YT SDK appends its iframe child.
  vpAllowAutoplayOnIframe(host);
  
  const onReady = () => {
    const player = new YT.Player('vp-yt-player', {
      videoId: vidId,
      width: '100%',
      height: '100%',
      // (zip0149) Match the playerVars that the grid-cell mount uses
      // (see video.js mountYouTubeClip). The critical additions for
      // Opera Mini Android are:
      //   playsinline: 1   — forbids native fullscreen escape on tap;
      //                      without it, mobile browsers can refuse to
      //                      autoplay inline at all
      //   origin:          — YouTube increasingly requires this for
      //                      cross-origin embeds and silently fails
      //                      certain operations (notably autoplay)
      //                      when absent
      //   disablekb: 1     — keeps native YT keyboard hooks out of our
      //                      way (matches grid)
      //   iv_load_policy:3 — hides annotations
      playerVars: {
        autoplay: 1,
        start: Math.floor(seg.start),
        controls: 0,
        modestbranding: 1,
        rel: 0,
        fs: 0,
        playsinline: 1,
        disablekb: 1,
        iv_load_policy: 3,
        cc_load_policy: 0,
        endscreen: 0,
        origin: window.location.origin || window.location.hostname || 'localhost'
      },
      events: {
        onReady: e => {
          _vpState.player = e.target;
          _vpState.isYT = true;
          if (muted) e.target.mute();
          e.target.seekTo(seg.start, true);
          _vpYtNudgePlay(e.target);   // (dev0642) mute-fallback if unmuted play is refused
          if (_vpState.ccOn) _vpApplyCC();   // (dev0982) sticky captions
          // (zip0149) Belt-and-braces: re-stamp `allow` on the live iframe
          // once we have a guaranteed reference to it, in case the
          // observer missed it (some browsers fire mutations late).
          try {
            const ifr = e.target.getIframe && e.target.getIframe();
            if (ifr) {
              ifr.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
              ifr.setAttribute('allowfullscreen', 'true');
              ifr.setAttribute('playsinline', '');
              ifr.setAttribute('webkit-playsinline', '');
              ifr.style.pointerEvents = 'none';   // (dev0335) re-stamp on the live iframe
            }
          } catch (_) {}
          // Start timeline updater
          _vpState.interval = setInterval(vpUpdateTimeline, 100);
        }
      }
    });
  };
  
  if (window.YT && window.YT.Player) onReady();
  else {
    window.onYouTubeIframeAPIReady = onReady;
    if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }
  }
}

// Vimeo mount for VP
function vpMountVimeo(host, link, seg, muted) {
  const vidId = link.match(/vimeo\.com\/(\d+)/)?.[1];
  if (!vidId) return;
  // Unlisted-video hash (form `vimeo.com/ID/HASH`) — required for player API
  const vidHash = link.match(/vimeo\.com\/\d+\/([A-Za-z0-9]+)/)?.[1];
  const playerUrl = vidHash
    ? `https://vimeo.com/${vidId}?h=${vidHash}`
    : `https://vimeo.com/${vidId}`;
  
  host.innerHTML = '';
  
  // (zip0149) Same iframe-allow treatment as the YT mount above.
  // Vimeo's SDK creates its iframe inside `host` so the observer
  // will catch it.
  vpAllowAutoplayOnIframe(host);
  
  const loadPlayer = () => {
    const player = new Vimeo.Player(host, {
      url: playerUrl,
      autoplay: true,
      muted: muted,
      controls: false,
      // (zip0149) playsinline tells Vimeo to render inside the iframe
      // rather than launching a native fullscreen player on mobile.
      playsinline: true,
      width: host.clientWidth,
      height: host.clientHeight
    });
    
    player.ready().then(() => {
      _vpState.player = player;
      _vpState.isYT = false;
      player.setCurrentTime(seg.start);
      player.play();
      if (_vpState.ccOn) _vpApplyCC();   // (dev0982) sticky captions
      // (zip0149) Re-stamp allow attribute on the now-mounted iframe.
      try {
        const ifr = host.querySelector('iframe');
        if (ifr) {
          ifr.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
          ifr.setAttribute('allowfullscreen', 'true');
          ifr.setAttribute('playsinline', '');
          ifr.setAttribute('webkit-playsinline', '');
        }
      } catch (_) {}
      _vpState.interval = setInterval(vpUpdateTimeline, 100);
    });
  };
  
  if (window.Vimeo && window.Vimeo.Player) loadPlayer();
  else {
    const tag = document.createElement('script');
    tag.src = 'https://player.vimeo.com/api/player.js';
    tag.onload = loadPlayer;
    document.head.appendChild(tag);
  }
}

// Instagram mount — sandboxed IG embed in a portrait clipping box centered in
// the host. The clip wrapper hides IG's header (handle/avatar strip) and
// footer (caption + "View on Instagram" link) by sizing the iframe taller
// than the visible box and offsetting it upward; only the central poster /
// video region remains visible. The center play caret IG paints on reel
// posters cannot be removed (it's inside the cross-origin iframe).
//
// Replaces the toolbar's inert seek-bar row with an "Open on Instagram"
// gradient button — none of the playback controls work for IG (no JS API),
// but Prev/Next/Close in the bottom row remain functional.
// (dev0606) ── Cross-origin embed gestures in V — shared by IG and TikTok ─────
// Both are sandboxed cross-origin players: the ONLY way to start one is a real
// click landing on its own play button, and over its pixels the parent gets NO
// pointer events — so "gesture anywhere" and "click-to-play" can never share
// those pixels. This is the settled split (dev0602/0603): the frame is left
// alone so it stays clickable, and swipe-back lives everywhere the frame isn't.
//
// GENERAL RULE: every new cross-origin view-only embed in V must call this, or
// #vp-swipe-catcher (z:50, covers the whole host, cursor:zoom-in) eats the play
// click and the embed looks dead — the exact dev0292 crop-UI failure, which the
// comment at ~3175 names symptom-for-symptom.
//
//   wrap     black letterbox filling the host (must set touch-action:none)
//   clipBox  the embed's own box — gets a 44px swipe lane down its right edge
//   stripId  element id for that lane
// (dev0612) ── Zoom as a MODE for cross-origin embeds ────────────────────────
// V's hold-to-enlarge / drag-to-pan / dblclick-to-reset lives entirely on
// #vp-swipe-catcher (wireMouseV, ~line 562) and works by transforming `host` —
// it never reaches into the iframe, which is why it magnifies a cross-origin
// embed just as happily as it does YouTube. The obstacle was never the zoom: the
// catcher must stay inert for an embed (see below) or the play click never
// lands, and one set of pixels cannot both start IG and capture a hold-gesture.
//
// So arming is explicit. `on` hands the pixels to the catcher for as long as the
// user is reframing; `off` gives them back so pause/replay reach the player. The
// zoom SURVIVES a disarm on purpose — reframe, disarm, then poke the player.
// That leaves a transform on host, which makes host a stacking context and
// paints the z:60 swipe strip under the z:50 catcher (the dev0292 shape); it is
// harmless here because an inert catcher does not hit-test at all, so the strip
// still receives the swipe.
//
// The toggle lives in the toolbar, which is OUTSIDE host and so stays clickable
// whatever the iframe is doing. A modifier-key gate (what G uses) would die the
// moment the play click moves focus into the cross-origin frame and the parent
// stops seeing keydown — i.e. exactly once the video is playing.
function _vpEmbedZoomArm(on) {
  var sc = document.getElementById('vp-swipe-catcher');
  if (sc) {
    sc.style.pointerEvents = on ? 'auto' : 'none';
    sc.style.cursor        = on ? 'zoom-in' : 'default';
  }
  var btn = document.getElementById('vp-embed-zoom');
  if (btn) {
    btn.style.background = on ? '#06f' : '#222';
    btn.style.color      = on ? '#fff' : '#888';
    btn.title = on
      ? 'Zoom armed (z) — hold to enlarge, drag to pan, double-click for usual size. Click to hand the picture back to the player.'
      : 'Arm zoom (z) — hold to enlarge, drag to pan, double-click for usual size.';
  }
  window._vpEmbedZoomArmed = !!on;
}

// The ⤢ toggle itself. Sized to sit left of an "↗ Open on …" button in a flex
// row. Any cross-origin embed mount can drop this in; only IG uses it so far.
function _vpBuildEmbedZoomToggle() {
  var btn = document.createElement('button');
  btn.id = 'vp-embed-zoom';
  btn.textContent = '⤢';
  btn.style.cssText = 'flex:0 0 34px;height:24px;background:#222;color:#888;'
    + 'border:0;border-radius:4px;font-size:13px;font-weight:bold;line-height:1;'
    + 'cursor:pointer;';
  btn.addEventListener('click', function(e) {
    e.stopPropagation();
    _vpEmbedZoomArm(!window._vpEmbedZoomArmed);
  });
  return btn;
}

function _vpWireEmbedGestures(wrap, clipBox, stripId) {
  // Neutralize the catcher outright. Shrinking it (what direct video does — it
  // only needs the native control strip) can't help: an embed needs its CENTRE.
  // The catcher is rebuilt on every V open, so there's nothing to restore.
  // (dev0612) Inert is now the DEFAULT rather than the permanent state — the
  // toolbar ⤢ toggle can hand these pixels back for a reframe. This call also
  // clears _vpEmbedZoomArmed for the new mount.
  _vpEmbedZoomArm(false);

  // Swipe-back lane down the embed's right edge (z:60 inside clipBox). The
  // letterbox alone can't carry the gesture — on a phone it shrinks to ~10px.
  // Costs the embed its rightmost 44px; play buttons are centred, so nothing
  // playable is lost. Bubbles into wrap's handler — no separate wiring.
  var strip = document.createElement('div');
  strip.id = stripId;
  strip.style.cssText = 'position:absolute;top:0;right:0;width:44px;height:100%;'
    + 'z-index:60;background:transparent;touch-action:none;cursor:w-resize;';
  clipBox.appendChild(strip);

  // Swipe-close on `wrap` (letterbox + strip above). Pointer capture lets a
  // swipe that STARTS there keep tracking across the embed. Deliberately
  // swipe-close only — no zoom/pan (see the stacking note above), no
  // tap-to-play (vpTogglePlay can't drive these players), no double-tap.
  var sw = null;
  var xy = function(e) {
    return window.rotateXY ? window.rotateXY(e) : { x: e.clientX, y: e.clientY };
  };
  wrap.addEventListener('pointerdown', function(e) {
    var p = xy(e);
    sw = { x: p.x, y: p.y, t: Date.now() };
    try { wrap.setPointerCapture(e.pointerId); } catch (_) {}
  });
  wrap.addEventListener('pointerup', function(e) {
    if (!sw) return;
    var p = xy(e);
    var dx = p.x - sw.x, dy = p.y - sw.y;
    var ms = Date.now() - sw.t;
    sw = null;
    // Mirrors the catcher's R→L rule (vp.js ~518): >40px, mostly horizontal,
    // under 1.5s. The slideshow signal is a no-op outside a slideshow.
    if (dx < -40 && Math.abs(dy) < Math.abs(dx) && ms < 1500) {
      if (window._slideshowVideoSwipe) window._slideshowVideoSwipe(1);
      vpClose();
    }
  });
  wrap.addEventListener('pointercancel', function() { sw = null; });
}

function vpMountInstagram(host, link) {
  host.innerHTML = '';
  // (dev0611) Was a private copy of the shortcode regex, which is exactly how it
  // rotted: dev0610 taught video.js that the author-prefixed "/<author>/reel/
  // <id>/" form is an IG link, but this copy still demanded "/reel/<id>/" and
  // bailed. host was already cleared, so V painted BLACK — toolbar, no frame —
  // for every harvested row, while G (which calls instagramEmbedUrl) showed it
  // fine. One source of truth now; do NOT re-inline this.
  var src = window.instagramEmbedUrl ? window.instagramEmbedUrl(link) : '';
  if (!src) return;

  // Clip chrome via an overflow:hidden box that's shorter than the iframe.
  // Iframe is sized W×(W*2.5) and offset top:-(W*0.16) so the header sits
  // above the visible region and the footer sits below it. Numbers tuned
  // for IG's reel embed layout at common widths (~400-440 wide).
  var wrap = document.createElement('div');
  wrap.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;'
    + 'justify-content:center;background:#000;touch-action:none;';
  var clipBox = document.createElement('div');
  // Sized for desktop viewing of vertical reels (≈3:5 portrait). The caps
  // collapse to 95vw / 95% on phones so the embed still fits.
  // (dev1170) That box only suits a tall post. A square or landscape one is
  // shorter than the box, so IG's caption showed underneath: cut the box to the
  // post's real shape (ig dimensions, else the row's Mode).
  var _igH = 'min(893px,95%)';
  var _igK = window.getInstagramKind ? window.getInstagramKind(link) : null;
  var _igM = (_igK && _igK.id && window._igMetaCache) ? window._igMetaCache[_igK.id] : null;
  var _igCur = window._vpCurrentRow;
  var _igR = (_igM && _igM.w > 0 && _igM.h > 0) ? _igM.h / _igM.w
    : (_igCur && _igCur.link === link && window.rowMode && window.rowMode(_igCur) === 'S') ? 1 : 0;
  if (_igR > 0 && _igR < 1.2) _igH = 'min(' + Math.round(634 * _igR) + 'px,95%)';
  clipBox.style.cssText = 'position:relative;width:min(634px,95vw);'
    + 'height:' + _igH + ';overflow:hidden;background:#000;';
  var iframe = document.createElement('iframe');
  iframe.src = src;
  iframe.setAttribute('frameborder', '0');
  iframe.setAttribute('scrolling', 'no');
  iframe.setAttribute('allowtransparency', 'true');
  iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; web-share');
  iframe.setAttribute('allowfullscreen', '');
  iframe.style.cssText = 'position:absolute;left:0;right:0;width:100%;'
    + 'height:calc(100% + 200px);top:-60px;border:0;background:#000;';
  clipBox.appendChild(iframe);

  wrap.appendChild(clipBox);
  host.appendChild(wrap);

  // (dev0602/0603, shared since dev0606) Free the swipe-catcher so IG's play
  // caret is clickable, and rebuild swipe-close on the letterbox + right-edge
  // strip. See _vpWireEmbedGestures for the whole rationale.
  _vpWireEmbedGestures(wrap, clipBox, 'vp-ig-swipe-strip');

  // Replace the seek-bar (timelineRow — first child of #vp-toolbar) with an
  // "Open on Instagram" gradient button. The bar's playback markers / scrub
  // are useless without a JS API; reusing that real estate keeps the visible
  // chrome consistent. Prev/Play/Next/Close stay in the row below.
  var toolbar = document.getElementById('vp-toolbar');
  if (toolbar && toolbar.firstElementChild) {
    var tlRow = toolbar.firstElementChild;
    tlRow.style.display = 'none';
    // (dev0612) The reclaimed seek-bar row now carries two buttons: the ⤢
    // zoom-arm toggle and the open-on-IG link.
    var igRow = document.createElement('div');
    igRow.style.cssText = 'display:flex;gap:4px;height:24px;margin:0 0 4px 0;';
    var openBtn = document.createElement('button');
    openBtn.id = 'vp-ig-open';
    openBtn.textContent = '↗ Open on Instagram';
    openBtn.style.cssText = 'flex:1;height:24px;'
      + 'background:linear-gradient(135deg,#833ab4 0%,#fd1d1d 50%,#fcb045 100%);'
      + 'color:#fff;border:0;border-radius:4px;font-family:monospace;font-weight:bold;'
      + 'font-size:12px;letter-spacing:0.04em;cursor:pointer;'
      + 'text-shadow:0 1px 2px rgba(0,0,0,0.4);';
    openBtn.addEventListener('click', function(e) {
      e.stopPropagation();
      window.open(link, '_blank', 'noopener');
    });
    igRow.appendChild(_vpBuildEmbedZoomToggle());
    igRow.appendChild(openBtn);
    toolbar.insertBefore(igRow, tlRow);
  }

  // (dev0671) ── Auto-prime + focus recapture ────────────────────────────────
  // Same two problems G has, same two answers. IG hands the embed ONE inline
  // play and there is no way to hear it end from out here, so the clip is timed
  // (ig.json durSecs via the proxy — a local read, no IG traffic, nothing
  // downloaded) and a fresh iframe is swapped in when it must have finished.
  // V then sits ready to replay on a single click instead of offering to open
  // the post on instagram.com.
  //
  // The blur is doing double duty. It is the only signal that a click actually
  // reached the embed — i.e. that the play has started and the clock should run
  // — and it is also the moment V's keyboard is lost: focus moves into a
  // cross-origin document and Esc/←/→ are delivered there, where we can neither
  // read them nor ask for them back. Taking focus straight back costs the embed
  // nothing (the click has already landed; there is no JS API whose keyboard we
  // would want) and keeps V's keys alive after a play. Ported from dev0607,
  // which fixed exactly this in G.
  if (window.igMetaFetch) window.igMetaFetch([link]);
  var primeTmr = 0;
  var onBlur = function() {
    setTimeout(function() {
      if (document.activeElement !== iframe) return;   // focus went elsewhere — not ours
      try { iframe.blur(); } catch (e) {}
      if (document.hasFocus()) { try { window.focus(); } catch (e) {} }
      clearTimeout(primeTmr);
      primeTmr = setTimeout(function() {
        if (!iframe.isConnected) return;
        iframe.src = src;                              // fresh instance = a new play
        if (typeof toast === 'function') toast('↻ primed — click ▶ to play it again', 1600);
      }, window.igClipDwellMs ? window.igClipDwellMs(link) : 41200);
    }, 0);
  };
  window.addEventListener('blur', onBlur);

  // Stub player so generic toolbar code that pokes _vpState.player doesn't
  // throw. No interval — the timeline stays at zero.
  if (typeof _vpState === 'object' && _vpState) {
    _vpState.player = { isInstagram: true,
      pauseVideo: function(){}, playVideo: function(){},
      destroy: function(){
        clearTimeout(primeTmr);
        window.removeEventListener('blur', onBlur);    // (dev0671) don't outlive the mount
        try { iframe.src = 'about:blank'; } catch(e) {}
      } };
    _vpState.isYT = false;
  }
}

// TikTok mount — official /player/v1/{id} iframe, 9:16 portrait, centered in a
// black host. Like Instagram it's a sandboxed cross-origin embed: no JS seek
// API, so the seek-bar row is replaced with an "Open on TikTok" button and the
// playback controls (Prev/Play/Next/Close in the row below) stay functional
// while the timeline scrub does not.
function vpMountTikTok(host, link) {
  host.innerHTML = '';
  var src = window.tiktokEmbedUrl ? window.tiktokEmbedUrl(link) : '';
  if (!src) return;

  var wrap = document.createElement('div');
  wrap.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;'
    + 'justify-content:center;background:#000;touch-action:none;';
  var clipBox = document.createElement('div');
  // 9:16 portrait box, capped to fit desktop and phones alike.
  clipBox.style.cssText = 'position:relative;width:min(450px,95vw);'
    + 'height:min(800px,95%);aspect-ratio:9/16;overflow:hidden;background:#000;';
  var iframe = document.createElement('iframe');
  iframe.src = src;
  iframe.setAttribute('frameborder', '0');
  iframe.setAttribute('scrolling', 'no');
  iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
  iframe.setAttribute('allowfullscreen', '');
  iframe.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;background:#000;';
  clipBox.appendChild(iframe);
  wrap.appendChild(clipBox);
  host.appendChild(wrap);

  // (dev0606) TikTok hits the identical wall as IG — dev0602/0603 predicted this
  // ("the same code shape and almost certainly the same bug") and it was: the
  // swipe-catcher ate the play click, leaving the zoom-in cursor and a dead
  // embed. Same fix, same helper: catcher inert + swipe-back on letterbox/strip.
  _vpWireEmbedGestures(wrap, clipBox, 'vp-tt-swipe-strip');

  // Replace the inert seek-bar with an "Open on TikTok" button (same pattern as
  // Instagram). Prev/Play/Next/Close in the row below stay functional.
  var toolbar = document.getElementById('vp-toolbar');
  if (toolbar && toolbar.firstElementChild) {
    var tlRow = toolbar.firstElementChild;
    tlRow.style.display = 'none';
    var openBtn = document.createElement('button');
    openBtn.id = 'vp-tt-open';
    openBtn.textContent = '↗ Open on TikTok';
    openBtn.style.cssText = 'display:block;width:100%;height:24px;margin:0 0 4px 0;'
      + 'background:linear-gradient(135deg,#25F4EE 0%,#000 50%,#FE2C55 100%);'
      + 'color:#fff;border:0;border-radius:4px;font-family:monospace;font-weight:bold;'
      + 'font-size:12px;letter-spacing:0.04em;cursor:pointer;'
      + 'text-shadow:0 1px 2px rgba(0,0,0,0.6);';
    openBtn.addEventListener('click', function(e) {
      e.stopPropagation();
      window.open(link, '_blank', 'noopener');
    });
    toolbar.insertBefore(openBtn, tlRow);
  }

  if (typeof _vpState === 'object' && _vpState) {
    _vpState.player = { isTikTok: true,
      pauseVideo: function(){}, playVideo: function(){},
      destroy: function(){ try { iframe.src = 'about:blank'; } catch(e) {} } };
    _vpState.isYT = false;
  }
}

// (dev1192) TIB AV-Portal mount — the portal's own player (av.tib.eu/player/<id>)
// in a 16:9 box. Same cross-origin wall as TikTok/Pinterest, so the same rules:
// _vpWireEmbedGestures frees #vp-swipe-catcher (else it eats the play click —
// dev0602) and puts swipe-close back on the letterbox + a right-edge strip; the
// inert seek-bar becomes an "Open on TIB" button. The stream is signed HLS that
// expires, so there is no direct-<video> route for these rows.
function vpMountTib(host, link) {
  host.innerHTML = '';
  var src = window.tibEmbedUrl ? window.tibEmbedUrl(link) : '';
  if (!src) return;

  var wrap = document.createElement('div');
  // container-type:size lets the box below contain-fit 16:9 in whatever the host is.
  wrap.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;'
    + 'justify-content:center;background:#000;touch-action:none;container-type:size;';
  var clipBox = document.createElement('div');
  // 16:9 landscape, as large as the host allows on desktop and phones alike.
  clipBox.style.cssText = 'position:relative;width:min(100cqw, calc(95cqh * 16 / 9));'
    + 'aspect-ratio:16/9;overflow:hidden;background:#000;';
  var iframe = document.createElement('iframe');
  iframe.src = src;
  iframe.setAttribute('frameborder', '0');
  iframe.setAttribute('scrolling', 'no');
  iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
  iframe.setAttribute('allowfullscreen', '');
  iframe.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;background:#000;';
  clipBox.appendChild(iframe);
  wrap.appendChild(clipBox);
  host.appendChild(wrap);
  if (window.tibSwapIfRefused) window.tibSwapIfRefused(iframe, link);   // (dev1259) 451 = TIB-only film

  _vpWireEmbedGestures(wrap, clipBox, 'vp-tib-swipe-strip');

  var toolbar = document.getElementById('vp-toolbar');
  if (toolbar && toolbar.firstElementChild) {
    var tlRow = toolbar.firstElementChild;
    tlRow.style.display = 'none';
    var openBtn = document.createElement('button');
    openBtn.id = 'vp-tib-open';
    openBtn.textContent = '↗ Open on TIB AV-Portal';
    openBtn.style.cssText = 'display:block;width:100%;height:24px;margin:0 0 4px 0;'
      + 'background:linear-gradient(135deg,#a2195b 0%,#5a0f33 100%);'
      + 'color:#fff;border:0;border-radius:4px;font-family:monospace;font-weight:bold;'
      + 'font-size:12px;letter-spacing:0.04em;cursor:pointer;'
      + 'text-shadow:0 1px 2px rgba(0,0,0,0.6);';
    openBtn.addEventListener('click', function(e) {
      e.stopPropagation();
      window.open(window.tibMediaUrl ? window.tibMediaUrl(link) : link, '_blank', 'noopener');
    });
    toolbar.insertBefore(openBtn, tlRow);
  }

  if (typeof _vpState === 'object' && _vpState) {
    _vpState.player = { isTib: true,
      pauseVideo: function(){}, playVideo: function(){},
      destroy: function(){ try { iframe.src = 'about:blank'; } catch(e) {} } };
    _vpState.isYT = false;
  }
}

// (dev1504) 3D model mount: Sketchfab's player, or this site's viewer for an own copy
// (video.js is3dLink). It fills the picture area, since a model has no shape of its
// own. The 44px swipe lane sits BESIDE the frame instead of on it: both players keep
// buttons in that corner. The dead seek bar becomes the credit, a link to the source.
function vpMount3d(host, link, row) {
  host.innerHTML = '';
  var iframe = window.make3dFrame ? window.make3dFrame(link, true) : null;
  if (!iframe) return;
  var wrap = document.createElement('div');
  wrap.style.cssText = 'position:absolute;inset:0;background:#1b1d20;touch-action:none;';
  var box = document.createElement('div');
  box.style.cssText = 'position:absolute;left:0;top:0;bottom:0;right:44px;overflow:hidden;';
  box.appendChild(iframe);
  wrap.appendChild(box);
  host.appendChild(wrap);
  _vpWireEmbedGestures(wrap, wrap, 'vp-3d-swipe-strip');

  var toolbar = document.getElementById('vp-toolbar');
  if (toolbar && toolbar.firstElementChild) {
    var tlRow = toolbar.firstElementChild;
    tlRow.style.display = 'none';
    var openBtn = document.createElement('button');
    openBtn.id = 'vp-3d-open';
    var credit = String((row && row.attribution) || (row && row.VidAuthor) || '').trim();
    openBtn.textContent = '↗ ' + (credit ? '3D model: ' + credit : 'Open on Sketchfab');
    openBtn.title = 'Open the model\'s page on Sketchfab';
    openBtn.style.cssText = 'display:block;width:100%;height:24px;margin:0 0 4px 0;padding:0 8px;'
      + 'background:linear-gradient(135deg,#1caad9 0%,#0b4a63 100%);'
      + 'color:#fff;border:0;border-radius:4px;font-family:monospace;font-weight:bold;'
      + 'font-size:12px;letter-spacing:0.04em;cursor:pointer;'
      + 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;'
      + 'text-shadow:0 1px 2px rgba(0,0,0,0.6);';
    openBtn.addEventListener('click', function(e) {
      e.stopPropagation();
      window.open(window.sketchfabPageUrl(link), '_blank', 'noopener');
    });
    toolbar.insertBefore(openBtn, tlRow);
  }

  if (typeof _vpState === 'object' && _vpState) {
    _vpState.player = { is3d: true,
      pauseVideo: function(){}, playVideo: function(){},
      destroy: function(){ try { iframe.src = 'about:blank'; } catch(e) {} } };
    _vpState.isYT = false;
  }
}

// (dev0693) Pinterest mount — the FALLBACK renderer, not the normal one. A pin
// imported through W is resolved to its direct i./v1.pinimg.com file and plays via
// vpMountDirectVideo (or renders as an image) with full seek and segments; only a
// video pin Pinterest serves solely as HLS — which no browser but Safari can put in
// a <video> — keeps its pin URL and lands here, in a view-only cross-origin iframe.
//
// The widget is a CARD (picture + title + "Save" chrome), not a bare player, and it
// sizes itself to its container, so this uses a 3:4-ish box rather than TikTok's
// hard 9:16. Same catcher rule as IG/TikTok: _vpWireEmbedGestures frees
// #vp-swipe-catcher (which would otherwise eat the play click — dev0602) and puts
// swipe-close back on the letterbox plus a right-edge strip.
function vpMountPinterest(host, link) {
  host.innerHTML = '';
  var src = window.pinterestEmbedUrl ? window.pinterestEmbedUrl(link) : '';
  if (!src) return;

  var wrap = document.createElement('div');
  wrap.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;'
    + 'justify-content:center;background:#000;touch-action:none;';
  var clipBox = document.createElement('div');
  clipBox.style.cssText = 'position:relative;width:min(560px,95vw);'
    + 'height:min(860px,95%);aspect-ratio:3/4;overflow:hidden;background:#fff;';
  var iframe = document.createElement('iframe');
  iframe.src = src;
  iframe.setAttribute('frameborder', '0');
  iframe.setAttribute('scrolling', 'no');
  iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
  iframe.setAttribute('allowfullscreen', '');
  iframe.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;background:#fff;';
  clipBox.appendChild(iframe);
  wrap.appendChild(clipBox);
  host.appendChild(wrap);

  _vpWireEmbedGestures(wrap, clipBox, 'vp-pin-swipe-strip');

  // Inert seek-bar → "Open on Pinterest" (same pattern as IG/TikTok). Prev/Play/
  // Next/Close in the row below stay functional.
  var toolbar = document.getElementById('vp-toolbar');
  if (toolbar && toolbar.firstElementChild) {
    var tlRow = toolbar.firstElementChild;
    tlRow.style.display = 'none';
    var openBtn = document.createElement('button');
    openBtn.id = 'vp-pin-open';
    openBtn.textContent = '↗ Open on Pinterest';
    openBtn.style.cssText = 'display:block;width:100%;height:24px;margin:0 0 4px 0;'
      + 'background:linear-gradient(135deg,#e60023 0%,#bd081c 100%);'
      + 'color:#fff;border:0;border-radius:4px;font-family:monospace;font-weight:bold;'
      + 'font-size:12px;letter-spacing:0.04em;cursor:pointer;'
      + 'text-shadow:0 1px 2px rgba(0,0,0,0.6);';
    openBtn.addEventListener('click', function(e) {
      e.stopPropagation();
      window.open(link, '_blank', 'noopener');
    });
    toolbar.insertBefore(openBtn, tlRow);
  }

  if (typeof _vpState === 'object' && _vpState) {
    _vpState.player = { isPinterest: true,
      pauseVideo: function(){}, playVideo: function(){},
      destroy: function(){ try { iframe.src = 'about:blank'; } catch(e) {} } };
    _vpState.isYT = false;
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// GLOBAL HOTKEY HANDLER — MOVED (dev0542)
// window._executeHotkey and every per-key handler now live in hotkeys.js, the
// declarative hotkey registry (single source of truth — it also renders the H
// screen's Global panel live). This file keeps only the helpers those handlers
// call (vpClose, openIe, openEditorForRow, _ensureBrRows, …).
// ══════════════════════════════════════════════════════════════════════════════

// ══════════════════════════════════════════════════════════════════════════════
// Ie — IMAGE EDITOR: fullscreen image + Annotate panel side by side (zip0178)
//
// openIe(row)           Show the image in V-style fullscreen (Iu) while
//                       keeping / opening the Annotate panel on the right.
//                       browseOverlay (z-index 30000) sits above gridFullscreen
//                       (z-index 28500), so the annotate panel is always
//                       accessible. The image fills the ~2/3 of the screen not
//                       covered by the 340px panel.
//
// openEditorForRow(row) Route-and-open the right E screen for any row type.
//                       Used by Xe ↑/↓ and Ie ↑/↓ so navigating between row
//                       types opens the correct editor (Xe→text, Ie→image,
//                       Ev→video) without special-casing in each E screen.
//                       Exposed as window.openEditorForRow for xe.js to call.
// ══════════════════════════════════════════════════════════════════════════════

function _ensureBrRows() {
  if (!window._brRows || !window._brRows.length) {
    window._brRows = (typeof brGetVisibleRows === 'function')
      ? brGetVisibleRows() : [];
  }
}

function openIe(row) {
  if (!row) return;
  _ensureBrRows();
  const di = (typeof data !== 'undefined') ? data.indexOf(row) : -1;
  if (di >= 0) {
    const fi = window._brRows.indexOf(di);
    if (fi >= 0) window._brIdx = fi;
  }

  // (zip0185) Lift hop cover (if present) once Ie is starting to paint.
  {
    const _hopCover = document.getElementById('ve-hop-cover');
    if (_hopCover) {
      setTimeout(() => { const c = document.getElementById('ve-hop-cover'); if (c) c.remove(); }, 60);
      clearTimeout(window._veHopCoverTimer);
    }
  }

  // Show image fullscreen (Iu view)
  gridOpenFullscreen(row);

  // If A is already open, navigate it to this row. Do NOT auto-open A.
  const annotateEl = document.getElementById('browseOverlay');
  const annotateOpen = annotateEl && annotateEl.style.display !== 'none';
  if (annotateOpen && di >= 0 && typeof brShow === 'function') {
    const fi = window._brRows.indexOf(di);
    if (fi >= 0) { window._brIdx = fi; brShow(fi); }
  }
}

// (dev1352) words, a picture or anything else to see in a row's ftext
function _salHasFtext(row) {
  const f = row && typeof row.ftext === 'string' ? row.ftext : '';
  return !!f && (/<(?:img|video|iframe|table)\b/i.test(f) || !!f.replace(/<[^>]*>/g, '').replace(/&nbsp;|\s/g, ''));
}
function openEditorForRow(row) {
  // (zip0178) Shared E-screen router used by Xe/Ie arrow navigation.
  if (!row) return;
  // (dev1352) a run of the wheel that began in Xe (_salRowWheel) stays in Xe
  // wherever there is ftext. E pressed on T starts afresh (hotkeys.js).
  const run = window._salXeRun;
  if (run) {
    run.row = row;
    if (run.xe && _salHasFtext(row) && typeof gridOpenTextEditor === 'function') {
      _cameFromGrid = false;
      gridOpenTextEditor(row.cell || '', row);
      return;
    }
  }
  // (dev0503) A VIDEO row wins first — before the text test. yt-dlp import auto-fills
  // ftext (the caption) on YouTube/Vimeo videos, and IG video rows carry ltype 'w';
  // the old text-first test mistook BOTH for slides and opened Xe, which is why
  // E-screen down-arrow landed in the text editor instead of the next row's video.
  if (typeof isVideoRow === 'function' && isVideoRow(row)) {
    _cameFromGrid = false;
    if (window.openVideoEditor) window.openVideoEditor(row);
    return;
  }
  // A row is "text" via an explicit marker (VidRange/ltype) or ftext WITHOUT a media
  // link. Requiring !link (mirrors gridShow) keeps captioned image rows out of Xe.
  const isText = row.VidRange === 'text' || row.ltype === 'w' || row.ltype === 'wiki'   // (dev1480) wiki as w
              || (typeof row.ftext === 'string' && row.ftext.length > 0 && !row.link);
  if (isText) {
    if (typeof gridOpenTextEditor === 'function')
      gridOpenTextEditor(row.cell || '', row);
    return;
  }
  if (row.link) {
    openIe(row);
    return;
  }
  if (typeof toast === 'function') toast('No editor available for this row type', 1500);
}
window.openEditorForRow = openEditorForRow;

// ══════════════════════════════════════════════════════════════════════════
// (dev0746) OPEN A DISK FILE STRAIGHT IN THE CROP TOOL
//
//   http://localhost:8080/?vect=<url-encoded absolute path>
//
// A file manager copies a path; a hotkey (AHK\vectOpen.ahk) or the Send-to
// entry turns it into that URL; the page lands with the picture or the clip
// already open and the crop overlay up. No folder picker, no slideshow, and —
// because the absolute path is where this starts rather than something we have
// to reconstruct — no "which folder is this?" prompt at save time either.
//
// Media comes off the proxy's /localfile route: a page cannot read file:// and
// the File System Access API will not hand back a real path, so the one thing
// that CAN turn a path into pixels here is the local proxy.
//
// Dev-only by construction: it needs the proxy, and it refuses to run anywhere
// but localhost so a shared link can never carry someone's disk layout.
// ══════════════════════════════════════════════════════════════════════════
const VECT_VIDEO_RE = /\.(mp4|m4v|mov|webm|mkv|avi)$/i;
const VECT_IMAGE_RE = /\.(jpe?g|png|webp|gif|bmp|avif)$/i;

function _vectIsLocalHost() {
  const h = location.hostname;
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
}

function _vectFileUrl(absPath) {
  return PROXY_BASE + '/localfile?p=' + encodeURIComponent(absPath);
}

// The row every disk-media path in this app already understands. `comment`
// carries the ABSOLUTE path, which is exactly what _vpCropResolveAbsPath
// passes straight through — the drive letter is the short-circuit.
function _vectRowFor(absPath, isVideo) {
  const name = absPath.split(/[\\/]/).pop() || absPath;
  const row = { link: _vectFileUrl(absPath), VidTitle: name, comment: absPath, Mute: '' };
  if (isVideo) row._directVideoFile = true; else row._directImageFile = true;
  return row;
}

window.vectOpenLocalFile = function (absPath) {
  if (!absPath) return false;
  if (!_vectIsLocalHost()) {
    if (typeof toast === 'function') toast('Opening disk files works on the local dev server only', 3000);
    return false;
  }
  const isVideo = VECT_VIDEO_RE.test(absPath);
  const isImage = VECT_IMAGE_RE.test(absPath);
  if (!isVideo && !isImage) {
    if (typeof toast === 'function') toast('Not a picture or a video: ' + absPath, 3600);
    return false;
  }
  if (isVideo) return _vectOpenVideo(absPath);
  return _vectOpenImage(absPath);
};

// Video → the ordinary V player on a synthesized disk-video row, which brings
// its crop overlay (C) with it. Same preconditions T's own V hotkey sets up.
function _vectOpenVideo(absPath, keep, standin) {
  if (typeof gridOpenFullscreen !== 'function') return false;
  // (dev1111) Chrome plays no AVI: show a converted copy instead (see below).
  if (!standin && VECT_STANDIN_RE.test(absPath)) { _vectViaStandin(absPath, keep); return true; }
  const gOvl = document.getElementById('gridOverlay');
  if (gOvl && gOvl.style.display !== 'flex') {
    gOvl.style.display = 'flex';
    window._vpForcedGridFromT = true;
  }
  // (dev0747) Opening a file in VECT IS asking to crop it — the overlay comes
  // up with the video rather than waiting to be asked. The mount happens inside
  // gridOpenFullscreen, so the flag is read there; it is one-shot, so V opened
  // any other way still starts clean with the picture unobstructed.
  window._vectAutoCrop = true;
  const vrow = _vectRowFor(absPath, true);
  // (dev1111) The <video> gets the copy; `comment` keeps naming the original,
  // so every render, probe and sidecar still reads the AVI itself.
  if (standin) { vrow.link = _vectFileUrl(standin); vrow._vectStandin = standin; }
  // (dev1084) After a turn the same URL would name different bytes; a fresh one
  // keeps Chrome's media cache from handing back the old header.
  if (keep) vrow.link += '&turn=' + Date.now();
  gridOpenFullscreen(vrow);
  // The mount is on a 50ms timeout inside there, so the flag can't be cleared
  // here — vpMountDirectVideo consumes it. This is the safety net for a row
  // that somehow never reaches that mount, so the next V open isn't surprised.
  setTimeout(() => { window._vectAutoCrop = false; }, 3000);
  // (dev1084) A reopen after a lossless turn brings back the marks the clip
  // had a moment ago, rather than the .llc's.
  if (keep) _vectRestoreMarks(absPath, keep);
  else _vectApplyLlc(absPath);   // (dev1059)
  return true;
}

// (dev1111) ── A video Chrome cannot play ────────────────────────────────────
// An AVI never plays in Chrome (an old one is usually XviD with PCM sound).
// Proxy /vect/standin makes an H.264/AAC copy in %TEMP% once per file,
// with every frame at the time ffmpeg gives it in the original, and VECT shows
// that while saving from the original. Any other disk clip Chrome refuses
// outright (MEDIA_ERR_SRC_NOT_SUPPORTED — an XviD .mkv, an old-codec .mov) takes
// the same road after the refusal. The wait is a progress toast; opening
// another file meanwhile drops it.
const VECT_STANDIN_RE = /\.avi$/i;
let _vectStandinFor = '';
async function _vectViaStandin(absPath, keep) {
  const name = absPath.split(/[\\/]/).pop() || absPath;
  if (!(await _vpProxyHasFeature('vectstandin'))) {
    toast('Chrome cannot play ' + name + '. VECT shows such a file through a converted copy, which needs the new proxy: restart "node proxy.js" (dev1111) and reopen it.', 6000);
    return;
  }
  _vectStandinFor = absPath;
  let waited = false;
  for (;;) {
    if (_vectStandinFor !== absPath) return;
    let j;
    try {
      const r = await fetch(PROXY_BASE + '/vect/standin?p=' + encodeURIComponent(absPath), { cache: 'no-store' });
      j = await r.json();
    } catch (_) { j = { ok: false, error: 'the proxy did not answer' }; }
    if (_vectStandinFor !== absPath) return;
    if (!j || !j.ok) {
      _vectStandinFor = '';
      toast('Cannot show ' + name + ': ' + ((j && j.error) || 'unknown error'), 6000);
      return;
    }
    if (j.state === 'ready') {
      _vectStandinFor = '';
      _vectOpenVideo(absPath, keep, j.path);
      if (waited) toast('Showing a converted copy of ' + name + '; saves read the original.', 3000);
      return;
    }
    waited = true;
    toast('Chrome cannot play ' + name + ', so VECT is making a copy it can … ' + (j.pct || 0) + '%', 2500);
    await new Promise(r => setTimeout(r, 400));
  }
}

// (dev1114) Only a refusal from the player that is still on screen counts.
// Closing one empties its src, and Chrome answers that with code 4 too ("Empty
// src attribute") on the detached element, a moment AFTER a lossless turn has
// already reopened the clip — so every turn was being treated as a refusal and
// shown through a stand-in. A stand-in is keyed on path|size|mtime, which a turn
// keeps on purpose, so it showed whatever way up the clip was when it was made,
// and further turns changed nothing on screen.
function _vectRetryAsStandin(vid) {
  const err = vid.error, row = window._vpCurrentRow;
  if (!vid.isConnected || !vid.getAttribute('src')) return;
  if (!err || err.code !== 4 || !row || !row._directVideoFile || row._vectStandin) return;
  if (!/\/localfile\?/.test(vid.currentSrc || vid.src || '')) return;
  const abs = String(row.comment || '');
  if (!/^([A-Za-z]:[\\/]|[\\/]{2}[^\\/])/.test(abs) || !VECT_VIDEO_RE.test(abs)) return;
  vpClose();
  _vectViaStandin(abs, null);
}

// (dev1084) ── lossless quarter turn of a VIDEO ──────────────────────────────
// Which way up a clip plays is a flag in the file (the video track's tkhd
// matrix), not its pixels — Blackmagic Camera stamps it from the phone's
// attitude at record start, so a landscape clip can arrive flagged to play
// portrait. Proxy /vect/rotate rewrites those 36 bytes in place (no render, no
// copy, file date kept) and the clip reopens, because its width and height
// have swapped under the crop box. VECT-from-disk only (a /localfile row): a
// slideshow clip is a File the show goes on reading, and a write under it
// makes that File unreadable.
function _vpVideoTurnPath(row) {
  if (!row || !row._directVideoFile || !/\/localfile\?/.test(String(row.link || ''))) return '';
  const p = String(row.comment || '');
  return /^([A-Za-z]:[\\/]|[\\/]{2}[^\\/])/.test(p) && /\.(mp4|m4v|mov)$/i.test(p) ? p : '';
}

// (dev1113) Paints the ⟳ menu: usable once the proxy has read the flag, and
// tinted blue when the file already carries a turn (the tooltip says which).
async function _vpVideoTurnPaint(sel, absPath) {
  let j = null;
  try {
    if (await _vpProxyHasFeature('vectrotate')) {
      const r = await fetch(PROXY_BASE + '/vect/rotate?p=' + encodeURIComponent(absPath), { cache: 'no-store' });
      j = await r.json();
    }
  } catch (_) {}
  if (!sel.isConnected) return;
  if (!j || !j.ok) {
    sel.title = 'Cannot turn this clip' + ((j && j.error) ? (': ' + j.error) : ' — restart "node proxy.js" (dev1084)');
    return;
  }
  sel.disabled = false;
  sel.title += ' The file is flagged ' + j.rot + '° clockwise now.';
  sel.style.background = j.rot ? '#2a5d9a' : '#1a1a2e';
  sel.style.color      = j.rot ? '#fff' : '#dfe6f0';
}

let _vpTurnBusy = false;
async function _vpVideoTurn(delta) {
  const abs = _vpVideoTurnPath(window._vpCurrentRow);
  if (!abs) {
    if (typeof toast === 'function') toast('A lossless turn works on an MP4 / MOV opened from disk into VECT (RButton & a)', 3600);
    return;
  }
  if (_vpTurnBusy) return;
  if (!(await _vpProxyHasFeature('vectrotate'))) {
    toast('A lossless turn needs the new proxy: restart "node proxy.js" (dev1084) and retry', 5000);
    return;
  }
  _vpTurnBusy = true;
  try {
    const st = _vpState, el = st && st.player && st.player.el;
    const keep = { a: st ? st.aPoint : null, b: st ? st.bPoint : null,
                   t: el ? (el.currentTime || 0) : 0, playing: _vpIsPlaying() };
    let j;
    try {
      const r = await fetch(PROXY_BASE + '/vect/rotate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ p: abs, turn: delta })
      });
      j = await r.json();
    } catch (_) { j = { ok: false, error: 'the proxy did not answer' }; }
    if (!j || !j.ok) {
      toast('Turn failed: ' + ((j && j.error) || 'unknown error') + '. The file is unchanged.', 5000);
      return;
    }
    vpClose();
    _vectOpenVideo(abs, keep);
    toast('⟳ ' + j.was + '° → ' + j.rot + '° clockwise, written into the file (lossless). ' +
          'The ⟳ menu turns it back.', 3600);
  } finally {
    _vpTurnBusy = false;
  }
}

// (dev1474) ── VECT → the lossless cutter (LLC) ──────────────────────────────
// Alt+C, or the ✂ chip on the crop bar: this player closes and llc.js opens
// the same disk file with A, B and the playhead. The cutter's v comes back the
// same way. A stand-in row (an AVI) is left out: the cutter plays the file
// itself, and Chrome cannot play that one.
function _vectCutterPath(row) {
  if (!row || !row._directVideoFile || row._vectStandin) return '';
  if (!/\/localfile\?/.test(String(row.link || ''))) return '';
  const p = String(row.comment || '');
  return /^([A-Za-z]:[\\/]|[\\/]{2}[^\\/])/.test(p) && VECT_VIDEO_RE.test(p) ? p : '';
}

function _vectToCutter() {
  const abs = _vectCutterPath(window._vpCurrentRow);
  if (!abs) return;
  if (typeof window.llcOpenLocalFile !== 'function') {
    if (typeof toast === 'function') toast('The cutter (llc.js) is not loaded on this page', 3000);
    return;
  }
  const st = _vpState, el = st && st.player && st.player.el;
  const keep = { a: st ? st.aPoint : null, b: st ? st.bPoint : null,
                 t: el ? (el.currentTime || 0) : 0 };
  vpClose();
  window.llcOpenLocalFile(abs, keep);
}

function _vectRestoreMarks(absPath, keep) {
  let tries = 0;
  (function whenReady() {
    const row = window._vpCurrentRow;
    const el = _vpState && _vpState.player && _vpState.player.el;
    const ready = row && row.comment === absPath && el && el.readyState >= 1
      && document.getElementById('vp-a') && document.getElementById('vp-b');
    if (!ready) { if (tries++ < 150) setTimeout(whenReady, 100); return; }
    _vpState.aPoint = keep.a;
    _vpState.bPoint = keep.b;
    vpUpdateABStyle();
    _vpSeekAbsolute(keep.t || 0);
    if (!keep.playing) _vpPauseNow();
  })();
}

// (dev1059) A LosslessCut project beside the video (<stem>-proj.llc, or the
// older <name>.mp4.llc, or <stem>.llc) → its segment becomes A and B, exactly as
// if they had been pressed there. The segment marked selected wins, else the
// first; a segment with no end runs to the end of the video. The player is
// polled for, since the mount is on a timeout and its duration comes later; the
// row check stops a slow answer landing on a different video. Silent when there
// is no .llc, or the proxy predates /vect/llc (it 404s).
async function _vectApplyLlc(absPath) {
  let j;
  try {
    const r = await fetch(PROXY_BASE + '/vect/llc?p=' + encodeURIComponent(absPath), { cache: 'no-store' });
    if (!r.ok) return;
    j = await r.json();
  } catch (_) { return; }
  if (!j || !j.ok || !j.file || !Array.isArray(j.segs) || !j.segs.length) return;
  const idx = Math.max(0, j.segs.findIndex(s => s.selected));
  const seg = j.segs[idx];
  let tries = 0;
  (function whenReady() {
    const row = window._vpCurrentRow;
    const el = _vpState && _vpState.player && _vpState.player.el;
    const ready = row && row.comment === absPath && el && el.readyState >= 1
      && Number.isFinite(el.duration) && el.duration > 0
      && document.getElementById('vp-a') && document.getElementById('vp-b');
    if (!ready) { if (tries++ < 150) setTimeout(whenReady, 100); return; }
    const dur = el.duration;
    const s0 = Math.max(0, Math.min(dur, +seg.start || 0));
    const e0 = (seg.end != null && Number.isFinite(+seg.end)) ? Math.min(dur + 1, +seg.end) : dur + 1;
    if (!(e0 > s0)) return;
    // (dev1060) LosslessCut keeps pts ≥ start and < end, so A is the first frame
    // at or after start and B the last one before end — each parked mid-frame.
    const st = _vpState;
    _vpMarksFromCut(s0, e0).then(m => {
      if (st !== _vpState || !(m.b >= m.a)) return;
      st.aPoint = m.a;
      st.bPoint = m.b;
      vpUpdateABStyle();
      _vpSeekAbsolute(m.a);
      if (typeof toast === 'function') {
        toast('A/B from ' + j.file + ':  ' + m.a.toFixed(2) + ' → ' + m.b.toFixed(2) + 's' +
              (seg.name ? '  · ' + seg.name : '') +
              (j.segs.length > 1 ? '  (segment ' + (idx + 1) + ' of ' + j.segs.length + ')' : ''), 4500);
      }
    }).catch(() => {});
  })();
}

// Picture → a bare full-window host with the file in it, then the same crop
// overlay the slideshow mounts. The host is ours, so closing the crop takes it
// down with it (the onClose below) and the app is where it was.
function _vectOpenImage(absPath) {
  const old = document.getElementById('vect-standalone');
  if (old) old.remove();
  const host = document.createElement('div');
  host.id = 'vect-standalone';
  host.style.cssText =
    'position:fixed;inset:0;z-index:41000;background:#000;overflow:hidden;touch-action:none;';
  const img = document.createElement('img');
  img.alt = '';
  img.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;' +
    'user-select:none;-webkit-user-drag:none;';
  host.appendChild(img);
  const note = document.createElement('div');
  note.style.cssText =
    'position:absolute;left:0;right:0;bottom:10px;text-align:center;color:#8ea;' +
    'font:12px ui-monospace,Consolas,monospace;text-shadow:0 1px 4px #000;pointer-events:none;';
  note.textContent = absPath;
  host.appendChild(note);
  document.body.appendChild(host);

  img.onerror = () => {
    host.remove();
    if (typeof toast === 'function') {
      toast('Could not read that file — is "node proxy.js" running?  ' + absPath, 5000);
    }
  };
  img.onload = () => {
    // The path caption would be burned into a screenshot of the crop, and it
    // sits exactly where the bar can end up. It has done its job by now.
    note.remove();
    const ok = window._vpImageCropOpen(host, img, _vectRowFor(absPath, false),
                                       () => { try { host.remove(); } catch (_) {} });
    if (!ok) { host.remove(); if (typeof toast === 'function') toast('Could not open the crop tool', 2600); }
  };
  img.src = _vectFileUrl(absPath);
  return true;
}

// Read the parameter once the page has finished its own start-up, so opening V
// doesn't race the landing screen that would paint over it.
(function _vectBoot() {
  let p = '';
  try { p = new URLSearchParams(location.search).get('vect') || ''; } catch (_) {}
  if (!p) return;
  const go = () => setTimeout(() => { try { window.vectOpenLocalFile(p); } catch (e) { console.error('[vect]', e); } }, 400);
  if (document.readyState === 'complete') go();
  else window.addEventListener('load', go, { once: true });
})();
