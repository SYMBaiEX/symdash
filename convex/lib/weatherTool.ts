import { tool } from "ai";
import { z } from "zod";

/**
 * A self-contained weather tool for the agent runtime. Uses Open-Meteo (free,
 * no API key): geocode the place, then fetch current conditions. Returned as a
 * shared `tool()` so both company agents (agentTools) and Jenni can use it.
 */

const WMO: Record<number, string> = {
  0: "clear sky",
  1: "mainly clear",
  2: "partly cloudy",
  3: "overcast",
  45: "fog",
  48: "rime fog",
  51: "light drizzle",
  53: "drizzle",
  55: "dense drizzle",
  56: "freezing drizzle",
  57: "freezing drizzle",
  61: "light rain",
  63: "rain",
  65: "heavy rain",
  66: "freezing rain",
  67: "freezing rain",
  71: "light snow",
  73: "snow",
  75: "heavy snow",
  77: "snow grains",
  80: "light showers",
  81: "showers",
  82: "violent showers",
  85: "snow showers",
  86: "heavy snow showers",
  95: "thunderstorm",
  96: "thunderstorm with hail",
  99: "thunderstorm with heavy hail",
};

function describe(code: unknown): string {
  return WMO[Number(code)] ?? "unknown conditions";
}

export const weatherTool = tool({
  description:
    "Get the CURRENT weather for a place. Use whenever the user asks about weather, temperature, or conditions somewhere.",
  inputSchema: z.object({
    location: z
      .string()
      .describe("City or place, e.g. 'Austin, TX', 'Tokyo', 'Paris, France'"),
    units: z
      .enum(["fahrenheit", "celsius"])
      .nullish()
      .describe("Temperature units; defaults to fahrenheit"),
  }),
  execute: async ({ location, units }) => {
    try {
      const tempUnit = units === "celsius" ? "celsius" : "fahrenheit";
      const windUnit = tempUnit === "celsius" ? "kmh" : "mph";

      const geoRes = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
          location,
        )}&count=1&language=en&format=json`,
      );
      if (!geoRes.ok) return { error: "Couldn't look up that location." };
      const geo = (await geoRes.json()) as {
        results?: Array<{
          latitude: number;
          longitude: number;
          name: string;
          admin1?: string;
          country?: string;
        }>;
      };
      const place = geo.results?.[0];
      if (!place) return { error: `No place found for "${location}".` };

      const fcRes = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
          `&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code` +
          `&temperature_unit=${tempUnit}&wind_speed_unit=${windUnit}`,
      );
      if (!fcRes.ok) return { error: "Couldn't fetch the forecast." };
      const data = (await fcRes.json()) as {
        current?: {
          temperature_2m: number;
          apparent_temperature: number;
          relative_humidity_2m: number;
          wind_speed_10m: number;
          weather_code: number;
        };
      };
      const cur = data.current;
      if (!cur) return { error: "No current weather available." };

      const tUnit = tempUnit === "celsius" ? "°C" : "°F";
      const wUnit = windUnit === "kmh" ? "km/h" : "mph";
      return {
        location: [place.name, place.admin1, place.country]
          .filter(Boolean)
          .join(", "),
        conditions: describe(cur.weather_code),
        temperature: `${Math.round(cur.temperature_2m)}${tUnit}`,
        feelsLike: `${Math.round(cur.apparent_temperature)}${tUnit}`,
        humidity: `${cur.relative_humidity_2m}%`,
        wind: `${Math.round(cur.wind_speed_10m)} ${wUnit}`,
      };
    } catch (err) {
      return {
        error: err instanceof Error ? err.message : "Weather lookup failed.",
      };
    }
  },
});
