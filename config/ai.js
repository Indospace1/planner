
export const AI_DEFAULTS = {
  // Gemini REST endpoint; requests go to `${apiBase}/models/<model>:generateContent`.
  apiBase: 'https://generativelanguage.googleapis.com/v1beta',

  // Import Drawing: reads walls, rooms, outdoor areas and dimensions from a plan image (two passes).
  analyze: {
    model: 'gemini-4-neon',
    maxOutputTokens: 65536,
    thinkingBudget: 4096,          // tokens the model may spend reasoning before it answers
    timeoutMs: 300_000,            // per pass
    maxImageBytes: 20 * 1024 * 1024,
  },

 
 
 
 
  // AI Render: turns a 3D view snapshot into a photorealistic image.
  render: {
    model: 'gemini-2.5-flash-image',
    timeoutMs: 120_000,
    maxImageBytes: 20 * 1024 * 1024,
    // Output resolution asked of Gemini ('1K', '2K' or '4K'). Models that do not support it get their default size.
    imageSize: '2K',
    // Models offered in the dialog. The default model is added at the top if it is not listed here.
    models: [
      // generationConfig: extra Gemini settings for this model only (merged over the shared ones).
      { id: 'gemini-nano-banana-3', label: 'Gemini Nano Banana 3', generationConfig: { thinkingConfig: { thinkingLevel: 'medium' }, imageConfig: { imageSize: '2K' } } },
      { id: 'gemini-nano-banana-2.1', label: 'Gemini Nano Banana 2.1' },
      { id: 'gemini-2.5-flash-image', label: 'Gemini 2.5 Flash Image (Fast)' },
      { id: 'gemini-3.1-flash-image', label: 'Gemini 3.1 Flash Image (Balanced)' },
      { id: 'gemini-3-pro-image', label: 'Gemini 3 Pro Image (High Detail)' },
      { id: 'gemini-3.1-flash-lite-image', label: 'Gemini 3.1 Flash Lite (Fastest)' },
    ],
    // The first entry of each list is the default.
    styles: [
      { id: 'architectural', label: 'Photorealistic Architectural', prompt: 'Photorealistic architectural visualization, crisp global illumination, natural materials, subtle ambient occlusion, shot on a 24mm tilt-shift architectural lens.' },
      { id: 'tropical', label: 'Tropical Resort / Villa', prompt: 'Luxury tropical Bali / resort villa architectural photography, lush palm and frangipani foliage in the background, warm natural teak grain, clear turquoise pool water with subtle caustics.' },
      { id: 'coastal', label: 'Modern Coastal Beach Club', prompt: 'Modern coastal beach club photography, soft ocean breeze atmosphere, sun-bleached stone and teak textures, bright Mediterranean sky.' },
      { id: 'minimalist', label: 'Minimalist Editorial', prompt: 'Clean minimalist architectural digest editorial photography, calm neutral palette, refined matte textures, balanced soft shadows.' },
      { id: 'hospitality', label: 'Warm Hospitality Lounge', prompt: 'High-end boutique hotel & outdoor lounge photography, inviting styled cushions, subtle warm accent lighting, refined outdoor landscaping.' },
    ],
    // Where the space is. 'auto' lets the model judge from the picture and the user's direction.
    settings: [
      { id: 'auto', label: 'Auto (from the picture)', prompt: '' },
      { id: 'indoor', label: 'Indoor room', prompt: 'INDOOR interior room: the space is enclosed. Where the 3D model has no walls, complete the room with believable interior walls, ceiling, windows and doors that suit the brief, placed at the edge of the floor area. No open sky, no horizon, no rooftop or landscape views except as a view through windows.' },
      { id: 'outdoor', label: 'Outdoor (garden, terrace, pool)', prompt: 'OUTDOOR space at ground level: open sky above, surrounding landscaping, planting and paving continuing past the floor edges. Do not add walls, roofs or railings that are not in the 3D model.' },
      { id: 'semi', label: 'Semi-outdoor (covered terrace, veranda)', prompt: 'SEMI-OUTDOOR covered terrace or veranda: a roof or pergola overhead and open sides looking onto landscaping. Keep every wall in the 3D model; leave the other sides open.' },
      { id: 'rooftop', label: 'Rooftop / balcony', prompt: 'ROOFTOP or balcony terrace: open sky, a low parapet or glass balustrade at the floor edges, and a distant skyline or view below the horizon line.' },
    ],
    lighting: [
      { id: 'daylight', label: 'Bright Daylight', prompt: 'Bright natural midday sunlight with crisp soft-edged architectural shadows; outdoors a clear blue sky, indoors daylight streaming in through the windows.' },
      { id: 'golden', label: 'Golden Hour Sunset', prompt: 'Golden hour late-afternoon sunlight, warm low-angle sun casting long soft shadows and rich warm reflections.' },
      { id: 'overcast', label: 'Soft Overcast', prompt: 'Soft diffused overcast daylight, even shadowless illumination ideal for evaluating true material and fabric colors.' },
      { id: 'evening', label: 'Evening Warm Lights', prompt: 'Twilight blue hour with warm glowing lamps and lights; outdoors cozy architectural uplights and, where there is a pool, subtle underwater lighting; indoors warm ambient and accent lighting.' },
    ],
  },

  // The AI routes spend the API key, so they need a signed-in planner user.
  auth: {
    required: true,
    verifyUrl: 'https://gopro.indospacegroup.com/api/v-space/myuser',
    cacheMs: 10 * 60 * 1000,       // how long a checked sign-in is trusted
  },
}

const off = (v) => /^(0|false|no|off)$/i.test(String(v ?? ''))

// AI_DEFAULTS with the .env overrides applied, plus the API key.
export function resolveAiConfig(env = {}) {
  const d = AI_DEFAULTS
  return {
    ...d,
    apiKey: env.GEMINI_API_KEY || env.GOOGLE_API_KEY || '',
    referer: env.GEMINI_REFERER || '',
    analyze: { ...d.analyze, model: (env.GEMINI_MODEL || d.analyze.model).trim() },
    render: { ...d.render, model: (env.GEMINI_RENDER_MODEL || d.render.model).trim() },
    auth: {
      ...d.auth,
      required: d.auth.required && !off(env.AI_REQUIRE_AUTH),
      verifyUrl: (env.AUTH_VERIFY_URL || d.auth.verifyUrl).trim(),
    },
  }
}
