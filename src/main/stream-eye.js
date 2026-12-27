// Mayorly stream eye. While Mayorly says a stream rule is running ("the streamer dies"), it reads
// this page's own video twice a second and hands Mayorly, on this computer, a grid of colour and
// light: 32 x 18 cells, three numbers each; for a GTA stream also the middle of the frame as two
// masks of white and red light, one bit a pixel, where GTA writes WASTED. Never your screen, never a picture. Otherwise it only
// says hello every few seconds while a video plays, so Mayorly knows the tab is there. When a death
// switches you away, Mayorly may ask it to mute the stream, and to unmute it when you come back.
// It also says when you bring a live stream page to the front (the window gains focus), so
// Mayorly can put its stream task on the desk. The newest copy in a page wins: the extension
// puts one into open stream tabs when it is installed or reloaded, and an older one steps aside.
// On YouTube it also holds the video on screen while Mayorly has this computer's screen black for an
// eye break, and lets it go on from there when that is over.

/** RGBA pixels of a w x h frame in; per cell of a 32 x 18 grid: colourfulness, brightness, lit share. */
function mayorlyGrid(data, w, h) {
  var GW = 32
  var GH = 18
  var chroma = new Uint8Array(GW * GH)
  var luma = new Uint8Array(GW * GH)
  var lit = new Uint8Array(GW * GH)
  var cw = w / GW
  var ch = h / GH
  for (var r = 0; r < GH; r++) {
    var y0 = Math.round(r * ch)
    var y1 = Math.round((r + 1) * ch)
    for (var c = 0; c < GW; c++) {
      var x0 = Math.round(c * cw)
      var x1 = Math.round((c + 1) * cw)
      var n = 0
      var nl = 0
      var sumL = 0
      var sumC = 0
      for (var y = y0; y < y1; y++) {
        var row = y * w * 4
        for (var x = x0; x < x1; x++) {
          var i = row + x * 4
          var R = data[i]
          var G = data[i + 1]
          var B = data[i + 2]
          var mx = R > G ? (R > B ? R : B) : G > B ? G : B
          var mn = R < G ? (R < B ? R : B) : G < B ? G : B
          sumL += 0.299 * R + 0.587 * G + 0.114 * B
          n++
          if (mx >= 40) {
            nl++
            sumC += mx - mn
          }
        }
      }
      var k = r * GW + c
      luma[k] = n ? Math.round(sumL / n) : 0
      lit[k] = n ? Math.round((255 * nl) / n) : 0
      chroma[k] = nl && nl >= 0.2 * n ? Math.round(sumC / nl) : 0
    }
  }
  return { chroma: chroma, luma: luma, lit: lit }
}

/**
 * RGBA pixels of a w x h frame in; the middle of it (x 20% to 80%, y 30% to 70%), where GTA writes
 * WASTED, as two masks of one bit a pixel, row by row, the first pixel in the top bit: white pixels
 * (the word, drawn over the red wash, is the only thing on screen that is white and not tinted:
 * an explosion's highlights under the wash are pink, min channel 200 to 230) and bright red ones
 * (the word in red on black), and how many of each. Shapes of light, never a picture.
 */
function mayorlyWord(data, w, h) {
  var x0 = Math.round(0.2 * w)
  var x1 = Math.round(0.8 * w)
  var y0 = Math.round(0.3 * h)
  var y1 = Math.round(0.7 * h)
  var size = Math.ceil(((x1 - x0) * (y1 - y0)) / 8)
  var white = new Uint8Array(size)
  var red = new Uint8Array(size)
  var nw = 0
  var nr = 0
  var k = 0
  for (var y = y0; y < y1; y++) {
    var row = y * w * 4
    for (var x = x0; x < x1; x++, k++) {
      var i = row + x * 4
      var R = data[i]
      var G = data[i + 1]
      var B = data[i + 2]
      var mx = R > G ? (R > B ? R : B) : G > B ? G : B
      var mn = R < G ? (R < B ? R : B) : G < B ? G : B
      if (mn >= 230 && mx - mn <= 30) {
        white[k >> 3] |= 128 >> (k & 7)
        nw++
      } else if (R >= 140 && G <= 120 && B <= 120 && R - (G > B ? G : B) >= 90) {
        red[k >> 3] |= 128 >> (k & 7)
        nr++
      }
    }
  }
  return { white: white, red: red, nw: nw, nr: nr }
}

/**
 * The words of Twitch's ad banner ("xQc is taking an ad break; stick around to support the stream!",
 * "Catch xQc right after this ad break", "This Ad supports Twitch"), in the player's own text: the
 * eye's fallback should Twitch rename the banner's markup. The player's text, never the page's, so a
 * stream title or chat saying "ad break" is not an ad.
 */
function mayorlyAdWords(text) {
  return /taking an ad break|right after this ad break|this ad supports twitch|stick around to support the stream/i.test(text)
}

/**
 * An eye break: the video on screen waits until it is over (MAYOR-107). It asks Mayorly with what it
 * knows and gets its answer as that changes, so the video stops as the screen goes black. `ask(rest)`:
 * the answer, or null when there is none, as when Mayorly quit: over, then. `playing()`: the video on
 * screen that plays, or null. `later(ms)`: a wait. `alive()`: whether this copy is still the page's.
 * Only a video it paused itself goes on, and only while nobody has touched it since.
 */
function mayorlyRest(o) {
  var held = null
  // A break lasts 20 seconds: nothing stays paused for a word that never comes.
  var MOST = 45000
  var limit = null
  var letGo = function () {
    if (limit !== null) clearTimeout(limit)
    limit = null
    if (held) held.removeEventListener('play', letGo)
    held = null
  }
  var goOn = function () {
    var v = held
    letGo()
    if (!v || !v.isConnected || !v.paused || v.ended) return
    var p = v.play()
    if (p && p.catch) p.catch(function () {})
  }
  var hold = function () {
    var v = o.playing()
    if (!v || held) return
    held = v
    v.pause()
    // Played by you, or by the page: yours from then on. Not for the play before it, whose event may still be on its way.
    setTimeout(function () {
      if (held === v) v.addEventListener('play', letGo)
    }, 0)
    limit = setTimeout(goOn, MOST)
  }
  return (async function () {
    var rest = false
    while (o.alive()) {
      // Nothing to pause here, so nothing to ask.
      if (!held && !o.playing()) {
        rest = false
        await o.later(1000)
        continue
      }
      var r = await o.ask(rest)
      if (!o.alive()) break
      var now = !!(r && r.rest === true)
      // One that began a while ago says nothing of a video that began since.
      if (now && !rest && !(r.since > 2500)) hold()
      if (!now) goOn()
      rest = now
      // Mayorly is not running, or is older than this: asked again now and then.
      await o.later(!r ? 5000 : r.none ? 60000 : 200)
    }
    goOn()
  })()
}

if (typeof chrome === 'object' && chrome && chrome.runtime && chrome.runtime.id) {
  ;(function () {
    var V = 1
    // What this eye can do: 2 reads GTA's word when Mayorly asks.
    var EYE = 2
    var W = 320
    var H = 180
    var HELLO = 5000
    var host = location.hostname
    var site = /(^|\.)twitch\.tv$/.test(host)
      ? 'twitch'
      : host === 'tv.youtube.com'
        ? 'youtubetv'
      : /(^|\.)youtube\.com$/.test(host)
        ? 'youtube'
        : /(^|\.)kick\.com$/.test(host)
          ? 'kick'
          : /(^|\.)bilibili\.com$/.test(host)
            ? 'bilibili'
            : /(^|\.)huya\.com$/.test(host)
              ? 'huya'
              : /(^|\.)douyu\.com$/.test(host)
                ? 'douyu'
                : null
    if (!site) return
    // The newest copy of the eye in this page: the one whose mark is on the page.
    var me = Math.random().toString(36).slice(2)
    document.documentElement.setAttribute('data-mayorly-eye', me)
    var mine = function () {
      return document.documentElement.getAttribute('data-mayorly-eye') === me
    }
    // A live stream page: Twitch, Kick, Huya and Douyu always; Bilibili's live rooms; YouTube when its
    // player shows the live badge (paused or behind the live edge too; a video that is not live hides it).
    var live = function () {
      if (site === 'youtube') {
        var badge = document.querySelector('.ytp-live-badge')
        return !!badge && badge.getClientRects().length > 0
      }
      if (site === 'bilibili') return /(^|\.)live\.bilibili\.com$/.test(host)
      // Television is nobody's stream: it is only muted as you leave the couch, and heard again as you come back.
      if (site === 'youtubetv') return false
      return true
    }
    // When the page last came to the front: its window gained focus with this tab showing, focus in
    // its chat or any frame of it included (hasFocus); or, already in front, it turned into a live
    // stream (YouTube moving from a video to a live without a reload). The top frame alone says so.
    var top = window === window.top
    var focusAt = null
    var focusSent = null
    // Whether the last post said an ad was on: a change is said at once, with or without a video
    // the eye can read (an ad in another shape than the stream).
    var adSent = false
    // Whether the last post had a video, and whether one has been sent at all: the first tick and a
    // video going away (a reload, another channel in the same tab) are said at once, so Mayorly
    // never takes the next channel's pre-roll for a break in the stream it saw playing.
    var hadVideo = false
    var first = true
    // A mute asked for while no video played: done on the first one that does.
    var pendingMute = false
    // Sound asked back while the muted video was gone: the same.
    var pendingSound = false
    var hadFocus = false
    var wasLive = false
    var noteFocus = function () {
      if (!top) return
      var has = document.visibilityState === 'visible' && document.hasFocus()
      var isLive = live()
      if ((has && !hadFocus) || (has && isLive && !wasLive)) focusAt = Date.now()
      hadFocus = has
      wasLive = isLive
    }
    window.addEventListener('focus', noteFocus)
    document.addEventListener('visibilitychange', noteFocus)
    noteFocus()
    var armed = false
    var every = 500
    // Mayorly asked for words: the stream is GTA, whose death is the word WASTED.
    var words = false
    // The video this eye muted, so it unmutes only what it muted, never one you muted yourself.
    var mutedBy = null
    var stopped = false
    // Videos the page will not let be read (from another origin), skipped; another on the page can still be.
    var bad = new WeakSet()
    var tainted = false
    var lastTime = -1
    var lastHello = 0
    var costs = []
    var cost = null
    var canvas = null
    var g = null

    var b64 = function (a) {
      var s = ''
      for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i])
      return btoa(s)
    }
    // The game the page says it shows, where the page says it.
    var category = function () {
      var el = site === 'twitch' ? document.querySelector('[data-a-target="stream-game-link"]') : site === 'kick' ? document.querySelector('a[href^="/category/"]') : null
      return el ? (el.textContent || '').trim().slice(0, 80) : null
    }
    // An ad, as the page shows it (what an ad blocker looks for), and what showed it: Twitch's ad
    // banner over the player (data-a-target video-ad-label, data-test-selector ad-banner-default-text
    // in Twitch's own code), its countdown, YouTube's player in an ad; on Twitch also the banner's
    // words inside the player, should its markup change.
    var shown = function (sel) {
      var el = document.querySelector(sel)
      return !!el && el.getClientRects().length > 0
    }
    var adBy = function () {
      if (shown('[data-a-target="video-ad-label"], [data-test-selector="ad-banner-default-text"]')) return 'label'
      if (shown('[data-a-target="video-ad-countdown"]')) return 'countdown'
      if (shown('.html5-video-player.ad-showing')) return 'player'
      if (site === 'twitch') {
        var p = document.querySelector('[data-a-target="video-player"]')
        if (p && mayorlyAdWords(p.innerText || '')) return 'words'
      }
      return null
    }
    var ad = function () {
      return adBy() !== null
    }
    var visible = function () {
      return document.visibilityState === 'visible' || !!document.pictureInPictureElement
    }
    // The stream: the biggest playing video on screen, wide like a game. One that cannot be read
    // only when there is no other, so Mayorly hears that it cannot.
    var video = function () {
      var best = null
      var area = 0
      var unread = null
      var vs = document.querySelectorAll('video')
      for (var i = 0; i < vs.length; i++) {
        var v = vs[i]
        if (v.paused || v.ended || v.readyState < 2 || v.videoWidth < 320 || !v.videoHeight) continue
        var rc = v.getBoundingClientRect()
        var a = Math.max(0, Math.min(rc.right, innerWidth) - Math.max(rc.left, 0)) * Math.max(0, Math.min(rc.bottom, innerHeight) - Math.max(rc.top, 0))
        if (bad.has(v)) {
          unread = { v: v, area: Math.round(a) }
          continue
        }
        var aspect = v.videoWidth / v.videoHeight
        if (aspect < 1.6 || aspect > 1.9) continue
        if (a > area || (document.pictureInPictureElement === v && !best)) {
          best = v
          area = a
        }
      }
      if (best) return { v: best, area: Math.round(area), bad: false }
      return unread ? { v: unread.v, area: unread.area, bad: true } : null
    }
    // Any video playing, whatever its shape: an ad in another shape than the stream still gets muted.
    var anyVideo = function () {
      var vs = document.querySelectorAll('video')
      for (var i = 0; i < vs.length; i++) if (!vs[i].paused && !vs[i].ended) return vs[i]
      return null
    }
    // The player's own mute button, so its icon and remembered volume stay right; else the video itself.
    var muteButton = function () {
      if (site === 'twitch') return document.querySelector('button[data-a-target="player-mute-unmute-button"]')
      if (site === 'youtube' || site === 'youtubetv') {
        var y = document.querySelector('.ytp-mute-button')
        // Its television has controls of its own, and may keep these in the page unseen: then it is the video's own mute.
        return y && (site === 'youtube' || y.getClientRects().length > 0) ? y : null
      }
      return null
    }
    var silent = function (v) {
      return v.muted || v.volume === 0
    }
    var setMuted = function (v, on) {
      if (silent(v) === on) return
      var b = muteButton()
      if (b) b.click()
      else {
        v.muted = on
        return
      }
      setTimeout(function () {
        // Only while the eye still holds this video for a mute; never over a change you made since.
        if (on && mutedBy !== v) return
        if (silent(v) !== on) v.muted = on
      }, 400)
    }
    // Sound back on the video it muted is yours: the eye lets go, and never unmutes what you set
    // from then on. A change that leaves it silent says nothing of you: Twitch sets the volume anew
    // for each ad, and taken for yours that had the stream stay muted as you came back to it. The
    // mark in sessionStorage outlives a reload of the tab, since Twitch and YouTube keep the
    // button's mute as the page's own choice.
    var KEY = 'mayorly-muted'
    var remember = function (on) {
      try {
        if (on) sessionStorage.setItem(KEY, '1')
        else sessionStorage.removeItem(KEY)
      } catch (e) {}
    }
    var onVolume = function () {
      if (mutedBy && !silent(mutedBy)) letGo()
    }
    var letGo = function () {
      if (mutedBy) mutedBy.removeEventListener('volumechange', onVolume)
      mutedBy = null
      remember(false)
    }
    var hold = function (v) {
      mutedBy = v
      v.addEventListener('volumechange', onVolume)
      remember(true)
    }
    var mute = function (v) {
      if (!v || silent(v) || mutedBy) return
      setMuted(v, true)
      hold(v)
    }
    var unmute = function () {
      var v = mutedBy
      if (!v) return
      letGo()
      // Gone from the page with none in its place yet: the next one that plays is heard again.
      if (!v.isConnected) pendingSound = true
      else if (silent(v)) setMuted(v, false)
    }
    // The player may be loaded anew with another video and stay muted: the mute goes along, or there
    // is nothing to undo as you come back. Never while the old one is there: a page has muted
    // previews of its own.
    var follow = function (v) {
      if (!mutedBy || v === mutedBy || mutedBy.isConnected) return
      letGo()
      if (silent(v)) hold(v)
    }
    var post = function (m) {
      return new Promise(function (resolve) {
        try {
          var by = adBy()
          adSent = !!by
          hadVideo = (m.area || 0) > 0 || m.kind === 'tainted'
          first = false
          var msg = { mayorly: 'stream', v: V, eye: EYE, eyeId: me, site: site, title: document.title, category: category(), visible: visible(), ad: !!by, adBy: by, cost: cost, held: !!mutedBy, live: live(), focusAt: focusAt }
          focusSent = focusAt
          for (var k in m) msg[k] = m[k]
          chrome.runtime.sendMessage(msg, function (r) {
            if (chrome.runtime.lastError) return resolve(null)
            resolve(r || null)
          })
        } catch (e) {
          // The extension was reloaded: this copy of the script is orphaned and stops.
          stopped = true
          resolve(null)
        }
      })
    }
    var sample = function (v) {
      if (!canvas) {
        canvas = new OffscreenCanvas(W, H)
        g = canvas.getContext('2d', { willReadFrequently: true })
      }
      var t0 = performance.now()
      g.drawImage(v, 0, 0, W, H)
      var px
      try {
        px = g.getImageData(0, 0, W, H).data
      } catch (e) {
        // A video from another origin: the page will not let it be read. Skip it from now on, and
        // start a clean canvas, since this one can no longer be read either.
        bad.add(v)
        canvas = null
        tainted = true
        return null
      }
      var grid = mayorlyGrid(px, W, H)
      var word = null
      if (words) {
        var m = mayorlyWord(px, W, H)
        // A mask with a few stray pixels is nothing to read: left out.
        word = { w: m.nw >= 40 ? b64(m.white) : null, r: m.nr >= 40 ? b64(m.red) : null }
      }
      costs.push(performance.now() - t0)
      if (costs.length >= 20) {
        cost = Math.round((costs.reduce(function (a, b) { return a + b }, 0) / costs.length) * 10) / 10
        costs = []
      }
      return { grid: { c: b64(grid.chroma), l: b64(grid.luma), t: b64(grid.lit) }, word: word }
    }
    var tick = async function () {
      if (stopped) return
      if (!mine()) {
        stopped = true
        return
      }
      noteFocus()
      var found = video()
      // A tab reloaded while Mayorly had it muted: the mute is still Mayorly's to undo. Back with
      // sound, the mark is stale, and a later mute of yours stays yours.
      if (found && !found.bad && !mutedBy) {
        try {
          if (sessionStorage.getItem(KEY) === '1') {
            if (silent(found.v)) hold(found.v)
            else remember(false)
          }
        } catch (e) {}
      }
      if (found) follow(found.v)
      if (pendingMute && found) {
        pendingMute = false
        mute(found.v)
      }
      if (pendingSound && found) {
        pendingSound = false
        if (silent(found.v)) setMuted(found.v, false)
      }
      var now = Date.now()
      var r = null
      try {
        var adNow = !!adBy()
        if (!found) {
          armed = false
          // Brought to the front with no video playing yet (the home page, a channel loading), an ad
          // coming or going in a video the eye cannot read, the video gone, or the first tick: said at once.
          if (first || hadVideo || focusAt !== focusSent || adNow !== adSent) {
            lastHello = now
            r = await post({ kind: 'hello', area: 0 })
          }
        } else if (focusAt !== focusSent) {
          // Brought to the front: said at once, not at the next hello.
          lastHello = now
          r = await post({ kind: 'hello', area: found.area })
        } else if (found.bad) {
          if (adNow !== adSent || now - lastHello >= HELLO) {
            lastHello = now
            r = await post({ kind: 'tainted', area: found.area })
          }
        } else if (armed && visible() && found.v.currentTime !== lastTime) {
          lastTime = found.v.currentTime
          lastHello = now
          tainted = false
          var got = ad() ? null : sample(found.v)
          r = await post(got ? { kind: 'frame', area: found.area, grid: got.grid, word: got.word } : { kind: tainted ? 'tainted' : 'hello', area: found.area })
        } else if (adNow !== adSent || now - lastHello >= (armed ? 2000 : mutedBy ? 2000 : HELLO)) {
          lastHello = now
          r = await post({ kind: 'hello', area: found.area })
        }
      } catch (e) {
        r = null
      }
      if (r) {
        armed = !!r.armed
        words = !!r.word
        every = Math.max(250, Math.min(5000, Number(r.every) || 500))
        // Muted by a death that switched you away; Mayorly says when to unmute (back on its task, or
        // the rule or muting turned off), and being read again means the same.
        if (r.mute === true) {
          pendingSound = false
          // No video the eye reads (an ad in another shape): whatever plays, else the next that does.
          var mv = found ? found.v : anyVideo()
          if (mv) mute(mv)
          else pendingMute = true
        } else if (r.mute === false || armed) {
          pendingMute = false
          if (mutedBy) unmute()
        }
      }
      if (!stopped) setTimeout(tick, armed ? every : 1000)
    }
    setTimeout(tick, 1000)
    // Music goes on: it is not missed by looking away.
    if (site === 'youtube' && host !== 'music.youtube.com') {
      // The black over a window hides its page as well, so one that was showing a moment ago still counts.
      var hiddenAt = -Infinity
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState !== 'visible') hiddenAt = Date.now()
      })
      mayorlyRest({
        alive: function () {
          return !stopped && mine()
        },
        later: function (ms) {
          return new Promise(function (go) {
            setTimeout(go, ms)
          })
        },
        playing: function () {
          if (!visible() && Date.now() - hiddenAt > 3000) return null
          var best = null
          var most = 0
          var vs = document.querySelectorAll('video')
          for (var i = 0; i < vs.length; i++) {
            var v = vs[i]
            if (v.paused || v.ended || v.readyState < 2) continue
            var rc = v.getBoundingClientRect()
            var a = document.pictureInPictureElement === v ? 1 : Math.max(0, Math.min(rc.right, innerWidth) - Math.max(rc.left, 0)) * Math.max(0, Math.min(rc.bottom, innerHeight) - Math.max(rc.top, 0))
            if (a > most) {
              best = v
              most = a
            }
          }
          return best
        },
        ask: function (rest) {
          return new Promise(function (resolve) {
            try {
              chrome.runtime.sendMessage({ mayorly: 'rest', rest: rest }, function (r) {
                resolve(chrome.runtime.lastError ? null : r || null)
              })
            } catch (e) {
              stopped = true
              resolve(null)
            }
          })
        },
      })
    }
  })()
}
