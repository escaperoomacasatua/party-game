// Tiny synthesised sound effects for the big screen, and for phones in the
// setups that have no big screen. No audio files.
// Browsers only allow sound after someone has pressed something, so the
// first key or click on the page unlocks it.
var Sfx = (function () {
  "use strict";
  var ctx = null;
  var on = true;

  function unlock() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!ctx) { try { ctx = new AC(); } catch (e) { return; } }
    if (ctx.state === "suspended" && ctx.resume) ctx.resume();
  }
  document.addEventListener("keydown", unlock);
  document.addEventListener("click", unlock);
  document.addEventListener("touchend", unlock);

  function tone(freq, start, dur, type, gain) {
    var t = ctx.currentTime + start;
    var osc = ctx.createOscillator();
    var amp = ctx.createGain();
    osc.type = type || "square";
    osc.frequency.setValueAtTime(freq, t);
    amp.gain.setValueAtTime(gain || 0.08, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  var SOUNDS = {
    join: function () { tone(520, 0, 0.09); tone(780, 0.08, 0.14); },
    intro: function () { tone(330, 0, 0.12); tone(440, 0.12, 0.12); tone(660, 0.24, 0.25); },
    go: function () { tone(880, 0, 0.25, "sawtooth", 0.12); },
    fake: function () { tone(140, 0, 0.3, "sawtooth", 0.1); },
    hit: function () { tone(700, 0, 0.06, "triangle", 0.12); },
    miss: function () { tone(160, 0, 0.1, "sawtooth", 0.05); },
    note0: function () { tone(523, 0, 0.3, "triangle", 0.14); },
    note1: function () { tone(659, 0, 0.3, "triangle", 0.14); },
    note2: function () { tone(392, 0, 0.3, "triangle", 0.14); },
    note3: function () { tone(784, 0, 0.3, "triangle", 0.14); },
    count: function () { tone(440, 0, 0.12); },
    done: function () { tone(660, 0, 0.1); tone(880, 0.1, 0.2); },
    win: function () {
      [523, 659, 784, 1047].forEach(function (f, i) { tone(f, i * 0.14, 0.3, "triangle", 0.14); });
    }
  };

  return {
    play: function (name) {
      if (!on || !ctx || ctx.state !== "running" || !SOUNDS[name]) return;
      try { SOUNDS[name](); } catch (e) { /* audio is a nicety */ }
    },
    toggle: function () { on = !on; if (on) unlock(); return on; },
    isOn: function () { return on; }
  };
})();
