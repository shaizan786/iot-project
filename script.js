/* ── API BASE URL ── */
const API_BASE = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
    ? 'http://localhost:3000'
    : '';

/* ── CROP LIST & CHIP GENERATION ── */
const CROPS = [
    'Tomato','Wheat','Rice','Maize','Potato','Onion','Grapes',
    'Cotton','Sugarcane','Soybean','Mango','Banana','Pomegranate',
    'Chilli','Turmeric','Ginger','Groundnut','Sunflower','Bajra','Jowar'
];

const chipGrid = document.getElementById('crop-chips');
CROPS.forEach(c => {
    const el = document.createElement('span');
    el.className = 'crop-chip';
    el.textContent = c;
    el.addEventListener('click', () => {
        document.getElementById('inp-crop').value = c;
        document.querySelectorAll('.crop-chip').forEach(x => x.classList.remove('active'));
        el.classList.add('active');
    });
    chipGrid.appendChild(el);
});

/* ── LIVE SENSOR FETCH ── */
async function fetchSensors() {
    try {
        const response = await fetch(`${API_BASE}/api/sensors`);
        const data = await response.json();

        // Update sensor tiles
        document.getElementById('sv-temp').textContent  = data.temp.toFixed(1);
        document.getElementById('sv-hum').textContent   = data.hum;
        document.getElementById('sv-ph').textContent    = data.ph.toFixed(1);
        document.getElementById('sv-wph').textContent   = data.wph != null ? data.wph.toFixed(1) : '—';
        document.getElementById('sv-moist').textContent = data.moist;
        document.getElementById('sv-ldr').textContent   = data.ldr;

        // Keep input fields in sync
        document.getElementById('inp-temp').value  = data.temp;
        document.getElementById('inp-hum').value   = data.hum;
        document.getElementById('inp-ph').value    = data.ph;
        document.getElementById('inp-moist').value = data.moist;
        document.getElementById('inp-ldr').value   = data.ldr;
    } catch {
        console.log('Could not fetch sensor data — is the server running?');
    }
}

// Only poll when the tab is visible
setInterval(() => { if (!document.hidden) fetchSensors(); }, 5000);

/* ── SMS LOG HELPER ── */
function addSmsLine(type, msg) {
    const log = document.getElementById('sms-log');
    const time = new Date().toTimeString().split(' ')[0];
    const span = document.createElement('span');
    span.className = `sms-line ${type}`;
    span.textContent = `[${time}] ${msg}`;
    log.appendChild(span);
    log.scrollTop = log.scrollHeight;
}

/* ── UI HELPERS ── */
function showError(message) {
    const section = document.getElementById('result-section');
    section.innerHTML = `
        <div class="result-card error-card">
            <p class="error-title">⚠️ Analysis Failed</p>
            <p class="error-body">${sanitize(message)}</p>
            <p class="error-hint">Check that the server is running, then try again.</p>
        </div>`;
    section.classList.add('show');
    try { section.scrollIntoView({ behavior: 'smooth' }); } catch { section.scrollIntoView(); }
}

/* ── MAIN ANALYSIS ── */
async function runAnalysis() {
    const crop     = document.getElementById('inp-crop').value.trim();
    const location = document.getElementById('inp-location').value.trim();

    if (!crop || !location) {
        alert('Please fill in both Crop and Location.');
        return;
    }

    const btn = document.getElementById('btn-go');
    btn.disabled = true;
    document.getElementById('loading-box').classList.add('show');
    document.getElementById('result-section').classList.remove('show');

    const sensors = {
        temp: parseFloat(document.getElementById('inp-temp').value),
        hum:   parseFloat(document.getElementById('inp-hum').value),
        ph:    parseFloat(document.getElementById('inp-ph').value),
        moist: parseFloat(document.getElementById('inp-moist').value),
        ldr:   parseFloat(document.getElementById('inp-ldr').value)
    };

    try {
        const response = await fetch(`${API_BASE}/api/analyze`, {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ crop, location, sensors })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || `Server error ${response.status}`);
        }

        renderRealResults(data, crop, location);

    } catch (err) {
        showError(err.message || 'Unknown error — check the console for details.');
    } finally {
        document.getElementById('loading-box').classList.remove('show');
        btn.disabled = false;
    }
}

// Attach button listener here instead of inline onclick in HTML
document.getElementById('btn-go').addEventListener('click', runAnalysis);

/* ── RESULT RENDERING ── */
function sanitize(value) {
    if (value == null) return '';
    const temp = document.createElement('div');
    temp.textContent = String(value);
    return temp.innerHTML;
}

function buildResultsHTML(aiData, crop, location) {

    const score = aiData.score ?? 0;
    const verdictClass = score >= 75 ? 'vp-great' : score >= 50 ? 'vp-okay' : 'vp-poor';

    const breakdownHtml = Object.entries(aiData.score_breakdown || {})
        .map(([k, v]) => `<li><strong>${sanitize(k)}:</strong> ${sanitize(v)}</li>`)
        .join('');

    const cropsHtml = (aiData.recommended_crops || [])
        .map(c => `<li>${sanitize(c.name)} (${c.confidence}%)</li>`)
        .join('');

    const fertHtml = (aiData.fertilizer_plan || [])
        .map(f => `<li>${sanitize(f)}</li>`)
        .join('');

    const weeklyHtml = (aiData.weekly_plan || [])
        .map(d => `<li>${sanitize(d)}</li>`)
        .join('');

    const actionsHtml = (aiData.action_items || [])
        .map(item => `<li><span class="rec-num">✓</span> ${sanitize(item)}</li>`)
        .join('');

    const disease = aiData.disease_risk || {};

    const yieldHtml = aiData.yield_estimate
        ? `<p><strong>🌾 Yield:</strong> ${sanitize(aiData.yield_estimate.expected)} (${sanitize(aiData.yield_estimate.confidence)})</p>`
        : '';

    return `
        <div class="section-label">AI Analysis Results</div>

        <div class="result-card">
            <h3>${sanitize(crop)} in ${sanitize(location)}</h3>

            <div class="verdict-pill ${verdictClass}">
                ${sanitize(aiData.verdict)} · ${score}/100
            </div>

            <div class="two-col">
                <div>
                    <p><strong>🎯 Priority:</strong> ${sanitize(aiData.priority_action)}</p>
                    <p><strong>💧 Irrigation:</strong> ${sanitize(aiData.irrigation_advice)}</p>
                    <p><strong>🔮 Future Risk:</strong> ${sanitize(aiData.future_risk?.next_3_days)}</p>
                    ${yieldHtml}
                </div>

                <div>
                    <p><strong>🌱 Recommended Crops:</strong></p>
                    <ul>${cropsHtml}</ul>
                </div>
            </div>

            <hr>

            <p><strong>🦠 Disease Risk (${sanitize(disease.level)}):</strong><br>
            Primary: ${sanitize(disease.primary_threat)}<br>
            Prevention: ${sanitize(disease.prevention)}</p>

            <p><strong>📊 Score Breakdown:</strong></p>
            <ul>${breakdownHtml}</ul>

            <p><strong>🧪 Fertilizer Plan:</strong></p>
            <ul>${fertHtml}</ul>

            <p><strong>⚡ Immediate Actions:</strong></p>
            <ul class="rec-list">${actionsHtml}</ul>

            <p><strong>📅 Weekly Plan:</strong></p>
            <ul>${weeklyHtml}</ul>
        </div>
    `;
}

function renderRealResults(aiData, crop, location) {
    const section = document.getElementById('result-section');
    if (!section) {
        console.error('renderRealResults: #result-section not found in DOM');
        return;
    }

    section.innerHTML = buildResultsHTML(aiData, crop, location);
    section.classList.add('show');

    try { section.scrollIntoView({ behavior: 'smooth' }); }
    catch { section.scrollIntoView(); }
}