import { routeAgentRequest, type Schedule } from "agents";
import { AIChatAgent } from "@cloudflare/ai-chat";
import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  generateId,
  generateText,
  stepCountIs,
  streamText,
  type StreamTextOnFinishCallback,
  type ToolSet
} from "ai";
import { createWorkersAI } from "workers-ai-provider";

import { getSchedulePrompt } from "agents/schedule";
import { env } from "cloudflare:workers";

import { tools } from "./tools";
import { cleanupMessages } from "./utils";

// --- Model ----------------------------------------------------------

const workersai = createWorkersAI({ binding: env.AI });
const model = workersai("@cf/meta/llama-3-8b-instruct");

// --- Types ----------------------------------------------------------

type ToolDecision =
  | { name: string; arguments?: Record<string, unknown> }
  | { name: null; arguments?: Record<string, unknown> };

// --- Helpers --------------------------------------------------------

function lastUserText(messages: any[]): string {
  const lastUser = [...messages].reverse().find((m) => m?.role === "user");
  const textPart = lastUser?.parts?.find?.((p: any) => p?.type === "text");
  return String(textPart?.text ?? "").trim();
}

function safeJsonParse<T>(s: string): T | null {
  try {
    return JSON.parse(s) as T;
  } catch {
    return null;
  }
}

async function decideTool(
  allTools: Record<string, any>,
  userText: string
): Promise<ToolDecision> {
  const toolNames = Object.keys(allTools);

  const routerSystem = `You are a strict tool router.
Return ONLY valid JSON.

Allowed tools: ${toolNames.join(", ")}

Available Tools & Schemas:
- **Calendar/Agenda**:
  - To schedule/add: {"name":"addCalendarEvent", "arguments": {"title":"...", "start":"ISO_STRING", "end":"ISO_STRING"}}
    - IMPORTANT: Calculate exact ISO strings for relative times like "Monday at 10am" based on Current Date. Assume 1 hour duration if not specified.
  - To check/list: {"name":"getCalendarEvents", "arguments": {"startDate": "...", "endDate": "..."}}
  - To obtain schedule: {"name":"requestScheduleReport", "arguments": {"view": "day|week|month", "date": "..."}}
- getLocalTime(location: string)
- getWeatherInformation(city: string)
- scheduleTask(...)
- getScheduledTasks()
- cancelScheduledTask(...)
- getWikipediaSummary(topic: string) -> Use for "Who is...", "What is...", "History of..."
- getCryptoPrice(coinId: string) -> Use lowercase ids (e.g., 'bitcoin'). Use for "price of X".
- getNpmPackageInfo(packageName: string) -> Use for "npm version of X", "what is package X"

Routing rules:
- Time/Weather: assume "right now".
- Scheduling:
    - To create: {"name":"scheduleTask","arguments":{"when":{"type":"delayed","delayInSeconds":<number>},"description":"<task>"}}
    - To list: {"name":"getScheduledTasks","arguments":{}}
    - To cancel: {"name":"cancelScheduledTask","arguments":{"taskId":"<id>"}}
    - If user asks about a famous person, event, or concept, use getWikipediaSummary.
- If user asks about code libraries/packages, use getNpmPackageInfo.
- If user asks for crypto prices, use getCryptoPrice.
For time/weather: assume "right now". Never ask follow-up questions.`;

  const decisionText = await generateText({
    model,
    system: routerSystem,
    prompt: userText
  });

  const parsed = safeJsonParse<ToolDecision>(decisionText.text.trim());

  // Normalize / validate
  if (!parsed) return { name: null, arguments: {} };
  if (parsed.name !== null && typeof parsed.name !== "string") {
    return { name: null, arguments: {} };
  }
  if (parsed.name && !allTools[parsed.name]) {
    return { name: null, arguments: {} };
  }

  return { name: parsed.name, arguments: parsed.arguments ?? {} };
}

async function runTool(
  allTools: Record<string, any>,
  decision: ToolDecision
): Promise<{ toolName: string; toolArgs: any; toolOutput: any } | null> {
  if (!decision.name) return null;

  const tool = allTools[decision.name];
  const toolArgs = decision.arguments ?? {};
  const toolOutput = await tool.execute(toolArgs);

  return { toolName: decision.name, toolArgs, toolOutput };
}

function buildAssistantSystem(toolOutput: unknown): string {
  return `You are a helpful AI assistant with access to real-time tools.

${getSchedulePrompt({ date: new Date() })}

IMPORTANT:
- A tool may already have been executed.
- Answer the user naturally.
- DO NOT mention tools, "tool result", or that you used a tool.
- DO NOT output JSON.
- Use the provided data to answer.

Data:
${toolOutput !== undefined ? JSON.stringify(toolOutput) : "No tool used."}
`;
}

// --- Agent ----------------------------------------------------------

export class Chat extends AIChatAgent<Env> {
  async onChatMessage(
    onFinish: StreamTextOnFinishCallback<ToolSet>,
    options?: { abortSignal?: AbortSignal }
  ) {
    const allTools = { ...tools };

    console.log("[SERVER] Tools available:", Object.keys(allTools));

    const stream = createUIMessageStream({
      execute: async ({ writer }) => {
        const cleanedMessages = cleanupMessages(this.messages);
        const userText = lastUserText(cleanedMessages);

        const decision = await decideTool(allTools, userText);
        console.log("[SERVER] Tool decision:", decision);

        let toolOutput: unknown = undefined;

        try {
          const toolRun = await runTool(allTools, decision);
          if (toolRun) {
            console.log(`[SERVER] Executed tool ${toolRun.toolName}`, toolRun.toolArgs);
            toolOutput = toolRun.toolOutput;
          }
        } catch (e: any) {
          console.log("[SERVER] ❌ Tool execution failed:", e?.message ?? e);
        }

        const result = streamText({
          model,
          system: buildAssistantSystem(toolOutput),
          messages: await convertToModelMessages(cleanedMessages),
          onFinish: onFinish as unknown as StreamTextOnFinishCallback<ToolSet>,
          stopWhen: stepCountIs(10),
          abortSignal: options?.abortSignal
        });

        await writer.merge(result.toUIMessageStream());
      }
    });

    return createUIMessageStreamResponse({ stream });
  }

  async executeTask(description: string, _task: Schedule<string>) {
    await this.saveMessages([
      ...this.messages,
      {
        id: generateId(),
        role: "user",
        parts: [{ type: "text", text: `SYSTEM_NOTIFICATION: ${description}` }],
        metadata: {
          createdAt: new Date(),
          isScheduledTask: true
        }
      }
    ]);
  }
}

// --- Worker entry ---------------------------------------------------

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext) {
    const url = new URL(request.url);

    if (url.pathname === "/__ai_test") {
      const r = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
        messages: [{ role: "user", content: "Say hello in one sentence." }]
      });
      return new Response(JSON.stringify(r), {
        headers: { "Content-Type": "application/json" }
      });
    }

    return (
      (await routeAgentRequest(request, env)) ||
      new Response("Not found", { status: 404 })
    );
  }
} satisfies ExportedHandler<Env>;
