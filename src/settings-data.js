function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function inRange(value, minimum, maximum) {
  return Number.isFinite(value) && value >= minimum && value <= maximum
}

// There is at most one home place, and it is always first. The first place marked as home wins.
// The same place objects are kept, so their forecasts stay with them.
export function homeFirst(places) {
  const home = places.find((place) => place.isHome)
  for (const place of places) if (place !== home) place.isHome = false
  return home ? [home, ...places.filter((place) => place !== home)] : places
}

export const defaultWallPanel ={ nightDimming: false, nightStart: '22:00', nightEnd: '07:00', homeAfter: 0 }

export function validateSettings(data) {
  if (!isRecord(data)) throw new Error('Invalid settings')
  const settings = {}
  if ('language' in data) {
    if (!['english', 'norwegian'].includes(data.language)) throw new Error('Invalid language')
    settings.language = data.language
  }
  if ('units' in data) {
    if (!['metric', 'imperial'].includes(data.units)) throw new Error('Invalid units')
    settings.units = data.units
  }
  if ('wallPanel' in data) {
    if (!isRecord(data.wallPanel)) throw new Error('Invalid wall panel settings')
    const wall = { ...defaultWallPanel, ...data.wallPanel }
    const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/
    if (typeof wall.nightDimming !== 'boolean' || typeof wall.nightStart !== 'string' || typeof wall.nightEnd !== 'string' ||
      !time.test(wall.nightStart) || !time.test(wall.nightEnd) ||
      !Number.isInteger(wall.homeAfter) || !inRange(wall.homeAfter, 0, 180)) {
      throw new Error('Invalid wall panel settings')
    }
    const { nightDimming, nightStart, nightEnd, homeAfter } = wall
    settings.wallPanel = { nightDimming, nightStart, nightEnd, homeAfter }
  }
  if ('weatherLocations' in data) {
    if (!Array.isArray(data.weatherLocations)) throw new Error('Invalid weather locations')
    settings.weatherLocations = homeFirst(data.weatherLocations.map((place) => {
      if (!isRecord(place) || typeof place.name !== 'string' ||
        !inRange(place.lat, -90, 90) || !inRange(place.lon, -180, 180)) {
        throw new Error('Invalid weather location')
      }
      return { name: place.name, lat: place.lat, lon: place.lon, isHome: place.isHome === true }
    }))
  }
  if ('rooms' in data) {
    if (!Array.isArray(data.rooms)) throw new Error('Invalid rooms')
    settings.rooms = data.rooms.map((room) => {
      if (!isRecord(room) || typeof room.name !== 'string') throw new Error('Invalid room')
      const positions = Array.isArray(room.entityIds)
        ? room.entityIds.map((id) => [id, {}])
        : Object.entries(room.entityIds ?? {})
      if (!Array.isArray(room.entityIds) && room.entityIds != null && !isRecord(room.entityIds)) {
        throw new Error('Invalid room entities')
      }
      const entityIds = Object.fromEntries(positions.map(([id, position]) => {
        if (typeof id !== 'string' || !/^[a-z0-9_]+\.[a-z0-9_]+$/.test(id) || !isRecord(position)) {
          throw new Error('Invalid room entity')
        }
        const coordinates = {}
        for (const axis of ['x', 'y']) {
          if (position[axis] == null) continue
          if (!inRange(position[axis], 0, 100)) throw new Error('Invalid plan coordinates')
          coordinates[axis] = position[axis]
        }
        // A device taken off the plan is hidden from the Lighting list until it is placed again.
        if (position.hidden === true) coordinates.hidden = true
        return [id, coordinates]
      }))
      return { name: room.name, entityIds }
    })
  }
  if ('indoorSensor' in data) {
    if (data.indoorSensor !== null && (typeof data.indoorSensor !== 'string' || !/^(?:sensor|climate)\.[a-z0-9_]+$/.test(data.indoorSensor))) {
      throw new Error('Invalid indoor sensor')
    }
    settings.indoorSensor = data.indoorSensor
  }
  if ('excludedEntities' in data) {
    if (!Array.isArray(data.excludedEntities) || data.excludedEntities.length > 200) throw new Error('Invalid excluded entities')
    for (const pattern of data.excludedEntities) {
      if (typeof pattern !== 'string' || pattern.length > 200) throw new Error('Invalid excluded entity')
    }
    settings.excludedEntities = parseExcluded(data.excludedEntities.join('\n'))
  }
  return settings
}

// Entities to hide, one pattern per line. * matches anything; a pattern is tried against the whole
// entity id (light.kjeller) and against the part after the dot (browser_mod_*).
export const defaultExcludedEntities = ['browser_mod_*']

export function parseExcluded(text) {
  const patterns = String(text).split(/[\n,]/).map((line) => line.trim().toLowerCase()).filter(Boolean)
  return [...new Set(patterns)].slice(0, 200)
}

export function excludeMatcher(patterns) {
  if (patterns.length === 0) return () => false
  const escape = (part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
  const regexes = patterns.map((pattern) => new RegExp(`^${pattern.split('*').map(escape).join('.*')}$`))
  return (entityId) => {
    const id = String(entityId).toLowerCase()
    const objectId = id.slice(id.indexOf('.') + 1)
    return regexes.some((regex) => regex.test(id) || regex.test(objectId))
  }
}
