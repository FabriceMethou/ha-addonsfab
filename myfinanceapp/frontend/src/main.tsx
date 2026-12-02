import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
// Inter is bundled with the app: no request to Google Fonts on page load.
import '@fontsource-variable/inter'
import './index.css'
// The new look; applies only under <html data-look="new"> (AppearanceContext).
import './styles/new-look.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
