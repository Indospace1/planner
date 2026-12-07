import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'

// Inside a <Canvas>: lets the AI Render dialog take a snapshot of the 3D view. captureRef.current() renders one
// frame and reads it straight away, so the canvas does not need preserveDrawingBuffer. Returns a PNG data URL or null.
export default function CaptureBridge({ captureRef }) {
  const { gl, scene, camera } = useThree()
  useEffect(() => {
    captureRef.current = () => {
      try {
        gl.render(scene, camera)
        return gl.domElement.toDataURL('image/png')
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
