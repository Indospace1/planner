import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import { initGlbProxy } from './services/glbProxy'

// Check for the model proxy first, so every product model is requested from the right URL.
initGlbProxy().finally(() => ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App/>
  </React.StrictMode>
))
