/*
 * FlexSQL Workbench — Output serializers
 * Turns generated row batches into SQL INSERT statements or CSV lines.
 */
(function (global) {
  'use strict';
  const FlexSQL = global.FlexSQL = global.FlexSQL || {};

  function sqlEscape(str) {
    return String(str).replace(/\\/g, '\\\\').replace(/'/g, "''");
  }

  function sqlValue(v) {
    if (v === null || v === undefined) return 'NULL';
    if (typeof v === 'number') return String(v);
    if (typeof v === 'boolean') return v ? '1' : '0';
    return "'" + sqlEscape(v) + "'";
  }

  function csvValue(v) {
    if (v === null || v === undefined) return '';
    const s = String(v);
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function sqlPreamble(tableName, rowCount) {
    return '-- FlexSQL Workbench — mock data\n' +
      '-- Table: ' + tableName + ' (' + rowCount.toLocaleString('en-US') + ' rows)\n' +
      '-- Files in this bundle are numbered in foreign-key dependency order;\n' +
      '-- import them in that order.\n\n';
  }

  /* Multi-row INSERT for one batch. */
  function sqlInsertBatch(tableName, columnNames, rows) {
    if (!rows.length) return '';
    const cols = columnNames.join(', ');
    const values = rows.map((row) =>
      '(' + columnNames.map((c) => sqlValue(row[c])).join(', ') + ')'
    );
    return 'INSERT INTO ' + tableName + ' (' + cols + ') VALUES\n' +
      values.join(',\n') + ';\n\n';
  }

  function csvHeader(columnNames) {
    return columnNames.map(csvValue).join(',') + '\n';
  }

  function csvRows(columnNames, rows) {
    let out = '';
    for (const row of rows) {
      out += columnNames.map((c) => csvValue(row[c])).join(',') + '\n';
    }
    return out;
  }

  FlexSQL.writer = {
    sqlPreamble: sqlPreamble,
    sqlInsertBatch: sqlInsertBatch,
    csvHeader: csvHeader,
    csvRows: csvRows,
    sqlValue: sqlValue,
    csvValue: csvValue,
  };
})(typeof window !== 'undefined' ? window : globalThis);
