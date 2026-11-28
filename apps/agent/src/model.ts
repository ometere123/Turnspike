import OpenAI from "openai";
import type { FunctionTool, ResponseInput, ResponseCreateParamsNonStreaming } from "openai/resources/responses/responses";
import { type State, type Usage } from "./state";

export const prices = {
  "gpt-6-luna": { input: 125n, output: 500n, effort: "none" },
  "gpt-5-nano-2025-08-07": { input: 50n, output: 400n, effort: "minimal" },
  "gpt-5.4-nano-2026-03-17": { input: 200n, output: 1250n, effort: "none" },
} as const; // nanodollars per token, including Luna's higher cache-write input rate
export type ModelId = keyof typeof prices;
export const DEFAULT_MODEL: ModelId = "gpt-6-luna";
export function modelId(value: string): ModelId {
  if (!Object.hasOwn(prices, value)) throw new Error("unpriced_model");
  return value as ModelId;
}
export function cost(model: ModelId, input: number, output: number) {
  const price = prices[model];
  return Number((BigInt(input)*price.input + BigInt(output)*price.output + 999n)/1000n);
}
export type Turn = { calls: { id: string; name: string; arguments: string }[]; text: string; usage: Usage; model: string };
export type Model = (request: ResponseCreateParamsNonStreaming, signal: AbortSignal) => Promise<Turn>;
const liveModels = new WeakSet<Model>();

export function openAI(key: string, client = new OpenAI({ apiKey: key, baseURL: "https://api.openai.com/v1", maxRetries: 0, timeout: 30_000, logLevel: "off" })) : Model {
  const call: Model = async (request, signal) => {
    try {
      const r = await client.responses.create(request, { signal, maxRetries: 0 });
      if (!r.usage) throw new Error("model_usage_unavailable");
      return {
        calls: r.output.flatMap(item => item.type === "function_call" ? [{ id: item.call_id, name: item.name, arguments: item.arguments }] : []),
        text: r.output_text, model: r.model,
        usage: { input: r.usage.input_tokens, output: r.usage.output_tokens, reasoning: r.usage.output_tokens_details.reasoning_tokens,
          cached: r.usage.input_tokens_details.cached_tokens },
      };
    } catch (e) {
      if (e instanceof OpenAI.APIError) {
        const code = e.code;
        if (e.status === 429) throw new Error(code === "insufficient_quota" || code === "credit_balance_exhausted" ? "model_quota_exhausted" : "model_rate_limited");
        if (e.status === 401 || e.status === 403) throw new Error("model_credentials_or_access");
        if (e.status === 404) throw new Error("model_unavailable");
        throw new Error("model_provider_unavailable");
      }
      throw e;
    }
  };
  liveModels.add(call);
  return call;
}
export async function budgetedTurn(state: State, run: string, model: ModelId, input: ResponseInput, instructions: string,
    tools: FunctionTool[], call: Model, signal: AbortSignal, live: boolean) {
  signal.throwIfAborted();
  if (liveModels.has(call) && !live) throw new Error("live_budget_required");
  const request: ResponseCreateParamsNonStreaming = {
    model, input, instructions, tools, parallel_tool_calls: false, max_output_tokens: state.policy.output,
    reasoning: { effort: prices[model].effort }, service_tier: "default", truncation: "disabled", store: false,
  };
  // UTF-8 bytes bound text tokenization. Margin covers server-side tool and message framing.
  const upper = Buffer.byteLength(JSON.stringify(request)) + 768;
  if (upper > state.policy.input) throw new Error("model_context_limit");
  const reservation = live ? state.reserve(run, cost(model, upper, state.policy.output)) : undefined;
  const turn = await call(request, signal);
  const { input: usedInput, output, reasoning, cached } = turn.usage;
  if (![usedInput, output, reasoning, cached].every(n => Number.isSafeInteger(n) && n >= 0) || reasoning > output || cached > usedInput) {
    throw new Error("invalid_model_usage");
  }
  const knownModel = turn.model === model || (model === "gpt-6-luna" && /^gpt-6-luna-\d{4}-\d{2}-\d{2}$/.test(turn.model));
  if (!knownModel) throw new Error("unexpected_model");
  const amount = cost(model, usedInput, output); // output already includes reasoning. Cached input charged conservatively at full price.
  if (reservation) state.reconcile(reservation, amount, turn.usage);
  return { ...turn, inputUpperBound:upper, estimatedMicroUsd: live ? amount : 0, ...(usedInput > upper || output > state.policy.output ? { exceeded: true } : {}) };
}
