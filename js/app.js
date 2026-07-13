/*
 * FlexSQL Workbench — UI controller
 * Wires the editor, parser, DAG view, scaling inputs and the generate/download flow.
 */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const els = {
    ddl: $('ddl-input'),
    parse: $('btn-parse'),
    sample: $('btn-sample'),
    clear: $('btn-clear'),
    generate: $('btn-generate'),
    download: $('btn-download'),
    errors: $('errors'),
    dagOrder: $('dag-order'),
    tablesList: $('tables-list'),
    previewList: $('preview-list'),
    previewEmpty: $('preview-empty'),
    progress: $('progress-fill'),
    status: $('status-text'),
    seed: $('seed-input'),
    format: $('format-select'),
    batch: $('batch-select'),
    divider: $('divider'),
    paneLeft: $('pane-left'),
  };

  const SAMPLE_DDL = `-- FlexSQL Workbench sample schema
-- customers -> orders -> order_items / invoices, orders -> products

CREATE TABLE customers (
    id INT PRIMARY KEY AUTO_INCREMENT,
    first_name VARCHAR(50) NOT NULL,
    last_name VARCHAR(50) NOT NULL,
    email VARCHAR(120) NOT NULL UNIQUE,
    phone VARCHAR(24),
    city VARCHAR(60),
    country VARCHAR(60),
    created_at TIMESTAMP NOT NULL
);

CREATE TABLE products (
    id INT PRIMARY KEY AUTO_INCREMENT,
    name VARCHAR(80) NOT NULL,
    sku VARCHAR(16) NOT NULL UNIQUE,
    price DECIMAL(10,2) NOT NULL,
    stock_quantity INT NOT NULL,
    status ENUM('active','discontinued','backorder') NOT NULL,
    created_at TIMESTAMP NOT NULL
);

CREATE TABLE orders (
    id INT PRIMARY KEY AUTO_INCREMENT,
    customer_id INT NOT NULL,
    status VARCHAR(20) NOT NULL,
    total_amount DECIMAL(12,2) NOT NULL,
    ordered_at DATETIME NOT NULL,
    FOREIGN KEY (customer_id) REFERENCES customers(id)
);

CREATE TABLE order_items (
    id INT PRIMARY KEY AUTO_INCREMENT,
    order_id INT NOT NULL,
    product_id INT NOT NULL,
    quantity INT NOT NULL,
    unit_price DECIMAL(10,2) NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(id),
    FOREIGN KEY (product_id) REFERENCES products(id)
);

CREATE TABLE invoices (
    id INT PRIMARY KEY AUTO_INCREMENT,
    order_id INT NOT NULL,
    customer_id INT NOT NULL,
    amount DECIMAL(12,2) NOT NULL,
    is_paid BOOLEAN NOT NULL,
    issued_at DATETIME NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(id),
    FOREIGN KEY (customer_id) REFERENCES customers(id)
);
`;

  const state = {
    parsed: null,       /* { tables, errors } */
    sorted: null,       /* { order, edges, cycle } */
    rowCounts: {},      /* tableName -> count, survives re-parses */
    lastZipUrl: null,
    lastZipName: null,
    generating: false,
  };

  /* ------------------------------------------------------------------ */
  /* Parsing & schema rendering                                          */
  /* ------------------------------------------------------------------ */

  function parseNow() {
    state.parsed = FlexSQL.lexer.parse(els.ddl.value);
    state.sorted = FlexSQL.dag.topoSort(state.parsed.tables);
    renderErrors();
    renderDagOrder();
    renderTables();
    const n = state.parsed.tables.length;
    if (n) setStatus('Parsed ' + n + ' table' + (n > 1 ? 's' : '') + ', ' +
      state.sorted.edges.length + ' foreign-key edge' + (state.sorted.edges.length === 1 ? '' : 's') + '.');
  }

  function renderErrors() {
    const errs = state.parsed.errors.slice();
    if (state.sorted.cycle) {
      errs.unshift('Circular foreign-key dependency detected between: ' +
        state.sorted.cycle.join(', ') + '. Generation is blocked until the cycle is removed.');
    }
    els.errors.hidden = errs.length === 0;
    els.errors.textContent = errs.map((e) => '• ' + e).join('\n');
  }

  function renderDagOrder() {
    els.dagOrder.innerHTML = '';
    if (!state.sorted.order.length) return;
    const label = document.createElement('span');
    label.className = 'dag-label';
    label.textContent = 'Dependency resolution order (parents first)';
    els.dagOrder.appendChild(label);
    state.sorted.order.forEach((t, i) => {
      if (i > 0) {
        const arrow = document.createElement('span');
        arrow.className = 'arrow';
        arrow.textContent = '→';
        els.dagOrder.appendChild(arrow);
      }
      const pill = document.createElement('span');
      pill.className = 'pill';
      pill.textContent = t.name;
      els.dagOrder.appendChild(pill);
    });
  }

  function badge(text, cls) {
    const b = document.createElement('span');
    b.className = 'badge ' + cls;
    b.textContent = text;
    return b;
  }

  function renderTables() {
    els.tablesList.innerHTML = '';
    for (const t of state.sorted.order) {
      const card = document.createElement('div');
      card.className = 'table-card';

      const head = document.createElement('div');
      head.className = 'table-card-head';
      const name = document.createElement('span');
      name.className = 'table-name';
      name.textContent = t.name;
      head.appendChild(name);

      const wrap = document.createElement('span');
      wrap.className = 'row-count-wrap';
      wrap.append('rows ');
      const input = document.createElement('input');
      input.type = 'number';
      input.className = 'row-count';
      input.min = '1';
      input.max = '1000000';
      input.value = state.rowCounts[t.name] || 1000;
      input.addEventListener('change', () => {
        state.rowCounts[t.name] = Math.max(1, Math.min(1000000, parseInt(input.value, 10) || 1));
        input.value = state.rowCounts[t.name];
      });
      wrap.appendChild(input);
      head.appendChild(wrap);
      card.appendChild(head);

      for (const c of t.columns) {
        const row = document.createElement('div');
        row.className = 'col-row';
        const cn = document.createElement('span');
        cn.className = 'col-name';
        cn.textContent = c.name;
        const ct = document.createElement('span');
        ct.className = 'col-type';
        ct.textContent = c.type +
          (c.enumValues ? '(' + c.enumValues.join(',') + ')' :
            c.length != null ? '(' + c.length + (c.precision != null ? ',' + c.precision : '') + ')' : '');
        row.append(cn, ct);
        if (c.primaryKey) row.appendChild(badge('PK', 'pk'));
        if (c.fk) row.appendChild(badge('FK', 'fk'));
        if (c.unique) row.appendChild(badge('UNIQ', 'uq'));
        if (c.notNull && !c.primaryKey) row.appendChild(badge('NN', 'nn'));
        if (c.fk) {
          const target = document.createElement('span');
          target.className = 'fk-target';
          target.textContent = '→ ' + c.fk.table + '.' + c.fk.column;
          row.appendChild(target);
        }
        card.appendChild(row);
      }
      els.tablesList.appendChild(card);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Generation & download                                               */
  /* ------------------------------------------------------------------ */

  function setStatus(msg) { els.status.textContent = msg; }
  function setProgress(pct) { els.progress.style.width = pct + '%'; }

  function formatBytes(n) {
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }

  async function generate() {
    if (state.generating) return;
    parseNow();
    if (!state.parsed.tables.length) {
      setStatus('Nothing to generate — paste some CREATE TABLE statements first.');
      return;
    }
    if (state.sorted.cycle) {
      setStatus('Cannot generate: circular dependency between ' + state.sorted.cycle.join(', ') + '.');
      return;
    }

    const format = els.format.value;
    const plan = {
      tables: state.sorted.order.map((t) => ({
        schema: t,
        rowCount: state.rowCounts[t.name] || 1000,
      })),
      format: format,
      batchSize: parseInt(els.batch.value, 10),
      seed: els.seed.value || 'flexsql',
    };

    state.generating = true;
    els.generate.disabled = true;
    els.download.hidden = true;
    setProgress(0);
    const started = performance.now();

    try {
      const { results, warnings } = await FlexSQL.engine.run(plan, (p) => {
        setProgress(Math.round((p.doneRows / p.totalRows) * 92));
        setStatus('Seeding ' + p.table + ' — ' +
          p.tableDone.toLocaleString('en-US') + ' / ' + p.tableTotal.toLocaleString('en-US') +
          ' rows (' + p.doneRows.toLocaleString('en-US') + ' of ' +
          p.totalRows.toLocaleString('en-US') + ' total)');
      });

      setStatus('Packaging ZIP bundle…');
      setProgress(96);
      await new Promise((r) => setTimeout(r, 0));

      const ext = format === 'csv' ? 'csv' : 'sql';
      const files = results.map((r, i) => ({
        name: String(i + 1).padStart(2, '0') + '_' + r.name + '.' + ext,
        data: FlexSQL.zip.encodeChunks(r.chunks),
      }));
      const blob = FlexSQL.zip.makeZip(files);

      if (state.lastZipUrl) URL.revokeObjectURL(state.lastZipUrl);
      state.lastZipUrl = URL.createObjectURL(blob);
      state.lastZipName = 'flexsql_mockdata_' + ext + '.zip';
      triggerDownload();
      els.download.hidden = false;

      renderPreview(results, format);
      setProgress(100);
      const secs = ((performance.now() - started) / 1000).toFixed(1);
      const totalRows = results.reduce((s, r) => s + r.rowCount, 0);
      let msg = 'Done — ' + totalRows.toLocaleString('en-US') + ' rows across ' +
        results.length + ' tables (' + formatBytes(blob.size) + ') in ' + secs + 's.';
      if (warnings.length) msg += ' ⚠ ' + warnings.join(' ');
      setStatus(msg);
    } catch (err) {
      console.error(err);
      setStatus('Generation failed: ' + err.message);
      setProgress(0);
    } finally {
      state.generating = false;
      els.generate.disabled = false;
    }
  }

  function triggerDownload() {
    const a = document.createElement('a');
    a.href = state.lastZipUrl;
    a.download = state.lastZipName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function renderPreview(results, format) {
    els.previewEmpty.hidden = true;
    els.previewList.innerHTML = '';
    for (const r of results) {
      const block = document.createElement('div');
      block.className = 'preview-block';
      const h = document.createElement('h3');
      h.textContent = r.name + ' — first ' + r.preview.length + ' of ' +
        r.rowCount.toLocaleString('en-US') + ' rows';
      const pre = document.createElement('pre');
      pre.textContent = format === 'csv'
        ? FlexSQL.writer.csvHeader(r.columnNames) + FlexSQL.writer.csvRows(r.columnNames, r.preview)
        : FlexSQL.writer.sqlInsertBatch(r.name, r.columnNames, r.preview);
      block.append(h, pre);
      els.previewList.appendChild(block);
    }
    switchTab('preview');
  }

  /* ------------------------------------------------------------------ */
  /* Tabs, divider, events                                               */
  /* ------------------------------------------------------------------ */

  function switchTab(tab) {
    document.querySelectorAll('.tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    $('panel-schema').hidden = tab !== 'schema';
    $('panel-preview').hidden = tab !== 'preview';
  }

  document.querySelectorAll('.tab').forEach((b) => {
    b.addEventListener('click', () => switchTab(b.dataset.tab));
  });

  els.divider.addEventListener('mousedown', (e) => {
    e.preventDefault();
    els.divider.classList.add('dragging');
    const move = (ev) => {
      const pct = Math.min(75, Math.max(20, (ev.clientX / window.innerWidth) * 100));
      els.paneLeft.style.flexBasis = pct + '%';
    };
    const up = () => {
      els.divider.classList.remove('dragging');
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  });

  let debounceTimer = null;
  els.ddl.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(parseNow, 600);
  });

  els.parse.addEventListener('click', parseNow);
  els.generate.addEventListener('click', generate);
  els.download.addEventListener('click', triggerDownload);
  els.sample.addEventListener('click', () => { els.ddl.value = SAMPLE_DDL; parseNow(); });
  els.clear.addEventListener('click', () => {
    els.ddl.value = '';
    els.tablesList.innerHTML = '';
    els.dagOrder.innerHTML = '';
    els.errors.hidden = true;
    setStatus('Ready.');
  });

  /* Boot with the sample schema so the app demos itself. */
  els.ddl.value = SAMPLE_DDL;
  parseNow();
})();
