const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// Serve static files
app.use(express.static(path.join(__dirname, '..', 'client')));

// ─── Game State ───────────────────────────────────────────────
const TICK_RATE = 60;
const GRAVITY = 0.6;
const JUMP_FORCE = -12;
const MOVE_SPEED = 4;
const PLAYER_WIDTH = 1;
const PLAYER_HEIGHT = 1.5;

const colors = ['#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEAA7', '#DDA0DD', '#98D8C8', '#F7DC6F'];

let players = {};
let currentLevel = 1;
let gameStarted = false;
let levelCompleted = false;

// ─── Level Definitions ───────────────────────────────────────
const levels = {
  1: {
    name: "The Bridge",
    description: "All players must stand on the pressure plates to open the door!",
    spawn: { x: 2, y: 8 },
    goal: { x: 58, y: 8 },
    platforms: [
      // Ground
      { x: 0, y: 12, w: 20, h: 2 },
      // Gap - need bridge
      { x: 30, y: 12, w: 30, h: 2 },
      // Small platforms in the gap for jumping
      { x: 22, y: 11, w: 3, h: 1 },
      { x: 27, y: 10, w: 3, h: 1 },
      // Walls
      { x: -1, y: 0, w: 1, h: 14 },
      { x: 60, y: 0, w: 1, h: 14 },
    ],
    pressurePlates: [
      { x: 5, y: 11, w: 2, h: 1, id: 'plate1' },
      { x: 12, y: 11, w: 2, h: 1, id: 'plate2' },
    ],
    doors: [
      { x: 18, y: 8, w: 2, h: 4, requiredPlates: ['plate1', 'plate2'], id: 'door1' }
    ],
    movingPlatforms: [],
  },
  2: {
    name: "The Elevator",
    description: "One player holds the switch while others ride the platform up!",
    spawn: { x: 2, y: 18 },
    goal: { x: 45, y: 3 },
    platforms: [
      // Ground floor
      { x: 0, y: 20, w: 50, h: 2 },
      // Upper platform (goal area)
      { x: 35, y: 6, w: 15, h: 1 },
      // Mid platforms
      { x: 0, y: 13, w: 10, h: 1 },
      { x: 20, y: 10, w: 8, h: 1 },
      // Walls
      { x: -1, y: 0, w: 1, h: 22 },
      { x: 50, y: 0, w: 1, h: 22 },
    ],
    pressurePlates: [
      { x: 15, y: 19, w: 3, h: 1, id: 'switch1' },
    ],
    doors: [],
    movingPlatforms: [
      { x: 25, y: 19, w: 5, h: 1, id: 'lift1',
        path: [{ x: 25, y: 19 }, { x: 25, y: 5 }],
        speed: 0.03, activatedBy: 'switch1', currentT: 0 },
    ],
  },
  3: {
    name: "The Finale",
    description: "Work together through obstacles to reach the crown!",
    spawn: { x: 3, y: 28 },
    goal: { x: 55, y: 3 },
    platforms: [
      // Ground
      { x: 0, y: 30, w: 60, h: 2 },
      // Staircase platforms
      { x: 10, y: 27, w: 6, h: 1 },
      { x: 18, y: 24, w: 6, h: 1 },
      { x: 10, y: 21, w: 6, h: 1 },
      // Upper section
      { x: 0, y: 18, w: 15, h: 1 },
      { x: 20, y: 16, w: 10, h: 1 },
      { x: 35, y: 14, w: 10, h: 1 },
      // Top section
      { x: 20, y: 10, w: 8, h: 1 },
      { x: 35, y: 8, w: 10, h: 1 },
      { x: 48, y: 6, w: 12, h: 1 },
      // Walls
      { x: -1, y: 0, w: 1, h: 32 },
      { x: 60, y: 0, w: 1, h: 32 },
    ],
    pressurePlates: [
      { x: 5, y: 17, w: 2, h: 1, id: 'p1' },
      { x: 25, y: 15, w: 2, h: 1, id: 'p2' },
      { x: 40, y: 13, w: 2, h: 1, id: 'p3' },
    ],
    doors: [
      { x: 15, y: 14, w: 2, h: 4, requiredPlates: ['p1'], id: 'd1' },
      { x: 30, y: 10, w: 2, h: 4, requiredPlates: ['p2'], id: 'd2' },
      { x: 46, y: 2, w: 2, h: 4, requiredPlates: ['p3'], id: 'd3' },
    ],
    movingPlatforms: [
      { x: 15, y: 18, w: 4, h: 1, id: 'mp1',
        path: [{ x: 15, y: 18 }, { x: 20, y: 18 }],
        speed: 0.02, activatedBy: null, currentT: 0 },
    ],
  }
};

function getLevel() {
  return levels[currentLevel];
}

// ─── Physics & Collision ─────────────────────────────────────
function rectCollision(a, b) {
  return a.x < b.x + b.w &&
         a.x + a.w > b.x &&
         a.y < b.y + b.h &&
         a.y + a.h > b.y;
}

function getActivePlates() {
  const level = getLevel();
  const activePlates = new Set();

  for (const plate of level.pressurePlates) {
    for (const id in players) {
      const p = players[id];
      const playerRect = { x: p.x - PLAYER_WIDTH/2, y: p.y - PLAYER_HEIGHT, w: PLAYER_WIDTH, h: PLAYER_HEIGHT };
      const plateRect = { x: plate.x, y: plate.y, w: plate.w, h: plate.h };
      if (rectCollision(playerRect, plateRect)) {
        activePlates.add(plate.id);
      }
    }
  }
  return activePlates;
}

function isDoorOpen(door, activePlates) {
  return door.requiredPlates.every(id => activePlates.has(id));
}

function updateMovingPlatforms(activePlates) {
  const level = getLevel();
  for (const mp of level.movingPlatforms) {
    if (mp.activatedBy === null || activePlates.has(mp.activatedBy)) {
      mp.currentT = Math.min(1, mp.currentT + mp.speed);
    } else {
      mp.currentT = Math.max(0, mp.currentT - mp.speed);
    }
    const p0 = mp.path[0];
    const p1 = mp.path[1];
    mp.x = p0.x + (p1.x - p0.x) * mp.currentT;
    mp.y = p0.y + (p1.y - p0.y) * mp.currentT;
  }
}

function updatePlayer(p) {
  const level = getLevel();
  const activePlates = getActivePlates();

  // Apply input
  if (p.input.left) p.vx = -MOVE_SPEED;
  else if (p.input.right) p.vx = MOVE_SPEED;
  else p.vx = 0;

  // Gravity
  p.vy += GRAVITY;
  if (p.vy > 15) p.vy = 15;

  // Jump
  if (p.input.jump && p.grounded) {
    p.vy = JUMP_FORCE;
    p.grounded = false;
  }

  // Move X
  p.x += p.vx * 0.16;

  // Check X collisions with platforms
  const playerRect = () => ({
    x: p.x - PLAYER_WIDTH/2, y: p.y - PLAYER_HEIGHT, w: PLAYER_WIDTH, h: PLAYER_HEIGHT
  });

  const allPlatforms = [
    ...level.platforms,
    ...level.movingPlatforms,
    ...level.doors.filter(d => !isDoorOpen(d, activePlates))
  ];

  for (const plat of allPlatforms) {
    if (rectCollision(playerRect(), plat)) {
      if (p.vx > 0) p.x = plat.x - PLAYER_WIDTH/2;
      else if (p.vx < 0) p.x = plat.x + plat.w + PLAYER_WIDTH/2;
    }
  }

  // Move Y
  p.y += p.vy * 0.16;
  p.grounded = false;

  for (const plat of allPlatforms) {
    if (rectCollision(playerRect(), plat)) {
      if (p.vy > 0) {
        p.y = plat.y;
        p.vy = 0;
        p.grounded = true;
      } else if (p.vy < 0) {
        p.y = plat.y + plat.h + PLAYER_HEIGHT;
        p.vy = 0;
      }
    }
  }

  // Check if fallen off
  if (p.y > 40) {
    p.x = level.spawn.x;
    p.y = level.spawn.y;
    p.vx = 0;
    p.vy = 0;
  }

  // Check goal
  const goal = level.goal;
  const dist = Math.sqrt((p.x - goal.x) ** 2 + (p.y - goal.y) ** 2);
  if (dist < 2) {
    p.atGoal = true;
  } else {
    p.atGoal = false;
  }
}

function checkLevelComplete() {
  const playerCount = Object.keys(players).length;
  if (playerCount === 0) return false;
  return Object.values(players).every(p => p.atGoal);
}

// ─── WebSocket ───────────────────────────────────────────────
let nextPlayerId = 1;

wss.on('connection', (ws) => {
  const playerId = String(nextPlayerId++);
  const level = getLevel();
  const color = colors[(Object.keys(players).length) % colors.length];

  players[playerId] = {
    id: playerId,
    x: level.spawn.x,
    y: level.spawn.y,
    vx: 0,
    vy: 0,
    grounded: false,
    color,
    name: `Player ${playerId}`,
    input: { left: false, right: false, jump: false },
    atGoal: false,
  };

  // Send init
  ws.send(JSON.stringify({
    type: 'init',
    playerId,
    level: currentLevel,
    levelData: getLevel(),
  }));

  // Broadcast join
  broadcast({ type: 'playerJoined', player: sanitizePlayer(players[playerId]) });

  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data);
      if (msg.type === 'input' && players[playerId]) {
        players[playerId].input = msg.input;
      }
      if (msg.type === 'setName' && players[playerId]) {
        players[playerId].name = msg.name.slice(0, 16);
      }
    } catch (e) {}
  });

  ws.on('close', () => {
    delete players[playerId];
    broadcast({ type: 'playerLeft', playerId });
  });

  ws.playerId = playerId;
});

function sanitizePlayer(p) {
  return { id: p.id, x: p.x, y: p.y, color: p.color, name: p.name, grounded: p.grounded, atGoal: p.atGoal };
}

function broadcast(msg) {
  const data = JSON.stringify(msg);
  wss.clients.forEach(client => {
    if (client.readyState === 1) client.send(data);
  });
}

// ─── Game Loop ───────────────────────────────────────────────
let levelTransitionTimer = 0;

setInterval(() => {
  const activePlates = getActivePlates();
  updateMovingPlatforms(activePlates);

  for (const id in players) {
    updatePlayer(players[id]);
  }

  // Check level completion
  if (!levelCompleted && checkLevelComplete() && Object.keys(players).length > 0) {
    levelCompleted = true;
    levelTransitionTimer = 180; // 3 seconds at 60fps
    broadcast({ type: 'levelComplete', level: currentLevel });
  }

  if (levelCompleted) {
    levelTransitionTimer--;
    if (levelTransitionTimer <= 0) {
      if (currentLevel < 3) {
        currentLevel++;
        levelCompleted = false;
        const level = getLevel();
        // Reset players
        for (const id in players) {
          players[id].x = level.spawn.x;
          players[id].y = level.spawn.y;
          players[id].vx = 0;
          players[id].vy = 0;
          players[id].atGoal = false;
        }
        broadcast({ type: 'newLevel', level: currentLevel, levelData: getLevel() });
      } else {
        // Game complete!
        broadcast({ type: 'gameComplete' });
        // Reset
        currentLevel = 1;
        levelCompleted = false;
        const level = getLevel();
        for (const id in players) {
          players[id].x = level.spawn.x;
          players[id].y = level.spawn.y;
          players[id].vx = 0;
          players[id].vy = 0;
          players[id].atGoal = false;
        }
        setTimeout(() => {
          broadcast({ type: 'newLevel', level: currentLevel, levelData: getLevel() });
        }, 3000);
      }
    }
  }

  // Broadcast state
  const state = {
    type: 'state',
    players: {},
    activePlates: [...activePlates],
    movingPlatforms: getLevel().movingPlatforms.map(mp => ({ id: mp.id, x: mp.x, y: mp.y })),
  };
  for (const id in players) {
    state.players[id] = sanitizePlayer(players[id]);
  }
  broadcast(state);

}, 1000 / TICK_RATE);

// ─── Start Server ────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🎮 Pico Park Clone running on http://localhost:${PORT}`);
});
