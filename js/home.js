// Home page: join a room, start one, see the leaderboard, manage your
// nickname, and try a board that plays by itself in the hero.
(function () {
  "use strict";

  var $ = App.$;
  var esc = App.esc;

  // The page comes in English and in Italian (it/index.html, which
  // i18n/build.mjs makes from index.html). What this script says itself is
  // here, in both; what common.js says (the nickname form, errors) comes
  // from js/it.js. ROOT leads from the page back to the site's folder.
  var lang = document.documentElement.lang === "it" ? "it" : "en";
  var ROOT = document.documentElement.getAttribute("data-root") || "";
  var T = {
    en: {
      codeFour: "The room code is four letters. Ask whoever started the room.",
      noRoom: function (code) { return "There's no room called " + code + ". Check the four letters."; },
      emptyWeek: "Nobody has finished a match this week. Host a room and be the first name here.",
      emptyAll: "No matches yet. Host a room and be the first name here.",
      cols: ["Player", "Wins", "Matches", "Points"],
      pick: "Pick a nickname",
      save: "Save nickname",
      recovery: "Your recovery code",
      remembers: 'This phone remembers you. On another device, choose "I already have a nickname" and enter this code.',
      signOut: "Sign out on this device",
      signOutAsk: function (code) { return "Sign out? You'll need your recovery code (" + code + ") to use this nickname again."; }
    },
    it: {
      codeFour: "Il codice della stanza ha quattro lettere. Chiedilo a chi ha creato la stanza.",
      noRoom: function (code) { return "Non c'è nessuna stanza " + code + ". Controlla le quattro lettere."; },
      emptyWeek: "Questa settimana nessuno ha ancora finito una partita. Crea una stanza e metti qui il tuo nome per primo.",
      emptyAll: "Ancora nessuna partita. Crea una stanza e metti qui il tuo nome per primo.",
      cols: ["Giocatore", "Vittorie", "Partite", "Punti"],
      pick: "Scegli un nickname",
      save: "Salva il nickname",
      recovery: "Il tuo codice di recupero",
      remembers: 'Questo telefono si ricorda di te. Su un altro dispositivo scegli "Ho già un nickname" e inserisci questo codice.',
      signOut: "Esci da questo dispositivo",
      signOutAsk: function (code) { return "Vuoi uscire? Per usare di nuovo questo nickname ti servirà il codice di recupero (" + code + ")."; }
    }
  }[lang];

  // ------------------------------------------------------------- join

  var form = $("#join");
  var field = $("#code");
  var error = $("#join-error");

  field.addEventListener("input", function () {
    field.value = field.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
    error.hidden = true;
  });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var code = field.value.toUpperCase();
    if (!/^[A-Z]{4}$/.test(code)) {
      error.textContent = T.codeFour;
      error.hidden = false;
      field.focus();
      return;
    }
    var button = $("button", form);
    button.disabled = true;
    App.api("GET", "/api/rooms/" + code).then(function (info) {
      if (info.exists) {
        location.href = ROOT + "play.html?r=" + code + "&lang=" + lang;
        return;
      }
      button.disabled = false;
      error.textContent = T.noRoom(code);
      error.hidden = false;
      field.focus();
    }).catch(function (err) {
      button.disabled = false;
      error.textContent = err.message;
      error.hidden = false;
    });
  });

  // ------------------------------------------------------ start a room
  // "Big screen" is a plain link to host.html. The two setups without a
  // screen open the room right here and this phone joins it as a player.

  var hostError = $("#host-error");
  App.$all(".way[data-setup]").forEach(function (b) {
    b.addEventListener("click", function () {
      b.disabled = true;
      hostError.hidden = true;
      App.api("POST", "/api/rooms", { setup: b.getAttribute("data-setup") }).then(function (r) {
        location.href = ROOT + "play.html?r=" + r.code + "&lang=" + lang;
      }).catch(function (err) {
        b.disabled = false;
        hostError.textContent = err.message;
        hostError.hidden = false;
      });
    });
  });

  // ------------------------------------------------------ leaderboard

  var boardBody = $("#board-body");
  var period = "week";

  function loadBoard() {
    App.api("GET", "/api/leaderboard?period=" + period).then(function (data) {
      var rows = data.rows || [];
      if (!rows.length) {
        boardBody.innerHTML = '<p class="lb-empty">' + esc(period === "week" ? T.emptyWeek : T.emptyAll) + "</p>";
        return;
      }
      var mine = App.getProfile();
      boardBody.innerHTML =
        '<table class="lb"><thead><tr><th></th><th>' + T.cols.map(esc).join("</th><th>") + "</th></tr></thead><tbody>" +
        rows.map(function (r, i) {
          var isMe = mine && mine.nickname === r.nickname;
          return '<tr class="' + (isMe ? "is-me" : "") + '"><td>' + (i + 1) + "</td><td>" + esc(r.nickname) +
            "</td><td>" + r.wins + "</td><td>" + r.games + "</td><td>" + r.points + "</td></tr>";
        }).join("") + "</tbody></table>";
      // The table changes the page height, so a #board link lands late.
      if (location.hash === "#board" && !loadBoard.jumped) {
        loadBoard.jumped = true;
        $("#board").scrollIntoView();
      }
    }).catch(function (err) {
      boardBody.innerHTML = '<p class="lb-empty">' + esc(err.message) + "</p>";
    });
  }

  App.$all(".board-tabs button").forEach(function (b) {
    b.addEventListener("click", function () {
      period = b.getAttribute("data-period");
      App.$all(".board-tabs button").forEach(function (o) { o.className = o === b ? "is-on" : ""; });
      loadBoard();
    });
  });
  loadBoard();

  // ---------------------------------------------------------- profile

  var card = $("#me-card");

  function drawProfile() {
    var p = App.getProfile();
    if (!p) {
      App.signupForm(card, { title: T.pick, action: T.save }, drawProfile);
      return;
    }
    card.innerHTML =
      '<p class="me-name">' + esc(p.nickname) + "</p>" +
      "<p>" + esc(T.recovery) + "</p>" +
      '<p class="me-code">' + esc(p.code) + "</p>" +
      '<p class="soft">' + esc(T.remembers) + "</p>" +
      '<button class="link" id="signout">' + esc(T.signOut) + "</button>";
    $("#signout").addEventListener("click", function () {
      if (confirm(T.signOutAsk(p.code))) {
        App.setProfile(null);
        drawProfile();
      }
    });
    loadBoard();
  }
  drawProfile();

  // --------------------------------------------------- page furniture

  var calm = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  // "Join with a code" goes to the form and puts the cursor in it. Following
  // the link itself would take the focus away again.
  App.$all("[data-focus-code]").forEach(function (a) {
    a.addEventListener("click", function (e) {
      e.preventDefault();
      form.scrollIntoView();
      try { field.focus({ preventScroll: true }); } catch (err) { field.focus(); }
    });
  });

  // The eight tokens, each next to its name.
  App.$all("[data-tok]").forEach(function (li) {
    li.insertAdjacentHTML("afterbegin", App.token(+li.getAttribute("data-tok")));
  });

  // The names of the games roll by. Four laps side by side cover the
  // widest screen; the animation moves one lap and starts again.
  var ticker = $("#ticker");
  if (ticker && !calm) {
    var lap = ticker.innerHTML;
    ticker.innerHTML = lap + lap + lap + lap;
    ticker.className += " is-rolling";
  }

  // The big screen opens in the language of this page.
  App.$all('a[href$="host.html"]').forEach(function (a) { a.href += "?lang=" + lang; });

  // Choosing a language in the bar is remembered, so the first-visit guess
  // in the page's head doesn't send anyone back.
  App.$all(".nav-lang a").forEach(function (a) {
    a.addEventListener("click", function () {
      try { localStorage.setItem("rumpus.lang", a.getAttribute("lang")); } catch (e) { /* private mode */ }
    });
  });

  // -------------------------------------------------------- scrolling
  // The page answers the scroll. A gauge in the bar fills up, the link of
  // the section on screen lights, the wordmark's letters fly apart as the
  // hero leaves, and every block pops in when it arrives.

  var gauge = document.createElement("i");
  gauge.className = "nav-gauge";
  $(".nav").appendChild(gauge);
  var links = App.$all(".nav nav a");
  var spots = links.map(function (a) { return $(a.getAttribute("href")); });
  var hero = $(".hero");
  var queued = false;

  function follow() {
    queued = false;
    var y = window.pageYOffset || document.documentElement.scrollTop || 0;
    var h = window.innerHeight;
    var room = document.documentElement.scrollHeight - h;
    gauge.style.transform = "scaleX(" + (room > 0 ? Math.min(1, y / room) : 0) + ")";
    // The section that covers the upper third of the screen.
    var line = h * 0.35;
    for (var i = 0; i < links.length; i++) {
      var box = spots[i] && spots[i].getBoundingClientRect();
      links[i].className = box && box.top <= line && box.bottom > line ? "is-here" : "";
    }
    // 0 with the hero in place, 1 once it has scrolled away.
    if (!calm) hero.style.setProperty("--s", Math.min(1, y / (hero.offsetHeight || 1)).toFixed(3));
  }
  function queue() {
    if (queued) return;
    queued = true;
    if (window.requestAnimationFrame) window.requestAnimationFrame(follow); else setTimeout(follow, 16);
  }
  window.addEventListener("scroll", queue);
  window.addEventListener("resize", queue);
  follow();

  // Blocks pop in as they arrive, each a touch after its neighbour and
  // tilted the other way, the way the wordmark's letters stand. Nothing is
  // hidden unless the browser can tell when a block arrives.
  if (!calm && window.IntersectionObserver) {
    var arrivals = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.className += " is-in";
        arrivals.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });
    App.$all(".door, .band > .wrap > h2, .band > .wrap > .lead, .steps li, .ways3 li, .sub, .sub-lead, " +
      ".gamelist li, .uses li, .tokens li, .perks li, .split-main, .split-side, .faq details, .last-go").forEach(function (el) {
      var i = Array.prototype.indexOf.call(el.parentNode.children, el);
      var alone = /^(H2|H3|P)$/.test(el.tagName);
      el.style.setProperty("--wait", (alone ? 0 : (i % 4) * 0.08) + "s");
      el.style.setProperty("--tilt", (alone ? 0 : (i % 2 ? 1.5 : -1.5)) + "deg");
      el.className += " rise";
      arrivals.observe(el);
    });
    document.documentElement.className += " can-move";
  }

  // ------------------------------------------------------------- demo
  // The board in the hero plays Splat by itself. The visitor is the
  // purple star and can hit it; the other tokens come and go on their own.

  var demoPads = $("#demo-pads");
  if (demoPads) {
    (function () {
      var ME = 4;
      var LIFE = 1700;
      var cells = [];
      var score = 0;
      var timer = null;
      var nextAt = 0;
      var onScreen = true;

      demoPads.innerHTML = App.padGrid(3);
      var els = App.$all(".pad", demoPads);
      var scoreEl = $("#demo-score");
      $("#demo-me").innerHTML = App.token(ME);

      function put(i, c, hitAt) {
        cells[i] = { c: c, born: Date.now(), hitAt: hitAt };
        App.paintPad(els[i], { c: c, s: c, k: "tok", h: 0 });
      }
      function clear(i) {
        cells[i] = null;
        App.paintPad(els[i], null);
      }
      function spawn() {
        var free = [];
        var taken = {};
        for (var i = 0; i < 9; i++) {
          if (cells[i]) taken[cells[i].c] = true; else free.push(i);
        }
        if (free.length < 6) return; // four tokens on the board is plenty
        var c = ME;
        if (taken[ME] || Math.random() > 0.5) {
          do { c = Math.floor(Math.random() * 8); } while (c === ME || taken[c]);
        }
        // Somebody else's token is hit by its owner, most of the time.
        var hitAt = c !== ME && Math.random() < 0.75 ? Date.now() + 500 + Math.random() * 900 : 0;
        put(free[Math.floor(Math.random() * free.length)], c, hitAt);
      }
      function tick() {
        var now = Date.now();
        for (var i = 0; i < 9; i++) {
          var cell = cells[i];
          if (!cell) continue;
          if (cell.hitAt && now >= cell.hitAt) {
            clear(i);
            App.padFx(els[i], { k: "hit", c: cell.c });
          } else if (now - cell.born >= LIFE) {
            clear(i);
          }
        }
        if (now >= nextAt) {
          spawn();
          nextAt = now + 350 + Math.random() * 450;
        }
      }
      function start() { if (!timer) timer = setInterval(tick, 100); }
      function stop() { clearInterval(timer); timer = null; }

      // A click, not a press: a finger that starts a scroll on the board
      // shouldn't count as a tap.
      demoPads.addEventListener("click", function (e) {
        var i = els.indexOf(e.target);
        if (i < 0) return;
        start();
        var cell = cells[i];
        if (cell && cell.c === ME) {
          var pts = Math.max(10, 100 - Math.round((Date.now() - cell.born) / 20));
          score += pts;
          scoreEl.textContent = score;
          clear(i);
          App.padFx(els[i], { k: "hit", c: ME, pts: pts });
        } else {
          App.padFx(els[i], { k: "miss" });
        }
      });

      // With reduced motion the board holds still until it is tapped.
      if (calm) {
        put(1, 0, 0);
        put(5, ME, 0);
        put(6, 2, 0);
        return;
      }
      // It only plays while someone can see it.
      if (window.IntersectionObserver) {
        new IntersectionObserver(function (entries) {
          onScreen = entries[entries.length - 1].isIntersecting;
          if (onScreen && !document.hidden) start(); else stop();
        }).observe(demoPads);
      } else {
        start();
      }
      document.addEventListener("visibilitychange", function () {
        if (document.hidden) stop(); else if (onScreen) start();
      });
    })();
  }
})();
