# AI Agent Prompt Engineering & Routing Logic

## Design Philosophy
The agent uses a **Two-Step Execution Pattern**:
1.  **The Router**: A high-precision prompt that forces the LLM to output ONLY JSON to select a tool.
2.  **The Assistant**: A conversational prompt that consumes the tool output and provides a natural language response.

## 1. Tool Routing System Prompt
The router is instructed to be a "strict tool router" to minimize hallucinations.

**Key constraints provided:**
- Return ONLY valid JSON.
- Calculate exact ISO strings for relative times (e.g., "next Monday").
- Assume "right now" for time and weather queries.
- Mapping specific intent to tools (e.g., "Who is..." -> Wikipedia).

## 2. Assistant System Prompt
Once a tool result is obtained, the following context is injected:

```text
You are a helpful AI assistant with access to real-time tools.
[Dynamic Schedule Context]

IMPORTANT:
- Answer the user naturally.
- DO NOT mention tools, "tool result", or that you used a tool.
- DO NOT output JSON.
- Use the provided data to answer.