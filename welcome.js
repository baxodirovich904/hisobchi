/* Hisobçi: yangi foydalanuvchi uchun zarrachali kirish animatsiyasi.
   Chaqirish: await hisobchiWelcome('Javohir Narziyev')  */
function hisobchiWelcome(name, opts) {
  opts = opts || {};
  return new Promise(function (done) {
    var bg = document.getElementById('bgArt');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return done();
    var dlg = document.getElementById('onboard');
    var W = innerWidth, H = innerHeight, dpr = Math.min(devicePixelRatio || 1, 2);
    var cv = document.createElement('canvas');
    cv.style.cssText = 'position:fixed;left:0;top:0;width:' + W + 'px;height:' + H + 'px;z-index:9999;pointer-events:none';
    cv.width = W * dpr; cv.height = H * dpr;
    var ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    /* fon nuqtalari: saytdagi bgArt bilan bir xil formula */
    var gap = W < 700 ? 15 : 19, base = W < 700 ? 1.1 : 1.3;
    if (Math.ceil(W / gap) * Math.ceil(H / gap) > 6000) gap = Math.ceil(Math.sqrt(W * H / 6000));
    var P = [];
    for (var y = gap / 2; y < H; y += gap) for (var x = gap / 2; x < W; x += gap) {
      var pk = .012 + Math.random() * .022;
      P.push({ hx: x, hy: y, x: x, y: y, vx: 0, vy: 0, k: pk, r: 1 - 2 * Math.sqrt(pk), m: 0, a: Math.random() * 3.14,
        d: Math.hypot(x - W / 2, y - H / 2) / Math.hypot(W / 2, H / 2) * .55 + Math.random() * .2 });
    }
    for (var i = P.length - 1; i > 0; i--) { var j = Math.random() * (i + 1) | 0, t = P[i]; P[i] = P[j]; P[j] = t; }

    function points(lines) {
      var c = document.createElement('canvas'); c.width = W; c.height = H;
      var g = c.getContext('2d'), size = Math.min(110, W * .26);
      function font() { g.font = '700 ' + size + "px 'Batica Sans', system-ui, sans-serif"; }
      font();
      while (lines.some(function (l) { return g.measureText(l).width > W * .9; })) { size -= 2; font(); }
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      lines.forEach(function (l, n) { g.fillText(l, W / 2, H / 2 + (n - (lines.length - 1) / 2) * size * 1.15); });
      var d = g.getImageData(0, 0, W, H).data, step = 2, out;
      do { step += .25; out = [];
        for (var y = 0; y < H; y += step) for (var x = 0; x < W; x += step)
          if (d[((y | 0) * W + (x | 0)) * 4 + 3] > 120) out.push([x, y]);
      } while (out.length > P.length * .92);
      return out;
    }
    var words = name.trim().split(/\s+/);
    var A = points(words.length > 1 ? [words[0], words.slice(1).join(' ')] : words);
    var B = points(['Hisobçiga', 'xush', 'kelibsiz']);

    var fade = [].filter.call(document.body.children, function (e) { return e !== bg && !/SCRIPT|STYLE/.test(e.tagName); });
    var style = document.createElement('style'); document.head.appendChild(style);
    document.body.appendChild(cv);
    if (dlg && dlg.open) dlg.appendChild(cv); /* modal ustida chizish uchun */
    if (bg) bg.style.visibility = 'hidden';

    var SHOW_A = 1.3, SHOW_B = 5.2, HOME = 8.8, END = 11.5, t0 = null, last = null;
    function frame(now) {
      if (t0 === null) { t0 = now; last = now - 16.7; }
      var s = (now - t0) / 1000, steps = Math.min(4, Math.max(1, Math.round((now - last) / 16.7)));
      last = now;
      var light = document.body.classList.contains('l'), col = light ? '0,0,0' : '255,255,255';

      var o = Math.max(0, 1 - s / 1.2);
      if (dlg && dlg.open) {
        [].forEach.call(dlg.children, function (e) { if (e !== cv) e.style.opacity = o; });
        style.textContent = '#onboard::backdrop{opacity:' + o + '}';
        if (o === 0) { document.body.appendChild(cv); dlg.close(); }
      }
      fade.forEach(function (e) { if (e !== dlg) e.style.opacity = o; });

      ctx.clearRect(0, 0, W, H);
      var T = now * .0025, g2 = gap * .2;
      for (var i = 0; i < P.length; i++) {
        var p = P[i], tg = null;
        if (s > SHOW_A + p.d && s < SHOW_B + p.d * .5) tg = A[i];
        else if (s >= SHOW_B + p.d * .5 && s < HOME + p.d) tg = B[i];
        var tx = tg ? tg[0] : p.hx, ty = tg ? tg[1] : p.hy;
        var away = tg || Math.hypot(p.x - p.hx, p.y - p.hy) > 1.5;
        for (var n = 0; n < steps; n++) {
          p.vx = (p.vx + (tx - p.x) * p.k) * p.r; p.vy = (p.vy + (ty - p.y) * p.k) * p.r;
          p.x += p.vx; p.y += p.vy;
          p.m += ((away ? 1 : 0) - p.m) * .08;
        }
        var nx = p.hx * .006, ny = p.hy * .006;
        var v = Math.sin(nx * 2.2 + T * .6) * Math.sin(ny * 2.8 - T * .45) + Math.sin((nx + ny) * 1.9 + T * .8)
              + Math.sin(Math.hypot(nx - 3.2, ny - 2.4) * 2.4 - T * .9);
        v = Math.max(0, Math.min(1, (v + 3) / 6));
        var r = base + v * v * g2, al = .1 + v * .72;
        var dim = !tg && s > SHOW_A + .8 && s < HOME ? .35 : 1;
        if (p.m < .03) { ctx.fillStyle = 'rgba(' + col + ',' + al * dim + ')'; ctx.fillRect(p.x - r / 2, p.y - r / 2, r, r); continue; }
        var sp = Math.hypot(p.vx, p.vy), ang = sp > 1.2 ? Math.atan2(p.vy, p.vx) : p.a;
        var len = p.m * (sp > 1.2 ? Math.min(9, 3 + sp) : 2.4), w = r + (1.9 - r) * p.m;
        ctx.strokeStyle = 'rgba(' + col + ',' + (al + ((tg ? .95 : al) - al) * p.m) * dim + ')';
        ctx.lineWidth = w; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p.x - Math.cos(ang) * len / 2, p.y - Math.sin(ang) * len / 2);
        ctx.lineTo(p.x + Math.cos(ang) * (len / 2 + .1), p.y + Math.sin(ang) * len / 2); ctx.stroke();
      }
      if (s >= HOME && !opts.revealed) { opts.revealed = true; if (opts.onReveal) opts.onReveal(); }
      if (s >= END) return finish();
      if (!opts.manual) requestAnimationFrame(frame);
    }
    function finish() {
      if (bg) bg.style.visibility = '';
      cv.remove(); style.remove();
      fade.forEach(function (e) { e.style.opacity = ''; });
      if (dlg) [].forEach.call(dlg.children, function (e) { e.style.opacity = ''; });
      done();
    }
    if (opts.manual) window.__frame = frame; else requestAnimationFrame(frame);
  });
}
