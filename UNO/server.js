const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static("public"));

const PORT = process.env.PORT || 3000;
const rooms = new Map();
const MAX_PLAYERS = 10;
const NORMAL_TURN_MS = 30 * 1000;
const FINAL_TURN_MS = 15 * 1000;
const UNO_PENALTY = 2;

const COLORS = ["red", "yellow", "green", "blue"];
const AVATARS = ["🐱","🦊","🐼","🐸","🐰","🐻","🐯","🐧","🦁","🐨","🐵","🐲"];
const NAME_PARTS = ["Clever","Sunny","Mighty","Lucky","Cosmic","Turbo","Mellow","Bouncy","Fuzzy","Pixel","Spark","Nimble"];
const NAME_ANIMALS = ["Fox","Panda","Tiger","Koala","Otter","Panda","Falcon","Bunny","Gecko","Penguin","Pup","Cat"];
function makePlayerName(room) {
  let name;
  do {
    name = `${NAME_PARTS[Math.floor(Math.random()*NAME_PARTS.length)]}${NAME_ANIMALS[Math.floor(Math.random()*NAME_ANIMALS.length)]}${Math.floor(10+Math.random()*90)}`;
  } while (room?.players.some(p => p.name.toLowerCase() === name.toLowerCase()));
  return name;
}
function cleanPlayerName(raw, room) {
  const name = String(raw || "").trim().slice(0,16);
  if (!name || name.toLowerCase() === "player") return makePlayerName(room);
  return name;
}

function makeDeck(wildDeckPercent = 50) {
  // Keep the deck at 108 cards while allowing the host to control its Wild-card share.
  const deck = [];
  const colored = [];
  for (const color of COLORS) {
    colored.push({ id: crypto.randomUUID(), color, value: "0", type: "number" });
    for (let n = 1; n <= 9; n++) {
      for (let k = 0; k < 2; k++) colored.push({ id: crypto.randomUUID(), color, value: String(n), type: "number" });
    }
    for (const type of ["skip", "reverse", "draw2"]) {
      for (let k = 0; k < 2; k++) colored.push({ id: crypto.randomUUID(), color, value: type === "draw2" ? "+2" : type, type });
    }
  }
  const wildCount = Math.max(0, Math.min(108, Math.round(108 * Number(wildDeckPercent) / 100)));
  const coloredCount = 108 - wildCount;
  shuffle(colored);
  deck.push(...colored.slice(0, Math.min(coloredCount, colored.length)));
  while (deck.length < coloredCount) {
    const source = colored[Math.floor(Math.random() * colored.length)];
    deck.push({ ...source, id: crypto.randomUUID() });
  }
  const wildCountEach = Math.floor(wildCount / 2);
  for (let k = 0; k < wildCountEach; k++) {
    deck.push({ id: crypto.randomUUID(), color: "wild", value: "W", type: "wild" });
    deck.push({ id: crypto.randomUUID(), color: "wild", value: "+4", type: "wild4" });
  }
  if (wildCount % 2) deck.push({ id: crypto.randomUUID(), color: "wild", value: "W", type: "wild" });
  return shuffle(deck);
}

function applyStartingWildChance(room, player) {
  const chance = Math.max(0, Math.min(100, Number(room.startingWildChance ?? 50)));
  const hasWild = player.hand.some(card => card.color === "wild");
  const shouldHaveWild = Math.random() * 100 < chance;
  if (shouldHaveWild && !hasWild) {
    const wildIndex = room.deck.findIndex(card => card.color === "wild");
    const replaceIndex = player.hand.findIndex(card => card.color !== "wild");
    if (wildIndex !== -1 && replaceIndex !== -1) {
      const [wildCard] = room.deck.splice(wildIndex, 1);
      room.deck.push(player.hand[replaceIndex]);
      player.hand[replaceIndex] = wildCard;
    }
  } else if (!shouldHaveWild && hasWild) {
    const handIndex = player.hand.findIndex(card => card.color === "wild");
    const replaceIndex = room.deck.findIndex(card => card.color !== "wild");
    if (replaceIndex !== -1) {
      const [replacement] = room.deck.splice(replaceIndex, 1);
      room.deck.push(player.hand[handIndex]);
      player.hand[handIndex] = replacement;
    }
  }
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function roomCode() { return crypto.randomBytes(3).toString("hex").toUpperCase(); }
function currentTurnMs(room) { return room.matchEndsAt && room.matchEndsAt - Date.now() <= 60_000 ? FINAL_TURN_MS : NORMAL_TURN_MS; }
function activePlayer(room) { return room.players[room.turnIndex]; }
function nextIndex(room, steps = 1) {
  const n = room.players.length;
  return (room.turnIndex + room.direction * steps % n + n) % n;
}
function reshuffleIfNeeded(room) {
  if (room.deck.length) return;
  if (room.discard.length <= 1) return;
  const top = room.discard.pop();
  room.deck = shuffle(room.discard);
  room.discard = [top];
}
function drawCards(room, player, count) {
  const cards = [];
  for (let i = 0; i < count; i++) {
    reshuffleIfNeeded(room);
    if (!room.deck.length) break;
    const card = room.deck.pop();
    player.hand.push(card);
    cards.push(card);
  }
  return cards;
}
function canPlay(card, top, activeColor) {
  if (!top) return true;
  if (card.color === "wild") return true;
  return card.color === activeColor || (card.type === "number" && top.type === "number" && card.value === top.value) || (card.type !== "number" && card.type === top.type);
}
function publicState(room, socketId) {
  const me = room.players.find(p => p.socketId === socketId);
  const top = room.discard[room.discard.length - 1] || null;
  return {
    code: room.code,
    status: room.status,
    players: room.players.map((p, i) => ({
      id: p.id, name: p.name, seatLabel: `PLAYER ${i + 1}`, avatar: p.avatar, count: p.hand.length,
      isHost: p.socketId === room.hostId, isMe: p.socketId === socketId,
      isTurn: i === room.turnIndex, unoMissed: !!p.unoMissed, wins: p.wins || 0
    })),
    hand: me ? me.hand : [],
    drawnCardId: me ? (me.drawnCardId || null) : null,
    topCard: top,
    activeColor: room.activeColor,
    direction: room.direction,
    turnPlayerId: activePlayer(room)?.id || null,
    turnDeadline: room.turnDeadline,
    matchEndsAt: room.matchEndsAt,
    pending: room.pending ? { type: room.pending.type, targetId: room.pending.targetId, amount: room.pending.amount, challengeable: !!room.pending.challengeable, stackKind: room.pending.stackKind } : null,
    matchDuration: room.matchDuration,
    winner: room.winner || null,
    scoreboard: room.scoreboard || null,
    feed: room.feed.slice(-6)
  };
}
function broadcast(room) {
  for (const p of room.players) io.to(p.socketId).emit("state", publicState(room, p.socketId));
}
function say(room, message) {
  room.feed.push({ message, at: Date.now() });
  if (room.feed.length > 30) room.feed.shift();
}
function startTurn(room) {
  if (room.status !== "playing") return;
  room.turnDeadline = room.matchEndsAt ? Math.min(Date.now() + currentTurnMs(room), room.matchEndsAt) : Date.now() + NORMAL_TURN_MS;
  room.turnStartedAt = Date.now();
}
function advance(room, steps = 1) {
  const previous = activePlayer(room);
  if (previous) delete previous.drawnCardId;
  room.turnIndex = nextIndex(room, steps);
  room.pending = null;
  const p = activePlayer(room);
  if (p) p.unoMissed = false;
  startTurn(room);
}
function scoreCard(card) {
  if (card.type === "number") return Number(card.value);
  if (["skip","reverse","draw2"].includes(card.type)) return 20;
  return 50;
}
function buildWinScoreboard(room) {
  return room.players.map(p => ({ id:p.id, name:p.name, avatar:p.avatar, wins:p.wins || 0 }))
    .sort((a,b) => b.wins-a.wins || a.name.localeCompare(b.name))
    .map((p,i) => ({ ...p, rank:i+1 }));
}
function awardWin(room, player) {
  if (!player || room.winAwarded) return;
  player.wins = (player.wins || 0) + 1;
  room.winAwarded = true;
  room.winner = { id:player.id, name:player.name, avatar:player.avatar };
  room.scoreboard = buildWinScoreboard(room);
}
function finishByTime(room) {
  room.status = "finished";
  room.turnDeadline = null;
  const ranked = room.players.slice().sort((a,b) => a.hand.reduce((sum,c)=>sum+scoreCard(c),0)-b.hand.reduce((sum,c)=>sum+scoreCard(c),0) || a.hand.length-b.hand.length);
  const winner = ranked[0] || null;
  awardWin(room, winner);
  room.scoreboard = buildWinScoreboard(room);
  say(room, `TIME UP! ${winner ? winner.name + " wins this round." : "Match ended."}`);
}
function cardIndex(player, cardId) { return player.hand.findIndex(c => c.id === cardId); }
function resolvePlay(room, player, card, chosenColor) {
  const previousColor = room.activeColor;
  room.discard.push(card);
  room.activeColor = card.color === "wild" ? chosenColor : card.color;
  say(room, `${player.name} played ${card.color === "wild" ? card.value + " → " + room.activeColor.toUpperCase() : card.value.toUpperCase()}`);
  if (player.hand.length === 0) {
    room.status = "finished";
    room.turnDeadline = null;
    awardWin(room, player);
    room.scoreboard = buildWinScoreboard(room);
    say(room, `${player.name} wins!`);
    return;
  }
  if (card.type === "skip") {
    say(room, "SKIP! Next player loses their turn.");
    advance(room, room.players.length === 2 ? 2 : 2);
  } else if (card.type === "reverse") {
    room.direction *= -1;
    say(room, "DIRECTION REVERSED!");
    advance(room, room.players.length === 2 ? 2 : 1);
  } else if (card.type === "draw2") {
    room.pending = { type: "draw", targetId: room.players[nextIndex(room)].id, amount: 2, stackKind: "+2" };
    room.turnIndex = nextIndex(room);
    startTurn(room);
  } else if (card.type === "wild4") {
    room.pending = { type: "wild4", targetId: room.players[nextIndex(room)].id, offenderId: player.id, amount: 4, previousColor, challengeable: true, stackKind: "+4" };
    room.turnIndex = nextIndex(room);
    startTurn(room);
  } else {
    advance(room, 1);
  }
}
function automaticTurn(room) {
  if (room.status !== "playing") return;
  if (room.matchEndsAt && Date.now() >= room.matchEndsAt) return finishByTime(room);
  const player = activePlayer(room);
  if (!player) return;
  if (room.pending) {
    const amount = room.pending.amount;
    drawCards(room, player, amount);
    say(room, `${player.name} timed out on the pending action and took ${amount} cards.`);
    advance(room, 1);
    return;
  }
  const top = room.discard[room.discard.length - 1];
  if (player.drawnCardId) {
    const drawn = player.hand.find(c => c.id === player.drawnCardId);
    if (drawn && canPlay(drawn, top, room.activeColor)) {
      player.hand.splice(cardIndex(player, drawn.id), 1);
      delete player.drawnCardId;
      const chosen = drawn.color === "wild" ? room.activeColor : drawn.color;
      say(room, `${player.name}'s timer expired: the drawn playable card was automatically played.`);
      resolvePlay(room, player, drawn, COLORS.includes(chosen) ? chosen : COLORS[0]);
    } else {
      delete player.drawnCardId;
      say(room, `${player.name}'s timer expired and passed.`);
      advance(room, 1);
    }
    return;
  }
  let playable = player.hand.find(c => canPlay(c, top, room.activeColor));
  if (!playable) {
    const drawn = drawCards(room, player, 1)[0];
    if (drawn && canPlay(drawn, top, room.activeColor)) playable = drawn;
  }
  if (playable) {
    const idx = cardIndex(player, playable.id);
    if (idx >= 0) player.hand.splice(idx, 1);
    let chosen = playable.color === "wild" ? room.activeColor : playable.color;
    if (!COLORS.includes(chosen)) chosen = COLORS[Math.floor(Math.random() * COLORS.length)];
    say(room, `${player.name}'s timer expired: a playable card was automatically played.`);
    resolvePlay(room, player, playable, chosen);
  } else {
    say(room, `${player.name}'s timer expired: drew one card and passed.`);
    advance(room, 1);
  }
}
function createRoom(socket, name, avatar, matchDuration, wildDeckPercent, startingWildChance) {
  let code;
  do { code = roomCode(); } while (rooms.has(code));
  const room = {
    code, status: "lobby", hostId: socket.id, players: [{
      id: crypto.randomUUID(), socketId: socket.id, name, avatar, hand: [], unoMissed: false, unoDeclared: false, wins: 0
    }],
    deck: [], discard: [], turnIndex: 0, direction: 1, activeColor: null,
    turnDeadline: null, matchEndsAt: null, matchDuration, wildDeckPercent, startingWildChance, pending: null, feed: [], winner: null, scoreboard: null, winAwarded: false, reactionCooldowns: new Map()
  };
  rooms.set(code, room);
  socket.join(code);
  broadcast(room);
  return code;
}
function startNewRound(room) {
  room.deck = makeDeck(room.wildDeckPercent);
  room.players.forEach(p => { p.hand = drawCards(room, p, 7); applyStartingWildChance(room, p); p.unoMissed = false; p.unoDeclared = false; delete p.drawnCardId; });
  let first = room.deck.pop();
  while (first && first.color === "wild") { room.deck.unshift(first); first = room.deck.pop(); }
  room.discard = [first]; room.activeColor = first.color; room.status = "playing";
  room.turnIndex = 0; room.direction = 1; room.pending = null; room.winner = null; room.scoreboard = buildWinScoreboard(room); room.winAwarded = false;
  room.matchEndsAt = room.matchDuration === 0 ? null : Date.now() + room.matchDuration * 60 * 1000;
  startTurn(room);
}
function findRoomBySocket(socket) {
  for (const room of rooms.values()) if (room.players.some(p => p.socketId === socket.id)) return room;
  return null;
}
io.on("connection", socket => {
  socket.on("createRoom", ({ name, avatar, matchDuration, wildDeckPercent, startingWildChance }) => {
    const clean = cleanPlayerName(name, null);
    const duration = [4, 6, 0].includes(Number(matchDuration)) ? Number(matchDuration) : 4;
    const deckWild = Math.max(0, Math.min(90, Number(wildDeckPercent ?? 50)));
    const handWild = Math.max(0, Math.min(100, Number(startingWildChance ?? 50)));
    createRoom(socket, clean, AVATARS.includes(avatar) ? avatar : AVATARS[0], duration, deckWild, handWild);
  });
  socket.on("joinRoom", ({ code, name, avatar }) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room) return socket.emit("errorMessage", "Room not found.");
    if (room.status !== "lobby") return socket.emit("errorMessage", "This game has already started.");
    if (room.players.length >= MAX_PLAYERS) return socket.emit("errorMessage", "Room is full.");
    if (room.players.some(p => p.socketId === socket.id)) return;
    room.players.push({ id: crypto.randomUUID(), socketId: socket.id, name: cleanPlayerName(name, room), avatar: AVATARS.includes(avatar) ? avatar : AVATARS[1], hand: [], unoMissed: false, unoDeclared: false, wins: 0 });
    socket.join(room.code);
    say(room, `${name || "A player"} joined the table.`);
    broadcast(room);
  });
  socket.on("startGame", () => {
    const room = findRoomBySocket(socket);
    if (!room) return socket.emit("errorMessage", "Create or join a room first.");
    if (room.hostId !== socket.id) return socket.emit("errorMessage", "Only the host can start the match.");
    if (room.status !== "lobby") return socket.emit("errorMessage", "This match has already started.");
    if (room.players.length < 2) return socket.emit("errorMessage", "At least 2 players must join before starting.");
    startNewRound(room);
    say(room, "The match has started!");
    broadcast(room);
  });
  socket.on("rematch", () => {
    const room = findRoomBySocket(socket);
    if (!room || room.status !== "finished") return;
    if (room.hostId !== socket.id) return socket.emit("errorMessage", "Only the host can start the next round.");
    if (room.players.length < 2) return socket.emit("errorMessage", "At least 2 players are needed for another round.");
    startNewRound(room);
    say(room, "A new round has started. The room win totals are preserved!");
    broadcast(room);
  });
  socket.on("playCard", ({ cardId, chosenColor, declareUno }) => {
    const room = findRoomBySocket(socket);
    if (!room || room.status !== "playing") return;
    const player = activePlayer(room);
    if (!player || player.socketId !== socket.id) return socket.emit("errorMessage", "It is not your turn.");
    if (room.pending) {
      const pending = room.pending;
      const idxPending = cardIndex(player, cardId);
      const stackCard = idxPending >= 0 ? player.hand[idxPending] : null;
      const canStack = stackCard && ((pending.stackKind === "+2" && (stackCard.type === "draw2" || stackCard.type === "wild4")) || (pending.stackKind === "+4" && stackCard.type === "wild4"));
      if (pending.targetId !== player.id || !canStack) return socket.emit("errorMessage", "You may only stack +2 or +4 according to the active stacking chain.");
      if (stackCard.type === "wild4" && !COLORS.includes(chosenColor)) return socket.emit("errorMessage", "Choose a colour before stacking a +4.");
      player.hand.splice(idxPending, 1);
      room.discard.push(stackCard);
      room.activeColor = stackCard.type === "wild4" ? chosenColor : stackCard.color;
      pending.amount += stackCard.type === "wild4" ? 4 : 2;
      pending.stackKind = stackCard.type === "wild4" ? "+4" : "+2";
      pending.type = stackCard.type === "wild4" ? "wild4" : "draw";
      pending.challengeable = false;
      pending.offenderId = null;
      pending.previousColor = null;
      pending.targetId = room.players[nextIndex(room)].id;
      room.turnIndex = nextIndex(room);
      say(room, `${player.name} stacked ${stackCard.value}. Penalty is now +${pending.amount}.`);
      startTurn(room);
      broadcast(room);
      return;
    }
    if (player.drawnCardId && player.drawnCardId !== cardId) return socket.emit("errorMessage", "After drawing, you may only play the card you just drew or pass.");
    const idx = cardIndex(player, cardId);
    if (idx < 0) return socket.emit("errorMessage", "That card is not in your hand.");
    const card = player.hand[idx];
    const top = room.discard[room.discard.length - 1];
    if (!canPlay(card, top, room.activeColor)) return socket.emit("errorMessage", "That card does not match the active colour or symbol.");
    if (card.color === "wild" && !COLORS.includes(chosenColor)) return socket.emit("errorMessage", "Choose a colour before playing a Wild card.");
    if (player.hand.length === 2 && !player.unoDeclared) {
      player.unoMissed = true;
      say(room, `${player.name} forgot to say UNO! Catch them before the next turn progresses.`);
    }
    player.hand.splice(idx, 1);
    delete player.drawnCardId;
    player.unoDeclared = false;
    resolvePlay(room, player, card, card.color === "wild" ? chosenColor : card.color);
    broadcast(room);
  });
  socket.on("declareUno", () => {
    const room = findRoomBySocket(socket);
    if (!room || room.status !== "playing") return;
    const player = room.players.find(p => p.socketId === socket.id);
    if (!player) return;
    if (player.hand.length === 2 && activePlayer(room)?.id === player.id && !player.unoMissed) {
      player.unoDeclared = true;
      say(room, `${player.name} says UNO!`);
    } else if (player.hand.length === 1 && player.unoMissed) {
      player.unoMissed = false;
      player.unoDeclared = true;
      say(room, `${player.name}: SNEAKY UNO!`);
    } else {
      return socket.emit("errorMessage", "Press UNO before playing your second-last card, or use it for Sneaky UNO if you forgot.");
    }
    broadcast(room);
  });
  socket.on("catchUno", ({ playerId }) => {
    const room = findRoomBySocket(socket);
    if (!room || room.status !== "playing") return;
    const target = room.players.find(p => p.id === playerId);
    const catcher = room.players.find(p => p.socketId === socket.id);
    if (!target || !catcher || target.id === catcher.id || !target.unoMissed || target.hand.length !== 1) return;
    drawCards(room, target, UNO_PENALTY);
    target.unoMissed = false;
    say(room, `${catcher.name} caught ${target.name}! ${target.name} draws 2. Active colour: ${String(room.activeColor || "red").toUpperCase()}.`);
    broadcast(room);
  });
  socket.on("resolvePending", ({ action, chosenColor }) => {
    const room = findRoomBySocket(socket);
    if (!room || room.status !== "playing" || !room.pending) return;
    const player = activePlayer(room);
    if (!player || player.socketId !== socket.id || room.pending.targetId !== player.id) return;
    if (action === "challenge") {
      if (room.pending.type !== "wild4" || !room.pending.challengeable) return socket.emit("errorMessage", "Only the original +4 can be challenged.");
      const offender = room.players.find(p => p.id === room.pending.offenderId);
      const illegal = offender && offender.hand.some(c => c.color === room.pending.previousColor);
      if (illegal) {
        drawCards(room, offender, 4);
        say(room, `${player.name} won the +4 challenge. ${offender.name} draws 4.`);
        room.turnIndex = room.players.findIndex(p => p.id === player.id);
        room.pending = null;
        startTurn(room);
      } else {
        drawCards(room, player, 6);
        say(room, `${player.name} lost the +4 challenge and draws 6.`);
        advance(room, 1);
      }
    } else if (action === "accept") {
      const amount = room.pending.amount;
      drawCards(room, player, amount);
      say(room, `${player.name} draws ${amount} cards and loses the turn.`);
      advance(room, 1);
    }
    broadcast(room);
  });
  socket.on("drawCard", () => {
    const room = findRoomBySocket(socket);
    if (!room || room.status !== "playing" || room.pending) return;
    const player = activePlayer(room);
    if (!player || player.socketId !== socket.id) return;
    if (player.drawnCardId) return socket.emit("errorMessage", "You have already drawn this turn. Play that card or pass.");
    const top = room.discard[room.discard.length - 1];
    const card = drawCards(room, player, 1)[0];
    if (!card) {
      say(room, `${player.name} could not draw because the deck is empty.`);
      advance(room, 1);
    } else if (canPlay(card, top, room.activeColor)) {
      player.drawnCardId = card.id;
      say(room, `${player.name} drew one playable card. Play it or pass.`);
      startTurn(room);
    } else {
      say(room, `${player.name} drew one card and passed.`);
      advance(room, 1);
    }
    broadcast(room);
  });
  socket.on("passTurn", () => {
    const room = findRoomBySocket(socket);
    if (!room || room.status !== "playing" || room.pending) return;
    const player = activePlayer(room);
    if (!player || player.socketId !== socket.id || !player.drawnCardId) return;
    delete player.drawnCardId;
    say(room, `${player.name} passed after drawing.`);
    advance(room, 1);
    broadcast(room);
  });
  socket.on("chat", ({ message }) => {
    const room = findRoomBySocket(socket);
    if (!room) return socket.emit("errorMessage", "Join a room before using table chat.");
    const p = room.players.find(x => x.socketId === socket.id);
    const cleanMessage = String(message || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 100);
    if (!cleanMessage || !p) return;
    const payload = { playerId:p.id, name:p.name, message:cleanMessage, at:Date.now() };
    say(room, `${p.name}: ${cleanMessage}`);
    broadcast(room);
    io.to(room.code).emit("chatBubble", payload);
  });
  socket.on("reaction", ({ targetId, reaction }) => {
    const room = findRoomBySocket(socket);
    if (!room) return;
    const sender = room.players.find(p => p.socketId === socket.id);
    const target = room.players.find(p => p.id === targetId);
    const allowed = ["egg","mud","snow","pumpkin","love","laugh","bomb","chicken","tomato","ghost","confetti","crown","poop","shark","water"];
    if (!sender || !target || sender.id === target.id || !allowed.includes(reaction)) return;
    const now = Date.now(), last = room.reactionCooldowns.get(sender.id) || 0;
    if (now - last < 2000) return socket.emit("errorMessage", "Please wait a moment before sending another reaction.");
    room.reactionCooldowns.set(sender.id, now);
    io.to(room.code).emit("reactionEvent", { senderId:sender.id, senderName:sender.name, targetId:target.id, reaction, at:now });
  });
  socket.on("disconnect", () => {
    const room = findRoomBySocket(socket);
    if (!room) return;
    room.players = room.players.filter(p => p.socketId !== socket.id);
    if (!room.players.length) rooms.delete(room.code);
    else {
      if (room.turnIndex >= room.players.length) room.turnIndex = 0;
      if (room.hostId === socket.id) room.hostId = room.players[0].socketId;
      if (room.status === "playing" && room.players.length < 2) room.status = "lobby";
      say(room, "A player disconnected.");
      broadcast(room);
    }
  });
});
setInterval(() => {
  for (const room of rooms.values()) {
    if (room.status !== "playing") continue;
    if (room.matchEndsAt && Date.now() >= room.matchEndsAt) {
      finishByTime(room);
      broadcast(room);
    } else if (room.turnDeadline && Date.now() >= room.turnDeadline) {
      automaticTurn(room);
      broadcast(room);
    }
  }
}, 250);

server.listen(PORT, () => console.log(`UNO Party running at http://localhost:${PORT}`));
