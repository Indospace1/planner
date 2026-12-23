// Shows a loaded model without freezing the page.
//
// The first time a material is drawn, three.js waits for the graphics card to build its shader, and the page is
// stuck meanwhile. Here the shaders are requested first and built in the background (compileAsync); the model stays
// hidden behind its loading box until they are ready. Models are then shown one per frame, because the first draw
// also uploads the model's shapes and textures.

// A model is shown after this long even if the graphics card never reports ready.
const MAX_WAIT_MS = 8000

const waiting = [] // { source, show }
let preparing = 0 // models whose shaders are still being built

// True while any loaded model is still hidden.
export const modelsWaitingToShow = () => preparing > 0 || waiting.length > 0
let frame = 0

function showNext() {
  frame = 0
  const source = waiting[0]?.source
  // Copies of the same product share shapes and textures, so they appear together.
  for (let i = 0; i < waiting.length; ) {
    if (waiting[i].source === source) waiting.splice(i, 1)[0].show()
    else i += 1
  }
  if (waiting.length) frame = requestAnimationFrame(showNext)
}

// model: the copy to show, with its finishes applied. source: the loaded GLB scene it was copied from.
// Calls show() once, unless the returned cancel function is called first.
export function revealWhenReady({ gl, scene, camera, model, source, show }) {
  let done = false
  const entry = { source, show }
  preparing += 1
  const enqueue = () => {
    if (done) return
    done = true
    preparing -= 1
    clearTimeout(timer)
    waiting.push(entry)
    if (!frame) frame = requestAnimationFrame(showNext)
  }
  const timer = setTimeout(enqueue, MAX_WAIT_MS)
  try {
    gl.compileAsync(model, camera, scene).then(enqueue, enqueue)
  } catch {
    enqueue()
  }
  return () => {
    if (!done) preparing -= 1
    done = true
    clearTimeout(timer)
    const i = waiting.indexOf(entry)
    if (i !== -1) waiting.splice(i, 1)
  }
}
