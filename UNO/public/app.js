const socket = io();
let gameState = null;
let pendingWildCardId = null;
let reactionTargetId = null;
let reactionCooldown = false;

// --- Web Audio ---
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
let sfxVolume = 0.7;
let musicVolume = 0.25;
let musicTimer = null;

function playTone(freq, dur = 0.12, type = 'triangle', gainBoost = 1) {
  if (sfxVolume <= 0) return;
  if (audioCtx.state === 'suspended') audioCtx.resume();
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
  gain.gain.setValueAtTime(sfxVolume * 0.25 * gainBoost, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + dur);
}

const sfx = {
  play: () => playTone(520, 0.08, 'sine'),
  draw: () => playTone(320, 0.12, 'triangle'),
  reverse: () => { playTone(440, 0.1); setTimeout(() => playTone(660, 0.15), 90); },
  skip: () => playTone(200, 0.2, 'square', 0.7),
  plus2: () => { playTone(300, 0.12, 'sawtooth'); setTimeout(() => playTone(450, 0.15, 'sawtooth'), 100); },
  plus4: () => { playTone(180, 0.22, 'sawtooth', 1.2); setTimeout(() => playTone(540, 0.25, 'sawtooth'), 120); },
  uno: () => { playTone(660, 0.12); setTimeout(() => playTone(880, 0.22), 110); },
  win: () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => playTone(f, 0.25), i * 110)),
  reaction: () => playTone(720, 0.1, 'sine'),
  smash: () => playTone(160, 0.22, 'sawtooth', 0.9)
};

function startBgMusic() {
  if (musicTimer) return;
  const notes = [261.6, 329.6, 392, 329.6];
  let idx = 0;
  musicTimer = setInterval(() => {
    if (musicVolume <= 0 || audioCtx.state !== 'running') return;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = notes[idx++ % notes.length];
    g.gain.value = musicVolume * 0.04;
    osc.connect(g);
    g.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.35);
  }, 550);
}

// Helper to reliably locate ANY player's profile on every client
function getPlayerProfileRect(playerId) {
  const el = playerId === gameState?.myId
    ? document.getElementById('localProfile')
    : document.querySelector(`[data-player-id="${playerId}"] .player-profile`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, el };
}

// --- Lobby Controls ---
const wildInput = document.getElementById('wildPctInput');
wildInput.addEventListener('input', () => {
  document.getElementById('wildPctLabel').textContent = `${wildInput.value}%`;
});
document.getElementById('createRoomBtn').addEventListener('click', () => {
  if (audioCtx.state === 'suspended') audioCtx.resume();
  startBgMusic();
  socket.emit('createRoom', {
    wildPercent: Number(wildInput.value),
    timerMinutes: Number(document.getElementById('timerSelect').value)
  });
});
document.getElementById('joinRoomBtn').addEventListener('click', () => {
  if (audioCtx.state === 'suspended') audioCtx.resume();
  startBgMusic();
  socket.emit('joinRoom', { roomCode: document.getElementById('joinCodeInput').value });
});
document.getElementById('startGameBtn').addEventListener('click', () => socket.emit('startGame'));
document.getElementById('playAgainBtn').addEventListener('click', () => {
  document.getElementById('winnerModal').classList.add('hidden');
  socket.emit('playAgain');
});
document.getElementById('soundToggleBtn').addEventListener('click', () => {
  document.getElementById('audioPanel').classList.toggle('hidden');
});
document.getElementById('sfxVol').addEventListener('input', e => sfxVolume = Number(e.target.value));
document.getElementById('musicVol').addEventListener('input', e => musicVolume = Number(e.target.value));

document.getElementById('musicVol').addEventListener('input', e => musicVolume = Number(e.target.value));

const fsBtn = document.getElementById('fullscreenBtn');
if (fsBtn) {
  fsBtn.addEventListener('click', () => {
    const docEl = document.documentElement;
    if (!document.fullscreenElement) {
      if (docEl.requestFullscreen) docEl.requestFullscreen();
      else if (docEl.webkitRequestFullscreen) docEl.webkitRequestFullscreen();
      if (screen.orientation && screen.orientation.lock) {
        screen.orientation.lock('landscape').catch(() => {});
      }
      fsBtn.textContent = '✕ EXIT';
    } else {
      if (document.exitFullscreen) document.exitFullscreen();
      fsBtn.textContent = '⛶ FULL';
    }
  });
}

// --- Socket Listeners ---
socket.on('errorMsg', msg => document.getElementById('lobbyError').textContent = msg);

socket.on('roomState', state => {
  gameState = state;
  if (!state.started) {
    showScreen('waitingScreen');
    document.getElementById('waitRoomCode').textContent = state.roomCode;
    document.getElementById('waitSettingsSummary').textContent =
      `Wild %: ${state.settings.wildPercent}% • Timer: ${state.settings.timerMinutes === 0 ? 'No Limit' : state.settings.timerMinutes + ' min'}`;
    document.getElementById('waitPlayerList').innerHTML =
      state.players.map(p => `<div class="wait-chip">${p.avatar} ${p.name}${p.isHost ? ' 👑' : ''}</div>`).join('');
    const me = state.players.find(p => p.id === state.myId);
    document.getElementById('startGameBtn').classList.toggle('hidden', !me?.isHost);
    return;
  }

  if (!state.winner) document.getElementById('winnerModal').classList.add('hidden');
  showScreen('gameScreen');
  renderGame(state);
});

socket.on('timerTick', secs => {
  if (secs == null) return;
  const m = String(Math.floor(secs / 60)).padStart(2, '0');
  const s = String(secs % 60).padStart(2, '0');
  document.getElementById('hudTimer').textContent = `⏱ ${m}:${s}`;
});

socket.on('gameEvent', ev => {
  if (ev.type === 'roundStarter') showBanner(`${ev.playerName} starts!`);
  if (ev.type === 'play') sfx.play();
  if (['play', '+2', '+4', 'skip', 'reverse', 'wild'].includes(ev.type)) {
    const src = document.querySelector(`[data-player-id="${ev.fromId}"]`);
    const discard = document.querySelector('#discardPile');
    animateFlyingCard(src, discard);
  }

  if (ev.type === 'draw') {
    sfx.draw();
    const deck = document.querySelector('#drawDeck');
    const target = document.querySelector(`[data-player-id="${ev.fromId}"]`);
    animateFlyingCard(deck, target);
  }
  if (ev.type === 'drawnPlayable') showBanner('Playable Card Drawn!');
  if (ev.type === 'reverse') { sfx.reverse(); showBanner('⇄ REVERSE!'); }
  if (ev.type === 'skip') {
    sfx.skip();
    showBanner('⊘ SKIPPED!');
    const el = document.querySelector(`[data-player-id="${ev.targetId}"] .player-profile`);
    if (el) { el.classList.add('skip-flash'); setTimeout(() => el.classList.remove('skip-flash'), 1100); }

  }
  if (ev.type === '+2') { sfx.plus2(); showBanner('+2 STACKED!'); spawnBurst('#ffe600', 14); }
  if (ev.type === '+4') { sfx.plus4(); showBanner('WILD +4!'); spawnBurst('#ff3b30', 24); }
  if (ev.type === 'wild') { sfx.play(); spawnBurst('#2ecc71', 16); }
  if (ev.type === 'uno') { sfx.uno(); showBanner(`${ev.playerName} UNO! 🎉`); }
  if (ev.type === 'sneakyUno') { sfx.uno(); showBanner(`🤫 Sneaky UNO! (${ev.playerName})`); }
  if (ev.type === 'caughtUno') { sfx.plus2(); showBanner(`🚨 ${ev.victimName} Caught! +2`); }
  if (ev.type === 'challengeResult') { sfx.plus4(); showBanner(ev.msg); }
  if (ev.type === 'drawPenalty') { sfx.plus2(); showBanner(`${ev.targetName} drew +${ev.count}!`); }
  if (ev.type === 'newRound') { sfx.uno(); showBanner('NEW ROUND!'); }
  if (ev.type === 'win') {
    sfx.win();
    spawnBurst('#ffe600', 45);
    document.getElementById('winnerAvatar').textContent = ev.winner.avatar;
    document.getElementById('winnerName').textContent = `${ev.winner.name} Wins!`;
    document.getElementById('winnerReason').textContent = ev.winner.reason;

    const tbody = document.getElementById('leaderboardBody');
    const ranked = [...(gameState?.players || [])].sort((a, b) => (b.wins || 0) - (a.wins || 0));
    tbody.innerHTML = ranked
      .map((p, idx) => `<tr><td>${idx + 1}</td><td>${p.avatar} ${p.name}</td><td>${p.wins || 0}</td></tr>`)
      .join('');

    document.getElementById('winnerModal').classList.remove('hidden');
  }
});

// GUARANTEED Profile-to-Profile Parabolic Arc Throw using Web Animations API
socket.on('reactionEvent', ({ emoji, fromId, targetId }) => {
  sfx.reaction();
  const start = getPlayerProfileRect(fromId) || { x: window.innerWidth / 2, y: window.innerHeight - 80, el: null };
  const end = getPlayerProfileRect(targetId) || { x: window.innerWidth / 2, y: 120, el: null };

  if (start.el) {
    start.el.animate([
      { transform: 'scale(1)' },
      { transform: 'scale(1.22)' },
      { transform: 'scale(1)' }
    ], { duration: 280 });
  }

  const fx = document.createElement('div');
  fx.className = 'flying-fx';
  fx.textContent = emoji;
  fx.style.left = '0px';
  fx.style.top = '0px';
  document.getElementById('fxLayer').appendChild(fx);

  const midX = (start.x + end.x) / 2;
  const midY = Math.min(start.y, end.y) - 90; // Nice arc over the table

  const anim = fx.animate([
    { transform: `translate(${start.x - 20}px, ${start.y - 20}px) scale(0.9) rotate(0deg)` },
    { transform: `translate(${midX - 20}px, ${midY - 20}px) scale(1.45) rotate(180deg)` },
    { transform: `translate(${end.x - 20}px, ${end.y - 20}px) scale(1.2) rotate(360deg)` }
  ], {
    duration: 620,
    easing: 'cubic-bezier(0.25, 0.46, 0.45, 0.94)',
    fill: 'forwards'
  });

  anim.onfinish = () => {
    fx.remove();
    sfx.smash();
    const smash = document.createElement('div');
    smash.className = 'smash-fx';
    const smashMap = { '🥚': '🍳', '🍅': '💥', '💣': '💥', '🎃': '🧡', '❄️': '💠' };
    smash.textContent = smashMap[emoji] || emoji;
    smash.style.left = `${end.x}px`;
    smash.style.top = `${end.y}px`;
    document.getElementById('fxLayer').appendChild(smash);
    setTimeout(() => smash.remove(), 950);
  };
});

// Speech Bubble above sender profile
socket.on('chatMessage', ({ fromId, text }) => {
  const pos = getPlayerProfileRect(fromId);
  if (!pos) return;
  const bubble = document.createElement('div');
  bubble.className = 'speech-bubble';
  bubble.textContent = text;
  bubble.style.left = `${pos.x}px`;
  bubble.style.top = `${Math.max(46, pos.y - 38)}px`;
  document.getElementById('fxLayer').appendChild(bubble);
  setTimeout(() => bubble.remove(), 3600);
});

// --- Rendering ---
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
  document.getElementById(id).classList.remove('hidden');
}

function createCardEl(card) {
  const el = document.createElement('div');
  el.className = `card ${card.color}`;
  const label = card.value === 'reverse' ? '⇄' : card.value === 'skip' ? '⊘' : card.value === 'wild' ? 'W' : card.value;
  el.innerHTML = card.color === 'wild'
    ? `<span class="card-corner top">${label}</span><div class="card-oval"><div class="wild-grid"><div></div><div></div><div></div><div></div></div></div><span class="card-corner bottom">${label}</span>`
    : `<span class="card-corner top">${label}</span><div class="card-oval"><div class="card-center">${label}</div></div><span class="card-corner bottom">${label}</span>`;
  return el;
}

function renderGame(state) {
  document.getElementById('hudRoomInfo').textContent = `ROOM ${state.roomCode} • ${state.players.length}/10`;
  const colorMap = { red: '#e52521', yellow: '#f7c600', green: '#19a12e', blue: '#0066cc' };
  document.getElementById('activeColorDot').style.background = colorMap[state.activeColor] || '#fff';
  document.getElementById('activeColorText').textContent = state.activeColor.toUpperCase();
  document.getElementById('tableGlow').style.borderColor = colorMap[state.activeColor] || '#ffe600';
  document.getElementById('directionRing').classList.toggle('reversed', state.direction === -1);

  if (state.timerLeft === null) document.getElementById('hudTimer').textContent = '∞';

  const isMyTurn = state.activePlayerId === state.myId;

  // Global Stack Counter
  const stackBar = document.getElementById('stackActionBar');
  const stackBtns = document.getElementById('stackActionBtns');
  if (state.pendingDraw > 0) {
    stackBar.classList.remove('hidden');
    document.getElementById('stackLabel').textContent = `+${state.pendingDraw} STACKED!`;
    if (isMyTurn) {
      stackBtns.classList.remove('hidden');
      document.getElementById('acceptStackBtn').textContent = `Draw ${state.pendingDraw}`;
      document.getElementById('challengeBtn').classList.toggle('hidden', !state.canChallenge);
    } else {
      stackBtns.classList.add('hidden');
    }
  } else {
    stackBar.classList.add('hidden');
  }

  // Pass Turn Button
  document.getElementById('passTurnBtn').classList.toggle('hidden', !(state.hasDrawn && isMyTurn));

  // Discard Pile
  const discard = document.getElementById('discardPile');
  discard.innerHTML = '';
  if (state.topCard) discard.appendChild(createCardEl(state.topCard));

  // Opponents + Chairs automatically placed around the oval rim
  const layer = document.getElementById('opponentsLayer');
  layer.innerHTML = '';
  const meIdx = state.players.findIndex(p => p.id === state.myId);
  const opponents = [...state.players.slice(meIdx + 1), ...state.players.slice(0, meIdx)];

  opponents.forEach((opp, i) => {
    const t = (i + 1) / (opponents.length + 1);
    const angle = Math.PI + t * Math.PI;
    const x = 50 + 44 * Math.cos(angle);
    const y = 48 + 43 * Math.sin(angle);

    const wrap = document.createElement('div');
    wrap.className = 'opponent';
    wrap.dataset.playerId = opp.id;
    wrap.style.left = `${x}%`;
    wrap.style.top = `${y}%`;

    const isOppTurn = opp.id === state.activePlayerId;
    const pointerHtml = isOppTurn ? `<div class="turn-pointer">▼</div>` : '';
    const catchHtml = opp.unoVulnerable
      ? `<button class="catch-btn" onclick="event.stopPropagation(); socket.emit('catchUno', { targetId: '${opp.id}' })">CATCH!</button>`
      : '';
    const mini = Array.from({ length: Math.min(opp.cardCount, 7) }).map(() => `<div class="mini-card"></div>`).join('');

    wrap.innerHTML = `
      <div class="chair-back"></div>
      <div class="player-profile ${isOppTurn ? 'active-turn' : ''}">
        ${pointerHtml}
        <span class="card-count-badge">${opp.cardCount}</span>
        <div class="avatar">${opp.avatar}</div>
        <div class="player-name">${opp.name}</div>
        ${catchHtml}
      </div>
      <div class="mini-hand">${mini}</div>
    `;

    wrap.addEventListener('click', e => {
      e.stopPropagation();
      openProfilePopup(opp, wrap.getBoundingClientRect());
    });
    layer.appendChild(wrap);
  });

  // Local player seated on bottom chair next to hand
  const me = state.players[meIdx];
  document.getElementById('localAvatar').textContent = me.avatar;
  document.getElementById('localName').textContent = me.name;
  document.getElementById('localProfile').classList.toggle('active-turn', isMyTurn);
  document.getElementById('localTurnPointer').classList.toggle('hidden', !isMyTurn);

  // Local hand
  const handEl = document.getElementById('playerHand');
  handEl.innerHTML = '';
  state.myHand.forEach(card => {
    const cardEl = createCardEl(card);
    cardEl.addEventListener('click', () => {
      if (state.activePlayerId !== state.myId) return;
      if (card.color === 'wild') {
        pendingWildCardId = card.id;
        document.getElementById('colorModal').classList.remove('hidden');
      } else {
        socket.emit('playCard', { cardId: card.id });
      }
    });
    handEl.appendChild(cardEl);
  });
}

// --- Tap-on-Profile Reaction Popup ---
const popup = document.getElementById('profilePopup');
function openProfilePopup(opp, rect) {
  reactionTargetId = opp.id;
  document.getElementById('popupTargetName').textContent = `${opp.avatar} ${opp.name}`;
  const left = Math.min(window.innerWidth - 216, Math.max(10, rect.left + rect.width / 2 - 102));
  const top = Math.min(window.innerHeight - 230, Math.max(46, rect.bottom + 8));
  popup.style.left = `${left}px`;
  popup.style.top = `${top}px`;
  popup.classList.remove('hidden');
}

document.getElementById('closePopupBtn').addEventListener('click', () => popup.classList.add('hidden'));
document.addEventListener('click', e => {
  if (!popup.contains(e.target) && !e.target.closest('.opponent')) popup.classList.add('hidden');
});

popup.querySelectorAll('.popup-grid button').forEach(btn => {
  btn.addEventListener('click', () => {
    if (reactionCooldown || !reactionTargetId) return;
    reactionCooldown = true;
    socket.emit('sendReaction', { emoji: btn.dataset.emoji, targetId: reactionTargetId });
    popup.classList.add('hidden');
    const fill = document.getElementById('cooldownFill');
    fill.style.width = '100%';
    setTimeout(() => { fill.style.width = '0%'; reactionCooldown = false; }, 2000);
  });
});

// --- Quick Chat & Custom Message ---
const chatPopover = document.getElementById('chatPopover');
function toggleChat(e) {
  e.stopPropagation();
  chatPopover.classList.toggle('hidden');
}
document.getElementById('chatOpenBtn').addEventListener('click', toggleChat);
document.getElementById('topChatBtn').addEventListener('click', toggleChat);

document.addEventListener('click', e => {
  if (!chatPopover.contains(e.target) && !e.target.closest('#chatOpenBtn') && !e.target.closest('#topChatBtn')) {
    chatPopover.classList.add('hidden');
  }
});
chatPopover.querySelectorAll('.quick-chips button').forEach(btn => {
  btn.addEventListener('click', () => {
    socket.emit('sendChat', { text: btn.dataset.msg });
    chatPopover.classList.add('hidden');
  });
});
document.getElementById('chatForm').addEventListener('submit', e => {
  e.preventDefault();
  const input = document.getElementById('chatInput');
  if (!input.value.trim()) return;
  socket.emit('sendChat', { text: input.value.trim() });
  input.value = '';
  chatPopover.classList.add('hidden');
});

// --- Core Actions ---
document.getElementById('drawDeck').addEventListener('click', () => socket.emit('drawCard'));
document.getElementById('callUnoBtn').addEventListener('click', () => socket.emit('callUno'));
document.getElementById('acceptStackBtn').addEventListener('click', () => socket.emit('acceptStack'));
document.getElementById('challengeBtn').addEventListener('click', () => socket.emit('challengePlus4'));
document.getElementById('passTurnBtn').addEventListener('click', () => socket.emit('passTurn'));

document.querySelectorAll('.color-choice').forEach(btn => {
  btn.addEventListener('click', () => {
    socket.emit('playCard', { cardId: pendingWildCardId, chosenColor: btn.dataset.color });
    pendingWildCardId = null;
    document.getElementById('colorModal').classList.add('hidden');
  });
});

function showBanner(text) {
  const b = document.getElementById('announcementBanner');
  b.textContent = text;
  b.classList.remove('hidden');
  setTimeout(() => b.classList.add('hidden'), 1100);
}

function spawnBurst(color, count) {
  for (let i = 0; i < count; i++) {
    const p = document.createElement('div');
    p.style.cssText = `position:fixed;left:50%;top:48%;width:10px;height:10px;border-radius:50%;background:${color};pointer-events:none;z-index:140;transition:all 0.7s ease-out;`;
    document.getElementById('fxLayer').appendChild(p);
    const angle = Math.random() * Math.PI * 2;
    const dist = 60 + Math.random() * 160;
    requestAnimationFrame(() => {
      p.style.transform = `translate(${Math.cos(angle) * dist}px, ${Math.sin(angle) * dist}px)`;
      p.style.opacity = '0';
    });
    setTimeout(() => p.remove(), 750);
  }
}
function animateFlyingCard(fromEl, toEl) {
  if (!fromEl || !toEl) return;
  const from = fromEl.getBoundingClientRect();
  const to = toEl.getBoundingClientRect();

  const card = document.createElement('div');
  card.className = 'flying-card';
  card.style.left = `${from.left + from.width / 2 - 28}px`;
  card.style.top = `${from.top + from.height / 2 - 42}px`;
  document.body.appendChild(card);

  requestAnimationFrame(() => {
    const dx = (to.left + to.width / 2) - (from.left + from.width / 2);
    const dy = (to.top + to.height / 2) - (from.top + from.height / 2);
    card.style.transform = `translate(${dx}px, ${dy}px) scale(0.9)`;
    card.style.opacity = '0.2';
  });

  setTimeout(() => card.remove(), 380);
}