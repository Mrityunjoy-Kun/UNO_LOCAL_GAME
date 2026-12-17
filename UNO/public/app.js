const socket = io();
const $ = id => document.getElementById(id);
const avatars = ["🐱","🦊","🐼","🐸","🐰","🐻","🐯","🐧","🦁","🐨","🐵","🐲"];
let selectedAvatar = avatars[0], state = null, previousState = null, myId = null, lastFeedAt = 0, toastTimer = null;
const colorNames = {red:"RED",yellow:"YELLOW",green:"GREEN",blue:"BLUE",wild:"WILD"};
const quickChatGroups = {
  "👋 Greetings":["Hello! 👋","Welcome!","Good luck! 🍀"],
  "😂 Funny":["LOL 😂","Seriously?! 🤣","Oops! 😅","I'm crying! 😭"],
  "😎 Competitive":["Bring it on! 😎","Your move! 👀","Nice move! 🔥","Not so fast!"],
  "🃏 UNO moments":["UNO! 🃏","Don't forget UNO!","Challenge accepted! 💪"],
  "😱 Reactions":["No way! 😱","Amazing! 🤩","Ouch!","What was that?!"],
  "🎉 Celebration":["Let's gooo! 🎉","Easy win! 😏","GG! ❤️","Well played! 👏"],
  "👋 Farewell":["Better luck next time! 😉","See you again! 👋"]
};
const reactionChoices = [{id:"egg",emoji:"🥚",label:"Egg"},{id:"mud",emoji:"🟤",label:"Mud"},{id:"snow",emoji:"❄️",label:"Snow"},{id:"pumpkin",emoji:"🎃",label:"Pumpkin"},{id:"love",emoji:"💖",label:"Love"},{id:"laugh",emoji:"😂",label:"Laugh"},{id:"bomb",emoji:"💣",label:"Bomb"},{id:"chicken",emoji:"🐔",label:"Chicken"},{id:"tomato",emoji:"🍅",label:"Tomato"},{id:"ghost",emoji:"👻",label:"Ghost"},{id:"confetti",emoji:"🎉",label:"Party"},{id:"crown",emoji:"👑",label:"Crown"},{id:"poop",emoji:"💩",label:"Poop"},{id:"shark",emoji:"🦈",label:"Shark"},{id:"water",emoji:"💦",label:"Splash"}];
const bubbleTimers = new Map();
// Lightweight synthesized audio: no external sound files or network requests.
const audioPrefs={sfx:true,music:false,sfxVolume:.65,musicVolume:.18};
let audioCtx=null,musicTimer=null,musicStep=0,lastTurnMe=false,lastCountdownSecond=null;
function audio(){if(!audioCtx){const Ctx=window.AudioContext||window.webkitAudioContext;if(!Ctx)return null;audioCtx=new Ctx()}if(audioCtx.state==="suspended")audioCtx.resume().catch(()=>{});return audioCtx}
function tone(freq=440,duration=.12,wave="sine",volume=.2,when=0){const ctx=audio();if(!ctx||!audioPrefs.sfx)return;const osc=ctx.createOscillator(),gain=ctx.createGain(),t=ctx.currentTime+when;osc.type=wave;osc.frequency.setValueAtTime(freq,t);gain.gain.setValueAtTime(.0001,t);gain.gain.exponentialRampToValueAtTime(Math.max(.0002,volume*audioPrefs.sfxVolume),t+.012);gain.gain.exponentialRampToValueAtTime(.0001,t+duration);osc.connect(gain);gain.connect(ctx.destination);osc.start(t);osc.stop(t+duration+.03)}
function sound(name){if(!audioPrefs.sfx)return;switch(name){case"card":tone(520,.07,"triangle",.22);tone(330,.09,"triangle",.16,.055);break;case"draw":tone(260,.1,"sine",.22);tone(190,.12,"sine",.18,.09);break;case"penalty":tone(170,.18,"sawtooth",.24);tone(115,.22,"sawtooth",.2,.13);break;case"draw2":tone(210,.12,"square",.2);tone(145,.2,"sawtooth",.2,.1);break;case"skip":tone(310,.08,"square",.2);tone(190,.16,"square",.18,.09);break;case"reverse":tone(420,.1,"triangle",.18);tone(620,.1,"triangle",.18,.08);tone(360,.14,"triangle",.18,.16);break;case"wild":tone(440,.12,"sine",.2);tone(660,.14,"sine",.2,.1);tone(880,.2,"sine",.18,.2);break;case"uno":tone(660,.12,"square",.16);tone(880,.22,"square",.18,.14);break;case"good":tone(523,.12,"triangle",.2);tone(659,.12,"triangle",.2,.12);tone(784,.22,"triangle",.2,.24);break;case"bad":tone(240,.18,"triangle",.2);tone(180,.28,"triangle",.2,.18);break;case"turn":tone(740,.08,"sine",.15);break;case"tick":tone(900,.045,"square",.1);break;case"join":tone(600,.08,"sine",.13);tone(800,.12,"sine",.13,.1);break;case"win":tone(523,.14,"triangle",.2);tone(659,.14,"triangle",.2,.14);tone(784,.14,"triangle",.2,.28);tone(1047,.34,"triangle",.2,.42);break;case"lose":tone(392,.18,"sine",.18);tone(330,.2,"sine",.18,.18);tone(262,.35,"sine",.18,.38);break}}
function startMusic(){if(!audioPrefs.music||musicTimer)return;const ctx=audio();if(!ctx)return;const notes=[196,246.94,293.66,246.94,174.61,220,261.63,220];musicTimer=setInterval(()=>{if(!audioPrefs.music||!audioCtx)return;const f=notes[musicStep++%notes.length],o=audioCtx.createOscillator(),g=audioCtx.createGain(),t=audioCtx.currentTime;o.type="sine";o.frequency.value=f;g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(Math.max(.0001,audioPrefs.musicVolume*.055),t+.08);g.gain.exponentialRampToValueAtTime(.0001,t+.48);o.connect(g);g.connect(audioCtx.destination);o.start(t);o.stop(t+.5)},520)}
function stopMusic(){if(musicTimer){clearInterval(musicTimer);musicTimer=null}}
function syncAudioControls(){if($("sfxEnabled"))$("sfxEnabled").checked=audioPrefs.sfx;if($("musicEnabled"))$("musicEnabled").checked=audioPrefs.music;if($("sfxVolume"))$("sfxVolume").value=Math.round(audioPrefs.sfxVolume*100);if($("musicVolume"))$("musicVolume").value=Math.round(audioPrefs.musicVolume*100);$("soundToggle").textContent=audioPrefs.sfx?"🔊 SOUND":"🔇 MUTED";$("soundToggle").setAttribute("aria-pressed",String(audioPrefs.sfx));if(audioPrefs.music)startMusic();else stopMusic()}
document.addEventListener("pointerdown",()=>{audio();if(audioPrefs.music)startMusic()},{once:true});
$("soundToggle").onclick=()=>{$("soundPanel").classList.toggle("hidden");audio()};$("soundClose").onclick=()=>$("soundPanel").classList.add("hidden");
$("sfxEnabled").onchange=e=>{audioPrefs.sfx=e.target.checked;syncAudioControls();if(audioPrefs.sfx)sound("join")};$("musicEnabled").onchange=e=>{audioPrefs.music=e.target.checked;syncAudioControls()};
$("sfxVolume").oninput=e=>{audioPrefs.sfxVolume=Number(e.target.value)/100};$("musicVolume").oninput=e=>{audioPrefs.musicVolume=Number(e.target.value)/100};
syncAudioControls();
avatars.forEach((a,i)=>{const b=document.createElement("button");b.type="button";b.className="avatar-choice"+(i===0?" selected":"");b.textContent=a;b.onclick=()=>{selectedAvatar=a;document.querySelectorAll(".avatar-choice").forEach(x=>x.classList.remove("selected"));b.classList.add("selected")};$("avatarPicker").appendChild(b)});
function showMessage(t){$("message").textContent=t;$("message").classList.remove("hidden");setTimeout(()=>$("message").classList.add("hidden"),3000)}
function requestLandscape(){
  try {
    if (screen.orientation && screen.orientation.lock) {
      screen.orientation.lock("landscape").catch(()=>{});
    }
  } catch (_) {}
}
function emitProfile(){return {name:$("nameInput").value.trim(),avatar:selectedAvatar}}
$("wildDeckPercent").oninput=()=>$("wildDeckValue").textContent=$("wildDeckPercent").value;
$("startingWildChance").oninput=()=>$("startingWildValue").textContent=$("startingWildChance").value;
$("createBtn").onclick=()=>{requestLandscape();socket.emit("createRoom",{...emitProfile(),matchDuration:Number($("matchDuration").value),wildDeckPercent:Number($("wildDeckPercent").value),startingWildChance:Number($("startingWildChance").value)});};
$("joinBtn").onclick=()=>{requestLandscape();socket.emit("joinRoom",{...emitProfile(),code:$("codeInput").value.trim().toUpperCase()});};
$("startBtn").onclick=()=>socket.emit("startGame");
$("chatToggle").onclick=()=>$("chatPanel").classList.toggle("hidden");
$("chatClose").onclick=()=>$("chatPanel").classList.add("hidden");
$("chatForm").onsubmit=e=>{e.preventDefault();const message=$("chatInput").value.trim();if(message){socket.emit("chat",{message});$("chatInput").value=""}};
$("quickChat").innerHTML=Object.entries(quickChatGroups).map(([group,messages])=>`<div class="quick-group"><b>${group}</b><div>${messages.map(m=>`<button type="button" class="quick-chip">${esc(m)}</button>`).join("")}</div></div>`).join("");
$("quickChat").addEventListener("click",e=>{const b=e.target.closest(".quick-chip");if(b)socket.emit("chat",{message:b.textContent})});
$("reactionMenu").innerHTML=reactionChoices.map(r=>`<button type="button" data-reaction="${r.id}" title="${r.label}">${r.emoji}</button>`).join("");
$("reactionMenu").addEventListener("click",e=>{const b=e.target.closest("[data-reaction]");if(!b||!reactionTargetId)return;socket.emit("reaction",{targetId:reactionTargetId,reaction:b.dataset.reaction});hideReactionMenu()});
let reactionTargetId=null;
function hideReactionMenu(){ $("reactionMenu").classList.add("hidden"); reactionTargetId=null; }
document.addEventListener("click",e=>{if(!e.target.closest(".opponent")&&!e.target.closest("#reactionMenu"))hideReactionMenu()});
socket.on("chatBubble",showChatBubble);
socket.on("reactionEvent",playReaction);
$("unoBtn").onclick=()=>socket.emit("declareUno");
$("drawBtn").onclick=()=>socket.emit("drawCard");
$("passBtn").onclick=()=>socket.emit("passTurn");
socket.on("connect",()=>{myId=socket.id;});
socket.on("connect_error",()=>showMessage("Cannot connect to the game server. Check that npm start is still running."));
socket.on("errorMessage",showMessage);
socket.on("state",s=>{previousState=state;state=s;render();animateState(previousState,state);playStateSounds(previousState,state)});
function playStateSounds(oldS,newS){
  if(!oldS){if(newS.status==="playing")startMusic();return}
  const oldFeed=oldS.feed||[],newFeed=newS.feed||[];
  const added=newFeed.filter(x=>!oldFeed.some(y=>y.at===x.at&&y.message===x.message));
  for(const item of added){const m=item.message||"";
    if(/wins!|wins on lowest/i.test(m)){sound(newS.players.some(p=>p.isMe&&p.name&&m.startsWith(p.name+" wins"))?"win":"win");}
    else if(/challenge/i.test(m)){sound(/won the \+4 challenge/i.test(m)?"good":"bad")}
    else if(/SNEAKY UNO|says UNO|UNO!/i.test(m)){sound("uno")}
    else if(/stacked|draws \d+ cards|caught .* draws 2|penalty/i.test(m)){sound("penalty")}
    else if(/played.*(skip|SKIP)/i.test(m)||/SKIP!/i.test(m)){sound("skip")}
    else if(/played.*(reverse|REVERSE)/i.test(m)||/DIRECTION REVERSED/i.test(m)){sound("reverse")}
    else if(/played.*\+2/i.test(m)){sound("draw2")}
    else if(/played wild|WILD|wild4/i.test(m)){sound("wild")}
    else if(/played/i.test(m)){sound("card")}
    else if(/drew|drawn|draw one|draws one/i.test(m)){sound("draw")}
    else if(/joined the table/i.test(m)){sound("join")}
    else if(/TIME UP/i.test(m)){sound("lose");stopMusic()}
  }
  const me=newS.players.find(p=>p.isMe),wasMe=oldS.players.find(p=>p.isMe);
  if(me?.isTurn&&!wasMe?.isTurn&&newS.status==="playing")sound("turn");
  if(newS.status==="playing"&&me?.isTurn&&newS.turnDeadline){const sec=Math.max(0,Math.ceil((newS.turnDeadline-Date.now())/1000));if(sec<=5&&sec>0&&sec!==lastCountdownSecond)sound("tick");lastCountdownSecond=sec}else lastCountdownSecond=null;
  if(newS.status==="finished"){stopMusic();if(oldS.status!=="finished"&&!added.some(x=>/wins!|TIME UP/i.test(x.message)))sound("win")}else if(newS.status==="playing"&&oldS.status!=="playing"&&audioPrefs.music)startMusic();
}
function render(){
  $("entry").classList.toggle("hidden",state.status!=="entry" && !!state.code);
  $("lobby").classList.toggle("hidden",state.status!=="lobby");
  $("game").classList.toggle("hidden",!["playing","finished"].includes(state.status));
  $("roomBadge").textContent=state.code?`ROOM ${state.code} · ${state.players.length}/10`:"PRIVATE TABLE";
  $("lobbyCode").textContent=state.code;
  $("lobbyPlayers").innerHTML=state.players.map(p=>`<div class="lobby-player"><div class="face">${p.avatar}</div><strong>${esc(p.name)}</strong><div>${p.isHost?"HOST":"READY"}</div></div>`).join("");
  const isHost=state.players.some(p=>p.isMe&&p.isHost);
  $("startBtn").disabled=!isHost||state.players.length<2;
  $("chatFeed").innerHTML=state.feed.map(x=>`<p>${esc(x.message)}</p>`).join("");
  $("chatFeed").scrollTop=$("chatFeed").scrollHeight;
  if(state.status==="lobby"){
    $("turnLabel").textContent="WAITING FOR PLAYERS";
    return;
  }
  const active=state.players.find(p=>p.isTurn);
  $("turnLabel").textContent="";
  const hasMatchTimer=!!state.matchEndsAt;
  $("matchClock").classList.toggle("hidden",!hasMatchTimer);
  if(hasMatchTimer){$("matchClock").textContent=fmt(Math.max(0,state.matchEndsAt-Date.now()));}
  const me=state.players.find(p=>p.isMe);
  const isMyTurnNow=!!me?.isTurn && state.status==="playing";
  $("turnTimer").classList.toggle("hidden",!isMyTurnNow);
  $("turnTime").textContent=isMyTurnNow&&state.turnDeadline?Math.max(0,Math.ceil((state.turnDeadline-Date.now())/1000)):"—";
  $("tableRing").classList.toggle("direction-clockwise",state.direction===1);$("tableRing").classList.toggle("direction-counterclockwise",state.direction!==1);
  $("activeColour").textContent=`● ACTIVE COLOUR: ${colorNames[state.activeColor]||"—"}`;
  $("activeColour").style.color=({red:"#ff7373",yellow:"#ffe66b",green:"#7dffb1",blue:"#81d2ff"})[state.activeColor]||"#fff";
  renderTopCard(state.topCard);
  const myIndex=state.players.findIndex(p=>p.isMe);
  const orderedPlayers=myIndex<0?state.players:state.players.slice(myIndex+1).concat(state.players.slice(0,myIndex));
  const opponents=orderedPlayers.filter(p=>!p.isMe);
  // Seat opponents around the outside perimeter. The coordinates are in the stage,
  // while the felt/table remains inset so profiles and card fans never sit on it.
  const seatLayouts = {
    1:[[50,15]],
    2:[[34,15],[66,15]],
    3:[[11,48],[50,15],[89,48]],
    4:[[10,48],[32,15],[68,15],[90,48]],
    5:[[10,46],[30,15],[70,15],[90,46],[50,88]],
    6:[[10,43],[27,15],[50,15],[73,15],[90,43],[50,88]],
    7:[[9,42],[23,15],[50,15],[77,15],[91,42],[28,88],[72,88]],
    8:[[9,40],[20,15],[40,15],[60,15],[80,15],[91,40],[28,88],[72,88]],
    9:[[12,15],[31,15],[50,15],[69,15],[88,15],[9,48],[91,48],[30,88],[70,88]]
  };
  const seatPoints=seatLayouts[opponents.length]||seatLayouts[9];
  $("opponents").innerHTML=opponents.map((p,i)=>{
    const pt=seatPoints[i]||[50,7];
    const fan=Array.from({length:p.count},(_,n)=>`<span class="opponent-card-back" style="--card-i:${n};--card-n:${p.count}"></span>`).join("");
    return `<div class="opponent-seat" style="left:${pt[0]}%;top:${pt[1]}%"><div class="opponent-cards" aria-label="${p.count} hidden cards">${fan}</div><div class="opponent ${p.isTurn?"active":""}" data-player-id="${p.id}" role="button" tabindex="0" aria-label="${esc(p.name)}, ${p.count} cards; tap for reactions"><div class="avatar">${p.avatar}</div><strong>${esc(p.name)}</strong>${p.unoMissed?'<b class="forgot-uno">FORGOT UNO!</b>':''}${p.unoMissed?`<button class="catch-btn ${state.activeColor||"red"}" data-id="${p.id}">CATCH</button>`:""}<div class="chat-bubble hidden" data-bubble-for="${p.id}"></div></div></div>`;
  }).join("");
  document.querySelectorAll(".catch-btn").forEach(b=>b.onclick=e=>{e.stopPropagation();socket.emit("catchUno",{playerId:b.dataset.id})});
  document.querySelectorAll(".opponent").forEach(el=>{const open=()=>{reactionTargetId=el.dataset.playerId;const r=$("reactionMenu");const rect=el.getBoundingClientRect();r.style.left=Math.max(8,Math.min(window.innerWidth-220,rect.left+rect.width/2-105))+"px";r.style.top=Math.max(8,Math.min(window.innerHeight-180,rect.bottom+6))+"px";r.classList.remove("hidden")};el.onclick=e=>{if(e.target.closest(".catch-btn"))return;open()};el.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();open()}}});
  const stackStatus=$("stackStatus");
  if(state.pending){
    const target=state.players.find(p=>p.id===state.pending.targetId);
    stackStatus.textContent=`STACK PENALTY +${state.pending.amount} · ${target?target.name:"NEXT PLAYER"} TO RESPOND`;
    stackStatus.classList.remove("hidden");
  }else{stackStatus.classList.add("hidden");stackStatus.textContent="";}
  $("myAvatar").textContent=me?.avatar||"🐱";$("myName").textContent=me?.name||"Player";$("myCount").textContent=`${me?.count||0} cards · 🏆 ${me?.wins||0} wins`;$("myProfile").classList.toggle("active",!!me?.isTurn&&state.status==="playing");
  const isMyTurn=!!me?.isTurn && state.status==="playing" && !state.pending;
  const canRespondToStack=!!me?.isTurn && state.status==="playing" && !!state.pending && state.pending.targetId===me.id;
  $("unoBtn").disabled=!(state.status==="playing" && ((me?.count===2 && me?.isTurn) || (me?.count===1 && me?.unoMissed)));
  const hasDrawn=!!state.drawnCardId;
  $("drawBtn").disabled=!isMyTurn||hasDrawn;
  $("drawBtn").textContent=hasDrawn?"CARD DRAWN":"DRAW CARD";
  $("passBtn").disabled=!isMyTurn||!hasDrawn;
  const ownHand=Array.isArray(state.hand)?state.hand:[];
  $("hand").innerHTML=ownHand.map(c=>{const playable=state.pending?canStackClient(c,state.pending): (hasDrawn?(c.id===state.drawnCardId):canClientPlay(c));const cls=c.color==="wild"?"wild-face":c.color;return `<button class="card face hand-card ${cls} type-${c.type} ${playable?"playable":"dim"}" data-id="${c.id}" data-wild="${c.color==="wild"}"><span class="card-corner">${cardLabel(c)}</span><span class="card-main">${cardLabel(c)}</span><span class="card-emoji">${cardEmoji(c)}</span></button>`}).join("");
  document.querySelectorAll(".hand-card").forEach(b=>b.onclick=()=>{if(b.classList.contains("dim")||(!isMyTurn&&!canRespondToStack))return;const c=(Array.isArray(state.hand)?state.hand:[]).find(x=>x.id===b.dataset.id);if(c?.color==="wild"){openColourPicker(c.id)}else socket.emit("playCard",{cardId:c.id})});
  renderPending();
  renderScore();
  if(state.feed.length){const newest=state.feed[state.feed.length-1];if(newest.at>lastFeedAt){lastFeedAt=newest.at;if(/UNO|caught|SKIP|REVERSED|wins|TIME UP/i.test(newest.message))toast(newest.message)}}
}

let pendingWildCardId = null;
function openColourPicker(cardId){
  pendingWildCardId = cardId;
  $("colourPicker").classList.remove("hidden");
}
function closeColourPicker(){
  pendingWildCardId = null;
  $("colourPicker").classList.add("hidden");
}
document.querySelectorAll(".colour-choice").forEach(button=>{
  button.addEventListener("click",()=>{
    if(!pendingWildCardId)return;
    const chosenColor=button.dataset.color;
    const cardId=pendingWildCardId;
    closeColourPicker();
    socket.emit("playCard",{cardId,chosenColor});
  });
});
$("colourCancel").addEventListener("click",closeColourPicker);

function canStackClient(c,pending){return pending.stackKind==="+2" ? (c.type==="draw2"||c.type==="wild4") : c.type==="wild4"}
function canClientPlay(c){if(!state.topCard)return true;if(c.color==="wild")return true;return c.color===state.activeColor||(c.type==="number"&&state.topCard.type==="number"&&c.value===state.topCard.value)||(c.type!=="number"&&c.type===state.topCard.type)}
function cardLabel(c){
  if(!c) return "?";
  if(c.value==="skip" || c.type==="skip") return "⊘";
  if(c.value==="reverse" || c.type==="reverse") return "↻";
  if(c.value==="draw2" || c.type==="draw2") return "+2";
  if(c.value==="wild4" || c.type==="wild4") return "+4";
  return String(c.value ?? "?");
}
// Keep card rendering self-contained: a missing decorative helper must never
// abort render() and leave the player's hand blank.
function cardEmoji(c){
  const byType={skip:"🚫",reverse:"🔄",draw2:"➕",wild:"🌈",wild4:"💥"};
  if(byType[c?.type]) return byType[c.type];
  const byColor={red:"❤️",blue:"💧",green:"🍀",yellow:"⭐"};
  return byColor[c?.color] || "🃏";
}
function renderTopCard(c){const el=$("topCard");el.className=`card face ${!c||c.color==="wild"?"wild-face":c.color}`;el.textContent=c?cardLabel(c):"?"}
function renderPending(){const box=$("pendingActions");box.innerHTML="";if(!state.pending)return;const me=state.players.find(p=>p.isMe);if(!me?.isTurn)return;const add=(label,action)=>{const b=document.createElement("button");b.className="secondary";b.textContent=label;b.onclick=()=>socket.emit("resolvePending",{action});box.appendChild(b)};add(`DRAW ${state.pending.amount} & PASS`,"accept");if(state.pending.type==="wild4"&&state.pending.challengeable)add("CHALLENGE ORIGINAL +4","challenge");const stackText=state.pending.stackKind==="+2"?"Stack +2 or +4 if available":"Stack +4 if available";const hint=document.createElement("small");hint.textContent=stackText+" by selecting a card in your hand.";box.appendChild(hint)}
function renderScore(){
  const rows=state.scoreboard||state.players.map(p=>({id:p.id,name:p.name,avatar:p.avatar,wins:p.wins||0})).sort((a,b)=>b.wins-a.wins);
  const isHost=state.players.some(p=>p.isMe&&p.isHost);
  $("scoreboard").classList.remove("hidden");
  $("scoreboard").innerHTML=`<div class="wins-head"><strong>🏆 ROOM WINS</strong>${state.status==="finished"&&isHost&&state.players.length>=2?'<button id="rematchBtn" class="secondary rematch-btn">PLAY AGAIN</button>':''}</div><div class="wins-list">${rows.map((p,i)=>`<div class="win-row"><b>#${i+1}</b><span>${p.avatar} ${esc(p.name)}</span><strong>${p.wins||0} ${p.wins===1?"win":"wins"}</strong></div>`).join("")}</div>${state.status==="finished"?`<p class="round-result">${state.winner?`🏆 ${esc(state.winner.name)} won this round!`:"Round finished."}</p>`:""}`;
  const rematch=$("rematchBtn");if(rematch)rematch.onclick=()=>socket.emit("rematch");
}
function showChatBubble(payload){
  const selector=payload.playerId===state?.players.find(p=>p.isMe)?.id?"#myBubble":`.chat-bubble[data-bubble-for="${payload.playerId}"]`;
  const el=document.querySelector(selector);if(!el)return;
  el.textContent=payload.message;el.classList.remove("hidden");
  const old=bubbleTimers.get(payload.playerId);if(old)clearTimeout(old);
  bubbleTimers.set(payload.playerId,setTimeout(()=>{el.classList.add("hidden");bubbleTimers.delete(payload.playerId)},5000));
}
function profileFor(playerId){
  const me=state?.players.find(p=>p.isMe);
  return me?.id===playerId ? $("myProfile") : document.querySelector(`.opponent[data-player-id="${playerId}"]`);
}
function playReaction(payload){
  const source=profileFor(payload.senderId), target=profileFor(payload.targetId);
  const reaction=reactionChoices.find(r=>r.id===payload.reaction);
  if(!source||!target||!reaction)return;
  const a=source.getBoundingClientRect(), b=target.getBoundingClientRect();
  const sx=a.left+a.width/2, sy=a.top+a.height/2, tx=b.left+b.width/2, ty=b.top+b.height/2;
  const projectile=document.createElement("span");
  projectile.className=`reaction-projectile projectile-${payload.reaction}`;
  projectile.textContent=reaction.emoji;
  document.body.appendChild(projectile);
  projectile.animate([
    {left:`${sx}px`,top:`${sy}px`,transform:"translate(-50%,-50%) scale(.55) rotate(-20deg)"},
    {left:`${(sx+tx)/2}px`,top:`${(sy+ty)/2-35}px`,transform:"translate(-50%,-50%) scale(1.15) rotate(180deg)",offset:.55},
    {left:`${tx}px`,top:`${ty}px`,transform:"translate(-50%,-50%) scale(1.05) rotate(360deg)"}
  ],{duration:650,easing:"cubic-bezier(.2,.75,.25,1)"}).onfinish=()=>{
    projectile.remove();
    const impact=document.createElement("div");
    impact.className=`reaction-impact impact-${payload.reaction}`;
    impact.textContent=({egg:"🥚💥",mud:"🟤",snow:"❄️",pumpkin:"🎃💥",love:"💖",laugh:"😂",bomb:"💥",chicken:"🐔",tomato:"🍅",ghost:"👻",confetti:"🎉",crown:"👑",poop:"💩",shark:"🦈",water:"💦"})[payload.reaction]||reaction.emoji;
    target.appendChild(impact);
    setTimeout(()=>impact.remove(),2000);
  };
  if(payload.senderId===state?.players.find(p=>p.isMe)?.id)sound("good");
}

function toast(t){
  const el=$("toast"); el.textContent=t;
  el.classList.remove("colour-red","colour-yellow","colour-green","colour-blue");
  const colour=state?.activeColor;
  if(/caught|catch|forgot UNO/i.test(t) && ["red","yellow","green","blue"].includes(colour)) el.classList.add(`colour-${colour}`);
  $("toast").classList.remove("hidden");clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").classList.add("hidden"),2600)}
function fmt(ms){const s=Math.ceil(ms/1000);return `${String(Math.floor(s/60)).padStart(2,"0")}:${String(s%60).padStart(2,"0")}`}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
setInterval(()=>{if(state?.status==="playing"){const me=state.players.find(p=>p.isMe);if(state.matchEndsAt){$("matchClock").textContent=fmt(Math.max(0,state.matchEndsAt-Date.now()));}
  const ownTurn=!!me?.isTurn && state.status==="playing";$("turnTimer").classList.toggle("hidden",!ownTurn);
  $("turnTime").textContent=ownTurn&&state.turnDeadline?Math.max(0,Math.ceil((state.turnDeadline-Date.now())/1000)):"—";}},200);

function animateState(oldState,newState){
  if(!oldState||!newState||oldState.status!=="playing"||newState.status!=="playing")return;
  const oldTop=oldState.topCard?.id, newTop=newState.topCard?.id;
  if(newTop && newTop!==oldTop){
    const el=$("topCard"); el.classList.remove("card-arrive"); void el.offsetWidth; el.classList.add("card-arrive");
    const playedBy=newState.players.find(np=>{const op=oldState.players.find(x=>x.id===np.id);return op&&np.count<op.count;});
    const source=playedBy?.isMe?$("hand"):document.querySelector(`.opponent[data-player-id="${playedBy?.id}"]`);
    const from=source?.getBoundingClientRect(),to=el.getBoundingClientRect();
    const flying=document.createElement("div"); flying.className="flying-card"; flying.textContent=cardLabel(newState.topCard);
    flying.classList.add(newState.topCard.color==="wild"?"wild-face":newState.topCard.color);
    flying.style.position="fixed"; flying.style.left=`${(from?.left??window.innerWidth/2)+(from?.width??0)/2}px`; flying.style.top=`${(from?.top??window.innerHeight*.75)+(from?.height??0)/2}px`; flying.style.margin=0;
    document.body.appendChild(flying);
    const sx=(from?.left??window.innerWidth/2)+(from?.width??0)/2, sy=(from?.top??window.innerHeight*.75)+(from?.height??0)/2;
    const tx=to.left+to.width/2, ty=to.top+to.height/2;
    flying.animate([{left:`${sx}px`,top:`${sy}px`,transform:"translate(-50%,-50%) rotate(-16deg) scale(.82)",opacity:0},{left:`${(sx+tx)/2}px`,top:`${(sy+ty)/2-35}px`,transform:"translate(-50%,-50%) rotate(8deg) scale(1.05)",opacity:1,offset:.55},{left:`${tx}px`,top:`${ty}px`,transform:"translate(-50%,-50%) rotate(0) scale(.9)",opacity:0}],{duration:620,easing:"cubic-bezier(.2,.75,.25,1)"}).onfinish=()=>flying.remove();
  }
  for(const nextPlayer of newState.players){
    const oldPlayer=oldState.players.find(p=>p.id===nextPlayer.id);
    if(!oldPlayer || nextPlayer.count<=oldPlayer.count) continue;
    if(nextPlayer.isMe){
      const hand=$("hand"); hand.classList.remove("draw-arrive"); void hand.offsetWidth; hand.classList.add("draw-arrive");
    } else {
      const seat=document.querySelector(`.opponent[data-player-id="${nextPlayer.id}"]`);
      if(seat){seat.classList.remove("draw-highlight");void seat.offsetWidth;seat.classList.add("draw-highlight");}
    }
  }
}
