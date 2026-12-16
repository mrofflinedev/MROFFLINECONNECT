import axios from 'axios';

const weatherCodes = {
  0: 'clear sky',
  1: 'mainly clear',
  2: 'partly cloudy',
  3: 'overcast',
  45: 'fog',
  48: 'depositing rime fog',
  51: 'light drizzle',
  53: 'moderate drizzle',
  55: 'dense drizzle',
  61: 'light rain',
  63: 'moderate rain',
  65: 'heavy rain',
  71: 'light snow',
  73: 'moderate snow',
  75: 'heavy snow',
  80: 'rain showers',
  81: 'moderate rain showers',
  82: 'violent rain showers',
  95: 'thunderstorm'
};

export async function getWeather(city) {
  if (city.length > 100) throw new Error('City name must be 100 characters or fewer.');
  const { data: locations } = await axios.get('https://geocoding-api.open-meteo.com/v1/search', {
    params: { name: city, count: 1, language: 'en', format: 'json' },
    timeout: 12000
  });
  const location = locations.results?.[0];
  if (!location) throw new Error(`I couldn't find "${city}". Check the spelling and try again.`);

  const { data } = await axios.get('https://api.open-meteo.com/v1/forecast', {
    params: {
      latitude: location.latitude,
      longitude: location.longitude,
      current: 'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m',
      temperature_unit: 'celsius',
      wind_speed_unit: 'kmh'
    },
    timeout: 12000
  });
  const current = data.current;
  return `Weather for *${location.name}${location.country ? `, ${location.country}` : ''}*\n`
    + `Condition: ${weatherCodes[current.weather_code] || 'unknown'}\n`
    + `Temperature: ${current.temperature_2m}°C (feels like ${current.apparent_temperature}°C)\n`
    + `Humidity: ${current.relative_humidity_2m}%\nWind: ${current.wind_speed_10m} km/h`;
}
