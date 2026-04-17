require('dotenv').config();
const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { GoogleGenerativeAI } = require('@google/generative-ai');

/* ── STARTUP CHECKS ── */
if (!process.env.GEMINI_API_KEY) {
    console.error('FATAL: GEMINI_API_KEY is not set in .env — exiting.');
    process.exit(1);
}
if (!process.env.WEATHER_API_KEY) {
    console.warn('WARN: WEATHER_API_KEY not set — weather context will be skipped.');
}

const app = express();
app.use(cors());
app.use(express.json());

/* ── RATE LIMITING ── */
const analyzeLimiter = rateLimit({
    windowMs: 60 * 1000,   // 1 minute
    max: 5,                 // max 5 analysis requests per minute per IP
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please wait a moment before trying again.' }
});

/* ── AI INIT ── */
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

/* ── SIMULATED SENSOR DATA ── */
let latestSensorData = { temp: 28.5, hum: 60, ph: 6.8, moist: 45, ldr: 75 };

setInterval(() => {
    latestSensorData = {
        temp:  parseFloat((latestSensorData.temp  + (Math.random() - 0.5) * 0.5).toFixed(1)),
        hum:   Math.min(100, Math.max(0, Math.floor(latestSensorData.hum   + (Math.random() * 4  - 2)))),
        ph:    parseFloat((latestSensorData.ph    + (Math.random() - 0.5) * 0.1).toFixed(1)),
        moist: Math.min(100, Math.max(0, Math.floor(latestSensorData.moist + (Math.random() * 4  - 2)))),
        ldr:   Math.min(100, Math.max(0, Math.floor(latestSensorData.ldr   + (Math.random() * 6  - 3))))
    };
    console.log('Simulated Arduino data:', latestSensorData);
}, 3000);

/* ── HELPER: sanitize a string for prompt injection ── */
function sanitizeForPrompt(value, maxLen = 100) {
    if (value == null) return '';
    return String(value)
        .slice(0, maxLen)
        .replace(/[`{}$<>]/g, '')   // strip template / script chars
        .trim();
}

/* ── ROUTES ── */

// Live sensor feed
app.get('/api/sensors', (req, res) => {
    res.json(latestSensorData);
});

// AI analysis
app.post('/api/analyze', analyzeLimiter, async (req, res) => {
    const { crop, location, sensors } = req.body;

    /* ── INPUT VALIDATION ── */
    if (!crop || typeof crop !== 'string' || !crop.trim()) {
        return res.status(400).json({ error: 'Missing or invalid field: crop' });
    }
    if (!location || typeof location !== 'string' || !location.trim()) {
        return res.status(400).json({ error: 'Missing or invalid field: location' });
    }
    if (!sensors || typeof sensors !== 'object') {
        return res.status(400).json({ error: 'Missing or invalid field: sensors' });
    }

    const SENSOR_RANGES = {
        temp:  { min: -10,  max: 60  },
        hum:   { min: 0,    max: 100 },
        ph:    { min: 0,    max: 14  },
        moist: { min: 0,    max: 100 },
        ldr:   { min: 0,    max: 100 }
    };

    for (const [key, { min, max }] of Object.entries(SENSOR_RANGES)) {
        const val = parseFloat(sensors[key]);
        if (isNaN(val) || val < min || val > max) {
            return res.status(400).json({ error: `Sensor value out of range: ${key} (${min}–${max})` });
        }
    }

    /* ── SANITIZE FOR PROMPT ── */
    const safeCrop     = sanitizeForPrompt(crop,     80);
    const safeLocation = sanitizeForPrompt(location, 80);
    const safeTemp     = parseFloat(sensors.temp).toFixed(1);
    const safeHum      = Math.round(sensors.hum);
    const safePh       = parseFloat(sensors.ph).toFixed(1);
    const safeMoist    = Math.round(sensors.moist);
    const safeLdr      = Math.round(sensors.ldr);

    console.log(`\n--- AI Analysis request: ${safeCrop} in ${safeLocation} ---`);

    /* ── FETCH WEATHER (optional enrichment) ── */
    let weatherContext = 'External weather data unavailable.';
    if (process.env.WEATHER_API_KEY) {
        try {
            const weatherRes = await fetch(
                `https://api.openweathermap.org/data/2.5/weather?q=${encodeURIComponent(safeLocation)}&units=metric&appid=${process.env.WEATHER_API_KEY}`
            );
            const weatherData = await weatherRes.json();
            if (weatherData.weather) {
                weatherContext = `Current external weather: ${weatherData.weather[0].description}, ` +
                    `${weatherData.main.temp}°C, ${weatherData.main.humidity}% humidity.`;
                console.log('Weather context:', weatherContext);
            }
        } catch (e) {
            console.warn('Could not fetch weather — proceeding without it.');
        }
    }

    /* ── BUILD PROMPT ── */
    const prompt = `
You are an expert agricultural AI assistant. Analyse the farm conditions below and respond ONLY with a valid JSON object. No markdown, no explanations.

Crop: ${safeCrop}
Location: ${safeLocation}

Regional Weather: ${weatherContext}

Sensor Data:
- Temperature: ${safeTemp}°C
- Humidity: ${safeHum}%
- Soil pH: ${safePh}
- Soil Moisture: ${safeMoist}%
- Light Intensity: ${safeLdr}%

Return STRICT JSON:

{
  "verdict": "2-3 word verdict",
  "score": 0,

  "score_breakdown": {
    "temperature": "Good | Moderate | Poor",
    "humidity": "Good | Moderate | Poor",
    "soil_moisture": "Good | Moderate | Poor",
    "pH": "Good | Moderate | Poor",
    "light": "Good | Moderate | Poor"
  },

  "recommended_crops": [
    { "name": "Crop", "confidence": 0 }
  ],

  "disease_risk": {
    "level": "Low | Medium | High",
    "primary_threat": "Most likely disease",
    "other_possible": [
      { "name": "Disease", "probability": 0 }
    ],
    "prevention": "One practical prevention step"
  },

  "future_risk": {
    "next_3_days": "Prediction using weather + current conditions"
  },

  "fertilizer_plan": [
    "Fertilizer suggestion 1",
    "Fertilizer suggestion 2"
  ],

  "irrigation_advice": "Clear irrigation advice",

  "priority_action": "MOST important action farmer should take now",

  "action_items": [
    "Step 1",
    "Step 2",
    "Step 3"
  ],

  "weekly_plan": [
    "Day 1 action",
    "Day 3 action",
    "Day 5 action"
  ],

  "yield_estimate": {
    "expected": "e.g. 3 tons/hectare",
    "confidence": "low | medium | high"
  }
}
`;

    /* ── CALL AI ── */
    try {
        const model = genAI.getGenerativeModel({ model: 'gemini-3-flash-preview' });
        const result = await model.generateContent(prompt);
        let text = result.response.text().replace(/```json|```/g, '').trim();

        let aiResponse;
        try {
            aiResponse = JSON.parse(text)

        } catch (e) {
            console.warn("Invalid AI JSON:", text);
            return res.status(500).json({ error: "AI response format error. Try again." });
        }
        console.log('AI response received successfully.');
        res.json(aiResponse);
    } catch (error) {
        console.error('AI Error:', error.message || error);
        res.status(500).json({ error: 'AI analysis failed. Please try again.' });
    }
});

app.listen(3000, () => {
    console.log('AgriSense server running → http://localhost:3000');
});