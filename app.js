// app.js — estado de juego, UI y flujo de rondas
import { Net } from './net.js';
import { Gauge } from './gauge.js';
import { snap5, VALUES5, scoreSingle, authorBonus, rid, uid, pad2 } from './utils.js';

/** ======== Estado global (cliente) ======== */
const state = {
  roomId: null,
  me: { id: uid(), nick: '', isHost: false },
  players: [],
  topic: { name: '', axis0: '', axis100: '' },
  round: 0,
  turnIndex: 0,
  phase: 'waiting', // waiting | hint | guess | reveal
  secret: null,
  hint: '',
  guesses: {}, // playerId -> value
  scores: {}, // playerId -> total points
  timer: { remainingMs: 0, handle: null },
  turnPlayerId: null,
};

/** ======== DOM ======== */
const el = {
  lobby: document.getElementById('lobby'),
  game: document.getElementById('game'),
  roomLabel: document.getElementById('roomLabel'),
  shareLink: document.getElementById('shareLink'),
  topicName: document.getElementById('topicName'),
  axis0: document.getElementById('axis0'),
  axis100: document.getElementById('axis100'),
  timer: document.getElementById('timer'),
  youNick: document.getElementById('youNick'),
  authorPanel: document.getElementById('authorPanel'),
  secretValue: document.getElementById('secretValue'),
  hintText: document.getElementById('hintText'),
  btnPublishHint: document.getElementById('btnPublishHint'),
  guessPanel: document.getElementById('guessPanel'),
  myGuessLabel: document.getElementById('myGuessLabel'),
  btnConfirmGuess: document.getElementById('btnConfirmGuess'),
  playersList: document.getElementById('playersList'),
  roundResults: document.getElementById('roundResults'),
  scoreTable: document.getElementById('scoreTable').querySelector('tbody'),

  // Lobby inputs
  createTopic: document.getElementById('createTopic'),
  createAxis0: document.getElementById('createAxis0'),
  createAxis100: document.getElementById('createAxis100'),
  createNick: document.getElementById('createNick'),
  btnCreate: document.getElementById('btnCreate'),

  joinRoomId: document.getElementById('joinRoomId'),
  joinNick: document.getElementById('joinNick'),
  btnJoin: document.getElementById('btnJoin'),

  gaugeMount: document.getElementById('gaugeMount'),
};

let gauge = null;

/** ======== Inicialización ======== */
// 1) Configura Ably (pon tu API KEY de desarrollo aquí)
const ABLY_KEY = 'jBXSfQ.ZhRBoA:QxNzJn8BhIcLimiIJtkHccqlxJM2axaQuSk2aP-NJIw';
if (ABLY_KEY === 'REEMPLAZA_CON_TU_API_KEY_ABLY'){
  console.warn('⚠️ Debes poner tu ABLY API KEY en app.js para probar el tiempo real.');
}

// 2) Wire UI lobby
el.btnCreate.addEventListener('click', async ()=>{
  const topic = (el.createTopic.value || '').trim();
  const axis0 = (el.createAxis0.value || '').trim() || '0';
  const axis100 = (el.createAxis100.value || '').trim() || '100';
  const nick = (el.createNick.value || '').trim() || 'Jugador';
  const roomId = rid();

  state.roomId = roomId;
  state.me.nick = nick;
  state.me.isHost = true;
  state.topic = { name: topic || 'Tema libre', axis0, axis100 };
  state.players = [{ id: state.me.id, nick: state.me.nick }];
  state.scores[state.me.id] = 0;

  Net.init(ABLY_KEY, state.me.id);
  await Net.joinRoom(roomId);
  await Net.enterPresence({ nick: state.me.nick });

  setupSubscriptions();
  enterGame();
  announceStart(); // host emite inicio
});

el.btnJoin.addEventListener('click', async ()=>{
  const roomId = (el.joinRoomId.value || '').trim();
  const nick = (el.joinNick.value || '').trim() || 'Jugador';

  if (!roomId) return alert('Ingresa un ID de sala');
  state.roomId = roomId;
  state.me.nick = nick;
  state.me.isHost = false;

  Net.init(ABLY_KEY, state.me.id);
  await Net.joinRoom(roomId);
  await Net.enterPresence({ nick: state.me.nick });
  setupSubscriptions();
  enterGame(); // esperamos al host para que anuncie start
});

function enterGame(){
  el.lobby.classList.add('hidden');
  el.game.classList.remove('hidden');
  el.roomLabel.classList.remove('hidden');
  el.roomLabel.textContent = Net.getRoomId();
  el.shareLink.classList.remove('hidden');
  const url = new URL(location.href);
  url.searchParams.set('room', Net.getRoomId());
  el.shareLink.href = url.toString();
  el.shareLink.textContent = 'Compartir sala';
  el.youNick.textContent = state.me.nick;

  // Montar gauge
  gauge = new Gauge(el.gaugeMount, {
    onChange: (v)=> el.myGuessLabel.textContent = (v ?? '—'),
    onConfirm: onConfirmGuessClick
  });
}

/** ======== Subscriptions ======== */
function setupSubscriptions(){
  // Presence (lista de jugadores)
  Net.onPresence(
    (msg)=>{
      // enter
      const { clientId, data } = msg;
      if (!state.players.find(p => p.id === clientId)){
        state.players.push({ id: clientId, nick: data?.nick || ('Jugador ' + clientId.slice(-3)) });
        state.scores[clientId] = state.scores[clientId] || 0;
        renderPlayers();
      }
    },
    (msg)=>{
      // leave
      const i = state.players.findIndex(p => p.id === msg.clientId);
      if (i>=0){ state.players.splice(i,1); renderPlayers(); }
    }
  );

  Net.on('game:start', payload => {
    // host envía topic, orden de jugadores, etc.
    state.topic = payload.topic;
    state.players = payload.players;
    state.players.forEach(p => state.scores[p.id] = state.scores[p.id] || 0);
    state.round = 1;
    state.turnIndex = payload.turnIndex ?? 0;
    renderTopic();
    renderPlayers();
  });

  Net.on('turn:start', payload => {
    state.phase = 'hint';
    state.turnPlayerId = payload.turnPlayerId;
    el.roundResults.textContent = '—';
    gauge.setMode('guess');
    // Solo autor verá el secreto local si es host-autor (ver announceTurn)
    renderAuthorGuessPanels();
    startTimer(payload.duration || 45);
  });

  Net.on('hint:publish', payload => {
    state.hint = payload.text;
    // Podrías renderizar en algún panel de chat/hints si lo agregas
  });

  Net.on('timer:tick', payload => {
    el.timer.textContent = pad2(payload.remaining);
  });

  Net.on('turn:reveal', payload => {
    state.phase = 'reveal';
    stopTimer();
    const { secret, guesses } = payload;
    // Mostrar pins
    const pins = guesses.map(g => ({
      nick: (state.players.find(p=>p.id===g.playerId)?.nick) || '¿?',
      value: g.value,
      color: '#b8c2ff'
    }));
    pins.push({ isSecret:true, value: secret });
    gauge.setMode('reveal');
    gauge.setRevealPins(pins);

    // Tabla simple de resultados
    const deltas = guesses.map(g => ({ playerId: g.playerId, guess: g.value, d: Math.abs(secret - g.value) }));
    deltas.sort((a,b) => a.d - b.d);
    const html = ['<table class="score-table"><thead><tr><th>Jugador</th><th>Guess</th><th>Δ</th><th>+pts</th></tr></thead><tbody>'];
    deltas.forEach(d => {
      const pts = scoreSingle(secret, d.guess);
      const nick = state.players.find(p=>p.id===d.playerId)?.nick || '¿?';
      html.push(`<tr><td>${nick}</td><td>${d.guess}</td><td>${d.d}</td><td>${pts}</td></tr>`);
    });
    html.push('</tbody></table>');
    el.roundResults.innerHTML = html.join('');
  });

  Net.on('game:scoreboard', payload => {
    state.scores = payload.scores;
    renderScores();
  });
}

/** ======== Host: anunciar inicio/turnos ======== */
function announceStart(){
  // Construir orden inicial (el host ya está en presence; esperar 500ms por otros que entren muy rápido)
  setTimeout(()=>{
    const players = [...state.players];
    // Inserta al host al inicio si no está
    if (!players.find(p => p.id === state.me.id)) players.unshift({ id: state.me.id, nick: state.me.nick });
    state.players = players;
    Net.emit('game:start', {
      topic: state.topic,
      players,
      turnIndex: 0
    });
    renderTopic();
    renderPlayers();
    // Iniciar primer turno
    announceTurn();
  }, 500);
}

function announceTurn(){
  const turnPlayer = state.players[state.turnIndex % state.players.length];
  state.turnPlayerId = turnPlayer.id;
  state.phase = 'hint';
  state.hint = '';
  state.guesses = {};

  // Generar secreto múltiplo de 5 SOLO en el host.
  state.secret = Math.floor(Math.random()*21)*5;

  // Si el autor está en este cliente (posible si el host y el autor son la misma persona en esta ronda o si el host simula UI local del autor),
  // mostramos el secreto en el panel del autor.
  renderAuthorGuessPanels();

  Net.emit('turn:start', { turnPlayerId: turnPlayer.id, duration: 45 });
  startTimer(45);
}

function endTurnAndReveal(){
  // Calcular resultados (host)
  const guessesArr = Object.entries(state.guesses).map(([playerId, value]) => ({ playerId, value }));
  Net.emit('turn:reveal', { secret: state.secret, guesses: guessesArr });

  // Puntuación
  const deltas = guessesArr.map(g => Math.abs(state.secret - g.value));
  const newScores = { ...state.scores };
  guessesArr.forEach(g => newScores[g.playerId] = (newScores[g.playerId] || 0) + scoreSingle(state.secret, g.value));
  // Bonus autor
  const best = Math.min(...deltas);
  const authorId = state.turnPlayerId;
  if (isFinite(best)){
    if (best === 0) newScores[authorId] = (newScores[authorId] || 0) + 3;
    else if (best === 5) newScores[authorId] = (newScores[authorId] || 0) + 2;
  }
  state.scores = newScores;
  Net.emit('game:scoreboard', { scores: newScores });
  renderScores();

  // Siguiente turno
  state.turnIndex = (state.turnIndex + 1) % state.players.length;
  // Pequeña pausa y arrancamos otro turno
  setTimeout(()=> announceTurn(), 3500);
}

/** ======== UI: panels y renders ======== */
function renderTopic(){
  el.topicName.textContent = state.topic.name || 'Tema libre';
  el.axis0.textContent = state.topic.axis0 || '0';
  el.axis100.textContent = state.topic.axis100 || '100';
}

function renderPlayers(){
  el.playersList.innerHTML = state.players.map(p => {
    const isTurn = (p.id === state.turnPlayerId);
    return `<li><span>${p.nick}${isTurn ? ' 🖊️' : ''}</span><span class="status-dot"></span></li>`;
  }).join('');
}

function renderScores(){
  const rows = state.players.map(p => {
    const sc = state.scores[p.id] || 0;
    return `<tr><td>${p.nick}</td><td>${sc}</td></tr>`;
  }).join('');
  el.scoreTable.innerHTML = rows;
}

function renderAuthorGuessPanels(){
  const amAuthor = (state.turnPlayerId === state.me.id);
  // Autor panel visible solo al autor
  el.authorPanel.classList.toggle('hidden', !amAuthor);
  el.secretValue.textContent = amAuthor ? state.secret : '—';
  // Guess panel visible a NO autores durante fase guess (luego de publicar hint)
  el.guessPanel.classList.add('hidden');
  gauge.setMode('guess');
  gauge.setValue(null);
  el.myGuessLabel.textContent = '—';
}

/** ======== Timer (host emite) ======== */
function startTimer(seconds){
  stopTimer();
  let remaining = seconds;
  // mostrar inicial a todos
  Net.emit('timer:tick', { remaining });
  el.timer.textContent = pad2(remaining);
  state.timer.handle = setInterval(()=>{
    remaining--;
    if (remaining < 0){
      stopTimer();
      if (state.me.isHost) endTurnAndReveal();
      return;
    }
    Net.emit('timer:tick', { remaining });
  }, 1000);
}

function stopTimer(){
  if (state.timer.handle){
    clearInterval(state.timer.handle);
    state.timer.handle = null;
  }
}

/** ======== Autor: publicar pista ======== */
el.btnPublishHint.addEventListener('click', ()=>{
  const txt = (el.hintText.value || '').trim();
  if (!txt) return;
  // alerta simple contra números en la pista
  if (/[0-9]{1,3}/.test(txt)){
    if (!confirm('La pista incluye números. ¿Publicar igualmente?')) return;
  }
  Net.emit('hint:publish', { text: txt, authorId: state.me.id });
  // Al publicar la pista, abrimos fase guess (no estrictamente necesario emitir un evento extra)
  // El host se apoya en el timer; los jugadores verán el gauge listo para confirmar.
  el.guessPanel.classList.remove('hidden');
});

/** ======== Jugador: confirmar guess ======== */
function onConfirmGuessClick(){
  if (state.turnPlayerId === state.me.id) return; // autor no adivina
  const v = gauge.value;
  if (v == null) return alert('Selecciona un valor en el gauge.');
  Net.emit('guess:submit', { playerId: state.me.id, value: v });
  el.btnConfirmGuess.disabled = true;
}

el.btnConfirmGuess.addEventListener('click', onConfirmGuessClick);

// Recibir guesses (host acumula)
Net?.on && Net.on('guess:submit', payload => {
  if (!state.me.isHost) return;
  const { playerId, value } = payload || {};
  if (!VALUES5.includes(value)) return; // validar
  if (playerId === state.turnPlayerId) return; // autor no puede
  // guardar si no existía
  if (!(playerId in state.guesses)){
    state.guesses[playerId] = value;
    // Si todos (no-autor) ya respondieron, reveal antes
    const others = state.players.filter(p => p.id !== state.turnPlayerId);
    if (others.length > 0 && Object.keys(state.guesses).length >= others.length){
      stopTimer();
      endTurnAndReveal();
    }
  }
});

/** ======== URL param room auto-join (comodidad) ======== */
(function autoJoinByQuery(){
  const url = new URL(location.href);
  const roomQ = url.searchParams.get('room');
  if (roomQ){
    // Mostrar lobby join prellenado
    el.joinRoomId.value = roomQ;
  }
})();
