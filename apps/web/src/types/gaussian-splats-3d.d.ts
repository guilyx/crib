declare module '@mkkellogg/gaussian-splats-3d' {
  import type * as THREE from 'three'
  export interface SplatSceneOptions {
    showLoadingUI?: boolean
    splatAlphaRemovalThreshold?: number
    progressiveLoad?: boolean
    position?: number[]
    rotation?: number[]
    scale?: number[]
    onProgress?: (percent: number, label?: string, stage?: number) => void
  }
  export interface ViewerOptions {
    gpuAcceleratedSort?: boolean
    sharedMemoryForWorkers?: boolean
    sphericalHarmonicsDegree?: number
    dynamicScene?: boolean
    freeIntermediateSplatData?: boolean
    splatSortDistanceMapPrecision?: number
    integerBasedSort?: boolean
    halfPrecisionCovariancesOnGPU?: boolean
  }
  export class DropInViewer extends THREE.Group {
    constructor(options?: ViewerOptions)
    addSplatScene(path: string, options?: SplatSceneOptions): Promise<void>
    addSplatScenes(scenes: (SplatSceneOptions & { path: string })[], showLoadingUI?: boolean): Promise<void>
    removeSplatScene(index: number): Promise<void>
    getSplatScene(index: number): THREE.Object3D
    dispose(): Promise<void>
  }
  export class Viewer {
    constructor(options?: Record<string, unknown>)
  }
  export const SceneFormat: Record<string, number>
}
