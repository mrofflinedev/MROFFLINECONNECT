import { config } from '../config.js';

export async function askAI(prompt, systemPrompt = '') {
  const apiKey = config.aiApiKey;

  if (!apiKey) {
    throw new Error('AI is not configured. Set AI_API_KEY or GROQ_API_KEY in Render Environment.');
  }

  // Groq - free, fast
  if (config.aiProvider === 'groq' || apiKey.startsWith('gsk_')) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: config.aiModel,
        messages: [
          { role: 'system', content: systemPrompt || 'You are MROFFLINE, a helpful WhatsApp bot assistant. Reply short, clear, and friendly.' },
          { role: 'user', content: prompt }
        ],
        temperature: 0.7,
        max_tokens: 1000
      })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `Groq error ${res.status}`);
    return data.choices?.[0]?.message?.content?.trim() || 'No AI reply.';
  }

  // OpenAI fallback
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: systemPrompt || 'You are a helpful WhatsApp bot.' },
        { role: 'user', content: prompt }
      ],
      max_tokens: 1000
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || `OpenAI error ${res.status}`);
  return data.choices?.[0]?.message?.content?.trim() || 'No AI reply.';
}