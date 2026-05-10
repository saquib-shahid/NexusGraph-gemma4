/**
 * api.js — Communication layer with the NexusGraph backend.
 * Handles SSE streaming for analyze/explore and REST for ask.
 */

const API = {
  /**
   * Analyze text and stream graph data via SSE.
   * @param {string} text
   * @param {object} callbacks — { onStatus, onMeta, onNode, onEdge, onDone, onError }
   * @returns {AbortController}
   */
  analyze(text, callbacks) {
    return this._stream('/api/analyze', { text }, callbacks);
  },

  /**
   * Explore a node deeper and stream additional graph data.
   * @param {object} params — { nodeId, nodeLabel, nodeDescription, originalText, existingNodeIds }
   * @param {object} callbacks
   * @returns {AbortController}
   */
  explore(params, callbacks) {
    return this._stream('/api/explore', params, callbacks);
  },

  /**
   * Ask a question about the graph.
   * @param {object} params — { question, originalText, graphData }
   * @returns {Promise<string>}
   */
  async ask(params) {
    const res = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    return data.answer;
  },

  /** Internal SSE streaming helper */
  _stream(url, body, { onStatus, onMeta, onNode, onEdge, onDone, onError }) {
    const controller = new AbortController();

    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
      .then(async (response) => {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop(); // keep incomplete line

          for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            try {
              const event = JSON.parse(line.slice(6));
              switch (event.type) {
                case 'status': onStatus?.(event.message); break;
                case 'meta':   onMeta?.(event); break;
                case 'node':   onNode?.(event.data); break;
                case 'edge':   onEdge?.(event.data); break;
                case 'done':   onDone?.(event); break;
                case 'error':  onError?.(event.message); break;
              }
            } catch (e) {
              // skip malformed lines
            }
          }
        }
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          onError?.(err.message);
        }
      });

    return controller;
  },
};
