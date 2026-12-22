import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'bootstrap/dist/css/bootstrap.min.css'
import './styles.css'
import Results from './Results'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Results />
  </StrictMode>,
)
