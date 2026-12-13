import { displayTemperature, displayTemperatureUnit, displayWind, displayPrecipitation } from '../units.js'
import { escapeHtml } from '../html.js'
import { store, onChange } from '../store.js'
import { t, locale } from '../i18n.js'

function forecastDate(date) {
  if (Number.isNaN(date.getTime())) return { date: '--', weekday: '' }
  const day = String(date.getDate()).padStart(2, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  return {
    date: `${day}.${month}`,
    weekday: date.toLocaleDateString(locale(), { weekday: 'long' }),
  }
}

function WeatherIcon(condition) {
  const map = {
    'clear-night': 'clear_night',
    rainy: 'rainy',
    pouring: 'rainy',
    'lightning-rainy': 'thunderstorm',
    snowy: 'weather_snowy',
    'snowy-rainy': 'weather_snowy',
    cloudy: 'cloud',
    fog: 'foggy',
    partlycloudy: 'partly_cloudy_day',
    sunny: 'sunny',
    clear: 'sunny',
  }
  const name = map[condition] || 'partly_cloudy_day'
  return `<span class="material-symbols-rounded">${name}</span>`
}

function windDir(deg) {
  if (deg == null) return ''
  return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8]
}

function uvLabel(idx) {
  if (idx == null) return ''
  const labels = [t('weather.uv_labels.0'), t('weather.uv_labels.1'), t('weather.uv_labels.2'), t('weather.uv_labels.3'), t('weather.uv_labels.4')]
  if (idx <= 2) return labels[0]
  if (idx <= 5) return labels[1]
  if (idx <= 7) return labels[2]
  if (idx <= 10) return labels[3]
  return labels[4]
}

function TodayDetail(d) {
  const windIcon = d.wind_bearing != null
    ? `<span class="material-symbols-rounded" style="transform:rotate(${180 + d.wind_bearing}deg)">arrow_upward</span>`
    : ''

  function tempChart() {
    const hourly = d.todayHourly
    if (!hourly || hourly.length < 2) {
      return `<div class="td-graph"><div class="td-graph-header"><span>${t('weather.today')}</span><span>${t('weather.high')} <strong>${d.high == null ? '--' : d.high + displayTemperatureUnit()}</strong> &nbsp; ${t('weather.low')} <strong>${d.low == null ? '--' : d.low + displayTemperatureUnit()}</strong></span></div><div class="td-graph-empty">${t('weather.no_data')}</div></div>`
    }
    const W = 400, H = 180, PAD = 42, BOTTOM = 30
    const cw = W - PAD - 6, ch = H - PAD - BOTTOM
    const temps = hourly.map(h => h.temp)
    const mn = Math.min(...temps), mx = Math.max(...temps)
    const rng = Math.max(mx - mn, 3), pad = rng * 0.1
    const yMin = mn - pad, yMax = mx + pad, yRng = yMax - yMin
    const xPos = (i) => PAD + (i / (hourly.length - 1)) * cw
    const yPos = (t) => PAD + (1 - (t - yMin) / yRng) * ch
    const pts = hourly.map((h, i) => `${xPos(i)},${yPos(h.temp)}`).join(' ')
    let labels = ''
    for (let i = 0; i < hourly.length; i++) {
      const hh = new Date(hourly[i].time).getHours()
      if (hh % 3 === 0 || i === 0 || i === hourly.length - 1) {
        labels += `<text x="${xPos(i)}" y="${H - 3}" text-anchor="middle" class="chart-label">${hh}</text>`
      }
    }
    const areaD = hourly.map((h, i) => `${i === 0 ? 'M' : 'L'}${xPos(i)},${yPos(h.temp)}`).join('') +
      ` L${xPos(hourly.length - 1)},${PAD + ch} L${xPos(0)},${PAD + ch} Z`
    const dots = hourly.map((h, i) => `<circle cx="${xPos(i)}" cy="${yPos(h.temp)}" r="2.5" fill="#fff" stroke="#569fd5" stroke-width="1.5"/>`).join('')
    return `
      <div class="td-graph chart-container">
        <div class="td-graph-header">
          <span>${t('weather.today')}</span>
          <span>${t('weather.high')} <strong>${Math.round(mx)}${displayTemperatureUnit()}</strong> &nbsp; ${t('weather.low')} <strong>${Math.round(mn)}${displayTemperatureUnit()}</strong></span>
        </div>
        <div class="chart-svg-wrap">
          <svg viewBox="0 0 ${W} ${H}" class="temp-chart" aria-label="${t('weather.temp_chart')}">
            <defs>
              <linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stop-color="#569fd5" stop-opacity=".35"/>
                <stop offset="100%" stop-color="#569fd5" stop-opacity=".02"/>
              </linearGradient>
            </defs>
            <polyline points="${pts}" fill="none" stroke="#569fd5" stroke-width="2" stroke-linejoin="round"/>
            <path d="${areaD}" fill="url(#chartFill)"/>
            ${dots}
            ${labels}
            <text x="${PAD - 4}" y="${yPos(yMax) + 4}" text-anchor="end" class="chart-label">${Math.round(yMax)}°</text>
            <text x="${PAD - 4}" y="${yPos(yMin) + 4}" text-anchor="end" class="chart-label">${Math.round(yMin)}°</text>
          </svg>
          <div class="chart-tooltip" style="display:none"></div>
        </div>
      </div>`
  }

  return `
    <div class="today-detail">
      <div class="td-stats">
        <div class="td-card">
          <span class="material-symbols-rounded td-card-icon">air</span>
          <div class="td-card-body">
            <span class="td-card-value">${escapeHtml(d.wind_speed ?? '--')}</span>
            <span class="td-card-unit">${store.units === 'imperial' ? 'mph' : t('weather.kmh')}</span>
          </div>
          <div class="td-card-footer">${windDir(d.wind_bearing)} ${windIcon}</div>
        </div>
        <div class="td-card">
          <span class="material-symbols-rounded td-card-icon">water_drop</span>
          <div class="td-card-body">
            <span class="td-card-value">${escapeHtml(d.precipitation ?? '--')}</span>
            <span class="td-card-unit">${store.units === 'imperial' ? 'in' : 'mm'}</span>
          </div>
          <div class="td-card-footer">${t('weather.rain')}</div>
        </div>
        <div class="td-card">
          <span class="material-symbols-rounded td-card-icon">humidity_percentage</span>
          <div class="td-card-body">
            <span class="td-card-value">${escapeHtml(d.humidity ?? '--')}</span>
            <span class="td-card-unit">%</span>
          </div>
          <div class="td-card-footer">${t('weather.humidity')}</div>
        </div>
        <div class="td-card">
          <span class="material-symbols-rounded td-card-icon">wb_sunny</span>
          <div class="td-card-body">
            <span class="td-card-value">${escapeHtml(d.uv_index ?? '--')}</span>
            <span class="td-card-unit">${d.uv_index ? uvLabel(d.uv_index) : ''}</span>
          </div>
          <div class="td-card-footer">${t('weather.uv')}</div>
        </div>
      </div>
      ${tempChart()}
    </div>
  `
}

export function LocationPicker() {
  const overlay = document.createElement('div')
  overlay.className = 'connection-overlay'
  overlay.innerHTML = `
    <div class="connection-dialog location-picker">
      <h1>${t('weather.add_location')}</h1>
      <div class="form-group">
        <label for="loc-search">${t('weather.search_label')}</label>
        <input type="text" id="loc-search" placeholder="${t('weather.search_placeholder')}" autocomplete="off" />
        <div class="loc-results"></div>
      </div>
      <div class="loc-error" style="color:#ffd2d2;font-size:16px;display:none"></div>
      <button class="btn-primary" id="loc-cancel" type="button">${t('weather.cancel')}</button>
    </div>
  `

  const input = overlay.querySelector('#loc-search')
  const resultsEl = overlay.querySelector('.loc-results')
  const errorEl = overlay.querySelector('.loc-error')
  let searchTimer = null

  async function doSearch(q) {
    if (q.length < 2) { resultsEl.innerHTML = ''; return }
    errorEl.style.display = 'none'
    resultsEl.innerHTML = `<div style="padding:12px;color:var(--muted);font-size:16px">${t('weather.searching')}</div>`
    try {
      const params = `q=${encodeURIComponent(q)}&format=json&limit=5&accept-language=${locale().slice(0, 2)}`
      const urls = [
        `https://nominatim.openstreetmap.org/search?${params}`,
        `https://nominatim.openstreetmap.org/search.php?${params}`,
      ]
      let data = null
      let lastError = null
      for (const url of urls) {
        try {
          const res = await fetch(url, { headers: { Accept: 'application/json' } })
          if (!res.ok) throw new Error(`Search failed (${res.status})`)
          data = await res.json()
          break
        } catch (err) {
          lastError = err
        }
      }
      if (!data) throw lastError || new Error(t('weather.search_failed'))
      if (!data.length) {
        resultsEl.innerHTML = `<div style="padding:12px;color:var(--muted);font-size:16px">${t('weather.no_results')}</div>`
        return
      }
      resultsEl.innerHTML = data.map((place) => `
        <button class="loc-result" type="button" data-lat="${escapeHtml(place.lat)}" data-lon="${escapeHtml(place.lon)}" data-name="${escapeHtml(place.display_name)}">
          <strong>${escapeHtml(place.display_name.split(',')[0])}</strong>
          <small>${escapeHtml(place.display_name.split(',').slice(1).join(',').trim())}</small>
        </button>
      `).join('')
      resultsEl.querySelectorAll('.loc-result').forEach((btn) => {
        btn.addEventListener('click', () => {
          const lat = parseFloat(btn.dataset.lat)
          const lon = parseFloat(btn.dataset.lon)
          if (Number.isNaN(lat) || Number.isNaN(lon)) return
          store.addWeatherLocation(lat, lon, btn.querySelector('strong').textContent)
          overlay.remove()
        })
      })
    } catch (err) {
      errorEl.textContent = err.message || t('weather.search_failed')
      errorEl.style.display = 'block'
      resultsEl.innerHTML = ''
    }
  }

  input.addEventListener('input', () => {
    clearTimeout(searchTimer)
    searchTimer = setTimeout(() => doSearch(input.value.trim()), 400)
  })

  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return
    clearTimeout(searchTimer)
    doSearch(input.value.trim())
  })

  overlay.querySelector('#loc-cancel').addEventListener('click', () => {
    clearTimeout(searchTimer)
    overlay.remove()
  })

  requestAnimationFrame(() => input.focus())

  return overlay
}

export function Overview() {
  const el = document.createElement('div')
  el.className = 'page weather-page'
  let period = 'week'
  let lastSignature = ''

  function weatherSignature() {
    const locs = store.weatherLocations
    const active = store.activeWeatherLocation
    return JSON.stringify({
      units: store.units,
      locationCount: locs.length,
      forecast: getWeatherData(active),
      activeIndex: store.activeWeatherIndex,
      hasWeather: active?.weather ? true : false,
      loading: !!active?.loading,
      error: active?.error,
      locations: locs.map((loc) => ({
        name: loc.name,
        temp: loc.weather?.temperature,
        condition: loc.weather?.condition,
        failed: !!loc.error && !loc.loading,
      })),
    })
  }

  function getWeatherData(location = store.activeWeatherLocation) {
    const data = getSourceWeather(location)
    const temperature = (value) => displayTemperature(value, data.temperatureUnit)
    const bearing = Number(data.wind_bearing)
    return {
      ...data,
      temp: temperature(data.temp),
      high: temperature(data.high),
      low: temperature(data.low),
      wind_speed: displayWind(data.wind_speed, data.windUnit),
      wind_bearing: data.wind_bearing != null && Number.isFinite(bearing) ? bearing : null,
      precipitation: displayPrecipitation(data.precipitation, data.precipitationUnit),
      forecast: data.forecast.map((day) => ({ ...day, temp: temperature(day.temp) })),
      todayHourly: data.todayHourly.map((hour) => ({ ...hour, temp: temperature(hour.temp) }))
        .filter((hour) => hour.temp != null),
    }
  }

  function getSourceWeather(location) {
    if (!location || !location.weather) {
      const weather = store.getEntitiesByDomain('weather')[0]
      const a = weather?.attributes || {}
      const sensor = store.entities.find((e) => (e.attributes || {}).device_class === 'temperature' || e.entity_id.startsWith('sensor.temperature'))
      const canUseHaFallback = !location || location.isHome
      const fallbackTemp = canUseHaFallback ? (a.temperature ?? sensor?.state) : null
      const temp = fallbackTemp == null ? null : Number(fallbackTemp)
      const condition = canUseHaFallback ? (weather?.state || 'partlycloudy') : 'partlycloudy'
      const raw = canUseHaFallback ? (a.forecast || []) : []
      const list = Array.isArray(raw) ? raw : []
      const forecast = list.slice(0, 7).map((f, i) => ({
        ...forecastDate(f.datetime ? new Date(f.datetime) : new Date(Date.now() + (i + 1) * 86400000)),
        temp: f.temperature ?? null,
        condition: f.condition || condition || 'partlycloudy',
      }))
      const first = list[0] || {}
      return {
        temp,
        temperatureUnit: (a.temperature != null ? a.temperature_unit : sensor?.attributes?.unit_of_measurement) || store.temperatureUnit,
        windUnit: a.wind_speed_unit,
        precipitationUnit: a.precipitation_unit,
        condition,
        location: location?.name || a.friendly_name || t('app.home'),
        humidity: canUseHaFallback ? a.humidity : null,
        wind_speed: canUseHaFallback ? a.wind_speed : null,
        wind_bearing: canUseHaFallback ? a.wind_bearing : null,
        precipitation: canUseHaFallback ? (a.precipitation ?? first.precipitation) : null,
        uv_index: canUseHaFallback ? a.uv_index : null,
        high: first.temperature ?? null,
        low: first.templow ?? null,
        forecast,
        todayHourly: [],
        isNight: condition === 'clear-night',
      }
    }
    const w = location.weather
    return {
      temp: w.temperature,
      temperatureUnit: '°C',
      condition: w.condition,
      location: location.name,
      humidity: w.humidity,
      wind_speed: w.wind_speed,
      wind_bearing: w.wind_bearing,
      precipitation: w.precipitation,
      uv_index: w.uv_index,
      high: w.forecast[0]?.temp,
      low: w.forecast[0]?.templow,
      forecast: w.forecast.slice(0, 7).map((f) => ({
        ...forecastDate(new Date(f.date + 'T00:00:00')),
        temp: f.temp,
        condition: f.condition,
      })),
      todayHourly: w.todayHourly,
      isNight: w.symbol?.endsWith('_night'),
    }
  }

  function render() {
    lastSignature = weatherSignature()
    const locs = store.weatherLocations
    const active = store.activeWeatherLocation
    const hasData = active?.weather != null
    const waiting = !hasData && store.connected && store.latitude != null && active?.loading && !active?.error

    if (waiting || (locs.length === 0)) {
      el.innerHTML = `
        <div class="weather-layout">
          <section class="forecast-panel">
            <div class="weather-tabs">
              <button class="weather-tab${period === 'today' ? ' active' : ''}" type="button" data-period="today">${t('weather.today')}</button>
              <button class="weather-tab${period === 'week' ? ' active' : ''}" type="button" data-period="week">${t('weather.week')}</button>
            </div>
            <div class="skeleton-list">
              ${[1,2,3,4,5].map(() => `<div class="skeleton-row"><span class="skeleton skeleton-text"></span><span class="skeleton skeleton-text"></span><span class="skeleton skeleton-text-short"></span><span class="skeleton skeleton-icon"></span></div>`).join('')}
            </div>
          </section>
          <section class="weather-hero">
            <button class="weather-add" type="button" aria-label="${t('weather.add')}"><span class="material-symbols-rounded">add</span></button>
            <button class="weather-refresh${active?.loading ? ' loading' : ''}" type="button" aria-label="${t('weather.refresh')}"${active?.loading ? ' disabled' : ''}><span class="material-symbols-rounded">refresh</span></button>
            <div class="skeleton-hero">
              <div class="skeleton skeleton-title"></div>
              <div class="skeleton skeleton-icon-lg"></div>
              <div class="skeleton skeleton-temp"></div>
            </div>
          </section>
        </div>
      `
      el.querySelector('.weather-add')?.addEventListener('click', () => {
        document.getElementById('app-root')?.appendChild(LocationPicker())
      })
      el.querySelector('.weather-refresh')?.addEventListener('click', () => {
        store.refreshActiveWeather()
      })
      setupTabs(el)
      return
    }

    const d = getWeatherData()

    el.innerHTML = `
      <div class="weather-layout">
        <section class="forecast-panel">
          <div class="weather-tabs">
            <button class="weather-tab${period === 'today' ? ' active' : ''}" type="button" data-period="today">${t('weather.today')}</button>
            <button class="weather-tab${period === 'week' ? ' active' : ''}" type="button" data-period="week">${t('weather.week')}</button>
          </div>
          ${period === 'today'
            ? TodayDetail(d)
            : `<div class="forecast-list">
              ${d.forecast.map((day) => `
                <div class="forecast-row">
                  <span class="forecast-date">${escapeHtml(day.date)}</span>
                  <span class="forecast-day">${escapeHtml(day.weekday)}</span>
                  <strong class="forecast-temp">${day.temp == null ? '--' : day.temp + displayTemperatureUnit()}</strong>
                  <span class="forecast-icon">${WeatherIcon(day.condition)}</span>
                </div>
              `).join('')}
            </div>`
          }
        </section>
          <section class="weather-hero${d.isNight ? ' weather-hero--night' : ''}">
            <button class="weather-add" type="button" aria-label="${t('weather.add')}"><span class="material-symbols-rounded">add</span></button>
            <button class="weather-refresh${active?.loading ? ' loading' : ''}" type="button" aria-label="${t('weather.refresh')}"${active?.loading ? ' disabled' : ''}><span class="material-symbols-rounded">refresh</span></button>
            <div class="hero-carousel" style="--hero-index:${store.activeWeatherIndex}">
            ${locs.map((loc) => {
              const locData = getWeatherData(loc)
              return `
                <div class="hero-slide">
                  <h1>${escapeHtml(locData.location)}</h1>
                  <div class="hero-icon">${WeatherIcon(locData.condition)}</div>
                  <div class="hero-temp">${locData.temp == null ? '--' : locData.temp + displayTemperatureUnit()}</div>
                  ${loc.error && !loc.loading ? `<p class="hero-error" role="alert">${t('weather.load_failed')}</p>` : ''}
                </div>
              `
            }).join('')}
          </div>
          <div class="hero-dots">
            ${locs.map((_, i) => `<span class="${i === store.activeWeatherIndex ? 'active' : ''}" data-index="${i}"></span>`).join('')}
          </div>
        </section>
      </div>
    `

    el.querySelector('.weather-add')?.addEventListener('click', () => {
      document.getElementById('app-root')?.appendChild(LocationPicker())
    })

    el.querySelector('.weather-refresh')?.addEventListener('click', () => {
      store.refreshActiveWeather()
    })

    el.querySelectorAll('.hero-dots span').forEach((dot) => {
      dot.addEventListener('click', () => {
        store.activeWeatherIndex = parseInt(dot.dataset.index)
      })
    })

    if (period === 'today' && d.todayHourly?.length >= 2) {
      setupChart(el, d.todayHourly)
    }

    setupTabs(el)
  }

  function setupChart(container, hourly) {
    const wrap = container.querySelector('.chart-svg-wrap')
    const tooltip = container.querySelector('.chart-tooltip')
    const svg = container.querySelector('.temp-chart')
    if (!wrap || !tooltip || !svg) return

    const W = 400, H = 180, PAD = 42, BOTTOM = 30
    const cw = W - PAD - 6, ch = H - PAD - BOTTOM
    const temps = hourly.map(h => h.temp)
    const mn = Math.min(...temps), mx = Math.max(...temps)
    const rng = Math.max(mx - mn, 3), pad = rng * 0.1
    const yMin = mn - pad, yMax = mx + pad, yRng = yMax - yMin

    function findPoint(clientX) {
      const rect = svg.getBoundingClientRect()
      const scaleX = rect.width / W
      const svgX = (clientX - rect.left) / scaleX
      let closest = 0, minDist = Infinity
      for (let i = 0; i < hourly.length; i++) {
        const px = PAD + (i / (hourly.length - 1)) * cw
        const dist = Math.abs(svgX - px)
        if (dist < minDist) { minDist = dist; closest = i }
      }
      return closest
    }

    function showPoint(index) {
      const h = hourly[index]
      const time = new Date(h.time)
      const hours = time.getHours().toString().padStart(2, '0')
      const yPos = (t) => PAD + (1 - (t - yMin) / yRng) * ch
      tooltip.textContent = `${h.temp}${displayTemperatureUnit()} · ${hours}:00`
      tooltip.style.display = 'block'
      const px = PAD + (index / (hourly.length - 1)) * cw
      const rect = svg.getBoundingClientRect()
      const scaleX = rect.width / W
      const scaleY = rect.height / H
      const tipLeft = px * scaleX
      const tipTop = yPos(h.temp) * scaleY - 10
      tooltip.style.left = tipLeft + 'px'
      tooltip.style.top = tipTop + 'px'
      tooltip.style.transform = 'translate(-50%, -100%)'
    }

    function hideTip() {
      tooltip.style.display = 'none'
    }

    wrap.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.chart-tooltip')) return
      const idx = findPoint(e.clientX)
      showPoint(idx)
    })

    wrap.addEventListener('pointermove', (e) => {
      if (e.buttons !== 1) return
      const idx = findPoint(e.clientX)
      showPoint(idx)
    })

    wrap.addEventListener('pointerleave', hideTip)
  }

  function setupTabs(el) {
    el.querySelectorAll('.weather-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = btn.dataset.period
        if (p && p !== period) {
          period = p
          render()
        }
      })
    })
  }

  let sx = 0, sy = 0, swiping = false, draggingHero = false

  function onPointerDown(e) {
    if (!e.target.closest('.weather-hero') || e.target.closest('.weather-add') || e.target.closest('.weather-refresh') || e.target.closest('.hero-dots')) return
    sx = e.clientX
    sy = e.clientY
    swiping = true
    draggingHero = false
  }

  function onPointerMove(e) {
    if (!swiping) return
    const dx = e.clientX - sx
    const dy = e.clientY - sy
    if (!draggingHero && Math.abs(dx) < 8) return
    if (Math.abs(dy) > Math.abs(dx)) return
    draggingHero = true
    const locs = store.weatherLocations
    const atStart = store.activeWeatherIndex === 0 && dx > 0
    const atEnd = store.activeWeatherIndex === locs.length - 1 && dx < 0
    const resistedDx = atStart || atEnd ? dx * 0.28 : dx
    const track = el.querySelector('.hero-carousel')
    if (track) {
      track.classList.add('dragging')
      track.style.transform = `translateX(calc(-${store.activeWeatherIndex * 100}% + ${resistedDx}px))`
    }
  }

  function onPointerUp(e) {
    if (!swiping) return
    swiping = false
    const dx = e.clientX - sx
    const dy = e.clientY - sy
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      const locs = store.weatherLocations
      const next = dx < 0
        ? Math.min(store.activeWeatherIndex + 1, locs.length - 1)
        : Math.max(store.activeWeatherIndex - 1, 0)
      if (next !== store.activeWeatherIndex) {
        store.activeWeatherIndex = next
        return
      }
    }
    const track = el.querySelector('.hero-carousel')
    if (track) {
      track.classList.remove('dragging')
      track.style.transform = ''
    }
  }

  function onPointerCancel() {
    swiping = false
    const track = el.querySelector('.hero-carousel')
    if (track) {
      track.classList.remove('dragging')
      track.style.transform = ''
    }
  }

  el.addEventListener('pointerdown', onPointerDown)
  el.addEventListener('pointermove', onPointerMove)
  el.addEventListener('pointerup', onPointerUp)
  el.addEventListener('pointercancel', onPointerCancel)

  const unsub = onChange(() => {
    const signature = weatherSignature()
    if (signature !== lastSignature) render()
  })
  render()

  el._cleanup = () => {
    el.removeEventListener('pointerdown', onPointerDown)
    el.removeEventListener('pointermove', onPointerMove)
    el.removeEventListener('pointerup', onPointerUp)
    el.removeEventListener('pointercancel', onPointerCancel)
    unsub()
  }
  return el
}
