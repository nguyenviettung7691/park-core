/*
 * Makes a PDF printed by Chrome smaller without changing what it shows (#3). Chrome writes every
 * object as plain text, and a tagged guide has thousands. They go into compressed object streams,
 * found by a cross-reference stream (PDF 1.5). The content of the pages is also written shorter (#145):
 * see compact-content.mjs. Object numbers and all other stream data stay as they are.
 */
import { deflateSync } from 'node:zlib';
import { compactPages } from './compact-content.mjs';

const PER_STREAM = 200;

/** A change in what Chrome writes must stop the build, not give a broken file. */
function fail(problem) {
  throw new Error(`packPdf: ${problem}`);
}

const deflate = (data) => deflateSync(data, { level: 9 });

/**
 * The xref table and trailer of a PDF with one of each.
 * @param {string} text The file, one character per byte.
 */
function readXref(text) {
  const tail = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(text.slice(-1024));
  if (!tail) fail('there is no startxref at the end of the file');
  const start = Number(tail[1]);
  const section = text.slice(start);
  if (/^\d+\s+\d+\s+obj\b/.test(section)) fail('the file already has a cross-reference stream');
  const table = /^xref\r?\n0 (\d+)\r?\n((?:\d{10} \d{5} [fn][ \r]\n)*)trailer\s*<<([\s\S]*)>>\s*startxref/.exec(section);
  if (!section.startsWith('xref')) fail(`there is no xref table at offset ${start}`);
  if (!table) fail('the xref table and trailer are not in the expected form');
  const [, size, rows, trailer] = table;
  const entries = [...rows.matchAll(/(\d{10}) (\d{5}) ([fn])/g)]
    .map(([, offset, generation, type]) => ({ offset: Number(offset), generation: Number(generation), used: type === 'n' }));
  if (entries.length !== Number(size)) fail(`the xref table says ${size} entries but has ${entries.length}`);

  if (/\/Encrypt\b/.test(trailer)) fail('the file is encrypted');
  if (/\/(Prev|XRefStm)\b/.test(trailer)) fail('the file has more than one xref section');
  const reference = (name) => new RegExp(`/${name}\\s+\\d+\\s+0\\s+R`).exec(trailer)?.[0];
  if (!reference('Root')) fail('the trailer has no /Root');
  // Two strings, each in hex or in brackets.
  const id = /\/ID\s*\[(?:\s*(?:<[\dA-Fa-f\s]*>|\((?:\\[\s\S]|[^\\()])*\)))*\s*\]/.exec(trailer)?.[0];
  if (!id && /\/ID\b/.test(trailer)) fail('the trailer\'s /ID is not in the expected form');
  return { start, entries, kept: [reference('Root'), reference('Info'), id].filter(Boolean) };
}

/**
 * Each object in use, cut out by the offsets alone: it ends where the next one in the file starts.
 * Nothing is searched for in between, where a stream may hold any bytes at all.
 */
function readObjects(text, { start, entries }) {
  const used = entries.map((entry, number) => ({ ...entry, number }))
    .filter((entry) => entry.used)
    .sort((a, b) => a.offset - b.offset);
  return used.map(({ number, offset, generation }, index) => {
    if (generation !== 0) fail(`object ${number} has generation ${generation}; only 0 can be packed`);
    const whole = text.slice(offset, used[index + 1]?.offset ?? start);
    const head = new RegExp(`^${number} 0 obj\\b\\s*`).exec(whole);
    if (!head) fail(`object ${number} is not at its offset ${offset}`);
    const end = /\s*\bendobj\s*$/.exec(whole);
    if (!end) fail(`object ${number} does not end with endobj`);
    const body = whole.slice(head[0].length, end.index);
    const stream = body.endsWith('endstream');
    if (!stream && /\bendobj\s+\d+\s+0\s+obj\b/.test(body)) {
      fail(`the space of object ${number} holds more than one object: the xref table leaves one out`);
    }
    return { number, body, stream, plain: `${whole.slice(0, end.index + end[0].trimEnd().length)}\n` };
  });
}

/** A stream object with compressed data. */
function streamObject(number, dictionary, data) {
  const packed = deflate(data);
  return Buffer.concat([
    Buffer.from(`${number} 0 obj\n<<${dictionary}\n/Filter /FlateDecode\n/Length ${packed.length}>> stream\n`, 'latin1'),
    packed,
    Buffer.from('\nendstream\nendobj\n'),
  ]);
}

/** The object stream's data: each object's number and place, then the objects. */
function objectStream(number, members) {
  let at = 0;
  const places = members.map((member) => {
    const place = `${member.number} ${at}`;
    at += member.body.length + 1;
    return place;
  });
  const head = `${places.join(' ')}\n`;
  const data = Buffer.from(head + members.map(({ body }) => `${body}\n`).join(''), 'latin1');
  return streamObject(number, `/Type /ObjStm\n/N ${members.length}\n/First ${head.length}`, data);
}

/**
 * The same PDF, smaller. Takes a PDF as Chrome prints it and throws on any other form.
 * The same input gives the same output.
 * @param {Buffer} bytes
 * @returns {Buffer}
 */
export function packPdf(bytes) {
  // latin1 maps every byte to one character, so offsets and binary data survive.
  const text = bytes.toString('latin1');
  const version = /^%PDF-1\.([0-7])/.exec(text);
  if (!version) fail('this is not a PDF 1.x file');
  const xref = readXref(text);
  const objects = compactPages(readObjects(text, xref));

  // A reader needs a stream's length to find its end, perhaps before it can open an object stream.
  const lengths = new Set(objects.filter(({ stream }) => stream)
    .flatMap(({ body }) => [...body.matchAll(/\/Length\s+(\d+)\s+0\s+R\b/g)].map(([, number]) => Number(number))));
  // Nor may an object stream hold an object that is only a reference (PDF 1.7, 7.5.7).
  const isPacked = ({ number, stream, body }) => !stream && !lengths.has(number) && !/^\d+\s+\d+\s+R$/.test(body);

  const size = xref.entries.length;
  // [type, offset or object stream, generation or index]. A free entry keeps what the table had.
  const rows = xref.entries.map(({ offset, generation }) => [0, offset, generation]);
  const header = `%PDF-1.${Math.max(5, Number(version[1]))}`
    + text.slice(version[0].length, Math.min(...xref.entries.filter(({ used }) => used).map(({ offset }) => offset)));
  const parts = [Buffer.from(header, 'latin1')];
  let length = parts[0].length;
  const append = (number, part) => {
    rows[number] = [1, length, 0];
    parts.push(part);
    length += part.length;
  };

  for (const object of objects.filter((each) => !isPacked(each))) {
    append(object.number, Buffer.from(object.plain, 'latin1'));
  }
  const members = objects.filter(isPacked);
  const streams = Math.ceil(members.length / PER_STREAM);
  for (let index = 0; index < streams; index += 1) {
    const number = size + index;
    const group = members.slice(index * PER_STREAM, (index + 1) * PER_STREAM);
    group.forEach((member, place) => { rows[member.number] = [2, number, place]; });
    append(number, objectStream(number, group));
  }

  const own = size + streams;
  const start = length;
  rows[own] = [1, start, 0];
  const table = Buffer.alloc(rows.length * 7);
  rows.forEach(([type, second, third], number) => {
    table.writeUInt8(type, number * 7);
    table.writeUInt32BE(second, number * 7 + 1);
    table.writeUInt16BE(third, number * 7 + 5);
  });
  const dictionary = ['/Type /XRef', `/Size ${rows.length}`, ...xref.kept, '/W [1 4 2]'].join('\n');
  append(own, streamObject(own, dictionary, table));
  parts.push(Buffer.from(`startxref\n${start}\n%%EOF\n`));
  return Buffer.concat(parts);
}
