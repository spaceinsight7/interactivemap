/* 시간대별 고속도로 소요시간 지도
 * 자료는 data/data.js (tools/build_data.py 가 만든다) 에서 읽는다.
 */
(function () {
  'use strict';

  var D = window.MAPDATA;
  if (!D || !window.d3) { document.body.classList.add('nodata'); return; }

  // ───────────────────────────────────────────── 설정
  var LOOP_SEC = 30;                 // 24시간을 몇 초에 보여 줄지
  var STEP = 30, MAX_MIN = 600;      // 색 띠 간격(분), 색이 끝나는 시간(분)
  var FIELD_ALPHA = 0.62;            // 색 띠 불투명도 (낮출수록 투명)
  var FONT = '"Pretendard","Malgun Gothic","Apple SD Gothic Neo",sans-serif';
  // 지도 색: 바탕·글자·도로 색은 여기, 색 띠와 등치선 색은 아래 TONES 에서 고친다
  var SEA = '#f3f6fa', LAND = '#ffffff';          // 바다, 땅 바탕
  var INK = '#16202e', INK2 = '#33404f';          // 지도 위 글자
  var HALO = 'rgba(255,255,255,.94)';             // 글자 테두리
  var COAST = 'rgba(40,55,80,.45)';               // 해안선
  var NET = 'rgba(30,42,62,.5)';                  // 전체 고속도로 (색 띠 아래에 깔려 옅게 보인다)
  var ROUTE_CASE = 'rgba(255,255,255,.85)', ROUTE = 'rgba(14,21,34,.96)';   // 도시 간 주요 경로 (진하게)
  var ROUTE_W = 2.4;                               // 주요 경로 선 굵기(px)
  var SEOUL = '#1f4fd6';                           // 서울 (따로 색칠하는 레이어)
  var KEY_HOUR = 6, KEY_COLOR = '#e02424', KEY_W = 3.6;   // 강조할 등치선: 6시간 선만 붉게, 굵게
  var ACTIVE = '#1f56c4';                          // 지금 보고 있는 방향의 시간 글자색
  var CITY = '#1d2a44', GATE = '#1f56c4';         // 도시 아이콘, 요금소 이름표

  var thresholds = d3.range(STEP, MAX_MIN + 1, STEP);              // 30, 60, … 600

  // 색 톤: TONE 을 바꾸면 색 띠·등치선·범례가 함께 바뀐다. 주소 뒤에 ?tone=이름 을 붙이면 그 톤으로 미리 볼 수 있다
  var TONE = 'weather';
  var TONES = {
    // 기상청 기온 분포도 계열: 파랑 → 초록 → 노랑 → 빨강 → 보라
    weather: { fill: ['#3f74d8', '#49a2e6', '#58cbd6', '#5fc890', '#a4d75c', '#f0e04e', '#f7b53d', '#f08b33', '#e55b2f', '#d23232', '#b3265c', '#8b2b8d'] },
    // 날씨 지도 계열: 하늘색 단색, 멀수록 진하게
    sky: { fill: ['#f4f9ff', '#dcecfb', '#bfdcf6', '#9cc8ee', '#76b0e4', '#5596d6', '#3d7cc4', '#2c63ad', '#214d92', '#183a76'] },
    // 처음 쓰던 톤: 노랑 → 주황 → 분홍 → 보라
    sunset: {
      fill: ['#fffbe0', '#fff0ae', '#ffdd7d', '#ffc45f', '#ffa65b', '#fb8862', '#f06d73', '#de5a89', '#c44f9f', '#a24eb1', '#7f53bb', '#6060c2', '#4a6fc4'],
      line: ['#d99000', '#ee7a12', '#e5502a', '#d5355a', '#b62d82', '#8a36a6', '#6244b8', '#3f55b8', '#2a62b0', '#1f6aa8']
    }
  };
  var asked = (location.search.match(/[?&]tone=([a-z]+)/) || [])[1];
  var tone = TONES[asked] || TONES[TONE] || TONES.weather;
  var ramp = d3.interpolateRgbBasis(tone.fill);                    // 색 띠: 0 → 10시간
  var colors = d3.range(thresholds.length + 1).map(function (i) { return ramp(i / thresholds.length); });
  var lineRamp = tone.line ? d3.interpolateRgbBasis(tone.line) : null;
  function lineColor(min) {                                        // 등치선: 정해 둔 색이 없으면 색 띠보다 진하게
    if (min === KEY_HOUR * 60) return KEY_COLOR;
    if (lineRamp) return lineRamp(Math.max(0, Math.min(1, (min / 60 - 1) / (MAX_MIN / 60 - 1))));
    return d3.rgb(ramp(Math.min(1, min / MAX_MIN))).darker(0.9).formatHex();
  }
  function blend(c) {                                              // 흰 바탕 위에 FIELD_ALPHA 로 얹었을 때 보이는 색
    var r = d3.rgb(c), a = FIELD_ALPHA;
    return d3.rgb(r.r * a + 255 * (1 - a), r.g * a + 255 * (1 - a), r.b * a + 255 * (1 - a)).formatHex();
  }
  var shown = colors.map(blend);

  // ───────────────────────────────────────────── 자료 풀기
  var g = D.grid, N = g.w * g.h;
  function decodeGrid(b64) {
    var bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    var u16 = new Uint16Array(u8.buffer);
    return d3.range(24).map(function (h) { return u16.subarray(h * N, (h + 1) * N); });
  }
  var cur = new Float32Array(N);
  var contours = d3.contours().size([g.w, g.h]).thresholds(thresholds);
  var polys = [];

  function ringsPath(rings) {
    var p = new Path2D();
    rings.forEach(function (r) {
      p.moveTo(r[0], r[1]);
      for (var i = 2; i < r.length; i += 2) p.lineTo(r[i], r[i + 1]);
      p.closePath();
    });
    return p;
  }
  function linesPath(lines) {
    var p = new Path2D();
    lines.forEach(function (r) {
      p.moveTo(r[0], r[1]);
      for (var i = 2; i < r.length; i += 2) p.lineTo(r[i], r[i + 1]);
    });
    return p;
  }
  var fieldPath = ringsPath(D.land.field);
  var seoulRings = D.land.seoul || [], seoulPath = ringsPath(seoulRings);
  var seoulCenter = (function () {                 // '서울' 글자를 놓을 자리 (경계 상자의 가운데)
    if (!seoulRings.length) return null;
    var r = seoulRings[0], x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (var i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); y0 = Math.min(y0, r[i + 1]); y1 = Math.max(y1, r[i + 1]); }
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  })();
  var netPath = linesPath(D.net);
  var hit = document.createElement('canvas').getContext('2d');      // 육지 안인지 확인용
  var off = document.createElement('canvas'), octx = off.getContext('2d');   // 색 띠를 따로 그려서 반투명으로 얹는다

  // 처음 보여 줄 범위: 본토 + 제주
  var focus = (function () {
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    D.land.field.concat(D.land.kr).forEach(function (r) {
      for (var i = 0; i < r.length; i += 2) {
        x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]);
        y0 = Math.min(y0, r[i + 1]); y1 = Math.max(y1, r[i + 1]);
      }
    });
    return [Math.max(x0, g.x0 - 4), y0, x1, y1];
  })();

  // ───────────────────────────────────────────── 요소
  var $ = function (id) { return document.getElementById(id); };
  var wrap = $('mapwrap'), canvas = $('map'), ctx = canvas.getContext('2d');
  var tip = $('tip'), resetBtn = $('reset'), hourEl = $('hour');
  var ticker = $('ticker'), ticksEl = $('ticks'), fillEl = $('fill');
  var playBtn = $('play'), playIcon = $('playIcon'), playText = $('playText');
  var dirBtns = document.querySelectorAll('[data-dir]');

  var W = 0, H = 0, dpr = 1, fitK = 1;
  var view = d3.zoomIdentity, userMoved = false;
  var t = 0, playing = false, timeDirty = true, raf = 0, last = 0;
  var pointer = null, hoverLink = -1;
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ───────────────────────────────────────────── 글자
  function hourName(h) {
    if (h === 12) return '낮 12시';
    return (h < 12 ? '오전 ' : '오후 ') + (h < 12 ? h : h - 12) + '시';
  }
  function fmt(min) {
    var m = Math.round(min), h = Math.floor(m / 60), r = m % 60;
    if (!h) return r + '분';
    return h + '시간' + (r ? ' ' + r + '분' : '');
  }
  function lerpAt(arr) {            // 시간대 사이 값 잇기
    var h0 = Math.floor(t) % 24, h1 = (h0 + 1) % 24, f = t - Math.floor(t);
    return arr[h0] + (arr[h1] - arr[h0]) * f;
  }
  function hhmm(min) {              // 02:40 꼴
    var m = Math.round(min), h = Math.floor(m / 60), r = m % 60;
    return (h < 10 ? '0' : '') + h + ':' + (r < 10 ? '0' : '') + r;
  }
  function bandColor(min) { return shown[Math.min(shown.length - 1, Math.floor(min / STEP))]; }

  // ───────────────────────────────────────────── 시간대 줄, 표, 범례
  d3.range(24).forEach(function (h) {
    var s = document.createElement('span');
    s.textContent = h;
    ticksEl.appendChild(s);
  });
  var tickEls = ticksEl.children;

  // ───────────────────────────────────────────── 방향별 자료 (지방방향 out / 서울방향 in)
  var DIR_TEXT = {
    out: {
      label: '지방방향',
      lede: '이 시간대 속도로 달릴 때 수도권 요금소에서 각 지점까지 걸리는 시간입니다.',
      link: ' 이 구간 끝까지',
      note: '지방방향은 수도권 요금소에서 출발해 경로 순서대로 구간 소요시간을 더한 값입니다.'
    },
    'in': {
      label: '서울방향',
      lede: '이 시간대 속도로 달릴 때 각 지점에서 수도권 요금소까지 걸리는 시간입니다.',
      link: ' 이 구간 시작에서 요금소까지',
      note: '서울방향은 경로 역순으로 구간 소요시간을 더한 값입니다. 각 지점에서 수도권 요금소까지 남은 시간이라 경로 첫 구간이 가장 큽니다.'
    }
  };
  var LABEL_FIRST = ['부산', '광주', '강릉', '대전', '대구', '목포', '천안', '원주', '울산', '춘천', '양양'];
  var SW = 84, SH = 24;
  var dirCache = {}, A = null;

  function prepare(key) {
    if (dirCache[key]) return dirCache[key];
    var src = D.dirs[key], o = { key: key, text: DIR_TEXT[key], links: src.links, cities: src.cities, origins: src.origins };
    o.hours = decodeGrid(src.grid);
    o.linkPath = linesPath(src.links.map(function (l) { return l.p; }));
    o.linkPaths = src.links.map(function (l) { return linesPath([l.p]); });
    var main = src.links.filter(function (l) { return l.m; });
    o.routePath = linesPath((main.length ? main : src.links).map(function (l) { return l.p; }));
    o.cityByName = {};
    src.cities.forEach(function (c) { o.cityByName[c.name] = c; });
    o.cityOrder = src.cities.slice().sort(function (a, b) {
      var i = LABEL_FIRST.indexOf(a.name), j = LABEL_FIRST.indexOf(b.name);
      return (i < 0 ? 99 : i) - (j < 0 ? 99 : j);
    });
    return (dirCache[key] = o);
  }

  // 도시 소요시간 표: data/city_times.js 가 있으면 그 값을 쓰고, 없으면 data.js 의 값을 쓴다
  var cityTable = (function () {
    var rows = {}, order = [];
    Object.keys(D.dirs).forEach(function (k) {
      D.dirs[k].cities.forEach(function (c) {
        if (!rows[c.name]) { rows[c.name] = { name: c.name, gate: c.gate }; order.push(c.name); }
        rows[c.name][k] = c.T;
      });
    });
    (window.CITY_TIMES || []).forEach(function (r) {
      if (!rows[r.name]) return;
      ['out', 'in'].forEach(function (k) { if (r[k] && r[k].length === 24) rows[r.name][k] = r[k]; });
    });
    return order.map(function (n) { return rows[n]; });
  })();
  var cityRow = {};
  cityTable.forEach(function (r) { cityRow[r.name] = r; });
  function cityTimes(name) { var r = cityRow[name]; return r && r[A.key]; }
  var statMax = d3.max(cityTable, function (r) { return Math.max(d3.max(r.out || [0]), d3.max(r['in'] || [0])); });
  var statRows = [];

  function buildStats() {
    var body = $('stats').tBodies[0], head = $('stats').tHead.rows[0];
    body.innerHTML = '';
    head.cells[1].className = A.key === 'out' ? 'on' : '';
    head.cells[2].className = A.key === 'in' ? 'on' : '';
    statRows = cityTable.map(function (r) {
      var tr = document.createElement('tr'), T = r[A.key];
      var path = T ? T.map(function (v, h) {
        return (h ? 'L' : 'M') + (h / 23 * SW).toFixed(1) + ',' + (SH - 2 - v / statMax * (SH - 4)).toFixed(1);
      }).join('') : '';
      tr.innerHTML = '<td><span class="sw"></span>' + r.gate + ' ↔ ' + r.name + '</td><td></td><td></td>' +
        '<td>' + (T ? '<svg width="' + SW + '" height="' + SH + '" viewBox="0 0 ' + SW + ' ' + SH + '" role="img" aria-label="' +
        r.name + ' ' + A.text.label + ' 하루 변화"><path d="' + path + '"/><circle r="3"/></svg>' : '') + '</td>';
      tr.cells[1].className = A.key === 'out' ? 'on' : '';
      tr.cells[2].className = A.key === 'in' ? 'on' : '';
      body.appendChild(tr);
      return { r: r, sw: tr.querySelector('.sw'), out: tr.cells[1], 'in': tr.cells[2], dot: tr.querySelector('circle') };
    });
  }

  function buildNotes() {
    var gates = A.origins.map(function (o) { return o.name; }).join(', ');
    $('notes').innerHTML = [
      '자료: ' + D.meta.source + ' 의 첫 번째 시트. ' + Object.keys(D.dirs).map(function (k) {
        return DIR_TEXT[k].label + ' 경로 ' + D.dirs[k].paths + '개, 구간 ' + D.dirs[k].links.length + '개';
      }).join(' / ') + '입니다.',
      A.text.note + ' 수도권 요금소는 ' + gates + ' 입니다.',
      '도시 소요시간은 구간별 주요 경로의 전체 소요시간으로, 별도 표(data/city_times.csv)에서 읽습니다. 부산은 대동TG 기준입니다.',
      '색으로 칠한 값은 여러 경로가 같은 구간을 지나면 그중 ' + D.meta.agg + '값이라, 도시 소요시간과 차이가 날 수 있습니다.',
      '고속도로 위의 색은 자료 값 그대로입니다. 고속도로에서 떨어진 곳은 가까운 구간까지 직선거리를 시속 ' + D.meta.offSpeed + 'km로 간다고 보고 시간을 더한 추정값입니다.',
      '재생 중에는 앞뒤 시간대 값을 이어서 보여 주고, 멈추면 정시 값을 보여 줍니다.',
      '도로망은 roadplus SHP, 해안선과 서울 경계는 Natural Earth 자료입니다. 섬은 표시하지 않습니다.'
    ].map(function (s) { return '<li>' + s + '</li>'; }).join('');
  }

  function setDir(key, quiet) {
    if (!D.dirs[key]) key = Object.keys(D.dirs)[0];
    A = prepare(key);
    hoverLink = -1;
    buildStats();
    buildNotes();
    $('lede').textContent = A.text.lede;
    Array.prototype.forEach.call(dirBtns, function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-dir') === key); });
    if (!quiet) {
      try { history.replaceState(null, '', '#' + key); } catch (e) { /* file:// 에서는 그냥 넘어간다 */ }
      timeDirty = true;
      schedule();
    }
  }

  // 범례: 넓은 화면은 세로 막대, 좁은 화면은 지도 아래 가로 막대 (방향은 CSS 가 정한다)
  var legend = $('legend'), legendMark;
  (function () {
    var html = '<div class="cap">소요시간</div><div class="bar">';
    shown.forEach(function (c) { html += '<i style="background:' + c + '"></i>'; });
    for (var m = 60; m <= MAX_MIN; m += 60) {            // 1시간마다 등치선 색
      html += '<b' + (m === KEY_HOUR * 60 ? ' class="key"' : '') + ' style="--p:' + (m / STEP / colors.length * 100) + '%;background:' + lineColor(m) + '"></b>';
    }
    html += '</div><div class="lab">';
    for (var h = 0; h <= MAX_MIN / 60; h++) {
      html += '<span class="' + (h % 2 ? 'odd' : '') + '" style="--p:' + (h * 60 / STEP / colors.length * 100) + '%">' + (h ? h + '시간' : '0') + '</span>';
    }
    html += '<i class="mark"></i></div>';
    legend.innerHTML = html;
    legendMark = legend.querySelector('.mark');
  })();
  var narrow = window.matchMedia('(max-width: 880px)');

  // ───────────────────────────────────────────── 시간 갱신
  function updateField() {
    var h0 = Math.floor(t) % 24, h1 = (h0 + 1) % 24, f = t - Math.floor(t);
    var a = A.hours[h0], b = A.hours[h1], s = g.scale;
    if (f < 1e-6) { for (var i = 0; i < N; i++) cur[i] = a[i] * s; }
    else { for (var j = 0; j < N; j++) cur[j] = (a[j] + (b[j] - a[j]) * f) * s; }
    polys = contours(cur);
  }
  function updateUI() {
    var h = Math.round(t) % 24;
    hourEl.textContent = hourName(h);
    for (var i = 0; i < 24; i++) {
      var gap = Math.min((i - h + 24) % 24, (h - i + 24) % 24);
      tickEls[i].className = gap === 0 ? 'on' : gap === 1 ? 'near' : (i % 3 ? 'minor' : '');
    }
    fillEl.style.width = ((t + 0.5) % 24) / 24 * 100 + '%';
    ticker.setAttribute('aria-valuenow', h);
    ticker.setAttribute('aria-valuetext', hourName(h));
    statRows.forEach(function (o) {
      var T = o.r[A.key];
      o.out.textContent = o.r.out ? hhmm(lerpAt(o.r.out)) : '';
      o['in'].textContent = o.r['in'] ? hhmm(lerpAt(o.r['in'])) : '';
      if (!T) { o.sw.style.background = 'transparent'; return; }
      var v = lerpAt(T);
      o.sw.style.background = bandColor(v);
      o.dot.setAttribute('cx', (Math.min(t, 23) / 23 * SW).toFixed(1));
      o.dot.setAttribute('cy', (SH - 2 - v / statMax * (SH - 4)).toFixed(1));
    });
  }

  // ───────────────────────────────────────────── 격자 값 읽기
  function sample(wx, wy) {
    var gx = wx - g.x0 - 0.5, gy = wy - g.y0 - 0.5;
    if (gx < 0 || gy < 0 || gx > g.w - 1 || gy > g.h - 1) return null;
    var x0 = Math.min(g.w - 2, Math.floor(gx)), y0 = Math.min(g.h - 2, Math.floor(gy));
    var fx = gx - x0, fy = gy - y0, k = y0 * g.w + x0;
    return (cur[k] * (1 - fx) + cur[k + 1] * fx) * (1 - fy) + (cur[k + g.w] * (1 - fx) + cur[k + g.w + 1] * fx) * fy;
  }
  function onLand(wx, wy) { return hit.isPointInPath(fieldPath, wx, wy); }

  function nearestLink(wx, wy, maxD) {
    var best = -1, bd = maxD * maxD;
    for (var n = 0; n < A.links.length; n++) {
      var p = A.links[n].p;
      for (var i = 0; i + 3 < p.length; i += 2) {
        var ax = p[i], ay = p[i + 1], bx = p[i + 2] - ax, by = p[i + 3] - ay;
        var l2 = bx * bx + by * by, u = l2 ? ((wx - ax) * bx + (wy - ay) * by) / l2 : 0;
        u = u < 0 ? 0 : u > 1 ? 1 : u;
        var dx = ax + bx * u - wx, dy = ay + by * u - wy, d2 = dx * dx + dy * dy;
        if (d2 < bd) { bd = d2; best = n; }
      }
    }
    return best;
  }

  // ───────────────────────────────────────────── 그리기
  function trace(c, mp) {
    c.beginPath();
    for (var a = 0; a < mp.coordinates.length; a++) {
      var poly = mp.coordinates[a];
      for (var b = 0; b < poly.length; b++) {
        var r = poly[b];
        c.moveTo(r[0][0], r[0][1]);
        for (var i = 1; i < r.length; i++) c.lineTo(r[i][0], r[i][1]);
        c.closePath();
      }
    }
  }
  function label(text, x, y, opt) {
    ctx.font = (opt.weight || 500) + ' ' + (opt.size || 12) + 'px ' + FONT;
    ctx.textAlign = opt.align || 'left';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = HALO;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = opt.color || INK;
    ctx.fillText(text, x, y);
    return ctx.measureText(text).width;
  }

  function pill(x, y, w, h, r, fill, stroke) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.lineWidth = 1; ctx.strokeStyle = stroke; ctx.stroke(); }
  }
  function plain(text, x, y, font, color, align) {
    ctx.font = font; ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = color; ctx.fillText(text, x, y);
  }

  function draw() {
    var k = view.k, tx = view.x, ty = view.y, i;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = SEA;
    ctx.fillRect(0, 0, W, H);

    // 1) 땅 바탕 + 전체 고속도로(옅게)
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * tx, dpr * ty);
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.fillStyle = LAND;
    ctx.fill(fieldPath);
    ctx.save();
    ctx.clip(fieldPath);
    ctx.lineWidth = 0.9 / k; ctx.strokeStyle = NET; ctx.stroke(netPath);
    ctx.restore();

    // 2) 칸 단위 소요시간: 따로 그린 뒤 반투명으로 얹는다
    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.clearRect(0, 0, off.width, off.height);
    octx.save();
    octx.setTransform(dpr * k, 0, 0, dpr * k, dpr * tx, dpr * ty);
    octx.clip(fieldPath);
    octx.fillStyle = colors[0];
    octx.fillRect(g.x0, g.y0, g.w, g.h);
    octx.translate(g.x0, g.y0);
    for (i = 0; i < polys.length; i++) {
      trace(octx, polys[i]);
      octx.fillStyle = colors[i + 1];
      octx.fill('evenodd');
    }
    octx.restore();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = FIELD_ALPHA;
    ctx.drawImage(off, 0, 0);
    ctx.globalAlpha = 1;

    // 3) 등치선: 1시간마다, 시간별 색. KEY_HOUR(6시간) 선만 붉게, 굵게
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * tx, dpr * ty);
    ctx.save();
    ctx.clip(fieldPath);
    ctx.translate(g.x0, g.y0);
    var keyPoly = null;
    for (i = 0; i < polys.length; i++) {
      if (polys[i].value % 60) continue;
      if (polys[i].value === KEY_HOUR * 60) { keyPoly = polys[i]; continue; }
      trace(ctx, polys[i]);
      ctx.lineWidth = 3.6 / k; ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.stroke();
      ctx.lineWidth = 1.9 / k; ctx.strokeStyle = lineColor(polys[i].value); ctx.stroke();
    }
    if (keyPoly) {                                        // 다른 선 위에 그린다
      trace(ctx, keyPoly);
      ctx.lineWidth = (KEY_W + 2.2) / k; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.stroke();
      ctx.lineWidth = KEY_W / k; ctx.strokeStyle = KEY_COLOR; ctx.stroke();
    }
    ctx.restore();
    ctx.lineWidth = 0.9 / k; ctx.strokeStyle = COAST; ctx.stroke(fieldPath);

    // 4) 서울: 따로 색칠
    if (seoulRings.length) {
      ctx.save();
      ctx.shadowColor = 'rgba(14,21,34,.35)'; ctx.shadowBlur = 6 * dpr; ctx.shadowOffsetY = 1.5 * dpr;
      ctx.fillStyle = SEOUL; ctx.fill(seoulPath);
      ctx.restore();
      ctx.lineWidth = 2.2 / k; ctx.strokeStyle = '#fff'; ctx.stroke(seoulPath);
    }

    // 5) 도시 간 주요 경로(진하게)
    ctx.lineWidth = (ROUTE_W + 2.4) / k; ctx.strokeStyle = ROUTE_CASE; ctx.stroke(A.routePath);
    ctx.lineWidth = ROUTE_W / k; ctx.strokeStyle = ROUTE; ctx.stroke(A.routePath);
    if (hoverLink >= 0) {
      ctx.lineWidth = 8 / k; ctx.strokeStyle = '#fff'; ctx.stroke(A.linkPaths[hoverLink]);
      ctx.lineWidth = 4.2 / k; ctx.strokeStyle = ACTIVE; ctx.stroke(A.linkPaths[hoverLink]);
    }

    // 6) 서울 이름, 도시 아이콘과 양방향 소요시간, 요금소 이름 (화면 좌표)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var boxes = [], small = W < 520, R = small ? 14 : 17;
    function free(b) {
      return b[0] > 2 && b[2] < W - 2 && !boxes.some(function (o) { return b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]; });
    }
    var pts = A.cityOrder.map(function (c) { return { c: c, x: c.x * k + tx, y: c.y * k + ty }; })
      .filter(function (p) { return p.x > -30 && p.y > -30 && p.x < W + 30 && p.y < H + 30; });
    var gates = A.origins.map(function (o) { return { o: o, x: o.x * k + tx, y: o.y * k + ty }; });
    pts.forEach(function (p) { boxes.push([p.x - R, p.y - R, p.x + R, p.y + R]); });
    gates.forEach(function (q) { boxes.push([q.x - 5, q.y - 5, q.x + 5, q.y + 5]); });
    if (seoulCenter) {
      var sx = seoulCenter.x * k + tx, sy = seoulCenter.y * k + ty, sf = '700 ' + (small ? 11 : 13) + 'px ' + FONT;
      plain('서울', sx, sy + 0.5, sf, '#fff');
      boxes.push([sx - 16, sy - 9, sx + 16, sy + 9]);
    }

    // 도시: 동그라미 안에 지명, 그 아래에 [수도권→지방 | 지방→수도권] 시간
    var nameFont = '600 ' + (small ? 10.5 : 12) + 'px ' + FONT;
    var capFont = '500 9.5px ' + FONT, tFont = '700 ' + (small ? 11.5 : 13) + 'px ' + FONT;
    pts.forEach(function (p) {
      ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, 6.2832);
      ctx.fillStyle = CITY; ctx.fill();
      ctx.lineWidth = 1.6; ctx.strokeStyle = '#fff'; ctx.stroke();
      plain(p.c.name, p.x, p.y + 0.5, nameFont, '#fff');
      var row = cityRow[p.c.name] || {}, gate = row.gate || p.c.gate || '서울';
      var cells = [
        { key: 'out', cap: gate + ' ▸ ' + p.c.name, T: row.out },
        { key: 'in', cap: p.c.name + ' ▸ ' + gate, T: row['in'] }
      ].filter(function (c) { return c.T; });
      if (!cells.length) return;
      var pad = small ? 6 : 8, w = 0, h = small ? 18 : 35;
      cells.forEach(function (c) {
        c.text = hhmm(lerpAt(c.T));
        ctx.font = tFont; c.w = ctx.measureText(c.text).width;
        if (!small) { ctx.font = capFont; c.w = Math.max(c.w, ctx.measureText(c.cap).width); }
        c.w += pad * 2; w += c.w;
      });
      // 자리는 아래, 오른쪽, 왼쪽, 위, 아래 오른쪽·왼쪽 순서로 찾는다
      var spots = [[p.x - w / 2, p.y + R + 3], [p.x + R + 4, p.y - h / 2], [p.x - R - 4 - w, p.y - h / 2], [p.x - w / 2, p.y - R - 3 - h],
                   [p.x + R - 4, p.y + R - 2], [p.x - R + 4 - w, p.y + R - 2], [p.x - w / 2, p.y + R + 3]];
      for (var q = 0; q < spots.length; q++) {
        var bx = [spots[q][0], spots[q][1], spots[q][0] + w, spots[q][1] + h];
        if (q < spots.length - 1 && !free(bx)) continue;
        pill(bx[0], bx[1], w, h, 6, '#fff', 'rgba(22,32,46,.3)');
        var cx = bx[0];
        cells.forEach(function (c, n) {
          var on = c.key === A.key;
          if (n) { ctx.beginPath(); ctx.moveTo(cx + 0.5, bx[1] + 4); ctx.lineTo(cx + 0.5, bx[1] + h - 4); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(22,32,46,.18)'; ctx.stroke(); }
          if (small) plain(c.text, cx + c.w / 2, bx[1] + h / 2 + 0.5, tFont, on ? ACTIVE : INK2);
          else {
            plain(c.cap, cx + c.w / 2, bx[1] + 10, capFont, on ? ACTIVE : '#6b7789');
            plain(c.text, cx + c.w / 2, bx[1] + 24.5, tFont, on ? ACTIVE : INK);
          }
          cx += c.w;
        });
        boxes.push(bx);
        break;
      }
    });

    var gateFont = '600 ' + (small ? 10 : 11) + 'px ' + FONT;
    gates.forEach(function (q) {
      ctx.beginPath(); ctx.arc(q.x, q.y, 4, 0, 6.2832);
      ctx.fillStyle = '#fff'; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = GATE; ctx.stroke();
      ctx.font = gateFont;
      var w = ctx.measureText(q.o.name).width + 10, h = small ? 15 : 17;
      var spots = [[q.x + 7, q.y - h / 2], [q.x - 7 - w, q.y - h / 2], [q.x - w / 2, q.y - 7 - h], [q.x - w / 2, q.y + 7],
                   [q.x + 6, q.y - h - 3], [q.x - 6 - w, q.y - h - 3], [q.x + 6, q.y + 3], [q.x - 6 - w, q.y + 3]];
      for (var n = 0; n < spots.length; n++) {
        var bx = [spots[n][0], spots[n][1], spots[n][0] + w, spots[n][1] + h];
        if (!free(bx)) continue;
        pill(bx[0], bx[1], w, h, h / 2, '#fff', GATE);
        plain(q.o.name, bx[0] + w / 2, bx[1] + h / 2 + 0.5, gateFont, GATE);
        boxes.push(bx);
        break;
      }
    });

    // 7) 등치선 이름표: 첫 요금소 → 부산 방향 직선 위에서 선과 만나는 곳
    var o = A.origins[0], e = A.cityByName['부산'];
    if (o && e) {
      var prev = null, next = 60, M = 260;
      for (var s = 0; s <= M && next <= MAX_MIN; s++) {
        var wx = o.x + (e.x - o.x) * s / M, wy = o.y + (e.y - o.y) * s / M;
        var v = sample(wx, wy);
        if (v == null) { prev = null; continue; }
        if (prev != null && prev.v < next && v >= next) {
          var f = (next - prev.v) / (v - prev.v);
          var lx = (prev.x + (wx - prev.x) * f) * k + tx, ly = (prev.y + (wy - prev.y) * f) * k + ty;
          if (free([lx - 22, ly - 8, lx + 22, ly + 8]) && onLand((lx - tx) / k, (ly - ty) / k)) {
            label(next / 60 + '시간', lx, ly, { size: 11, weight: 700, align: 'center', color: d3.rgb(lineColor(next)).darker(0.6).formatHex() });
            boxes.push([lx - 22, ly - 8, lx + 22, ly + 8]);
          }
          while (next <= v) next += 60;
        }
        prev = { v: v, x: wx, y: wy };
      }
    }
  }

  // ───────────────────────────────────────────── 지도 위 설명 상자
  function updateTip() {
    if (!pointer) { tip.hidden = true; legendMark.style.display = 'none'; hoverLink = -1; return; }
    var wx = (pointer.x - view.x) / view.k, wy = (pointer.y - view.y) / view.k;
    var n = nearestLink(wx, wy, 9 / view.k);
    var v = sample(wx, wy);
    if (n < 0 && (v == null || !onLand(wx, wy))) { tip.hidden = true; legendMark.style.display = 'none'; hoverLink = -1; return; }
    var html, shown;
    if (n >= 0) {
      var L = A.links[n];
      shown = lerpAt(L.T);
      html = '<b>' + fmt(shown) + '</b>' + L.road + A.text.link +
        '<div class="road">구간 속도 ' + Math.round(lerpAt(L.v)) + 'km/h, 길이 ' + L.km + 'km<br>구간 번호 ' + L.id + '</div>';
    } else {
      shown = v;
      html = '<b>약 ' + fmt(v) + '</b>가까운 고속도로 구간을 기준으로 한 추정값';
    }
    hoverLink = n;
    tip.innerHTML = html;
    tip.hidden = false;
    var tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.left = Math.max(6, pointer.x + 16 + tw > W ? pointer.x - 16 - tw : pointer.x + 16) + 'px';
    tip.style.top = Math.max(6, pointer.y + 16 + th > H ? pointer.y - 12 - th : pointer.y + 16) + 'px';
    legendMark.style.display = 'block';
    legendMark.style.setProperty('--p', Math.min(1, shown / (STEP * colors.length)) * 100 + '%');
  }

  // ───────────────────────────────────────────── 한 장면
  function frame(ts) {
    raf = 0;
    if (playing) {
      var dt = Math.max(0, Math.min(ts - last, 100));
      last = ts;
      t = (t + dt / 1000 * 24 / LOOP_SEC) % 24;
      timeDirty = true;
    }
    if (timeDirty) { updateField(); updateUI(); timeDirty = false; }
    var before = hoverLink;
    updateTip();
    draw();
    if (before !== hoverLink && !playing) draw();
    if (playing) schedule();
  }
  function schedule() { if (!raf) raf = requestAnimationFrame(frame); }
  function setTime(v) { t = ((v % 24) + 24) % 24; timeDirty = true; schedule(); }

  function setPlaying(on) {
    playing = on;
    playBtn.setAttribute('aria-pressed', on);
    playText.textContent = on ? '멈춤' : '재생';
    playIcon.setAttribute('d', on ? 'M4 2.5h3v11H4zM9 2.5h3v11H9z' : 'M4 2.5v11l9-5.5z');
    if (on) { last = performance.now(); schedule(); }
    else setTime(Math.round(t));                       // 멈추면 정시 값으로 맞춘다
  }
  playBtn.addEventListener('click', function () { setPlaying(!playing); });

  // 시간대 줄: 누르거나 끌어서 이동
  var dragging = false;
  function scrub(ev) {
    var r = ticker.getBoundingClientRect();
    var x = (ev.clientX - r.left) / r.width * 24 - 0.5;
    setTime(Math.max(0, Math.min(23, x)));
  }
  ticker.addEventListener('pointerdown', function (ev) {
    dragging = true;
    ticker.setPointerCapture(ev.pointerId);
    if (playing) setPlaying(false);
    scrub(ev);
  });
  ticker.addEventListener('pointermove', function (ev) { if (dragging) scrub(ev); });
  ['pointerup', 'pointercancel'].forEach(function (n) {
    ticker.addEventListener(n, function () { if (dragging) { dragging = false; setTime(Math.round(t)); } });
  });
  function step(d) { if (playing) setPlaying(false); setTime(Math.round(t) + d); }
  ticker.addEventListener('keydown', function (ev) {
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') { step(1); ev.preventDefault(); }
    else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') { step(-1); ev.preventDefault(); }
    else if (ev.key === 'Home') { step(-Math.round(t)); ev.preventDefault(); }
    else if (ev.key === 'End') { step(23 - Math.round(t)); ev.preventDefault(); }
  });
  document.addEventListener('keydown', function (ev) {
    var tag = ev.target.tagName;
    if (tag === 'BUTTON' || tag === 'SUMMARY' || tag === 'INPUT' || ev.target === ticker) return;
    if (ev.key === ' ') { setPlaying(!playing); ev.preventDefault(); }
    else if (ev.key === 'ArrowRight') step(1);
    else if (ev.key === 'ArrowLeft') step(-1);
  });

  // ───────────────────────────────────────────── 이동·확대
  var sel = d3.select(canvas);
  var zoom = d3.zoom()
    .translateExtent([[-30, -30], [D.meta.width + 30, D.meta.height + 30]])
    .on('zoom', function (ev) {
      view = ev.transform;
      if (ev.sourceEvent) { userMoved = true; resetBtn.hidden = false; }
      schedule();
    });
  sel.call(zoom);

  function fitTransform() {
    var fw = focus[2] - focus[0], fh = focus[3] - focus[1];
    var bottom = narrow.matches ? 46 : 0;                  // 좁은 화면은 아래쪽 가로 범례 자리를 비운다
    var k = Math.min(W / fw, (H - bottom) / fh) * 0.93;
    return d3.zoomIdentity.translate(W / 2 - k * (focus[0] + fw / 2), (H - bottom) / 2 - k * (focus[1] + fh / 2)).scale(k);
  }
  function resize() {
    var r = wrap.getBoundingClientRect();
    if (!r.width || !r.height) return;
    W = r.width; H = r.height;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    off.width = canvas.width; off.height = canvas.height;
    var fit = fitTransform();
    fitK = fit.k;
    zoom.scaleExtent([fitK * 0.8, fitK * 14]).extent([[0, 0], [W, H]]);
    if (!userMoved) sel.call(zoom.transform, fit);
    schedule();
  }
  resetBtn.addEventListener('click', function () {
    userMoved = false;
    resetBtn.hidden = true;
    (reduceMotion ? sel : sel.transition().duration(450)).call(zoom.transform, fitTransform());
  });
  if (window.ResizeObserver) new ResizeObserver(resize).observe(wrap);
  window.addEventListener('resize', resize);

  function setPointer(ev) {
    var r = canvas.getBoundingClientRect();
    pointer = { x: ev.clientX - r.left, y: ev.clientY - r.top };
    schedule();
  }
  canvas.addEventListener('pointermove', setPointer);
  canvas.addEventListener('pointerdown', setPointer);
  canvas.addEventListener('pointerleave', function (ev) {
    if (ev.pointerType === 'touch') return;             // 손가락을 떼도 설명은 남겨 둔다
    pointer = null; schedule();
  });

  // ───────────────────────────────────────────── 시작
  Array.prototype.forEach.call(dirBtns, function (b) {
    if (!D.dirs[b.getAttribute('data-dir')]) b.hidden = true;
    b.addEventListener('click', function () { setDir(b.getAttribute('data-dir')); });
  });
  setDir((location.hash || '').replace('#', '') || 'out', true);
  resize();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
  if (reduceMotion) setTime(8); else setPlaying(true);
})();
