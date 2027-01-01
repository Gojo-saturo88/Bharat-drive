import * as THREE from 'three';

export interface WindUniforms {
  uTime: { value: number };
  uWindDir: { value: THREE.Vector2 };
  uWindStrength: { value: number };
  uCamPos: { value: THREE.Vector3 };
  uCullDist: { value: number };
}

export interface PbrInputSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  aoMap: THREE.Texture;
}

/**
 * 4-layer PBR splat-mapped terrain material blending real Poly Haven CC0 textures:
 *  - vertex color R: grass meadow
 *  - vertex color G: rocky mountain ridge / steep slope
 *  - vertex color B: gravel / concrete road shoulder
 *  - vertex color A (baked into alpha or fallback 1-R-G-B): warm coastal sand
 * Also applies animated wind-gust shading bands across grass areas.
 */
export function createSplatTerrainMaterial(
  grassPbr: PbrInputSet,
  rockPbr: PbrInputSet,
  concretePbr: PbrInputSet,
  wind: WindUniforms,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: grassPbr.map,
    normalMap: grassPbr.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: grassPbr.roughnessMap,
    aoMap: grassPbr.aoMap,
    aoMapIntensity: 0.72,
    roughness: 1.0,
    metalness: 0.0,
    vertexColors: true,
  });

  mat.customProgramCacheKey = () => 'terrain-splat-pbr-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.tRock = { value: rockPbr.map };
    shader.uniforms.tGravel = { value: concretePbr.map };
    shader.uniforms.uWindTime = wind.uTime;
    shader.uniforms.uWindDir = wind.uWindDir;
    shader.uniforms.uWindStrength = wind.uWindStrength;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vTerrainWorldPos;
        varying vec3 vSplatWeight;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 _twPos = modelMatrix * vec4(transformed, 1.0);
        vTerrainWorldPos = _twPos.xyz;`,
      )
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
        #ifdef USE_COLOR
          vSplatWeight = vColor.rgb;
        #elif defined(USE_COLOR_ALPHA)
          vSplatWeight = vColor.rgb;
        #else
          vSplatWeight = vec3(1.0, 0.0, 0.0);
        #endif`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D tRock;
        uniform sampler2D tGravel;
        uniform float uWindTime;
        uniform vec2 uWindDir;
        uniform float uWindStrength;
        varying vec3 vTerrainWorldPos;
        varying vec3 vSplatWeight;`,
      )
      .replace(
        '#include <map_fragment>',
        `vec2 _uvMacro = vTerrainWorldPos.xz * 0.014;
        vec2 _uvDetail = vTerrainWorldPos.xz * 0.058;
        vec4 _grassA = texture2D(map, _uvDetail);
        vec4 _grassB = texture2D(map, _uvMacro);
        vec3 _grassCol = mix(_grassA.rgb, _grassB.rgb, 0.36) * vec3(0.92, 1.02, 0.86);

        vec3 _rockCol = mix(
          texture2D(tRock, vTerrainWorldPos.xz * 0.042).rgb,
          texture2D(tRock, vTerrainWorldPos.xz * 0.011 + vec2(0.31, 0.17)).rgb,
          0.42
        ) * vec3(0.96, 0.94, 0.90);

        vec3 _gravelCol = texture2D(tGravel, vTerrainWorldPos.xz * 0.068).rgb * vec3(0.78, 0.77, 0.74);
        vec3 _sandCol = vec3(0.58, 0.52, 0.39) * (0.88 + 0.12 * sin(vTerrainWorldPos.x * 0.19) * cos(vTerrainWorldPos.z * 0.21));

        float _wGrass = max(0.0, vSplatWeight.r);
        float _wRock = max(0.0, vSplatWeight.g);
        float _wGravel = max(0.0, vSplatWeight.b);
        float _wSand = max(0.0, 1.0 - min(1.0, _wGrass + _wRock + _wGravel));
        float _wSum = max(0.001, _wGrass + _wRock + _wGravel + _wSand);

        vec3 _splatRgb = (_grassCol * _wGrass + _rockCol * _wRock + _gravelCol * _wGravel + _sandCol * _wSand) / _wSum;

        // Global Wind Shade: sweeping soft gust bands across grassy hillsides
        float _windProj = dot(vTerrainWorldPos.xz, normalize(uWindDir));
        float _gustBand = sin(_windProj * 0.022 - uWindTime * 0.85) * 0.5 + 0.5;
        float _crossRipple = sin(dot(vTerrainWorldPos.xz, vec2(-uWindDir.y, uWindDir.x)) * 0.013 + uWindTime * 0.42) * 0.5 + 0.5;
        float _windShade = mix(1.0, 0.86 + 0.22 * (_gustBand * 0.65 + _crossRipple * 0.35), _wGrass * uWindStrength);

        diffuseColor.rgb = _splatRgb * _windShade;`,
      )
      .replace('#include <color_fragment>', '');
  };

  return mat;
}

/**
 * Injects synchronized global wind sway + dynamic wind-gust shading ripples into
 * standard materials (used on instanced grass tufts and alpine pine tree foliage).
 */
export function applyWindShadeToMaterial(
  mat: THREE.MeshStandardMaterial,
  wind: WindUniforms,
  options: {
    cacheKey: string;
    heightMax: number;
    swayAmp: number;
    withDistanceCull?: boolean;
  },
): void {
  mat.customProgramCacheKey = () => options.cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = wind.uTime;
    shader.uniforms.uWindDir = wind.uWindDir;
    shader.uniforms.uWindStrength = wind.uWindStrength;
    shader.uniforms.uCamPos = wind.uCamPos;
    shader.uniforms.uCullDist = wind.uCullDist;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform vec2 uWindDir;
        uniform float uWindStrength;
        uniform vec3 uCamPos;
        uniform float uCullDist;
        varying float vWindShade;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 _wInst = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float _wCull = 1.0;
        ${
          options.withDistanceCull
            ? `float _wDist = length(_wInst.xz - uCamPos.xz);
               _wCull = 1.0 - smoothstep(uCullDist * 0.62, uCullDist, _wDist);
               transformed *= _wCull;`
            : ''
        }
        vec2 _wd = normalize(uWindDir);
        float _hFrac = clamp(position.y / ${options.heightMax.toFixed(2)}, 0.0, 1.0);
        float _bend = _hFrac * _hFrac;
        float _phase = dot(_wInst.xz, _wd) * 0.14 - uTime * 2.25;
        float _gust = sin(_phase) + 0.45 * sin(_phase * 1.9 + _wInst.x * 0.19 - _wInst.z * 0.14);
        float _sway = _gust * ${options.swayAmp.toFixed(3)} * uWindStrength * _bend * _wCull;
        transformed.x += _wd.x * _sway;
        transformed.z += _wd.y * _sway;
        float _macroGust = sin(dot(_wInst.xz, _wd) * 0.022 - uTime * 0.85) * 0.5 + 0.5;
        vWindShade = mix(1.0, 0.82 + 0.30 * _macroGust, uWindStrength);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vWindShade;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `gl_FragColor.rgb *= vWindShade;
        #include <dithering_fragment>`,
      );
  };
}

/**
 * Custom animated Gerstner/FBM GLSL water surface shader with Fresnel sky reflection,
 * sun specular highlights, depth tinting, and shoreline wave foam.
 */
export function createWaterShaderMaterial(
  sunDir: THREE.Vector3,
  enableReflections: boolean,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone().normalize() },
      uDeepColor: { value: new THREE.Color(0x09243d) },
      uShallowColor: { value: new THREE.Color(0x286b7d) },
      uSkyColor: { value: new THREE.Color(0xf0a870) },
      uFogColor: { value: new THREE.Color(0xc88d68) },
      uFogDensity: { value: 0.00088 },
      uOpacity: { value: enableReflections ? 0.62 : 0.96 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      varying float vWaveH;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float w1 = sin(wp.x * 0.055 + uTime * 1.15 + wp.z * 0.025) * 0.28;
        float w2 = cos(wp.z * 0.072 - uTime * 0.95 + wp.x * 0.038) * 0.22;
        wp.y += w1 + w2;
        vWorldPos = wp.xyz;
        vWaveH = w1 + w2;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSkyColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uOpacity;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      varying float vWaveH;

      vec3 calcWaveNormal(vec2 p, float t) {
        float eps = 0.35;
        float h0 = sin(p.x * 0.16 + t * 1.4) * 0.12
                 + cos(p.y * 0.21 - t * 1.2 + p.x * 0.08) * 0.10
                 + sin((p.x + p.y) * 0.34 + t * 2.1) * 0.045
                 + cos((p.x * 0.48 - p.y * 0.37) - t * 2.4) * 0.032;
        float hx = sin((p.x + eps) * 0.16 + t * 1.4) * 0.12
                 + cos(p.y * 0.21 - t * 1.2 + (p.x + eps) * 0.08) * 0.10
                 + sin((p.x + eps + p.y) * 0.34 + t * 2.1) * 0.045
                 + cos(((p.x + eps) * 0.48 - p.y * 0.37) - t * 2.4) * 0.032;
        float hz = sin(p.x * 0.16 + t * 1.4) * 0.12
                 + cos((p.y + eps) * 0.21 - t * 1.2 + p.x * 0.08) * 0.10
                 + sin((p.x + p.y + eps) * 0.34 + t * 2.1) * 0.045
                 + cos((p.x * 0.48 - (p.y + eps) * 0.37) - t * 2.4) * 0.032;
        return normalize(vec3((h0 - hx) / eps, 1.0, (h0 - hz) / eps));
      }

      void main() {
        vec3 N = calcWaveNormal(vWorldPos.xz, uTime);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.2);

        // Coastal shallow blend near northern edge of bay (z ~ 265..340) & western bay shore
        float inBayZ = smoothstep(690.0, 460.0, vWorldPos.z);
        float shoreZ = 1.0 - smoothstep(265.0, 385.0, vWorldPos.z);
        float shoreX = (1.0 - smoothstep(105.0, 215.0, vWorldPos.x)) * inBayZ;
        float shallow = clamp(max(shoreZ, shoreX * 0.8), 0.0, 1.0);

        vec3 waterCol = mix(uDeepColor, uShallowColor, shallow * 0.72 + clamp(vWaveH * 0.8 + 0.35, 0.0, 0.45));
        waterCol = mix(waterCol, uSkyColor, fresnel * 0.75);

        // Crisp dual-scale sun specular sparkle across wave ripples (GTA VI coastal glitter)
        vec3 H = normalize(uSunDir + V);
        float specSharp = pow(max(0.0, dot(N, H)), 260.0) * 2.8;
        float specMid = pow(max(0.0, dot(N, H)), 64.0) * 0.65;
        float broadSpec = pow(max(0.0, dot(N, H)), 18.0) * 0.22;
        vec3 sunGlintCol = mix(vec3(1.0, 0.94, 0.84), vec3(1.0, 0.72, 0.48), clamp(1.0 - uSunDir.y * 2.1, 0.0, 1.0));
        waterCol += sunGlintCol * (specSharp + specMid + broadSpec);

        // Animated shoreline foam & wave crest sparkle
        float foamNoise = sin(vWorldPos.x * 0.42 + uTime * 1.5) * cos(vWorldPos.z * 0.38 - uTime * 1.2) * 0.5 + 0.5;
        float shoreFoam = smoothstep(0.56, 0.92, shallow) * smoothstep(0.35, 0.82, foamNoise);
        float crestFoam = smoothstep(0.32, 0.50, vWaveH) * 0.24;
        waterCol = mix(waterCol, mix(vec3(0.92, 0.97, 1.0), uSkyColor * 1.1, 0.35), clamp(shoreFoam * 0.64 + crestFoam, 0.0, 0.78));

        // Exponential distance fog matching scene horizon
        float dist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        waterCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

        float alpha = clamp(uOpacity + fresnel * 0.28 + shoreFoam * 0.25, 0.0, 1.0);
        gl_FragColor = vec4(waterCol, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}

/**
 * Physical Rayleigh + Mie atmospheric scattering sky dome paired with raymarched
 * volumetric clouds driven by layered FBM density, Henyey-Greenstein silver lining,
 * and global wind drift.
 */
export function createAtmosphericSkyMaterial(
  sunDir: THREE.Vector3,
  cloudSteps = 8,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone().normalize() },
      uWindDir: { value: new THREE.Vector2(0.82, 0.57) },
      uCloudCoverage: { value: 0.46 },
      uCloudSteps: { value: cloudSteps },
      uNightFactor: { value: 0.38 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec2 uWindDir;
      uniform float uCloudCoverage;
      uniform float uCloudSteps;
      uniform float uNightFactor;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float cloudFbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * noise2(p);
          p = rot * p * 2.03 + vec2(17.1, 31.7);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        vec3 sunDir = normalize(uSunDir);
        float elev = max(0.0, dir.y);
        float mu = max(0.0, dot(dir, sunDir));

        // Smooth Day -> Iconic Golden/Coral-Rose Sunset -> Starlit City-Glow Night scattering
        float opticalDepth = exp(-elev * 2.55);
        float dayAmt = clamp(1.0 - uNightFactor * 1.85, 0.0, 1.0);
        float nightAmt = clamp((uNightFactor - 0.50) * 2.0, 0.0, 1.0);
        float duskAmt = clamp(1.0 - abs(uNightFactor - 0.44) * 2.8, 0.0, 1.0);

        // GTA VI Vice-inspired golden-hour palette: violet zenith -> rose-coral band -> molten apricot horizon
        vec3 duskZenith = vec3(0.11, 0.11, 0.34);
        vec3 duskMid = vec3(0.72, 0.31, 0.44);
        vec3 duskHorizon = vec3(1.08, 0.52, 0.28);

        // Vibrant tropical coastal daylight
        vec3 dayZenith = vec3(0.08, 0.38, 0.86);
        vec3 dayMid = vec3(0.28, 0.65, 0.95);
        vec3 dayHorizon = vec3(0.78, 0.90, 0.96);

        // Moody sapphire night with warm urban amber-magenta horizon bounce
        vec3 nightZenith = vec3(0.012, 0.022, 0.068);
        vec3 nightMid = vec3(0.042, 0.058, 0.145);
        vec3 nightHorizon = vec3(0.19, 0.10, 0.24);

        vec3 zenithCol = mix(mix(duskZenith, dayZenith, dayAmt), nightZenith, nightAmt);
        vec3 midCol = mix(mix(duskMid, dayMid, dayAmt), nightMid, nightAmt);
        vec3 horizonCol = mix(mix(duskHorizon, dayHorizon, dayAmt), nightHorizon, nightAmt);
        vec3 warmScatter = mix(vec3(1.12, 0.52, 0.28), vec3(1.0, 0.92, 0.78), dayAmt) * (1.0 - nightAmt * 0.82);

        vec3 sky = mix(zenithCol, midCol, smoothstep(0.06, 0.56, opticalDepth));
        sky = mix(sky, horizonCol, pow(opticalDepth, 1.28));

        // Subtle Rayleigh phase variation & sunset horizon blush opposite the sun
        float rayleighPhase = 0.80 + 0.22 * (mu * mu);
        sky *= rayleighPhase * mix(1.16, 0.96, nightAmt);
        float antiSun = clamp(dot(dir, -sunDir), 0.0, 1.0);
        sky += vec3(0.32, 0.14, 0.28) * duskAmt * pow(opticalDepth, 1.7) * (0.35 + 0.65 * antiSun);

        // Mie forward scattering aureole & crisp sun disc (dimmed at night)
        float mieG = 0.78;
        float mie = (1.0 - mieG * mieG) / pow(max(0.045, 1.0 + mieG * mieG - 2.0 * mieG * mu), 1.5);
        sky += warmScatter * min(3.4, mie * 0.165) * (0.45 + 0.75 * opticalDepth);
        float sunDisc = smoothstep(0.9985, 0.9995, dot(dir, sunDir)) * (1.0 - nightAmt);
        sky += vec3(5.2, 2.95, 1.38) * sunDisc;

        // Crisp silver moon disc opposite the sun at night
        if (nightAmt > 0.12) {
          vec3 moonDir = normalize(vec3(-sunDir.x * 0.8, max(0.28, abs(sunDir.y) * 0.9 + 0.25), -sunDir.z * 0.8));
          float mDot = dot(dir, moonDir);
          float moonDisc = smoothstep(0.9990, 0.99945, mDot);
          float moonGlow = pow(max(0.0, mDot), 48.0) * 0.24;
          sky += vec3(0.75, 0.86, 1.05) * (moonDisc * 2.2 + moonGlow) * nightAmt;
        }

        // Crisp starfield fading in at night
        if (nightAmt > 0.05 && dir.y > 0.06) {
          vec2 starUv = floor(dir.xz / max(0.18, dir.y) * 165.0);
          float st = hash21(starUv);
          if (st > 0.990) {
            float twinkle = 0.6 + 0.4 * sin(uTime * 2.8 + st * 90.0);
            sky += vec3(0.92, 0.95, 1.0) * twinkle * nightAmt * smoothstep(0.06, 0.34, dir.y) * 1.5;
          }
        }

        // Ground-hemisphere bounce matching horizon fog
        if (dir.y < 0.0) {
          sky = mix(horizonCol * 0.85, mix(vec3(0.24, 0.18, 0.18), vec3(0.04, 0.04, 0.07), nightAmt), clamp(-dir.y * 3.8, 0.0, 1.0));
        }

        // Raymarched volumetric coastal cumulus clouds with coral-gold sunset silver lining
        if (uCloudSteps > 0.5 && dir.y > 0.02) {
          float layerBase = 0.20;
          float layerTop = 0.44;
          vec2 drift = normalize(uWindDir) * (uTime * 0.014);

          float transmittance = 1.0;
          vec3 cloudLight = vec3(0.0);
          float hg = (1.0 - 0.62 * 0.62) / pow(max(0.1, 1.0 + 0.62 * 0.62 - 2.0 * 0.62 * mu), 1.5);
          vec3 dayCloudSun = vec3(1.18, 1.15, 1.08);
          vec3 duskCloudSun = vec3(1.52, 0.68, 0.46);
          vec3 nightCloudSun = vec3(0.20, 0.24, 0.40);
          vec3 sunTint = mix(mix(duskCloudSun, dayCloudSun, dayAmt), nightCloudSun, nightAmt);
          vec3 dayCloudShadow = vec3(0.55, 0.68, 0.82);
          vec3 duskCloudShadow = vec3(0.32, 0.18, 0.36);
          vec3 nightCloudShadow = vec3(0.03, 0.04, 0.10);
          vec3 shadowTint = mix(mix(duskCloudShadow, dayCloudShadow, dayAmt), nightCloudShadow, nightAmt);

          const int MAX_STEPS = 10;
          int steps = int(min(float(MAX_STEPS), uCloudSteps));
          float stepFrac = 1.0 / float(steps);

          for (int i = 0; i < MAX_STEPS; i++) {
            if (i >= steps) break;
            float fi = (float(i) + 0.5) * stepFrac;
            float hPlane = mix(layerBase, layerTop, fi);
            vec2 p = dir.xz * (hPlane / max(0.065, dir.y)) * 2.75 + drift;
            float f = cloudFbm(p);
            float heightEnv = smoothstep(0.0, 0.26, fi) * smoothstep(1.0, 0.54, fi);
            float density = smoothstep(1.0 - uCloudCoverage - 0.08, 1.0 - uCloudCoverage + 0.28, f) * heightEnv;

            if (density > 0.01) {
              // Upward/sunward self-shadowing for glowing coral/gold-lined cloud edges
              vec2 sunSample = p + sunDir.xz * 0.19;
              float occ = smoothstep(1.0 - uCloudCoverage, 1.0 - uCloudCoverage + 0.34, cloudFbm(sunSample));
              float lit = clamp(exp(-occ * 1.4) + 0.2 + (1.0 - fi) * 0.24, 0.14, 1.38);
              vec3 sampleCol = mix(shadowTint, sunTint * (1.0 + min(1.2, hg * 0.18)), lit);
              float a = density * stepFrac * 2.6;
              cloudLight += transmittance * sampleCol * a;
              transmittance *= (1.0 - a);
              if (transmittance < 0.04) break;
            }
          }

          float horizonFade = smoothstep(0.02, 0.19, dir.y);
          float alpha = (1.0 - transmittance) * horizonFade;
          sky = sky * (1.0 - alpha) + cloudLight * horizonFade;
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
}
