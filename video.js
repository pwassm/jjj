'use strict';

window.seeLearnVideoPlayers = {};
window.seeLearnVideoTimers  = {};
window.seeLearnYTReady      = false;
window.seeLearnYTLoading    = false;
window.seeLearnVimeoReady   = false;
window.seeLearnVimeoLoading = false;

// (dev0740) Take the browser's own download affordances off a <video controls>.
//
// A right-click (or a phone long-press) on a native player opens the BROWSER's
// menu, not ours — "Save video as…", "Download", "Cast", "Picture in picture" —
// and it does so before any of our grid/V handlers see the gesture. This turns
// off the ones that offer to take the file away:
//   controlsList=nodownload        — drops ⤓ from the control strip
//   disablePictureInPicture        — drops the PiP item
//   contextmenu → preventDefault   — suppresses the native menu on the element
//   -webkit-touch-callout:none     — (dev0741) the PHONE long-press. WebKit's
//     long-press sheet is not a contextmenu event, so preventDefault never sees
//     it; this property is the only thing that suppresses it. Chrome/Android
//     does raise contextmenu on long-press, so there it is belt and braces.
//
// BE CLEAR ABOUT WHAT THIS IS. It removes the buttons, not the ability: the
// media URL is in the page and the file is public (every row in a grid has to
// be, or it could not play). Anyone who opens devtools, or reads the network
// tab, still has it. This is tidying the UI, NOT protection — do not let it be
// described as protection anywhere it might be believed.
//
// Applied to the VIEWER surfaces only (V's direct player, slide videos). The dev
// screens — I, X, St, the slideshow's review player — keep the native menu,
// since downloading from them is something the developer actually does.
window.salLockDownVideo = function(vid) {
  if (!vid) return vid;
  // (dev0741) Idempotent — salLockDownVideosIn re-sweeps its root on every menu
  // page change, and a second contextmenu listener on the same element would
  // just pile up.
  if (vid._salLockedDown) return vid;
  try {
    vid._salLockedDown = true;
    vid.setAttribute('controlsList', 'nodownload noplaybackrate noremoteplayback');
    vid.disablePictureInPicture = true;
    vid.setAttribute('disablePictureInPicture', '');
    // (dev0741) The phone long-press. Set on .style, so it lives on the ELEMENT
    // and not in the ftext the slide was built from — nothing here is ever
    // serialized back to a row.
    vid.style.webkitTouchCallout = 'none';
    vid.style.WebkitTouchCallout = 'none';
    vid.addEventListener('contextmenu', function(e) { e.preventDefault(); });
  } catch (_) {}
  return vid;
};

// (dev0741) Sweep every <video> under `root`. The delegated guard below only
// stops the CONTEXT MENU, and only in user mode; the download offers that come
// with the browser's own control strip (⤓, the ⋮ overflow's "Download", PiP)
// are attributes on the element, so something has to walk the DOM and set them.
//
// Written for the Intro/greeting screen, whose videos come out of a c.json ctxt
// blob as innerHTML and so never pass through any of the mount functions that
// call salLockDownVideo directly. Safe to call repeatedly.
window.salLockDownVideosIn = function(root) {
  if (!root || !root.querySelectorAll) return;
  try {
    var v = root.querySelectorAll('video');
    for (var i = 0; i < v.length; i++) window.salLockDownVideo(v[i]);
  } catch (_) {}
};

// (dev0740) …and the same for every OTHER <video> a viewer can reach, without
// having to find and patch each place one gets built. Slide-embedded videos
// (Xe's 🖼 insert) are rendered from stored ftext in several contexts, and
// baking attributes into that HTML is the one thing the xe2 schema is known to
// strip on the next autosave. A delegated listener sidesteps all of it.
//
// USER MODE ONLY, deliberately: the dev screens (I, X, St, the slideshow review
// player) keep the native menu, because saving a file off one of them is a
// thing the developer actually does. Capture phase, so it lands before the
// element's own handlers; it does not stopPropagation, so the grid's and V's
// own contextmenu handlers still run and our menus still open.
document.addEventListener('contextmenu', function(e) {
  try {
    if (!(typeof _isUserMode === 'function' && _isUserMode())) return;
    var t = e.target;
    if (t && (t.tagName === 'VIDEO' || (t.closest && t.closest('video')))) {
      e.preventDefault();
    }
  } catch (_) {}
}, true);

window.getYouTubeId = function(url) {
  if (!url) return '';
  // Shorts:  youtube.com/shorts/ID
  // Watch:   youtube.com/watch?v=ID
  // Short:   youtu.be/ID
  // Embed:   youtube.com/embed/ID
  // Live:    youtube.com/live/ID
  var m = url.match(
    /(?:youtu\.be\/|youtube\.com\/(?:shorts\/|live\/|embed\/|v\/|watch\?(?:.*&)?v=|(?:.*\?)?v=))([A-Za-z0-9_-]{11})/
  );
  return (m && m[1]) ? m[1] : '';
};

// ─── VidRange parsing ─────────────────────────────────────────────────────────
// Format:  "986 20"          → [{start:986, dur:20}]
// Format:  "986 20, 1200 15" → [{start:986,dur:20},{start:1200,dur:15}]
// "i" or non-numeric         → null (image, not video)
window.parseVideoAsset = function(v) {
  var str = String(v || '').trim();
  if (!str || str === 'i') return null;
  var segments = str.split(',');
  var result = [];
  for (var i = 0; i < segments.length; i++) {
    var seg = segments[i].trim();
    if (!seg) continue;
    var parts = seg.split(/\s+/);
    if (!parts.length || isNaN(Number(parts[0]))) return null;
    result.push({
      start: Number(parts[0]),
      dur:   (parts.length > 1 && !isNaN(Number(parts[1]))) ? Number(parts[1]) : 1
    });
  }
  return result.length ? result : null;
};

// Serialize array of segments back to VidRange string
// (dev1060) To the millisecond, not the tenth: a tenth is three frames, and E's
// arrows now place a segment's ends on single frames. parseFloat drops trailing
// zeros, so an old "24.7" still writes as "24.7".
window.serializeSegments = function(segs) {
  return segs.map(function(s) {
    var st = parseFloat(Number(s.start).toFixed(3));
    var d  = parseFloat(Number(s.dur).toFixed(3));
    return d === 1 ? String(st) : st + ' ' + d;
  }).join(', ');
};

window.isNumericAsset = function(v) { return window.parseVideoAsset(v) !== null; };
window.isYouTubeLink  = function(url) { return /youtu\.be|youtube\.com/i.test(url || ''); };
window.isVimeoLink    = function(url) { return /vimeo\.com/i.test(url || ''); };
// Normalize unlisted-video URL form `vimeo.com/ID/HASH` → `vimeo.com/ID?h=HASH`
// player.js requires the privacy hash as a `?h=` query param for unlisted videos.
window.normalizeVimeoUrl = function(url) {
  if (!url) return url;
  var m = String(url).match(/^(https?:\/\/(?:www\.)?vimeo\.com\/)(\d+)\/([A-Za-z0-9]+)(\/?.*)$/i);
  if (!m) return url;
  var rest = m[4] || '';
  var sep = rest.indexOf('?') === 0 ? '&' : '?';
  return m[1] + m[2] + (rest && rest[0] === '?' ? rest + '&h=' + m[3] : sep + 'h=' + m[3] + rest.replace(/^\//,''));
};
// Strip tracking/verification junk from a pasted Vimeo URL. Cloudflare adds a
// huge `?turnstile=...` token (and sometimes other params) when you copy a URL
// after passing its bot check — none of it belongs in a stored link. We keep
// only the path (`vimeo.com/ID` or unlisted `vimeo.com/ID/HASH`) and, if
// present, the privacy `h` query param that player.js needs for unlisted clips.
window.sanitizeVimeoUrl = function(url) {
  var s = String(url || '');
  var m = s.match(/^(https?:\/\/(?:www\.)?vimeo\.com\/\d+(?:\/[A-Za-z0-9]+)?)(\?[^#]*)?/i);
  if (!m) return url;
  var base = m[1];
  var hash = '';
  if (m[2]) {
    var hm = m[2].match(/[?&]h=([A-Za-z0-9]+)/i);
    if (hm) hash = '?h=' + hm[1];
  }
  return base + hash;
};

// ── Macaulay Library / eBird media CDN (Cornell) ────────────────────────────
// These are direct media streams with NO file extension — the format lives in
// the path instead: .../api/v1/asset/<id>/mp4/<width>  (video),
// .../asset/<id>/1200 or /large (photo), .../asset/<id>/audio (sound).
// We (a) recognise the /mp4/ form as a direct video everywhere, and (b) expose
// the numeric asset id so an imported row can carry a reviewable linkpage back
// to the public asset page (macaulaylibrary.org/asset/<id>), which shows the
// species, recordist, date and location and links to Birds of the World.
// Parallels the Flickr photo-id → linkpage machinery in core.js.
window.macaulayAsset = function(url) {
  var m = String(url || '').match(
    /(?:cdn\.download\.ams\.birds\.cornell\.edu|(?:www\.)?macaulaylibrary\.org)\/(?:api\/v\d+\/)?asset\/(\d+)(?:\/([a-z0-9]+))?/i);
  return m ? { id: m[1], fmt: (m[2] || '').toLowerCase() } : null;
};
window.macaulayAssetPage = function(url) {
  var a = window.macaulayAsset(url);
  return a ? 'https://macaulaylibrary.org/asset/' + a.id : '';
};
window.isMacaulayVideoLink = function(url) {
  var a = window.macaulayAsset(url);
  return !!(a && a.fmt === 'mp4');
};

// Direct video file URL (self-hosted mp4/webm/etc on R2, GitHub Pages, etc, or
// an extensionless Macaulay Library /mp4/ asset). Match by extension before any
// ?query or #fragment.
window.isDirectVideoLink = function(url) {
  if (/\.(mp4|m4v|mov|webm|ogv|ogg|mkv)(\?|#|$)/i.test(url || '')) return true;
  if (window.isMacaulayVideoLink && window.isMacaulayVideoLink(url)) return true;
  return false;
};

// ── Instagram (sandbox experiment) ────────────────────────────────────────
// Reels and posts can be embedded via /reel/{id}/embed/ or /p/{id}/embed/.
// The iframe is fully sandboxed: no postMessage API, no seek, no currentTime.
// V and G show the player; E (segment selection) is not possible because
// there's no way to drive the player back. parseVideoAsset returns null for
// the empty VidRange these rows carry, which keeps E out of the picture.
// (dev0610) Both forms of the public URL are accepted:
//   instagram.com/p/<id>/                 — canonical, what a share link gives
//   instagram.com/<author>/reel/<id>/     — what the harvester and IG's own UI use
// The author segment is optional and backtracks cleanly: for "/p/<id>/" the
// optional group first tries to eat "p/", fails to find a kind after it, and
// gives the "p" back. Before this the author-prefixed form matched NOTHING, so
// such a row fell past the IG branch in G/V all the way to the <img> fallback
// and rendered as a text label — and ~11k ig.json rows carry that form.
var _IG_PATH_RE = /instagram\.com\/(?:[A-Za-z0-9_.]+\/)?(reels?|p)\/([A-Za-z0-9_-]+)/i;
window.isInstagramLink = function(url) {
  return _IG_PATH_RE.test(url || '');
};
window.getInstagramKind = function(url) {
  var m = String(url || '').match(_IG_PATH_RE);
  if (!m) return null;
  // /reel/ and /reels/ are equivalent on the public site; the embed URL uses /reel/.
  var kind = m[1].toLowerCase() === 'p' ? 'p' : 'reel';
  return { kind: kind, id: m[2] };
};
window.instagramEmbedUrl = function(url) {
  var k = window.getInstagramKind(url);
  return k ? 'https://www.instagram.com/' + k.kind + '/' + k.id + '/embed/' : '';
};
// (dev0671) ── IG clip metadata (duration) ──────────────────────────────────
// An IG embed gives ONE inline play and there is no way to hear it end from out
// here (cross-origin: no playback events, no audio API, and the caret can only
// be fired by a real click). But the clip LENGTH is already known — ig.json has
// durSecs for every enriched post — so G and V time the play instead of sensing
// it, and swap in a fresh embed when the clip must have finished. That leaves
// every cell primed for its next single click.
//
// The store is 42 MB, so the proxy answers by shortcode (POST /ig/meta, a local
// file read — NO Instagram traffic and nothing downloaded). Answers are cached
// for the session; misses are cached too, so a stopped proxy is asked once.
window.IG_DEFAULT_DUR = 40;          // dwell when the length is unknown (reels run 15-90s)
window._igMetaCache = window._igMetaCache || Object.create(null);

// (dev0707) The PUBLIC site's copy of the same answers: igmeta.json, baked out of
// ig.json by igMetaBake.js and committed alongside c.json. Same-origin, ~5 KB,
// and it holds only {dur,embed,w,h} per shortcode — the exact shape /ig/meta
// returns, so the two sources are interchangeable below.
//
// This exists because the proxy route CANNOT work off the dev box, and asking it
// anyway was doing active harm: a POST from https://sealifeandmore.com to
// http://127.0.0.1:8081 is a local-network request from a public origin, which
// Firefox and Chrome 138+ gate behind a permission prompt ("… wants to access
// other apps and services on this device"). The viewer saw that prompt on every
// IG grid, and whichever way they answered it the request still failed — leaving
// _igMetaCache empty, which is what made grid.js _igMediaNatH fall back to its
// 4:5 guess and let IG's caption strip into every cell of a square-post grid.
//
// Fetched at most once per session; the promise itself is the memo, so a miss
// costs nothing on later grids.
let _igStaticMeta = null;
function _igMetaStatic() {
  if (_igStaticMeta) return _igStaticMeta;
  // Relative URL: resolves against the document base, so this works from a
  // project subfolder as readily as from the site root.
  _igStaticMeta = fetch('igmeta.json')
    .then(function(r) { return r.ok ? r.json() : null; })
    .then(function(j) { return (j && j.meta) ? j.meta : Object.create(null); })
    .catch(function() { return Object.create(null); });   // absent → dev0699 fallback
  return _igStaticMeta;
}

window.igMetaFetch = function(links) {
  const ids = [];
  (links || []).forEach(function(l) {
    const k = window.getInstagramKind && window.getInstagramKind(l);
    if (k && k.id && !(k.id in window._igMetaCache)) ids.push(k.id);
  });
  if (!ids.length) return Promise.resolve(window._igMetaCache);
  ids.forEach(function(id) { window._igMetaCache[id] = null; });   // in-flight: don't re-ask
  const drop = function() {
    ids.forEach(function(id) { if (!window._igMetaCache[id]) delete window._igMetaCache[id]; });
    return window._igMetaCache;
  };

  // (dev0707) OFF THE DEV BOX: the baked file, and nothing else. No conditional
  // "try the proxy first" — the attempt IS the prompt, so it must never be made.
  // Misses are cached as such (like the proxy path below) rather than dropped:
  // igmeta.json won't change under a live page, so re-asking only churns.
  if (window._salIsLocalHost && !window._salIsLocalHost()) {
    return _igMetaStatic().then(function(m) {
      ids.forEach(function(id) {
        window._igMetaCache[id] = m[id] || { dur: 0, miss: true };
      });
      return window._igMetaCache;
    }).catch(drop);
  }

  // DEV BOX: ig.json through the proxy stays the live truth, so a post harvested
  // five minutes ago fits correctly without re-running the bake first.
  // PROXY_BASE is a top-level const in vp.js — a const never lands on window,
  // so probe the binding itself the way grid.js does.
  const base = (typeof PROXY_BASE !== 'undefined') ? PROXY_BASE : 'http://127.0.0.1:8081';
  return fetch(base + '/ig/meta', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: ids })
  // (dev0672) A FAILED lookup must not stick. The first cut cached the in-flight
  // nulls forever, so a grid opened against a proxy that had not been restarted
  // yet (404 — the route was brand new) stayed on the 40s default for the whole
  // session, even after the restart. Clear the markers on failure so the next
  // gridShow / V open simply asks again. Only a real answer is cached — including
  // "not in ig.json", which is worth remembering so we stop asking.
  }).then(function(r) { return r.ok ? r.json() : null; }).then(function(j) {
    if (!j || !j.ok || !j.meta) return drop();
    ids.forEach(function(id) { window._igMetaCache[id] = j.meta[id] || { dur: 0, miss: true }; });
    return window._igMetaCache;
  }).catch(drop);   // proxy down → defaults, retried next time (dev0707: dev box only)
};
// Seconds to wait before a played embed is assumed finished. Real length when we
// have it, plus a second of tail so the reload never cuts the last frame.
window.igClipDwellMs = function(link) {
  const k = window.getInstagramKind && window.getInstagramKind(link);
  const m = k && window._igMetaCache[k.id];
  const secs = (m && m.dur > 0) ? m.dur : window.IG_DEFAULT_DUR;
  return Math.round(secs * 1000) + 1200;
};

window.mountInstagramEmbed = function(hostEl, url) {
  if (!hostEl) return;
  var cellId = hostEl.id;
  if (window.stopCellVideoLoop) window.stopCellVideoLoop(cellId);
  hostEl.innerHTML = '';
  var src = window.instagramEmbedUrl(url);
  if (!src) return;
  var iframe = document.createElement('iframe');
  iframe.src = src;
  iframe.setAttribute('frameborder', '0');
  iframe.setAttribute('scrolling', 'no');
  iframe.setAttribute('allowtransparency', 'true');
  iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; web-share');
  iframe.setAttribute('allowfullscreen', '');
  iframe.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;background:#000;';
  hostEl.appendChild(iframe);
  // Stub player so generic stop/pause paths don't choke.
  window.seeLearnVideoPlayers[cellId] = {
    isInstagram: true,
    destroy:    function() { try { iframe.src = 'about:blank'; iframe.remove(); } catch(e) {} },
    pauseVideo: function() {},
    playVideo:  function() {}
  };
};

// ── TikTok (sandbox embed, view-only) ─────────────────────────────────────
// TikTok offers an official player iframe at /player/v1/{id}. Like Instagram
// it's fully cross-origin: no postMessage seek API, no currentTime — so V and
// G can display it but E (segment selection) and step playback are impossible.
// parseVideoAsset returns null for the empty VidRange these rows carry, which
// keeps E out of the picture. Clips are 9:16 portrait.
window.isTikTokLink = function(url) {
  return /tiktok\.com\/.*\/video\/\d+/i.test(url || '') || /tiktok\.com\/(?:embed|player)\//i.test(url || '');
};
window.getTikTokId = function(url) {
  var m = String(url || '').match(/tiktok\.com\/(?:.*\/video\/|embed\/v2\/|player\/v1\/)(\d+)/i);
  return m ? m[1] : null;
};
window.tiktokEmbedUrl = function(url) {
  var id = window.getTikTokId(url);
  // controls=1 keeps native play/scrub; description/music_info hidden for a
  // cleaner poster frame; rel=0 suppresses the post-play recommendation grid.
  return id ? 'https://www.tiktok.com/player/v1/' + id + '?controls=1&description=0&music_info=0&rel=0' : '';
};
window.mountTikTokEmbed = function(hostEl, url) {
  if (!hostEl) return;
  var cellId = hostEl.id;
  if (window.stopCellVideoLoop) window.stopCellVideoLoop(cellId);
  hostEl.innerHTML = '';
  var src = window.tiktokEmbedUrl(url);
  if (!src) return;
  var iframe = document.createElement('iframe');
  iframe.src = src;
  iframe.setAttribute('frameborder', '0');
  iframe.setAttribute('scrolling', 'no');
  iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
  iframe.setAttribute('allowfullscreen', '');
  iframe.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;background:#000;';
  hostEl.appendChild(iframe);
  // Stub player so generic stop/pause paths don't choke.
  window.seeLearnVideoPlayers[cellId] = {
    isTikTok:   true,
    destroy:    function() { try { iframe.src = 'about:blank'; iframe.remove(); } catch(e) {} },
    pauseVideo: function() {},
    playVideo:  function() {}
  };
};

// ── TIB AV-Portal (official player iframe, view-only) ─────────────────────
// (dev1192) av.tib.eu — the German National Library of Science and Technology's
// lecture/research-film portal, mostly CC-licensed (e.g. the "Marine plankton
// Helgoland" series). A video's page is av.tib.eu/media/<id>, its embeddable
// player av.tib.eu/player/<id> (the og:video tag), and its DOI 10.5446/<id> —
// one numeric id in all three. Verified 2026-11-08: /player/<id> answers 200
// with NO X-Frame-Options and no CSP, so it frames from any origin. The stream
// itself is HLS behind a signed URL that expires within days, so a row can't
// hold a playable file address — the link stays the media page and V/G show
// the player. View-only like TikTok: cross-origin, no seek API, so E segments
// and steps don't apply. Landscape 16:9. Must stay in step with TIB_MEDIA_RE in
// proxy.js and SlamIsTibVideo in the AHK Lib file.
var _TIB_MEDIA_RE = /(?:^|\/\/)(?:www\.)?av\.tib\.eu\/(?:media|player)\/(\d+)(?:[\/?#]|$)/i;
var _TIB_DOI_RE   = /(?:^|\/\/)(?:dx\.)?doi\.org\/10\.5446\/(\d+)(?:[\/?#]|$)/i;
window.getTibId = function(url) {
  var s = String(url || '');
  var m = s.match(_TIB_MEDIA_RE) || s.match(_TIB_DOI_RE);
  return m ? m[1] : null;
};
window.isTibLink = function(url) { return !!window.getTibId(url); };
// The canonical row link: the media page (what the site's own share/URL bar gives).
window.tibMediaUrl = function(url) {
  var id = window.getTibId(url);
  return id ? 'https://av.tib.eu/media/' + id : '';
};
window.tibEmbedUrl = function(url) {
  var id = window.getTibId(url);
  return id ? 'https://av.tib.eu/player/' + id : '';
};

// (dev1270) New York Times VIDEO page: nytimes.com/video/<section>/.../<id>/<slug>.html,
// or the old offsite player ...?videoId=<id>. The id is a long number (100000003787698).
// The proxy's /nyt/resolve turns it into NYT's own plain mp4 on vp.nyt.com (verified
// 2026-12-01: https, Access-Control-Allow-Origin *), so a resolved row is an ordinary
// direct-video row and the page goes to linkpage. An ARTICLE (nytimes.com/2015/07/13/...)
// is NOT a video link: NYT bot-walls the article page, so the video in it can't be
// found from here. Must stay in step with NYT_VIDEO_RE in proxy.js.
var _NYT_VIDEO_RE = /(?:^|\/\/)(?:www\.|mobile\.)?nytimes\.com\/video\/(?:[^\/?#]+\/)*?(\d{9,})(?:[\/?#.]|$)/i;
var _NYT_OFFSITE_RE = /(?:^|\/\/)(?:www\.)?nytimes\.com\/video\/players\/offsite\/[^?#]*\?(?:[^#]*&)?videoId=(\d{9,})/i;
window.getNytVideoId = function(url) {
  var s = String(url || '');
  var m = s.match(_NYT_OFFSITE_RE) || s.match(_NYT_VIDEO_RE);
  return m ? m[1] : null;
};
window.isNytVideoLink = function(url) { return !!window.getNytVideoId(url); };
// A TIB page that LISTS videos: a series (av.tib.eu/series/<id>[/slug]) or a
// search (av.tib.eu/search?...). `w` on T and the Firefox hotkey list these.
window.isTibListUrl = function(url) {
  var s = String(url || '').trim();
  return /^https?:\/\/(?:www\.)?av\.tib\.eu\/(?:series\/\d+|search(?:[?#\/]|$))/i.test(s);
};
// (dev1259) TIB only lets its OPEN-licensed films (CC etc.) play in another
// site's frame. For the rest ("Consent-no OA", "Sonderfall" …) /player/<id>
// answers 451 + X-Frame-Options DENY and the frame shows "refused to connect".
// The player page sends Access-Control-Allow-Origin:*, so one HEAD tells us;
// the answer is cached per id. cb(true) = refused.
var _tibRefusedCache = {};
window.tibIsRefused = function(url, cb) {
  var id = window.getTibId(url);
  if (!id) { cb(false); return; }
  if (id in _tibRefusedCache) { cb(_tibRefusedCache[id]); return; }
  fetch('https://av.tib.eu/player/' + id, { method: 'HEAD', cache: 'no-store' })
    .then(function(r) { _tibRefusedCache[id] = (r.status === 451); cb(_tibRefusedCache[id]); })
    .catch(function() { cb(false); });   // unknown: leave the frame as it is
};
// Replace a refused TIB frame with a panel that says why and opens the film on TIB.
window.tibSwapIfRefused = function(iframe, url) {
  window.tibIsRefused(url, function(refused) {
    if (!refused || !iframe || !iframe.parentNode) return;
    var box = document.createElement('div');
    box.className = 'tib-refused';
    box.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;'
      + 'align-items:center;justify-content:center;gap:10px;padding:12px;text-align:center;'
      + 'background:#111;color:#ddd;font:14px/1.4 sans-serif;';
    var msg = document.createElement('div');
    msg.textContent = 'TIB AV-Portal only lets this film be watched on its own site (its licence is not open).';
    var btn = document.createElement('button');
    btn.textContent = '↗ Watch on TIB AV-Portal';
    btn.style.cssText = 'padding:8px 14px;border:0;border-radius:4px;cursor:pointer;'
      + 'background:linear-gradient(135deg,#a2195b 0%,#5a0f33 100%);color:#fff;font-weight:bold;';
    btn.addEventListener('click', function(e) {
      e.stopPropagation();
      window.open(window.tibMediaUrl(url), '_blank', 'noopener');
    });
    box.appendChild(msg);
    box.appendChild(btn);
    try { iframe.src = 'about:blank'; } catch (e) {}
    iframe.parentNode.replaceChild(box, iframe);
  });
};
window.mountTibEmbed = function(hostEl, url) {
  if (!hostEl) return;
  var cellId = hostEl.id;
  if (window.stopCellVideoLoop) window.stopCellVideoLoop(cellId);
  hostEl.innerHTML = '';
  var src = window.tibEmbedUrl(url);
  if (!src) return;
  var iframe = document.createElement('iframe');
  iframe.src = src;
  iframe.setAttribute('frameborder', '0');
  iframe.setAttribute('scrolling', 'no');
  iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
  iframe.setAttribute('allowfullscreen', '');
  iframe.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;background:#000;';
  hostEl.appendChild(iframe);
  window.tibSwapIfRefused(iframe, url);   // (dev1259)
  // Stub player so generic stop/pause paths don't choke.
  window.seeLearnVideoPlayers[cellId] = {
    isTib:      true,
    destroy:    function() { try { iframe.src = 'about:blank'; iframe.remove(); } catch(e) {} },
    pauseVideo: function() {},
    playVideo:  function() {}
  };
};

// ── 3D models (dev1504) ───────────────────────────────────────────────────
// Two kinds of link show a model the visitor can turn, zoom and move:
//   sketchfab.com/3d-models/<name>-<id>, /models/<id>[/embed]   Sketchfab's own player
//   media.sealifeandmore.com/models3d/<name>-<id>.glb           this site's own copy
// The id is Sketchfab's 32 hex digits in both, so an own copy still knows its
// source page (credit, duplicates). Both are view-only frames like TikTok / TIB: no
// seek, so E, segments and steps do not apply. The picture address
// media.sketchfab.com/models/<id>/thumbnails/… is a PICTURE, not a model link.
// Checked 2026-12-31: /models/<id>/embed sends no X-Frame-Options and no CSP.
// The own copies play in models3d/view.html, on the same host as the files: that
// host sends no Access-Control-Allow-Origin, so a page here could not read them.
var _M3D_ORIGIN  = 'https://media.sealifeandmore.com';
var _SKFB_RE     = /^(?:https?:)?\/\/(?:www\.)?sketchfab\.com\/(?:3d-models|models)\/(?:[^\/?#]*-)?([0-9a-f]{32})(?:[\/?#]|$)/i;
var _M3D_OWN_RE  = /^https:\/\/media\.sealifeandmore\.com\/models3d\/([a-z0-9-]*?([0-9a-f]{32}))\.glb(?:[?#]|$)/i;
var _SKFB_THUMB_RE = /^https?:\/\/media\.sketchfab\.com\/models\/([0-9a-f]{32})\//i;
window.isSketchfabLink = function(url) { return _SKFB_RE.test(String(url || '').trim()); };
window.isOwn3dLink     = function(url) { return _M3D_OWN_RE.test(String(url || '').trim()); };
window.is3dLink        = function(url) { return window.isSketchfabLink(url) || window.isOwn3dLink(url); };
// skfb.ly/<code> is Sketchfab's short link. It carries no id; the import looks it up.
window.isSketchfabShort = function(url) { return /^https?:\/\/skfb\.ly\/[A-Za-z0-9]+\/?$/i.test(String(url || '').trim()); };
window.get3dId = function(url) {
  var s = String(url || '').trim(), m = s.match(_SKFB_RE);
  if (m) return m[1].toLowerCase();
  m = s.match(_M3D_OWN_RE);
  return m ? m[2].toLowerCase() : null;
};
window.get3dThumbId = function(url) {
  var m = String(url || '').trim().match(_SKFB_THUMB_RE);
  return m ? m[1].toLowerCase() : null;
};
// The model's page on Sketchfab: the credit link, and what a pasted link is stored as.
window.sketchfabPageUrl = function(url) {
  var id = window.get3dId(url);
  if (!id) return '';
  var m = String(url || '').match(/sketchfab\.com\/3d-models\/([^\/?#]+)/i);
  return m ? 'https://sketchfab.com/3d-models/' + m[1] : 'https://sketchfab.com/models/' + id;
};
// auto: start at once (V, one model on screen). A grid cell waits for a click, since
// nine models starting together is more than a phone can draw.
window.model3dEmbedUrl = function(url, auto) {
  var s = String(url || '').trim(), m = s.match(_M3D_OWN_RE);
  if (m) return _M3D_ORIGIN + '/models3d/view.html?m=' + m[1] + (auto ? '&auto=1' : '');
  m = s.match(_SKFB_RE);
  return m ? 'https://sketchfab.com/models/' + m[1].toLowerCase() + '/embed?dnt=1&ui_theme=dark' + (auto ? '&autostart=1' : '') : '';
};
window.make3dFrame = function(url, auto) {
  var src = window.model3dEmbedUrl(url, auto);
  if (!src) return null;
  var iframe = document.createElement('iframe');
  iframe.src = src;
  iframe.title = '3D model';
  iframe.setAttribute('frameborder', '0');
  iframe.setAttribute('scrolling', 'no');
  iframe.setAttribute('allow', 'autoplay; fullscreen; xr-spatial-tracking');
  iframe.setAttribute('allowfullscreen', '');
  iframe.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;background:#1b1d20;';
  return iframe;
};
window.mount3dEmbed = function(hostEl, url) {
  if (!hostEl) return;
  var cellId = hostEl.id;
  if (window.stopCellVideoLoop) window.stopCellVideoLoop(cellId);
  hostEl.innerHTML = '';
  var iframe = window.make3dFrame(url, false);
  if (!iframe) return;
  hostEl.appendChild(iframe);
  window.seeLearnVideoPlayers[cellId] = {
    is3d:       true,
    destroy:    function() { try { iframe.src = 'about:blank'; iframe.remove(); } catch(e) {} },
    pauseVideo: function() {},
    playVideo:  function() {}
  };
};
// Turning an own-copy model puts the keyboard inside its frame. The viewer page sends
// Esc and plain letters back, so Esc still closes V and T still opens the table.
window.addEventListener('message', function(e) {
  if (e.origin !== _M3D_ORIGIN) return;
  var k = e.data && e.data.sal3dKey;
  if (typeof k !== 'string' || !/^(?:Escape|[a-z])$/.test(k)) return;
  var f = document.activeElement;
  if (!f || f.tagName !== 'IFRAME' || f.contentWindow !== e.source) return;
  try { f.blur(); window.focus(); } catch (_) {}
  document.body.dispatchEvent(new KeyboardEvent('keydown',
    { key: k, code: k === 'Escape' ? 'Escape' : 'Key' + k.toUpperCase(), bubbles: true, cancelable: true }));
});

// ── Pinterest (official widget iframe, view-only — the FALLBACK path) ──────
// (dev0693) Unlike IG/TikTok, a Pinterest pin is normally NOT embedded at all:
// the W import runs it through proxy /pinterest/resolve, which hands back the
// direct i.pinimg.com jpg or v1.pinimg.com mp4, and the row then rides the plain
// image / isDirectVideoLink paths with full seek, VidRange segments and steps.
//
// This embed exists for the one case the resolver can't fix: video pins Pinterest
// serves ONLY as HLS (`videos/iht/hls/*.m3u8`). Chrome and Firefox can't play an
// m3u8 in a <video> without hls.js, so those rows keep the pin URL and land here.
// A row still holding a pinterest.com/pin/ link is therefore either HLS-only or
// not yet resolved (proxy down / live site) — both want the iframe.
//
// Verified 2026-07-28: assets.pinterest.com/ext/embed.html?id=<id> returns 200
// with NO X-Frame-Options and no frame-ancestors CSP, and loads cookieless.
// View-only like IG/TikTok: cross-origin, no postMessage seek API, so E and step
// playback can't work (parseVideoAsset returns null for the empty VidRange, which
// keeps E out). Must stay in step with pinEmbedUrl()/PIN_PATH_RE in proxy.js.
//
// Pinterest addresses one pin as /pin/<id>/, /pin/<slug>--<id>/ and on country
// hosts (pinterest.co.uk/.de/…). All three are one regex here — the dev0611 rule:
// a provider predicate lives in video.js ONLY. `pin.it/<code>` shorteners carry no
// id and can only be resolved server-side (proxy /pinterest/resolve follows them).
var _PIN_PATH_RE = /pinterest\.[a-z.]{2,6}\/pin\/(?:[^/?#]*?--)?(\d{6,25})/i;
window.isPinterestLink = function(url) {
  return _PIN_PATH_RE.test(url || '');
};
window.getPinterestId = function(url) {
  var m = String(url || '').match(_PIN_PATH_RE);
  return m ? m[1] : null;
};
window.pinterestEmbedUrl = function(url) {
  var id = window.getPinterestId(url);
  return id ? 'https://assets.pinterest.com/ext/embed.html?id=' + id : '';
};
window.mountPinterestEmbed = function(hostEl, url) {
  if (!hostEl) return;
  var cellId = hostEl.id;
  if (window.stopCellVideoLoop) window.stopCellVideoLoop(cellId);
  hostEl.innerHTML = '';
  var src = window.pinterestEmbedUrl(url);
  if (!src) return;
  var iframe = document.createElement('iframe');
  iframe.src = src;
  iframe.setAttribute('frameborder', '0');
  iframe.setAttribute('scrolling', 'no');
  iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
  iframe.setAttribute('allowfullscreen', '');
  iframe.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;background:#000;';
  hostEl.appendChild(iframe);
  // Stub player so generic stop/pause paths don't choke.
  window.seeLearnVideoPlayers[cellId] = {
    isPinterest: true,
    destroy:     function() { try { iframe.src = 'about:blank'; iframe.remove(); } catch(e) {} },
    pauseVideo:  function() {},
    playVideo:   function() {}
  };
};

// ── Reddit (NO embed — resolved to a direct v.redd.it MP4 instead) ────────
// (dev0911) Reddit is the one provider in this file with no mount function, and
// that is the good outcome, not a gap. reddit.com sends X-Frame-Options, so a
// post can never be iframed the way IG / TikTok / Pinterest are. It does not need
// to be: v.redd.it serves a progressive, Range-capable, `Access-Control-Allow-
// Origin: *` MP4 ladder (CMAF_<height>.mp4), so the W import runs the post
// through proxy /reddit/resolve and the row rides the plain isDirectVideoLink
// path with full seek, VidRange segments, crop/trim and steps.
//
// So these predicates answer only "is this a post page that still needs
// resolving?" — a RESOLVED row holds a v.redd.it MP4 and is deliberately NOT a
// Reddit link by this test, because nothing downstream should treat it specially.
// The dev0611 rule: a provider predicate lives in video.js only. Must stay in
// step with RD_PATH_RE / RD_SHORT_RE / redditPostId() in proxy.js.
var _RD_PATH_RE  = /reddit\.com\/(?:r\/([A-Za-z0-9_]{2,24})\/)?comments\/([a-z0-9]{4,12})/i;
var _RD_SHORT_RE = /(?:^|\/\/|\.)redd\.it\/([a-z0-9]{4,12})(?:[/?#]|$)/i;
window.getRedditPostId = function(url) {
  var s = String(url || '');
  var m = s.match(_RD_PATH_RE);
  if (m) return m[2];
  // v.redd.it/<hash> is the MEDIA host — a resolved row's link. Never a post id.
  if (/(?:^|\/\/|\.)v\.redd\.it\//i.test(s)) return null;
  var sh = s.match(_RD_SHORT_RE);
  return sh ? sh[1] : null;
};
window.isRedditLink = function(url) {
  return !!window.getRedditPostId(url);
};
window.getRedditSubreddit = function(url) {
  var m = String(url || '').match(_RD_PATH_RE);
  return (m && m[1]) || null;
};

// ─── API loaders ──────────────────────────────────────────────────────────────
window.loadYouTubeApiOnce = function() {
  if (window.YT && window.YT.Player) { window.seeLearnYTReady = true; return Promise.resolve(); }
  if (window.seeLearnYTLoading) {
    return new Promise(function(res) {
      var t = setInterval(function() { if (window.seeLearnYTReady) { clearInterval(t); res(); } }, 100);
    });
  }
  window.seeLearnYTLoading = true;
  return new Promise(function(res) {
    var tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    var first = document.getElementsByTagName('script')[0];
    if (first && first.parentNode) first.parentNode.insertBefore(tag, first);
    else document.head.appendChild(tag);
    window.onYouTubeIframeAPIReady = function() { window.seeLearnYTReady = true; res(); };
  });
};

window.loadVimeoApiOnce = function() {
  if (window.Vimeo && window.Vimeo.Player) { window.seeLearnVimeoReady = true; return Promise.resolve(); }
  if (window.seeLearnVimeoLoading) {
    return new Promise(function(res) {
      var t = setInterval(function() { if (window.seeLearnVimeoReady) { clearInterval(t); res(); } }, 100);
    });
  }
  window.seeLearnVimeoLoading = true;
  return new Promise(function(res) {
    var tag = document.createElement('script');
    tag.src = 'https://player.vimeo.com/api/player.js';
    tag.onload = function() { window.seeLearnVimeoReady = true; res(); };
    document.head.appendChild(tag);
  });
};

window.stopCellVideoLoop = function(cellId) {
  if (window.seeLearnVideoTimers[cellId]) {
    clearInterval(window.seeLearnVideoTimers[cellId]);
    delete window.seeLearnVideoTimers[cellId];
  }
  if (window.seeLearnVideoPlayers[cellId] &&
      typeof window.seeLearnVideoPlayers[cellId].destroy === 'function') {
    try { window.seeLearnVideoPlayers[cellId].destroy(); } catch(e) {}
  }
  delete window.seeLearnVideoPlayers[cellId];
};

// Pause video without destroying (keeps player intact)
window.pauseCellVideo = function(cellId) {
  if (window.seeLearnVideoTimers[cellId]) {
    clearInterval(window.seeLearnVideoTimers[cellId]);
    delete window.seeLearnVideoTimers[cellId];
  }
  var player = window.seeLearnVideoPlayers[cellId];
  if (player) {
    // YouTube player
    if (typeof player.pauseVideo === 'function') {
      try { player.pauseVideo(); } catch(e) {}
    }
    // Vimeo player
    else if (typeof player.pause === 'function') {
      try { player.pause(); } catch(e) {}
    }
  }
};

// ─── Multi-segment playback ───────────────────────────────────────────────────
// segsArg: optional array of {start,dur}. If omitted, uses legacy startSec+dur.
// Plays each segment in order then loops back to first.

window.mountYouTubeClip = async function(hostEl, url, startSec, dur, isMuted, customSeekTo, segsArg) {
  var vid = getYouTubeId(url);
  if (!vid || !hostEl) return;

  // YouTube blocks embedding on file:/// origins (Error 153).
  // Show a simple click-to-open card instead.
  if (location.protocol === 'file:') {
    hostEl.innerHTML = '';
    var card = document.createElement('div');
    card.style.cssText = 'width:100%;height:100%;display:flex;flex-direction:column;'
      + 'align-items:center;justify-content:center;background:#111;cursor:pointer;';
    card.innerHTML = '<div style="font-size:28px;margin-bottom:6px;">▶</div>'
      + '<div style="color:#f00;font-size:11px;font-weight:bold;">YouTube</div>'
      + '<div style="color:#aaa;font-size:10px;margin-top:4px;text-align:center;padding:0 8px;">'
      + 'Tap to open<br>(local file)</div>';
    card.addEventListener('click', function() { window.open(url, '_blank'); });
    hostEl.appendChild(card);
    return;
  }

  await loadYouTubeApiOnce();
  var cellId = hostEl.id;
  stopCellVideoLoop(cellId);
  hostEl.innerHTML = '';

  var segs = Array.isArray(segsArg) ? segsArg
    : [{ start: Number(startSec), dur: Number(dur) }];
  var segIdx = 0;

  var innerId = 'yt_' + cellId.replace(/[^a-zA-Z0-9_-]/g, '_');
  var div = document.createElement('div');
  div.id = innerId;
  // (dev0335) pointer-events:none shields YouTube's hover/title overlay and lets
  // taps fall through to the cell interactor (matching IG/Vimeo/direct cells).
  // No in-frame interaction is needed in G or the row-preview pane (both use this
  // mount); the segment loop reseeks before the end so YT's "More videos" end
  // screen never appears, making the old click-the-X concern moot.
  div.style.cssText = 'width:100%;height:100%;pointer-events:none;';
  hostEl.appendChild(div);

  var initSeek = customSeekTo !== undefined ? Number(customSeekTo) : segs[0].start;

  // (zip0124) Host respects window.getSetting('ytPrivacy') if available.
  // 'nocookie' uses youtube-nocookie.com (privacy-enhanced, no session
  // sharing — best for production deploys to GitHub Pages etc.). Default
  // 'normal' uses youtube.com so signed-in sessions reach the iframe and
  // bot-detection rarely fires (best for local dev).
  var _ytPrivacy = (typeof window.getSetting === 'function')
    ? window.getSetting('ytPrivacy') : null;
  var _ytHost = _ytPrivacy === 'nocookie'
    ? 'https://www.youtube-nocookie.com'
    : 'https://www.youtube.com';

  var player = new YT.Player(innerId, {
    videoId: vid,
    host: _ytHost,
    playerVars: {
      autoplay: 1, controls: 0, disablekb: 1, fs: 0, rel: 0,
      modestbranding: 1, playsinline: 1,
      start: Math.floor(initSeek),
      iv_load_policy: 3,
      endscreen: 0,
      cc_load_policy: 0,
      origin: window.location.origin || window.location.hostname || 'localhost'
    },
    events: {
      onReady: function(e) {
        if (isMuted) e.target.mute(); else e.target.unMute();
        var allowSeek = !window.keyframeOnly;
        e.target.seekTo(initSeek, allowSeek);

        // Get actual video duration so VidRange "0 99999" loops at real end
        // (critical for Shorts whose duration is 15-60s, not 99999s)
        var durCapped = false;
        try {
          var realDur = e.target.getDuration();
          if (realDur > 0 && realDur < 99990) {
            segs.forEach(function(s) {
              if (s.dur > realDur) s.dur = Math.max(1, realDur - s.start);
            });
            durCapped = true;
          }
        } catch(_de) {}

        function makeLoopInterval() {
          return setInterval(function() {
            if (e.target._salPaused) return;
            try {
              // (dev0567) getDuration() is often 0 at onReady (metadata not yet
              // loaded), so a no-VidRange loop keeps seg.dur=99999 and would run
              // to YouTube's end screen. Re-cap once the real duration is known.
              if (!durCapped) {
                var rd = e.target.getDuration();
                if (rd > 0 && rd < 99990) {
                  segs.forEach(function(s) { if (s.dur > rd) s.dur = Math.max(1, rd - s.start); });
                  durCapped = true;
                }
              }
              var t   = e.target.getCurrentTime();
              var seg = segs[segIdx];
              if (t >= seg.start + seg.dur - 0.2) {
                segIdx = (segIdx + 1) % segs.length;
                e.target.seekTo(segs[segIdx].start, allowSeek);
                e.target.playVideo();
              }
            } catch(err) {}
          }, 100);
        }

        if (window.autoPauseGrid) {
          e.target._salPaused = true;
          e.target.playVideo();
          setTimeout(function() {
            try { e.target.pauseVideo(); } catch(ex) {}
          }, 300);
          window.seeLearnVideoTimers[cellId] = setInterval(function() {
            if (e.target._salPaused) return;
            try {
              var t   = e.target.getCurrentTime();
              var seg = segs[segIdx];
              if (t >= seg.start + seg.dur - 0.2) {
                segIdx = (segIdx + 1) % segs.length;
                e.target.seekTo(segs[segIdx].start, allowSeek);
                e.target.playVideo();
              }
            } catch(err) {}
          }, 100);
        } else {
          e.target._salPaused = false;
          e.target.playVideo();
          window.seeLearnVideoTimers[cellId] = makeLoopInterval();
        }
      },
      onStateChange: function(e) {
        // (dev0567) Safety net: the -0.2s reseek can miss — getDuration() may be 0
        // at onReady so a no-VidRange loop keeps seg.dur=99999 and never reseeks,
        // and a backgrounded setInterval throttles to ~1s and overshoots. Either
        // way the clip hits its true end and YouTube paints its replay button with
        // no recovery. On ENDED (state 0), snap back to the current segment start.
        if (e.data === 0 && !e.target._salPaused) {
          try { e.target.seekTo(segs[segIdx].start, !window.keyframeOnly); e.target.playVideo(); } catch (_) {}
        }
      }
    }
  });
  window.seeLearnVideoPlayers[cellId] = player;
};

// ── Double-buffered YouTube clip (dev0336) ──────────────────────────────────
// "Clean playback" for G. Two stacked YT players share one cell. The whole point
// is to hide YouTube's startup/title/spinner chrome that paints over roughly the
// first ~2s of any fresh play or post-seek buffer.
//
// The trick (per the spec): the hidden BACK layer must START PLAYING ~PREROLL
// seconds BEFORE the swap — i.e. when the visible FRONT segment has ~PREROLL
// left — so its startup chrome burns off entirely OFF-SCREEN. By the time we
// reveal it, it has reached the segment start and is already past the overlay.
// We seek BACK to (nextStart − PREROLL) so it arrives exactly at nextStart after
// PREROLL of hidden warm-up; when the segment starts inside the pre-roll window
// (e.g. a "0 99999" full-video loop) we warm from 0 and reveal a hair later.
//
//   transition='cut'  → instant opacity flip at reveal
//   transition='fade' → opacity crossfade (back is already playing clean)
//
// The very first FRONT gets the same hidden warm-up; a YT thumbnail POSTER masks
// the cell during that initial ~PREROLL (instead of black) and dissolves out as
// the clean video arrives.
//
// Heavy: 2 iframes per cell. Callers gate this to desktop + small grids
// (see _gridMountVideo / _gridBufferEligible in grid.js). Registers a single
// composite controller under seeLearnVideoPlayers[cellId] so the existing
// pause/play/stop/cleanup paths (gridToggleAllPause, gridTogglePauseCell,
// stopCellVideoLoop) keep working unchanged — they never see the two players.
window._ensureBufLayerCss = function() {
  if (document.getElementById('salBufLayerCss')) return;
  var st = document.createElement('style');
  st.id = 'salBufLayerCss';
  // The grid's cover-fit (grid.js _gridApplyCoverFit) sets the iframe's explicit
  // px size/position to fill+crop the cell, so we must NOT pin width/height here
  // (an !important would beat its inline sizing). Just neutralize the border and
  // keep it absolutely positioned within the layer.
  st.textContent = '.sal-buf-layer iframe{position:absolute;border:0;}';
  document.head.appendChild(st);
};

// Optional console override for the warm-up length (s). Normally the caller
// passes the value (grid → user's persisted choice); this global is only a
// fallback when no value is passed. Left unset by default so the caller / the
// built-in default win.
// e.g. in devtools:  window.SAL_BUF_PREROLL = 5;

window.mountYouTubeClipBuffered = async function(hostEl, url, segsArg, isMuted, transition, preroll, adapt) {
  var vid = getYouTubeId(url);
  if (!vid || !hostEl) return;

  // file:// can't embed YT — fall back to the single-iframe card path.
  if (location.protocol === 'file:') {
    var s0 = (segsArg && segsArg[0]) || { start: 0, dur: 99999 };
    return window.mountYouTubeClip(hostEl, url, s0.start, s0.dur, isMuted, undefined, segsArg);
  }

  await loadYouTubeApiOnce();
  var cellId = hostEl.id;
  stopCellVideoLoop(cellId);
  hostEl.innerHTML = '';
  window._ensureBufLayerCss();

  var segs = (Array.isArray(segsArg) && segsArg.length) ? segsArg.slice() : [{ start: 0, dur: 99999 }];
  // Hidden warm-up length (s). Caller-tunable (grid passes the user's choice);
  // falls back to a console override, then a default chosen long enough to
  // outlast YouTube's startup/title/spinner chrome with margin.
  var PREROLL = Number(preroll) || Number(window.SAL_BUF_PREROLL) || 3.5;
  PREROLL = Math.max(0.5, Math.min(10, PREROLL));
  var FADE_MS = transition === 'fade' ? 420 : 0;

  // (dev0673) Adaptive per-segment pre-roll. One fixed PREROLL is fine for long
  // segments but unusable on short ones: a 6s segment with a 3.5s warm-up has no
  // room to reveal cleanly (warmReady clamps the reveal to segEnd−0.2 and shows
  // the layer chrome or not), and the next segment's pre-warm starts before the
  // current one has settled. So each segment gets its own warm-up length —
  // min(PREROLL, dur/2.5) — which leaves ≥60% of any segment to play after the
  // reveal. Only ever shrinks; floored at ADAPT_MIN, because below ~0.8s the
  // startup chrome outlives the warm-up and hiding it is a fiction. The caller
  // passes the switch (grid.js _gridBufferAdaptOn — ⇧B in G); undefined = ON, so
  // any other caller gets the better behaviour by default.
  var ADAPT = (adapt === undefined) ? true : !!adapt;
  var ADAPT_DIV = 2.5, ADAPT_MIN = 0.8;
  // (dev0674) …and the segment length is only half the story. How long a cell
  // needs is mostly how long ITS player takes to start rendering after a seek,
  // which varies per cell, per video and with how many other players are
  // competing. So the pre-roll is now measured rather than assumed:
  //   spinAvg   EWMA of seek→PLAYING latency for this cell (see warmReady)
  //   SETTLE    margin after that for YT's overlay to fade
  //   leadBoost climbs 25% whenever a reveal had to be clamped (dirty) and
  //             relaxes 3% per clean lap — a slow cell converges upward on its
  //             own instead of waiting for the user to notice and press +.
  // The result is clamped to at most half a segment, so tuning can never eat the
  // content. All of this rides the ⇧B switch: with adaptive OFF every segment
  // gets the flat global pre-roll exactly as it did in dev0672, which keeps the
  // toggle an honest A/B. The stall guard in warmReady is NOT switchable — it is
  // a plain bug fix.
  var SETTLE = 1.0, STALL_CLEAR_MS = 600;
  var spinAvg = 0, leadBoost = 1;
  window._salBufStats = window._salBufStats || { spinAvg: 0, n: 0, late: 0 };
  function noteSpinUp(s) {
    if (!isFinite(s) || s <= 0 || s > 20) return;
    spinAvg = spinAvg ? (spinAvg * 0.7 + s * 0.3) : s;
    var g = window._salBufStats;
    g.spinAvg = g.spinAvg ? (g.spinAvg * 0.8 + s * 0.2) : s;
    g.n++;
  }
  function prerollFor(seg) {
    if (!ADAPT) return PREROLL;
    var d = Number(seg && seg.dur);
    var hasDur = isFinite(d) && d > 0 && d < 99990;
    var cap = hasDur ? Math.min(PREROLL, d / ADAPT_DIV) : PREROLL;
    var need = spinAvg ? spinAvg + SETTLE : 0;
    var pre = Math.max(cap, need) * leadBoost;
    var hard = hasDur ? Math.min(PREROLL, Math.max(ADAPT_MIN, d * 0.5)) : PREROLL;
    return Math.max(ADAPT_MIN, Math.min(pre, hard));
  }

  var _ytPrivacy = (typeof window.getSetting === 'function') ? window.getSetting('ytPrivacy') : null;
  var _ytHost = _ytPrivacy === 'nocookie' ? 'https://www.youtube-nocookie.com' : 'https://www.youtube.com';

  function makeLayer(z) {
    var wrap = document.createElement('div');
    wrap.className = 'sal-buf-layer';
    wrap.style.cssText = 'position:absolute;inset:0;pointer-events:none;background:#000;'
      + 'opacity:0;z-index:' + z + ';transition:opacity ' + FADE_MS + 'ms linear;';
    var inner = document.createElement('div');
    inner.id = 'ytbuf_' + cellId.replace(/[^a-zA-Z0-9_-]/g, '_') + '_' + z;
    inner.style.cssText = 'width:100%;height:100%;pointer-events:none;';
    wrap.appendChild(inner);
    hostEl.appendChild(wrap);
    return { wrap: wrap, innerId: inner.id, player: null, ready: false };
  }

  var A = makeLayer(1);
  var B = makeLayer(2);

  // Initial poster mask (z above both video layers) so the cell shows the video
  // thumbnail — not black — while the first layer warms up hidden. mqdefault is
  // always available and 16:9 (no baked-in letterbox bars).
  var poster = document.createElement('img');
  poster.src = 'https://i.ytimg.com/vi/' + vid + '/mqdefault.jpg';
  poster.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;'
    + 'z-index:5;pointer-events:none;opacity:1;transition:opacity ' + FADE_MS + 'ms linear;background:#000;';
  poster.onerror = function() { try { poster.style.display = 'none'; } catch (_) {} };
  hostEl.appendChild(poster);

  // Live role pointers. front = visible/playing, back = warming/idle, hidden.
  var frontLayer = A, backLayer = B;
  var frontSeg = 0;
  var swapping = false, killed = false, loopTimer = null, durCapped = false;
  // In-flight warm-ups (null when none). backWarm drives segment swaps; initWarm
  // is the very first front's warm-up.
  var backWarm = null, initWarm = null, initRevealed = false;

  function newPlayer(layer, startSec) {
    return new Promise(function(resolve) {
      layer.player = new YT.Player(layer.innerId, {
        videoId: vid,
        host: _ytHost,
        playerVars: {
          autoplay: 1, controls: 0, disablekb: 1, fs: 0, rel: 0,
          modestbranding: 1, playsinline: 1, start: Math.floor(startSec),
          iv_load_policy: 3, endscreen: 0, cc_load_policy: 0,
          origin: window.location.origin || window.location.hostname || 'localhost'
        },
        events: {
          onReady: function(e) {
            if (isMuted) e.target.mute(); else e.target.unMute();
            layer.ready = true;
            resolve(e.target);
          },
          onStateChange: function(e) {
            // (dev0567) Safety net for a full-video loop whose duration cap missed
            // (getDuration()==0 at onReady): the front reaches its true end and
            // YouTube paints its replay button. Snap the front back to its segment
            // start so the cell never sticks on the end screen.
            if (e.data === 0 && !killed && layer === frontLayer
                && !(controller && (controller._gridPaused || controller._salPaused))) {
              try { e.target.seekTo(segs[frontSeg].start, true); e.target.playVideo(); } catch (_) {}
            }
          }
        }
      });
    });
  }

  // Begin a hidden warm-up on `layer` for `seg`: seek to (start − PREROLL) and
  // play, so it runs through YouTube's startup/title/spinner chrome OFF-SCREEN.
  // Returns a warm record; `warmReady()` decides when it's safe to reveal.
  // (dev0673) The warm records its OWN pre-roll (prerollFor(seg)) so warmReady
  // measures the reveal against the length this segment actually warmed for.
  function beginWarm(layer, seg) {
    var pre = prerollFor(seg);
    var from = Math.max(0, seg.start - pre);
    var w = { layer: layer, seg: seg, from: from, pre: pre, issuedAt: Date.now(), landPos: null };
    try { layer.player.seekTo(from, true); layer.player.playVideo(); } catch (_) {}
    return w;
  }

  // A warm-up is ready to reveal once the layer has played a FULL PREROLL of
  // real, forward content from where playback actually landed — guaranteeing the
  // chrome is gone. YouTube snaps seekTo() to a keyframe, so the landing can sit
  // after `from`; we measure that landing (first stable PLAYING sample) and
  // count PREROLL from there rather than trusting a fixed timestamp. The reveal
  // is also held to ≥ seg.start so we never show pre-segment footage, and capped
  // just shy of a short segment's end.
  //
  // (dev0674) Two additions, both aimed at the residual "brief play/pause glyph"
  // on a minority of cells:
  //   • STALL GUARD. Reaching the reveal timestamp is not the same as being
  //     ready to be seen. With 15 cells × 2 players competing for bandwidth a
  //     layer can re-buffer mid-warm — YT paints its spinner/glyph — and the old
  //     test would happily reveal into that. currentTime freezing between polls
  //     is the tell, so we require a clear run after the last freeze.
  //   • MEASURED SPIN-UP. The first stable PLAYING sample also tells us how long
  //     THIS cell took to get going after the seek, which is the part of the
  //     chrome nobody can shorten. That measurement becomes the floor for the
  //     cell's later pre-rolls (see prerollFor), so slow cells warm longer and
  //     fast cells stop wasting segment on warm-up they never needed.
  function warmReady(w) {
    if (!w) return false;
    var now = Date.now();
    if (now - w.issuedAt < 500) return false;            // let the seek register
    var st, ct;
    try { st = w.layer.player.getPlayerState(); ct = w.layer.player.getCurrentTime(); }
    catch (_) { return false; }
    // Anything but PLAYING (buffering/paused/cued) is painting chrome right now.
    if (st !== 1 /* PLAYING */) { w.stalledAt = now; return false; }
    if (w.landPos === null) {
      // First stable playing sample near the seek target = the real landing.
      // Reject a transient stale (pre-seek) currentTime far outside the window.
      if (ct >= w.from - 1 && ct <= w.from + 8) {
        w.landPos = ct; w.prevCt = ct; w.advAt = now;
        noteSpinUp((now - w.issuedAt) / 1000);
      }
      return false;
    }
    // Forward progress since the last poll? getCurrentTime() is fine-grained
    // enough at a 150ms tick that a genuine stall shows as no movement; allow
    // ~2 quiet polls before calling it one.
    if (ct > w.prevCt + 0.001) { w.prevCt = ct; w.advAt = now; }
    else if (now - w.advAt > 350) w.stalledAt = now;

    var revealAt = Math.max(w.seg.start, w.landPos + (w.pre || PREROLL));
    var segEnd = w.seg.start + w.seg.dur;
    if (revealAt > segEnd - 0.2) {
      // The budget did not fit inside the segment: this reveal WILL be dirty.
      // Show it rather than skip the segment, but record the miss so the next lap
      // on this cell warms earlier (leadBoost).
      revealAt = Math.max(w.seg.start, segEnd - 0.2);
      if (!w.clamped) {
        w.clamped = true;
        leadBoost = Math.min(2, leadBoost * 1.25);
        try { window._salBufStats.late++; } catch (_) {}
      }
    }
    if (ct < revealAt) return false;
    // Hold a reveal that would land inside a stall — unless we have been waiting
    // absurdly long, where a flash beats a frozen cell. The front simply plays on
    // past its segment end meanwhile, which is continuous video, not a glitch.
    if (w.stalledAt && now - w.stalledAt < STALL_CLEAR_MS
        && now - w.issuedAt < (w.pre + 8) * 1000) return false;
    if (!w.clamped) leadBoost = Math.max(1, leadBoost * 0.97);   // clean lap → relax
    return true;
  }

  function doSwap() {
    if (swapping || killed) return;
    swapping = true;
    var newFront = backLayer, oldFront = frontLayer;
    // (dev0674) Idle the layer that just left the screen. Pausing a YT player
    // makes it draw its big centre play glyph, so this MUST NOT happen until the
    // opacity flip has actually been painted — the old code armed it on a flat
    // FADE_MS+120 timer started before the flip was even committed, and on a busy
    // grid (15 cells = 30 players) a frame can take longer than that, so the
    // glyph landed on a layer the user could still see. That is the "brief pause
    // button" at the swap point. Runs exactly once, from whichever path gets
    // there first: the double-rAF (normal) or the timer (backgrounded tab, where
    // rAF never fires at all and both layers would otherwise keep playing).
    var idled = false;
    function idleOldFront() {
      if (idled) return;
      idled = true;
      if (!killed) { try { oldFront.player.pauseVideo(); } catch (_) {} }
      swapping = false;
    }
    requestAnimationFrame(function() {
      if (killed) { idleOldFront(); return; }
      newFront.wrap.style.opacity = '1';
      oldFront.wrap.style.opacity = '0';
      // Second rAF = the flip has been through a paint; the margin covers the
      // compositor and, in fade mode, the dissolve itself.
      requestAnimationFrame(function() { setTimeout(idleOldFront, FADE_MS + 300); });
    });
    // Commit roles synchronously so the loop watches the new front immediately.
    frontLayer = newFront; backLayer = oldFront;
    frontSeg = (frontSeg + 1) % segs.length;
    backWarm = null;
    setTimeout(idleOldFront, FADE_MS + 1500);   // rAF-never-fires backstop
  }

  var controller = {
    isBuffered: true,
    _gridPaused: false,
    _salPaused: false,
    getPlayerState: function() {
      try { return frontLayer.player.getPlayerState(); } catch (_) { return -1; }
    },
    getCurrentTime: function() {
      try { return frontLayer.player.getCurrentTime(); } catch (_) { return 0; }
    },
    pauseVideo: function() {
      this._gridPaused = true;
      try { if (A.player) A.player.pauseVideo(); } catch (_) {}
      try { if (B.player) B.player.pauseVideo(); } catch (_) {}
    },
    playVideo: function() {
      this._gridPaused = false; this._salPaused = false;
      try { if (frontLayer.player) frontLayer.player.playVideo(); } catch (_) {}
    },
    pause: function() { this.pauseVideo(); },
    play:  function() { this.playVideo(); },
    destroy: function() {
      killed = true;
      if (loopTimer) { clearInterval(loopTimer); loopTimer = null; }
      try { if (A.player && A.player.destroy) A.player.destroy(); } catch (_) {}
      try { if (B.player && B.player.destroy) B.player.destroy(); } catch (_) {}
      try { hostEl.innerHTML = ''; } catch (_) {}
    }
  };
  window.seeLearnVideoPlayers[cellId] = controller;

  // FRONT: warm up hidden from its pre-roll point; the loop reveals it (and
  // dissolves the poster) once it's playing clean.
  newPlayer(A, Math.max(0, segs[0].start - prerollFor(segs[0]))).then(function(p) {
    if (killed) return;
    try {
      var realDur = p.getDuration();
      if (realDur > 0 && realDur < 99990) {
        segs.forEach(function(s) { if (s.dur > realDur) s.dur = Math.max(1, realDur - s.start); });
        durCapped = true;
      }
    } catch (_) {}
    initWarm = beginWarm(A, segs[0]);
  });

  // BACK: created then idled; the first swap's warm-up reseeks + replays it.
  var _bSeg = segs.length > 1 ? segs[1] : segs[0];
  var bWarm = Math.max(0, _bSeg.start - prerollFor(_bSeg));
  newPlayer(B, bWarm).then(function(p) {
    if (!killed) { try { p.pauseVideo(); } catch (_) {} }
  });

  loopTimer = setInterval(function() {
    if (killed || swapping) return;
    if (controller._gridPaused || controller._salPaused) return;
    if (!frontLayer.ready || !initWarm) return;

    // (dev0567) getDuration() is often 0 at onReady, leaving a no-VidRange loop at
    // seg.dur=99999 so the pre-end warm-up never triggers and the clip runs to
    // YouTube's replay screen. Re-cap once the real duration is known.
    if (!durCapped) {
      try {
        var rd = frontLayer.player.getDuration();
        if (rd > 0 && rd < 99990) {
          segs.forEach(function(s) { if (s.dur > rd) s.dur = Math.max(1, rd - s.start); });
          durCapped = true;
        }
      } catch (_) {}
    }

    // Phase 1 — reveal the very first front once its startup chrome has burned
    // off hidden, dissolving the poster out.
    if (!initRevealed) {
      if (warmReady(initWarm)) {
        requestAnimationFrame(function() {
          if (killed) return;
          frontLayer.wrap.style.opacity = '1';
          poster.style.opacity = '0';
        });
        setTimeout(function() { try { if (poster.parentNode) poster.remove(); } catch (_) {} }, FADE_MS + 250);
        initRevealed = true;
      }
      return;   // hold the swap logic until the first front is showing
    }

    // Phase 2 — every segment boundary (loop-around AND multi-segment hops) is a
    // swap: pre-warm the hidden back ~PREROLL before the front segment ends, then
    // reveal it once it's clean and has reached its segment start.
    if (!backLayer.ready) return;
    var t;
    try { t = frontLayer.player.getCurrentTime(); } catch (_) { return; }
    var seg = segs[frontSeg];
    var segEnd = seg.start + seg.dur;
    var nextSeg = segs[(frontSeg + 1) % segs.length];

    // (dev0673) The lead time comes out of the CURRENT segment but is sized by
    // the NEXT one, since that is the layer being warmed. Also capped at ~80% of
    // the current segment so a long next-warm can't be due before the current
    // segment has shown anything (6s current → 27s next: warm at 4.8s in, not at
    // once). Segments shorter than the lead simply warm from their own start.
    var lead = Math.min(prerollFor(nextSeg), Math.max(0.4, seg.dur * 0.8));
    if (!backWarm && t >= segEnd - lead) backWarm = beginWarm(backLayer, nextSeg);
    if (backWarm && warmReady(backWarm)) doSwap();
  }, 150);
  window.seeLearnVideoTimers[cellId] = loopTimer;
};

window.mountVimeoClip = async function(hostEl, url, startSec, dur, isMuted, customSeekTo, segsArg) {
  if (!hostEl) return;
  await loadVimeoApiOnce();
  var cellId = hostEl.id;
  stopCellVideoLoop(cellId);
  hostEl.innerHTML = '';

  var segs = Array.isArray(segsArg) ? segsArg
    : [{ start: Number(startSec), dur: Number(dur) }];
  var segIdx = 0;

  var div = document.createElement('div');
  div.style.cssText = 'width:100%;height:100%;position:absolute;top:0;left:0;pointer-events:none;';
  hostEl.appendChild(div);

  var player = new Vimeo.Player(div, {
    url: window.normalizeVimeoUrl(url), autoplay: true, muted: isMuted, controls: false,
    loop: false, autopause: false, transparent: false, background: false
  });

  // (dev1298) ONE seek at a time. A Vimeo seek takes a while to land, and until
  // it does getCurrentTime still answers the OLD time (past the segment end), so
  // the 100 ms timer used to send a fresh seek + play every tick. Each one
  // restarted the player's buffering: cells stalled at every loop-around, and a
  // row with several segments skipped ahead through them. Now the timer waits
  // for the seek to resolve, and play() is sent once, after it. The 4 s
  // watchdog is there so a dropped Promise can't wedge the loop.
  var seekAt = 0;
  function seekBusy() { return seekAt !== 0 && (Date.now() - seekAt) < 4000; }
  function jumpTo(t) {
    seekAt = Date.now();
    var done = function() {
      seekAt = 0;
      if (!player._salPaused && !window.autoPauseGrid) player.play().catch(function(){});
    };
    try { player.setCurrentTime(t).then(done, done); } catch (e) { done(); }
  }

  player.ready().then(function() {
    var iframe = div.querySelector('iframe');
    if (iframe) { iframe.style.width = '100%'; iframe.style.height = '100%'; }
    if (isMuted) player.setVolume(0); else player.setVolume(1);
    var seekTo = customSeekTo !== undefined ? Number(customSeekTo) : segs[0].start;
    jumpTo(seekTo);
    // (dev0531) Cap an open-ended "0 99999" segment to the REAL duration so a
    // no-VidRange Vimeo LOOPS at its true end — mirrors the YouTube (line ~323)
    // and direct-video (~600) mounts. Without it the segment timer's upper bound
    // (99999) never triggers and, with loop:false, the clip plays ONCE then
    // freezes — which is why CoralMorphologic17's big 1L Vimeo cell "stopped
    // playing" (the grid's "Vimeo 'ended' loops back" note never held for Vimeo).
    // getDuration is async on Vimeo, so cap when it resolves.
    player.getDuration().then(function(realDur) {
      if (realDur > 0 && realDur < 99990) {
        segs.forEach(function(s) { if (s.dur > realDur) s.dur = Math.max(1, realDur - s.start); });
      }
    }).catch(function(){});
    // (dev0350) Autopause only when explicitly requested — match the YouTube and
    // direct-video mounts (which gate on a TRUTHY autoPauseGrid). This used
    // `!== false`, so Vimeo cells PAUSED by default in G while YT/mp4 played.
    if (window.autoPauseGrid) {
      setTimeout(function() { player.pause().catch(function(){}); }, 100);
    }
    window.seeLearnVideoTimers[cellId] = setInterval(function() {
      if (player._salPaused) return;   // (dev0335) Space pause-all holds Vimeo cells
      player.getCurrentTime().then(function(t) {
        var seg = segs[segIdx];
        // UPPER-BOUND ONLY — no lower-bound snap (prevents "goes to beginning" on scrub)
        if (!seekBusy() && t >= seg.start + seg.dur - 0.2) {
          segIdx = (segIdx + 1) % segs.length;
          jumpTo(segs[segIdx].start);
        }
      }).catch(function() {});
    }, 100);
  });

  player.on('ended', function() {
    if (seekBusy()) return;
    segIdx = (segIdx + 1) % segs.length;
    jumpTo(segs[segIdx].start);
  });

  window.seeLearnVideoPlayers[cellId] = player;
};

// Grid-cell mount for direct video files (self-hosted .mp4/.webm/etc).
// Mirrors mountYouTubeClip/mountVimeoClip semantics: muted segment loop,
// autoPauseGrid respect, persists player+timer for stop/cleanup.
//
// CORS: if served from a different origin than the page, the bucket must
// send Access-Control-Allow-Origin (R2: configure CORS Policy on the
// bucket — e.g. AllowedOrigins ["https://sealifeandmore.com"]).
// Accept-Ranges:bytes is also required for scrubbing/seeking.
window.mountDirectVideoClip = function(hostEl, url, startSec, dur, isMuted, customSeekTo, segsArg) {
  if (!hostEl) return;
  var cellId = hostEl.id;
  stopCellVideoLoop(cellId);
  hostEl.innerHTML = '';

  var segs = Array.isArray(segsArg) ? segsArg
    : [{ start: Number(startSec), dur: Number(dur) }];
  var segIdx = 0;

  var vid = document.createElement('video');
  vid.src = url;
  vid.muted = !!isMuted;
  vid.playsInline = true;
  vid.setAttribute('playsinline', '');
  vid.setAttribute('webkit-playsinline', '');
  vid.autoplay = true;
  vid.preload = 'auto';
  vid.style.cssText = 'width:100%;height:100%;object-fit:contain;background:#000;pointer-events:none;';
  hostEl.appendChild(vid);

  var initSeek = customSeekTo !== undefined ? Number(customSeekTo) : segs[0].start;

  vid.addEventListener('loadedmetadata', function() {
    // Cap 99999 segs to real duration so "0 99999" loops at real end
    if (vid.duration > 0 && vid.duration < 99990) {
      segs.forEach(function(s) {
        if (s.dur > vid.duration) s.dur = Math.max(1, vid.duration - s.start);
      });
    }
    try { vid.currentTime = initSeek; } catch(e) {}
    var playPromise = vid.play();
    if (playPromise && playPromise.catch) playPromise.catch(function(){});

    if (window.autoPauseGrid) {
      setTimeout(function() { try { vid.pause(); } catch(e) {} }, 300);
    }
  });

  window.seeLearnVideoTimers[cellId] = setInterval(function() {
    try {
      // (dev0971) ENDED counts as the end of the segment. At a fast lead rate
      // (8x covers 0.8s of video between ticks) the clip can run off the end
      // of the file between two checks, and an ended <video> is paused — so
      // the old early return froze the cell on its last frame for good.
      if (vid.paused && !vid.ended && !window.autoPauseGrid) return;
      var t = vid.currentTime;
      var seg = segs[segIdx];
      if (vid.ended || t >= seg.start + seg.dur - 0.2) {
        segIdx = (segIdx + 1) % segs.length;
        vid.currentTime = segs[segIdx].start;
        if (!window.autoPauseGrid) vid.play().catch(function(){});
      }
    } catch(e) {}
  }, 100);

  // Wrap element as a player-like object so stopCellVideoLoop/destroy works
  window.seeLearnVideoPlayers[cellId] = {
    isDirectVideo: true,
    el: vid,
    destroy: function() { try { vid.pause(); vid.removeAttribute('src'); vid.load(); } catch(e) {} },
    pauseVideo: function() { try { vid.pause(); } catch(e) {} },
    playVideo:  function() { try { vid.play().catch(function(){}); } catch(e) {} }
  };
};

window.cleanupAllVideos = function() {
  for (var cid in window.seeLearnVideoTimers) clearInterval(window.seeLearnVideoTimers[cid]);
  window.seeLearnVideoTimers  = {};
  window.seeLearnVideoPlayers = {};
};

// (dev0413/dev0414) Play a saved "steps" window in a grid cell. Replaces the
// cell's looping native playback with frame-stepped seeking over [s .. s+d]
// frames at rate x (one frame every x seconds), forward-looping. row.steps is
// "x,s,d" (x = secs/frame, s = start frame, d = duration in frames; 1 frame =
// 1/30 s). Silent no-op if steps don't parse.
//
// (dev0414) Seeks through WHATEVER frame-seek API the cell's player exposes —
// the same set the V floating step control uses, so YT/Vimeo cells step too
// (the dev0413 version wrongly required a disk <video>.el and silently bailed
// on exactly those): disk → el.currentTime, YouTube → seekTo(t,true), Vimeo →
// setCurrentTime(t). The buffered-YT controller (Ctrl+B) and the Instagram stub
// expose no seek → silent no-op. The `seeking` skip only applies to disk (only
// <video> has it) and keeps the rate honest at fast x: assigning currentTime
// mid-seek aborts the in-flight seek so the frame would never render.
window.gridPlaySteps = function(cellStr, row) {
  if (!row || !row.steps) return;
  var parts = String(row.steps).split(',');
  var x = parseFloat(parts[0]), s = parseInt(parts[1], 10), d = parseInt(parts[2], 10);
  if (!isFinite(x) || !isFinite(s) || !isFinite(d) || d < 0 || x < 0) return;  // (dev0555) d=0 / x=0 = saved freeze-frame at s

  var cellId = 'grid-vid-' + cellStr;
  var player = (window.seeLearnVideoPlayers || {})[cellId];
  if (!player) return;

  // Pick the frame-seek path (mirrors V's seekAbs) plus a "busy" predicate the
  // tick checks so it NEVER issues a new seek before the prior one has landed.
  // Without that throttle the interval floods the player with seeks faster than
  // it can decode/render:
  //   • disk → <video>.seeking is the native signal.
  //   • Vimeo → setCurrentTime returns a Promise; we treat the seek as in-flight
  //     until it resolves. (dev0420) THIS is the fix for Vimeo in-cell stepping
  //     pegging the CPU / fan and "hanging" in Gu — queued seeks were aborting
  //     each other so frames never rendered. 2s watchdog so a dropped Promise
  //     can't wedge the loop.
  //   • YouTube → seekTo is fire-and-forget (no readiness signal), unchanged.
  var seek, busy;
  if (player.el) {
    seek = function(t){ try { player.el.currentTime = t; } catch (e) {} };
    busy = function(){ return !!player.el.seeking; };
  } else if (typeof player.seekTo === 'function') {              // YouTube
    seek = function(t){ try { player.seekTo(t, true); } catch (e) {} };
    busy = function(){ return false; };
  } else if (typeof player.setCurrentTime === 'function') {      // Vimeo
    var vimeoPending = 0;                                        // ms timestamp of in-flight seek; 0 = idle
    seek = function(t){
      vimeoPending = Date.now();
      var clr = function(){ vimeoPending = 0; };
      try { var pr = player.setCurrentTime(t); if (pr && typeof pr.then === 'function') pr.then(clr, clr); else clr(); }
      catch (e) { clr(); }
    };
    busy = function(){ return vimeoPending !== 0 && (Date.now() - vimeoPending) < 2000; };
  } else return;                                                 // buffered controller / IG stub → silent no-op

  var FRAME = 1 / 30;
  window.seeLearnVideoTimers = window.seeLearnVideoTimers || {};
  if (window.seeLearnVideoTimers[cellId]) {     // take over the cell's segment loop
    clearInterval(window.seeLearnVideoTimers[cellId]);
    delete window.seeLearnVideoTimers[cellId];
  }
  // Stop native playback so our seeks own the frame (the V fsb pauses before it
  // steps too). Flag paused so Space/pause-all and any stray loop bail out.
  player._gridPaused = true; player._salPaused = true;
  try {
    if (player.el)                                  player.el.pause();
    else if (typeof player.pauseVideo === 'function') player.pauseVideo();
    else if (typeof player.pause === 'function')      player.pause();
  } catch (e) {}

  var interval = Math.max(16, Math.round(x * 1000));
  var pos = 0;
  seek((s + 0.5) * FRAME);   // (dev1073) mid-frame, as V's step panel parks
  // (dev0556) x=0 or d=0 = a saved FREEZE-FRAME (made by wheeling the V step
  // panel's rate or d box down to 0 before Save): hold frame s, no loop.
  if (x === 0 || d === 0) return;
  window.seeLearnVideoTimers[cellId] = setInterval(function() {
    if (busy()) return;                          // let the prior seek land first (disk/Vimeo)
    pos = (pos >= d) ? 0 : pos + 1;              // forward loop: s … s+d … restart at s
    seek((s + pos + 0.5) * FRAME);
  }, interval);
};

// (dev0419) "Play steps All" — convert EVERY mounted grid cell that has saved
// steps to in-cell frame-step playback at once (gridPlaySteps on each).
// (dev0738) No longer on the Gu long-press menu — acting on every mounted cell
// is not what a press on ONE cell should mean, and the menu needed the room.
// Still exported, so a hotkey or dev path can call it. In-cell for ALL link
// types — only one V
// exists, so YouTube can't route through V here the way single "Play steps"
// does; it steps in its own cell instead. Cells with no steps or no steppable
// player are silently skipped. Returns how many cells were converted.
window.gridPlayStepsAll = function() {
  var players = window.seeLearnVideoPlayers || {};
  var n = 0;
  for (var cellId in players) {
    if (cellId.indexOf('grid-vid-') !== 0) continue;
    var cellStr = cellId.slice('grid-vid-'.length);
    var row = (typeof getRowByCellForGrid === 'function') ? getRowByCellForGrid(cellStr)
            : (typeof getRowByCell === 'function')        ? getRowByCell(cellStr)
            : null;
    if (!row || !row.steps) continue;
    try { window.gridPlaySteps(cellStr, row); n++; } catch (e) {}
  }
  if (typeof toast === 'function')
    toast(n ? ('▶ Step-playing ' + n + ' cell' + (n === 1 ? '' : 's'))
            : 'No playing cells have saved steps.', 1800);
  return n;
};

// (dev0565) Canonical step-clip filename for a row's saved steps:
// "<VidTitle>.<x_s_d>.mp4" (e.g. "Sheephead Eats Urchin.0.10_2389_95.mp4"),
// living in the gitignored local steps/ folder. SINGLE SOURCE OF TRUTH — used
// by BOTH the V step-panel Save grab (vp.js grabStepFrames) and the G
// step-frame display/on-demand grab (grid.js gridToggleStepFrames), so the
// name the proxy writes is byte-identical to the src the grid requests. The
// proxy VALIDATES this name but never transforms it. Printable-ASCII only
// (emoji/unicode in titles stripped — safest over HTTP), Windows-illegal
// chars removed, title capped at 80; no title → "uid-<UID>".
window.stepClipName = function(row) {
  if (!row || !row.steps) return '';
  const title = String(row.VidTitle || '')
    .replace(/[^\x20-\x7E]/g, '')          // non-ASCII (emoji etc.)
    .replace(/[\\/:*?"<>|]/g, '')          // Windows-illegal
    .replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '');
  const base = title || ('uid-' + String(row.UID != null ? row.UID : 'x'));
  return base + '.' + String(row.steps).trim().replace(/,/g, '_') + '.mp4';
};

// (dev1130) ── SINGLEFRAME: a video row shown as ONE frame ────────────────────
// The signal is the VidRange itself (dev1132): a segment whose start and end
// are the same frame, i.e. duration 0 ("96.25 0"). E's "▣ SingleFrame" button
// under the VidRange value makes the active segment one. G, V and the slideshow
// then show that frame with the player frozen on it (mountVideoFreeze below):
// no YouTube centre play button, no pause wall. (dev1134) The player itself is
// the still, locally and on the live site. dev1130-1133 grabbed a jpg through
// the proxy instead; that was dropped because a grab took far too long.
// The frame time of a SingleFrame row (its first zero-length segment), or null.
window.salSingleFrameT = function(row) {
  const segs = row ? window.parseVideoAsset(row.VidRange) : null;
  const seg = segs && segs.find(function(s) { return s.dur === 0; });
  return (seg && isFinite(seg.start) && seg.start >= 0) ? seg.start : null;
};

// (dev1135) ── SingleFrame's 'j' row (localhost) ────────────────────────────
// E's SingleFrame click also files the frame as a NEW row through the local
// proxy (proxy.js /frame/single has the details; the work runs in the
// background and /frame/single-wait reports the end): ltype 'j', link = the
// video, VidRange = that one frame ("t 0", so it is a SingleFrame row itself),
// ftext = the proxy's local reference, title/names/tags copied. Like a 'w' row
// it is published without its ftext, and slam.com's Search skips it (boot.js
// _smPlayable). One row per frame per video. A failure goes on the proxy's
// to-do list; with the proxy down, the request waits in this browser
// (SAL_SINGLE_PENDING) and is handed over next time.
var SAL_SINGLE_PENDING = 'sal-single-pending';
window.salKeepSingleFrame = function(row, t) {
  if (!row || !row.link || !window._salIsLocalHost || !window._salIsLocalHost()) return;
  var base = (typeof PROXY_BASE !== 'undefined') ? PROXY_BASE : 'http://127.0.0.1:8081';
  var req = { url: row.link, t: t, title: row.VidTitle || row.n1 || '',
              srcUid: String(row.UID == null ? '' : row.UID) };
  var post = function(what, body) {
    return fetch(base + '/frame/' + what, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }).then(function(r) {
      return r.json().catch(function() { return {}; }).then(function(j) { j._status = r.status; return j; });
    });
  };
  var readHeld = function() {
    try { return JSON.parse(localStorage.getItem(SAL_SINGLE_PENDING) || '[]') || []; } catch (_) { return []; }
  };
  var hold = function(why) {
    var q = readHeld();
    q.push(req);
    try { localStorage.setItem(SAL_SINGLE_PENDING, JSON.stringify(q.slice(-200))); } catch (_) {}
    if (window.toast) window.toast('▣ Frame not kept: ' + why, 2500);
  };
  post('single', req).then(function(j) {
    if (!j.ok) {
      if (/unknown frame action/.test(String(j.error))) hold('restart node proxy.js (dev1135)');
      else if (window.toast) window.toast('▣ Frame not kept: ' + (j.error || 'HTTP ' + j._status), 2500);
      return;
    }
    var held = readHeld();
    if (held.length) {
      post('single-todo', { items: held }).then(function(r) {
        if (r.ok) { try { localStorage.removeItem(SAL_SINGLE_PENDING); } catch (_) {} }
      }, function() {});
    }
    _salSingleRow(row, t, j.path);
    post('single-wait', { job: j.job }).then(function(r) {
      if (!window.toast) return;
      if (r.ok) window.toast('▣ Frame kept', 1000);
      else window.toast('▣ Frame → ToDo', 1500);
    }, function() {});
  }, function() { hold('proxy not running'); });
};

// The 'j' row for a kept frame — or the one already filed for that jpg.
function _salSingleRow(src, t, diskPath) {
  if (typeof data === 'undefined' || !Array.isArray(data) || !diskPath) return null;
  var have = data.find(function(r) { return r && r.ltype === 'j' && r.ftext === diskPath; });
  if (have) return have;
  var now = (typeof isoNow === 'function') ? isoNow()
    : new Date().toISOString().slice(0, 19).replace('T', ' ');
  var yt = window.getYouTubeId ? window.getYouTubeId(src.link) : '';
  var row = {
    UID: (typeof nextUID === 'function') ? nextUID() : '',
    link: yt ? 'https://youtu.be/' + yt : src.link,
    VidRange: window.serializeSegments([{ start: t, dur: 0 }]),
    ftext: diskPath,
    show: '1',
    ltype: 'j',
    VidTitle: src.VidTitle || '',
    VidAuthor: src.VidAuthor || '',
    n1: src.n1 || '',
    n2: src.n2 || '',
    Mode: src.Mode || '',          // a frame has its video's shape
    tags: Array.isArray(src.tags) ? src.tags.slice() : [],
    comment: 'Frame ' + t + 's of UID ' + src.UID,
    DateAdded: now,
    DateModified: now
  };
  data.push(row);
  try { if (typeof save === 'function') save(); } catch (_) {}
  try {
    if (typeof buildSort === 'function') buildSort();
    if (typeof render === 'function') render();
  } catch (_) {}
  return row;
}

// (dev1131) ── The player IS the still ──────────────────────────────────────
// A SingleFrame row freezes its own player on the frame. Measured 2026-10-25 on
// UID 5:
//  • pauseVideo() paints YouTube's ▶, title bar, share and "More videos".
//    seekTo(t, false) — YouTube's SCRUB seek — doesn't: ~10 ms later the player
//    is PAUSED on exactly t with none of it, holds there, and stays clean when
//    the cell is shrunk afterwards.
//  • …provided it has PLAYED about 4 s first. YouTube's start-up title bar fades
//    after 3.3–4.2 s of play; freeze before that and it stays for good. A scrub
//    seek in the first moments of play is ignored outright (it plays on and
//    stalls a second later on the wrong frame). Real time, not video time.
// So: play muted from a few seconds before t with the picture invisible, and
// once it has played SAL_FREEZE_MIN_MS and reached t, scrub to t, check it
// landed, reveal.
// (dev1475) Quicker to appear. The lead-in starts 4 s before t, not 5: the wait
// used to be the 5-6 s it took to REACH t, now it is SAL_FREEZE_MIN_MS (when t
// comes up first, the scrub goes back the fraction of a second it ran past).
// The landing is looked for from 150 ms on, not once at 300 ms, and the fade-in
// is 0.2 s. A video about to END inside the wait (a frame in its last moments)
// is wound back a second and a half instead of being left to end.
// Direct video files need none of this: a <video> with no controls, parked on
// t, has no button to hide. Vimeo isn't handled (returns false: plays as usual).
// The host is registered under its id as a stand-in player whose play/pause do
// nothing (_salFrozen), so G's tap, Space and cleanup paths find a player but
// can't unfreeze it. opts.onReady fires once the frame is showing, and the host
// gets data-sf-frozen. Returns true when it took the row.
window.SAL_FREEZE_MIN_MS = 4500;
window.mountVideoFreeze = function(hostEl, url, t, opts) {
  if (!hostEl || !hostEl.id || !(t >= 0)) return false;
  if (window.isYouTubeLink(url) && getYouTubeId(url)) { _mountYouTubeFreeze(hostEl, url, t, opts || {}); return true; }
  if (window.isDirectVideoLink && window.isDirectVideoLink(url)) { _mountDirectFreeze(hostEl, url, t, opts || {}); return true; }
  return false;
};

function _salFrozenStandIn(t, destroy) {
  var nop = function() {};
  return {
    _salFrozen: true, _gridPaused: true, _salPaused: true,
    getPlayerState: function() { return 2; },
    getCurrentTime: function() { return t; },
    playVideo: nop, pauseVideo: nop, play: nop, pause: nop, seekTo: nop, mute: nop, unMute: nop,
    destroy: destroy
  };
}

function _salFreezeShown(hostEl, opts) {
  hostEl.dataset.sfFrozen = '1';
  if (opts.onReady) { try { opts.onReady(); } catch (_) {} }
}

async function _mountYouTubeFreeze(hostEl, url, t, opts) {
  await loadYouTubeApiOnce();
  var cellId = hostEl.id;
  stopCellVideoLoop(cellId);
  hostEl.innerHTML = '';
  delete hostEl.dataset.sfFrozen;
  // (dev1476) A player already warmed up for this frame is taken over as it is;
  // otherwise one starts here and its wait is in view, as before.
  var c = _salWarmTake(hostEl, url, t) || _salFreezeStart(hostEl, cellId, url, t);
  var show = function() {
    c.layer.style.opacity = '1';
    _salFreezeShown(hostEl, opts);
  };
  c.onGone = function() { window.stopCellVideoLoop(cellId); };
  window.seeLearnVideoPlayers[cellId] = _salFrozenStandIn(t, function() { c.destroy(); });
  if (c.done) show(); else c.onDone = show;
}

// (dev1476) ── The wait, done before the frame is looked at ─────────────────
// YouTube's start-up phase cannot be shortened. Measured 2026-12-28: a stop
// before about 4 s of play paints the centre play arrow, the title bar and
// "More videos" for good, whatever the player is told; a taller, clipped player
// hides the title bar but never the arrow. So the wait is moved instead.
// salWarmFreezeSet([[url, t], ...]) starts the frames that are coming up in a
// holder behind the page, full size and unseen. When mountVideoFreeze is then
// asked for one of them it takes the warm player over (_salWarmTake):
// Element.moveBefore moves an iframe without reloading it, so the frame shows
// at once, or as soon as what is left of its wait is over. Each call says what
// is wanted NOW: warm players no longer on the list are closed, and an empty
// list closes them all. Where moveBefore is missing (Safari) nothing is warmed
// and a frame mounts as before. The caller is the slideshow (slideshow.js
// _slideshowWarmAhead).
var _salWarm = [];          // { key, ctrl }, oldest first
var _salWarmGen = 0, _salWarmSeq = 0;
var SAL_WARM_MAX = 2;

function _salFreezeKey(url, t) {
  var id = (window.isYouTubeLink(url) && getYouTubeId(url)) || '';
  return (id && t >= 0) ? id + '@' + Math.round(t * 1000) : '';
}

function _salWarmHolder() {
  var h = document.getElementById('sal-sf-warm');
  if (!h) {
    h = document.createElement('div');
    h.id = 'sal-sf-warm';
    h.style.cssText = 'position:fixed;inset:0;z-index:-1;opacity:0;pointer-events:none;overflow:hidden;';
    document.body.appendChild(h);
  }
  return h;
}

window.salWarmFreezeSet = function(want) {
  if (typeof Element === 'undefined' || typeof Element.prototype.moveBefore !== 'function') return;
  var gen = ++_salWarmGen;
  var need = {}, order = [];
  (want || []).forEach(function(p) {
    var k = _salFreezeKey(p[0], p[1]);
    if (!k) return;
    if (!need[k]) { need[k] = { n: 0, url: p[0], t: p[1] }; order.push(k); }
    need[k].n++;
  });
  if (!order.length && !_salWarm.length) return;
  loadYouTubeApiOnce().then(function() {
    if (gen !== _salWarmGen) return;   // a later call has taken over
    var have = {};
    for (var i = 0; i < _salWarm.length; i++) {
      var w = _salWarm[i], k = w.key;
      have[k] = (have[k] || 0) + 1;
      if (w.ctrl.dead || have[k] > (need[k] ? need[k].n : 0)) {
        _salWarm.splice(i--, 1);
        have[k]--;
        w.ctrl.destroy();
      }
    }
    order.forEach(function(k) {
      for (var m = need[k].n - (have[k] || 0); m > 0 && _salWarm.length < SAL_WARM_MAX; m--) {
        _salWarm.push({
          key: k,
          ctrl: _salFreezeStart(_salWarmHolder(), 'warm' + (++_salWarmSeq), need[k].url, need[k].t)
        });
      }
    });
  });
};

// A warm player for this video and frame, moved into hostEl. Null when there is
// none, or when it cannot be moved without a reload.
function _salWarmTake(hostEl, url, t) {
  if (typeof hostEl.moveBefore !== 'function' || !hostEl.isConnected) return null;
  var key = _salFreezeKey(url, t);
  for (var i = 0; key && i < _salWarm.length; i++) {
    var w = _salWarm[i];
    if (w.key !== key) continue;
    _salWarm.splice(i--, 1);
    if (w.ctrl.dead) continue;
    try { hostEl.moveBefore(w.ctrl.layer, null); } catch (_) { w.ctrl.destroy(); return null; }
    return w.ctrl;
  }
  return null;
}

// Starts the hidden player for frame t of a YouTube video inside parentEl and
// runs its wait. Returns its controller: .layer (the element to show), .done
// (the frame is on it), .onDone (called once, when it gets there), .onGone
// (called if the layer has left the page), .destroy().
function _salFreezeStart(parentEl, tag, url, t) {
  // Invisible while it warms up, but full size and in the page: YouTube won't
  // start a player that is hidden or rendered small (see the tile-spinner note).
  var layer = document.createElement('div');
  layer.style.cssText = 'position:absolute;inset:0;opacity:0;transition:opacity .2s;pointer-events:none;';
  var div = document.createElement('div');
  div.id = 'ytf_' + String(tag).replace(/[^a-zA-Z0-9_-]/g, '_');
  div.style.cssText = 'width:100%;height:100%;pointer-events:none;';
  layer.appendChild(div);
  parentEl.appendChild(layer);

  var c = { layer: layer, done: false, dead: false, onDone: null, onGone: null };
  var _ytHost = ((typeof window.getSetting === 'function') && window.getSetting('ytPrivacy') === 'nocookie')
    ? 'https://www.youtube-nocookie.com' : 'https://www.youtube.com';
  var timer = null, playingSince = 0, checkAt = 0, checkEnd = 0, misses = 0, rewoundAt = 0;
  var deadline = Date.now() + 25000;
  var player = new YT.Player(div.id, {
    videoId: getYouTubeId(url),
    host: _ytHost,
    playerVars: {
      autoplay: 1, controls: 0, disablekb: 1, fs: 0, rel: 0, playsinline: 1,
      start: Math.max(0, Math.floor(t) - 4),   // (dev1475) was - 5
      iv_load_policy: 3, cc_load_policy: 0,
      origin: window.location.origin || window.location.hostname || 'localhost'
    },
    events: {
      onReady: function(e) { e.target.mute(); e.target.playVideo(); },
      onStateChange: function(e) {
        if (e.data !== 1 || playingSince) return;
        playingSince = Date.now();
        // The still shouldn't carry subtitles. Best effort: the captions module
        // only exists once playback starts.
        try { e.target.unloadModule('captions'); } catch (_) {}
        try { e.target.unloadModule('cc'); } catch (_) {}
      }
    }
  });
  function finish() {
    if (c.done) return;
    c.done = true;
    clearInterval(timer);
    if (c.onDone) { try { c.onDone(); } catch (_) {} }
  }
  c.destroy = function() {
    c.dead = true;
    c.done = true;
    clearInterval(timer);
    try { player.destroy(); } catch (_) {}
    try { layer.remove(); } catch (_) {}
  };
  timer = setInterval(function() {
    if (c.done) return;
    if (!layer.isConnected) { if (c.onGone) c.onGone(); else c.destroy(); return; }
    var st, ct;
    try { st = player.getPlayerState(); ct = player.getCurrentTime(); } catch (_) { return; }
    var now = Date.now();
    if (now > deadline) { finish(); return; }   // best effort beats a black cell
    if (checkAt) {
      if (now < checkAt) return;
      if (st === 2 && Math.abs(ct - t) < 0.05) { finish(); return; }
      if (now < checkEnd) return;   // (dev1475) not landed yet: look again next tick
      checkAt = 0;
      // Missed (still playing): let it run on and scrub again. Three strikes
      // and whatever is showing is shown.
      if (++misses >= 3) { finish(); return; }
      return;
    }
    if (st !== 1 || !playingSince) return;
    if (now - playingSince < window.SAL_FREEZE_MIN_MS) {
      // (dev1475) Too early to freeze. Don't let the video run out meanwhile:
      // an ended player shows YouTube's wall of other videos.
      if (now - rewoundAt > 1000) {
        var dur = 0;
        try { dur = player.getDuration() || 0; } catch (_) {}
        if (dur > 0 && ct > dur - 0.35) {
          rewoundAt = now;
          try { player.seekTo(Math.max(0, t - 1.5), true); } catch (_) {}
        }
      }
      return;
    }
    if (ct < t) return;
    try { player.seekTo(t, false); } catch (_) {}
    checkAt = now + 150;
    checkEnd = now + 450;
  }, 50);
  return c;
}

function _mountDirectFreeze(hostEl, url, t, opts) {
  var cellId = hostEl.id;
  stopCellVideoLoop(cellId);
  hostEl.innerHTML = '';
  delete hostEl.dataset.sfFrozen;
  var vid = document.createElement('video');
  vid.muted = true;
  vid.playsInline = true;
  vid.setAttribute('playsinline', '');
  vid.preload = 'auto';
  vid.style.cssText = 'width:100%;height:100%;object-fit:contain;background:#000;pointer-events:none;';
  if (window.salLockDownVideo) window.salLockDownVideo(vid);
  vid.addEventListener('loadedmetadata', function() {
    try { vid.currentTime = t; } catch (_) {}
  }, { once: true });
  vid.addEventListener('seeked', function() { _salFreezeShown(hostEl, opts); }, { once: true });
  vid.src = url;
  hostEl.appendChild(vid);
  window.seeLearnVideoPlayers[cellId] = _salFrozenStandIn(t, function() {
    try { vid.removeAttribute('src'); vid.load(); } catch (_) {}
  });
}

// (dev0416) Route G "Play steps" by link type. Vimeo and direct-link cells step
// in place (gridPlaySteps above). YouTube cells open V instead and play in at
// normal speed from 4s before `s`, then drop the fsc at `s` (_vpPlayStepsInV) —
// a paused in-cell YT iframe shows YouTube's own centre play button, so YT must
// step in V. row.steps = "x,s,d"; no/!parse steps → silent no-op.
window._gridPlayStepsRoute = function(cellStr, row) {
  if (!row || !row.steps) return;
  if (window.isYouTubeLink && window.isYouTubeLink(row.link)) {
    if (typeof window._vpPlayStepsInV === 'function') window._vpPlayStepsInV(row);
  } else if (typeof window.gridPlaySteps === 'function') {
    window.gridPlaySteps(cellStr, row);
  }
};

// ─── VIDEO EDITOR (multi-segment) ────────────────────────────────────────────
window.openVideoEditor = function(it) {
  window._lastVideoShown = it;  // remember for EE/VV/floating buttons
  var rawSegs = window.parseVideoAsset(it.VidRange);
  // Load VidComment labels (comma-delimited, one per segment)
  var rawComments = (it.VidComment || '').split(',').map(function(s) { return s.trim(); });
  // No VidRange → start with no segments; Ctrl+click on video or timeline to define first segment
  var hasSegments = !!rawSegs;
  var segs = rawSegs ? rawSegs.map(function(s, i) {
    return { start: s.start, dur: s.dur, comment: rawComments[i] || '' };
  }) : [];
  var activeSegIdx = 0;
  var currentMute  = it.Mute !== '0';
  var totalVideoDur = null;   // filled once player reports duration

  function onTotalDurKnown(d) {
    if (!d || totalVideoDur === d) return;
    totalVideoDur = d;
    renderTimeline(); updateStats();
    // Persist vidLength to the row immediately (don't wait for Save)
    var m = Math.floor(d / 60), s = Math.round(d % 60);
    var durStr = m + ':' + (s < 10 ? '0' : '') + s;
    it.vidLength = durStr;
    if (linksData) {
      var idx2 = linksData.indexOf(it);
      if (idx2 === -1) idx2 = linksData.findIndex(function(r) { return r.link === it.link && r.cell === it.cell; });
      if (idx2 !== -1) linksData[idx2].vidLength = durStr;
    }
    if (window.saveData) window.saveData(true);
  }

  var overlay = document.createElement('div');
  overlay.id  = 'video-editor-overlay';
  if (window.menuWrap) window.menuWrap.style.display = 'none';  // hide HM in editor
  overlay.setAttribute('tabindex', '-1');
  // (zip0184) Ev fills the viewport left of the A panel (right:340px).
  overlay.style.cssText = 'position:fixed;z-index:99999;left:0;top:0;right:340px;bottom:0;'
    + 'background:#1a1a1a;border-right:2px solid #8ef;display:flex;flex-direction:column;'
    + 'box-shadow:0 10px 40px rgba(0,0,0,0.9);font-family:sans-serif;color:#fff;'
    + 'overflow:hidden;outline:none;';

  overlay.innerHTML = '<style>'
    + '.v2btn{min-width:38px;height:34px;font-size:12px;font-weight:bold;'
    + 'background:#2a2a2a;border:1px solid #555;color:#ddd;cursor:pointer;'
    + 'border-radius:4px;display:inline-flex;align-items:center;justify-content:center;'
    + 'user-select:none;padding:0 6px;}'
    + '.v2btn:hover{background:#3a3a3a;border-color:#8ef;color:#fff;}'
    + '.v2btn:active{background:#8ef;color:#000;}'
    + '.v2num{width:72px;text-align:center;font-size:15px;font-weight:bold;'
    + 'background:#111;color:#fff;border:1px solid #555;border-radius:4px;padding:5px;}'
    + '.v2num::-webkit-inner-spin-button,.v2num::-webkit-outer-spin-button{-webkit-appearance:none;}'
    + '.v2num{-moz-appearance:textfield;}'
    + '.v2segbtn{padding:5px 12px;border-radius:4px;border:1px solid #555;'
    + 'background:#2a2a2a;color:#ccc;cursor:pointer;font-size:13px;}'
    + '.v2segbtn.active{border-color:#8ef;background:#0a1a2a;color:#8ef;font-weight:bold;}'
    + '</style>'
    // Hidden Muted state input (preserved for save logic; not shown)
    + '<input type="checkbox" id="v2mute" style="display:none;"' + (currentMute?' checked':'') + '>'
    + '<div style="display:flex;flex:1;overflow:hidden;">'
    // ── Video + timeline column ──
    + '<div style="flex:1;display:flex;flex-direction:column;background:#000;min-width:0;">'
    + '<div id="v2host" style="flex:1;position:relative;pointer-events:auto;overflow:hidden;cursor:pointer;"></div>'
    + '<div style="flex-shrink:0;padding:10px 14px;background:#111;border-top:1px solid #333;">'
    + '<div style="font-size:12px;color:#666;margin-bottom:5px;">'
    + '<span id="v2segcount" style="color:#aef;"></span>'
    + '&nbsp; <span id="v2clipstotal" style="color:#aef;"></span>'
    + '&nbsp; <span id="v2videototal" style="color:#8a8;"></span>'
    + '&nbsp; &nbsp; <span style="color:#555;">Ctrl+click video = add segment &nbsp;|&nbsp; '
    + 'Click timeline = seek &nbsp;|&nbsp; Wheel on Start/Duration = &plusmn;10s &nbsp;|&nbsp; '
    + 'Ctrl+click timeline band = delete</span></div>'
    + '<div id="v2timeline" style="position:relative;height:38px;background:#222;'
    + 'border-radius:4px;cursor:crosshair;border:1px solid #444;overflow:hidden;user-select:none;"></div>'
    + '<div style="display:flex;align-items:center;margin-top:8px;gap:12px;flex-wrap:wrap;">'
    // Time readouts (left)
    + '<span id="v2tcur" style="font-size:14px;color:#8ef;font-weight:bold;white-space:nowrap;font-family:monospace;">—</span>'
    + '<span id="v2tend" style="font-size:13px;color:#777;white-space:nowrap;font-family:monospace;"></span>'
    // ffmpeg / LLC export (left side — historic export tools)
    + '<button id="v2ffmpeg" title="Download Windows .bat + concat list for frame-accurate ffmpeg merge" '
    + 'style="padding:6px 11px;background:rgba(60,40,0,0.3);color:#fa8;border:1px solid #fa8;'
    + 'border-radius:5px;cursor:pointer;font-size:13px;">📥 ffmpeg</button>'
    + '<button id="v2llc" title="Download LosslessCut .llc project file" '
    + 'style="padding:6px 11px;background:rgba(0,40,80,0.3);color:#6af;border:1px solid #6af;'
    + 'border-radius:5px;cursor:pointer;font-size:13px;">📥 LLC</button>'
    // Hidden Save button — kept so legacy code paths (Ctrl+S handler, MutationObserver hook)
    // can still find it. Visually invisible; auto-save fires on every field change anyway.
    + '<button id="v2save" style="display:none;">Save</button>'
    // Hidden Close button — same reasoning. Esc/T/G/A/N/J all close E by clicking it.
    + '<button id="v2close" style="display:none;">Close</button>'
    // Spacer pushes the playback controls to the right edge
    + '<div style="flex:1;"></div>'
    // Sel/Full toggle (S key)
    + '<button id="v2toggle" title="Toggle Selected/Full playback (S)" '
    + 'style="padding:6px 11px;background:rgba(80,0,80,0.3);color:#f8f;border:1px solid #f8f;'
    + 'border-radius:5px;cursor:pointer;font-size:13px;">● Sel</button>'
    // Mute (M key)
    + '<button id="v2b-mute" title="Mute/Unmute (M)" '
    + 'style="padding:6px 11px;border-radius:5px;border:1px solid #888;background:rgba(40,40,60,0.6);'
    + 'color:#ccc;cursor:pointer;font-size:14px;font-family:monospace;">'
    // (zip0143) Initial icon set inline; refreshMuteButtonStyle()
    // (further down) updates it on every state change with the SVG
    // helper so the muted state has a thick red slash.
    + (window.muteIconHTML ? window.muteIconHTML(!!currentMute) : (currentMute ? '🔇' : '🔊'))
    + '</button>'
    // (zip0151) Row Mute preference toggle. This is DIFFERENT from the
    // M button to its left: M toggles current playback audio (a session
    // thing); this button toggles the row's permanent Mute field, which
    // controls whether the cell auto-mutes when shown in the grid. The
    // label always reflects the row's current persisted state.
    + '<button id="v2b-rowmute" title="Toggle this row\'s saved Mute preference (column value 0 ↔ 1). 1 = always-mute on grid display." '
    + 'style="padding:6px 11px;border-radius:5px;border:1px solid #fa8;background:rgba(80,40,0,0.35);'
    + 'color:#fa8;cursor:pointer;font-size:11px;font-family:monospace;white-space:nowrap;">'
    + (currentMute ? 'Currently Muted' : 'Currently Unmuted')
    + '</button>'
    // CC (C key)
    + '<button id="v2b-cc" title="Toggle Closed Captions (C)" '
    + 'style="padding:6px 11px;border-radius:5px;border:1px solid #8a8;background:rgba(0,50,0,0.4);'
    + 'color:#8a8;cursor:pointer;font-size:13px;font-family:monospace;">CC</button>'
    // Speed control (rightmost)
    + '<div style="display:flex;align-items:center;gap:6px;">'
    + '<span style="font-size:12px;color:#888;">Spd</span>'
    + '<input id="v2b-speed" type="range" min="0.25" max="2" step="0.25" value="1" '
    + 'style="width:80px;accent-color:#06f;cursor:pointer;" title="Playback speed">'
    + '<span id="v2b-speed-val" style="font-size:13px;color:#8cf;min-width:32px;font-family:monospace;">1x</span>'
    + '</div>'
    + '</div>'
    + '</div></div>'
    // ── Right panel ──
    + '<div style="width:270px;flex-shrink:0;padding:14px;background:#1e1e1e;'
    + 'border-left:1px solid #333;display:flex;flex-direction:column;gap:12px;overflow-y:auto;">'
    // Segment tabs
    + '<div><div style="font-size:16px;font-weight:bold;color:#ccc;margin-bottom:8px;">Segment Selection</div>'
    + '<div id="v2segtabs" style="display:flex;gap:5px;flex-wrap:wrap;"></div></div>'
    // Fine Adjustments title
    + '<div style="font-size:13px;font-weight:bold;color:#ccc;border-bottom:1px solid #444;'
    + 'padding-bottom:5px;">Fine Adjustments</div>'
    // ── Start ──
    + '<div id="v2startsec" style="margin-bottom:6px;" title="Mouse wheel = start &plusmn;10s">'
    + '<div style="font-size:11px;color:#888;margin-bottom:2px;">Start (sec)</div>'
    // 5-col grid: col3 holds number, carets, and 0 button
    + '<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:3px;align-items:center;">'
    // Row 1: number in col 3 (cols 1-2 empty, col 3 = number, cols 4-5 empty)
    + '<div></div><div></div>'
    + '<input type="number" id="v2start" class="v2num" min="0" step="0.1" style="width:100%;text-align:center;grid-column:3;">'
    + '<div></div><div></div>'
    // Row 2: carets in col 3
    + '<div></div><div></div>'
    + '<div style="display:flex;gap:2px;justify-content:center;">'
    + '<button class="v2btn" id="vs-frame" title="Start -1 frame, pause">&#9664;</button>'
    + '<button class="v2btn" id="vs+frame" title="Start +1 frame, pause">&#9654;</button>'
    + '</div>'
    + '<div></div><div></div>'
    // Row 3: -5 -1 0 +1 +5
    + '<button class="v2btn" id="vs---">-5</button>'
    + '<button class="v2btn" id="vs--">-1</button>'
    + '<button class="v2btn" id="vs-0" style="border-color:#666;color:#aaa;">0</button>'
    + '<button class="v2btn" id="vs++">+1</button>'
    + '<button class="v2btn" id="vs+++">+5</button>'
    + '</div>'
    + '</div>'
    // ── Duration ──
    + '<div id="v2dursec" style="margin-bottom:6px;" title="Mouse wheel = duration &plusmn;10s">'
    + '<div style="font-size:11px;color:#888;margin-bottom:2px;">Duration (sec)</div>'
    + '<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:3px;align-items:center;">'
    // Row 1: number in col 3
    + '<div></div><div></div>'
    + '<input type="number" id="v2dur" class="v2num" min="0" step="0.1" style="width:100%;text-align:center;">'
    + '<div></div><div></div>'
    // Row 2: carets in col 3
    + '<div></div><div></div>'
    + '<div style="display:flex;gap:2px;justify-content:center;">'
    + '<button class="v2btn" id="vd-frame" title="Dur -1 frame, pause">&#9664;</button>'
    + '<button class="v2btn" id="vd+frame" title="Dur +1 frame, pause">&#9654;</button>'
    + '</div>'
    + '<div></div><div></div>'
    // Row 3: -5 -1 0 +1 +5
    + '<button class="v2btn" id="vd---">-5</button>'
    + '<button class="v2btn" id="vd--">-1</button>'
    + '<button class="v2btn" id="vd-0" style="border-color:#666;color:#aaa;">0</button>'
    + '<button class="v2btn" id="vd++">+1</button>'
    + '<button class="v2btn" id="vd+++">+5</button>'
    + '</div>'
    + '</div>'
    // Segment ops — Loop Segment just above Add/Delete
    + '<button id="v2-ls" style="width:100%;padding:7px;border-radius:4px;border:1px solid #4af;'
    + 'background:rgba(0,80,180,0.2);color:#8ef;cursor:pointer;font-size:13px;">&#9654; Loop Segment</button>'
    + '<button id="v2addseg" style="padding:7px;border-radius:4px;border:1px solid #4af;'
    + 'background:rgba(0,80,180,0.2);color:#8ef;cursor:pointer;font-size:13px;">+ Add segment</button>'
    + '<button id="v2delseg" style="padding:7px;border-radius:4px;border:1px solid #f66;'
    + 'background:rgba(180,0,0,0.2);color:#f88;cursor:pointer;font-size:13px;">'
    + '&#10005; Delete this segment</button>'
    // VidRange
    + '<div>'
    + '<div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;">'
    + '<span style="font-size:11px;color:#888;">VidRange value</span>'
    + '<button id="v2reorder" style="padding:2px 7px;font-size:10px;border-radius:3px;'
    + 'border:1px solid #8a8;background:rgba(0,60,0,0.2);color:#8a8;cursor:pointer;" '
    + 'title="Re-order segments by start time (earliest first), also reorders VidComment labels">Re-order</button>'
    + '</div>'
    + '<div id="v2vrprev" style="font-size:12px;color:#8ef;word-break:break-all;'
    + 'background:#111;padding:5px;border-radius:4px;border:1px solid #333;'
    + 'font-family:monospace;min-height:20px;"></div></div>'
    // (dev1133) SingleFrame — the size of Loop / Add segment, under VidRange;
    // colours set by paintSingleFrameChip()
    + '<button id="v2b-sf" title="SingleFrame: set this segment\'s start AND end to the frame on screen (duration 0). G, V and the slideshow then hold the video on that frame (after a few seconds\' hidden warm-up, so YouTube shows no play button). Start ◀ ▶ move the frame; Duration +1 makes it a range again." '
    + 'style="width:100%;padding:7px;border-radius:4px;cursor:pointer;font-size:13px;"></button>'
    + '</div></div>';

  document.body.appendChild(overlay);

  // If A is already open, navigate it to this row. Do NOT auto-open A —
  // user must press A hotkey inside E to open the Annotate panel.
  {
    var _evDi = (typeof data !== 'undefined') ? data.indexOf(it) : -1;
    var _evAnEl = document.getElementById('browseOverlay');
    var _evAnOpen = _evAnEl && _evAnEl.style.display === 'flex';
    if (_evAnOpen && _evDi >= 0 && typeof brShow === 'function') {
      var _evFi = (window._brRows || []).indexOf(_evDi);
      if (_evFi >= 0) { window._brIdx = _evFi; brShow(_evFi); }
    }
  }

  // Focus overlay immediately; refocus when right panel clicked (YouTube steals focus)
  setTimeout(function() { overlay.focus(); }, 100);
  overlay.addEventListener('pointerup', function(e) {
    if (!e.target.closest('#v2host')) overlay.focus();
  });

  // ── Element refs ────────────────────────────────────────────────────────
  var host        = document.getElementById('v2host');
  var iStart      = document.getElementById('v2start');
  var iDur        = document.getElementById('v2dur');
  var iMute       = document.getElementById('v2mute');
  var iSpeed      = document.getElementById('v2b-speed');
  var iSpeedVal   = document.getElementById('v2b-speed-val');
  var iToggle     = document.getElementById('v2toggle');
  var timeline    = document.getElementById('v2timeline');
  var tCur        = document.getElementById('v2tcur');
  var tEnd        = document.getElementById('v2tend');
  var segTabs     = document.getElementById('v2segtabs');
  var vrPrev      = document.getElementById('v2vrprev');
  var segCount    = document.getElementById('v2segcount');
  var clipsTotal  = document.getElementById('v2clipstotal');
  var videoTotal  = document.getElementById('v2videototal');
  
  var veSelectedMode = true; // true = loop segment, false = play full video

  // (dev1060) Milliseconds, not tenths — see serializeSegments.
  var fmt = function(v) { return parseFloat(Number(v).toFixed(3)); };

  // mm:ss formatter for total video duration
  function toMMSS(sec) {
    var s = Math.floor(sec);
    var m = Math.floor(s / 60);
    return m + ':' + ('0' + (s % 60)).slice(-2);
  }

  // Visible timeline window
  // (dev0259) Stable scale. Was: Math.max(maxEnd + 5, totalVideoDur) — which
  // grew with maxEnd every time dur+ was pressed, shrinking sc = W/end and
  // walking the band's left edge leftward. The data start never moved, but
  // it visually looked like start was getting earlier. Now: anchor to
  // totalVideoDur once known; before it's known, cache the first computed
  // fallback so subsequent renders use a constant scale.
  function calcEnd() { return totalVideoDur || 60; }

  // Update header stats
  function updateStats() {
    var total = segs.reduce(function(sum, s) { return sum + s.dur; }, 0);
    clipsTotal.textContent = 'Clips: ' + total.toFixed(1) + 's';
    videoTotal.textContent = totalVideoDur ? ('Video: ' + toMMSS(totalVideoDur)) : '';
  }

  // ── Timeline ──────────────────────────────────────────────────────────────
  var COLOURS = ['#2a6ef5','#e5732a','#2aa87a','#c03ec0','#c0c03e','#e53a3a'];

  function renderTimeline(curT) {
    timeline.innerHTML = '';
    // (dev0259) Defer rendering until the player has reported its
    // duration. Without this gate the timeline rendered against a
    // synthetic fallback scale, then rescaled the moment totalVideoDur
    // arrived — visually walking band positions leftward. Show a
    // placeholder so the user sees the editor is waiting on metadata.
    if (!totalVideoDur) {
      var ph = document.createElement('div');
      ph.style.cssText = 'position:absolute;inset:0;display:flex;'
        + 'align-items:center;justify-content:center;color:#777;'
        + 'font-size:11px;font-family:monospace;';
      ph.textContent = 'loading video metadata…';
      timeline.appendChild(ph);
      tEnd.textContent = '';
      return;
    }
    var W   = timeline.offsetWidth || 600;
    var end = calcEnd();
    var sc  = W / end;
    tEnd.textContent = end.toFixed(0) + 's';

    segs.forEach(function(seg, i) {
      var x    = seg.start * sc;
      var w    = Math.max(seg.dur * sc, 4);
      var isAct = i === activeSegIdx;
      var band = document.createElement('div');
      band.style.cssText = 'position:absolute;top:3px;height:30px;'
        + 'left:' + x + 'px;width:' + w + 'px;'
        + 'background:' + COLOURS[i % COLOURS.length] + ';'
        + 'opacity:0.9;border-radius:3px;'
        + 'border:' + (isAct ? '2px solid #fff' : '1px solid rgba(255,255,255,0.5)') + ';'
        + 'display:flex;align-items:center;justify-content:center;'
        + 'font-size:10px;color:#fff;font-weight:bold;cursor:pointer;overflow:hidden;'
        // (dev0258) Show the full label, not a hard 8-char truncation.
        // white-space:nowrap + text-overflow:ellipsis lets CSS clip to the
        // band's actual width — narrow bands ellipsis, wide bands show
        // the whole comment.
        + 'white-space:nowrap;text-overflow:ellipsis;padding:0 4px;'
        + 'text-shadow:0 1px 1px rgba(0,0,0,0.6);';
      band.textContent = segs[i].comment || ('Seg ' + (i + 1));
      band.title = (segs[i].comment ? segs[i].comment + ' — ' : '')
        + 'Seg ' + (i+1) + ': ' + seg.start.toFixed(1) + 's + ' + seg.dur.toFixed(1) + 's';
      // (dev1133) A single frame has no duration to show: a thick gold bar on
      // the frame, full height, no label.
      if (seg.dur === 0) {
        band.style.cssText = 'position:absolute;top:0;bottom:0;'
          + 'left:' + (x - 3) + 'px;width:6px;background:#fd4;border-radius:2px;cursor:pointer;'
          + (isAct ? 'box-shadow:0 0 0 1px #fff;' : '');
        band.textContent = '';
        band.title = 'Single frame at ' + seg.start.toFixed(3) + 's';
      }
      // Use pointerdown so it fires before the timeline's own pointerdown handler
      band.addEventListener('pointerdown', function(ev) {
        // (dev0980) A plain left-click is NOT handled here any more — it bubbles
        // to the timeline's scrub handler, which seeks to the clicked point and
        // selects this segment on release. Was: setActiveSeg(i), whose remount
        // always jumped playback back to the segment's start.
        if (ev.button !== 0 || ev.ctrlKey) ev.stopPropagation();
        if (ev.button === 0 && ev.ctrlKey && ev.shiftKey) {
          // Ctrl+Shift+click band = delete segment
          // Empty-segments is a valid state (editor opens this way for videos
          // with no VidRange; ctrl+click re-adds a segment).
          ev.preventDefault();
          segs.splice(i, 1);
          segsChanged(Math.min(activeSegIdx, segs.length - 1));
        }
      });

      // Ctrl+right-click band = open VidComment mini-editor
      band.addEventListener('contextmenu', function(ev) {
        ev.preventDefault(); ev.stopPropagation();
        openCommentEditor(i);
      });
      timeline.appendChild(band);
    });

    if (curT !== undefined) {
      var sx = curT * sc;
      var line = document.createElement('div');
      line.style.cssText = 'position:absolute;top:0;bottom:0;left:' + sx + 'px;'
        + 'width:2px;background:#fff;opacity:0.85;pointer-events:none;';
      timeline.appendChild(line);
      tCur.textContent = curT.toFixed(1) + 's';
    }
  }

  // ── Segment tabs ─────────────────────────────────────────────────────────
  function renderSegTabs() {
    segTabs.innerHTML = '';
    segs.forEach(function(seg, i) {
      var btn = document.createElement('button');
      btn.className = 'v2segbtn' + (i === activeSegIdx ? ' active' : '');
      btn.textContent = segs[i].comment ? ('Seg ' + (i+1) + ': ' + segs[i].comment.slice(0,12)) : 'Seg ' + (i + 1);
      btn.title = segs[i].comment || (seg.start + 's + ' + seg.dur + 's');
      btn.addEventListener('click', function() { setActiveSeg(i); });
      // Right-click on segment tab also opens VidComment mini-editor
      btn.addEventListener('contextmenu', function(ev) {
        ev.preventDefault(); ev.stopPropagation();
        setActiveSeg(i);
        openCommentEditor(i);
      });
      segTabs.appendChild(btn);
    });
    segCount.textContent = '(' + segs.length + ' seg' + (segs.length > 1 ? 's' : '') + ')';
    vrPrev.textContent   = window.serializeSegments(segs);
    updateStats();
    paintSingleFrameChip();   // (dev1132)
  }

  function setActiveSeg(i) {
    if (!segs.length) { activeSegIdx = 0; renderSegTabs(); renderTimeline(); return; }
    activeSegIdx = ((i % segs.length) + segs.length) % segs.length;
    iStart.value = segs[activeSegIdx].start;
    iDur.value   = segs[activeSegIdx].dur;
    renderSegTabs();
    renderTimeline();
    mountLoop();    // switch loop to new active segment
  }

  // (dev1132) A segment was added or deleted: make i active AND save it.
  // setActiveSeg alone never saved, and Esc closes E without saving, so a
  // deleted segment came back the next time E opened (UID 2679).
  function segsChanged(i) {
    setActiveSeg(i);
    persistEditorState();
  }

  // (dev0980) Make segment i active WITHOUT remounting the player (setActiveSeg
  // remounts at seg.start). Timeline clicks use this — they do their own seek.
  function selectSegNoMount(i) {
    activeSegIdx = i;
    iStart.value = segs[i].start;
    iDur.value   = segs[i].dur;
    renderSegTabs();
    renderTimeline();
  }

  // ── Shared: persist VidComment to linksData + Tabulator + localStorage ──────
  function persistComment() {
    var newVidComment = segs.map(function(s) { return s.comment || ''; }).join(', ');
    it.VidComment = newVidComment;
    var idx = linksData ? linksData.indexOf(it) : -1;
    if (idx === -1 && linksData) {
      idx = linksData.findIndex(function(r) {
        return r.link === it.link && r.cell === it.cell;
      });
    }
    if (idx !== -1 && linksData) linksData[idx].VidComment = newVidComment;
    if (window._salTab) {
      try {
        var rows = window._salTab.getRows();
        for (var ri = 0; ri < rows.length; ri++) {
          var rd = rows[ri].getData();
          if (rd.link === it.link && rd.cell === it.cell) {
            rows[ri].update({ VidComment: newVidComment }); break;
          }
        }
      } catch(ex) {}
    }
    if (window.saveData) window.saveData(true);
    else {
      localStorage.setItem('seeandlearn-links', JSON.stringify(linksData));
      localStorage.setItem('sal-edited', Date.now().toString());
    }
  }

  // ── VidComment mini-editor: all segments in one screen ──────────────────
  // Triggered by right-click on any segment band.
  // Shows one input per segment; Tab/Shift-Tab cycle; ^S saves all + closes.
  function openCommentEditor(focusSegIdx) {
    var existing = document.getElementById('v2comment-popup');
    if (existing) existing.remove();

    var popup = document.createElement('div');
    popup.id = 'v2comment-popup';
    popup.style.cssText = 'position:fixed;z-index:999999;'
      + 'left:50%;top:50%;transform:translate(-50%,-50%);'
      + 'min-width:320px;max-width:480px;width:90vw;'
      + 'background:#1a2a3a;border:1px solid #4af;border-radius:8px;'
      + 'padding:14px;box-shadow:0 8px 32px rgba(0,0,0,0.9);font-family:sans-serif;color:#fff;';

    var html = '<div style="font-size:13px;font-weight:bold;margin-bottom:10px;color:#8ef;">'
      + 'Segment Labels — VidComment &nbsp;<span style="font-weight:normal;font-size:11px;color:#666;">'
      + 'Tab / Shift-Tab to move &nbsp;·&nbsp; ^S saves &nbsp;·&nbsp; Esc cancels</span></div>';

    segs.forEach(function(seg, i) {
      html += '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">'
        + '<span style="font-size:11px;color:#8ef;min-width:48px;flex-shrink:0;">Seg ' + (i+1) + '</span>'
        + '<input id="v2ci-' + i + '" type="text" value="' + (seg.comment || '').replace(/"/g,'&quot;') + '" '
        + 'style="flex:1;background:#0d1a2a;color:#fff;border:1px solid #4af;border-radius:4px;'
        + 'padding:5px 7px;font-size:13px;outline:none;" '
        + 'placeholder="Label for segment ' + (i+1) + '" />'
        + '</div>';
    });

    html += '<div style="display:flex;gap:8px;margin-top:10px;">'
      + '<button id="v2cs-save" style="flex:1;padding:7px;border-radius:4px;border:1px solid #4af;'
      + 'background:rgba(0,80,180,0.3);color:#8ef;cursor:pointer;font-size:13px;font-weight:bold;">Save (^S)</button>'
      + '<button id="v2cs-cancel" style="padding:7px 14px;border-radius:4px;border:1px solid #555;'
      + 'background:#222;color:#aaa;cursor:pointer;font-size:13px;">Cancel</button>'
      + '</div>';

    popup.innerHTML = html;
    document.body.appendChild(popup);

    // Focus the segment that was right-clicked
    var firstInp = document.getElementById('v2ci-' + focusSegIdx);
    if (firstInp) setTimeout(function() { firstInp.focus(); firstInp.select(); }, 50);

    function saveComments() {
      segs.forEach(function(seg, i) {
        var inp = document.getElementById('v2ci-' + i);
        if (inp) seg.comment = inp.value.trim();
      });
      popup.remove();
      renderTimeline();
      renderSegTabs();
      persistComment();
    }

    // Live-update: persist to linksData + Tabulator + localStorage as user types
    segs.forEach(function(seg, i) {
      var inp = document.getElementById('v2ci-' + i);
      if (!inp) return;
      inp.addEventListener('input', function() {
        seg.comment = inp.value;
        renderTimeline(); renderSegTabs();
        persistEditorState();  // live-push VidComment to T and localStorage
      });
    });

    document.getElementById('v2cs-save').addEventListener('click', saveComments);
    document.getElementById('v2cs-cancel').addEventListener('click', function() { popup.remove(); });

    // Tab / Shift-Tab cycle between inputs and buttons; ^S saves; Escape cancels
    popup.addEventListener('keydown', function(e) {
      e.stopPropagation();
      if (e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); saveComments(); return; }
      if (e.key === 'Escape') { popup.remove(); return; }
      // Space or Enter activates a focused button
      if ((e.key === ' ' || e.key === 'Enter') && document.activeElement &&
          document.activeElement.tagName === 'BUTTON') {
        e.preventDefault(); document.activeElement.click(); return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        var focusables = Array.from(popup.querySelectorAll('input, button'));
        var cur = document.activeElement;
        var idx = focusables.indexOf(cur);
        if (e.shiftKey) idx = (idx - 1 + focusables.length) % focusables.length;
        else            idx = (idx + 1) % focusables.length;
        focusables[idx].focus();
        if (focusables[idx].tagName === 'INPUT') focusables[idx].select();
      }
    });
  }

  // ── Input / delta helpers ─────────────────────────────────────────────────
  function readInputs() {
    if (!segs.length) return;
    segs[activeSegIdx].start = fmt(Math.max(0,   parseFloat(iStart.value) || 0));
    // (dev1132) 0 is kept: start = end is the single-frame signal.
    var _d = parseFloat(iDur.value);
    segs[activeSegIdx].dur   = fmt(isFinite(_d) && _d >= 0 ? _d : 0.1);
    vrPrev.textContent = window.serializeSegments(segs);
    updateStats();
    renderTimeline();
    renderSegTabs();
  }

  // applyDelta: full remount (used by +/- buttons in panel)
  // applyDelta: type='start' restarts from beginning of segment
  //             type='dur'   seeks to 2s before new end
  function applyDelta(type, delta) {
    if (!segs.length) return;
    if (type === 'start') {
      segs[activeSegIdx].start = fmt(Math.max(0, segs[activeSegIdx].start + delta));
      iStart.value = segs[activeSegIdx].start;
      vrPrev.textContent = window.serializeSegments(segs);
      updateStats(); renderTimeline(); renderSegTabs();
      scheduleMount('start');
    } else {
      segs[activeSegIdx].dur = fmt(Math.max(0.1, segs[activeSegIdx].dur + delta));
      iDur.value = segs[activeSegIdx].dur;
      vrPrev.textContent = window.serializeSegments(segs);
      updateStats(); renderTimeline(); renderSegTabs();
      scheduleMount('end');
    }
  }

  function applyDeltaNoRemount(type, delta) {
    if (!segs.length) return;
    if (type === 'start') {
      segs[activeSegIdx].start = fmt(Math.max(0, segs[activeSegIdx].start + delta));
      iStart.value = segs[activeSegIdx].start;
    } else {
      segs[activeSegIdx].dur = fmt(Math.max(0.1, segs[activeSegIdx].dur + delta));
      iDur.value = segs[activeSegIdx].dur;
    }
    vrPrev.textContent = window.serializeSegments(segs);
    updateStats(); renderTimeline(); renderSegTabs();
  }

  // (dev1060) ── One frame, and the frame you see ──────────────────────────
  // The rule V uses (vp.js _vpCutTimes): Start is the FIRST frame kept and
  // Start+Dur the LAST, each exactly what is on screen with the playhead on it
  // (a player shows the frame with the largest time ≤ the playhead; ffmpeg keeps
  // times ≥ start and < end, so the proxy cuts half a frame outside both — see
  // mediaFrameCut). The ◀ ▶ arrows move one end ONE frame, PAUSE, and park the
  // playhead on that frame: Start's show the first frame kept, Dur's the last.
  // The other end stays put. Marks sit mid-frame, (k + ½)/fps, so the player
  // can never show the neighbour. The rate is the video's own — /media/fps reads
  // the downloaded file when there is one, else yt-dlp — and 30 until it answers.
  var FRAME_SEC = 1 / 30;
  (function () {
    var lk = String(it.link || '');
    if (!/youtu\.?be|vimeo\.com/i.test(lk)) return;
    if (window._salIsLocalHost && !window._salIsLocalHost()) return;
    fetch('http://127.0.0.1:8081/media/fps?url=' + encodeURIComponent(lk) +
          '&linkpage=' + encodeURIComponent(it.linkpage || ''))
      .then(function (r) { return r.json(); })
      .then(function (j) { if (j && j.ok && j.fps > 1 && j.fps < 1000) FRAME_SEC = 1 / j.fps; })
      .catch(function () {});
  })();
  function frameIdx(t) { return Math.floor(t / FRAME_SEC + 1e-6); }
  function frameMid(k) { return fmt((Math.max(0, k) + 0.5) * FRAME_SEC); }
  // Start: one frame earlier / later; the last frame stays where it is.
  function nudgeStartFrame(dir) {
    if (!segs.length) return;
    var seg = segs[activeSegIdx];
    var end = seg.start + seg.dur;
    var k = frameIdx(seg.start) + dir;
    if (k < 0) return;
    // (dev1132) A single frame (start = end) moves as one: both ends step.
    if (seg.dur === 0) {
      if (dir > 0 && totalVideoDur && frameMid(k) > totalVideoDur) return;
      seg.start = frameMid(k);
      iStart.value = seg.start;
      updateSegData();
      editorSeekFreeze(seg.start);
      return;
    }
    if (k >= frameIdx(end)) {
      if (typeof toast === 'function') toast('Start is already on the frame before the end', 1400);
      return;
    }
    seg.start = frameMid(k);
    seg.dur = fmt(end - seg.start);
    iStart.value = seg.start;
    iDur.value = seg.dur;
    updateSegData();
    editorSeekFreeze(seg.start);                 // the first frame kept
  }
  // Dur: the LAST frame one earlier / later; Start stays.
  function nudgeEndFrame(dir) {
    if (!segs.length) return;
    var seg = segs[activeSegIdx];
    var k = frameIdx(seg.start + seg.dur) + dir;
    if (k <= frameIdx(seg.start)) return;
    if (dir > 0 && !totalVideoDur) {
      if (typeof toast === 'function') toast('Waiting on video metadata — try again in a moment', 1600);
      return;
    }
    if (totalVideoDur && frameMid(k) > totalVideoDur) {
      if (typeof toast === 'function') toast('Cannot extend past end of video', 1600);
      return;
    }
    seg.dur = fmt(frameMid(k) - seg.start);
    iDur.value = seg.dur;
    updateSegData();
    editorSeekFreeze(seg.start + seg.dur);       // the last frame kept
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  // ── Live persist: push current segs state to linksData + Tabulator + localStorage ──
  // Called any time segs change (comment edits, caret adjustments, etc.)
  // Does NOT close the editor. linksData now works since linksData is var.
  function persistEditorState() {
    var newVidRange   = window.serializeSegments(segs);
    var newVidComment = segs.map(function(s) { return s.comment || ''; }).join(', ');
    // (dev0352) Any segment edit is a row change — stamp DateModified so T's
    // sort/refresh by DateModified (Alt+R) and the column reflect it. Match
    // isoNow()'s "YYYY-MM-DD HH:MM:SS" format so it sorts with existing values.
    var _nowISO = (typeof isoNow === 'function') ? isoNow()
      : new Date().toISOString().slice(0, 19).replace('T', ' ');
    it.VidRange      = newVidRange;
    it.VidComment    = newVidComment;
    it.DateModified  = _nowISO;
    // Update linksData by index
    var idx = linksData.indexOf(it);
    if (idx === -1) idx = linksData.findIndex(function(r) {
      return r.link === it.link && r.cell === it.cell;
    });
    if (idx !== -1) {
      linksData[idx].VidRange      = newVidRange;
      linksData[idx].VidComment    = newVidComment;
      linksData[idx].DateModified  = _nowISO;
    }
    // Update Tabulator row
    if (window._salTab) {
      try {
        var rows = window._salTab.getRows();
        for (var ri = 0; ri < rows.length; ri++) {
          var rd = rows[ri].getData();
          if (rd.link === it.link && rd.cell === it.cell) {
            rows[ri].update({ VidRange: newVidRange, VidComment: newVidComment, DateModified: _nowISO });
            break;
          }
        }
      } catch(ex) {}
    }
    // Write to localStorage without going through syncTab (skipSync=true)
    if (window.saveData) window.saveData(true);
    else {
      var s = JSON.stringify(linksData);
      localStorage.setItem('seeandlearn-links', s);
      localStorage.setItem('sal-edited', Date.now().toString());
    }
  }

  function updateSegData() {
    vrPrev.textContent = window.serializeSegments(segs);
    updateStats(); renderTimeline(); renderSegTabs();
    persistEditorState();  // live-push to T and localStorage
  }

  // Freeze at a specific frame: suspend interval, shield the iframe, pause, seek.
  function editorSeekFreeze(t) {
    suspendLoop();
    scrubShield.style.display = 'block';
    var p = getEditorPlayer();
    if (!p) return;
    p._salPaused = true;
    if (typeof p.pauseVideo === 'function') {
      try { p.pauseVideo(); p.seekTo(Math.max(0, t), true); } catch(ex) {}
    } else if (p.setCurrentTime) {
      p.pause().catch(function(){});
      p.setCurrentTime(Math.max(0, t)).catch(function(){});
    }
  }

  function editorSeek(t) {
    var p = getEditorPlayer();
    if (!p) return;
    if (typeof p.seekTo === 'function') { try { p.seekTo(Math.max(0, t), true); } catch(ex) {} }
    else if (p.setCurrentTime) p.setCurrentTime(Math.max(0, t)).catch(function(){});
  }

  // playStartLoop: loop from seg.start for min(3, seg.dur) seconds on existing player
  function playStartLoop() {
    scrubShield.style.display = 'none';
    readInputs();
    var seg = segs[activeSegIdx];
    var loopDur = Math.min(3, seg.dur);
    var p = getEditorPlayer();
    // (zip0131) If user paused with Space, respect that — just seek to the
    // new start without restarting playback. Lets fine-adjustment arrows
    // tweak position while staying paused.
    if (p && p._salPaused) {
      try {
        if (typeof p.seekTo === 'function') p.seekTo(seg.start, true);
        else if (typeof p.setCurrentTime === 'function') p.setCurrentTime(seg.start);
      } catch (_) {}
      return;
    }
    if (p) {
      // Use existing player — no remount, no "More Videos" flash
      resumeLoop(p, seg.start, loopDur);
    } else {
      _mountEditorPlayer(seg.start, loopDur, seg.start, true, onTotalDurKnown);
    }
  }

  // playEndLoop: loop 3s before end of segment on existing player
  function playEndLoop() {
    scrubShield.style.display = 'none';
    readInputs();
    var seg = segs[activeSegIdx];
    var previewStart = Math.max(seg.start, seg.start + seg.dur - 3);
    var previewDur   = seg.start + seg.dur - previewStart;
    var p = getEditorPlayer();
    // (zip0131) Respect paused state — see playStartLoop comment.
    if (p && p._salPaused) {
      try {
        if (typeof p.seekTo === 'function') p.seekTo(previewStart, true);
        else if (typeof p.setCurrentTime === 'function') p.setCurrentTime(previewStart);
      } catch (_) {}
      return;
    }
    if (p) {
      resumeLoop(p, previewStart, previewDur);
    } else {
      _mountEditorPlayer(previewStart, previewDur, previewStart, true, onTotalDurKnown);
    }
  }

  // ── Single Loop Segment button ────────────────────────────────────────────
  document.getElementById('v2-ls').addEventListener('pointerdown', function(e) {
    e.preventDefault();
    readInputs();
    mountLoop();  // loops entire active segment
  });

  // ── Start carets: one frame, paused on the first frame kept ────────────
  // (dev0260) had made these loop instead of freeze, and ±0.1s. (dev1060) Back
  // to what their titles always said — one frame, pause — see nudgeStartFrame.
  // ±1 / ±5 still respect the pause (zip0131): they seek, Space plays.
  document.getElementById('vs-frame').addEventListener('pointerdown', function(e) {
    e.preventDefault();
    nudgeStartFrame(-1);
  });
  document.getElementById('vs+frame').addEventListener('pointerdown', function(e) {
    e.preventDefault();
    nudgeStartFrame(1);
  });

  // -5 -1 0 +1 +5: adjust start, play from new start for min(3, dur) then loop
  var startDeltas = { 'vs---': -5, 'vs--': -1, 'vs-0': 0, 'vs++': 1, 'vs+++': 5 };
  Object.keys(startDeltas).forEach(function(id) {
    document.getElementById(id).addEventListener('pointerdown', function(e) {
      e.preventDefault();
      var delta = startDeltas[id];
      if (delta !== 0) {
        segs[activeSegIdx].start = fmt(Math.max(0, segs[activeSegIdx].start + delta));
        iStart.value = segs[activeSegIdx].start;
        updateSegData();
      }
      playStartLoop();
    });
  });

  // ── Duration carets: adjust ±0.1s and loop the short end preview ────────
  // (dev0260) Was: suspend + freeze on the new end frame, which left the
  // player paused. Now matches ±1/±5: short loop from ~3s before new end,
  // keeps playing. dur+ caret still honors the totalVideoDur cap (silent
  // first time, toast second consecutive time), matching the ±1/±5 cap.
  // (dev1060) One frame, paused on the last frame kept — see nudgeEndFrame.
  document.getElementById('vd-frame').addEventListener('pointerdown', function(e) {
    e.preventDefault();
    nudgeEndFrame(-1);
  });
  document.getElementById('vd+frame').addEventListener('pointerdown', function(e) {
    e.preventDefault();
    nudgeEndFrame(1);
  });

  // -5 -1 0 +1 +5: adjust duration, play from 3s before new end, loop
  // (dev0255) Refuse to extend dur past the end of the video. Previously
  // the timeline rescaled to fit the over-long segment, which visually
  // walked the start marker leftward — looked like start was moving
  // earlier. Now: dur+ that would exceed totalVideoDur is rejected.
  // First rejection is silent; a second consecutive rejection toasts.
  var durDeltas = { 'vd---': -5, 'vd--': -1, 'vd-0': 0, 'vd++': 1, 'vd+++': 5 };
  var _durCapBlockedOnce = false;
  Object.keys(durDeltas).forEach(function(id) {
    document.getElementById(id).addEventListener('pointerdown', function(e) {
      e.preventDefault();
      var delta = durDeltas[id];
      // (dev0259) Refuse dur+ until totalVideoDur is known. Otherwise the
      // band scale isn't pinned to the real video length yet, and even a
      // valid increase can visually shift the bar when metadata arrives.
      if (delta > 0 && !totalVideoDur) {
        if (_durCapBlockedOnce) {
          if (typeof toast === 'function')
            toast('Waiting on video metadata — try again in a moment', 1600);
          _durCapBlockedOnce = false;
        } else {
          _durCapBlockedOnce = true;
        }
        return;
      }
      if (delta > 0 && totalVideoDur) {
        var seg = segs[activeSegIdx];
        var maxDur = fmt(Math.max(0.1, totalVideoDur - seg.start));
        if (fmt(seg.dur + delta) > maxDur + 0.05) {
          if (_durCapBlockedOnce) {
            if (typeof toast === 'function')
              toast('Cannot extend past end of video', 1600);
            _durCapBlockedOnce = false;
          } else {
            _durCapBlockedOnce = true;
          }
          playEndLoop();
          return;
        }
      }
      _durCapBlockedOnce = false;
      if (delta !== 0) {
        segs[activeSegIdx].dur = fmt(Math.max(0.1, segs[activeSegIdx].dur + delta));
        iDur.value = segs[activeSegIdx].dur;
        updateSegData();
      }
      playEndLoop();
    });
  });

  // (dev0980) Mouse wheel over the Start / Duration sections: ±10s per wheel
  // notch, up = increase. The band redraws on every notch; the save and the
  // replay (start preview for Start, end preview for Duration — same as the
  // ±1/±5 buttons, and a paused player stays paused) settle 200ms after the
  // wheel stops, so a fast spin doesn't write ml.json or seek YT every notch.
  var WHEEL_STEP_SEC = 10;
  var _wheelAcc = 0, _wheelSettle = null;
  function wheelNotch(e) {
    var dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 100 : e.deltaY;
    // A mouse notch is one event (Chrome ~100px, Firefox 3 lines); touchpads
    // send many small deltas, so accumulate those up to one notch.
    if (Math.abs(dy) < 40) {
      _wheelAcc += dy;
      if (Math.abs(_wheelAcc) < 100) return 0;
      dy = _wheelAcc;
    }
    _wheelAcc = 0;
    return dy < 0 ? 1 : -1;
  }
  function wheelAdjust(type, e) {
    e.preventDefault();
    if (!segs.length) return;
    var n = wheelNotch(e);
    if (!n) return;
    var seg = segs[activeSegIdx];
    var delta = n * WHEEL_STEP_SEC;
    if (type === 'start') {
      var maxStart = totalVideoDur ? Math.max(0, totalVideoDur - 1) : Infinity;
      seg.start = fmt(Math.min(maxStart, Math.max(0, seg.start + delta)));
      iStart.value = seg.start;
    } else {
      if (delta > 0 && !totalVideoDur) return;  // same metadata gate as dur+ buttons
      var maxDur = totalVideoDur ? Math.max(0.1, totalVideoDur - seg.start) : Infinity;
      seg.dur = fmt(Math.min(maxDur, Math.max(0.1, seg.dur + delta)));
      iDur.value = seg.dur;
    }
    vrPrev.textContent = window.serializeSegments(segs);
    updateStats(); renderTimeline(); renderSegTabs();
    clearTimeout(_wheelSettle);
    _wheelSettle = setTimeout(function() {
      _wheelSettle = null;
      persistEditorState();
      if (type === 'start') playStartLoop(); else playEndLoop();
    }, 200);
  }
  document.getElementById('v2startsec').addEventListener('wheel',
    function(e) { wheelAdjust('start', e); }, { passive: false });
  document.getElementById('v2dursec').addEventListener('wheel',
    function(e) { wheelAdjust('dur', e); }, { passive: false });

  // Input field changes
  iStart.addEventListener('change', function() { readInputs(); scheduleMount('start'); });
  iDur.addEventListener('change',   function() { readInputs(); scheduleMount('end');   });
  // Speed slider — wired below alongside bottom bar sync
  
  // Selected/Full toggle
  iToggle.addEventListener('click', function() {
    veSelectedMode = !veSelectedMode;
    iToggle.textContent = veSelectedMode ? '● Sel' : '● Full';
    iToggle.style.background = veSelectedMode ? 'rgba(80,0,80,0.3)' : 'rgba(0,80,80,0.3)';
    if (veSelectedMode) {
      // Resume segment looping
      mountLoop();
    } else {
      // Stop segment looping, let video play freely
      suspendLoop();
      var p = getEditorPlayer();
      if (p && typeof p.playVideo === 'function') p.playVideo();
    }
  });

  // ── Add / delete segment ──────────────────────────────────────────────────
  document.getElementById('v2addseg').addEventListener('click', function() {
    var last = segs.length ? segs[segs.length - 1] : { start: 0, dur: 0 };
    var newStart = fmt(last.start + last.dur + 2);
    var remaining3 = totalVideoDur ? Math.max(0, totalVideoDur - newStart) : 9999;
    var newDur3 = remaining3 >= 5 ? 5 : remaining3 >= 1 ? 1 : 5;
    segs.push({ start: newStart, dur: newDur3 });
    segsChanged(segs.length - 1);
  });
  document.getElementById('v2delseg').addEventListener('click', function() {
    if (!segs.length) return;
    segs.splice(activeSegIdx, 1);
    segsChanged(Math.min(activeSegIdx, segs.length - 1));
  });

  // ── Timeline click + drag scrubbing ──────────────────────────────────────
  // Plain drag: scrub through video, stay paused on release
  // Band click (no ctrl): switch active segment and start looping it
  // Ctrl+click empty area: add segment
  // Ctrl+click band: delete segment
  var isDraggingScrub = false;
  var scrubWasPaused = false;   // (dev0980) player paused before this click?

  function getEditorPlayer() {
    return window.seeLearnVideoPlayers['v2host'] || null;
  }

  // Suspend the loop interval (don't destroy player)
  function suspendLoop() {
    if (window.seeLearnVideoTimers['v2host']) {
      clearInterval(window.seeLearnVideoTimers['v2host']);
      delete window.seeLearnVideoTimers['v2host'];
    }
  }

  // Resume loop for the active segment on the existing player
  function resumeLoop(p, segStart, segDur) {
    // (dev1132) A single frame has nothing to loop: hold it.
    if (!(segDur > 0)) { editorSeekFreeze(segStart); return; }
    suspendLoop();
    var endT = segStart + segDur;
    if (!p) return;
    if (typeof p.playVideo === 'function') {
      try { p._salPaused = false; p.seekTo(segStart, true); p.playVideo(); } catch(ex) {}
      window.seeLearnVideoTimers['v2host'] = setInterval(function() {
        try {
          if (p._salPaused) return;
          var t = p.getCurrentTime();
          // UPPER-BOUND ONLY — no lower-bound snap
          if (t >= endT - 0.2) {
            p.seekTo(segStart, true); p.playVideo();
          }
        } catch(ex) {}
      }, 100);
    } else if (typeof p.play === 'function') {
      p._salPaused = false;
      p.setCurrentTime(segStart).catch(function(){});
      p.play().catch(function(){});
      window.seeLearnVideoTimers['v2host'] = setInterval(function() {
        p.getCurrentTime().then(function(t) {
          if (p._salPaused) return;
          // UPPER-BOUND ONLY — no lower-bound snap
          if (t >= endT - 0.2) {
            p.setCurrentTime(segStart); p.play();
          }
        }).catch(function(){});
      }, 100);
    }
  }

  // Resume playing from current position — no seek to start.
  // Only checks upper bound so it loops when the segment ends.
  // No lower-bound check — if paused before segStart (e.g. after caret adjustment),
  // just play from there without snapping back to segment start.
  function resumeFromCurrent(p, segStart, segDur) {
    suspendLoop();
    var endT = segStart + segDur;
    if (!p) return;
    // (dev1132) On a single frame, play on freely (no loop back) so another
    // frame can be found and taken with the SingleFrame chip.
    if (!(segDur > 0)) {
      p._salPaused = false;
      try { if (typeof p.playVideo === 'function') p.playVideo(); else p.play().catch(function(){}); } catch (ex) {}
      return;
    }
    if (typeof p.playVideo === 'function') {
      try { p._salPaused = false; p.playVideo(); } catch(ex) {}
      window.seeLearnVideoTimers['v2host'] = setInterval(function() {
        try {
          if (p._salPaused) return;
          var t = p.getCurrentTime();
          if (t >= endT - 0.2) {
            p.seekTo(segStart, true); p.playVideo();
          }
        } catch(ex) {}
      }, 100);
    } else if (typeof p.play === 'function') {
      p._salPaused = false;
      p.play().catch(function(){});
      window.seeLearnVideoTimers['v2host'] = setInterval(function() {
        p.getCurrentTime().then(function(t) {
          if (p._salPaused) return;
          if (t >= endT - 0.2) {
            p.setCurrentTime(segStart); p.play();
          }
        }).catch(function(){});
      }, 100);
    }
  }


  function timelineSecFromEvent(e) {
    var rect = timeline.getBoundingClientRect();
    var x    = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
    return (x / rect.width) * calcEnd();
  }

  // ── Scrub shield: covers only the VIDEO HOST area, not the right panel ──────
  // This blocks YouTube iframe pointer events (hover triggers "More videos" UI)
  // without blocking the right-panel buttons.
  var scrubShield = document.createElement('div');
  scrubShield.style.cssText = 'position:absolute;inset:0;z-index:200000;display:none;'
    + 'background:transparent;cursor:crosshair;pointer-events:auto;';
  // Append to host div (not overlay) so it only covers the video, not the panel
  host.appendChild(scrubShield);

  // scrubToSec: mirrors VideoShow's fsSeek exactly.
  // Just seek — no pause, no suspendLoop, no player state changes.
  // Pausing is what triggers YouTube's "More videos" UI.
  function scrubToSec(sec) {
    var maxSec = totalVideoDur > 2 ? totalVideoDur - 1 : calcEnd();
    var clamped = Math.max(0, Math.min(sec, Math.min(calcEnd(), maxSec)));
    renderTimeline(clamped);
    tCur.textContent = clamped.toFixed(1) + 's';
    var p = getEditorPlayer();
    if (!p) return clamped;
    if (typeof p.seekTo === 'function') {
      try { p.seekTo(clamped, !window.keyframeOnly); } catch(ex) {}
    } else if (p.setCurrentTime) {
      p.setCurrentTime(clamped).catch(function(){});
    }
    return clamped;
  }

  var scrubResumeTimerV2 = null;

  timeline.addEventListener('pointerdown', function(e) {
    if (e.ctrlKey) return;
    if (isDraggingScrub) return;
    e.preventDefault();
    isDraggingScrub = true;
    scrubShield.style.display = 'block';
    if (scrubResumeTimerV2) { clearTimeout(scrubResumeTimerV2); scrubResumeTimerV2 = null; }
    timeline.setPointerCapture(e.pointerId);
    suspendLoop();
    // Pause the player so the seeked frame shows (not just a moving blur)
    var _ep = getEditorPlayer();
    // (dev0980) Remember play/pause BEFORE the scrub pauses it, so release
    // restores the same state at the new position.
    scrubWasPaused = !!(_ep && (_ep._salPaused || _ep._salUserPaused));
    if (_ep) {
      _ep._salPaused = true;
      if (typeof _ep.pauseVideo === 'function') { try { _ep.pauseVideo(); } catch(_ex) {} }
      else if (_ep.pause) { _ep.pause().catch(function(){}); }
    }
    scrubToSec(timelineSecFromEvent(e));
  });

  timeline.addEventListener('pointermove', function(e) {
    if (!isDraggingScrub) return;
    scrubToSec(timelineSecFromEvent(e));
  });

  timeline.addEventListener('pointerup', function(e) {
    if (!isDraggingScrub) return;
    isDraggingScrub = false;
    scrubShield.style.display = 'none';
    var releaseSec = timelineSecFromEvent(e);

    // Check if release point is inside any segment band
    var insideSeg = -1;
    segs.forEach(function(s, i) {
      if (releaseSec >= s.start && releaseSec < s.start + s.dur) insideSeg = i;
    });
    // (dev0980) Select without remounting — setActiveSeg's remount is what
    // sent every click inside a segment back to the segment's start.
    if (insideSeg >= 0 && insideSeg !== activeSegIdx) selectSegNoMount(insideSeg);
    releaseSec = scrubToSec(releaseSec);

    var p = getEditorPlayer();
    if (!p) return;

    // (zip0132, dev0980) Paused before the click (Space, arrow frame-step,
    // or any other app pause) → stay paused on the new frame. Playing → keep
    // playing from the new frame.
    if (scrubWasPaused) {
      try {
        if (typeof p.seekTo === 'function') p.seekTo(releaseSec, true);
        else if (typeof p.setCurrentTime === 'function') p.setCurrentTime(releaseSec);
      } catch(_) {}
      return;
    }

    if (insideSeg >= 0) {
      // Released inside a segment → play from release point, loop at seg end
      var seg = segs[insideSeg];
      resumeFromCurrent(p, seg.start, seg.dur);
    } else {
      // Released outside all segments → free-play from this position, no loop
      suspendLoop();
      p._salPaused = false;
      if (typeof p.playVideo === 'function') {
        try { p.seekTo(releaseSec, true); p.playVideo(); } catch(ex) {}
      } else if (p.play) {
        p.setCurrentTime(releaseSec).catch(function(){});
        p.play().catch(function(){});
      }
    }
  });

  timeline.addEventListener('pointercancel', function() {
    isDraggingScrub = false;
    scrubShield.style.display = 'none';
  });

  timeline.addEventListener('click', function(e) {
    if (!e.ctrlKey) return;
    var W = timeline.offsetWidth || 600;
    var clickSec = (e.offsetX / W) * calcEnd();
    var hitIdx = -1;
    segs.forEach(function(s, i) {
      if (clickSec >= s.start && clickSec <= s.start + s.dur) hitIdx = i;
    });
    if (hitIdx < 0) {
      var remaining2 = totalVideoDur ? Math.max(0, totalVideoDur - fmt(clickSec)) : 9999;
      var newDur2 = remaining2 >= 5 ? 5 : remaining2 >= 1 ? 1 : 5;
      segs.push({ start: fmt(clickSec), dur: newDur2 });
      segsChanged(segs.length - 1);
    }
  });

  // ── Editor playback: always loops ONLY the active segment ─────────────────
  // mountLoop: mount player looping just the active segment (start change)
  function mountLoop() {
    if (!segs.length) return; // nothing to loop until first segment is defined
    clearTimeout(mountDebounce);
    currentMute = iMute.checked;
    readInputs();
    var seg  = segs[activeSegIdx];
    _mountEditorPlayer(seg.start, seg.dur, seg.start, true, onTotalDurKnown);
  }

  // mountEndPreview: seek to 2s before end of active segment and loop
  function mountEndPreview() {
    clearTimeout(mountDebounce);
    currentMute = iMute.checked;
    readInputs();
    var seg     = segs[activeSegIdx];
    var preview = Math.max(seg.start, seg.start + seg.dur - 2);
    _mountEditorPlayer(seg.start, seg.dur, preview, true, onTotalDurKnown);
  }

  // seekAndPause: seek to specific time but don't loop — show that frame only
  function seekAndPause(seekSec) {
    clearTimeout(mountDebounce);
    currentMute = iMute.checked;
    readInputs();
    var seg = segs[activeSegIdx];
    _mountEditorPlayer(seg.start, seg.dur, seekSec, false, null);
  }

  // Low-level: mount the editor player.
  // loopSeg=true → normal looped segment playback (start..start+dur then repeat)
  // loopSeg=false → seek to seekSec, play briefly then pause
  var _mountTok = 0;   // (dev1403) only the newest mount may finish after a wait
  function _mountEditorPlayer(segStart, segDur, seekSec, loopSeg, onDurationReady) {
    var tok = ++_mountTok;
    if (loopSeg === true && !(segDur > 0)) loopSeg = false;   // (dev1132) single frame: seek and hold. (dev1231) === true: the no-segment 'free' mount (segDur 0) was caught here and paused after 1.5 s
    window.stopCellVideoLoop('v2host');
    host.innerHTML = '';

    if (window.isYouTubeLink(it.link)) {
      _mountYTEditor(segStart, segDur, seekSec, loopSeg, onDurationReady);
    } else if (window.isVimeoLink(it.link)) {
      // (dev1403) as in V: a local add-on may answer with another address
      var own = window._salOwnVideoSrc ? window._salOwnVideoSrc(it.link) : null;
      if (!own) _mountVimeoEditor(segStart, segDur, seekSec, loopSeg, onDurationReady);
      else own.then(function(src) {
        if (tok !== _mountTok || !host.isConnected) return;
        if (src) _mountDirectVideoEditor(segStart, segDur, seekSec, loopSeg, onDurationReady, src);
        else _mountVimeoEditor(segStart, segDur, seekSec, loopSeg, onDurationReady);
      });
    } else if (window.isDirectVideoLink(it.link)) {
      _mountDirectVideoEditor(segStart, segDur, seekSec, loopSeg, onDurationReady);
    }
  }

  function _mountDirectVideoEditor(segStart, segDur, seekSec, loopSeg, onDurationReady, src) {
    host.innerHTML = '';
    var vid = document.createElement('video');
    vid.src = src || it.link;
    vid.muted = currentMute;
    vid.playsInline = true;
    vid.setAttribute('playsinline', '');
    vid.setAttribute('webkit-playsinline', '');
    vid.preload = 'auto';
    vid.style.cssText = 'width:100%;height:100%;object-fit:contain;background:#000;';
    host.appendChild(vid);

    var paused = false;

    vid.addEventListener('loadedmetadata', function() {
      if (onDurationReady && vid.duration > 0) onDurationReady(vid.duration);
      try { vid.currentTime = seekSec; } catch(e) {}
      vid.play().catch(function(){});
      if (loopSeg === false) {
        setTimeout(function() { try { vid.pause(); vid._salPaused = true; paused = true; } catch(e) {} }, 1500);
      }
    });

    if (loopSeg === true) {
      window.seeLearnVideoTimers['v2host'] = setInterval(function() {
        try {
          if (paused || vid._salPaused) return;
          var t = vid.currentTime;
          var seg = segs[activeSegIdx];
          var endT = seg.start + seg.dur;
          if (t >= endT - 0.2) {
            vid.currentTime = seg.start;
            vid.play().catch(function(){});
          }
        } catch(e) {}
      }, 100);
    }

    // Player-like wrapper so the rest of the editor (mute, pause, seek,
    // playback rate) drives the <video> element through the same API
    // surface YT/Vimeo expose.
    window.seeLearnVideoPlayers['v2host'] = {
      isDirectVideo: true,
      el: vid,
      destroy: function() { try { vid.pause(); vid.removeAttribute('src'); vid.load(); } catch(e) {} },
      pauseVideo: function() { try { vid.pause(); vid._salPaused = true; } catch(e) {} },
      playVideo:  function() { try { vid._salPaused = false; vid.play().catch(function(){}); } catch(e) {} },
      seekTo:     function(t) { try { vid.currentTime = t; } catch(e) {} },
      getCurrentTime: function() { return vid.currentTime; },
      getDuration:    function() { return vid.duration || 0; },
      mute:   function() { vid.muted = true; },
      unMute: function() { vid.muted = false; },
      setPlaybackRate: function(r) { vid.playbackRate = r; }
    };
  }

  async function _mountYTEditor(segStart, segDur, seekSec, loopSeg, onDurationReady) {
    var vid = getYouTubeId(it.link);
    if (!vid) return;
    await loadYouTubeApiOnce();
    host.innerHTML = '';
    var div = document.createElement('div');
    div.id = 'v2host_yt';
    // (dev0335) pointer-events:none shields YouTube's hover/title overlay. Every E
    // control is app-level DOM (segment buttons, timeline scrub, A/B markers);
    // nothing here depends on clicking the iframe itself.
    div.style.cssText = 'width:100%;height:100%;pointer-events:none;';
    host.appendChild(div);
    var endT  = segStart + segDur;
    var paused = false;

    // (zip0124) Respect ytPrivacy setting; see _ytHost computation in
    // mountYouTubeClip (top of this file). Recomputed here so live setting
    // changes take effect for editor sessions opened later.
    var _ytPrivacy2 = (typeof window.getSetting === 'function')
      ? window.getSetting('ytPrivacy') : null;
    var _ytHost2 = _ytPrivacy2 === 'nocookie'
      ? 'https://www.youtube-nocookie.com'
      : 'https://www.youtube.com';

    var player = new YT.Player('v2host_yt', {
      videoId: vid,
      host: _ytHost2,
      playerVars: {
        autoplay: 1, controls: 0, disablekb: 1, fs: 0, rel: 0,
        modestbranding: 1, playsinline: 1, start: Math.floor(seekSec),
        iv_load_policy: 3, endscreen: 0, cc_load_policy: 0,
        origin: window.location.origin || window.location.hostname || 'localhost'
      },
      events: {
        onReady: function(ev) {
          if (currentMute) ev.target.mute(); else ev.target.unMute();
          ev.target.seekTo(seekSec, true);
          ev.target.playVideo();
          ev.target._salPaused = false;
          if (onDurationReady) {
            try {
              var d = ev.target.getDuration();
              if (d > 0) onDurationReady(d);
            } catch(ex) {}
          }
          if (loopSeg === false) {
            setTimeout(function() {
              try { ev.target.pauseVideo(); ev.target._salPaused = true; paused = true; } catch(ex) {}
            }, 1500);
          }
        },
        onStateChange: function(ev) {
          if (paused || ev.target._salPaused) return;
          if (loopSeg === true && ev.data === YT.PlayerState.ENDED) {
            ev.target.seekTo(segStart, true); ev.target.playVideo();
          }
        }
      }
    });

    if (loopSeg === true) {
      window.seeLearnVideoTimers['v2host'] = setInterval(function() {
        try {
          if (paused || player._salPaused) return;
          var t = player.getCurrentTime();
          var seg = segs[activeSegIdx];
          var endT2 = seg.start + seg.dur;
          // UPPER-BOUND ONLY — removing lower-bound prevents snap-to-start on spacebar resume
          if (t >= endT2 - 0.2) {
            player.seekTo(seg.start, true); player.playVideo();
          }
        } catch(ex) {}
      }, 100);
    }
    window.seeLearnVideoPlayers['v2host'] = player;
  }

  async function _mountVimeoEditor(segStart, segDur, seekSec, loopSeg, onDurationReady) {
    await loadVimeoApiOnce();
    host.innerHTML = '';
    var div = document.createElement('div');
    div.style.cssText = 'width:100%;height:100%;position:absolute;top:0;left:0;pointer-events:none;';
    host.appendChild(div);
    var endT   = segStart + segDur;
    var paused = false;

    var player = new Vimeo.Player(div, {
      url: window.normalizeVimeoUrl(it.link), autoplay: true, muted: currentMute,
      controls: false, loop: false, autopause: false, transparent: false, background: false
    });

    player.ready().then(function() {
      var iframe = div.querySelector('iframe');
      if (iframe) { iframe.style.width = '100%'; iframe.style.height = '100%'; }
      if (currentMute) player.setVolume(0); else player.setVolume(1);
      player.setCurrentTime(seekSec);
      player.play();
      if (onDurationReady) {
        player.getDuration().then(function(d) { if (d > 0) onDurationReady(d); }).catch(function(){});
      }
      if (loopSeg === false) {
        setTimeout(function() { player.pause().catch(function(){}); paused = true; }, 1500);
      }
      if (loopSeg === true) {
        window.seeLearnVideoTimers['v2host'] = setInterval(function() {
          if (paused) return;
          player.getCurrentTime().then(function(t) {
            var seg = segs[activeSegIdx];
            var endT2 = seg.start + seg.dur;
            // UPPER-BOUND ONLY
            if (t >= endT2 - 0.2) {
              player.setCurrentTime(seg.start); player.play();
            }
          }).catch(function(){});
        }, 100);
      }
    });

    player.on('ended', function() {
      if (!paused && loopSeg) { player.setCurrentTime(segStart); player.play(); }
    });

    window.seeLearnVideoPlayers['v2host'] = player;
  }

  // ── Debounced mount ───────────────────────────────────────────────────────
  var mountDebounce;
  var pendingMountType = 'start';
  function scheduleMount(type) {
    pendingMountType = type || 'start';
    clearTimeout(mountDebounce);
    mountDebounce = setTimeout(function() {
      if (pendingMountType === 'end') mountEndPreview();
      else mountLoop();
    }, 500);
  }

  // ── Scrubber position polling ─────────────────────────────────────────────
  var scrubTimer = setInterval(function() {
    var p = window.seeLearnVideoPlayers['v2host'];
    if (!p) return;
    if (typeof p.getCurrentTime === 'function') {
      var t = p.getCurrentTime();
      if (t && typeof t.then === 'function') t.then(function(v) { if (v !== null) renderTimeline(v); });
      else if (typeof t === 'number' && t > 0) renderTimeline(t);
    }
  }, 300);

  // ── Save / Close ──────────────────────────────────────────────────────────
  function closeEditor() {
    clearInterval(scrubTimer);
    clearTimeout(mountDebounce);
    // (dev0980) Closing within 200ms of a wheel adjust: save it now, skip replay.
    if (_wheelSettle) { clearTimeout(_wheelSettle); _wheelSettle = null; persistEditorState(); }
    window.stopCellVideoLoop('v2host');
    if (window.menuWrap) window.menuWrap.style.display = '';  // restore HM
    overlay.remove();
    document.removeEventListener('keydown', handleKey, true);
  }

  function saveEditor() {
    readInputs();
    var newVidRange   = window.serializeSegments(segs);
    var newVidComment = segs.map(function(s) { return s.comment || ''; }).join(', ');
    var newMute       = iMute.checked ? '1' : '0';
    // (dev0352) Stamp DateModified on save — a saved segment/mute edit is a row
    // change. Match isoNow()'s "YYYY-MM-DD HH:MM:SS" format so it sorts cleanly.
    var _nowISO = (typeof isoNow === 'function') ? isoNow()
      : new Date().toISOString().slice(0, 19).replace('T', ' ');

    // Update it (the linksData object reference) directly
    it.VidRange      = newVidRange;
    it.VidComment    = newVidComment;
    it.Mute          = newMute;
    it.DateModified  = _nowISO;

    // CRITICAL: scrubUnderscores() in saveData() reassigns linksData to a NEW array,
    // orphaning the 'it' reference. So we must find the entry by index in linksData
    // and update it there BEFORE anything reassigns linksData.
    var idx = linksData ? linksData.indexOf(it) : -1;
    if (idx === -1 && linksData) {
      // Fallback: find by link+cell identity
      idx = linksData.findIndex(function(r) {
        return r.link === it.link && r.cell === it.cell;
      });
    }
    if (idx !== -1 && linksData) {
      linksData[idx].VidRange      = newVidRange;
      linksData[idx].VidComment    = newVidComment;
      linksData[idx].Mute          = newMute;
      linksData[idx].DateModified  = _nowISO;
    }

    // Also update Tabulator row so syncTab() doesn't overwrite
    if (window._salTab) {
      try {
        var rows = window._salTab.getRows();
        for (var ri = 0; ri < rows.length; ri++) {
          var rd = rows[ri].getData();
          if (rd.link === it.link && rd.cell === it.cell) {
            rows[ri].update({ VidRange: newVidRange, VidComment: newVidComment, Mute: newMute, DateModified: _nowISO });
            break;
          }
        }
      } catch(ex) {}
    }

    // Write directly to localStorage (skipSync=true avoids syncTab overwriting,
    // and we've already updated linksData[idx] above before any reassignment)
    if (window.saveData) {
      window.saveData(true);
    } else {
      var s = JSON.stringify(linksData);
      localStorage.setItem('seeandlearn-links', s);
      localStorage.setItem('sal-edited', Date.now().toString());
    }
    closeEditor();
    if (window.renderTableEditor && document.getElementById('tableEditor'))
      window.renderTableEditor();
    if (window.renderGrid) window.renderGrid();
  }

  document.getElementById('v2save').addEventListener('click',  saveEditor);
  document.getElementById('v2close').addEventListener('click', closeEditor);

  // ── Re-order segments by start time, preserving comment alignment ─────────
  document.getElementById('v2reorder').addEventListener('click', function() {
    if (segs.length < 2) return;  // nothing to reorder
    // Sort by start time
    var sorted = segs.slice().sort(function(a, b) { return a.start - b.start; });
    // Check if already ordered
    var changed = sorted.some(function(s, i) { return s !== segs[i]; });
    if (!changed) { return; }  // already in order, nothing to do
    segs.splice(0, segs.length);
    sorted.forEach(function(s) { segs.push(s); });
    activeSegIdx = 0;
    iStart.value = segs[0].start;
    iDur.value   = segs[0].dur;
    updateSegData();
    renderSegTabs();
    mountLoop();
  });

  // Shared download helper — appends to overlay (not body) to avoid z-index issues
  function downloadText(filename, content) {
    var blob = new Blob([content], {type:'text/plain'});
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.style.display = 'none';
    overlay.appendChild(a);
    a.click();
    setTimeout(function() { overlay.removeChild(a); URL.revokeObjectURL(a.href); }, 1000);
  }

  // Sanitize cname for use in filenames
  function safeFilename(s) {
    return (s || 'video').replace(/[^a-zA-Z0-9_\-]/g, '_').replace(/_+/g, '_').slice(0, 40);
  }

  // ── ffmpeg Windows .bat — frame-accurate (re-encode) + concat, all in one file ──
  document.getElementById('v2ffmpeg').addEventListener('click', function() {
    if (!segs.length) return;
    var cname = safeFilename(it.cname || it.cell || 'video');
    var ytMatch = it.link.match(/(?:v=|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    var inputFile = ytMatch ? (ytMatch[1] + '.mp4') : 'input.mp4';
    var outputFile = cname + '_merged.mp4';
    var concatFile = 'concat_' + cname + '.txt';

    var bat = [];
    bat.push('@echo off');
    bat.push('setlocal');
    bat.push('rem ─── ffmpeg frame-accurate segment merge ───');
    bat.push('rem cname:  ' + (it.cname || ''));
    bat.push('rem source: ' + inputFile + '   (place in same folder as this .bat)');
    bat.push('rem output: ' + outputFile);
    bat.push('rem Uses -c:v libx264 -crf 18 for frame-accurate cuts (re-encode, high quality)');
    bat.push('');
    bat.push('set INPUT=' + inputFile);
    bat.push('set OUTPUT=' + outputFile);
    bat.push('');

    // Step 1: extract each segment (frame-accurate via re-encode)
    var tempFiles = [];
    segs.forEach(function(seg, i) {
      var end = parseFloat((seg.start + seg.dur).toFixed(3));
      var tmp = cname + '_seg' + String(i+1).padStart(2,'0') + '.mp4';
      var label = seg.comment ? '  rem ' + seg.comment : '';
      tempFiles.push(tmp);
      bat.push('echo Extracting segment ' + (i+1) + ' of ' + segs.length +
        (seg.comment ? ' (' + seg.comment + ')' : '') + '...');
      bat.push('ffmpeg -y -ss ' + seg.start + ' -to ' + end +
        ' -i "%INPUT%" -c:v libx264 -crf 18 -c:a aac "' + tmp + '"' + label);
    });

    bat.push('');
    bat.push('echo Writing concat list...');
    bat.push('(');
    tempFiles.forEach(function(f) { bat.push("  echo file '" + f + "'"); });
    bat.push(') > "' + concatFile + '"');

    bat.push('');
    bat.push('echo Joining segments...');
    bat.push('ffmpeg -y -f concat -safe 0 -i "' + concatFile + '" -c copy "%OUTPUT%"');

    bat.push('');
    bat.push('echo Cleaning up...');
    bat.push('del "' + concatFile + '"');
    tempFiles.forEach(function(f) { bat.push('del "' + f + '"'); });

    bat.push('');
    bat.push('echo.');
    bat.push('echo Done: %OUTPUT%');
    bat.push('pause');
    bat.push('endlocal');

    downloadText(cname + '.bat', bat.join('\r\n'));
  });

  // ── LosslessCut .llc project file ─────────────────────────────────────────
  document.getElementById('v2llc').addEventListener('click', function() {
    if (!segs.length) return;
    var cname = safeFilename(it.cname || it.cell || 'video');
    var ytMatch = it.link.match(/(?:v=|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    var mediaFile = ytMatch ? (ytMatch[1] + '.mp4') : (cname + '.mp4');

    // JSON5 format that LosslessCut expects
    var lines = [];
    lines.push('{');
    lines.push('  version: 1,');
    lines.push('  mediaFileName: "' + mediaFile + '",');
    lines.push('  cutSegments: [');
    segs.forEach(function(seg, i) {
      var end = parseFloat((seg.start + seg.dur).toFixed(6));
      var name = (seg.comment || '').replace(/"/g, '\\"');
      var comma = (i < segs.length - 1) ? ',' : '';
      lines.push('    {');
      lines.push('      start: ' + seg.start + ',');
      lines.push('      end: ' + end + ',');
      lines.push('      name: "' + name + '",');
      lines.push('    }' + comma);
    });
    lines.push('  ],');
    lines.push('}');

    downloadText(cname + '.llc', lines.join('\n'));
  });

  // Caption toggle for VideoEdit
  var ccOnEdit = false;
  function applyCCState() {
    var on = ccOnEdit;
    var btn = document.getElementById('v2b-cc');
    if (btn) {
      btn.style.background = on ? 'rgba(0,100,0,0.5)' : 'rgba(0,60,0,0.3)';
      btn.style.color = on ? '#4f8' : '#8a8';
      btn.style.borderColor = on ? '#4f8' : '#8a8';
    }
    var p = getEditorPlayer();
    if (!p) return;
    if (typeof p.loadModule === 'function') {
      try {
        if (on) { p.loadModule('captions'); p.setOption('captions','track',{languageCode:'en'}); }
        else p.unloadModule('captions');
      } catch(ex) {}
    } else if (p.enableTextTrack) {
      try {
        if (on) p.enableTextTrack('en').catch(function(){});
        else p.disableTextTrack().catch(function(){});
      } catch(ex) {}
    }
  }
  var bcc = document.getElementById('v2b-cc');
  if (bcc) bcc.addEventListener('click', function() { ccOnEdit = !ccOnEdit; applyCCState(); });

  // Bottom mute button — mirrors the top checkbox.
  // (zip0132) Apply mute directly to the live player via mute()/unMute()
  // (YT) or setMuted()/setVolume() (Vimeo). The previous implementation
  // remounted the player on every M press, which caused a flash and didn't
  // always actually change audio (because the new player's onReady handler
  // ran asynchronously and could be racing with browser autoplay policies).
  // Direct calls take effect immediately.
  var bMute = document.getElementById('v2b-mute');
  var bRowMute = document.getElementById('v2b-rowmute');  // (zip0151)
  function applyMuteToLivePlayer() {
    var p = getEditorPlayer();
    if (!p) return false;
    try {
      if (currentMute) {
        if (typeof p.mute === 'function') p.mute();
        else if (typeof p.setMuted === 'function') p.setMuted(true);
        else if (typeof p.setVolume === 'function') p.setVolume(0);
      } else {
        if (typeof p.unMute === 'function') p.unMute();
        else if (typeof p.setMuted === 'function') p.setMuted(false);
        else if (typeof p.setVolume === 'function') p.setVolume(1);
      }
      return true;
    } catch (_) { return false; }
  }
  function refreshMuteButtonStyle() {
    if (!bMute) return;
    // (zip0143) SVG icon (helper defined in index.html). Falls back to
    // emoji on the unlikely chance the helper is missing.
    bMute.innerHTML = window.muteIconHTML
      ? window.muteIconHTML(!!currentMute)
      : (currentMute ? '🔇' : '🔊');
    bMute.style.borderColor = currentMute ? '#f88' : '#888';
    bMute.style.color = currentMute ? '#f88' : '#ccc';
  }
  // (zip0151) Refresh the row-mute preference button's text + styling
  // from iMute.checked (the source of truth for the saved Mute field).
  function refreshRowMuteButton() {
    if (!bRowMute) return;
    var muted = iMute.checked;
    bRowMute.textContent = muted ? 'Currently Muted' : 'Currently Unmuted';
    bRowMute.style.borderColor = muted ? '#f88' : '#fa8';
    bRowMute.style.color       = muted ? '#f88' : '#fa8';
    bRowMute.style.background  = muted ? 'rgba(80,0,0,0.3)' : 'rgba(80,40,0,0.35)';
  }
  if (bMute) {
    refreshMuteButtonStyle();
    bMute.addEventListener('click', function() {
      // (zip0151) M button is now PLAYBACK-only. It used to also write
      // to iMute.checked which got saved as row.Mute — that conflated
      // two distinct concepts (current playback audio vs the row's
      // saved auto-mute preference). The new "Currently Unmuted/Muted"
      // button (bRowMute) is the row-preference toggle. M only flips
      // the live audio for this editing session.
      currentMute = !currentMute;
      refreshMuteButtonStyle();
      // Try direct call first; fall back to remount only if no live player.
      if (!applyMuteToLivePlayer()) mountLoop();
    });
  }
  // (zip0151) Currently Unmuted/Muted button — toggles the row's
  // permanent Mute preference. iMute is the hidden checkbox that
  // saveEditor() reads, so we flip it and dispatch 'change' so the
  // existing change listener handles persistence + auto-save.
  if (bRowMute) {
    refreshRowMuteButton();
    bRowMute.addEventListener('click', function() {
      iMute.checked = !iMute.checked;
      refreshRowMuteButton();
      // Fire iMute's change handler so the editor's save pipeline runs.
      try {
        var ev = new Event('change', { bubbles: true });
        iMute.dispatchEvent(ev);
      } catch (_) {}
    });
  }
  // (zip0151) iMute change still drives playback (legacy callers may
  // still toggle the hidden checkbox). It also refreshes both buttons
  // to stay in sync. NOTE: change to iMute now ONLY affects current
  // playback if the user wants — to update saved row.Mute they go
  // through saveEditor as before.
  iMute.addEventListener('change', function() {
    currentMute = iMute.checked;
    refreshMuteButtonStyle();
    refreshRowMuteButton();
    if (!applyMuteToLivePlayer()) mountLoop();
  });

  // (dev1132) ▣ SingleFrame button, under the VidRange value — see
  // salSingleFrameT. Sets the active segment's start AND end to the frame on
  // screen (duration 0, the single-frame signal; a new segment when there is
  // none) and freezes E on it. (dev1135) It also keeps the frame as a 'j' row,
  // in the background (salKeepSingleFrame). Lit while the active segment is a
  // single frame. Start ◀ ▶ then move the frame; Duration +1 makes it a range.
  function paintSingleFrameChip() {
    var b = document.getElementById('v2b-sf');
    if (!b) return;
    var seg = segs[activeSegIdx];
    var on = !!(seg && seg.dur === 0);
    b.textContent = on ? '▣ SingleFrame ' + fmt(seg.start) + 's' : '▣ SingleFrame';
    b.style.border     = '1px solid ' + (on ? '#fd4' : '#666');
    b.style.color      = on ? '#fd4' : '#bbb';
    b.style.background = on ? 'rgba(90,70,0,0.45)' : 'rgba(40,40,40,0.6)';
    b.style.fontWeight = on ? 'bold' : 'normal';
  }
  // The frame on screen: the player's time (a number, or a Promise on Vimeo).
  function withShownTime(cb) {
    var seg = segs[activeSegIdx];
    var fallback = seg ? seg.start : 0;
    var p = getEditorPlayer(), t = null;
    try { t = (p && typeof p.getCurrentTime === 'function') ? p.getCurrentTime() : null; } catch (_) {}
    if (t && typeof t.then === 'function') {
      t.then(function(v) { cb(typeof v === 'number' && v > 0 ? v : fallback); },
             function() { cb(fallback); });
    } else cb(typeof t === 'number' && t > 0 ? t : fallback);
  }
  function setSingleFrame() {
    withShownTime(function(t) {
      t = fmt(Math.max(0, t));
      if (!segs.length) { segs.push({ start: t, dur: 0 }); activeSegIdx = 0; }
      else { segs[activeSegIdx].start = t; segs[activeSegIdx].dur = 0; }
      iStart.value = t;
      iDur.value = 0;
      updateSegData();               // repaints tabs, timeline and the chip, and saves
      editorSeekFreeze(t);
      window.salKeepSingleFrame(it, t);   // (dev1135) background keeper copy + 'j' row
    });
  }
  var bSF = document.getElementById('v2b-sf');
  if (bSF) {
    paintSingleFrameChip();
    bSF.addEventListener('click', setSingleFrame);
  }

  // Speed slider (single binding — top slider was removed in zip0116)
  if (iSpeed) {
    iSpeed.addEventListener('input', function() {
      var spd = parseFloat(iSpeed.value);
      if (iSpeedVal) iSpeedVal.textContent = spd + 'x';
      var p = getEditorPlayer();
      if (p && typeof p.setPlaybackRate === 'function') p.setPlaybackRate(spd);
    });
  }
  host.addEventListener('click', function(e) {
    if (!e.ctrlKey) return;
    e.preventDefault(); e.stopPropagation();
    var p = getEditorPlayer();
    function insertAtTime(t) {
      var insertSec = fmt(Math.max(0, t));
      // Smart duration: 5s if ≥5s of video remains, else 1s, else use remaining
      var remaining = totalVideoDur ? Math.max(0, totalVideoDur - insertSec) : 9999;
      var insertDur = remaining >= 5 ? 5 : remaining >= 1 ? 1 : 5;
      segs.push({ start: insertSec, dur: insertDur });
      segsChanged(segs.length - 1);
      vrPrev.textContent = 'New seg at ' + insertSec + 's — ' + window.serializeSegments(segs);
    }
    if (p && typeof p.getCurrentTime === 'function') {
      var t = p.getCurrentTime();
      if (t && typeof t.then === 'function') t.then(function(v) { insertAtTime(v || 0); });
      else insertAtTime(typeof t === 'number' ? t : 0);
    } else if (p && p.getCurrentTime) {
      p.getCurrentTime().then(function(v) { insertAtTime(v || 0); }).catch(function() { insertAtTime(0); });
    } else {
      // No player ready — insert after last segment
      var last = segs[segs.length - 1];
      insertAtTime(last.start + last.dur + 2);
    }
  });

  // (zip0131/0132) Double-click = two-press segment creation.
  //
  // Workflow: pause with Space, scrub or click to find rough start, double-
  // click; scrub or click to find rough end, double-click again. The new
  // segment is added and becomes active.
  //
  // Where you double-click determines what time is captured:
  //   - On the TIMELINE (bottom strip): the X position at the click
  //   - On the VIDEO HOST: the player's current playback time
  //
  // State (_pendingSegStart) is per-E-session; closing E discards an
  // incomplete pending start. A toast after the first press tells the
  // user the system is waiting.
  var _pendingSegStart = null;

  function recordDblclickTime(t) {
    var sec = fmt(Math.max(0, t));
    if (_pendingSegStart === null) {
      _pendingSegStart = sec;
      if (window.toast) window.toast(
        'Segment start: ' + sec + 's\n'
        + 'Position to end, double-click again.',
        3500
      );
    } else {
      var startSec = _pendingSegStart;
      var endSec   = sec;
      _pendingSegStart = null;
      if (endSec === startSec) {
        if (window.toast) window.toast('Start and end are the same — segment cancelled.', 2000);
        return;
      }
      var segStart = Math.min(startSec, endSec);
      var segDur   = Math.abs(endSec - startSec);
      segs.push({ start: fmt(segStart), dur: fmt(segDur) });
      segsChanged(segs.length - 1);
      vrPrev.textContent = 'New seg ' + segStart + 's + ' + segDur + 's — ' + window.serializeSegments(segs);
      if (window.toast) window.toast(
        '✓ Segment created: ' + fmt(segStart) + 's + ' + fmt(segDur) + 's',
        2000
      );
    }
  }

  // Host dblclick: use current playback time.
  host.addEventListener('dblclick', function(e) {
    if (e.target.closest && e.target.closest('button, input, select, textarea')) return;
    e.preventDefault(); e.stopPropagation();
    var p = getEditorPlayer();
    if (p && typeof p.getCurrentTime === 'function') {
      var t = p.getCurrentTime();
      if (t && typeof t.then === 'function') t.then(function(v) { recordDblclickTime(v || 0); });
      else recordDblclickTime(typeof t === 'number' ? t : 0);
    } else if (p && p.getCurrentTime) {
      p.getCurrentTime().then(function(v) { recordDblclickTime(v || 0); }).catch(function() { recordDblclickTime(0); });
    } else {
      recordDblclickTime(0);
    }
  });

  // Timeline dblclick: use the time at the X position.
  timeline.addEventListener('dblclick', function(e) {
    e.preventDefault(); e.stopPropagation();
    recordDblclickTime(timelineSecFromEvent(e));
  });

  // ── Keyboard ──────────────────────────────────────────────────────────────
  function handleKey(e) {
    // Never intercept keys when focus is in an input or textarea
    var isInp = document.activeElement &&
      (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA');

    if (e.ctrlKey && e.key.toLowerCase() === 's') {
      // If mini comment editor is open, let it handle ^S (its listener saves+closes the popup)
      if (document.getElementById('v2comment-popup')) return;
      e.preventDefault(); e.stopPropagation(); saveEditor(); return;
    }

    // (dev0506→dev0507) s = mark THIS YouTube row portrait (P/S=1). NOTE: when E is
    // opened the standard way, core.js's _veEarlyClaimKeyHandler claims 's' and routes
    // it to veKeyHandler (core.js) — so the LIVE implementation lives there now. This
    // block is a fallback for any path where the early-claim wrapper isn't installed.
    // Acts only on YouTube video rows; bare 's' (no modifiers, not in an input).
    if ((e.key === 's' || e.key === 'S') && !e.ctrlKey && !e.metaKey && !e.altKey && !isInp) {
      e.preventDefault(); e.stopPropagation();
      var _lk = (it && it.link) || '';
      var _isYT = /youtu\.be|youtube\.com/i.test(_lk)
        || (window.getYouTubeId && window.getYouTubeId(_lk));
      if (!_isYT) { if (window.toast) window.toast('Not a YouTube row — P/S unchanged', 1600); return; }
      var _psCol = (typeof getModeCol === 'function') ? getModeCol() : 'Mode';
      it[_psCol] = 'P';
      it.DateModified = (typeof isoNow === 'function') ? isoNow() : new Date().toISOString();
      if (typeof save === 'function') save();
      if (window.toast) window.toast('✓ Marked portrait (Mode=P): ' + (it.VidTitle || _lk.slice(0, 40)), 1600);
      return;
    }

    // T = save and return to Table (with or without Alt)
    if ((e.key === 't' || e.key === 'T') && !e.ctrlKey && !e.metaKey && !isInp) {
      e.preventDefault(); e.stopPropagation();
      saveEditor();
      closeEditor();
      window._cameFromGrid = false;
      if (window.buildTable) window.buildTable();
      return;
    }
    
    // G = save and return to Grid (with or without Alt)
    if ((e.key === 'g' || e.key === 'G') && !e.ctrlKey && !e.metaKey && !isInp) {
      e.preventDefault(); e.stopPropagation();
      saveEditor();
      closeEditor();
      if (window.buildTable) window.buildTable();
      if (window.gridShow) window.gridShow();
      return;
    }
    
    // (dev0344) Esc = save and return to Table (mirrors the T key). Re-enabled
    // per user request (was a no-op since zip0186). If the segment-comment popup
    // is open, leave it for the popup's own Esc handler and don't close Ev.
    if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey) {
      if (document.getElementById('v2comment-popup')) return;
      e.preventDefault(); e.stopImmediatePropagation();
      saveEditor();
      closeEditor();
      window._cameFromGrid = false;
      if (window.buildTable) window.buildTable();
      return;
    }
    if ((e.key === ' ' || e.key === 'Spacebar') && !isInp) {
      e.preventDefault(); e.stopPropagation();
      var p = getEditorPlayer();
      if (!p) return;
      if (p._salPaused) {
        // Resume — loop interval is still running (just skipping due to _salPaused flag)
        scrubShield.style.display = 'none';
        p._salPaused = false;
        if (typeof p.playVideo === 'function') { try { p.playVideo(); } catch(ex) {} }
        else if (p.play) p.play().catch(function(){});
      } else {
        // Pause: mark paused flag (interval already checks this and skips),
        // do NOT call suspendLoop() so the loop timer is preserved for resume
        p._salPaused = true;
        scrubShield.style.display = 'block';
        if (typeof p.pauseVideo === 'function') {
          try { p.pauseVideo(); } catch(ex) {}
        } else if (p.pause) {
          p.pause().catch(function(){});
        }
      }
      return;
    }
    // (zip0185) Tab in Ev: if focus is already inside the A panel, let the
    // browser cycle natively through A's fields. Otherwise jump focus into
    // A's first field. Replaces the old "cycle segments" behavior.
    if (e.key === 'Tab') {
      var _ae  = document.activeElement;
      var _anEl = document.getElementById('browseOverlay');
      var _inA = _ae && _anEl && _anEl.contains(_ae);
      if (_inA) return; // browser default Tab cycles within A
      e.preventDefault(); e.stopPropagation();
      var _firstA = (_anEl && _anEl.querySelector('#brTagChips input'))
                 || (_anEl && _anEl.querySelector('#brt1'))
                 || (_anEl && _anEl.querySelector('input,textarea,select,button'));
      if (_firstA) _firstA.focus();
      return;
    }

    // ── ArrowUp / ArrowDown: navigate visible T-table rows ─────────────────
    // (zip0131) When index.html's veKeyHandler is active, ArrowUp/ArrowDown
    // are now handled there as N/J aliases (so they share the same
    // filter-aware _brRows walking logic). This handler short-circuits in
    // that case to avoid double-handling. Falls back to the legacy
    // sortedIdx-only walk when there's no veKeyHandler (shouldn't happen in
    // current builds but kept for safety).
    var k = e.key;
    if ((k === 'ArrowUp' || k === 'ArrowDown') && !isInp) {
      // Defer to index.html's handler if present — it's filter-aware.
      if (window._veActiveKeyHandler) return;

      e.preventDefault(); e.stopPropagation();
      var dir = (k === 'ArrowDown') ? 1 : -1;
      var ld  = window.linksData || [];
      if (!ld.length) return;

      // Resolve current row's data-index by identity, fallback to link+cell
      var curDi = ld.indexOf(it);
      if (curDi === -1) {
        curDi = ld.findIndex(function(r) {
          return r && r.link === it.link && r.cell === it.cell;
        });
      }
      if (curDi === -1) return;

      // Map data-index → visible index
      var si = window.sortedIdx;
      var visLen = si ? si.length : ld.length;
      function diToVi(di) {
        if (!si) return di;
        return si.indexOf(di);
      }
      function viToDi(vi) {
        return window.vr ? window.vr(vi) : vi;
      }

      // Use stashed walk-position if we've been stepping past non-video rows
      // in the same direction on the same source row; else start from current.
      var startVi;
      if (window._eArrowWalk &&
          window._eArrowWalk.sourceDi === curDi &&
          window._eArrowWalk.dir === dir) {
        startVi = window._eArrowWalk.lastVi;
      } else {
        startVi = diToVi(curDi);
        if (startVi === -1) return;
        window._eArrowWalk = { sourceDi: curDi, dir: dir, lastVi: startVi };
      }

      var nextVi = startVi + dir;
      while (nextVi >= 0 && nextVi < visLen) {
        var nextDi = viToDi(nextVi);
        var nextRow = ld[nextDi];
        if (!nextRow) { nextVi += dir; continue; }
        if (window.isVideoRow && window.isVideoRow(nextRow)) {
          // Found next video row → hop into E on it
          window._eArrowWalk = null;
          saveEditor();
          closeEditor();
          setTimeout(function() {
            window.openVideoEditor(nextRow);
          }, 30);
          return;
        }
        // Non-video: toast link (truncated) and advance walk position
        window._eArrowWalk.lastVi = nextVi;
        var link = String(nextRow.link || '').trim();
        var shown = link ? (link.length > 60 ? link.slice(0, 57) + '...' : link) : '(no link)';
        if (window.toast) window.toast('Not video: ' + shown, 1800);
        return;
      }

      // Reached top/bottom
      window._eArrowWalk = null;
      if (window.toast) window.toast(dir > 0 ? 'No more rows below' : 'No more rows above', 1500);
      return;
    }
  }
  document.addEventListener('keydown', handleKey, true);

  // ── Initial render ────────────────────────────────────────────────────────
  if (segs.length === 0) {
    // No segments yet — mount video in free-play from start, show guidance
    iStart.value = '';
    iDur.value   = '';
    renderSegTabs();
    renderTimeline();
    vrPrev.textContent = 'No segments — Ctrl+click video or timeline to define first segment';
    // (dev0530) Free-play mode: mount and play straight through — NO segment
    // loop and NO 1.5s warm-up pause. The old code mounted with loopSeg=false
    // (which arms a 1.5s auto-pause), then tried to paper over it with a 2s
    // "resume" timer — so a no-segment video visibly PLAYED, PAUSED ~1.5s in,
    // then resumed: the "pauses after one second" stutter. 'free' arms neither
    // the pause nor the loop, so the video just plays until its end or spacebar.
    _mountEditorPlayer(0, 0, 0, 'free', onTotalDurKnown);
  } else {
    iStart.value = segs[0].start;
    iDur.value   = segs[0].dur;
    renderSegTabs();
    renderTimeline();
    mountLoop();   // start looping the first segment
  }
};
