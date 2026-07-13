/*
 * FlexSQL Workbench — Execution Loop (Stream Writer)
 * Consumes the factory's row generators in small asynchronous batches so the
 * browser's event loop stays responsive and memory stays bounded even at
 * hundreds of thousands of rows. Rows are serialized immediately and
 * discarded; only text chunks (and parent-table key pools) are retained.
 */
(function (global) {
  'use strict';
  const FlexSQL = global.FlexSQL = global.FlexSQL || {};

  function yieldToEventLoop() {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  /*
   * plan: {
   *   tables: [{ schema, rowCount }]  — MUST already be in topological order
   *   format: 'sql' | 'csv'
   *   batchSize: number
   *   seed: string | number
   * }
   * onProgress({ table, tableDone, tableTotal, doneRows, totalRows })
   *
   * Returns { results: [{ name, chunks, preview, rowCount, bytes }], warnings }
   */
  async function run(plan, onProgress) {
    const format = plan.format === 'csv' ? 'csv' : 'sql';
    const batchSize = Math.max(50, plan.batchSize || 1000);
    const warnings = [];
    const ctx = {
      rng: FlexSQL.factory.createRng(plan.seed),
      /* Single reference time so a seeded run is fully reproducible. */
      now: plan.referenceTime || Date.now(),
      pkPools: new Map(),
      warn: function (msg) {
        if (!warnings.includes(msg)) warnings.push(msg);
      },
    };

    const totalRows = plan.tables.reduce((s, t) => s + t.rowCount, 0);
    let doneRows = 0;
    const results = [];

    for (const entry of plan.tables) {
      const schema = entry.schema;
      const rowCount = entry.rowCount;
      const columnNames = schema.columns.map((c) => c.name);
      const chunks = [];
      const preview = [];
      let bytes = 0;

      if (format === 'csv') chunks.push(FlexSQL.writer.csvHeader(columnNames));
      else chunks.push(FlexSQL.writer.sqlPreamble(schema.name, rowCount));

      const flush = (batch) => {
        const text = format === 'csv'
          ? FlexSQL.writer.csvRows(columnNames, batch)
          : FlexSQL.writer.sqlInsertBatch(schema.name, columnNames, batch);
        chunks.push(text);
        bytes += text.length;
      };

      let batch = [];
      let tableDone = 0;
      const rows = FlexSQL.factory.rowGenerator(schema, rowCount, ctx);

      for (const row of rows) {
        batch.push(row);
        if (preview.length < 8) preview.push(row);
        if (batch.length >= batchSize) {
          flush(batch);
          tableDone += batch.length;
          doneRows += batch.length;
          batch = [];
          if (onProgress) {
            onProgress({
              table: schema.name,
              tableDone: tableDone,
              tableTotal: rowCount,
              doneRows: doneRows,
              totalRows: totalRows,
            });
          }
          /* Hand control back to the event loop between batches. */
          await yieldToEventLoop();
        }
      }
      if (batch.length) {
        flush(batch);
        tableDone += batch.length;
        doneRows += batch.length;
      }
      if (onProgress) {
        onProgress({
          table: schema.name,
          tableDone: tableDone,
          tableTotal: rowCount,
          doneRows: doneRows,
          totalRows: totalRows,
        });
      }

      results.push({
        name: schema.name,
        chunks: chunks,
        preview: preview,
        columnNames: columnNames,
        rowCount: rowCount,
        bytes: bytes,
      });
    }

    return { results: results, warnings: warnings };
  }

  FlexSQL.engine = { run: run };
})(typeof window !== 'undefined' ? window : globalThis);
