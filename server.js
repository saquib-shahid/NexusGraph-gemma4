import express from 'express';
import cors from 'cors';
import { config } from 'dotenv';

config();

const app = express();
const PORT = process.env.PORT || 3000;
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;
const GEMMA_MODEL = process.env.GEMMA_MODEL || 'google/gemma-4-27b-it:free';
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.static('public'));

// ── Helpers ──────────────────────────────────────────────────────────────────

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

function sseWrite(res, data) {
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function setupSSE(res) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
}

/** Strip markdown fences and extract JSON from LLM response */
function extractJSON(text) {
  // Try to find JSON in code fences first
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenceMatch) text = fenceMatch[1];
  // Find the first { ... } block
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('No JSON found in response');
  return JSON.parse(text.slice(start, end + 1));
}

async function callGemma(messages) {
  if (!OPENROUTER_API_KEY || OPENROUTER_API_KEY === 'your_openrouter_api_key_here') {
    throw new Error('OPENROUTER_API_KEY not configured. Copy .env.example to .env and add your key.');
  }

  const response = await fetch(OPENROUTER_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${OPENROUTER_API_KEY}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://nexusgraph.dev',
      'X-Title': 'NexusGraph',
    },
    body: JSON.stringify({
      model: GEMMA_MODEL,
      messages,
      temperature: 0.4,
      max_tokens: 4096,
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`OpenRouter API error (${response.status}): ${err}`);
  }

  const data = await response.json();
  if (!data.choices?.[0]?.message?.content) {
    throw new Error('Empty response from Gemma 4');
  }
  return data.choices[0].message.content;
}

// ── Prompts ──────────────────────────────────────────────────────────────────

const ANALYZE_PROMPT = `You are an expert knowledge graph builder. Analyze the following text and extract a comprehensive knowledge graph.

INSTRUCTIONS:
1. Identify all significant entities (people, organizations, concepts, technologies, events, places, etc.)
2. Identify all meaningful relationships between entities
3. Assign each entity a category and importance score (1-10)
4. Assign each relationship a descriptive label and strength score (1-10)

OUTPUT FORMAT — respond with ONLY this JSON, no other text:
{
  "title": "Descriptive title for this knowledge graph",
  "summary": "2-3 sentence summary of the analyzed content",
  "nodes": [
    {"id": "snake_case_id", "label": "Display Name", "category": "person|concept|event|place|organization|technology|other", "description": "Brief description in context", "importance": 8}
  ],
  "edges": [
    {"source": "node_id_1", "target": "node_id_2", "label": "relationship verb/phrase", "strength": 7}
  ]
}

RULES:
- Extract 10-25 nodes for optimal visualization
- Every node MUST connect to at least one other node via an edge
- Use specific relationship labels (e.g., "founded", "influences", "located in") — never "related to"
- importance and strength are integers 1-10
- Node IDs must be unique snake_case strings
- Output ONLY valid JSON — no markdown, no explanation

TEXT TO ANALYZE:
`;

const EXPLORE_PROMPT = `You are expanding a knowledge graph. Given the original text and an entity to explore deeper, generate ADDITIONAL nodes and edges that provide more detail about this entity.

ORIGINAL TEXT:
{TEXT}

ENTITY TO EXPLORE: "{LABEL}" — {DESCRIPTION}

EXISTING NODE IDS (do NOT reuse these): {EXISTING_IDS}

Generate 5-10 NEW nodes related to "{LABEL}" and edges connecting them (including edges back to "{NODE_ID}" and any other existing nodes where relevant).

OUTPUT FORMAT — respond with ONLY this JSON:
{
  "nodes": [
    {"id": "new_snake_case_id", "label": "Display Name", "category": "person|concept|event|place|organization|technology|other", "description": "Brief description", "importance": 6}
  ],
  "edges": [
    {"source": "node_id", "target": "other_node_id", "label": "relationship", "strength": 5}
  ]
}

ONLY valid JSON. No markdown. No explanation.`;

const ASK_PROMPT = `You are an expert analyst. Given this knowledge graph data and the original text, answer the user's question concisely and insightfully.

ORIGINAL TEXT:
{TEXT}

KNOWLEDGE GRAPH:
{GRAPH}

USER QUESTION: {QUESTION}

Provide a clear, concise answer (2-4 sentences). Reference specific entities from the graph when relevant.`;

// ── Routes ───────────────────────────────────────────────────────────────────

// Main analysis endpoint — streams graph data via SSE
app.post('/api/analyze', async (req, res) => {
  setupSSE(res);

  try {
    const { text } = req.body;
    if (!text?.trim()) {
      sseWrite(res, { type: 'error', message: 'Please provide text to analyze.' });
      return res.end();
    }

    sseWrite(res, { type: 'status', message: 'Gemma 4 is reading your text...' });
    await delay(300);
    sseWrite(res, { type: 'status', message: 'Extracting entities and relationships...' });

    const raw = await callGemma([
      { role: 'user', content: ANALYZE_PROMPT + text.slice(0, 12000) }
    ]);

    const graph = extractJSON(raw);

    // Validate structure
    if (!graph.nodes?.length) throw new Error('No entities extracted. Try longer or more detailed text.');

    // Send title + summary
    sseWrite(res, { type: 'meta', title: graph.title, summary: graph.summary });
    await delay(200);

    // Stream nodes one by one for animation effect
    for (const node of graph.nodes) {
      await delay(120);
      sseWrite(res, { type: 'node', data: node });
    }

    await delay(300);

    // Stream edges one by one
    for (const edge of graph.edges) {
      await delay(80);
      sseWrite(res, { type: 'edge', data: edge });
    }

    sseWrite(res, { type: 'done', nodeCount: graph.nodes.length, edgeCount: graph.edges.length });
  } catch (err) {
    console.error('Analyze error:', err);
    sseWrite(res, { type: 'error', message: err.message });
  }

  res.end();
});

// Explore a node deeper — returns additional graph data
app.post('/api/explore', async (req, res) => {
  setupSSE(res);

  try {
    const { nodeId, nodeLabel, nodeDescription, originalText, existingNodeIds } = req.body;

    sseWrite(res, { type: 'status', message: `Exploring "${nodeLabel}" deeper...` });

    const prompt = EXPLORE_PROMPT
      .replace('{TEXT}', (originalText || '').slice(0, 8000))
      .replace('{LABEL}', nodeLabel)
      .replaceAll('{LABEL}', nodeLabel)
      .replace('{DESCRIPTION}', nodeDescription || '')
      .replace('{NODE_ID}', nodeId)
      .replace('{EXISTING_IDS}', (existingNodeIds || []).join(', '));

    const raw = await callGemma([{ role: 'user', content: prompt }]);
    const graph = extractJSON(raw);

    for (const node of (graph.nodes || [])) {
      await delay(120);
      sseWrite(res, { type: 'node', data: node });
    }

    await delay(200);

    for (const edge of (graph.edges || [])) {
      await delay(80);
      sseWrite(res, { type: 'edge', data: edge });
    }

    sseWrite(res, { type: 'done', nodeCount: graph.nodes?.length || 0, edgeCount: graph.edges?.length || 0 });
  } catch (err) {
    console.error('Explore error:', err);
    sseWrite(res, { type: 'error', message: err.message });
  }

  res.end();
});

// Ask a question about the graph
app.post('/api/ask', async (req, res) => {
  try {
    const { question, originalText, graphData } = req.body;

    const prompt = ASK_PROMPT
      .replace('{TEXT}', (originalText || '').slice(0, 6000))
      .replace('{GRAPH}', JSON.stringify(graphData || {}).slice(0, 4000))
      .replace('{QUESTION}', question);

    const answer = await callGemma([{ role: 'user', content: prompt }]);

    res.json({ answer: answer.trim() });
  } catch (err) {
    console.error('Ask error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', model: GEMMA_MODEL });
});

app.listen(PORT, () => {
  console.log(`\n  ⬡ NexusGraph server running at http://localhost:${PORT}\n`);
  if (!OPENROUTER_API_KEY || OPENROUTER_API_KEY === 'your_openrouter_api_key_here') {
    console.log('  ⚠ WARNING: Set OPENROUTER_API_KEY in .env to enable Gemma 4\n');
  }
});
