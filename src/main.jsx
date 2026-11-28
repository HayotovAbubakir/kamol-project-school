import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import App from './App.jsx'
import { LanguageProvider } from './context/LanguageContext.jsx'
import { ThemeProvider } from './context/ThemeContext.jsx'
import { WallpaperProvider } from './context/WallpaperContext.jsx'
import { UiPreferencesProvider } from './context/UiPreferencesContext.jsx'
import { DialogProvider } from './context/DialogContext.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <LanguageProvider>
      <ThemeProvider>
        <UiPreferencesProvider>
          <WallpaperProvider>
            <DialogProvider>
            <BrowserRouter basename={import.meta.env.BASE_URL}>
              <App />
            </BrowserRouter>
            </DialogProvider>
          </WallpaperProvider>
        </UiPreferencesProvider>
      </ThemeProvider>
    </LanguageProvider>
  </StrictMode>,
)
