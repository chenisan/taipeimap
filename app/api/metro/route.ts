import { tdxFetch } from '@/lib/tdx'
import { NextResponse } from 'next/server'

export const revalidate = 20

type Station = {
  StationID: string
  StationName: { Zh_tw: string; En: string }
  StationPosition: { PositionLat: number; PositionLon: number }
  LineID: string
}
type Live = { StationID: string; TripHeadSign: string; EstimateTime: number }

export async function GET() {
  try {
    const [stations, live] = await Promise.all([
      tdxFetch<Station[]>(
        '/v2/Rail/Metro/Station/TRTC?$select=StationID,StationName,StationPosition,LineID',
        3600_000
      ),
      tdxFetch<Live[]>('/v2/Rail/Metro/LiveBoard/TRTC?$format=JSON', 12_000),
    ])
    const liveMap = new Map<string, Live[]>()
    for (const l of live) {
      const arr = liveMap.get(l.StationID) ?? []
      arr.push(l)
      liveMap.set(l.StationID, arr)
    }
    const features = stations.map((s) => ({
      type: 'Feature' as const,
      geometry: {
        type: 'Point' as const,
        coordinates: [s.StationPosition.PositionLon, s.StationPosition.PositionLat],
      },
      properties: {
        id: s.StationID,
        name: s.StationName.Zh_tw,
        nameEn: s.StationName.En,
        line: s.LineID,
        live: liveMap.get(s.StationID) ?? [],
      },
    }))
    return NextResponse.json({ type: 'FeatureCollection', features })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
