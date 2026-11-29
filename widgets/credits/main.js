// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Confetti's theme, icons and the confetti pieces, shared by its widgets.
var CF = (function () {
  var root = document.documentElement;
  function lum(hex) {
    var h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    var c = [0, 2, 4].map(function (i) { return (parseInt(h.substr(i, 2), 16) || 0) / 255; });
    var f = function (v) { return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }
  function theme(f) {
    var acc = f.accent || '#F7C948', set = function (k, v) { root.style.setProperty(k, v); };
    set('--acc', acc);
    set('--on', lum(acc) > 0.4 ? '#0B1033' : '#FFFFFF');
    set('--plate', 'rgba(11,16,51,' + ((+f.plateOpacity || 94) / 100) + ')');
    set('--s', String((+f.textSize || 100) / 100));
  }
  Kit.onFields(theme);

  var P = {
    follow: '<circle cx="28" cy="22" r="11"/><path d="M8 58c2-12 11-18 20-18s18 6 20 18M56 14v16M48 22h16"/>',
    sub: '<path class="f" d="M35 5l8.6 18.4 20.2 2.4-14.9 13.9 3.9 20L35 49.9 17.2 59.7l3.9-20L6.2 25.8l20.2-2.4z"/>',
    paid: '<path class="f" d="M32 57C8 41 6 21 20 15c7-3 11 1 12 6 1-5 5-9 12-6 14 6 12 26-12 42z"/>',
    cheer: '<path class="f" d="M32 3l6 22 22 7-22 6-6 23-6-23-22-6 22-7z"/>',
    raid: '<path d="M10 14l22 21-22 21M36 14l22 21-22 21"/>',
    redeem: '<path d="M6 20h58v10a6 6 0 000 12v10H6V42a6 6 0 000-12z"/><path d="M44 20v32" stroke-dasharray="4 5"/>',
    link: '<circle cx="17" cy="17" r="6"/><path d="M23 17v3c0 3 6 3 6-3a12 12 0 10-5 10"/>'
  };
  var VB = { paid: '0 0 64 64', cheer: '0 0 64 64', link: '0 0 34 34' };
  function icon(kind, size, ink, stroke) {
    var body = (P[kind] || '').replace(/class="f"/g, 'fill="' + ink + '" stroke="none"');
    var sw = kind === 'link' ? 3.5 : (stroke || 6);
    return '<svg class="ic" width="' + size + '" height="' + size + '" viewBox="' + (VB[kind] || '0 0 70 70') + '" fill="none" stroke="' + ink + '" stroke-width="' + sw +
      '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  }
  var B = {
    host: '<path d="M2 15l2-9 4 4 2-6 2 6 4-4 2 9z" fill="#F7C948"/>',
    mod: '<path d="M10 1l7 3v5c0 4-3 7-7 8-4-1-7-4-7-8V4z" fill="#4FD1C5"/>',
    sub: '<path d="M10 1.5l2.5 5.5 6 .7-4.4 4.1 1.2 5.9L10 14.7l-5.3 3 1.2-5.9L1.5 7.7l6-.7z" fill="#F7C948"/>',
    vip: '<path d="M10 2l7 8-7 8-7-8z" fill="#9B8CFF"/>'
  };
  function badge(name) {
    return B[name] ? '<svg class="bd" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">' + B[name] + '</svg>' : '';
  }
  var NAMES = ['#4FD1C5', '#FF9DB3', '#B8AEFF', '#FFE9A8'];
  function nameColour(n) {
    var h = 0;
    for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
    return NAMES[h % NAMES.length];
  }
  // confetti: n pieces, as HTML, each flying from (ox, oy) to a place around a rectangle that is
  // kept clear (cx, cy, cw, ch) inside a w by h stage; the same scatter every time
  var COLS = ['#F7C948', '#FF6B8B', '#4FD1C5', '#9B8CFF', '#FFF8E6', '#F7C948'];
  function pieces(n, w, h, clear, ox, oy) {
    var seed = 11, out = '', made = 0, guard = 0;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    while (made < n && guard < 800) {
      guard++;
      var a = rnd() * Math.PI * 2, r = 150 + rnd() * 380;
      var x = w / 2 + Math.cos(a) * r * 1.35, y = h / 2 + Math.sin(a) * r * 0.82;
      if (x < 6 || x > w - 20 || y < 6 || y > h - 20) continue;
      if (clear && x > clear[0] - 8 && x < clear[0] + clear[2] + 8 && y > clear[1] - 8 && y < clear[1] + clear[3] + 8) continue;
      var kind = rnd(), pw = kind < 0.2 ? 14 : 10 + rnd() * 6, ph = kind < 0.2 ? 14 : (kind < 0.55 ? 22 + rnd() * 10 : 12 + rnd() * 6);
      var rot = Math.round(rnd() * 360);
      out += '<i class="pc" style="width:' + Math.round(pw) + 'px;height:' + Math.round(ph) + 'px;background:' + COLS[made % COLS.length] + ';border-radius:' + (kind < 0.2 ? '50%' : '2px') +
        ';left:' + Math.round(ox) + 'px;top:' + Math.round(oy) + 'px;--tx:' + Math.round(x - ox) + 'px;--ty:' + Math.round(y - oy) + 'px;--r:' + rot + 'deg;--d:' + (made * 14) + 'ms"></i>';
      made++;
    }
    return out;
  }
  return { icon: icon, badge: badge, nameColour: nameColour, pieces: pieces };
})();

// Confetti credits: this stream's supporters, subscribers and raiders, thanked in a list that
// rolls up once on the Roll button (any automation can press it). Names are collected as they
// arrive and kept in Lightair's storage; before there are any, the recent events seed them.
var counted = {}, roll = document.getElementById('roll'), rolling = false;
function obj(k) { var v = Kit.get(k, null); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
function arr(k) { var v = Kit.get(k, null); return Array.isArray(v) ? v : []; }
function take(e) {
  if (!e || counted[e.id] || e.test && !Kit.fields().countTests) return;
  counted[e.id] = true;
  var k = Kit.kind(e), n = Kit.name(e), f = Kit.fields();
  if (!n) return;
  if (k === 'paid' || k === 'cheer') {
    var a = e.paid ? +e.paid.amount || 0 : 0, v = k === 'cheer' ? a / 100 * (f.bitsWorth == null ? 1 : +f.bitsWorth) : a;
    if (v > 0) { var s = obj('sup'); s[n] = (+s[n] || 0) + v; Kit.put('sup', s); }
  } else if (k === 'sub') {
    var l = arr('subs'); if (l.indexOf(n) < 0) { l.push(n); Kit.put('subs', l); }
  } else if (k === 'raid') {
    var r = arr('raids'); r.push({ name: n, viewers: (e.kind && e.kind.viewers) || 0 }); Kit.put('raids', r);
  }
}
function section(title, names) {
  return names.length ? '<div class="sec"><span class="tag">' + Kit.esc(title) + '</span>' + names.join('') + '</div>' : '';
}
function draw() {
  var f = Kit.fields(), max = Math.max(1, +f.maxPerSection || 12), sup = obj('sup');
  var top = Object.keys(sup).sort(function (a, b) { return sup[b] - sup[a]; }).slice(0, max);
  var subs = arr('subs').slice(0, max), raids = arr('raids').slice().sort(function (a, b) { return b.viewers - a.viewers; }).slice(0, max);
  var nm = function (t) { return '<div class="nm">' + Kit.esc(t) + '</div>'; };
  var html = '<div class="disp h1">' + Kit.esc(f.title || '') + '</div><div class="mist sub">' + Kit.esc(f.subtitle || '') + '</div>' +
    section(f.supportersWord || 'Top supporters', top.map(nm)) + section(f.subsWord || 'Subscribers', subs.map(nm)) +
    section(f.raidersWord || 'Raiders', raids.map(function (r) {
      return '<div class="nm">' + Kit.esc(r.name) + ' <i>' + Kit.esc(String(f.friendsWord || 'and {n} friends').replace('{n}', r.viewers)) + '</i></div>';
    }));
  if (!top.length && !subs.length && !raids.length) html += '<div class="mist empty">Names appear here as people give, subscribe and raid.</div>';
  roll.innerHTML = html;
}
function reset() { rolling = false; roll.classList.remove('go'); roll.style.transitionDuration = '0s'; roll.style.transform = 'none'; }
function start() {
  reset();
  var view = roll.parentNode, over = roll.scrollHeight - view.clientHeight * 0.8;
  if (over <= 0) return;
  void roll.offsetWidth;
  rolling = true;
  roll.classList.add('go');
  roll.style.transitionDuration = Math.max(5, +Kit.fields().seconds || 40) + 's';
  roll.style.transform = 'translateY(' + (-over) + 'px)';
}
lightair.on('load', function (api) {
  if (Kit.get('sup', null) === null && Kit.get('subs', null) === null && Kit.get('raids', null) === null) (api.recents || []).forEach(take);
  draw();
});
lightair.on('event', function (e) { take(e); draw(); });
lightair.on('button', function (b) {
  if (b === 'roll') start();
  if (b === 'back') reset();
  if (b === 'clear') { Kit.put('sup', {}); Kit.put('subs', []); Kit.put('raids', []); reset(); draw(); }
});
lightair.on('storage', function () { if (!rolling) draw(); });
Kit.onFields(draw);
// still confetti at the edges, as in the design
var spots = [[4, 80, 12, 22, '#FF6B8B', 20, 0], [620, 120, 12, 12, '#4FD1C5', 0, 1], [622, 340, 10, 20, '#F7C948', -30, 0], [6, 420, 14, 14, '#9B8CFF', 0, 1], [610, 560, 12, 22, '#FF6B8B', 40, 0], [10, 640, 12, 12, '#F7C948', 0, 1], [300, 3, 10, 18, '#4FD1C5', 15, 0]];
document.getElementById('burst').innerHTML = spots.map(function (c) {
  return '<i class="pc" style="width:' + c[2] + 'px;height:' + c[3] + 'px;background:' + c[4] + ';border-radius:' + (c[6] ? '50%' : '2px') + ';--tx:' + c[0] + 'px;--ty:' + c[1] + 'px;--r:' + c[5] + 'deg"></i>';
}).join('');
