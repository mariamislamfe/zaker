import { Instagram } from 'lucide-react'
import { Input } from '../ui/Input'
import { ZAKER_INSTAGRAM, instagramUrl, type InstagramAnswer } from '../../lib/instagram'

export function InstagramFields({ value, onChange }: { value: InstagramAnswer; onChange: (v: InstagramAnswer) => void }) {
  return (
    <div>
      <Input
        label="Instagram username"
        type="text"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        maxLength={100}
        placeholder={value.none ? '' : 'e.g. ahmed.ali'}
        value={value.none ? '' : value.username}
        disabled={value.none}
        onChange={e => onChange({ username: e.target.value, none: false })}
        leftIcon={<span className="text-xs font-bold">@</span>}
        className="min-h-[44px] disabled:opacity-50"
        hint="Only the Zaker team can see it."
      />
      <label className="flex min-h-[44px] w-fit cursor-pointer items-center gap-2.5 pr-3 text-sm text-zinc-600 dark:text-zinc-400">
        <input
          type="checkbox"
          checked={value.none}
          onChange={e => onChange({ ...value, none: e.target.checked })}
          className="h-5 w-5 rounded accent-primary-600"
        />
        I don't have Instagram
      </label>
    </div>
  )
}

/** Zaker's account with a follow button. Opens Instagram in a new tab, so nothing typed here is lost. */
export function FollowZaker() {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-tr from-amber-500 via-pink-600 to-purple-600 text-white">
        <Instagram size={20} />
      </span>
      <div className="min-w-0 flex-1 basis-36">
        <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100" dir="ltr">@{ZAKER_INSTAGRAM}</p>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">Follow us for events, ranks and Student of the Day.</p>
      </div>
      <a
        href={instagramUrl(ZAKER_INSTAGRAM)}
        target="_blank"
        rel="noopener noreferrer"
        className="flex min-h-[44px] items-center rounded-lg bg-pink-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-pink-700"
      >
        Follow
      </a>
    </div>
  )
}
