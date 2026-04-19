import { tdxFetch } from '@/lib/tdx'
import { NextResponse } from 'next/server'

export const revalidate = 120

type News = {
  NewsID?: string
  Title?: string
  Description?: string
  NewsCategory?: number
  StartTime?: string
  EndTime?: string
  PublishTime?: string
}

async function safeFetch(city: string): Promise<News[]> {
  try {
    const data = await tdxFetch<{ Newses?: News[] } | News[]>(
      `/v2/Road/Traffic/Live/News/City/${city}?$top=200`,
      120_000
    )
    return Array.isArray(data) ? data : data.Newses ?? []
  } catch {
    return []
  }
}

export async function GET() {
  const [tpe, ntpe] = await Promise.all([safeFetch('Taipei'), safeFetch('NewTaipei')])
  const now = Date.now()
  const items = [...tpe.map((n) => ({ ...n, city: '台北' })), ...ntpe.map((n) => ({ ...n, city: '新北' }))]
    .filter((n) => {
      if (!n.EndTime) return true
      return new Date(n.EndTime).getTime() >= now - 86400_000
    })
    .sort((a, b) => (b.PublishTime ?? '').localeCompare(a.PublishTime ?? ''))
    .slice(0, 80)
  return NextResponse.json({ items })
}
