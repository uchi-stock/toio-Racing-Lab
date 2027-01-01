import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'bootstrap/dist/css/bootstrap.min.css'
import './styles.css'
import App from './App'
import { redirectLegacyCourse } from './lib/query'

// 古いアドレス（?v=k2&course=suzuka-south など）は、トップの同じコースへ移す（#631）
if (!redirectLegacyCourse()) {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
