import { useId } from 'react'

// Build-your-own cat. Each student mixes fur, pattern, eyes, mouth, hat, face, neck, paw and background.
// The look is stored in profiles.character_id as "k" + one base-36 digit per part (e.g. "k0310200000"),
// which fits the column's ^[a-z0-9_]{1,32}$ check. Old preset ids ("bookworm", …) still work.
// Only add options at the END of a list: the digit is an index, so reordering changes saved cats.

export const FUR = ['#f4a259', '#9ca3af', '#27272a', '#ffffff', '#fef3c7', '#b07a4f', '#f9a8d4', '#64748b', '#fdba74', '#c4b5fd'] as const
export const SHADE = ['#3f3f46', '#ea8a3a', '#8a5a3b', '#18181b', '#a1a1aa', '#f5deb3', '#f472b6', '#ffffff'] as const
export const EYE_COLOR = ['#1f2937', '#3f8f5a', '#eab308', '#3b82f6', '#b45309'] as const
export const BG = ['#fde68a', '#bae6fd', '#c7d2fe', '#fce7f3', '#ddd6fe', '#a7f3d0', '#fed7aa', '#1e293b', '#bfdbfe', '#e9d5ff', '#fecdd3', '#99f6e4'] as const

export const PATTERNS = ['plain', 'tabby', 'patch', 'calico', 'tuxedo', 'points'] as const
export const EYES = ['round', 'sparkle', 'wink', 'sleepy', 'happy', 'shocked'] as const
export const MOUTHS = ['smile', 'tongue', 'open', 'smirk', 'mustache', 'fangs'] as const
export const HATS = ['none', 'bow', 'crown', 'gradcap', 'hardhat', 'beanie', 'flower', 'headphones', 'cap'] as const
export const FACES = ['none', 'glasses', 'sunglasses', 'freckles', 'hearts', 'bandaid'] as const
export const NECKS = ['none', 'scarf', 'stethoscope', 'bowtie', 'pearls', 'bell'] as const
export const PAWS = ['none', 'wave', 'pinknails', 'rednails', 'goldnails', 'pencil'] as const

export interface CatLook {
  fur: number; pattern: number; shade: number; eyes: number; eyeColor: number
  mouth: number; hat: number; face: number; neck: number; paw: number; bg: number
}

export const LOOK_KEYS: (keyof CatLook)[] = ['fur', 'pattern', 'shade', 'eyes', 'eyeColor', 'mouth', 'hat', 'face', 'neck', 'paw', 'bg']
export const LOOK_SIZES: Record<keyof CatLook, number> = {
  fur: FUR.length, pattern: PATTERNS.length, shade: SHADE.length, eyes: EYES.length, eyeColor: EYE_COLOR.length,
  mouth: MOUTHS.length, hat: HATS.length, face: FACES.length, neck: NECKS.length, paw: PAWS.length, bg: BG.length,
}

export const DEFAULT_LOOK: CatLook = { fur: 0, pattern: 1, shade: 1, eyes: 0, eyeColor: 0, mouth: 0, hat: 0, face: 0, neck: 0, paw: 0, bg: 0 }

export function encodeLook(l: CatLook): string {
  return 'k' + LOOK_KEYS.map(k => Math.max(0, Math.min(LOOK_SIZES[k] - 1, l[k] | 0)).toString(36)).join('')
}

// Ready-made cats (the old presets keep their ids so cats picked before still show).
const L = (fur: number, pattern: number, shade: number, eyes: number, eyeColor: number, mouth: number,
  hat: number, face: number, neck: number, paw: number, bg: number): CatLook =>
  ({ fur, pattern, shade, eyes, eyeColor, mouth, hat, face, neck, paw, bg })

export const PRESETS: { id: string; label: string; look: CatLook }[] = [
  { id: 'boom',     label: 'Boom',      look: L(1, 3, 1, 2, 1, 1, 0, 0, 0, 4, 3) },
  { id: 'mustache', label: 'Mustache',  look: L(3, 4, 3, 5, 1, 4, 0, 0, 0, 0, 1) },
  { id: 'bookworm', label: 'Bookworm',  look: L(0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0) },
  { id: 'graduate', label: 'Graduate',  look: L(1, 1, 0, 0, 0, 0, 3, 0, 0, 0, 1) },
  { id: 'focus',    label: 'Focus',     look: L(2, 0, 3, 0, 2, 0, 7, 0, 0, 0, 2) },
  { id: 'princess', label: 'Princess',  look: L(6, 0, 6, 1, 0, 0, 1, 4, 4, 2, 3) },
  { id: 'royal',    label: 'Royal',     look: L(4, 5, 5, 0, 3, 3, 2, 0, 0, 0, 4) },
  { id: 'doctor',   label: 'Doctor',    look: L(3, 2, 4, 0, 1, 0, 0, 0, 2, 0, 5) },
  { id: 'engineer', label: 'Engineer',  look: L(5, 1, 2, 0, 0, 0, 4, 0, 0, 5, 6) },
  { id: 'nightowl', label: 'Night Owl', look: L(7, 0, 0, 3, 0, 0, 5, 0, 0, 0, 7) },
  { id: 'chill',    label: 'Chill',     look: L(4, 2, 2, 4, 0, 0, 0, 2, 1, 0, 8) },
  { id: 'sleepy',   label: 'Sleepy',    look: L(1, 1, 4, 3, 0, 0, 0, 0, 0, 0, 9) },
  { id: 'blossom',  label: 'Blossom',   look: L(8, 5, 1, 1, 1, 0, 6, 0, 0, 0, 10) },
  { id: 'classic',  label: 'Classic',   look: L(2, 0, 3, 0, 2, 0, 0, 0, 5, 0, 11) },
]

export function decodeLook(id: string | null | undefined): CatLook | null {
  if (!id) return null
  const preset = PRESETS.find(p => p.id === id)
  if (preset) return preset.look
  if (!/^k[0-9a-z]+$/.test(id)) return null
  const out = { ...DEFAULT_LOOK }
  LOOK_KEYS.forEach((k, i) => {
    const v = parseInt(id[i + 1] ?? '', 36)
    if (Number.isFinite(v) && v >= 0 && v < LOOK_SIZES[k]) out[k] = v
  })
  return out
}

export function randomLook(): CatLook {
  const r = (n: number) => Math.floor(Math.random() * n)
  const out = {} as CatLook
  LOOK_KEYS.forEach(k => { out[k] = r(LOOK_SIZES[k]) })
  // Keep randoms tidy: most cats without a paw or face extra.
  if (Math.random() < 0.6) out.paw = 0
  if (Math.random() < 0.5) out.face = 0
  return out
}

function isDark(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255
  return 0.299 * r + 0.587 * g + 0.114 * b < 110
}

const INK = '#1f2937'
const PINK = '#f9a8b8'

// One cat head in a 100×100 box. `tile` draws (and clips to) the round background.
export function CatFace({
  look, size = 40, tile = true, className = '', title,
}: {
  look: CatLook
  size?: number
  tile?: boolean
  className?: string
  title?: string
}) {
  const clip = 'cat' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const fur = FUR[look.fur] ?? FUR[0]
  const shade = SHADE[look.shade] ?? SHADE[0]
  const pattern = PATTERNS[look.pattern] ?? 'plain'
  const eyes = EYES[look.eyes] ?? 'round'
  const mouth = MOUTHS[look.mouth] ?? 'smile'
  const hat = HATS[look.hat] ?? 'none'
  const face = FACES[look.face] ?? 'none'
  const neck = NECKS[look.neck] ?? 'none'
  const paw = PAWS[look.paw] ?? 'none'
  const bg = BG[look.bg] ?? BG[0]
  const iris = EYE_COLOR[look.eyeColor] ?? INK

  const dark = isDark(fur)
  // Tuxedo: the top of the head (around the eyes) is the shade colour, so the eyes follow that.
  const eyeAreaDark = pattern === 'tuxedo' ? isDark(shade) : dark
  const line = dark ? '#e5e7eb' : INK
  const eyeInk = eyeAreaDark && iris === INK ? '#fde047' : iris
  const earFill = pattern === 'tuxedo' || pattern === 'points' ? shade : fur
  const rightEar = pattern === 'calico' ? '#27272a' : earFill
  const innerEar = pattern === 'points' ? shade : PINK
  const hatOnTop = hat === 'gradcap' || hat === 'hardhat' || hat === 'beanie' || hat === 'crown' || hat === 'cap'
  const white = fur === '#ffffff'
  const nails = paw === 'pinknails' || paw === 'rednails' || paw === 'goldnails'
  const nail = paw === 'pinknails' ? '#f9a8d4' : paw === 'rednails' ? '#e11d48' : '#f8dcd2'

  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={`shrink-0 ${className}`}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {tile && (
        <>
          <defs><clipPath id={clip}><circle cx="50" cy="50" r="50" /></clipPath></defs>
          <circle cx="50" cy="50" r="50" fill={bg} />
        </>
      )}
      <g clipPath={tile ? `url(#${clip})` : undefined}>
        {/* Ears */}
        <path d="M21 50 L25 17 L48 33 Z" fill={earFill} stroke={earFill} strokeWidth="6" strokeLinejoin="round" />
        <path d="M79 50 L75 17 L52 33 Z" fill={rightEar} stroke={rightEar} strokeWidth="6" strokeLinejoin="round" />
        <path d="M28 40 L29.5 25 L41 33 Z" fill={innerEar} />
        <path d="M72 40 L70.5 25 L59 33 Z" fill={innerEar} />

        {neck === 'scarf' && <rect x="60" y="86" width="10" height="16" rx="3" fill="#dc2626" />}

        {/* Head */}
        <ellipse cx="50" cy="60" rx="35" ry="29" fill={fur} />
        {white && <ellipse cx="50" cy="60" rx="35" ry="29" fill="none" stroke="#e4e4e7" strokeWidth="1.5" />}

        {/* Patterns */}
        {pattern === 'tabby' && !hatOnTop && (
          <g stroke={shade} strokeWidth="3" strokeLinecap="round">
            <path d="M43 34 L44.5 41" /><path d="M50 32.5 V40" /><path d="M57 34 L55.5 41" />
          </g>
        )}
        {pattern === 'tabby' && (
          <g stroke={shade} strokeWidth="2.5" strokeLinecap="round">
            <path d="M16.5 58 H22" /><path d="M17 64 H22" /><path d="M83.5 58 H78" /><path d="M83 64 H78" />
          </g>
        )}
        {pattern === 'patch' && <path d="M58 34 Q78 36 82 56 Q70 50 60 52 Q56 42 58 34 Z" fill={shade} />}
        {pattern === 'calico' && (
          <g>
            <path d="M17 56 Q18 36 40 32 Q42 44 34 50 Q26 50 17 56 Z" fill={shade} />
            <path d="M60 32 Q80 34 84 54 Q74 47 66 50 Q60 42 60 32 Z" fill="#27272a" />
          </g>
        )}
        {pattern === 'tuxedo' && (
          <path d="M15.5 60 Q15 31 50 31 Q85 31 84.5 60 Q78 50 66 49 Q57 49 53 58 L50 66 L47 58 Q43 49 34 49 Q22 50 15.5 60 Z" fill={shade} />
        )}
        {pattern === 'points' && <ellipse cx="50" cy="70" rx="13" ry="10" fill={shade} opacity="0.6" />}

        {/* Cheeks */}
        {face !== 'hearts' && (
          <>
            <ellipse cx="29" cy="69" rx="5.5" ry="3.2" fill={PINK} opacity="0.55" />
            <ellipse cx="71" cy="69" rx="5.5" ry="3.2" fill={PINK} opacity="0.55" />
          </>
        )}

        <Eyes kind={eyes} ink={eyeInk} line={eyeAreaDark ? '#e5e7eb' : INK} iris={iris} />

        {/* Nose */}
        <path d="M46.6 66 H53.4 L50 69.6 Z" fill="#f472b6" stroke="#f472b6" strokeWidth="1.2" strokeLinejoin="round" />

        <Mouth kind={mouth} line={line} />

        {/* Whiskers */}
        <g stroke={line} strokeWidth="1.2" strokeLinecap="round" opacity="0.45">
          <path d="M25 66 L11 63.5" /><path d="M25 70 L12 71.5" /><path d="M75 66 L89 63.5" /><path d="M75 70 L88 71.5" />
        </g>

        {/* Face extras */}
        {face === 'glasses' && (
          <g fill="none" stroke={eyeAreaDark ? '#e5e7eb' : INK} strokeWidth="2.4">
            <circle cx="39" cy="58" r="8.5" /><circle cx="61" cy="58" r="8.5" /><path d="M47.5 57 Q50 55 52.5 57" />
          </g>
        )}
        {face === 'sunglasses' && (
          <g>
            <path d="M28 52 H48 Q48 64 39 64 Q29 64 28 52 Z" fill="#111827" />
            <path d="M52 52 H72 Q71 64 61 64 Q52 64 52 52 Z" fill="#111827" />
            <path d="M25 52 H75" stroke="#111827" strokeWidth="2.6" strokeLinecap="round" />
            <path d="M31 55 L35 55 M55 55 L59 55" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" opacity="0.7" />
          </g>
        )}
        {face === 'freckles' && (
          <g fill={dark ? '#fcd34d' : '#a16207'} opacity="0.7">
            <circle cx="26" cy="67" r="1.2" /><circle cx="30" cy="70" r="1.2" /><circle cx="31" cy="66" r="1.1" />
            <circle cx="74" cy="67" r="1.2" /><circle cx="70" cy="70" r="1.2" /><circle cx="69" cy="66" r="1.1" />
          </g>
        )}
        {face === 'hearts' && (
          <g fill="#f43f5e">
            <path d="M29 72 L24.5 67.5 A2.6 2.6 0 0 1 29 64.8 A2.6 2.6 0 0 1 33.5 67.5 Z" />
            <path d="M71 72 L66.5 67.5 A2.6 2.6 0 0 1 71 64.8 A2.6 2.6 0 0 1 75.5 67.5 Z" />
          </g>
        )}
        {face === 'bandaid' && (
          <g transform="translate(71 72) rotate(-28)">
            <rect x="-8" y="-3" width="16" height="6" rx="3" fill="#fcd9b6" stroke="#e7b48a" strokeWidth="0.8" />
            <rect x="-2.6" y="-2.4" width="5.2" height="4.8" fill="#f2c59c" />
          </g>
        )}

        {/* Hats */}
        {hat === 'gradcap' && (
          <g>
            <path d="M33 31 Q50 39 67 31 V24 H33 Z" fill="#1e293b" />
            <path d="M50 10 L85 23 L50 36 L15 23 Z" fill="#334155" stroke="#1e293b" strokeWidth="2" strokeLinejoin="round" />
            <path d="M50 23 L78 30 V40" fill="none" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" />
            <circle cx="78" cy="42" r="3" fill="#f59e0b" />
          </g>
        )}
        {hat === 'headphones' && (
          <g>
            <path d="M17 56 Q17 20 50 20 Q83 20 83 56" fill="none" stroke="#e11d48" strokeWidth="5.5" strokeLinecap="round" />
            <rect x="9" y="50" width="12" height="20" rx="5" fill="#e11d48" />
            <rect x="79" y="50" width="12" height="20" rx="5" fill="#e11d48" />
          </g>
        )}
        {hat === 'bow' && (
          <g transform="translate(70 32) rotate(18)">
            <path d="M0 0 L-12 -8 Q-15 0 -12 8 Z" fill="#ec4899" stroke="#ec4899" strokeWidth="2" strokeLinejoin="round" />
            <path d="M0 0 L12 -8 Q15 0 12 8 Z" fill="#ec4899" stroke="#ec4899" strokeWidth="2" strokeLinejoin="round" />
            <circle r="3.8" fill="#be185d" />
          </g>
        )}
        {hat === 'crown' && (
          <path d="M32 34 L30 15 L40 24 L50 11 L60 24 L70 15 L68 34 Z" fill="#facc15" stroke="#eab308" strokeWidth="2.4" strokeLinejoin="round" />
        )}
        {hat === 'hardhat' && (
          <g>
            <path d="M24 37 Q24 12 50 12 Q76 12 76 37 Z" fill="#facc15" />
            <path d="M50 12 V35" stroke="#eab308" strokeWidth="3" />
            <rect x="17" y="33" width="66" height="7" rx="3.5" fill="#eab308" />
          </g>
        )}
        {hat === 'beanie' && (
          <g>
            <path d="M23 38 Q23 12 50 12 Q77 12 77 38 Z" fill="#6366f1" />
            <rect x="20" y="33" width="60" height="9" rx="4.5" fill="#4f46e5" />
            <circle cx="50" cy="10" r="6" fill="#e0e7ff" />
          </g>
        )}
        {hat === 'flower' && (
          <g transform="translate(29 33)">
            {[0, 72, 144, 216, 288].map(r => (
              <ellipse key={r} cx="0" cy="-6" rx="4" ry="6" fill="#fb7185" transform={`rotate(${r})`} />
            ))}
            <circle r="3.6" fill="#fde047" />
          </g>
        )}
        {hat === 'cap' && (
          <g>
            <path d="M24 38 Q24 13 50 13 Q76 13 76 38 Z" fill="#2563eb" />
            <path d="M50 37 Q72 33 93 39 Q87 46 70 44 Q58 42 50 42 Z" fill="#1d4ed8" />
            <circle cx="50" cy="14" r="2.6" fill="#1e40af" />
          </g>
        )}

        {/* Neck */}
        {neck === 'scarf' && <path d="M24 82 Q50 94 76 82 L76 90 Q50 101 24 90 Z" fill="#ef4444" />}
        {neck === 'stethoscope' && (
          <g fill="none" stroke="#475569" strokeWidth="2.6" strokeLinecap="round">
            <path d="M33 84 Q36 96 50 96 Q64 96 67 84" />
            <circle cx="71" cy="90" r="4.2" fill="#94a3b8" />
          </g>
        )}
        {neck === 'bowtie' && (
          <g transform="translate(50 92)">
            <path d="M0 0 L-11 -6 V6 Z" fill="#dc2626" stroke="#dc2626" strokeWidth="2" strokeLinejoin="round" />
            <path d="M0 0 L11 -6 V6 Z" fill="#dc2626" stroke="#dc2626" strokeWidth="2" strokeLinejoin="round" />
            <circle r="3" fill="#991b1b" />
          </g>
        )}
        {neck === 'pearls' && (
          <g fill="#fafaf9" stroke="#d6d3d1" strokeWidth="0.6">
            {[26, 32, 38, 44, 50, 56, 62, 68, 74].map((x, i) => (
              <circle key={x} cx={x} cy={85 + Math.sin((i / 8) * Math.PI) * 6} r="2.8" />
            ))}
          </g>
        )}
        {neck === 'bell' && (
          <g>
            <path d="M25 84 Q50 94 75 84" fill="none" stroke="#dc2626" strokeWidth="4.5" strokeLinecap="round" />
            <circle cx="50" cy="93" r="5.5" fill="#facc15" stroke="#ca8a04" strokeWidth="1.2" />
            <path d="M47 94 H53" stroke="#a16207" strokeWidth="1.2" strokeLinecap="round" />
          </g>
        )}

        {/* Raised paw (bottom right): plain wave, nails, or holding a pencil */}
        {paw !== 'none' && (
          <g transform="translate(79 86) rotate(-12)">
            {paw === 'pencil' && (
              <g transform="rotate(-35)">
                <rect x="-3" y="-31" width="6" height="26" fill="#facc15" stroke="#ca8a04" strokeWidth="0.8" />
                <path d="M-3 -31 L0 -38 L3 -31 Z" fill="#fde68a" />
                <path d="M-1 -35.6 L0 -38 L1 -35.6 Z" fill={INK} />
                <rect x="-3" y="-7" width="6" height="4" fill="#f472b6" />
              </g>
            )}
            {nails && [-7, -2.4, 2.4, 7].map((x, i) => (
              <g key={x} transform={`translate(${x} ${-8.5 + Math.abs(i - 1.5) * 1.6}) rotate(${(i - 1.5) * 9})`}>
                <ellipse cx="0" cy="-6" rx="2.4" ry="7" fill={nail} stroke={paw === 'goldnails' ? '#ca8a04' : '#ffffff'} strokeWidth="0.6" />
                {paw === 'goldnails'
                  ? <path d="M-1.2 -10 Q1.4 -7.5 -0.6 -4.5 Q1 -2.6 0 -1" fill="none" stroke="#eab308" strokeWidth="1.1" />
                  : <path d="M-0.8 -10.5 V-6.5" stroke="#ffffff" strokeWidth="0.9" strokeLinecap="round" opacity="0.8" />}
              </g>
            ))}
            <ellipse cx="0" cy="0" rx="11" ry="12" fill={fur} stroke={white ? '#d4d4d8' : 'none'} strokeWidth="1.2" />
            {[-5.5, 0, 5.5].map(x => <path key={x} d={`M${x} -11.5 V-7`} stroke={dark ? '#71717a' : '#0000002e'} strokeWidth="1" strokeLinecap="round" />)}
            <ellipse cx="0" cy="3" rx="4.2" ry="3.4" fill={PINK} />
          </g>
        )}
      </g>
    </svg>
  )
}

function Eyes({ kind, ink, line, iris }: { kind: typeof EYES[number]; ink: string; line: string; iris: string }) {
  const closed = (d: string) => <path d={d} fill="none" stroke={line} strokeWidth="2.6" strokeLinecap="round" />
  const round = (cx: number) => (
    <g key={cx}>
      <ellipse cx={cx} cy="58" rx="4.6" ry="5.8" fill={ink} />
      {ink !== INK && <ellipse cx={cx} cy="58" rx="1.7" ry="4.6" fill={INK} />}
      <circle cx={cx + 1.6} cy="55.8" r="1.7" fill="#ffffff" />
    </g>
  )
  if (kind === 'sleepy') return <g>{closed('M34 59 Q39 63 44 59')}{closed('M56 59 Q61 63 66 59')}</g>
  if (kind === 'happy') return <g>{closed('M34 60 Q39 53 44 60')}{closed('M56 60 Q61 53 66 60')}</g>
  if (kind === 'wink') return <g>{closed('M33 59 Q39 54 45 59')}{round(61)}</g>
  if (kind === 'sparkle') {
    return (
      <g>
        {[39, 61].map(cx => (
          <g key={cx}>
            <ellipse cx={cx} cy="58" rx="6" ry="7.2" fill={iris} />
            {iris !== INK && <ellipse cx={cx} cy="59.5" rx="3.2" ry="4" fill={INK} opacity="0.85" />}
            <circle cx={cx + 2} cy="55" r="2.4" fill="#ffffff" />
            <circle cx={cx - 2.2} cy="61.5" r="1.2" fill="#ffffff" />
          </g>
        ))}
      </g>
    )
  }
  if (kind === 'shocked') {
    return (
      <g>
        {[39, 61].map(cx => (
          <g key={cx}>
            <circle cx={cx} cy="57" r="7.6" fill="#ffffff" stroke={INK} strokeWidth="1.4" />
            <circle cx={cx} cy="57" r="5.2" fill={iris === INK ? '#8fa596' : iris} />
            <circle cx={cx} cy="57" r="2.4" fill={INK} />
            <circle cx={cx + 1.8} cy="55" r="1.2" fill="#ffffff" />
          </g>
        ))}
      </g>
    )
  }
  return <g>{round(39)}{round(61)}</g>
}

function Mouth({ kind, line }: { kind: typeof MOUTHS[number]; line: string }) {
  const smile = <path d="M50 69.6 Q47.5 73.5 44 71.6 M50 69.6 Q52.5 73.5 56 71.6" fill="none" stroke={line} strokeWidth="1.7" strokeLinecap="round" />
  if (kind === 'tongue') {
    return (
      <g>
        <path d="M43 71 Q50 78 57 71 Q55 76 50 76 Q45 76 43 71 Z" fill="#7f1d1d" />
        <path d="M45.5 73 Q50 72 54.5 73 L54.5 83 Q50 89 45.5 83 Z" fill="#f08fa8" />
        <path d="M50 74 V83" stroke="#d9718c" strokeWidth="1" strokeLinecap="round" />
      </g>
    )
  }
  if (kind === 'open') return <g>{smile}<ellipse cx="50" cy="75.5" rx="3.6" ry="4" fill="#7f1d1d" /></g>
  if (kind === 'smirk') return <path d="M45 72.5 Q51 74.5 57 70" fill="none" stroke={line} strokeWidth="1.8" strokeLinecap="round" />
  if (kind === 'mustache') {
    return (
      <g>
        <path d="M46.5 75 Q50 80 53.5 75 Z" fill="#e88fa0" />
        <path d="M50 70.5 Q44 68 38.5 71.5 Q35 74 31.5 71.5 Q33.5 78 40.5 75.5 Q46 73.5 50 72.6 Q54 73.5 59.5 75.5 Q66.5 78 68.5 71.5 Q65 74 61.5 71.5 Q56 68 50 70.5 Z" fill="#27272a" stroke={line === INK ? 'none' : '#e5e7eb'} strokeWidth="0.6" />
      </g>
    )
  }
  if (kind === 'fangs') {
    return (
      <g>
        {smile}
        <path d="M45.2 71.6 L46.6 75.6 L48 71.9 Z" fill="#ffffff" stroke={INK} strokeWidth="0.6" strokeLinejoin="round" />
        <path d="M52 71.9 L53.4 75.6 L54.8 71.6 Z" fill="#ffffff" stroke={INK} strokeWidth="0.6" strokeLinejoin="round" />
      </g>
    )
  }
  return smile
}

// Avatar used on ranks: the student's cat, or the first letter when none is made yet.
export function StudentAvatar({
  characterId, name, size = 32,
}: { characterId: string | null | undefined; name: string; size?: number }) {
  const look = decodeLook(characterId)
  if (look) return <CatFace look={look} size={size} title={`${name}'s cat`} />
  return (
    <div
      style={{ width: size, height: size }}
      className="rounded-full bg-primary-100 dark:bg-primary-900 flex items-center justify-center text-sm font-semibold text-primary-700 dark:text-primary-300 shrink-0"
    >
      {name?.[0]?.toUpperCase() ?? '?'}
    </div>
  )
}
