/* puppet.js - a stand-in for the camera: draws a grey living room with one or two
   people whose hands can be steered. It feeds the same eye.js a real camera feeds. */
(function (root) {
  'use strict';
  var W = 320, H = 180;
  function Puppet() {
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var c = cv.getContext('2d'), t = 0;
    this.canvas = cv; this.w = W; this.h = H;
    /* hands: [{x,y},{x,y}] per person in 0..1 screen units */
    this.hands = [[{ x: .3, y: .5 }, { x: .7, y: .5 }], [{ x: .6, y: .5 }, { x: .9, y: .5 }]];
    function limb(ax, ay, bx, by, wid, shade) {
      c.strokeStyle = shade; c.lineWidth = wid; c.beginPath(); c.moveTo(ax, ay);
      var mx = (ax + bx) / 2, my = (ay + by) / 2, dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy) || 1;
      var bend = Math.max(0, 62 - d) * 0.5 * (ax < bx ? 1 : -1);
      c.lineTo(mx - dy / d * bend, my + Math.abs(dx / d * bend) + 4); c.lineTo(bx, by); c.stroke();
    }
    function person(cx, hands, k, style) {
      var lean = ((hands[0].x + hands[1].x) / 2 * W - cx) * 0.16, bob = Math.sin(t * 2.2 + cx) * 1.2;
      var x = cx + lean * 0.5, hx = cx + lean, hy = 62 + bob;
      c.lineCap = c.lineJoin = 'round';
      c.fillStyle = style ? '#8c8c8c' : '#a8a8a8'; // shirt
      c.beginPath(); c.moveTo(x - 27 * k, 186); c.quadraticCurveTo(x - 33 * k, 104, x - 14 * k, 98); c.lineTo(x + 14 * k, 98); c.quadraticCurveTo(x + 33 * k, 104, x + 27 * k, 186); c.fill();
      c.fillStyle = style ? '#c9c9c9' : '#6a6a6a';
      if (style) { c.fillRect(x - 25 * k, 124, 50 * k, 9); c.fillRect(x - 25 * k, 144, 50 * k, 9); } else { c.beginPath(); c.arc(x, 134, 9, 0, 7); c.fill(); }
      c.fillStyle = '#b4b4b4'; c.fillRect(hx - 6, 82 + bob, 12, 20);
      c.fillStyle = '#1c1c1c'; // hair behind
      c.beginPath(); if (style) c.ellipse(hx, hy + 6, 24, 31, 0, 0, 7); else c.ellipse(hx, hy - 7, 21, 20, 0, 0, 7); c.fill();
      c.fillStyle = '#dedede'; c.beginPath(); c.ellipse(hx, hy + 3, 16.5, 20, 0, 0, 7); c.fill();
      c.fillStyle = '#1c1c1c'; c.beginPath(); c.ellipse(hx + (style ? 4 : -2), hy - 13, 17, 8, style ? .25 : -.15, 0, 7); c.fill();
      c.beginPath(); c.arc(hx - 6.5, hy + 2, 2.5, 0, 7); c.arc(hx + 6.5, hy + 2, 2.5, 0, 7); c.fill();
      c.lineWidth = 2.6; c.strokeStyle = '#4a4a4a'; c.beginPath(); c.arc(hx, hy + 8, 6, .3, 2.8); c.stroke();
      for (var i = 0; i < 2; i++) {
        var s = i ? 1 : -1, px = hands[i].x * W, py = hands[i].y * H;
        limb(x + s * 22 * k, 108, px, py, 13, style ? '#7c7c7c' : '#959595');
        c.fillStyle = '#f4f4f4'; c.beginPath(); c.arc(px, py, 9.5, 0, 7); c.fill();
      }
    }
    this.draw = function (people, dt) {
      t += dt;
      c.fillStyle = '#3a3a3a'; c.fillRect(0, 0, W, H);
      c.fillStyle = '#4b4b4b'; c.fillRect(0, 128, W, 52); // floor
      c.fillStyle = '#5c5c5c'; c.fillRect(130, 22, 60, 40); c.fillStyle = '#2c2c2c'; c.fillRect(135, 27, 50, 30); // picture
      c.fillStyle = '#2a2a2a'; c.fillRect(18, 104, 284, 46); c.fillStyle = '#333'; c.fillRect(18, 92, 284, 16); // sofa
      if (people === 1) person(W / 2, this.hands[0], 1, 0);
      else { person(W * .25, this.hands[0], .92, 0); person(W * .75, this.hands[1], .92, 1); }
    };
  }
  root.Puppet = Puppet;
})(window);
