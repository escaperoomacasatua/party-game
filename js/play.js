// The phone. What it is depends on how the room is set up:
//   screen  a controller; the player watches the big screen
//   table   two pads of a board made of all the phones lying on a table
//   hands   the whole board, played on the phone in the player's hand
(function () {
  "use strict";

  var $ = App.$;
  var esc = App.esc;
  var t = App.t;
  var stage = $("#stage");
  var note = $("#note");

  var code = (App.param("r") || "").toUpperCase();
  var profile = App.getProfile();
  var sock = null;
  var room = null;
  var me = null;        // my entry in room.players
  var view = null;
  var viewKey = "";
  var timers = [];

  function flood(name) { document.body.setAttribute("data-flood", name); }
  function later(ms, fn) { var h = setTimeout(fn, ms); timers.push(h); return h; }
  function clearLater() { timers.forEach(clearTimeout); timers = []; }
  function say(o) { if (sock) sock.send(o); }
  function input(o) { o.t = "in"; say(o); }
  function msg(text) { var el = $("#msg"); if (el) el.textContent = text; }
  function now() { return window.performance && performance.now ? performance.now() : Date.now(); }
  function points(n) {
    var signed = (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n);
    return Math.abs(n) === 1 ? t("{n} point", { n: signed }) : t("{n} points", { n: signed });
  }
  function mine(res) {
    for (var i = 0; i < res.length; i++) if (res[i].id === room.you) return res[i];
    return null;
  }
  function myPlace() {
    var better = room.players.filter(function (p) { return p.score > me.score; }).length;
    return better + 1;
  }
  /** True when there is no big screen, so the phones have to show everything. */
  function noScreen() { return room.setup !== "screen"; }
  function byId(id) {
    for (var i = 0; i < room.players.length; i++) if (room.players[i].id === id) return room.players[i];
    return null;
  }

  /** The standings as a short list, for rooms without a big screen. */
  function standings(showGain) {
    var sorted = room.players.slice().sort(function (a, b) { return b.score - a.score; });
    var place = 0;
    var prev = null;
    return '<ul class="p-rows">' + sorted.map(function (p, i) {
      if (p.score !== prev) { place = i + 1; prev = p.score; }
      return '<li class="' + (p.id === room.you ? "is-me" : "") + '">' +
        '<span class="place">' + place + "</span>" + App.token(p.c) +
        '<span class="name">' + esc(p.name) + "</span>" +
        (showGain && p.gain ? '<span class="gain">+' + p.gain + "</span>" : "") +
        '<span class="pts">' + p.score + "</span></li>";
    }).join("") + "</ul>";
  }

  /** The VIP of a room without a screen can stop a match between games. */
  function endLink() {
    return noScreen() && me.vip ? '<button class="link" id="end">' + t("End the match") + "</button>" : "";
  }
  function wireEnd() {
    var el = $("#end");
    if (el) el.addEventListener("click", function () { say({ t: "quit" }); });
  }

  // ---------------------------------------------------- between games

  var Lobby = {
    enter: function () {
      flood("lobby");
      var site = App.siteBase().replace(/^https?:\/\//, "").replace(/\/$/, "");
      stage.innerHTML =
        '<div class="p-center">' +
          (noScreen()
            ? '<p class="p-code-lead">' + t("Room code") + "</p>" +
              '<p class="p-code">' + esc(room.code) + "</p>" +
              '<div class="qr p-qr" id="qr"></div>' +
              '<p class="soft">' + t("Friends scan this, or type the code at {site}", { site: esc(site) }) + "</p>"
            : App.token(me.c, "tok-big") +
              "<h1>" + t("You're in, {name}", { name: esc(me.name) }) + "</h1>" +
              "<p>" + t("You are the {colour}. Look for it on the big screen.", { colour: "<b>" + App.COLOUR_NAMES[me.c].toLowerCase() + "</b>" }) + "</p>") +
          '<ul class="p-people" id="people"></ul>' +
          '<div id="vip"></div>' +
          '<details class="recovery"><summary>' + t("Changing phones later?") + "</summary>" +
            t("Your recovery code keeps this nickname yours on another device:") +
            "<b>" + esc(profile.code) + "</b>" + t("Write it down or take a screenshot.") + "</details>" +
          '<button class="link" id="leave">' + t("Leave the room") + "</button>" +
          App.langLink() +
        "</div>";
      if (noScreen() && window.qrcode) App.drawQr($("#qr"), App.siteBase() + "play.html?r=" + room.code);
      $("#leave").addEventListener("click", function () {
        say({ t: "leave" });
        sock.close();
        location.href = "index.html";
      });
      this.key = "";
      this.update();
    },

    /** The controls of the player who runs the room. */
    controls: function () {
      var box = $("#vip");
      var options = '<optgroup label="' + t("A mix") + '">' +
        '<option value="mix5">' + t("Mix of 5 games") + '</option><option value="mix3">' + t("Mix of 3 games") + "</option></optgroup>" +
        '<optgroup label="' + t("One game") + '">' + room.games.map(function (id) {
          return '<option value="' + id + '">' + esc(App.GAMES[id].name + " (" + App.GAMES[id].type.toLowerCase() + ")") + "</option>";
        }).join("") + "</optgroup>";
      box.innerHTML =
        (noScreen()
          ? '<div class="seg" role="group" aria-label="' + t("Where the phones are") + '">' +
              '<button data-setup="table">' + t("On the table") + '</button><button data-setup="hands">' + t("In our hands") + "</button></div>" +
            '<p class="soft" id="setup-how"></p>'
          : "") +
        '<label class="p-label" for="pick">' + t("What to play") + "</label>" +
        '<select class="field p-select" id="pick">' + options + "</select>" +
        '<p class="soft" id="pick-how"></p>' +
        '<button class="btn" id="start">' + t("Start") + "</button>" +
        '<p class="soft" id="count"></p>';
      $("#start").addEventListener("click", function () { say({ t: "start" }); });
      $("#pick").addEventListener("change", function () { say({ t: "pick", pick: this.value }); });
      App.$all(".seg button", box).forEach(function (b) {
        b.addEventListener("click", function () { say({ t: "setup", setup: b.getAttribute("data-setup") }); });
      });
    },

    update: function () {
      var box = $("#vip");
      var n = room.players.length;
      var here = room.players.filter(function (p) { return p.on; }).length;
      var key = (me.vip ? "vip" : "guest") + ":" + noScreen() + ":" + room.games.join();
      if (key !== this.key) {
        this.key = key;
        if (me.vip) this.controls();
        else box.innerHTML = '<p id="plan"></p><p class="soft" id="count"></p>';
      }
      if (noScreen()) {
        $("#people").innerHTML = room.players.map(function (p) {
          return '<li class="' + (p.on ? "" : "is-off") + '">' + App.token(p.c) + esc(p.name) + (p.id === room.you ? " " + t("(you)") : "") + "</li>";
        }).join("");
      }
      var how = App.pickHow(room.pick, room.setup === "screen" ? "screen" : room.setup, me.vip ? here : 8);
      if (room.setup === "screen" && typeof room.pick === "string" && App.GAMES[room.pick] && here >= App.GAMES[room.pick].min) {
        how = App.GAMES[room.pick].type + ". " + App.GAMES[room.pick].phone;
      }
      if (me.vip) {
        App.$all(".seg button", box).forEach(function (b) {
          b.className = b.getAttribute("data-setup") === room.setup ? "is-on" : "";
        });
        if ($("#setup-how")) $("#setup-how").textContent = App.SETUPS[room.setup].how;
        if (typeof room.pick === "string") $("#pick").value = room.pick;
        $("#pick-how").textContent = how;
        $("#start").disabled = !App.canStart(room.pick, here);
        $("#count").textContent = n === 1
          ? t("You're the only one here so far. Start when everyone is in.")
          : t("{n} players are in. Start when everyone is ready.", { n: n });
      } else {
        var vip = room.players.filter(function (p) { return p.vip; })[0];
        $("#plan").textContent = (noScreen() ? App.SETUPS[room.setup].name + ". " : "") + t("Up next: {game}.", { game: App.pickName(room.pick) });
        $("#count").textContent = vip ? t("Waiting for {name} to start.", { name: vip.name }) : t("Waiting for the host to start.");
      }
    }
  };

  var Intro = {
    enter: function () {
      var g = App.GAMES[room.match.id];
      var how = room.setup === "screen" ? g.phone : g[room.setup];
      flood(room.match.id);
      stage.innerHTML =
        '<div class="p-center">' +
          "<h1>" + esc(g.name) + "</h1>" +
          "<p>" + esc(how) + "</p>" +
          (room.setup === "table" ? '<p class="soft">' + t("Lay this phone flat on the table, screen up.") + "</p>" : "") +
          endLink() +
        "</div>";
      wireEnd();
      App.buzz(40);
    }
  };

  var Scores = {
    enter: function () {
      flood("lobby");
      stage.innerHTML = noScreen()
        ? '<div class="p-center">' +
            "<h1>" + (room.match.i + 1 >= room.match.n ? t("Final scores coming up") : t("Standings")) + "</h1>" +
            standings(true) + endLink() +
          "</div>"
        : '<div class="p-center">' +
            '<p class="p-place">' + App.ordinal(myPlace()) + "</p>" +
            "<h1>" + t("{n} points", { n: me.score }) + "</h1>" +
            "<p>" + (me.gain ? t("{points} from that game.", { points: points(me.gain) }) : t("Nothing from that game. Shake it off.")) + "</p>" +
          "</div>";
      wireEnd();
    }
  };

  var Final = {
    enter: function () {
      flood("lobby");
      var f = room.final;
      var row = mine(f.rows);
      var place = row ? row.place : myPlace();
      var title = f.team && f.rows.length > 1 ? t("Team score: {score}", { score: me.score })
        : place === 1 ? (f.rows.filter(function (r) { return r.place === 1; }).length > 1 ? t("You share the win") : t("You win!"))
        : t("Match over");
      stage.innerHTML =
        '<div class="p-center">' +
          (f.team ? "" : '<p class="p-place">' + App.ordinal(place) + "</p>") +
          "<h1>" + title + "</h1>" +
          (noScreen() ? standings(false) : "<p>" + t("{n} points.", { n: me.score }) + "</p>") +
          '<p class="soft" id="saved"></p>' +
          '<div id="vip"></div>' +
          '<a class="link" href="index.html#board">' + t("See the leaderboard") + "</a>" +
        "</div>";
      this.update();
    },
    update: function () {
      var f = room.final;
      $("#saved").textContent = !f.counts ? t("Practice rounds don't count for the leaderboard.")
        : f.saved ? t("These points are on the leaderboard.") : "";
      var box = $("#vip");
      if (me.vip && !box.firstChild) {
        box.innerHTML = '<button class="btn" id="again">' + t("Play again") + "</button>";
        $("#again").addEventListener("click", function () { say({ t: "again" }); });
      } else if (!me.vip) {
        box.innerHTML = "";
      }
    }
  };

  var Watching = {
    enter: function () {
      stage.innerHTML =
        '<div class="p-center">' +
          App.token(me.c, "tok-big") +
          "<h1>" + t("You're in") + "</h1>" +
          "<p>" + t("A game is already running. You join when the next one starts.") + "</p>" +
        "</div>";
    }
  };

  // -------------------------------------------------------- pad games

  /**
   * Reports every finger going down on a pad and coming up again. Several
   * fingers, from several people, can be on one phone at the same time.
   */
  function wirePads(root, onDown, onUp) {
    var downs = {}; // pointer or touch id -> the pad it went down on

    function padOf(el) {
      while (el && el !== root) {
        if (el.getAttribute && el.getAttribute("data-i") !== null) return el;
        el = el.parentNode;
      }
      return null;
    }
    function press(id, target) {
      var el = padOf(target);
      if (!el || downs[id]) return;
      downs[id] = el;
      el.classList.add("is-down");
      onDown(Number(el.getAttribute("data-i")), el);
    }
    function release(id) {
      var el = downs[id];
      if (!el) return;
      delete downs[id];
      var still = false;
      for (var k in downs) if (downs[k] === el) still = true;
      if (!still) el.classList.remove("is-down");
      onUp(Number(el.getAttribute("data-i")), el);
    }

    if (window.PointerEvent) {
      root.addEventListener("pointerdown", function (e) {
        if (e.button) return;
        e.preventDefault();
        press("p" + e.pointerId, e.target);
      });
      var up = function (e) { release("p" + e.pointerId); };
      // Listen on the window: a finger may slide off the pad before it lifts.
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
      return function () {
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
      };
    }
    root.addEventListener("touchstart", function (e) {
      e.preventDefault();
      for (var i = 0; i < e.changedTouches.length; i++) press("t" + e.changedTouches[i].identifier, e.changedTouches[i].target);
    });
    var touchUp = function (e) {
      for (var i = 0; i < e.changedTouches.length; i++) release("t" + e.changedTouches[i].identifier);
    };
    root.addEventListener("touchend", touchUp);
    root.addEventListener("touchcancel", touchUp);
    root.addEventListener("mousedown", function (e) { press("m", e.target); });
    var mouseUp = function () { release("m"); };
    window.addEventListener("mouseup", mouseUp);
    return function () { window.removeEventListener("mouseup", mouseUp); };
  }

  // One view for all the pad games. The server says what every pad shows.
  var Pad = {
    enter: function () {
      var self = this;
      var g = room.game;
      var mode = this.mode = room.setup;
      var html;
      if (mode === "table") {
        html = '<div class="pads pads-table" id="pads">' + ((room.me && room.me.own) || []).map(function (i) {
          return '<button class="pad" data-i="' + i + '" aria-label="' + t("Pad") + '"></button>';
        }).join('<p class="seam" id="msg"></p>') + "</div>";
      } else {
        html = '<p class="p-msg" id="msg"></p>' +
          '<div class="pads pads-' + g.grid + '" id="pads">' + App.padGrid(g.grid) + "</div>";
      }
      stage.className = mode === "table" ? "is-table" : "";
      stage.innerHTML = '<div class="p-game">' + html + '<p class="p-count" id="count"></p></div>';
      this.els = {};
      this.shown = {};
      App.$all("#pads .pad", stage).forEach(function (el) { self.els[el.getAttribute("data-i")] = el; });
      this.unwire = wirePads($("#pads"), function (i) {
        var o = { k: "d", i: i };
        // How long this pad has looked the way it does: the server uses it to judge reactions.
        if (self.shown[i]) o.rt = Math.round(now() - self.shown[i]);
        input(o);
        App.buzz(8);
      }, function (i) {
        input({ k: "u", i: i });
      });
      $("#pads").addEventListener("contextmenu", function (e) { e.preventDefault(); });
      this.sync();
    },

    leave: function () {
      if (this.unwire) this.unwire();
      stage.className = "";
    },

    paint: function (i, cell) {
      var el = this.els[i];
      if (el && App.paintPad(el, cell)) this.shown[i] = now();
    },

    sync: function () {
      var self = this;
      var g = room.game;
      if (this.mode === "table" && room.me && room.me.own) {
        room.me.own.forEach(function (i, n) { self.paint(i, room.me.cells[n]); });
      } else if (this.mode === "hands") {
        (g.cells || []).forEach(function (cell, i) { self.paint(i, cell); });
      }
      this.hud(g.hud);
    },

    update: function () { this.sync(); },

    hud: function (h) {
      var out = (h.out || []).indexOf(room.you) >= 0;
      var spot = (h.spot || []).indexOf(room.you) >= 0;
      var text = App.fromServer(h.msg) || (this.mode === "screen" ? App.GAMES[room.game.id].phone : "");
      if (out && this.mode !== "table") text = t("You're out.") + " " + text;
      var el = $("#msg");
      if (el) {
        el.textContent = text;
        el.className = (this.mode === "table" ? "seam" : "p-msg") + (spot ? " is-you" : "");
      }
      $("#bar-score").textContent = me.score + ((h.pts && h.pts[room.you]) || 0);
    },

    sound: function (m) {
      if (this.mode === "screen" || !window.Sfx) return;
      // Held in the hand, every phone hears every event: only play your own.
      if (this.mode === "hands" && m.k !== "boom" && m.k !== "note" && m.c !== me.c) return;
      Sfx.play(m.k === "hit" ? "hit" : m.k === "miss" ? "miss" : m.k === "boom" ? "fake"
        : m.k === "note" ? "note" + ((m.n || 0) % 4) : "done");
    },

    event: function (m) {
      var el;
      if (m.e === "begin") {
        var count = $("#count");
        [3, 2, 1].forEach(function (n, i) {
          later(i * (m.lead / 3), function () { count.textContent = n; });
        });
        later(m.lead, function () { count.textContent = ""; App.buzz(60); });
      } else if (m.e === "pad") {
        if (this.mode !== "screen") this.paint(m.i, m.cell);
      } else if (m.e === "fx") {
        el = this.els[m.i];
        if (el && this.mode !== "screen") App.padFx(el, m);
        this.sound(m);
        if (m.k === "boom") App.buzz([70, 40, 70]);
      } else if (m.e === "fb") {
        // On a controller: was that press worth anything?
        el = this.els[m.i];
        if (!el) return;
        var cls = m.ok ? "is-ok" : "is-bad";
        el.classList.add(cls);
        setTimeout(function () { el.classList.remove(cls); }, 180);
        App.buzz(m.ok ? 20 : [40, 30, 40]);
      } else if (m.e === "hud") {
        this.hud(m.hud);
      } else if (m.e === "end") {
        $("#pads").className += " is-over";
      }
    }
  };

  // ------------------------------------------ games for the big screen

  var Games = {};

  Games.snap = {
    enter: function () {
      var self = this;
      stage.innerHTML =
        '<div class="p-game">' +
          '<p class="p-msg" id="msg"></p>' +
          '<button class="bigbtn" id="tap">' + t("Tap") + "</button>" +
        "</div>";
      App.onPress($("#tap"), function () {
        if (self.locked) return;
        self.locked = true;
        input({ k: "tap" });
        App.buzz(15);
      });
      var g = room.game;
      if (g.st === "res" && g.res) this.res(g.res);
      else this.wait();
    },
    wait: function () {
      this.locked = false;
      $("#tap").className = "bigbtn";
      msg(t("Eyes on the big screen. Tap when it turns yellow."));
    },
    res: function (res) {
      this.locked = true;
      var r = mine(res);
      var place = 0;
      for (var i = 0; i < res.length; i++) { if (res[i].ms) place++; if (res[i] === r) break; }
      $("#tap").className = "bigbtn is-off";
      msg(!r ? "" : r.early ? t("Too early. {points}.", { points: points(r.pts) })
        : r.ms ? t("{place} in {ms} ms. {points}.", { place: App.ordinal(place), ms: r.ms, points: points(r.pts) })
        : t("You didn't tap that round."));
    },
    event: function (m) {
      if (m.e === "wait") this.wait();
      else if (m.e === "early") {
        $("#tap").className = "bigbtn is-bad";
        msg(t("Too early!"));
        App.buzz([60, 40, 60]);
      } else if (m.e === "tapped") {
        $("#tap").className = "bigbtn is-ok";
        msg(t("Got it. Let's see who was faster."));
      } else if (m.e === "res") this.res(m.res);
    }
  };

  Games.copy = {
    enter: function () {
      var keys = "";
      for (var d = 0; d < 4; d++) {
        keys += '<button class="key key' + d + ' is-lit" data-d="' + d + '" aria-label="' + App.DIRECTIONS[d] + '">' + App.arrow(d) + "</button>";
      }
      stage.innerHTML =
        '<div class="p-game">' +
          '<p class="p-msg" id="msg"></p>' +
          '<div class="dots" id="dots"></div>' +
          '<div class="dpad is-off" id="pad">' + keys + "</div>" +
        "</div>";
      var self = this;
      App.$all("#pad .key", stage).forEach(function (b) {
        App.onPress(b, function () {
          if (!self.open) return;
          input({ k: "dir", d: Number(b.getAttribute("data-d")) });
          App.buzz(10);
        });
      });
      var g = room.game;
      var mineNow = room.me || {};
      if (g.st === "go" && !mineNow.s) { this.go(g.len); this.dots(mineNow.n || 0); }
      else if (g.st === "res" && g.res) this.res(g.res);
      else this.watch(g.len);
    },
    dots: function (n) {
      var html = "";
      for (var i = 0; i < this.len; i++) html += '<i class="' + (i < n ? "is-on" : "") + '"></i>';
      $("#dots").innerHTML = html;
    },
    lock: function () { this.open = false; $("#pad").className = "dpad is-off"; },
    watch: function (len) {
      this.len = len;
      this.lock();
      this.dots(0);
      msg(t("Watch the big screen and memorise the arrows."));
    },
    go: function (len) {
      this.len = len;
      this.open = true;
      $("#pad").className = "dpad";
      this.dots(0);
      msg(t("Your turn. Repeat the arrows."));
      App.buzz(30);
    },
    res: function (res) {
      this.lock();
      var r = mine(res);
      if (!r) return;
      msg(r.s === "done" ? t("You got it. {points}.", { points: points(r.pts) })
        : r.s === "fail" ? t("Wrong arrow. {points}.", { points: points(r.pts) })
        : t("Out of time. {points}.", { points: points(r.pts) }));
    },
    event: function (m) {
      if (m.e === "watch") this.watch(m.len);
      else if (m.e === "go") this.go(m.len);
      else if (m.e === "ok") this.dots(m.n);
      else if (m.e === "done") { this.dots(this.len); this.lock(); msg(t("Perfect! {points}.", { points: points(m.pts) })); App.buzz(40); }
      else if (m.e === "fail") { this.lock(); msg(t("Wrong arrow. {points}.", { points: points(m.pts) })); App.buzz([60, 40, 60]); }
      else if (m.e === "res") this.res(m.res);
    }
  };

  Games.blackout = {
    enter: function () {
      var self = this;
      stage.innerHTML =
        '<div class="p-game">' +
          '<p class="p-msg" id="msg"></p>' +
          '<button class="bigbtn is-off" id="stop">' + t("Stop") + "</button>" +
        "</div>";
      App.onPress($("#stop"), function () {
        if (!self.open) return;
        self.open = false;
        input({ k: "stop" });
        App.buzz(20);
      });
      var g = room.game;
      this.target = g.target;
      if (g.st === "res" && g.res) this.res(g.target, g.res);
      else if (g.st === "run" && !(room.me && room.me.stopped)) this.run();
      else if (g.st === "run") this.stopped();
      else this.showTarget(g.target);
    },
    showTarget: function (target) {
      this.target = target;
      this.open = false;
      $("#stop").className = "bigbtn is-off";
      msg(t("Get ready to stop the clock at {seconds}s.", { seconds: target.toFixed(1) }));
    },
    run: function () {
      this.open = true;
      $("#stop").className = "bigbtn";
      msg(t("Stop at {seconds}s. Count in your head.", { seconds: this.target.toFixed(1) }));
    },
    stopped: function () {
      this.open = false;
      $("#stop").className = "bigbtn is-ok";
      msg(t("Stopped. The big screen will show how close you were."));
    },
    res: function (target, res) {
      this.open = false;
      $("#stop").className = "bigbtn is-off";
      var r = mine(res);
      if (!r) return;
      if (r.time === undefined) { msg(t("You never stopped the clock.")); return; }
      var diff = r.time - target;
      var vars = { time: r.time.toFixed(2), diff: Math.abs(diff).toFixed(2), points: points(r.pts) };
      msg(diff >= 0 ? t("You stopped at {time}s, {diff}s late. {points}.", vars)
        : t("You stopped at {time}s, {diff}s early. {points}.", vars));
    },
    event: function (m) {
      if (m.e === "target") this.showTarget(m.target);
      else if (m.e === "run") this.run();
      else if (m.e === "stopped") this.stopped();
      else if (m.e === "res") this.res(m.target, m.res);
    }
  };

  Games.dash = {
    enter: function () {
      var self = this;
      stage.innerHTML =
        '<div class="p-game">' +
          '<p class="p-msg" id="msg">' + t("Thumbs ready. Alternate left and right.") + "</p>" +
          '<div class="p-track"><i id="prog"></i></div>' +
          '<div class="lr"><button id="L" class="is-next">' + t("Left") + '</button><button id="R" class="is-next">' + t("Right") + "</button></div>" +
        "</div>";
      var g = room.game;
      this.goal = g.goal;
      this.n = (room.me && room.me.n) || 0;
      this.sent = this.n;
      this.next = null;
      this.running = g.st === "run";
      this.draw();
      ["L", "R"].forEach(function (side) {
        App.onPress($("#" + side), function () { self.press(side); });
      });
      // Report the tap count ten times a second rather than per tap.
      this.loop = setInterval(function () {
        if (self.n !== self.sent) { self.sent = self.n; input({ k: "mash", n: self.n }); }
      }, 100);
      if (g.st === "res" && g.res) this.end(g.res);
    },
    leave: function () { clearInterval(this.loop); },
    press: function (side) {
      if (!this.running || this.n >= this.goal) return;
      if (this.next && this.next !== side) return; // same thumb twice doesn't count
      this.n++;
      this.next = side === "L" ? "R" : "L";
      $("#L").className = this.next === "L" ? "is-next" : "";
      $("#R").className = this.next === "R" ? "is-next" : "";
      this.draw();
    },
    draw: function () { $("#prog").style.transform = "scaleX(" + Math.min(1, this.n / this.goal) + ")"; },
    end: function (res) {
      this.running = false;
      var r = mine(res);
      if (r) msg(r.fin ? t("You finished {place}. {points}.", { place: App.ordinal(r.place), points: points(r.pts) })
        : t("You came {place}. {points}.", { place: App.ordinal(r.place), points: points(r.pts) }));
    },
    event: function (m) {
      if (m.e === "count") {
        this.goal = m.goal;
        [3, 2, 1].forEach(function (n, i) {
          later(i * (m.lead / 3), function () { msg(t("Thumbs ready: {n}", { n: n })); });
        });
      } else if (m.e === "begin") {
        this.running = true;
        msg(t("Go! Left, right, left, right."));
        App.buzz(60);
      } else if (m.e === "fin") {
        this.running = false;
        msg(t("Over the line, {place}!", { place: App.ordinal(m.place) }));
        App.buzz(80);
      } else if (m.e === "end") this.end(m.res);
    }
  };

  // -------------------------------------------------------- rendering

  function render() {
    var watching = room.phase === "play" && !room.playing;
    var isPad = room.phase === "play" && !watching && room.game && room.game.pad;
    // On the table the whole screen belongs to the two pads.
    $("#bar").hidden = !!(isPad && room.setup === "table");
    $("#bar-tok").innerHTML = App.token(me.c);
    $("#bar-name").textContent = me.name;
    $("#bar-score").textContent = room.phase === "lobby" ? room.code : me.score;

    var key = room.phase + ":" + (room.match ? room.match.i : "") + (watching ? ":w" : "") +
      (room.phase === "play" || room.phase === "lobby" ? ":" + room.setup : "");
    if (key !== viewKey) {
      if (view && view.leave) view.leave();
      clearLater();
      viewKey = key;
      view = room.phase === "lobby" ? Lobby
        : room.phase === "intro" ? Intro
        : room.phase === "scores" ? Scores
        : room.phase === "final" ? Final
        : watching ? Watching
        : isPad ? Pad
        : Games[room.match.id];
      if (room.phase === "play") flood(isPad && room.setup === "table" ? "table" : room.match.id);
      view.enter();
    } else if (view && view.update) {
      view.update();
    }
  }

  function panel(title, text, linkText, href) {
    if (view && view.leave) view.leave();
    clearLater();
    view = null;
    viewKey = "";
    flood("lobby");
    $("#bar").hidden = true;
    stage.innerHTML =
      '<div class="p-center">' +
        "<h1>" + esc(title) + "</h1>" +
        (text ? "<p>" + esc(text) + "</p>" : "") +
        '<a class="btn" href="' + href + '">' + esc(linkText) + "</a>" +
      "</div>";
  }

  function onMessage(m) {
    if (m.t === "room") {
      room = m;
      me = null;
      for (var i = 0; i < m.players.length; i++) if (m.players[i].id === m.you) me = m.players[i];
      if (me) render();
    } else if (m.t === "g") {
      if (view && view.event && room && room.phase === "play") view.event(m);
    } else if (m.t === "err" && m.code === "bad_login") {
      App.setProfile(null);
      profile = null;
      askName(t("That nickname isn't recognised any more. Pick one to keep playing."));
    } else if (m.t === "bye" && m.reason === "replaced") {
      panel(t("Playing somewhere else"), t("This nickname just joined from another tab or device."), t("Rejoin here"), location.href);
    } else if (m.t === "err" || m.t === "bye") {
      panel(m.code === "room_full" ? t("Room is full") : t("This room has closed"),
        App.fromServer(m.message) || t("Ask the host to open a new one."), t("Back to start"), "index.html");
    }
  }

  function onStatus(s) {
    note.hidden = !(s === "lost" || (s === "connecting" && room));
    note.textContent = t("Reconnecting");
  }

  function join() {
    stage.innerHTML = '<div class="p-center"><h1>' + t("Joining room {code}", { code: esc(code) }) + "</h1></div>";
    App.keepAwake();
    sock = App.connect(code, function () {
      return { t: "hello", role: "player", nickname: profile.nickname, code: profile.code };
    }, { message: onMessage, status: onStatus });
  }

  function askName(lead) {
    if (sock) sock.close();
    $("#bar").hidden = true;
    stage.innerHTML = '<div class="p-signup"><p class="lead" id="lead"></p><div id="form"></div>' + App.langLink() + "</div>";
    $("#lead").textContent = lead || "";
    App.signupForm($("#form"), { title: t("Pick a nickname"), action: t("Join room {code}", { code: code }) }, function (p) {
      profile = p;
      join();
    });
  }

  // ------------------------------------------------------------- boot

  if (!/^[A-Z]{4}$/.test(code)) {
    location.replace("index.html");
  } else {
    App.api("GET", "/api/rooms/" + code).then(function (info) {
      if (!info.exists) {
        panel(t("No room called {code}", { code: code }), t("Check the four letters and try again."), t("Type the code again"), "index.html");
      } else if (profile) {
        join();
      } else {
        askName(t("Room {code} is open. One thing first:", { code: code }));
      }
    }).catch(function (err) {
      panel(t("Can't reach the game"), App.fromServer(err.message), t("Try again"), location.href);
    });
  }
})();
