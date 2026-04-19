import { tdxFetch } from '@/lib/tdx'
import { NextResponse } from 'next/server'

export const revalidate = 60

type Station = {
  StationUID: string
  StationName: { Zh_tw: string }
  StationPosition: { PositionLat: number; PositionLon: number }
  StationAddress?: { Zh_tw: string }
  BikesCapacity: number
}
type Avail = {
  StationUID: string
  AvailableRentBikes: number
  AvailableReturnBikes: number
}

async function fetchCity(city: string) {
  const [stations, avail] = await Promise.all([
    tdxFetch<Station[]>(
      `/v2/Bike/Station/City/${city}?$select=StationUID,StationName,StationPosition,StationAddress,BikesCapacity&$top=3000`,
      3600_000
    ),
    tdxFetch<Avail[]>(
      `/v2/Bike/Availability/City/${city}?$select=StationUID,AvailableRentBikes,AvailableReturnBikes&$top=3000`,
      55_000
    ),
  ])
  const availMap = new Map(avail.map((a) => [a.StationUID, a]))
  return stations.map((s) => {
    const a = availMap.get(s.StationUID)
    return {
      type: 'Feature' as const,
      geometry: {
        type: 'Point' as const,
        coordinates: [s.StationPosition.PositionLon, s.StationPosition.PositionLat],
      },
      properties: {
        id: s.StationUID,
        name: s.StationName.Zh_tw,
        addr: s.StationAddress?.Zh_tw ?? '',
        capacity: s.BikesCapacity,
        rent: a?.AvailableRentBikes ?? 0,
        ret: a?.AvailableReturnBikes ?? 0,
      },
    }
  })
}

export async function GET() {
  try {
    const results = await Promise.allSettled([fetchCity('Taipei'), fetchCity('NewTaipei')])
    const features = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
    const errors = results
      .map((r, i) => (r.status === 'rejected' ? `${i === 0 ? 'Taipei' : 'NewTaipei'}: ${(r.reason as Error).message}` : null))
      .filter(Boolean)
    if (errors.length) console.warn('[youbike]', errors.join(' | '))
    return NextResponse.json({ type: 'FeatureCollection', features })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
