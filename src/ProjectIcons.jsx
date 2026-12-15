// Hand-drawn project icons in the same line style as the scenery behind the
// board: ink outlines over a thatch-coloured fill. Colours come from the
// --scene-* tokens, so they follow light and dark mode. All drawn in a 32x32 box.

const SUN_RAYS = [0, 45, 90, 135, 180, 225, 270, 315]
const PETALS = [0, 72, 144, 216, 288]

const ICONS = {
  mango: {
    label: 'Mangga',
    art: (
      <>
        <path className="pi-fill" d="M6 20C4 13 10 7 17 7.5C24 8 28 14 26 20C24 25.5 17 24 13 26.5C9.5 28.5 7 24.5 6 20Z" />
        <path className="pi-line" d="M9 18Q9.5 22 12 23.5" />
        <path className="pi-line" d="M17 7.5Q17 5 19 3.5" />
        <path className="pi-fill" d="M19 4Q25 1 28.5 5Q23 7.5 19 4Z" />
      </>
    ),
  },
  coconut: {
    label: 'Niyog',
    art: (
      <>
        <circle className="pi-fill" cx="16" cy="17" r="10.5" />
        <path className="pi-line" d="M8 21Q11 26 17 27M24 12Q26 16 25 20" />
        <circle className="pi-dot" cx="13" cy="12" r="1.3" />
        <circle className="pi-dot" cx="19" cy="12" r="1.3" />
        <circle className="pi-dot" cx="16" cy="16.5" r="1.3" />
      </>
    ),
  },
  palm: {
    label: 'Palma',
    art: (
      <>
        <path className="pi-line" d="M7 29H24" />
        <path className="pi-bold" d="M14 29Q14.5 20 18 12" />
        <path
          className="pi-line"
          d="M18 12Q12 7 4.5 9.5M18 12Q15 5 10 3M18 12Q21 4 26 3.5M18 12Q25 8 29 13M18 12Q11 12 6.5 18M18 12Q24 13 26 19"
        />
        <circle className="pi-dot" cx="16.6" cy="14" r="1.6" />
        <circle className="pi-dot" cx="19.6" cy="14.2" r="1.6" />
      </>
    ),
  },
  kubo: {
    label: 'Bahay kubo',
    art: (
      <>
        <path className="pi-bold" d="M9 24V29M14 24V29M18.5 24V29M23 24V29" />
        <rect className="pi-fill" x="7" y="15.5" width="18" height="8.5" />
        <rect className="pi-shade" x="10" y="17.5" width="3.6" height="6.5" />
        <rect className="pi-shade" x="17" y="17.5" width="5" height="3.2" />
        <path className="pi-line" d="M5.5 24H26.5" />
        <path className="pi-fill" d="M3.5 16.5L16 4L28.5 16.5Z" />
        <path className="pi-line" d="M11 9.5H21M8 13H24" />
      </>
    ),
  },
  carabao: {
    label: 'Kalabaw',
    art: (
      <>
        <path className="pi-line" d="M1.5 24.5H30.5" />
        {/* the carabao from the scenery, scaled down */}
        <g transform="translate(17.8 24.5) scale(0.2)">
          <path className="pi-bold" d="M-40 -26V0M-27 -24V0M36 -24V0M48 -26V0" />
          <path className="pi-line" d="M60 -52Q68 -40 64 -24" />
          <path
            className="pi-fill"
            d="M-50 -48C-48 -66 -10 -72 30 -66C52 -62 62 -52 60 -38C58 -26 48 -22 40 -22L-40 -22C-52 -24 -56 -36 -50 -48Z"
          />
          <path
            className="pi-fill"
            d="M-48 -52C-60 -54 -72 -48 -80 -34C-84 -28 -84 -22 -78 -20C-72 -18 -66 -24 -60 -30C-56 -36 -50 -40 -46 -44Z"
          />
          <path className="pi-bold" d="M-66 -46C-58 -55 -45 -54 -40 -64M-71 -48C-66 -59 -53 -61 -47 -71" />
          <circle className="pi-dot" cx="-72" cy="-37" r="4" />
          <g transform="translate(14 -67)">
            <path className="pi-fill" d="M-8 0Q0 -10 10 -3Q4 2 -8 0Z" />
            <path className="pi-line" d="M6 -4Q11 -12 7 -17L15 -16" />
          </g>
        </g>
      </>
    ),
  },
  rice: {
    label: 'Palay',
    art: (
      <>
        <path className="pi-line" d="M16 29V6M16 24Q22 19 26 21M16 26Q10 22 6 24" />
        <ellipse className="pi-fill" cx="16" cy="5" rx="1.8" ry="2.8" />
        {[9, 13.5, 18].map((y) => (
          <g key={y}>
            <ellipse className="pi-fill" cx="13.4" cy={y} rx="1.7" ry="3" transform={`rotate(-35 13.4 ${y})`} />
            <ellipse className="pi-fill" cx="18.6" cy={y} rx="1.7" ry="3" transform={`rotate(35 18.6 ${y})`} />
          </g>
        ))}
      </>
    ),
  },
  bowl: {
    label: 'Kanin',
    art: (
      <>
        <path className="pi-line" d="M12 8Q10 6 12 3.5M16 8Q14 6 16 3.5M20 8Q18 6 20 3.5" />
        <path className="pi-fill" d="M7 16.5Q8 10.5 16 10.5Q24 10.5 25 16.5Z" />
        <path className="pi-line" d="M12 13.5l1 -.6M17 12.8l1 .5M20.5 14.5l1 -.3M14.5 15.2l1 .2" />
        <path className="pi-fill" d="M4.5 16.5H27.5Q26.5 26 16 27Q5.5 26 4.5 16.5Z" />
        <path className="pi-line" d="M12.5 27L13 29H19L19.5 27M9 20.5Q16 22.5 23 20.5" />
      </>
    ),
  },
  fish: {
    label: 'Isda',
    art: (
      <>
        <path className="pi-fill" d="M23.5 16L29 10.5L28 16L29 21.5Z" />
        <path className="pi-fill" d="M14 10Q17 6.5 20 10.5" />
        <path className="pi-fill" d="M3.5 16C8 9 18 8.5 24 16C18 23.5 8 23 3.5 16Z" />
        <path className="pi-line" d="M12 11.5Q14 16 12 20.5M16 14l2 2l-2 2M19 14l2 2l-2 2" />
        <circle className="pi-dot" cx="8.5" cy="15" r="1.2" />
      </>
    ),
  },
  rooster: {
    label: 'Manok',
    art: (
      <>
        <path className="pi-line" d="M10 16C6 12 4.5 8 6 4M11.5 15.5C9.5 11 9.5 7 11.5 4M9 18C4.5 17 2.5 13 3 9" />
        <path className="pi-bold" d="M15 24V28.5M19 24V28.5" />
        <path className="pi-line" d="M12.5 28.5H16M17 28.5H21" />
        <path className="pi-fill" d="M20.5 6.5Q20 3 22 4.5Q23 2 24.5 5.5" />
        <path
          className="pi-fill"
          d="M21 6C24 6 25.5 8.5 24.5 11L27 12.2L24.5 13.2C23.5 16 25 19 22 22C19 25 12 25 9 21C7 18 8 15 11 15C14 15 17 15 18.5 12C18 9 18.5 6 21 6Z"
        />
        <path className="pi-line" d="M24 13.4Q25 15.5 23 15.6M12 18Q15 21 19 19" />
        <circle className="pi-dot" cx="22" cy="8.8" r="1.1" />
      </>
    ),
  },
  eagle: {
    label: 'Agila',
    art: (
      <>
        <path className="pi-line" d="M14 12L9 8M16 11L12 5.5M18.5 10.5L16.5 4.5M12 14L6.5 12M11 17L6 16.5" />
        <path className="pi-fill" d="M10 29C9 21 10 15 14 12C17 10 21 10 24 12C25 14 24 16 22 17C20 19 19 23 20.5 29Z" />
        <path className="pi-fill" d="M23 11.5C26.5 11 29 13.5 28 17.5C27 16 25.5 15.5 23.5 16Z" />
        <path className="pi-line" d="M13 20Q15 23 14 26M18.3 12.2H22" />
        <circle className="pi-dot" cx="20.5" cy="13.8" r="1.1" />
      </>
    ),
  },
  sampaguita: {
    label: 'Sampaguita',
    art: (
      <>
        {PETALS.map((a) => (
          <path key={a} className="pi-fill" d="M16 16C12.5 12 13.5 7 16 4.5C18.5 7 19.5 12 16 16Z" transform={`rotate(${a} 16 16.5)`} />
        ))}
        <circle className="pi-fill" cx="16" cy="16.5" r="2.4" />
        <circle className="pi-dot" cx="16" cy="16.5" r="0.9" />
      </>
    ),
  },
  sun: {
    label: 'Araw',
    art: (
      <>
        {SUN_RAYS.map((a) => (
          <path key={a} className="pi-line" d="M16 7.5V3" transform={`rotate(${a} 16 16)`} />
        ))}
        {SUN_RAYS.map((a) => (
          <path key={`s${a}`} className="pi-line" d="M14.5 8.8L16 6L17.5 8.8" transform={`rotate(${a + 22.5} 16 16)`} />
        ))}
        <circle className="pi-fill" cx="16" cy="16" r="5.5" />
      </>
    ),
  },
}

export const PROJECT_ICONS = Object.keys(ICONS)

// Projects saved before the drawings existed stored an emoji
export const EMOJI_TO_ICON = {
  '🥭': 'mango', '🥥': 'coconut', '🌴': 'palm', '🛖': 'kubo', '🐃': 'carabao', '🌾': 'rice',
  '🍚': 'bowl', '🐟': 'fish', '🐓': 'rooster', '🦅': 'eagle', '🌼': 'sampaguita', '☀️': 'sun',
}

export const iconLabel = (id) => ICONS[id]?.label ?? 'Proyekto'

export default function ProjectIcon({ icon, size = 24, className = '' }) {
  const art = (ICONS[icon] ?? ICONS.palm).art
  return (
    <svg className={`picon ${className}`} viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
      {art}
    </svg>
  )
}
