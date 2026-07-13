/*
 * FlexSQL Workbench — Seeding Matrix
 * Context-aware generation factories. Column names and SQL types are mapped to
 * realistic value generators; a seeded PRNG keeps every run reproducible.
 */
(function (global) {
  'use strict';
  const FlexSQL = global.FlexSQL = global.FlexSQL || {};

  /* ------------------------------------------------------------------ */
  /* Seeded PRNG (mulberry32)                                            */
  /* ------------------------------------------------------------------ */

  function hashStr(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function createRng(seed) {
    let s = (typeof seed === 'string' ? hashStr(seed) : seed >>> 0) || 0x9e3779b9;
    return function () {
      s |= 0;
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ------------------------------------------------------------------ */
  /* Data pools                                                          */
  /* ------------------------------------------------------------------ */

  const FIRST_NAMES = ['James', 'Mary', 'Robert', 'Patricia', 'John', 'Jennifer', 'Michael', 'Linda', 'David', 'Elizabeth', 'William', 'Barbara', 'Richard', 'Susan', 'Joseph', 'Jessica', 'Thomas', 'Sarah', 'Carlos', 'Karen', 'Daniel', 'Nancy', 'Wei', 'Priya', 'Ahmed', 'Sofia', 'Lucas', 'Emma', 'Hiroshi', 'Amara', 'Diego', 'Chloe', 'Ivan', 'Fatima', 'Noah', 'Olivia', 'Liam', 'Ava', 'Ethan', 'Mia'];
  const LAST_NAMES = ['Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Garcia', 'Miller', 'Davis', 'Rodriguez', 'Martinez', 'Hernandez', 'Lopez', 'Wilson', 'Anderson', 'Thomas', 'Taylor', 'Moore', 'Jackson', 'Martin', 'Lee', 'Thompson', 'White', 'Harris', 'Clark', 'Lewis', 'Walker', 'Nguyen', 'Kim', 'Patel', 'Chen', 'Silva', 'Kumar', 'Ali', 'Tanaka', 'Novak', 'Fischer'];
  const CITIES = ['Austin', 'Seattle', 'Denver', 'Chicago', 'Boston', 'Portland', 'Atlanta', 'Miami', 'Phoenix', 'Dallas', 'San Diego', 'Nashville', 'Toronto', 'London', 'Berlin', 'Madrid', 'Amsterdam', 'Singapore', 'Sydney', 'Tokyo', 'Mumbai', 'Dublin', 'Oslo', 'Lisbon'];
  const STATES = ['California', 'Texas', 'Florida', 'New York', 'Illinois', 'Ohio', 'Georgia', 'Washington', 'Colorado', 'Oregon', 'Arizona', 'Nevada', 'Michigan', 'Virginia'];
  const COUNTRIES = ['United States', 'Canada', 'United Kingdom', 'Germany', 'France', 'Spain', 'Netherlands', 'Australia', 'Japan', 'India', 'Brazil', 'Mexico', 'Ireland', 'Sweden', 'Singapore'];
  const COMPANY_SUFFIX = ['Labs', 'Systems', 'Group', 'Industries', 'Technologies', 'Solutions', 'Dynamics', 'Works', 'Ventures', '& Co'];
  const STREET_SUFFIX = ['St', 'Ave', 'Blvd', 'Lane', 'Rd', 'Way', 'Drive', 'Court'];
  const DOMAINS = ['gmail.com', 'yahoo.com', 'outlook.com', 'proton.me', 'icloud.com', 'example.org', 'fastmail.com'];
  const STATUSES = ['pending', 'active', 'processing', 'completed', 'shipped', 'cancelled', 'on_hold', 'refunded'];
  const GENDERS = ['male', 'female', 'non_binary', 'prefer_not_to_say'];
  const CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'CHF', 'INR'];
  const COLORS = ['red', 'blue', 'green', 'black', 'white', 'silver', 'navy', 'teal', 'amber', 'crimson', 'olive', 'slate'];
  const ADJECTIVES = ['Ergonomic', 'Sleek', 'Rustic', 'Modern', 'Compact', 'Durable', 'Premium', 'Classic', 'Portable', 'Wireless', 'Refined', 'Handcrafted', 'Smart', 'Lightweight'];
  const NOUNS = ['Chair', 'Desk', 'Lamp', 'Keyboard', 'Monitor', 'Backpack', 'Bottle', 'Notebook', 'Headphones', 'Speaker', 'Camera', 'Watch', 'Mug', 'Charger', 'Router', 'Stand'];
  const MATERIALS = ['Steel', 'Oak', 'Cotton', 'Granite', 'Carbon', 'Bamboo', 'Leather', 'Aluminum', 'Ceramic', 'Walnut'];
  const WORDS = ['system', 'signal', 'harbor', 'atlas', 'vector', 'summit', 'meadow', 'lattice', 'ember', 'quartz', 'orbit', 'canvas', 'cipher', 'delta', 'fable', 'garnet', 'horizon', 'index', 'jasper', 'kernel', 'lumen', 'matrix', 'nimbus', 'onyx', 'prism', 'quill', 'raster', 'sonnet', 'tundra', 'umbra', 'vertex', 'willow', 'xenon', 'yonder', 'zephyr', 'anchor', 'beacon', 'copper', 'drift', 'echo'];
  const TLD_PATHS = ['docs', 'blog', 'products', 'about', 'pricing', 'support', 'news', 'careers'];

  /* ------------------------------------------------------------------ */
  /* Helpers                                                             */
  /* ------------------------------------------------------------------ */

  function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }
  function rint(rng, min, max) { return min + Math.floor(rng() * (max - min + 1)); }
  function pad(n, w) { return String(n).padStart(w, '0'); }

  function fmtDate(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2);
  }
  function fmtDateTime(d) {
    return fmtDate(d) + ' ' + pad(d.getHours(), 2) + ':' + pad(d.getMinutes(), 2) + ':' + pad(d.getSeconds(), 2);
  }
  function fmtTime(d) {
    return pad(d.getHours(), 2) + ':' + pad(d.getMinutes(), 2) + ':' + pad(d.getSeconds(), 2);
  }

  function uuid(rng) {
    let s = '';
    for (let i = 0; i < 36; i++) {
      if (i === 8 || i === 13 || i === 18 || i === 23) s += '-';
      else if (i === 14) s += '4';
      else if (i === 19) s += pick(rng, ['8', '9', 'a', 'b']);
      else s += Math.floor(rng() * 16).toString(16);
    }
    return s;
  }

  function hex(rng, len) {
    let s = '';
    for (let i = 0; i < len; i++) s += Math.floor(rng() * 16).toString(16);
    return s;
  }

  function money(rng, max) { return Number((rng() * (max - 1) + 1).toFixed(2)); }

  function words(rng, n) {
    const out = [];
    for (let i = 0; i < n; i++) out.push(pick(rng, WORDS));
    return out.join(' ');
  }

  function sentence(rng) {
    const w = words(rng, rint(rng, 8, 16));
    return w.charAt(0).toUpperCase() + w.slice(1) + '.';
  }

  function fit(str, len) {
    return len && str.length > len ? str.slice(0, len) : str;
  }

  const DAY = 86400000;
  const YEAR = 365 * DAY;

  /* ------------------------------------------------------------------ */
  /* Column generator resolution                                         */
  /* ------------------------------------------------------------------ */

  const PERSON_TABLE = /user|customer|person|people|employee|staff|student|author|member|contact|patient|client/i;
  const COMPANY_TABLE = /company|companies|vendor|supplier|organization|merchant|partner/i;
  const PRODUCT_TABLE = /product|item|goods|inventory|catalog/i;

  function isUuidColumn(col) {
    return col.type === 'UUID' ||
      ((col.type === 'CHAR' || col.type === 'VARCHAR') && col.length === 36);
  }

  /*
   * Returns fn(i, row) -> value for one column. `ctx` carries the shared rng,
   * pkPools (Map of tableName -> array of generated primary keys) and warnings.
   */
  function resolveGenerator(schema, col, ctx, rowCount) {
    const rng = ctx.rng;
    const name = col.name.toLowerCase();
    const type = col.type;
    const tableName = schema.name;

    /* --- Primary keys: deterministic and unique --------------------- */
    if (col.primaryKey) {
      if (isUuidColumn(col)) return () => uuid(rng);
      return (i) => i + 1;
    }

    /* --- Foreign keys: draw from the parent table's key pool -------- */
    if (col.fk) {
      const refKey = col.fk.table.toLowerCase();
      const selfRef = refKey === tableName.toLowerCase();
      return (i) => {
        const pool = ctx.pkPools.get(refKey);
        if (selfRef) {
          /* Reference only rows generated earlier; the root row gets NULL
             (or key 1 when the column is NOT NULL). */
          if (!pool || !pool.length || i === 0) return col.notNull ? 1 : null;
          if (!col.notNull && rng() < 0.08) return null;
          return pool[Math.floor(rng() * pool.length)];
        }
        if (!pool || !pool.length) {
          ctx.warn('No generated rows found for "' + col.fk.table + '" (referenced by ' +
            tableName + '.' + col.name + ') — falling back to random integers.');
          return rint(rng, 1, 1000);
        }
        return pool[Math.floor(rng() * pool.length)];
      };
    }

    /* --- Explicit ENUM/SET beats every name heuristic --------------- */
    if (col.enumValues && col.enumValues.length) {
      return () => pick(rng, col.enumValues);
    }

    /* --- Temporal columns: logical sequential timestamps ------------ */
    const isTemporalType = /^(DATE|DATETIME|TIMESTAMP|TIME)$/.test(type.replace(/TZ$/, ''));
    const isTemporalName = /(_at|_on)$|^(created|updated|modified|deleted|issued|ordered|shipped|delivered|expires?|start|end|birth|due)|(_|^)(date|time|timestamp)$/i.test(name);
    if (isTemporalType || isTemporalName) {
      const now = ctx.now || Date.now();
      const span = YEAR;                       /* rows spread across the last year */
      const base = now - span;
      const step = span / Math.max(rowCount, 1);
      const sequential = /^(created|ordered|issued|registered|signed_up|joined|inserted)/.test(name) || name === 'created_at' || name === 'timestamp';
      const gen = (i) => {
        let ts;
        if (sequential) {
          /* Monotonic-ish: each row later than the previous, with jitter. */
          ts = base + i * step + rng() * step * 0.9;
        } else if (/^(updated|modified)/.test(name)) {
          ts = base + i * step + rng() * (now - (base + i * step));
        } else if (/birth|dob/.test(name)) {
          ts = now - rint(rng, 18, 80) * YEAR - rng() * YEAR;
        } else if (/expires?|due|end/.test(name)) {
          ts = now + rng() * YEAR;
        } else {
          ts = base + rng() * span;
        }
        const d = new Date(ts);
        if (type === 'DATE' || (!isTemporalType && /(^|_)date$|birth|dob/.test(name))) return fmtDate(d);
        if (type === 'TIME') return fmtTime(d);
        return fmtDateTime(d);
      };
      return gen;
    }

    /* --- Name-based heuristics --------------------------------------- */
    let gen = null;
    let uniqueSafe = false;   /* true when the generator already embeds the row index */

    if (/uuid|guid/.test(name) || type === 'UUID') {
      gen = () => uuid(rng); uniqueSafe = true;
    } else if (/email/.test(name)) {
      gen = (i, row) => {
        const first = String(row.first_name || row.firstname || pick(rng, FIRST_NAMES)).toLowerCase();
        const last = String(row.last_name || row.lastname || pick(rng, LAST_NAMES)).toLowerCase();
        return fit(first + '.' + last + (i + 1) + '@' + pick(rng, DOMAINS), col.length);
      };
      uniqueSafe = true;
    } else if (/^(first_?name)$/.test(name)) {
      gen = () => pick(rng, FIRST_NAMES);
    } else if (/^(last_?name|surname)$/.test(name)) {
      gen = () => pick(rng, LAST_NAMES);
    } else if (/user_?name|login|handle|nick_?name/.test(name)) {
      gen = (i) => (pick(rng, FIRST_NAMES) + pick(rng, LAST_NAMES).charAt(0) + (i + 1)).toLowerCase();
      uniqueSafe = true;
    } else if (/^(full_?name|display_name|contact_name|author|owner|manager_name)$/.test(name)) {
      gen = () => pick(rng, FIRST_NAMES) + ' ' + pick(rng, LAST_NAMES);
    } else if (/(^|_)name$|^title$|^label$/.test(name)) {
      if (PERSON_TABLE.test(tableName)) gen = () => pick(rng, FIRST_NAMES) + ' ' + pick(rng, LAST_NAMES);
      else if (COMPANY_TABLE.test(tableName)) gen = () => pick(rng, LAST_NAMES) + ' ' + pick(rng, COMPANY_SUFFIX);
      else if (PRODUCT_TABLE.test(tableName)) gen = () => pick(rng, ADJECTIVES) + ' ' + pick(rng, MATERIALS) + ' ' + pick(rng, NOUNS);
      else gen = () => pick(rng, ADJECTIVES) + ' ' + pick(rng, NOUNS);
    } else if (/phone|mobile|fax/.test(name)) {
      gen = (i) => '+1-' + rint(rng, 201, 989) + '-555-' + pad(i % 10000, 4);
      uniqueSafe = true;
    } else if (/street|address_line|^address/.test(name)) {
      gen = () => rint(rng, 1, 9900) + ' ' + pick(rng, LAST_NAMES) + ' ' + pick(rng, STREET_SUFFIX);
    } else if (/city|town/.test(name)) {
      gen = () => pick(rng, CITIES);
    } else if (/(^|_)state$|province|region/.test(name)) {
      gen = () => pick(rng, STATES);
    } else if (/country/.test(name)) {
      gen = () => pick(rng, COUNTRIES);
    } else if (/zip|postal/.test(name)) {
      gen = () => pad(rint(rng, 1000, 99950), 5);
    } else if (/company|organization|vendor|supplier|brand|manufacturer|merchant/.test(name)) {
      gen = () => pick(rng, LAST_NAMES) + ' ' + pick(rng, COMPANY_SUFFIX);
    } else if (/description|summary|bio|notes?$|comment|body|content|message|review_text|about/.test(name)) {
      gen = () => fit(sentence(rng), col.length);
    } else if (/url|website|link/.test(name)) {
      gen = () => 'https://www.' + pick(rng, WORDS) + '.' + pick(rng, ['io', 'com', 'dev', 'net']) + '/' + pick(rng, TLD_PATHS);
    } else if (/ip_?address|^ip$/.test(name)) {
      gen = () => rint(rng, 1, 254) + '.' + rint(rng, 0, 255) + '.' + rint(rng, 0, 255) + '.' + rint(rng, 1, 254);
    } else if (/password|token|secret|api_key|hash/.test(name)) {
      gen = (i) => hex(rng, Math.min(col.length || 32, 40)) + i;
      uniqueSafe = true;
    } else if (/slug/.test(name)) {
      gen = (i) => pick(rng, WORDS) + '-' + pick(rng, WORDS) + '-' + (i + 1);
      uniqueSafe = true;
    } else if (/sku|barcode|(^|_)code$|reference$|tracking/.test(name)) {
      gen = (i) => (pick(rng, WORDS).slice(0, 3).toUpperCase()) + '-' + pad(10000 + i, 5);
      uniqueSafe = true;
    } else if (/currency/.test(name)) {
      gen = () => pick(rng, CURRENCIES);
    } else if (/gender|^sex$/.test(name)) {
      gen = () => pick(rng, GENDERS);
    } else if (/status|stage|phase/.test(name)) {
      gen = () => pick(rng, STATUSES);
    } else if (/color|colour/.test(name)) {
      gen = () => pick(rng, COLORS);
    } else if (/price|amount|cost|total|salary|fee|tax|balance|revenue|subtotal|budget|payment/.test(name)) {
      gen = () => money(rng, /salary|budget|revenue/.test(name) ? 200000 : 1000);
    } else if (/discount|percent|pct|ratio|rate$/.test(name)) {
      gen = () => Number((rng() * 100).toFixed(2));
    } else if (/(^|_)(qty|quantity|stock|count|units)/.test(name)) {
      gen = () => rint(rng, 1, 100);
    } else if (/(^|_)age$/.test(name)) {
      gen = () => rint(rng, 18, 80);
    } else if (/rating|score|stars/.test(name)) {
      gen = () => (col.precision ? Number((rng() * 4 + 1).toFixed(1)) : rint(rng, 1, 5));
    } else if (/lat(itude)?$/.test(name)) {
      gen = () => Number((rng() * 180 - 90).toFixed(6));
    } else if (/lon(gitude)?$|lng$/.test(name)) {
      gen = () => Number((rng() * 360 - 180).toFixed(6));
    } else if (/(^|_)year$/.test(name)) {
      gen = () => rint(rng, 1990, new Date().getFullYear());
    } else if (/^(is|has|can)_|_flag$|active$|enabled$|paid$|verified$|deleted$|archived$|published$/.test(name)) {
      gen = () => (rng() < 0.5 ? 0 : 1);
    }

    /* --- Type-based fallbacks ---------------------------------------- */
    if (!gen) {
      switch (type) {
        case 'TINYINT':
          gen = () => rint(rng, 0, col.length === 1 ? 1 : 127); break;
        case 'SMALLINT':
          gen = () => rint(rng, 0, 32000); break;
        case 'INT': case 'INTEGER': case 'MEDIUMINT':
          gen = () => rint(rng, 1, 100000); break;
        case 'BIGINT':
          gen = () => rint(rng, 1, 2000000000); break;
        case 'DECIMAL': case 'NUMERIC': case 'FLOAT': case 'DOUBLE': case 'REAL': case 'MONEY':
          gen = () => money(rng, 10000); break;
        case 'BOOLEAN': case 'BOOL': case 'BIT':
          gen = () => (rng() < 0.5 ? 0 : 1); break;
        case 'DATE':
          gen = () => fmtDate(new Date((ctx.now || Date.now()) - rng() * 2 * YEAR)); break;
        case 'DATETIME': case 'TIMESTAMP': case 'TIMESTAMPTZ':
          gen = () => fmtDateTime(new Date((ctx.now || Date.now()) - rng() * 2 * YEAR)); break;
        case 'TIME':
          gen = () => fmtTime(new Date(rng() * DAY)); break;
        case 'UUID':
          gen = () => uuid(rng); uniqueSafe = true; break;
        case 'JSON': case 'JSONB':
          gen = () => JSON.stringify({ key: pick(rng, WORDS), value: rint(rng, 1, 100) }); break;
        case 'BLOB': case 'BINARY': case 'VARBINARY': case 'BYTEA':
          gen = () => hex(rng, 16); break;
        case 'TEXT': case 'TINYTEXT': case 'MEDIUMTEXT': case 'LONGTEXT': case 'CLOB':
          gen = () => sentence(rng); break;
        default: /* CHAR / VARCHAR / unknown */
          gen = () => fit(words(rng, Math.min(3, Math.max(1, Math.floor((col.length || 20) / 8)))), col.length);
      }
    }

    /* --- UNIQUE columns without an inherently unique generator ------- */
    if (col.unique && !uniqueSafe) {
      const inner = gen;
      gen = (i, row) => {
        const v = inner(i, row);
        if (typeof v === 'number') return i + 1 + (Number.isInteger(v) ? 0 : Number((rng()).toFixed(2)));
        return fit(String(v) + '_' + (i + 1), col.length);
      };
    }

    /* --- Occasional NULLs for plain nullable columns ------------------ */
    if (!col.notNull && !col.unique) {
      const inner = gen;
      gen = (i, row) => (rng() < 0.03 ? null : inner(i, row));
    }

    return gen;
  }

  /* ------------------------------------------------------------------ */
  /* Row generator — the memory-efficient heart of the engine.           */
  /* A JS generator function yields one row at a time so the caller can  */
  /* serialize and discard rows in small batches.                        */
  /* ------------------------------------------------------------------ */

  function* rowGenerator(schema, rowCount, ctx) {
    const generators = schema.columns.map((c) => resolveGenerator(schema, c, ctx, rowCount));
    const pkCol = schema.columns.find((c) => c.primaryKey);
    const poolKey = schema.name.toLowerCase();
    const pool = [];
    ctx.pkPools.set(poolKey, pool);

    for (let i = 0; i < rowCount; i++) {
      const row = {};
      for (let j = 0; j < schema.columns.length; j++) {
        row[schema.columns[j].name] = generators[j](i, row);
      }
      if (pkCol) pool.push(row[pkCol.name]);
      yield row;
    }
  }

  FlexSQL.factory = {
    createRng: createRng,
    rowGenerator: rowGenerator,
    resolveGenerator: resolveGenerator,
  };
})(typeof window !== 'undefined' ? window : globalThis);
