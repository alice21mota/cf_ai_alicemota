import { tool, type ToolSet } from "ai";
import { z } from "zod/v3";
import type { Chat } from "./server";
import { getCurrentAgent } from "agents";
import { scheduleSchema } from "agents/schedule";

const generateId = () => Math.random().toString(36).substring(7);

const mockCalendar: {
  id: string;
  title: string;
  start: string;
  end: string;
  description?: string;
}[] = [];

/**
 * Open-Meteo helpers
 */
async function geocodeCity(city: string) {
  const url =
    "https://geocoding-api.open-meteo.com/v1/search?name=" +
    encodeURIComponent(city) +
    "&count=1&language=en&format=json";

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Geocoding failed (${res.status})`);
  const data: any = await res.json();

  const first = data?.results?.[0];
  if (!first) throw new Error(`City not found: ${city}`);

  return {
    name: first.name as string,
    country: first.country as string,
    latitude: first.latitude as number,
    longitude: first.longitude as number,
    timezone: first.timezone as string
  };
}

async function getCurrentWeather(lat: number, lon: number, timezone: string) {
  const url =
    "https://api.open-meteo.com/v1/forecast?latitude=" +
    lat +
    "&longitude=" +
    lon +
    "&current=temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code" +
    "&timezone=" +
    encodeURIComponent(timezone);

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Weather fetch failed (${res.status})`);
  return (await res.json()) as any;
}

const getWeatherInformation = tool({
  description:
    "Get the current weather RIGHT NOW in a given city (no date/time needed).",
  inputSchema: z.object({ city: z.string() }),
  execute: async ({ city }) => {
    console.log(`[SERVER] Executing getWeatherInformation for: ${city}`);

    const geo = await geocodeCity(city);
    const wx = await getCurrentWeather(
      geo.latitude,
      geo.longitude,
      geo.timezone
    );

    const cur = wx?.current;
    if (!cur) return `Couldn't read current weather for ${geo.name}.`;

    return {
      location: `${geo.name}, ${geo.country}`,
      temperatureC: cur.temperature_2m,
      feelsLikeC: cur.apparent_temperature,
      humidityPct: cur.relative_humidity_2m,
      windKmh: cur.wind_speed_10m,
      weatherCode: cur.weather_code,
      time: cur.time,
      timezone: geo.timezone
    };
  }
});

const getLocalTime = tool({
  description:
    "Get the current local time for a specified location/city/country.",
  inputSchema: z.object({ location: z.string() }),
  execute: async ({ location }) => {
    console.log(`[SERVER] 🛠️ Executing getLocalTime for: ${location}`);

    // Geocode -> lat/lon + timezone
    const geoUrl =
      "https://geocoding-api.open-meteo.com/v1/search?name=" +
      encodeURIComponent(location) +
      "&count=5&language=en&format=json";

    const geoRes = await fetch(geoUrl);
    if (!geoRes.ok) throw new Error(`Geocoding failed (${geoRes.status})`);
    const geo: any = await geoRes.json();

    const results: any[] = geo?.results ?? [];
    if (!results.length) return `I couldn't find "${location}".`;

    const r = results.find((x) => x.country_code === "PT") ?? results[0];

    const tz = r.timezone as string;
    const lat = r.latitude as number;
    const lon = r.longitude as number;

    // Ask Open-Meteo for utc_offset_seconds for that timezone
    const metaUrl =
      "https://api.open-meteo.com/v1/forecast?latitude=" +
      lat +
      "&longitude=" +
      lon +
      "&current=temperature_2m" +
      "&timezone=" +
      encodeURIComponent(tz);

    const metaRes = await fetch(metaUrl);
    if (!metaRes.ok)
      throw new Error(`Time meta fetch failed (${metaRes.status})`);
    const meta: any = await metaRes.json();

    const offsetSec = Number(meta?.utc_offset_seconds ?? 0);
    const tzAbbr = meta?.timezone_abbreviation;

    const nowUtcMs = Date.now();
    const localMs = nowUtcMs + offsetSec * 1000;

    const iso = new Date(localMs).toISOString(); 
    const localTime = iso.replace("T", " ").replace("Z", ""); 
    const localTimeHHMMSS = localTime.slice(0, 19); 

    console.log(
      `[SERVER] Local time in ${r.name} computed: ${localTimeHHMMSS} (${tz}, offset ${offsetSec}s)`
    );

    return {
      location: `${r.name}, ${r.country}`,
      timezone: tz,
      timezoneAbbreviation: tzAbbr,
      utcOffsetSeconds: offsetSec,
      localTime: localTimeHHMMSS
    };
  }
});

const scheduleTask = tool({
  description: "Schedule a task to be executed later.",
  inputSchema: scheduleSchema,
  execute: async ({ when, description }) => {
    const { agent } = getCurrentAgent<Chat>();

    function throwError(msg: string): string {
      throw new Error(msg);
    }
    if (when.type === "no-schedule") return "Not a valid schedule input";

    const input =
      when.type === "scheduled"
        ? when.date
        : when.type === "delayed"
          ? when.delayInSeconds
          : when.type === "cron"
            ? when.cron
            : throwError("not a valid schedule input");

    try {
      agent!.schedule(input!, "executeTask", description);
    } catch (error) {
      console.error("error scheduling task", error);
      return `Error scheduling task: ${error}`;
    }
    console.log(`[SERVER] Task scheduled: ${description} at ${input}`);
    return `Task scheduled (${when.type}): ${input}`;
  }
});

const getScheduledTasks = tool({
  description: "List all tasks that have been scheduled.",
  inputSchema: z.object({}),
  execute: async () => {
    const { agent } = getCurrentAgent<Chat>();
    const tasks = agent!.getSchedules();
    return tasks?.length ? tasks : "No scheduled tasks found.";
  }
});

const cancelScheduledTask = tool({
  description: "Cancel a scheduled task using its ID.",
  inputSchema: z.object({ taskId: z.string() }),
  execute: async ({ taskId }) => {
    const { agent } = getCurrentAgent<Chat>();
    await agent!.cancelSchedule(taskId);
    return `Task ${taskId} canceled.`;
  }
});

const getWikipediaSummary = tool({
  description: "Get a summary of a topic, person, or event from Wikipedia.",
  inputSchema: z.object({ topic: z.string() }),
  execute: async ({ topic }) => {
    console.log(`[SERVER] Searching Wikipedia for: ${topic}`);

    try {
      // search for the correct page title
      const searchUrl = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(topic)}&limit=1&namespace=0&format=json`;

      const searchRes = await fetch(searchUrl, {
        headers: {
          "User-Agent": "Cloudflare-Worker-Agent/1.0 (contact@example.com)"
        }
      });

      const searchData: any = await searchRes.json();
      // Opensearch returns [query, [titles], [descriptions], [urls]]
      const bestTitle = searchData[1]?.[0];

      if (!bestTitle) {
        return `I couldn't find any Wikipedia page matching "${topic}".`;
      }

      console.log(`[SERVER] Resolved "${topic}" to page: "${bestTitle}"`);

      // fetch the summary for the correct title
      const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(bestTitle)}`;

      const res = await fetch(summaryUrl, {
        headers: {
          "User-Agent": "Cloudflare-Worker-Agent/1.0 (contact@example.com)"
        }
      });

      if (res.status === 404)
        return `Wikipedia page not found for "${bestTitle}".`;
      if (!res.ok) return `Wikipedia API error ${res.status}`;

      const data: any = await res.json();

      if (data.type === "disambiguation") {
        return `The topic "${bestTitle}" is ambiguous. Please be more specific.`;
      }

      console.log(`[SERVER] Wikipedia found: ${data.title}`);

      return {
        title: data.title,
        extract: data.extract,
        description: data.description,
        url: data.content_urls?.desktop?.page
      };
    } catch (e: any) {
      return `Failed to fetch Wikipedia summary: ${e.message}`;
    }
  }
});

const getCryptoPrice = tool({
  description:
    "Get the current price of a cryptocurrency.",
  inputSchema: z.object({
    coinId: z.string().describe("The ID of the coin")
  }),
  execute: async ({ coinId }) => {
    console.log(`[SERVER] getCryptoPrice called with: ${coinId}`);

    const map: Record<string, string> = {
      btc: "bitcoin",
      eth: "ethereum",
      sol: "solana",
      doge: "dogecoin",
      dot: "polkadot",
      ada: "cardano",
      xrp: "ripple"
    };

    const id = map[coinId.toLowerCase()] || coinId.toLowerCase();

    const url = `https://api.coingecko.com/api/v3/simple/price?ids=${id}&vs_currencies=usd,eur&include_24hr_change=true`;

    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": "Cloudflare-Worker-Agent/1.0"
        }
      });

      if (res.status === 429)
        return "Error: Rate limit exceeded. Try again later.";
      if (!res.ok) return `Error: API returned status ${res.status}.`;

      const data: any = await res.json();

      if (!data[id]) {
        return `Could not find price for "${id}".`;
      }

      const usd = data[id].usd;
      const eur = data[id].eur;
      const change = data[id].usd_24h_change;

      console.log(`[SERVER] Price found: $${usd}`);

      return {
        coin: id.toUpperCase(),
        price_usd: `$${usd}`,
        price_eur: `€${eur}`,
        change_24h: change ? `${change.toFixed(2)}%` : "N/A",
        status: "success"
      };
    } catch (e: any) {
      console.error("[SERVER] Crypto Tool Exception:", e);
      return `Error fetching crypto price: ${e.message}`;
    }
  }
});

const getNpmPackageInfo = tool({
  description: "Get info about an NPM package.",
  inputSchema: z.object({ packageName: z.string() }),
  execute: async ({ packageName }) => {
    const url = `https://registry.npmjs.org/${packageName}/latest`;

    try {
      const res = await fetch(url);
      if (res.status === 404)
        return `Package "${packageName}" not found on NPM.`;
      const data: any = await res.json();
      console.log(
        `[SERVER] Fetched NPM info for ${packageName}: version ${data.version}`
      );

      return {
        name: data.name,
        version: data.version,
        description: data.description,
        license: data.license,
        homepage: data.homepage
      };
    } catch (e) {
      return `Error fetching NPM data: ${e}`;
    }
  }
});

const addCalendarEvent = tool({
  description: "Add a new event to the calendar.",
  inputSchema: z.object({
    title: z.string().describe("Title of the event"),
    start: z
      .string()
      .describe("Start time in ISO format (YYYY-MM-DDTHH:mm:ss)"),
    end: z.string().describe("End time in ISO format"),
    description: z.string().optional().describe("Optional description")
  }),
  execute: async ({ title, start, end, description }) => {
    console.log(`[SERVER] Adding event: ${title} @ ${start}`);

    const event = {
      id: generateId(),
      title,
      start,
      end,
      description
    };

    mockCalendar.push(event);

    // Sort 
    mockCalendar.sort(
      (a, b) => new Date(a.start).getTime() - new Date(b.start).getTime()
    );

    return {
      message: "Event added successfully.",
      event
    };
  }
});

const requestScheduleReport = tool({
  description:
    "Fetch a list of scheduled appointments for a specific date range to show the user.",
  inputSchema: z.object({
    view: z
      .enum(["day", "week", "month"])
      .describe("The view type (day, week, month)"),
    date: z.string().describe("The reference date for the report")
  }),
  execute: async ({ view, date }) => {
    console.log(`[SERVER] Fetching schedule data for: ${view} of ${date}`);

    const refDate = new Date(date);
    let start = new Date(refDate);
    let end = new Date(refDate);

    // Calculate date ranges
    if (view === "week") {
      const day = start.getDay();
      const diff = start.getDate() - day + (day === 0 ? -6 : 1);
      start.setDate(diff);
      end.setDate(start.getDate() + 6);
    } else if (view === "month") {
      start = new Date(refDate.getFullYear(), refDate.getMonth(), 1);
      end = new Date(refDate.getFullYear(), refDate.getMonth() + 1, 0);
    } else {
      start.setHours(0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);
    }

    const events = mockCalendar.filter((e) => {
      const eStart = new Date(e.start);
      return eStart >= start && eStart <= end;
    });

    if (events.length === 0) {
      return { 
        message: "No appointments found for this period.",
        period: `${start.toLocaleDateString()} - ${end.toLocaleDateString()}`
      };
    }

    // Return a clean list of appointments
    return {
      period: `${start.toLocaleDateString()} - ${end.toLocaleDateString()}`,
      appointments: events.map((e) => ({
        date: new Date(e.start).toLocaleDateString(),
        time: new Date(e.start).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit"
        }),
        title: e.title,
        details: e.description || "No description provided"
      }))
    };
  }
});


export const tools = {
  getWeatherInformation,
  getLocalTime,
  scheduleTask,
  getScheduledTasks,
  cancelScheduledTask,
  getWikipediaSummary,
  getCryptoPrice,
  getNpmPackageInfo,
  addCalendarEvent,
  requestScheduleReport
} satisfies ToolSet;

// Empty executions export
export const executions = {};
