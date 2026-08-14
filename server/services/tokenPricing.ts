import type { IStorage } from "../storage";
import type { TokenPricing } from "@shared/schema";
import { logger } from "../utils/logger";

export interface ModelPricing {
  input: number;
  output: number;
  cachedInput: number;
}

const DEFAULT_PRICING: Record<string, ModelPricing> = {
  'gpt-4o': { input: 2500000, output: 10000000, cachedInput: 1250000 },
  'gpt-4o-mini': { input: 150000, output: 600000, cachedInput: 75000 },
  'gpt-5': { input: 5000000, output: 15000000, cachedInput: 2500000 },
  'text-embedding-3-small': { input: 20000, output: 0, cachedInput: 10000 },
  'text-embedding-3-large': { input: 130000, output: 0, cachedInput: 65000 },
};

export const TIER_LIMITS_CENTS = {
  trialing: 400,
  basic: 2000,
  premium: 10000,
  elite: 100000,
  complimentary: 2000
} as const;

export type TierType = keyof typeof TIER_LIMITS_CENTS;

const pricingCache = new Map<string, ModelPricing>();

export async function initializePricing(storage: IStorage): Promise<void> {
  const existingPricing = await storage.getAllTokenPricing();
  
  if (existingPricing.length === 0) {
    for (const [model, pricing] of Object.entries(DEFAULT_PRICING)) {
      await storage.upsertTokenPricing({
        model,
        inputPricePer1M: pricing.input,
        outputPricePer1M: pricing.output,
        cachedInputPricePer1M: pricing.cachedInput,
      });
    }
    for (const [model, pricing] of Object.entries(DEFAULT_PRICING)) {
      pricingCache.set(model, pricing);
    }
  } else {
    for (const record of existingPricing) {
      pricingCache.set(record.model, {
        input: record.inputPricePer1M,
        output: record.outputPricePer1M,
        cachedInput: record.cachedInputPricePer1M,
      });
    }
  }
}

export function getModelPricing(model: string): ModelPricing | undefined {
  return pricingCache.get(model);
}

export function calculateCost(
  model: string,
  promptTokens: number,
  completionTokens: number,
  cachedTokens: number = 0
): number {
  const pricing = pricingCache.get(model);
  if (!pricing) {
    logger.warn(`[tokenPricing] Pricing not found for model "${model}". Returning cost as 0.`);
    return 0;
  }

  const inputCostMicroDollars = (promptTokens / 1_000_000) * pricing.input;
  const outputCostMicroDollars = (completionTokens / 1_000_000) * pricing.output;
  const cachedCostMicroDollars = (cachedTokens / 1_000_000) * pricing.cachedInput;

  const totalMicroDollars = inputCostMicroDollars + outputCostMicroDollars + cachedCostMicroDollars;
  return totalMicroDollars / 10000;
}

export async function updatePricing(
  model: string,
  inputPrice: number,
  outputPrice: number,
  cachedPrice: number,
  storage: IStorage
): Promise<void> {
  await storage.upsertTokenPricing({
    model,
    inputPricePer1M: inputPrice,
    outputPricePer1M: outputPrice,
    cachedInputPricePer1M: cachedPrice,
  });

  pricingCache.set(model, {
    input: inputPrice,
    output: outputPrice,
    cachedInput: cachedPrice,
  });
}

export function getAllPricing(): Record<string, ModelPricing> {
  const result: Record<string, ModelPricing> = {};
  for (const [model, pricing] of pricingCache.entries()) {
    result[model] = pricing;
  }
  return result;
}

export function clearPricingCache(): void {
  pricingCache.clear();
}
