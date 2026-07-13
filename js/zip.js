/*
 * FlexSQL Workbench — Minimal ZIP writer (STORE method, no compression).
 * Zero dependencies; produces a standards-compliant .zip Blob entirely offline.
 */
(function (global) {
  'use strict';
  const FlexSQL = global.FlexSQL = global.FlexSQL || {};

  const CRC_TABLE = (function () {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(data) {
    let crc = 0xffffffff;
    for (let i = 0; i < data.length; i++) {
      crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function dosDateTime(d) {
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = (((d.getFullYear() - 1980) & 0x7f) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    return { time: time, date: date };
  }

  /* Encode an array of text chunks into a single Uint8Array. */
  function encodeChunks(chunks) {
    const enc = new TextEncoder();
    const arrs = chunks.map((c) => enc.encode(c));
    let total = 0;
    for (const a of arrs) total += a.length;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const a of arrs) { out.set(a, offset); offset += a.length; }
    return out;
  }

  /*
   * files: [{ name: 'customers.sql', data: Uint8Array }] -> Blob (.zip)
   */
  function makeZip(files) {
    const enc = new TextEncoder();
    const now = dosDateTime(new Date());
    const parts = [];
    const central = [];
    let offset = 0;

    for (const file of files) {
      const nameBytes = enc.encode(file.name);
      const data = file.data;
      const crc = crc32(data);

      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);   /* local file header signature */
      local.setUint16(4, 20, true);           /* version needed */
      local.setUint16(6, 0x0800, true);       /* flags: UTF-8 names */
      local.setUint16(8, 0, true);            /* method: STORE */
      local.setUint16(10, now.time, true);
      local.setUint16(12, now.date, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true); /* compressed size */
      local.setUint32(22, data.length, true); /* uncompressed size */
      local.setUint16(26, nameBytes.length, true);
      local.setUint16(28, 0, true);           /* extra length */
      parts.push(local.buffer, nameBytes, data);

      const cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014b50, true);      /* central directory signature */
      cd.setUint16(4, 20, true);              /* version made by */
      cd.setUint16(6, 20, true);              /* version needed */
      cd.setUint16(8, 0x0800, true);
      cd.setUint16(10, 0, true);
      cd.setUint16(12, now.time, true);
      cd.setUint16(14, now.date, true);
      cd.setUint32(16, crc, true);
      cd.setUint32(20, data.length, true);
      cd.setUint32(24, data.length, true);
      cd.setUint16(28, nameBytes.length, true);
      cd.setUint32(42, offset, true);         /* local header offset */
      central.push(cd.buffer, nameBytes);

      offset += 30 + nameBytes.length + data.length;
    }

    let cdSize = 0;
    for (const p of central) cdSize += p.byteLength || p.length;

    const eocd = new DataView(new ArrayBuffer(22));
    eocd.setUint32(0, 0x06054b50, true);      /* end of central directory */
    eocd.setUint16(8, files.length, true);
    eocd.setUint16(10, files.length, true);
    eocd.setUint32(12, cdSize, true);
    eocd.setUint32(16, offset, true);

    return new Blob(parts.concat(central, [eocd.buffer]), { type: 'application/zip' });
  }

  FlexSQL.zip = { makeZip: makeZip, encodeChunks: encodeChunks, crc32: crc32 };
})(typeof window !== 'undefined' ? window : globalThis);
