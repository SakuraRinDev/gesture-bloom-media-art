(() => {
  const HAND_CONNECTIONS_LOCAL = [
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

  const state = {
    mode: "draw",
    color: "#6ce5da",
    density: 62,
    trails: true,
    hands: [],
    renderFps: 0,
    pointer: {
      active: false,
      down: false,
      x: 0.5,
      y: 0.5,
    },
  };

  const elements = {};

  document.addEventListener("DOMContentLoaded", () => {
    cacheElements();
    setupControls();
    setupPointerInput();
    renderGalleryStills();
    startPreviewLoop();

    if (window.p5) {
      startArtwork();
      startMediaPipe();
      startReadoutLoop();
    } else {
      setCameraStatus("warn", "p5.js Error", "p5.js の CDN 読み込みを確認してください");
    }

    window.addEventListener("resize", renderGalleryStills);
  });

  function cacheElements() {
    elements.holder = document.querySelector("#sketch-holder");
    elements.workbench = document.querySelector(".workbench");
    elements.cameraDot = document.querySelector("#camera-dot");
    elements.panelCameraDot = document.querySelector("#panel-camera-dot");
    elements.cameraState = document.querySelector("#camera-state");
    elements.panelCameraState = document.querySelector("#panel-camera-state");
    elements.cameraDetail = document.querySelector("#camera-detail");
    elements.fpsState = document.querySelector("#fps-state");
    elements.landmarkDot = document.querySelector("#landmark-dot");
    elements.landmarkState = document.querySelector("#landmark-state");
    elements.preview = document.querySelector("#landmark-preview");
    elements.density = document.querySelector("#density-range");
    elements.densityOutput = document.querySelector("#density-output");
  }

  function setupControls() {
    document.querySelectorAll("[data-mode]").forEach((button) => {
      button.addEventListener("click", () => {
        state.mode = button.dataset.mode;
        document.querySelectorAll("[data-mode]").forEach((item) => {
          item.classList.toggle("active", item === button);
        });
      });
    });

    document.querySelectorAll("[data-color]").forEach((button) => {
      button.addEventListener("click", () => {
        state.color = button.dataset.color;
        document.querySelectorAll("[data-color]").forEach((item) => {
          item.classList.toggle("active", item === button);
        });
      });
    });

    elements.density.addEventListener("input", () => {
      state.density = Number(elements.density.value);
      elements.densityOutput.value = String(state.density);
    });

    document.querySelector("#trail-toggle").addEventListener("change", (event) => {
      state.trails = event.currentTarget.checked;
    });

    document.querySelector("#clear-button").addEventListener("click", () => {
      window.gestureBloom?.clear();
    });

    document.querySelector("#save-button").addEventListener("click", () => {
      window.gestureBloom?.save();
    });

    document.querySelector("#fullscreen-button").addEventListener("click", async () => {
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen();
        } else {
          await elements.workbench.requestFullscreen();
        }
      } catch (error) {
        console.warn("Fullscreen request failed", error);
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key.toLowerCase() === "s" && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        window.gestureBloom?.save();
      }
    });
  }

  function setupPointerInput() {
    const updatePointer = (event) => {
      const bounds = elements.holder.getBoundingClientRect();
      state.pointer.x = clamp((event.clientX - bounds.left) / bounds.width, 0, 1);
      state.pointer.y = clamp((event.clientY - bounds.top) / bounds.height, 0, 1);
      state.pointer.active = true;
    };

    elements.holder.addEventListener("pointerenter", updatePointer);
    elements.holder.addEventListener("pointermove", updatePointer);
    elements.holder.addEventListener("pointerdown", (event) => {
      updatePointer(event);
      state.pointer.down = true;
      elements.holder.setPointerCapture(event.pointerId);
    });
    elements.holder.addEventListener("pointerup", () => {
      state.pointer.down = false;
    });
    elements.holder.addEventListener("pointerleave", () => {
      state.pointer.active = false;
      state.pointer.down = false;
    });
  }

  async function startMediaPipe() {
    if (!navigator.mediaDevices?.getUserMedia || !window.Hands || !window.Camera) {
      setCameraStatus("warn", "Pointer Fallback", "MediaPipe またはカメラ API が使えないため、ポインターで操作します");
      return;
    }

    setCameraStatus("idle", "カメラ準備中", "ブラウザのカメラ権限を確認しています");

    try {
      const videoElement = document.createElement("video");
      videoElement.playsInline = true;
      videoElement.muted = true;

      const hands = new window.Hands({
        locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
      });

      hands.setOptions({
        maxNumHands: 2,
        modelComplexity: 1,
        minDetectionConfidence: 0.65,
        minTrackingConfidence: 0.65,
      });

      hands.onResults((results) => {
        state.hands = (results.multiHandLandmarks || []).map((landmarks, index) => ({
          landmarks,
          label: results.multiHandedness?.[index]?.label || "Hand",
          synthetic: false,
        }));
        const landmarkCount = state.hands.length * 21;
        updateLandmarkStatus(landmarkCount);
      });

      const camera = new window.Camera(videoElement, {
        onFrame: async () => {
          await hands.send({ image: videoElement });
        },
        width: 1280,
        height: 720,
      });

      await camera.start();
      setCameraStatus("active", "Webcam Active", "1280 x 720 / 手の 21 点を追跡中");
    } catch (error) {
      console.warn("MediaPipe camera failed", error);
      state.hands = [];
      updateLandmarkStatus(0);
      setCameraStatus("warn", "Pointer Fallback", "カメラ権限がないため、マウスやタッチで操作します");
    }
  }

  function startArtwork() {
    const sketch = (p) => {
      const particles = [];
      const rings = [];
      const trails = [[], []];
      let previousHands = [];
      let paletteShift = 0;

      p.setup = () => {
        const canvas = p.createCanvas(elements.holder.clientWidth, elements.holder.clientHeight);
        canvas.parent(elements.holder);
        p.pixelDensity(Math.min(window.devicePixelRatio || 1, 2));
        p.colorMode(p.HSB, 360, 100, 100, 1);
        p.noiseSeed(16);
        paintBackground(p, 1);
        primeArtwork(p, particles, rings);

        window.gestureBloom = {
          clear: () => {
            particles.length = 0;
            rings.length = 0;
            trails.forEach((trail) => {
              trail.length = 0;
            });
            paintBackground(p, 1);
          },
          save: () => {
            p.saveCanvas(`gesture-bloom-${Date.now()}`, "png");
          },
        };
      };

      p.windowResized = () => {
        p.resizeCanvas(elements.holder.clientWidth, elements.holder.clientHeight);
        paintBackground(p, 1);
      };

      p.draw = () => {
        state.renderFps = Math.round(p.frameRate());
        paintBackground(p, state.trails ? 0.12 : 1);
        drawGrid(p);

        paletteShift += 0.28;
        drawAmbientBloom(p, paletteShift);
        seedAmbientParticles(p, particles, paletteShift);

        const hands = getHandsForFrame(p);
        const attractors = [];

        hands.forEach((hand, handIndex) => {
          const points = hand.landmarks.map((landmark) => mapLandmark(p, landmark));
          const previous = previousHands[handIndex] || [];
          const hue = getHueFromHex(state.color) + handIndex * 22 + Math.sin(p.frameCount * 0.018) * 16;

          drawHandSkeleton(p, points, hue, hand.synthetic);
          drawMotionTrail(p, trails[handIndex], points[8], hue);
          emitFromHand(p, points, previous, particles, rings, hue + paletteShift * 0.08);

          attractors.push(points[8], points[12], points[4]);
        });

        updateParticles(p, particles, attractors);
        updateRings(p, rings);

        if (particles.length > 2400) {
          particles.splice(0, particles.length - 2400);
        }

        previousHands = hands.map((hand) => hand.landmarks.map((landmark) => ({ ...landmark })));
      };
    };

    new window.p5(sketch);
  }

  function paintBackground(p, alpha) {
    p.noStroke();
    p.fill(196, 44, 3.5, alpha);
    p.rect(0, 0, p.width, p.height);
  }

  function drawGrid(p) {
    const step = 56;
    p.push();
    p.stroke(178, 34, 52, 0.055);
    p.strokeWeight(1);
    for (let x = 0; x <= p.width; x += step) {
      p.line(x, 0, x, p.height);
    }
    for (let y = 0; y <= p.height; y += step) {
      p.line(0, y, p.width, y);
    }
    p.pop();
  }

  function primeArtwork(p, particles, rings) {
    const centers = [
      { x: p.width * 0.2, y: p.height * 0.34, hue: 178, radius: 0.2 },
      { x: p.width * 0.42, y: p.height * 0.58, hue: 38, radius: 0.22 },
      { x: p.width * 0.64, y: p.height * 0.36, hue: 12, radius: 0.24 },
    ];

    centers.forEach((center, centerIndex) => {
      rings.push({
        x: center.x,
        y: center.y,
        age: centerIndex * 8,
        life: 84,
        hue: center.hue,
        start: Math.min(p.width, p.height) * center.radius * 0.36,
        weight: 1.8,
      });

      for (let i = 0; i < 190; i += 1) {
        const angle = p.random(p.TWO_PI);
        const radius = p.random(12, Math.min(p.width, p.height) * center.radius);
        const x = center.x + Math.cos(angle) * radius * p.random(0.45, 1.25);
        const y = center.y + Math.sin(angle * 1.3) * radius * p.random(0.45, 1.12);
        particles.push({
          x,
          y,
          previousX: x - Math.cos(angle) * p.random(4, 28),
          previousY: y - Math.sin(angle) * p.random(4, 28),
          vx: Math.cos(angle + p.HALF_PI) * p.random(0.4, 1.6),
          vy: Math.sin(angle + p.HALF_PI) * p.random(0.4, 1.6),
          life: p.random(42, 128),
          maxLife: 128,
          size: p.random(0.8, 3.8),
          hue: center.hue + p.random(-20, 24),
          sat: p.random(54, 86),
          bright: p.random(76, 100),
          force: p.random(0.7, 1.7),
        });
      }
    });
  }

  function drawAmbientBloom(p, shift) {
    const time = p.frameCount * 0.012;
    const ribbons = [
      { cx: p.width * 0.22, cy: p.height * 0.38, rx: p.width * 0.2, ry: p.height * 0.18, hue: 178 },
      { cx: p.width * 0.45, cy: p.height * 0.58, rx: p.width * 0.23, ry: p.height * 0.2, hue: 38 },
      { cx: p.width * 0.68, cy: p.height * 0.34, rx: p.width * 0.3, ry: p.height * 0.16, hue: 12 },
    ];

    p.push();
    p.blendMode(p.ADD);
    ribbons.forEach((ribbon, ribbonIndex) => {
      for (let lane = 0; lane < 3; lane += 1) {
        p.noFill();
        p.stroke(ribbon.hue + lane * 8 + Math.sin(time + ribbonIndex) * 12, 72, 96, 0.13);
        p.strokeWeight(1.8 + lane * 2.2);
        p.beginShape();
        for (let i = 0; i <= 96; i += 1) {
          const t = i / 96;
          const angle = t * p.TWO_PI * (1.05 + lane * 0.18) + time * (1.4 + ribbonIndex * 0.25);
          const wave = Math.sin(t * p.TWO_PI * 3 + shift * 0.02 + lane) * 0.18;
          const x =
            ribbon.cx +
            Math.cos(angle + wave) * ribbon.rx * (0.62 + lane * 0.12) +
            Math.sin(t * p.TWO_PI + time) * p.width * 0.035;
          const y =
            ribbon.cy +
            Math.sin(angle * 1.22) * ribbon.ry * (0.68 + lane * 0.08) +
            Math.cos(t * p.TWO_PI * 2 + time) * p.height * 0.045;
          p.curveVertex(x, y);
        }
        p.endShape();
      }
    });
    p.blendMode(p.BLEND);
    p.pop();
  }

  function seedAmbientParticles(p, particles, shift) {
    if (state.hands.length > 0 || state.pointer.active || p.frameCount % 2 !== 0) {
      return;
    }

    const anchors = [
      { x: 0.28, y: 0.42, hue: 178 },
      { x: 0.46, y: 0.58, hue: 38 },
      { x: 0.66, y: 0.35, hue: 12 },
    ];

    anchors.forEach((anchor, anchorIndex) => {
      for (let i = 0; i < 8; i += 1) {
        const angle = p.random(p.TWO_PI);
        const radius = p.random(18, Math.min(p.width, p.height) * 0.16);
        const x = anchor.x * p.width + Math.cos(angle + shift * 0.01) * radius;
        const y = anchor.y * p.height + Math.sin(angle * 1.4) * radius;
        particles.push({
          x,
          y,
          previousX: x,
          previousY: y,
          vx: Math.cos(angle + p.HALF_PI) * p.random(0.25, 1.1),
          vy: Math.sin(angle + p.HALF_PI) * p.random(0.25, 1.1),
          life: p.random(40, 88),
          maxLife: 88,
          size: p.random(0.7, 2.6),
          hue: anchor.hue + anchorIndex * 4 + p.random(-18, 18),
          sat: p.random(54, 82),
          bright: p.random(72, 98),
          force: p.random(0.55, 1.35),
        });
      }
    });
  }

  function getHandsForFrame(p) {
    if (state.hands.length > 0) {
      return state.hands;
    }

    return [
      {
        landmarks: createSyntheticLandmarks(p.frameCount / 60),
        label: "Pointer",
        synthetic: true,
      },
    ];
  }

  function createSyntheticLandmarks(time) {
    const pointerIsDriving = state.pointer.active || state.pointer.down;
    const cx = pointerIsDriving ? state.pointer.x : 0.66 + Math.sin(time * 0.56) * 0.1;
    const cy = pointerIsDriving ? state.pointer.y : 0.48 + Math.cos(time * 0.44) * 0.1;
    const scale = pointerIsDriving ? 0.105 + (state.pointer.down ? 0.018 : 0) : 0.128 + Math.sin(time * 1.2) * 0.012;
    const spread = pointerIsDriving && state.pointer.down ? 0.72 : 1;
    const pulse = Math.sin(time * 2.3) * 0.014;

    const point = (screenX, screenY, z = 0) => ({
      x: 1 - clamp(screenX, 0.02, 0.98),
      y: clamp(screenY, 0.02, 0.98),
      z,
    });

    return [
      point(cx, cy + scale * 1.55, 0.04),
      point(cx - scale * 0.38, cy + scale * 1.15, 0.02),
      point(cx - scale * 0.72, cy + scale * 0.78, 0),
      point(cx - scale * 0.96, cy + scale * 0.45, -0.03),
      point(cx - scale * (1.28 - pulse * 4), cy + scale * 0.18, -0.05),
      point(cx - scale * 0.42 * spread, cy + scale * 0.42, 0.01),
      point(cx - scale * 0.55 * spread, cy - scale * 0.12, -0.03),
      point(cx - scale * 0.6 * spread, cy - scale * 0.62, -0.06),
      point(cx - scale * 0.64 * spread, cy - scale * 1.06, -0.08),
      point(cx, cy + scale * 0.34, 0),
      point(cx + pulse, cy - scale * 0.24, -0.04),
      point(cx + pulse * 1.4, cy - scale * 0.82, -0.07),
      point(cx + pulse * 1.8, cy - scale * 1.28, -0.09),
      point(cx + scale * 0.38 * spread, cy + scale * 0.44, 0.01),
      point(cx + scale * 0.48 * spread, cy - scale * 0.08, -0.03),
      point(cx + scale * 0.56 * spread, cy - scale * 0.58, -0.06),
      point(cx + scale * 0.6 * spread, cy - scale * 0.98, -0.08),
      point(cx + scale * 0.72 * spread, cy + scale * 0.66, 0.02),
      point(cx + scale * 0.86 * spread, cy + scale * 0.22, -0.02),
      point(cx + scale * 0.98 * spread, cy - scale * 0.2, -0.04),
      point(cx + scale * 1.08 * spread, cy - scale * 0.54, -0.06),
    ];
  }

  function mapLandmark(p, landmark) {
    return {
      x: (1 - landmark.x) * p.width,
      y: landmark.y * p.height,
      z: landmark.z || 0,
    };
  }

  function drawHandSkeleton(p, points, hue, synthetic) {
    p.push();
    p.stroke(hue, 52, 94, synthetic ? 0.26 : 0.48);
    p.strokeWeight(synthetic ? 1.1 : 1.45);
    HAND_CONNECTIONS_LOCAL.forEach(([from, to]) => {
      p.line(points[from].x, points[from].y, points[to].x, points[to].y);
    });

    points.forEach((point, index) => {
      const fingertip = [4, 8, 12, 16, 20].includes(index);
      p.noStroke();
      p.fill(hue + (fingertip ? 16 : 0), fingertip ? 68 : 42, 96, synthetic ? 0.42 : 0.76);
      p.circle(point.x, point.y, fingertip ? 11 : 7);
    });
    p.pop();
  }

  function drawMotionTrail(p, trail, point, hue) {
    trail.push({ x: point.x, y: point.y });
    while (trail.length > 52) {
      trail.shift();
    }

    if (trail.length < 3) {
      return;
    }

    p.push();
    p.noFill();
    for (let i = 1; i < trail.length; i += 1) {
      const alpha = i / trail.length;
      p.stroke(hue + alpha * 30, 58, 96, alpha * 0.18);
      p.strokeWeight(1 + alpha * 8);
      p.line(trail[i - 1].x, trail[i - 1].y, trail[i].x, trail[i].y);
    }
    p.pop();
  }

  function emitFromHand(p, points, previous, particles, rings, hue) {
    const tips = [4, 8, 12, 16, 20];
    const baseCount = Math.max(1, Math.round(state.density / 26));
    const palm = points[0];
    const indexTip = points[8];
    const thumbTip = points[4];
    const pinchDistance = p.dist(indexTip.x, indexTip.y, thumbTip.x, thumbTip.y);
    const pinchThreshold = Math.min(p.width, p.height) * 0.095;

    tips.forEach((tipIndex, order) => {
      const point = points[tipIndex];
      const prev = previous[tipIndex] ? mapLandmark(p, previous[tipIndex]) : point;
      const velocityX = point.x - prev.x;
      const velocityY = point.y - prev.y;
      const speed = Math.hypot(velocityX, velocityY);
      const speedBoost = Math.min(6, Math.floor(speed / 13));
      const count = baseCount + speedBoost + (state.mode === "flow" ? 1 : 0);

      for (let i = 0; i < count; i += 1) {
        particles.push({
          x: point.x + p.random(-9, 9),
          y: point.y + p.random(-9, 9),
          previousX: point.x,
          previousY: point.y,
          vx: velocityX * p.random(0.025, 0.12) + p.random(-0.9, 0.9),
          vy: velocityY * p.random(0.025, 0.12) + p.random(-0.9, 0.9),
          life: p.random(54, 132),
          maxLife: 132,
          size: p.random(1.2, 4.8) + order * 0.14,
          hue: hue + order * 9 + p.random(-14, 14),
          sat: p.random(54, 84),
          bright: p.random(78, 100),
          force: p.random(0.5, 1.5),
        });
      }
    });

    if (state.mode === "ring" || pinchDistance < pinchThreshold) {
      const ringEvery = pinchDistance < pinchThreshold ? 5 : 13;
      if (Math.floor(performance.now() / 16) % ringEvery === 0) {
        rings.push({
          x: (indexTip.x + thumbTip.x) / 2,
          y: (indexTip.y + thumbTip.y) / 2,
          age: 0,
          life: 58,
          hue: pinchDistance < pinchThreshold ? getHueFromHex("#ef5f44") : hue + 22,
          start: p.random(10, 28),
          weight: pinchDistance < pinchThreshold ? 2.2 : 1.5,
        });
      }
    }

    if (state.mode === "flow") {
      for (let i = 0; i < Math.ceil(state.density / 14); i += 1) {
        const angle = p.random(p.TWO_PI);
        const radius = p.random(12, 90);
        particles.push({
          x: palm.x + Math.cos(angle) * radius,
          y: palm.y + Math.sin(angle) * radius,
          previousX: palm.x,
          previousY: palm.y,
          vx: Math.cos(angle + p.HALF_PI) * p.random(0.6, 2.2),
          vy: Math.sin(angle + p.HALF_PI) * p.random(0.6, 2.2),
          life: p.random(46, 100),
          maxLife: 100,
          size: p.random(0.8, 2.4),
          hue: hue + p.random(-26, 38),
          sat: p.random(48, 78),
          bright: p.random(74, 96),
          force: p.random(1.1, 2.2),
        });
      }
    }
  }

  function updateParticles(p, particles, attractors) {
    p.push();
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const particle = particles[i];
      particle.previousX = particle.x;
      particle.previousY = particle.y;

      const noiseValue = p.noise(particle.x * 0.0022, particle.y * 0.0022, p.frameCount * 0.006);
      const angle = noiseValue * p.TWO_PI * 2.4;
      const fieldPower = state.mode === "flow" ? 0.12 : 0.052;
      particle.vx += Math.cos(angle) * fieldPower * particle.force;
      particle.vy += Math.sin(angle) * fieldPower * particle.force;

      if (state.mode === "flow") {
        attractors.forEach((point) => {
          const dx = point.x - particle.x;
          const dy = point.y - particle.y;
          const distanceSq = Math.max(dx * dx + dy * dy, 1600);
          const pull = 44 / distanceSq;
          particle.vx += -dy * pull;
          particle.vy += dx * pull;
        });
      }

      particle.vx *= 0.988;
      particle.vy *= 0.988;
      particle.x += particle.vx;
      particle.y += particle.vy;
      particle.life -= 1;

      const alpha = Math.max(particle.life / particle.maxLife, 0);
      p.stroke(particle.hue, particle.sat, particle.bright, alpha * 0.72);
      p.strokeWeight(particle.size * Math.max(alpha, 0.16));
      p.line(particle.previousX, particle.previousY, particle.x, particle.y);

      if (
        particle.life <= 0 ||
        particle.x < -80 ||
        particle.y < -80 ||
        particle.x > p.width + 80 ||
        particle.y > p.height + 80
      ) {
        particles.splice(i, 1);
      }
    }
    p.pop();
  }

  function updateRings(p, rings) {
    p.push();
    p.noFill();
    for (let i = rings.length - 1; i >= 0; i -= 1) {
      const ring = rings[i];
      const progress = ring.age / ring.life;
      const radius = ring.start + progress * Math.min(p.width, p.height) * 0.26;
      p.stroke(ring.hue, 72, 98, (1 - progress) * 0.7);
      p.strokeWeight(ring.weight + (1 - progress) * 2.4);
      p.circle(ring.x, ring.y, radius);
      ring.age += 1;
      if (ring.age > ring.life) {
        rings.splice(i, 1);
      }
    }
    p.pop();
  }

  function getHueFromHex(hex) {
    const value = hex.replace("#", "");
    const r = parseInt(value.slice(0, 2), 16) / 255;
    const g = parseInt(value.slice(2, 4), 16) / 255;
    const b = parseInt(value.slice(4, 6), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;

    if (delta === 0) {
      return 190;
    }

    let hue;
    if (max === r) {
      hue = ((g - b) / delta) % 6;
    } else if (max === g) {
      hue = (b - r) / delta + 2;
    } else {
      hue = (r - g) / delta + 4;
    }

    return (Math.round(hue * 60) + 360) % 360;
  }

  function startReadoutLoop() {
    const update = () => {
      elements.fpsState.textContent = state.renderFps ? String(state.renderFps) : "--";
      requestAnimationFrame(update);
    };
    update();
  }

  function startPreviewLoop() {
    const draw = () => {
      const liveHand = state.hands[0]?.landmarks;
      drawLandmarkPreview(liveHand || createSyntheticLandmarks(performance.now() / 1000));
      requestAnimationFrame(draw);
    };
    draw();
  }

  function drawLandmarkPreview(landmarks) {
    const canvas = elements.preview;
    const context = canvas.getContext("2d");
    const width = canvas.width;
    const height = canvas.height;
    const points = landmarks.map((landmark) => ({
      x: (1 - landmark.x) * width,
      y: landmark.y * height,
    }));

    context.clearRect(0, 0, width, height);
    context.fillStyle = "rgba(2, 5, 6, 0.28)";
    context.fillRect(0, 0, width, height);
    context.lineCap = "round";
    context.lineJoin = "round";

    context.strokeStyle = "rgba(232, 238, 240, 0.74)";
    context.lineWidth = 1.3;
    HAND_CONNECTIONS_LOCAL.forEach(([from, to]) => {
      context.beginPath();
      context.moveTo(points[from].x, points[from].y);
      context.lineTo(points[to].x, points[to].y);
      context.stroke();
    });

    points.forEach((point, index) => {
      const fingertip = [4, 8, 12, 16, 20].includes(index);
      context.beginPath();
      context.fillStyle = fingertip ? "#ef5f44" : "#dbe8e5";
      context.arc(point.x, point.y, fingertip ? 3.4 : 2.1, 0, Math.PI * 2);
      context.fill();
    });
  }

  function renderGalleryStills() {
    document.querySelectorAll(".mini-still").forEach((canvas) => {
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(320, Math.round(rect.width || 520));
      const height = Math.max(136, Math.round(rect.height || 220));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = width * dpr;
      canvas.height = height * dpr;

      const context = canvas.getContext("2d");
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawStill(context, width, height, Number(canvas.dataset.seed || 1));
    });
  }

  function drawStill(context, width, height, seed) {
    const random = seededRandom(seed);
    context.fillStyle = "#030607";
    context.fillRect(0, 0, width, height);

    const colors = ["#6ce5da", "#12aaa3", "#ef5f44", "#f3af4b", "#e8eef0"];
    for (let layer = 0; layer < 34; layer += 1) {
      const color = colors[Math.floor(random() * colors.length)];
      context.beginPath();
      context.strokeStyle = hexWithAlpha(color, 0.18 + random() * 0.28);
      context.lineWidth = 0.7 + random() * 3.2;

      const startX = random() * width;
      const startY = height * (0.25 + random() * 0.5);
      context.moveTo(startX, startY);

      for (let i = 0; i < 5; i += 1) {
        const cp1x = random() * width;
        const cp1y = random() * height;
        const cp2x = random() * width;
        const cp2y = random() * height;
        const endX = random() * width;
        const endY = height * (0.2 + random() * 0.6);
        context.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, endX, endY);
      }
      context.stroke();
    }

    for (let i = 0; i < 520; i += 1) {
      const color = colors[Math.floor(random() * colors.length)];
      context.fillStyle = hexWithAlpha(color, 0.18 + random() * 0.58);
      context.beginPath();
      context.arc(random() * width, random() * height, random() * 1.9 + 0.3, 0, Math.PI * 2);
      context.fill();
    }
  }

  function hexWithAlpha(hex, alpha) {
    const value = hex.replace("#", "");
    const r = parseInt(value.slice(0, 2), 16);
    const g = parseInt(value.slice(2, 4), 16);
    const b = parseInt(value.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function seededRandom(seed) {
    let value = seed % 2147483647;
    return () => {
      value = (value * 16807) % 2147483647;
      return (value - 1) / 2147483646;
    };
  }

  function setCameraStatus(kind, label, detail) {
    elements.cameraState.textContent = kind === "active" ? "ON" : kind === "warn" ? "FALLBACK" : "待機";
    elements.panelCameraState.textContent = label;
    elements.cameraDetail.textContent = detail;
    [elements.cameraDot, elements.panelCameraDot].forEach((dot) => {
      dot.classList.remove("active", "warn", "idle");
      dot.classList.add(kind);
    });
  }

  function updateLandmarkStatus(count) {
    elements.landmarkState.textContent = `${count} pts`;
    elements.landmarkDot.classList.toggle("active", count > 0);
    elements.landmarkDot.classList.toggle("idle", count === 0);
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }
})();
