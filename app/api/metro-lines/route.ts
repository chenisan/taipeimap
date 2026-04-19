import { tdxFetch } from '@/lib/tdx'
import { NextResponse } from 'next/server'

export const revalidate = 86400

type Shape = {
  LineNo?: string
  LineID: string
  LineName?: { Zh_tw: string }
  Geometry: string
}

const LINE_COLOR: Record<string, string> = {
  BR: '#c48c31', R: '#e3002c', G: '#008659', O: '#f8b61c', BL: '#0070bd', Y: '#ffd700',
}

function parseMultiLine(wkt: string): [number, number][][] {
  // MULTILINESTRING((x y, x y, ...),(x y, ...))
  const m = wkt.match(/^MULTILINESTRING\s*\((.*)\)$/i)
  if (!m) return []
  const inner = m[1]
  const parts: [number, number][][] = []
  let depth = 0
  let buf = ''
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i]
    if (c === '(') {
      if (depth === 0) buf = ''
      else buf += c
      depth++
    } else if (c === ')') {
      depth--
      if (depth === 0) {
        parts.push(
          buf
            .split(',')
            .map((pt) => pt.trim().split(/\s+/).map(Number) as [number, number])
        )
      } else {
        buf += c
      }
    } else if (depth > 0) {
      buf += c
    }
  }
  return parts
}

export async function GET() {
  try {
    const shapes = await tdxFetch<Shape[]>(
      '/v2/Rail/Metro/Shape/TRTC?$format=JSON',
      86400_000,
      7 * 86400_000
    )
    const features = shapes.flatMap((s) => {
      const lines = parseMultiLine(s.Geometry)
      return lines.map((coords) => ({
        type: 'Feature' as const,
        geometry: { type: 'LineString' as const, coordinates: coords },
        properties: {
          line: s.LineID,
          color: LINE_COLOR[s.LineID] ?? '#666',
          name: s.LineName?.Zh_tw ?? s.LineID,
        },
      }))
    })
    return NextResponse.json({ type: 'FeatureCollection', features })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
