import { deflateSync, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { compactContent, compactPages } from '../../tools/guide/compact-content.mjs';

/** Every glyph of both fonts is half an em wide, but glyph 0009 of F1, which is a whole one. */
const FONTS = new Map([
  ['F1', (glyph) => (glyph === 9 ? 1000 : 500)],
  ['F2', () => 500],
]);
const compact = (lines) => compactContent(`${lines.join('\n')}\n`, FONTS).trimEnd().split('\n');

/** CSS pixels to points, which is how Chrome starts a page. */
const PIXELS = '.75 0 0 -.75 0 842 cm';

describe('compactContent: text', () => {
  const block = (...body) => ['BT', '/F1 10 Tf', '1 0 0 -1 20 100 Tm', ...body, 'ET'];

  it('writes the glyphs of one line as one string, with an adjustment where the font\'s width is not the step', () => {
    expect(compact([PIXELS, ...block(
      '<0001> Tj',
      '5 0 Td <0002> Tj',
      // 0.3 closer than the width of 0002, which is 30 thousandths of the size.
      '4.69999981 0 Td <0003> Tj',
    )])).toEqual([PIXELS, ...block('[<00010002>30<0003>] TJ')]);
  });

  it('writes a plain string when no glyph needs an adjustment', () => {
    expect(compact([PIXELS, ...block('<0009> Tj', '10 0 Td <0002> Tj', '5.0000001 0 Td <0003> Tj')]))
      .toEqual([PIXELS, ...block('<000900020003> Tj')]);
  });

  it('keeps the place of a first glyph that is away from the start', () => {
    expect(compact([PIXELS, ...block('51.394135 0 Td <0001> Tj', '5 0 Td <0002> Tj')]))
      .toEqual([PIXELS, ...block('51.39 0 Td <00010002> Tj')]);
  });

  it('moves to another height from the start of the line it left', () => {
    expect(compact([PIXELS, ...block('<0001> Tj', '5 0 Td <0002> Tj', '5 -2 Td <0003> Tj', '5 2 Td <0004> Tj')]))
      .toEqual([PIXELS, ...block('<00010002> Tj', '10 -2 Td <0003> Tj', '5 2 Td <0004> Tj')]);
  });

  it('joins the blocks of one line, which Chrome splits at every change of font', () => {
    expect(compact([
      PIXELS,
      ...block('<0001> Tj', '5 0 Td <0002> Tj'),
      'BT', '/F2 10 Tf', '1 0 0 -1 20 100 Tm', '10 0 Td <0003> Tj', 'ET',
      'BT', '/F1 10 Tf', '1 0 0 -1 20 100 Tm', '18 0 Td <0004> Tj', 'ET',
    ])).toEqual([
      PIXELS,
      // 0003 follows 0002 at once, so only its font is set. 0004 is 3 further on.
      ...block('<00010002> Tj', '/F2 10 Tf', '<0003> Tj', '/F1 10 Tf', '18 0 Td <0004> Tj'),
    ]);
  });

  it('does not join blocks of different lines, or with something between them', () => {
    const other = ['BT', '/F1 10 Tf', '1 0 0 -1 20 120 Tm', '<0002> Tj', 'ET'];
    expect(compact([PIXELS, ...block('<0001> Tj'), ...other])).toEqual([PIXELS, ...block('<0001> Tj'), ...other]);
    const apart = [...block('<0001> Tj'), '0 0 0 rg', ...block('5 0 Td <0002> Tj')];
    expect(compact([PIXELS, ...apart])).toEqual([PIXELS, ...apart]);
  });

  it.each([
    ['an operator it does not know', block('<0001> Tj', '2 Tr', '5 0 Td <0002> Tj')],
    ['a font it has no widths for', ['BT', '/F7 10 Tf', '1 0 0 -1 20 100 Tm', '<0001> Tj', '5 0 Td <0002> Tj', 'ET']],
    ['a glyph before any font', ['BT', '1 0 0 -1 20 100 Tm', '<0001> Tj', 'ET']],
  ])('leaves a text block with %s as it is', (_, lines) => {
    expect(compact([PIXELS, ...lines])).toEqual([PIXELS, ...lines]);
  });

  it.each(['1 Tc', '2 Tw', '90 Tz'])('leaves all text as it is in a stream that sets %s', (spacing) => {
    const lines = [PIXELS, spacing, ...block('<0001> Tj', '5 0 Td <0002> Tj')];
    expect(compact(lines)).toEqual(lines);
  });
});

describe('compactContent: paths', () => {
  /** The arc from `from` to `to` degrees about (cx, cy), in equal curves, as Chrome writes a rounded corner. */
  const arc = (cx, cy, r, from, to, parts = 4) => Array.from({ length: parts }, (_, index) => {
    const step = ((to - from) / parts) * (Math.PI / 180);
    const a = from * (Math.PI / 180) + index * step;
    const k = (4 / 3) * Math.tan(step / 4);
    const at = (angle) => [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
    const [x0, y0] = at(a);
    const [x3, y3] = at(a + step);
    return [x0 - k * r * Math.sin(a), y0 + k * r * Math.cos(a), x3 + k * r * Math.sin(a + step),
      y3 - k * r * Math.cos(a + step), x3, y3].map((value) => value.toFixed(7)).join(' ') + ' c';
  });

  it('draws a quarter circle that is cut in four with one curve, from a side to the top', () => {
    // Centre (10, 10), from (0, 10) to (10, 0): the tangent is upright at the start.
    expect(compact([PIXELS, '0 10 m', ...arc(10, 10, 10, 180, 270), '20 0 l']))
      .toEqual([PIXELS, '0 10 m', '0 4.48 4.48 0 10 0 c', '20 0 l']);
  });

  it('does so for one that leaves along the flat, and for both corners of a side', () => {
    const lines = compact([PIXELS, '10 0 m', ...arc(10, 10, 10, 270, 360), '20 30 l', ...arc(10, 30, 10, 0, 90), 'h']);
    expect(lines).toEqual([PIXELS, '10 0 m', '15.52 0 20 4.48 20 10 c', '20 30 l', '20 35.52 15.52 40 10 40 c', 'h']);
  });

  it.each([2, 8, 16])('does so for a corner cut in %i, as Chrome writes smaller and larger ones', (parts) => {
    expect(compact([PIXELS, '0 10 m', ...arc(10, 10, 10, 180, 270, parts)]))
      .toEqual([PIXELS, '0 10 m', '0 4.48 4.48 0 10 0 c']);
  });

  it('does so for an elliptical corner as Chrome writes it, which strays a little from a true ellipse', () => {
    const corner = [
      '250.49998 50863.93 250.39758 50864.379 250.19279 50864.813 c',
      '249.98801 50865.242 249.69643 50865.625 249.31804 50865.961 c',
      '248.93964 50866.289 248.50323 50866.543 248.00883 50866.723 c',
      '247.51443 50866.902 246.99968 50866.996 246.46457 50867 c',
    ];
    expect(compact([PIXELS, '250.5 50863.465 l', ...corner]))
      .toEqual([PIXELS, '250.5 50863.46 l', '250.5 50865.42 248.69 50867 246.46 50867 c']);
  });

  it('keeps four curves that are not a quarter of an ellipse', () => {
    const wave = ['1 2 3 4 5 5 c', '6 6 7 4 8 3 c', '9 2 10 4 11 5 c', '12 6 13 4 14 0 c'];
    expect(compact([PIXELS, '0 0 m', ...wave])).toEqual([PIXELS, '0 0 m', ...wave]);
  });

  it('keeps the curves when it does not know where they start', () => {
    const curves = arc(10, 10, 10, 180, 270);
    expect(compact([PIXELS, ...curves])).toHaveLength(5);
  });

  it('rounds to what can still be seen at the scale that draws the path', () => {
    expect(compact([PIXELS, '1.23456789 -0.5000001 m', '.123456 100.999999 30 40 re'])[1]).toBe('1.23 -.5 m');
    // One unit is 100 points here.
    expect(compact(['100 0 0 100 0 0 cm', '1.23456789 2 l'])).toEqual(['100 0 0 100 0 0 cm', '1.2346 2 l']);
    // The scale goes with q and Q.
    expect(compact(['q', '100 0 0 100 0 0 cm', '1.23456789 2 l', 'Q', '1.23456789 2 l']))
      .toEqual(['q', '100 0 0 100 0 0 cm', '1.2346 2 l', 'Q', '1.23 2 l']);
  });

  it('never rounds a matrix, a font size or a colour', () => {
    const lines = ['.23999999 0 0 -.23999999 0 841.91998 cm', '.4863 .2275 .9294 RG', 'BT', '/F1 16.6599998 Tf',
      '1 0 0 -1 81.453125 50860 Tm', '<0001> Tj', 'ET'];
    expect(compact(lines)).toEqual(lines);
  });
});

describe('compactPages', () => {
  const object = (number, body) => ({
    number, body, stream: body.endsWith('endstream'), plain: `${number} 0 obj\n${body}\nendobj\n`,
  });
  const stream = (number, text) => {
    const data = deflateSync(Buffer.from(text, 'latin1'));
    return object(number, `<</Filter /FlateDecode\n/Length ${data.length}>> stream\n${data.toString('latin1')}\nendstream`);
  };
  const contentOf = (body) => {
    const length = Number(/\/Length (\d+)/.exec(body)[1]);
    const from = body.indexOf('stream\n') + 7;
    expect(body.slice(from + length)).toBe('\nendstream');
    return inflateSync(Buffer.from(body.slice(from, from + length), 'latin1')).toString('latin1');
  };
  const text = 'BT\n/F9 10 Tf\n1 0 0 -1 0 0 Tm\n<0001> Tj\n5 0 Td <0002> Tj\nET\n';
  const page = object(1, '<</Type /Page\n/Resources <</Font <</F9 2 0 R>>>>\n/Contents 4 0 R>>');
  const font = object(2, '<</Type /Font\n/Subtype /Type0\n/Encoding /Identity-H\n/DescendantFonts [3 0 R]>>');
  const widths = object(3, '<</Type /Font\n/Subtype /CIDFontType2\n/W [0 [600] 1 3 500]\n/DW 700>>');

  it('shortens the content of a page with the widths of the page\'s fonts, and nothing else', () => {
    const other = stream(5, text);
    const [newPage, newFont, newWidths, content, untouched] = compactPages([page, font, widths, stream(4, text), other]);
    expect([newPage, newFont, newWidths, untouched]).toEqual([page, font, widths, other]);
    expect(contentOf(content.body)).toContain('<00010002> Tj');
    expect(content).toMatchObject({ number: 4, stream: true, plain: `4 0 obj\n${content.body}\nendobj\n` });
  });

  it('reads both forms of a list of widths, and the width of the glyphs it leaves out', () => {
    // Glyph 0 is 600, 1 to 3 are 500 and every other 700: each step below is its glyph's width.
    const lines = 'BT\n/F9 10 Tf\n1 0 0 -1 0 0 Tm\n<0000> Tj\n6 0 Td <0003> Tj\n5 0 Td <0008> Tj\n7 0 Td <0001> Tj\nET\n';
    const [, , , content] = compactPages([page, font, widths, stream(4, lines)]);
    expect(contentOf(content.body)).toContain('<0000000300080001> Tj');
  });

  it('leaves a content stream in another form as it is', () => {
    const plain = object(4, `<</Length ${text.length}>> stream\n${text}\nendstream`);
    expect(compactPages([page, font, widths, plain])[3]).toBe(plain);
  });
});
