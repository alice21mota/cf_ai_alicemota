# 🤖 Chat Agent Starter Kit

![npm i agents command](./npm-agents-banner.svg)

<a href="https://deploy.workers.cloudflare.com/?url=https://github.com/cloudflare/agents-starter"><img src="https://deploy.workers.cloudflare.com/button" alt="Deploy to Cloudflare"/></a>

This project is a full-stack AI Chat Agent built using **Cloudflare Workers**, **Cloudflare Workers AI**, and the **Vercel AI SDK**.
The agent uses a "Router-Executor" architecture where a dedicated decision step determines which tool to use before generating a natural language response. It features persistence, real-time streaming, and a suite of practical tools.

### Core Capabilities
* **Model:** Powered by `@cf/meta/llama-3-8b-instruct`.
* **Streaming:** Real-time text generation with UI updates.
* **Tool Routing:** Custom logic to strictly validate and route user requests to specific tools.
* **Theme Support:** Built-in Dark and Light mode.

### Implemented Tools
The agent is equipped with the following tools (defined in `tools.ts`):
* ** Calendar & Scheduling:**
    * `addCalendarEvent`: Add events with ISO time handling.
    * `requestScheduleReport`: View appointments by day, week, or month.
    * `scheduleTask`: Schedule delayed or CRON-based tasks via the Agent API.
* ** Location & Time:**
    * `getWeatherInformation`: Real-time weather data via Open-Meteo.
    * `getLocalTime`: Precise local time calculation including timezones and UTC offsets.
* ** Knowledge & Data:**
    * `getWikipediaSummary`: Fetches summaries for people, events, and topics.
    * `getCryptoPrice`: Real-time cryptocurrency pricing (USD/EUR) via CoinGecko.
    * `getNpmPackageInfo`: Fetches latest version and metadata for NPM packages.

## Tech Stack

* **Frontend:** React, Tailwind CSS, Lucide/Phosphor Icons.
* **Backend:** Cloudflare Workers (TypeScript).
* **AI Engine:** Cloudflare Workers AI (Llama 3).
* **Orchestration:** Vercel AI SDK Core (`ai`).

## Prerequisites

- Cloudflare account


## ⚡ How to Run

1.  **Install Dependencies:**
    ```bash
    npm install
    ```

2.  **Configure Wrangler:**
    Ensure you have a `wrangler.toml` file configured with your Cloudflare account details and AI binding.

3.  **Run Locally:**
    ```bash
    npm run dev
    ```

4.  **Deploy:**
    ```bash
    npm run deploy
    ```

## Project Structure

```
├── src/
│   ├── app.tsx        # Chat UI implementation
│   ├── server.ts      # Chat agent logic
│   ├── tools.ts       # Tool definitions
│   ├── utils.ts       # Helper functions
│   └── styles.css     # UI styling
```

## Learn More

- [`agents`](https://github.com/cloudflare/agents/blob/main/packages/agents/README.md)
- [Cloudflare Agents Documentation](https://developers.cloudflare.com/agents/)
- [Cloudflare Workers Documentation](https://developers.cloudflare.com/workers/)

## License

MIT
