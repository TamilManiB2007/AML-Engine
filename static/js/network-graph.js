/**
 * RegShield — Network Graph Visualization
 * D3.js Force-Directed Graph for Circular Fund Transfer Detection
 * Secret Reveal #3: Visual representation of shell company networks
 */

let simulation = null;
let svgElement = null;
let graphGroup = null;
let zoomBehavior = null;

async function loadNetworkGraph() {
    const container = document.getElementById('networkGraph');
    container.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--text-muted);"><span class="spinner" style="margin-right:10px;"></span> Loading network graph...</div>';

    try {
        const res = await fetch('/api/network-graph');
        const data = await res.json();

        if (!data.nodes || data.nodes.length === 0) {
            container.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--text-muted);">No network data available. Run evaluation first.</div>';
            return;
        }

        // Clear container
        container.innerHTML = '';

        // Filter to show only nodes involved in interesting patterns
        // Show: cycle nodes, fan-in nodes, PEP nodes, and their neighbors
        const interestingNodeIds = new Set();

        // Add cycle nodes
        if (data.cycles) {
            data.cycles.forEach(cycle => {
                cycle.forEach(id => interestingNodeIds.add(id));
            });
        }

        // Add fan-in targets and their senders
        if (data.fan_in_accounts) {
            Object.entries(data.fan_in_accounts).forEach(([target, senders]) => {
                interestingNodeIds.add(target);
                senders.forEach(s => interestingNodeIds.add(s));
            });
        }

        // Add PEP nodes
        data.nodes.filter(n => n.is_pep).forEach(n => interestingNodeIds.add(n.id));

        // Add high-connectivity nodes
        data.nodes.filter(n => (n.in_degree + n.out_degree) > 8).forEach(n => interestingNodeIds.add(n.id));

        // If too few interesting nodes, add more
        if (interestingNodeIds.size < 30) {
            data.nodes.forEach(n => {
                if (interestingNodeIds.size < 60) interestingNodeIds.add(n.id);
            });
        }

        // Filter nodes and edges
        const filteredNodes = data.nodes.filter(n => interestingNodeIds.has(n.id));
        const nodeIdSet = new Set(filteredNodes.map(n => n.id));
        const filteredEdges = data.edges.filter(e => nodeIdSet.has(e.source) && nodeIdSet.has(e.target));

        renderGraph(container, filteredNodes, filteredEdges, data.cycles || []);

        // Show cycles list
        const cyclesList = document.getElementById('cyclesList');
        if (data.cycles && data.cycles.length > 0) {
            cyclesList.innerHTML = data.cycles.map((cycle, i) =>
                `<div class="cycle-item">Cycle ${i + 1}: ${cycle.join(' → ')}</div>`
            ).join('');
        } else {
            cyclesList.innerHTML = '<div style="font-size:12px;color:var(--text-muted);">No circular transfers detected.</div>';
        }

    } catch (err) {
        container.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--accent-red);">Failed to load: ${err.message}</div>`;
    }
}

function renderGraph(container, nodes, edges, cycles) {
    const width = container.clientWidth || 1000;
    const height = container.clientHeight || 600;

    // Cleanup previous
    if (simulation) simulation.stop();

    // Create SVG
    const svg = d3.select(container)
        .append('svg')
        .attr('width', width)
        .attr('height', height);

    svgElement = svg;

    // Defs for arrow markers
    const defs = svg.append('defs');

    // Normal arrow
    defs.append('marker')
        .attr('id', 'arrowhead')
        .attr('viewBox', '-0 -5 10 10')
        .attr('refX', 20)
        .attr('refY', 0)
        .attr('orient', 'auto')
        .attr('markerWidth', 6)
        .attr('markerHeight', 6)
        .append('path')
        .attr('d', 'M 0,-5 L 10,0 L 0,5')
        .attr('fill', '#444');

    // Cycle arrow (red)
    defs.append('marker')
        .attr('id', 'arrowhead-cycle')
        .attr('viewBox', '-0 -5 10 10')
        .attr('refX', 20)
        .attr('refY', 0)
        .attr('orient', 'auto')
        .attr('markerWidth', 8)
        .attr('markerHeight', 8)
        .append('path')
        .attr('d', 'M 0,-5 L 10,0 L 0,5')
        .attr('fill', '#ff4757');

    // Gradient for cycle edges
    const cycleGrad = defs.append('linearGradient')
        .attr('id', 'cycleGradient')
        .attr('gradientUnits', 'userSpaceOnUse');
    cycleGrad.append('stop').attr('offset', '0%').attr('stop-color', '#ff4757');
    cycleGrad.append('stop').attr('offset', '100%').attr('stop-color', '#ff6b81');

    // Background
    svg.append('rect')
        .attr('width', width)
        .attr('height', height)
        .attr('fill', 'transparent');

    // Group for zoom/pan
    graphGroup = svg.append('g');

    // Zoom behavior
    zoomBehavior = d3.zoom()
        .scaleExtent([0.2, 5])
        .on('zoom', (event) => {
            graphGroup.attr('transform', event.transform);
        });
    svg.call(zoomBehavior);

    // Tooltip
    const tooltip = d3.select('body').append('div')
        .attr('class', 'graph-tooltip')
        .style('display', 'none');

    // Build cycle edge set for quick lookup
    const cycleEdgeSet = new Set();
    if (cycles) {
        cycles.forEach(cycle => {
            for (let i = 0; i < cycle.length - 1; i++) {
                cycleEdgeSet.add(`${cycle[i]}->${cycle[i + 1]}`);
            }
        });
    }

    // Mark edges
    edges.forEach(e => {
        if (cycleEdgeSet.has(`${e.source}->${e.target}`)) {
            e.in_cycle = true;
        }
    });

    // Create force simulation
    simulation = d3.forceSimulation(nodes)
        .force('link', d3.forceLink(edges).id(d => d.id).distance(80))
        .force('charge', d3.forceManyBody().strength(-200))
        .force('center', d3.forceCenter(width / 2, height / 2))
        .force('collision', d3.forceCollide().radius(25))
        .force('x', d3.forceX(width / 2).strength(0.05))
        .force('y', d3.forceY(height / 2).strength(0.05));

    // Draw edges
    const link = graphGroup.append('g')
        .selectAll('line')
        .data(edges)
        .enter()
        .append('line')
        .attr('stroke', d => d.in_cycle ? '#ff4757' : 'rgba(255,255,255,0.1)')
        .attr('stroke-width', d => d.in_cycle ? 3 : 1)
        .attr('stroke-dasharray', d => d.in_cycle ? '' : '')
        .attr('marker-end', d => d.in_cycle ? 'url(#arrowhead-cycle)' : 'url(#arrowhead)')
        .style('filter', d => d.in_cycle ? 'drop-shadow(0 0 4px rgba(255,71,87,0.5))' : 'none');

    // Draw nodes
    const node = graphGroup.append('g')
        .selectAll('g')
        .data(nodes)
        .enter()
        .append('g')
        .call(d3.drag()
            .on('start', dragstarted)
            .on('drag', dragged)
            .on('end', dragended));

    
    node.append('circle')
        .attr('r', d => {
            if (d.in_cycle) return 12;
            if (d.is_fan_in_target) return 14;
            if (d.is_pep) return 10;
            return 7;
        })
        .attr('fill', d => getNodeColor(d))
        .attr('stroke', d => {
            if (d.in_cycle) return '#ff4757';
            if (d.is_fan_in_target) return '#ffa502';
            return 'rgba(255,255,255,0.2)';
        })
        .attr('stroke-width', d => (d.in_cycle || d.is_fan_in_target) ? 2.5 : 1)
        .style('filter', d => {
            if (d.in_cycle) return 'drop-shadow(0 0 6px rgba(255,71,87,0.4))';
            if (d.is_fan_in_target) return 'drop-shadow(0 0 6px rgba(255,165,2,0.4))';
            return 'none';
        });

    
    node.append('text')
        .text(d => d.id.replace('ACC', ''))
        .attr('text-anchor', 'middle')
        .attr('dy', -16)
        .attr('font-size', d => (d.in_cycle || d.is_fan_in_target) ? '10px' : '8px')
        .attr('fill', d => (d.in_cycle || d.is_fan_in_target || d.is_pep) ? '#fff' : 'rgba(255,255,255,0.4)')
        .attr('font-family', "'JetBrains Mono', monospace")
        .attr('font-weight', d => (d.in_cycle || d.is_fan_in_target) ? '700' : '400');

    
    node.on('mouseover', (event, d) => {
        tooltip
            .style('display', 'block')
            .style('left', (event.pageX + 12) + 'px')
            .style('top', (event.pageY - 10) + 'px')
            .html(`
                <div class="tt-label">Account</div>
                <div class="tt-value">${d.id}</div>
                <div class="tt-label" style="margin-top:6px;">Country</div>
                <div class="tt-value">${d.country || '—'}</div>
                <div class="tt-label" style="margin-top:6px;">Risk</div>
                <div class="tt-value">${d.risk_category || '—'}</div>
                <div class="tt-label" style="margin-top:6px;">Connections</div>
                <div class="tt-value">In: ${d.in_degree} | Out: ${d.out_degree}</div>
                ${d.in_cycle ? '<div style="color:#ff4757;font-weight:700;margin-top:6px;">⚠ IN CIRCULAR CHAIN</div>' : ''}
                ${d.is_fan_in_target ? '<div style="color:#ffa502;font-weight:700;margin-top:6px;">⚠ FAN-IN TARGET</div>' : ''}
                ${d.is_pep ? '<div style="color:#7b61ff;font-weight:700;margin-top:6px;">⚠ PEP ACCOUNT</div>' : ''}
            `);

        d3.select(event.currentTarget).select('circle')
            .transition().duration(200)
            .attr('r', d => {
                if (d.in_cycle) return 16;
                if (d.is_fan_in_target) return 18;
                return 12;
            });
    })
        .on('mouseout', (event, d) => {
            tooltip.style('display', 'none');
            d3.select(event.currentTarget).select('circle')
                .transition().duration(200)
                .attr('r', d => {
                    if (d.in_cycle) return 12;
                    if (d.is_fan_in_target) return 14;
                    if (d.is_pep) return 10;
                    return 7;
                });
        })
        .on('click', (event, d) => {
            if (window.parent && window.parent.openAccountModal) {
                window.parent.openAccountModal(d.id);
            } else if (typeof openAccountModal === 'function') {
                openAccountModal(d.id);
            }
        });

    // Simulation tick
    simulation.on('tick', () => {
        link
            .attr('x1', d => d.source.x)
            .attr('y1', d => d.source.y)
            .attr('x2', d => d.target.x)
            .attr('y2', d => d.target.y);

        node.attr('transform', d => `translate(${d.x},${d.y})`);
    });

    // Drag functions
    function dragstarted(event, d) {
        if (!event.active) simulation.alphaTarget(0.3).restart();
        d.fx = d.x;
        d.fy = d.y;
    }

    function dragged(event, d) {
        d.fx = event.x;
        d.fy = event.y;
    }

    function dragended(event, d) {
        if (!event.active) simulation.alphaTarget(0);
        d.fx = null;
        d.fy = null;
    }

    // Initial zoom to fit
    setTimeout(() => {
        const bounds = graphGroup.node().getBBox();
        if (bounds.width > 0 && bounds.height > 0) {
            const scale = Math.min(
                width / (bounds.width + 100),
                height / (bounds.height + 100),
                1.5
            );
            const tx = (width - bounds.width * scale) / 2 - bounds.x * scale;
            const ty = (height - bounds.height * scale) / 2 - bounds.y * scale;
            svg.transition().duration(1000)
                .call(zoomBehavior.transform, d3.zoomIdentity.translate(tx, ty).scale(scale));
        }
    }, 2000);
}

function getNodeColor(d) {
    if (d.in_cycle) return '#ff4757';
    if (d.is_fan_in_target) return '#ffa502';
    if (d.is_pep) return '#7b61ff';

    const riskColors = {
        'High': '#f97316',
        'Medium': '#fbbf24',
        'Low': '#00f5d4'
    };
    return riskColors[d.risk_category] || '#00f5d4';
}

function resetNetworkZoom() {
    if (svgElement && zoomBehavior) {
        const width = svgElement.attr('width');
        const height = svgElement.attr('height');
        svgElement.transition().duration(750)
            .call(zoomBehavior.transform, d3.zoomIdentity
                .translate(width / 2, height / 2)
                .scale(0.8)
                .translate(-width / 2, -height / 2));
    }
}
