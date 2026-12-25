import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { Card } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import {
  EducationFields, validateEducation, type EducationValue,
} from '../components/profile/EducationFields'
import { getEducation } from '../lib/education'
import { FollowZaker, InstagramFields } from '../components/profile/InstagramFields'
import { EMPTY_INSTAGRAM, loadInstagram, saveInstagram, validateInstagram } from '../lib/instagram'
import { CharacterPicker, GenderPicker } from '../components/profile/CharacterPicker'

function educationFromProfile(profile: Parameters<typeof getEducation>[0]): EducationValue {
  const e = getEducation(profile)
  return { level: e.level, track: e.track, university: e.university ?? '', faculty: e.faculty }
}

export function SettingsPage() {
  const { user, profile, updateProfile } = useAuth()
  const [instagram, setInstagram] = useState(EMPTY_INSTAGRAM)
  const [instagramChanged, setInstagramChanged] = useState(false)

  const [nickname, setNickname] = useState(profile?.nickname ?? '')
  const [education, setEducation] = useState<EducationValue>(() => educationFromProfile(profile))
  const [characterId, setCharacterId] = useState<string | null>(profile?.character_id ?? null)
  const [gender, setGender] = useState<'male' | 'female' | null>(profile?.gender ?? null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  // The profile arrives asynchronously after sign-in.
  useEffect(() => {
    setNickname(profile?.nickname ?? '')
    setEducation(educationFromProfile(profile))
    setCharacterId(profile?.character_id ?? null)
    setGender(profile?.gender ?? null)
  }, [profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (user?.id) loadInstagram(user.id).then(v => { if (v) setInstagram(v) })
  }, [user?.id])

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setSaved(false)

    const eduError = validateEducation(education)
    if (eduError) { setError(eduError); return }

    const igError = instagramChanged ? validateInstagram(instagram) : null
    if (igError) { setError(igError); return }

    const isUni = education.level === 'university'
    setSaving(true)
    try {
      await updateProfile({
        nickname: nickname.trim() || null,
        education_level: education.level,
        hs_track: isUni ? null : education.track,
        university: isUni ? education.university.trim() : null,
        faculty: isUni ? education.faculty : null,
        character_id: characterId,
        gender,
      })
      if (instagramChanged && user) {
        await saveInstagram(user.id, instagram)
        setInstagramChanged(false)
      }
      setSaved(true)
    } catch (err) {
      // Supabase errors are plain objects with a `message`, not Error instances.
      const msg = (err as { message?: string } | null)?.message
      setError(msg ? `Failed to save settings: ${msg}` : 'Failed to save settings.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6 max-w-xl">
      <div>
        <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Settings</h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
          Your nickname, character and stage decide how you appear on the ranks and which features you get.
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        <Card padding="lg">
          <h2 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300 mb-4">Display name</h2>
          <Input
            label="Nickname"
            value={nickname}
            onChange={e => { setNickname(e.target.value); setSaved(false) }}
            maxLength={24}
            placeholder={profile?.username ?? ''}
            hint="Shown on every leaderboard instead of your username. Leave empty to show your username."
          />
        </Card>

        <Card padding="lg">
          <h2 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300 mb-1">Your character</h2>
          <p className="text-xs text-zinc-400 mb-4">Shown next to your name on every rank.</p>
          <CharacterPicker value={characterId} onChange={id => { setCharacterId(id); setSaved(false) }} />
        </Card>

        <Card padding="lg">
          <h2 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300 mb-1">Team</h2>
          <p className="text-xs text-zinc-400 mb-4">Your study time counts for the females or the males in the cats battle on the Rank page.</p>
          <GenderPicker value={gender} onChange={g => { setGender(g); setSaved(false) }} />
        </Card>

        <Card padding="lg">
          <h2 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300 mb-4">Education</h2>
          <EducationFields
            value={education}
            onChange={v => { setEducation(v); setSaved(false) }}
          />
        </Card>

        <Card padding="lg">
          <h2 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300 mb-4">Instagram</h2>
          <InstagramFields value={instagram} onChange={v => { setInstagram(v); setInstagramChanged(true); setSaved(false) }} />
          <FollowZaker />
        </Card>

        {error && (
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        )}
        {saved && (
          <p className="text-sm text-emerald-600 dark:text-emerald-400">Saved.</p>
        )}

        <Button type="submit" loading={saving}>Save changes</Button>
      </form>
    </div>
  )
}
