'use server';
/**
 * @fileOverview Growth Recommendations API Layer.
 * (Not currently used by any page.)
 *
 * Flow: User Request → Auth Check → API Layer → AI Function → Response
 */

import { ensureAuthenticated } from '../auth-guard';
import { askClaude } from '../claude';

const SYSTEM_PROMPT = `You are Farmit Smart, an expert agricultural advisor for farmers in Zambia.
Give tailored, practical growth recommendations for the crop and growth stage the farmer describes.`;

/**
 * API Layer Entry Point
 */
export async function generateRecommendation(idToken: string, prompt: string): Promise<string> {
  // 1. Auth Check
  const userId = await ensureAuthenticated(idToken);

  console.log('[API Layer] generateRecommendation', { userId, promptLength: prompt?.length ?? 0 });

  if (!prompt || !prompt.trim()) {
    throw new Error('Invalid input: A prompt is required.');
  }

  // 2. Delegate to Pure AI Function
  return await performRecommendation(prompt);
}

/**
 * Pure AI Function (Stateless)
 */
async function performRecommendation(prompt: string): Promise<string> {
  return await askClaude({
    system: SYSTEM_PROMPT,
    text: prompt,
    effort: 'medium',
  });
}
