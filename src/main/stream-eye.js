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
// It need not wait for its next hello to hear of a switch: Mayorly rings as your desk moves, and it asks there and then.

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

/**
 * The sound of the stream, as far as Mayorly has a word in it: quiet while the desk is elsewhere, heard again as it comes back,
 * and whatever the person does to it is theirs. `whose` is its silence: 0, none of Mayorly's; 1, Mayorly's; 2, given back by
 * Mayorly and not heard yet. `o.button(x)`: the mute button of the player that video is in, so that its picture and the volume it
 * keeps stay right, or null where the video itself is turned. `o.mark(on)`, `o.marked()`: a note in the tab that it is silent for
 * Mayorly's sake, which outlives a reload, another copy of this script and a Mayorly started anew. `o.press()`, `o.pressed()`:
 * the moment the sound is turned, kept in the page, and when that was last, by any copy of this script; 0 for never. `o.forget()`:
 * the site's own note of a press of that button, by which its next page begins silent, taken back. `o.fresh`: whether
 * this is the page's first copy of the script. `o.touched()`: whether anybody has touched the page since it was loaded. `o.alive()`: whether this copy is still the page's. `o.after(ms, f)`,
 * `o.clock()` as they say.
 */
function mayorlySound(o) {
  var whose = 0
  // The video it is about, whether that was silent, and when that last changed.
  var v = null
  var was = null
  var changedAt = null
  // When the person's own hand did that, if it was theirs, and when one last gave it its sound.
  var byHand = null
  var gaveAt = -Infinity
  // When it last stopped.
  var stoppedAt = -Infinity
  // Turned, and not done yet: a player takes its time from the press of its button to the sound.
  var doing = null
  var pressedAt = 0
  // The video silenced without the player's button, which was not there yet.
  var bare = null
  // What Mayorly asked for, while it cannot be done yet.
  var asked = null
  var waiting = false
  var handAt = -Infinity
  /** And on a slider, which a player has for its volume. */
  var slidAt = -Infinity
  var down = false
  // How often the player made itself heard again with nobody there, and how often it was given back in vain.
  var again = 0
  var tries = 0
  var backAt = -Infinity
  var claimedAt = null
  var blocked = false

  var silent = function (x) {
    return x.muted || x.volume === 0
  }
  var own = function (to) {
    whose = to
    claimedAt = null
    o.mark(to !== 0)
  }
  // What it is, or is about to be. With a hand in it since, the video alone can say.
  var is = function () {
    if (doing && (doing.v !== v || handAt > doing.at || o.clock() - doing.at > 1000)) doing = null
    return doing ? doing.on : silent(v)
  }
  // Somebody gave it its sound a moment ago, a hand or a press of this script's, and only the volume is still to come: Twitch
  // brings that back after the mute, in an ad half a second later and more. Another press would silence it again. A copy that
  // has only just taken another one's place in an open page cannot know of either.
  var bornAt = o.fresh ? -Infinity : o.clock()
  var rising = function () {
    return !v.muted && v.volume === 0 && o.clock() - Math.max(handAt, o.pressed(), bornAt) < 2000
  }
  var refuse = function () {
    doing = null
    blocked = true
    own(1)
  }
  var turn = function (on) {
    if (is() === on) return
    var x = v
    var mine = (doing = { v: x, on: on, at: o.clock() })
    var played = !x.paused
    // What was silenced on the video itself is heard again the same way: the player knows nothing of it, and a press would
    // only have it think that it is silent.
    var b = !on && bare === x ? null : o.button(x)
    bare = on && !b ? x : null
    pressedAt = o.press()
    if (b) b.click()
    else x.muted = on
    // The site writes a press down for its next page, a few milliseconds later (Twitch and YouTube, seen on 31 December 2026),
    // and that one began silent for Mayorly's sake, with nobody who knew. It was heard here, and so that one shall be.
    if (on && b) {
      o.forget()
      ;[15, 100, 400].forEach(function (ms) {
        o.after(ms, function () {
          if (whose === 1) o.forget()
        })
      })
    }
    // Chrome gives no sound to a page that nobody has touched since it was loaded: it stops the video instead. On with it,
    // silent, then, and heard at the first touch.
    var refused = function () {
      if (on || !played || !x.paused || x.ended || o.touched() || !o.alive()) return false
      // That comes in the moment of its sound. One that stops sooner or later does so for another reason, as for an eye break.
      if (stoppedAt > mine.at && Math.abs(stoppedAt - changedAt) > 40) return false
      refuse()
      x.muted = true
      // The player's own idea of it goes back as well, or its button would show the wrong thing.
      if (b) b.click()
      var p = x.play()
      if (p && p.catch) p.catch(function () {})
      return true
    }
    if (refused()) return
    o.after(150, refused)
    o.after(400, function () {
      if (!o.alive() || doing !== mine || refused()) return
      // The button did nothing: then the video itself. Not over a hand that came after it: once that is off the page.
      if (handAt > mine.at) ask(on, true)
      else if (silent(x) !== on) {
        x.muted = on
        if (!on) o.forget()
      }
    })
  }
  // What its sound is now, and where that is another than before, when it became so and whether by the person's hand.
  var note = function (now, theirs) {
    if (was !== null && now !== was) {
      changedAt = o.clock()
      byHand = theirs ? handAt : null
      if (theirs && !now) gaveAt = handAt
    }
    was = now
  }
  var changed = function () {
    if (!o.alive()) return void (v && v.removeEventListener('volumechange', changed))
    var at = o.clock()
    var now = silent(v)
    var turned = now !== was
    var mine = !!doing && doing.on === now
    if (mine) doing = null
    // Theirs only where their hand came last. After a press of Mayorly's own a player goes on in steps (Twitch's and Kick's volume
    // follows the mute), and those are no hand's, though there was one a moment before (Option+Q with the page in front) or the
    // wheel turns all along: a step that turns nothing counts only once that press is long over, or where it was the slider.
    var hand = at - handAt < 1000 && handAt >= pressedAt && (turned || at - pressedAt > 1000 || slidAt === handAt)
    note(now, hand && !mine)
    // On its way to what it was pressed for last, and not there yet.
    if (doing && !mine && handAt <= doing.at && at - doing.at < 1000) return
    judge(now, mine, hand)
    // What was asked for meanwhile waited for that press.
    if (asked !== null) settle()
  }
  var judge = function (now, mine, hand) {
    // A player that knows of Chrome's rule mutes itself again and plays on.
    if (now && !doing && !mine && !hand && whose !== 1 && !o.touched() && o.clock() - backAt < 1000) return refuse()
    if (!whose) return
    if (now) {
      // Silent by their own hand, though it was Mayorly's to be so.
      if (!mine && hand && !blocked) own(0)
    } else if (whose === 2) {
      tries = 0
      own(0)
    } else if (hand || again >= 3) own(0)
    else {
      // Heard with nobody there: the player sets its sound anew for an ad or another video. Quiet again, a few times at most.
      again++
      turn(true)
    }
  }
  var take = function (x) {
    if (v) v.removeEventListener('volumechange', changed)
    v = x
    // Another video in the place of the one before may sound where that one did not, and no event says so.
    note(silent(x), o.clock() - handAt < 1000 && handAt >= pressedAt)
    doing = null
    x.addEventListener('volumechange', changed)
  }
  var settle = function () {
    waiting = false
    if (asked === null || !o.alive()) return
    // Never while the person's hand is on the page: their click may be on its way to that very button, as when one comes to the
    // page to unmute it, and would undo what was done in the middle of it.
    // Nor while the player is still at what another copy of this script, just replaced by this one, pressed it for.
    // And one press at a time: what the player makes of the one before is waited for (`changed` goes on from there). Several quick
    // switches were several presses on their way at once, and the first to land was taken for the last.
    var theirs = o.pressed()
    var under = !!doing && doing.v === v && handAt <= doing.at && o.clock() - doing.at < 700
    var wait = under ? 50 : down && o.clock() - handAt < 3000 ? 60 : Math.max(handAt + 250, theirs === pressedAt ? 0 : theirs + 300) - o.clock()
    if (wait > 0) {
      waiting = true
      return void o.after(Math.max(20, wait), settle)
    }
    // Nothing plays just now: the next that does.
    if (!v || !v.isConnected) return
    var on = asked
    asked = null
    if (on) {
      blocked = false
      // Its sound is on its way back, by a hand's press or by Mayorly's own a moment ago: quiet as soon as that is there.
      if (is() && rising()) {
        asked = waiting = true
        return void o.after(100, settle)
      }
      // Silent already, and not for Mayorly's sake: theirs, and it stays so.
      if (!whose && is()) return
      if (whose !== 1) own(1)
      again = 0
      tries = 0
      turn(true)
    } else if (whose) {
      if (!is()) return own(0)
      if (rising()) {
        asked = false
        waiting = true
        return void o.after(100, settle)
      }
      own(2)
      backAt = o.clock()
      tries++
      turn(false)
    }
  }
  var ask = function (on, once) {
    // Said again by itself: only for as long as it is still what Mayorly wants.
    if (once && (asked !== null || whose !== (on ? 1 : 2))) return
    asked = on
    if (!waiting) settle()
  }
  // The first video of the page, or another one in the place of the one before: whose silence that is, and what to do with it.
  var meet = function (x) {
    var first = !v
    take(x)
    if (first && o.marked()) {
      // Loaded anew, or another copy of this script: silent for Mayorly's sake, or meant to be, which Mayorly then says.
      // Heard after a hand was on it, or in a page where nothing is on its way any more: theirs. One that no copy had got to
      // yet is as good as new.
      if (!silent(x) && (handAt > -Infinity || (!o.fresh && o.pressed() && o.clock() - o.pressed() > 500))) own(0)
      else {
        whose = 1
        claimedAt = o.clock()
        // An older copy of this script left its press with the site. Else the page begins heard, for all the site knows:
        // quiet from the first look on, and not only once Mayorly has answered.
        if (silent(x)) o.forget()
        else ask(true)
      }
    } else if (whose === 1 && !silent(x)) {
      // Another video in the player, with its sound on, and nobody there: still quiet, then.
      if (o.clock() - handAt > 5000) turn(true)
      else own(0)
    }
  }
  return {
    /** Each look at the page: the stream's video just now, or null. */
    look: function (x) {
      if (!o.alive()) return
      if (x && x !== v && (!v || !v.isConnected || !whose)) meet(x)
      if (x && asked !== null && !waiting) settle()
      if (!v || !whose) return
      // An older copy in the page may have taken the note away.
      if (!o.marked()) o.mark(true)
      if (whose === 2 && o.clock() - backAt > 500) {
        if (!silent(v) || handAt > backAt) own(0)
        // Given back and not heard: that try is over, Mayorly is told that it is still its own, and says it again, a few times
        // at most.
        else if (tries < 4 && !rising()) {
          whose = 1
          doing = null
        }
      }
      if (whose === 1 && claimedAt !== null && !silent(v) && o.clock() - claimedAt > 3000) own(0)
    },
    /** Mayorly: quiet, `x` being what plays, or null for the next that does. The desk left `left` ms ago. */
    quiet: function (x, left) {
      // Heard of late, and the person gave it its sound since: that is the later word.
      if (gaveAt > o.clock() - left) return
      if (x && x !== v && (!v || !v.isConnected || !whose)) meet(x)
      ask(true)
    },
    /** Mayorly: heard again, if it was Mayorly who silenced it. */
    back: function () {
      // Until the first touch there is nothing to be done.
      if (blocked) asked = null
      else if (whose !== 2) ask(false)
      else if (asked !== null) asked = null
    },
    /** The person's hand in the page: a change of the sound with it is theirs, one without it the player's own doing. */
    hand: function (e) {
      if (!e || !e.isTrusted || (e.type === 'pointermove' && !e.buttons)) return
      // Words written in the chat are none; a slider is a box of its own kind.
      var at = e.target
      if ((e.type === 'keydown' || e.type === 'input') && at && (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName || '')) && at.type !== 'range') return
      // Nor is a key that goes to another program or to the browser, as Option+Q does: no player turns its sound by one.
      if (e.type === 'keydown' && (e.altKey || e.ctrlKey || e.metaKey || /^(Alt|Control|Meta|Shift|CapsLock|Fn)$/.test(e.key || ''))) return
      handAt = o.clock()
      if (e.type === 'input') slidAt = handAt
      down = /^pointer(down|move)$/.test(e.type) ? true : /^pointer(up|cancel)$/.test(e.type) ? false : down
      // The touch that Chrome waited for.
      if (blocked && !down) {
        blocked = false
        ask(false)
      }
    },
    /** Silent for Mayorly's sake. */
    held: function () {
      return whose === 1
    },
    /** The video stopped. */
    stopped: function () {
      stoppedAt = o.clock()
    },
    /** Whether the person's hand was in the page within the last `ms`. */
    handled: function (ms) {
      return o.clock() - handAt < ms
    },
    /** Something is still to be heard from Mayorly or to be done. */
    open: function () {
      return whose !== 0 || asked !== null
    },
    blocked: function () {
      return blocked
    },
    changedAt: function () {
      return changedAt
    },
    /** When the person's own hand made that change; null where it was not theirs. */
    byHand: function () {
      return byHand
    },
    silent: silent,
    /** And as it is told Mayorly: one that is to go quiet and whose volume is only on its way up is not silent yet. */
    says: function (x) {
      return silent(x) && !(x === v && asked === true && rising())
    },
  }
}

/**
 * The bell: the extension holds one question open at Mayorly for all its pages, and each of them waits for the answer with
 * it, so a page speaks within a few thousandths of a second of the desk having moved. A message is heard on a page nobody
 * sees as well, whose timers Chrome lets go once a minute, so between two questions there is none. `needs()`: whether there
 * is anything here to be told of. `ask(n)`: the count it knows, and in the answer the one there is; null where nobody
 * answered. `ring()`: speak now. `later(ms)`, `clock()`, `alive()` as they say.
 */
function mayorlyBell(o) {
  return (async function () {
    var n = null
    var none = 0
    var quick = 0
    while (o.alive()) {
      if (!o.needs()) {
        await o.later(1000)
        continue
      }
      var at = o.clock()
      var r = await o.ask(n)
      if (!o.alive()) break
      if (r && typeof r.n === 'number') {
        var news = r.n !== n
        n = r.n
        if (news) o.ring()
      }
      none = r ? 0 : none + 1
      quick = r && o.clock() - at < 100 ? quick + 1 : 0
      // A worker that was put to sleep wakes for the next question. Nobody there at all, a Mayorly older than the bell, or
      // one that answers on and on: asked again after a while.
      if (none > 1) await o.later(2000)
      else if (r && r.none) await o.later(60000)
      else if (quick > 20) {
        quick = 0
        await o.later(1000)
      }
    }
  })()
}

if (typeof chrome === 'object' && chrome && chrome.runtime && chrome.runtime.id) {
  ;(function () {
    var V = 1
    // What this eye can do: 2 reads GTA's word when Mayorly asks, 3 hears the bell.
    var EYE = 3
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
    // The newest copy of the eye in this page: the one whose mark is on the page. One that finds another's was put into a page
    // that was open already, as the extension was updated.
    var me = Math.random().toString(36).slice(2)
    var since = Date.now()
    var second = document.documentElement.getAttribute('data-mayorly-eye') !== null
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
    var cameAt = null
    var focusAt = null
    var focusSent = null
    // One that is only passed over, on the way to another tab, was not brought to the front: that is one which stays there.
    var STAYS = 400
    // Whether the last post said an ad was on: a change is said at once, with or without a video
    // the eye can read (an ad in another shape than the stream).
    var adSent = false
    // Whether the last post had a video, and whether one has been sent at all: the first tick and a
    // video going away (a reload, another channel in the same tab) are said at once, so Mayorly
    // never takes the next channel's pre-roll for a break in the stream it saw playing.
    var hadVideo = false
    var first = true
    var hadFocus = false
    var wasLive = false
    var noteFocus = function () {
      if (!top) return
      var has = document.visibilityState === 'visible' && document.hasFocus()
      var isLive = live()
      if (has && (!hadFocus || (isLive && !wasLive))) cameAt = Date.now()
      hadFocus = has
      wasLive = isLive
      if (has && cameAt !== null && Date.now() - cameAt >= STAYS) focusAt = cameAt
    }
    // Brought to the front: said as soon as it has stayed there for a moment, and not at the next look.
    var onFocus = function () {
      if (!alive()) return
      var was = cameAt
      noteFocus()
      if (cameAt !== was) setTimeout(onFocus, STAYS + 10)
      else if (focusAt !== focusSent) wake()
    }
    var alive = function () {
      return !stopped && mine()
    }
    window.addEventListener('focus', onFocus)
    window.addEventListener('blur', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    // Nobody brought a page to the front by updating the extension.
    if (second) {
      hadFocus = document.visibilityState === 'visible' && document.hasFocus()
      wasLive = live()
    }
    noteFocus()
    var armed = false
    var every = 500
    // Mayorly asked for words: the stream is GTA, whose death is the word WASTED.
    var words = false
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
    // The biggest that is to be heard, however small: beside Twitch's small player a bigger film may play without a sound.
    var loud = function () {
      var best = null
      var most = -1
      var vs = document.querySelectorAll('video')
      for (var i = 0; i < vs.length; i++) {
        var v = vs[i]
        if (v.paused || v.ended || sound.silent(v)) continue
        var rc = v.getBoundingClientRect()
        var a = (rc.right - rc.left) * (rc.bottom - rc.top)
        if (a > most) {
          best = v
          most = a
        }
      }
      return best
    }
    // The player's own mute button, so its icon and remembered volume stay right; else the video itself. That of the player the
    // video is in: the page one came from may have left another, whose button stands before it (YouTube, a channel's own film).
    var muteButton = function (v) {
      var at = (v && v.closest && v.closest(site === 'twitch' ? '[data-a-target="video-player"]' : '.html5-video-player')) || document
      if (site === 'twitch') return at.querySelector('button[data-a-target="player-mute-unmute-button"]') || document.querySelector('button[data-a-target="player-mute-unmute-button"]')
      if (site === 'youtube' || site === 'youtubetv') {
        var y = at.querySelector('.ytp-mute-button')
        // Its television has controls of its own, and may keep these in the page unseen: then it is the video's own mute.
        return y && (site === 'youtube' || y.getClientRects().length > 0) ? y : null
      }
      return null
    }
    var KEY = 'mayorly-muted'
    // Where the site keeps whether its next page begins silent.
    var KEEPS = { twitch: 'video-muted', youtube: 'yt-player-volume', youtubetv: 'yt-player-volume' }[site]
    var marked = function () {
      try {
        return sessionStorage.getItem(KEY) === '1'
      } catch (e) {
        return false
      }
    }
    var sound = mayorlySound({
      alive: alive,
      fresh: !second,
      button: muteButton,
      clock: Date.now,
      after: function (ms, f) {
        setTimeout(f, ms)
      },
      touched: function () {
        return !navigator.userActivation || navigator.userActivation.hasBeenActive
      },
      marked: marked,
      mark: function (on) {
        try {
          if (on) sessionStorage.setItem(KEY, '1')
          else sessionStorage.removeItem(KEY)
        } catch (e) {}
      },
      forget: function () {
        try {
          var is = KEEPS ? localStorage.getItem(KEEPS) : null
          var heard = is && is.replace(/((?:default|muted)\\?":)true/, '$1false')
          if (heard !== is) localStorage.setItem(KEEPS, heard)
        } catch (e) {}
      },
      press: function () {
        var at = Date.now()
        document.documentElement.setAttribute('data-mayorly-pressed', String(at))
        return at
      },
      pressed: function () {
        return Number(document.documentElement.getAttribute('data-mayorly-pressed')) || 0
      },
    })
    ;['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'keydown', 'wheel', 'input'].forEach(function (k) {
      window.addEventListener(k, sound.hand, { capture: true, passive: true })
    })
    // Silent for Mayorly's sake, and the page or its player begins anew, with its sound on as far as the site knows: quiet as
    // it begins, and not only at the next look. And Mayorly is asked there and then, since the desk may have moved meanwhile, and
    // a page nobody sees has its looks once a minute.
    document.addEventListener('playing', function () {
      if (!alive()) return
      plays()
      if (!sound.held() && !marked()) return
      var found = video()
      if (found) sound.look(found.v)
      wake()
    }, true)
    var post = function (m) {
      return new Promise(function (resolve) {
        // One that is never answered would be the last look this page ever takes.
        setTimeout(resolve, 30000, null)
        try {
          var by = adBy()
          adSent = !!by
          hadVideo = (m.area || 0) > 0 || m.kind === 'tainted'
          first = false
          var msg = { mayorly: 'stream', v: V, eye: EYE, eyeId: me, site: site, title: document.title, category: category(), visible: visible(), ad: !!by, adBy: by, cost: cost, held: sound.held(), silent: shownVideo ? sound.says(shownVideo) : null, soundAt: sound.changedAt(), byHand: sound.byHand(), blocked: sound.blocked(), since: since, plays: plays(), live: live(), focusAt: focusAt }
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
    // One look at a time; the bell has the next one come at once.
    var busy = false
    var rung = false
    // The stream's video as of this look, as far as its sound goes.
    var shownVideo = null
    // Since when something plays here, for Mayorly to tell what played as the desk left from what was started at work.
    var playsFrom = null
    var plays = function () {
      if (!anyVideo()) playsFrom = null
      else if (playsFrom === null) playsFrom = Date.now()
      return playsFrom
    }
    // It stopped with nobody's hand in the page, for an eye break or as its line was gone: it goes on by itself as well.
    var stands = false
    document.addEventListener('pause', function () {
      if (!alive()) return
      sound.stopped()
      stands = !sound.handled(250)
    }, true)
    var timer = null
    var wake = function () {
      rung = true
      if (!busy) tick()
    }
    var tick = async function () {
      clearTimeout(timer)
      if (stopped || busy) return
      if (!mine()) {
        stopped = true
        return
      }
      busy = true
      var asked = rung
      rung = false
      noteFocus()
      var found = video()
      plays()
      if (found) stands = false
      shownVideo = (found && !sound.silent(found.v) ? found.v : sound.open() ? null : loud()) || (found ? found.v : null)
      sound.look(shownVideo)
      var now = Date.now()
      var r = null
      try {
        var adNow = !!adBy()
        if (!found) {
          armed = false
          // Brought to the front with no video playing yet (the home page, a channel loading), an ad
          // coming or going in a video the eye cannot read, the video gone, or the first tick: said at once.
          if (asked || first || hadVideo || focusAt !== focusSent || adNow !== adSent) {
            lastHello = now
            r = await post({ kind: 'hello', area: 0 })
          }
        } else if (focusAt !== focusSent) {
          // Brought to the front: said at once, not at the next hello.
          lastHello = now
          r = await post({ kind: 'hello', area: found.area })
        } else if (found.bad) {
          if (asked || adNow !== adSent || now - lastHello >= HELLO) {
            lastHello = now
            r = await post({ kind: 'tainted', area: found.area })
          }
        } else if (armed && visible() && found.v.currentTime !== lastTime) {
          lastTime = found.v.currentTime
          lastHello = now
          tainted = false
          var got = ad() ? null : sample(found.v)
          r = await post(got ? { kind: 'frame', area: found.area, grid: got.grid, word: got.word } : { kind: tainted ? 'tainted' : 'hello', area: found.area })
        } else if (asked || adNow !== adSent || now - lastHello >= (armed || sound.held() ? 2000 : HELLO)) {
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
        // What came of it is said half a second later, once the player has had time for it.
        if (typeof r.mute === 'boolean') setTimeout(wake, 600)
        // No video the eye reads (an ad in another shape): whatever plays, else the next that does.
        if (r.mute === true) sound.quiet(shownVideo || anyVideo(), Number(r.left) || 0)
        else if (r.mute === false || armed) sound.back()
      }
      busy = false
      if (stopped) return
      // Rung for while it waited for that answer, which was given before: asked once more, with no timer in between.
      if (rung) return tick()
      timer = setTimeout(tick, armed ? every : 1000)
    }
    timer = setTimeout(tick, marked() ? 0 : 1000)
    var tell = function (m) {
      return new Promise(function (resolve) {
        try {
          chrome.runtime.sendMessage(m, function (r) {
            resolve(chrome.runtime.lastError ? null : r || null)
          })
        } catch (e) {
          stopped = true
          resolve(null)
        }
      })
    }
    var later = function (ms) {
      return new Promise(function (go) {
        setTimeout(go, ms)
      })
    }
    mayorlyBell({
      alive: alive,
      later: later,
      clock: Date.now,
      needs: function () {
        return sound.open() || stands || !!anyVideo()
      },
      ask: function (n) {
        return tell({ mayorly: 'bell', n: n })
      },
      ring: wake,
    })
    // Music goes on: it is not missed by looking away.
    if (site === 'youtube' && host !== 'music.youtube.com') {
      // The black over a window hides its page as well, so one that was showing a moment ago still counts.
      var hiddenAt = -Infinity
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState !== 'visible') hiddenAt = Date.now()
      })
      mayorlyRest({
        alive: alive,
        later: later,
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
          return tell({ mayorly: 'rest', rest: rest })
        },
      })
    }
  })()
}
