/*
 * FlexSQL Workbench — AST Lexer
 * Parses raw CREATE TABLE DDL into structured operational JSON matrices.
 */
(function (global) {
  'use strict';
  const FlexSQL = global.FlexSQL = global.FlexSQL || {};

  /* Remove -- line comments and block comments, preserving quoted strings. */
  function stripComments(sql) {
    let out = '';
    let i = 0;
    while (i < sql.length) {
      const ch = sql[i];
      if (ch === "'" || ch === '"' || ch === '`') {
        const quote = ch;
        out += ch;
        i++;
        while (i < sql.length) {
          out += sql[i];
          if (sql[i] === quote && sql[i - 1] !== '\\') { i++; break; }
          i++;
        }
        continue;
      }
      if (ch === '-' && sql[i + 1] === '-') {
        while (i < sql.length && sql[i] !== '\n') i++;
        continue;
      }
      if (ch === '/' && sql[i + 1] === '*') {
        i += 2;
        while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
        i += 2;
        continue;
      }
      out += ch;
      i++;
    }
    return out;
  }

  function unquote(id) {
    return String(id).trim().replace(/^[`"[]|[`"\]]$/g, '');
  }

  /* Split a table body on commas that sit at parenthesis depth 0. */
  function splitTopLevel(body) {
    const parts = [];
    let depth = 0;
    let cur = '';
    let inStr = null;
    for (let i = 0; i < body.length; i++) {
      const ch = body[i];
      if (inStr) {
        cur += ch;
        if (ch === inStr) inStr = null;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') { inStr = ch; cur += ch; continue; }
      if (ch === '(') { depth++; cur += ch; continue; }
      if (ch === ')') { depth--; cur += ch; continue; }
      if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; continue; }
      cur += ch;
    }
    if (cur.trim()) parts.push(cur.trim());
    return parts;
  }

  const CONSTRAINT_START =
    /^(PRIMARY\s+KEY|FOREIGN\s+KEY|UNIQUE\b|KEY\s|INDEX\s|CONSTRAINT\s|CHECK\s*\()/i;

  function parseTableConstraint(part, table, errors) {
    if (/^CONSTRAINT\s/i.test(part)) {
      part = part.replace(/^CONSTRAINT\s+\S+\s+/i, '');
    }
    let m;
    if ((m = part.match(/^FOREIGN\s+KEY\s*\(([^)]+)\)\s*REFERENCES\s+([`"[]?[\w$.]+[`"\]]?)\s*\(([^)]+)\)/i))) {
      const cols = m[1].split(',').map((s) => unquote(s));
      const refCols = m[3].split(',').map((s) => unquote(s));
      table.foreignKeys.push({
        column: cols[0],
        refTable: unquote(m[2]).split('.').pop(),
        refColumn: refCols[0],
      });
      return;
    }
    if ((m = part.match(/^PRIMARY\s+KEY\s*\(([^)]+)\)/i))) {
      table.tablePrimaryKey = m[1].split(',').map((s) => unquote(s));
      return;
    }
    if ((m = part.match(/^UNIQUE(?:\s+KEY|\s+INDEX)?\s*(?:[\w$]+\s*)?\(([^)]+)\)/i))) {
      m[1].split(',').forEach((c) => table.tableUnique.push(unquote(c)));
      return;
    }
    /* KEY / INDEX / CHECK — irrelevant for data generation, ignore. */
  }

  function parseColumn(part) {
    const m = part.match(
      /^([`"[]?[\w$]+[`"\]]?)\s+([a-zA-Z_]+(?:\s+(?:PRECISION|VARYING))?)\s*(?:\(([^)]*)\))?([\s\S]*)$/i
    );
    if (!m) return null;
    const col = {
      name: unquote(m[1]),
      type: m[2].toUpperCase().replace(/\s+/g, ' '),
      length: null,
      precision: null,
      enumValues: null,
      notNull: false,
      unique: false,
      primaryKey: false,
      autoIncrement: false,
      default: null,
      references: null,
    };
    const args = m[3];
    const rest = m[4] || '';

    if (args != null) {
      if (col.type === 'ENUM' || col.type === 'SET') {
        const vals = args.match(/'((?:[^']|'')*)'/g);
        col.enumValues = vals ? vals.map((s) => s.slice(1, -1).replace(/''/g, "'")) : [];
      } else {
        const nums = args.split(',').map((s) => parseInt(s.trim(), 10)).filter((n) => !isNaN(n));
        col.length = nums.length > 0 ? nums[0] : null;
        col.precision = nums.length > 1 ? nums[1] : null;
      }
    }

    if (col.type === 'SERIAL') { col.type = 'INT'; col.autoIncrement = true; }
    if (col.type === 'BIGSERIAL') { col.type = 'BIGINT'; col.autoIncrement = true; }
    if (col.type === 'CHARACTER VARYING') col.type = 'VARCHAR';
    if (col.type === 'DOUBLE PRECISION') col.type = 'DOUBLE';

    if (/PRIMARY\s+KEY/i.test(rest)) col.primaryKey = true;
    if (/NOT\s+NULL/i.test(rest)) col.notNull = true;
    if (/\bUNIQUE\b/i.test(rest)) col.unique = true;
    if (/AUTO_INCREMENT|AUTOINCREMENT|GENERATED\s+(?:ALWAYS|BY\s+DEFAULT)\s+AS\s+IDENTITY/i.test(rest)) {
      col.autoIncrement = true;
    }
    const dm = rest.match(/DEFAULT\s+('(?:[^']|'')*'|[\w.()]+)/i);
    if (dm) col.default = dm[1];
    const rm = rest.match(/REFERENCES\s+([`"[]?[\w$.]+[`"\]]?)\s*(?:\(([^)]+)\))?/i);
    if (rm) {
      col.references = {
        table: unquote(rm[1]).split('.').pop(),
        column: rm[2] ? unquote(rm[2].split(',')[0]) : null,
      };
    }
    return col;
  }

  /*
   * Main entry: raw DDL text -> { tables: [...], errors: [...] }
   * Each table: { name, columns, foreignKeys, primaryKey }
   */
  function parse(sql) {
    const errors = [];
    const tables = [];
    const clean = stripComments(sql || '');
    const re = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([`"[]?[\w$.]+[`"\]]?)\s*\(/gi;
    let m;

    while ((m = re.exec(clean))) {
      const name = unquote(m[1]).split('.').pop();
      let depth = 1;
      let i = re.lastIndex;
      let inStr = null;
      while (i < clean.length && depth > 0) {
        const ch = clean[i];
        if (inStr) { if (ch === inStr) inStr = null; }
        else if (ch === "'" || ch === '"' || ch === '`') inStr = ch;
        else if (ch === '(') depth++;
        else if (ch === ')') depth--;
        i++;
      }
      if (depth !== 0) {
        errors.push('Unbalanced parentheses in table "' + name + '".');
        break;
      }
      const body = clean.slice(re.lastIndex, i - 1);
      re.lastIndex = i;

      const table = {
        name: name,
        columns: [],
        foreignKeys: [],
        tablePrimaryKey: null,
        tableUnique: [],
      };
      for (const part of splitTopLevel(body)) {
        if (CONSTRAINT_START.test(part)) {
          parseTableConstraint(part, table, errors);
        } else {
          const col = parseColumn(part);
          if (col) table.columns.push(col);
          else errors.push('Could not parse column in "' + name + '": ' + part.slice(0, 60));
        }
      }
      if (!table.columns.length) {
        errors.push('Table "' + name + '" has no parseable columns.');
      }
      tables.push(table);
    }

    if (!tables.length && !errors.length) {
      errors.push('No CREATE TABLE statements found in the input.');
    }

    /* Pass 1: merge table-level PRIMARY KEY / UNIQUE into columns. */
    for (const t of tables) {
      if (t.tablePrimaryKey) {
        for (const pkc of t.tablePrimaryKey) {
          const col = t.columns.find((c) => c.name.toLowerCase() === pkc.toLowerCase());
          if (col) col.primaryKey = true;
        }
      }
      for (const u of t.tableUnique) {
        const col = t.columns.find((c) => c.name.toLowerCase() === u.toLowerCase());
        if (col) col.unique = true;
      }
      t.primaryKey = t.columns.filter((c) => c.primaryKey).map((c) => c.name);
      delete t.tablePrimaryKey;
      delete t.tableUnique;
    }

    /* Pass 2: resolve foreign keys (inline REFERENCES + table-level). */
    const byName = new Map(tables.map((t) => [t.name.toLowerCase(), t]));
    for (const t of tables) {
      for (const c of t.columns) {
        if (c.references) {
          t.foreignKeys.push({ column: c.name, refTable: c.references.table, refColumn: c.references.column });
        }
      }
      const seen = new Set();
      t.foreignKeys = t.foreignKeys.filter((fk) => {
        const key = fk.column.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      for (const fk of t.foreignKeys) {
        const ref = byName.get(fk.refTable.toLowerCase());
        if (!ref) {
          fk.unresolved = true;
          errors.push(
            'Table "' + t.name + '": FOREIGN KEY on "' + fk.column +
            '" references unknown table "' + fk.refTable + '".'
          );
          continue;
        }
        if (!fk.refColumn) fk.refColumn = ref.primaryKey[0] || 'id';
        const col = t.columns.find((c) => c.name.toLowerCase() === fk.column.toLowerCase());
        if (col) col.fk = { table: ref.name, column: fk.refColumn };
      }
    }

    return { tables: tables, errors: errors };
  }

  FlexSQL.lexer = { parse: parse, stripComments: stripComments, splitTopLevel: splitTopLevel };
})(typeof window !== 'undefined' ? window : globalThis);
