/*
 * Writes what Chrome draws on a page in fewer bytes, so that it looks the same (#145). Pictures and
 * fonts are not touched. On a page of the guide Chrome spends most of its bytes on three things:
 *   - it places every letter with an operator of its own: the letters of a line go into one string,
 *     with an adjustment only where a step differs from the letter's width;
 *   - it draws a rounded corner as two to sixteen curves: one curve draws the same;
 *   - it writes coordinates to nine digits: they are kept to 1/200 of a point.
 * Anything written in another form than Chrome's is left as it is.
 */
import { deflateSync, inflateSync } from 'node:zlib';

/** @typedef {Map<string, (glyph: number) => number>} Fonts Widths in thousandths, by resource name. */
/** @typedef {{ number: number, body: string, stream: boolean, plain: string }} PdfObject */

const NUMBER = '-?(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
const PATH = new RegExp(`^((?:${NUMBER} )+)(m|l|c|v|y|re|cm)$`);
const OPERANDS = { m: 2, l: 2, c: 6, v: 4, y: 4, re: 4, cm: 6 };
const FONT = new RegExp(`^/(\\S+) (${NUMBER}) Tf$`);
const MATRIX = new RegExp(`^(?:${NUMBER} ){6}Tm$`);
const GLYPHS = new RegExp(`^(?:(${NUMBER}) (${NUMBER}) Td )?<((?:[\\dA-F]{4})+)> Tj$`);
/** Character spacing, word spacing and horizontal scale would move the letters inside a string. */
const SPACING = new RegExp(`(?:^|\\n)${NUMBER} T[cwz](?:\\n|$)`);
/** How far, in control points' distance from the corner, one curve stands for a quarter of a circle. */
const KAPPA = 0.5522847498;

/** The linear part of `matrix` applied before `base`. A translation does not change a scale. */
const multiply = ([a, b, c, d], [e, f, g, h]) => [a * e + b * g, a * f + b * h, c * e + d * g, c * f + d * h];
/** The decimals that keep a coordinate within half of 1/100 point, at the scale that draws it. */
const decimalsFor = ([a, b, c, d]) =>
  Math.min(6, Math.max(2, Math.ceil(Math.log10(Math.max(Math.hypot(a, b), Math.hypot(c, d)) / 0.01))));
const round = (value, decimals) => Math.round(value * 10 ** decimals) / 10 ** decimals;
/** Written as short as a PDF allows: no zero before the point, and no exponent. */
const format = (value, decimals) =>
  value.toFixed(decimals).replace(/\.?0+$/, '').replace(/^(-?)0\./, '$1.').replace(/^-0$/, '0');

/**
 * The corner that one curve can be drawn towards in place of these, when together they are a quarter
 * of an ellipse that starts and ends along the axes.
 * @param {[number, number]} from
 * @param {number[][]} curves Each with the six operands of `c`.
 * @returns {[number, number] | undefined}
 */
function cornerOf(from, curves) {
  const [x0, y0] = from;
  const last = curves[curves.length - 1];
  const [x1, y1] = last.slice(4);
  const rx = Math.abs(x1 - x0);
  const ry = Math.abs(y1 - y0);
  if (!(rx > 0.01 && ry > 0.01)) return undefined;
  const near = (a, b, radius) => Math.abs(a - b) <= radius * 0.005;
  const upright = near(curves[0][0], x0, rx);
  const flat = near(curves[0][1], y0, ry);
  if (upright === flat) return undefined;
  if (upright ? !near(last[3], y1, ry) : !near(last[2], x1, rx)) return undefined;
  const corner = upright ? [x0, y1] : [x1, y0];
  const [cx, cy] = upright ? [x1, y0] : [x0, y1];
  // Chrome's curves stray up to 0.21 % of the radius from a true ellipse.
  const onIt = (x, y) => Math.abs(Math.hypot((x - cx) / rx, (y - cy) / ry) - 1) <= 0.0025
    && (x - x0) * (x - x1) <= rx * rx * 0.001 && (y - y0) * (y - y1) <= ry * ry * 0.001;
  let [x, y] = from;
  for (const [ax, ay, bx, by, ex, ey] of curves) {
    if (!onIt((x + 3 * ax + 3 * bx + ex) / 8, (y + 3 * ay + 3 * by + ey) / 8) || !onIt(ex, ey)) return undefined;
    [x, y] = [ex, ey];
  }
  return corner;
}

/** The corner and end of the quarter ellipse that the curves at `index` draw, and how many there are. */
function quarterAt(lines, index, from) {
  const curves = [];
  // Chrome cuts a larger corner into more curves. A part of a quarter does not end along an axis.
  for (const count of [2, 4, 8, 16]) {
    while (curves.length < count) {
      const operator = operatorOf(lines[index + curves.length] ?? '');
      if (operator?.name !== 'c') return undefined;
      curves.push(operator.values);
    }
    const corner = cornerOf(from, curves);
    if (corner) return { corner, end: curves[count - 1].slice(4), count };
  }
  return undefined;
}

/** A path or matrix operator, or `undefined` for any other line. */
function operatorOf(line) {
  const match = PATH.exec(line);
  if (!match) return undefined;
  const values = match[1].trim().split(' ').map(Number);
  return values.length === OPERANDS[match[2]] ? { name: match[2], values } : undefined;
}

/**
 * The letters of the `BT` … `ET` block that starts at `start`, placed from the block's own origin.
 * `undefined` when the block holds anything but what Chrome writes.
 * @param {string[]} lines
 * @param {number} start
 * @param {Fonts} fonts
 */
function textBlock(lines, start, fonts) {
  if (lines[start] !== 'BT') return undefined;
  const pieces = [];
  let matrix;
  let font;
  let used = true;
  let line = [0, 0];
  let at = [0, 0];
  for (let index = start + 1; index < lines.length; index += 1) {
    const text = lines[index];
    let match;
    if (text === 'ET') return matrix && used && pieces.length > 0 ? { matrix, pieces, end: index } : undefined;
    if ((match = FONT.exec(text))) {
      font = { operator: text, size: Number(match[2]), width: fonts.get(match[1]) };
      used = false;
    } else if (MATRIX.test(text) && !matrix && pieces.length === 0) {
      matrix = text;
    } else if ((match = GLYPHS.exec(text)) && matrix && font?.width && font.size > 0) {
      const [, x, y, hex] = match;
      if (x !== undefined) {
        line = [line[0] + Number(x), line[1] + Number(y)];
        at = line;
      }
      let width = 0;
      for (let i = 0; i < hex.length; i += 4) width += font.width(Number.parseInt(hex.slice(i, i + 4), 16));
      width *= font.size / 1000;
      pieces.push({ font, x: at[0], y: at[1], hex, width });
      at = [at[0] + width, at[1]];
      used = true;
    } else return undefined;
  }
  return undefined;
}

/** One block for letters that share a text matrix, in as few operators as their places allow. */
function writeText({ matrix, pieces }, ctm) {
  const decimals = decimalsFor(multiply(matrix.split(' ').slice(0, 4).map(Number), ctm));
  let { font } = pieces[0];
  const output = ['BT', font.operator, matrix];
  // Where the written block has put the start of its line, and the next letter.
  let line = [0, 0];
  let at = [0, 0];
  let run;
  let move = '';
  const flush = () => {
    if (!run) return;
    output.push(`${move}${run.length === 1 ? `<${run[0]}> Tj`
      : `[${run.map((part) => (typeof part === 'string' ? `<${part}>` : part)).join('')}] TJ`}`);
    run = undefined;
    move = '';
  };
  for (const piece of pieces) {
    if (piece.font.operator !== font.operator) {
      flush();
      font = piece.font;
      output.push(font.operator);
    }
    /** A distance in the thousandths of the font size that `TJ` counts in. */
    const thousandths = (distance) => Math.round((distance * 1000) / font.size);
    const level = thousandths(piece.y - at[1]) === 0;
    if (run && level) {
      const adjust = thousandths(at[0] - piece.x);
      if (adjust === 0) run[run.length - 1] += piece.hex;
      else run.push(adjust, piece.hex);
      at = [at[0] - (adjust * font.size) / 1000, at[1]];
    } else {
      flush();
      if (!level || thousandths(piece.x - at[0]) !== 0) {
        const by = [round(piece.x - line[0], decimals), round(piece.y - line[1], decimals)];
        move = `${format(by[0], decimals)} ${format(by[1], decimals)} Td `;
        line = [line[0] + by[0], line[1] + by[1]];
        at = line;
      }
      run = [piece.hex];
    }
    at = [at[0] + piece.width, at[1]];
  }
  flush();
  output.push('ET');
  return output;
}

/**
 * The same page content, shorter. Takes a whole content stream, as it starts with no transformation.
 * @param {string} content One character per byte.
 * @param {Fonts} fonts The fonts whose text may be rewritten.
 * @returns {string}
 */
export function compactContent(content, fonts) {
  const lines = content.split('\n');
  const usable = SPACING.test(content) ? new Map() : fonts;
  const output = [];
  const saved = [];
  let ctm = [1, 0, 0, 1];
  // The current point of the path, and where its subpath started, when known.
  let point;
  let start;
  for (let index = 0; index < lines.length; index += 1) {
    const text = lines[index];
    const block = textBlock(lines, index, usable);
    if (block) {
      for (let next; (next = textBlock(lines, block.end + 1, usable)) && next.matrix === block.matrix;) {
        for (const piece of next.pieces) block.pieces.push(piece);
        block.end = next.end;
      }
      output.push(...writeText(block, ctm));
      index = block.end;
      continue;
    }
    const operator = operatorOf(text);
    if (!operator) {
      if (text === 'q') saved.push(ctm);
      else if (text === 'Q') ctm = saved.pop() ?? ctm;
      else if (text === 'h') point = start;
      // Another operator may paint and end the path. `m` or `re` starts the next one.
      else point = undefined;
      output.push(text);
      continue;
    }
    const { name, values } = operator;
    if (name === 'cm') {
      ctm = multiply(values.slice(0, 4), ctm);
      output.push(text);
      continue;
    }
    const decimals = decimalsFor(ctm);
    const write = (operands) => output.push(`${operands.map((value) => format(value, decimals)).join(' ')} ${name}`);
    let written = values;
    const quarter = name === 'c' && point && quarterAt(lines, index, point);
    if (quarter) {
      const control = (from) => from.map((value, axis) => value + KAPPA * (quarter.corner[axis] - value));
      written = [...control(point), ...control(quarter.end), ...quarter.end];
      index += quarter.count - 1;
    }
    write(written);
    if (name === 're') [point, start] = [written.slice(0, 2), written.slice(0, 2)];
    else {
      point = written.slice(-2);
      if (name === 'm') start = point;
    }
  }
  return output.join('\n');
}

/** The widths of a Type0 font with two bytes to a letter, or `undefined` for any other font. */
function widthsOf(objects, number) {
  const font = objects.get(number)?.body;
  if (!font || !/\/Subtype\s*\/Type0\b/.test(font) || !/\/Encoding\s*\/Identity-H\b/.test(font)) return undefined;
  const descendant = objects.get(Number(/\/DescendantFonts\s*\[\s*(\d+) 0 R\s*\]/.exec(font)?.[1]))?.body;
  if (!descendant || /\/W\s+\d+ 0 R/.test(descendant)) return undefined;
  const other = Number(/\/DW\s+([\d.]+)/.exec(descendant)?.[1] ?? 1000);
  const widths = new Map();
  // `first [w1 w2 …]` or `first last width`, one after another.
  const list = /\/W\s*\[((?:[^[\]]|\[[^\]]*\])*)\]/.exec(descendant)?.[1].match(/\[|\]|[^\s[\]]+/g) ?? [];
  for (let index = 0; index < list.length;) {
    const first = Number(list[index]);
    if (list[index + 1] === '[') {
      let glyph = first;
      for (index += 2; index < list.length && list[index] !== ']'; index += 1) widths.set(glyph++, Number(list[index]));
      index += 1;
    } else {
      for (let glyph = first; glyph <= Number(list[index + 1]); glyph += 1) widths.set(glyph, Number(list[index + 2]));
      index += 3;
    }
  }
  return (glyph) => widths.get(glyph) ?? other;
}

/** A page's fonts by resource name, as far as their widths can be read. */
function fontsOf(objects, page) {
  const own = /\/Resources\s+(\d+) 0 R/.exec(page)?.[1];
  const resources = own ? objects.get(Number(own))?.body ?? '' : page;
  const list = /\/Font\s*<<([^<>]*)>>/.exec(resources)?.[1] ?? '';
  return new Map([...list.matchAll(/\/(\S+)\s+(\d+) 0 R/g)]
    .map(([, name, number]) => [name, widthsOf(objects, Number(number))])
    .filter(([, widths]) => widths));
}

/** The object with its compressed content rewritten, or as it is when its form is not Chrome's. */
function compactStream(object, fonts) {
  const head = /^<<\/Filter \/FlateDecode\s+\/Length (\d+)>> stream\r?\n/.exec(object.body);
  if (!head) return object;
  const data = object.body.slice(head[0].length, head[0].length + Number(head[1]));
  const content = inflateSync(Buffer.from(data, 'latin1')).toString('latin1');
  const packed = deflateSync(Buffer.from(compactContent(content, fonts), 'latin1'), { level: 9 });
  const body = `<</Filter /FlateDecode\n/Length ${packed.length}>> stream\n${packed.toString('latin1')}\nendstream`;
  return { ...object, body, plain: `${object.number} 0 obj\n${body}\nendobj\n` };
}

/**
 * The objects of a PDF with the content of every page written shorter.
 * @param {PdfObject[]} objects As `packPdf` cuts them out of the file.
 * @returns {PdfObject[]}
 */
export function compactPages(objects) {
  const byNumber = new Map(objects.map((object) => [object.number, object]));
  const contents = new Map();
  for (const { body, stream } of objects) {
    if (stream || !/\/Type\s*\/Page\b/.test(body)) continue;
    // A list of streams shares its state from one to the next: Chrome writes a single one.
    const number = /\/Contents\s+(\d+) 0 R/.exec(body)?.[1];
    if (number) contents.set(Number(number), fontsOf(byNumber, body));
  }
  return objects.map((object) => (contents.has(object.number)
    ? compactStream(object, contents.get(object.number)) : object));
}
