import { tdxFetch } from '@/lib/tdx'
import { NextResponse } from 'next/server'

export const revalidate = 60

type Lot = {
  CarParkID: string
  CarParkName: { Zh_tw: string }
  Address?: string
  CarParkPosition: { PositionLat: number; PositionLon: number }
  TotalSpaces?: number
}
type Avail = {
  CarParkID: string
  AvailableSpaces?: number
  TotalSpaces?: number
}

async function fetchCity(city: string) {
  const [lots, avail] = await Promise.all([
    tdxFetch<{ CarParks?: Lot[] } | Lot[]>(
      `/v1/Parking/OffStreet/CarPark/City/${city}?$top=2000`,
      3600_000
    ),
    tdxFetch<{ ParkingAvailabilities?: Avail[] } | Avail[]>(
      `/v1/Parking/OffStreet/ParkingAvailability/City/${city}?$top=2000`,
      55_000
    ),
  ])
  const lotArr = Array.isArray(lots) ? lots : lots.CarParks ?? []
  const availArr = Array.isArray(avail) ? avail : avail.ParkingAvailabilities ?? []
  const availMap = new Map(availArr.map((a) => [a.CarParkID, a]))
  return lotArr
    .filter((l) => l.CarParkPosition?.PositionLat && l.CarParkPosition?.PositionLon)
    .map((l) => {
      const a = availMap.get(l.CarParkID)
      return {
        type: 'Feature' as const,
        geometry: {
          type: 'Point' as const,
          coordinates: [l.CarParkPosition.PositionLon, l.CarParkPosition.PositionLat],
        },
        properties: {
          id: l.CarParkID,
          name: l.CarParkName.Zh_tw,
          addr: l.Address ?? '',
          total: a?.TotalSpaces ?? l.TotalSpaces ?? 0,
          avail: a?.AvailableSpaces ?? -1,
        },
      }
    })
}

export async function GET() {
  try {
    const results = await Promise.allSettled([fetchCity('Taipei'), fetchCity('NewTaipei')])
    const features = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
    return NextResponse.json({ type: 'FeatureCollection', features })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
