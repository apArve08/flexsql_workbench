/*
 * FlexSQL Workbench — Node smoke test for the full pipeline.
 * Run: node test/smoke.js
 */
'use strict';

require('../js/zip.js');
require('../js/lexer.js');
require('../js/dag.js');
require('../js/factory.js');
require('../js/writer.js');
require('../js/engine.js');

const FlexSQL = globalThis.FlexSQL;
const assert = require('assert');

const DDL = `
-- sample
CREATE TABLE customers (
  id INT PRIMARY KEY AUTO_INCREMENT,
  first_name VARCHAR(50) NOT NULL,
  last_name VARCHAR(50) NOT NULL,
  email VARCHAR(120) NOT NULL UNIQUE,
  referred_by INT,
  created_at TIMESTAMP NOT NULL,
  FOREIGN KEY (referred_by) REFERENCES customers(id)
);

CREATE TABLE products (
  id INT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  status ENUM('active','discontinued') NOT NULL
);

CREATE TABLE orders (
  id INT PRIMARY KEY AUTO_INCREMENT,
  customer_id INT NOT NULL,
  total_amount DECIMAL(12,2) NOT NULL,
  ordered_at DATETIME NOT NULL,
  FOREIGN KEY (customer_id) REFERENCES customers(id)
);

CREATE TABLE order_items (
  id INT PRIMARY KEY AUTO_INCREMENT,
  order_id INT NOT NULL,
  product_id INT NOT NULL,
  quantity INT NOT NULL,
  CONSTRAINT fk_oi_order FOREIGN KEY (order_id) REFERENCES orders(id),
  FOREIGN KEY (product_id) REFERENCES products(id)
);
`;

async function main() {
  /* --- Lexer ---------------------------------------------------------- */
  const parsed = FlexSQL.lexer.parse(DDL);
  assert.strictEqual(parsed.errors.length, 0, 'no parse errors: ' + parsed.errors.join('; '));
  assert.strictEqual(parsed.tables.length, 4, 'four tables parsed');

  const customers = parsed.tables.find((t) => t.name === 'customers');
  assert.ok(customers.columns.find((c) => c.name === 'id').primaryKey, 'customers.id is PK');
  assert.ok(customers.columns.find((c) => c.name === 'email').unique, 'email is UNIQUE');
  assert.deepStrictEqual(
    customers.columns.find((c) => c.name === 'referred_by').fk,
    { table: 'customers', column: 'id' },
    'self-referencing FK resolved'
  );

  const products = parsed.tables.find((t) => t.name === 'products');
  assert.deepStrictEqual(
    products.columns.find((c) => c.name === 'status').enumValues,
    ['active', 'discontinued'],
    'enum values parsed'
  );
  assert.strictEqual(products.columns.find((c) => c.name === 'price').length, 10);
  assert.strictEqual(products.columns.find((c) => c.name === 'price').precision, 2);

  /* --- DAG ------------------------------------------------------------ */
  const sorted = FlexSQL.dag.topoSort(parsed.tables);
  assert.strictEqual(sorted.cycle, null, 'no cycle');
  const pos = (n) => sorted.order.findIndex((t) => t.name === n);
  assert.ok(pos('customers') < pos('orders'), 'customers before orders');
  assert.ok(pos('orders') < pos('order_items'), 'orders before order_items');
  assert.ok(pos('products') < pos('order_items'), 'products before order_items');

  /* Cycle detection */
  const cyc = FlexSQL.lexer.parse(`
    CREATE TABLE a (id INT PRIMARY KEY, b_id INT, FOREIGN KEY (b_id) REFERENCES b(id));
    CREATE TABLE b (id INT PRIMARY KEY, a_id INT, FOREIGN KEY (a_id) REFERENCES a(id));
  `);
  const cycSorted = FlexSQL.dag.topoSort(cyc.tables);
  assert.ok(cycSorted.cycle && cycSorted.cycle.length === 2, 'cycle detected');

  /* --- Engine (generator functions, batching, FK integrity) ----------- */
  const counts = { customers: 500, products: 120, orders: 2000, order_items: 5000 };
  const plan = {
    tables: sorted.order.map((t) => ({ schema: t, rowCount: counts[t.name] })),
    format: 'sql',
    batchSize: 250,
    seed: 'test-seed',
    referenceTime: Date.UTC(2026, 6, 11),
  };
  let progressCalls = 0;
  const { results, warnings } = await FlexSQL.engine.run(plan, () => progressCalls++);
  assert.strictEqual(warnings.length, 0, 'no warnings: ' + warnings.join('; '));
  assert.ok(progressCalls > 10, 'progress reported per batch');

  const byName = new Map(results.map((r) => [r.name, r]));
  for (const [name, n] of Object.entries(counts)) {
    assert.strictEqual(byName.get(name).rowCount, n, name + ' row count');
  }

  /* FK integrity: order preview rows must reference valid customer ids. */
  for (const row of byName.get('orders').preview) {
    assert.ok(row.customer_id >= 1 && row.customer_id <= counts.customers,
      'orders.customer_id within customers key range, got ' + row.customer_id);
  }
  for (const row of byName.get('order_items').preview) {
    assert.ok(row.product_id >= 1 && row.product_id <= counts.products, 'valid product_id');
    assert.ok(row.order_id >= 1 && row.order_id <= counts.orders, 'valid order_id');
  }

  /* Context-aware values */
  const c0 = byName.get('customers').preview[0];
  assert.ok(/^[a-z]+\.[a-z]+1@[\w.]+$/.test(c0.email), 'realistic unique email: ' + c0.email);
  assert.ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(c0.created_at), 'timestamp format');
  const cPrev = byName.get('customers').preview;
  for (let i = 1; i < cPrev.length; i++) {
    assert.ok(cPrev[i].created_at >= cPrev[i - 1].created_at,
      'created_at is sequential: ' + cPrev[i - 1].created_at + ' -> ' + cPrev[i].created_at);
  }
  for (const row of byName.get('products').preview) {
    assert.ok(['active', 'discontinued'].includes(row.status), 'enum respected');
  }

  /* SQL output well-formed */
  const sqlText = byName.get('customers').chunks.join('');
  assert.ok(sqlText.includes('INSERT INTO customers (id, first_name'), 'INSERT header present');
  const insertedRows = (sqlText.match(/^\(/gm) || []).length;
  assert.strictEqual(insertedRows, counts.customers, 'all customer rows serialized');

  /* Determinism: same seed -> identical output */
  const rerun = await FlexSQL.engine.run(plan, null);
  assert.strictEqual(rerun.results[0].chunks.join(''), results[0].chunks.join(''),
    'seeded runs are reproducible');

  /* --- CSV ------------------------------------------------------------ */
  const csvRun = await FlexSQL.engine.run(
    { tables: plan.tables, format: 'csv', batchSize: 500, seed: 'x' }, null);
  const csvText = csvRun.results.find((r) => r.name === 'customers').chunks.join('');
  const lines = csvText.trim().split('\n');
  assert.strictEqual(lines.length, counts.customers + 1, 'CSV = header + rows');
  assert.strictEqual(lines[0], 'id,first_name,last_name,email,referred_by,created_at');

  /* --- ZIP ------------------------------------------------------------ */
  const files = results.map((r, i) => ({
    name: (i + 1) + '_' + r.name + '.sql',
    data: FlexSQL.zip.encodeChunks(r.chunks),
  }));
  const blob = FlexSQL.zip.makeZip(files);
  assert.ok(blob.size > 1000, 'zip has content');
  const buf = new Uint8Array(await blob.arrayBuffer());
  assert.deepStrictEqual([...buf.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04], 'zip magic bytes');
  const eocd = buf.slice(buf.length - 22, buf.length - 18);
  assert.deepStrictEqual([...eocd], [0x50, 0x4b, 0x05, 0x06], 'zip end-of-central-directory');

  console.log('All smoke tests passed.');
  console.log('  tables: ' + results.map((r) => r.name + '(' + r.rowCount + ')').join(', '));
  console.log('  zip size: ' + (blob.size / 1024).toFixed(1) + ' KB, progress callbacks: ' + progressCalls);
}

main().catch((err) => {
  console.error('SMOKE TEST FAILED:', err.message);
  process.exit(1);
});
