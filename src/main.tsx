import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/figtree'
import '@fontsource-variable/nunito'
import './styles.css'
import App from './App'
import { debug } from './lib/debug'

// iOS Safari only applies :active styles when a touch listener exists — needed for native-feeling press highlights
// (?debug=notouch drops it, to rule it out when hunting per-tap jank)
if (!debug.noTouch) document.addEventListener('touchstart', () => {}, { passive: true })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
