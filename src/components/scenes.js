import { escapeHtml } from '../html.js'
import { store } from '../store.js'
import { t } from '../i18n.js'

// Scenes are grouped by their Home Assistant area. Scenes without an area, like "Watch a film",
// are activities and come first; areas follow the room order from Settings, then by name.
const ACTIVITIES = '__activities__'

// An icon and a colour for the bar under each scene, chosen from words in its name.
const LOOKS = [
  { words: ['film', 'movie', 'kino', 'cinema'], icon: 'movie', color: '#a77bea', bar: 'linear-gradient(90deg, #7b5cf0, #d9539c)' },
  { words: ['tv'], icon: 'tv', color: '#7fb4f0', bar: 'linear-gradient(90deg, #4d8de0, #7b5cf0)' },
  { words: ['natt', 'night', 'sleep', 'god natt'], icon: 'bedtime', color: '#e08a5a', bar: 'linear-gradient(90deg, #c4502f, #8f2f24)' },
  { words: ['dempet', 'dim', 'demp'], icon: 'brightness_medium', color: '#e2a35c', bar: 'linear-gradient(90deg, #c98a4b, #9b6034)' },
  { words: ['lese', 'read', 'les'], icon: 'menu_book', color: '#f3eadf', bar: 'linear-gradient(90deg, #ffffff, #f3e6d0)' },
  { words: ['avslapp', 'relax', 'kos', 'cozy', 'sofa'], icon: 'weekend', color: '#f0a35a', bar: 'linear-gradient(90deg, #f6b565, #e6893d)' },
  { words: ['hvile', 'rest', 'rolig', 'calm'], icon: 'light', color: '#e2a35c', bar: 'linear-gradient(90deg, #e2a35c, #c7743c)' },
  { words: ['sterk', 'bright', 'full', 'energi', 'energy', 'arbeid', 'work'], icon: 'light_mode', color: '#f6d27a', bar: 'linear-gradient(90deg, #fff3cf, #f6d27a)' },
]
const DEFAULT_LOOK = { icon: 'landscape', color: '#9ccf7a', bar: 'linear-gradient(90deg, #8fc46e, #c9b85c)' }

export function sceneLook(name) {
  const words = name.toLowerCase().split(/[^\p{L}\p{N}]+/u)
  const text = words.join(' ')
  return LOOKS.find((look) => look.words.some((word) => word.includes(' ') ? text.includes(word) : words.some((w) => w.startsWith(word)))) ?? DEFAULT_LOOK
}

function sceneName(scene, group) {
  const name = scene.attributes?.friendly_name || scene.entity_id.split('.')[1]
  // "Spisestue Sterkt" in the Spisestue group is shown as "Sterkt".
  if (group !== ACTIVITIES && name.toLowerCase().startsWith(group.toLowerCase() + ' ')) return name.slice(group.length + 1)
  return name
}

// A scene's state is the time it was last turned on; the most recent one is shown as active.
function activeScene(scenes) {
  let latest = null
  let latestTime = -Infinity
  for (const scene of scenes) {
    const time = Date.parse(scene.state)
    if (Number.isFinite(time) && time > latestTime) {
      latest = scene
      latestTime = time
    }
  }
  return latest?.entity_id ?? null
}

export function sceneGroups(scenes) {
  const groups = new Map()
  for (const scene of scenes) {
    const key = store.getEntityArea(scene.entity_id)?.trim() || ACTIVITIES
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(scene)
  }
  const roomOrder = store.rooms.map((room) => room.name.trim().toLowerCase())
  const rank = (key) => {
    if (key === ACTIVITIES) return -1
    const index = roomOrder.indexOf(key.toLowerCase())
    return index === -1 ? roomOrder.length : index
  }
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([key, list]) => ({ key, name: key === ACTIVITIES ? t('scenes.activities') : key, scenes: list }))
}

export function scenesMarkup(scenes) {
  if (scenes.length === 0) return `<div class="empty-state">${t('light.no_scenes')}</div>`
  const active = activeScene(scenes)
  return `<div class="scene-groups">
    ${sceneGroups(scenes).map((group) => `
      <section class="scene-group" aria-label="${escapeHtml(group.name)}">
        <div class="scene-group-title">
          <h3>${escapeHtml(group.name)}</h3>
          <span>${group.scenes.length === 1 ? t('scenes.one') : t('scenes.count', { count: group.scenes.length })}</span>
        </div>
        <div class="scene-cards">
          ${group.scenes.map((scene) => {
            const name = sceneName(scene, group.key)
            const look = sceneLook(name)
            const isActive = scene.entity_id === active
            return `
              <button class="scene-btn${isActive ? ' active' : ''}" type="button" data-entity="${escapeHtml(scene.entity_id)}"${isActive ? ' aria-current="true"' : ''} style="--scene-color: ${look.color}; --scene-bar: ${look.bar}">
                <span class="material-symbols-rounded scene-btn-icon" aria-hidden="true">${look.icon}</span>
                ${isActive ? `<span class="scene-btn-badge">${t('scenes.active')}</span>` : ''}
                <span class="scene-btn-name">${escapeHtml(name)}</span>
              </button>`
          }).join('')}
        </div>
      </section>
    `).join('')}
  </div>`
}
