export const locales = {
  english: {
    home: { kicker: 'Home Assistant', title: 'Control Center', settings: 'Settings', menu: 'Main menu' },
    menu: {
      weather: 'Weather', weather_detail: 'Forecast and conditions',
      lighting: 'Lighting', lighting_detail: 'Rooms and dimmers',
      hvac: 'HVAC', hvac_detail: 'Temperature control',
    },
    light: {
      on: 'On', off: 'Off', toggle: 'Toggle', brightness: 'Brightness', brightness_ctrl: 'Brightness<br>Control',
      blueprint: 'Blueprint', list: 'List', scenes: 'Scenes', schedule: 'Schedule',
      lighting_views: 'Lighting views', delete_schedule: 'Delete schedule', next: 'Next',
      schedule_title: '{name} Schedule', no_scenes: 'No scenes', previous: 'Previous',
      no_lights: 'No lights found in Home Assistant.',
    },
    hvac: {
      fan: 'Fan', mode: 'Mode', auto: 'Auto', lower: 'Lower temperature', raise: 'Raise temperature',
      temp_ctrl: 'Temperature<br>Control', hvac_views: 'HVAC views',
      blueprint: 'Blueprint', list: 'List', schedule: 'Schedule',
      delete_schedule: 'Delete schedule', schedule_title: '{name} Schedule',
      set: 'Set', heating: 'Heating', idle: 'Idle',
      no_thermostats: 'No thermostats found in Home Assistant.', set_temperature: 'Set temperature',
    },
    days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
    schedule: {
      copy_monday: 'Copy Monday to Tue–Fri',
      copied: 'Added {count} points from Monday. Save to apply.',
      nothing_to_copy: 'No missing Monday times to copy.',
      device: 'Device',
      choose_device: 'Choose device',
      close: 'Close',
      week: 'Weekly schedule',
      day: 'Day',
      time: 'Time',
      time_taken: 'There is already a point at this time.',
      power: 'Power',
      remove: 'Remove',
      add: 'Add time',
      save: 'Save to Home Assistant',
      save_demo: 'Save demo schedule',
      loading: 'Loading schedule…',
      saved: 'Schedule saved to Home Assistant.',
      saved_demo: 'Demo schedule saved for this session.',
      no_entities: 'No devices to schedule.',
      discard: 'Discard unsaved changes?',
    },
    blueprint: {
      title: 'Floor plan',
      edit: 'Edit floor plan',
      done: 'Done',
      room: 'Room',
      place_center: 'Place in center',
      hint: 'Tap to place a device, or drag a marker to move it.',
    },
    wall: {
      title: 'Wall panel',
      night_dimming: 'Night dimming',
      from: 'From',
      until: 'Until',
      return_home: 'Return home after inactivity (minutes, 0 = off)',
      save: 'Save wall panel settings',
      saved: 'Wall panel settings saved.',
    },
    settings: { language: 'Language', units: 'Units', english: 'English', norwegian: 'Norsk', metric: 'Metric', imperial: 'Imperial' },
    weather: {
      today: 'Today', week: 'Week', add: 'Add location', low: 'L', high: 'H',
      no_data: 'No hourly data', kmh: 'km/h', rain: 'Rain', humidity: 'Humidity', uv: 'UV Index',
      uv_labels: ['Low', 'Moderate', 'High', 'Very High', 'Extreme'],
      temp_chart: 'Temperature chart',
      add_location: 'Add Location',
      search_label: 'Search for a city or place',
      search_placeholder: 'e.g. London, Oslo, Tokyo\u2026',
      cancel: 'Cancel',
      refresh: 'Refresh weather',
      searching: 'Searching…',
      no_results: 'No results',
      search_failed: 'Search failed',
      load_failed: 'Could not load the forecast. Try again.',
      manage_locations: 'Weather Locations',
      no_locations: 'No locations yet. Add one from the weather page.',
      delete_location: 'Delete',
    },
    app: {
      online: 'Connected to Home Assistant',
      last_update: 'Last device update {time}',
      command_failed: 'Command failed: {error}',
      command_offline: 'Home Assistant is disconnected. The command was not sent.',
      reconnecting: 'Reconnecting to Home Assistant…',
      home: 'Home', settings: 'Settings', hapanel: 'HAPanel', disconnect: 'Disconnect',
      connecting: 'Connecting\u2026', weather: 'Weather', lighting: 'Lighting', hvac: 'HVAC',
    },
    update: {
      version: 'Version {version} (build {build})',
      check: 'Check for updates',
      checking: 'Checking for updates\u2026',
      latest: 'You have the latest version ({version}).',
      available: 'Version {version} is available (installed: {installed}).',
      install: 'Install {version}',
      installing: 'Installing {version}\u2026',
      installed: 'Version {version} is installed. Reloading\u2026',
      failed: 'Update failed: {error}',
      not_configured: 'Updating from GitHub is not set up in Home Assistant. See the README.',
      bad_answer: 'Unexpected answer from the update script.',
    },
    connection: {
      loading_config: 'Reading configuration…',
      browser_login: 'Log in with Home Assistant',
      disconnected: 'Disconnected from Home Assistant.',
      retry: 'Try again',
      title: 'HAPanel', desc: 'Connect to your Home Assistant instance',
      url_label: 'Server URL', url_placeholder: 'http://homeassistant.local:8123',
      token_label: 'Long-Lived Access Token', token_placeholder: 'eyJhbGci...',
      hint: 'Create a token at your HA profile page. If connecting fails, try <strong>https://</strong> instead of http://, or check that port :8123 is correct.',
      connect: 'Connect', connecting: 'Connecting...',
    },
  },
  norwegian: {
    home: { kicker: 'Home Assistant', title: 'Kontrollsenter', settings: 'Innstillinger', menu: 'Hovedmeny' },
    menu: {
      weather: 'V\u00e6r', weather_detail: 'Prognose og forhold',
      lighting: 'Belysning', lighting_detail: 'Rom og dimmere',
      hvac: 'Varme', hvac_detail: 'Temperaturkontroll',
    },
    light: {
      on: 'P\u00e5', off: 'Av', toggle: 'Sl\u00e5 av/p\u00e5', brightness: 'Lysstyrke', brightness_ctrl: 'Lysstyrke',
      blueprint: 'Plan', list: 'Liste', scenes: 'Scener', schedule: 'Planlegge',
      lighting_views: 'Belysningsvisninger', delete_schedule: 'Slett plan', next: 'Neste',
      schedule_title: '{name} Plan', no_scenes: 'Ingen scener', previous: 'Forrige',
      no_lights: 'Fant ingen lys i Home Assistant.',
    },
    hvac: {
      fan: 'Vifte', mode: 'Modus', auto: 'Auto', lower: 'Senk temperatur', raise: '\u00d8k temperatur',
      temp_ctrl: 'Temperatur<br>Kontroll', hvac_views: 'Varmevisninger',
      blueprint: 'Plan', list: 'Liste', schedule: 'Planlegge',
      delete_schedule: 'Slett plan', schedule_title: '{name} Plan',
      set: 'Sett', heating: 'Varmer', idle: 'Inaktiv',
      no_thermostats: 'Fant ingen termostater i Home Assistant.', set_temperature: 'Still inn temperatur',
    },
    days: ['Mandag', 'Tirsdag', 'Onsdag', 'Torsdag', 'Fredag', 'L\u00f8rdag', 'S\u00f8ndag'],
    schedule: {
      copy_monday: 'Kopier mandag til tir–fre',
      copied: 'La til {count} punkter fra mandag. Lagre for å ta dem i bruk.',
      nothing_to_copy: 'Ingen ledige tidspunkter fra mandag å kopiere.',
      device: 'Enhet',
      choose_device: 'Velg enhet',
      close: 'Lukk',
      week: 'Ukeplan',
      day: 'Dag',
      time: 'Klokkeslett',
      time_taken: 'Det finnes allerede et punkt på dette klokkeslettet.',
      power: 'Av/på',
      remove: 'Fjern',
      add: 'Legg til tidspunkt',
      save: 'Lagre i Home Assistant',
      save_demo: 'Lagre demoplan',
      loading: 'Laster ukeplan…',
      saved: 'Ukeplanen er lagret i Home Assistant.',
      saved_demo: 'Demoplanen er lagret for denne økten.',
      no_entities: 'Ingen enheter å planlegge for.',
      discard: 'Forkaste ulagrede endringer?',
    },
    blueprint: {
      title: 'Plantegning',
      edit: 'Rediger plantegning',
      done: 'Ferdig',
      room: 'Rom',
      place_center: 'Plasser i midten',
      hint: 'Trykk for å plassere en enhet, eller dra en markør for å flytte den.',
    },
    wall: {
      title: 'Veggpanel',
      night_dimming: 'Nattdimming',
      from: 'Fra',
      until: 'Til',
      return_home: 'Tilbake til Hjem etter inaktivitet (minutter, 0 = av)',
      save: 'Lagre veggpanelinnstillinger',
      saved: 'Veggpanelinnstillingene er lagret.',
    },
    settings: { language: 'Spr\u00e5k', units: 'Enheter', english: 'Engelsk', norwegian: 'Norsk', metric: 'Metrisk', imperial: 'Imperial' },
    weather: {
      today: 'I dag', week: 'Uke', add: 'Legg til sted', low: 'L', high: 'H',
      no_data: 'Ingen time data', kmh: 'km/t', rain: 'Regn', humidity: 'Fuktighet', uv: 'UV-indeks',
      uv_labels: ['Lav', 'Moderat', 'H\u00f8y', 'Sv\u00e6rt h\u00f8y', 'Ekstrem'],
      temp_chart: 'Temperaturdiagram',
      add_location: 'Legg til sted',
      search_label: 'S\u00f8k etter by eller sted',
      search_placeholder: 'f.eks. Oslo, London, Tokyo\u2026',
      cancel: 'Avbryt',
      refresh: 'Oppdater været',
      searching: 'Søker…',
      no_results: 'Ingen treff',
      search_failed: 'Søket feilet',
      load_failed: 'Kunne ikke hente værvarselet. Prøv igjen.',
      manage_locations: 'V\u00e6rsteder',
      no_locations: 'Ingen steder enn\u00e5. Legg til et fra v\u00e6rsiden.',
      delete_location: 'Slett',
    },
    app: {
      online: 'Koblet til Home Assistant',
      last_update: 'Siste enhetsoppdatering {time}',
      command_failed: 'Kommandoen feilet: {error}',
      command_offline: 'Home Assistant er frakoblet. Kommandoen ble ikke sendt.',
      reconnecting: 'Kobler til Home Assistant på nytt…',
      home: 'Hjem', settings: 'Innstillinger', hapanel: 'HAPanel', disconnect: 'Koble fra',
      connecting: 'Kobler til\u2026', weather: 'V\u00e6r', lighting: 'Belysning', hvac: 'Varme',
    },
    update: {
      version: 'Versjon {version} (bygg {build})',
      check: 'Se etter oppdatering',
      checking: 'Ser etter oppdatering\u2026',
      latest: 'Du har siste versjon ({version}).',
      available: 'Versjon {version} er tilgjengelig (installert: {installed}).',
      install: 'Installer {version}',
      installing: 'Installerer {version}\u2026',
      installed: 'Versjon {version} er installert. Laster p\u00e5 nytt\u2026',
      failed: 'Oppdateringen feilet: {error}',
      not_configured: 'Oppdatering fra GitHub er ikke satt opp i Home Assistant. Se README.',
      bad_answer: 'Uventet svar fra oppdateringsskriptet.',
    },
    connection: {
      loading_config: 'Leser konfigurasjonen…',
      browser_login: 'Logg inn med Home Assistant',
      disconnected: 'Koblet fra Home Assistant.',
      retry: 'Prøv igjen',
      title: 'HAPanel', desc: 'Koble til Home Assistant',
      url_label: 'Server-URL', url_placeholder: 'http://homeassistant.local:8123',
      token_label: 'Langtlevende tilgangsn\u00f8kkel', token_placeholder: 'eyJhbGci...',
      hint: 'Opprett en n\u00f8kkel p\u00e5 HA-profilen din. Hvis tilkoblingen feiler, pr\u00f8v <strong>https://</strong> i stedet for http://, eller sjekk at port :8123 er riktig.',
      connect: 'Koble til', connecting: 'Kobler til...',
    },
  },
}

export function locale() {
  return (window.__language__ || 'english') === 'norwegian' ? 'nb-NO' : 'en-GB'
}

export function t(key, ...args) {
  const lang = window.__language__ || 'english'
  const keys = key.split('.')
  let val = locales[lang]
  for (const k of keys) {
    if (!val || typeof val !== 'object') return key
    val = val[k]
  }
  if (typeof val === 'string' && args.length) {
    return val.replace(/\{(\w+)\}/g, (_, name) => args[0][name] ?? '')
  }
  return val ?? key
}

export function tArray(key) {
  const lang = window.__language__ || 'english'
  const keys = key.split('.')
  let val = locales[lang]
  for (const k of keys) {
    if (!val || typeof val !== 'object') return []
    val = val[k]
  }
  return Array.isArray(val) ? val : []
}
