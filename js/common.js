// Shared by every page. Written in conservative JavaScript (no optional
// chaining, no modules) so it also runs in the older browsers built into
// smart TVs.
var App = (function () {
  "use strict";

  var cfg = window.RUMPUS_CONFIG || {};
  var hostname = location.hostname;
  var isLocal = hostname === "localhost" || hostname === "127.0.0.1" ||
    /^10\./.test(hostname) || /^192\.168\./.test(hostname) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(hostname);
  var API = isLocal ? "http://" + hostname + ":8787" : String(cfg.api || "").replace(/\/+$/, "");

  // --------------------------------------------------------- language
  // The game speaks English and Italian. The English is in the code; the
  // Italian for each sentence is in js/it.js, keyed by the English one, so
  // a sentence without a translation simply stays English.
  //
  // The home pages say which language they are (data-lang on <html>). The
  // big screen and the phone take the one asked for in the address
  // (?lang=it), else the one chosen before on this device, else Italian
  // for a browser set to Italian, else English.

  var IT = window.RUMPUS_IT || { text: {}, patterns: [] };
  var LANG = (function () {
    var page = document.documentElement.getAttribute("data-lang");
    if (page) return page === "it" ? "it" : "en";
    var asked = param("lang");
    var kept = null;
    try {
      if (asked === "it" || asked === "en") localStorage.setItem("rumpus.lang", asked);
      kept = localStorage.getItem("rumpus.lang");
    } catch (e) { /* private mode: nothing is remembered */ }
    var lang = asked === "it" || asked === "en" ? asked
      : kept === "it" || kept === "en" ? kept
      : /^it\b/i.test(navigator.language || "") ? "it" : "en";
    document.documentElement.lang = lang;
    return lang;
  })();

  /** `text` in the visitor's language, with {name} filled in from `vars`. */
  function t(text, vars) {
    var out = (LANG === "it" && IT.text[text]) || text;
    if (vars) {
      out = out.replace(/\{(\w+)\}/g, function (all, key) { return vars[key] === undefined ? all : vars[key]; });
    }
    return out;
  }
  /**
   * A sentence the server wrote. It always arrives in English: either a
   * fixed one, or one with a name or a number in it, which it.js matches
   * with a pattern.
   */
  function fromServer(text) {
    if (LANG !== "it" || !text) return text;
    if (IT.text[text]) return IT.text[text];
    for (var i = 0; i < IT.patterns.length; i++) {
      if (IT.patterns[i][0].test(text)) return text.replace(IT.patterns[i][0], IT.patterns[i][1]);
    }
    return text;
  }
  /** A button that switches to the other language. */
  function langLink(cls) {
    var other = LANG === "it" ? "en" : "it";
    return '<button class="' + (cls || "link") + '" type="button" data-set-lang="' + other + '" lang="' + other + '">' +
      (other === "it" ? "Italiano" : "English") + "</button>";
  }
  document.addEventListener("click", function (e) {
    var to = e.target && e.target.getAttribute && e.target.getAttribute("data-set-lang");
    if (to) setLang(to);
  });
  /** Changes language and loads the page again; a room in progress carries on. */
  function setLang(lang) {
    try { localStorage.setItem("rumpus.lang", lang); } catch (e) { /* private mode */ }
    var rest = location.search.replace(/^\?/, "").split("&").filter(function (part) { return part && !/^lang=/.test(part); });
    rest.push("lang=" + lang);
    location.replace(location.pathname + "?" + rest.join("&") + location.hash);
  }

  // ------------------------------------------------------------- http

  function api(method, path, body) {
    var opts = { method: method, headers: {} };
    if (body) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    return fetch(API + path, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var err = new Error(data.message ? fromServer(data.message) : t("The game server refused that ({status}).", { status: res.status }));
          err.status = res.status;
          err.code = data.error;
          throw err;
        }
        return data;
      });
    }, function () {
      throw new Error(t("Can't reach the game server. Check your connection and try again."));
    });
  }

  // ---------------------------------------------------------- profile

  var PROFILE_KEY = "rumpus.profile";

  function getProfile() {
    try {
      var p = JSON.parse(localStorage.getItem(PROFILE_KEY) || "null");
      return p && p.nickname && p.code ? p : null;
    } catch (e) { return null; }
  }
  function setProfile(p) {
    try {
      if (p) localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
      else localStorage.removeItem(PROFILE_KEY);
    } catch (e) { /* private mode: the profile lasts for this page only */ }
  }

  // ------------------------------------------------------ small tools

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function param(name) {
    var m = new RegExp("[?&]" + name + "=([^&#]*)").exec(location.search);
    return m ? decodeURIComponent(m[1]) : null;
  }
  /** Folder URL of the site, e.g. https://user.github.io/rumpus/ */
  function siteBase() {
    return location.origin + location.pathname.replace(/[^/]*$/, "");
  }
  function ordinal(n) {
    if (LANG === "it") return n + "º";
    var s = ["th", "st", "nd", "rd"];
    var v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }
  /** Fire on press, not on release: it matters in a reaction game. */
  function onPress(el, fn) {
    var evt = window.PointerEvent ? "pointerdown" : ("ontouchstart" in window ? "touchstart" : "mousedown");
    el.addEventListener(evt, function (e) {
      if (e.button) return;
      e.preventDefault();
      fn(e);
    });
    // Keyboards and TV remotes.
    el.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " " || e.keyCode === 13) { e.preventDefault(); fn(e); }
    });
  }
  function buzz(ms) {
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* unsupported */ }
  }
  function keepAwake() {
    if (!navigator.wakeLock) return;
    var ask = function () {
      if (document.visibilityState === "visible") {
        navigator.wakeLock.request("screen").catch(function () { /* user or battery saver said no */ });
      }
    };
    ask();
    document.addEventListener("visibilitychange", ask);
  }

  // ----------------------------------------------------------- tokens
  // Every player gets a colour and a shape, so nobody has to rely on
  // colour alone.

  var COLOURS = ["#E8302A", "#1F5AE0", "#F2A900", "#18A058", "#8B3DFF", "#F26B1D", "#F0469B", "#0FA3B1"];
  var COLOUR_NAMES = ["Red circle", "Blue square", "Yellow triangle", "Green diamond", "Purple star", "Orange hexagon", "Pink heart", "Teal plus"];
  var SHAPES = [
    '<circle cx="50" cy="50" r="30"/>',
    '<rect x="23" y="23" width="54" height="54" rx="5"/>',
    '<path d="M50 19 L83 74 H17 Z"/>',
    '<path d="M50 15 L83 50 L50 85 L17 50 Z"/>',
    '<path d="M50 14 L59.4 39.1 L86.1 40.2 L65.2 56.9 L72.3 82.8 L50 68 L27.7 82.8 L34.8 56.9 L13.9 40.2 L40.6 39.1 Z"/>',
    '<path d="M50 16 L80 33 V67 L50 84 L20 67 V33 Z"/>',
    '<path d="M50 82 C24 63 17 48 17 38 C17 27 25 20 34 20 C41 20 47 24 50 30 C53 24 59 20 66 20 C75 20 83 27 83 38 C83 48 76 63 50 82 Z"/>',
    '<path d="M39 18 h22 v21 h21 v22 h-21 v21 h-22 v-21 h-21 v-22 h21 Z"/>'
  ];

  /** `shape` is only given in Turncoat, where a token wears someone else's colour. */
  function token(c, cls, shape) {
    c = c % COLOURS.length;
    var s = shape === undefined ? c : shape % SHAPES.length;
    return '<span class="tok' + (cls ? " " + cls : "") + '" title="' + COLOUR_NAMES[s] + '">' +
      '<svg viewBox="0 0 100 100" fill="' + COLOURS[c] + '" aria-hidden="true">' + SHAPES[s] + "</svg></span>";
  }

  function drawQr(el, text) {
    var qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    var n = qr.getModuleCount();
    var d = "";
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        if (qr.isDark(r, c)) d += "M" + c + " " + r + "h1v1h-1z";
      }
    }
    el.innerHTML = '<svg viewBox="0 0 ' + n + " " + n + '" shape-rendering="crispEdges" role="img" aria-label="' + t("QR code to join the room") + '">' +
      '<path fill="#0E0B33" d="' + d + '"/></svg>';
  }

  // ------------------------------------------------------------- pads
  // A pad is one square of the board in the pad games. The same element
  // is used for a square on the big screen, a square on a phone and half
  // of a phone lying on the table; the server says what each one shows.

  /** Draws `cell` on a pad. Returns true when something changed. */
  function paintPad(el, cell) {
    var sig = cell ? cell.c + ":" + cell.s + ":" + cell.k + ":" + cell.h : "";
    if (el.getAttribute("data-sig") === sig) return false;
    el.setAttribute("data-sig", sig);
    if (!cell) {
      el.removeAttribute("data-k");
      el.removeAttribute("data-tok");
      el.classList.remove("is-held");
      el.innerHTML = "";
      return true;
    }
    el.setAttribute("data-k", cell.k);
    el.style.setProperty("--pc", COLOURS[cell.c % COLOURS.length]);
    if (cell.h) el.classList.add("is-held"); else el.classList.remove("is-held");
    // Leave the token alone when only its state changed, or it would pop in again.
    var tok = cell.c + ":" + cell.s;
    if (el.getAttribute("data-tok") !== tok) {
      el.setAttribute("data-tok", tok);
      el.innerHTML = token(cell.c, "", cell.s);
    }
    return true;
  }

  /** A short flash on a pad: hit, miss, ok, note or boom. */
  function padFx(el, m) {
    var cls = "fx-" + m.k;
    ["fx-hit", "fx-miss", "fx-ok", "fx-note", "fx-boom"].forEach(function (c) { el.classList.remove(c); });
    // A hit or a note flashes in the player's colour; the rest have their own.
    if ((m.k === "hit" || m.k === "note") && m.c !== undefined) el.style.setProperty("--fc", COLOURS[m.c % COLOURS.length]);
    else el.style.removeProperty("--fc");
    void el.offsetWidth; // so the same flash can play twice in a row
    el.classList.add(cls);
    setTimeout(function () { el.classList.remove(cls); }, 650);
    if (m.pts) {
      var plus = document.createElement("span");
      plus.className = "plus";
      plus.textContent = "+" + m.pts;
      el.appendChild(plus);
      setTimeout(function () { if (plus.parentNode) plus.parentNode.removeChild(plus); }, 600);
    }
  }

  /** An n-by-n board. Phones get buttons; the big screen only shows it. */
  function padGrid(n, tag) {
    var html = "";
    tag = tag || "button";
    for (var i = 0; i < n * n; i++) {
      html += "<" + tag + ' class="pad" data-i="' + i + '"' +
        (tag === "button" ? ' aria-label="' + t("Square {n}", { n: i + 1 }) + '"' : "") + "></" + tag + ">";
    }
    return html;
  }

  // Arrows for Copycat: 0 up, 1 right, 2 down, 3 left.
  var DIRECTIONS = ["Up", "Right", "Down", "Left"];
  function arrow(d) {
    return '<svg class="arr arr' + d + '" viewBox="0 0 100 100" aria-hidden="true">' +
      '<path d="M50 10 L90 54 H66 V90 H34 V54 H10 Z"/></svg>';
  }

  // ------------------------------------------------------------ games

  // How a room can be played. The room's host picks one.
  var SETUPS = {
    screen: { name: "Big screen", how: "A TV or laptop shows the game. Phones are the controllers." },
    table: { name: "Phones on the table", how: "No screen. Lay the phones flat on a table: together they are the board." },
    hands: { name: "Each on your own phone", how: "No screen. Everyone plays on the phone in their hand, side by side or far apart." }
  };

  // Every game explains itself four ways: on the big screen (tv), on a
  // phone used as a controller (phone), on phones lying on the table
  // (table) and on a phone held in the hand (hands).
  var GAMES = {
    splat: {
      name: "Splat", type: "Speed", min: 1,
      tv: "Your token pops up on this board. Hit the same square on your phone before it disappears.",
      phone: "Your phone is the board. Find your token on the big screen and hit the same square here.",
      table: "Your token pops up on one of the phones. Tap it before it's gone. Tap someone else's and they get the points.",
      hands: "Your token pops up on the board. Tap it before it's gone. Wrong squares cost points."
    },
    circuit: {
      name: "Circuit", type: "Co-op", min: 2,
      tv: "One team. Everyone's token appears at once. Hold your square, all at the same moment, to close the circuit.",
      phone: "Find your token on the big screen and hold the same square here. It only counts when everyone is holding.",
      table: "One team. Put a finger on your token and keep it there. When every token is held at once, the circuit closes.",
      hands: "One team. Hold your token. When everyone is holding at the same moment, the circuit closes."
    },
    chain: {
      name: "Chain", type: "Memory", min: 2,
      tv: "Take turns. Press the whole chain of squares from the start, then add one. One slip and you're out.",
      phone: "On your turn, press the chain from the start on this pad, then add one square of your own.",
      table: "Take turns. Press the whole chain of pads from the start, then add one. One slip and you're out.",
      hands: "Take turns. Press the whole chain of squares from the start, then add one. One slip and you're out."
    },
    standoff: {
      name: "Standoff", type: "Head to head", min: 2,
      tv: "You against one rival. Don't touch anything. When your tokens appear, the first to hit their own square wins the round.",
      phone: "Hands off until your token shows on the big screen. Then hit its square before your rival hits theirs.",
      table: "You against one rival. Hands off the table. When your tokens appear, the first to tap their own wins the round.",
      hands: "You against one rival. Don't touch anything. When your tokens appear, the first to tap their own wins the round."
    },
    hangon: {
      name: "Hang On", type: "Last one standing", min: 2,
      tv: "Hold your token's square on your phone. When the tokens jump, catch yours again in time. Miss it and you're out.",
      phone: "Hold the square where your token is. When it jumps, hold the new square in time. A wrong square slows you down.",
      table: "Keep a finger on your token. When the tokens jump, catch yours again in time. Miss it and you're out.",
      hands: "Keep a finger on your token. When the tokens jump, catch yours again in time. Miss it and you're out."
    },
    fuse: {
      name: "Fuse", type: "Hot potato", min: 2,
      tv: "One token is fizzing. If it's yours, hit its square to pass it on. Whoever has it when it pops gets nothing.",
      phone: "When the fizzing token is yours, find it on the big screen and hit the same square to pass it on.",
      table: "One token is fizzing. If it's yours, tap it to pass it on. Whoever has it when it pops gets nothing.",
      hands: "One token is fizzing. If it's yours, tap it to pass it on. Whoever has it when it pops gets nothing."
    },
    turncoat: {
      name: "Turncoat", type: "Attention", min: 2,
      tv: "The colours are lying. Find your shape, whatever colour it wears, and hit its square.",
      phone: "Ignore the colours. Find your shape on the big screen and hit the same square. Wrong squares cost points.",
      table: "The colours are lying. Find your shape, whatever colour it wears, and tap it. Tap your colour and someone else scores.",
      hands: "The colours are lying. Find your shape, whatever colour it wears, and tap it. Wrong squares cost points."
    },
    crown: {
      name: "Crown", type: "Knockout", min: 2,
      tv: "A knockout. Two players at a time: when their tokens appear, the first to hit their own square goes through.",
      phone: "When it's your duel, wait for your token on the big screen, then hit its square first.",
      table: "A knockout. Two players at a time: when their tokens appear, the first to tap their own goes through.",
      hands: "A knockout. Two players at a time: when their tokens appear, the first to tap their own goes through."
    },
    sweep: {
      name: "Sweep", type: "Solo", min: 1,
      tv: "One player at a time gets the whole board. It lights up in your colour: clear every square as fast as you can.",
      phone: "On your turn, hit every square that lights up in your colour on the big screen.",
      table: "One player at a time gets the whole table. It lights up in your colour: clear every pad as fast as you can.",
      hands: "One player at a time gets the whole board. It lights up in your colour: clear it as fast as you can."
    },
    topple: {
      name: "Topple", type: "Attack and defend", min: 2,
      tv: "Your tower scores while it stands. Hold its square to guard it. Hit a rival's unguarded square to knock theirs down.",
      phone: "Hold your tower's square to guard it. Hit a rival's square to knock their tower down. Empty squares cost points.",
      table: "Your tower scores while it stands. A finger kept on it guards it. A quick tap knocks an unguarded tower down. Towers move.",
      hands: "Your tower scores while it stands. Hold it to guard it. Tap a rival's unguarded tower to knock it down. Towers move."
    },
    snap: {
      name: "Snap", type: "Reaction", min: 1,
      tv: "Wait for this screen to turn yellow, then be the first to tap. Tap early and you lose points.",
      phone: "Watch the big screen. Tap the moment it turns yellow, and not a blink before."
    },
    copy: {
      name: "Copycat", type: "Memory", min: 1,
      tv: "Memorise the arrows. When they vanish, repeat them on your phone.",
      phone: "Watch the arrows on the big screen, then repeat them here in the same order."
    },
    blackout: {
      name: "Blackout", type: "Timing", min: 1,
      tv: "The clock starts, then goes dark. Stop it as close to the target as you can.",
      phone: "Count in your head. Press stop when you think the clock has reached the target."
    },
    dash: {
      name: "Dash", type: "Race", min: 1,
      tv: "Alternate left and right with your thumbs to run. First over the line wins.",
      phone: "Left, right, left, right. Alternate the two buttons as fast as you can."
    }
  };

  // In Italian the tables above are translated once, here, so nothing that
  // reads them has to know. (Changing language loads the page again.)
  if (LANG === "it") {
    Object.keys(GAMES).forEach(function (id) {
      ["type", "tv", "phone", "table", "hands"].forEach(function (k) {
        if (GAMES[id][k]) GAMES[id][k] = t(GAMES[id][k]);
      });
    });
    Object.keys(SETUPS).forEach(function (id) {
      SETUPS[id].name = t(SETUPS[id].name);
      SETUPS[id].how = t(SETUPS[id].how);
    });
    COLOUR_NAMES = COLOUR_NAMES.map(function (name) { return t(name); });
    DIRECTIONS = DIRECTIONS.map(function (name) { return t(name); });
  }

  /** Name of what the lobby has picked: a mix, one game, or a playlist. */
  function pickName(pick) {
    if (pick === "mix5") return t("Mix of 5");
    if (pick === "mix3") return t("Mix of 3");
    if (typeof pick === "string") return GAMES[pick] ? GAMES[pick].name : pick;
    return pick.length === 1 ? t("1 game") : t("{n} games", { n: pick.length });
  }
  function pickHow(pick, setup, players) {
    if (pick === "mix5" || pick === "mix3") {
      return pick === "mix5" ? t("Five games drawn at random. The scores add up.") : t("Three games drawn at random. The scores add up.");
    }
    if (typeof pick !== "string") return pick.map(function (id) { return GAMES[id].name; }).join(", ");
    var g = GAMES[pick];
    if (players < g.min) return t("{game} needs at least {n} players.", { game: g.name, n: g.min });
    return g.type + ". " + (setup === "screen" ? g.tv : g[setup]);
  }
  function canStart(pick, players) {
    if (players < 1) return false;
    if (typeof pick !== "string") {
      // A playlist: at least one of its games must suit this many players.
      return pick.some(function (id) { return GAMES[id] && players >= GAMES[id].min; });
    }
    return !GAMES[pick] || players >= GAMES[pick].min;
  }

  // ----------------------------------------------------------- socket
  // Keeps one WebSocket to a room alive: answers latency probes and
  // reconnects when a phone wakes up or the network blips.

  function connect(code, hello, handlers) {
    var ws = null;
    var done = false;
    var tries = 0;
    var timer = null;

    function status(s) { if (handlers.status) handlers.status(s); }

    function open() {
      clearTimeout(timer);
      if (done) return;
      status("connecting");
      ws = new WebSocket(API.replace(/^http/, "ws") + "/api/rooms/" + code + "/ws");
      var mine = ws;
      mine.onopen = function () {
        mine.send(JSON.stringify(hello()));
      };
      mine.onmessage = function (ev) {
        var m;
        try { m = JSON.parse(ev.data); } catch (e) { return; }
        if (m.t === "sp") { mine.send(ev.data); return; }
        if (m.t === "room") { tries = 0; status("open"); }
        if (m.t === "err" || m.t === "bye") done = true;
        handlers.message(m);
      };
      mine.onclose = function () {
        if (mine !== ws) return;
        if (done) { status("closed"); return; }
        status("lost");
        tries++;
        if (tries >= 3) {
          // Maybe the room itself is gone.
          api("GET", "/api/rooms/" + code).then(function (info) {
            if (!info.exists && !done) {
              done = true;
              handlers.message({ t: "err", code: "no_room", message: t("This room has closed.") });
              status("closed");
            }
          }).catch(function () { /* offline: keep trying */ });
        }
        timer = setTimeout(open, Math.min(4000, 500 * tries));
      };
    }

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible" && !done && ws && ws.readyState > 1) open();
    });

    open();
    return {
      send: function (o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); },
      close: function () { done = true; clearTimeout(timer); if (ws) ws.close(); }
    };
  }

  // ----------------------------------------------------------- signup
  // Renders the "pick a nickname" form into `el` and calls `onDone` with
  // the saved profile.

  function signupForm(el, opts, onDone) {
    var mode = "new";

    function draw() {
      var isNew = mode === "new";
      el.innerHTML =
        '<form class="signup" novalidate>' +
          "<h2>" + esc(isNew ? (opts.title || t("Pick a nickname")) : t("Welcome back")) + "</h2>" +
          '<label for="su-nick">' + t("Nickname") + "</label>" +
          '<input id="su-nick" name="nickname" maxlength="16" autocomplete="nickname" autocapitalize="words" spellcheck="false" required>' +
          (isNew
            ? '<label for="su-mail">' + t("Email") + ' <span class="soft">' + t("optional") + "</span></label>" +
              '<input id="su-mail" name="email" type="email" autocomplete="email" inputmode="email">'
            : '<label for="su-code">' + t("Recovery code") + "</label>" +
              '<input id="su-code" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX">') +
          '<p class="form-error" role="alert" hidden></p>' +
          '<button class="btn" type="submit">' + esc(isNew ? (opts.action || t("Save nickname")) : t("Sign in")) + "</button>" +
          '<button class="link" type="button" data-swap>' +
            (isNew ? t("I already have a nickname") : t("I'm new here")) + "</button>" +
        "</form>";
      var form = $("form", el);
      var error = $(".form-error", el);
      $("[data-swap]", el).addEventListener("click", function () {
        mode = isNew ? "old" : "new";
        draw();
      });
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var nickname = form.nickname.value.replace(/\s+/g, " ").trim();
        if (nickname.length < 2) {
          error.textContent = t("Type a nickname of at least 2 characters.");
          error.hidden = false;
          form.nickname.focus();
          return;
        }
        var button = $("button[type=submit]", form);
        button.disabled = true;
        error.hidden = true;
        var call = isNew
          ? api("POST", "/api/signup", { nickname: nickname, email: form.email.value.trim() || undefined })
          : api("POST", "/api/login", { nickname: nickname, code: form.code.value });
        call.then(function (p) {
          var profile = { id: p.id, nickname: p.nickname, code: p.code };
          setProfile(profile);
          onDone(profile);
        }).catch(function (err) {
          button.disabled = false;
          error.textContent = err.message;
          error.hidden = false;
        });
      });
    }
    draw();
  }

  // What is written in the page itself: words marked data-t are translated,
  // and a data-lang-switch placeholder becomes the language button.
  if (LANG === "it") {
    $all("[data-t]").forEach(function (el) { el.textContent = t(el.textContent.replace(/\s+/g, " ").trim()); });
  }
  $all("[data-lang-switch]").forEach(function (el) { el.outerHTML = langLink(el.className); });

  return {
    API: API, api: api,
    lang: LANG, t: t, fromServer: fromServer, setLang: setLang, langLink: langLink,
    getProfile: getProfile, setProfile: setProfile,
    esc: esc, $: $, $all: $all, param: param, siteBase: siteBase, ordinal: ordinal,
    onPress: onPress, buzz: buzz, keepAwake: keepAwake,
    COLOURS: COLOURS, COLOUR_NAMES: COLOUR_NAMES, token: token, GAMES: GAMES, SETUPS: SETUPS,
    pickName: pickName, pickHow: pickHow, canStart: canStart,
    drawQr: drawQr, paintPad: paintPad, padFx: padFx, padGrid: padGrid,
    DIRECTIONS: DIRECTIONS, arrow: arrow,
    connect: connect, signupForm: signupForm
  };
})();
