(() => {
  const CONNECTIONS = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 4],
    [0, 5],
    [5, 6],
    [6, 7],
    [7, 8],
    [5, 9],
    [9, 10],
    [10, 11],
    [11, 12],
    [9, 13],
    [13, 14],
    [14, 15],
    [15, 16],
    [13, 17],
    [17, 18],
    [18, 19],
    [19, 20],
    [0, 17],
  ];

  const CAPACITY = 720;
  const RING_CAPACITY = 18;
  const HAND_POINTS = 21;
  const TIP_INDEXES = [4, 8, 12, 16, 20];
  const INFERENCE_INTERVAL_MS = 66;

  const particles = {
    x: new Float32Array(CAPACITY),
    y: new Float32Array(CAPACITY),
    px: new Float32Array(CAPACITY),
    py: new Float32Array(CAPACITY),
    vx: new Float32Array(CAPACITY),
    vy: new Float32Array(CAPACITY),
    life: new Float32Array(CAPACITY),
    maxLife: new Float32Array(CAPACITY),
    size: new Float32Array(CAPACITY),
    hue: new Float32Array(CAPACITY),
    active: new Uint8Array(CAPACITY),
    cursor: 0,
    count: 0,
  };

  const rings = {
    x: new Float32Array(RING_CAPACITY),
    y: new Float32Array(RING_CAPACITY),
    age: new Float32Array(RING_CAPACITY),
    life: new Float32Array(RING_CAPACITY),
    hue: new Float32Array(RING_CAPACITY),
    active: new Uint8Array(RING_CAPACITY),
    cursor: 0,
  };

  const hand = {
    x: new Float32Array(HAND_POINTS),
    y: new Float32Array(HAND_POINTS),
    px: new Float32Array(HAND_POINTS),
    py: new Float32Array(HAND_POINTS),
    live: false,
    updatedAt: 0,
  };

  const state = {
    mode: "trace",
    density: 28,
    hue: 176,
    pointerActive: false,
    pointerX: 0.52,
    pointerY: 0.48,
    pointerDown: false,
    fps: 0,
    camera: "fallback",
  };

  const els = {};
  let gridCache;

  document.addEventListener("DOMContentLoaded", () => {
    els.holder = document.querySelector("#lite-sketch");
    els.preview = document.querySelector("#lite-preview");
    els.fps = document.querySelector("#lite-fps");
    els.particles = document.querySelector("#lite-particles");
    els.camera = document.querySelector("#lite-camera");

    setupControls();
    setupPointer();

    if (window.p5) {
      startSketch();
      startMediaPipe();
    }
  });

  function setupControls() {
    document.querySelectorAll("[data-lite-mode]").forEach((button) => {
      button.addEventListener("click", () => {
        state.mode = button.dataset.liteMode;
        document.querySelectorAll("[data-lite-mode]").forEach((item) => {
          item.classList.toggle("active", item === button);
        });
      });
    });

    document.querySelector("#lite-density").addEventListener("input", (event) => {
      state.density = Number(event.currentTarget.value);
    });

    document.querySelectorAll("[data-lite-color]").forEach((button) => {
      button.addEventListener("click", () => {
        state.hue = hexToHue(button.dataset.liteColor);
        document.querySelectorAll("[data-lite-color]").forEach((item) => {
          item.classList.toggle("active", item === button);
        });
      });
    });
  }

  function setupPointer() {
    const update = (event) => {
      const rect = els.holder.getBoundingClientRect();
      state.pointerX = clamp((event.clientX - rect.left) / rect.width, 0, 1);
      state.pointerY = clamp((event.clientY - rect.top) / rect.height, 0, 1);
      state.pointerActive = true;
    };

    els.holder.addEventListener("pointermove", update);
    els.holder.addEventListener("pointerdown", (event) => {
      update(event);
      state.pointerDown = true;
      els.holder.setPointerCapture(event.pointerId);
    });
    els.holder.addEventListener("pointerup", () => {
      state.pointerDown = false;
    });
    els.holder.addEventListener("pointerleave", () => {
      state.pointerActive = false;
      state.pointerDown = false;
    });
  }

  async function startMediaPipe() {
    if (!navigator.mediaDevices?.getUserMedia || !window.Hands || !window.Camera) {
      setCamera("pointer");
      return;
    }

    try {
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;

      const hands = new window.Hands({
        locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
      });

      hands.setOptions({
        maxNumHands: 1,
        modelComplexity: 0,
        minDetectionConfidence: 0.62,
        minTrackingConfidence: 0.62,
      });

      hands.onResults((results) => {
        const landmarks = results.multiHandLandmarks?.[0];
        if (!landmarks) {
          hand.live = false;
          return;
        }

        for (let i = 0; i < HAND_POINTS; i += 1) {
          hand.px[i] = hand.x[i];
          hand.py[i] = hand.y[i];
          hand.x[i] = 1 - landmarks[i].x;
          hand.y[i] = landmarks[i].y;
        }
        hand.live = true;
        hand.updatedAt = performance.now();
      });

      let lastInference = 0;
      const camera = new window.Camera(video, {
        width: 640,
        height: 360,
        onFrame: async () => {
          const now = performance.now();
          if (now - lastInference < INFERENCE_INTERVAL_MS) return;
          lastInference = now;
          await hands.send({ image: video });
        },
      });

      await camera.start();
      setCamera("camera 640x360 / <=15fps");
    } catch (error) {
      console.warn("Lite camera fallback", error);
      setCamera("pointer");
    }
  }

  function startSketch() {
    const sketch = (p) => {
      let ctx;
      let frame = 0;

      p.setup = () => {
        const canvas = p.createCanvas(els.holder.clientWidth, els.holder.clientHeight);
        canvas.parent(els.holder);
        p.pixelDensity(1);
        p.frameRate(30);
        ctx = p.drawingContext;
        makeGridCache(p.width, p.height);
        clearCanvas(ctx, p.width, p.height, 1);
        primeParticles(p.width, p.height);

        document.querySelector("#lite-clear").addEventListener("click", () => {
          particles.active.fill(0);
          particles.count = 0;
          rings.active.fill(0);
          clearCanvas(ctx, p.width, p.height, 1);
        });

        document.querySelector("#lite-save").addEventListener("click", () => {
          p.saveCanvas(`gesture-bloom-lite-${Date.now()}`, "png");
        });

        window.gestureBloomLiteMetrics = () => ({
          activeParticles: particles.count,
          particleCapacity: CAPACITY,
          ringCapacity: RING_CAPACITY,
          liveHand: hand.live,
          fps: Math.round(p.frameRate()),
        });
      };

      p.windowResized = () => {
        p.resizeCanvas(els.holder.clientWidth, els.holder.clientHeight);
        ctx = p.drawingContext;
        makeGridCache(p.width, p.height);
        clearCanvas(ctx, p.width, p.height, 1);
      };

      p.draw = () => {
        frame += 1;
        state.fps = Math.round(p.frameRate());
        clearCanvas(ctx, p.width, p.height, 0.18);
        ctx.drawImage(gridCache, 0, 0);

        updateSyntheticHand(frame, p.width, p.height);
        drawRibbons(ctx, frame, p.width, p.height);
        emitFromHand(p.width, p.height, frame);
        updateParticles(ctx, frame, p.width, p.height);
        updateRings(ctx, p.width, p.height);
        drawHand(ctx, p.width, p.height);

        if (frame % 5 === 0) {
          updateReadouts();
          drawPreview();
        }
      };
    };

    new window.p5(sketch);
  }

  function makeGridCache(width, height) {
    gridCache = document.createElement("canvas");
    gridCache.width = width;
    gridCache.height = height;
    const ctx = gridCache.getContext("2d");
    ctx.strokeStyle = "rgba(108, 229, 218, 0.055)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= width; x += 56) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 0; y <= height; y += 56) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  }

  function clearCanvas(ctx, width, height, alpha) {
    ctx.fillStyle = `rgba(3, 7, 8, ${alpha})`;
    ctx.fillRect(0, 0, width, height);
  }

  function primeParticles(width, height) {
    const centers = [
      [width * 0.28, height * 0.38, 176],
      [width * 0.5, height * 0.54, 38],
      [width * 0.68, height * 0.36, 12],
    ];

    centers.forEach(([cx, cy, hue]) => {
      for (let i = 0; i < 70; i += 1) {
        const angle = Math.random() * Math.PI * 2;
        const radius = Math.random() * Math.min(width, height) * 0.18;
        addParticle(
          cx + Math.cos(angle) * radius,
          cy + Math.sin(angle * 1.2) * radius,
          Math.cos(angle + Math.PI / 2) * 0.85,
          Math.sin(angle + Math.PI / 2) * 0.85,
          hue + randomRange(-16, 16),
          randomRange(42, 92),
          randomRange(0.8, 2.6),
        );
      }
      addRing(cx, cy, hue, randomRange(24, 42));
    });
  }

  function updateSyntheticHand(frame, width, height) {
    if (hand.live && performance.now() - hand.updatedAt < 360) return;

    const time = frame / 30;
    const cx = (state.pointerActive ? state.pointerX : 0.55 + Math.sin(time * 0.75) * 0.12) * width;
    const cy = (state.pointerActive ? state.pointerY : 0.48 + Math.cos(time * 0.62) * 0.1) * height;
    const scale = Math.min(width, height) * (state.pointerDown ? 0.16 : 0.13);
    const spread = state.pointerDown ? 0.75 : 1;

    const coords = [
      [0, 1.45],
      [-0.32, 1.08],
      [-0.62, 0.72],
      [-0.9, 0.42],
      [-1.18, 0.1],
      [-0.38 * spread, 0.4],
      [-0.5 * spread, -0.1],
      [-0.56 * spread, -0.58],
      [-0.62 * spread, -1.02],
      [0, 0.3],
      [0.02, -0.22],
      [0.04, -0.78],
      [0.05, -1.22],
      [0.36 * spread, 0.4],
      [0.46 * spread, -0.1],
      [0.52 * spread, -0.56],
      [0.58 * spread, -0.94],
      [0.68 * spread, 0.62],
      [0.82 * spread, 0.2],
      [0.94 * spread, -0.2],
      [1.02 * spread, -0.5],
    ];

    for (let i = 0; i < HAND_POINTS; i += 1) {
      hand.px[i] = hand.x[i];
      hand.py[i] = hand.y[i];
      hand.x[i] = clamp((cx + coords[i][0] * scale) / width, 0.02, 0.98);
      hand.y[i] = clamp((cy + coords[i][1] * scale) / height, 0.02, 0.98);
    }
    hand.live = false;
  }

  function emitFromHand(width, height, frame) {
    const amount = Math.max(1, Math.floor(state.density / 12));
    const hue = state.hue + Math.sin(frame * 0.03) * 10;
    const thumbX = hand.x[4] * width;
    const thumbY = hand.y[4] * height;
    const indexX = hand.x[8] * width;
    const indexY = hand.y[8] * height;
    const pinch = Math.hypot(indexX - thumbX, indexY - thumbY);

    TIP_INDEXES.forEach((index, order) => {
      const x = hand.x[index] * width;
      const y = hand.y[index] * height;
      const vx = x - hand.px[index] * width;
      const vy = y - hand.py[index] * height;
      const speedBoost = Math.min(4, Math.floor(Math.hypot(vx, vy) / 18));
      const count = amount + speedBoost + (state.mode === "flow" ? 1 : 0);

      for (let i = 0; i < count; i += 1) {
        addParticle(
          x + randomRange(-5, 5),
          y + randomRange(-5, 5),
          vx * randomRange(0.025, 0.08) + randomRange(-0.6, 0.6),
          vy * randomRange(0.025, 0.08) + randomRange(-0.6, 0.6),
          hue + order * 8 + randomRange(-10, 10),
          randomRange(34, 74),
          randomRange(0.8, 2.6),
        );
      }
    });

    if (state.mode === "ring" || pinch < Math.min(width, height) * 0.1) {
      if (frame % (pinch < Math.min(width, height) * 0.1 ? 7 : 16) === 0) {
        addRing((thumbX + indexX) * 0.5, (thumbY + indexY) * 0.5, pinch < 70 ? 12 : hue + 22, 18);
      }
    }
  }

  function addParticle(x, y, vx, vy, hue, life, size) {
    const i = particles.cursor;
    particles.cursor = (particles.cursor + 1) % CAPACITY;
    if (!particles.active[i]) particles.count += 1;
    particles.active[i] = 1;
    particles.x[i] = x;
    particles.y[i] = y;
    particles.px[i] = x;
    particles.py[i] = y;
    particles.vx[i] = vx;
    particles.vy[i] = vy;
    particles.life[i] = life;
    particles.maxLife[i] = life;
    particles.size[i] = size;
    particles.hue[i] = hue;
  }

  function addRing(x, y, hue, startAge) {
    const i = rings.cursor;
    rings.cursor = (rings.cursor + 1) % RING_CAPACITY;
    rings.active[i] = 1;
    rings.x[i] = x;
    rings.y[i] = y;
    rings.age[i] = startAge;
    rings.life[i] = 58;
    rings.hue[i] = hue;
  }

  function updateParticles(ctx, frame, width, height) {
    ctx.lineCap = "round";
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < CAPACITY; i += 1) {
      if (!particles.active[i]) continue;

      particles.px[i] = particles.x[i];
      particles.py[i] = particles.y[i];

      const field =
        Math.sin(particles.x[i] * 0.006 + frame * 0.025) +
        Math.cos(particles.y[i] * 0.005 - frame * 0.018);
      const force = state.mode === "flow" ? 0.07 : 0.028;
      particles.vx[i] += Math.cos(field * Math.PI) * force;
      particles.vy[i] += Math.sin(field * Math.PI) * force;
      particles.vx[i] *= 0.986;
      particles.vy[i] *= 0.986;
      particles.x[i] += particles.vx[i];
      particles.y[i] += particles.vy[i];
      particles.life[i] -= 1;

      const alpha = Math.max(particles.life[i] / particles.maxLife[i], 0);
      ctx.strokeStyle = `hsla(${particles.hue[i]}, 78%, 66%, ${alpha * 0.62})`;
      ctx.lineWidth = Math.max(0.7, particles.size[i] * alpha);
      ctx.beginPath();
      ctx.moveTo(particles.px[i], particles.py[i]);
      ctx.lineTo(particles.x[i], particles.y[i]);
      ctx.stroke();

      if (
        particles.life[i] <= 0 ||
        particles.x[i] < -60 ||
        particles.y[i] < -60 ||
        particles.x[i] > width + 60 ||
        particles.y[i] > height + 60
      ) {
        particles.active[i] = 0;
        particles.count -= 1;
      }
    }
    ctx.globalCompositeOperation = "source-over";
  }

  function updateRings(ctx, width, height) {
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < RING_CAPACITY; i += 1) {
      if (!rings.active[i]) continue;
      const progress = rings.age[i] / rings.life[i];
      ctx.strokeStyle = `hsla(${rings.hue[i]}, 82%, 66%, ${(1 - progress) * 0.46})`;
      ctx.lineWidth = 1.5 + (1 - progress) * 2;
      ctx.beginPath();
      ctx.arc(rings.x[i], rings.y[i], 18 + progress * Math.min(width, height) * 0.22, 0, Math.PI * 2);
      ctx.stroke();
      rings.age[i] += 1;
      if (rings.age[i] > rings.life[i]) rings.active[i] = 0;
    }
    ctx.globalCompositeOperation = "source-over";
  }

  function drawRibbons(ctx, frame, width, height) {
    const centers = [
      [width * 0.26, height * 0.38, width * 0.18, height * 0.14, 176],
      [width * 0.52, height * 0.52, width * 0.22, height * 0.16, 38],
      [width * 0.68, height * 0.34, width * 0.22, height * 0.13, 12],
    ];
    ctx.globalCompositeOperation = "lighter";
    centers.forEach(([cx, cy, rx, ry, hue], index) => {
      ctx.strokeStyle = `hsla(${hue}, 74%, 62%, 0.16)`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let i = 0; i <= 48; i += 1) {
        const t = i / 48;
        const a = t * Math.PI * 2 + frame * 0.018 + index;
        const x = cx + Math.cos(a * (1 + index * 0.08)) * rx + Math.sin(a * 3) * 22;
        const y = cy + Math.sin(a * 1.2) * ry + Math.cos(a * 2) * 16;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    });
    ctx.globalCompositeOperation = "source-over";
  }

  function drawHand(ctx, width, height) {
    ctx.strokeStyle = "rgba(108, 229, 218, 0.42)";
    ctx.lineWidth = 1.2;
    CONNECTIONS.forEach(([from, to]) => {
      ctx.beginPath();
      ctx.moveTo(hand.x[from] * width, hand.y[from] * height);
      ctx.lineTo(hand.x[to] * width, hand.y[to] * height);
      ctx.stroke();
    });

    for (let i = 0; i < HAND_POINTS; i += 1) {
      ctx.fillStyle = TIP_INDEXES.includes(i) ? "#6ce5da" : "rgba(230, 246, 242, 0.76)";
      ctx.beginPath();
      ctx.arc(hand.x[i] * width, hand.y[i] * height, TIP_INDEXES.includes(i) ? 4 : 2.7, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPreview() {
    const ctx = els.preview.getContext("2d");
    const width = els.preview.width;
    const height = els.preview.height;
    ctx.clearRect(0, 0, width, height);
    ctx.strokeStyle = "rgba(238, 248, 245, 0.72)";
    ctx.lineWidth = 1.2;
    CONNECTIONS.forEach(([from, to]) => {
      ctx.beginPath();
      ctx.moveTo(hand.x[from] * width, hand.y[from] * height);
      ctx.lineTo(hand.x[to] * width, hand.y[to] * height);
      ctx.stroke();
    });

    for (let i = 0; i < HAND_POINTS; i += 1) {
      ctx.fillStyle = TIP_INDEXES.includes(i) ? "#ef5f44" : "#e8eef0";
      ctx.beginPath();
      ctx.arc(hand.x[i] * width, hand.y[i] * height, TIP_INDEXES.includes(i) ? 2.8 : 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function updateReadouts() {
    els.fps.textContent = `${state.fps || "--"} FPS`;
    els.particles.textContent = `${particles.count} particles`;
    els.camera.textContent = state.camera;
  }

  function setCamera(label) {
    state.camera = label;
    if (els.camera) els.camera.textContent = label;
  }

  function hexToHue(hex) {
    const value = hex.replace("#", "");
    const r = parseInt(value.slice(0, 2), 16) / 255;
    const g = parseInt(value.slice(2, 4), 16) / 255;
    const b = parseInt(value.slice(4, 6), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;
    if (delta === 0) return 176;
    let hue;
    if (max === r) hue = ((g - b) / delta) % 6;
    else if (max === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
    return (Math.round(hue * 60) + 360) % 360;
  }

  function randomRange(min, max) {
    return min + Math.random() * (max - min);
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }
})();
