import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'bootstrap/dist/css/bootstrap.min.css'
import './styles.css'
import Urban from './Urban'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Urban />
  </StrictMode>,
)
