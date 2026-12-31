// Travel between cities, by the Open City Travel guidelines:
// https://github.com/mjspeck/open-city-travel/blob/main/TRAVEL.md
import list from "../city/cities.json" with { type: "json" };

/** Our own key in the list. */
const HERE = "open-seattle";

export interface City {
  key: string;
  name: string;
  city: string;
  region?: string;
  country: string;
  description: string;
  reads_at: boolean;
  arrivals: { kind: string; link: string }[];
}

export interface Destination {
  key: string;
  name: string;
  place: string;
  description: string;
  /** Where a visitor from here arrives. */
  href: string;
}

/** The cities one can fly to from here. Everything about them comes from the list. */
export function destinations(
  cities: readonly City[] = list.cities,
): Destination[] {
  return cities.flatMap((city) => {
    const arrival =
      city.arrivals.find(({ kind }) => kind === "airport") ?? city.arrivals[0];
    if (city.key === HERE || !arrival) return [];
    return {
      key: city.key,
      name: city.name,
      place: [city.city, city.region, city.country].filter(Boolean).join(", "),
      description: city.description,
      href: city.reads_at ? `${arrival.link}&from=${HERE}` : arrival.link,
    };
  });
}

/** The city a link says its visitor came from, if it is one of ours to go back to. */
export function wayBack(
  hash: string,
  cities: readonly Destination[],
): Destination | null {
  const from = /[#&]from=([^&]*)/.exec(hash)?.[1];
  return cities.find(({ key }) => key === from) ?? null;
}
