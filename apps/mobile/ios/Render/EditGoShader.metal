#include <metal_stdlib>
using namespace metal;

struct LayerUniforms {
    float scale;
    float posX;
    float posY;
    float rotationRad;
    float opacity;
    float lutIntensity;
    float _pad0;
    float _pad1;
};

struct VsOut {
    float4 position [[position]];
    float2 uv;
};

vertex VsOut editgoVertexMain(uint vid [[vertex_id]],
                              constant LayerUniforms &u [[buffer(0)]]) {
    const float2 positions[4] = {
        float2(-1.0, -1.0),
        float2( 1.0, -1.0),
        float2(-1.0,  1.0),
        float2( 1.0,  1.0)
    };
    const float2 uvs[4] = {
        float2(0.0, 1.0),
        float2(1.0, 1.0),
        float2(0.0, 0.0),
        float2(1.0, 0.0)
    };

    float2 p = positions[vid] * u.scale;
    float c = cos(u.rotationRad);
    float s = sin(u.rotationRad);
    float2 rotated = float2(p.x * c - p.y * s, p.x * s + p.y * c);

    VsOut out;
    out.position = float4(rotated + float2(u.posX, u.posY), 0.0, 1.0);
    out.uv = uvs[vid];
    return out;
}

fragment float4 editgoFragmentMain(VsOut in [[stage_in]],
                                   texture2d<float> videoTex [[texture(0)]],
                                   sampler videoSampler [[sampler(0)]],
                                   constant LayerUniforms &u [[buffer(0)]]) {
    float4 sampled = videoTex.sample(videoSampler, in.uv);
    float3 c = sampled.rgb;

    if (u.lutIntensity > 0.001) {
        float3 contrasted = clamp((c - 0.5) * 1.14 + 0.5, 0.0, 1.0);
        float gl = dot(contrasted, float3(0.2126, 0.7152, 0.0722));
        float sm = 1.0 - smoothstep(0.0, 0.55, gl);
        float hm = smoothstep(0.35, 1.0, gl);
        float3 graded = clamp(
            contrasted + float3(-0.04, 0.02, 0.05) * sm + float3(0.08, 0.03, -0.07) * hm,
            0.0,
            1.0
        );
        c = mix(c, graded, u.lutIntensity);
    }

    return float4(c, sampled.a * u.opacity);
}

