import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'

// A tab left open during a deploy asks for page files that no longer exist: reload once to
// get the new version (at most once a minute, so a dead connection cannot loop).
window.addEventListener('vite:preloadError', event => {
  try {
    if (Date.now() - Number(sessionStorage.getItem('zaker-reloaded') ?? 0) < 60_000) return
    sessionStorage.setItem('zaker-reloaded', String(Date.now()))
  } catch { return }
  event.preventDefault()
  window.location.reload()
})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
