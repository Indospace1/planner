// Ported from 2d_floorplan. Models, styles, lighting, limits and timeouts: config/ai.js (render).
// API key: GEMINI_API_KEY in .env.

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

// Connect-style middleware:
//   GET  /api/render/models -> { defaultModel, models, styles, lighting }   (lists for the render dialog)
//   POST /api/render        -> { image: <base64>, mediaType, model?, style, lighting, prompt, summary }
// ai = resolveAiConfig(env) from config/ai.js
export function renderMiddleware(ai) {
  const { model: defaultModel, models, styles, lighting: lights, settings = [], timeoutMs, maxImageBytes, imageSize } = ai.render;
  const apiKey = ai.apiKey, referer = ai.referer;
  const allowedIds = new Set([...models.map(m => m.id), defaultModel]);
  const modelList = models.some(m => m.id === defaultModel)
    ? models
    : [{ id: defaultModel, label: `${defaultModel} (Default)` }, ...models];
  const pick = (list, id) => list.find(x => x.id === id) || list[0];
  const options = list => list.map(({ id, label }) => ({ id, label }));

  return async (req, res, next) => {
    const pathname = new URL(req.url, 'http://local').pathname;
    if (pathname === '/api/render/models') {
      if (req.method !== 'GET') return send(res, 405, { error: 'GET only' });
      return send(res, 200, { defaultModel, models: options(modelList), styles: options(styles), lighting: options(lights), settings: options(settings) });
    }
    if (pathname !== '/api/render') return next();
    if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
    const key = apiKey;
    if (!key) {
      return send(res, 503, { error: 'No Gemini API key on the server. Put GEMINI_API_KEY in .env and restart.' });
    }
    try {
      const { image, mediaType = 'image/png', model: reqModel = '', style = '', lighting = '', prompt = '', summary = '', materials = '', setting = '', hasWalls = true, size = '' } = JSON.parse(await readBody(req, maxImageBytes));
      const chosenModel = reqModel && allowedIds.has(String(reqModel).trim()) ? String(reqModel).trim() : defaultModel;
      if (!image || !['image/jpeg', 'image/png', 'image/webp'].includes(mediaType)) {
        return send(res, 400, { error: 'Expected a base64 PNG, JPEG, or WebP 3D viewport snapshot.' });
      }

      const styleText = pick(styles, style).prompt;
      const lightText = pick(lights, lighting).prompt;
      const settingText = settings.length ? pick(settings, setting).prompt : '';
      const direction = String(prompt).trim();
      const instruction = [
        'Transform this 3D architectural space-planner viewport screenshot into a photorealistic architectural render.',
        'STRICT LAYOUT PRESERVATION: Keep the EXACT camera angle, perspective, walls, doors, windows, pool/deck/outdoor zones, and EVERY furniture item in its exact position, orientation, silhouette, and finish/fabric color. Do NOT move, remove, resize or add furniture.',
        settingText ? `Setting: ${settingText}` : '',
        // Without walls the snapshot has nothing to measure against: the model tends to shrink the space into a
        // toy-like platform or invent an arbitrary backdrop.
        !hasWalls ? [
          'HUMAN SCALE: This model has no walls, so judge every size from the furniture, which is true to real life:',
          'seat height about 0.45 m, dining tables 0.75 m and bar tables 1.05 m high, a lounge chair about 0.8 m wide, a standing adult about 1.7 m, a door 2.1 m high.',
          size ? `The floor area is ${size}; render it at that real size, with the camera at a natural eye level or elevated architectural height.` : '',
          'Everything added around the floor (planting, paving, walls, buildings, horizon, sky) must match that scale and sit at a believable distance. Do not shrink the space into a scale model, diorama or floating platform, and do not add railings, balustrades or a rooftop unless the setting asks for them.',
        ].filter(Boolean).join(' ') : '',
        `Style: ${styleText}`,
        `Lighting: ${lightText}`,
        summary ? `Scene context: ${summary}` : '',
        materials ? `Exact Product & Surface Materials (render each material with realistic texture, weave, wood grain, metal sheen, or fabric softness on its matching object):\n${materials}` : '',
        direction
          ? `USER DIRECTION (takes priority over Style and Lighting for setting, ambience, decor props and people, but never moves or changes the furniture): ${direction}\nIf it asks for people, add realistic people at correct human scale using the furniture naturally (sitting on the seats, not hiding the products). If it names a venue (hotel, villa, restaurant), make the surroundings and ambience match it.`
          : 'Do not add people.',
        'Remove any 3D viewport grid lines, colored origin axes, or UI selection gizmos so the final image looks like a clean real-world photograph.',
      ].filter(Boolean).join('\n');

      const refHeader = referer || req.headers.referer || req.headers.origin || 'http://localhost:5173/';
      const endpoint = `${ai.apiBase}/models/${encodeURIComponent(chosenModel)}:generateContent`;
      const modelConfig = models.find(m => m.id === chosenModel)?.generationConfig || {};
      const call = (withExtras) => fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key,
          Referer: refHeader,
        },
        body: JSON.stringify({
          contents: [{
            role: 'user',
            parts: [
              { inline_data: { mime_type: mediaType, data: image } },
              { text: instruction },
            ],
          }],
          generationConfig: {
            responseModalities: ['IMAGE', 'TEXT'],
            ...(withExtras ? { ...(imageSize ? { imageConfig: { imageSize } } : {}), ...modelConfig } : {}),
          },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      // Ask for imageSize (2K) and the model's own settings; a model that rejects them is asked again without.
      const hasExtras = Boolean(imageSize) || Object.keys(modelConfig).length > 0;
      let upstream = await call(hasExtras);
      if (hasExtras && upstream.status === 400) upstream = await call(false);

      const data = await upstream.json().catch(() => ({}));
      if (!upstream.ok) {
        const apiMsg = data?.error?.message || `Gemini Render API returned ${upstream.status}`;
        const status = upstream.status === 401 || upstream.status === 403 ? 401
          : upstream.status === 429 ? 429
          : upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502;
        return send(res, status, { error: apiMsg });
      }

      const parts = data?.candidates?.[0]?.content?.parts || [];
      const imgPart = parts.find(p => p.inlineData?.data || p.inline_data?.data);
      const inline = imgPart?.inlineData || imgPart?.inline_data;
      if (!inline?.data) {
        const textMsg = parts.find(p => typeof p.text === 'string')?.text;
        return send(res, 502, { error: textMsg || 'Gemini did not return a rendered image. Try adjusting the prompt.' });
      }
      const note = parts.find(p => typeof p.text === 'string')?.text || '';
      return send(res, 200, {
        image: inline.data,
        mimeType: inline.mimeType || inline.mime_type || 'image/png',
        model: chosenModel,
        note,
      });
    } catch (err) {
      const status = err?.status ?? 500;
      return send(res, status >= 400 && status < 600 ? status : 500, { error: err?.name === 'TimeoutError' ? 'AI render timed out.' : (err?.message ?? 'Render failed') });
    }
  };
}
