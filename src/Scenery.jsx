// Animated bahay kubo scene that sits behind the board. Pure decoration:
// hidden from assistive tech, ignores the pointer, and holds still when the
// user prefers reduced motion. Colours come from --scene-* tokens in index.css.

const GROUND = 352

// A long wavy line, twice the scene's width so it can loop seamlessly
// (period 80 divides 1600, so shifting by -1600 lands on the same shape)
const wave = (y, amp) => {
  let d = `M0 ${y}`
  for (let i = 0; i < 40; i++) d += ` q20 ${-amp} 40 0 t40 0`
  return d
}

const FRONDS = [
  'M0 0 Q-30 -22 -72 -8',
  'M0 0 Q-22 -38 -52 -44',
  'M0 0 Q6 -42 -6 -66',
  'M0 0 Q28 -36 60 -34',
  'M0 0 Q38 -18 78 6',
  'M0 0 Q-38 -4 -66 26',
  'M0 0 Q24 4 50 34',
]

function Palm({ x, h, lean, size = 1, delay = 0 }) {
  const tx = x + lean
  const ty = GROUND - h
  return (
    <g>
      <path className="sc-trunk" d={`M${x} ${GROUND} Q${x + lean * 0.15} ${GROUND - h * 0.6} ${tx} ${ty}`} />
      <g transform={`translate(${tx} ${ty}) scale(${size})`}>
        <g className="scene-frond" style={{ animationDelay: `${delay}s` }}>
          {FRONDS.map((d) => (
            <g key={d}>
              <path className="sc-leaflets" d={d} />
              <path className="sc-line" d={d} />
            </g>
          ))}
          <circle className="sc-nut" cx="-4" cy="6" r="4" />
          <circle className="sc-nut" cx="5" cy="7" r="4" />
        </g>
      </g>
    </g>
  )
}

function BahayKubo() {
  return (
    <g>
      {/* stilts */}
      <path className="sc-post" d="M1110 300V352M1150 300V352M1210 300V352M1250 300V352" />
      {/* ladder */}
      <path className="sc-line" d="M1124 300L1106 352M1144 300L1126 352M1120 312h20M1116 324h20M1112 336h20" />
      {/* floor */}
      <rect className="sc-thatch" x="1095" y="292" width="170" height="8" rx="1" />
      {/* sawali (woven bamboo) walls */}
      <rect x="1105" y="232" width="150" height="60" fill="url(#sc-sawali)" className="sc-wall" />
      {/* door */}
      <rect className="sc-opening" x="1121" y="250" width="24" height="42" />
      {/* window, its panel propped open with a tukod */}
      <rect className="sc-opening" x="1190" y="248" width="40" height="26" />
      <path className="sc-thatch" d="M1188 248L1234 248L1246 230L1200 230Z" />
      <path className="sc-line" d="M1242 232L1236 266" />
      {/* steep nipa roof with layered thatch */}
      <path className="sc-thatch" d="M1082 238L1180 148L1278 238Z" />
      <path className="sc-line" d="M1147 180H1213M1125 200H1235M1103 220H1257" />
      <path className="sc-line" d="M1170 154L1190 154" />
    </g>
  )
}

// A grazing carabao facing left, with a tagak (egret) riding on its back.
// Drawn around (0, 0) = the ground under its middle.
function Carabao({ x }) {
  return (
    <g transform={`translate(${x} ${GROUND - 2})`}>
      {/* legs */}
      <path className="sc-trunk" d="M-40 -26V0M-27 -24V0M36 -24V0M48 -26V0" />
      {/* tail, swishing */}
      <g className="scene-tail">
        <path className="sc-line" d="M60 -52Q68 -40 64 -24" />
        <path className="sc-line" d="M62 -26L66 -20M64 -26L62 -19" />
      </g>
      {/* body */}
      <path
        className="sc-thatch"
        d="M-50 -48C-48 -66 -10 -72 30 -66C52 -62 62 -52 60 -38C58 -26 48 -22 40 -22L-40 -22C-52 -24 -56 -36 -50 -48Z"
      />
      {/* head, dipping down to graze now and then */}
      <g className="scene-graze">
        <path
          className="sc-thatch"
          d="M-48 -52C-60 -54 -72 -48 -80 -34C-84 -28 -84 -22 -78 -20C-72 -18 -66 -24 -60 -30C-56 -36 -50 -40 -46 -44Z"
        />
        {/* sweeping crescent horns */}
        <path className="sc-trunk" d="M-66 -46C-58 -55 -45 -54 -40 -64" />
        <path className="sc-trunk" d="M-71 -48C-66 -59 -53 -61 -47 -71" />
        <path className="sc-line" d="M-58 -44L-50 -40" />
        <circle className="sc-nut" cx="-72" cy="-37" r="1.6" />
      </g>
      {/* tagak (egret) on its back */}
      <g transform="translate(14 -67)">
        <path className="sc-thatch" d="M-8 0Q0 -10 10 -3Q4 2 -8 0Z" />
        <path className="sc-line" d="M6 -4Q11 -12 7 -17L15 -16" />
      </g>
    </g>
  )
}

function Bangka() {
  return (
    <g transform="translate(0 404)">
      <g className="scene-boat">
        <g className="scene-bob">
          <path className="sc-line" d="M-58 10L58 10" />
          <path className="sc-line" d="M-30 0Q-22 -10 -8 -10M30 0Q22 -10 8 -10M-8 -10L8 -10" />
          <path className="sc-thatch" d="M-46 0L46 0Q34 12 -34 12Z" />
          {/* paddler in a salakot */}
          <path className="sc-line" d="M2 0L2 -15M2 -9L16 6" />
          <path className="sc-thatch" d="M-7 -15L2 -23L11 -15Z" />
        </g>
      </g>
    </g>
  )
}

const STARS = [
  [180, 70], [320, 40], [470, 95], [610, 55], [760, 30], [900, 80], [1040, 45],
  [1260, 60], [1380, 30], [1560, 160], [90, 140], [700, 130],
]
const FIREFLIES = [
  [940, 318], [990, 300], [1300, 326], [1420, 310], [560, 330], [620, 312], [210, 322],
]
const CLOUD = 'M0 0q6 -16 24 -12q10 -14 30 -6q18 -6 22 10q14 2 12 8z'

export default function Scenery() {
  return (
    <div className="scenery" aria-hidden="true">
      <svg viewBox="0 0 1600 460" preserveAspectRatio="xMidYMax slice" width="100%" height="100%">
        <defs>
          <pattern id="sc-sawali" width="8" height="8" patternUnits="userSpaceOnUse">
            <rect className="sc-thatch-fill" width="8" height="8" />
            <path className="sc-weave" d="M0 8L8 0M-2 2L2 -2M6 10L10 6M0 0L8 8" />
          </pattern>
          <pattern id="sc-rice" width="24" height="14" patternUnits="userSpaceOnUse">
            <path className="sc-weave" d="M4 14L6 6M8 14V4M12 14L10 7M16 14L18 8" />
          </pattern>
          <mask id="sc-crescent">
            <circle cx="1490" cy="100" r="34" fill="#fff" />
            <circle cx="1506" cy="90" r="30" fill="#000" />
          </mask>
        </defs>

        {/* sky: sun and clouds by day, moon and stars by night */}
        <g className="scene-day">
          <circle className="sc-glow" cx="1490" cy="100" r="54" opacity="0.25" />
          <circle className="sc-glow" cx="1490" cy="100" r="34" />
          <g className="scene-cloud" style={{ animationDelay: '-40s' }}>
            <path className="sc-cloud" d={CLOUD} transform="translate(0 110) scale(1.6)" />
          </g>
          <g className="scene-cloud" style={{ animationDelay: '-150s', animationDuration: '260s' }}>
            <path className="sc-cloud" d={CLOUD} transform="translate(0 70) scale(1.1)" />
          </g>
          <g className="scene-birds">
            <path className="sc-line" d="M0 120q6 -6 12 0q6 -6 12 0M30 104q5 -5 10 0q5 -5 10 0" />
          </g>
        </g>
        <g className="scene-night">
          <rect className="sc-glow" x="1440" y="50" width="100" height="100" mask="url(#sc-crescent)" />
          {STARS.map(([x, y], i) => (
            <circle key={i} className="sc-star" cx={x} cy={y} r="1.6" style={{ animationDelay: `${(i % 5) * 0.9}s` }} />
          ))}
        </g>

        {/* distant hills */}
        <path
          className="sc-hill"
          d="M0 300C150 230 260 250 380 210C500 170 600 240 720 225C860 205 960 150 1100 190C1240 230 1350 180 1480 200C1540 210 1580 220 1600 215L1600 360L0 360Z"
        />

        {/* ground and rice paddies */}
        <path className="sc-ground" d="M0 350Q400 335 800 348T1600 345L1600 382L0 382Z" />
        <rect x="0" y="340" width="1600" height="40" fill="url(#sc-rice)" />

        <Palm x={250} h={170} lean={26} delay={-1} />
        <Palm x={420} h={104} lean={-12} size={0.8} delay={-3} />
        <Carabao x={720} />
        <Palm x={1010} h={124} lean={-16} size={0.9} delay={-2} />
        <BahayKubo />
        <Palm x={1335} h={156} lean={22} delay={-4} />

        <g className="scene-night">
          {FIREFLIES.map(([x, y], i) => (
            <circle key={i} className="sc-firefly" cx={x} cy={y} r="2" style={{ animationDelay: `${i * 0.7}s` }} />
          ))}
        </g>

        {/* the river: daloy */}
        <rect className="sc-water" x="0" y="382" width="1600" height="78" />
        <path className="sc-wave scene-flow" d={wave(398, 4)} />
        <path className="sc-wave scene-flow slow" d={wave(420, 3)} />
        <path className="sc-wave scene-flow slower" d={wave(444, 3)} />
        <Bangka />
      </svg>
    </div>
  )
}
