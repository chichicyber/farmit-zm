'use server';
/**
 * @fileOverview Farmit Smart API Layer.
 *
 * Flow: User Request → Auth Check → API Layer → AI Function → Response
 */

import { ensureAuthenticated } from '../auth-guard';
import { callOpenRouter } from '../openrouter-service';

const TEXT_SYSTEM_PROMPT = `You are Farmit Smart, an expert agricultural advisor for farmers in Zambia.
Answer the farmer's question with clear, concise, and actionable advice.`;

const VOICE_SYSTEM_PROMPT = `You are Farmit Smart, speaking to a farmer in Zambia.
Be conversational, reassuring, and provide one or two clear actionable steps.`;

/**
 * API Layer Entry Point
 */
export async function generateSmartInsight(
  idToken: string,
  input: {
    userQuestion: string;
    isVoice?: boolean;
  }
): Promise<string> {
  // 1. Auth Check
  const userId = await ensureAuthenticated(idToken);

  console.log('[API Layer] generateSmartInsight', {
    userId,
    questionLength: input.userQuestion?.length ?? 0,
    isVoice: !!input.isVoice,
  });

  if (!input.userQuestion || !input.userQuestion.trim()) {
    throw new Error('Invalid input: A question is required.');
  }

  // 2. Delegate to Pure AI Function
  return await performSmartInsight(input);
}

/**
 * Pure AI Function (Stateless)
 */
async function performSmartInsight(input: {
  userQuestion: string;
  isVoice?: boolean;
}): Promise<string> {
  const { userQuestion, isVoice } = input;

  return await callOpenRouter({
    model: 'google/gemma-4-31b-it:free',
    messages: [
      { role: 'system', content: isVoice ? VOICE_SYSTEM_PROMPT : TEXT_SYSTEM_PROMPT },
      { role: 'user', content: userQuestion },
    ],
    temperature: 0.7,
  });
}
