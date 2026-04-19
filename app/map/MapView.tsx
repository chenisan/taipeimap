'use client'

import { useEffect, useRef, useState } from 'react'
import maplibregl, { Map as MLMap, GeoJSONSource, Popup } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import useSWR from 'swr'

type FC = { type: 'FeatureCollection'; features: GeoJSON.Feature[] }
const fetcher = (u: string) => fetch(u).then((r) => r.json())

const METRO_LINE_COLOR: Record<string, string> = {
  BR: '#c48c31', R: '#e3002c', G: '#008659', O: '#f8b61c', BL: '#0070bd', Y: '#ffd700',
}

type GeoKey = 'metro' | 'bus' | 'youbike' | 'parking'
type LayerKey = GeoKey | 'traffic'

const GEO_LAYERS: { key: GeoKey; label: string; endpoint: string; interval: number }[] = [
  { key: 'metro', label: '🚇 捷運', endpoint: '/api/metro', interval: 20_000 },
  { key: 'bus', label: '🚌 公車', endpoint: '/api/bus', interval: 30_000 },
  { key: 'youbike', label: '🚲 YouBike', endpoint: '/api/youbike', interval: 60_000 },
  { key: 'parking', label: '🅿️ 停車場', endpoint: '/api/parking', interval: 60_000 },
]

export default function MapView() {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<MLMap | null>(null)
  const popupRef = useRef<Popup | null>(null)
  const [ready, setReady] = useState(false)
  const [active, setActive] = useState<Record<LayerKey, boolean>>({
    metro: true, bus: false, youbike: false, parking: false, traffic: false,
  })

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: {
        version: 8,
        sources: {
          osm: {
            type: 'raster',
            tiles: [
              'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
            ],
            tileSize: 256,
            attribution: '© OpenStreetMap contributors',
          },
        },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': '#1a1a1a' } },
          {
            id: 'osm',
            type: 'raster',
            source: 'osm',
            paint: { 'raster-brightness-min': 0.05, 'raster-brightness-max': 0.55, 'raster-saturation': -0.25, 'raster-contrast': 0.1 },
          },
        ],
      },
      center: [121.5654, 25.033],
      zoom: 11.5,
      attributionControl: { compact: true },
    })
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    const ro = new ResizeObserver(() => map.resize())
    ro.observe(containerRef.current)
    setTimeout(() => map.resize(), 100)
    map.on('load', () => {
      map.resize()
      const sq = 32
      const sqData = new Uint8Array(sq * sq * 4)
      for (let i = 0; i < sq * sq; i++) {
        sqData[i * 4] = 255; sqData[i * 4 + 1] = 255; sqData[i * 4 + 2] = 255; sqData[i * 4 + 3] = 255
      }
      map.addImage('square-sdf', { width: sq, height: sq, data: sqData }, { sdf: true })
      const tr = 32
      const trData = new Uint8Array(tr * tr * 4)
      for (let y = 0; y < tr; y++) {
        for (let x = 0; x < tr; x++) {
          const ny = y / (tr - 1)
          const nx = (x / (tr - 1)) * 2 - 1
          const halfWidth = 1 - ny
          const inside = ny >= 0 && ny <= 1 && Math.abs(nx) <= halfWidth
          const i = (y * tr + x) * 4
          trData[i] = 255; trData[i + 1] = 255; trData[i + 2] = 255
          trData[i + 3] = inside ? 255 : 0
        }
      }
      map.addImage('triangle-sdf', { width: tr, height: tr, data: trData }, { sdf: true })
      const renderParkingIcon = (color: string): ImageData | null => {
        const size = 48
        const c = document.createElement('canvas')
        c.width = size; c.height = size
        const ctx = c.getContext('2d')
        if (!ctx) return null
        const r = 10
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.moveTo(r, 0)
        ctx.lineTo(size - r, 0)
        ctx.quadraticCurveTo(size, 0, size, r)
        ctx.lineTo(size, size - r)
        ctx.quadraticCurveTo(size, size, size - r, size)
        ctx.lineTo(r, size)
        ctx.quadraticCurveTo(0, size, 0, size - r)
        ctx.lineTo(0, r)
        ctx.quadraticCurveTo(0, 0, r, 0)
        ctx.closePath()
        ctx.fill()
        ctx.strokeStyle = 'rgba(255,255,255,0.85)'
        ctx.lineWidth = 2
        ctx.stroke()
        ctx.fillStyle = '#ffffff'
        ctx.font = 'bold 32px system-ui, -apple-system, "Segoe UI", Arial'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText('P', size / 2, size / 2 + 2)
        return ctx.getImageData(0, 0, size, size)
      }
      const parkingColors: Record<string, string> = {
        'parking-gray': '#6b7280',
        'parking-red': '#dc2626',
        'parking-orange': '#f97316',
        'parking-blue': '#2563eb',
        'parking-green': '#16a34a',
      }
      for (const [id, color] of Object.entries(parkingColors)) {
        const img = renderParkingIcon(color)
        if (img) map.addImage(id, img)
      }
      const renderMetroIcon = (lineColor: string): ImageData | null => {
        const size = 48
        const c = document.createElement('canvas')
        c.width = size; c.height = size
        const ctx = c.getContext('2d')
        if (!ctx) return null
        const r = 8
        ctx.fillStyle = '#ffffff'
        ctx.beginPath()
        ctx.moveTo(r, 0)
        ctx.lineTo(size - r, 0)
        ctx.quadraticCurveTo(size, 0, size, r)
        ctx.lineTo(size, size - r)
        ctx.quadraticCurveTo(size, size, size - r, size)
        ctx.lineTo(r, size)
        ctx.quadraticCurveTo(0, size, 0, size - r)
        ctx.lineTo(0, r)
        ctx.quadraticCurveTo(0, 0, r, 0)
        ctx.closePath()
        ctx.fill()
        ctx.strokeStyle = 'rgba(0,0,0,0.35)'
        ctx.lineWidth = 2
        ctx.stroke()
        ctx.fillStyle = lineColor
        ctx.font = 'bold 30px system-ui, -apple-system, "Segoe UI", Arial'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText('M', size / 2, size / 2 + 2)
        return ctx.getImageData(0, 0, size, size)
      }
      for (const [line, color] of Object.entries(METRO_LINE_COLOR)) {
        const img = renderMetroIcon(color)
        if (img) map.addImage(`metro-${line}`, img)
      }
      const fallbackMetro = renderMetroIcon('#888888')
      if (fallbackMetro) map.addImage('metro-default', fallbackMetro)
      for (const m of GEO_LAYERS) {
        map.addSource(m.key, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      }
      map.addSource('metro-lines', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      map.addLayer({
        id: 'metro-lines-casing', type: 'line', source: 'metro-lines',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 4, 15, 10],
          'line-opacity': 0.6,
        },
      })
      map.addLayer({
        id: 'metro-lines-base', type: 'line', source: 'metro-lines',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3, 15, 7],
          'line-opacity': 1,
        },
      })
      map.addSource('metro-trains', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      map.addLayer({
        id: 'metro-trains', type: 'circle', source: 'metro-trains',
        paint: {
          'circle-radius': [
            'interpolate', ['linear'], ['zoom'],
            10, ['+', 3, ['*', 3, ['to-number', ['get', 'scale'], 0]]],
            15, ['+', 7, ['*', 6, ['to-number', ['get', 'scale'], 0]]],
          ],
          'circle-color': ['get', 'color'],
          'circle-stroke-color': '#fff',
          'circle-stroke-width': 0.8,
        },
      })
      map.addLayer({
        id: 'metro', type: 'symbol', source: 'metro',
        layout: {
          'icon-image': [
            'match', ['get', 'line'],
            'BR', 'metro-BR', 'R', 'metro-R', 'G', 'metro-G',
            'O', 'metro-O', 'BL', 'metro-BL', 'Y', 'metro-Y',
            'metro-default',
          ],
          'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.22, 13, 0.38, 16, 0.6],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      })
      let pulseRaf = 0
      const pulseStep = (now: number) => {
        if (!mapRef.current) return
        const bT = (now % 1200) / 1200
        try {
          map.setPaintProperty('bus-halo', 'circle-opacity', 0.15 + 0.35 * (1 - bT))
        } catch {}
        pulseRaf = requestAnimationFrame(pulseStep)
      }
      pulseRaf = requestAnimationFrame(pulseStep)
      map.once('remove', () => cancelAnimationFrame(pulseRaf))
      map.addLayer({
        id: 'youbike', type: 'circle', source: 'youbike',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 15, 4],
          'circle-color': [
            'case',
            ['==', ['get', 'rent'], 0], '#ef4444',
            ['<', ['get', 'rent'], 3], '#f97316',
            '#22c55e',
          ],
          'circle-opacity': 0.9,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 0.4,
        },
      })
      map.addLayer({
        id: 'bus-halo', type: 'circle', source: 'bus',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 2.5, 15, 9],
          'circle-color': '#ec4899',
          'circle-opacity': 0.35,
          'circle-blur': 0.7,
        },
      }, 'metro-lines-casing')
      map.addLayer({
        id: 'bus', type: 'circle', source: 'bus',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 15, 4],
          'circle-color': '#ec4899',
        },
      }, 'metro-lines-casing')
      map.addLayer({
        id: 'parking', type: 'symbol', source: 'parking',
        layout: {
          'icon-image': [
            'case',
            ['<', ['to-number', ['get', 'avail']], 0], 'parking-gray',
            ['==', ['to-number', ['get', 'avail']], 0], 'parking-red',
            ['<', ['to-number', ['get', 'avail']], 10], 'parking-orange',
            ['<', ['to-number', ['get', 'avail']], 50], 'parking-blue',
            'parking-green',
          ],
          'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.25, 13, 0.4, 16, 0.7],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      })

      for (const m of GEO_LAYERS) {
        map.on('click', m.key, (e) => {
          const f = e.features?.[0]
          if (!f) return
          const p = f.properties as Record<string, unknown>
          const html = renderPopup(m.key, p)
          popupRef.current?.remove()
          const geom = f.geometry as GeoJSON.Point
          popupRef.current = new maplibregl.Popup({ closeButton: true, offset: 8 })
            .setLngLat(geom.coordinates as [number, number])
            .setHTML(html)
            .addTo(map)
        })
        map.on('mouseenter', m.key, () => (map.getCanvas().style.cursor = 'pointer'))
        map.on('mouseleave', m.key, () => (map.getCanvas().style.cursor = ''))
      }
      setReady(true)
    })
    mapRef.current = map
    return () => {
      ro.disconnect()
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    for (const m of GEO_LAYERS) {
      if (map.getLayer(m.key)) {
        map.setLayoutProperty(m.key, 'visibility', active[m.key] ? 'visible' : 'none')
      }
    }
    if (map.getLayer('bus-halo')) {
      map.setLayoutProperty('bus-halo', 'visibility', active.bus ? 'visible' : 'none')
    }
    for (const id of ['metro-lines-casing', 'metro-lines-base', 'metro-trains']) {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', active.metro ? 'visible' : 'none')
      }
    }
  }, [active, ready])

  return (
    <div className="relative w-full" style={{ height: '100vh' }}>
      <div ref={containerRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
      {GEO_LAYERS.filter((m) => m.key !== 'bus').map((m) => (
        <LayerLoader key={m.key} meta={m} enabled={active[m.key]} ready={ready} mapRef={mapRef} />
      ))}
      <MetroLinesLoader enabled={active.metro} ready={ready} mapRef={mapRef} />
      <MetroTrainsAnimator enabled={active.metro} ready={ready} mapRef={mapRef} />
      <BusAnimator enabled={active.bus} ready={ready} mapRef={mapRef} />
      <Panel active={active} setActive={setActive} />
      {active.traffic && <TrafficPanel />}
    </div>
  )
}

function LayerLoader({
  meta, enabled, ready, mapRef,
}: {
  meta: { key: GeoKey; endpoint: string; interval: number }
  enabled: boolean
  ready: boolean
  mapRef: React.RefObject<MLMap | null>
}) {
  const { data } = useSWR<FC>(enabled && ready ? meta.endpoint : null, fetcher, {
    refreshInterval: meta.interval,
    revalidateOnFocus: false,
  })
  useEffect(() => {
    const map = mapRef.current
    if (!map || !data || !Array.isArray(data.features)) return
    const src = map.getSource(meta.key) as GeoJSONSource | undefined
    if (src) src.setData(data)
  }, [data, meta.key, mapRef])
  return null
}

function MetroLinesLoader({
  enabled, ready, mapRef,
}: {
  enabled: boolean
  ready: boolean
  mapRef: React.RefObject<MLMap | null>
}) {
  const { data } = useSWR<FC>(enabled && ready ? '/api/metro-lines' : null, fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 3600_000,
  })
  useEffect(() => {
    const map = mapRef.current
    if (!map || !data || !Array.isArray(data.features)) return
    const src = map.getSource('metro-lines') as GeoJSONSource | undefined
    if (src) src.setData(data)
  }, [data, mapRef])
  return null
}

type LineSegment = {
  polyline: [number, number][]
  cumul: number[]
  length: number
  stationDists?: number[]
}
type LineData = { line: string; color: string; segments: LineSegment[] }

type SchedEvent = { start: number; end: number; dwell: boolean; from: number; to: number }
type Schedule = { events: SchedEvent[]; total: number }

const DWELL_SEC = 15
const STATION_RAMP_DEG = 0.0006 // ~60m halo growth window around stations

function buildSchedule(seg: LineSegment): Schedule {
  const eps = 1e-6
  const raw = (seg.stationDists ?? [])
    .filter((d) => d > eps && d < seg.length - eps)
    .sort((a, b) => a - b)
  const stations: number[] = []
  for (const d of raw) {
    if (!stations.length || d - stations[stations.length - 1] > 0.0002) stations.push(d)
  }
  const events: SchedEvent[] = []
  let t = 0
  let prev = 0
  for (const s of stations) {
    const dur = (s - prev) / TRAIN_SPEED_DEG
    events.push({ start: t, end: t + dur, dwell: false, from: prev, to: s })
    t += dur
    events.push({ start: t, end: t + DWELL_SEC, dwell: true, from: s, to: s })
    t += DWELL_SEC
    prev = s
  }
  const tail = (seg.length - prev) / TRAIN_SPEED_DEG
  events.push({ start: t, end: t + tail, dwell: false, from: prev, to: seg.length })
  t += tail
  prev = seg.length
  for (let i = stations.length - 1; i >= 0; i--) {
    const s = stations[i]
    const dur = (prev - s) / TRAIN_SPEED_DEG
    events.push({ start: t, end: t + dur, dwell: false, from: prev, to: s })
    t += dur
    events.push({ start: t, end: t + DWELL_SEC, dwell: true, from: s, to: s })
    t += DWELL_SEC
    prev = s
  }
  const head = prev / TRAIN_SPEED_DEG
  events.push({ start: t, end: t + head, dwell: false, from: prev, to: 0 })
  t += head
  return { events, total: Math.max(t, 1) }
}

function sampleSchedule(sch: Schedule, phase: number): { dist: number; dwell: boolean } {
  const p = ((phase % sch.total) + sch.total) % sch.total
  let lo = 0, hi = sch.events.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (sch.events[mid].end <= p) lo = mid + 1
    else hi = mid
  }
  const ev = sch.events[lo]
  if (ev.dwell) return { dist: ev.from, dwell: true }
  const span = ev.end - ev.start
  const t = span > 0 ? (p - ev.start) / span : 0
  return { dist: ev.from + (ev.to - ev.from) * t, dwell: false }
}

function stationScale(dist: number, stations: number[] | undefined, dwelling: boolean): number {
  if (dwelling) return 1
  if (!stations || !stations.length) return 0
  let best = Infinity
  for (const s of stations) {
    const d = Math.abs(s - dist)
    if (d < best) best = d
  }
  if (best >= STATION_RAMP_DEG) return 0
  const t = 1 - best / STATION_RAMP_DEG
  return t * t * (3 - 2 * t)
}

function positionAlong(seg: LineSegment, dist: number): [number, number] {
  const { polyline: poly, cumul, length } = seg
  if (dist <= 0) return poly[0]
  if (dist >= length) return poly[poly.length - 1]
  let lo = 0, hi = cumul.length - 1
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1
    if (cumul[mid] <= dist) lo = mid
    else hi = mid
  }
  const segLen = cumul[hi] - cumul[lo]
  const t = segLen > 0 ? (dist - cumul[lo]) / segLen : 0
  const a = poly[lo], b = poly[hi]
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

// Speed in degrees-per-second (approx equator). 0.0001 ≈ 11m/s ≈ 40km/h
const TRAIN_SPEED_DEG = 0.00012
const TRAINS_PER_SEGMENT = 2

function MetroTrainsAnimator({
  enabled, ready, mapRef,
}: {
  enabled: boolean
  ready: boolean
  mapRef: React.RefObject<MLMap | null>
}) {
  const { data } = useSWR<{ lines: LineData[] }>(enabled && ready ? '/api/metro-trains' : null, fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 3600_000,
  })
  const linesRef = useRef<(LineData & { schedules: Schedule[] })[]>([])
  const rafRef = useRef<number | null>(null)

  useEffect(() => {
    if (!data?.lines) return
    linesRef.current = data.lines
      .filter((l) => l.segments && l.segments.length > 0)
      .map((l) => ({ ...l, schedules: l.segments.map(buildSchedule) }))
  }, [data])

  useEffect(() => {
    if (!ready || !enabled) {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current)
      rafRef.current = null
      return
    }
    const inService = () => {
      const d = new Date()
      const h = d.getHours(), m = d.getMinutes()
      const mins = h * 60 + m
      // 06:00–00:30 (last train)
      return mins >= 360 || mins < 30
    }
    const step = () => {
      const map = mapRef.current
      if (!map) return
      const src = map.getSource('metro-trains') as GeoJSONSource | undefined
      if (!inService()) {
        if (src) src.setData({ type: 'FeatureCollection', features: [] })
        rafRef.current = requestAnimationFrame(step)
        return
      }
      const now = performance.now() / 1000
      const features: GeoJSON.Feature[] = []
      for (const ln of linesRef.current) {
        for (let si = 0; si < ln.segments.length; si++) {
          const seg = ln.segments[si]
          const sch = ln.schedules[si]
          if (seg.length < 1e-6 || sch.total < 1) continue
          for (let k = 0; k < TRAINS_PER_SEGMENT; k++) {
            const offset = (k / TRAINS_PER_SEGMENT) * sch.total + si * 37
            const { dist, dwell } = sampleSchedule(sch, now + offset)
            const [lng, lat] = positionAlong(seg, dist)
            const scale = stationScale(dist, seg.stationDists, dwell)
            features.push({
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [lng, lat] },
              properties: { color: ln.color, line: ln.line, scale, dwell: dwell ? 1 : 0 },
            })
          }
        }
      }
      if (src) src.setData({ type: 'FeatureCollection', features })
      rafRef.current = requestAnimationFrame(step)
    }
    rafRef.current = requestAnimationFrame(step)
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [enabled, ready, mapRef])

  return null
}

type BusState = {
  fromLng: number; fromLat: number
  toLng: number; toLat: number
  tweenStart: number
  tweenDur: number
  props: Record<string, unknown>
  lastUpdate: number
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t
}

function BusAnimator({
  enabled, ready, mapRef,
}: {
  enabled: boolean
  ready: boolean
  mapRef: React.RefObject<MLMap | null>
}) {
  const { data } = useSWR<FC>(enabled && ready ? '/api/bus' : null, fetcher, {
    refreshInterval: 60_000,
    errorRetryInterval: 60_000,
    dedupingInterval: 30_000,
    revalidateOnFocus: false,
  })

  const stateRef = useRef<Map<string, BusState>>(new Map())
  const rafRef = useRef<number | null>(null)

  useEffect(() => {
    if (!data || !Array.isArray(data.features)) return
    const now = performance.now()
    const state = stateRef.current
    const seen = new Set<string>()
    for (const f of data.features) {
      const c = (f.geometry as GeoJSON.Point).coordinates as [number, number]
      const p = f.properties as Record<string, unknown>
      const plate = String(p.plate ?? '')
      if (!plate) continue
      seen.add(plate)
      const newLng = c[0], newLat = c[1]
      const existing = state.get(plate)
      if (existing) {
        // freeze current interpolated position as "from", start new tween to new pos
        const elapsed = now - existing.tweenStart
        const t = Math.min(1, elapsed / existing.tweenDur)
        existing.fromLng = lerp(existing.fromLng, existing.toLng, t)
        existing.fromLat = lerp(existing.fromLat, existing.toLat, t)
        existing.toLng = newLng
        existing.toLat = newLat
        existing.tweenStart = now
        existing.tweenDur = 60_000
        existing.props = p
        existing.lastUpdate = now
      } else {
        // first sighting: estimate where the bus was ~30s ago using speed + azimuth,
        // so the tween produces visible motion immediately instead of waiting a full cycle
        const speed = Number(p.speed ?? 0)
        const azimuth = Number(p.azimuth ?? 0)
        const sec = 60
        const mPerSec = (speed * 1000) / 3600
        const rad = (azimuth * Math.PI) / 180
        const dLat = (mPerSec * Math.cos(rad) * sec) / 111_320
        const dLng = (mPerSec * Math.sin(rad) * sec) / (111_320 * Math.cos((newLat * Math.PI) / 180))
        state.set(plate, {
          fromLng: newLng - dLng, fromLat: newLat - dLat,
          toLng: newLng, toLat: newLat,
          tweenStart: now,
          tweenDur: 60_000,
          props: p,
          lastUpdate: now,
        })
      }
    }
    for (const [k, v] of state) {
      if (!seen.has(k) && now - v.lastUpdate > 120_000) state.delete(k)
    }
  }, [data])

  useEffect(() => {
    if (!ready || !enabled) {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current)
      rafRef.current = null
      return
    }
    const step = (now: number) => {
      const map = mapRef.current
      if (!map) return
      const src = map.getSource('bus') as GeoJSONSource | undefined
      const state = stateRef.current
      const features: GeoJSON.Feature[] = []
      for (const [, b] of state) {
        const t = Math.min(1, (now - b.tweenStart) / b.tweenDur)
        const lng = lerp(b.fromLng, b.toLng, t)
        const lat = lerp(b.fromLat, b.toLat, t)
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [lng, lat] },
          properties: b.props,
        })
      }
      if (src) src.setData({ type: 'FeatureCollection', features })
      rafRef.current = requestAnimationFrame(step)
    }
    rafRef.current = requestAnimationFrame(step)
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [enabled, ready, mapRef])

  return null
}

type TrafficItem = {
  NewsID?: string; Title?: string; Description?: string
  StartTime?: string; EndTime?: string; PublishTime?: string
  city?: string
}

function TrafficPanel() {
  const { data } = useSWR<{ items: TrafficItem[] }>('/api/traffic', fetcher, {
    refreshInterval: 120_000, revalidateOnFocus: false,
  })
  const items = data?.items ?? []
  return (
    <div className="absolute right-3 top-3 z-10 max-h-[70vh] w-72 overflow-y-auto rounded-lg bg-black/75 px-3 py-2.5 text-xs text-white shadow-xl backdrop-blur">
      <div className="mb-1.5 font-semibold text-white/60">🚦 即時路況公告</div>
      {items.length === 0 && <div className="text-white/40">讀取中…</div>}
      {items.map((n, i) => (
        <div key={n.NewsID ?? i} className="border-t border-white/10 py-1.5 first:border-t-0">
          <div className="font-medium leading-snug">
            <span className="mr-1 rounded bg-white/10 px-1 text-[10px]">{n.city}</span>
            {n.Title}
          </div>
          {n.Description && <div className="mt-0.5 text-white/60">{n.Description}</div>}
          {n.StartTime && (
            <div className="mt-0.5 text-[10px] text-white/40">
              {fmtTime(n.StartTime)} → {fmtTime(n.EndTime)}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

function fmtTime(s?: string): string {
  if (!s) return ''
  return s.replace('T', ' ').slice(0, 16)
}

function Panel({
  active, setActive,
}: {
  active: Record<LayerKey, boolean>
  setActive: React.Dispatch<React.SetStateAction<Record<LayerKey, boolean>>>
}) {
  const items: { key: LayerKey; label: string }[] = [
    ...GEO_LAYERS.map((m) => ({ key: m.key as LayerKey, label: m.label })),
    { key: 'traffic', label: '🚦 路況' },
  ]
  return (
    <div className="absolute left-3 top-3 z-10 rounded-lg bg-black/75 px-3 py-2.5 text-sm text-white shadow-xl backdrop-blur">
      <div className="mb-1.5 text-xs font-semibold text-white/60">圖層</div>
      <div className="flex flex-col gap-1">
        {items.map((m) => (
          <label key={m.key} className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={active[m.key]}
              onChange={(e) => setActive((s) => ({ ...s, [m.key]: e.target.checked }))}
              className="accent-sky-400"
            />
            <span>{m.label}</span>
          </label>
        ))}
      </div>
      <div className="mt-2 text-[10px] text-white/40">TDX · 即時更新</div>
    </div>
  )
}

function esc(v: unknown): string {
  return String(v ?? '').replace(/[<>&"']/g, (c) =>
    ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c] as string)
  )
}

function renderPopup(key: GeoKey, p: Record<string, unknown>): string {
  if (key === 'metro') {
    let live: { TripHeadSign: string; EstimateTime: number }[] = []
    const raw = p.live
    if (Array.isArray(raw)) live = raw as typeof live
    else if (typeof raw === 'string') { try { live = JSON.parse(raw) } catch {} }
    const rows = live
      .slice(0, 6)
      .map((l) => `<div>${esc(l.TripHeadSign)}：<b>${Math.round(l.EstimateTime / 60)} 分</b></div>`)
      .join('') || '<div style="color:#888">無即時資料</div>'
    return `<div style="min-width:180px"><div style="font-weight:600">${esc(p.name)}</div><div style="color:#888;font-size:11px">${esc(p.nameEn)}</div><div style="margin-top:6px;font-size:12px">${rows}</div></div>`
  }
  if (key === 'youbike') {
    return `<div><div style="font-weight:600">${esc(p.name)}</div><div style="color:#666;font-size:11px">${esc(p.addr)}</div><div style="margin-top:4px">可借 <b style="color:#16a34a">${esc(p.rent)}</b> ・ 可還 <b style="color:#2563eb">${esc(p.ret)}</b> / ${esc(p.capacity)}</div></div>`
  }
  if (key === 'bus') {
    return `<div><div style="font-weight:600">${esc(p.route || p.plate)}</div><div style="font-size:12px">車號：${esc(p.plate)} ・ ${esc(p.speed)} km/h</div></div>`
  }
  if (key === 'parking') {
    const a = Number(p.avail)
    const availHtml = a < 0 ? '<span style="color:#888">無即時</span>' : `<b>${a}</b>`
    return `<div><div style="font-weight:600">${esc(p.name)}</div><div style="color:#666;font-size:11px">${esc(p.addr)}</div><div style="margin-top:4px">空位 ${availHtml} / ${esc(p.total)}</div></div>`
  }
  return ''
}
