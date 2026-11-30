import * as THREE from "three";
import type { Solar04Region } from "./solar04Assets";
import type { Solar04Parameters } from "./solar04Parameters";
import { prominenceFragment, prominenceVertex } from "./solar04Shaders";

export const SOLAR04_BLOOM_LAYER = 2;
const SURFACE_RADIUS = 0.5;
const SEGMENTS = 88;
const TAU = Math.PI * 2;

function slerpSurface(
  p0: THREE.Vector3, p1: THREE.Vector3, t: number, angle: number, out: THREE.Vector3,
): THREE.Vector3 {
  const sine = Math.sin(angle);
  if (Math.abs(sine) < 1e-5) return out.copy(p0).lerp(p1, t).normalize().multiplyScalar(SURFACE_RADIUS);
  return out.copy(p0).multiplyScalar(Math.sin((1 - t) * angle) / sine)
    .addScaledVector(p1, Math.sin(t * angle) / sine).normalize().multiplyScalar(SURFACE_RADIUS);
}

function makeRibbonGeometry(region: Solar04Region, strands: number): THREE.BufferGeometry {
  const vertexCount = strands * (SEGMENTS + 1) * 2;
  const positions = new Float32Array(vertexCount * 3);
  const along = new Float32Array(vertexCount);
  const sides = new Float32Array(vertexCount);
  const strandIds = new Float32Array(vertexCount);
  const seeds = new Float32Array(vertexCount);
  const widths = new Float32Array(vertexCount);
  const tangents = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const indices = new Uint32Array(strands * SEGMENTS * 6);
  const p0 = new THREE.Vector3(...region.footpoints[0]).setLength(SURFACE_RADIUS);
  const p1 = new THREE.Vector3(...region.footpoints[1]).setLength(SURFACE_RADIUS);
  const angle = Math.acos(THREE.MathUtils.clamp(p0.dot(p1) / (SURFACE_RADIUS ** 2), -1, 1));
  const spread = THREE.MathUtils.clamp(region.radius * 0.065, 0.010, 0.022);
  const baseWidth = 0.0017 + region.radius * 0.002;
  const temp = new THREE.Vector3();
  const previous = new THREE.Vector3();
  const next = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const radial = new THREE.Vector3();
  const lateral = new THREE.Vector3();
  const center = new THREE.Vector3();
  let vertex = 0;
  let index = 0;

  for (let strand = 0; strand < strands; strand += 1) {
    const seed = (strand * 0.61803398875 + region.strength * 0.173 + 0.31) % 1;
    const phase = seed * TAU;
    const strandHeight = Math.min(region.prominenceHeight, p0.distanceTo(p1) * 0.85) * (0.45 + 0.65 * seed);
    for (let segment = 0; segment <= SEGMENTS; segment += 1) {
      const t = segment / SEGMENTS;
      slerpSurface(p0, p1, t, angle, temp);
      radial.copy(temp).normalize();
      slerpSurface(p0, p1, Math.max(0, t - 1 / SEGMENTS), angle, previous);
      slerpSurface(p0, p1, Math.min(1, t + 1 / SEGMENTS), angle, next);
      tangent.copy(next).sub(previous).normalize();
      lateral.crossVectors(radial, tangent).normalize();
      if (lateral.lengthSq() < 1e-6) lateral.set(1, 0, 0);
      const arch = Math.pow(Math.max(0, Math.sin(Math.PI * t)), 0.86);
      const twist = Math.sin(t * TAU * (1.15 + seed * 0.9) + phase) * spread * arch;
      const localHeight = strandHeight * (1 + 0.06 * Math.sin(phase + t * 5));
      center.copy(radial).multiplyScalar(SURFACE_RADIUS + localHeight * arch).addScaledVector(lateral, twist);
      if (segment === 0) center.copy(p0);
      if (segment === SEGMENTS) center.copy(p1);

      for (let edge = 0; edge < 2; edge += 1) {
        const offset = vertex * 3;
        center.toArray(positions, offset);
        tangent.toArray(tangents, offset);
        radial.toArray(normals, offset);
        along[vertex] = t;
        sides[vertex] = edge === 0 ? -1 : 1;
        strandIds[vertex] = strand;
        seeds[vertex] = seed;
        widths[vertex] = baseWidth * (0.40 + 1.25 * ((strand * 5) % 7) / 6)
          * (0.10 + 0.90 * Math.sqrt(Math.max(0, Math.sin(Math.PI * t))));
        vertex += 1;
      }
      if (segment < SEGMENTS) {
        indices[index++] = vertex - 2;
        indices[index++] = vertex;
        indices[index++] = vertex - 1;
        indices[index++] = vertex - 1;
        indices[index++] = vertex;
        indices[index++] = vertex + 1;
      }
    }
  }
  // Tangents follow the final elevated arches, not their great-circle footprints.
  for (let strand = 0; strand < strands; strand += 1) {
    for (let segment = 0; segment <= SEGMENTS; segment += 1) {
      const start = (strand * (SEGMENTS + 1) + Math.max(0, segment - 1)) * 6;
      const end = (strand * (SEGMENTS + 1) + Math.min(SEGMENTS, segment + 1)) * 6;
      tangent.set(positions[end] - positions[start], positions[end + 1] - positions[start + 1],
        positions[end + 2] - positions[start + 2]).normalize();
      for (let edge = 0; edge < 2; edge += 1) {
        tangent.toArray(tangents, (strand * (SEGMENTS + 1) * 2 + segment * 2 + edge) * 3);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aAlong", new THREE.BufferAttribute(along, 1));
  geometry.setAttribute("aSide", new THREE.BufferAttribute(sides, 1));
  geometry.setAttribute("aStrand", new THREE.BufferAttribute(strandIds, 1));
  geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
  geometry.setAttribute("aWidth", new THREE.BufferAttribute(widths, 1));
  geometry.setAttribute("aTangent", new THREE.BufferAttribute(tangents, 3));
  geometry.setAttribute("aNormal", new THREE.BufferAttribute(normals, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

/** One geometry per active region, shared by its layer0 and raw layer2 meshes. */
export function createSolar04Exterior(regions: readonly Solar04Region[], parameters: Solar04Parameters) {
  const object = new THREE.Group();
  object.name = "solar04-prominences";
  let disposed = false;
  let opacity = 1;
  const pairs = regions.map((region) => {
    const strands = 14 + (region.strength > 0.8 ? 2 : region.strength > 0.55 ? 1 : 0);
    const geometry = makeRibbonGeometry(region, strands);
    const display = new THREE.ShaderMaterial({
      name: `solar04-prominence-${region.id}-display`,
      vertexShader: prominenceVertex,
      fragmentShader: prominenceFragment,
      uniforms: {
        uTime: { value: 0 },
        uAmplitude: { value: parameters.prominenceAmplitude },
        uWorldScale: { value: 0.76 },
        uStrength: { value: region.strength * parameters.prominence },
        uDensity: { value: 0.24 },
        uOpacity: { value: 1 },
        uColor: { value: new THREE.Color(1, 0.105, 0.008) },
        uGold: { value: new THREE.Color(1, 0.24, 0.04) },
        uExposure: { value: parameters.exposure },
        uContrast: { value: parameters.contrast },
        uSaturation: { value: parameters.saturation },
      },
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      toneMapped: false,
    });
    const raw = display.clone();
    raw.name = `solar04-prominence-${region.id}-raw`;
    raw.defines = { ...raw.defines, SOLAR04_RAW: 1 };
    const displayMesh = new THREE.Mesh(geometry, display);
    const rawMesh = new THREE.Mesh(geometry, raw);
    displayMesh.name = display.name;
    rawMesh.name = raw.name;
    rawMesh.layers.set(SOLAR04_BLOOM_LAYER);
    for (const mesh of [displayMesh, rawMesh]) {
      mesh.frustumCulled = false;
      mesh.renderOrder = 7;
      mesh.onBeforeRender = () => {
        mesh.material.uniforms.uWorldScale.value = mesh.matrixWorld.getMaxScaleOnAxis();
      };
      object.add(mesh);
    }
    return { region, geometry, display, raw, displayMesh, rawMesh, strands };
  });

  const setParameters = (next: Solar04Parameters): void => {
    if (disposed) return;
    for (const pair of pairs) {
      for (const material of [pair.display, pair.raw]) {
        material.uniforms.uStrength.value = pair.region.strength * next.prominence;
        material.uniforms.uAmplitude.value = next.prominenceAmplitude;
        material.uniforms.uExposure.value = next.exposure;
        material.uniforms.uContrast.value = next.contrast;
        material.uniforms.uSaturation.value = next.saturation;
      }
      pair.displayMesh.visible = next.prominence > 0 && opacity > 0;
      pair.rawMesh.visible = next.prominence > 0;
    }
  };
  setParameters(parameters);

  return {
    object,
    setParameters,
    setOpacity(next: number): void {
      if (disposed) return;
      opacity = THREE.MathUtils.clamp(next, 0, 1);
      for (const pair of pairs) {
        pair.display.uniforms.uOpacity.value = opacity;
        pair.displayMesh.visible = opacity > 0 && pair.display.uniforms.uStrength.value > 0;
        // Overall Canvas opacity is applied once, in the bloom overlay.
        pair.raw.uniforms.uOpacity.value = 1;
      }
    },
    setAnimation(time: number): void {
      if (disposed) return;
      for (const pair of pairs) {
        pair.display.uniforms.uTime.value = time;
        pair.raw.uniforms.uTime.value = time;
      }
    },
    getDrawCalls(): number {
      return disposed ? 0 : pairs.filter((pair) => pair.displayMesh.visible).length;
    },
    getRawDrawCalls(): number {
      return disposed ? 0 : pairs.filter((pair) => pair.rawMesh.visible).length;
    },
    stats: {
      regions: pairs.length,
      strands: pairs.reduce((total, pair) => total + pair.strands, 0),
      segments: SEGMENTS,
      coordinateSystem: "Blender Z-up" as const,
      radius: SURFACE_RADIUS,
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const pair of pairs) {
        pair.geometry.dispose();
        pair.display.dispose();
        pair.raw.dispose();
      }
      object.clear();
    },
  };
}
