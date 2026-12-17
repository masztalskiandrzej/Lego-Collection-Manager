/**
 * BrickHero — klockowy hero strony głównej.
 *
 * Inspiracja: komponent „Glass Cube” z 21st.dev (szklana kostka 2×2×2 z obracającymi się połówkami).
 * Tutaj zamiast szkła jest 8 kolorowych klocków LEGO z wypustkami, które unoszą się nad okrągłą
 * płytką konstrukcyjną. Połówki kostki co chwilę obracają się jak w kostce Rubika, a klocki
 * zapamiętują swoje nowe miejsca i ułożenie (wypustki mogą patrzeć w bok).
 *
 * Bez React/three.js: jeden shader WebGL 2 (ray marching po polach odległości), zwykły skrypt,
 * żeby pasował do reszty aplikacji (bez kroku budowania).
 *
 * - kamera sama krąży; przeciągnięcie myszą/palcem obraca widok, po 3 s bezczynności lot wraca,
 * - nic nie rysuje, gdy hero jest poza ekranem albo karta jest ukryta,
 * - przy wolnym GPU obniża rozdzielczość (do 55%), przy szybkim wraca do pełnej,
 * - przy „ogranicz ruch” w systemie: jedna nieruchoma klatka,
 * - bez WebGL 2: zostaje tło CSS (strona działa normalnie).
 */
(function () {
    'use strict';

    // ---------------------------------------------------------------------------------------------
    // Shadery
    // ---------------------------------------------------------------------------------------------

    const VERTEX = `#version 300 es
out vec2 vUv;
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = corner;
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}
`;

    const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;

in vec2 vUv;
out vec4 fragColor;

uniform float uAspect;
uniform float uFov;          // tan(połowy kąta widzenia w pionie)
uniform vec2 uShift;         // przesunięcie kostki na ekranie (np. w prawo na desktopie)
uniform vec3 uCamPos;
uniform mat3 uCamRot;        // kolumny: prawo, góra, przód
uniform vec3 uC[8];          // środki klocków (świat)
uniform mat3 uM[8];          // obrót klocka: lokalny -> świat
uniform vec3 uCol[8];        // kolor klocka (liniowy)
uniform vec3 uCubeC;         // środek całej kostki
uniform vec3 uPlate;         // kolor płytki
uniform vec3 uBgTop;
uniform vec3 uBgBottom;
uniform vec3 uAccent;        // ciepłe podświetlenie (żółć LEGO)

// klocek: sześcian z zaokrąglonymi krawędziami i 2×2 wypustkami na lokalnej górze (+y)
const float H = 0.45;
const float RB = 0.045;
const float SR = 0.118;
const float SO = 0.225;
const float SHH = 0.056;     // połowa wysokości wypustki
const float SCY = H + 0.034; // środek wypustki (wierzch na H + 0.09)

// okrągła płytka konstrukcyjna
const float PLATE_R = 2.55;
const float PLATE_T = 0.26;
const float CELL = 0.45;
const float FLOOR_Y = -0.26;

const vec3 SUN = vec3(-0.5, 0.82, 0.38);

float sdRoundBox(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}

float sdCyl(vec3 p, float r, float h) {
  vec2 d = abs(vec2(length(p.xz), p.y)) - vec2(r, h);
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
}

float stud(vec3 p) {
  return sdCyl(p, SR - 0.014, SHH - 0.014) - 0.014;
}

float brick(vec3 l) {
  float d = sdRoundBox(l, vec3(H), RB);
  if (l.y > H - 0.03) {
    vec3 q = l;
    q.xz = abs(q.xz) - SO;
    q.y -= SCY;
    d = min(d, stud(q));
  }
  return d;
}

float plate(vec3 p) {
  float r = length(p.xz);
  float d = sdCyl(p - vec3(0.0, -PLATE_T * 0.5, 0.0), PLATE_R - 0.05, PLATE_T * 0.5 - 0.05) - 0.05;
  if (p.y < 0.2 && r < PLATE_R) {
    // wypustki tylko w pełnych polach siatki, które mieszczą się na płytce
    vec2 cell = (floor(p.xz / CELL) + 0.5) * CELL;
    if (length(cell) < PLATE_R - 0.32) {
      vec3 s = p;
      s.xz -= cell;
      s.y -= 0.034;
      d = min(d, stud(s));
    } else {
      // pole bez wypustki: krok nie dalej niż do brzegu pola (+ odstęp wypustki od brzegu),
      // żeby nie przeskoczyć wypustki w sąsiednim polu
      vec2 l = abs(p.xz - cell);
      d = min(d, CELL * 0.5 - max(l.x, l.y) + 0.1);
    }
  }
  return d;
}

// odległość do sceny i co trafiliśmy: 0..7 klocek, 8 płytka
vec2 map(vec3 p) {
  vec2 res = vec2(plate(p), 8.0);
  float bound = length(p - uCubeC) - 1.78;
  if (bound > 0.15) return bound < res.x ? vec2(bound, -1.0) : res;
  for (int i = 0; i < 8; i++) {
    vec3 l = transpose(uM[i]) * (p - uC[i]);
    float d = brick(l);
    if (d < res.x) res = vec2(d, float(i));
  }
  return res;
}

float dist(vec3 p) { return map(p).x; }

vec3 normalAt(vec3 p) {
  const vec2 k = vec2(1.0, -1.0);
  const float e = 0.0008;
  return normalize(k.xyy * dist(p + k.xyy * e) + k.yyx * dist(p + k.yyx * e) +
                   k.yxy * dist(p + k.yxy * e) + k.xxx * dist(p + k.xxx * e));
}

float softShadow(vec3 ro, vec3 rd) {
  float res = 1.0;
  float t = 0.05;
  for (int i = 0; i < 40; i++) {
    vec2 h = map(ro + rd * t);
    // sfera ograniczająca kostkę (id -1) to tylko bezpieczny krok, nie geometria: nie rzuca półcienia
    if (h.y > -0.5) res = min(res, 8.0 * h.x / t);
    t += clamp(h.x, 0.04, 0.3);
    if (res < 0.004 || t > 7.0) break;
  }
  return clamp(res, 0.0, 1.0);
}

float occlusion(vec3 p, vec3 n) {
  float o = 0.0;
  float w = 1.0;
  for (int i = 1; i <= 5; i++) {
    float h = 0.025 * float(i * i);
    vec2 m = map(p + n * h);
    if (m.y > -0.5) o += (h - m.x) * w;
    w *= 0.6;
  }
  return clamp(1.0 - 2.2 * o, 0.0, 1.0);
}

// to, co odbija plastik: granatowe studio, biały softbox z góry, żółta poświata z tyłu
vec3 env(vec3 r) {
  vec3 c = mix(uBgBottom * 1.3, uBgTop * 2.2 + 0.04, smoothstep(-0.3, 0.8, r.y));
  float box = smoothstep(0.9, 0.97, dot(r, normalize(vec3(-0.45, 0.85, 0.3))));
  c += vec3(2.2) * box;
  float strip = smoothstep(0.86, 0.95, dot(r, normalize(vec3(0.75, 0.35, -0.55))));
  c += uAccent * 1.4 * strip;
  return c;
}

vec3 background(vec3 rd, vec2 uv) {
  vec3 c = mix(uBgBottom, uBgTop, smoothstep(-0.2, 0.6, rd.y));
  // ciepła poświata za kostką
  vec3 toCube = normalize(uCubeC - uCamPos);
  float halo = exp(-22.0 * (1.0 - dot(rd, toCube)));
  c += uAccent * 0.07 * halo;
  return c;
}

vec3 plastic(vec3 p, vec3 n, vec3 rd, vec3 albedo, float gloss) {
  vec3 L = normalize(SUN);
  float dif = max(dot(n, L), 0.0);
  float sh = dif > 0.0 ? softShadow(p + n * 0.015, L) : 0.0;
  float ao = occlusion(p, n);
  float sky = 0.5 + 0.5 * n.y;
  vec3 amb = mix(vec3(0.05, 0.07, 0.13), vec3(0.32, 0.38, 0.55), sky);
  float rim = max(dot(n, normalize(vec3(0.7, 0.15, -0.7))), 0.0);
  vec3 col = albedo * (2.1 * dif * sh * vec3(1.0, 0.96, 0.9) + 0.9 * amb * ao + 0.7 * rim * uAccent * ao);
  vec3 h = normalize(L - rd);
  float spec = pow(max(dot(n, h), 0.0), gloss) * dif * sh * (gloss / 40.0);
  float fre = pow(1.0 - max(dot(n, -rd), 0.0), 5.0);
  vec3 r = reflect(rd, n);
  col += (0.045 + 0.955 * fre) * env(r) * ao * 0.6 + spec * 0.9;
  return col;
}

vec3 floorAt(vec3 p, vec3 rd, float t) {
  float r = length(p.xz);
  vec3 c = mix(uBgBottom * 1.25, uBgBottom * 0.9, smoothstep(2.0, 9.0, r));
  // kontaktowy cień pod płytką
  float contact = 1.0 - smoothstep(PLATE_R - 0.05, PLATE_R + 0.9, r);
  c *= 1.0 - 0.6 * contact;
  // kolorowa poświata klocków na podłodze
  float glow = exp(-0.35 * dot(p.xz, p.xz));
  c += uAccent * 0.05 * glow;
  return mix(c, background(rd, vec2(0.0)), smoothstep(10.0, 30.0, t));
}

vec3 render(vec2 uv) {
  vec2 ndc = uv * 2.0 - 1.0;
  vec2 s = vec2((ndc.x - uShift.x) * uAspect, ndc.y - uShift.y) * uFov;
  vec3 rd = normalize(uCamRot * vec3(s, 1.0));
  vec3 ro = uCamPos;

  float t = 0.0;
  float id = -1.0;
  for (int i = 0; i < 120; i++) {
    vec2 h = map(ro + rd * t);
    if (h.x < 0.00025 * t && h.y > -0.5) { id = h.y; break; }
    t += h.x;
    if (t > 40.0) break;
  }

  if (id < -0.5) {
    if (rd.y < 0.0) {
      float tf = (FLOOR_Y - ro.y) / rd.y;
      vec3 p = ro + rd * tf;
      vec3 c = floorAt(p, rd, tf);
      // cień kostki na podłodze poza płytką
      float sh = softShadow(p + vec3(0.0, 0.01, 0.0), normalize(SUN));
      return c * mix(0.55, 1.0, sh);
    }
    return background(rd, uv);
  }

  vec3 p = ro + rd * t;
  vec3 n = normalAt(p);
  if (id > 7.5) {
    // płytka: jasnoszara jak klasyczna płytka konstrukcyjna, z drobną ciemniejszą krawędzią
    float r = length(p.xz);
    vec3 alb = uPlate;
    alb *= mix(1.0, 0.72, smoothstep(PLATE_R - 0.12, PLATE_R - 0.02, r) * step(p.y, -0.02));
    vec3 c = plastic(p, n, rd, alb, 40.0);
    // kolorowa poświata od klocków na płytce
    vec3 add = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      vec3 v = uC[i] - p;
      float d2 = dot(v, v);
      add += uCol[i] * max(v.y, 0.0) * inversesqrt(d2) / (d2 + 1.5);
    }
    return c + add * 0.06 * alb;
  }
  int k = int(id + 0.5);
  vec3 alb = uCol[0];
  for (int i = 0; i < 8; i++) if (i == k) alb = uCol[i];
  return plastic(p, n, rd, alb, 90.0);
}

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  vec3 c = render(vUv);
  vec2 e = (vUv - 0.5) * vec2(uAspect * 0.75, 1.0);
  c *= 1.0 - 0.28 * smoothstep(0.35, 1.1, length(e));
  c = aces(c * 0.95);
  fragColor = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
}
`;

    // ---------------------------------------------------------------------------------------------
    // Kolory
    // ---------------------------------------------------------------------------------------------

    // Klasyczne kolory LEGO (sRGB). Każdy z 8 klocków ma swój i zabiera go ze sobą przy obrotach.
    const BRICK_COLORS = ['#C91A09', '#F2CD37', '#0055BF', '#237841', '#F4F4F4', '#FE8A18', '#36AEBF', '#A5CA18'];
    const PLATE_COLOR = '#A0A5A9';     // light bluish gray
    const BG_TOP = '#0b2a4f';          // granat jak strona (#001f3f), odrobinę jaśniejszy u góry
    const BG_BOTTOM = '#06162a';
    const ACCENT = '#FFD500';          // żółć aplikacji
    // jaśniejsze studio dla jasnego motywu strony logowania
    const THEMES = {
        dark: { top: BG_TOP, bottom: BG_BOTTOM },
        light: { top: '#3f7fd0', bottom: '#1b4f93' }
    };

    function lin(hex) {
        const n = parseInt(hex.replace('#', ''), 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function (v) { return Math.pow(v / 255, 2.2); });
    }

    // ---------------------------------------------------------------------------------------------
    // Macierze 3×3 (wierszami)
    // ---------------------------------------------------------------------------------------------

    function mul(a, b) {
        const o = new Array(9);
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
            o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
        }
        return o;
    }
    function apply(m, v) {
        return [
            m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
            m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
            m[6] * v[0] + m[7] * v[1] + m[8] * v[2]
        ];
    }
    function rot(axis, a) {
        const c = Math.cos(a), s = Math.sin(a);
        if (axis === 0) return [1, 0, 0, 0, c, -s, 0, s, c];
        if (axis === 1) return [c, 0, s, 0, 1, 0, -s, 0, c];
        return [c, -s, 0, s, c, 0, 0, 0, 1];
    }
    const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];

    // ---------------------------------------------------------------------------------------------
    // Ruchy połówek (jak w kostce 2×2), z pamięcią ułożenia klocków
    // ---------------------------------------------------------------------------------------------

    function seeded(seed) {
        return function () {
            seed = (seed + 0x6d2b79f5) | 0;
            let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function createCube() {
        const cubies = [];
        for (let i = 0; i < 8; i++) {
            cubies.push({
                slot: [(i >> 2) - 0.5, ((i >> 1) & 1) - 0.5, (i & 1) - 0.5],
                orient: IDENTITY.slice(),
                color: lin(BRICK_COLORS[i])
            });
        }
        const rand = seeded(7);
        const TURN = 0.7, GAP = 0.18;
        const plan = [];
        let last = null;
        let current = { pause: 2.2 };
        let clock = 0;
        const ease = function (t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };

        function finish(move) {
            const q = rot(move.axis, move.dir * Math.PI / 2);
            cubies.forEach(function (c) {
                if (c.slot[move.axis] * move.side <= 0) return;
                c.slot = apply(q, c.slot).map(function (v) { return v < 0 ? -0.5 : 0.5; });
                c.orient = mul(q, c.orient).map(Math.round);
            });
        }

        // zwraca bieżący ruch: { axis, side, angle } albo null
        function step(delta) {
            clock += delta;
            if (!current) {
                if (!plan.length) {
                    const count = 2 + Math.floor(rand() * 3);
                    for (let i = 0; i < count; i++) {
                        let m;
                        do m = { axis: Math.floor(rand() * 3), side: rand() < 0.5 ? -1 : 1, dir: rand() < 0.5 ? -1 : 1 };
                        while (last && last.axis === m.axis && last.side === m.side);
                        plan.push(m);
                        last = m;
                    }
                    plan.push({ pause: 1.4 + rand() * 1.2 });
                }
                current = plan.shift();
                clock = 0;
            }
            if (current.pause !== undefined) {
                if (clock >= current.pause) current = null;
                return null;
            }
            if (clock < TURN) {
                return { axis: current.axis, side: current.side, angle: current.dir * (Math.PI / 2) * ease(clock / TURN) };
            }
            if (!current.done) { finish(current); current.done = true; }
            if (clock >= TURN + GAP) current = null;
            return null;
        }

        return { cubies: cubies, step: step };
    }

    // ---------------------------------------------------------------------------------------------
    // Renderer
    // ---------------------------------------------------------------------------------------------

    const PITCH = 0.96;
    const PIXEL_BUDGET = 2200000;

    function createRenderer(canvas, layout) {
        const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
        if (!gl) return null;

        function compile(type, src) {
            const s = gl.createShader(type);
            gl.shaderSource(s, src);
            gl.compileShader(s);
            if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
            return s;
        }
        let prog;
        try {
            prog = gl.createProgram();
            gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERTEX));
            gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAGMENT));
            gl.linkProgram(prog);
            if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'program');
        } catch (e) {
            console.error('BrickHero: shader nie zbudował się na tym GPU.', e);
            return null;
        }
        gl.useProgram(prog);
        gl.bindVertexArray(gl.createVertexArray());
        const cache = {};
        const at = function (n) {
            if (!(n in cache)) cache[n] = gl.getUniformLocation(prog, n);
            return cache[n];
        };

        gl.uniform3fv(at('uPlate'), lin(PLATE_COLOR));
        gl.uniform3fv(at('uAccent'), lin(ACCENT));

        function setTheme(name) {
            const th = THEMES[name] || THEMES.dark;
            gl.uniform3fv(at('uBgTop'), lin(th.top));
            gl.uniform3fv(at('uBgBottom'), lin(th.bottom));
        }
        setTheme('dark');

        let quality = 1;
        let aspect = 1;

        function resize() {
            const w0 = Math.max(1, canvas.clientWidth);
            const h0 = Math.max(1, canvas.clientHeight);
            const scale = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(PIXEL_BUDGET / (w0 * h0))) * quality;
            const w = Math.max(1, Math.floor(w0 * scale));
            const h = Math.max(1, Math.floor(h0 * scale));
            if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w;
                canvas.height = h;
            }
            aspect = w0 / h0;
            gl.viewport(0, 0, w, h);
            gl.uniform1f(at('uAspect'), aspect);
        }

        function setQuality(q) {
            if (Math.abs(q - quality) < 0.01) return;
            quality = q;
            resize();
        }

        const cData = new Float32Array(24);
        const mData = new Float32Array(72);
        const colData = new Float32Array(24);

        function draw(f) {
            if (gl.isContextLost()) return;
            // kamera
            const cp = Math.cos(f.pitch), sp = Math.sin(f.pitch);
            const pos = [
                f.target[0] + f.distance * cp * Math.sin(f.yaw),
                f.target[1] + f.distance * sp,
                f.target[2] + f.distance * cp * Math.cos(f.yaw)
            ];
            let fw = [f.target[0] - pos[0], f.target[1] - pos[1], f.target[2] - pos[2]];
            let len = Math.hypot(fw[0], fw[1], fw[2]);
            fw = fw.map(function (v) { return v / len; });
            let rt = [-fw[2], 0, fw[0]]; // fw × (0,1,0)
            len = Math.hypot(rt[0], rt[1], rt[2]);
            rt = rt.map(function (v) { return v / len; });
            const up = [rt[1] * fw[2] - rt[2] * fw[1], rt[2] * fw[0] - rt[0] * fw[2], rt[0] * fw[1] - rt[1] * fw[0]];
            gl.uniform3fv(at('uCamPos'), pos);
            gl.uniformMatrix3fv(at('uCamRot'), false, new Float32Array(rt.concat(up, fw)));

            // shift: na szerokim ekranie kostka w prawej części, na wąskim nieco wyżej
            const wide = aspect > 1.15;
            let shift = [wide ? Math.min(0.42, 0.12 + 0.2 * (aspect - 1)) : 0, wide ? 0 : 0.4];
            let fov = wide ? 0.42 : Math.max(0.42, 0.33 / aspect);
            if (layout) {
                const l = layout(aspect);
                if (l.shift) shift = l.shift;
                if (l.fov) fov = l.fov;
            }
            gl.uniform2f(at('uShift'), shift[0], shift[1]);
            gl.uniform1f(at('uFov'), fov);

            // klocki
            const spin = rot(1, f.spin);
            gl.uniform3fv(at('uCubeC'), f.centre);
            f.cubies.forEach(function (c, i) {
                let o = c.orient;
                let s = c.slot.map(function (v) { return v * PITCH; });
                if (f.move && c.slot[f.move.axis] * f.move.side > 0) {
                    const r = rot(f.move.axis, f.move.angle);
                    o = mul(r, o);
                    s = apply(r, s);
                }
                const m = mul(spin, o);
                const w = apply(spin, s);
                cData.set([f.centre[0] + w[0], f.centre[1] + w[1], f.centre[2] + w[2]], i * 3);
                for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) mData[i * 9 + k * 3 + r] = m[r * 3 + k];
                colData.set(c.color, i * 3);
            });
            gl.uniform3fv(at('uC'), cData);
            gl.uniformMatrix3fv(at('uM'), false, mData);
            gl.uniform3fv(at('uCol'), colData);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        }

        function dispose() {
            const ext = gl.getExtension('WEBGL_lose_context');
            if (ext) ext.loseContext();
        }

        return { draw: draw, resize: resize, setQuality: setQuality, setTheme: setTheme, dispose: dispose };
    }

    // ---------------------------------------------------------------------------------------------
    // Montaż w elemencie strony
    // ---------------------------------------------------------------------------------------------

    // opts (opcjonalnie):
    //   theme: 'dark' | 'light'            — kolor studia za kostką (domyślnie granat jak strona główna)
    //   layout: function (aspect) -> { shift: [x, y], fov }  — gdzie stoi kostka na ekranie
    function mount(root, opts) {
        if (!root || root.__brickHero) return root && root.__brickHero;
        opts = opts || {};
        const canvas = document.createElement('canvas');
        canvas.setAttribute('aria-hidden', 'true');
        canvas.className = 'brick-hero-canvas';
        root.prepend(canvas);
        const renderer = createRenderer(canvas, opts.layout);
        if (!renderer) {
            canvas.remove();
            root.classList.add('brick-hero-failed');
            return null;
        }
        root.classList.add('brick-hero-ready');

        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
        const cube = createCube();
        const clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
        const front = { yaw: 0.55, pitch: 0.36, distance: 8.4 };
        const pose = Object.assign({}, front);
        const target = Object.assign({}, front);
        let elapsed = 0;
        let idle = 3;
        // powolne kręcenie się kostki wokół własnej osi, gdy nikt jej nie trzyma
        let spinAngle = -0.5;
        let spinSpeed = 0;
        let flight = 0;
        let flightClock = 0;
        let move = null;
        let frame = 0;
        let previous = null;
        let onScreen = true;
        let drag = null;

        const render = function () {
            const moving = !reduced.matches;
            renderer.draw({
                yaw: pose.yaw,
                pitch: pose.pitch,
                distance: pose.distance,
                target: [0, 1.0, 0],
                centre: [0, 1.62 + (moving ? 0.07 * Math.sin(elapsed * 0.8) : 0), 0],
                spin: spinAngle,
                cubies: cube.cubies,
                move: move
            });
        };

        // tempo: przy wolnych klatkach mniej pikseli (min 55%), przy szybkich z powrotem więcej
        let quality = 1, slowFor = 0, fastFor = 0;
        const keepPace = function (sec) {
            if (sec > 0.25) return;
            if (sec > 1 / 40) { slowFor += sec; fastFor = 0; } else { fastFor += sec; slowFor = Math.max(0, slowFor - sec * 0.5); }
            if (slowFor > 1 && quality > 0.55) {
                quality = Math.max(0.55, quality * 0.82);
                renderer.setQuality(quality);
                slowFor = 0;
            } else if (fastFor > 4 && quality < 1) {
                quality = Math.min(1, quality * 1.1);
                renderer.setQuality(quality);
                fastFor = 0;
            }
        };

        const tick = function (now) {
            frame = 0;
            if (document.hidden || !onScreen) return;
            const raw = previous === null ? null : (now - previous) / 1000;
            const delta = raw === null ? 1 / 60 : Math.min(0.1, raw);
            previous = now;
            if (raw !== null) keepPace(raw);
            const still = reduced.matches;
            if (!drag) idle += delta;
            // nikt nie trzyma kostki -> płynnie rozpędza się do wolnego obrotu; złapana -> hamuje
            // (przy „ogranicz ruch” w systemie obraca się jeszcze wolniej, bez obrotów połówek)
            const wantSpin = drag || idle < 1.2 ? 0 : (still ? 0.12 : 0.3);
            spinSpeed += (wantSpin - spinSpeed) * (1 - Math.exp(-delta * 1.8));
            spinAngle += spinSpeed * delta;
            flight = !still && idle >= 3 ? Math.min(1, flight + delta / 1.5) : 0;
            if (flight > 0) {
                flightClock += delta;
                const w = flight * flight * (3 - 2 * flight);
                const k = 1 - Math.exp(-delta * 1.5 * w);
                target.yaw += 0.22 * w * delta;
                target.pitch += (0.34 + 0.1 * Math.sin(flightClock * 0.5) - target.pitch) * k;
                target.distance += (8.4 + 0.8 * Math.sin(flightClock * 0.37) - target.distance) * k;
            }
            const ease = drag || still ? 1 : 1 - Math.exp(-delta * 10);
            pose.yaw += (target.yaw - pose.yaw) * ease;
            pose.pitch += (target.pitch - pose.pitch) * ease;
            pose.distance += (target.distance - pose.distance) * ease;
            if (!still) {
                elapsed += delta;
                move = cube.step(delta);
            } else move = null;
            render();
            if (!still || drag || spinSpeed > 0.001 || idle < 1.5) request();
            else previous = null;
        };
        const request = function () {
            if (!frame && !document.hidden && onScreen) frame = requestAnimationFrame(tick);
        };

        // przeciąganie obraca kamerę
        const onDown = function (e) {
            if (e.button !== 0) return;
            canvas.setPointerCapture(e.pointerId);
            drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
            target.yaw = pose.yaw;
            target.pitch = pose.pitch;
            idle = 0;
            flight = 0;
            root.classList.add('is-dragging');
            request();
        };
        const onMove = function (e) {
            if (!drag || e.pointerId !== drag.id) return;
            const width = clamp(root.clientWidth * 0.7, 320, 900);
            target.yaw -= ((e.clientX - drag.x) * 2 * Math.PI) / width;
            target.pitch = clamp(target.pitch + (e.clientY - drag.y) * 0.006, 0.08, 0.9);
            drag.x = e.clientX;
            drag.y = e.clientY;
            idle = 0;
            request();
        };
        const onUp = function (e) {
            if (!drag || (e && e.pointerId !== drag.id)) return;
            drag = null;
            root.classList.remove('is-dragging');
            request();
        };
        canvas.addEventListener('pointerdown', onDown);
        canvas.addEventListener('pointermove', onMove);
        canvas.addEventListener('pointerup', onUp);
        canvas.addEventListener('pointercancel', onUp);
        canvas.addEventListener('lostpointercapture', onUp);

        const sizeWatch = new ResizeObserver(function () {
            renderer.resize();
            render();
        });
        sizeWatch.observe(root);
        const sight = new IntersectionObserver(function (entries) {
            onScreen = entries[0].isIntersecting;
            previous = null;
            if (onScreen) request();
            else if (frame) { cancelAnimationFrame(frame); frame = 0; }
        });
        sight.observe(root);
        document.addEventListener('visibilitychange', function () {
            previous = null;
            if (!document.hidden) request();
        });
        reduced.addEventListener('change', request);

        if (opts.theme) renderer.setTheme(opts.theme);
        renderer.resize();
        render();
        request();

        root.__brickHero = {
            dispose: renderer.dispose,
            setTheme: function (name) {
                renderer.setTheme(name);
                render();
            }
        };
        return root.__brickHero;
    }

    window.BrickHero = { mount: mount };
})();
