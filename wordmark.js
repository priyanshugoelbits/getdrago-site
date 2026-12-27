/*
 * The Drago wordmark on the landing page: the name is written by hand, one script after another.
 *
 * Each spelling is ordinary text, already in the page. A clip shape uncovers it as a reed pen moves along.
 * The pen rests only between whole syllables, and it rides on the letters' real ink, read from a canvas.
 * Hindi, Bengali and Marathi are written the way a hand writes them: the letters first, then the top line.
 *
 * Without this script, or with reduced motion, the page shows all eight spellings, still.
 */
(function () {
  'use strict';

  var brand = document.querySelector('.brand');
  if (!brand || !window.matchMedia || !window.requestAnimationFrame) return;
  var ink = brand.querySelector('.ink');
  var pen = brand.querySelector('.pen');
  var button = brand.querySelector('.still');
  var words = Array.prototype.slice.call(ink.querySelectorAll('.word'));

  var WRITE = 1350, REST = 80, TOPLINE = 420, FIRST_HOLD = 1500, HOLD = 2100, FADE = 280;
  var HAS_TOPLINE = { hi: 1, bn: 1, mr: 1 };
  // Not Tamil: its dot (pulli) ends a letter and does not join it to the next.
  var JOINS_NEXT = /[\u094d\u09cd\u0acd\u0c4d\u0ccd\u200d]$/;

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  var now = 0, timer = 0, frame = 0, paused = false, onScreen = true;

  /* Whole syllables. Browsers differ on conjuncts, so join any piece that ends in a joining sign. */
  function syllables(text) {
    if (!window.Intl || !Intl.Segmenter) return [text];
    var out = [];
    Array.from(new Intl.Segmenter('und', { granularity: 'grapheme' }).segment(text)).forEach(function (part) {
      if (out.length && JOINS_NEXT.test(out[out.length - 1])) out[out.length - 1] += part.segment;
      else out.push(part.segment);
    });
    return out;
  }

  /* Where the ink is: top and bottom of each pixel column, and the foot of the top line if there is one. */
  function readInk(word, width, height, size) {
    var pad = Math.ceil(size * 0.15), w = Math.ceil(width) + pad * 2, h = Math.ceil(height);
    var css = getComputedStyle(word), canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    var g = canvas.getContext('2d', { willReadFrequently: true });
    g.font = css.fontWeight + ' ' + css.fontSize + ' ' + css.fontFamily;
    var m = g.measureText(word.textContent);
    var up = m.fontBoundingBoxAscent, down = m.fontBoundingBoxDescent;
    g.fillText(word.textContent, pad, (height - up - down) / 2 + up);
    var px = g.getImageData(0, 0, w, h).data, rows = [], columns = [], x, y, max = 0;
    for (y = 0; y < h; y++) {
      rows[y] = 0;
      for (x = 0; x < w; x++) {
        if (px[(y * w + x) * 4 + 3] < 128) continue;
        rows[y]++;
        if (!columns[x]) columns[x] = [y, y];
        columns[x][1] = y;
      }
      max = Math.max(max, rows[y]);
    }
    var line = null;
    if (HAS_TOPLINE[word.lang] && max > width * 0.6) {
      y = rows.indexOf(max);
      var start = y;
      while (rows[y + 1] > max * 0.8) y++;
      if (y < h * 0.6) line = { mid: (start + y) / 2, foot: y + 2 };   // one spare row for the soft edge
    }
    return { line: line, at: function (x) { return columns[Math.round(x) + pad]; } };
  }

  function plan(word) {
    var box = word.getBoundingClientRect(), size = parseFloat(getComputedStyle(word).fontSize);
    var node = word.firstChild, range = document.createRange(), start = 0, edges = [];
    syllables(word.textContent).forEach(function (part) {
      range.setStart(node, start);
      range.setEnd(node, start += part.length);
      edges.push(range.getBoundingClientRect().right - box.left);
    });
    var over = size * 0.12, from = -over, t = 0, moves = [];
    edges[edges.length - 1] = box.width + over;
    edges.forEach(function (to) {
      var length = WRITE * (to - from) / (box.width + over * 2);
      moves.push({ from: from, to: to, start: t, length: length });
      t += length + REST;
      from = to;
    });
    var read;
    try { read = readInk(word, box.width, box.height, size); }
    catch (error) { read = { line: null, at: function () {} }; }   // canvas blocked: a plain pass still works
    return { width: box.width, height: box.height, size: size, over: over, moves: moves, written: t, read: read, end: t + (read.line ? TOPLINE : 0) };
  }

  function ease(t) { return t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t); }

  function draw(word, p, t) {
    var line = p.read.line, x = -p.over, y, i, m;
    for (i = 0; i < p.moves.length; i++) {
      m = p.moves[i];
      if (t >= m.start) x = m.from + (m.to - m.from) * ease(Math.min(1, (t - m.start) / m.length));
    }
    var far = p.size, slant = p.size * 0.07, top = x, penX = x;
    var foot = line ? line.foot : 0;
    if (line) top = -far;
    if (line && t > p.written) {
      top = penX = -p.over + (p.width + p.over * 2) * ease(Math.min(1, (t - p.written) / TOPLINE));
      y = line.mid;
    } else {
      // Up and down strokes, kept to where this part of the letter really has ink.
      var column = p.read.at(x) || [p.height * 0.4, p.height * 0.65];
      var high = Math.max(column[0], foot), low = Math.max(column[1], high);
      y = high + (low - high) * (0.5 - 0.5 * Math.cos(x / p.size * 16));
      draw.y = y = draw.y === undefined ? y : draw.y + (y - draw.y) * 0.35;
    }
    var points = [[-far, -far], [top + slant, -far], [top + slant, foot], [x + slant, foot], [x - slant, p.height + far], [-far, p.height + far]];
    word.style.clipPath = 'polygon(' + points.map(function (q) { return q[0].toFixed(1) + 'px ' + q[1].toFixed(1) + 'px'; }).join(',') + ')';
    pen.style.transform = 'translate(' + penX.toFixed(1) + 'px,' + (word.offsetTop + y).toFixed(1) + 'px)';
  }

  function stop() { clearTimeout(timer); cancelAnimationFrame(frame); }

  function settle() {
    stop();
    words.forEach(function (word, i) {
      word.classList.toggle('on', i === now);
      word.classList.remove('out');
      word.style.clipPath = '';
    });
    pen.classList.remove('down');
  }

  function rest(ms) { settle(); if (!paused && onScreen) timer = setTimeout(next, ms); }

  function next() {
    words[now].classList.add('out');
    timer = setTimeout(function () { frame = requestAnimationFrame(write); }, FADE);
  }

  /* Frames stop while the tab is hidden, and the clock counts frames, so writing picks up where it left off. */
  function write() {
    now = (now + 1) % words.length;
    settle();
    var word = words[now], p = plan(word), t = 0, last = 0;
    draw.y = undefined;
    draw(word, p, 0);
    pen.classList.add('down');
    frame = requestAnimationFrame(function step(time) {
      if (last) t += Math.min(50, time - last);
      last = time;
      if (t >= p.end) return rest(HOLD);
      draw(word, p, t);
      frame = requestAnimationFrame(step);
    });
  }

  function setup() {
    stop();
    now = 0;
    brand.classList.toggle('live', !reduced.matches);
    button.hidden = reduced.matches;
    if (reduced.matches) settle(); else rest(FIRST_HOLD);
  }

  button.addEventListener('click', function () {
    paused = !paused;
    button.setAttribute('aria-label', paused ? 'Play the name animation' : 'Pause the name animation');
    button.classList.toggle('paused', paused);
    rest(400);
  });
  if (reduced.addEventListener) reduced.addEventListener('change', setup);
  if (window.IntersectionObserver) {
    new IntersectionObserver(function (entries) {
      var seen = entries[entries.length - 1].isIntersecting;
      if (seen === onScreen) return;
      onScreen = seen;
      if (!reduced.matches) rest(HOLD);
    }).observe(brand);
  }
  setup();
}());
