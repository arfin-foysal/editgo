package com.editgo.render

import android.opengl.GLES11Ext
import android.opengl.GLES30
import com.editgo.engine.EvaluatedLayerSnapshot
import kotlin.math.cos
import kotlin.math.sin

/**
 * Zero-Copy OpenGL ES 3.0 Merged Single-Pass Uber-Shader Renderer.
 * Samples SurfaceTexture / AHardwareBuffer directly via GL_TEXTURE_EXTERNAL_OES.
 * Strictly zero glReadPixels and zero per-frame allocations.
 */
class EditGoGlesRenderer {
    companion object {
        private const val VERTEX_SHADER = """#version 300 es
            precision highp float;
            uniform mat4 uTexMatrix;
            uniform float uScale;
            uniform vec2 uOffset;
            uniform float uRotationRad;
            out vec2 vUv;
            void main() {
                vec2 pos[4] = vec2[](
                    vec2(-1.0, -1.0),
                    vec2( 1.0, -1.0),
                    vec2(-1.0,  1.0),
                    vec2( 1.0,  1.0)
                );
                vec2 uv[4] = vec2[](
                    vec2(0.0, 0.0),
                    vec2(1.0, 0.0),
                    vec2(0.0, 1.0),
                    vec2(1.0, 1.0)
                );
                vec2 p = pos[gl_VertexID] * uScale;
                float c = cos(uRotationRad);
                float s = sin(uRotationRad);
                vec2 rotated = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
                gl_Position = vec4(rotated + uOffset, 0.0, 1.0);
                vUv = (uTexMatrix * vec4(uv[gl_VertexID], 0.0, 1.0)).xy;
            }
        """

        private const val FRAGMENT_SHADER = """#version 300 es
            #extension GL_OES_EGL_image_external_essl3 : require
            precision highp float;
            uniform samplerExternalOES uExtTex;
            uniform float uOpacity;
            uniform float uLutIntensity;
            in vec2 vUv;
            out vec4 fragColor;

            void main() {
                vec4 sampled = texture(uExtTex, vUv);
                vec3 c = sampled.rgb;
                if (uLutIntensity > 0.001) {
                    vec3 contrasted = clamp((c - 0.5) * 1.14 + 0.5, 0.0, 1.0);
                    float gl = dot(contrasted, vec3(0.2126, 0.7152, 0.0722));
                    float sm = 1.0 - smoothstep(0.0, 0.55, gl);
                    float hm = smoothstep(0.35, 1.0, gl);
                    vec3 graded = clamp(
                        contrasted + vec3(-0.04, 0.02, 0.05) * sm + vec3(0.08, 0.03, -0.07) * hm,
                        0.0,
                        1.0
                    );
                    c = mix(c, graded, uLutIntensity);
                }
                fragColor = vec4(c, sampled.a * uOpacity);
            }
        """
    }

    private var program = 0
    private var vao = 0
    private var locTexMatrix = -1
    private var locScale = -1
    private var locOffset = -1
    private var locRotation = -1
    private var locOpacity = -1
    private var locLutIntensity = -1
    private var locExtTex = -1

    fun prewarm() {
        val vs = compileShader(GLES30.GL_VERTEX_SHADER, VERTEX_SHADER)
        val fs = compileShader(GLES30.GL_FRAGMENT_SHADER, FRAGMENT_SHADER)
        program = GLES30.glCreateProgram().also { prog ->
            GLES30.glAttachShader(prog, vs)
            GLES30.glAttachShader(prog, fs)
            GLES30.glLinkProgram(prog)
        }
        GLES30.glDeleteShader(vs)
        GLES30.glDeleteShader(fs)

        val vaos = IntArray(1)
        GLES30.glGenVertexArrays(1, vaos, 0)
        vao = vaos[0]

        locTexMatrix = GLES30.glGetUniformLocation(program, "uTexMatrix")
        locScale = GLES30.glGetUniformLocation(program, "uScale")
        locOffset = GLES30.glGetUniformLocation(program, "uOffset")
        locRotation = GLES30.glGetUniformLocation(program, "uRotationRad")
        locOpacity = GLES30.glGetUniformLocation(program, "uOpacity")
        locLutIntensity = GLES30.glGetUniformLocation(program, "uLutIntensity")
        locExtTex = GLES30.glGetUniformLocation(program, "uExtTex")
    }

    fun renderLayer(
        oesTextureId: Int,
        texMatrix4x4: FloatArray,
        layer: EvaluatedLayerSnapshot,
    ) {
        GLES30.glUseProgram(program)
        GLES30.glBindVertexArray(vao)
        GLES30.glEnable(GLES30.GL_BLEND)
        GLES30.glBlendFunc(GLES30.GL_SRC_ALPHA, GLES30.GL_ONE_MINUS_SRC_ALPHA)

        GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
        GLES30.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, oesTextureId)
        GLES30.glUniform1i(locExtTex, 0)
        GLES30.glUniformMatrix4fv(locTexMatrix, 1, false, texMatrix4x4, 0)
        GLES30.glUniform1f(locScale, layer.scale)
        GLES30.glUniform2f(locOffset, layer.posX, layer.posY)
        GLES30.glUniform1f(locRotation, Math.toRadians(layer.rotationDeg.toDouble()).toFloat())
        GLES30.glUniform1f(locOpacity, layer.opacity)
        GLES30.glUniform1f(locLutIntensity, layer.lutIntensity)

        GLES30.glDrawArrays(GLES30.GL_TRIANGLE_STRIP, 0, 4)
    }

    fun destroy() {
        if (vao != 0) GLES30.glDeleteVertexArrays(1, intArrayOf(vao), 0)
        if (program != 0) GLES30.glDeleteProgram(program)
        vao = 0
        program = 0
    }

    private fun compileShader(type: Int, src: String): Int {
        val shader = GLES30.glCreateShader(type)
        GLES30.glShaderSource(shader, src)
        GLES30.glCompileShader(shader)
        return shader
    }
}

