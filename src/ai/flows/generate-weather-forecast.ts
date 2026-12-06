'use server';
/**
 * @fileOverview 3-day weather forecast from Open-Meteo (https://open-meteo.com).
 *
 * Real forecast data: free, no API key, no AI involved. (Previously an LLM was
 * asked to "provide a forecast", which meant the numbers were invented.)
 */

import type { WeatherForecast } from '@/ai/types';

const DAY_LABELS = ['Today', 'Tomorrow', 'Next Day'] as const;

/** Maps WMO weather codes (used by Open-Meteo) to the app's four conditions. */
function toCondition(code: number): {
  condition: WeatherForecast['condition'];
  description: string;
} {
  if (code === 0) return { condition: 'sunny', description: 'Clear sky' };
  if (code === 1) return { condition: 'sunny', description: 'Mainly clear' };
  if (code === 2) return { condition: 'partly-cloudy', description: 'Partly cloudy' };
  if (code === 3) return { condition: 'cloudy', description: 'Overcast' };
  if (code === 45 || code === 48) return { condition: 'cloudy', description: 'Fog' };
  if (code >= 51 && code <= 57) return { condition: 'rainy', description: 'Drizzle' };
  if (code >= 61 && code <= 67) return { condition: 'rainy', description: 'Rain' };
  if (code >= 80 && code <= 82) return { condition: 'rainy', description: 'Rain showers' };
  if (code >= 95) return { condition: 'rainy', description: 'Thunderstorm' };
  return { condition: 'cloudy', description: 'Cloudy' };
}

const UNAVAILABLE: WeatherForecast[] = DAY_LABELS.map((day) => ({
  day,
  description: 'Unavailable',
  temp: '--°C',
  condition: 'cloudy',
}));

export async function generateWeatherForecast(
  lat: number,
  lon: number
): Promise<WeatherForecast[]> {
  const url =
    'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}` +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min' +
    '&timezone=auto&forecast_days=3';

  try {
    // Cache for 30 minutes: the forecast doesn't change faster than that.
    const response = await fetch(url, { next: { revalidate: 1800 } });
    if (!response.ok) {
      throw new Error(`Open-Meteo responded ${response.status}`);
    }

    const data = await response.json();
    const codes: number[] = data?.daily?.weather_code ?? [];
    const maxTemps: number[] = data?.daily?.temperature_2m_max ?? [];
    const minTemps: number[] = data?.daily?.temperature_2m_min ?? [];

    if (codes.length < DAY_LABELS.length) {
      throw new Error('Open-Meteo returned an incomplete forecast');
    }

    return DAY_LABELS.map((day, i) => ({
      day,
      ...toCondition(codes[i]),
      temp: `${Math.round(maxTemps[i])}°C / ${Math.round(minTemps[i])}°C`,
    }));
  } catch (error) {
    console.error('Weather Forecast Error:', error);
    return UNAVAILABLE;
  }
}
