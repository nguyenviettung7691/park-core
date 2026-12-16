import type { StageId, VehicleId } from '../contracts';
import { vi } from '../messages';

/*
 * Per-lesson menu drawings (UI batch 02, #37). Top-down, front of a car points
 * up unless rotated. Each drawing follows src/lessons/scenarios.ts: lessons 2
 * and 6 are straight reverses; lesson 6 has one neighbouring car, pillars and a
 * wheel stop; lesson 3 pulls forward into a lay-by off the park road (drawn
 * along the long axis); lessons 4 and 9 park against the right curb; lesson 5
 * reverses into the alley bay on the right, ahead of a parked car (also drawn
 * along the long axis); lesson 7 turns forward off the car park aisle into a 60-degree bay on
 * the right while a car crosses behind; lesson 8 reverses into a gap on the right-hand kerb of a
 * two-way street, with pedestrians behind. Ids use an `ls-`
 * prefix so they never collide with other illustrations in the document.
 */

const PLAYER_SIZE: Readonly<Record<VehicleId, readonly [number, number]>> = {
  sedan: [46, 100],
  cuv: [52, 106],
};
const PARKED: readonly [number, number] = [44, 96];
const MONO = "'JetBrains Mono', ui-monospace, monospace";

interface CarOptions {
  readonly cx: number;
  readonly cy: number;
  readonly size: readonly [number, number];
  /** Degrees; 0 = front up, 180 = front down. */
  readonly angle?: number;
  readonly player?: boolean;
  readonly cuv?: boolean;
  readonly reversing?: boolean;
  readonly part?: string;
  readonly indicatorRight?: boolean;
}

function car({ cx, cy, size: [w, l], angle = 0, player = false, cuv = false, reversing = false,
  part = player ? 'player' : 'parked', indicatorRight = false }: CarOptions): string {
  const x = -w / 2;
  const y = -l / 2;
  const rx = Math.round(w * (cuv ? 0.22 : 0.28));
  const cabinY = Math.round(l * (cuv ? 0.22 : 0.25));
  const cabinH = Math.round(l * (cuv ? 0.64 : 0.56));
  const roofY = Math.round(l * (cuv ? 0.34 : 0.37));
  const roofH = Math.round(l * (cuv ? 0.42 : 0.33));
  const tyre = (tx: number, ty: number) =>
    `<rect x="${tx}" y="${ty}" width="4" height="${Math.round(l * 0.16)}" rx="2" fill="#09080f"/>`;
  const sizeAttrs = player ? ` data-width="${w}" data-length="${l}"` : '';
  return `
    <g data-part="${part}"${sizeAttrs} transform="translate(${cx} ${cy}) rotate(${angle})"${player ? '' : ' opacity=".7"'}>
      ${tyre(x - 3, y + Math.round(l * 0.16))}${tyre(x + w - 1, y + Math.round(l * 0.16))}
      ${tyre(x - 3, y + Math.round(l * 0.68))}${tyre(x + w - 1, y + Math.round(l * 0.68))}
      ${player ? `<path d="M${x} ${y + l * 0.29}l-5 3 1 4 4-2z M${x + w} ${y + l * 0.29}l5 3-1 4-4-2z" fill="#e2e8f0"/>` : ''}
      <rect x="${x}" y="${y}" width="${w}" height="${l}" rx="${rx}"
        fill="${player ? 'url(#ls-player-body)' : '#252036'}" stroke="${player ? '#fff' : '#5b507a'}" stroke-width="${player ? 1.4 : 1}"/>
      <rect x="${x + Math.round(w * 0.15)}" y="${y + cabinY}" width="${Math.round(w * 0.7)}" height="${cabinH}"
        rx="${Math.round(rx * 0.65)}" fill="#141022"/>
      <rect x="${x + Math.round(w * 0.21)}" y="${y + roofY}" width="${Math.round(w * 0.58)}" height="${roofH}"
        rx="${Math.round(rx * 0.45)}" fill="${player ? '#8b5cf6' : '#3a3154'}"${player ? ' stroke="#e9d5ff" stroke-width=".8"' : ''}/>
      ${cuv && player ? `<path d="M${x + w * 0.19} ${y + roofY + 2}v${roofH - 4} M${x + w * 0.81} ${y + roofY + 2}v${roofH - 4}"
        stroke="#cbd5e1" stroke-width="1.3" stroke-linecap="round"/>` : ''}
      ${player ? `<rect x="${x + w * 0.16}" y="${y + 3}" width="${w * 0.2}" height="3.5" rx="1.5" fill="#e9d5ff"/>
        <rect x="${x + w * 0.64}" y="${y + 3}" width="${w * 0.2}" height="3.5" rx="1.5" fill="#e9d5ff"/>
        <rect x="${x + w * 0.16}" y="${y + l - 6}" width="${w * 0.22}" height="3.5" rx="1.5" fill="${reversing ? '#fff' : '#f43f5e'}"/>
        <rect x="${x + w * 0.62}" y="${y + l - 6}" width="${w * 0.22}" height="3.5" rx="1.5" fill="${reversing ? '#fff' : '#f43f5e'}"/>` : ''}
      ${indicatorRight ? `<circle cx="${x + w + 1}" cy="${y + 6}" r="3.2" fill="#fbbf24" class="anim-bay"/>
        <circle cx="${x + w + 1}" cy="${y + l - 6}" r="3.2" fill="#fbbf24" class="anim-bay"/>` : ''}
    </g>`;
}

/** Gear chip ("D" or "R") placed beside a path. */
function gear(x: number, y: number, letter: 'D' | 'R'): string {
  const reverse = letter === 'R';
  return `<g transform="translate(${x} ${y})">
    <rect x="-12" y="-12" width="24" height="24" rx="6" fill="${reverse ? '#4c1d95' : '#7c3aed'}"
      stroke="${reverse ? '#fb7185' : '#e9d5ff'}" stroke-width="1.3"/>
    <text y="4.5" text-anchor="middle" fill="#fff" font-family="${MONO}" font-size="13" font-weight="700">${letter}</text>
  </g>`;
}

function path(d: string, direction: 'forward' | 'reverse'): string {
  const color = direction === 'forward' ? '#c084fc' : '#fb7185';
  return `<path data-part="path-${direction}" d="${d}" stroke="${color}" stroke-width="2.4" stroke-linecap="round"
    stroke-dasharray="6 5" class="anim-dash" marker-end="url(#ls-arrow-${direction})"/>`;
}

function bay(x: number, y: number, w: number, h: number, target = false): string {
  return target
    ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="url(#ls-bay-glow)" stroke="#c084fc"
        stroke-width="2.2" class="anim-bay"/>`
    : `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="none" stroke="#3f3463" stroke-width="1.4"/>`;
}

/** A 2.5 x 5 m bay at 60 degrees off a northbound aisle (nose up and to the right), 22 px per metre. */
function angledBay(cx: number, cy: number, target = false): string {
  return `<rect data-part="angled-bay" data-side="right" data-target="${target}" x="-27.5" y="-55"
    width="55" height="110" rx="${target ? 6 : 3}" transform="translate(${cx} ${cy}) rotate(60)"
    ${target ? 'fill="url(#ls-bay-glow)" stroke="#c084fc" stroke-width="2.2" class="anim-bay"'
      : 'fill="none" stroke="#3f3463" stroke-width="1.4"'}/>`;
}

const DEFS = `<defs>
  <linearGradient id="ls-bay-glow" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#a855f7" stop-opacity=".32"/><stop offset="1" stop-color="#6d28d9" stop-opacity=".06"/>
  </linearGradient>
  <linearGradient id="ls-player-body" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#cbd5e1"/>
  </linearGradient>
  <marker id="ls-arrow-forward" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
    <path d="M0 0L10 5L0 10z" fill="#c084fc"/>
  </marker>
  <marker id="ls-arrow-reverse" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
    <path d="M0 0L10 5L0 10z" fill="#fb7185"/>
  </marker>
  <pattern id="ls-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
    <path d="M0 0V8" stroke="#3f3463" stroke-width="3"/>
  </pattern>
</defs>`;

const GARAGE_FLOOR = `<g stroke="#8b5cf6" stroke-opacity=".12">
  ${[40, 120, 200, 280].map((y) => `<path d="M0 ${y}H480"/>`).join('')}
  ${[60, 140, 220, 300, 380, 460].map((x) => `<path d="M${x} 0V320"/>`).join('')}
</g>`;

/** Right-hand roadside: lane line, curb at x=392 and a hatched sidewalk beyond it. */
const ROADSIDE = `
  <path d="M170 0V320" stroke="#f8fafc" stroke-opacity=".25" stroke-width="2" stroke-dasharray="18 14"/>
  <rect x="396" y="0" width="84" height="320" fill="url(#ls-hatch)" opacity=".7"/>
  <path data-part="curb" data-side="right" d="M392 0V320" stroke="#94a3b8" stroke-width="5"/>`;

function stageMarkup(stageId: StageId, vehicleId: VehicleId): string {
  const size = PLAYER_SIZE[vehicleId];
  const cuv = vehicleId === 'cuv';
  const [, length] = size;
  switch (stageId) {
    case 1:
      return `${GARAGE_FLOOR}
        ${bay(120, 24, 76, 130)}${bay(204, 24, 72, 130, true)}${bay(284, 24, 76, 130)}
        <path d="M214 32H266" stroke="#c084fc" stroke-width="4" stroke-linecap="round"/>
        ${car({ cx: 158, cy: 89, size: PARKED })}${car({ cx: 322, cy: 89, size: PARKED })}
        ${path(`M240 ${236 - length / 2}V112`, 'forward')}
        ${car({ cx: 240, cy: 250, size, player: true, cuv })}
        ${gear(286, 190, 'D')}`;
    case 2:
      return `${GARAGE_FLOOR}
        ${bay(120, 24, 76, 130)}${bay(204, 24, 72, 130, true)}${bay(284, 24, 76, 130)}
        <path d="M214 32H266" stroke="#c084fc" stroke-width="4" stroke-linecap="round"/>
        <path d="M218 44q22-14 44 0M224 56q16-10 32 0" stroke="#fb7185" stroke-opacity=".55" stroke-width="1.6"/>
        ${car({ cx: 158, cy: 89, size: PARKED })}${car({ cx: 322, cy: 89, size: PARKED })}
        ${path(`M240 ${236 - length / 2}V112`, 'reverse')}
        ${car({ cx: 240, cy: 250, size, angle: 180, player: true, cuv, reversing: true })}
        ${gear(286, 190, 'R')}`;
    case 3:
      // Park road along the long axis, heading right; the gravel lay-by opens on the right (below).
      // West to east as in the park: verge tree n3, the learner, the lay-by, the footpath, tree n4.
      return `<path d="M0 40H480 M0 170H150 M400 170H480" stroke="#94a3b8" stroke-opacity=".5" stroke-width="2"/>
        <path d="M0 105H480" stroke="#f8fafc" stroke-opacity=".25" stroke-width="2" stroke-dasharray="18 14"/>
        <rect data-part="lay-by" data-side="right" x="150" y="170" width="250" height="110" rx="6"
          fill="url(#ls-hatch)" fill-opacity=".45" stroke="#5b507a" stroke-width="1.4"/>
        <rect data-part="footpath" x="424" y="0" width="22" height="320" fill="#3a3154" fill-opacity=".55"/>
        <circle data-part="tree" cx="30" cy="200" r="10" fill="#166534" fill-opacity=".7"/>
        <circle data-part="tree" cx="464" cy="200" r="10" fill="#166534" fill-opacity=".7"/>
        ${bay(258, 190, 126, 58, true)}
        ${path(`M${106 + length / 2} 138C224 138 214 219 ${318 - length / 2} 219`, 'forward')}
        ${car({ cx: 100, cy: 138, size, angle: 90, player: true, cuv, indicatorRight: true })}
        ${gear(196, 72, 'D')}`;
    case 4:
      return `<g transform="translate(-70 0)">${ROADSIDE}
        ${car({ cx: 366, cy: 50, size: PARKED })}${car({ cx: 366, cy: 276, size: PARKED })}
        ${bay(338, 104, 52, 118, true)}
        <path d="M332 100V70 M332 226V256" stroke="#34d399" stroke-width="1.5" stroke-dasharray="3 3"/>
        ${path('M268 118C268 176 362 150 362 196', 'reverse')}
        ${car({ cx: 268, cy: 60, size, player: true, cuv, reversing: true, indicatorRight: true })}
        ${gear(222, 150, 'R')}</g>`;
    case 5:
      // Alley cross lane along the long axis (22 px per metre), heading right between house fronts;
      // the bay opens on the right (below) with the parked car behind the space and house n7 ending
      // it, and lane C leaves to the left (above) just behind the learner.
      return `<g fill="#3a3154" fill-opacity=".55">
          <rect x="0" y="0" width="319" height="80"/><rect data-part="house-c4" x="416" y="0" width="64" height="80"/>
          <rect x="0" y="150" width="90" height="170"/><rect x="90" y="207" width="299" height="113"/>
          <rect x="389" y="150" width="91" height="170"/>
        </g>
        <rect data-part="bay" data-side="right" x="90" y="150" width="299" height="57" rx="4"
          fill="url(#ls-hatch)" fill-opacity=".35" stroke="#5b507a" stroke-width="1.4"/>
        ${car({ cx: 147, cy: 179, size: PARKED, angle: 90, part: 'neighbour' })}
        ${bay(218, 153, 123, 52, true)}
        ${path(`M${423 - length / 2} 125C330 125 343 179 300 179`, 'reverse')}
        ${car({ cx: 423, cy: 125, size, angle: 90, player: true, cuv, reversing: true, indicatorRight: true })}
        ${gear(250, 104, 'R')}`;
    case 6:
      return `${GARAGE_FLOOR}
        ${bay(150, 24, 68, 130)}${bay(226, 24, 60, 130, true)}
        <rect x="230" y="22" width="52" height="7" rx="3" fill="#94a3b8" data-part="wheel-stop"/>
        <rect x="216" y="30" width="10" height="122" fill="#f59e0b" fill-opacity=".22"/>
        <rect x="286" y="30" width="10" height="122" fill="#f59e0b" fill-opacity=".22"/>
        <rect data-part="pillar" x="296" y="28" width="22" height="22" rx="3" fill="#3a3154" stroke="#6d5d99"/>
        <rect data-part="pillar" x="296" y="130" width="22" height="22" rx="3" fill="#3a3154" stroke="#6d5d99"/>
        ${car({ cx: 184, cy: 89, size: PARKED, part: 'neighbour' })}
        ${path(`M256 ${236 - length / 2}V112`, 'reverse')}
        ${car({ cx: 256, cy: 250, size, angle: 180, player: true, cuv, reversing: true })}
        ${gear(302, 196, 'R')}`;
    case 7:
      // Car park ground deck, not to scale: aisle B runs up the middle (x = 163..260) with row e's
      // 60-degree bays off its right edge; the learner waits on the aisle's left side, signalling
      // right, as a car crosses behind along the south aisle.
      return `<rect x="0" y="0" width="163" height="262" fill="url(#ls-hatch)" opacity=".35"/>
        <path d="M163 0V262 M260 0V240" stroke="#94a3b8" stroke-opacity=".5" stroke-width="2"/>
        <path d="M0 262H163 M0 316H480" stroke="#94a3b8" stroke-opacity=".35" stroke-width="2"/>
        ${[16.5, 80, 143.5, 207].map((y) => angledBay(321.4, y, y === 80)).join('')}
        <rect data-part="pillar" x="260" y="244" width="14" height="14" rx="2" fill="#3a3154" stroke="#6d5d99"/>
        ${path(`M192 ${216 - length / 2}V150C192 122 254 118 288 99L312 85`, 'forward')}
        ${car({ cx: 192, cy: 216, size, player: true, cuv, indicatorRight: true })}
        ${car({ cx: 70, cy: 292, size: PARKED, angle: 90, part: 'passing-car' })}
        <path d="M128 292H156" stroke="#fbbf24" stroke-opacity=".8" stroke-width="2" stroke-linecap="round"/>
        <path d="M152 287l6 5-6 5" stroke="#fbbf24" stroke-opacity=".8" stroke-width="2"/>
        ${gear(128, 160, 'D')}`;
    case 8:
      // Two-way street along the long axis, not to scale, heading right: dashed centre line, the
      // north kerb on the right (below) with cars parked against it and the gap between them. The
      // learner waits beside the car ahead of the gap, signalling right; one pedestrian walks the
      // kerb-side sidewalk behind it, another crosses the street further back, stepping out past
      // the rear parked car from the kerb side and walking up, away from the kerb.
      return `<rect x="0" y="0" width="480" height="50" fill="url(#ls-hatch)" opacity=".5"/>
        <path d="M0 52H480" stroke="#94a3b8" stroke-opacity=".6" stroke-width="4"/>
        <rect x="0" y="252" width="480" height="68" fill="url(#ls-hatch)" opacity=".7"/>
        <path data-part="curb" data-side="right" d="M0 248H480" stroke="#94a3b8" stroke-width="5"/>
        <path data-part="centre-line" d="M0 150H480" stroke="#f8fafc" stroke-opacity=".25" stroke-width="2"
          stroke-dasharray="18 14"/>
        ${car({ cx: 58, cy: 220, size: PARKED, angle: 90 })}${car({ cx: 344, cy: 220, size: PARKED, angle: 90 })}
        ${bay(110, 196, 120, 48, true)}
        ${path(`M${344 - length / 2} 168C238 168 262 220 ${172 + length / 2} 220`, 'reverse')}
        ${car({ cx: 344, cy: 168, size, angle: 90, player: true, cuv, reversing: true, indicatorRight: true })}
        <g data-part="pedestrian"><circle cx="150" cy="286" r="7" fill="#fbbf24" fill-opacity=".85"/>
          <path d="M164 286H192 M188 281l6 5-6 5" stroke="#fbbf24" stroke-opacity=".8" stroke-width="2"/></g>
        <g data-part="pedestrian"><circle cx="24" cy="180" r="7" fill="#fbbf24" fill-opacity=".85"/>
          <path d="M24 166V138 M19 143l5-6 5 6" stroke="#fbbf24" stroke-opacity=".8" stroke-width="2"/></g>
        ${gear(250, 112, 'R')}`;
    case 9:
      return `<g transform="translate(-70 0)">${ROADSIDE}
        ${car({ cx: 366, cy: 44, size: PARKED })}${car({ cx: 366, cy: 282, size: PARKED })}
        ${bay(338, 108, 52, 110, true)}
        <rect data-part="offset-start" x="214" y="18" width="70" height="120" rx="8" fill="none"
          stroke="#fbbf24" stroke-opacity=".7" stroke-dasharray="5 4"/>
        ${path('M236 132C236 186 362 150 362 204', 'reverse')}
        ${path('M378 212V180', 'forward')}
        ${car({ cx: 236, cy: 76, size, player: true, cuv, reversing: true })}
        ${gear(198, 166, 'R')}${gear(318, 240, 'D')}</g>`;
  }
}

/** Each drawing gets its own id prefix so several can share a document. */
let instances = 0;

export function createLessonIllustration(stageId: StageId, vehicleId: VehicleId): SVGSVGElement {
  const prefix = `ls${++instances}-`;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 480 320');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', vi[`menuArtLabel${stageId}`]);
  svg.classList.add('lesson-illustration');
  svg.dataset.lessonStage = String(stageId);
  svg.innerHTML = `${DEFS}${stageMarkup(stageId, vehicleId)}`.replace(/\bls-/g, prefix);
  return svg;
}
