// The big screen: TV, laptop or tablet that everyone can see. It shows
// the room code, the cues for every mini-game and the scores. All game
// rules run on the server; this file only draws what the server says.
(function () {
  "use strict";

  var $ = App.$;
  var esc = App.esc;
  var t = App.t;
  var stage = $("#stage");
  var note = $("#note");

  var session = null;   // { code, hostKey }
  var sock = null;
  var room = null;      // latest snapshot from the server
  var players = {};     // id -> player, from the latest snapshot
  var view = null;
  var viewKey = "";
  var timers = [];
  var frame = 0;
  var playlist = App.param("games") ? App.param("games").split(",") : null;

  // ------------------------------------------------------------ tools

  function flood(name) { document.body.setAttribute("data-flood", name); }
  function later(ms, fn) { var h = setTimeout(fn, ms); timers.push(h); return h; }
  function clearLater() {
    timers.forEach(clearTimeout);
    timers = [];
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  }
  function P(id) { return players[id] || { name: "?", c: 0 }; }
  function tok(id, cls) { return App.token(P(id).c, cls); }
  function signed(n) { return (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n); }

  /** One line of a results table. */
  function row(place, id, detail, pts) {
    return "<li>" +
      '<span class="place">' + (place || "") + "</span>" + tok(id) +
      '<span class="name">' + esc(P(id).name) + "</span>" +
      (detail ? '<span class="detail">' + esc(detail) + "</span>" : "") +
      '<span class="pts">' + esc(pts) + "</span></li>";
  }

  /**
   * Shrinks the results table until everything fits on the stage, so a
   * full room of eight is as readable as a room of three.
   */
  function fitRows() {
    var lists = App.$all(".rows", stage);
    var row = 3.3;
    var size = 1.45;
    function over() { return stage.scrollHeight > stage.clientHeight + 1; }
    lists.forEach(function (l) { l.style.fontSize = ""; l.style.removeProperty("--row"); });
    // First pack the rows closer together, and only then make the type smaller.
    while (row > 1.9 && over()) {
      row -= 0.1;
      lists.forEach(function (l) { l.style.setProperty("--row", row.toFixed(2) + "em"); });
    }
    while (size > 0.9 && over()) {
      size -= 0.05;
      lists.forEach(function (l) { l.style.fontSize = size.toFixed(2) + "rem"; });
    }
  }

  /** A row of tokens used to show who has answered. */
  function slots() {
    return room.players.map(function (p) {
      return '<span class="slot" data-id="' + p.id + '">' + App.token(p.c) + "<i></i></span>";
    }).join("");
  }
  function mark(id, state, text) {
    var el = $('.slot[data-id="' + id + '"]', stage);
    if (!el) return;
    if (state) el.className = "slot is-" + state;
    if (text !== undefined) el.lastChild.textContent = text;
  }

  /** Shrinks a time bar from `left` ms to nothing. */
  function runBar(el, left, total) {
    if (!el) return;
    el.style.transition = "none";
    el.style.width = Math.min(100, (left / total) * 100) + "%";
    void el.offsetWidth; // apply the start width before animating
    el.style.transition = "width " + left + "ms linear";
    el.style.width = "0%";
  }

  // ------------------------------------------------------------ lobby

  var Lobby = {
    enter: function () {
      flood("lobby");
      var base = App.siteBase();
      stage.innerHTML =
        '<div class="lobby">' +
          '<div class="lobby-join">' +
            '<p class="lobby-lead">' + t("Scan to join with your phone") + "</p>" +
            '<div class="qr" id="qr"></div>' +
            '<p class="lobby-or">' + t("or open {site} and type", { site: "<b>" + esc(base.replace(/^https?:\/\//, "").replace(/\/$/, "")) + "</b>" }) + "</p>" +
            '<p class="code">' + esc(room.code) + "</p>" +
          "</div>" +
          '<div class="lobby-side">' +
            '<h1 id="seats-title"></h1>' +
            '<ul class="seats" id="seats"></ul>' +
            '<div class="lobby-go">' +
              '<div class="picker" role="group" aria-label="' + t("What to play") + '">' +
                '<button class="picker-step" id="pick-prev" aria-label="' + t("Previous choice") + '">' + App.arrow(3) + "</button>" +
                '<span class="picker-now" id="pick-name" aria-live="polite"></span>' +
                '<button class="picker-step" id="pick-next" aria-label="' + t("Next choice") + '">' + App.arrow(1) + "</button>" +
              "</div>" +
              '<button class="btn" id="start">' + t("Start") + "</button>" +
            "</div>" +
            '<p class="hint" id="pick-how"></p>' +
            '<p class="hint" id="hint"></p>' +
          "</div>" +
        "</div>";
      App.drawQr($("#qr"), base + "play.html?r=" + room.code);
      $("#start").addEventListener("click", function () { sock.send({ t: "start" }); });
      function step(by) {
        var all = ["mix5", "mix3"].concat(room.games);
        var at = typeof room.pick === "string" ? all.indexOf(room.pick) : -1;
        sock.send({ t: "pick", pick: all[(at + by + all.length) % all.length] });
      }
      $("#pick-prev").addEventListener("click", function () { step(-1); });
      $("#pick-next").addEventListener("click", function () { step(1); });
      this.count = 0;
      this.update();
      $("#start").focus();
    },
    update: function () {
      var n = room.players.length;
      if (n > this.count) Sfx.play("join");
      this.count = n;
      $("#seats-title").textContent = n === 0 ? t("Waiting for players")
        : n === 1 ? t("1 player is in") : t("{n} players are in", { n: n });
      var html = "";
      for (var i = 0; i < room.max; i++) {
        var p = room.players[i];
        html += p
          ? '<li class="' + (p.on ? "" : "is-off") + '">' + App.token(p.c) + "<span>" + esc(p.name) + "</span></li>"
          : '<li class="is-empty"><span>' + t("Open seat") + "</span></li>";
      }
      $("#seats").innerHTML = html;
      $("#start").disabled = !App.canStart(room.pick, n);
      $("#pick-name").textContent = App.pickName(room.pick);
      $("#pick-how").textContent = App.pickHow(room.pick, "screen", Math.max(n, 8));
      var vip = room.players.filter(function (p) { return p.vip; })[0];
      $("#hint").textContent = n === 0 ? t("Up to {max} players. Everyone needs their own phone.", { max: room.max })
        : n === 1 ? t("A match needs 2 players to count for the leaderboard. You can still start a practice round.")
        : !App.canStart(room.pick, n) ? t("{game} needs at least 2 players.", { game: App.pickName(room.pick) })
        : vip ? t("{name} can also choose and start from their phone.", { name: vip.name })
        : t("The first player can also choose and start from their phone.");
    }
  };

  // ------------------------------------------------------------ intro

  var Intro = {
    enter: function () {
      var g = App.GAMES[room.match.id];
      flood(room.match.id);
      stage.innerHTML =
        '<div class="intro">' +
          "<h1>" + esc(g.name) + "</h1>" +
          '<p class="intro-how">' + esc(g.tv) + "</p>" +
          '<div class="timebar"><i id="time"></i></div>' +
        "</div>";
      runBar($("#time"), room.ends, 7000);
      Sfx.play("intro");
    }
  };

  // ----------------------------------------------------------- scores

  function standings() {
    var sorted = room.players.slice().sort(function (a, b) { return b.score - a.score; });
    var place = 0;
    var prev = null;
    return sorted.map(function (p, i) {
      if (p.score !== prev) { place = i + 1; prev = p.score; }
      return { p: p, place: place };
    });
  }

  var Scores = {
    enter: function () {
      flood("lobby");
      var name = App.GAMES[room.match.id].name;
      var last = room.match.i + 1 >= room.match.n;
      stage.innerHTML =
        '<div class="scores">' +
          "<h1>" + (last ? t("Final scores coming up") : t("Standings after {game}", { game: esc(name) })) + "</h1>" +
          '<ul class="rows">' + standings().map(function (s) {
            return row(s.place, s.p.id, s.p.gain ? "+" + s.p.gain : "", s.p.score);
          }).join("") + "</ul>" +
        "</div>";
      fitRows();
    }
  };

  // ------------------------------------------------------------ final

  var Final = {
    enter: function () {
      flood("lobby");
      var rows = room.final.rows;
      var winners = rows.filter(function (r) { return r.place === 1; }).map(function (r) { return P(r.id).name; });
      var title = rows.length === 0 ? t("Nobody played")
        : room.final.team && rows.length > 1 ? t("Team score: {score}", { score: rows[0].score })
        : winners.length === 1 ? t("{name} wins", { name: esc(winners[0]) })
        : t("{names} tie for the win", { names: esc(winners.join(" " + t("and") + " ")) });
      stage.innerHTML =
        '<div class="final">' +
          '<div class="final-head">' +
            (rows[0] ? tok(rows[0].id, "tok-hero") : "") +
            "<h1>" + title + "</h1>" +
          "</div>" +
          '<ul class="rows">' + rows.map(function (r) { return row(r.place, r.id, "", r.score); }).join("") + "</ul>" +
          '<div class="final-foot">' +
            '<button class="btn" id="again">' + t("Play again") + "</button>" +
            '<p class="hint" id="saved"></p>' +
          "</div>" +
        "</div>";
      $("#again").addEventListener("click", function () { sock.send({ t: "again" }); });
      $("#again").focus();
      this.update();
      fitRows();
      Sfx.play("win");
    },
    update: function () {
      var f = room.final;
      $("#saved").textContent = !f.counts ? t("Practice round: a match needs 2 players to count for the leaderboard.")
        : f.saved ? t("These points are on the leaderboard.") : t("Saving to the leaderboard");
    }
  };

  // ------------------------------------------------------------ games

  var Games = {};

  // SNAP: wait... then the whole screen turns yellow.
  Games.snap = {
    enter: function () {
      var g = room.game;
      stage.innerHTML =
        '<div class="snap">' +
          '<p class="g-round" id="round"></p>' +
          '<p class="snap-cue" id="cue"></p>' +
          '<ul class="rows" id="res"></ul>' +
          '<div class="slots" id="slots"></div>' +
        "</div>";
      this.round(g.round, g.rounds);
      if (g.st === "res" && g.res) this.res(g.res);
      else if (g.st === "go") this.go();
      else this.wait();
    },
    round: function (n, of) { $("#round").textContent = t("Round {n} of {total}", { n: n, total: of }); },
    wait: function () {
      flood("snap");
      $("#cue").textContent = t("Wait for it");
      $("#res").innerHTML = "";
      $("#slots").innerHTML = slots();
    },
    go: function () {
      flood("snap-go");
      $("#cue").textContent = t("Tap!");
      Sfx.play("go");
    },
    res: function (res) {
      flood("snap");
      $("#cue").textContent = "";
      $("#slots").innerHTML = "";
      var place = 0;
      $("#res").innerHTML = res.map(function (r) {
        if (r.ms) place++;
        var detail = r.early ? t("tapped too early") : r.ms ? r.ms + " ms" : t("didn't tap");
        return row(r.ms ? place : "", r.id, detail, signed(r.pts));
      }).join("");
      fitRows();
    },
    event: function (m) {
      if (m.e === "wait") { this.round(m.round, m.rounds); this.wait(); }
      else if (m.e === "fake") {
        flood("snap-fake");
        $("#cue").textContent = t("Not yet");
        Sfx.play("fake");
        later(650, function () {
          if (document.body.getAttribute("data-flood") === "snap-fake") {
            flood("snap");
            $("#cue").textContent = t("Wait for it");
          }
        });
      }
      else if (m.e === "go") this.go();
      else if (m.e === "tapped") mark(m.id, "ok");
      else if (m.e === "early") { mark(m.id, "bad"); Sfx.play("miss"); }
      else if (m.e === "res") this.res(m.res);
    }
  };

  // The pad games (Splat, Circuit, Chain, Standoff, Hang On, Fuse,
  // Turncoat, Crown, Sweep, Topple) share one board. The server says what
  // every square shows; the phones are blank copies of the same grid.
  var PadView = {
    enter: function () {
      var g = room.game;
      stage.innerHTML =
        '<div class="pv">' +
          '<div class="timebar" id="timewrap"' + (g.dur ? "" : " hidden") + '><i id="time"></i></div>' +
          '<p class="pv-msg" id="msg"></p>' +
          '<div class="pv-main">' +
            '<div class="pads pads-' + g.grid + '" id="pads">' + App.padGrid(g.grid, "div") + "</div>" +
            '<ul class="live" id="live">' + room.players.map(function (p) {
              return '<li data-id="' + p.id + '">' + App.token(p.c) + '<span class="name">' + esc(p.name) + "</span><b>0</b></li>";
            }).join("") + "</ul>" +
          "</div>" +
          '<p class="pv-count" id="count"></p>' +
        "</div>";
      this.pads = App.$all("#pads .pad", stage);
      this.sync();
      if (g.on && g.dur && g.left) runBar($("#time"), g.left, g.dur);
    },
    sync: function () {
      var g = room.game;
      var pads = this.pads;
      (g.cells || []).forEach(function (cell, i) { if (pads[i]) App.paintPad(pads[i], cell); });
      this.hud(g.hud);
    },
    update: function () { this.sync(); },
    hud: function (h) {
      var out = h.out || [];
      var spot = h.spot || [];
      $("#msg").textContent = App.fromServer(h.msg || "");
      room.players.forEach(function (p) {
        var li = $('#live li[data-id="' + p.id + '"]');
        if (!li) return;
        li.className = (out.indexOf(p.id) >= 0 ? "is-out" : "") + (spot.indexOf(p.id) >= 0 ? " is-spot" : "");
        li.lastChild.textContent = h.pts[p.id] || 0;
      });
    },
    event: function (m) {
      if (m.e === "begin") {
        var count = $("#count");
        [3, 2, 1].forEach(function (n, i) {
          later(i * (m.lead / 3), function () { count.textContent = n; Sfx.play("count"); });
        });
        later(m.lead, function () {
          count.textContent = "";
          Sfx.play("go");
          if (m.dur) runBar($("#time"), m.dur, m.dur);
        });
      } else if (m.e === "pad") {
        if (this.pads[m.i]) App.paintPad(this.pads[m.i], m.cell);
      } else if (m.e === "fx") {
        if (this.pads[m.i]) App.padFx(this.pads[m.i], m);
        Sfx.play(m.k === "hit" ? "hit" : m.k === "miss" ? "miss" : m.k === "boom" ? "fake"
          : m.k === "note" ? "note" + ((m.n || 0) % 4) : "done");
      } else if (m.e === "hud") {
        this.hud(m.hud);
      } else if (m.e === "end") {
        $("#pads").className += " is-over";
        Sfx.play("done");
      }
    }
  };

  // COPYCAT: four arrows light up in order, then go dark.
  Games.copy = {
    enter: function () {
      var g = room.game;
      var pad = "";
      for (var d = 0; d < 4; d++) pad += '<div class="key key' + d + '" data-d="' + d + '">' + App.arrow(d) + "</div>";
      stage.innerHTML =
        '<div class="copy">' +
          '<p class="g-round" id="round"></p>' +
          '<div class="dpad" id="pad">' + pad + "</div>" +
          '<p class="copy-msg" id="msg"></p>' +
          '<div class="timebar timebar-short" id="timewrap" hidden><i id="time"></i></div>' +
          '<div class="seq" id="seq"></div>' +
          '<div class="slots" id="slots"></div>' +
          '<ul class="rows" id="res"></ul>' +
        "</div>";
      this.round(g.round, g.rounds);
      if (g.st === "res" && g.res) this.res(g.seq, g.res);
      else if (g.st === "go") this.go(g.len, 0);
      else this.watch();
    },
    round: function (n, of) { $("#round").textContent = t("Round {n} of {total}", { n: n, total: of }); },
    watch: function () {
      $("#pad").hidden = false;
      $("#msg").textContent = t("Memorise the arrows");
      $("#timewrap").hidden = true;
      $("#seq").innerHTML = "";
      $("#slots").innerHTML = "";
      $("#res").innerHTML = "";
    },
    light: function (d, ms) {
      var el = $('.key[data-d="' + d + '"]', stage);
      if (!el) return;
      el.className = "key key" + d + " is-lit";
      Sfx.play("note" + d);
      later(ms, function () { el.className = "key key" + d; });
    },
    go: function (len, limit) {
      this.len = len;
      $("#pad").hidden = true;
      $("#msg").textContent = t("Now repeat it on your phone");
      $("#slots").innerHTML = slots();
      room.players.forEach(function (p) { mark(p.id, "", "0/" + len); });
      if (limit) {
        $("#timewrap").hidden = false;
        runBar($("#time"), limit, limit);
      }
    },
    res: function (seq, res) {
      $("#pad").hidden = true;
      $("#timewrap").hidden = true;
      $("#slots").innerHTML = "";
      $("#msg").textContent = t("It was");
      $("#seq").innerHTML = (seq || []).map(function (d) {
        return '<span class="key key' + d + ' is-lit">' + App.arrow(d) + "</span>";
      }).join("");
      var order = res.slice().sort(function (a, b) { return b.pts - a.pts; });
      $("#res").innerHTML = order.map(function (r) {
        var detail = r.s === "done" ? t("got it") : r.s === "fail" ? t("wrong arrow") : t("ran out of time");
        return row("", r.id, detail, signed(r.pts));
      }).join("");
      fitRows();
    },
    event: function (m) {
      var self = this;
      if (m.e === "show") {
        this.round(m.round, m.rounds);
        this.watch();
        m.seq.forEach(function (d, i) {
          later(m.lead + i * m.step, function () { self.light(d, m.step * 0.62); });
        });
      } else if (m.e === "go") this.go(m.len, m.limit);
      else if (m.e === "prog") mark(m.id, "", m.n + "/" + this.len);
      else if (m.e === "status") {
        mark(m.id, m.s === "done" ? "ok" : "bad", m.s === "done" ? t("done") : t("out"));
        if (m.s === "done") Sfx.play("hit");
      }
      else if (m.e === "res") this.res(m.seq, m.res);
    }
  };

  // BLACKOUT: a stopwatch that goes dark after a moment.
  Games.blackout = {
    enter: function () {
      var g = room.game;
      stage.innerHTML =
        '<div class="bo">' +
          '<p class="g-round" id="round"></p>' +
          '<p class="bo-label" id="label"></p>' +
          '<p class="bo-clock" id="clock"></p>' +
          '<div class="slots" id="slots"></div>' +
          '<ul class="rows" id="res"></ul>' +
        "</div>";
      this.target = g.target;
      this.round(g.round, g.rounds);
      if (g.st === "res" && g.res) this.res(g.target, g.res);
      else if (g.st === "run") this.run(g.vis, g.elapsed);
      else this.showTarget(g.target);
    },
    round: function (n, of) { $("#round").textContent = t("Round {n} of {total}", { n: n, total: of }); },
    showTarget: function (target) {
      flood("blackout");
      this.target = target;
      $("#label").textContent = t("Stop the clock at");
      $("#clock").className = "bo-clock is-target";
      $("#clock").textContent = target.toFixed(1) + "s";
      $("#slots").innerHTML = "";
      $("#res").innerHTML = "";
    },
    run: function (visible, elapsed) {
      var clock = $("#clock");
      var start = Date.now() - (elapsed || 0);
      $("#label").textContent = t("Target {time}", { time: this.target.toFixed(1) + "s" });
      $("#slots").innerHTML = slots();
      clock.className = "bo-clock";
      Sfx.play("count");
      function tick() {
        var ms = Date.now() - start;
        if (ms >= visible) {
          clock.textContent = "?.??";
          clock.className = "bo-clock is-dark";
          flood("blackout-dark");
          frame = 0;
          return;
        }
        clock.textContent = (ms / 1000).toFixed(2);
        frame = requestAnimationFrame(tick);
      }
      tick();
    },
    res: function (target, res) {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      flood("blackout");
      $("#label").textContent = t("The target was");
      $("#clock").className = "bo-clock is-target is-small";
      $("#clock").textContent = target.toFixed(1) + "s";
      $("#slots").innerHTML = "";
      $("#res").innerHTML = res.map(function (r, i) {
        if (r.time === undefined) return row("", r.id, t("never stopped"), "0");
        var diff = r.time - target;
        var vars = { time: r.time.toFixed(2) + "s", diff: Math.abs(diff).toFixed(2) };
        var detail = diff >= 0 ? t("{time}, {diff} late", vars) : t("{time}, {diff} early", vars);
        return row(i + 1, r.id, detail, signed(r.pts));
      }).join("");
      fitRows();
      Sfx.play("done");
    },
    event: function (m) {
      if (m.e === "target") { this.round(m.round, m.rounds); this.showTarget(m.target); }
      else if (m.e === "run") this.run(m.vis, 0);
      else if (m.e === "status") mark(m.id, "ok");
      else if (m.e === "res") this.res(m.target, m.res);
    }
  };

  // DASH: one lane per player, tokens race to the right.
  Games.dash = {
    enter: function () {
      var g = room.game;
      stage.innerHTML =
        '<div class="dash">' +
          '<div class="timebar"><i id="time"></i></div>' +
          '<p class="dash-count" id="count"></p>' +
          '<div class="lanes" id="lanes">' + room.players.map(function (p) {
            return '<div class="lane" data-id="' + p.id + '">' +
              '<span class="lane-name">' + esc(p.name) + "</span>" +
              '<div class="track"><span class="runner">' + App.token(p.c) + "</span></div>" +
              '<span class="lane-end"></span></div>';
          }).join("") + "</div>" +
        "</div>";
      this.goal = g.goal;
      if (g.st === "run") { this.move(g.n); runBar($("#time"), g.left, g.dur); }
      else if (g.st === "res" && g.res) this.end(g.res);
    },
    move: function (counts) {
      for (var id in counts) {
        var el = $('.lane[data-id="' + id + '"] .runner', stage);
        if (!el) continue;
        var pct = Math.min(100, (counts[id] / this.goal) * 100);
        el.style.left = pct + "%";
        el.style.transform = "translateX(-" + pct + "%)";
      }
    },
    end: function (res) {
      var counts = {};
      res.forEach(function (r) {
        counts[r.id] = r.n;
        var end = $('.lane[data-id="' + r.id + '"] .lane-end', stage);
        if (end) end.textContent = App.ordinal(r.place) + "  +" + r.pts;
      });
      this.move(counts);
      $("#count").textContent = "";
      Sfx.play("done");
    },
    event: function (m) {
      if (m.e === "count") {
        this.goal = m.goal;
        var count = $("#count");
        [3, 2, 1].forEach(function (n, i) {
          later(i * (m.lead / 3), function () { count.textContent = n; Sfx.play("count"); });
        });
      } else if (m.e === "begin") {
        $("#count").textContent = "";
        runBar($("#time"), m.dur, m.dur);
        Sfx.play("go");
      } else if (m.e === "prog") {
        this.move(m.n);
        m.fin.forEach(function (id, i) {
          var end = $('.lane[data-id="' + id + '"] .lane-end', stage);
          if (end && !end.textContent) end.textContent = App.ordinal(i + 1);
        });
      } else if (m.e === "end") this.end(m.res);
    }
  };

  // -------------------------------------------------------- rendering

  function render() {
    var key = room.phase + ":" + (room.match ? room.match.i : "");
    $("#top-code").textContent = room.code;
    var inMatch = room.match && room.phase !== "final";
    $("#top-mid").textContent = inMatch
      ? (room.phase === "play"
        ? t("Game {n} of {total}: {game}", { n: room.match.i + 1, total: room.match.n, game: App.GAMES[room.match.id].name })
        : t("Game {n} of {total}", { n: room.match.i + 1, total: room.match.n }))
      : "";
    $("#quit").hidden = room.phase === "lobby";
    if (key !== viewKey) {
      clearLater();
      viewKey = key;
      view = room.phase === "lobby" ? Lobby
        : room.phase === "intro" ? Intro
        : room.phase === "scores" ? Scores
        : room.phase === "final" ? Final
        : room.game && room.game.pad ? PadView
        : Games[room.match.id];
      if (room.phase === "play") flood(room.match.id);
      view.enter();
    } else if (view && view.update) {
      view.update();
    }
  }

  function panel(title, text, button, action) {
    clearLater();
    viewKey = "";
    view = null;
    flood("lobby");
    stage.innerHTML =
      '<div class="center">' +
        '<p class="big-msg">' + esc(title) + "</p>" +
        (text ? '<p class="hint">' + esc(text) + "</p>" : "") +
        (button ? '<button class="btn" id="panel-btn">' + esc(button) + "</button>" : "") +
      "</div>";
    if (button) {
      $("#panel-btn").addEventListener("click", action);
      $("#panel-btn").focus();
    }
  }

  function freshRoom() {
    try { sessionStorage.removeItem("rumpus.host"); } catch (e) { /* ignore */ }
    location.reload();
  }

  function onMessage(m) {
    if (m.t === "room") {
      room = m;
      players = {};
      m.players.forEach(function (p) { players[p.id] = p; });
      // host.html?games=snap,copy,dash plays exactly those, in that order.
      if (playlist && m.phase === "lobby") {
        sock.send({ t: "pick", pick: playlist });
        playlist = null;
      }
      render();
    } else if (m.t === "g") {
      if (view && view.event && room && room.phase === "play") view.event(m);
    } else if (m.t === "bye" && m.reason === "replaced") {
      panel(t("This room moved to another screen"), t("Only one big screen can show a room at a time."), t("Open a new room"), freshRoom);
    } else if (m.t === "err" || m.t === "bye") {
      panel(t("This room has closed"), App.fromServer(m.message || ""), t("Open a new room"), freshRoom);
    }
  }

  function onStatus(s) {
    note.hidden = s !== "lost" && s !== "connecting";
    note.textContent = t("Reconnecting to the game server");
    if (s === "open") note.hidden = true;
  }

  // ------------------------------------------------------------- boot

  function boot() {
    App.keepAwake();
    var saved = null;
    try { saved = JSON.parse(sessionStorage.getItem("rumpus.host") || "null"); } catch (e) { /* ignore */ }
    var reuse = saved
      ? App.api("GET", "/api/rooms/" + saved.code).then(function (info) { return info.exists ? saved : null; })
      : Promise.resolve(null);
    reuse.then(function (s) {
      if (s) return s;
      return App.api("POST", "/api/rooms").then(function (r) {
        var made = { code: r.code, hostKey: r.hostKey };
        try { sessionStorage.setItem("rumpus.host", JSON.stringify(made)); } catch (e) { /* ignore */ }
        return made;
      });
    }).then(function (s) {
      session = s;
      sock = App.connect(s.code, function () {
        return { t: "hello", role: "host", key: session.hostKey };
      }, { message: onMessage, status: onStatus });
    }).catch(function (err) {
      panel(t("Couldn't open a room"), App.fromServer(err.message), t("Try again"), function () { location.reload(); });
    });
  }

  // ---------------------------------------------------- top-bar chips

  $("#quit").addEventListener("click", function () { if (sock) sock.send({ t: "quit" }); });
  $("#sound").addEventListener("click", function () {
    this.textContent = Sfx.toggle() ? t("Sound on") : t("Sound off");
  });
  $("#full").addEventListener("click", function () {
    var el = document.documentElement;
    var isFull = document.fullscreenElement || document.webkitFullscreenElement;
    if (isFull) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else if (el.requestFullscreen) el.requestFullscreen();
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
  });
  if (!document.documentElement.requestFullscreen && !document.documentElement.webkitRequestFullscreen) {
    $("#full").hidden = true;
  }

  // TV remotes: the arrow keys walk through the buttons on screen.
  document.addEventListener("keydown", function (e) {
    var step = e.key === "ArrowRight" || e.key === "ArrowDown" || e.keyCode === 39 || e.keyCode === 40 ? 1
      : e.key === "ArrowLeft" || e.key === "ArrowUp" || e.keyCode === 37 || e.keyCode === 38 ? -1 : 0;
    if (!step) return;
    var all = App.$all("button, a.btn").filter(function (b) { return !b.disabled && b.offsetParent !== null; });
    if (!all.length) return;
    var i = all.indexOf(document.activeElement);
    var next = all[(i + step + all.length) % all.length];
    if (i < 0) {
      // Nothing focused yet: start with the main action on the stage.
      var onStage = all.filter(function (b) { return stage.contains(b); });
      next = onStage.filter(function (b) { return /\bbtn\b/.test(b.className); })[0] || onStage[0] || all[0];
    }
    next.focus();
    e.preventDefault();
  });

  boot();
})();
