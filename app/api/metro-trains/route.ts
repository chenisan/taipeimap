import { tdxFetch } from '@/lib/tdx'
import { NextResponse } from 'next/server'

export const revalidate = 3600

type Shape = { LineID: string; Geometry: string }
type StationOfLine = {
  LineID: string
  Stations: { Sequence: number; StationID: string }[]
}
type Station = {
  StationID: string
  StationPosition: { PositionLat: number; PositionLon: number }
}

const LINE_COLOR: Record<string, string> = {
  BR: '#c48c31', R: '#e3002c', G: '#008659', O: '#f8b61c', BL: '#0070bd', Y: '#ffd700',
}

function parseMultiLine(wkt: string): [number, number][][] {
  const m = wkt.match(/^MULTILINESTRING\s*\((.*)\)$/i)
  if (!m) return []
  const inner = m[1]
  const parts: [number, number][][] = []
  let depth = 0, buf = ''
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i]
    if (c === '(') {
      if (depth === 0) buf = ''
      else buf += c
      depth++
    } else if (c === ')') {
      depth--
      if (depth === 0) {
        parts.push(buf.split(',').map((pt) => pt.trim().split(/\s+/).map(Number) as [number, number]))
      } else buf += c
    } else if (depth > 0) buf += c
  }
  return parts
}

function cumulative(poly: [number, number][]): number[] {
  const c = [0]
  for (let i = 1; i < poly.length; i++) {
    const a = poly[i - 1], b = poly[i]
    const latCos = Math.cos((a[1] * Math.PI) / 180)
    const dx = (b[0] - a[0]) * latCos
    const dy = b[1] - a[1]
    c.push(c[i - 1] + Math.sqrt(dx * dx + dy * dy))
  }
  return c
}

function projectOnSegment(
  p: [number, number],
  poly: [number, number][],
  cumul: number[]
): { distAlong: number; perp: number } {
  const latCos = Math.cos((p[1] * Math.PI) / 180)
  let bestPerp = Infinity
  let bestAlong = 0
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i], b = poly[i + 1]
    const dx = (b[0] - a[0]) * latCos
    const dy = b[1] - a[1]
    const lenSq = dx * dx + dy * dy
    let t = 0
    if (lenSq > 0) {
      t = ((p[0] - a[0]) * latCos * dx + (p[1] - a[1]) * dy) / lenSq
      t = Math.max(0, Math.min(1, t))
    }
    const projX = a[0] + (b[0] - a[0]) * t
    const projY = a[1] + (b[1] - a[1]) * t
    const pdx = (p[0] - projX) * latCos
    const pdy = p[1] - projY
    const d = Math.sqrt(pdx * pdx + pdy * pdy)
    if (d < bestPerp) {
      bestPerp = d
      bestAlong = cumul[i] + t * Math.sqrt(lenSq)
    }
  }
  return { distAlong: bestAlong, perp: bestPerp }
}

export async function GET() {
  try {
    const [shapes, stationOfLines, stations] = await Promise.all([
      tdxFetch<Shape[]>('/v2/Rail/Metro/Shape/TRTC?$format=JSON', 86400_000),
      tdxFetch<StationOfLine[]>('/v2/Rail/Metro/StationOfLine/TRTC?$format=JSON', 3600_000),
      tdxFetch<Station[]>(
        '/v2/Rail/Metro/Station/TRTC?$select=StationID,StationName,StationPosition,LineID',
        3600_000
      ),
    ])
    const stationPos = new Map(
      stations.map((s) => [
        s.StationID,
        [s.StationPosition.PositionLon, s.StationPosition.PositionLat] as [number, number],
      ])
    )
    const lineStations = new Map<string, [number, number][]>()
    for (const l of stationOfLines) {
      const pts = l.Stations
        .sort((a, b) => a.Sequence - b.Sequence)
        .map((s) => stationPos.get(s.StationID))
        .filter((c): c is [number, number] => !!c)
      lineStations.set(l.LineID, pts)
    }

    const PROJ_THRESHOLD_DEG = 0.002 // ~200m; stations farther than this are considered off-segment

    const out = shapes
      .map((s) => {
        const segs = parseMultiLine(s.Geometry)
          .filter((p) => p.length >= 2)
          .map((p) => {
            const cumul = cumulative(p)
            const length = cumul[cumul.length - 1]
            const stationsOfThisLine = lineStations.get(s.LineID) ?? []
            const stationDists: number[] = []
            for (const sp of stationsOfThisLine) {
              const { distAlong, perp } = projectOnSegment(sp, p, cumul)
              if (perp < PROJ_THRESHOLD_DEG) stationDists.push(distAlong)
            }
            stationDists.sort((a, b) => a - b)
            return { polyline: p, cumul, length, stationDists }
          })
        if (!segs.length) return null
        return {
          line: s.LineID,
          color: LINE_COLOR[s.LineID] ?? '#888',
          segments: segs,
        }
      })
      .filter(Boolean)
    return NextResponse.json({ lines: out })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
