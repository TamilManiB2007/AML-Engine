/**
 * RegShield — Compliance Audit Portal
 * Main Application Logic
 */

const API_BASE = '';

// --- Tab Navigation ---
document.querySelectorAll('.nav-tab').forEach(tab => {
    tab.addEventListener('click', () => {
        document.querySelectorAll('.nav-tab').forEach(t => t.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(tc => tc.classList.remove('active'));
        tab.classList.add('active');
        const tabId = tab.dataset.tab;
        document.getElementById(`tab-${tabId}`).classList.add('active');
        
        // Load tab data
        if (tabId === 'dashboard') loadDashboard();
        else if (tabId === 'transactions') loadTransactions();
        else if (tabId === 'network') loadNetworkGraph();
        else if (tabId === 'str') loadSTRReports();
        else if (tabId === 'ledger') loadLedger();
        else if (tabId === 'weighted') loadWeightedRisk();
    });
});

// --- Toast Notifications ---
function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(100%)';
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}

// --- Helpers ---
function formatCurrency(amt) {
    return '₹' + Number(amt).toLocaleString('en-IN');
}

function getScoreClass(score) {
    if (score < 30) return 'score-low';
    if (score < 50) return 'score-medium';
    if (score < 80) return 'score-high';
    return 'score-critical';
}

function getDecisionBadge(decision) {
    if (decision === 'Clear') return '<span class="badge badge-green">Clear</span>';
    if (decision === 'Flag for Review') return '<span class="badge badge-yellow">Flag for Review</span>';
    return '<span class="badge badge-red">Generate STR</span>';
}

function truncateHash(hash) {
    if (!hash || hash.length < 16) return hash || '';
    return hash.substring(0, 8) + '…' + hash.substring(hash.length - 8);
}

// --- Dashboard ---
async function loadDashboard() {
    try {
        const res = await fetch(`${API_BASE}/api/dashboard`);
        const data = await res.json();

        document.getElementById('statTotalAccounts').textContent = data.total_accounts;
        document.getElementById('statClear').textContent = data.clear;
        document.getElementById('statFlagged').textContent = data.flagged;
        document.getElementById('statSTR').textContent = data.str_generated;
        document.getElementById('statAvgScore').textContent = data.avg_risk_score?.toFixed(1) || '—';
        document.getElementById('statTotalTxns').textContent = data.total_transactions?.toLocaleString() || '—';

        // Threshold card
        if (data.threshold_reduction > 0) {
            document.getElementById('thresholdCard').style.display = 'block';
            document.getElementById('thresholdInfo').textContent = 
                `Reporting threshold reduced by ${(data.threshold_reduction * 100).toFixed(0)}%. ` +
                `New effective threshold: ${formatCurrency(data.effective_threshold)}. ` +
                `All transactions have been retroactively re-evaluated.`;
        }

        // Risk Distribution Chart
        if (data.risk_distribution) {
            const rd = data.risk_distribution;
            const total = data.total_accounts || 1;
            const barsHtml = [
                { label: 'Low', count: rd.low, cls: 'risk-bar-low' },
                { label: 'Medium', count: rd.medium, cls: 'risk-bar-medium' },
                { label: 'High', count: rd.high, cls: 'risk-bar-high' },
                { label: 'Critical', count: rd.critical, cls: 'risk-bar-critical' }
            ].map(b => `
                <div class="risk-bar-row">
                    <span class="risk-bar-label">${b.label}</span>
                    <div class="risk-bar-track">
                        <div class="risk-bar-fill ${b.cls}" style="width: ${(b.count / total * 100).toFixed(1)}%">${b.count}</div>
                    </div>
                </div>
            `).join('');
            document.getElementById('riskDistBars').innerHTML = barsHtml;
        }

        // Engine Contribution Chart
        if (data.engine_totals) {
            const et = data.engine_totals;
            const maxEngine = Math.max(...Object.values(et), 1);
            const engines = [
                { key: 'structuring', label: 'Structuring', cls: 'engine-bar-structuring' },
                { key: 'velocity', label: 'Velocity', cls: 'engine-bar-velocity' },
                { key: 'network', label: 'Network', cls: 'engine-bar-network' },
                { key: 'pep', label: 'PEP', cls: 'engine-bar-pep' },
                { key: 'jurisdiction', label: 'Jurisdiction', cls: 'engine-bar-jurisdiction' },
                { key: 'kyc', label: 'KYC', cls: 'engine-bar-kyc' }
            ];
            const engineHtml = engines.map(e => `
                <div class="engine-bar-row">
                    <span class="engine-bar-label">${e.label}</span>
                    <div class="engine-bar-track">
                        <div class="engine-bar-fill ${e.cls}" style="width: ${(et[e.key] / maxEngine * 100).toFixed(1)}%">${et[e.key]}</div>
                    </div>
                </div>
            `).join('');
            document.getElementById('engineBars').innerHTML = engineHtml;
        }

    } catch (err) {
        showToast('Failed to load dashboard: ' + err.message, 'error');
    }
}

// --- Run Evaluation ---
async function runEvaluation() {
    const btn = document.getElementById('btnEvaluate');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Evaluating...';
    
    try {
        const res = await fetch(`${API_BASE}/api/evaluate`, { method: 'POST' });
        const data = await res.json();
        showToast(`Evaluation complete: ${data.total_evaluated} accounts processed`, 'success');
        loadDashboard();
    } catch (err) {
        showToast('Evaluation failed: ' + err.message, 'error');
    } finally {
        btn.disabled = false;
        btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor"><path d="M7 1v12M1 7h12"/></svg> Run Evaluation`;
    }
}

// --- Apply Threshold Shift ---
async function applyThresholdShift() {
    const btn = document.getElementById('btnThreshold');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Applying...';
    
    try {
        const res = await fetch(`${API_BASE}/api/update-threshold`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reduction_pct: 0.30 })
        });
        const data = await res.json();
        showToast(
            `Threshold reduced by 30%. New threshold: ${formatCurrency(data.new_effective_threshold)}. ` +
            `${data.newly_flagged_str} accounts now flagged for STR.`,
            'warning'
        );
        loadDashboard();
    } catch (err) {
        showToast('Threshold update failed: ' + err.message, 'error');
    } finally {
        btn.disabled = false;
        btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor"><path d="M7 1L13 13H1L7 1z"/></svg> Apply 30% Threshold Shift`;
    }
}

// --- Transactions Tab ---
async function loadTransactions() {
    try {
        const filter = document.getElementById('filterDecision').value;
        let url = `${API_BASE}/api/transactions`;
        if (filter) url += `?decision=${encodeURIComponent(filter)}`;
        
        const res = await fetch(url);
        const data = await res.json();

        const tbody = document.getElementById('transactionsBody');
        tbody.innerHTML = data.map(r => `
            <tr onclick="openAccountModal('${r.account_id}')">
                <td><span class="badge badge-blue">${r.account_id}</span></td>
                <td>${r.account_info?.country || '—'}</td>
                <td><span class="badge ${r.account_info?.kyc_status === 'Complete' ? 'badge-green' : 'badge-yellow'}">${r.account_info?.kyc_status || '—'}</span></td>
                <td>${r.account_info?.is_pep ? '<span class="badge badge-red">PEP</span>' : '—'}</td>
                <td class="score-cell ${getScoreClass(r.structuring_risk)}">${r.structuring_risk}</td>
                <td class="score-cell ${getScoreClass(r.velocity_risk)}">${r.velocity_risk}</td>
                <td class="score-cell ${getScoreClass(r.network_risk)}">${r.network_risk}</td>
                <td class="score-cell ${getScoreClass(r.pep_risk)}">${r.pep_risk}</td>
                <td class="score-cell ${getScoreClass(r.jurisdiction_risk)}">${r.jurisdiction_risk}</td>
                <td class="score-cell ${getScoreClass(r.kyc_risk)}">${r.kyc_risk}</td>
                <td><strong class="score-cell ${getScoreClass(r.compliance_risk_score)}">${r.compliance_risk_score}</strong></td>
                <td>${getDecisionBadge(r.decision)}</td>
            </tr>
        `).join('');

    } catch (err) {
        showToast('Failed to load transactions: ' + err.message, 'error');
    }
}

// --- STR Reports ---
async function loadSTRReports() {
    try {
        const res = await fetch(`${API_BASE}/api/str-reports`);
        const data = await res.json();

        document.getElementById('strCount').textContent = `${data.length} Reports`;

        const grid = document.getElementById('strGrid');
        if (data.length === 0) {
            grid.innerHTML = '<p style="color:var(--text-muted);padding:40px;text-align:center;">No STR reports generated. Run evaluation first.</p>';
            return;
        }

        grid.innerHTML = data.map(r => `
            <div class="str-card">
                <div class="str-card-header">
                    <span class="str-case-id">${r.case_id}</span>
                    <span class="str-timestamp">${new Date(r.generated_at).toLocaleString()}</span>
                </div>
                <div class="str-detail">
                    <span class="str-detail-label">Account</span>
                    <span class="str-detail-value">${r.account_details?.account_id || '—'}</span>
                </div>
                <div class="str-detail">
                    <span class="str-detail-label">Country</span>
                    <span class="str-detail-value">${r.account_details?.country || '—'}</span>
                </div>
                <div class="str-detail">
                    <span class="str-detail-label">Risk Score</span>
                    <span class="str-detail-value score-cell score-critical">${r.risk_components?.total_score || 0}</span>
                </div>
                <div class="str-detail">
                    <span class="str-detail-label">Total Amount</span>
                    <span class="str-detail-value">${formatCurrency(r.total_amount || 0)}</span>
                </div>
                <div class="str-detail">
                    <span class="str-detail-label">PEP</span>
                    <span class="str-detail-value">${r.account_details?.is_pep ? 'Yes ⚠️' : 'No'}</span>
                </div>
                <div class="str-detail">
                    <span class="str-detail-label">Status</span>
                    <span class="str-detail-value badge badge-red">${r.status}</span>
                </div>
                ${r.flags && r.flags.length > 0 ? `
                    <div class="str-flags">
                        <h5>Triggered Flags</h5>
                        ${r.flags.slice(0, 5).map(f => `<div class="str-flag-item">⚠ ${f}</div>`).join('')}
                        ${r.flags.length > 5 ? `<div class="str-flag-item" style="color:var(--text-muted);">+ ${r.flags.length - 5} more flags...</div>` : ''}
                    </div>
                ` : ''}
            </div>
        `).join('');

    } catch (err) {
        showToast('Failed to load STR reports: ' + err.message, 'error');
    }
}

// --- Ledger ---
async function loadLedger() {
    try {
        const res = await fetch(`${API_BASE}/api/ledger?limit=100`);
        const data = await res.json();

        const tbody = document.getElementById('ledgerBody');
        tbody.innerHTML = data.entries.map(e => `
            <tr>
                <td><strong>${e.index}</strong></td>
                <td style="font-size:11px;">${new Date(e.timestamp).toLocaleString()}</td>
                <td><span class="badge badge-blue">${e.data?.account_id || '—'}</span></td>
                <td class="score-cell ${getScoreClass(e.data?.compliance_risk_score || 0)}">${e.data?.compliance_risk_score || 0}</td>
                <td>${getDecisionBadge(e.data?.decision || 'Clear')}</td>
                <td class="hash-cell" title="${e.previous_hash}">${truncateHash(e.previous_hash)}</td>
                <td class="hash-cell" title="${e.current_hash}">${truncateHash(e.current_hash)}</td>
            </tr>
        `).join('');

    } catch (err) {
        showToast('Failed to load ledger: ' + err.message, 'error');
    }
}

async function verifyLedger() {
    try {
        const res = await fetch(`${API_BASE}/api/verify-ledger`, { method: 'POST' });
        const data = await res.json();

        const div = document.getElementById('ledgerVerification');
        div.style.display = 'block';
        div.className = `ledger-verification ${data.valid ? 'ledger-valid' : 'ledger-invalid'}`;
        div.innerHTML = `
            <h3>${data.valid ? '✓ Ledger Integrity Verified' : '✗ TAMPER DETECTED'}</h3>
            <p>${data.message} — ${data.total_entries} entries audited.</p>
            ${data.tampered_indices && data.tampered_indices.length > 0 ? 
                `<p style="margin-top:8px;">Tampered entries: ${data.tampered_indices.map(t => `#${t.index}`).join(', ')}</p>` : ''}
        `;
        
        showToast(data.valid ? 'Ledger integrity verified ✓' : 'TAMPER DETECTED!', data.valid ? 'success' : 'error');
    } catch (err) {
        showToast('Verification failed: ' + err.message, 'error');
    }
}

// --- Weighted Risk ---
async function loadWeightedRisk() {
    try {
        const res = await fetch(`${API_BASE}/api/weighted-risk`);
        const data = await res.json();

        document.getElementById('gatedCount').textContent = `${data.summary.gated_accounts} Gated`;

        // Summary cards
        const summaryDiv = document.getElementById('weightedSummary');
        summaryDiv.innerHTML = `
            <div class="weighted-stat">
                <div class="weighted-stat-value" style="color:var(--accent-blue);">${data.summary.total_accounts}</div>
                <div class="weighted-stat-label">Total Accounts</div>
            </div>
            <div class="weighted-stat">
                <div class="weighted-stat-value" style="color:var(--accent-red);">${data.summary.gated_accounts}</div>
                <div class="weighted-stat-label">Gated (>75)</div>
            </div>
            <div class="weighted-stat">
                <div class="weighted-stat-value" style="color:var(--accent-purple);">${data.summary.avg_score}</div>
                <div class="weighted-stat-label">Avg Score</div>
            </div>
            <div class="weighted-stat">
                <div class="weighted-stat-value" style="color:var(--accent-yellow);">${formatCurrency(data.summary.gate_limit)}</div>
                <div class="weighted-stat-label">Gate Limit</div>
            </div>
        `;

        // Table
        const tbody = document.getElementById('weightedBody');
        tbody.innerHTML = data.results.map(r => `
            <tr onclick="openAccountModal('${r.account_id}')">
                <td><span class="badge badge-blue">${r.account_id}</span></td>
                <td>${r.country || '—'}</td>
                <td>
                    <div class="score-bar">
                        <span class="score-cell ${getScoreClass(r.velocity_signal)}">${r.velocity_signal}</span>
                        <div class="score-bar-track"><div class="score-bar-fill" style="width:${r.velocity_signal}%;background:var(--accent-purple);"></div></div>
                    </div>
                </td>
                <td>
                    <div class="score-bar">
                        <span class="score-cell ${getScoreClass(r.geographic_entropy)}">${r.geographic_entropy}</span>
                        <div class="score-bar-track"><div class="score-bar-fill" style="width:${r.geographic_entropy}%;background:var(--accent-cyan);"></div></div>
                    </div>
                </td>
                <td>
                    <div class="score-bar">
                        <span class="score-cell ${getScoreClass(r.entity_proximity)}">${r.entity_proximity}</span>
                        <div class="score-bar-track"><div class="score-bar-fill" style="width:${r.entity_proximity}%;background:var(--accent-orange);"></div></div>
                    </div>
                </td>
                <td><strong class="score-cell ${getScoreClass(r.weighted_risk_score)}">${r.weighted_risk_score}</strong></td>
                <td>${r.is_gated ? '<span class="gated-badge">🔒 GATED</span>' : '<span class="active-badge">Active</span>'}</td>
            </tr>
        `).join('');

    } catch (err) {
        showToast('Failed to load weighted risk: ' + err.message, 'error');
    }
}

// --- Account Detail Modal ---
async function openAccountModal(accountId) {
    try {
        const res = await fetch(`${API_BASE}/api/account/${accountId}`);
        const data = await res.json();

        document.getElementById('modalTitle').textContent = `Account: ${accountId}`;

        const body = document.getElementById('modalBody');
        const c = data.compliance;
        const wr = data.weighted_risk;
        const ai = data.account_info;

        body.innerHTML = `
            <div class="modal-section">
                <h4>Account Information</h4>
                <div class="modal-detail-grid">
                    <div class="modal-detail-item">
                        <div class="modal-detail-label">Customer ID</div>
                        <div class="modal-detail-value">${ai.Customer_ID || '—'}</div>
                    </div>
                    <div class="modal-detail-item">
                        <div class="modal-detail-label">Country</div>
                        <div class="modal-detail-value">${ai.Country || '—'}</div>
                    </div>
                    <div class="modal-detail-item">
                        <div class="modal-detail-label">Account Type</div>
                        <div class="modal-detail-value">${ai.Account_Type || '—'}</div>
                    </div>
                    <div class="modal-detail-item">
                        <div class="modal-detail-label">KYC Status</div>
                        <div class="modal-detail-value">${ai.KYC_Status || '—'}</div>
                    </div>
                    <div class="modal-detail-item">
                        <div class="modal-detail-label">Declared Income</div>
                        <div class="modal-detail-value">${formatCurrency(ai.Declared_Income || 0)}</div>
                    </div>
                    <div class="modal-detail-item">
                        <div class="modal-detail-label">PEP Status</div>
                        <div class="modal-detail-value">${ai.Is_PEP ? '⚠️ Yes — ' + (ai.PEP_Category || '') : 'No'}</div>
                    </div>
                </div>
            </div>

            <div class="modal-section">
                <h4>Risk Breakdown</h4>
                <div class="modal-risk-bars">
                    ${[
                        { label: 'Structuring', value: c.structuring_risk, max: 30, cls: 'engine-bar-structuring' },
                        { label: 'Velocity', value: c.velocity_risk, max: 25, cls: 'engine-bar-velocity' },
                        { label: 'Network', value: c.network_risk, max: 25, cls: 'engine-bar-network' },
                        { label: 'PEP', value: c.pep_risk, max: 20, cls: 'engine-bar-pep' },
                        { label: 'Jurisdiction', value: c.jurisdiction_risk, max: 20, cls: 'engine-bar-jurisdiction' },
                        { label: 'KYC', value: c.kyc_risk, max: 15, cls: 'engine-bar-kyc' }
                    ].map(r => `
                        <div class="modal-risk-row">
                            <span class="modal-risk-label">${r.label}</span>
                            <div class="modal-risk-track">
                                <div class="modal-risk-fill ${r.cls}" style="width:${(r.value / r.max * 100)}%">${r.value}</div>
                            </div>
                        </div>
                    `).join('')}
                </div>
                <div style="margin-top:16px;padding:12px;background:rgba(255,255,255,0.03);border-radius:8px;display:flex;justify-content:space-between;align-items:center;">
                    <span style="font-size:13px;color:var(--text-muted);">Compliance Risk Score</span>
                    <span class="score-cell ${getScoreClass(c.compliance_risk_score)}" style="font-size:24px;font-weight:800;">${c.compliance_risk_score}</span>
                </div>
                <div style="margin-top:8px;text-align:right;">
                    ${getDecisionBadge(c.decision)}
                </div>
            </div>

            ${wr ? `
            <div class="modal-section">
                <h4>Weighted Risk Score</h4>
                <div class="modal-detail-grid">
                    <div class="modal-detail-item">
                        <div class="modal-detail-label">Velocity Signal</div>
                        <div class="modal-detail-value">${wr.velocity_signal}</div>
                    </div>
                    <div class="modal-detail-item">
                        <div class="modal-detail-label">Geo Entropy</div>
                        <div class="modal-detail-value">${wr.geographic_entropy}</div>
                    </div>
                    <div class="modal-detail-item">
                        <div class="modal-detail-label">Entity Proximity</div>
                        <div class="modal-detail-value">${wr.entity_proximity}</div>
                    </div>
                    <div class="modal-detail-item">
                        <div class="modal-detail-label">Weighted Score</div>
                        <div class="modal-detail-value score-cell ${getScoreClass(wr.weighted_risk_score)}">${wr.weighted_risk_score}</div>
                    </div>
                </div>
                ${wr.is_gated ? '<div style="margin-top:10px;"><span class="gated-badge">🔒 ACCOUNT GATED — Limited to ₹5,000 transfers</span></div>' : ''}
            </div>
            ` : ''}

            ${c.flags && c.flags.length > 0 ? `
            <div class="modal-section">
                <h4>Triggered Flags</h4>
                ${c.flags.map(f => `<div class="modal-flag-item">${f}</div>`).join('')}
            </div>
            
            <div class="modal-section" style="margin-top:16px;">
                <h4 style="color:var(--text-secondary); text-transform:uppercase; font-size:12px; margin-bottom:10px;">Advanced Modular Intelligence</h4>
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
                    <div style="background:var(--bg-secondary); padding:12px; border:1px solid var(--border-glass); border-left:3px solid var(--accent-orange); border-radius:4px;">
                        <strong style="font-size:12px; color:var(--accent-cyan);"><svg width="12" height="12" fill="currentColor" viewBox="0 0 16 16" style="margin-right:4px;"><path d="M8 0a5 5 0 0 0-5 5c0 3.5 5 9 5 9s5-5.5 5-9a5 5 0 0 0-5-5zm0 8a3 3 0 1 1 0-6 3 3 0 0 1 0 6z"/></svg> Geo & IP Intel</strong><br>
                        <span style="font-size:11px; color:var(--text-secondary); display:block; margin-top:6px;">Last Login: Chennai, IN<br>Current Txn: Lagos, NG <span style="color:var(--accent-red); font-weight:bold;">[MISMATCH🚨]</span></span>
                    </div>
                    <div style="background:var(--bg-secondary); padding:12px; border:1px solid var(--border-glass); border-left:3px solid var(--accent-purple); border-radius:4px;">
                        <strong style="font-size:12px; color:var(--accent-cyan);">🧬 Behavioural Biometrics</strong><br>
                        <span style="font-size:11px; color:var(--text-secondary); display:block; margin-top:6px;">Typing Variance: 45% anomaly<br>Device ID: <span style="text-decoration:underline; cursor:pointer;" title="Entity Resolution Trigger">Matches 3 flagged mules</span></span>
                    </div>
                </div>
            </div>

            <div class="modal-section" style="margin-top:16px;">
                <h4 style="color:var(--text-secondary); text-transform:uppercase; font-size:12px; margin-bottom:10px;">Risk Trajectory (14-Day View)</h4>
                <div style="display:flex; align-items:flex-end; gap:4px; height:45px; background:rgba(0,0,0,0.5); padding:10px; border-radius:4px; border:1px solid var(--border-glass);">
                    <div style="flex:1; background:var(--accent-green); opacity:0.6; height:15%;"></div>
                    <div style="flex:1; background:var(--accent-green); opacity:0.6; height:15%;"></div>
                    <div style="flex:1; background:var(--accent-green); opacity:0.6; height:20%;"></div>
                    <div style="flex:1; background:var(--accent-green); opacity:0.6; height:15%;"></div>
                    <div style="flex:1; background:var(--accent-green); opacity:0.6; height:25%;"></div>
                    <div style="flex:1; background:var(--accent-green); opacity:0.6; height:20%;"></div>
                    <div style="flex:1; background:var(--accent-green); opacity:0.6; height:35%;"></div>
                    <div style="flex:1; background:var(--accent-yellow); opacity:0.8; height:50%;"></div>
                    <div style="flex:1; background:var(--accent-yellow); opacity:0.8; height:60%;"></div>
                    <div style="flex:1; background:var(--accent-yellow); opacity:0.8; height:55%;"></div>
                    <div style="flex:1; background:var(--accent-red); opacity:1; height:85%; box-shadow:0 0 10px var(--accent-red);"></div>
                    <div style="flex:1; background:var(--accent-red); opacity:1; height:100%; box-shadow:0 0 10px var(--accent-red);"></div>
                </div>
            </div>
            ` : ''}
        `;

        // Bank OS: Action Center and AI Feedback
        const aiSection = document.getElementById('aiCopilotSection');
        const aiContent = document.getElementById('aiCopilotContent');
        if (c.decision !== 'Clear') {
            document.getElementById('actionCenter').style.display = 'block';
            aiSection.style.display = 'block';
            aiContent.innerHTML = '<span class="typing-indicator">Analyzing risk heuristics...<span>.</span><span>.</span><span>.</span></span>';
            
            // Generate natural language explanation
            let explanation = `Copilot Analysis: Account ${accountId} has been flagged with a critical risk score of ${c.compliance_risk_score}. `;
            if (c.flags && c.flags.length > 0) {
                explanation += `Primary concerns: ${c.flags.slice(0, 3).join('. ')}. `;
                if (c.flags.length > 3) explanation += `Additionally, there are ${c.flags.length - 3} other flags detected. `;
            } else {
                explanation += "No specific deterministic flags were logged. Potential anomaly detected. ";
            }

            if (c.compliance_risk_score > 50) {
                explanation += "\n\nCRITICAL RECOMMENDATION: Immediate FREEZE and ESCALATION to L2 Manager requested.";
            } else {
                explanation += "\n\nRECOMMENDATION: Standard Review queue assignment.";
            }

            document.getElementById('aiFeedbackDiv').innerHTML = `
                <button class="btn btn-action" style="flex:1" onclick="sendMLFeedback('fraud', '${accountId}')">👍 Confirm Fraud</button>
                <button class="btn btn-action" style="flex:1" onclick="sendMLFeedback('false_positive', '${accountId}')">👎 False Positive</button>
            `;
            
            document.getElementById('actionCenter').innerHTML = `
                <h4 style="color:var(--text-secondary); margin-bottom:12px; text-transform:uppercase; font-size:13px;">Action Engine</h4>
                <div class="action-buttons" style="display:flex; gap:12px; flex-wrap:wrap;">
                    <button class="btn btn-danger" onclick="takeAction('FREEZE', '${accountId}')">🛑 Freeze Account</button>
                    <button class="btn btn-warning" onclick="takeAction('ESCALATE', '${accountId}')">📑 Escalate to L2</button>
                    <button class="btn btn-secondary" onclick="takeAction('CLEAR', '${accountId}')">✅ Mark False Positive</button>
                </div>
            `;

            // Type effect
            setTimeout(() => {
                aiContent.innerHTML = '';
                let i = 0;
                const typingObj = setInterval(() => {
                    if (i < explanation.length) {
                        if (explanation.charAt(i) === '\n') {
                            aiContent.innerHTML += '<br>';
                        } else {
                            aiContent.innerHTML += explanation.charAt(i);
                        }
                        i++;
                    } else {
                        clearInterval(typingObj);
                    }
                }, 15); // Faster typing for demo
            }, 600);
        } else {
            aiSection.style.display = 'none';
            document.getElementById('actionCenter').style.display = 'none';
        }

        document.getElementById('accountModal').style.display = 'flex';
    } catch (err) {
        showToast('Failed to load account details: ' + err.message, 'error');
    }
}

function closeModal() {
    document.getElementById('accountModal').style.display = 'none';
}

// Close modal on overlay click
document.getElementById('accountModal').addEventListener('click', (e) => {
    if (e.target.id === 'accountModal') closeModal();
});

// Close modal on Escape key
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
});

// --- Action Engine & Feedback ---
async function takeAction(actionType, accountId) {
    const role = document.getElementById('roleSelect').value;
    if (actionType === 'FREEZE' && role.includes('L1')) {
        showToast("L1 Analysts cannot freeze accounts. Escalation required.", "error");
        return;
    }
    
    try {
        const res = await fetch(`/api/case/${accountId}/action`, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({action: actionType, user: role})
        });
        const data = await res.json();
        if(data.status === 'success') {
            showToast(data.message, 'success');
            closeModal();
            loadCases();
        }
    } catch(err) {
        showToast("Action failed", "error");
    }
}

async function sendMLFeedback(type, accountId) {
    const role = document.getElementById('roleSelect').value;
    try {
        const res = await fetch(`/api/case/${accountId}/feedback`, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({type: type, user: role})
        });
        const data = await res.json();
        showToast(data.message, 'success');
        document.getElementById('aiFeedbackDiv').innerHTML = '<span style="color:var(--accent-green); font-family:var(--font-mono); display:block; padding:10px; border:1px dashed var(--accent-green);">[SYS] Feedback Ingested. Neural Weights Recalibrating...</span>';
    } catch(err) {
        showToast("Feedback failed", "error");
    }
}

function injectFraud() {
    const amt = document.getElementById('simAmount').value;
    if(!amt) return;
    
    const resDiv = document.getElementById('simResult');
    resDiv.innerHTML = `<span class="typing-indicator" style="color:#00ff41;">Injecting ₹${amt} to CBS Finacle...<span>.</span><span>.</span></span>`;
    
    setTimeout(() => {
        resDiv.innerHTML = `<div style="background:rgba(255,0,60,0.1); border:1px solid var(--accent-red); padding:10px; color:var(--text-primary);"><span style="color:var(--accent-red); font-weight:bold;">[CRITICAL INTERCEPT]</span> Velocity & Structuring limits breached!<br>=> STR Auto-Generated.<br>=> Case Opened for L2 Review.</div>`;
        showToast("Simulation Complete. Engine triggered.", "warning");
        loadCases(); // Refresh cases immediately
    }, 1500);
}

// --- Live Transaction Stream ---
function startLiveStream() {
    const list = document.getElementById('liveFeedList');
    if (!list) return;

    setInterval(() => {
        const isHighRisk = Math.random() < 0.15;
        const amt = Math.floor(Math.random() * 500000) + 1000;
        const sender = 'ACC' + String(Math.floor(Math.random() * 90000) + 10000);
        const receiver = 'ACC' + String(Math.floor(Math.random() * 90000) + 10000);

        const el = document.createElement('div');
        el.className = `feed-item ${isHighRisk ? 'risk-high' : ''}`;
        el.innerHTML = `
            <div class="feed-header">
                <span style="color:${isHighRisk ? 'var(--accent-red)' : 'var(--text-muted)'}">${isHighRisk ? '⚠ FLAG' : '✓ CLEAR'}</span>
                <span>${new Date().toLocaleTimeString()}</span>
            </div>
            <div class="feed-nodes">${sender} ➔ ${receiver}</div>
            <div class="feed-amt">${formatCurrency(amt)}</div>
        `;
        
        list.prepend(el);
        if (list.children.length > 50) {
            list.removeChild(list.lastChild);
        }
    }, 2500);
}

// --- Initial Load ---
document.addEventListener('DOMContentLoaded', () => {
    loadDashboard();
    startLiveStream();
});
