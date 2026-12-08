import { vi } from '../messages';

/*
 * Onboarding step illustrations (UI batch 01, #35), ported from the owner's
 * prototype with the project's real controls. Ids carry an `ob-` prefix so they
 * never collide with the lesson illustrations in the same document.
 */

const SANS = 'Inter, system-ui, sans-serif';
const MONO = "'JetBrains Mono', ui-monospace, monospace";

const LABELS = {
  throttle: 'Ga',
  brake: 'Phanh',
  left: 'Trái',
  right: 'Phải',
  driveCluster: '01 · GA / PHANH / LÁI',
  brakeNotReverse: 'S = Phanh (không phải lùi)',
  holdBrake: 'Giữ S khi gạt cần số',
  gateCluster: '02 · GẠT CẦN SỐ THEO RÃNH',
  arrowKeys: 'Phím mũi tên',
  sequence: 'P → D: → ↓ ↓ ↓ ←  ·  Lùi: R',
  quickKeys: 'PHÍM CHỨC NĂNG NHANH',
  parkingBrake: 'Phanh tay',
  indicators: 'Xi-nhan',
  acknowledge: 'Xác nhận',
  mirrors: 'Gương',
  padCard: 'TAY CẦM · BỐ CỤC XBOX',
  signalsLbRb: 'LB / RB: Xi-nhan',
  lookXyb: 'X / Y / B: Liếc trái / sau / phải',
  recenterR3: 'R3: Về giữa',
  viewPause: 'View: Tạm dừng',
  menuMirror: 'Menu: Gương (D-pad chỉnh)',
  aBrake: 'A: Phanh tay',
  triggers: 'LT: Phanh · RT: Ga',
  wheelCard: 'VÔ LĂNG · D-PAD & NÚT SỐ',
  dpadShift: 'D-pad: Gạt số',
  zeroBrake: 'Nút 0: Phanh tay',
  pedals: 'CỤM BÀN ĐẠP',
  arrowGears: 'DỰ PHÒNG: PHÍM MŨI TÊN',
  arrowGearsHint: 'Giữ phanh, gạt tới mọi số:',
  wheelKeys: 'PHÍM BÀN PHÍM VẪN DÙNG ĐƯỢC KHI CHỌN KHUNG LÁI',
  startDriving: vi.startDriving,
} as const;

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function svgRoot(viewBox: string, label: string, markup: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  svg.classList.add('onboarding-illustration');
  svg.innerHTML = markup;
  return svg;
}

function text(x: number, y: number, value: string, attrs: string): string {
  return `<text x="${x}" y="${y}" ${attrs}>${esc(value)}</text>`;
}

const sans = (size: number, fill: string, weight = 400, anchor = 'start') =>
  `fill="${fill}" font-family="${SANS}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}"`;
const mono = (size: number, fill: string, weight = 600, anchor = 'start') =>
  `fill="${fill}" font-family="${MONO}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}"`;

function badge(y: number, icon: string, title: string, hint: string, lineColor: string): string {
  return `
    <g transform="translate(262 ${y})">
      <line x1="-42" y1="24" x2="0" y2="24" stroke="${lineColor}" stroke-width="1.5"/>
      <circle cx="-42" cy="24" r="3.5" fill="${lineColor}"/>
      <rect width="204" height="48" rx="10" fill="#161224" fill-opacity=".94" stroke="#8b5cf6" stroke-opacity=".55" stroke-width="1.2"/>
      ${icon}
      ${text(45, 21, title, sans(11.5, '#f8fafc', 600))}
      ${text(45, 36, hint, mono(9.5, '#a1a1aa', 500))}
    </g>`;
}

export function createGoalIllustration(): SVGSVGElement {
  return svgRoot('0 0 480 330', vi.goalDiagram, `
    <defs>
      <linearGradient id="ob-bay-fill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#8b5cf6" stop-opacity=".24"/><stop offset="1" stop-color="#6d28d9" stop-opacity=".06"/>
      </linearGradient>
      <linearGradient id="ob-car-body" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#f8fafc"/><stop offset="1" stop-color="#cbd5e1"/>
      </linearGradient>
      <linearGradient id="ob-car-glass" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#a855f7"/><stop offset="1" stop-color="#5b21b6"/>
      </linearGradient>
      <filter id="ob-glow" x="-25%" y="-25%" width="150%" height="150%">
        <feGaussianBlur stdDeviation="5" result="blur"/>
        <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
    </defs>
    <g stroke="#8b5cf6" stroke-opacity=".16">
      <line x1="25" y1="75" x2="310" y2="55"/><line x1="15" y1="165" x2="320" y2="145"/>
      <line x1="25" y1="255" x2="310" y2="235"/><line x1="65" y1="35" x2="45" y2="295"/>
      <line x1="175" y1="28" x2="165" y2="302"/><line x1="285" y1="25" x2="285" y2="305"/>
    </g>
    <ellipse cx="170" cy="285" rx="125" ry="20" fill="#05040a" fill-opacity=".75"/>
    <g opacity=".32" transform="translate(46 95) skewY(-4)">
      <rect width="56" height="122" rx="14" fill="#3b3354" stroke="#6d5d99" stroke-width="1.2"/>
      <rect x="9" y="24" width="38" height="72" rx="8" fill="#1e192e"/>
    </g>
    <g opacity=".28" transform="translate(242 82) skewY(-4)">
      <rect width="56" height="122" rx="14" fill="#2a2340" stroke="#5b4d82" stroke-dasharray="4 4"/>
    </g>
    <g transform="translate(118 66) skewY(-4)">
      <rect x="-4" y="-4" width="108" height="196" rx="10" stroke="#a855f7" stroke-opacity=".45" stroke-dasharray="5 4" class="anim-dash"/>
      <rect width="100" height="188" rx="8" fill="url(#ob-bay-fill)" stroke="#c084fc" stroke-width="2.2" filter="url(#ob-glow)" class="anim-bay"/>
      <rect x="12" y="172" width="76" height="5" rx="2.5" fill="#c084fc"/>
      <line x1="50" y1="10" x2="50" y2="166" stroke="#c084fc" stroke-opacity=".35" stroke-dasharray="3 3"/>
      <circle cx="10" cy="12" r="3" fill="#34d399"/><circle cx="90" cy="12" r="3" fill="#34d399"/>
      <circle cx="10" cy="164" r="3" fill="#34d399"/><circle cx="90" cy="164" r="3" fill="#34d399"/>
      <g transform="translate(17 20)">
        <rect x="-4" y="20" width="5" height="22" rx="2.5" fill="#1e1b2e" stroke="#34d399" stroke-width="1.2"/>
        <rect x="65" y="20" width="5" height="22" rx="2.5" fill="#1e1b2e" stroke="#34d399" stroke-width="1.2"/>
        <rect x="-4" y="102" width="5" height="22" rx="2.5" fill="#1e1b2e" stroke="#94a3b8"/>
        <rect x="65" y="102" width="5" height="22" rx="2.5" fill="#1e1b2e" stroke="#94a3b8"/>
        <path d="M0 38 L-7 42 L-6 47 L0 45 Z" fill="#e2e8f0"/><path d="M66 38 L73 42 L72 47 L66 45 Z" fill="#e2e8f0"/>
        <rect width="66" height="144" rx="18" fill="url(#ob-car-body)" stroke="#fff" stroke-width="1.2"/>
        <rect x="9" y="5" width="14" height="4" rx="2" fill="#38bdf8"/><rect x="43" y="5" width="14" height="4" rx="2" fill="#38bdf8"/>
        <rect x="10" y="136" width="15" height="3.5" rx="1.75" fill="#f43f5e"/><rect x="41" y="136" width="15" height="3.5" rx="1.75" fill="#f43f5e"/>
        <rect x="9" y="26" width="48" height="92" rx="12" fill="#141122"/>
        <rect x="14" y="42" width="38" height="54" rx="8" fill="url(#ob-car-glass)" fill-opacity=".88" stroke="#d8b4fe" stroke-width=".8"/>
      </g>
    </g>
    ${badge(48, `<rect x="10" y="11" width="26" height="26" rx="7" fill="#10b981" fill-opacity=".18" stroke="#34d399" stroke-width="1.2"/>
      <path d="M18 24.5L21.5 28L28.5 20.5" stroke="#34d399" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
      vi.tutorialGoalInside, vi.tutorialGoalInsideHint, '#c084fc')}
    ${badge(114, `<rect x="10" y="11" width="26" height="26" rx="7" fill="#8b5cf6" fill-opacity=".28" stroke="#c084fc" stroke-width="1.2"/>
      ${text(23, 28.5, 'P', mono(13, '#fff', 700, 'middle'))}`,
      vi.tutorialGoalStopP, vi.tutorialGoalStopPHint, '#a855f7')}
    ${badge(180, `<rect x="10" y="11" width="26" height="26" rx="7" fill="#f43f5e" fill-opacity=".18" stroke="#fb7185" stroke-width="1.2"/>
      <circle cx="23" cy="24" r="7" stroke="#fb7185" stroke-width="1.5"/>
      ${text(23, 27.5, 'P', mono(9.5, '#fda4af', 700, 'middle'))}`,
      vi.tutorialGoalBrake, vi.tutorialGoalBrakeHint, '#a855f7')}
  `);
}

function key(x: number, y: number, label: string, caption: string, tone: 'accent' | 'warn' | 'plain'): string {
  const palette = {
    accent: ['#4c1d95', '#231b38', '#a855f7', '#fff', '#c4b5fd'],
    warn: ['#78350f', '#291d24', '#f59e0b', '#fde68a', '#fbbf24'],
    plain: ['#27203b', '#1b162b', '#6d5d99', '#f8fafc', '#a1a1aa'],
  }[tone];
  return `
    <g transform="translate(${x} ${y})">
      <rect y="4" width="48" height="48" rx="10" fill="${palette[0]}"/>
      <rect width="48" height="48" rx="10" fill="${palette[1]}" stroke="${palette[2]}" stroke-width="1.5"/>
      ${text(24, 23, label, mono(15, palette[3], 700, 'middle'))}
      ${text(24, 38, caption, sans(9.5, palette[4], tone === 'plain' ? 400 : 600, 'middle'))}
    </g>`;
}

function chip(x: number, width: number, keyLabel: string, keyWidth: number, caption: string, accent = false): string {
  return `
    <g transform="translate(${x} 0)">
      <rect width="${width}" height="30" rx="7" fill="#1d1730" stroke="${accent ? '#8b5cf6' : '#fff'}" stroke-opacity="${accent ? '.45' : '.12'}"/>
      <rect x="6" y="5" width="${keyWidth}" height="20" rx="5" fill="${accent ? '#2e244d' : '#27203b'}" stroke="${accent ? '#a855f7' : '#6d5d99'}" stroke-width=".9"/>
      ${text(6 + keyWidth / 2, 18.5, keyLabel, mono(9.5, '#fff', 700, 'middle'))}
      ${text(6 + keyWidth + (width - 6 - keyWidth) / 2, 19, caption, sans(10.5, '#e4e4e7', 500, 'middle'))}
    </g>`;
}

/*
 * The real gate (src/vehicle/shifter.ts): four notches P, R, N, D stacked on the
 * left, each joined by a short stub to ONE vertical channel on the right.
 * → leaves a notch, ↑/↓ move along the channel, ← seats. The animated route is P → D.
 */
function gateTrack(): string {
  const notchX = 20;
  const channelX = 52;
  const rows = [22, 50, 78, 106];
  const route = `M${notchX} ${rows[0]} H${channelX} V${rows[3]} H${notchX}`;
  const notch = (gear: string, y: number, fill: string, stroke: string, color: string) => `
      <circle data-notch="${gear}" cx="${notchX}" cy="${y}" r="9" fill="${fill}" stroke="${stroke}" stroke-width="1.3"/>
      ${text(notchX, y + 4, gear, mono(10.5, color, 700, 'middle'))}`;
  return `
    <g transform="translate(152 34)" data-gate="">
      <rect width="72" height="130" rx="12" fill="#0b0914" stroke="#8b5cf6" stroke-opacity=".55" stroke-width="1.3"/>
      <g stroke="#3f3463" stroke-width="6" stroke-linecap="round">
        <line data-channel="" x1="${channelX}" y1="${rows[0]}" x2="${channelX}" y2="${rows[3]}"/>
        ${rows.map((y) => `<line data-stub="" x1="${notchX}" y1="${y}" x2="${channelX}" y2="${y}"/>`).join('')}
      </g>
      <path d="${route}" stroke="#a855f7" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="4 3" class="anim-dash"/>
      ${notch('P', rows[0], '#2b2147', '#c084fc', '#fff')}
      ${notch('R', rows[1], '#4c1d95', '#f43f5e', '#fda4af')}
      ${notch('N', rows[2], '#1c172e', '#6d5d99', '#a1a1aa')}
      ${notch('D', rows[3], '#7c3aed', '#e9d5ff', '#fff')}
    </g>`;
}

export function createKeyboardIllustration(): SVGSVGElement {
  const arrow = (x: number, y: number, glyph: string, lit: boolean) => `
    <rect x="${x}" y="${y}" width="30" height="30" rx="7" fill="${lit ? '#251c3d' : '#1e1930'}" stroke="${lit ? '#a855f7' : '#6d5d99'}" stroke-width="${lit ? 1.3 : 1}"/>
    ${text(x + 15, y + 19, glyph, mono(12, lit ? '#fff' : '#e4e4e7', lit ? 700 : 500, 'middle'))}`;
  return svgRoot('0 0 480 335', vi.tutorialKeyboardStage, `
    <g transform="translate(16 18)">
      <rect width="198" height="214" rx="14" fill="#13101f" stroke="#fff" stroke-opacity=".09"/>
      ${text(14, 22, LABELS.driveCluster, mono(10, '#a78bfa'))}
      ${key(75, 38, 'W', LABELS.throttle, 'accent')}
      ${key(20, 94, 'A', LABELS.left, 'plain')}
      ${key(75, 94, 'S', LABELS.brake, 'warn')}
      ${key(130, 94, 'D', LABELS.right, 'plain')}
      <rect x="16" y="158" width="166" height="42" rx="8" fill="#f59e0b" fill-opacity=".12" stroke="#f59e0b" stroke-opacity=".45"/>
      ${text(99, 175, LABELS.brakeNotReverse, sans(10.5, '#fcd34d', 600, 'middle'))}
      ${text(99, 191, LABELS.holdBrake, sans(9.5, '#d4d4d8', 400, 'middle'))}
    </g>
    <g transform="translate(226 18)">
      <rect width="238" height="214" rx="14" fill="#13101f" stroke="#8b5cf6" stroke-opacity=".35"/>
      ${text(14, 22, LABELS.gateCluster, mono(10, '#a78bfa'))}
      <g transform="translate(16 46)">
        ${arrow(34, 0, '↑', true)}${arrow(0, 34, '←', true)}${arrow(34, 34, '↓', true)}${arrow(68, 34, '→', true)}
        ${text(49, 82, LABELS.arrowKeys, sans(9.5, '#a1a1aa', 400, 'middle'))}
      </g>
      <path d="M120 82 H140" stroke="#a855f7" stroke-width="1.6" stroke-dasharray="3 2"/>
      <polygon points="140,78 147,82 140,86" fill="#a855f7"/>
      ${gateTrack()}
      <rect x="14" y="172" width="210" height="28" rx="7" fill="#8b5cf6" fill-opacity=".14" stroke="#8b5cf6" stroke-opacity=".35"/>
      ${text(119, 190, LABELS.sequence, mono(10, '#e9d5ff', 600, 'middle'))}
    </g>
    <g transform="translate(16 244)">
      <rect width="448" height="72" rx="12" fill="#13101f" stroke="#fff" stroke-opacity=".08"/>
      ${text(14, 20, LABELS.quickKeys, mono(9.5, '#9ca3af'))}
      <g transform="translate(14 30)">
        ${chip(0, 116, 'SPACE', 44, LABELS.parkingBrake, true)}
        ${chip(122, 104, 'Q / E', 38, LABELS.indicators)}
        ${chip(232, 100, 'F', 22, LABELS.acknowledge)}
        ${chip(338, 82, 'M', 22, LABELS.mirrors)}
      </g>
    </g>
  `);
}

export function createWheelIllustration(): SVGSVGElement {
  const pedalLines = (x1: number, x2: number, ys: number[], color: string) =>
    ys.map((y) => `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${color}" stroke-opacity=".45" stroke-width="2"/>`).join('');
  // Arrow keycaps, not gear letters: on the keyboard N mutes and D steers right.
  const arrowKey = (x: number, glyph: string) => `
    <rect x="${x}" width="36" height="38" rx="8" fill="#251c3d" stroke="#a855f7" stroke-width="1.3"/>
    ${text(x + 18, 24, glyph, mono(14, '#fff', 700, 'middle'))}`;
  const strip = (x: number, width: number, value: string, accent = false) => `
    <rect x="${x}" width="${width}" height="29" rx="7" fill="#1d1730" stroke="${accent ? '#8b5cf6' : '#fff'}" stroke-opacity="${accent ? '.4' : '.12'}"/>
    ${text(x + width / 2, 18.5, value, mono(10, accent ? '#e9d5ff' : '#d4d4d8', accent ? 600 : 500, 'middle'))}`;
  return svgRoot('0 0 480 335', vi.tutorialWheelArt, `
    <g transform="translate(16 16)">
      <rect width="246" height="218" rx="14" fill="#13101f" stroke="#8b5cf6" stroke-opacity=".32"/>
      ${text(14, 21, LABELS.wheelCard, mono(10, '#a78bfa'))}
      <g transform="translate(123 106) scale(.86)">
        <circle r="76" stroke="#2d2547" stroke-width="16"/>
        <circle r="76" stroke="#6d5d99" stroke-width="1.5"/>
        <rect x="-4" y="-84" width="8" height="16" rx="2" fill="#a855f7"/>
        <path d="M-68 -6 L-24 -12 L24 -12 L68 -6 L64 14 L22 10 L-22 10 L-64 14 Z" fill="#1d1730" stroke="#5b4d82" stroke-width="1.2"/>
        <path d="M-14 14 L14 14 L10 68 L-10 68 Z" fill="#1d1730" stroke="#5b4d82" stroke-width="1.2"/>
        <circle r="24" fill="#120f1d" stroke="#a855f7" stroke-width="1.8"/>
        ${text(0, 4, 'PARK', mono(9, '#c084fc', 700, 'middle'))}
        <g transform="translate(-44 0)">
          <circle r="15" fill="#2a1f47" stroke="#c084fc" stroke-width="1.5"/>
          <path d="M0 -9 V9 M-9 0 H9" stroke="#fff" stroke-width="3" stroke-linecap="round"/>
        </g>
        <g transform="translate(46 -2)">
          <circle cx="-6" cy="-5" r="7.5" fill="#4c1d95" stroke="#fb7185" stroke-width="1.2"/>
          ${text(-6, -2, 'R', mono(8, '#fecdd3', 700, 'middle'))}
          <circle cx="9" cy="-5" r="7.5" fill="#6d28d9" stroke="#c084fc" stroke-width="1.2"/>
          ${text(9, -2, 'D', mono(8, '#fff', 700, 'middle'))}
          <circle cx="1.5" cy="9" r="7.5" fill="#1e293b" stroke="#38bdf8" stroke-width="1.2"/>
          ${text(1.5, 12, '0', mono(8, '#bae6fd', 700, 'middle'))}
        </g>
      </g>
      <rect x="12" y="186" width="106" height="24" rx="6" fill="#8b5cf6" fill-opacity=".16" stroke="#8b5cf6" stroke-opacity=".4"/>
      ${text(65, 201, LABELS.dpadShift, sans(9.5, '#e9d5ff', 600, 'middle'))}
      <rect x="126" y="186" width="108" height="24" rx="6" fill="#0ea5e9" fill-opacity=".14" stroke="#38bdf8" stroke-opacity=".4"/>
      ${text(180, 201, LABELS.zeroBrake, sans(9.5, '#bae6fd', 600, 'middle'))}
    </g>
    <g transform="translate(274 16)">
      <rect width="190" height="122" rx="14" fill="#13101f" stroke="#fff" stroke-opacity=".09"/>
      ${text(14, 21, LABELS.pedals, mono(10, '#a78bfa'))}
      <g transform="translate(24 34)">
        <rect y="14" width="64" height="58" rx="9" fill="#291d24" stroke="#f59e0b" stroke-width="1.5"/>
        ${pedalLines(12, 52, [28, 38, 48], '#f59e0b')}
        ${text(32, 65, LABELS.brake, sans(10, '#fde68a', 600, 'middle'))}
      </g>
      <g transform="translate(106 28)">
        <rect y="6" width="54" height="72" rx="9" fill="#221938" stroke="#a855f7" stroke-width="1.5"/>
        ${pedalLines(12, 42, [22, 34, 46], '#a855f7')}
        ${text(27, 70, LABELS.throttle, sans(10, '#e9d5ff', 600, 'middle'))}
      </g>
      <rect y="132" width="190" height="96" rx="14" fill="#13101f" stroke="#fff" stroke-opacity=".09"/>
      ${text(14, 152, LABELS.arrowGears, mono(9.5, '#a78bfa'))}
      ${text(14, 167, LABELS.arrowGearsHint, sans(9.5, '#9ca3af'))}
      <g transform="translate(14 176)">
        ${arrowKey(0, '←')}
        ${arrowKey(42, '↑')}
        ${arrowKey(84, '↓')}
        ${arrowKey(126, '→')}
      </g>
    </g>
    <g transform="translate(16 246)">
      <rect width="448" height="70" rx="12" fill="#13101f" stroke="#fff" stroke-opacity=".08"/>
      ${text(14, 20, LABELS.wheelKeys, mono(9.5, '#9ca3af'))}
      <g transform="translate(14 29)">
        ${strip(0, 110, `[SPACE] ${LABELS.parkingBrake}`, true)}
        ${strip(118, 104, `[Q / E] ${LABELS.indicators}`)}
        ${strip(230, 96, `[F] ${LABELS.acknowledge}`)}
        ${strip(334, 100, `[ESC] ${vi.pause}`)}
      </g>
    </g>
  `);
}

export function createGamepadIllustration(): SVGSVGElement {
  const pill = (x: number, y: number, width: number, value: string, tone: string) => `
    <rect x="${x}" y="${y}" width="${width}" height="24" rx="6" fill="${tone}" fill-opacity=".14" stroke="${tone}" stroke-opacity=".45"/>
    ${text(x + width / 2, y + 15.5, value, sans(9.5, '#f1ecff', 600, 'middle'))}`;
  const face = (cx: number, cy: number, glyph: string, stroke: string) => `
    <circle cx="${cx}" cy="${cy}" r="9" fill="#1d1730" stroke="${stroke}" stroke-width="1.4"/>
    ${text(cx, cy + 3.5, glyph, mono(9.5, '#fff', 700, 'middle'))}`;
  return svgRoot('0 0 480 335', vi.tutorialGamepadArt, `
    <g transform="translate(16 12)">
      <rect width="448" height="311" rx="14" fill="#13101f" stroke="#8b5cf6" stroke-opacity=".32"/>
      ${text(16, 24, LABELS.padCard, mono(10, '#a78bfa'))}
      <g transform="translate(224 100)">
        <rect x="-76" y="-46" width="56" height="12" rx="6" fill="#2d2547" stroke="#8b5cf6" stroke-width="1.2"/>
        <rect x="20" y="-46" width="56" height="12" rx="6" fill="#2d2547" stroke="#8b5cf6" stroke-width="1.2"/>
        <rect x="-70" y="-62" width="44" height="12" rx="6" fill="#291d24" stroke="#f59e0b" stroke-width="1.2"/>
        <rect x="26" y="-62" width="44" height="12" rx="6" fill="#221938" stroke="#a855f7" stroke-width="1.2"/>
        ${text(-48, -52.5, 'LT', mono(8, '#fde68a', 700, 'middle'))}
        ${text(48, -52.5, 'RT', mono(8, '#e9d5ff', 700, 'middle'))}
        ${text(-48, -36.5, 'LB', mono(8, '#e9d5ff', 700, 'middle'))}
        ${text(48, -36.5, 'RB', mono(8, '#e9d5ff', 700, 'middle'))}
        <path d="M-86 -30 C-60 -38 60 -38 86 -30 C108 -22 126 20 118 48 C112 62 96 60 86 48 L70 30 C62 22 54 22 46 22 H-46 C-54 22 -62 22 -70 30 L-86 48 C-96 60 -112 62 -118 48 C-126 20 -108 -22 -86 -30 Z"
          fill="#1d1730" stroke="#6d5d99" stroke-width="1.5"/>
        <circle cx="-62" cy="-10" r="15" fill="#120f1d" stroke="#6d5d99" stroke-width="1.4"/>
        <circle cx="-62" cy="-10" r="7" fill="#2d2547"/>
        <g transform="translate(-30 20)">
          <path d="M-5 -14 H5 V-5 H14 V5 H5 V14 H-5 V5 H-14 V-5 H-5 Z" fill="#2a1f47" stroke="#c084fc" stroke-width="1.3"/>
        </g>
        <circle cx="26" cy="20" r="15" fill="#120f1d" stroke="#a855f7" stroke-width="1.6"/>
        <circle cx="26" cy="20" r="7" fill="#2d2547"/>
        ${text(26, 24, 'R3', mono(7, '#e9d5ff', 700, 'middle'))}
        <rect x="-16" y="-14" width="12" height="7" rx="3.5" fill="#2d2547" stroke="#38bdf8" stroke-width="1.1"/>
        <rect x="4" y="-14" width="12" height="7" rx="3.5" fill="#2d2547" stroke="#38bdf8" stroke-width="1.1"/>
        ${face(62, -22, 'Y', '#f59e0b')}
        ${face(46, -6, 'X', '#38bdf8')}
        ${face(78, -6, 'B', '#fb7185')}
        ${face(62, 10, 'A', '#34d399')}
      </g>
      <g transform="translate(16 174)">
        ${pill(0, 0, 202, LABELS.signalsLbRb, '#8b5cf6')}
        ${pill(214, 0, 202, LABELS.triggers, '#f59e0b')}
        ${pill(0, 32, 202, LABELS.viewPause, '#38bdf8')}
        ${pill(214, 32, 202, LABELS.menuMirror, '#38bdf8')}
        ${pill(0, 64, 202, LABELS.lookXyb, '#fb7185')}
        ${pill(214, 64, 202, LABELS.aBrake, '#34d399')}
        ${pill(0, 96, 202, LABELS.dpadShift, '#8b5cf6')}
        ${pill(214, 96, 202, LABELS.recenterR3, '#a855f7')}
      </g>
    </g>
  `);
}

export function createReadyIllustration(): SVGSVGElement {
  const row = (y: number, color: string, label: string) => `
    <rect x="14" y="${y}" width="254" height="22" rx="6" fill="#fff" fill-opacity=".04"/>
    <circle cx="25" cy="${y + 11}" r="3" fill="${color}"/>
    ${text(35, y + 14.5, label, sans(10.5, '#f4f4f5', 500))}`;
  return svgRoot('0 0 480 330', vi.tutorialReadyStage, `
    <g transform="translate(24 16)">
      <rect width="432" height="162" rx="14" fill="#120e1d" stroke="#8b5cf6" stroke-opacity=".35" stroke-width="1.2"/>
      <g stroke="#8b5cf6" stroke-opacity=".2">
        <line x1="40" y1="145" x2="130" y2="55"/><line x1="150" y1="145" x2="195" y2="55"/>
        <line x1="282" y1="145" x2="237" y2="55"/><line x1="392" y1="145" x2="302" y2="55"/>
      </g>
      <g transform="translate(131 50)">
        <rect x="-4" y="-4" width="178" height="52" rx="14" stroke="#c084fc" stroke-opacity=".45" stroke-dasharray="4 3" class="anim-dash"/>
        <rect width="170" height="44" rx="11" fill="#7c3aed" stroke="#e9d5ff" stroke-width="1.4"/>
        <polygon points="24,15 24,29 36,22" fill="#fff"/>
        ${text(96, 26.5, LABELS.startDriving, sans(13, '#fff', 700, 'middle'))}
      </g>
      ${text(216, 132, vi.tutorialReadyStarts, sans(10.5, '#a1a1aa', 400, 'middle'))}
    </g>
    <g transform="translate(24 196)">
      <g transform="translate(0 12)">
        <rect y="6" width="96" height="84" rx="16" fill="#4c1d95"/>
        <rect width="96" height="84" rx="16" fill="#1e1733" stroke="#c084fc" stroke-width="1.8"/>
        ${text(48, 38, 'ESC', mono(20, '#fff', 700, 'middle'))}
        <rect x="20" y="50" width="56" height="18" rx="5" fill="#8b5cf6" fill-opacity=".25"/>
        ${text(48, 62.5, vi.pause, sans(9.5, '#ddd6fe', 600, 'middle'))}
      </g>
      <path d="M104 54 H136" stroke="#a855f7" stroke-width="2" stroke-dasharray="4 3" class="anim-dash"/>
      <circle cx="104" cy="54" r="3.5" fill="#c084fc"/>
      <polygon points="136,49 144,54 136,59" fill="#c084fc"/>
      <g transform="translate(150 0)">
        <rect width="282" height="112" rx="14" fill="#151124" stroke="#8b5cf6" stroke-opacity=".45" stroke-width="1.2"/>
        ${text(14, 21, vi.tutorialPauseTitle, mono(9.5, '#c084fc', 700))}
        ${row(30, '#34d399', vi.tutorialPauseObserve)}
        ${row(56, '#a855f7', vi.tutorialPauseHelp)}
        ${row(82, '#38bdf8', vi.tutorialPauseSettings)}
      </g>
    </g>
  `);
}
