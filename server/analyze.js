// Ported from 2d_floorplan. Model, limits and timeouts: config/ai.js (analyze). API key: GEMINI_API_KEY in .env.

const point = { type: 'object', additionalProperties: false, required: ['x', 'y'], properties: { x: { type: 'integer' }, y: { type: 'integer' } } };

export const PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'dimensions', 'reference_objects', 'size_estimate', 'walls', 'openings', 'rooms', 'zones', 'notes'],
  properties: {
    title: {
      type: 'string',
      description: 'A short name for this plan as a space in the planner, 2 to 5 words.',
    },
    dimensions: {
      type: 'array',
      description: 'Printed measurements read from the drawing, each with the two image points it spans.',
      items: {
        type: 'object', additionalProperties: false, required: ['label', 'p1', 'p2', 'meters', 'confidence'],
        properties: { label: { type: 'string' }, p1: point, p2: point, meters: { type: 'number' }, confidence: { type: 'string', enum: ['high', 'low'] } },
      },
    },
    reference_objects: {
      type: 'array',
      description: 'Standard-size fixtures and furniture measured in the image, used to recover the real scale when printed dimensions are unreadable.',
      items: {
        type: 'object', additionalProperties: false, required: ['kind', 'p1', 'p2'],
        properties: {
          kind: { type: 'string', enum: ['bed_length', 'bathtub_length', 'toilet_length', 'counter_depth', 'cooktop_width', 'refrigerator_width', 'door_leaf'] },
          p1: point, p2: point,
        },
      },
    },
    size_estimate: {
      type: 'object', additionalProperties: false, required: ['width_m', 'depth_m', 'basis'],
      description: 'Your own estimate of the real outer size of the building/site (outer bounding box of walls and outdoor zones), from printed dimensions and familiar object sizes.',
      properties: { width_m: { type: 'number' }, depth_m: { type: 'number' }, basis: { type: 'string' } },
    },
    walls: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['x1', 'y1', 'x2', 'y2', 'thickness_px', 'exterior', 'kind'],
        properties: {
          x1: { type: 'integer' }, y1: { type: 'integer' }, x2: { type: 'integer' }, y2: { type: 'integer' },
          thickness_px: { type: 'integer' }, exterior: { type: 'boolean' },
          kind: { type: 'string', enum: ['solid', 'railing', 'glass', 'fence'] },
        },
      },
    },
    openings: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['type', 'x', 'y', 'width_px'],
        properties: { type: { type: 'string', enum: ['door', 'window'] }, x: { type: 'integer' }, y: { type: 'integer' }, width_px: { type: 'integer' } },
      },
    },
    rooms: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['name', 'x', 'y'],
        properties: { name: { type: 'string' }, x: { type: 'integer' }, y: { type: 'integer' } },
      },
    },
    zones: {
      type: 'array',
      description: 'Outdoor ground areas drawn without enclosing full-height walls: terraces/decks/patios, pools, lawns/gardens, beach/sand, and walkways/paths.',
      items: {
        type: 'object', additionalProperties: false,
        required: ['type', 'name', 'x1', 'y1', 'x2', 'y2', 'surface', 'elevation_m', 'steps', 'railing'],
        properties: {
          type: { type: 'string', enum: ['deck', 'lawn', 'pool', 'sand', 'path'] },
          name: { type: 'string' },
          x1: { type: 'integer' }, y1: { type: 'integer' }, x2: { type: 'integer' }, y2: { type: 'integer' },
          surface: { type: 'string', enum: ['teak-deck', 'wpc-deck', 'pavers', 'concrete', 'tile-terra', 'grass', 'gravel', 'mulch', 'stone-light', 'sand'] },
          elevation_m: { type: 'number' },
          steps: { type: 'string', enum: ['none', 'north', 'east', 'south', 'west'] },
          railing: { type: 'boolean' },
        },
      },
    },
    notes: { type: 'string', description: 'Anything uncertain: unreadable dimensions, unclear walls, outdoor zones, assumptions.' },
  },
};

function toGeminiSchema(s) {
  if (!s || typeof s !== 'object') return s;
  if (Array.isArray(s)) return s.map(toGeminiSchema);
  const { additionalProperties, ...rest } = s;
  const out = {};
  for (const [k, v] of Object.entries(rest)) out[k] = toGeminiSchema(v);
  return out;
}

const GEMINI_RESPONSE_SCHEMA = toGeminiSchema(PLAN_SCHEMA);

const REVIEW_PROMPT = `Second pass. The first image is the original plan. The second image is the same plan with a first-pass analysis drawn on top: solid walls as red lines, railings/glass/fences as dashed purple/teal lines, outdoor zones (deck, pool, lawn, sand, path) as translucent labeled boxes, doors as orange circles, windows as blue circles, dimension spans as green lines. The first-pass JSON is below.
Review it against the plan and return the COMPLETE corrected result in the same format. Fix these: walls that are missing (especially closet, bath and partition walls; every indoor room must be enclosed), walls misclassified between solid and railing/glass/fence, missing or misaligned outdoor zones (pools, terraces, decks, patios, lawns, sand, walkways), missing or wrong doors and windows, and wrong or implausible dimension readings. Keep everything that is already correct. Coordinates stay in the pixels of the images.`;

const PROMPT = `You are reading an architectural floor plan or site/outdoor plan image for a 3D indoor/outdoor space-planning tool that rebuilds it at real-world size.
All coordinates are pixels in THIS image: origin top-left, x right, y down. Be as precise as you can; the image size is given below.

Return:
- title: a short name for this plan, 2 to 5 words, used as the space name in the planner. Use the drawing's printed title if it has one (e.g. "Villa Serena Ground Floor", "Unit 3B"), translated to English if needed. Otherwise describe it from what it contains, e.g. "2-Bedroom Apartment", "Beach Club Terrace", "Pool Villa". No file names, sheet numbers, scales or dates.
- dimensions: printed measurements you can read (dimension lines, chain dimensions, room sizes such as 3.50 x 4.20, wall lengths). For each give the two image points it spans (on the extension lines or tick marks, not on the text), its length in METERS (convert mm, cm, feet-inches to meters), and a confidence.
  Rules: Digits in small or blurry text are easy to misread (3/8, 1/7, 6/8/9, 4/9), so read each one carefully. Use only dimensions you can read clearly as "high". Mark any you are guessing as "low", and omit anything you cannot read at all.
  Check yourself: the segments of a dimension chain must add up to the overall dimension that spans them, and an overall dimension must be consistent with the sizes of the rooms inside it. If they do not add up, you misread a digit: re-read before answering, and mark the doubtful ones "low".
  Also sanity-check against real objects: a door is about 0.8 to 1.0 m wide, a bed 1.4 to 2.0 m wide. If a dimension implies a door wider than 1.3 m, it is probably misread.
- reference_objects: 5 to 10 standard-size items measured as exactly as you can, each as two image points spanning the stated dimension: bed_length (head to foot of a queen or king bed, about 2.0 m), bathtub_length (a standard tub, 1.5 m), toilet_length (back of tank to front of bowl, 0.7 m), counter_depth (kitchen or vanity counter front to back, 0.6 m), cooktop_width, refrigerator_width, door_leaf (door slab width). Pick items that are clearly drawn, spread across the plan, and measure only the one dimension named.
- size_estimate: the real-world width (x direction) and depth (y direction) in meters of the overall plan bounding box (building + outdoor zones). Judge it from the printed dimensions AND from familiar objects (doors 0.9 m, beds 1.5 to 2.0 m wide, kitchen counters 0.6 m deep, bath tubs 1.5 m long, sun loungers ~2.0 m long). Where the two disagree, trust the objects. Say which you used in basis.
- walls: ALL structural walls, interior partitions, AND outdoor linear edges (railings, glass balustrades, fences) as centerline segments with thickness in pixels and kind:
  - "solid": full-height exterior walls, interior room walls, and closet/bath/pantry partitions. Every indoor room, closet, bath and hall must be fully enclosed by solid wall segments on all of its sides (an open-plan area may leave an opening where it joins the next space). For hollow walls drawn as two parallel lines, put the centerline halfway between them and give the full thickness. Split a wall where another wall meets it or changes direction. Doors and windows are openings, not wall gaps: the solid wall runs continuously through them.
  - "railing": metal/wood balcony, terrace, or deck railings (do NOT mark railings as solid walls).
  - "glass": frameless glass balustrades or pool glass fences.
  - "fence": garden/perimeter wood or slatted fences.
  Ignore furniture, fixtures, cabinets, stairs, hatching, text and dimension lines.
- openings: each door and window on a SOLID wall with its center point on the wall and its width along the wall in pixels. A door's width is the length of its leaf, not the radius of anything else. Measure each separately.
- rooms: each enclosed INDOOR room name with a point inside the room.
- zones: outdoor ground areas (terraces, decks, patios, balconies, verandas, swimming pools, lawns/gardens, beach/sand areas, walkways/paths). For each zone return an axis-aligned pixel bounding box (x1, y1, x2, y2), type ("deck", "lawn", "pool", "sand", or "path"), name (e.g. "Pool", "Terrace", "Garden"), best matching surface ("teak-deck", "wpc-deck", "pavers", "concrete", "tile-terra", "grass", "gravel", "mulch", "stone-light", "sand"), elevation_m (0 for flat patios/pools/lawns, or e.g. 0.45 for raised wooden decks), steps ("none" or the side "north"/"east"/"south"/"west" where steps descend from a raised deck), and railing (true if a raised deck has perimeter railings). Return [] if the plan has no outdoor areas.
- notes: anything uncertain.
Do not invent walls, zones, or measurements that are not on the drawing.`;

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > maxBytes) { reject(Object.assign(new Error('Image too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

// Starts a 200 JSON reply and writes a space every KEEPALIVE_MS until the answer is ready. Returns
// (status, body) => void: the real status rides in the body as { error, status } when it is an error.
const KEEPALIVE_MS = 10_000;
function keepAlive(res) {
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
  });
  res.write(' ');
  const timer = setInterval(() => res.write(' '), KEEPALIVE_MS);
  res.on('close', () => clearInterval(timer));
  return (status, body) => {
    clearInterval(timer);
    res.end(JSON.stringify(status >= 400 ? { ...body, status } : body));
  };
}

// Connect-style middleware: POST /api/analyze { image: <base64 jpeg/png>, mediaType, width, height, overlay?, previous? }
// ai = resolveAiConfig(env) from config/ai.js
export function analyzeMiddleware(ai) {
  const { model: chosenModel, maxOutputTokens, thinkingBudget, timeoutMs, maxImageBytes } = ai.analyze;
  const apiKey = ai.apiKey, referer = ai.referer;
  return async (req, res, next) => {
    if (!req.url?.startsWith('/api/analyze')) return next();
    if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
    const key = apiKey;
    if (!key) {
      return send(res, 503, { error: 'No Gemini API key on the server. Put GEMINI_API_KEY in .env and restart `npm run dev`.' });
    }
    let out = (status, body) => send(res, status, body);
    try {
      const { image, mediaType, width, height, overlay, previous } = JSON.parse(await readBody(req, maxImageBytes));
      if (!image || !['image/jpeg', 'image/png'].includes(mediaType)) return send(res, 400, { error: 'Expected a base64 jpeg or png.' });
      // Gemini can think for minutes; from here on the reply is held open with a space every few seconds so a
      // proxy in front (nginx 60s, Cloudflare 100s) does not time out with 504/524. Errors then go in the body.
      out = keepAlive(res);

      const parts = overlay && previous
        ? [
            { inline_data: { mime_type: mediaType, data: image } },
            { inline_data: { mime_type: 'image/jpeg', data: overlay } },
            { text: `${REVIEW_PROMPT}\n\nImage size: ${width} x ${height} pixels.\n\nFirst-pass JSON:\n${JSON.stringify(previous)}` },
          ]
        : [
            { inline_data: { mime_type: mediaType, data: image } },
            { text: `${PROMPT}\n\nImage size: ${width} x ${height} pixels.` },
          ];

      const refHeader = referer || req.headers.referer || req.headers.origin || 'http://localhost:5173/';
      const endpoint = `${ai.apiBase}/models/${encodeURIComponent(chosenModel)}:generateContent`;
      const upstream = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key,
          Referer: refHeader,
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: GEMINI_RESPONSE_SCHEMA,
            maxOutputTokens,
            thinkingConfig: { thinkingBudget },
          },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      const data = await upstream.json().catch(() => ({}));
      if (!upstream.ok) {
        const apiMsg = data?.error?.message || `Gemini API returned ${upstream.status}`;
        const status = upstream.status === 401 || upstream.status === 403 ? 401
          : upstream.status === 429 ? 429
          : upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502;
        return out(status, { error: apiMsg });
      }

      const candidate = data?.candidates?.[0];
      const finishReason = candidate?.finishReason;
      if (finishReason === 'SAFETY' || finishReason === 'PROHIBITED_CONTENT' || finishReason === 'BLOCKLIST') {
        return out(422, { error: 'The model declined to analyze this image.' });
      }
      if (finishReason === 'MAX_TOKENS') {
        return out(502, { error: 'The analysis was cut off. Try a simpler or smaller plan.' });
      }
      const text = candidate?.content?.parts?.find(p => typeof p.text === 'string' && !p.thought)?.text
        ?? candidate?.content?.parts?.find(p => typeof p.text === 'string')?.text;
      if (!text) return out(502, { error: 'No analysis returned from Gemini.' });
      out(200, JSON.parse(text));
    } catch (err) {
      const status = err?.status ?? 500;
      out(status >= 400 && status < 600 ? status : 500, { error: err?.message ?? 'Analysis failed' });
    }
  };
}
