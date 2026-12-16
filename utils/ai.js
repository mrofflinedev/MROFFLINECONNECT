import axios from 'axios';
import { config } from '../config.js';

export async function askAI(prompt) {
  if (!config.aiApiKey) {
    throw new Error('AI is not configured. Set AI_API_KEY in the deployment environment.');
  }
  const { data } = await axios.post(config.aiBaseUrl, {
    model: config.aiModel,
    messages: [
      {
        role: 'system',
        content: 'You are the helpful assistant for MROFFLINECONNECT. Be concise, accurate, and respectful.'
      },
      { role: 'user', content: prompt }
    ],
    temperature: 0.7,
    max_tokens: 700
  }, {
    timeout: 30000,
    headers: { Authorization: `Bearer ${config.aiApiKey}` }
  });
  const answer = data?.choices?.[0]?.message?.content?.trim();
  if (!answer) throw new Error('The configured AI provider returned an empty response.');
  return answer.slice(0, 4000);
}
