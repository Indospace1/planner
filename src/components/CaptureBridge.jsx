import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'

// Longest side of the snapshot sent to AI Render, and its JPEG quality. A full-size PNG of a high-DPI canvas can be
// several MB and gets a 413 from the live site's proxy; this keeps the upload to a few hundred KB.
const MAX_SIDE = 1600
const JPEG_QUALITY = 0.88

// Inside a <Canvas>: lets the AI Render dialog take a snapshot of the 3D view. captureRef.current() renders one
// frame and copies it straight away, so the canvas does not need preserveDrawingBuffer. Returns a JPEG data URL,
// scaled down to MAX_SIDE, or null.
export default function CaptureBridge({ captureRef }) {
  const { gl, scene, camera } = useThree()
  useEffect(() => {
    captureRef.current = () => {
      try {
        gl.render(scene, camera)
        const src = gl.domElement
        const scale = Math.min(1, MAX_SIDE / Math.max(src.width, src.height))
        const out = document.createElement('canvas')
        out.width = Math.round(src.width * scale)
        out.height = Math.round(src.height * scale)
        const ctx = out.getContext('2d')
        ctx.fillStyle = '#ffffff' // JPEG has no alpha: a transparent background would turn black
        ctx.fillRect(0, 0, out.width, out.height)
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(src, 0, 0, out.width, out.height)
        return out.toDataURL('image/jpeg', JPEG_QUALITY)
      } catch {
        return null
      }
    }
    return () => {
      captureRef.current = null
    }
  }, [gl, scene, camera, captureRef])
  return null
}
