/* engine.js - runs on the TV.
   Written for old TV browsers: no syntax newer than 2015, one opaque canvas,
   sprites drawn once and then copied, no blur, no shadows, nothing allocated
   per frame, and the drawing resolution drops by itself if the set is slow. */
(function (root) {
  'use strict';
  var COLS = 64, ROWS = 36, N = COLS * ROWS, CELL = 20, W = 1280, H = 720;
  var ROUND = { shoo: 45, wipe: 45 };
  var NAMES = ['Pink', 'Blue', 'Orange', 'Green'];
  var SOLID = ['#ff3d81', '#2f6bff', '#ff8a00', '#00b27a'];
  var STOPS = [
    [[38, 4, 22], [232, 35, 107], [255, 226, 236]],
    [[6, 14, 54], [38, 92, 255], [222, 233, 255]],
    [[44, 18, 0], [255, 128, 0], [255, 240, 214]],
    [[2, 34, 28], [0, 160, 112], [216, 255, 240]]
  ];
  function rgba(r, g, b) { return (255 << 24 | b << 16 | g << 8 | r) >>> 0; }
  var LUT = STOPS.map(function (s) {
    var t = new Uint32Array(16);
    for (var i = 0; i < 16; i++) {
      var f = i / 15 * 2, k = f < 1 ? 0 : 1; f -= k;
      t[i] = rgba(s[k][0] + (s[k + 1][0] - s[k][0]) * f | 0, s[k][1] + (s[k + 1][1] - s[k][1]) * f | 0, s[k][2] + (s[k + 1][2] - s[k][2]) * f | 0);
    }
    return t;
  });
  var HOT = rgba(255, 221, 31);

  function sheet(w, h, paint) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    paint(c.getContext('2d')); return c;
  }
  function blob(c, x, y, rx, ry, rot) { c.beginPath(); c.ellipse(x, y, rx, ry, rot || 0, 0, 7); }

  function bug(wasp, up) { // drawn once each, 150 x 130
    return sheet(150, 130, function (c) {
      var ink = '#22060f', pass, wing = up ? -0.5 : 0.25;
      c.lineJoin = c.lineCap = 'round';
      for (pass = 0; pass < 2; pass++) { // pass 0: white sticker edge, pass 1: the bug
        c.lineWidth = pass ? 4 : 17; c.strokeStyle = pass ? ink : '#fff';
        c.fillStyle = '#d9f1ff';
        blob(c, 48, 40, 32, 16, 0.5 + wing); if (pass) c.fill(); c.stroke();
        blob(c, 102, 40, 32, 16, -0.5 - wing); if (pass) c.fill(); c.stroke();
        c.fillStyle = wasp ? '#ffc800' : '#5a2a6e';
        blob(c, 75, 78, 33, 31); if (pass) c.fill(); c.stroke();
        if (wasp) { c.beginPath(); c.moveTo(66, 106); c.lineTo(75, 124); c.lineTo(84, 106); c.fillStyle = ink; if (pass) c.fill(); c.stroke(); }
      }
      c.save(); blob(c, 75, 78, 31, 29); c.clip();
      if (wasp) { c.fillStyle = ink; c.fillRect(40, 84, 70, 8); c.fillRect(40, 98, 70, 8); }
      else { c.fillStyle = '#7d3f96'; blob(c, 66, 64, 22, 12, -0.3); c.fill(); }
      c.restore();
      c.lineWidth = 3.5; c.strokeStyle = ink; c.fillStyle = wasp ? '#fff' : '#ff5a4a';
      blob(c, 62, 70, 12, 13); c.fill(); c.stroke(); blob(c, 88, 70, 12, 13); c.fill(); c.stroke();
      c.fillStyle = ink; blob(c, 65, 72, 5, 6); c.fill(); blob(c, 85, 72, 5, 6); c.fill();
      c.fillStyle = '#fff'; blob(c, 67, 69, 2, 2); c.fill(); blob(c, 87, 69, 2, 2); c.fill();
      c.beginPath();
      if (wasp) { c.lineWidth = 6; c.moveTo(48, 53); c.lineTo(70, 62); c.moveTo(102, 53); c.lineTo(80, 62); }
      else { c.moveTo(66, 92); c.quadraticCurveTo(75, 99, 84, 92); }
      c.stroke();
    });
  }
  function foamIcon() {
    return sheet(150, 130, function (c) {
      var b = [[48, 74, 26], [78, 58, 32], [106, 78, 24], [72, 90, 24]], p;
      for (p = 0; p < 2; p++) b.forEach(function (o) {
        blob(c, o[0], o[1], o[2], o[2]); c.lineWidth = 15; c.strokeStyle = '#22060f';
        if (!p) c.stroke(); else { c.fillStyle = '#e9f8ff'; c.fill(); }
      });
      c.strokeStyle = '#8fcdf0'; c.lineWidth = 4;
      b.forEach(function (o) { c.beginPath(); c.arc(o[0], o[1], o[2] * 0.68, 3.4, 4.6); c.stroke(); });
    });
  }

  function Game(canvas) {
    var ctx = canvas.getContext('2d', { alpha: false });
    var self = this, q = 0;
    var luma = new Uint8Array(N), heat = new Float32Array(N), fresh = new Uint8Array(N);
    var grime = new Float32Array(N), tex = new Uint8Array(N);
    var pic = sheet(COLS, ROWS, function () {}), picx = pic.getContext('2d');
    var pid = picx.createImageData(COLS, ROWS), p32 = new Uint32Array(pid.data.buffer);
    var foam = sheet(COLS, ROWS, function () {}), foamx = foam.getContext('2d');
    var fid = foamx.createImageData(COLS, ROWS), f32 = new Uint32Array(fid.data.buffer);
    var art = { fly: [bug(0, 1), bug(0, 0)], wasp: [bug(1, 1), bug(1, 0)], foam: foamIcon() };
    var bugs = [], bits = [], pops = [], i;
    for (i = 0; i < 40; i++) bugs.push({ on: false, wasp: false, x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, t: 0, life: 0, lane: 0, turn: 0 });
    for (i = 0; i < 90; i++) bits.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, t: 0, c: '' });
    for (i = 0; i < 12; i++) pops.push({ on: false, x: 0, y: 0, t: 0, s: null });
    for (i = 0; i < N; i++) tex[i] = 206 + ((Math.sin(i % COLS * 0.9 + (i / COLS | 0) * 1.7) + Math.sin((i / COLS | 0) * 0.8 - i % COLS * 0.37)) * 16 | 0);

    var players = 1, state = 'menu', game = 'shoo', clock = 0, left = 0, spawn = 0;
    var score = [0, 0, 0, 0], dirt = [1, 1, 1, 1], shine = [0, 0, 0, 0];
    var hold = [0, 0], picDirty = true, foamDirty = true, words = {}, wordCount = 0;
    var last = 0, slow = 0, lastInput = 0, inputs = 0, frames = 0, statT = 0;
    this.stats = { fps: 0, inputHz: 0, age: 0, drawMs: 0, scale: 1 };
    this.onstate = null; this.bugs = bugs;

    function setScale(s) {
      q = s; canvas.width = W * s; canvas.height = H * s; self.stats.scale = s;
    }
    setScale(1);

    function say(text, size, color) { // text becomes a sprite once, then it is only copied
      var k = text + '|' + size + '|' + color;
      if (words[k]) return words[k];
      if (wordCount++ > 160) { words = {}; wordCount = 1; }
      var font = size + 'px "Lilita One", "Arial Black", Arial, sans-serif';
      ctx.font = font;
      var w = Math.ceil(ctx.measureText(text).width) + size * 0.4, h = Math.ceil(size * 1.3);
      return words[k] = sheet(w, h, function (c) {
        c.font = font; c.textBaseline = 'middle'; c.textAlign = 'center'; c.lineJoin = 'round';
        c.lineWidth = size * 0.2; c.strokeStyle = '#22060f'; c.strokeText(text, w / 2, h / 2);
        c.fillStyle = color; c.fillText(text, w / 2, h / 2);
      });
    }
    function put(s, x, y, k) { k = k || 1; ctx.drawImage(s, x - s.width * k / 2, y - s.height * k / 2, s.width * k, s.height * k); }
    function laneOf(col) { return col * players / COLS | 0; }
    function go(s) { state = s; clock = 0; hold[0] = hold[1] = 0; if (self.onstate) self.onstate(s, game); }

    this.clearWords = function () { words = {}; wordCount = 0; };
    this.setPlayers = function (n) { players = Math.max(1, Math.min(4, n)); picDirty = true; if (state === 'play' || state === 'count') this.start(game); };
    this.getState = function () { return { state: state, game: game, players: players, score: score.slice(0, players), left: left, dirt: dirt.slice(0, players) }; };
    this.menu = function () { go('menu'); };
    this.start = function (g) {
      game = g; left = ROUND[g]; spawn = 0.3;
      for (var i = 0; i < 4; i++) { score[i] = 0; dirt[i] = 1; shine[i] = 0; }
      for (i = 0; i < bugs.length; i++) bugs[i].on = false;
      grime.fill(1); foamDirty = true; go('count');
    };

    /* One packet from one phone, covering TV columns col0 .. col0+cols-1. */
    this.receive = function (col0, cols, buf, off) {
      var n = cols * ROWS, bitsAt = off + Math.ceil(n / 2), x, y, i, j;
      if (col0 + cols > COLS || buf.length < bitsAt + Math.ceil(n / 8)) return;
      for (y = 0, i = 0; y < ROWS; y++) for (x = 0; x < cols; x++, i++) {
        j = y * COLS + col0 + x;
        luma[j] = i & 1 ? buf[off + (i >> 1)] >> 4 : buf[off + (i >> 1)] & 15;
        fresh[j] = buf[bitsAt + (i >> 3)] >> (i & 7) & 1;
        if (fresh[j]) heat[j] = 1;
      }
      lastInput = now(); inputs++; picDirty = true;
      if (state === 'play' && game === 'wipe') wipe(col0, cols);
    };
    function now() { return performance.now(); }

    function motionIn(x, y, r) { // moving cells inside a circle, in screen units
      var c = x / CELL, d = y / CELL, k = r / CELL, n = 0, i, j;
      for (j = Math.max(0, d - k | 0); j <= Math.min(ROWS - 1, d + k | 0); j++)
        for (i = Math.max(0, c - k | 0); i <= Math.min(COLS - 1, c + k | 0); i++)
          if (heat[j * COLS + i] > 0.55 && (i + 0.5 - c) * (i + 0.5 - c) + (j + 0.5 - d) * (j + 0.5 - d) < k * k) n++;
      return n;
    }

    function wipe(col0, cols) {
      var x, y, i, l, sum = [0, 0, 0, 0];
      for (y = 0; y < ROWS; y++) for (x = col0; x < col0 + cols; x++) {
        i = y * COLS + x;
        if (!fresh[i]) continue;
        grime[i] -= 0.55;
        if (x > 0) grime[i - 1] -= 0.2; if (x < COLS - 1) grime[i + 1] -= 0.2;
        if (y > 0) grime[i - COLS] -= 0.2; if (y < ROWS - 1) grime[i + COLS] -= 0.2;
      }
      for (i = 0; i < N; i++) { if (grime[i] < 0) grime[i] = 0; sum[laneOf(i % COLS)] += grime[i]; }
      for (l = 0; l < players; l++) {
        dirt[l] = sum[l] / (N / players);
        if (dirt[l] < 0.2) { // window done: bank it, soap up a new one
          score[l]++; shine[l] = 1; dirt[l] = 1;
          pop((l + 0.5) * W / players, H * 0.45, 'Clean!', '#fff');
          for (i = 0; i < N; i++) if (laneOf(i % COLS) === l) grime[i] = 1;
        }
      }
      foamDirty = true;
    }
    function pop(x, y, text, color) {
      for (var i = 0; i < pops.length; i++) if (!pops[i].on) { var p = pops[i]; p.on = true; p.x = x; p.y = y; p.t = 0; p.s = say(text, 72, color); return; }
    }
    function burst(x, y, color) {
      for (var i = 0, n = 0; i < bits.length && n < 12; i++) if (!bits[i].on) {
        var b = bits[i], a = n++ * 0.524; b.on = true; b.x = x; b.y = y; b.t = 0; b.c = n & 1 ? '#fff' : color;
        b.vx = Math.cos(a) * (260 + n * 22); b.vy = Math.sin(a) * (260 + n * 22) - 120;
      }
    }
    function addBugs() { // every player gets the same bug at the same moment, so it is fair
      var wasp = Math.random() < 0.24, fx = 0.16 + Math.random() * 0.68, side = Math.random() < 0.5 ? 0 : 1, hy = 130 + Math.random() * 330;
      for (var l = 0, i = 0; l < players && i < bugs.length; i++) {
        var b = bugs[i]; if (b.on) continue;
        var w = W / players;
        b.on = true; b.wasp = wasp; b.lane = l; b.t = 0; b.life = wasp ? 3.6 : 4.4; b.turn = 0;
        b.x = (l + side) * w + (side ? -20 : 20); b.y = -60; b.vx = 0; b.vy = 200; b.tx = (l + fx) * w; b.ty = hy; l++;
      }
    }

    function update(dt) {
      var i, b, w = W / players, k = Math.exp(-dt * 7);
      clock += dt;
      for (i = 0; i < N; i++) heat[i] *= k;
      for (i = 0; i < 4; i++) shine[i] = Math.max(0, shine[i] - dt * 1.6);
      for (i = 0; i < bits.length; i++) { b = bits[i]; if (b.on) { b.t += dt; b.x += b.vx * dt; b.y += b.vy * dt; b.vy += 900 * dt; if (b.t > 0.6) b.on = false; } }
      for (i = 0; i < pops.length; i++) { b = pops[i]; if (b.on && (b.t += dt) > 0.8) b.on = false; }

      if (state === 'menu' || state === 'over') {
        if (clock < 1) return;
        for (i = 0; i < 2; i++) {
          hold[i] = Math.max(0, Math.min(1, hold[i] + (motionIn(i ? W - 210 : 210, 250, 120) >= 5 ? dt / 1.1 : -dt * 0.8)));
          if (hold[i] >= 1) {
            if (state === 'menu') self.start(i ? 'wipe' : 'shoo'); else if (i) go('menu'); else self.start(game);
            return;
          }
        }
        if (state === 'over' && clock > 20) go('menu');
      } else if (state === 'count') {
        if (clock > 3) go('play');
      } else {
        left -= dt;
        if (left <= 0) { left = 0; go('over'); return; }
        if (game !== 'shoo') return;
        if ((spawn -= dt) < 0) { addBugs(); spawn = 0.5 + 0.75 * left / ROUND.shoo; }
        for (i = 0; i < bugs.length; i++) {
          b = bugs[i]; if (!b.on) continue;
          b.t += dt;
          if ((b.turn += dt) > 0.8 && b.t < b.life) { b.turn = 0; b.tx = b.lane * w + 70 + Math.random() * (w - 140); b.ty = 110 + Math.random() * 400; }
          if (b.t >= b.life) b.ty = -260;
          b.vx += (b.tx - b.x) * 5 * dt - b.vx * 2.2 * dt; b.vy += (b.ty - b.y) * 5 * dt - b.vy * 2.2 * dt;
          b.x += b.vx * dt; b.y += b.vy * dt;
          if (b.t > b.life && b.y < -80) { b.on = false; continue; }
          if (b.t > 0.45 && motionIn(b.x, b.y, 58) >= 6) {
            b.on = false;
            score[b.lane] = Math.max(0, score[b.lane] + (b.wasp ? -2 : 1));
            burst(b.x, b.y, b.wasp ? '#ffc800' : '#b06ad0');
            pop(b.x, b.y, b.wasp ? '-2' : '+1', b.wasp ? '#ff5a4a' : '#ffdd1f');
          }
        }
      }
    }

    function paintPic() {
      for (var y = 0, i = 0; y < ROWS; y++) for (var x = 0; x < COLS; x++, i++) p32[i] = heat[i] > 0.75 ? HOT : LUT[laneOf(x)][luma[i]];
      picx.putImageData(pid, 0, 0); picDirty = false;
    }
    function paintFoam() {
      for (var i = 0; i < N; i++) { var t = tex[i]; f32[i] = ((grime[i] * 244 | 0) << 24 | 255 << 16 | Math.min(255, t + 22) << 8 | t) >>> 0; }
      foamx.putImageData(fid, 0, 0); foamDirty = false;
    }
    function button(x, icon, label, f) {
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, 250, 118, 0, 7); ctx.fill();
      ctx.fillStyle = '#ffdd1f';
      if (f > 0) { ctx.beginPath(); ctx.moveTo(x, 250); ctx.arc(x, 250, 118, -1.571, -1.571 + f * 6.283); ctx.fill(); }
      ctx.lineWidth = 10; ctx.strokeStyle = '#22060f'; ctx.beginPath(); ctx.arc(x, 250, 118, 0, 7); ctx.stroke();
      if (icon) put(icon, x, 250, 1.25);
      else put(say(label, 60, '#fff'), x, 250);
      if (icon) put(say(label, 60, '#fff'), x, 412);
    }

    function draw() {
      var i, b, w = W / players, s;
      ctx.setTransform(q, 0, 0, q, 0, 0);
      if (picDirty) paintPic();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(pic, 0, 0, W, H);
      ctx.imageSmoothingEnabled = true;

      if (state === 'play' || state === 'count') {
        if (game === 'wipe') {
          if (foamDirty) paintFoam();
          ctx.drawImage(foam, 0, 0, W, H);
          for (i = 0; i < players; i++) if (shine[i]) { ctx.globalAlpha = shine[i]; ctx.fillStyle = '#fff'; ctx.fillRect(i * w, 0, w, H); ctx.globalAlpha = 1; }
        } else for (i = 0; i < bugs.length; i++) {
          b = bugs[i]; if (b.on) put((b.wasp ? art.wasp : art.fly)[(clock * 22 + i | 0) & 1], b.x, b.y, 1);
        }
      }
      ctx.fillStyle = '#22060f';
      for (i = 1; i < players; i++) ctx.fillRect(i * w - 5, 0, 10, H);
      for (i = 0; i < bits.length; i++) { b = bits[i]; if (b.on) { ctx.fillStyle = b.c; s = 22 * (1 - b.t / 0.6); ctx.fillRect(b.x - s / 2, b.y - s / 2, s, s); } }
      for (i = 0; i < pops.length; i++) { b = pops[i]; if (b.on) put(b.s, b.x, b.y - b.t * 90, Math.min(1, 0.6 + b.t * 4)); }

      if (state === 'menu') {
        button(210, art.fly[clock * 12 & 1], 'Shoo!', hold[0]); button(W - 210, art.foam, 'Squeegee', hold[1]);
        put(say('Wave at a game', 84, '#fff'), W / 2, 92);
      } else if (state === 'count') {
        i = 3 - (clock | 0); if (i < 1) i = 1;
        put(say(String(i), 260, '#ffdd1f'), W / 2, 330, 1.25 - clock % 1 * 0.35);
        put(say(game === 'shoo' ? 'Swat flies. Leave the wasps.' : 'Wipe every window clean', 64, '#fff'), W / 2, 600);
      } else if (state === 'play') {
        for (i = 0; i < players; i++) {
          put(say(String(score[i]), 110, '#fff'), (i + 0.5) * w, 640);
          if (game === 'wipe') { ctx.fillStyle = '#22060f'; ctx.fillRect((i + 0.5) * w - 124, 560, 248, 22); ctx.fillStyle = SOLID[i]; ctx.fillRect((i + 0.5) * w - 120, 564, 240 * Math.min(1, (1 - dirt[i]) / 0.8), 14); }
        }
        ctx.fillStyle = '#22060f'; ctx.fillRect(0, 0, W, 26);
        ctx.fillStyle = left < 8 && left * 3 & 1 ? '#ff5a4a' : '#ffdd1f'; ctx.fillRect(4, 4, (W - 8) * left / ROUND[game], 18);
      } else {
        var best = 0, tie = false;
        for (i = 1; i < players; i++) if (score[i] > score[best]) { best = i; tie = false; } else if (score[i] === score[best]) tie = true;
        put(say(players === 1 ? score[0] + (game === 'shoo' ? ' points' : ' windows') : tie ? 'A draw!' : NAMES[best] + ' wins!', 110, '#fff'), W / 2, 110);
        for (i = 0; players > 1 && i < players; i++) put(say(String(score[i]), 130, '#fff'), (i + 0.5) * w, 600);
        button(210, null, 'Again', hold[0]); button(W - 210, null, 'Games', hold[1]);
      }
    }

    this.tick = function () {
      var t = now(), ms = last ? t - last : 16; last = t;
      update(Math.min(0.05, ms / 1000));
      draw();
      self.stats.drawMs += (now() - t - self.stats.drawMs) * 0.1;
      // keep the picture moving: trade resolution for frame rate when the set cannot keep up
      if (ms < 200) slow = ms > 25 ? slow + 1 : Math.max(0, slow - 1);
      if (slow > 45 && q > 0.5) { setScale(q - 0.25); slow = 0; }
      frames++;
      if (t - statT > 1000) {
        self.stats.fps = Math.round(frames * 1000 / (t - statT)); self.stats.inputHz = Math.round(inputs * 1000 / (t - statT));
        frames = inputs = 0; statT = t;
      }
      self.stats.age = lastInput ? t - lastInput : Infinity;
    };
  }
  Game.COLS = COLS; Game.ROWS = ROWS; Game.W = W; Game.H = H;
  root.Game = Game;
})(window);
