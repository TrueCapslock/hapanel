import { store } from '../store.js'
import { t } from '../i18n.js'

const menuItems = [
  { view: 'overview', label: t('menu.weather'), icon: 'partly_cloudy_day', detail: t('menu.weather_detail') },
  { view: 'lights', label: t('menu.lighting'), icon: 'lightbulb', detail: t('menu.lighting_detail') },
  { view: 'thermostats', label: t('menu.hvac'), icon: 'device_thermostat', detail: t('menu.hvac_detail') },
]

export function HomePage() {
  const el = document.createElement('div')
  el.className = 'page home-page'
  el.innerHTML = `
    <section class="home-hero">
      <div>
        <p class="home-kicker">${t('home.kicker')}</p>
        <h1>${t('home.title')}</h1>
      </div>
      <button class="home-settings-btn" type="button" aria-label="${t('home.settings')}"><span class="material-symbols-rounded">settings</span></button>
    </section>
    <section class="home-menu" aria-label="${t('home.menu')}">
      ${menuItems.map((item) => `
        <button class="home-menu-card" type="button" data-view="${item.view}">
          <span class="material-symbols-rounded home-menu-icon">${item.icon}</span>
          <strong>${item.label}</strong>
          <small>${item.detail}</small>
        </button>
      `).join('')}
    </section>
  `

  el.querySelectorAll('[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => store.navigate(btn.dataset.view))
  })

  el.querySelector('.home-settings-btn').addEventListener('click', () => store.navigate('settings'))

  return el
}
