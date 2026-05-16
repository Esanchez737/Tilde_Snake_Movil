// script.js - Versión corregida y sincronizada (coordenadas 0..GRID_SIZE-1)

// === CONFIGURACIÓN ===
const GRID_SIZE = 20;
// Intervalo inicial en ms (mayor = más lento). Se reduce con aciertos.
const INITIAL_SPEED = 300;
const MIN_SPEED = 80;
const SPEED_INCREASE_AMOUNT = 10;
const DEBUG = true; // true para ver logs en consola

// === ESTADO ===
let snake = [{ x: 9, y: 10 }]; // coordenadas 0-based, centrada
let direction = { x: 1, y: 0 };
let nextDirection = { x: 1, y: 0 };
let directionChanged = false;
let foodPositions = []; // array de { x, y } (cada palabra ocupa x, x+1)
let score = 0;
let lives = 5;
let currentSpeed = INITIAL_SPEED;
let gameInterval = null;
let isGameOver = false;
let correctFoodIndex = -1;
let currentRule = "";
// Sonidos (WebAudio)
let audioCtx = null;
let masterGain = null;
let soundEnabled = true;

function ensureAudio() {
  if (audioCtx) return;
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  masterGain = audioCtx.createGain();
  masterGain.gain.value = 0.15; // volumen general
  masterGain.connect(audioCtx.destination);
}

function playBeep({freq = 440, type = 'sine', duration = 0.12, volume = 0.6, decay = 0.02}) {
  if (!soundEnabled) return;
  ensureAudio();
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.value = 0;
  o.connect(g);
  g.connect(masterGain);
  const now = audioCtx.currentTime;
  g.gain.setValueAtTime(0, now);
  g.gain.linearRampToValueAtTime(volume, now + 0.01);
  g.gain.exponentialRampToValueAtTime(0.001, now + duration + decay);
  o.start(now);
  o.stop(now + duration + decay + 0.02);
}

function playSound(name) {
  if (!soundEnabled) return;
  switch (name) {
    case 'start':
      playBeep({freq: 880, type: 'sine', duration: 0.12, volume: 0.08});
      playBeep({freq: 1320, type: 'sine', duration: 0.08, volume: 0.06, decay: 0.01});
      break;
    case 'success':
      playBeep({freq: 660, type: 'sine', duration: 0.12, volume: 0.14});
      setTimeout(() => playBeep({freq: 880, type: 'sine', duration: 0.09, volume: 0.1}), 90);
      break;
    case 'error':
      playBeep({freq: 220, type: 'sawtooth', duration: 0.18, volume: 0.14});
      break;
    case 'gameover':
      playBeep({freq: 160, type: 'sine', duration: 0.2, volume: 0.16});
      setTimeout(() => playBeep({freq: 120, type: 'sine', duration: 0.28, volume: 0.12}), 150);
      break;
    default:
      playBeep({});
  }
}

function toggleSound() {
  soundEnabled = !soundEnabled;
  const btn = document.getElementById('sound-toggle');
  if (btn) btn.textContent = soundEnabled ? 'Silenciar Sonido' : 'Activar Sonido';
  if (soundEnabled) {
    // resume audio context on user gesture
    ensureAudio();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  }
}

// === DOM ===
const board = document.getElementById("game-board");
const scoreDisplay = document.getElementById("score-display");
const livesDisplay = document.getElementById("lives-display");
const ruleDisplay = document.getElementById("current-rule");
const gameOverModal = document.getElementById("game-over-modal");
const finalScoreDisplay = document.getElementById("final-score");

// === BASE DE DATOS (resumida, extiende según necesites) ===
const WORD_DATABASE = [
  // AGUDAS
  { rule: "AGUDA", word: "canción" }, { rule: "AGUDA", word: "corazón" }, { rule: "AGUDA", word: "Perú" },{ rule: "AGUDA", word: "sofá" },
  { rule: "AGUDA", word: "café" },{ rule: "AGUDA", word: "papel" }, { rule: "AGUDA", word: "hotel" }, { rule: "AGUDA", word: "jamás" },
  { rule: "AGUDA", word: "compás" }, { rule: "AGUDA", word: "bebé" },
  // GRAVES
  { rule: "GRAVE", word: "árbol" }, { rule: "GRAVE", word: "césped" }, { rule: "GRAVE", word: "fácil" },{ rule: "GRAVE", word: "lápiz" },
  { rule: "GRAVE", word: "difícil" }, { rule: "GRAVE", word: "azúcar" }, { rule: "GRAVE", word: "débil" },
  { rule: "GRAVE", word: "cráter" }, { rule: "GRAVE", word: "hábil" },
  // ESDRÚJULAS
  { rule: "ESDRÚJULA", word: "médico" }, { rule: "ESDRÚJULA", word: "pájaro" },{ rule: "ESDRÚJULA", word: "teléfono" },
  { rule: "ESDRÚJULA", word: "público" }, { rule: "ESDRÚJULA", word: "sábado" },
  { rule: "ESDRÚJULA", word: "eléctrico" },{ rule: "ESDRÚJULA", word: "rápido" },{ rule: "ESDRÚJULA", word: "cántaro" },
  // SOBREESDRÚJULAS
  { rule: "SOBREESDRÚJULA", word: "cuéntamelo" }, { rule: "SOBREESDRÚJULA", word: "rápidamente" },
  { rule: "SOBREESDRÚJULA", word: "dígamelo" }, { rule: "SOBREESDRÚJULA", word: "cómpramelo" }, 
  { rule: "SOBREESDRÚJULA", word: "llévatelo" }, { rule: "SOBREESDRÚJULA", word: "recuérdamelo" },
   { rule: "SOBREESDRÚJULA", word: "explícamelo" }
  ];

// === UTILIDADES ===
function getRandomInt(min, maxExclusive) {
  return Math.floor(Math.random() * (maxExclusive - min)) + min;
}

// Comprueba si una celda (x,y) está ocupada por la serpiente
function isOccupiedBySnake(x, y) {
  return snake.some(seg => seg.x === x && seg.y === y);
}

// Devuelve una posición válida para una palabra 2x1: x en [0, GRID_SIZE-2], y en [0, GRID_SIZE-1]
// Evita posiciones que colisionen con la serpiente (ni en x ni en x+1)
function getAvailableFoodPosition(occupiedSnake = []) {
  // Intención: buscar una posición aleatoria para una palabra que ocupa (x, y) y (x+1, y)
  // x debe estar en [0, GRID_SIZE-2], y en [0, GRID_SIZE-1]
  let tries = 0;
  while (tries < 500) {
    // getRandomInt(min, maxExclusive) -> valores en [min, maxExclusive-1]
    // Para x queremos 0..GRID_SIZE-2 por eso pasamos GRID_SIZE-1 como upper exclusive
    let x = getRandomInt(0, GRID_SIZE - 1); // 0..GRID_SIZE-2
    // seguridad por si la implementación cambia
    if (x > GRID_SIZE - 2) x = GRID_SIZE - 2;
    const y = getRandomInt(0, GRID_SIZE); // 0..GRID_SIZE-1
    const collision = occupiedSnake.some(p => (p.x === x && p.y === y) || (p.x === x + 1 && p.y === y));
    if (!collision) return { x, y };
    tries++;
  }

  // Si no encontramos por azar (tablero muy lleno), hacer una búsqueda determinista
  for (let yy = 0; yy < GRID_SIZE; yy++) {
    for (let xx = 0; xx < GRID_SIZE - 1; xx++) {
      const collision = occupiedSnake.some(p => (p.x === xx && p.y === yy) || (p.x === xx + 1 && p.y === yy));
      if (!collision) return { x: xx, y: yy };
    }
  }

  // Si tampoco hay espacio (caso extremo), devolver null para que el llamador lo gestione
  return null;
}

// === LÓGICA DEL JUEGO ===
function generateChallenge() {
  const rules = ["AGUDA", "GRAVE", "ESDRÚJULA", "SOBREESDRÚJULA"];
  currentRule = rules[getRandomInt(0, rules.length)];
  ruleDisplay.textContent = currentRule;

  const correctWords = WORD_DATABASE.filter(w => w.rule === currentRule);
  if (correctWords.length === 0) {
    console.error("No hay palabras para la regla", currentRule);
    return;
  }
  const correctWordObj = correctWords[getRandomInt(0, correctWords.length)];

  // distractores
  const distractorPool = WORD_DATABASE.filter(w => w.rule !== currentRule);
  // mezclar y tomar 2
  const distractors = distractorPool.sort(() => Math.random() - 0.5).slice(0, 2);

  const options = [
    { word: correctWordObj.word, isCorrect: true },
    ...distractors.map(d => ({ word: d.word, isCorrect: false }))
  ].sort(() => Math.random() - 0.5);

  // Generar posiciones evitando la serpiente
  const occupied = snake.slice(); // copia del array
  foodPositions = [];
  // generar posiciones secuencialmente y reservar casillas inmediatamente
  for (let i = 0; i < options.length; i++) {
    const pos = getAvailableFoodPosition(occupied);
    if (pos === null) {
      // último recurso: intentar buscar la primera celda libre (defensivo)
      let found = false;
      for (let yy = 0; yy < GRID_SIZE && !found; yy++) {
        for (let xx = 0; xx < GRID_SIZE - 1 && !found; xx++) {
          const collision = occupied.some(p => (p.x === xx && p.y === yy) || (p.x === xx + 1 && p.y === yy));
          if (!collision) {
            foodPositions.push({ x: xx, y: yy });
            occupied.push({ x: xx, y: yy }, { x: xx + 1, y: yy });
            found = true;
          }
        }
      }
      if (!found) {
        console.warn('No hay espacio para colocar más opciones de comida');
        // colocar en (0,0) como fallback forzado (no ideal)
        foodPositions.push({ x: 0, y: 0 });
        occupied.push({ x: 0, y: 0 }, { x: 1, y: 0 });
      }
    } else {
      foodPositions.push(pos);
      occupied.push({ x: pos.x, y: pos.y }, { x: pos.x + 1, y: pos.y });
    }
  }

  correctFoodIndex = options.findIndex(o => o.isCorrect);
  renderFood(options);
}

function renderFood(options) {
  document.querySelectorAll(".word-option").forEach(el => el.remove());
  const cellWidth = 100 / GRID_SIZE;
  const cellHeight = 100 / GRID_SIZE;

  // Precrear un canvas para medir texto (offscreen)
  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');

  options.forEach((opt, i) => {
    const pos = foodPositions[i];
    const el = document.createElement("div");
    el.className = "word-option";
    el.id = `food-${i}`;
    el.textContent = opt.word.toUpperCase();
    // render con sistema 0-based
    el.style.left = `${pos.x * cellWidth}%`;
    el.style.top = `${pos.y * cellHeight}%`;
    el.style.width = `${2 * cellWidth}%`; // 2 celdas de ancho
    el.style.height = `${cellHeight}%`;
    el.style.backgroundColor = opt.isCorrect ? "var(--option-correct-color)" : "var(--option-incorrect-color)";

    // Añadir al DOM primero para que board.clientWidth y estilos calculados estén disponibles
    board.appendChild(el);

    // Calcular ancho disponible en px (2 celdas)
    const boardWidthPx = board.clientWidth;
    const cellWidthPx = boardWidthPx / GRID_SIZE;
    const containerPaddingLeft = parseFloat(getComputedStyle(el).paddingLeft) || 0;
    const containerPaddingRight = parseFloat(getComputedStyle(el).paddingRight) || 0;
    const availableWidth = Math.max(4, (2 * cellWidthPx) - containerPaddingLeft - containerPaddingRight - 4); // margen pequeño

    // Font family para medir (coincidir con UI)
    const fontFamily = getComputedStyle(el).fontFamily || 'Inter, sans-serif';

    // Búsqueda binaria para el mayor font-size en px que permite que el texto quepa
    let lo = 6, hi = 40; // px
    let best = lo;
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      measureCtx.font = `${mid}px ${fontFamily}`;
      const metrics = measureCtx.measureText(el.textContent);
      const textWidth = metrics.width;
      if (textWidth <= availableWidth) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    // Aplicar el font-size final en px (convertir a rem opcionalmente)
    el.style.fontSize = `${best}px`;
  });
}

function renderSnake() {
  document.querySelectorAll(".snake-segment").forEach(el => el.remove());
  const cellWidth = 100 / GRID_SIZE;
  const cellHeight = 100 / GRID_SIZE;

  snake.forEach((seg, idx) => {
    const el = document.createElement("div");
    el.className = "snake-segment";
    if (idx === 0) el.classList.add("snake-head");
    // Usar left/top en % (coherente con el render de las palabras). Evita problemas
    // causados por translate(%) que referencia el tamaño del propio elemento.
    el.style.left = `${seg.x * cellWidth}%`;
    el.style.top = `${seg.y * cellHeight}%`;
    el.style.width = `${cellWidth}%`;
    el.style.height = `${cellHeight}%`;
    board.appendChild(el);
  });
}

// colisión ahora usa 0..GRID_SIZE-1
function checkCollision() {
  const head = snake[0];
  if (DEBUG) console.debug("Check head:", head);

  // Fuera de límites
  if (head.x < 0 || head.x >= GRID_SIZE || head.y < 0 || head.y >= GRID_SIZE) {
    if (DEBUG) console.debug("Collision: out-of-bounds");
    return "FATAL";
  }

  // Primero detectamos colisión con palabras (necesario para saber si la serpiente
  // va a crecer — en cuyo caso la cola NO se moverá y chocar contra ella debe contar).
  let foodHitIndex = -1;
  for (let i = 0; i < foodPositions.length; i++) {
    const f = foodPositions[i];
    if (!f) continue; // defensivo
    if (head.y === f.y && (head.x === f.x || head.x === f.x + 1)) {
      foodHitIndex = i;
      break;
    }
  }

  const willGrow = (foodHitIndex === correctFoodIndex);

  if (DEBUG) {
    console.debug('checkCollision: head=', head, 'willGrow=', willGrow, 'foodHitIndex=', foodHitIndex, 'correctFoodIndex=', correctFoodIndex, 'foodPositions=', foodPositions, 'snake=', snake);
  }

  // Colisión con el cuerpo: si la serpiente NO va a crecer, la cola se mueve este tick
  // por lo que entrar en la posición de la cola actual debe permitirse. Si va a crecer,
  // la cola no se mueve y entonces chocar contra ella es fatal.
  for (let i = 1; i < snake.length; i++) {
    // Si este segmento es la cola y no vamos a crecer, saltarlo
    if (i === snake.length - 1 && !willGrow) continue;
    if (head.x === snake[i].x && head.y === snake[i].y) {
      if (DEBUG) {
        console.debug("Collision: self. head=", head, "segmentIndex=", i, "segment=", snake[i], "fullSnake=", snake);
      }
      return "FATAL";
    }
  }

  // Si tocó palabra, devolver su resultado
  if (foodHitIndex !== -1) {
    if (DEBUG) console.debug("Collision: food index", foodHitIndex, "correct:", foodHitIndex === correctFoodIndex);
    return foodHitIndex === correctFoodIndex ? "CORRECT" : "INCORRECT";
  }
  return "NONE";
}

function updateGame() {
  if (isGameOver) return;

  // permitir solo un giro por tick
  directionChanged = false;
  direction = nextDirection;

  const newHead = { x: snake[0].x + direction.x, y: snake[0].y + direction.y };
  snake.unshift(newHead);

  if (DEBUG) console.debug('updateGame: after unshift newHead=', newHead, 'snakeBeforeCheck=', JSON.parse(JSON.stringify(snake)));
  const collisionResult = checkCollision();
  if (DEBUG) console.debug('updateGame: collisionResult=', collisionResult);

  if (collisionResult === "FATAL") {
    gameOver();
    return;
  }

  if (collisionResult === "CORRECT") {
    // No pop -> crece automáticamente
    score++;
    scoreDisplay.textContent = score;
    // A partir de 5 aciertos, incrementar la velocidad gradualmente por cada acierto
    if (score >= 5) {
      currentSpeed = Math.max(MIN_SPEED, currentSpeed - SPEED_INCREASE_AMOUNT);
      clearInterval(gameInterval);
      gameInterval = setInterval(updateGame, currentSpeed);
    }

    playSound('success');

    // Generar nuevo reto, evitando posiciones sobre la serpiente (ya actualizada)
    generateChallenge();
  } else if (collisionResult === "INCORRECT") {
    lives--;
    livesDisplay.textContent = lives;
    board.classList.add("penalty-flash");
    setTimeout(() => board.classList.remove("penalty-flash"), 300);
    if (lives <= 0) {
      gameOver();
      return;
    }
    // no crece -> revertir último push
    snake.pop();
    generateChallenge();
    playSound('error');
  } else {
    // movimiento normal: quitar cola
    if (DEBUG) {
      console.debug('updateGame: popping tail. snakeBeforePop=', JSON.parse(JSON.stringify(snake)));
    }
    snake.pop();
    if (DEBUG) {
      console.debug('updateGame: snakeAfterPop=', JSON.parse(JSON.stringify(snake)));
    }
  }

  renderSnake();
}

function gameOver() {
  isGameOver = true;
  clearInterval(gameInterval);
  finalScoreDisplay.textContent = score;
  gameOverModal.classList.add("flex");
  gameOverModal.classList.remove("hidden");
  playSound('gameover');
}

// === CONTROLES ===
function handleInput(key) {
  if (isGameOver || directionChanged) return;
  let dx = 0, dy = 0;
  switch (key) {
    case "UP": case "ArrowUp":
      if (direction.y !== 1) dy = -1;
      break;
    case "DOWN": case "ArrowDown":
      if (direction.y !== -1) dy = 1;
      break;
    case "LEFT": case "ArrowLeft":
      if (direction.x !== 1) dx = -1;
      break;
    case "RIGHT": case "ArrowRight":
      if (direction.x !== -1) dx = 1;
      break;
  }
  if (dx !== 0 || dy !== 0) {
    nextDirection = { x: dx, y: dy };
    directionChanged = true;
    // Aplicar inmediato para reduzir sensación de lag (opcional, comentable)
    // direction = { x: dx, y: dy };
  }
}

document.addEventListener("keydown", (e) => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
    e.preventDefault();
    handleInput(e.key);
  }
});

// Manejo táctil (idéntico)
let touchstartX = 0, touchstartY = 0;
board.addEventListener("touchstart", (e) => {
  const t = e.changedTouches[0];
  touchstartX = t.screenX; touchstartY = t.screenY;
  e.preventDefault();
}, false);

board.addEventListener("touchend", (e) => {
  const t = e.changedTouches[0];
  const dx = t.screenX - touchstartX, dy = t.screenY - touchstartY;
  const threshold = 20;
  if (Math.abs(dx) > Math.abs(dy)) {
    if (Math.abs(dx) > threshold) handleInput(dx > 0 ? "RIGHT" : "LEFT");
  } else {
    if (Math.abs(dy) > threshold) handleInput(dy > 0 ? "DOWN" : "UP");
  }
  e.preventDefault();
}, false);

// === INICIO ===
// No arrancar automáticamente: mostrar la pantalla de inicio y esperar a `startGame()`
window.onload = function() {
  // Generar el reto inicial y renderizar la serpiente en modo pausado
  generateChallenge();
  renderSnake();
  // Mostrar modal de inicio si está presente (por defecto visible en HTML)
  try { window.focus(); } catch(e) {}
  if (DEBUG) console.debug("Ready. Awaiting start. Snake:", snake);
};

// Inicia el juego: oculta el modal y arranca el loop
function startGame() {
  const startModal = document.getElementById('start-modal');
  if (startModal) startModal.style.display = 'none';
  // Resetear estado por si se reinicia sin recargar
  isGameOver = false;
  if (gameInterval) clearInterval(gameInterval);
  gameInterval = setInterval(updateGame, currentSpeed);
  try { window.focus(); } catch(e) {}
  if (DEBUG) console.debug('Game started via startGame(). Snake:', snake);
  playSound('start');
}

// Helper de depuración: simula pasos sincronamente desde la consola.
// Úsalo en la consola del navegador: debugSimulate(3, 'RIGHT') o 'LEFT'|'UP'|'DOWN'
function debugSimulate(steps, dir) {
  if (typeof steps !== 'number' || steps < 1) return console.warn('debugSimulate: steps debe ser número >= 1');
  const dirMap = { 'UP': 'UP', 'DOWN': 'DOWN', 'LEFT': 'LEFT', 'RIGHT': 'RIGHT' };
  if (!dirMap[dir]) return console.warn('debugSimulate: dir debe ser UP/DOWN/LEFT/RIGHT');
  // Pausar el interval para que no interfiera
  if (gameInterval) { clearInterval(gameInterval); gameInterval = null; }
  for (let i = 0; i < steps; i++) {
    handleInput(dir);
    updateGame();
    console.debug('debugSimulate step', i+1, 'head=', snake[0], 'snakeLen=', snake.length, 'score=', score, 'lives=', lives);
    if (isGameOver) { console.debug('debugSimulate: gameOver after step', i+1); break; }
  }
  // restaurar intervalo si aún no se acabó el juego
  if (!isGameOver && !gameInterval) gameInterval = setInterval(updateGame, currentSpeed);
}

