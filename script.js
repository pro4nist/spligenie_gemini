(() => {
  // Константы орбитальной механики (уравнения Хилла — Клохесси — Уилтшира, LEO ~400 км)
  const N_ORBIT = 0.00113; // угловая скорость орбиты (рад/с)
  const MAX_SIM_TIME = 1800; // лимит времени миссии (30 мин модельного времени)

  // Предустановленные игровые миссии
  const MISSIONS = [
    {
      name: "Базовая стыковка (МКС)",
      x: -600, y: -180, z: 90,
      maxDv: 35, corrCount: 3, corrInterval: 110, corrGain: 85,
      finalDist: 80, dockSpeed: 0.25
    },
    {
      name: "Перехват с фазированием",
      x: -1400, y: -320, z: -120,
      maxDv: 45, corrCount: 4, corrInterval: 140, corrGain: 85,
      finalDist: 100, dockSpeed: 0.25
    },
    {
      name: "Боковой увод и коррекция",
      x: 450, y: 260, z: 340,
      maxDv: 40, corrCount: 4, corrInterval: 100, corrGain: 90,
      finalDist: 90, dockSpeed: 0.20
    },
    {
      name: "Дефицит топлива (Хардкор)",
      x: -950, y: -240, z: 160,
      maxDv: 14, corrCount: 3, corrInterval: 130, corrGain: 90,
      finalDist: 75, dockSpeed: 0.20
    }
  ];

  // Состояние симулятора
  const state = {
    running: false,
    finished: false,
    time: 0,
    phase: "ОЖИДАНИЕ",
    // Относительные координаты (м) и скорости (м/с) в орбитальной СК ЛВЛГ (цель в 0,0,0)
    pos: { x: -600, y: -180, z: 90 },
    vel: { x: 0, y: 0, z: 0 },
    dvTotal: 35,
    dvUsed: 0,
    correctionsDone: 0,
    nextCorrTime: 110,
    trail: [],
    thrusterFlash: 0,
    lastThrustDir: { x: 0, y: 0, z: 0 },
    stars: []
  };

  // Настройки 3D камеры
  const camera = {
    mode: "chase", // chase | target | side
    yaw: 0.55,
    pitch: 0.35,
    zoom: 1.0,
    dragging: false,
    lastX: 0,
    lastY: 0
  };

  // DOM элементы
  const canvas = document.getElementById("spaceCanvas");
  const ctx = canvas.getContext("2d");

  const el = {
    missionSelect: document.getElementById("missionSelect"),
    phaseDisplay: document.getElementById("phaseDisplay"),
    distDisplay: document.getElementById("distDisplay"),
    velDisplay: document.getElementById("velDisplay"),
    fuelDisplay: document.getElementById("fuelDisplay"),
    btnStart: document.getElementById("btnStart"),
    btnPause: document.getElementById("btnPause"),
    btnReset: document.getElementById("btnReset"),
    timeScale: document.getElementById("timeScale"),
    initX: document.getElementById("initX"),
    initY: document.getElementById("initY"),
    initZ: document.getElementById("initZ"),
    maxDv: document.getElementById("maxDv"),
    maxDvLabel: document.getElementById("maxDvLabel"),
    burn1X: document.getElementById("burn1X"),
    burn1Y: document.getElementById("burn1Y"),
    btnAutoCalc: document.getElementById("btnAutoCalc"),
    corrCount: document.getElementById("corrCount"),
    corrInterval: document.getElementById("corrInterval"),
    corrGain: document.getElementById("corrGain"),
    corrGainLabel: document.getElementById("corrGainLabel"),
    finalDist: document.getElementById("finalDist"),
    dockSpeed: document.getElementById("dockSpeed"),
    manualThrusters: document.getElementById("manualThrusters"),
    telX: document.getElementById("telX"),
    telY: document.getElementById("telY"),
    telZ: document.getElementById("telZ"),
    telTime: document.getElementById("telTime"),
    telCorr: document.getElementById("telCorr"),
    telAlign: document.getElementById("telAlign"),
    eventLog: document.getElementById("eventLog"),
    manualPad: document.getElementById("manualPad"),
    resultModal: document.getElementById("resultModal"),
    resBadge: document.getElementById("resBadge"),
    resSummary: document.getElementById("resSummary"),
    resScore: document.getElementById("resScore"),
    criteriaList: document.getElementById("criteriaList"),
    btnMobileResult: document.getElementById("btnMobileResult")
  };

  // Инициализация звёздного неба для 3D фона
  function initStars() {
    state.stars = [];
    for (let i = 0; i < 260; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const r = 4000;
      state.stars.push({
        x: r * Math.sin(phi) * Math.cos(theta),
        y: r * Math.sin(phi) * Math.sin(theta),
        z: r * Math.cos(phi),
        size: Math.random() * 1.6 + 0.4,
        alpha: Math.random() * 0.6 + 0.3
      });
    }
  }

  function addLog(msg, type = "") {
    const li = document.createElement("li");
    const mins = String(Math.floor(state.time / 60)).padStart(2, "0");
    const secs = String(Math.floor(state.time % 60)).padStart(2, "0");
    li.textContent = `[${mins}:${secs}] ${msg}`;
    if (type) li.className = type;
    el.eventLog.prepend(li);
  }

  // Расчёт оптимального фазирующего импульса (метод наведения Ламберта в ЛВЛГ)
  function autoCalculateBurn() {
    const x0 = parseFloat(el.initX.value) || 0;
    const y0 = parseFloat(el.initY.value) || 0;
    const T = 360; // целевое время перелёта 6 минут
    const nt = N_ORBIT * T;
    const s = Math.sin(nt);
    const c = Math.cos(nt);
    const denom = 4 * s - 3 * nt;

    if (Math.abs(denom) > 1e-4) {
      const vx0 = ((x0 * N_ORBIT * s) + y0 * N_ORBIT * (6 * (nt * s - 2 * (1 - c)))) / denom;
      const vy0 = (-y0 * N_ORBIT * (3 * nt * c - 4 * s) - 2 * x0 * N_ORBIT * (1 - c)) / denom;
      el.burn1X.value = Math.max(-5, Math.min(5, vx0)).toFixed(2);
      el.burn1Y.value = Math.max(-5, Math.min(5, vy0)).toFixed(2);
      addLog(`Авторасчёт: ΔVx=${el.burn1X.value} м/с, ΔVy=${el.burn1Y.value} м/с`, "good");
    }
  }

  // Применение импульса двигателя с учётом расхода топлива ΔV
  function applyImpulse(dvx, dvy, dvz, label = "") {
    const mag = Math.hypot(dvx, dvy, dvz);
    if (mag <= 1e-6) return false;

    const rem = state.dvTotal - state.dvUsed;
    if (rem <= 0) {
      addLog("Топливо исчерпано! Импульс невозможен.", "bad");
      return false;
    }

    const scale = mag > rem ? rem / mag : 1;
    state.vel.x += dvx * scale;
    state.vel.y += dvy * scale;
    state.vel.z += dvz * scale;
    state.dvUsed += mag * scale;
    state.thrusterFlash = 0.35;
    state.lastThrustDir = { x: dvx * scale, y: dvy * scale, z: dvz * scale };

    if (label) {
      addLog(`${label}: ΔV = ${(mag * scale).toFixed(2)} м/с`);
    }
    return true;
  }

  // Сброс симуляции к начальным параметрам
  function resetSimulation() {
    state.running = false;
    state.finished = false;
    state.time = 0;
    state.phase = "ОЖИДАНИЕ";
    state.pos = {
      x: parseFloat(el.initX.value) || 0,
      y: parseFloat(el.initY.value) || 0,
      z: parseFloat(el.initZ.value) || 0
    };
    state.vel = { x: 0, y: 0, z: 0 };
    state.dvTotal = parseFloat(el.maxDv.value) || 35;
    state.dvUsed = 0;
    state.correctionsDone = 0;
    state.nextCorrTime = parseFloat(el.corrInterval.value) || 120;
    state.trail = [{ ...state.pos }];
    state.thrusterFlash = 0;

    el.btnStart.disabled = false;
    el.btnPause.disabled = true;
    el.resultModal.classList.add("hidden");
    el.btnMobileResult.classList.add("hidden");
    el.eventLog.innerHTML = "";
    addLog("Системы готовы. Задайте параметры и нажмите «Пуск».");
    updateHUD();
  }

  // Запуск моделирования
  function startSimulation() {
    if (state.finished) resetSimulation();
    if (state.time === 0) {
      // Начальный импульс изменения орбиты
      state.phase = "1. ИЗМЕНЕНИЕ ОРБИТЫ";
      const bx = parseFloat(el.burn1X.value) || 0;
      const by = parseFloat(el.burn1Y.value) || 0;
      const bz = -state.pos.z * N_ORBIT * 0.6; // начальная компенсация бокового ухода Z
      applyImpulse(bx, by, bz, "Импульс изменения орбиты");
      // На мобильных автоматически закрываем модалку параметров при старте
      document.querySelectorAll(".floating-panel").forEach(p => p.classList.remove("open"));
      document.querySelectorAll(".dock-btn").forEach(b => b.classList.remove("active"));
    }
    state.running = true;
    el.btnStart.disabled = true;
    el.btnPause.disabled = false;
  }

  function pauseSimulation() {
    state.running = false;
    el.btnStart.disabled = false;
    el.btnPause.disabled = true;
    addLog("Моделирование на паузе.", "warn");
  }

  // Шаг физики: уравнения относительного движения Хилла — Клохесси — Уилтшира
  function stepPhysics(dt) {
    const { x, y, z } = state.pos;
    const { x: vx, y: vy, z: vz } = state.vel;

    // Ускорения в орбитальной системе координат (Кориолис + гравитационный градиент)
    const ax = -2 * N_ORBIT * vy;
    const ay = 3 * N_ORBIT * N_ORBIT * y + 2 * N_ORBIT * vx;
    const az = -N_ORBIT * N_ORBIT * z;

    state.vel.x += ax * dt;
    state.vel.y += ay * dt;
    state.vel.z += az * dt;

    state.pos.x += state.vel.x * dt;
    state.pos.y += state.vel.y * dt;
    state.pos.z += state.vel.z * dt;

    state.time += dt;
    if (state.thrusterFlash > 0) state.thrusterFlash = Math.max(0, state.thrusterFlash - dt);

    // Сохранение траектории для 3D отрисовки
    const lastPt = state.trail[state.trail.length - 1];
    if (!lastPt || Math.hypot(state.pos.x - lastPt.x, state.pos.y - lastPt.y, state.pos.z - lastPt.z) > 6) {
      state.trail.push({ ...state.pos });
      if (state.trail.length > 450) state.trail.shift();
    }

    const dist = Math.hypot(state.pos.x, state.pos.y, state.pos.z);
    const relSpeed = Math.hypot(state.vel.x, state.vel.y, state.vel.z);
    const finalDist = parseFloat(el.finalDist.value) || 80;
    const maxCorr = parseInt(el.corrCount.value, 10) || 0;
    const corrInterval = parseFloat(el.corrInterval.value) || 120;
    const gain = (parseFloat(el.corrGain.value) || 85) / 100;

    // Этап 2: Серии коррекций на дальнем участке
    if (dist > finalDist) {
      if (state.time > 15) state.phase = "2. СЕРИЯ КОРРЕКЦИЙ";
      if (state.correctionsDone < maxCorr && state.time >= state.nextCorrTime) {
        state.correctionsDone++;
        state.nextCorrTime += corrInterval;

        // Прогнозное наведение на центр цели (0, 0, 0)
        const tGo = Math.max(45, Math.min(220, dist / Math.max(0.8, relSpeed)));
        const reqVx = -state.pos.x / tGo;
        const reqVy = (-state.pos.y / tGo) - (N_ORBIT * state.pos.x * 0.5);
        const reqVz = -state.pos.z / tGo;

        const dvx = (reqVx - state.vel.x) * gain;
        const dvy = (reqVy - state.vel.y) * gain;
        const dvz = (reqVz - state.vel.z) * gain;

        applyImpulse(dvx, dvy, dvz, `Коррекция #${state.correctionsDone}`);
      }
    } else {
      // Этап 3: Финальное сближение и выравнивание по стыковочному коридору
      state.phase = "3. ФИНАЛЬНОЕ СБЛИЖЕНИЕ";
      const targetDockSpeed = parseFloat(el.dockSpeed.value) || 0.25;
      const desiredSpeed = Math.max(targetDockSpeed, (dist / finalDist) * 1.1);

      const dirX = -state.pos.x / (dist || 1);
      const dirY = -state.pos.y / (dist || 1);
      const dirZ = -state.pos.z / (dist || 1);

      const desVx = dirX * desiredSpeed;
      const desVy = dirY * desiredSpeed;
      const desVz = dirZ * desiredSpeed;

      // Плавное торможение и удержание оси
      const errVx = desVx - state.vel.x;
      const errVy = desVy - state.vel.y;
      const errVz = desVz - state.vel.z;
      const errMag = Math.hypot(errVx, errVy, errVz);

      if (errMag > 0.04) {
        const stepBurn = Math.min(errMag, 0.35 * dt * 4);
        applyImpulse(
          (errVx / errMag) * stepBurn,
          (errVy / errMag) * stepBurn,
          (errVz / errMag) * stepBurn
        );
      }
    }

    // Проверка условий завершения (стыковка, столкновение, промах, лимит времени)
    if (dist <= 4.5) {
      finishSimulation(true, dist, relSpeed);
    } else if (state.time >= MAX_SIM_TIME) {
      finishSimulation(false, dist, relSpeed, "Превышено контрольное время орбитального окна (30 мин).");
    } else if (dist > 4500) {
      finishSimulation(false, dist, relSpeed, "Аппарат ушёл с орбиты перехвата (дистанция > 4.5 км).");
    }
  }

  // Подведение численного итога с объяснимыми критериями успеха
  function finishSimulation(reachedTarget, dist, relSpeed, failReason = "") {
    state.running = false;
    state.finished = true;
    state.phase = "ЗАВЕРШЕНО";
    el.btnStart.disabled = false;
    el.btnPause.disabled = true;

    const maxAllowedSpeed = (parseFloat(el.dockSpeed.value) || 0.25) + 0.12;
    const fuelLeftPct = Math.max(0, ((state.dvTotal - state.dvUsed) / state.dvTotal) * 100);
    const alignOffset = Math.hypot(state.pos.y, state.pos.z);

    // Оценка по 4 прозрачным критериям
    const critDist = reachedTarget && dist <= 5.0;
    const critSpeed = reachedTarget && relSpeed <= maxAllowedSpeed;
    const critFuel = fuelLeftPct >= 5;
    const critTime = state.time < MAX_SIM_TIME;

    const success = critDist && critSpeed && critFuel && critTime;

    // Расчёт игрового рейтинга (0–1000)
    let score = 0;
    if (success) {
      const fuelBonus = Math.round(fuelLeftPct * 4);
      const speedAccuracy = Math.max(0, Math.round((1 - Math.abs(relSpeed - (parseFloat(el.dockSpeed.value) || 0.25)) / 0.5) * 300));
      const timeBonus = Math.max(0, Math.round((1 - state.time / MAX_SIM_TIME) * 300));
      score = Math.min(1000, 300 + fuelBonus + speedAccuracy + timeBonus);
    }

    el.resBadge.textContent = success ? "СТЫКОВКА УСПЕШНА" : "СБЛИЖЕНИЕ НЕ ВЫПОЛНЕНО";
    el.resBadge.className = `result-banner ${success ? "success" : "fail"}`;

    if (success) {
      el.resSummary.textContent = `Управляемый аппарат мягко состыковался с целью за ${Math.round(state.time)} с. Все параметры касания в пределах допуска.`;
    } else if (failReason) {
      el.resSummary.textContent = failReason;
    } else if (!critSpeed) {
      el.resSummary.textContent = `Жёсткое соударение! Скорость касания (${relSpeed.toFixed(2)} м/с) превысила безопасный порог (${maxAllowedSpeed.toFixed(2)} м/с).`;
    } else {
      el.resSummary.textContent = "Топливо израсходовано до завершения стабилизации стыковочного узла.";
    }

    el.resScore.textContent = `${score} / 1000`;

    const criteria = [
      {
        ok: critDist,
        title: `1. Точность приведения: ${dist.toFixed(1)} м (норма ≤ 5.0 м)`,
        desc: critDist ? "Аппарат вошёл в зону захвата стыковочного механизма." : "Не достигнута дистанция механического захвата."
      },
      {
        ok: critSpeed,
        title: `2. Скорость касания: ${relSpeed.toFixed(2)} м/с (норма ≤ ${maxAllowedSpeed.toFixed(2)} м/с)`,
        desc: critSpeed ? "Кинетическая энергия удара погашена, амортизаторы в норме." : "Превышена допустимая скорость контакта — риск повреждения узла."
      },
      {
        ok: critFuel,
        title: `3. Остаток топлива (ΔV): ${fuelLeftPct.toFixed(1)}% (${(state.dvTotal - state.dvUsed).toFixed(1)} м/с)`,
        desc: critFuel ? "Сохранён навигационный резерв топлива на случай увода." : "Бак опустошён полностью — потеряна управляемость на финале."
      },
      {
        ok: critTime && alignOffset < 3.5,
        title: `4. Боковое отклонение и время: ${alignOffset.toFixed(2)} м за ${Math.round(state.time)} с`,
        desc: "Оценивается выход в створ стыковочного коридора в пределах орбитального витка."
      }
    ];

    el.criteriaList.innerHTML = criteria.map(c => `
      <li class="${c.ok ? "" : "fail"}">
        <strong>${c.ok ? "✔" : "✖"} ${c.title}</strong>
        <span>${c.desc}</span>
      </li>
    `).join("");

    addLog(success ? `УСПЕХ! Счёт: ${score}` : "Миссия провалена. См. отчёт.", success ? "good" : "bad");
    el.resultModal.classList.remove("hidden");
    el.btnMobileResult.classList.remove("hidden");
    updateHUD();
  }

  // Обновление цифрового HUD и телеметрии
  function updateHUD() {
    const dist = Math.hypot(state.pos.x, state.pos.y, state.pos.z);
    const speed = Math.hypot(state.vel.x, state.vel.y, state.vel.z);
    const fuelPct = Math.max(0, ((state.dvTotal - state.dvUsed) / state.dvTotal) * 100);

    el.phaseDisplay.textContent = state.phase;
    el.distDisplay.textContent = `${dist.toFixed(1)} м`;
    el.velDisplay.textContent = `${speed.toFixed(2)} м/с`;
    el.fuelDisplay.textContent = `${fuelPct.toFixed(0)}%`;
    el.fuelDisplay.className = `stat-val ${fuelPct > 30 ? "ok" : fuelPct > 10 ? "warn" : "bad"}`;

    el.telX.textContent = `${state.pos.x.toFixed(1)} м`;
    el.telY.textContent = `${state.pos.y.toFixed(1)} м`;
    el.telZ.textContent = `${state.pos.z.toFixed(1)} м`;

    const mins = String(Math.floor(state.time / 60)).padStart(2, "0");
    const secs = String(Math.floor(state.time % 60)).padStart(2, "0");
    el.telTime.textContent = `${mins}:${secs}`;
    el.telCorr.textContent = `${state.correctionsDone} / ${el.corrCount.value}`;

    const angle = dist > 0.1 ? (Math.acos(Math.min(1, Math.abs(state.pos.x) / dist)) * 180 / Math.PI) : 0;
    el.telAlign.textContent = `${angle.toFixed(1)}°`;
  }

  // 3D проекция (перспективная камера с вращением вокруг сцены)
  function project3D(wx, wy, wz, pivot) {
    // Смещение относительно точки фокуса камеры
    let dx = wx - pivot.x;
    let dy = wy - pivot.y;
    let dz = wz - pivot.z;

    // Поворот по рысканью (вокруг вертикальной оси Y)
    const cy = Math.cos(camera.yaw);
    const sy = Math.sin(camera.yaw);
    const rx = dx * cy - dz * sy;
    const rz1 = dx * sy + dz * cy;

    // Поворот по тангажу (вокруг оси X)
    const cp = Math.cos(camera.pitch);
    const sp = Math.sin(camera.pitch);
    const ry = dy * cp - rz1 * sp;
    const rz = dy * sp + rz1 * cp;

    const camDist = 420 / camera.zoom;
    const zDepth = rz + camDist;
    if (zDepth <= 5) return null;

    const fov = Math.min(canvas.width, canvas.height) * 0.85;
    const scale = fov / zDepth;
    return {
      x: canvas.width / 2 + rx * scale,
      y: canvas.height / 2 - ry * scale,
      scale
    };
  }

  // Отрисовка 3D сцены на Canvas
  function render3D() {
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = "#050811";
    ctx.fillRect(0, 0, w, h);

    // Выбор центра фокусировки камеры
    let pivot = { x: 0, y: 0, z: 0 };
    if (camera.mode === "chase") {
      pivot = {
        x: state.pos.x * 0.75,
        y: state.pos.y * 0.75,
        z: state.pos.z * 0.75
      };
    } else if (camera.mode === "side") {
      camera.yaw = 0;
      camera.pitch = 0.05;
      pivot = { x: state.pos.x * 0.5, y: state.pos.y * 0.5, z: 0 };
    }

    // 1. Звёздный фон
    for (const s of state.stars) {
      const p = project3D(s.x, s.y, s.z, { x: 0, y: 0, z: 0 });
      if (p && p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h) {
        ctx.fillStyle = `rgba(220, 235, 255, ${s.alpha})`;
        ctx.fillRect(p.x, p.y, s.size, s.size);
      }
    }

    // 2. Орбитальная координатная сетка (плоскость XZ вокруг цели)
    ctx.strokeStyle = "rgba(56, 189, 248, 0.12)";
    ctx.lineWidth = 1;
    const gridStep = 100;
    const gridRange = 800;
    for (let g = -gridRange; g <= gridRange; g += gridStep) {
      const a1 = project3D(g, 0, -gridRange, pivot);
      const a2 = project3D(g, 0, gridRange, pivot);
      if (a1 && a2) {
        ctx.beginPath();
        ctx.moveTo(a1.x, a1.y);
        ctx.lineTo(a2.x, a2.y);
        ctx.stroke();
      }
      const b1 = project3D(-gridRange, 0, g, pivot);
      const b2 = project3D(gridRange, 0, g, pivot);
      if (b1 && b2) {
        ctx.beginPath();
        ctx.moveTo(b1.x, b1.y);
        ctx.lineTo(b2.x, b2.y);
        ctx.stroke();
      }
    }

    // 3. Стыковочный коридор (конус вдоль оси -X от цели)
    const targetP = project3D(0, 0, 0, pivot);
    const corridorEnd = project3D(-250, 0, 0, pivot);
    if (targetP && corridorEnd) {
      ctx.strokeStyle = "rgba(34, 197, 94, 0.45)";
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(targetP.x, targetP.y);
      ctx.lineTo(corridorEnd.x, corridorEnd.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 4. Пройденная 3D траектория управляемого аппарата
    if (state.trail.length > 1) {
      ctx.strokeStyle = "rgba(56, 189, 248, 0.7)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      let started = false;
      for (const pt of state.trail) {
        const p = project3D(pt.x, pt.y, pt.z, pivot);
        if (p) {
          if (!started) { ctx.moveTo(p.x, p.y); started = true; }
          else ctx.lineTo(p.x, p.y);
        }
      }
      ctx.stroke();
    }

    // 5. Линия визирования (от корабля к цели) и проекция на плоскость Y=0
    const shipP = project3D(state.pos.x, state.pos.y, state.pos.z, pivot);
    const shadowP = project3D(state.pos.x, 0, state.pos.z, pivot);
    if (shipP && shadowP) {
      ctx.strokeStyle = "rgba(245, 158, 11, 0.4)";
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(shipP.x, shipP.y);
      ctx.lineTo(shadowP.x, shadowP.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 6. Отрисовка Целевого аппарата (Орбитальная станция в 0,0,0)
    if (targetP) {
      const sz = Math.max(8, 22 * targetP.scale);
      // Солнечные панели
      ctx.fillStyle = "#1d4ed8";
      ctx.fillRect(targetP.x - sz * 2.2, targetP.y - sz * 0.25, sz * 4.4, sz * 0.5);
      // Основной модуль
      ctx.fillStyle = "#e2e8f0";
      ctx.beginPath();
      ctx.arc(targetP.x, targetP.y, sz * 0.55, 0, Math.PI * 2);
      ctx.fill();
      // Стыковочный маяк
      ctx.fillStyle = "#22c55e";
      ctx.beginPath();
      ctx.arc(targetP.x - sz * 0.65, targetP.y, Math.max(3, sz * 0.18), 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#94a3b8";
      ctx.font = "11px sans-serif";
      ctx.fillText("ЦЕЛЬ (Станция)", targetP.x + sz, targetP.y - sz);
    }

    // 7. Отрисовка Управляемого аппарата
    if (shipP) {
      const sz = Math.max(7, 15 * shipP.scale);

      // Вспышка двигателя при импульсе
      if (state.thrusterFlash > 0) {
        ctx.fillStyle = "rgba(251, 146, 60, 0.85)";
        ctx.beginPath();
        ctx.arc(shipP.x, shipP.y, sz * 1.4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Корпус корабля
      ctx.fillStyle = "#38bdf8";
      ctx.beginPath();
      ctx.moveTo(shipP.x + sz, shipP.y);
      ctx.lineTo(shipP.x - sz * 0.8, shipP.y - sz * 0.65);
      ctx.lineTo(shipP.x - sz * 0.5, shipP.y);
      ctx.lineTo(shipP.x - sz * 0.8, shipP.y + sz * 0.65);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "#38bdf8";
      ctx.font = "bold 11px sans-serif";
      ctx.fillText("КОРАБЛЬ", shipP.x + sz, shipP.y + sz + 4);
    }
  }

  // Главный цикл анимации
  let lastFrame = performance.now();
  function loop(now) {
    const rawDt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;

    if (state.running) {
      const scale = parseFloat(el.timeScale.value) || 1;
      const simDt = rawDt * scale;
      const subSteps = Math.max(1, Math.ceil(simDt / 0.1));
      const h = simDt / subSteps;
      for (let i = 0; i < subSteps; i++) {
        if (!state.running) break;
        stepPhysics(h);
      }
      updateHUD();
    }

    render3D();
    requestAnimationFrame(loop);
  }

  // Обработка размеров окна
  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  window.addEventListener("resize", resize);

  // Вращение и зум 3D камеры мышью и тачем
  canvas.addEventListener("pointerdown", e => {
    camera.dragging = true;
    camera.lastX = e.clientX;
    camera.lastY = e.clientY;
  });
  window.addEventListener("pointermove", e => {
    if (!camera.dragging) return;
    const dx = e.clientX - camera.lastX;
    const dy = e.clientY - camera.lastY;
    camera.lastX = e.clientX;
    camera.lastY = e.clientY;
    if (camera.mode === "side") {
      camera.mode = "chase";
      document.querySelectorAll(".cam-btn").forEach(b => b.classList.toggle("active", b.dataset.cam === "chase"));
    }
    camera.yaw += dx * 0.007;
    camera.pitch = Math.max(-1.4, Math.min(1.4, camera.pitch + dy * 0.007));
  });
  window.addEventListener("pointerup", () => { camera.dragging = false; });
  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    camera.zoom = Math.max(0.25, Math.min(4.0, camera.zoom * (e.deltaY > 0 ? 0.9 : 1.1)));
  }, { passive: false });

  // Ручное подруливание (игровой элемент)
  function triggerManualThrust(tx, ty, tz) {
    if (!el.manualThrusters.checked) {
      addLog("Ручное управление отключено в параметрах.", "warn");
      return;
    }
    if (!state.running) startSimulation();
    const step = 0.25; // м/с за нажатие
    applyImpulse(tx * step, ty * step, tz * step, "Ручной импульс");
    updateHUD();
  }

  document.querySelectorAll(".pad-grid button").forEach(btn => {
    btn.addEventListener("click", () => {
      const [x, y, z] = btn.dataset.thrust.split(",").map(Number);
      triggerManualThrust(x, y, z);
    });
  });

  window.addEventListener("keydown", e => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
    const key = e.key.toLowerCase();
    if (key === "w") triggerManualThrust(0, 1, 0);
    if (key === "s") triggerManualThrust(0, -1, 0);
    if (key === "d") triggerManualThrust(1, 0, 0);
    if (key === "a") triggerManualThrust(-1, 0, 0);
    if (key === "e") triggerManualThrust(0, 0, 1);
    if (key === "q") triggerManualThrust(0, 0, -1);
  });

  // События UI
  el.btnStart.addEventListener("click", startSimulation);
  el.btnPause.addEventListener("click", pauseSimulation);
  el.btnReset.addEventListener("click", resetSimulation);
  el.btnAutoCalc.addEventListener("click", autoCalculateBurn);

  el.maxDv.addEventListener("input", () => { el.maxDvLabel.textContent = el.maxDv.value; });
  el.corrGain.addEventListener("input", () => { el.corrGainLabel.textContent = `${el.corrGain.value}%`; });

  el.missionSelect.addEventListener("change", () => {
    const m = MISSIONS[parseInt(el.missionSelect.value, 10)];
    el.initX.value = m.x;
    el.initY.value = m.y;
    el.initZ.value = m.z;
    el.maxDv.value = m.maxDv;
    el.maxDvLabel.textContent = m.maxDv;
    el.corrCount.value = m.corrCount;
    el.corrInterval.value = m.corrInterval;
    el.corrGain.value = m.corrGain;
    el.corrGainLabel.textContent = `${m.corrGain}%`;
    el.finalDist.value = m.finalDist;
    el.dockSpeed.value = m.dockSpeed;
    autoCalculateBurn();
    resetSimulation();
  });

  // Переключение ракурсов 3D камеры
  document.querySelectorAll(".cam-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".cam-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      camera.mode = btn.dataset.cam;
    });
  });

  // Мобильные всплывающие окна (нижний док)
  document.querySelectorAll(".dock-btn[data-target]").forEach(btn => {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.target;
      const panel = document.getElementById(targetId);
      const isOpen = panel.classList.contains("open");
      document.querySelectorAll(".floating-panel").forEach(p => p.classList.remove("open"));
      el.manualPad.classList.remove("open");
      document.querySelectorAll(".dock-btn").forEach(b => b.classList.remove("active"));
      if (!isOpen) {
        panel.classList.add("open");
        btn.classList.add("active");
      }
    });
  });

  document.getElementById("btnMobileManual").addEventListener("click", function () {
    const isOpen = el.manualPad.classList.contains("open");
    document.querySelectorAll(".floating-panel").forEach(p => p.classList.remove("open"));
    document.querySelectorAll(".dock-btn").forEach(b => b.classList.remove("active"));
    if (!isOpen) {
      el.manualPad.classList.add("open");
      this.classList.add("active");
    } else {
      el.manualPad.classList.remove("open");
    }
  });

  document.querySelectorAll(".close-modal[data-close]").forEach(btn => {
    btn.addEventListener("click", () => {
      document.getElementById(btn.dataset.close).classList.remove("open");
      document.querySelectorAll(".dock-btn").forEach(b => b.classList.remove("active"));
    });
  });

  // Кнопки модального окна результатов
  document.getElementById("closeResult").addEventListener("click", () => el.resultModal.classList.add("hidden"));
  document.getElementById("btnRetryModal").addEventListener("click", () => {
    el.resultModal.classList.add("hidden");
    resetSimulation();
  });
  document.getElementById("btnNextMission").addEventListener("click", () => {
    const nextIdx = (parseInt(el.missionSelect.value, 10) + 1) % MISSIONS.length;
    el.missionSelect.value = nextIdx;
    el.missionSelect.dispatchEvent(new Event("change"));
  });
  el.btnMobileResult.addEventListener("click", () => el.resultModal.classList.remove("hidden"));

  // Старт приложения
  resize();
  initStars();
  autoCalculateBurn();
  resetSimulation();
  requestAnimationFrame(loop);
})();