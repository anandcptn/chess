import { Chess } from 'chess.js';

/* ==================================================
   PIECE UNICODE MAP
   ================================================== */
const PIECES = {
  wK:'♔', wQ:'♕', wR:'♖', wB:'♗', wN:'♘', wP:'♙',
  bK:'♚', bQ:'♛', bR:'♜', bB:'♝', bN:'♞', bP:'♟'
};
const PIECE_FULL = { q:'Queen', r:'Rook', b:'Bishop', n:'Knight' };
const DIFF_NAMES = ['','Beginner','Casual','Intermediate','Club Player','Advanced','Expert','Candidate Master','Master'];
const DIFF_DEPTHS = [0,1,3,5,7,9,11,14,18];
const DIFF_SKILLS = [0,0,3,6,9,12,15,18,20];

/* ==================================================
   UTIL
   ================================================== */
function showToast(msg, duration=2000) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.add('hidden'), duration);
}
window.showToast = showToast;

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => { s.classList.remove('active'); s.classList.add('hidden'); });
  const s = document.getElementById(id);
  s.classList.remove('hidden');
  s.classList.add('active');
}

function showModal(id) { document.getElementById(id).classList.remove('hidden'); }
function hideModal(id) { document.getElementById(id).classList.add('hidden'); }
function show(id) { document.getElementById(id).classList.remove('hidden'); }
function hide(id) { document.getElementById(id).classList.add('hidden'); }

/* ==================================================
   AUTH — localStorage
   ================================================== */
const Auth = {
  getUsers() { return JSON.parse(localStorage.getItem('cm_users') || '{}'); },
  saveUsers(u) { localStorage.setItem('cm_users', JSON.stringify(u)); },
  current() { return JSON.parse(localStorage.getItem('cm_current') || 'null'); },
  login(username, password) {
    const users = this.getUsers();
    if (!users[username]) return { ok: false, msg: 'Username not found.' };
    if (users[username].password !== btoa(password)) return { ok: false, msg: 'Wrong password.' };
    localStorage.setItem('cm_current', JSON.stringify({ username, stats: users[username].stats }));
    return { ok: true };
  },
  register(username, password) {
    if (username.length < 3) return { ok: false, msg: 'Username must be at least 3 characters.' };
    if (password.length < 4) return { ok: false, msg: 'Password must be at least 4 characters.' };
    const users = this.getUsers();
    if (users[username]) return { ok: false, msg: 'Username already taken.' };
    users[username] = { password: btoa(password), stats: { games: 0, wins: 0, losses: 0, draws: 0 }, games: [] };
    this.saveUsers(users);
    localStorage.setItem('cm_current', JSON.stringify({ username, stats: users[username].stats }));
    return { ok: true };
  },
  logout() { localStorage.removeItem('cm_current'); },
  updateStats(result) {
    const cur = this.current(); if (!cur) return;
    const users = this.getUsers(); const u = users[cur.username]; if (!u) return;
    u.stats.games++; u.stats[result]++;
    this.saveUsers(users);
    localStorage.setItem('cm_current', JSON.stringify({ username: cur.username, stats: u.stats }));
  },
  saveGame(game) {
    const cur = this.current(); if (!cur) return;
    const users = this.getUsers(); const u = users[cur.username]; if (!u) return;
    if (!u.games) u.games = [];
    u.games.unshift(game);
    if (u.games.length > 20) u.games = u.games.slice(0, 20);
    this.saveUsers(users);
  },
  getGames() {
    const cur = this.current(); if (!cur) return [];
    const users = this.getUsers(); const u = users[cur.username];
    return u ? (u.games || []) : [];
  }
};

/* ==================================================
   STOCKFISH ENGINE
   ================================================== */
class StockfishEngine {
  constructor() {
    this.ready = false;
    this.worker = null;
    this.resolvers = [];
    this._init();
  }
  _init() {
    try {
      const sfUrl = new URL('stockfish.js', location.origin + import.meta.env.BASE_URL).href;
      const blob = new Blob([`importScripts('${sfUrl}')`], { type: 'application/javascript' });
      this.worker = new Worker(URL.createObjectURL(blob));
      this.worker.onmessage = (e) => this._onMsg(e.data);
      this.worker.onerror = (e) => console.warn('Stockfish error', e);
      this.worker.postMessage('uci');
    } catch(e) {
      console.warn('Stockfish unavailable:', e);
    }
  }
  _onMsg(data) {
    if (data === 'uciok') { this.ready = true; this.worker.postMessage('isready'); }
    for (const r of this.resolvers) { if (r.check(data)) { r.resolve(data); this.resolvers = this.resolvers.filter(x => x !== r); } }
  }
  _send(cmd) { if (this.worker) this.worker.postMessage(cmd); }
  setLevel(level) {
    this._send('setoption name Skill Level value ' + DIFF_SKILLS[level]);
  }
  async getBestMove(fen, depth=10) {
    return new Promise((resolve) => {
      if (!this.worker) { resolve(null); return; }
      this.resolvers.push({ check: d => d.startsWith('bestmove'), resolve: d => resolve(d.split(' ')[1]) });
      this._send('position fen ' + fen);
      this._send('go depth ' + depth);
    });
  }
  async evaluate(fen) {
    return new Promise((resolve) => {
      if (!this.worker) { resolve(0); return; }
      let lastScore = 0;
      const infoResolver = { 
        check: d => d.startsWith('bestmove'), 
        resolve: () => resolve(lastScore) 
      };
      const scoreHandler = (e) => {
        const d = e.data || '';
        if (d.includes(' score cp ')) {
          const m = d.match(/score cp (-?\d+)/);
          if (m) lastScore = parseInt(m[1]) / 100;
        } else if (d.includes(' score mate ')) {
          const m = d.match(/score mate (-?\d+)/);
          if (m) lastScore = parseInt(m[1]) > 0 ? 99 : -99;
        }
      };
      this.worker.addEventListener('message', scoreHandler);
      this.resolvers.push({ 
        check: d => d.startsWith('bestmove'), 
        resolve: d => { this.worker.removeEventListener('message', scoreHandler); resolve(lastScore); }
      });
      this._send('position fen ' + fen);
      this._send('go depth 12');
    });
  }
  stop() { this._send('stop'); }
}

let engine = null;
function getEngine() {
  if (!engine) engine = new StockfishEngine();
  return engine;
}

/* ==================================================
   BOARD RENDERER
   ================================================== */
class Board {
  constructor(containerId, { onMove, onPromotion } = {}) {
    this.container = document.getElementById(containerId);
    this.chess = new Chess();
    this.flipped = false;
    this.selected = null;
    this.legalSquares = [];
    this.lastMove = null;
    this.onMove = onMove || (() => {});
    this.onPromotion = onPromotion || null;
    this.interactive = true;
    this.container.addEventListener('click', (e) => this._handleClick(e));
  }
  _squareAt(index) {
    const files = 'abcdefgh';
    const col = this.flipped ? 7 - (index % 8) : index % 8;
    const row = this.flipped ? index >> 3 : 7 - (index >> 3);
    return files[col] + (row + 1);
  }
  _indexOfSquare(sq) {
    const files = 'abcdefgh';
    const col = files.indexOf(sq[0]);
    const row = parseInt(sq[1]) - 1;
    const visualCol = this.flipped ? 7 - col : col;
    const visualRow = this.flipped ? row : 7 - row;
    return visualRow * 8 + visualCol;
  }
  render() {
    this.container.innerHTML = '';
    for (let i = 0; i < 64; i++) {
      const sq = this._squareAt(i);
      const col = i % 8; const row = Math.floor(i / 8);
      const isLight = (col + row) % 2 === 0;
      const div = document.createElement('div');
      div.className = 'sq ' + (isLight ? 'light' : 'dark');
      div.dataset.sq = sq;
      const piece = this.chess.get(sq);
      if (piece) {
        const span = document.createElement('span');
        span.className = 'piece ' + (piece.color === 'w' ? 'white' : 'black');
        span.textContent = PIECES[(piece.color === 'w' ? 'w' : 'b') + piece.type.toUpperCase()];
        div.appendChild(span);
        div.classList.add('has-piece');
      }
      this.container.appendChild(div);
    }
    this._applyHighlights();
    this._updateCoords();
  }
  _applyHighlights() {
    // Clear
    this.container.querySelectorAll('.sq').forEach(el => {
      el.classList.remove('sq-selected','sq-highlight','sq-last-from','sq-last-to','sq-check','sq-best-from','sq-best-to');
    });
    // Last move
    if (this.lastMove) {
      const fi = this._indexOfSquare(this.lastMove.from);
      const ti = this._indexOfSquare(this.lastMove.to);
      const fEl = this.container.children[fi]; const tEl = this.container.children[ti];
      if (fEl) fEl.classList.add('sq-last-from');
      if (tEl) tEl.classList.add('sq-last-to');
    }
    // Selected
    if (this.selected) {
      const si = this._indexOfSquare(this.selected);
      const sEl = this.container.children[si];
      if (sEl) sEl.classList.add('sq-selected');
    }
    // Legal moves
    for (const sq of this.legalSquares) {
      const idx = this._indexOfSquare(sq);
      const el = this.container.children[idx];
      if (el) el.classList.add('sq-highlight');
    }
    // Check
    const isCheck = this.chess.isCheck();
    if (isCheck) {
      const turn = this.chess.turn();
      const board = this.chess.board();
      for (const row of board) for (const cell of row) {
        if (cell && cell.type === 'k' && cell.color === turn) {
          const sq = cell.square;
          const idx = this._indexOfSquare(sq);
          const el = this.container.children[idx];
          if (el) el.classList.add('sq-check');
        }
      }
    }
  }
  _handleClick(e) {
    if (!this.interactive) return;
    const sqEl = e.target.closest('[data-sq]');
    if (!sqEl) return;
    const sq = sqEl.dataset.sq;
    this._clickSquare(sq);
  }
  _clickSquare(sq) {
    const piece = this.chess.get(sq);
    const turn = this.chess.turn();
    if (this.selected) {
      if (sq === this.selected) { this.selected = null; this.legalSquares = []; this._applyHighlights(); return; }
      if (this.legalSquares.includes(sq)) { this._tryMove(this.selected, sq); return; }
      if (piece && piece.color === turn) { this.selected = sq; this.legalSquares = this._getLegalSquares(sq); this._applyHighlights(); return; }
      this.selected = null; this.legalSquares = []; this._applyHighlights();
    } else {
      if (piece && piece.color === turn) { this.selected = sq; this.legalSquares = this._getLegalSquares(sq); this._applyHighlights(); }
    }
  }
  _getLegalSquares(sq) {
    return this.chess.moves({ square: sq, verbose: true }).map(m => m.to);
  }
  _tryMove(from, to) {
    const piece = this.chess.get(from);
    const isPromotion = piece && piece.type === 'p' && ((piece.color === 'w' && to[1] === '8') || (piece.color === 'b' && to[1] === '1'));
    if (isPromotion) {
      this._showPromotion(piece.color, (promo) => this._executeMove(from, to, promo));
    } else {
      this._executeMove(from, to);
    }
  }
  _showPromotion(color, callback) {
    const grid = document.getElementById('promote-grid');
    grid.innerHTML = '';
    const pieces = ['q','r','b','n'];
    for (const p of pieces) {
      const btn = document.createElement('div');
      btn.className = 'promote-piece';
      btn.textContent = PIECES[(color === 'w' ? 'w' : 'b') + p.toUpperCase()];
      btn.title = PIECE_FULL[p];
      btn.onclick = () => { hideModal('modal-promote'); callback(p); };
      grid.appendChild(btn);
    }
    showModal('modal-promote');
  }
  _executeMove(from, to, promotion = 'q') {
    const move = this.chess.move({ from, to, promotion });
    if (!move) return;
    this.selected = null; this.legalSquares = [];
    this.lastMove = { from, to };
    this.render();
    this.onMove(move);
  }
  loadFen(fen) { try { this.chess.load(fen); this.render(); } catch(e) {} }
  setPosition(chess) { this.chess = chess; this.render(); }
  flip() { this.flipped = !this.flipped; this.render(); }
  highlightBest(from, to) {
    const fi = this._indexOfSquare(from), ti = this._indexOfSquare(to);
    const fEl = this.container.children[fi], tEl = this.container.children[ti];
    if (fEl) fEl.classList.add('sq-best-from');
    if (tEl) tEl.classList.add('sq-best-to');
  }
  _updateCoords() {
    const ranks = this.flipped ? ['1','2','3','4','5','6','7','8'] : ['8','7','6','5','4','3','2','1'];
    const files = this.flipped ? ['h','g','f','e','d','c','b','a'] : ['a','b','c','d','e','f','g','h'];
    // Update rank labels
    const rlId = this.container.id === 'chess-board' ? 'rank-labels' : 'a-rank-labels';
    const flId = this.container.id === 'chess-board' ? 'file-labels' : 'a-file-labels';
    const rl = document.getElementById(rlId); if (rl) { rl.innerHTML = ranks.map(r => `<span>${r}</span>`).join(''); }
    const fl = document.getElementById(flId); if (fl) { fl.innerHTML = files.map(f => `<span>${f}</span>`).join(''); }
  }
}

/* ==================================================
   EVALUATION BAR
   ================================================== */
function updateEvalBar(fillId, scoreId, score) {
  // score: positive = white winning, negative = black winning
  // clamped to [-10, 10], 50% = equal
  const clamped = Math.max(-10, Math.min(10, score));
  const pct = 50 + (clamped / 10) * 50; // 0-100 where 100 = white winning
  const fillEl = document.getElementById(fillId);
  const scoreEl = document.getElementById(scoreId);
  if (fillEl) fillEl.style.height = pct + '%';
  if (scoreEl) {
    if (Math.abs(score) >= 90) scoreEl.textContent = score > 0 ? 'M' : '-M';
    else scoreEl.textContent = (score >= 0 ? '+' : '') + score.toFixed(1);
  }
  // Set eval bar height for proper sizing
  const evalBar = fillEl?.parentElement;
  if (evalBar) evalBar.style.height = 'var(--board-full-height, 480px)';
}

/* ==================================================
   MOVE QUALITY CLASSIFIER
   ================================================== */
function classifyMove(prevScore, newScore, color) {
  // newScore is from white's perspective, so for black we invert
  const delta = color === 'w' ? (newScore - prevScore) : (prevScore - newScore);
  if (delta >= 3) return 'brilliant';
  if (delta >= 0.3) return 'best';
  if (delta >= -0.3) return 'good';
  if (delta >= -0.8) return 'inaccuracy';
  if (delta >= -1.5) return 'mistake';
  return 'blunder';
}

const QUALITY_ICON = { brilliant:'!!', best:'✓', good:'', inaccuracy:'?!', mistake:'?', blunder:'??' };
const QUALITY_CLASS = { brilliant:'qi-brilliant', best:'qi-best', good:'qi-good', inaccuracy:'qi-inaccuracy', mistake:'qi-mistake', blunder:'qi-blunder' };

function calcAccuracy(qualities) {
  if (!qualities.length) return 100;
  const weights = { brilliant:100, best:100, good:90, inaccuracy:65, mistake:35, blunder:5 };
  const total = qualities.reduce((s, q) => s + (weights[q]||80), 0);
  return Math.round(total / qualities.length);
}

/* ==================================================
   GAME STATE
   ================================================== */
let gameMode = null; // 'bot' | 'p2p'
let playerColor = 'w';
let difficulty = 3;
let mainBoard = null;
let botThinking = false;
let p2pConn = null;
let p2pPeer = null;
let savedGameMoves = [];
let savedGameFens = [];

/* ==================================================
   BOT GAME
   ================================================== */
async function botMove() {
  if (botThinking) return;
  botThinking = true;
  const eng = getEngine();
  eng.setLevel(difficulty);
  document.getElementById('game-status-badge').textContent = 'Thinking...';
  const fen = mainBoard.chess.fen();
  try {
    const bm = await eng.getBestMove(fen, DIFF_DEPTHS[difficulty]);
    if (bm && bm !== '(none)' && !mainBoard.chess.isGameOver()) {
      const from = bm.slice(0, 2), to = bm.slice(2, 4), promo = bm[4] || 'q';
      const move = mainBoard.chess.move({ from, to, promotion: promo });
      if (move) {
        savedGameMoves.push(move.san);
        savedGameFens.push(mainBoard.chess.fen());
        mainBoard.lastMove = { from, to };
        mainBoard.render();
        updateMoveList();
        checkGameOver();
        if (!mainBoard.chess.isGameOver()) {
          document.getElementById('game-status-badge').textContent = 'Playing';
          updateEvalAsync();
        }
      }
    }
  } catch(e) { console.warn('Bot move error', e); }
  botThinking = false;
}

async function updateEvalAsync() {
  try {
    const eng = getEngine();
    const score = await eng.evaluate(mainBoard.chess.fen());
    updateEvalBar('eval-fill', 'eval-score', score);
  } catch(e) {}
}

function updateMoveList() {
  const list = document.getElementById('move-list');
  const history = mainBoard.chess.history({ verbose: true });
  list.innerHTML = '';
  for (let i = 0; i < history.length; i += 2) {
    const row = document.createElement('div'); row.className = 'move-row';
    const num = document.createElement('span'); num.className = 'move-num'; num.textContent = (i/2+1)+'.';
    const w = document.createElement('span'); w.className = 'move-san'; w.textContent = history[i].san; w.dataset.idx = i;
    row.appendChild(num); row.appendChild(w);
    if (history[i+1]) { const b = document.createElement('span'); b.className = 'move-san'; b.textContent = history[i+1].san; b.dataset.idx = i+1; row.appendChild(b); }
    list.appendChild(row);
  }
  document.getElementById('move-counter').textContent = history.length;
  list.scrollTop = list.scrollHeight;
}

function checkGameOver() {
  const chess = mainBoard.chess;
  if (!chess.isGameOver()) { mainBoard.interactive = true; return false; }
  mainBoard.interactive = false;
  let title = '', sub = '';
  if (chess.isCheckmate()) {
    const winner = chess.turn() === 'w' ? 'Black' : 'White';
    const playerWon = (winner === 'White' && playerColor === 'w') || (winner === 'Black' && playerColor === 'b');
    title = playerWon ? 'You Win!' : 'You Lose';
    sub = 'Checkmate';
    const stat = playerWon ? 'wins' : 'losses';
    Auth.updateStats(stat);
  } else if (chess.isDraw()) {
    title = 'Draw';
    sub = chess.isStalemate() ? 'Stalemate' : chess.isThreefoldRepetition() ? 'Threefold Repetition' : chess.isInsufficientMaterial() ? 'Insufficient Material' : 'Fifty-Move Rule';
    Auth.updateStats('draws');
  }
  document.getElementById('result-title').textContent = title;
  document.getElementById('result-sub').textContent = sub;
  show('result-banner');
  document.getElementById('game-status-badge').textContent = title;
  // Save game
  const history = chess.history({ verbose: true });
  const opponent = gameMode === 'bot' ? 'Stockfish L'+difficulty : (p2pConn ? 'Friend' : 'Unknown');
  const result = title.includes('Win') ? 'wins' : title.includes('Lose') ? 'losses' : 'draws';
  Auth.saveGame({ date: Date.now(), opponent, result, moves: history.map(m=>m.san), fens: savedGameFens, mode: gameMode });
  return true;
}

/* ==================================================
   P2P
   ================================================== */
function setupP2P(isHost, opponentName) {
  show('p2p-info');
  document.getElementById('p2p-status').textContent = 'Connected to ' + opponentName;
}

function sendP2PMove(move) {
  if (p2pConn) p2pConn.send({ type: 'move', from: move.from, to: move.to, promotion: move.promotion || 'q', san: move.san });
}

function receiveP2PMove(data) {
  if (data.type === 'move') {
    const m = mainBoard.chess.move({ from: data.from, to: data.to, promotion: data.promotion || 'q' });
    if (m) {
      savedGameMoves.push(m.san);
      savedGameFens.push(mainBoard.chess.fen());
      mainBoard.lastMove = { from: data.from, to: data.to };
      mainBoard.render();
      updateMoveList();
      mainBoard.interactive = true;
      if (!checkGameOver()) { document.getElementById('game-status-badge').textContent = 'Your Turn'; updateEvalAsync(); }
    }
  } else if (data.type === 'resign') {
    document.getElementById('result-title').textContent = 'You Win!';
    document.getElementById('result-sub').textContent = 'Opponent resigned';
    show('result-banner');
    Auth.updateStats('wins');
  }
}

/* ==================================================
   START GAME
   ================================================== */
function startGame(mode, color, opts={}) {
  gameMode = mode;
  playerColor = color;
  savedGameMoves = []; savedGameFens = [];
  const chess = new Chess();
  savedGameFens.push(chess.fen());
  // Init board
  if (!mainBoard) {
    mainBoard = new Board('chess-board', {
      onMove: (move) => {
        savedGameMoves.push(move.san);
        savedGameFens.push(mainBoard.chess.fen());
        updateMoveList();
        if (!checkGameOver()) {
          document.getElementById('game-status-badge').textContent = mode === 'bot' ? 'Thinking...' : 'Opponent\'s Turn';
          updateEvalAsync();
          if (mode === 'bot') {
            mainBoard.interactive = false;
            setTimeout(() => botMove(), 300);
          } else if (mode === 'p2p') {
            mainBoard.interactive = false;
            sendP2PMove(move);
          }
        }
      }
    });
  } else {
    mainBoard.chess = chess;
    mainBoard.selected = null; mainBoard.legalSquares = [];
    mainBoard.lastMove = null;
  }
  mainBoard.flipped = color === 'b';
  mainBoard.interactive = color === 'w';
  mainBoard.render();
  updateMoveList();
  updateEvalBar('eval-fill', 'eval-score', 0);
  const cur = Auth.current();
  document.getElementById('player-name').textContent = cur ? cur.username : 'You';
  document.getElementById('player-side').textContent = color === 'w' ? 'White' : 'Black';
  document.getElementById('opponent-name').textContent = opts.opponentName || (mode === 'bot' ? 'Stockfish L'+difficulty : 'Opponent');
  document.getElementById('opponent-side').textContent = color === 'w' ? 'Black' : 'White';
  document.getElementById('game-mode-label').textContent = mode === 'bot' ? 'vs Computer' : 'vs Friend';
  hide('result-banner'); hide('p2p-info');
  document.getElementById('game-status-badge').textContent = color === 'w' ? 'Your Turn' : 'Waiting...';
  showScreen('screen-game');
  // Size eval bar
  setTimeout(() => {
    const boardEl = document.getElementById('chess-board');
    if (boardEl) {
      const h = boardEl.offsetHeight;
      document.querySelectorAll('.eval-bar').forEach(el => el.style.height = h + 'px');
    }
  }, 100);
  // If playing black vs bot, make bot move first
  if (mode === 'bot' && color === 'b') { mainBoard.interactive = false; setTimeout(() => botMove(), 500); }
}

/* ==================================================
   ANALYSIS ENGINE
   ================================================== */
let analysisMoves = [];
let analysisFens = [];
let analysisIdx = 0;
let analysisChess = null;
let analysisBoard = null;
let analysisScores = [];
let analysisQualities = [];

async function startAnalysis(moves, fens) {
  analysisMoves = moves || [];
  analysisFens = fens || [];
  analysisIdx = 0;
  showScreen('screen-analysis');
  document.getElementById('white-accuracy').textContent = '--%';
  document.getElementById('black-accuracy').textContent = '--%';
  document.getElementById('analysis-summary').innerHTML = '<div class="summary-loading">&#128260; Analyzing game...</div>';
  document.getElementById('an-move-list').innerHTML = '';
  // Init analysis board
  analysisChess = new Chess();
  if (!analysisBoard) {
    analysisBoard = new Board('analysis-board', { onMove: () => {} });
    analysisBoard.interactive = false;
  }
  analysisBoard.chess = new Chess();
  analysisBoard.lastMove = null;
  analysisBoard.flipped = false;
  analysisBoard.render();
  if (!analysisFens.length || !analysisMoves.length) {
    document.getElementById('analysis-summary').innerHTML = '<div class="summary-loading">No moves to analyze.</div>';
    return;
  }
  // Analyze all positions
  const eng = getEngine();
  analysisScores = [];
  analysisQualities = [];
  const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  analysisScores.push(await eng.evaluate(startFen));
  for (let i = 0; i < analysisFens.length; i++) {
    const score = await eng.evaluate(analysisFens[i]);
    analysisScores.push(score);
  }
  // Classify each move
  for (let i = 0; i < analysisMoves.length; i++) {
    const color = i % 2 === 0 ? 'w' : 'b';
    const q = classifyMove(analysisScores[i], analysisScores[i+1], color);
    analysisQualities.push(q);
  }
  // Render move list
  const listEl = document.getElementById('an-move-list'); listEl.innerHTML = '';
  for (let i = 0; i < analysisMoves.length; i += 2) {
    const row = document.createElement('div'); row.className = 'move-row';
    const num = document.createElement('span'); num.className = 'move-num'; num.textContent = (i/2+1)+'.';
    row.appendChild(num);
    const wq = analysisQualities[i]; const wm = analysisMoves[i];
    const wb = document.createElement('span'); wb.className = 'move-san quality-'+wq; wb.dataset.idx = i;
    wb.innerHTML = wm + (QUALITY_ICON[wq] ? ` <span class="qicon ${QUALITY_CLASS[wq]}">${QUALITY_ICON[wq]}</span>` : '');
    wb.onclick = () => gotoAnalysisMove(i+1);
    row.appendChild(wb);
    if (analysisMoves[i+1]) {
      const bq = analysisQualities[i+1]; const bm = analysisMoves[i+1];
      const bb = document.createElement('span'); bb.className = 'move-san quality-'+bq; bb.dataset.idx = i+1;
      bb.innerHTML = bm + (QUALITY_ICON[bq] ? ` <span class="qicon ${QUALITY_CLASS[bq]}">${QUALITY_ICON[bq]}</span>` : '');
      bb.onclick = () => gotoAnalysisMove(i+2);
      row.appendChild(bb);
    }
    listEl.appendChild(row);
  }
  // Summary
  const wQualities = analysisQualities.filter((_,i)=>i%2===0);
  const bQualities = analysisQualities.filter((_,i)=>i%2===1);
  const wAcc = calcAccuracy(wQualities); const bAcc = calcAccuracy(bQualities);
  document.getElementById('white-accuracy').textContent = wAcc+'%';
  document.getElementById('black-accuracy').textContent = bAcc+'%';
  const counts = (qs) => {
    const c = {brilliant:0,best:0,good:0,inaccuracy:0,mistake:0,blunder:0};
    qs.forEach(q => { if(c[q]!==undefined) c[q]++; }); return c;
  };
  const wc = counts(wQualities); const bc = counts(bQualities);
  const qualityRows = (c) => Object.entries(c).filter(([_,v])=>v>0).map(([k,v])=>
    `<div class="qc-row"><span class="qc-label"><span class="qc-dot dot-${k}"></span>${k}</span><span class="qc-count">${v}</span></div>`
  ).join('');
  document.getElementById('analysis-summary').innerHTML = `
    <div class="summary-row">
      <div class="summary-player"><span class="summary-player-name">White</span><span class="summary-accuracy">${wAcc}%</span><div class="quality-counts">${qualityRows(wc)}</div></div>
      <div class="summary-divider"></div>
      <div class="summary-player"><span class="summary-player-name">Black</span><span class="summary-accuracy">${bAcc}%</span><div class="quality-counts">${qualityRows(bc)}</div></div>
    </div>`;
  gotoAnalysisMove(0);
}

function gotoAnalysisMove(idx) {
  if (idx < 0) idx = 0;
  if (idx > analysisMoves.length) idx = analysisMoves.length;
  analysisIdx = idx;
  const chess = new Chess();
  for (let i = 0; i < idx; i++) {
    try { chess.move(analysisMoves[i]); } catch(e) {}
  }
  analysisBoard.chess = chess;
  if (idx > 0) {
    const hist = chess.history({ verbose: true });
    const last = hist[hist.length-1];
    if (last) analysisBoard.lastMove = { from: last.from, to: last.to };
  } else { analysisBoard.lastMove = null; }
  analysisBoard.render();
  // Eval bar
  const score = analysisScores[idx] || 0;
  updateEvalBar('a-eval-fill', 'a-eval-score', score);
  // Show best move
  getBestMoveForDisplay();
  // Highlight active move in list
  document.querySelectorAll('#an-move-list .move-san').forEach(el => {
    el.classList.toggle('active', parseInt(el.dataset.idx) === idx-1);
  });
  // Resize eval bar
  setTimeout(() => {
    const boardEl = document.getElementById('analysis-board');
    if (boardEl) {
      const h = boardEl.offsetHeight;
      document.querySelectorAll('.eval-bar').forEach(el => el.style.height = h+'px');
    }
  }, 50);
}

async function getBestMoveForDisplay() {
  const fen = analysisBoard.chess.fen();
  const eng = getEngine();
  try {
    const bm = await eng.getBestMove(fen, 10);
    if (bm && bm !== '(none)') {
      const from = bm.slice(0,2), to = bm.slice(2,4);
      const tempChess = new Chess(fen);
      const m = tempChess.move({from, to, promotion:'q'});
      document.getElementById('best-move-text').textContent = m ? m.san : bm;
      analysisBoard.highlightBest(from, to);
    }
  } catch(e) {}
}

/* ==================================================
   AUTH UI
   ================================================== */
function initAuthUI() {
  const tabLogin = document.getElementById('tab-login');
  const tabReg = document.getElementById('tab-register');
  const formLogin = document.getElementById('form-login');
  const formReg = document.getElementById('form-register');
  const switchToReg = document.getElementById('switch-to-register');
  const switchToLogin = document.getElementById('switch-to-login');

  function showLogin() { formLogin.classList.remove('hidden'); formReg.classList.add('hidden'); tabLogin.classList.add('active'); tabReg.classList.remove('active'); }
  function showReg() { formReg.classList.remove('hidden'); formLogin.classList.add('hidden'); tabReg.classList.add('active'); tabLogin.classList.remove('active'); }

  tabLogin.onclick = showLogin; tabReg.onclick = showReg;
  switchToReg.onclick = (e) => { e.preventDefault(); showReg(); };
  switchToLogin.onclick = (e) => { e.preventDefault(); showLogin(); };

  formLogin.onsubmit = (e) => {
    e.preventDefault();
    const user = document.getElementById('login-username').value.trim();
    const pass = document.getElementById('login-password').value;
    const r = Auth.login(user, pass);
    const errEl = document.getElementById('login-error');
    if (r.ok) { errEl.classList.add('hidden'); goHome(); }
    else { errEl.textContent = r.msg; errEl.classList.remove('hidden'); }
  };

  formReg.onsubmit = (e) => {
    e.preventDefault();
    const user = document.getElementById('reg-username').value.trim();
    const pass = document.getElementById('reg-password').value;
    const conf = document.getElementById('reg-confirm').value;
    const errEl = document.getElementById('reg-error');
    if (pass !== conf) { errEl.textContent = 'Passwords do not match.'; errEl.classList.remove('hidden'); return; }
    const r = Auth.register(user, pass);
    if (r.ok) { errEl.classList.add('hidden'); goHome(); }
    else { errEl.textContent = r.msg; errEl.classList.remove('hidden'); }
  };
}

/* ==================================================
   HOME UI
   ================================================== */
function goHome() {
  const cur = Auth.current();
  if (!cur) { showScreen('screen-auth'); return; }
  document.getElementById('nav-username').textContent = cur.username;
  document.getElementById('home-welcome').textContent = 'Welcome back, ' + cur.username + '!';
  const stats = cur.stats || {};
  document.getElementById('stat-games').textContent = stats.games||0;
  document.getElementById('stat-wins').textContent = stats.wins||0;
  document.getElementById('stat-losses').textContent = stats.losses||0;
  document.getElementById('stat-draws').textContent = stats.draws||0;
  renderRecentGames();
  showScreen('screen-home');
  // Preload engine
  getEngine();
}

function renderRecentGames() {
  const games = Auth.getGames();
  const list = document.getElementById('recent-games-list');
  if (!games.length) { list.innerHTML = '<div class="empty-state">No games yet. Start playing!</div>'; return; }
  list.innerHTML = '';
  for (const g of games.slice(0, 8)) {
    const div = document.createElement('div'); div.className = 'recent-game-item';
    const res = g.result === 'wins' ? 'Win' : g.result === 'losses' ? 'Loss' : 'Draw';
    const resCls = g.result === 'wins' ? 'rg-win' : g.result === 'losses' ? 'rg-loss' : 'rg-draw';
    const date = new Date(g.date).toLocaleDateString();
    div.innerHTML = `<span class="rg-result ${resCls}">${res}</span><div class="rg-info"><div class="rg-opp">vs ${g.opponent}</div><div class="rg-meta">${date} &middot; ${g.moves?.length||0} moves</div></div><span class="rg-review">Review &#8594;</span>`;
    div.onclick = () => startAnalysis(g.moves, g.fens);
    list.appendChild(div);
  }
}

/* ==================================================
   BOT MODAL UI
   ================================================== */
function initBotModal() {
  const slider = document.getElementById('diff-slider');
  const label = document.getElementById('diff-label');
  slider.oninput = () => { label.textContent = 'Level '+slider.value+': '+DIFF_NAMES[slider.value]; };
  document.getElementById('btn-play-bot').onclick = () => showModal('modal-bot');
  document.getElementById('close-bot').onclick = () => hideModal('modal-bot');
  document.getElementById('cancel-bot').onclick = () => hideModal('modal-bot');
  document.querySelectorAll('.col-btn').forEach(btn => {
    btn.onclick = () => { document.querySelectorAll('.col-btn').forEach(b=>b.classList.remove('active')); btn.classList.add('active'); };
  });
  document.getElementById('start-bot').onclick = () => {
    difficulty = parseInt(slider.value);
    const colorSel = document.querySelector('.col-btn.active')?.dataset.color || 'white';
    let color = colorSel === 'white' ? 'w' : colorSel === 'black' ? 'b' : (Math.random()>0.5?'w':'b');
    hideModal('modal-bot');
    startGame('bot', color);
  };
}

/* ==================================================
   P2P MODAL UI
   ================================================== */
function initP2PModal() {
  document.getElementById('btn-play-p2p').onclick = () => showModal('modal-p2p');
  document.getElementById('close-p2p').onclick = () => { hideModal('modal-p2p'); cleanupP2P(); };
  document.getElementById('cancel-p2p').onclick = () => { hideModal('modal-p2p'); cleanupP2P(); };

  document.getElementById('p2p-tab-create').onclick = () => {
    document.getElementById('p2p-tab-create').classList.add('active');
    document.getElementById('p2p-tab-join').classList.remove('active');
    show('p2p-create-panel'); hide('p2p-join-panel');
  };
  document.getElementById('p2p-tab-join').onclick = () => {
    document.getElementById('p2p-tab-join').classList.add('active');
    document.getElementById('p2p-tab-create').classList.remove('active');
    show('p2p-join-panel'); hide('p2p-create-panel');
  };

  document.getElementById('btn-create-room').onclick = () => {
    cleanupP2P();
    try {
      p2pPeer = new Peer(undefined, { host: '0.peerjs.com', port: 443, secure: true, path: '/', debug: 0 });
      p2pPeer.on('open', (id) => {
        const code = id.slice(-8).toUpperCase();
        document.getElementById('created-room-code').textContent = id;
        show('created-room-info');
        document.getElementById('waiting-dot').textContent = '⏳ Waiting for opponent...';
      });
      p2pPeer.on('connection', (conn) => {
        p2pConn = conn;
        conn.on('open', () => {
          conn.send({ type: 'init', color: 'b', opponentName: Auth.current()?.username || 'Host' });
          hideModal('modal-p2p');
          startGame('p2p', 'w', { opponentName: 'Friend' });
          setupP2P(true, 'Friend');
        });
        conn.on('data', receiveP2PMove);
        conn.on('close', () => showToast('Opponent disconnected'));
      });
      p2pPeer.on('error', (e) => { console.warn('Peer error', e); showToast('Connection error. Try again.'); });
    } catch(e) { showToast('P2P not available in this environment'); }
  };

  document.getElementById('copy-code-btn').onclick = () => {
    const code = document.getElementById('created-room-code').textContent;
    navigator.clipboard.writeText(code).then(() => showToast('Copied!')).catch(() => showToast('Code: '+code));
  };

  document.getElementById('btn-join-room').onclick = () => {
    const code = document.getElementById('join-code-input').value.trim();
    if (!code) return;
    cleanupP2P();
    hide('join-error');
    try {
      p2pPeer = new Peer(undefined, { host: '0.peerjs.com', port: 443, secure: true, path: '/', debug: 0 });
      p2pPeer.on('open', () => {
        const conn = p2pPeer.connect(code, { reliable: true });
        p2pConn = conn;
        conn.on('open', () => { conn.send({ type: 'joined', username: Auth.current()?.username || 'Guest' }); });
        conn.on('data', (data) => {
          if (data.type === 'init') {
            hideModal('modal-p2p');
            startGame('p2p', 'b', { opponentName: data.opponentName || 'Host' });
            setupP2P(false, data.opponentName || 'Host');
          } else { receiveP2PMove(data); }
        });
        conn.on('close', () => showToast('Disconnected'));
        setTimeout(() => { if (!conn.open) { show('join-error'); } }, 8000);
      });
      p2pPeer.on('error', (e) => { show('join-error'); console.warn('Peer error', e); });
    } catch(e) { showToast('P2P not available'); }
  };
}

function cleanupP2P() {
  if (p2pConn) { try { p2pConn.close(); } catch(e){} p2pConn = null; }
  if (p2pPeer) { try { p2pPeer.destroy(); } catch(e){} p2pPeer = null; }
  hide('created-room-info');
}

/* ==================================================
   GAME SCREEN UI
   ================================================== */
function initGameUI() {
  document.getElementById('game-home-btn').onclick = () => {
    if (mainBoard && !mainBoard.chess.isGameOver()) {
      if (!confirm('Leave game? Progress will be lost.')) return;
    }
    if (p2pConn) cleanupP2P();
    goHome();
  };
  document.getElementById('btn-flip').onclick = () => mainBoard?.flip();
  document.getElementById('btn-undo').onclick = () => {
    if (!mainBoard || gameMode === 'p2p') return;
    mainBoard.chess.undo();
    if (gameMode === 'bot') mainBoard.chess.undo();
    savedGameFens.pop(); if (gameMode==='bot') savedGameFens.pop();
    savedGameMoves.pop(); if (gameMode==='bot') savedGameMoves.pop();
    mainBoard.lastMove = null;
    mainBoard.interactive = true;
    mainBoard.selected = null; mainBoard.legalSquares = [];
    mainBoard.render();
    updateMoveList();
    hide('result-banner');
    document.getElementById('game-status-badge').textContent = 'Your Turn';
    updateEvalAsync();
  };
  document.getElementById('btn-resign').onclick = () => {
    if (!mainBoard || mainBoard.chess.isGameOver()) return;
    if (!confirm('Resign this game?')) return;
    if (p2pConn) sendP2PMove({ type: 'resign' });
    document.getElementById('result-title').textContent = 'You Resigned';
    document.getElementById('result-sub').textContent = '';
    show('result-banner');
    mainBoard.interactive = false;
    Auth.updateStats('losses');
    document.getElementById('game-status-badge').textContent = 'Resigned';
  };
  document.getElementById('btn-review').onclick = () => {
    startAnalysis(savedGameMoves, savedGameFens);
  };
  document.getElementById('btn-new-game').onclick = () => {
    if (gameMode === 'bot') showModal('modal-bot');
    else if (gameMode === 'p2p') showModal('modal-p2p');
    else goHome();
  };
}

/* ==================================================
   ANALYSIS UI
   ================================================== */
function initAnalysisUI() {
  document.getElementById('analysis-home-btn').onclick = () => goHome();
  document.getElementById('an-first').onclick = () => gotoAnalysisMove(0);
  document.getElementById('an-prev').onclick = () => gotoAnalysisMove(analysisIdx - 1);
  document.getElementById('an-next').onclick = () => gotoAnalysisMove(analysisIdx + 1);
  document.getElementById('an-last').onclick = () => gotoAnalysisMove(analysisMoves.length);
  document.addEventListener('keydown', (e) => {
    if (document.getElementById('screen-analysis').classList.contains('active')) {
      if (e.key === 'ArrowLeft') gotoAnalysisMove(analysisIdx - 1);
      if (e.key === 'ArrowRight') gotoAnalysisMove(analysisIdx + 1);
      if (e.key === 'ArrowUp') gotoAnalysisMove(0);
      if (e.key === 'ArrowDown') gotoAnalysisMove(analysisMoves.length);
    }
  });
}

/* ==================================================
   ANALYZE BUTTON
   ================================================== */
function initAnalyzeButton() {
  document.getElementById('btn-analyze').onclick = () => {
    const games = Auth.getGames();
    if (games.length && games[0].moves && games[0].fens) {
      startAnalysis(games[0].moves, games[0].fens);
    } else {
      startAnalysis([], []);
    }
  };
}

/* ==================================================
   LOGOUT
   ================================================== */
function initLogout() {
  document.getElementById('logout-btn').onclick = () => {
    Auth.logout();
    showScreen('screen-auth');
  };
}

/* ==================================================
   PEERJS DYNAMIC LOAD
   ================================================== */
function loadPeerJS() {
  return new Promise((resolve) => {
    if (window.Peer) { resolve(); return; }
    const script = document.createElement('script');
    script.src = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
    script.onload = resolve;
    script.onerror = () => { console.warn('PeerJS failed to load'); resolve(); };
    document.head.appendChild(script);
  });
}

/* ==================================================
   INIT
   ================================================== */
async function init() {
  initAuthUI();
  initBotModal();
  initGameUI();
  initAnalysisUI();
  initAnalyzeButton();
  initLogout();
  await loadPeerJS();
  initP2PModal();
  // Check auth
  const cur = Auth.current();
  if (cur) goHome();
  else showScreen('screen-auth');
}

init();
