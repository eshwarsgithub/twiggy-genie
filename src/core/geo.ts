/** Average position of each city's restaurants, used when a user gives only a city. */
export const CITY_CENTRES = {
  Bengaluru: { lat: 12.96801, lng: 77.5871 },
  Mumbai: { lat: 19.05897, lng: 72.87822 },
  Delhi: { lat: 28.62248, lng: 77.21457 },
  Hyderabad: { lat: 17.38923, lng: 78.48036 },
  Chennai: { lat: 13.06893, lng: 80.27467 },
  Pune: { lat: 18.51159, lng: 73.87447 },
} as const;
export type City = keyof typeof CITY_CENTRES;

const CITY_ALIASES: Record<string, City> = {
  bangalore: "Bengaluru", bombay: "Mumbai", "new delhi": "Delhi", madras: "Chennai", poona: "Pune",
};

export function parseCity(value: string): City | null {
  const key = value.trim().toLowerCase();
  return (Object.keys(CITY_CENTRES) as City[]).find((c) => c.toLowerCase() === key) ?? CITY_ALIASES[key] ?? null;
}

type Point = { lat: number; lng: number };

/** Straight-line distance over the Earth's surface (haversine formula). */
export function distanceKm(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const RIDER_SPEED_KMH = 25;

/** ETA = prep time + travel time, rounded up so we never promise too early. */
export function etaMinutes(prepMinutes: number, from: Point, to: Point): number {
  return Math.ceil(prepMinutes + (distanceKm(from, to) / RIDER_SPEED_KMH) * 60);
}
