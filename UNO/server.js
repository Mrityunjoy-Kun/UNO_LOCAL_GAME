const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const COLORS = ['red', 'yellow', 'green', 'blue'];
const VALUES = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'reverse', '+2'];

const ANIMAL_NAMES = [
  { name: 'NaughtyCat', emoji: '🐱' },
  { name: 'FluffyPanda', emoji: '🐼' },
  { name: 'HappyDog', emoji: '🐶' },
  { name: 'CleverFox', emoji: '🦊' },
  { name: 'SunnyBunny', emoji: '🐰' },
  { name: 'SleepyKoala', emoji: '🐨' },
  { name: 'BraveLion', emoji: '🦁' },
  { name: 'TinyPenguin', emoji: '🐧' },
  { name: 'LuckyFrog', emoji: '🐸' },
  { name: 'ChillyBear', emoji: '🐻' }
];

const rooms = new Map();

function generateRoomCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

function getRandomIdentity(existingNames) {
  const available = ANIMAL_NAMES.filter(a => !existingNames.includes(a.name));
  if (available.length > 0) {
    return available[Math.floor(Math.random() * available.length)];
  }
  const base = ANIMAL_NAMES[Math.floor(Math.random() * ANIMAL_NAMES.length)];
  return { name: `${base.name}${Math.floor(Math.random() * 90 + 10)}`, emoji: base.emoji };
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function buildDeck(wildPercent = 50) {
  const deck = [];
  let baseId = 1;
  COLORS.forEach(color => {
    VALUES.forEach(value => {
      const count = value === '0' ? 1 : 2;
      for (let i = 0; i < count; i++) {
        deck.push({ id: `c_${baseId++}`, color, value });
      }
    });
  });

  const wildRatio = Math.max(0, Math.min(80, wildPercent)) / 100;
  const totalWilds = Math.round((deck.length * wildRatio) / (1 - wildRatio || 0.2));
  for (let i = 0; i < totalWilds; i++) {
    const isPlus4 = i % 2 === 0;
    deck.push({ id: `w_${baseId++}`, color: 'wild', value: isPlus4 ? '+4' : 'wild' });
  }

  return shuffle(deck);
}

function drawCardFromRoom(room) {
  if (room.deck.length === 0) {
    const top = room.discardPile.pop();
    room.deck = shuffle(
      room.discardPile.map(c => (c.value === 'wild' || c.value === '+4') ? { ...c, color: 'wild' } : c)
    );
    room.discardPile = [top];
  }
  return room.deck.pop();
}

function dealInitialHand(room, wildPercent) {
  const hand = [];
  const targetWilds = Math.round((7 * Math.max(0, Math.min(100, wildPercent))) / 100);
  for (let i = 0; i < 7; i++) {
    const wantWild = i < targetWilds && Math.random() < (wildPercent / 100) + 0.15;
    if (wantWild) {
      const idx = room.deck.findIndex(c => c.color === 'wild');
      if (idx !== -1) {
        hand.push(room.deck.splice(idx, 1)[0]);
        continue;
      }
    }
    hand.push(drawCardFromRoom(room));
  }
  return hand;
}

function advanceTurn(room, steps = 1) {
  const n = room.players.length;
  room.turnIndex = (room.turnIndex + room.direction * steps + n * 10) % n;
}

function startRoomTimer(room) {
  if (room.timerInterval) clearInterval(room.timerInterval);
  if (!room.settings.timerMinutes || room.settings.timerMinutes === 0) {
    room.timerLeft = null;
    return;
  }
  room.timerLeft = room.settings.timerMinutes * 60;
  room.timerInterval = setInterval(() => {
    if (!room.started || room.winner) {
      clearInterval(room.timerInterval);
      return;
    }
    room.timerLeft--;
    io.to(room.code).emit('timerTick', room.timerLeft);
    if (room.timerLeft <= 0) {
      clearInterval(room.timerInterval);
      const sorted = [...room.players].sort((a, b) => a.hand.length - b.hand.length);
      sorted[0].wins = (sorted[0].wins || 0) + 1;
      room.winner = {
        name: sorted[0].name,
        avatar: sorted[0].avatar,
        reason: 'Time Up — Fewest Cards!'
      };
      io.to(room.code).emit('gameEvent', { type: 'win', winner: room.winner });
      broadcastRoomState(room.code);
    }
  }, 1000);
}

function broadcastRoomState(roomCode) {
  const room = rooms.get(roomCode);
  if (!room) return;

  room.players.forEach(p => {
    const sanitizedPlayers = room.players.map(pl => ({
      id: pl.id,
      name: pl.name,
      avatar: pl.avatar,
      cardCount: pl.hand.length,
      isHost: pl.id === room.hostId,
      calledUno: pl.calledUno,
      unoVulnerable: pl.hand.length === 1 && !pl.calledUno,
      wins: pl.wins || 0
    }));

    io.to(p.id).emit('roomState', {
      roomCode: room.code,
      started: room.started,
      settings: room.settings,
      players: sanitizedPlayers,
      myId: p.id,
      myHand: p.hand,
      topCard: room.discardPile[room.discardPile.length - 1] || null,
      activeColor: room.activeColor,
      direction: room.direction,
      turnIndex: room.turnIndex,
      activePlayerId: room.players[room.turnIndex]?.id || null,
      pendingDraw: room.pendingDraw,
      stackType: room.stackType,
      canChallenge: room.canChallenge,
      hasDrawn: room.hasDrawn,
      timerLeft: room.timerLeft,
      winner: room.winner
    });
  });
}

function initRound(room) {
  room.started = true;
  room.winner = null;
  room.direction = 1;
  if (room.lastStarterIndex === -1 || room.lastStarterIndex === undefined) {
  // First round: random starter
  room.turnIndex = Math.floor(Math.random() * room.players.length);
} else {
  // Subsequent rounds: rotate to the next player
  room.turnIndex = (room.lastStarterIndex + 1) % room.players.length;
}
room.lastStarterIndex = room.turnIndex;
  room.pendingDraw = 0;
  room.stackType = null;
  room.canChallenge = false;
  room.hasDrawn = false;
  room.lastPlus4PlayerId = null;
  room.prePlus4Color = null;
  room.plus4Bluff = false;
  room.deck = buildDeck(room.settings.wildPercent);

  room.players.forEach(p => {
    p.hand = dealInitialHand(room, room.settings.wildPercent);
    p.calledUno = false;
  });

  let starter = drawCardFromRoom(room);
  while (starter.color === 'wild') {
    room.deck.unshift(starter);
    starter = drawCardFromRoom(room);
  }
  room.discardPile = [starter];
  room.activeColor = starter.color;

  startRoomTimer(room);

    const starterPlayer = room.players[room.turnIndex];
    if (starterPlayer) {
    io.to(room.code).emit('gameEvent', {
      type: 'roundStarter',
      playerName: starterPlayer.name
    });
}
}

io.on('connection', socket => {
  socket.on('createRoom', ({ wildPercent, timerMinutes }) => {
    const code = generateRoomCode();
    const identity = getRandomIdentity([]);
    const room = {
      code,
      hostId: socket.id,
      started: false,
      settings: {
        wildPercent: Number(wildPercent ?? 50),
        timerMinutes: Number(timerMinutes ?? 5)
      },
      players: [{
        id: socket.id,
        name: identity.name,
        avatar: identity.emoji,
        hand: [],
        calledUno: false,
        wins: 0
      }],
      deck: [],
      discardPile: [],
      activeColor: 'green',
      direction: 1,
      turnIndex: 0,
      pendingDraw: 0,
      stackType: null,
      canChallenge: false,
      hasDrawn: false,
      lastPlus4PlayerId: null,
      prePlus4Color: null,
      plus4Bluff: false,
      timerLeft: null,
      timerInterval: null,
      winner: null,
      reactionCooldowns: {},
      lastStarterIndex: -1
    };
    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;
    broadcastRoomState(code);
  });

  socket.on('joinRoom', ({ roomCode }) => {
    const code = (roomCode || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return socket.emit('errorMsg', 'Room not found.');
    if (room.players.length >= 10) return socket.emit('errorMsg', 'Room is full (max 10 players).');
    if (room.started) return socket.emit('errorMsg', 'Game already started.');

    const identity = getRandomIdentity(room.players.map(p => p.name));
    room.players.push({
      id: socket.id,
      name: identity.name,
      avatar: identity.emoji,
      hand: [],
      calledUno: false,
      wins: 0
    });
    socket.join(code);
    socket.data.roomCode = code;
    broadcastRoomState(code);
  });

  socket.on('startGame', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id) return;
    if (room.players.length < 2) return socket.emit('errorMsg', 'Need at least 2 players to start.');
    initRound(room);
    broadcastRoomState(room.code);
  });

  socket.on('playAgain', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.winner) return;
    initRound(room);
    io.to(room.code).emit('gameEvent', { type: 'newRound' });
    broadcastRoomState(room.code);
  });

  socket.on('playCard', ({ cardId, chosenColor }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.started || room.winner) return;
    const playerIndex = room.players.findIndex(p => p.id === socket.id);
    if (playerIndex !== room.turnIndex) return;

    const player = room.players[playerIndex];
    const cardIdx = player.hand.findIndex(c => c.id === cardId);
    if (cardIdx === -1) return;

    const card = player.hand[cardIdx];
    const top = room.discardPile[room.discardPile.length - 1];

    if (room.pendingDraw > 0) {
      const canStackPlus2 = room.stackType === '+2' && card.value === '+2';
      const canStackPlus4 = card.value === '+4';
      if (!canStackPlus2 && !canStackPlus4) return;
    } else {
      const playable =
        card.color === 'wild' ||
        card.color === room.activeColor ||
        card.value === top.value;
      if (!playable) return;
    }

    const hadMatchingColor = player.hand.some(c => c.id !== card.id && c.color === room.activeColor);

    player.hand.splice(cardIdx, 1);
    room.discardPile.push(card);

    let skipSteps = 1;
    let effectType = 'play';
    let targetId = null;

    if (card.value === '+2') {
      room.pendingDraw += 2;
      room.stackType = '+2';
      room.canChallenge = false;
      room.activeColor = card.color;
      effectType = '+2';
    } else if (card.value === '+4') {
      const wasAlreadyPlus4 = room.stackType === '+4';
      room.pendingDraw += 4;
      room.stackType = '+4';
      room.canChallenge = !wasAlreadyPlus4;
      if (room.canChallenge) {
        room.lastPlus4PlayerId = player.id;
        room.prePlus4Color = room.activeColor;
        room.plus4Bluff = hadMatchingColor;
      }
      room.activeColor = chosenColor || 'red';
      effectType = '+4';
    } else {
      room.pendingDraw = 0;
      room.stackType = null;
      room.canChallenge = false;
      room.activeColor = card.color === 'wild' ? (chosenColor || 'red') : card.color;

      if (card.value === 'reverse') {
        if (room.players.length === 2) skipSteps = 2;
        else room.direction *= -1;
        effectType = 'reverse';
      } else if (card.value === 'skip') {
        const nextIdx = (room.turnIndex + room.direction + room.players.length) % room.players.length;
        targetId = room.players[nextIdx].id;
        skipSteps = 2;
        effectType = 'skip';
      } else if (card.value === 'wild') {
        effectType = 'wild';
      }
    }

    if (player.hand.length !== 1) player.calledUno = false;

    io.to(room.code).emit('gameEvent', {
      type: effectType,
      fromId: player.id,
      targetId,
      card,
      activeColor: room.activeColor,
      direction: room.direction,
      pendingDraw: room.pendingDraw
    });

    if (player.hand.length === 0) {
      player.wins = (player.wins || 0) + 1;
      room.winner = { name: player.name, avatar: player.avatar, reason: 'Emptied their hand!' };
      io.to(room.code).emit('gameEvent', { type: 'win', winner: room.winner });
      if (room.timerInterval) clearInterval(room.timerInterval);
    } else {
      room.hasDrawn = false;
      advanceTurn(room, skipSteps);
    }

    broadcastRoomState(room.code);
  });

  socket.on('drawCard', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.started || room.winner || room.pendingDraw > 0) return;
    if (room.players[room.turnIndex]?.id !== socket.id) return;
    if (room.hasDrawn) return;

    const player = room.players[room.turnIndex];
    const drawn = drawCardFromRoom(room);
    player.hand.push(drawn);
    player.calledUno = false;

    const top = room.discardPile[room.discardPile.length - 1];
    const canPlayDrawn =
      drawn.color === 'wild' ||
      drawn.color === room.activeColor ||
      drawn.value === top.value;

    io.to(room.code).emit('gameEvent', { type: 'draw', fromId: player.id });

    if (canPlayDrawn) {
      room.hasDrawn = true;
      io.to(player.id).emit('gameEvent', { type: 'drawnPlayable' });
    } else {
      room.hasDrawn = false;
      advanceTurn(room, 1);
    }

    broadcastRoomState(room.code);
  });

  socket.on('passTurn', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.started || room.winner || !room.hasDrawn) return;
    if (room.players[room.turnIndex]?.id !== socket.id) return;
    room.hasDrawn = false;
    advanceTurn(room, 1);
    broadcastRoomState(room.code);
  });

  socket.on('acceptStack', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.started || room.winner || room.pendingDraw <= 0) return;
    if (room.players[room.turnIndex]?.id !== socket.id) return;

    const victim = room.players[room.turnIndex];
    for (let i = 0; i < room.pendingDraw; i++) victim.hand.push(drawCardFromRoom(room));
    victim.calledUno = false;

    io.to(room.code).emit('gameEvent', {
      type: 'drawPenalty',
      count: room.pendingDraw,
      targetName: victim.name
    });
    room.pendingDraw = 0;
    room.stackType = null;
    room.canChallenge = false;
    room.hasDrawn = false;
    advanceTurn(room, 1);
    broadcastRoomState(room.code);
  });

  socket.on('challengePlus4', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.started || room.winner) return;
    if (!room.canChallenge || room.players[room.turnIndex]?.id !== socket.id) return;

    const challenger = room.players[room.turnIndex];
    const accused = room.players.find(p => p.id === room.lastPlus4PlayerId);

    if (room.plus4Bluff && accused) {
      for (let i = 0; i < room.pendingDraw; i++) accused.hand.push(drawCardFromRoom(room));
      accused.calledUno = false;
      io.to(room.code).emit('gameEvent', {
        type: 'challengeResult',
        msg: `Bluff Caught! ${accused.name} draws ${room.pendingDraw}!`
      });
    } else {
      const penalty = room.pendingDraw + 2;
      for (let i = 0; i < penalty; i++) challenger.hand.push(drawCardFromRoom(room));
      challenger.calledUno = false;
      io.to(room.code).emit('gameEvent', {
        type: 'challengeResult',
        msg: `Challenge Failed! ${challenger.name} draws ${penalty}!`
      });
      advanceTurn(room, 1);
    }

    room.pendingDraw = 0;
    room.stackType = null;
    room.canChallenge = false;
    room.hasDrawn = false;
    broadcastRoomState(room.code);
  });

  socket.on('callUno', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.started) return;
    const player = room.players.find(p => p.id === socket.id);
    if (!player) return;

    if (player.hand.length === 1 && !player.calledUno) {
      player.calledUno = true;
      io.to(room.code).emit('gameEvent', { type: 'sneakyUno', playerName: player.name });
      broadcastRoomState(room.code);
    } else if (player.hand.length === 2) {
      player.calledUno = true;
      io.to(room.code).emit('gameEvent', { type: 'uno', playerName: player.name });
      broadcastRoomState(room.code);
    }
  });

  socket.on('catchUno', ({ targetId }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.started) return;
    const victim = room.players.find(p => p.id === targetId);
    if (!victim || victim.hand.length !== 1 || victim.calledUno) return;

    victim.hand.push(drawCardFromRoom(room), drawCardFromRoom(room));
    io.to(room.code).emit('gameEvent', { type: 'caughtUno', victimName: victim.name });
    broadcastRoomState(room.code);
  });

  socket.on('sendReaction', ({ emoji, targetId }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room) return;
    const now = Date.now();
    const last = room.reactionCooldowns[socket.id] || 0;
    if (now - last < 500) return;
    room.reactionCooldowns[socket.id] = now;

    io.to(room.code).emit('reactionEvent', {
      emoji,
      fromId: socket.id,
      targetId
    });
  });

  socket.on('sendChat', ({ text }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room) return;
    const clean = String(text || '').trim().slice(0, 48);
    if (!clean) return;
    const sender = room.players.find(p => p.id === socket.id);
    if (!sender) return;
    io.to(room.code).emit('chatMessage', {
      fromId: sender.id,
      name: sender.name,
      text: clean
    });
  });

  socket.on('disconnect', () => {
    const code = socket.data.roomCode;
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;

    room.players = room.players.filter(p => p.id !== socket.id);
    if (room.players.length === 0) {
      if (room.timerInterval) clearInterval(room.timerInterval);
      rooms.delete(code);
      return;
    }
    if (room.hostId === socket.id) room.hostId = room.players[0].id;
    if (room.turnIndex >= room.players.length) room.turnIndex = 0;
    broadcastRoomState(code);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`UNO server running on port ${PORT}`));