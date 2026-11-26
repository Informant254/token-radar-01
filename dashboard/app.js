(function () {
  'use strict';
  var data = window.RADAR;
  var root = document.getElementById('app');
  if (!data || !root) return;

  var state = { query: '', category: 'all', sort: 'value', tab: 'pre-token', selected: null };
  var currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

  function node(tag, className, text) {
    var item = document.createElement(tag);
    if (className) item.className = className;
    if (text !== undefined) item.textContent = text;
    return item;
  }
  function button(label, className, action) {
    var item = node('button', className, label);
    item.type = 'button';
    if (action) item.addEventListener('click', action);
    return item;
  }
  function compactMoney(amount) {
    if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
    if (amount >= 1e12) return '$' + (amount / 1e12).toFixed(2) + 'T';
    if (amount >= 1e9) return '$' + (amount / 1e9).toFixed(2) + 'B';
    if (amount >= 1e6) return '$' + (amount / 1e6).toFixed(1) + 'M';
    if (amount >= 1e3) return '$' + Math.round(amount / 1e3) + 'K';
    return currency.format(amount);
  }
  function percent(value) {
    if (value === null || value === undefined) return 'n/a';
    return (value > 0 ? '+' : '') + value.toFixed(1) + '%';
  }
  function age(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + ' years';
    return days + ' days';
  }
  function queryFromHash() {
    var params = new URLSearchParams(location.hash.slice(1));
    var query = new URLSearchParams(location.search);
    state.query = params.get('q') || query.get('q') || '';
    state.category = params.get('category') || query.get('category') || 'all';
    state.selected = params.get('p') || query.get('p');
  }
  function setHash() {
    var params = new URLSearchParams();
    if (state.query) params.set('q', state.query);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.selected) params.set('p', state.selected);
    location.hash = params.toString();
  }
  function matches(list) {
    var query = state.query.trim().toLowerCase();
    var result = list.filter(function (row) {
      if (state.category !== 'all' && row.category !== state.category) return false;
      if (!query) return true;
      return [row.name, row.slug, row.category, (row.chains || []).join(' ')].join(' ').toLowerCase().includes(query);
    });
    result.sort(function (a, b) {
      if (state.sort === 'growth') {
        var growthA = a.change_7d === null ? -Infinity : a.change_7d;
        var growthB = b.change_7d === null ? -Infinity : b.change_7d;
        return growthB - growthA;
      }
      if (state.sort === 'tvl') return b.tvl_usd - a.tvl_usd;
      return b.implied_value_usd - a.implied_value_usd;
    });
    return result;
  }

  function header() {
    var headerNode = node('header', 'masthead');
    var brand = node('div', 'identity');
    brand.append(node('span', 'logo', 'R'));
    var mark = node('div', 'wordmark', 'TOKEN RADAR');
    mark.appendChild(node('small', '', 'A data-led launch watchlist'));
    brand.appendChild(mark);
    headerNode.append(brand, node('div', 'snapshot-chip', 'Frozen snapshot · ' + data.as_of));
    return headerNode;
  }
  function hero() {
    var section = node('section', 'hero');
    var copy = node('div');
    copy.appendChild(node('p', 'eyebrow', 'Protocol intelligence / ' + data.as_of));
    copy.appendChild(node('h1', '', 'Find the signal before the ticker.'));
    var intro = node('p', 'hero-copy');
    intro.textContent = 'A ranked look at protocols whose snapshot records no token. ' +
      'Value estimates use observable market-cap-to-TVL comparables, recent TVL movement and protocol age — not a prediction that any token will launch.';
    copy.appendChild(intro);

    var panel = node('aside', 'hero-side');
    panel.appendChild(node('h2', '', 'How the estimate is built'));
    var equations = node('div', 'model-equation');
    [
      ['Comparable ratio', 'category median → market-wide prior'],
      ['Growth signal', '7d TVL change · damped 0.25×'],
      ['No-token duration', 'age discount · 0.72–1.00×'],
      ['Implied value', 'TVL × ratio × both factors'],
    ].forEach(function (pair) {
      var line = node('div', 'equation-row');
      line.append(node('span', '', pair[0]), node('b', '', pair[1]));
      equations.appendChild(line);
    });
    panel.appendChild(equations);
    panel.appendChild(node('p', 'model-foot', 'Peer ratios are medians, shrunk toward the global median when a category has few live-token comparables. Estimates are scenario values, not expected returns.'));
    section.append(copy, panel);
    return section;
  }
  function metrics() {
    var section = node('section', 'metrics');
    [
      ['Watchlist covered', data.watchlist_size + ' / ' + data.watchlist_size, '100%'],
      ['Pre-token ranked', String(data.board_size), 'protocols'],
      ['Below-floor finds', String(data.early_size), 'additional'],
      ['Live-token peers', String(data.live_size), 'benchmarks'],
    ].forEach(function (item) {
      var card = node('div', 'metric');
      card.appendChild(node('span', 'metric-label', item[0]));
      var value = node('strong', 'metric-value', item[1] + ' ');
      value.appendChild(node('em', '', item[2]));
      card.appendChild(value);
      section.appendChild(card);
    });
    return section;
  }
  function selectControl(label, id, options, selected, change) {
    var wrap = node('div', 'control');
    wrap.appendChild(node('label', '', label));
    var select = node('select');
    select.id = id;
    options.forEach(function (option) {
      var opt = node('option', '', option.label);
      opt.value = option.value;
      opt.selected = option.value === selected;
      select.appendChild(opt);
    });
    select.addEventListener('change', function () { change(select.value); render(); });
    wrap.appendChild(select);
    return wrap;
  }
  function controls() {
    var bar = node('div', 'toolbar');
    var search = node('div', 'control');
    search.appendChild(node('label', '', 'Search the universe'));
    var input = node('input');
    input.type = 'search';
    input.placeholder = 'Name, category or chain';
    input.value = state.query;
    input.setAttribute('aria-label', 'Search protocols');
    input.addEventListener('input', function () { state.query = input.value; setHash(); render(); document.getElementById('search').focus(); });
    input.id = 'search';
    search.appendChild(input);
    bar.appendChild(search);

    var categories = Array.from(new Set(data.rows.map(function (row) { return row.category || 'Other'; }))).sort();
    bar.appendChild(selectControl('Category', 'category', [{ value: 'all', label: 'All categories' }].concat(categories.map(function (category) {
      return { value: category, label: category };
    })), state.category, function (value) { state.category = value; setHash(); }));
    bar.appendChild(selectControl('Rank by', 'sort', [
      { value: 'value', label: 'Implied value' },
      { value: 'growth', label: '7-day TVL change' },
      { value: 'tvl', label: 'Total value locked' },
    ], state.sort, function (value) { state.sort = value; }));

    var tabs = node('div', 'tabs');
    var pre = button('Pre-token', 'tab', function () { state.tab = 'pre-token'; render(); });
    pre.setAttribute('aria-pressed', String(state.tab === 'pre-token'));
    var live = button('Live comps', 'tab', function () { state.tab = 'live'; render(); });
    live.setAttribute('aria-pressed', String(state.tab === 'live'));
    tabs.append(pre, live);
    bar.appendChild(tabs);
    return bar;
  }
  function openDetail(slug) {
    state.selected = slug;
    setHash();
    var row = data.rows.find(function (item) { return item.slug === slug; });
    if (!row) return;
    var dialog = node('dialog', 'detail');
    dialog.setAttribute('aria-labelledby', 'detail-title');
    var head = node('div', 'detail-head');
    var title = node('div');
    title.appendChild(node('span', 'detail-label', 'Rank #' + row.rank + ' · records no token'));
    var h = node('h2', '', row.name);
    h.id = 'detail-title';
    title.appendChild(h);
    title.appendChild(node('p', 'detail-sub', (row.category || 'Uncategorized') + ' · ' + ((row.chains || []).join(', ') || 'chain unreported')));
    head.append(title, button('×', 'close-button', function () { dialog.close(); dialog.remove(); state.selected = null; setHash(); }));
    dialog.appendChild(head);

    var value = node('div', 'detail-value');
    value.append(node('strong', '', compactMoney(row.implied_value_usd)), node('span', '', 'implied launch value proxy'));
    dialog.appendChild(value);
    var stats = node('div', 'detail-grid');
    [
      ['Protocol TVL', compactMoney(row.tvl_usd)],
      ['7d change', percent(row.change_7d)],
      ['Tracked age', age(row.age_days)],
      ['Peer ratio', row.comparable_market_cap_to_tvl.toFixed(2) + '×'],
      ['Live comparables', String(row.comparable_count)],
      ['Age adjustment', row.age_factor.toFixed(2) + '×'],
    ].forEach(function (item) {
      var stat = node('div', 'detail-stat');
      stat.append(node('small', '', item[0]), node('b', '', item[1]));
      stats.appendChild(stat);
    });
    dialog.appendChild(stats);
    dialog.appendChild(node('p', 'caveat', 'This estimate describes a hypothetical valuation if a token existed. DefiLlama’s snapshot can miss tokens; verify independently and treat farming activity as risky.'));

    var section = node('section', 'detail-section');
    section.appendChild(node('h3', '', 'A cautious farming plan'));
    var steps = node('ol', 'steps');
    row.farm_steps.forEach(function (step) { steps.appendChild(node('li', '', step)); });
    section.appendChild(steps);
    dialog.appendChild(section);
    root.appendChild(dialog);
    dialog.showModal();
    dialog.addEventListener('close', function () {
      if (dialog.isConnected) dialog.remove();
      if (state.selected === slug) { state.selected = null; setHash(); }
    }, { once: true });
  }
  function boardTable() {
    var rows = matches(data.rows);
    var section = node('section');
    var heading = node('div', 'section-head');
    var title = node('div');
    title.append(node('span', 'section-kicker', 'The watchlist is a floor'), node('h2', '', state.tab === 'live' ? 'Tokens already in market' : 'Pre-token opportunity board'));
    title.appendChild(node('p', '', state.tab === 'live'
      ? 'Existing tokens stay separate; their market caps inform the peer model.'
      : 'Select a protocol for its estimate breakdown and a six-step, costed plan.'));
    heading.append(title, node('span', 'section-kicker', state.tab === 'live' ? data.live.length + ' comparables' : rows.length + ' protocols shown'));
    section.appendChild(heading);
    section.appendChild(controls());

    if (state.tab === 'live') {
      section.appendChild(node('p', 'live-note', 'Live-token peers are displayed separately from the launch watchlist. They anchor the valuation ratios by category; their market caps are observations, not forecasts.'));
      section.appendChild(renderTable(data.live, true));
      return section;
    }
    section.appendChild(renderTable(rows, false));
    section.appendChild(node('p', 'footnote', 'Higher value ranks first · ranks remain fixed when sorting · estimated network fees vary by chain · snapshot is frozen and may be incomplete.'));
    return section;
  }
  function renderTable(rows, live) {
    var shell = node('div', 'table-shell');
    var scroll = node('div', 'table-scroll');
    var table = node('table');
    table.appendChild(node('caption', '', live
      ? 'Observed token market capitalizations, shown as model comparables — not launch candidates.'
      : 'Select any row to inspect the model, snapshot facts and farm plan.'));
    var thead = node('thead');
    var tr = node('tr');
    (live ? ['#', 'Protocol / category', 'TVL', '7d', 'Market cap'] : ['#', 'Protocol / category', 'TVL', '7d', 'Age', 'Implied value', 'Status']).forEach(function (label) {
      var th = node('th', '', label);
      th.scope = 'col';
      tr.appendChild(th);
    });
    thead.appendChild(tr);
    table.appendChild(thead);

    var body = node('tbody');
    if (rows.length === 0) {
      var empty = node('tr');
      var cell = node('td', 'empty', 'No protocols match these filters.');
      cell.colSpan = live ? 5 : 7;
      empty.appendChild(cell);
      body.appendChild(empty);
    }
    var maxValue = rows.length ? Math.max.apply(null, rows.map(function (row) { return live ? row.mcap_usd || 0 : row.implied_value_usd; })) : 1;
    rows.forEach(function (row) {
      var line = node('tr');
      if (state.selected === row.slug) line.dataset.selected = 'true';
      var rank = live ? 'LIVE' : String(row.rank).padStart(2, '0');
      line.appendChild(node('td', 'rank', rank));
      var protocol = node('td');
      var open = button(row.name, 'protocol-button', function () { if (!live) openDetail(row.slug); });
      if (live) open.disabled = true;
      open.appendChild(node('span', 'protocol-meta', (row.category || 'Uncategorized') + ' · ' + ((row.chains || []).slice(0, 2).join(', ') || 'chain n/a')));
      protocol.appendChild(open);
      line.appendChild(protocol);
      line.appendChild(node('td', 'number', compactMoney(row.tvl_usd)));
      var change = node('td', 'number ' + (row.change_7d === null ? '' : row.change_7d >= 0 ? 'positive' : 'negative'), percent(row.change_7d));
      line.appendChild(change);
      if (!live) line.appendChild(node('td', 'number', age(row.age_days)));
      var valueCell = node('td', 'value-cell');
      var valueLine = node('div', 'value-line');
      var amount = live ? row.mcap_usd : row.implied_value_usd;
      var value = node('span', 'number', compactMoney(amount));
      var bar = node('span', 'value-bar');
      var fill = node('i');
      fill.style.width = Math.max(2, Math.round((amount || 0) / maxValue * 100)) + '%';
      bar.appendChild(fill);
      valueLine.append(bar, value);
      valueCell.appendChild(valueLine);
      line.appendChild(valueCell);
      if (!live) line.appendChild(node('td', '', 'records no token'));
      body.appendChild(line);
    });
    table.appendChild(body);
    scroll.appendChild(table);
    shell.appendChild(scroll);
    return shell;
  }
  function render() {
    root.replaceChildren();
    var page = node('main', 'page');
    page.id = 'main';
    page.append(header(), hero(), metrics(), boardTable());
    var footer = node('footer', 'footer');
    footer.append(node('span', '', 'Token Radar · scenario estimates from a frozen protocol snapshot'));
    footer.append(node('span', '', 'Coverage ' + data.watchlist_size + '/' + data.watchlist_size + ' · data date ' + data.as_of));
    page.appendChild(footer);
    root.appendChild(page);
    var selected = state.selected;
    if (selected && state.tab === 'pre-token') openDetail(selected);
  }
  queryFromHash();
  render();
}());
