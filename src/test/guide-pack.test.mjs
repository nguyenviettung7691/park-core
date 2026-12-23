import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { finishPdf } from '../../tools/guide/build.mjs';
import { MAX_PDF_BYTES } from '../../tools/guide/lock.mjs';
import { packPdf } from '../../tools/guide/pack-pdf.mjs';
import { pdfFacts } from '../../tools/guide/render.mjs';

/** Bytes that would mislead a reader that looks for the words instead of using the offsets. */
const BINARY = Buffer.from('\0\xff\nendstream\nendobj\n7 0 obj\n<<>>\nstream\r\nxref\ntrailer\n%%EOF\x80', 'latin1');
const stream = (dictionary, data) => Buffer.concat([
  Buffer.from(`<<${dictionary}>> stream\n`, 'latin1'), data, Buffer.from('\nendstream', 'latin1'),
]);

/** Object number to value. 5 is free, and 6 is the length of the stream in 4. */
const OBJECTS = {
  1: '<</Title <FEFF0048>\n/Creator (a \\) b endobj)>>',
  2: '<</Type /Catalog\n/Pages 3 0 R\n/Lang (vi)>>',
  3: '<</Type /Pages\n/Count 0\n/Kids []>>',
  4: stream('/Length 6 0 R', BINARY),
  6: String(BINARY.length),
  7: '[2 0 R 3 0 R]',
  8: '42',
  9: stream(`/Length ${BINARY.length}`, BINARY),
};

/** A PDF as Chrome writes one: plain objects, one xref table, a trailer. */
function chromePdf({ objects = OBJECTS, trailer = '/Root 2 0 R\n/Info 1 0 R', version = '1.4' } = {}) {
  const size = Math.max(...Object.keys(objects).map(Number)) + 1;
  const parts = [Buffer.from(`%PDF-${version}\n%\xd3\xeb\xe9\xe1\n`, 'latin1')];
  let length = parts[0].length;
  const offsets = {};
  for (const [number, value] of Object.entries(objects)) {
    offsets[number] = length;
    parts.push(Buffer.concat([Buffer.from(`${number} 0 obj\n`), Buffer.from(value), Buffer.from('\nendobj\n')]));
    length += parts.at(-1).length;
  }
  const rows = Array.from({ length: size }, (_, number) => offsets[number] === undefined
    ? `0000000000 ${number === 0 ? '65535' : '00000'} f \n`
    : `${String(offsets[number]).padStart(10, '0')} 00000 n \n`);
  parts.push(Buffer.from(
    `xref\n0 ${size}\n${rows.join('')}trailer\n<</Size ${size}\n${trailer}>>\nstartxref\n${length}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(parts);
}

/** A reader of PDF 1.5 cross-reference and object streams, written apart from the packer. */
function readPacked(bytes) {
  const text = bytes.toString('latin1');
  const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)[1]);
  /** The stream object at an offset: its dictionary and its data, by its `/Length`. */
  const streamAt = (offset) => {
    const head = /^(\d+) 0 obj\n<<([\s\S]*?)>> stream\n/.exec(text.slice(offset));
    const [whole, number, dictionary] = head;
    const from = offset + whole.length;
    const length = Number(/\/Length (\d+)/.exec(dictionary)[1]);
    expect(text.slice(from + length, from + length + 18)).toBe('\nendstream\nendobj\n');
    return { number: Number(number), dictionary, data: bytes.subarray(from, from + length) };
  };

  const xref = streamAt(start);
  const widths = /\/W \[(\d+) (\d+) (\d+)\]/.exec(xref.dictionary).slice(1).map(Number);
  const size = Number(/\/Size (\d+)/.exec(xref.dictionary)[1]);
  const table = inflateSync(xref.data);
  const width = widths.reduce((sum, each) => sum + each);
  expect(table.length).toBe(size * width);
  const entries = Array.from({ length: size }, (_, number) => {
    let at = number * width;
    return widths.map((each) => {
      const value = table.readUIntBE(at, each);
      at += each;
      return value;
    });
  });

  const read = (number) => {
    const [type, place, index] = entries[number];
    if (type === 1) {
      expect(text.slice(place).startsWith(`${number} 0 obj\n`)).toBe(true);
      // Copied from the input: its bytes are compared whole.
      const from = place + `${number} 0 obj\n`.length;
      const to = from + Buffer.byteLength(OBJECTS[number]);
      expect(text.slice(to, to + 8)).toBe('\nendobj\n');
      return bytes.subarray(from, to);
    }
    expect(type).toBe(2);
    expect(entries[place][0]).toBe(1);
    const container = streamAt(entries[place][1]);
    expect(container.dictionary).toContain('/Type /ObjStm');
    const first = Number(/\/First (\d+)/.exec(container.dictionary)[1]);
    const count = Number(/\/N (\d+)/.exec(container.dictionary)[1]);
    const data = inflateSync(container.data).toString('latin1');
    const head = data.slice(0, first).trim().split(/\s+/).map(Number);
    expect(head).toHaveLength(2 * count);
    expect(head[2 * index]).toBe(number);
    const end = index + 1 < count ? first + head[2 * index + 3] : data.length;
    return data.slice(first + head[2 * index + 1], end).trim();
  };
  return { text, xref, entries, size, read };
}

describe('packPdf', () => {
  it('keeps every object under its number, and streams byte for byte', () => {
    const packed = readPacked(packPdf(chromePdf()));
    for (const [number, value] of Object.entries(OBJECTS)) {
      expect(packed.read(Number(number)).toString('latin1')).toBe(value.toString('latin1'));
    }
  });

  it('leaves an object that is only a reference plain, as the standard asks', () => {
    const objects = { ...OBJECTS, 8: '2 0 R' };
    const bytes = packPdf(chromePdf({ objects }));
    expect(bytes.toString('latin1')).toContain('\n8 0 obj\n2 0 R\nendobj\n');
    expect(readPacked(bytes).entries[8][0]).toBe(1);
  });

  it('writes a cross-reference stream with the three kinds of entry', () => {
    const { text, xref, entries, size } = readPacked(packPdf(chromePdf()));
    expect(entries[0]).toEqual([0, 0, 65535]);
    expect(entries[5]).toEqual([0, 0, 0]);
    // 6 stays plain: a reader needs the length of the stream in 4 to find its end.
    expect(entries.slice(1, 10).map(([type]) => type)).toEqual([2, 2, 2, 1, 0, 1, 2, 2, 1]);
    // One object stream and the cross-reference stream itself come after the old objects.
    expect(size).toBe(12);
    expect(entries.slice(10).map(([type]) => type)).toEqual([1, 1]);
    expect(xref.number).toBe(11);
    expect(xref.dictionary).toContain('/Type /XRef');
    expect(xref.dictionary).toContain('/Root 2 0 R');
    expect(xref.dictionary).toContain('/Info 1 0 R');
    expect(text).not.toContain('\ntrailer\n<<');
  });

  it('keeps the /ID of the trailer', () => {
    const id = '/ID [<0A1B> (c\\)])]';
    const { xref } = readPacked(packPdf(chromePdf({ trailer: `/Root 2 0 R\n${id}` })));
    expect(xref.dictionary).toContain(id);
    expect(xref.dictionary).not.toContain('/Info');
  });

  it.each([['1.4', '1.5'], ['1.7', '1.7']])('turns a %s header into %s and keeps the rest', (from, to) => {
    const packed = packPdf(chromePdf({ version: from }));
    expect(packed.subarray(0, 15).toString('latin1')).toBe(`%PDF-${to}\n%\xd3\xeb\xe9\xe1\n`);
  });

  it('fills as many object streams as it needs', () => {
    const many = Object.fromEntries(Array.from({ length: 450 }, (_, index) => [index + 1, `<</N ${index}>>`]));
    const packed = readPacked(packPdf(chromePdf({ objects: many, trailer: '/Root 1 0 R' })));
    for (const number of Object.keys(many)) expect(packed.read(Number(number))).toBe(many[number]);
    expect(packed.size).toBe(451 + 3 + 1);
  });

  it('gives the same output for the same input', () => {
    expect(packPdf(chromePdf()).equals(packPdf(chromePdf()))).toBe(true);
  });

  const broken = (change) => Buffer.from(change(chromePdf().toString('latin1')), 'latin1');

  it.each([
    ['its own output', () => packPdf(chromePdf()), /cross-reference stream/],
    ['an encrypted file', () => chromePdf({ trailer: '/Root 2 0 R\n/Encrypt 8 0 R' }), /encrypted/],
    ['a second xref section', () => chromePdf({ trailer: '/Root 2 0 R\n/Prev 17' }), /more than one xref section/],
    ['a hybrid file', () => chromePdf({ trailer: '/Root 2 0 R\n/XRefStm 17' }), /more than one xref section/],
    ['no /Root', () => chromePdf({ trailer: '/Info 1 0 R' }), /\/Root/],
    ['an /ID it cannot read', () => chromePdf({ trailer: '/Root 2 0 R\n/ID 8 0 R' }), /\/ID/],
    ['a file that is not a PDF', () => Buffer.from('pdf 1'), /not a PDF 1/],
    ['a cut file', () => chromePdf().subarray(0, -20), /startxref/],
    ['a wrong startxref', () => broken((text) => text.replace(/startxref\n\d+/, 'startxref\n20')), /offset/],
    ['a wrong object offset', () => broken((text) => text.replace('0000000015 00000 n', '0000000016 00000 n')),
      /object 1 is not at its offset/],
    ['a generation above 0', () => broken((text) => text.replace('0000000015 00000 n', '0000000015 00001 n')),
      /generation/],
    ['a table shorter than it says', () => broken((text) => text.replace('xref\n0 10', 'xref\n0 11')), /xref table/],
    ['an object the table leaves out', () => broken((text) => text.replace(/\d{10} 00000 n (?=\n\d{10} 00000 n \ntrailer)/,
      '0000000000 00000 f ')), /more than one object/],
    ['an object without its end', () => broken((text) => text.replace('42\nendobj', '42\nendobi')), /endobj/],
  ])('refuses %s', (_, input, message) => {
    expect(() => packPdf(input())).toThrow(message);
  });
});

describe('finishPdf, the last step of printing in guide:build', () => {
  /** A PDF with what the build asks of one, and `count` objects of `bytes` each. */
  const guidePdf = (count, padding) => chromePdf({
    objects: {
      1: '<</Type /Catalog /Outlines 3 0 R /ToUnicode 3 0 R>>',
      2: '<</Type /Page>>',
      ...Object.fromEntries(Array.from({ length: count }, (_, index) => [index + 3, `<</T (${padding(index)})>>`])),
    },
    trailer: '/Root 1 0 R',
  });

  it('holds the size limit against the packed file, not the printed one', () => {
    const printed = guidePdf(50, () => 'x'.repeat(50_000));
    expect(printed.length).toBeGreaterThan(MAX_PDF_BYTES);
    const { pdf, pages } = finishPdf(printed, pdfFacts(printed), 'a.pdf');
    expect(pdf.length).toBeLessThan(MAX_PDF_BYTES);
    expect(pages).toBe(1);
  });

  it('refuses a file that is still over the limit when packed', () => {
    let seed = 1;
    const noise = () => Array.from({ length: 60_000 }, () => {
      seed = (seed * 48271) % 2147483647;
      return String.fromCharCode(97 + (seed % 26));
    }).join('');
    const printed = guidePdf(70, noise);
    expect(() => finishPdf(printed, pdfFacts(printed), 'a.pdf')).toThrow(/^a\.pdf: it is \d+ bytes; the limit is 2097152/);
  });
});
