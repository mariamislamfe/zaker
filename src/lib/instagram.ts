import { supabase } from './supabase'

// Zaker's own account, where events and ranks are posted.
export const ZAKER_INSTAGRAM = 'zaker_community'
export const instagramUrl = (username: string) => `https://www.instagram.com/${username}/`

export interface InstagramAnswer { username: string; none: boolean }
export const EMPTY_INSTAGRAM: InstagramAnswer = { username: '', none: false }

/** Accepts "@name", "name" or a pasted profile link. */
export function cleanInstagram(raw: string): string {
  return raw.trim().toLowerCase()
    .replace(/^(https?:\/\/)?(www\.)?instagram\.com\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/^@+/, '')
}

export function validateInstagram(v: InstagramAnswer): string | null {
  if (v.none) return null
  const name = cleanInstagram(v.username)
  if (!name) return 'Enter your Instagram username, or tick "I don\'t have Instagram".'
  if (!/^[a-z0-9._]{1,30}$/.test(name)) return 'Instagram usernames only have English letters, numbers, _ and . (30 at most).'
  return null
}

// Private table (student_instagram.sql): a student reads only their own row, the admin reads all.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const table = () => (supabase as any).from('student_instagram')

/** The saved answer, null when the student has not answered yet, undefined when it could not be read. */
export async function loadInstagram(userId: string): Promise<InstagramAnswer | null | undefined> {
  const { data, error } = await table().select('username').eq('user_id', userId).maybeSingle()
  if (error) return undefined
  return data ? { username: data.username ?? '', none: !data.username } : null
}

export async function saveInstagram(userId: string, v: InstagramAnswer): Promise<void> {
  const { error } = await table().upsert(
    { user_id: userId, username: v.none ? null : cleanInstagram(v.username) },
    { onConflict: 'user_id' },
  )
  if (error) throw error
}

/** Admin only (the database returns just your own row to anyone else). */
export async function loadAllInstagram(): Promise<Map<string, string>> {
  const { data } = await table().select('user_id, username').not('username', 'is', null)
  return new Map(((data ?? []) as { user_id: string; username: string }[]).map(r => [r.user_id, r.username]))
}
