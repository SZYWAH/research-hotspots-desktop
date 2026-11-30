import * as THREE from 'three';
import type {Solar04Parameters} from './solar04Parameters';
import {solar04ColorGLSL} from './solar04Shaders';

/** Cheap analytic core and halo. No second bloom source, texture or render target. */
export function createSolar04Core(parameters: Solar04Parameters) {
  const geometry = new THREE.PlaneGeometry(2, 2);
  const material = new THREE.ShaderMaterial({
    name: 'solar04-warm-far-core',
    uniforms: {
      uViewport: {value: new THREE.Vector2(1,1)},
      uSize: {value: 32},
      uCoreDiameter: {value: 8},
      uWorldRadius: {value: .38},
      uOpacity: {value: 1},
      uExposure: {value: parameters.exposure},
      uContrast: {value: parameters.contrast},
      uSaturation: {value: parameters.saturation},
    },
    vertexShader: /* glsl */ `
      uniform vec2 uViewport;
      uniform float uSize,uWorldRadius;
      varying vec2 vPoint;
      void main(){
        vPoint=position.xy*uSize*.5;
        vec4 center=viewMatrix*modelMatrix*vec4(0.0,0.0,0.0,1.0);
        vec4 clip=projectionMatrix*center;
        clip.xy+=position.xy*uSize/uViewport*clip.w;
        // The tiny core lies at the front surface, so the body's depth prepass
        // cannot cut it off when becoming opaque. Foreground papers still occlude it.
        vec4 front=projectionMatrix*vec4(center.xy,center.z+uWorldRadius,1.0);
        clip.z=front.z/front.w*clip.w;
        gl_Position=clip;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vPoint;
      uniform float uCoreDiameter,uOpacity;
      ${solar04ColorGLSL}
      void main(){
        float r=length(vPoint)/max(1.0,uCoreDiameter*.5);
        float core=exp(-r*r*1.4);
        float halo=exp(-r*r*.16)*.10;
        float edge=1.0-smoothstep(2.3,2.7,r);
        float alpha=(core+halo)/1.1*edge*uOpacity;
        if(alpha<.0001)discard;
        gl_FragColor=vec4(solar04DisplayColor(vec3(1.8,.55,.025)),alpha);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
  });
  const object = new THREE.Mesh(geometry,material);
  object.name = material.name;
  object.renderOrder = 8;
  object.frustumCulled = false;
  object.onBeforeRender = () => {
    material.uniforms.uWorldRadius.value=object.matrixWorld.getMaxScaleOnAxis()*.5;
  };
  return {
    object,
    setProjection(width:number,height:number,diameter:number){
      // The compact source broadens with the same projected body, instead of
      // staying clamped at 10–24 px while a much larger disc takes over.
      const coreDiameter=Math.sqrt(8*8+diameter*diameter*1.8);
      material.uniforms.uCoreDiameter.value=coreDiameter;
      material.uniforms.uSize.value=coreDiameter*2.8;
      material.uniforms.uViewport.value.set(width,height);
    },
    setOpacity(opacity:number){material.uniforms.uOpacity.value=opacity;object.visible=opacity>0;},
    setParameters(next:Solar04Parameters){
      material.uniforms.uExposure.value=next.exposure;
      material.uniforms.uContrast.value=next.contrast;
      material.uniforms.uSaturation.value=next.saturation;
    },
    dispose(){geometry.dispose();material.dispose();object.removeFromParent();},
  };
}
