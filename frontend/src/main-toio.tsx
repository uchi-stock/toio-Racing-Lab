import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'bootstrap/dist/css/bootstrap.min.css'
import './styles.css'
import Toio from './Toio'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Toio />
  </StrictMode>,
)
