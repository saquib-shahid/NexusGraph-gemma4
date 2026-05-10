/**
 * app.js — Main application orchestrator for NexusGraph.
 * Handles UI state transitions, user interactions, and coordinates API + Graph.
 */

// ── Example Texts ────────────────────────────────────────────────────
const EXAMPLES = {
  internet: `The Internet began as ARPANET in the late 1960s, a project funded by the U.S. Department of Defense's Advanced Research Projects Agency (DARPA). Vint Cerf and Bob Kahn developed TCP/IP in the 1970s, which became the standard networking protocol. Tim Berners-Lee invented the World Wide Web at CERN in 1989, creating HTML, HTTP, and the first web browser. The Mosaic browser, developed at NCSA by Marc Andreessen, popularized the web in 1993. Netscape Navigator and Internet Explorer sparked the browser wars. Google was founded by Larry Page and Sergey Brin at Stanford University in 1998, revolutionizing web search. The dot-com boom and bust (1995-2001) shaped the modern tech industry. Web 2.0 brought social media platforms like Facebook (Mark Zuckerberg, 2004) and Twitter. Cloud computing, pioneered by Amazon Web Services (AWS) in 2006, transformed how applications are deployed. Today, the Internet connects over 5 billion people worldwide and serves as the backbone for AI, IoT, and the global digital economy.`,

  solar: `Our Solar System formed approximately 4.6 billion years ago from a giant molecular cloud. The Sun, a G-type main-sequence star, contains 99.86% of the system's mass. Mercury, the smallest planet, orbits closest to the Sun with extreme temperature variations. Venus, Earth's "sister planet," has a thick CO2 atmosphere creating a runaway greenhouse effect with surface temperatures of 467°C. Earth is the only known planet harboring life, with its liquid water oceans and protective magnetosphere. Mars, the Red Planet, features Olympus Mons (the largest volcano) and Valles Marineris (the longest canyon in the Solar System). NASA's Perseverance rover is currently exploring Jezero Crater searching for ancient microbial life. The asteroid belt separates the inner and outer planets. Jupiter, the largest planet, has the Great Red Spot storm and 95 known moons including Europa, which may have a subsurface ocean. Saturn is famous for its spectacular ring system made of ice and rock. Uranus rotates on its side, and Neptune has the fastest winds in the Solar System reaching 2,100 km/h. Beyond Neptune lies the Kuiper Belt, home to dwarf planet Pluto.`,

  ai: `Artificial Intelligence traces its origins to Alan Turing's 1950 paper "Computing Machinery and Intelligence," which proposed the Turing Test. The field was formally founded at the Dartmouth Conference in 1956, organized by John McCarthy, who coined the term "Artificial Intelligence." Early AI focused on symbolic reasoning and expert systems. The perceptron, developed by Frank Rosenblatt in 1958, was an early neural network. AI experienced "winters" of reduced funding in the 1970s and 1980s. The resurgence began with machine learning approaches, particularly Geoffrey Hinton's work on deep learning and backpropagation. In 2012, AlexNet (by Alex Krizhevsky and Hinton) revolutionized computer vision using deep CNNs. Google's DeepMind created AlphaGo, which defeated Go champion Lee Sedol in 2016. The Transformer architecture, introduced by Google in 2017 ("Attention Is All You Need"), led to large language models. OpenAI released GPT-3 in 2020 and ChatGPT in 2022, bringing AI to mainstream consumers. Google developed BERT, LaMDA, and the Gemini model family. Generative AI now powers text, image (DALL-E, Midjourney, Stable Diffusion), code (GitHub Copilot), and video generation, transforming industries worldwide.`,
};

// ── DOM Elements ─────────────────────────────────────────────────────
const $ = (sel) => document.querySelector(sel);
const landing = $('#landing');
const workspace = $('#workspace');
const textInput = $('#textInput');
const charCount = $('#charCount');
const analyzeBtn = $('#analyzeBtn');
const loadingOverlay = $('#loadingOverlay');
const loadingText = $('#loadingText');
const graphInfo = $('#graphInfo');
const graphTitle = $('#graphTitle');
const graphSummary = $('#graphSummary');
const statNodes = $('#statNodes');
const statEdges = $('#statEdges');
const legendSection = $('#legendSection');
const legendEl = $('#legend');
const nodeDetail = $('#nodeDetail');
const detailBadge = $('#detailBadge');
const detailTitle = $('#detailTitle');
const detailDesc = $('#detailDesc');
const detailConnections = $('#detailConnections');
const exploreBtn = $('#exploreBtn');
const askSection = $('#askSection');
const askInput = $('#askInput');
const askBtn = $('#askBtn');
const askAnswer = $('#askAnswer');
const graphToolbar = $('#graphToolbar');
const toggleSourceBtn = $('#toggleSourceBtn');
const sourceModal = $('#sourceModal');
const sourceTextContent = $('#sourceTextContent');

// ── State ────────────────────────────────────────────────────────────
let graph = null;
let originalText = '';
let currentController = null;
let nodeCount = 0;
let edgeCount = 0;

// ── Init ─────────────────────────────────────────────────────────────
function init() {
  graph = new KnowledgeGraph('#graphSvg');
  graph.onNodeSelect = handleNodeSelect;

  // Text input events
  textInput.addEventListener('input', () => {
    const len = textInput.value.length;
    charCount.textContent = `${len.toLocaleString()} characters`;
    analyzeBtn.disabled = len < 50;
  });

  textInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.ctrlKey && !analyzeBtn.disabled) {
      startAnalysis();
    }
  });

  // Buttons
  analyzeBtn.addEventListener('click', startAnalysis);
  $('#newAnalysisBtn').addEventListener('click', resetToLanding);
  $('#logoHome').addEventListener('click', resetToLanding);
  exploreBtn.addEventListener('click', exploreSelectedNode);
  askBtn.addEventListener('click', askQuestion);
  askInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') askQuestion();
  });

  // Graph toolbar
  $('#zoomInBtn').addEventListener('click', () => graph.zoomIn());
  $('#zoomOutBtn').addEventListener('click', () => graph.zoomOut());
  $('#fitBtn').addEventListener('click', () => graph.fitToView());
  $('#exportBtn').addEventListener('click', () => graph.exportPNG());

  // Source modal
  toggleSourceBtn.addEventListener('click', () => {
    sourceTextContent.textContent = originalText;
    sourceModal.classList.add('visible');
  });
  $('#closeSourceModal').addEventListener('click', () => sourceModal.classList.remove('visible'));
  sourceModal.addEventListener('click', (e) => {
    if (e.target === sourceModal) sourceModal.classList.remove('visible');
  });

  // Example chips
  document.querySelectorAll('.chip[data-example]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const key = chip.dataset.example;
      if (EXAMPLES[key]) {
        textInput.value = EXAMPLES[key];
        textInput.dispatchEvent(new Event('input'));
        textInput.focus();
      }
    });
  });
}

// ── Analysis Flow ────────────────────────────────────────────────────
function startAnalysis() {
  originalText = textInput.value.trim();
  if (!originalText || originalText.length < 50) return;

  // Transition to workspace
  landing.style.display = 'none';
  workspace.classList.remove('hidden');

  // Reset graph
  graph.clear();
  nodeCount = 0;
  edgeCount = 0;

  // Show loading
  showLoading('Gemma 4 is reading your text...');

  // Hide panels
  graphInfo.style.display = 'none';
  legendSection.style.display = 'none';
  nodeDetail.style.display = 'none';
  askSection.style.display = 'none';
  graphToolbar.style.display = 'none';
  toggleSourceBtn.style.display = 'none';

  // Cancel any previous request
  if (currentController) currentController.abort();

  // Start streaming analysis
  currentController = API.analyze(originalText, {
    onStatus: (msg) => updateLoadingText(msg),
    onMeta: (meta) => {
      graphTitle.textContent = meta.title || 'Knowledge Graph';
      graphSummary.textContent = meta.summary || '';
      graphInfo.style.display = 'block';
    },
    onNode: (node) => {
      graph.addNode(node);
      nodeCount++;
      statNodes.textContent = nodeCount;
      updateLoadingText(`Discovered: ${node.label}`);
    },
    onEdge: (edge) => {
      graph.addEdge(edge);
      edgeCount++;
      statEdges.textContent = edgeCount;
    },
    onDone: () => {
      hideLoading();
      graphToolbar.style.display = 'flex';
      toggleSourceBtn.style.display = 'inline-flex';
      askSection.style.display = 'block';
      updateLegend();

      // Fit to view after simulation settles
      setTimeout(() => graph.fitToView(), 1500);
    },
    onError: (msg) => {
      hideLoading();
      alert('Error: ' + msg);
    },
  });
}

// ── Node Selection ───────────────────────────────────────────────────
function handleNodeSelect(node) {
  if (!node) {
    nodeDetail.style.display = 'none';
    return;
  }

  const catColor = getCategoryColor(node.category);
  detailBadge.textContent = node.category || 'other';
  detailBadge.style.background = catColor.fill + '20';
  detailBadge.style.color = catColor.fill;
  detailTitle.textContent = node.label;
  detailDesc.textContent = node.description || '';

  // Show connections
  const conns = graph.getConnections(node.id);
  detailConnections.innerHTML = conns
    .map(c => `<div class="detail-conn"><span class="detail-conn-arrow">${c.direction}</span> <strong>${c.label}</strong> ${c.otherLabel}</div>`)
    .join('');

  nodeDetail.style.display = 'block';

  // Clear ask answer
  askAnswer.classList.remove('visible');
  askAnswer.textContent = '';
}

// ── Explore Deeper ───────────────────────────────────────────────────
function exploreSelectedNode() {
  const node = graph.selectedNode;
  if (!node) return;

  exploreBtn.disabled = true;
  exploreBtn.textContent = 'Exploring...';

  const existingIds = graph.nodes.map(n => n.id);

  currentController = API.explore({
    nodeId: node.id,
    nodeLabel: node.label,
    nodeDescription: node.description,
    originalText,
    existingNodeIds: existingIds,
  }, {
    onStatus: () => {},
    onNode: (n) => {
      graph.addNode(n);
      nodeCount++;
      statNodes.textContent = nodeCount;
    },
    onEdge: (e) => {
      graph.addEdge(e);
      edgeCount++;
      statEdges.textContent = edgeCount;
    },
    onDone: () => {
      exploreBtn.disabled = false;
      exploreBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><line x1="16.5" y1="16.5" x2="21" y2="21"/></svg> Explore Deeper`;
      updateLegend();
      setTimeout(() => graph.fitToView(), 1000);
    },
    onError: (msg) => {
      exploreBtn.disabled = false;
      exploreBtn.textContent = 'Explore Deeper';
      alert('Error: ' + msg);
    },
  });
}

// ── Ask Question ─────────────────────────────────────────────────────
async function askQuestion() {
  const question = askInput.value.trim();
  if (!question) return;

  askBtn.disabled = true;
  askAnswer.textContent = 'Thinking...';
  askAnswer.classList.add('visible');

  try {
    const answer = await API.ask({
      question,
      originalText,
      graphData: {
        nodes: graph.nodes.map(n => ({ id: n.id, label: n.label, category: n.category })),
        edges: graph.edges.map(e => ({
          source: e.source?.id || e.source,
          target: e.target?.id || e.target,
          label: e.label,
        })),
      },
    });
    askAnswer.textContent = answer;
  } catch (err) {
    askAnswer.textContent = 'Error: ' + err.message;
  }

  askBtn.disabled = false;
}

// ── Legend ────────────────────────────────────────────────────────────
function updateLegend() {
  const cats = graph.getCategories();
  if (cats.length === 0) return;

  legendEl.innerHTML = cats
    .map(c => `<span class="legend-item"><span class="legend-dot" style="background:${c.color}"></span>${c.key}</span>`)
    .join('');
  legendSection.style.display = 'block';
}

// ── Loading Helpers ──────────────────────────────────────────────────
function showLoading(msg) {
  loadingOverlay.classList.add('visible');
  loadingText.textContent = msg;
}
function updateLoadingText(msg) {
  loadingText.textContent = msg;
}
function hideLoading() {
  loadingOverlay.classList.remove('visible');
}

// ── Reset ────────────────────────────────────────────────────────────
function resetToLanding() {
  if (currentController) currentController.abort();
  workspace.classList.add('hidden');
  landing.style.display = 'flex';
  graph.clear();
  nodeCount = 0;
  edgeCount = 0;
}

// ── Boot ─────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', init);
