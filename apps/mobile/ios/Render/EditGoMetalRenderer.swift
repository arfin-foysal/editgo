import CoreVideo
import Foundation
import Metal

/// Zero-copy Metal renderer for iOS Phase 0 PoC.
/// Binds IOSurface-backed CVPixelBuffer directly via CVMetalTextureCacheCreateTextureFromImage
/// with zero CPU readback and pre-warmed MTLRenderPipelineState.
public final class EditGoMetalRenderer {
    public struct LayerParams {
        public var scale: Float
        public var posX: Float
        public var posY: Float
        public var rotationRad: Float
        public var opacity: Float
        public var lutIntensity: Float
        public var pad0: Float = 0
        public var pad1: Float = 0

        public init(scale: Float = 1, posX: Float = 0, posY: Float = 0,
                    rotationRad: Float = 0, opacity: Float = 1, lutIntensity: Float = 0) {
            self.scale = scale
            self.posX = posX
            self.posY = posY
            self.rotationRad = rotationRad
            self.opacity = opacity
            self.lutIntensity = lutIntensity
        }
    }

    public static let maxActiveDecoders = 4

    private let device: MTLDevice
    private let commandQueue: MTLCommandQueue
    private let pipelineState: MTLRenderPipelineState
    private let samplerState: MTLSamplerState
    private var textureCache: CVMetalTextureCache?

    public init?(pixelFormat: MTLPixelFormat = .bgra8Unorm) {
        guard let dev = MTLCreateSystemDefaultDevice(),
              let queue = dev.makeCommandQueue(),
              let lib = dev.makeDefaultLibrary(),
              let vs = lib.makeFunction(name: "editgoVertexMain"),
              let fs = lib.makeFunction(name: "editgoFragmentMain") else {
            return nil
        }

        self.device = dev
        self.commandQueue = queue

        let desc = MTLRenderPipelineDescriptor()
        desc.vertexFunction = vs
        desc.fragmentFunction = fs
        desc.colorAttachments[0].pixelFormat = pixelFormat
        desc.colorAttachments[0].isBlendingEnabled = true
        desc.colorAttachments[0].sourceRGBBlendFactor = .sourceAlpha
        desc.colorAttachments[0].destinationRGBBlendFactor = .oneMinusSourceAlpha
        desc.colorAttachments[0].sourceAlphaBlendFactor = .one
        desc.colorAttachments[0].destinationAlphaBlendFactor = .oneMinusSourceAlpha

        guard let pso = try? dev.makeRenderPipelineState(descriptor: desc) else {
            return nil
        }
        self.pipelineState = pso

        let sampDesc = MTLSamplerDescriptor()
        sampDesc.minFilter = .linear
        sampDesc.magFilter = .linear
        sampDesc.sAddressMode = .clampToEdge
        sampDesc.tAddressMode = .clampToEdge
        guard let samp = dev.makeSamplerState(descriptor: sampDesc) else {
            return nil
        }
        self.samplerState = samp

        CVMetalTextureCacheCreate(kCFAllocatorDefault, nil, dev, nil, &textureCache)
    }

    /// Zero-copy CVPixelBuffer -> MTLTexture binding and merged single-pass composite.
    public func render(pixelBuffers: [(CVPixelBuffer, LayerParams)],
                       to drawableTexture: MTLTexture,
                       commandBuffer: MTLCommandBuffer) {
        guard let cache = textureCache else { return }

        let rpd = MTLRenderPassDescriptor()
        rpd.colorAttachments[0].texture = drawableTexture
        rpd.colorAttachments[0].loadAction = .clear
        rpd.colorAttachments[0].storeAction = .store
        rpd.colorAttachments[0].clearColor = MTLClearColor(red: 0.04, green: 0.05, blue: 0.08, alpha: 1.0)

        guard let encoder = commandBuffer.makeRenderCommandEncoder(descriptor: rpd) else { return }
        encoder.setRenderPipelineState(pipelineState)
        encoder.setFragmentSamplerState(samplerState, index: 0)

        for (cvBuffer, var params) in pixelBuffers {
            let width = CVPixelBufferGetWidth(cvBuffer)
            let height = CVPixelBufferGetHeight(cvBuffer)
            var cvMetalTex: CVMetalTexture?
            let status = CVMetalTextureCacheCreateTextureFromImage(
                kCFAllocatorDefault,
                cache,
                cvBuffer,
                nil,
                .bgra8Unorm,
                width,
                height,
                0,
                &cvMetalTex
            )
            guard status == kCVReturnSuccess,
                  let texRef = cvMetalTex,
                  let mtlTex = CVMetalTextureGetTexture(texRef) else {
                continue
            }

            encoder.setVertexBytes(&params, length: MemoryLayout<LayerParams>.stride, index: 0)
            encoder.setFragmentBytes(&params, length: MemoryLayout<LayerParams>.stride, index: 0)
            encoder.setFragmentTexture(mtlTex, index: 0)
            encoder.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
        }

        encoder.endEncoding()
    }

    public func flushCache() {
        if let cache = textureCache {
            CVMetalTextureCacheFlush(cache, 0)
        }
    }
}

