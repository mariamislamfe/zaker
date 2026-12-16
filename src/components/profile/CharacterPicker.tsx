import { useState } from 'react'
import { Shuffle } from 'lucide-react'
import {
  BG, CatFace, decodeLook, DEFAULT_LOOK, encodeLook, EYE_COLOR, EYES, FACES, FUR, HATS, MOUTHS, NECKS,
  PATTERNS, PAWS, PRESETS, randomLook, SHADE, type CatLook,
} from '../../lib/characters'

type Part = keyof CatLook

// Tabs of the builder. Shape tabs show small cat previews; colour rows show swatches.
const TABS: { id: string; label: string; shape?: { part: Part; names: readonly string[] }; colors?: { part: Part; list: readonly string[]; label?: string }[] }[] = [
  { id: 'fur',     label: 'Fur',     colors: [{ part: 'fur', list: FUR }] },
  { id: 'pattern', label: 'Pattern', shape: { part: 'pattern', names: PATTERNS }, colors: [{ part: 'shade', list: SHADE, label: 'Pattern colour' }] },
  { id: 'eyes',    label: 'Eyes',    shape: { part: 'eyes', names: EYES }, colors: [{ part: 'eyeColor', list: EYE_COLOR, label: 'Eye colour' }] },
  { id: 'mouth',   label: 'Mouth',    shape: { part: 'mouth', names: MOUTHS } },
  { id: 'hat',     label: 'Hat',  shape: { part: 'hat', names: HATS } },
  { id: 'face',    label: 'Face',      shape: { part: 'face', names: FACES } },
  { id: 'neck',    label: 'Neck',    shape: { part: 'neck', names: NECKS } },
  { id: 'paw',     label: 'Paw',      shape: { part: 'paw', names: PAWS } },
  { id: 'bg',      label: 'Background', colors: [{ part: 'bg', list: BG }] },
]

const NAME: Record<string, string> = {
  plain: 'Plain', tabby: 'Tabby', patch: 'Patch', calico: 'Calico', tuxedo: 'Tuxedo', points: 'Points',
  round: 'Round', sparkle: 'Sparkly', wink: 'Wink', sleepy: 'Sleepy', happy: 'Happy', shocked: 'Shocked',
  smile: 'Smile', tongue: 'Tongue out', open: 'Oh!', smirk: 'Smirk', mustache: 'Mustache', fangs: 'Fangs',
  none: 'None', bow: 'Bow', crown: 'Crown', gradcap: 'Grad cap', hardhat: 'Hard hat', beanie: 'Beanie',
  flower: 'Flower', headphones: 'Headphones', cap: 'Cap', glasses: 'Glasses', sunglasses: 'Shades',
  freckles: 'Freckles', hearts: 'Hearts', bandaid: 'Plaster', scarf: 'Scarf', stethoscope: 'Stethoscope',
  bowtie: 'Bow tie', pearls: 'Pearls', bell: 'Bell', wave: 'Wave', pinknails: 'Pink nails',
  rednails: 'Red nails', goldnails: 'Gold nails', pencil: 'Pencil',
}

export function CharacterPicker({ value, onChange }: { value: string | null; onChange: (id: string) => void }) {
  const look = decodeLook(value) ?? DEFAULT_LOOK
  const [tab, setTab] = useState(TABS[0].id)
  const current = TABS.find(t => t.id === tab) ?? TABS[0]

  const set = (part: Part, v: number) => onChange(encodeLook({ ...look, [part]: v }))

  return (
    <div className="space-y-4">
      {/* Preview */}
      <div className="flex items-center gap-4">
        <CatFace look={look} size={112} title="Your cat" />
        <div className="flex flex-col gap-2 min-w-0">
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Make a cat that looks like you. It shows next to your name on every rank.
          </p>
          <button
            type="button"
            onClick={() => onChange(encodeLook(randomLook()))}
            className="self-start inline-flex items-center gap-2 min-h-[44px] px-4 rounded-lg border border-zinc-200 dark:border-zinc-700 text-sm font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
          >
            <Shuffle size={16} /> Surprise me
          </button>
        </div>
      </div>

      {/* Ready-made starting points */}
      <div>
        <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 mb-1.5">Start from a ready-made cat</p>
        <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
          {PRESETS.map(p => (
            <button
              key={p.id}
              type="button"
              onClick={() => onChange(encodeLook(p.look))}
              title={p.label}
              aria-label={`Start from ${p.label}`}
              className="shrink-0 rounded-full p-0.5 hover:ring-2 hover:ring-primary-300 focus-visible:ring-2 focus-visible:ring-primary-500"
            >
              <CatFace look={p.look} size={44} />
            </button>
          ))}
        </div>
      </div>

      {/* Part tabs */}
      <div role="tablist" aria-label="Cat parts" className="flex flex-wrap gap-1.5">
        {TABS.map(t => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={[
              'shrink-0 min-h-[44px] px-3 rounded-full text-xs font-semibold whitespace-nowrap transition-colors',
              tab === t.id
                ? 'bg-primary-600 text-white'
                : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700',
            ].join(' ')}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" aria-label={current.label} className="space-y-3">
        {current.shape && (
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
            {current.shape.names.map((name, i) => {
              const part = current.shape!.part
              const selected = look[part] === i
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => set(part, i)}
                  className={[
                    'flex flex-col items-center gap-1 rounded-xl p-2 border-2 transition-all',
                    selected
                      ? 'border-primary-500 bg-primary-50 dark:bg-primary-950'
                      : 'border-transparent bg-zinc-50 dark:bg-zinc-800/60 hover:bg-zinc-100 dark:hover:bg-zinc-800',
                  ].join(' ')}
                >
                  <CatFace look={{ ...look, [part]: i }} size={56} />
                  <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300 leading-tight text-center">{NAME[name] ?? name}</span>
                </button>
              )
            })}
          </div>
        )}

        {current.colors?.map(row => (
          <div key={row.part}>
            {row.label && <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 mb-1.5">{row.label}</p>}
            <div className="flex flex-wrap gap-2">
              {row.list.map((c, i) => {
                const selected = look[row.part] === i
                return (
                  <button
                    key={c + i}
                    type="button"
                    aria-pressed={selected}
                    aria-label={`${row.label ?? current.label} ${i + 1}`}
                    onClick={() => set(row.part, i)}
                    className={[
                      'w-11 h-11 rounded-full border transition-transform',
                      selected ? 'ring-[3px] ring-primary-500 ring-offset-2 ring-offset-white dark:ring-offset-zinc-900 scale-105' : 'hover:scale-105',
                      c === '#ffffff' ? 'border-zinc-300' : 'border-black/10',
                    ].join(' ')}
                    style={{ background: c }}
                  />
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function GenderPicker({ value, onChange }: { value: 'male' | 'female' | null; onChange: (g: 'male' | 'female') => void }) {
  const opts = [
    { id: 'female' as const, label: 'Female', on: 'bg-pink-500 border-pink-500 text-white', off: 'border-pink-200 text-pink-600 dark:border-pink-900 dark:text-pink-300 hover:bg-pink-50 dark:hover:bg-pink-950' },
    { id: 'male' as const, label: 'Male', on: 'bg-sky-500 border-sky-500 text-white', off: 'border-sky-200 text-sky-600 dark:border-sky-900 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950' },
  ]
  return (
    <div role="radiogroup" aria-label="Team" className="grid grid-cols-2 gap-2">
      {opts.map(o => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={`min-h-[44px] rounded-lg border-2 text-sm font-semibold transition-colors ${value === o.id ? o.on : o.off}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
