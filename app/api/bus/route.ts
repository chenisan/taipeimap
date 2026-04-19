import { tdxFetch } from '@/lib/tdx'
import { NextResponse } from 'next/server'

export const revalidate = 60

type RT = {
  PlateNumb: string
  RouteName?: { Zh_tw: string }
  BusPosition: { PositionLat: number; PositionLon: number }
  Speed?: number
  Azimuth?: number
  DutyStatus?: number
}

export async function GET() {
  try {
    const data = await tdxFetch<RT[]>(
      '/v2/Bus/RealTimeByFrequency/City/Taipei?$select=PlateNumb,RouteName,BusPosition,Speed,Azimuth,DutyStatus&$top=2000',
      55_000,
      30 * 60_000
    )
    const features = data
      .filter((b) => b.BusPosition?.PositionLat && b.BusPosition?.PositionLon)
      .map((b) => ({
        type: 'Feature' as const,
        geometry: {
          type: 'Point' as const,
          coordinates: [b.BusPosition.PositionLon, b.BusPosition.PositionLat],
        },
        properties: {
          plate: b.PlateNumb,
          route: b.RouteName?.Zh_tw ?? '',
          speed: b.Speed ?? 0,
          azimuth: b.Azimuth ?? 0,
          duty: b.DutyStatus ?? 0,
        },
      }))
    return NextResponse.json({ type: 'FeatureCollection', features })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
