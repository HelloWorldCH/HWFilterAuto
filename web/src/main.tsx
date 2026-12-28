import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import { installErrorHandlers, log } from './lib/log.ts'

installErrorHandlers()
log(`open ${location.href.split('?')[0]}`)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
