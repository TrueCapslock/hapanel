import './styles/main.css'
import { App } from './App.js'

const root = document.getElementById('app')
const app = App()
root.appendChild(app)

// Register service worker
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`./sw.js?v=${__APP_VERSION__}`).catch(() => {})
  })
}
