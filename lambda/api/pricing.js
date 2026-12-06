'use strict';
// Bedrock on-demand prices in USD per 1 million tokens, EU (Ireland), from the AWS Price List API
// (usage types EU-NovaLite-* and EU-Nova2.0Lite-*), checked 2026-12-02. Update them when AWS changes prices;
// the meter also stores raw token counts per model, so past months can be recomputed.
const PRICES = {
  'eu.amazon.nova-lite-v1:0': { key: 'novalite', input: 0.069, output: 0.276 },
  'eu.amazon.nova-2-lite-v1:0': { key: 'nova2lite', input: 0.374, output: 3.157 },
};

// A model missing from the table is charged at the most expensive known price, so costs are never under-counted.
const FALLBACK = Object.values(PRICES).reduce((a, p) => ({ input: Math.max(a.input, p.input), output: Math.max(a.output, p.output) }), { input: 0, output: 0 });

function priceOf(modelId) {
  const p = PRICES[modelId];
  if (p) return p;
  return { key: String(modelId || 'unknown').replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 40) || 'unknown', input: FALLBACK.input, output: FALLBACK.output };
}

// Cost of one reply in micro-dollars (millionths of a USD), rounded up. Cache reads are counted as normal input.
function costMicro(modelId, usage) {
  const p = priceOf(modelId);
  const input = (usage.inputTokens || 0) + (usage.cacheReadInputTokens || 0) + (usage.cacheWriteInputTokens || 0);
  const output = usage.outputTokens || 0;
  return { key: p.key, input, output, micro: Math.ceil(input * p.input + output * p.output) };
}

module.exports = { PRICES, priceOf, costMicro };
