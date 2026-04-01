export type LatLng = { lat: number; lng: number }

export type NearbyPlace = {
  id: string
  kind: 'police' | 'legal_aid' | 'advocate'
  name: string
  address?: string
  distanceKm?: number
  mapsUrl: string
  verified?: boolean
}

export function mapsSearchUrl(query: string, at?: LatLng) {
  const q = encodeURIComponent(query)
  if (!at) return `https://www.google.com/maps/search/?api=1&query=${q}`
  return `https://www.google.com/maps/search/?api=1&query=${q}&query_place_id=&center=${at.lat},${at.lng}`
}

export async function getBrowserLocation(timeoutMs = 9000): Promise<LatLng> {
  if (!('geolocation' in navigator)) throw new Error('Geolocation not supported')
  return await new Promise<LatLng>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('Location timed out')), timeoutMs)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        window.clearTimeout(timer)
        resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude })
      },
      (err) => {
        window.clearTimeout(timer)
        reject(new Error(err.message || 'Location permission denied'))
      },
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: timeoutMs },
    )
  })
}

export async function reverseGeocodeNominatim(at: LatLng) {
  const url = new URL('https://nominatim.openstreetmap.org/reverse')
  url.searchParams.set('format', 'jsonv2')
  url.searchParams.set('lat', String(at.lat))
  url.searchParams.set('lon', String(at.lng))
  const res = await fetch(url.toString(), {
    headers: {
      'Accept': 'application/json',
    },
  })
  if (!res.ok) throw new Error('Reverse geocoding failed')
  const data: any = await res.json()
  return {
    displayName: String(data.display_name || ''),
    city:
      data.address?.city ||
      data.address?.town ||
      data.address?.village ||
      data.address?.suburb ||
      '',
    state: data.address?.state || '',
    postcode: data.address?.postcode || '',
  }
}

function haversineKm(a: LatLng, b: LatLng) {
  const R = 6371
  const dLat = ((b.lat - a.lat) * Math.PI) / 180
  const dLon = ((b.lng - a.lng) * Math.PI) / 180
  const lat1 = (a.lat * Math.PI) / 180
  const lat2 = (b.lat * Math.PI) / 180
  const x =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(x))
}

export async function fetchNearbyOverpass(at: LatLng) {
  const query = `
[out:json][timeout:10];
(
  node(around:4000,${at.lat},${at.lng})["amenity"="police"];
  node(around:5000,${at.lat},${at.lng})["office"="lawyer"];
  node(around:6000,${at.lat},${at.lng})["amenity"="social_facility"]["social_facility"="legal_aid"];
);
out body;
`
  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: query,
  })
  if (!res.ok) throw new Error('Nearby search failed')
  const data: any = await res.json()
  const elements: any[] = Array.isArray(data.elements) ? data.elements : []

  const places: NearbyPlace[] = elements
    .filter((e) => typeof e.lat === 'number' && typeof e.lon === 'number')
    .slice(0, 12)
    .map((e) => {
      const tags = e.tags || {}
      const kind: NearbyPlace['kind'] =
        tags.amenity === 'police' ? 'police' : tags.social_facility === 'legal_aid' ? 'legal_aid' : 'advocate'
      const name = tags.name || (kind === 'police' ? 'Police Station' : kind === 'legal_aid' ? 'Legal Aid Centre' : 'Advocate')
      const pos = { lat: e.lat, lng: e.lon }
      return {
        id: String(e.id),
        kind,
        name: String(name),
        address: tags['addr:full'] || tags['addr:street'] || tags['addr:city'] || '',
        distanceKm: Math.round(haversineKm(at, pos) * 10) / 10,
        mapsUrl: mapsSearchUrl(String(name), pos),
        verified: kind === 'advocate' ? false : true,
      }
    })

  return places.sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999))
}

export function fallbackNearby(at?: LatLng): NearbyPlace[] {
  return [
    {
      id: 'police-1',
      kind: 'police',
      name: 'Nearest Police Station',
      address: 'Auto-suggested from your location (demo fallback)',
      mapsUrl: mapsSearchUrl('Police Station near me', at),
      verified: true,
    },
    {
      id: 'aid-1',
      kind: 'legal_aid',
      name: 'District Legal Services Authority (DLSA)',
      address: 'Legal aid centre near you (demo fallback)',
      mapsUrl: mapsSearchUrl('Legal Aid Centre near me', at),
      verified: true,
    },
    {
      id: 'adv-1',
      kind: 'advocate',
      name: 'Verified Advocate (demo)',
      address: 'Prototype directory entry (demo)',
      mapsUrl: mapsSearchUrl('Advocate near me', at),
      verified: true,
    },
  ]
}

