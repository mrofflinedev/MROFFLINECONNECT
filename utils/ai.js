import axios from 'axios';
import { config } from '../config.js';

const recentRequests = new Map();

export function canRequestAI(userJid) {
  const now = Date.now();
  const key = userJid || 'unknown';
  const lastRequest = recentRequests.get(key) || 0;
  if (now - lastRequest < 5000) return false;
  recentRequests.set(key, now);
  if (recentRequests.size > 5000) {
    for (const [jid, timestamp] of recentRequests) {
      if (now - timestamp > 60_000) recentRequests.delete(jid);
      if (recentRequests.size <= 5000) break;
    }
  }
  return true;
}

export async function askAI(prompt, systemPrompt = 'You are a helpful assistant.') {
  if (!config.aiApiKey || !config.aiApiUrl) {
    throw new Error('AI is not configured. Set AI_API_KEY and AI_API_URL in the environment.');
  }
  const response = await axios.post(config.aiApiUrl, {
    model: config.aiModel,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: prompt.slice(0, 8000) }
    ],
    temperature: 0.7,
    max_tokens: 800
  }, {
    headers: { Authorization: 'Bearer ' + config.aiApiKey },
    timeout: 45000,
    maxBodyLength: 100_000,
    maxContentLength: 200_000
  });
  const answer = response.data?.choices?.[0]?.message?.content;
  if (typeof answer !== 'string' || !answer.trim()) throw new Error('The AI service returned no response.');
  return answer.trim().slice(0, 4000);
}
