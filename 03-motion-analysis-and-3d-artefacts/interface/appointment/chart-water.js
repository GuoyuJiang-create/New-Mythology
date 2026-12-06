const vertexSource = `#version 300 es
precision highp float;
out vec2 uv;
void main() {
  vec2 corners[3] = vec2[](vec2(-1.,-1.), vec2(3.,-1.), vec2(-1.,3.));
  vec2 p = corners[gl_VertexID];
  uv = .5 * p + .5;
  gl_Position = vec4(p, 0., 1.);
}`;

const fragmentSource = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D sceneImage;
uniform vec2 frameSize;
uniform vec2 origin;
uniform float t;
out vec4 pixel;
void main() {
  vec2 stretch = frameSize / min(frameSize.x, frameSize.y);
  vec2 p = (uv - origin) * stretch;
  float r = length(p);
  vec2 normal = p / max(.00001, r);
  float front = .91 * t;
  float wake = r - front;
  float pulse = exp(-pow((wake + .077) / .155, 2.));
  float traveling = pulse * smoothstep(.002,.080,t) * (1. - smoothstep(1.36, 1.96, t));
  float phase = wake * 78. + .9 * sin(r * 13. + t * 3.);
  float wave = sin(phase) * traveling;
  vec2 refraction = normal * wave * .018 / stretch;
  vec3 scene = texture(sceneImage, clamp(uv + refraction, vec2(.001), vec2(.999))).rgb;
  float recede = smoothstep(.14, .96, t - r * .42);
  float source = (1. - recede) * (1. - smoothstep(1.22, 1.74, t));
  float gleam = max(0., cos(phase)) * traveling * (.20 + .12 * (normal.y * .5 + .5));
  vec3 shaded = mix(vec3(.86,.88,.90), scene, source / max(.0001, source + gleam));
  pixel = vec4(shaded, clamp(source + gleam, 0., 1.));
}`;

function waterRenderer(canvas, image, point) {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: false });
  if (!gl) return null;
  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  };
  const vertex = compile(gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  gl.useProgram(program);

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const uniform = name => gl.getUniformLocation(program, name);
  const time = uniform('t');
  gl.uniform2f(uniform('frameSize'), canvas.width, canvas.height);
  gl.uniform2f(uniform('origin'), point.x, 1 - point.y);
  gl.viewport(0, 0, canvas.width, canvas.height);
  return {
    draw(t) { gl.uniform1f(time, t); gl.drawArrays(gl.TRIANGLES, 0, 3); },
    close() { gl.deleteTexture(texture); gl.deleteProgram(program); },
  };
}

export function playChartWater(layer, image, origin, signal) {
  layer.width = image.width;
  layer.height = image.height;
  let renderer;
  try {
    renderer = waterRenderer(layer, image, origin);
  } catch (error) {
    console.warn('水波折射无法使用。', error);
  }
  if (!renderer) {
    const replacement = document.createElement('canvas');
    replacement.className = layer.className;
    replacement.width = image.width;
    replacement.height = image.height;
    layer.replaceWith(replacement);
    layer = replacement;
    const ctx = layer.getContext('2d');
    renderer = {
      draw(t) {
        ctx.clearRect(0, 0, layer.width, layer.height);
        ctx.globalAlpha = Math.max(0, 1 - t / 1.4);
        ctx.drawImage(image, 0, 0);
        ctx.globalAlpha = 1;
        const span = Math.min(layer.width, layer.height);
        for (let i = 0; i < 6; i++) {
          const age = t - i * .071;
          if (age < 0) continue;
          ctx.beginPath();
          ctx.arc(origin.x * layer.width, origin.y * layer.height, age * span * .87, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(224,229,233,${Math.max(0, (.33 - i * .035) * (1 - age / 1.60))})`;
          ctx.lineWidth = Math.max(1, 2.2 - age);
          ctx.stroke();
        }
      },
      close() {},
    };
  }
  layer.hidden = false;
  const start = performance.now();
  renderer.draw(0);
  return new Promise(resolve => {
    let raf;
    function finish() {
      cancelAnimationFrame(raf);
      signal?.removeEventListener('abort', finish);
      renderer.close();
      layer.hidden = true;
      resolve();
    }
    function frame(now) {
      const elapsed = (now - start) * .001;
      if (elapsed >= 2.03) {
        finish();
      } else {
        renderer.draw(elapsed);
        raf = requestAnimationFrame(frame);
      }
    }
    if (signal?.aborted) finish();
    else {
      signal?.addEventListener('abort', finish, { once: true });
      raf = requestAnimationFrame(frame);
    }
  });
}
