import * as THREE from 'three';

// ─── State ───────────────────────────────────────────────────
let ws;
let myId = null;
let players = {};
let levelData = null;
let currentLevel = 1;
let activePlates = new Set();
let movingPlatformPositions = {};
let playerName = '';

// ─── Three.js Setup ──────────────────────────────────────────
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a1a2e);

const camera = new THREE.OrthographicCamera(-20, 20, 12, -12, 0.1, 100);
camera.position.set(0, 0, 20);
camera.lookAt(0, 0, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
document.body.appendChild(renderer.domElement);

// Lighting
const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
scene.add(ambientLight);
const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
dirLight.position.set(10, 20, 15);
scene.add(dirLight);

// ─── Mesh Pools ──────────────────────────────────────────────
const platformMeshes = [];
const doorMeshes = [];
const platePeshes = [];
const movingPlatMeshes = [];
const playerMeshes = {};
const nameLabelMeshes = {};
let goalMesh = null;
let goalGlow = null;

function clearScene() {
  platformMeshes.forEach(m => scene.remove(m));
  platformMeshes.length = 0;
  doorMeshes.forEach(m => { scene.remove(m.mesh); });
  doorMeshes.length = 0;
  platePeshes.forEach(m => scene.remove(m.mesh));
  platePeshes.length = 0;
  movingPlatMeshes.forEach(m => scene.remove(m.mesh));
  movingPlatMeshes.length = 0;
  if (goalMesh) { scene.remove(goalMesh); goalMesh = null; }
  if (goalGlow) { scene.remove(goalGlow); goalGlow = null; }
}

function buildLevel(data) {
  clearScene();
  levelData = data;

  // Platforms
  for (const p of data.platforms) {
    const geo = new THREE.BoxGeometry(p.w, p.h, 1.5);
    const mat = new THREE.MeshLambertMaterial({ color: 0x2d3436 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(p.x + p.w/2, -(p.y + p.h/2), 0);
    scene.add(mesh);
    platformMeshes.push(mesh);

    // Top edge highlight
    const edgeGeo = new THREE.BoxGeometry(p.w, 0.15, 1.6);
    const edgeMat = new THREE.MeshLambertMaterial({ color: 0x636e72 });
    const edge = new THREE.Mesh(edgeGeo, edgeMat);
    edge.position.set(p.x + p.w/2, -(p.y) + 0.07, 0);
    scene.add(edge);
    platformMeshes.push(edge);
  }

  // Pressure plates
  for (const plate of data.pressurePlates) {
    const geo = new THREE.BoxGeometry(plate.w, 0.3, 1.6);
    const mat = new THREE.MeshLambertMaterial({ color: 0xe17055 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(plate.x + plate.w/2, -(plate.y + 0.15), 0.1);
    scene.add(mesh);
    platePeshes.push({ mesh, id: plate.id, mat });
  }

  // Doors
  for (const door of data.doors) {
    const geo = new THREE.BoxGeometry(door.w, door.h, 1.5);
    const mat = new THREE.MeshLambertMaterial({ color: 0xd63031, transparent: true, opacity: 0.9 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(door.x + door.w/2, -(door.y + door.h/2), 0);
    scene.add(mesh);
    doorMeshes.push({ mesh, id: door.id, requiredPlates: door.requiredPlates, mat });
  }

  // Moving platforms
  for (const mp of data.movingPlatforms) {
    const geo = new THREE.BoxGeometry(mp.w, mp.h, 1.5);
    const mat = new THREE.MeshLambertMaterial({ color: 0x6c5ce7 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(mp.x + mp.w/2, -(mp.y + mp.h/2), 0);
    scene.add(mesh);
    movingPlatMeshes.push({ mesh, id: mp.id, w: mp.w, h: mp.h });
  }

  // Goal (star/flag)
  const goalGeo = new THREE.OctahedronGeometry(0.8, 0);
  const goalMat = new THREE.MeshLambertMaterial({ color: 0xffeaa7, emissive: 0xffeaa7, emissiveIntensity: 0.3 });
  goalMesh = new THREE.Mesh(goalGeo, goalMat);
  goalMesh.position.set(data.goal.x, -data.goal.y + 1, 0);
  scene.add(goalMesh);

  // Goal glow
  const glowGeo = new THREE.SphereGeometry(1.5, 16, 16);
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffeaa7, transparent: true, opacity: 0.15 });
  goalGlow = new THREE.Mesh(glowGeo, glowMat);
  goalGlow.position.copy(goalMesh.position);
  scene.add(goalGlow);

  // Show banner
  showLevelBanner(data.name, data.description);
}

// ─── Player Rendering ────────────────────────────────────────
function getOrCreatePlayerMesh(id, color) {
  if (!playerMeshes[id]) {
    // Body
    const bodyGeo = new THREE.BoxGeometry(1, 1.5, 0.8);
    const bodyMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(color) });
    const body = new THREE.Mesh(bodyGeo, bodyMat);

    // Eyes
    const eyeGeo = new THREE.SphereGeometry(0.12, 8, 8);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
    leftEye.position.set(-0.2, 0.3, 0.41);
    const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
    rightEye.position.set(0.2, 0.3, 0.41);

    // Pupils
    const pupilGeo = new THREE.SphereGeometry(0.07, 8, 8);
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const leftPupil = new THREE.Mesh(pupilGeo, pupilMat);
    leftPupil.position.set(-0.2, 0.3, 0.48);
    const rightPupil = new THREE.Mesh(pupilGeo, pupilMat);
    rightPupil.position.set(0.2, 0.3, 0.48);

    const group = new THREE.Group();
    group.add(body, leftEye, rightEye, leftPupil, rightPupil);
    scene.add(group);
    playerMeshes[id] = group;

    // Name label using sprite
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.font = 'bold 28px sans-serif';
    ctx.fillStyle = 'white';
    ctx.textAlign = 'center';
    ctx.fillText('Player', 128, 40);
    const tex = new THREE.CanvasTexture(canvas);
    const spriteMat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.9 });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.scale.set(3, 0.75, 1);
    sprite.position.y = 1.3;
    group.add(sprite);
    nameLabelMeshes[id] = { sprite, canvas, ctx, tex };
  }
  return playerMeshes[id];
}

function updateNameLabel(id, name) {
  const label = nameLabelMeshes[id];
  if (!label) return;
  const { canvas, ctx, tex } = label;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = 'bold 28px sans-serif';
  ctx.fillStyle = 'white';
  ctx.textAlign = 'center';
  ctx.fillText(name || `Player ${id}`, 128, 40);
  tex.needsUpdate = true;
}

function removePlayerMesh(id) {
  if (playerMeshes[id]) {
    scene.remove(playerMeshes[id]);
    delete playerMeshes[id];
    delete nameLabelMeshes[id];
  }
}

// ─── Camera ──────────────────────────────────────────────────
function updateCamera() {
  const me = players[myId];
  if (!me) return;

  const aspect = window.innerWidth / window.innerHeight;
  const viewSize = 14;
  camera.left = -viewSize * aspect;
  camera.right = viewSize * aspect;
  camera.top = viewSize;
  camera.bottom = -viewSize;

  // Smooth camera follow
  const targetX = me.x;
  const targetY = -me.y + 2;
  camera.position.x += (targetX - camera.position.x) * 0.08;
  camera.position.y += (targetY - camera.position.y) * 0.08;

  camera.updateProjectionMatrix();
}

// ─── Input ───────────────────────────────────────────────────
const keys = { left: false, right: false, jump: false };
let lastInput = { left: false, right: false, jump: false };

document.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft' || e.key === 'a') keys.left = true;
  if (e.key === 'ArrowRight' || e.key === 'd') keys.right = true;
  if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w') keys.jump = true;
});

document.addEventListener('keyup', (e) => {
  if (e.key === 'ArrowLeft' || e.key === 'a') keys.left = false;
  if (e.key === 'ArrowRight' || e.key === 'd') keys.right = false;
  if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w') keys.jump = false;
});

function sendInput() {
  if (!ws || ws.readyState !== 1) return;
  if (keys.left !== lastInput.left || keys.right !== lastInput.right || keys.jump !== lastInput.jump) {
    ws.send(JSON.stringify({ type: 'input', input: { ...keys } }));
    lastInput = { ...keys };
  }
}

// ─── UI ──────────────────────────────────────────────────────
function showLevelBanner(name, desc) {
  const banner = document.getElementById('level-banner');
  document.getElementById('level-title').textContent = `Level ${currentLevel}: ${name}`;
  document.getElementById('level-desc').textContent = desc;
  banner.classList.add('show');
  setTimeout(() => banner.classList.remove('show'), 4000);
}

function updatePlayerList() {
  const el = document.getElementById('player-list');
  let html = '';
  for (const id in players) {
    const p = players[id];
    const you = id === myId ? ' (you)' : '';
    const goalIcon = p.atGoal ? ' ⭐' : '';
    html += `<div class="player-entry">
      <span class="player-dot" style="background:${p.color}"></span>
      ${p.name || 'Player ' + id}${you}${goalIcon}
    </div>`;
  }
  el.innerHTML = html;
}

// ─── WebSocket Connection ────────────────────────────────────
function connect() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${protocol}//${location.host}`);

  ws.onopen = () => console.log('Connected!');

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);

    switch (msg.type) {
      case 'init':
        myId = msg.playerId;
        currentLevel = msg.level;
        buildLevel(msg.levelData);
        break;

      case 'state':
        players = msg.players;
        activePlates = new Set(msg.activePlates);

        // Update door visuals
        for (const door of doorMeshes) {
          const open = door.requiredPlates.every(id => activePlates.has(id));
          door.mesh.visible = !open;
        }

        // Update plate visuals
        for (const plate of platePeshes) {
          if (activePlates.has(plate.id)) {
            plate.mat.color.setHex(0x00b894);
            plate.mat.emissive = new THREE.Color(0x00b894);
            plate.mat.emissiveIntensity = 0.3;
          } else {
            plate.mat.color.setHex(0xe17055);
            plate.mat.emissive = new THREE.Color(0x000000);
          }
        }

        // Update moving platforms
        for (const mpPos of msg.movingPlatforms) {
          const meshObj = movingPlatMeshes.find(m => m.id === mpPos.id);
          if (meshObj) {
            meshObj.mesh.position.set(mpPos.x + meshObj.w/2, -(mpPos.y + meshObj.h/2), 0);
          }
        }

        // Update player meshes
        for (const id in players) {
          const p = players[id];
          const mesh = getOrCreatePlayerMesh(id, p.color);
          mesh.position.set(p.x, -p.y + 0.75, 0);

          // Squash and stretch
          if (p.grounded) {
            mesh.scale.set(1, 1, 1);
          } else {
            mesh.scale.set(0.9, 1.1, 0.9);
          }

          updateNameLabel(id, p.name);
        }

        // Remove disconnected players
        for (const id in playerMeshes) {
          if (!players[id]) removePlayerMesh(id);
        }

        updatePlayerList();
        break;

      case 'newLevel':
        currentLevel = msg.level;
        buildLevel(msg.levelData);
        document.getElementById('complete-overlay').classList.remove('show');
        break;

      case 'levelComplete':
        document.getElementById('complete-msg').textContent =
          msg.level < 3 ? `✨ Level ${msg.level} Complete! ✨` : '🎉 You Win! 🎉';
        document.getElementById('complete-overlay').classList.add('show');
        break;

      case 'gameComplete':
        document.getElementById('complete-msg').textContent = '🏆 ALL LEVELS COMPLETE! 🏆';
        document.getElementById('complete-overlay').classList.add('show');
        break;

      case 'playerJoined':
        console.log(`${msg.player.name} joined!`);
        break;

      case 'playerLeft':
        removePlayerMesh(msg.playerId);
        break;
    }
  };

  ws.onclose = () => {
    console.log('Disconnected. Reconnecting...');
    setTimeout(connect, 2000);
  };
}

// ─── Name Modal ──────────────────────────────────────────────
document.getElementById('name-btn').addEventListener('click', submitName);
document.getElementById('name-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') submitName();
});

function submitName() {
  const name = document.getElementById('name-input').value.trim();
  if (!name) return;
  playerName = name;
  document.getElementById('name-modal').style.display = 'none';
  connect();
  // Wait for connection then send name
  const interval = setInterval(() => {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'setName', name: playerName }));
      clearInterval(interval);
    }
  }, 100);
}

// ─── Resize ──────────────────────────────────────────────────
window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  updateCamera();
});

// ─── Render Loop ─────────────────────────────────────────────
let time = 0;
function animate() {
  requestAnimationFrame(animate);
  time += 0.016;

  sendInput();
  updateCamera();

  // Animate goal
  if (goalMesh) {
    goalMesh.rotation.y = time * 2;
    goalMesh.position.y += Math.sin(time * 3) * 0.003;
  }
  if (goalGlow) {
    goalGlow.scale.setScalar(1 + Math.sin(time * 4) * 0.1);
  }

  renderer.render(scene, camera);
}

animate();
