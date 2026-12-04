// Site stats page: fetches the two payloads of the server and draws them.
// No dependencies; charts are plain SVG and HTML.
(function () {
  'use strict';

  var REALTIME_EVERY = 60 * 1000;
  var STATS_EVERY = 10 * 60 * 1000;
  var OUTBOUND_FIRST = 15;
  var SVG = 'http://www.w3.org/2000/svg';
  var DEVICE_NAMES = { desktop: 'Desktop', mobile: 'Mobile', tablet: 'Tablet', 'smart tv': 'TV' };
  var DEVICE_COLORS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)'];

  var range = '30d';
  var lastStats = null;
  var lastRealtime = null;
  var outboundExpanded = false;

  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (n) { return Number(n).toLocaleString('en-US'); };

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') node.textContent = attrs[k];
      else if (k === 'tip') node.dataset.tip = attrs[k];
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { node.appendChild(c); });
    return node;
  }

  function svg(tag, attrs) {
    var node = document.createElementNS(SVG, tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') node.textContent = attrs[k];
      else node.setAttribute(k, attrs[k]);
    });
    return node;
  }

  // ---- tooltip -------------------------------------------------------------

  var tip = $('tip');
  function showTip(text, x, y) {
    tip.textContent = text;
    tip.hidden = false;
    var w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.max(6, Math.min(window.innerWidth - w - 6, x + 12)) + 'px';
    tip.style.top = (y - h - 10 < 6 ? y + 16 : y - h - 10) + 'px';
  }
  function hideTip() { tip.hidden = true; }
  document.addEventListener('mousemove', function (e) {
    var host = e.target.closest && e.target.closest('[data-tip]');
    if (host) showTip(host.dataset.tip, e.clientX, e.clientY);
    else if (!e.target.closest('.chart')) hideTip();
  });

  // ---- chart pieces --------------------------------------------------------

  function niceMax(value) {
    if (value <= 4) return 4;
    var pow = Math.pow(10, Math.floor(Math.log10(value)));
    var steps = [1, 2, 4, 5, 8, 10];
    for (var i = 0; i < steps.length; i++) if (steps[i] * pow >= value) return steps[i] * pow;
    return 10 * pow;
  }

  // One series over time: 2px line, 10% wash, crosshair + tooltip on hover.
  function lineChart(host, points, key, unit) {
    host.textContent = '';
    if (!points.length) { host.appendChild(el('div', { class: 'empty', text: 'No data in this range' })); return; }
    var W = Math.max(260, host.clientWidth), H = 190;
    var m = { l: 38, r: 14, t: 10, b: 24 };
    var max = niceMax(Math.max.apply(null, points.map(function (p) { return p[key]; })));
    var n = points.length;
    var x = function (i) { return n === 1 ? (m.l + W - m.r) / 2 : m.l + i * (W - m.l - m.r) / (n - 1); };
    var y = function (v) { return m.t + (H - m.t - m.b) * (1 - v / max); };
    var root = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, height: H, role: 'img' });

    [0, max / 2, max].forEach(function (tick) {
      root.appendChild(svg('line', { class: tick === 0 ? 'base' : 'grid', x1: m.l, x2: W - m.r, y1: y(tick), y2: y(tick) }));
      root.appendChild(svg('text', { x: m.l - 8, y: y(tick) + 4, 'text-anchor': 'end', text: fmt(tick) }));
    });

    var slots = Math.max(2, Math.min(n, Math.floor((W - m.l - m.r) / 80)));
    var seen = {};
    for (var s = 0; s < slots; s++) {
      var i = slots === 1 ? 0 : Math.round(s * (n - 1) / (slots - 1));
      if (seen[i]) continue;
      seen[i] = true;
      var label = points[i].label.length === 10 ? points[i].label.slice(5) : points[i].label;
      root.appendChild(svg('text', {
        x: x(i), y: H - 6, text: label,
        'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'
      }));
    }

    var path = points.map(function (p, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p[key]).toFixed(1); }).join(' ');
    root.appendChild(svg('path', { class: 'area', d: path + ' L' + x(n - 1).toFixed(1) + ' ' + y(0) + ' L' + x(0).toFixed(1) + ' ' + y(0) + ' Z' }));
    root.appendChild(svg('path', { class: 'line', d: path }));

    var cross = svg('line', { class: 'cross', y1: m.t, y2: y(0), visibility: 'hidden' });
    var dot = svg('circle', { class: 'dot', r: 5, visibility: 'hidden' });
    root.appendChild(cross);
    root.appendChild(dot);
    var hit = svg('rect', { x: m.l - 6, y: 0, width: W - m.l - m.r + 12, height: H, fill: 'transparent' });
    hit.addEventListener('mousemove', function (e) {
      var box = root.getBoundingClientRect();
      var px = (e.clientX - box.left) * W / box.width;
      var i = n === 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round((px - m.l) * (n - 1) / (W - m.l - m.r))));
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(points[i][key])); dot.setAttribute('visibility', 'visible');
      showTip(points[i].label + ' · ' + fmt(points[i][key]) + ' ' + unit, e.clientX, e.clientY);
    });
    hit.addEventListener('mouseleave', function () {
      cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); hideTip();
    });
    root.appendChild(hit);
    host.appendChild(root);
  }

  // Visitors per minute over the last 30 minutes, oldest on the left.
  function minuteColumns(host, perMinute) {
    host.textContent = '';
    var W = Math.max(220, host.clientWidth), H = 96;
    var m = { l: 4, r: 4, t: 8, b: 20 };
    var n = perMinute.length;
    var max = Math.max(1, Math.max.apply(null, perMinute));
    var slot = (W - m.l - m.r) / n;
    var width = Math.min(24, slot - 2);
    var root = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, height: H, role: 'img' });
    root.appendChild(svg('line', { class: 'base', x1: m.l, x2: W - m.r, y1: H - m.b, y2: H - m.b }));
    perMinute.forEach(function (value, minutesAgo) {
      var cx = m.l + (n - 1 - minutesAgo + 0.5) * slot;
      var h = value ? Math.max(4, (H - m.t - m.b) * value / max) : 2;
      var top = H - m.b - h;
      var r = Math.min(4, width / 2, h);
      var d = 'M' + (cx - width / 2) + ' ' + (H - m.b) + ' V' + (top + r) +
        ' Q' + (cx - width / 2) + ' ' + top + ' ' + (cx - width / 2 + r) + ' ' + top +
        ' H' + (cx + width / 2 - r) + ' Q' + (cx + width / 2) + ' ' + top + ' ' + (cx + width / 2) + ' ' + (top + r) +
        ' V' + (H - m.b) + ' Z';
      root.appendChild(svg('path', { class: value ? 'col' : 'col-zero', d: d }));
      var hit = svg('rect', { x: cx - slot / 2, y: 0, width: slot, height: H - m.b, fill: 'transparent' });
      var text = (minutesAgo === 0 ? 'this minute' : minutesAgo + ' min ago') + ' · ' + fmt(value) + ' visitors';
      hit.addEventListener('mousemove', function (e) { showTip(text, e.clientX, e.clientY); });
      hit.addEventListener('mouseleave', hideTip);
      root.appendChild(hit);
    });
    root.appendChild(svg('text', { x: m.l, y: H - 5, 'text-anchor': 'start', text: '30 min ago' }));
    root.appendChild(svg('text', { x: W - m.r, y: H - 5, 'text-anchor': 'end', text: 'now' }));
    host.appendChild(root);
  }

  // A ranked list of horizontal bars; rows: {label, sub, value, extra, tip}.
  function bars(host, rows, emptyText) {
    host.textContent = '';
    if (!rows.length) { host.appendChild(el('div', { class: 'empty', text: emptyText || 'No data in this range' })); return; }
    var max = Math.max.apply(null, rows.map(function (r) { return r.value; })) || 1;
    rows.forEach(function (r) {
      var label = el('div', { class: 'bar-label', text: r.label });
      if (r.sub) label.appendChild(el('span', { class: 'bar-sub', text: r.sub }));
      var value = el('span', { class: 'bar-value', text: fmt(r.value) });
      if (r.extra) value.appendChild(el('small', { text: ' ' + r.extra }));
      var fill = el('div', { class: 'bar-fill', style: 'flex: 0 0 calc(' + (r.value / max).toFixed(4) + ' * (100% - 96px))' });
      host.appendChild(el('div', { class: 'bar-row', tip: r.tip || (r.label + ' · ' + fmt(r.value)) },
        [label, el('div', { class: 'bar-track' }, [fill, value])]));
    });
  }

  function miniList(host, rows, emptyText) {
    host.textContent = '';
    if (!rows.length) { host.appendChild(el('div', { class: 'empty', text: emptyText })); return; }
    rows.slice(0, 5).forEach(function (r) {
      host.appendChild(el('div', { class: 'mini-row', tip: r.label + ' · ' + fmt(r.value) },
        [el('span', { text: r.label }), el('span', { text: fmt(r.value) })]));
    });
  }

  // World map coloured by visitors: one hue, log scale, grey = no visitors.
  var world = null;
  var worldAsked = false;
  function drawMap(rows) {
    var host = $('map');
    if (!world) {
      if (!worldAsked) {
        worldAsked = true;
        fetch('/static/world.json').then(function (r) { return r.json(); }).then(function (data) {
          world = data;
          if (lastStats) drawMap(lastStats.country_map);
        }).catch(function () { host.textContent = ''; });
      }
      return;
    }
    host.textContent = '';
    var byCode = {};
    var max = 1;
    rows.forEach(function (r) { byCode[r.code] = r; if (r.value > max) max = r.value; });
    var shade = function (value) {
      var t = max === 1 ? 1 : Math.log(value) / Math.log(max);
      return 'color-mix(in oklab, var(--seq-high) ' + (100 * t).toFixed(1) + '%, var(--seq-low))';
    };
    var root = svg('svg', { viewBox: '0 0 ' + world.width + ' ' + world.height, role: 'img' });
    var onMap = {};
    world.countries.forEach(function (c) {
      var row = c.code && byCode[c.code];
      if (row) onMap[c.code] = true;
      var shape = svg('path', { class: 'land', d: c.d, fill: row ? shade(row.value) : 'var(--map-empty)' });
      shape.dataset.tip = row ? row.label + ' · ' + fmt(row.value) + ' visitors' : c.name + ' · no visitors';
      root.appendChild(shape);
    });
    Object.keys(world.points).forEach(function (code) {
      var row = byCode[code];
      if (!row) return;
      onMap[code] = true;
      var dot = svg('circle', { class: 'place', cx: world.points[code][0], cy: world.points[code][1], r: 6, fill: shade(row.value) });
      dot.dataset.tip = row.label + ' · ' + fmt(row.value) + ' visitors';
      root.appendChild(dot);
    });
    host.appendChild(root);

    var legend = $('map-legend');
    legend.textContent = '';
    legend.appendChild(el('span', { text: '1 visitor' }));
    legend.appendChild(el('span', { class: 'ramp' }));
    legend.appendChild(el('span', { text: fmt(max) }));
    legend.appendChild(el('span', { class: 'none' }));
    legend.appendChild(el('span', { text: 'none' }));
    var missing = rows.filter(function (r) { return !onMap[r.code] && r.label !== '(not set)'; });
    if (missing.length) {
      legend.appendChild(el('span', { text: '· not on the map: ' + missing.map(function (r) { return r.label + ' ' + fmt(r.value); }).join(', ') }));
    }
  }

  // ---- sections ------------------------------------------------------------

  function sourceLabel(row) {
    if (row.source === '(direct)') return { label: 'Direct', sub: '' };
    if (row.source === '(not set)') return { label: 'Unknown', sub: '' };
    if (row.medium === 'organic') return { label: row.source, sub: 'search' };
    if (row.medium === 'referral') return { label: row.source, sub: 'link' };
    return { label: row.source, sub: row.medium === '(not set)' ? '' : row.medium };
  }

  function drawRealtime(data) {
    $('live-users').textContent = fmt(data.active_users);
    $('live-events').textContent = fmt(data.page_views) + ' page views · ' + fmt(data.outbound_clicks) + ' outbound clicks';
    minuteColumns($('live-minutes'), data.per_minute);
    miniList($('live-countries'), data.countries, 'Nobody right now');
    miniList($('live-pages'), data.pages, 'Nobody right now');
  }

  function drawOutbound(data) {
    var host = $('outbound');
    host.textContent = '';
    $('outbound-count').textContent = data.outbound_total ? fmt(data.outbound_total) + ' in total' : '';
    $('outbound-note').textContent = 'Clicks on links that leave the site. From ' + data.outbound_cutover +
      ' on they carry the link text; earlier ones come from GA\'s own click event and have the address only. ' +
      'Today\'s clicks take a few hours to appear here; "Right now" above shows their count at once.';
    if (!data.outbound.length) { host.appendChild(el('div', { class: 'empty', text: 'No outbound clicks in this range' })); return; }
    var rows = outboundExpanded ? data.outbound : data.outbound.slice(0, OUTBOUND_FIRST);
    var max = data.outbound[0].value || 1;
    var body = el('tbody');
    rows.forEach(function (r) {
      var link = el('td', { class: 'link' });
      if (r.text) link.appendChild(el('b', { text: r.text }));
      link.appendChild(el('a', { href: r.url, target: '_blank', rel: 'noopener noreferrer', text: r.url.replace(/^https?:\/\//, '') }));
      var fill = el('div', { class: 'bar-fill', style: 'flex: 0 0 calc(' + (r.value / max).toFixed(4) + ' * (100% - 44px))' });
      body.appendChild(el('tr', { tip: r.page + ' → ' + r.url + ' · ' + fmt(r.value) }, [
        el('td', { class: 'page', text: r.page }), link,
        el('td', { class: 'n' }, [el('div', { class: 'bar-track' }, [fill, el('span', { class: 'bar-value', text: fmt(r.value) })])])
      ]));
    });
    var head = el('thead', {}, [el('tr', {}, [el('th', { text: 'Page' }), el('th', { text: 'Link clicked' }), el('th', { text: 'Clicks' })])]);
    host.appendChild(el('div', { class: 'scroll' }, [el('table', {}, [head, body])]));
    if (data.outbound.length > OUTBOUND_FIRST) {
      var more = el('button', { class: 'more', text: outboundExpanded ? 'Show the top ' + OUTBOUND_FIRST : 'Show all ' + data.outbound.length });
      more.addEventListener('click', function () { outboundExpanded = !outboundExpanded; drawOutbound(data); });
      host.appendChild(more);
    }
  }

  function drawDevices(data) {
    var host = $('devices');
    host.textContent = '';
    var total = data.devices.reduce(function (sum, d) { return sum + d.value; }, 0);
    if (!total) { host.appendChild(el('div', { class: 'empty', text: 'No data in this range' })); return; }
    var seg = el('div', { class: 'seg' });
    var legend = el('div', { class: 'legend' });
    data.devices.slice(0, 3).forEach(function (d, i) {
      var name = DEVICE_NAMES[d.label] || d.label;
      var share = Math.round(100 * d.value / total) + '%';
      var text = name + ' · ' + fmt(d.value) + ' visitors · ' + share;
      seg.appendChild(el('div', { style: 'flex: ' + d.value + ' 0 0; background: ' + DEVICE_COLORS[i], tip: text }));
      legend.appendChild(el('span', { tip: text }, [
        el('span', { class: 'sw', style: 'background: ' + DEVICE_COLORS[i] }),
        document.createTextNode(name + ' ' + fmt(d.value)), el('small', { text: share })
      ]));
    });
    host.appendChild(seg);
    host.appendChild(legend);
  }

  function drawStats(data) {
    var h = data.headline;
    [['t-today', h.today], ['t-7', h.last7], ['t-30', h.last30]].forEach(function (pair) {
      $(pair[0]).textContent = fmt(pair[1].visitors);
      $(pair[0] + '-v').textContent = fmt(pair[1].views) + ' page views';
    });
    $('t-range-label').textContent = data.range.key === 'all' ? 'All, since ' + data.range.start.slice(0, 7) : 'Selected range';
    $('t-range').textContent = fmt(data.totals.visitors);
    $('t-range-v').textContent = fmt(data.totals.views) + ' page views';

    var per = data.series.unit === 'month' ? 'month' : 'day';
    $('series-visitors-title').textContent = 'Visitors per ' + per;
    $('series-views-title').textContent = 'Page views per ' + per;
    lineChart($('series-visitors'), data.series.points, 'visitors', 'visitors');
    lineChart($('series-views'), data.series.points, 'views', 'page views');

    drawMap(data.country_map);
    $('country-count').textContent = data.country_count + ' in total';
    bars($('countries'), data.countries.map(function (r) {
      return { label: r.label === '(not set)' ? 'Unknown' : r.label, value: r.value, tip: r.label + ' · ' + fmt(r.value) + ' visitors' };
    }));
    bars($('cities'), data.cities.map(function (r) {
      var unknown = r.label === '(not set)';
      return { label: unknown ? 'Unknown city' : r.label, sub: r.country, value: r.value,
        tip: (unknown ? 'Unknown city' : r.label) + ', ' + r.country + ' · ' + fmt(r.value) + ' visitors' };
    }));
    bars($('pages'), data.pages.map(function (r) {
      return { label: r.label, value: r.value, extra: '(' + fmt(r.visitors) + ')',
        tip: r.label + ' · ' + fmt(r.value) + ' page views · ' + fmt(r.visitors) + ' visitors' };
    }));
    bars($('sources'), data.sources.map(function (r) {
      var name = sourceLabel(r);
      return { label: name.label, sub: name.sub, value: r.value, tip: r.source + ' / ' + r.medium + ' · ' + fmt(r.value) + ' visits' };
    }));
    drawOutbound(data);
    drawDevices(data);
  }

  // ---- loading ---------------------------------------------------------------

  function load(url) {
    return fetch(url, { cache: 'no-store' }).then(function (resp) {
            return resp.json().then(function (data) {
        if (data.error) throw new Error(data.error);
        return data;
      });
    });
  }

  function fail(err) {
    $('error').textContent = 'Could not load: ' + err.message;
    $('error').hidden = false;
  }

  function stamp(data) {
    $('updated').textContent = 'updated ' + data.fetched_at.slice(11, 16) + ' (' + data.timezone + ')';
    if (data.site) $('site').textContent = data.site;
  }

  function loadStats() {
    var asked = range;
    $('updated').textContent = 'loading…';
    return load('/api/stats?range=' + asked).then(function (data) {
      if (asked !== range) return;
      $('error').hidden = true;
      lastStats = data;
      drawStats(data);
      stamp(data);
    }).catch(fail);
  }

  function loadRealtime() {
    return load('/api/realtime').then(function (data) {
      lastRealtime = data;
      drawRealtime(data);
    }).catch(fail);
  }

  $('ranges').addEventListener('click', function (e) {
    var button = e.target.closest('button[data-range]');
    if (!button || button.dataset.range === range) return;
    range = button.dataset.range;
    outboundExpanded = false;
    Array.prototype.forEach.call($('ranges').children, function (b) { b.classList.toggle('on', b === button); });
    loadStats();
  });

  var resizing;
  window.addEventListener('resize', function () {
    clearTimeout(resizing);
    resizing = setTimeout(function () {
      if (lastStats) drawStats(lastStats);
      if (lastRealtime) drawRealtime(lastRealtime);
    }, 150);
  });

  loadRealtime();
  loadStats();
  setInterval(loadRealtime, REALTIME_EVERY);
  setInterval(loadStats, STATS_EVERY);
})();
