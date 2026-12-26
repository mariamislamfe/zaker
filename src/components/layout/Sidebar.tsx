import React from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, BookOpen, BarChart2, Trophy, LogOut, Sun, Moon, ClipboardList, GraduationCap, ShieldCheck, Settings, ListChecks, Users,
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { useTheme } from '../../contexts/ThemeContext'
import { isStem } from '../../lib/education'
import { useGroupUnread } from '../../lib/groupChat'
import { Logo } from '../ui/Logo'

const ADMIN_EMAIL = 'mariamislam.stem26@gmail.com'

const NAV_ITEMS = [
  { label: 'Dashboard', path: '/', icon: LayoutDashboard },
  { label: 'Subjects', path: '/subjects', icon: BookOpen },
  { label: 'Analytics', path: '/analytics', icon: BarChart2 },
  { label: 'Routine', path: '/routine', icon: ListChecks },
  { label: 'Rank', path: '/social', icon: Trophy },
  { label: 'Groups', path: '/groups', icon: Users },
  // URT is a STEM-only exam tracker
  { label: 'URT Tracker', path: '/urt', icon: ClipboardList, stemOnly: true },
  { label: 'Curriculum', path: '/curriculum', icon: GraduationCap },
  { label: 'Settings', path: '/settings', icon: Settings },
]

export function Sidebar() {
  const { user, profile, signOut } = useAuth()
  const { theme, toggleTheme } = useTheme()
  const navigate = useNavigate()
  const unreadChat = Object.values(useGroupUnread()).reduce((a, b) => a + b, 0)
  const isAdmin = user?.email === ADMIN_EMAIL

  async function handleSignOut() {
    await signOut()
    navigate('/auth')
  }

  return (
    <aside className="flex flex-col w-60 h-full overflow-y-auto bg-white dark:bg-zinc-900 border-r border-zinc-200 dark:border-zinc-800 shrink-0">
      {/* Logo */}
      <div className="flex items-center gap-2.5 px-5 h-16 shrink-0 border-b border-zinc-200 dark:border-zinc-800">
        <Logo size={30} />
        <span className="text-lg font-bold text-zinc-900 dark:text-zinc-100 tracking-tight">
          Zaker
        </span>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1">
        {NAV_ITEMS.filter(item => !item.stemOnly || isStem(profile)).map(({ label, path, icon: Icon }) => (
          <NavLink
            key={path}
            to={path}
            end={path === '/'}
            className={({ isActive }) =>
              [
                'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                isActive
                  ? 'bg-primary-50 dark:bg-primary-950 text-primary-700 dark:text-primary-300'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100',
              ].join(' ')
            }
          >
            <Icon size={18} />
            {label}
            {path === '/groups' && unreadChat > 0 && (
              <span className="ml-auto inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] font-bold text-white" dir="ltr" aria-label={`${unreadChat} unread messages`}>
                {unreadChat > 99 ? '99+' : unreadChat}
              </span>
            )}
          </NavLink>
        ))}

        {isAdmin && (
          <NavLink
            to="/admin"
            className={({ isActive }) =>
              [
                'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                isActive
                  ? 'bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                  : 'text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950',
              ].join(' ')
            }
          >
            <ShieldCheck size={18} />
            Admin
          </NavLink>
        )}
      </nav>

      {/* Bottom section */}
      <div className="px-3 py-4 border-t border-zinc-200 dark:border-zinc-800 space-y-1">
        {/* Theme toggle */}
        <button
          onClick={toggleTheme}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
        >
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          {theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
        </button>

        {/* Profile */}
        <div className="flex items-center gap-3 px-3 py-2.5">
          <div className="w-8 h-8 rounded-full bg-primary-100 dark:bg-primary-900 flex items-center justify-center text-sm font-semibold text-primary-700 dark:text-primary-300 shrink-0">
            {profile?.username?.[0]?.toUpperCase() ?? '?'}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
              {profile?.nickname || profile?.username || 'User'}
            </p>
            <p className="text-xs text-zinc-400 truncate">{profile?.full_name}</p>
          </div>
        </div>

        {/* Sign out */}
        <button
          onClick={handleSignOut}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-red-500 hover:bg-red-50 dark:hover:bg-red-950 transition-colors"
        >
          <LogOut size={18} />
          Sign Out
        </button>

        <p className="px-3 pt-2 text-[11px] text-zinc-400" dir="ltr">
          © {new Date().getFullYear()} Zaker · Made by <a href="https://www.instagram.com/websity.eg/" target="_blank" rel="noopener noreferrer" className="hover:text-primary-500 underline-offset-2 hover:underline">Websity</a>
        </p>
      </div>
    </aside>
  )
}
