/**
 * graph.js — D3.js force-directed graph engine for NexusGraph.
 * Handles rendering, animation, interactions, zoom/pan, and export.
 */

const CATEGORY_COLORS = {
  person:       { fill: '#ff6b6b', glow: 'rgba(255,107,107,0.5)' },
  concept:      { fill: '#00d2ff', glow: 'rgba(0,210,255,0.5)' },
  event:        { fill: '#ffd93d', glow: 'rgba(255,217,61,0.5)' },
  place:        { fill: '#6bcb77', glow: 'rgba(107,203,119,0.5)' },
  organization: { fill: '#a29bfe', glow: 'rgba(162,155,254,0.5)' },
  technology:   { fill: '#ff8c42', glow: 'rgba(255,140,66,0.5)' },
  other:        { fill: '#7f8c8d', glow: 'rgba(127,140,141,0.5)' },
};

function getCategoryColor(cat) {
  return CATEGORY_COLORS[cat?.toLowerCase()] || CATEGORY_COLORS.other;
}

class KnowledgeGraph {
  constructor(svgSelector) {
    this.svgEl = document.querySelector(svgSelector);
    this.nodes = [];
    this.edges = [];
    this.nodeMap = new Map();
    this.selectedNode = null;
    this.onNodeSelect = null; // callback

    this._init();
  }

  _init() {
    const svg = d3.select(this.svgEl);
    const width = this.svgEl.clientWidth;
    const height = this.svgEl.clientHeight;

    // Clear
    svg.selectAll('*').remove();

    // Defs — glow filter
    const defs = svg.append('defs');
    const glowFilter = defs.append('filter').attr('id', 'glow');
    glowFilter.append('feGaussianBlur').attr('stdDeviation', '4').attr('result', 'blur');
    glowFilter.append('feMerge').selectAll('feMergeNode')
      .data(['blur', 'SourceGraphic']).enter()
      .append('feMergeNode').attr('in', d => d);

    // Arrow marker
    defs.append('marker')
      .attr('id', 'arrowhead')
      .attr('viewBox', '0 -5 10 10')
      .attr('refX', 22)
      .attr('refY', 0)
      .attr('markerWidth', 6)
      .attr('markerHeight', 6)
      .attr('orient', 'auto')
      .append('path')
      .attr('d', 'M0,-4L8,0L0,4')
      .attr('fill', 'rgba(255,255,255,0.15)');

    // Zoom container
    this.zoomGroup = svg.append('g').attr('class', 'zoom-container');

    // Layers
    this.edgeGroup = this.zoomGroup.append('g').attr('class', 'edges-layer');
    this.edgeLabelGroup = this.zoomGroup.append('g').attr('class', 'edge-labels-layer');
    this.nodeGroup = this.zoomGroup.append('g').attr('class', 'nodes-layer');

    // Zoom behaviour
    this.zoom = d3.zoom()
      .scaleExtent([0.2, 4])
      .on('zoom', (event) => {
        this.zoomGroup.attr('transform', event.transform);
      });

    svg.call(this.zoom);

    // Force simulation
    this.simulation = d3.forceSimulation()
      .force('link', d3.forceLink().id(d => d.id).distance(160))
      .force('charge', d3.forceManyBody().strength(-500))
      .force('center', d3.forceCenter(width / 2, height / 2))
      .force('collision', d3.forceCollide().radius(d => this._nodeRadius(d) + 15))
      .force('x', d3.forceX(width / 2).strength(0.04))
      .force('y', d3.forceY(height / 2).strength(0.04))
      .on('tick', () => this._tick())
      .alphaDecay(0.02);

    this.simulation.stop();

    // Click background to deselect
    svg.on('click', (event) => {
      if (event.target === this.svgEl) {
        this._deselectAll();
      }
    });
  }

  _nodeRadius(d) {
    const imp = d.importance || 5;
    return 12 + imp * 2.5;
  }

  // ── Add a node with animation ──────────────────────────────────────

  addNode(nodeData) {
    if (this.nodeMap.has(nodeData.id)) return; // avoid duplicates

    const width = this.svgEl.clientWidth;
    const height = this.svgEl.clientHeight;

    // Random position near center
    nodeData.x = width / 2 + (Math.random() - 0.5) * 200;
    nodeData.y = height / 2 + (Math.random() - 0.5) * 200;

    this.nodes.push(nodeData);
    this.nodeMap.set(nodeData.id, nodeData);

    this._renderNodes();
    this._restartSimulation();
  }

  // ── Add an edge with animation ─────────────────────────────────────

  addEdge(edgeData) {
    // Validate both endpoints exist
    if (!this.nodeMap.has(edgeData.source) && !this.nodeMap.has(edgeData.source?.id)) return;
    if (!this.nodeMap.has(edgeData.target) && !this.nodeMap.has(edgeData.target?.id)) return;

    this.edges.push(edgeData);
    this._renderEdges();
    this._restartSimulation();
  }

  // ── Render nodes ───────────────────────────────────────────────────

  _renderNodes() {
    const self = this;

    const nodeSelection = this.nodeGroup.selectAll('.graph-node')
      .data(this.nodes, d => d.id);

    const enter = nodeSelection.enter()
      .append('g')
      .attr('class', 'graph-node')
      .call(d3.drag()
        .on('start', (event, d) => this._dragStart(event, d))
        .on('drag', (event, d) => this._dragging(event, d))
        .on('end', (event, d) => this._dragEnd(event, d))
      )
      .on('click', (event, d) => {
        event.stopPropagation();
        this._selectNode(d);
      })
      .on('mouseenter', (event, d) => this._highlightConnections(d))
      .on('mouseleave', () => this._unhighlight());

    // Circle with glow
    enter.append('circle')
      .attr('class', 'node-circle')
      .attr('r', 0)
      .attr('fill', d => getCategoryColor(d.category).fill)
      .attr('filter', 'url(#glow)')
      .transition()
      .duration(600)
      .ease(d3.easeElasticOut.amplitude(1).period(0.5))
      .attr('r', d => self._nodeRadius(d));

    // Label
    enter.append('text')
      .attr('class', 'node-label')
      .attr('dy', d => self._nodeRadius(d) + 16)
      .text(d => d.label.length > 20 ? d.label.slice(0, 18) + '…' : d.label)
      .attr('opacity', 0)
      .transition()
      .delay(300)
      .duration(400)
      .attr('opacity', 1);

    this.nodeSelection = this.nodeGroup.selectAll('.graph-node');
  }

  // ── Render edges ───────────────────────────────────────────────────

  _renderEdges() {
    const edgeSelection = this.edgeGroup.selectAll('.graph-edge')
      .data(this.edges, d => `${d.source?.id || d.source}-${d.target?.id || d.target}`);

    edgeSelection.enter()
      .append('line')
      .attr('class', 'graph-edge')
      .attr('stroke', d => {
        const srcNode = typeof d.source === 'string' ? this.nodeMap.get(d.source) : d.source;
        return getCategoryColor(srcNode?.category).fill;
      })
      .attr('stroke-width', d => 1 + (d.strength || 5) * 0.3)
      .attr('marker-end', 'url(#arrowhead)')
      .attr('opacity', 0)
      .transition()
      .duration(500)
      .attr('opacity', 1);

    // Edge labels
    const labelSelection = this.edgeLabelGroup.selectAll('.edge-label')
      .data(this.edges, d => `${d.source?.id || d.source}-${d.target?.id || d.target}`);

    labelSelection.enter()
      .append('text')
      .attr('class', 'edge-label')
      .text(d => d.label);

    this.edgeSelection = this.edgeGroup.selectAll('.graph-edge');
    this.edgeLabelSelection = this.edgeLabelGroup.selectAll('.edge-label');
  }

  // ── Simulation ─────────────────────────────────────────────────────

  _restartSimulation() {
    this.simulation.nodes(this.nodes);
    this.simulation.force('link').links(this.edges);
    this.simulation.alpha(0.6).restart();
  }

  _tick() {
    if (this.edgeSelection) {
      this.edgeSelection
        .attr('x1', d => d.source.x)
        .attr('y1', d => d.source.y)
        .attr('x2', d => d.target.x)
        .attr('y2', d => d.target.y);
    }

    if (this.edgeLabelSelection) {
      this.edgeLabelSelection
        .attr('x', d => (d.source.x + d.target.x) / 2)
        .attr('y', d => (d.source.y + d.target.y) / 2);
    }

    if (this.nodeSelection) {
      this.nodeSelection.attr('transform', d => `translate(${d.x},${d.y})`);
    }
  }

  // ── Drag ───────────────────────────────────────────────────────────

  _dragStart(event, d) {
    if (!event.active) this.simulation.alphaTarget(0.3).restart();
    d.fx = d.x;
    d.fy = d.y;
  }

  _dragging(event, d) {
    d.fx = event.x;
    d.fy = event.y;
  }

  _dragEnd(event, d) {
    if (!event.active) this.simulation.alphaTarget(0);
    d.fx = null;
    d.fy = null;
  }

  // ── Selection & Highlighting ───────────────────────────────────────

  _selectNode(d) {
    this.selectedNode = d;

    this.nodeGroup.selectAll('.graph-node').classed('selected', n => n.id === d.id);
    this._highlightConnections(d);

    if (this.onNodeSelect) this.onNodeSelect(d);
  }

  _deselectAll() {
    this.selectedNode = null;
    this.nodeGroup.selectAll('.graph-node').classed('selected', false);
    this._unhighlight();
    if (this.onNodeSelect) this.onNodeSelect(null);
  }

  _highlightConnections(d) {
    const connectedIds = new Set();
    connectedIds.add(d.id);

    this.edges.forEach(e => {
      const sid = e.source?.id || e.source;
      const tid = e.target?.id || e.target;
      if (sid === d.id) connectedIds.add(tid);
      if (tid === d.id) connectedIds.add(sid);
    });

    this.nodeGroup.selectAll('.node-circle')
      .classed('highlighted', n => connectedIds.has(n.id))
      .classed('dimmed', n => !connectedIds.has(n.id));

    this.nodeGroup.selectAll('.node-label')
      .classed('dimmed', n => !connectedIds.has(n.id));

    this.edgeGroup.selectAll('.graph-edge')
      .classed('highlighted', e => {
        const sid = e.source?.id || e.source;
        const tid = e.target?.id || e.target;
        return sid === d.id || tid === d.id;
      });

    // Show edge labels for connected edges
    this.edgeLabelGroup.selectAll('.edge-label')
      .classed('visible', e => {
        const sid = e.source?.id || e.source;
        const tid = e.target?.id || e.target;
        return sid === d.id || tid === d.id;
      });
  }

  _unhighlight() {
    this.nodeGroup.selectAll('.node-circle').classed('highlighted', false).classed('dimmed', false);
    this.nodeGroup.selectAll('.node-label').classed('dimmed', false);
    this.edgeGroup.selectAll('.graph-edge').classed('highlighted', false);
    this.edgeLabelGroup.selectAll('.edge-label').classed('visible', false);
  }

  // ── Get connections for a node ─────────────────────────────────────

  getConnections(nodeId) {
    return this.edges
      .filter(e => {
        const sid = e.source?.id || e.source;
        const tid = e.target?.id || e.target;
        return sid === nodeId || tid === nodeId;
      })
      .map(e => {
        const sid = e.source?.id || e.source;
        const tid = e.target?.id || e.target;
        const otherId = sid === nodeId ? tid : sid;
        const other = this.nodeMap.get(otherId);
        const direction = sid === nodeId ? '→' : '←';
        return { label: e.label, otherLabel: other?.label || otherId, direction };
      });
  }

  // ── Categories present in graph ────────────────────────────────────

  getCategories() {
    const cats = new Set(this.nodes.map(n => n.category?.toLowerCase() || 'other'));
    return [...cats].map(c => ({ key: c, color: getCategoryColor(c).fill }));
  }

  // ── Zoom controls ──────────────────────────────────────────────────

  zoomIn() {
    d3.select(this.svgEl).transition().duration(300).call(this.zoom.scaleBy, 1.4);
  }

  zoomOut() {
    d3.select(this.svgEl).transition().duration(300).call(this.zoom.scaleBy, 0.7);
  }

  fitToView() {
    if (!this.nodes.length) return;
    const padding = 60;
    const width = this.svgEl.clientWidth;
    const height = this.svgEl.clientHeight;

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    this.nodes.forEach(n => {
      const r = this._nodeRadius(n);
      if (n.x - r < minX) minX = n.x - r;
      if (n.x + r > maxX) maxX = n.x + r;
      if (n.y - r < minY) minY = n.y - r;
      if (n.y + r > maxY) maxY = n.y + r;
    });

    const bw = maxX - minX + padding * 2;
    const bh = maxY - minY + padding * 2;
    const scale = Math.min(width / bw, height / bh, 2);
    const tx = width / 2 - (minX + maxX) / 2 * scale;
    const ty = height / 2 - (minY + maxY) / 2 * scale;

    d3.select(this.svgEl)
      .transition().duration(700).ease(d3.easeCubicInOut)
      .call(this.zoom.transform, d3.zoomIdentity.translate(tx, ty).scale(scale));
  }

  // ── Export as PNG ──────────────────────────────────────────────────

  exportPNG() {
    const svgEl = this.svgEl;
    const svgData = new XMLSerializer().serializeToString(svgEl);
    const canvas = document.createElement('canvas');
    canvas.width = svgEl.clientWidth * 2;
    canvas.height = svgEl.clientHeight * 2;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#06080f';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const link = document.createElement('a');
      link.download = 'nexusgraph-export.png';
      link.href = canvas.toDataURL('image/png');
      link.click();
    };
    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgData)));
  }

  // ── Reset ──────────────────────────────────────────────────────────

  clear() {
    this.nodes = [];
    this.edges = [];
    this.nodeMap.clear();
    this.selectedNode = null;
    this._init();
  }
}
