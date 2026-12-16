// Supabase Edge Function: delivers one Zaker notification to the student's phones/browsers.
// Called by the database (social_features.sql) with { id } each time a notification is created.
//
// Secrets (Supabase dashboard → Edge Functions → Secrets):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (e.g. mailto:you@example.com)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
//
// Safe to call by anyone: it only sends a notification that exists, is less than
// 10 minutes old and has not been pushed yet, and marks it pushed first.
import webpush from 'npm:web-push@3.6.7'
import { createClient } from 'npm:@supabase/supabase-js@2'

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
})

webpush.setVapidDetails(
  Deno.env.get('VAPID_SUBJECT') ?? 'mailto:admin@example.com',
  Deno.env.get('VAPID_PUBLIC_KEY')!,
  Deno.env.get('VAPID_PRIVATE_KEY')!,
)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

Deno.serve(async req => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  let id: unknown
  try { ({ id } = await req.json()) } catch { return new Response('Bad request', { status: 400 }) }
  if (typeof id !== 'string' || !UUID.test(id)) return new Response('Bad request', { status: 400 })

  // Claim it: only the first call for a fresh notification goes on.
  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString()
  const { data: n } = await supabase
    .from('notifications')
    .update({ pushed_at: new Date().toISOString() })
    .eq('id', id)
    .is('pushed_at', null)
    .gte('created_at', since)
    .select('id, user_id, kind, title, body, link')
    .maybeSingle()
  if (!n) return new Response('Nothing to send', { status: 200 })

  const { data: subs } = await supabase
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('user_id', n.user_id)

  const payload = JSON.stringify({ title: n.title, body: n.body ?? '', link: n.link ?? '/', tag: `${n.kind}-${n.id}` })
  let sent = 0
  await Promise.all((subs ?? []).map(async s => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 12 })
      sent++
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode
      if (code === 404 || code === 410) await supabase.from('push_subscriptions').delete().eq('id', s.id)   // phone unsubscribed
    }
  }))

  return new Response(JSON.stringify({ sent }), { headers: { 'Content-Type': 'application/json' } })
})
