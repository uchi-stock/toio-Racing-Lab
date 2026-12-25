import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'bootstrap/dist/css/bootstrap.min.css'
import './styles.css'
import Maze from './Maze'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Maze />
  </StrictMode>,
)
