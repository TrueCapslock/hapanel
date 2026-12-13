export const weekdays = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

export function copyMondayToWorkweek(points) {
  const occupied = new Set(points.map(({ day, time }) => day + time))
  return points.filter(({ day }) => day === 'mon').flatMap((point) =>
    weekdays.slice(1, 5).filter((day) => !occupied.has(day + point.time)).map((day) => ({ ...point, day })),
  )
}

export function nextSchedulePoint(points, now, timeZone) {
  const options = { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
  let format
  try {
    format = new Intl.DateTimeFormat('en-GB', { ...options, timeZone })
  } catch {
    format = new Intl.DateTimeFormat('en-GB', options)
  }
  const parts = Object.fromEntries(format.formatToParts(now).map(({ type, value }) => [type, value]))
  const today = weekdays.indexOf(parts.weekday.toLowerCase())
  const currentTime = parts.hour + ':' + parts.minute
  let next
  let daysAway = Infinity
  for (const point of points) {
    let days = (weekdays.indexOf(point.day) - today + 7) % 7
    if (days === 0 && point.time <= currentTime) days = 7
    if (!next || days < daysAway || (days === daysAway && point.time < next.time)) {
      next = point
      daysAway = days
    }
  }
  return next
}

export function scheduleAutomationId(entityId) {
  if (!/^(light|climate)\.[a-z0-9_]+$/.test(entityId)) throw new Error('Invalid schedule target')
  return 'hapanel_weekly_' + entityId.replace('.', '_')
}

function schedulePath(entityId) {
  return '/api/config/automation/config/' + scheduleAutomationId(entityId)
}

function description(entityId) {
  return 'HAPanel weekly schedule for ' + entityId
}

export function validatePoints(entityId, points) {
  if (!Array.isArray(points)) throw new Error('Invalid schedule')
  const isLight = entityId.startsWith('light.')
  const times = new Set()
  return points.map(({ day, time, value }) => {
    const key = day + ' ' + time
    if (!weekdays.includes(day) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ||
      !Number.isFinite(value) || (isLight && (!Number.isInteger(value) || value < 0 || value > 100))) {
      throw new Error('Invalid schedule entry')
    }
    if (times.has(key)) throw new Error('Each day and time can appear only once')
    times.add(key)
    return { day, time, value }
  }).sort((a, b) => weekdays.indexOf(a.day) - weekdays.indexOf(b.day) || a.time.localeCompare(b.time))
}

function scheduleConfig(entityId, points, dimmable) {
  const target = { entity_id: entityId }
  const isLight = entityId.startsWith('light.')
  return {
    alias: 'HAPanel · ' + entityId,
    description: description(entityId),
    mode: 'single',
    trigger: [...new Set(points.map((point) => point.time))].map((time) => ({
      platform: 'time',
      at: time + ':00',
      id: time,
    })),
    action: [{
      choose: points.map((point) => ({
        conditions: [
          { condition: 'trigger', id: point.time },
          { condition: 'time', weekday: [point.day] },
        ],
        sequence: [{
          service: isLight ? (point.value === 0 ? 'light.turn_off' : 'light.turn_on') : 'climate.set_temperature',
          target,
          ...(isLight
            ? (dimmable && point.value > 0 ? { data: { brightness_pct: point.value } } : {})
            : { data: { temperature: point.value } }),
        }],
      })),
    }],
  }
}

function readPoints(entityId, config) {
  if (config.description !== description(entityId)) throw new Error('The schedule ID is already used by another automation')
  const triggers = config.trigger ?? config.triggers
  const action = config.action ?? config.actions
  const choices = action?.[0]?.choose
  if (!Array.isArray(triggers) || !Array.isArray(choices) || action.length !== 1) {
    throw new Error('This automation was edited in Home Assistant and cannot be edited here')
  }
  return validatePoints(entityId, choices.map(({ conditions, sequence }) => {
    const triggerId = conditions?.find((condition) => condition.condition === 'trigger')?.id
    const trigger = triggers.find((item) => item.id === triggerId)
    const day = conditions?.find((condition) => condition.condition === 'time')?.weekday?.[0]
    const action = sequence?.[0]
    const service = action?.service ?? action?.action
    if (action?.target?.entity_id !== entityId) throw new Error('This automation targets a different entity')
    const value = service === 'light.turn_off' ? 0
      : service === 'light.turn_on' ? action.data?.brightness_pct ?? 100
      : action?.data?.temperature
    return { day, time: trigger?.at?.slice(0, 5), value }
  }))
}

export async function getSchedule(request, entityId) {
  const config = await request(schedulePath(entityId), 'GET')
  return { points: config ? readPoints(entityId, config) : [], revision: JSON.stringify(config) }
}

export async function saveSchedule(request, entityId, points, previous, dimmable) {
  const path = schedulePath(entityId)
  const clean = validatePoints(entityId, points)
  const currentConfig = await request(path, 'GET')
  if (currentConfig && currentConfig.description !== description(entityId)) {
    throw new Error('The schedule ID is already used by another automation')
  }
  if (JSON.stringify(currentConfig) !== previous) {
    throw new Error('The schedule changed in Home Assistant. Reload it before saving.')
  }
  if (clean.length) {
    await request(path, 'POST', scheduleConfig(entityId, clean, dimmable))
  } else if (currentConfig) {
    await request(path, 'DELETE')
  }
  return getSchedule(request, entityId)
}
