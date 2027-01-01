/* eye.js - runs on the PHONE.
   Camera frame in, one small packet out: a 16-level picture (4 bits a cell)
   plus a motion map (1 bit a cell). A full 64x36 view is 1,440 bytes.
   No machine learning: motion is "how much did this cell change since last time". */
(function (root) {
  'use strict';
  var SUB = 4; // each cell averages SUB x SUB camera samples, which hides sensor noise

  function Eye(cols, rows) {
    var w = cols * SUB, h = rows * SUB, n = cols * rows;
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var cx = cv.getContext('2d', { willReadFrequently: true });
    var luma = new Float32Array(n), ref = new Float32Array(n);
    var raw = new Uint8Array(n), hist = new Uint32Array(256);
    var lumaBytes = Math.ceil(n / 2), bitBytes = Math.ceil(n / 8);
    var out = new Uint8Array(lumaBytes + bitBytes);
    var lo = 30, hi = 200, first = true;

    this.cols = cols; this.rows = rows; this.moving = 0;

    /* src: video or canvas, sw x sh: its size, mirror: true for a front camera */
    this.process = function (src, sw, sh, mirror) {
      // centre crop to the shape of this player's part of the TV
      var want = cols / rows, cw = sw, ch = sh;
      if (sw / sh > want) cw = sh * want; else ch = sw / want;
      cx.save();
      if (mirror) { cx.translate(w, 0); cx.scale(-1, 1); }
      cx.drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, w, h);
      cx.restore();
      var px = cx.getImageData(0, 0, w, h).data;

      var i, x, y, sx, sy, p, s, d;
      hist.fill(0);
      for (y = 0; y < rows; y++) for (x = 0; x < cols; x++) {
        s = 0;
        for (sy = 0; sy < SUB; sy++) {
          p = ((y * SUB + sy) * w + x * SUB) * 4;
          for (sx = 0; sx < SUB; sx++, p += 4) s += px[p] * 3 + px[p + 1] * 6 + px[p + 2];
        }
        s /= SUB * SUB * 10;
        luma[y * cols + x] = s;
        hist[s | 0]++;
      }

      // slow auto-contrast, so a dim living room still reads
      var a = 0, b = 255, c = 0;
      while (a < 255 && (c += hist[a]) < n * 0.04) a++;
      c = 0;
      while (b > 0 && (c += hist[b]) < n * 0.03) b--;
      if (b - a < 40) b = a + 40;
      if (first) { lo = a; hi = b; } else { lo += (a - lo) * 0.05; hi += (b - hi) * 0.05; }

      var thr = Math.max(7, (hi - lo) * 0.085), moving = 0;
      for (i = 0; i < n; i++) {
        d = luma[i] - ref[i];
        raw[i] = !first && (d > thr || d < -thr) ? 1 : 0;
        moving += raw[i];
        ref[i] += d * (first ? 1 : 0.7);
      }
      first = false;
      var flash = moving > n * 0.7; // someone hit the light switch, or the phone fell over

      out.fill(0);
      moving = 0;
      for (y = 0; y < rows; y++) for (x = 0; x < cols; x++) {
        i = y * cols + x;
        s = (luma[i] - lo) / (hi - lo) * 15.99;
        s = s < 0 ? 0 : s > 15 ? 15 : s | 0;
        out[i >> 1] |= i & 1 ? s << 4 : s;
        if (!raw[i] || flash) continue;
        // drop lone specks: a real hand moves neighbours too
        c = (x > 0 ? raw[i - 1] : 0) + (x < cols - 1 ? raw[i + 1] : 0) +
            (y > 0 ? raw[i - cols] : 0) + (y < rows - 1 ? raw[i + cols] : 0);
        if (c) { out[lumaBytes + (i >> 3)] |= 1 << (i & 7); moving++; }
      }
      this.moving = moving;
      return out;
    };
  }
  root.Eye = Eye;
})(typeof window !== 'undefined' ? window : globalThis);
