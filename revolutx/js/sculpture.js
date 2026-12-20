// The indexed mesh is an extrusion of art/emblem.svg. The binary starts
// with a little-endian vertex count, then xyz and normal (six signed shorts
// at 1/32000 per unit), followed by unsigned 16 bit triangle indices.
const vertex = `
attribute vec3 position, normal;
uniform mediump float phase;
uniform vec2 fit;
varying vec3 vNormal, local;
void main(){
 float a=.64*sin(phase), b=.20*cos(phase), c=.17*sin(phase-.4);
 mat3 y=mat3(cos(a),0.,-sin(a),0.,1.,0.,sin(a),0.,cos(a));
 mat3 x=mat3(1.,0.,0.,0.,cos(b),sin(b),0.,-sin(b),cos(b));
 mat3 z=mat3(cos(c),sin(c),0.,-sin(c),cos(c),0.,0.,0.,1.);
 mat3 turn=y*x*z;
 vec3 p=turn*position;
 local=position;
 vNormal=turn*normal;
 gl_Position=vec4((p.xy+vec2(0.,.027*sin(phase)))*fit,-p.z*.7,1.-p.z*.22);
}
`;
const fragment = `
precision mediump float;
varying vec3 vNormal, local;
uniform mediump float phase;
uniform float paper;
void main(){
 vec3 n=normalize(vNormal);
 float curve=sin(5.*local.y+3.*local.x);
 float k=n.x*.58+n.y+.88*local.y-.42*local.x+.085*curve;
 float highlight=pow(max(0.,1.-abs(k-.32)),10.);
 float strip=pow(max(0.,1.-abs(k+.54)),8.);
 float face= .66+.17*cos(8.*k)+.045*sin(13.*k+phase)+.2*strip+.38*highlight;
 float edge=.13+.75*pow(.5+.5*sin(n.x*6.+n.y*4.+phase),3.);
 float light=mix(edge,face,smoothstep(.38,.77,abs(n.z)));
 light+=.19*pow(max(0.,1.-abs(k+.1)),28.);
 light=mix(light,light*.89-.06,paper);
 gl_FragColor=vec4(vec3(.943,.977,1.)*light+vec3(.037,.022,.01),1.);
}
`;
let current, geometry, releaseTimer;
function load() {
  if (!geometry)
    geometry = fetch(new URL("../art/mark.bin?rx=10.1", import.meta.url))
      .then((r) => {
        if (!r.ok) throw Error("mesh");
        return r.arrayBuffer();
      })
      .catch((e) => {
        geometry = null;
        throw e;
      });
  return geometry;
}
function createRenderer(canvas, bytes) {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: true,
    powerPreference: "low-power",
    depth: true,
  });
  if (!gl) throw Error("WebGL");
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const n = new DataView(bytes).getUint32(0, true);
  const faces = new Uint16Array(bytes, 4 + n * 12);
  function buffer(type, data) {
    const b = gl.createBuffer();
    gl.bindBuffer(type, b);
    gl.bufferData(type, data, gl.STATIC_DRAW);
    return b;
  }
  const vertices = buffer(
    gl.ARRAY_BUFFER,
    Float32Array.from(new Int16Array(bytes, 4, n * 6), (i) => i / 32000),
  );
  const indices = buffer(gl.ELEMENT_ARRAY_BUFFER, faces);
  for (const [attr, offset] of [
    ["position", 0],
    ["normal", 12],
  ]) {
    const loc = gl.getAttribLocation(program, attr);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 24, offset);
  }
  const phase = gl.getUniformLocation(program, "phase"),
    fit = gl.getUniformLocation(program, "fit"),
    paper = gl.getUniformLocation(program, "paper");
  gl.enable(gl.DEPTH_TEST);
  return {
    resize() {
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      const ratio = Math.min(
        Math.max(devicePixelRatio || 1, 1),
        2,
        760 / Math.max(w, h),
      );
      const width = Math.max(1, Math.round(w * ratio)),
        height = Math.max(1, Math.round(h * ratio));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      gl.viewport(0, 0, canvas.width, canvas.height);
      const side = Math.min(canvas.width, canvas.height);
      gl.uniform2f(fit, side / canvas.width, side / canvas.height);
    },
    draw(t) {
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(phase, t);
      gl.uniform1f(
        paper,
        document.documentElement.dataset.theme === "light" ? 1 : 0,
      );
      gl.drawElements(gl.TRIANGLES, faces.length, gl.UNSIGNED_SHORT, 0);
    },
    close() {
      gl.deleteBuffer(vertices);
      gl.deleteBuffer(indices);
      gl.deleteProgram(program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
export function updateSculpture(box, enabled) {
  if (!box) {
    // Keep one paused scene across short tab switches. No account data lives
    // inside the emblem. Long visits elsewhere release its GPU resources.
    if (current && !releaseTimer) {
      current.play(false);
      releaseTimer = setTimeout(() => {
        current?.dispose();
        current = null;
        releaseTimer = null;
      }, 12000);
    }
    return;
  }
  clearTimeout(releaseTimer);
  releaseTimer = null;
  if (current) {
    if (current.box !== box) {
      box.replaceWith(current.box);
      current.resume();
    }
    current.play(enabled);
    return;
  }
  const canvas = box.querySelector("canvas");
  let frame = 0,
    elapsed = 0,
    last = 0,
    visible = true,
    renderer,
    disposed = false;
  const draw = () => renderer?.draw(((elapsed % 5800) * Math.PI * 2) / 5800);
  function animate(now) {
    if (last && now - last < 1000 / 30 - 1) {
      frame = requestAnimationFrame(animate);
      return;
    }
    if (last) elapsed += Math.min(80, now - last);
    last = now;
    draw();
    frame = requestAnimationFrame(animate);
  }
  function play(on = enabled) {
    enabled = on;
    cancelAnimationFrame(frame);
    const running =
      on &&
      visible &&
      !document.hidden &&
      !disposed &&
      box.isConnected &&
      !document.documentElement.hasAttribute("data-launch") &&
      !document.body.classList.contains("menu-open") &&
      !document.querySelector("dialog[open],.brand-intro");
    box.classList.toggle("paused", !running);
    last = 0;
    if (!renderer || !box.isConnected) return;
    draw();
    if (running) frame = requestAnimationFrame(animate);
  }
  const sync = () => play();
  const cover = new MutationObserver(sync);
  cover.observe(document.body, { attributeFilter: ["class"], childList: true });
  const modals = new MutationObserver(sync);
  modals.observe(document.body, { subtree: true, attributeFilter: ["open"] });
  const resize = new ResizeObserver(() => {
    if (!canvas.isConnected) return;
    renderer?.resize();
    draw();
  });
  const view = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    play();
  });
  function lost(e) {
    e.preventDefault();
    box.classList.remove("lit");
    cancelAnimationFrame(frame);
    renderer = null;
  }
  function afterLaunch() {
    if (!disposed && box.isConnected) void start();
  }
  let starting = false;
  async function start() {
    if (starting || renderer || disposed) return;
    starting = true;
    try {
      const bytes = await load();
      if (disposed || !box.isConnected) return;
      renderer = createRenderer(canvas, bytes);
      renderer.resize();
      play();
      box.classList.add("lit");
    } catch {
      box.classList.remove("lit");
    } finally {
      starting = false;
    }
  }
  current = {
    box,
    play,
    resume() {
      visible = true;
      if (renderer) renderer.resize();
      else if (!document.documentElement.hasAttribute("data-launch"))
        void start();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      cover.disconnect();
      modals.disconnect();
      window.removeEventListener("rx-launch-end", afterLaunch);
      window.removeEventListener("rx-launch-end", sync);
      resize.disconnect();
      view.disconnect();
      document.removeEventListener("visibilitychange", sync);
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", start);
      renderer?.close();
    },
  };
  resize.observe(canvas);
  view.observe(box);
  document.addEventListener("visibilitychange", sync);
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", start);
  play();
  if (document.documentElement.hasAttribute("data-launch")) {
    void load().catch(() => {});
    window.addEventListener("rx-launch-end", afterLaunch, { once: true });
  } else {
    void start();
  }
}
