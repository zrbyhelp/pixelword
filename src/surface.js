import {
  WebGLRenderer,
  CanvasTexture,
  LinearFilter,
  ShaderMaterial,
  Vector2,
  Mesh,
  Scene,
  OrthographicCamera,
  BufferGeometry,
  BufferAttribute,
  DynamicDrawUsage,
} from 'three';

// Keep positions in fractional world pixels until rasterization. Only blend
// across a texel boundary where it crosses a single physical display pixel.
export function createSurface(canvas, atlas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' });
  if (!gl) return flatSurface(canvas, atlas);
  const renderer = new WebGLRenderer({ canvas, context: gl, alpha: false, antialias: false });
  const camera = new OrthographicCamera(0, 1, 1, 0, 0.1, 10);
  camera.position.z = 1;
  const scene = new Scene();
  const texture = new CanvasTexture(atlas);
  texture.premultiplyAlpha = true;
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  const scale = new Vector2();
  const material = new ShaderMaterial({
    uniforms: {
      sprites: { value: texture },
      dimensions: { value: new Vector2(atlas.width, atlas.height) },
      pixelsPerTexel: { value: scale },
    },
    vertexShader: `
      varying vec2 atlasPoint;
      void main() {
        atlasPoint = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D sprites;
      uniform vec2 dimensions;
      uniform vec2 pixelsPerTexel;
      varying vec2 atlasPoint;
      vec4 pixelSample(vec2 pos, vec2 density) {
        vec2 edge = floor(pos + 0.5);
        vec2 coord = edge + clamp((pos - edge) * density, -0.5, 0.5);
        return texture2D(sprites, coord / dimensions);
      }
      void main() {
        if (pixelsPerTexel.x >= 1.0) {
          gl_FragColor = pixelSample(atlasPoint, pixelsPerTexel);
        } else {
          // Downsampling: cover the full display pixel, including fine grid lines.
          vec2 q = 0.25 / pixelsPerTexel;
          vec2 r = vec2(q.x, -q.y);
          vec2 density = pixelsPerTexel * 2.0;
          gl_FragColor = 0.25 * (
            pixelSample(atlasPoint + q, density) + pixelSample(atlasPoint - q, density)
          + pixelSample(atlasPoint + r, density) + pixelSample(atlasPoint - r, density));
        }
      }
    `,
    premultipliedAlpha: true,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  let geometry,
    mesh,
    positions,
    texcoords,
    total = 0,
    capacity = 0;
  function allocate(n) {
    const next = new BufferGeometry();
    const p = new Float32Array(n * 12),
      t = new Float32Array(n * 8);
    if (positions) {
      p.set(positions);
      t.set(texcoords);
    }
    positions = p;
    texcoords = t;
    next.setAttribute('position', new BufferAttribute(p, 3).setUsage(DynamicDrawUsage));
    next.setAttribute('uv', new BufferAttribute(t, 2).setUsage(DynamicDrawUsage));
    const index = new Uint32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const k = i * 4;
      index.set([k, k + 1, k + 2, k, k + 2, k + 3], i * 6);
    }
    next.setIndex(new BufferAttribute(index, 1));
    if (mesh) {
      scene.remove(mesh);
      geometry.dispose();
    }
    geometry = next;
    mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    scene.add(mesh);
    capacity = n;
  }
  allocate(1024);
  return {
    updateAtlas() {
      const size = material.uniforms.dimensions.value;
      if (size.x !== atlas.width || size.y !== atlas.height) {
        texture.dispose();
        size.set(atlas.width, atlas.height);
      }
      texture.needsUpdate = true;
    },
    resize(w, h) {
      const density = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setSize(Math.round(w * density), Math.round(h * density), false);
    },
    // Camera zoom never requires resizing the WebGL drawing buffer.
    project(w, h) {
      scale.set(canvas.width / w, canvas.height / h);
      camera.right = w;
      camera.top = h;
      camera.updateProjectionMatrix();
    },
    draw({ x: u, y: v, w, h }, x, y) {
      if (total === capacity) allocate(capacity * 2);
      const y1 = camera.top - y,
        y0 = y1 - h;
      const v1 = atlas.height - v,
        v0 = v1 - h;
      // Fill the persistent buffers directly, without per-sprite arrays.
      const p = total * 12,
        t = total * 8;
      positions[p] = positions[p + 9] = x;
      positions[p + 3] = positions[p + 6] = x + w;
      positions[p + 1] = positions[p + 4] = y0;
      positions[p + 7] = positions[p + 10] = y1;
      texcoords[t] = texcoords[t + 6] = u;
      texcoords[t + 2] = texcoords[t + 4] = u + w;
      texcoords[t + 1] = texcoords[t + 3] = v0;
      texcoords[t + 5] = texcoords[t + 7] = v1;
      total++;
    },
    present() {
      geometry.setDrawRange(0, total * 6);
      for (const attr of Object.values(geometry.attributes)) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, total * 4 * attr.itemSize);
        attr.needsUpdate = true;
      }
      renderer.render(scene, camera);
      total = 0;
    },
  };
}

// Keep this small scene playable on devices where WebGL is disabled.
function flatSurface(canvas, atlas) {
  const c = canvas.getContext('2d', { alpha: false });
  return {
    updateAtlas() {}, // drawImage reads directly from the atlas canvas.
    resize(w, h) {
      const density = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * density);
      canvas.height = Math.round(h * density);
    },
    project(w, h) {
      c.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
      c.imageSmoothingEnabled = canvas.width < w;
    },
    draw({ x: u, y: v, w, h }, x, y) {
      c.drawImage(atlas, u, v, w, h, x, y, w, h);
    },
    present() {},
  };
}
