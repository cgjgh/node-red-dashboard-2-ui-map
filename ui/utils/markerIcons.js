function escapeAttr (value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/**
 * Create a pure inline-SVG Leaflet DivIcon with zero external PNG fetches.
 */
export function createMarkerIcon (L, marker) {
  const shape = marker.iconShape || 'pin'
  const fill = escapeAttr(marker.iconColor || '#2196F3')
  const stroke = '#ffffff'
  const textColor = escapeAttr(marker.textColor || '#ffffff')
  const bearing = Number.isFinite(Number(marker.bearing)) ? Number(marker.bearing) : 0
  const pulse = Boolean(marker.pulse)
  const mdi = marker.mdiIcon ? String(marker.mdiIcon).trim() : ''
  const mdiClass = mdi ? (mdi.startsWith('mdi-') ? `mdi ${escapeAttr(mdi)}` : `mdi mdi-${escapeAttr(mdi)}`) : ''

  let size = [32, 40]
  let anchor = [16, 40]
  let popupAnchor = [0, -36]
  let svg = ''
  let innerHtml = ''

  if (shape === 'circle') {
    size = [26, 26]
    anchor = [13, 13]
    popupAnchor = [0, -14]
    svg = `<svg viewBox="0 0 26 26" width="26" height="26" xmlns="http://www.w3.org/2000/svg">
      <circle cx="13" cy="13" r="10.5" fill="${fill}" stroke="${stroke}" stroke-width="2.5"/>
    </svg>`
    if (mdiClass) {
      innerHtml = `<span class="ui-map-mdi ${mdiClass}" style="color:${textColor};font-size:13px;"></span>`
    }
  } else if (shape === 'square') {
    size = [26, 26]
    anchor = [13, 13]
    popupAnchor = [0, -14]
    svg = `<svg viewBox="0 0 26 26" width="26" height="26" xmlns="http://www.w3.org/2000/svg">
      <rect x="3" y="3" width="20" height="20" rx="5" fill="${fill}" stroke="${stroke}" stroke-width="2.5"/>
    </svg>`
    if (mdiClass) {
      innerHtml = `<span class="ui-map-mdi ${mdiClass}" style="color:${textColor};font-size:13px;"></span>`
    }
  } else if (shape === 'diamond') {
    size = [28, 28]
    anchor = [14, 14]
    popupAnchor = [0, -14]
    svg = `<svg viewBox="0 0 28 28" width="28" height="28" xmlns="http://www.w3.org/2000/svg">
      <polygon points="14,2 26,14 14,26 2,14" fill="${fill}" stroke="${stroke}" stroke-width="2.2" stroke-linejoin="round"/>
    </svg>`
    if (mdiClass) {
      innerHtml = `<span class="ui-map-mdi ${mdiClass}" style="color:${textColor};font-size:12px;"></span>`
    }
  } else if (shape === 'arrow') {
    size = [32, 32]
    anchor = [16, 16]
    popupAnchor = [0, -16]
    svg = `<svg viewBox="0 0 32 32" width="32" height="32" xmlns="http://www.w3.org/2000/svg" style="transform:rotate(${bearing}deg);transform-origin:center;">
      <polygon points="16,2 27,27 16,21 5,27" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
    </svg>`
  } else {
    // Classic teardrop pin
    size = [30, 40]
    anchor = [15, 39]
    popupAnchor = [0, -35]
    svg = `<svg viewBox="0 0 30 40" width="30" height="40" xmlns="http://www.w3.org/2000/svg">
      <path d="M15 1.5C7.6 1.5 1.5 7.5 1.5 15c0 9.6 12.1 22.1 12.6 22.6a1.2 1.2 0 0 0 1.8 0c.5-.5 12.6-13 12.6-22.6C28.5 7.5 22.4 1.5 15 1.5z" fill="${fill}" stroke="${stroke}" stroke-width="2.2"/>
      ${mdiClass ? '' : `<circle cx="15" cy="14.5" r="5" fill="${textColor}" fill-opacity="0.92"/>`}
    </svg>`
    if (mdiClass) {
      innerHtml = `<span class="ui-map-mdi ui-map-mdi-pin ${mdiClass}" style="color:${textColor};font-size:14px;"></span>`
    }
  }

  const pulseStyle = `border-color:${fill};`
  const pulseHtml = pulse
    ? `<span class="ui-map-pulse${shape === 'pin' ? ' ui-map-pulse-pin' : ''}" style="${pulseStyle}"></span>`
    : ''

  const html = `<div class="ui-map-marker-inner ui-map-marker-${escapeAttr(shape)}">${pulseHtml}${svg}${innerHtml}</div>`

  return L.divIcon({
    className: 'ui-map-div-icon',
    html,
    iconSize: size,
    iconAnchor: anchor,
    popupAnchor
  })
}
