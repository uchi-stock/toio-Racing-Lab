import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'bootstrap/dist/css/bootstrap.min.css'
import './styles.css'
import Runs from './Runs'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Runs />
  </StrictMode>,
)
