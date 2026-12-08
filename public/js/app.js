(function () {
  const QUESTION_DURATION = 72;

  // Screen elements
  const screens = {
    home: document.getElementById('screen-home'),
    lobby: document.getElementById('screen-lobby'),
    game: document.getElementById('screen-game'),
    result: document.getElementById('screen-result'),
    records: document.getElementById('screen-records')
  };

  // Conductor Roast Pools
  const ROASTS = {
    soloCorrectFast: [
      'ほほう、即答か。ま、まぐれ当たりでも線路は進むからな！',
      '悪くない反応速度だ！本番の試験官も少しは褒めてくれるかもな？',
      'よしよし、この駅は合格だ。だが次のカーブで脱線するなよ！',
      'ちっ、俺の出番（無免許代打）がねぇじゃねぇか。つまんねぇな！'
    ],
    soloCorrectSlow: [
      'ギリギリセーフってところか。冷や汗がフロントガラスに飛んでるぜ？',
      '正解だが時間がかかりすぎだ！100問コースだったら後ろが詰まってるぞ！',
      'ふぅ、やっと決断したか。試験本番じゃもっとテンポよく刻めよ！'
    ],
    soloWrong: [
      'おいおいおい！そっちは引き込み線（行き止まり）だぞ！仕方ねぇ俺がブレーキ踏んでやる！',
      'ぶっぶー！今のミス、しっかり『車掌の記録室』に書き留めておいたからな！',
      'ちょっと運転士、本当にテキスト読んできたのか？無免許の俺の方がマシだぜ！',
      '惜しい……と言いたいところだが全然違うな！下の解説、目ん玉かっぽじって読め！'
    ],
    soloTimeout: [
      '72秒経過！お前が考え込んでる間に、無免許の俺が代わりに答えといたぞ！',
      'タイムオーバーだ！電車は待ってくれないんだよ！逮捕ゲージが近づいてるぞ？',
      '時間切れ！これだから優柔不断な運転士は困るぜ。次行くぞ次！',
      '72秒オーバー！俺の代打運転で進むが、このツケは終点の警察署で払うんだな！'
    ],
    hintAppear: [
      'おい運転士、顔が固まってるぞ。今回だけ特別にヒントを囁いてやる…',
      'しょうがねぇな、見かねた俺がヒントを出してやる。感謝しろよ？',
      'おっと、ここで車掌の勘が働いたぜ！このヒントを参考にしな！'
    ],
    passResult: [
      'ちっ、60%以上クリアしやがったか……。くそっ、俺が運転席を乗っ取るチャンスが消えたじゃねぇか！おめでとう、正式運転士！',
      '見事だ運転士！72秒の鉄路を堂々完走＆合格ライン突破だ！この調子なら本番も突破できるぜ！'
    ],
    arrestResult: [
      '残念だったな運転士！正答率60%未満……つまり無免許の車掌に操縦を任せすぎた罪で現行犯逮捕だ！記録室で出直してこい！',
      'サイレンが聞こえるか？不合格ライン（60%未満）で終点到着だ！警察に引き渡す前に、車掌の記録室で弱点を叩き直せ！'
    ]
  };

  function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  // App state
  const state = {
    activeScreen: 'home',
    mode: 'solo', // 'solo' | 'multi' | 'revenge'
    courseSize: 10,
    recordFilter: 'all',

    // Solo run state
    solo: {
      questions: [],
      index: 0,
      phase: 'playing', // 'playing' | 'intermission' | 'finished'
      startTimestamp: 0,
      questionStartMs: 0,
      remainingSec: QUESTION_DURATION,
      hintTriggerSec: 999,
      hintShown: false,
      score: 0,
      correctCount: 0,
      wrongCount: 0,
      timeoutCount: 0,
      streak: 0,
      mistakesInRun: [],
      lastChoiceIndex: -1,
      intermissionRemain: 0,
      warned10s: false
    },

    // Online multiplayer state
    multi: {
      roomCode: '',
      playerId: '',
      playerName: '運転士',
      eventSource: null,
      room: null,
      localRemainingSec: QUESTION_DURATION,
      lastRoomSyncMs: 0,
      lastVersion: -1,
      lastSeenQuestionIndex: -1,
      savedMistakeKeys: {},
      mistakesInRun: [],
      runStartMs: 0,
      recordedRunFinished: false
    }
  };

  let soloTimerHandle = null;
  let multiTickHandle = null;

  // Navigation
  function showScreen(name) {
    Object.keys(screens).forEach(function (k) {
      if (screens[k]) {
        screens[k].classList.toggle('active', k === name);
      }
    });
    state.activeScreen = name;
    if (name === 'home') {
      RecordRoom.renderHomeSummary();
      refreshWaitingRooms();
    } else if (name === 'records') {
      RecordRoom.renderRecordRoom(state.recordFilter);
    }
  }

  function stopTimers() {
    if (soloTimerHandle) {
      clearInterval(soloTimerHandle);
      soloTimerHandle = null;
    }
    if (multiTickHandle) {
      clearInterval(multiTickHandle);
      multiTickHandle = null;
    }
  }

  function closeSse() {
    if (state.multi.eventSource) {
      state.multi.eventSource.close();
      state.multi.eventSource = null;
    }
  }

  function leaveToHome() {
    stopTimers();
    closeSse();
    showScreen('home');
  }

  // Conductor Mood UI helper
  function setConductor(mood, speechText, hintText) {
    const badge = document.getElementById('conductor-mood-badge');
    const speech = document.getElementById('conductor-speech');
    const mouth = document.getElementById('conductor-mouth');
    const hintBox = document.getElementById('conductor-hint-box');
    const hintTextEl = document.getElementById('conductor-hint-text');

    if (badge) badge.textContent = mood;
    if (speech) speech.textContent = speechText;

    if (mouth) {
      if (mood === '大喜び' || mood === 'ニヤリ') {
        mouth.setAttribute('d', 'M50 64 Q60 73 70 64');
      } else if (mood === '激怒' || mood === '呆れ') {
        mouth.setAttribute('d', 'M50 69 Q60 62 70 69');
      } else {
        mouth.setAttribute('d', 'M52 66 Q60 69 68 65');
      }
    }

    if (hintBox && hintTextEl) {
      if (hintText) {
        hintTextEl.textContent = hintText;
        hintBox.classList.remove('hidden');
      } else {
        hintBox.classList.add('hidden');
      }
    }
  }

  // ==================== SOLO MODE ====================
  function startSoloGame(courseSize, customQuestions, modeName) {
    stopTimers();
    closeSse();

    const pool = customQuestions && customQuestions.length > 0
      ? customQuestions
      : shuffle(window.IT_QUESTIONS || []).slice(0, courseSize);

    state.mode = modeName || 'solo';
    state.courseSize = pool.length;
    state.solo = {
      questions: pool,
      index: 0,
      phase: 'playing',
      startTimestamp: Date.now(),
      questionStartMs: Date.now(),
      remainingSec: QUESTION_DURATION,
      hintTriggerSec: 999,
      hintShown: false,
      score: 0,
      correctCount: 0,
      wrongCount: 0,
      timeoutCount: 0,
      streak: 0,
      mistakesInRun: [],
      lastChoiceIndex: -1,
      intermissionRemain: 0,
      warned10s: false
    };

    document.getElementById('multi-roster').classList.add('hidden');
    document.getElementById('penalty-lock-banner').classList.add('hidden');
    document.getElementById('game-mode-badge').textContent =
      state.mode === 'revenge' ? '🔥 復習運転' : '🚃 1人プレイ';
    document.getElementById('game-course-badge').textContent = pool.length + '問コース';

    SoundFX.departure();
    showScreen('game');
    beginSoloQuestion();
    soloTimerHandle = setInterval(tickSolo, 100);
  }

  function beginSoloQuestion() {
    const s = state.solo;
    const q = s.questions[s.index];
    s.phase = 'playing';
    s.questionStartMs = Date.now();
    s.remainingSec = QUESTION_DURATION;
    s.hintShown = false;
    s.warned10s = false;
    s.lastChoiceIndex = -1;
    // ~45% chance of conductor hint appearing after 12-25s
    s.hintTriggerSec = Math.random() < 0.45 ? (12 + Math.floor(Math.random() * 14)) : 999;

    document.getElementById('windshield').classList.remove('paused');
    document.getElementById('intermission-panel').classList.add('hidden');
    setConductor('監視中', '「よし、第' + (s.index + 1) + '駅だ！制限時間は72秒、しっかり選べよ！」', null);

    renderQuestionFrame(q, s.index, s.questions.length, s.score, s.correctCount, false, -1, false);
    updateTimerDisplay(QUESTION_DURATION);
  }

  function tickSolo() {
    const s = state.solo;
    if (s.phase === 'playing') {
      const elapsedSec = (Date.now() - s.questionStartMs) / 1000;
      const rem = Math.max(0, QUESTION_DURATION - elapsedSec);
      s.remainingSec = rem;
      updateTimerDisplay(rem);

      if (!s.hintShown && elapsedSec >= s.hintTriggerSec) {
        s.hintShown = true;
        const q = s.questions[s.index];
        SoundFX.hint();
        setConductor('ニヤリ', pick(ROASTS.hintAppear), q.hint);
      }

      if (rem <= 10 && rem > 0 && !s.warned10s) {
        s.warned10s = true;
        SoundFX.tickWarn();
        setConductor('急かし', '「おい残り10秒切ったぞ！無免許の俺が代わりに押してやろうか！？」', s.hintShown ? s.questions[s.index].hint : null);
      }

      if (rem <= 0) {
        handleSoloTimeout();
      }
    }
  }

  function handleSoloChoice(choiceIndex) {
    const s = state.solo;
    if (s.phase !== 'playing') return;

    const q = s.questions[s.index];
    const elapsedMs = Math.min(72000, Math.max(0, Date.now() - s.questionStartMs));
    const rem = Math.max(0, QUESTION_DURATION - elapsedMs / 1000);
    const isCorrect = choiceIndex === q.answer;
    s.lastChoiceIndex = choiceIndex;

    RecordRoom.recordQuestionAttempt(q.category, isCorrect, elapsedMs);

    if (isCorrect) {
      const pts = 100 + Math.round(rem * 2) + s.streak * 15;
      s.score += pts;
      s.correctCount += 1;
      s.streak += 1;
      SoundFX.correct();
      const roast = rem >= 40 ? pick(ROASTS.soloCorrectFast) : pick(ROASTS.soloCorrectSlow);
      showSoloIntermission('correct', '✅ 正解！ +' + pts + 'pt', roast, q, choiceIndex);
    } else {
      s.wrongCount += 1;
      s.streak = 0;
      SoundFX.wrong();
      const roast = pick(ROASTS.soloWrong);
      const mistakeObj = {
        questionId: q.id,
        category: q.category,
        subcategory: q.subcategory,
        question: q.question,
        choices: q.choices,
        chosenIndex: choiceIndex,
        correctIndex: q.answer,
        elapsedMs: elapsedMs,
        outcome: 'wrong',
        mode: state.mode,
        courseSize: s.questions.length,
        roast: roast,
        briefExplanation: q.briefExplanation,
        detailedExplanation: q.detailedExplanation
      };
      s.mistakesInRun.push(mistakeObj);
      RecordRoom.recordMistake(mistakeObj);
      showSoloIntermission('wrong', '❌ 不正解！', roast, q, choiceIndex);
    }
  }

  function handleSoloTimeout() {
    const s = state.solo;
    if (s.phase !== 'playing') return;
    const q = s.questions[s.index];
    s.timeoutCount += 1;
    s.streak = 0;
    SoundFX.assist();

    RecordRoom.recordQuestionAttempt(q.category, false, 72000);

    const roast = pick(ROASTS.soloTimeout);
    const mistakeObj = {
      questionId: q.id,
      category: q.category,
      subcategory: q.subcategory,
      question: q.question,
      choices: q.choices,
      chosenIndex: -1,
      correctIndex: q.answer,
      elapsedMs: 72000,
      outcome: 'timeout',
      mode: state.mode,
      courseSize: s.questions.length,
      roast: roast,
      briefExplanation: q.briefExplanation,
      detailedExplanation: q.detailedExplanation
    };
    s.mistakesInRun.push(mistakeObj);
    RecordRoom.recordMistake(mistakeObj);
    showSoloIntermission('assist', '⏱ 72秒タイムオーバー（車掌が代打回答！）', roast, q, -1);
  }

  function showSoloIntermission(kind, badgeText, roast, q, chosenIndex) {
    const s = state.solo;
    s.phase = 'intermission';
    document.getElementById('windshield').classList.add('paused');

    const totalAnswered = s.index + 1;
    const acc = Math.round((s.correctCount / totalAnswered) * 1000) / 10;
    updateAccuracyHud(acc, s.score, totalAnswered);

    const choiceBtns = document.querySelectorAll('#choices-grid .choice-btn');
    choiceBtns.forEach(function (btn, idx) {
      btn.disabled = true;
      btn.classList.remove('selected-wrong', 'revealed-correct');
      if (idx === q.answer) btn.classList.add('revealed-correct');
      if (chosenIndex === idx && idx !== q.answer) btn.classList.add('selected-wrong');
    });

    setConductor(kind === 'correct' ? '大喜び' : (kind === 'assist' ? 'ニヤリ' : '呆れ'), '「' + roast + '」', null);

    const badge = document.getElementById('intermission-badge');
    badge.textContent = badgeText;
    badge.className = 'intermission-badge' + (kind === 'wrong' ? ' bad' : (kind === 'assist' ? ' assist' : ''));

    document.getElementById('intermission-timer').textContent =
      s.index + 1 >= s.questions.length ? '終点到着まであと少し！' : '前回の振り返り';
    document.getElementById('intermission-roast').textContent = '👮‍♂️ 車掌「' + roast + '」';
    document.getElementById('intermission-correct-choice').textContent =
      (q.answer + 1) + '. ' + q.choices[q.answer];
    document.getElementById('intermission-brief').textContent = q.briefExplanation || '';

    const nextBtn = document.getElementById('btn-next-question');
    nextBtn.disabled = false;
    nextBtn.textContent = s.index + 1 >= s.questions.length ? '終点（結果判定）へ到着 🏁' : '次の問題へ進む ➡';

    document.getElementById('intermission-panel').classList.remove('hidden');
  }

  function advanceSoloNext() {
    const s = state.solo;
    if (s.phase !== 'intermission') return;
    if (s.index + 1 >= s.questions.length) {
      finishSoloRun();
    } else {
      s.index += 1;
      beginSoloQuestion();
    }
  }

  function finishSoloRun() {
    stopTimers();
    const s = state.solo;
    s.phase = 'finished';
    const totalTimeMs = Date.now() - s.startTimestamp;
    const totalQ = s.questions.length;
    const accuracy = Math.round((s.correctCount / totalQ) * 1000) / 10;
    const arrested = accuracy < 60.0;

    RecordRoom.recordRun({
      mode: state.mode,
      courseSize: totalQ,
      totalQuestions: totalQ,
      correctCount: s.correctCount,
      accuracy: accuracy,
      arrested: arrested,
      totalTimeMs: totalTimeMs,
      score: s.score
    });

    renderResultScreen({
      isMulti: false,
      arrested: arrested,
      accuracy: accuracy,
      correctCount: s.correctCount,
      wrongCount: s.wrongCount,
      timeoutCount: s.timeoutCount,
      totalQuestions: totalQ,
      score: s.score,
      totalTimeMs: totalTimeMs,
      mistakes: s.mistakesInRun,
      standings: []
    });
  }

  // ==================== ONLINE MULTIPLAYER ====================
  async function apiJson(url, method, body) {
    const opts = {
      method: method || 'GET',
      headers: { 'Content-Type': 'application/json' }
    };
    if (body) opts.body = JSON.stringify(body);
    const res = await fetch(url, opts);
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || '通信エラーが発生しました');
    }
    return data;
  }

  function showOnlineError(msg) {
    const box = document.getElementById('online-error-box');
    if (!box) return;
    if (!msg) {
      box.classList.add('hidden');
      box.textContent = '';
    } else {
      box.textContent = msg;
      box.classList.remove('hidden');
    }
  }

  async function refreshWaitingRooms() {
    const listEl = document.getElementById('waiting-rooms-list');
    if (!listEl) return;
    try {
      const data = await apiJson('/api/rooms', 'GET');
      if (!data.rooms || data.rooms.length === 0) {
        listEl.innerHTML = '<span class="muted">待機中の列車はありません</span>';
        return;
      }
      listEl.innerHTML = data.rooms.map(function (r) {
        return '<button class="room-chip" data-join-code="' + r.code + '" type="button">' +
          '🚆 <strong>' + r.code + '</strong>（' + r.courseSize + '問 / ' + r.playerCount + '名 / ' + RecordRoom.escapeHtml(r.hostName) + '）' +
          '</button>';
      }).join('');

      listEl.querySelectorAll('.room-chip').forEach(function (chip) {
        chip.addEventListener('click', function () {
          document.getElementById('input-room-code').value = chip.getAttribute('data-join-code');
          joinOnlineRoom();
        });
      });
    } catch (e) {
      listEl.innerHTML = '<span class="muted">サーバー未接続（ローカルHTML起動時は1人プレイのみ動作）</span>';
    }
  }

  async function createOnlineRoom(courseSize) {
    showOnlineError('');
    const playerName = document.getElementById('input-player-name').value.trim() || '運転士';
    try {
      const data = await apiJson('/api/rooms', 'POST', {
        playerName: playerName,
        courseSize: courseSize
      });
      enterOnlineRoom(data.roomCode, data.playerId, playerName, data.state);
    } catch (e) {
      showOnlineError(e.message);
    }
  }

  async function joinOnlineRoom() {
    showOnlineError('');
    const playerName = document.getElementById('input-player-name').value.trim() || '運転士';
    const code = document.getElementById('input-room-code').value.trim().toUpperCase();
    if (!code) {
      showOnlineError('路線コードを入力してください。');
      return;
    }
    try {
      const data = await apiJson('/api/rooms/' + encodeURIComponent(code) + '/join', 'POST', {
        playerName: playerName
      });
      enterOnlineRoom(data.roomCode, data.playerId, playerName, data.state);
    } catch (e) {
      showOnlineError(e.message);
    }
  }

  function enterOnlineRoom(roomCode, playerId, playerName, initialState) {
    stopTimers();
    closeSse();

    state.mode = 'multi';
    state.multi = {
      roomCode: roomCode,
      playerId: playerId,
      playerName: playerName,
      eventSource: null,
      room: initialState,
      localRemainingSec: QUESTION_DURATION,
      lastRoomSyncMs: Date.now(),
      lastVersion: -1,
      lastSeenQuestionIndex: -1,
      savedMistakeKeys: {},
      mistakesInRun: [],
      runStartMs: Date.now(),
      recordedRunFinished: false
    };

    const es = new EventSource('/api/rooms/' + encodeURIComponent(roomCode) + '/events?playerId=' + encodeURIComponent(playerId));
    es.addEventListener('state', function (ev) {
      try {
        const roomPayload = JSON.parse(ev.data);
        onMultiRoomState(roomPayload);
      } catch (e) {
        // ignore
      }
    });
    state.multi.eventSource = es;

    multiTickHandle = setInterval(tickMultiLocalTimer, 100);
    onMultiRoomState(initialState);
  }

  function onMultiRoomState(room) {
    const m = state.multi;
    const prevStatus = m.room ? m.room.status : '';
    m.room = room;
    m.localRemainingSec = room.remainingSec;
    m.lastRoomSyncMs = Date.now();

    if (room.status === 'lobby') {
      m.mistakesInRun = [];
      m.savedMistakeKeys = {};
      m.recordedRunFinished = false;
      m.lastSeenQuestionIndex = -1;
      renderLobby(room);
      if (state.activeScreen !== 'lobby') showScreen('lobby');
      return;
    }

    if (room.status === 'playing' || room.status === 'intermission') {
      if (prevStatus === 'lobby' || state.activeScreen !== 'game') {
        m.runStartMs = Date.now();
        m.recordedRunFinished = false;
        SoundFX.departure();
        showScreen('game');
      }
      renderMultiGame(room, prevStatus);
      return;
    }

    if (room.status === 'finished') {
      renderMultiFinished(room);
    }
  }

  function renderLobby(room) {
    document.getElementById('lobby-room-code').textContent = room.code;
    const self = room.players.find(function (p) { return p.isSelf; });
    const isHost = self && self.isHost;

    const controls = document.getElementById('lobby-course-controls');
    const readonly = document.getElementById('lobby-course-readonly');
    const startBtn = document.getElementById('btn-start-online');
    const waitMsg = document.getElementById('lobby-wait-msg');

    if (isHost) {
      controls.classList.remove('hidden');
      readonly.classList.add('hidden');
      startBtn.classList.remove('hidden');
      waitMsg.classList.add('hidden');
      document.getElementById('btn-lobby-course-10').classList.toggle('active-course', room.courseSize === 10);
      document.getElementById('btn-lobby-course-100').classList.toggle('active-course', room.courseSize === 100);
    } else {
      controls.classList.add('hidden');
      readonly.classList.remove('hidden');
      readonly.textContent = room.courseSize === 100 ? '100問の試験コース' : '10問コース';
      startBtn.classList.add('hidden');
      waitMsg.classList.remove('hidden');
    }

    const list = document.getElementById('lobby-players-list');
    list.innerHTML = room.players.map(function (p) {
      return '<div class="lobby-player-pill">' +
        '<span>' + (p.isHost ? '👑 ' : '🚃 ') + RecordRoom.escapeHtml(p.name) + (p.isSelf ? '（あなた）' : '') + '</span>' +
        '<span class="muted">乗車OK</span>' +
      '</div>';
    }).join('');
  }

  function renderMultiGame(room, prevStatus) {
    const m = state.multi;
    const self = room.players.find(function (p) { return p.isSelf; }) || room.players[0];
    const q = room.question;

    document.getElementById('game-mode-badge').textContent = '⚡ オンライン対戦';
    document.getElementById('game-course-badge').textContent = room.totalQuestions + '問コース';

    const rosterEl = document.getElementById('multi-roster');
    rosterEl.classList.remove('hidden');
    rosterEl.innerHTML = room.players.map(function (p) {
      let statusHtml = '<span class="roster-status">操縦可能</span>';
      if (p.lockedThisQuestion) {
        statusHtml = '<span class="roster-status penalized">⛔ お手付き1回休み</span>';
      } else if (p.penalizedThisQuestion) {
        statusHtml = '<span class="roster-status penalized">❌ 今問ミス(次問休み)</span>';
      }
      return '<div class="roster-card' + (p.isSelf ? ' is-self' : '') + (p.lockedThisQuestion || p.penalizedThisQuestion ? ' is-locked' : '') + '">' +
        '<div class="roster-top">' +
          '<span>' + RecordRoom.escapeHtml(p.name) + (p.isSelf ? ' (自)' : '') + '</span>' +
          '<span>' + p.score + 'pt</span>' +
        '</div>' +
        '<div class="roster-stats">' +
          '<span>正解 ' + p.correctCount + '</span>' +
          '<span>連続 ' + p.streak + '</span>' +
        '</div>' +
        statusHtml +
      '</div>';
    }).join('');

    if (!q) return;

    const isNewQuestion = m.lastSeenQuestionIndex !== room.currentIndex;
    m.lastSeenQuestionIndex = room.currentIndex;

    const isLocked = self.lockedThisQuestion || self.penalizedThisQuestion || room.status === 'intermission';
    document.getElementById('penalty-lock-banner').classList.toggle('hidden', !self.lockedThisQuestion);

    const answeredSoFar = room.status === 'intermission' ? room.currentIndex + 1 : room.currentIndex;
    const acc = answeredSoFar > 0 ? Math.round((self.correctCount / answeredSoFar) * 1000) / 10 : 100;

    renderQuestionFrame(
      q,
      room.currentIndex,
      room.totalQuestions,
      self.score,
      self.correctCount,
      isLocked,
      room.status === 'intermission' ? q.answer : -1,
      room.status === 'intermission',
      answeredSoFar,
      acc
    );

    if (room.status === 'playing') {
      document.getElementById('windshield').classList.remove('paused');
      document.getElementById('intermission-panel').classList.add('hidden');
      if (room.hintShown && q.hint) {
        if (isNewQuestion || prevStatus === 'playing') {
          setConductor('ニヤリ', '「おい運転士たち、見かねてヒントを出してやるよ！」', q.hint);
        }
      } else {
        setConductor('監視中', self.lockedThisQuestion
          ? '「お前は前の駅でお手付きしたから今回はお休みだ！大人しく見てろ！」'
          : '「誰かが1問正解したら即・次の駅へ強制移動だ！急げ！」', null);
      }
    } else if (room.status === 'intermission' && room.lastOutcome) {
      document.getElementById('windshield').classList.add('paused');
      const out = room.lastOutcome;

      // Record timeout mistake for self if not penalized/locked and nobody won
      if (out.type === 'timeout' && !self.lockedThisQuestion && !self.penalizedThisQuestion) {
        const key = 'timeout_' + room.currentIndex;
        if (!m.savedMistakeKeys[key]) {
          m.savedMistakeKeys[key] = true;
          const mistakeObj = {
            questionId: q.id,
            category: q.category,
            subcategory: q.subcategory,
            question: q.question,
            choices: q.choices,
            chosenIndex: -1,
            correctIndex: out.answerIndex,
            elapsedMs: 72000,
            outcome: 'timeout',
            mode: 'multi',
            courseSize: room.totalQuestions,
            roast: out.roast,
            briefExplanation: out.briefExplanation,
            detailedExplanation: q.detailedExplanation
          };
          m.mistakesInRun.push(mistakeObj);
          RecordRoom.recordMistake(mistakeObj);
          RecordRoom.recordQuestionAttempt(q.category, false, 72000);
        }
      }

      if (prevStatus !== 'intermission') {
        if (out.type === 'player_correct') SoundFX.correct();
        else SoundFX.assist();
      }

      const badge = document.getElementById('intermission-badge');
      if (out.type === 'player_correct') {
        badge.textContent = '🏆 ' + out.winnerName + ' が最速正解 (+' + out.winnerPoints + 'pt)';
        badge.className = 'intermission-badge';
      } else if (out.type === 'all_penalty') {
        badge.textContent = '👮‍♂️ 全員お手付き → 車掌アシスト！';
        badge.className = 'intermission-badge bad';
      } else if (out.type === 'all_skip') {
        badge.textContent = '⛔ 全員1回休み → 車掌自動運転！';
        badge.className = 'intermission-badge assist';
      } else {
        badge.textContent = '⏱ 72秒タイムオーバー → 車掌アシスト！';
        badge.className = 'intermission-badge assist';
      }

      setConductor(out.type === 'player_correct' ? 'ニヤリ' : '呆れ', '「' + out.roast + '」', null);
      document.getElementById('intermission-roast').textContent = '👮‍♂️ 車掌「' + out.roast + '」';
      document.getElementById('intermission-correct-choice').textContent =
        (out.answerIndex + 1) + '. ' + q.choices[out.answerIndex];
      document.getElementById('intermission-brief').textContent = out.briefExplanation || '';

      const nextBtn = document.getElementById('btn-next-question');
      nextBtn.disabled = false;
      nextBtn.textContent = '次の駅へ準備OK (' + room.nextReadyCount + '/' + room.players.length + ') ➡';
      document.getElementById('intermission-panel').classList.remove('hidden');
    }
  }

  function tickMultiLocalTimer() {
    const m = state.multi;
    if (!m.room) return;
    const elapsedSinceSync = (Date.now() - m.lastRoomSyncMs) / 1000;
    const rem = Math.max(0, m.localRemainingSec - elapsedSinceSync);
    if (m.room.status === 'playing') {
      updateTimerDisplay(rem);
    } else if (m.room.status === 'intermission') {
      document.getElementById('intermission-timer').textContent =
        '次の駅まで ' + Math.ceil(rem) + ' 秒';
    }
  }

  async function submitMultiAnswer(choiceIndex) {
    const m = state.multi;
    if (!m.room || m.room.status !== 'playing') return;
    try {
      const res = await apiJson('/api/rooms/' + encodeURIComponent(m.roomCode) + '/answer', 'POST', {
        playerId: m.playerId,
        choiceIndex: choiceIndex
      });
      const q = m.room.question;
      if (q) {
        RecordRoom.recordQuestionAttempt(q.category, !!res.correct, res.elapsedMs || 0);
      }
      if (!res.correct && q) {
        SoundFX.wrong();
        const key = 'wrong_' + m.room.currentIndex;
        if (!m.savedMistakeKeys[key]) {
          m.savedMistakeKeys[key] = true;
          const mistakeObj = {
            questionId: q.id,
            category: q.category,
            subcategory: q.subcategory,
            question: q.question,
            choices: q.choices,
            chosenIndex: choiceIndex,
            correctIndex: res.correctAnswerIndex,
            elapsedMs: res.elapsedMs || 0,
            outcome: 'wrong',
            mode: 'multi',
            courseSize: m.room.totalQuestions,
            roast: 'オンライン対戦でお手付き1回休み！焦りすぎだ運転士！',
            briefExplanation: '',
            detailedExplanation: q.detailedExplanation
          };
          m.mistakesInRun.push(mistakeObj);
          RecordRoom.recordMistake(mistakeObj);
        }
      }
      onMultiRoomState(res.state);
    } catch (e) {
      // ignore race conditions when another player answered milliseconds earlier
    }
  }

  async function submitMultiNext() {
    const m = state.multi;
    if (!m.room || m.room.status !== 'intermission') return;
    try {
      const btn = document.getElementById('btn-next-question');
      btn.disabled = true;
      const st = await apiJson('/api/rooms/' + encodeURIComponent(m.roomCode) + '/next', 'POST', {
        playerId: m.playerId
      });
      onMultiRoomState(st);
    } catch (e) {
      // ignore
    }
  }

  function renderMultiFinished(room) {
    const m = state.multi;
    const self = room.players.find(function (p) { return p.isSelf; }) || room.players[0];
    const totalTimeMs = Date.now() - m.runStartMs;

    if (!m.recordedRunFinished) {
      m.recordedRunFinished = true;
      RecordRoom.recordRun({
        mode: 'multi',
        courseSize: room.totalQuestions,
        totalQuestions: room.totalQuestions,
        correctCount: self.correctCount,
        accuracy: self.accuracy,
        arrested: self.arrested,
        totalTimeMs: totalTimeMs,
        score: self.score
      });
    }

    renderResultScreen({
      isMulti: true,
      arrested: self.arrested,
      accuracy: self.accuracy,
      correctCount: self.correctCount,
      wrongCount: self.wrongCount,
      timeoutCount: self.timeoutCount,
      totalQuestions: room.totalQuestions,
      score: self.score,
      totalTimeMs: totalTimeMs,
      mistakes: m.mistakesInRun,
      standings: room.standings || [],
      isHost: self.isHost
    });
  }

  // ==================== SHARED GAME RENDERING ====================
  function renderQuestionFrame(q, idx, total, score, correctCount, lockButtons, revealAnswerIdx, isIntermission, answeredSoFar, forcedAcc) {
    document.getElementById('game-station-label').textContent = '第 ' + (idx + 1) + ' 駅 / ' + total + ' 駅';
    document.getElementById('approach-title').textContent = '第 ' + (idx + 1) + ' 駅';

    const pct = total > 0 ? Math.round(((idx + (isIntermission ? 1 : 0)) / total) * 100) : 0;
    document.getElementById('route-train-marker').style.left = pct + '%';
    document.getElementById('route-fill').style.width = pct + '%';

    const catBadge = document.getElementById('q-category-badge');
    catBadge.textContent = RecordRoom.catLabel(q.category);
    catBadge.className = 'q-cat-badge cat-' + q.category;

    document.getElementById('q-subcategory').textContent = q.subcategory || '';
    document.getElementById('q-id-label').textContent = 'Q-' + q.id;
    document.getElementById('question-text').textContent = q.question;

    const btns = document.querySelectorAll('#choices-grid .choice-btn');
    btns.forEach(function (btn, cIdx) {
      btn.querySelector('.choice-body').textContent = q.choices[cIdx] || '';
      btn.disabled = !!lockButtons;
      if (!isIntermission) {
        btn.classList.remove('selected-wrong', 'revealed-correct');
      } else if (revealAnswerIdx >= 0 && cIdx === revealAnswerIdx) {
        btn.classList.add('revealed-correct');
      }
    });

    const denominator = typeof answeredSoFar === 'number' ? answeredSoFar : idx;
    const accVal = typeof forcedAcc === 'number'
      ? forcedAcc
      : (denominator > 0 ? Math.round((correctCount / denominator) * 1000) / 10 : 100);
    updateAccuracyHud(accVal, score, denominator);
  }

  function updateTimerDisplay(remainingSec) {
    const card = document.getElementById('timer-card');
    const digits = document.getElementById('timer-seconds');
    const fill = document.getElementById('timer-gauge-fill');
    const pct = Math.max(0, Math.min(100, (remainingSec / QUESTION_DURATION) * 100));

    digits.textContent = remainingSec.toFixed(1);
    fill.style.width = pct + '%';

    card.classList.remove('warning', 'urgent');
    if (remainingSec <= 12) {
      card.classList.add('urgent');
      fill.style.backgroundColor = '#ef4444';
    } else if (remainingSec <= 25) {
      card.classList.add('warning');
      fill.style.backgroundColor = '#f59e0b';
    } else {
      fill.style.backgroundColor = '#10b981';
    }
  }

  function updateAccuracyHud(acc, score, answeredCount) {
    const accEl = document.getElementById('hud-accuracy');
    const scoreEl = document.getElementById('hud-score');
    const barEl = document.getElementById('accuracy-bar-fill');
    const warnEl = document.getElementById('arrest-warning-text');

    scoreEl.textContent = score + ' pt';
    if (answeredCount === 0) {
      accEl.textContent = '--%';
      barEl.style.width = '100%';
      barEl.style.backgroundColor = '#10b981';
      warnEl.classList.add('hidden');
      return;
    }

    accEl.textContent = acc.toFixed(1) + '%';
    barEl.style.width = Math.min(100, Math.max(0, acc)) + '%';
    if (acc < 60) {
      barEl.style.backgroundColor = '#ef4444';
      warnEl.classList.remove('hidden');
    } else {
      barEl.style.backgroundColor = '#10b981';
      warnEl.classList.add('hidden');
    }
  }

  // ==================== RESULT SCREEN ====================
  function renderResultScreen(res) {
    showScreen('result');

    const card = document.getElementById('result-card');
    const siren = document.getElementById('result-siren');
    const title = document.getElementById('result-title');
    const subtitle = document.getElementById('result-subtitle');
    const conductorText = document.getElementById('result-conductor-text');
    const statsGrid = document.getElementById('result-stats-grid');
    const standingsWrap = document.getElementById('result-standings-wrap');
    const standingsList = document.getElementById('result-standings-list');
    const mistakesWrap = document.getElementById('result-mistakes-wrap');
    const mistakesList = document.getElementById('result-mistakes-list');

    if (res.isMulti) {
      const winner = res.standings[0];
      const selfIsWinner = winner && winner.isSelf;
      card.classList.toggle('arrested', res.arrested);
      siren.classList.toggle('hidden', !res.arrested);

      if (selfIsWinner && !res.arrested) {
        SoundFX.passFanfare();
        title.textContent = '🏆 優勝＆運転免許交付！';
        subtitle.textContent = 'オンライン対戦で堂々の1位ゴール！正答率も60%以上クリア！';
      } else if (selfIsWinner && res.arrested) {
        SoundFX.siren();
        title.textContent = '🏆 1位ゴール…だが現行犯逮捕！';
        subtitle.textContent = '点数はトップだが正答率60%未満のため、無免許の車掌に運転させた罪で連行！';
      } else if (res.arrested) {
        SoundFX.siren();
        title.textContent = '🚨 終点到着＆現行犯逮捕！';
        subtitle.textContent = '優勝は ' + (winner ? winner.name : '') + '。さらにあなたは正答率60%未満で逮捕！';
      } else {
        SoundFX.passFanfare();
        title.textContent = '🏁 オンライン路線 完走！';
        subtitle.textContent = '優勝は ' + (winner ? winner.name : '') + '！あなたは正答率60%以上で免許は守られました。';
      }
      conductorText.textContent = res.arrested ? pick(ROASTS.arrestResult) : pick(ROASTS.passResult);

      standingsWrap.classList.remove('hidden');
      standingsList.innerHTML = res.standings.map(function (st) {
        return '<div class="standing-row ' + (st.rank === 1 ? 'rank-1' : '') + (st.arrested ? ' is-arrested' : '') + '">' +
          '<div><strong>#' + st.rank + ' ' + RecordRoom.escapeHtml(st.name) + (st.isSelf ? '（あなた）' : '') + '</strong></div>' +
          '<div>スコア <strong>' + st.score + 'pt</strong> ／ 正解 ' + st.correctCount + '/' + res.totalQuestions + ' (' + st.accuracy + '%)</div>' +
          '<div>' + (st.arrested ? '🚨 無免許運転逮捕' : '✅ 合格圏') + '</div>' +
        '</div>';
      }).join('');
    } else {
      standingsWrap.classList.add('hidden');
      card.classList.toggle('arrested', res.arrested);
      siren.classList.toggle('hidden', !res.arrested);

      if (res.arrested) {
        SoundFX.siren();
        title.textContent = '🚨 現行犯逮捕（ゲームオーバー）';
        subtitle.textContent = '正答率が60%未満だったため、無免許の車掌に操縦を任せた容疑で逮捕されました！';
        conductorText.textContent = pick(ROASTS.arrestResult);
      } else {
        SoundFX.passFanfare();
        title.textContent = '🎓 合格！正式運転士免許 交付！';
        subtitle.textContent = '合格基準60%以上を達成し、見事終点まで列車を導きました！';
        conductorText.textContent = pick(ROASTS.passResult);
      }
    }

    statsGrid.innerHTML =
      '<div class="stat-box"><span>正答率 (60%ライン)</span><strong>' + res.accuracy.toFixed(1) + '%</strong></div>' +
      '<div class="stat-box"><span>正解 / 全問題</span><strong>' + res.correctCount + ' / ' + res.totalQuestions + '</strong></div>' +
      '<div class="stat-box"><span>獲得スコア</span><strong>' + res.score + ' pt</strong></div>' +
      '<div class="stat-box"><span>総プレイ時間</span><strong>' + RecordRoom.formatDuration(res.totalTimeMs) + '</strong></div>';

    if (res.mistakes && res.mistakes.length > 0) {
      mistakesWrap.classList.remove('hidden');
      mistakesList.innerHTML = res.mistakes.map(function (m) {
        const sec = (m.elapsedMs / 1000).toFixed(1);
        return '<div class="mistake-card">' +
          '<div class="mistake-meta">' +
            '<span class="mistake-type-badge ' + (m.outcome === 'timeout' ? 'timeout' : '') + '">' + (m.outcome === 'timeout' ? '⏱ 時間切れ' : '❌ 誤答') + '</span>' +
            '<span>解答時間: <strong>' + sec + '秒</strong></span>' +
          '</div>' +
          '<strong>' + RecordRoom.escapeHtml(m.question) + '</strong>' +
          '<div class="muted">正解: ' + RecordRoom.escapeHtml(m.choices[m.correctIndex]) + '</div>' +
          '<div class="mistake-explanation">' + RecordRoom.escapeHtml(m.detailedExplanation || m.briefExplanation) + '</div>' +
        '</div>';
      }).join('');
    } else {
      mistakesWrap.classList.add('hidden');
    }

    const retryBtn = document.getElementById('btn-result-retry');
    if (res.isMulti) {
      retryBtn.textContent = res.isHost ? '🚃 ロビーに戻って再戦する' : '⏳ ホストの再戦操作を待つ / ホームへ';
    } else {
      retryBtn.textContent = '🚃 もう一度出発する';
    }
  }

  // ==================== EVENT LISTENERS ====================
  document.getElementById('btn-go-home').addEventListener('click', leaveToHome);
  document.getElementById('btn-result-home').addEventListener('click', leaveToHome);
  document.getElementById('btn-records-back').addEventListener('click', leaveToHome);
  document.getElementById('btn-leave-lobby').addEventListener('click', leaveToHome);

  document.getElementById('btn-sound-toggle').addEventListener('click', function () {
    const on = SoundFX.toggle();
    this.textContent = on ? '🔊 効果音 ON' : '🔇 効果音 OFF';
    this.setAttribute('aria-pressed', String(on));
  });

  document.getElementById('btn-open-records-top').addEventListener('click', function () {
    stopTimers();
    closeSse();
    showScreen('records');
  });
  document.getElementById('btn-open-records-home').addEventListener('click', function () {
    showScreen('records');
  });
  document.getElementById('btn-result-records').addEventListener('click', function () {
    stopTimers();
    closeSse();
    showScreen('records');
  });

  // Solo course buttons
  document.querySelectorAll('[data-solo-course]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const size = parseInt(btn.getAttribute('data-solo-course'), 10);
      startSoloGame(size, null, 'solo');
    });
  });

  // Online buttons
  document.getElementById('btn-create-10').addEventListener('click', function () { createOnlineRoom(10); });
  document.getElementById('btn-create-100').addEventListener('click', function () { createOnlineRoom(100); });
  document.getElementById('btn-join-room').addEventListener('click', joinOnlineRoom);
  document.getElementById('btn-refresh-rooms').addEventListener('click', refreshWaitingRooms);

  document.getElementById('btn-copy-code').addEventListener('click', function () {
    const code = document.getElementById('lobby-room-code').textContent;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(code).catch(function () {});
    }
    this.textContent = '✅ コピー完了';
    const selfBtn = this;
    setTimeout(function () { selfBtn.textContent = '📋 コードをコピー'; }, 1500);
  });

  document.getElementById('btn-lobby-course-10').addEventListener('click', function () {
    apiJson('/api/rooms/' + encodeURIComponent(state.multi.roomCode) + '/settings', 'POST', {
      playerId: state.multi.playerId,
      courseSize: 10
    }).then(onMultiRoomState).catch(function () {});
  });

  document.getElementById('btn-lobby-course-100').addEventListener('click', function () {
    apiJson('/api/rooms/' + encodeURIComponent(state.multi.roomCode) + '/settings', 'POST', {
      playerId: state.multi.playerId,
      courseSize: 100
    }).then(onMultiRoomState).catch(function () {});
  });

  document.getElementById('btn-start-online').addEventListener('click', function () {
    apiJson('/api/rooms/' + encodeURIComponent(state.multi.roomCode) + '/start', 'POST', {
      playerId: state.multi.playerId
    }).then(onMultiRoomState).catch(function (e) {
      alert(e.message);
    });
  });

  // Choices click
  document.querySelectorAll('#choices-grid .choice-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const idx = parseInt(btn.getAttribute('data-choice'), 10);
      if (state.mode === 'multi') {
        submitMultiAnswer(idx);
      } else {
        handleSoloChoice(idx);
      }
    });
  });

  // Intermission next
  document.getElementById('btn-next-question').addEventListener('click', function () {
    if (state.mode === 'multi') {
      submitMultiNext();
    } else {
      advanceSoloNext();
    }
  });

  // Result retry
  document.getElementById('btn-result-retry').addEventListener('click', function () {
    if (state.mode === 'multi') {
      const room = state.multi.room;
      const self = room && room.players.find(function (p) { return p.isSelf; });
      if (self && self.isHost) {
        apiJson('/api/rooms/' + encodeURIComponent(state.multi.roomCode) + '/rematch', 'POST', {
          playerId: state.multi.playerId
        }).then(onMultiRoomState).catch(leaveToHome);
      } else {
        leaveToHome();
      }
    } else if (state.mode === 'revenge') {
      const ids = RecordRoom.getUniqueMistakeQuestionIds();
      const qList = (window.IT_QUESTIONS || []).filter(function (q) { return ids.indexOf(q.id) >= 0; });
      if (qList.length > 0) startSoloGame(qList.length, shuffle(qList), 'revenge');
      else leaveToHome();
    } else {
      startSoloGame(state.courseSize, null, 'solo');
    }
  });

  // Record room filters & revenge drive
  document.querySelectorAll('.filter-chip').forEach(function (chip) {
    chip.addEventListener('click', function () {
      document.querySelectorAll('.filter-chip').forEach(function (c) { c.classList.remove('active'); });
      chip.classList.add('active');
      state.recordFilter = chip.getAttribute('data-filter');
      RecordRoom.renderRecordRoom(state.recordFilter);
    });
  });

  document.getElementById('btn-revenge-drive').addEventListener('click', function () {
    const ids = RecordRoom.getUniqueMistakeQuestionIds();
    const qList = (window.IT_QUESTIONS || []).filter(function (q) { return ids.indexOf(q.id) >= 0; });
    if (qList.length === 0) return;
    startSoloGame(qList.length, shuffle(qList), 'revenge');
  });

  document.getElementById('btn-clear-records').addEventListener('click', function () {
    if (confirm('車掌の記録室に保存された学習履歴をすべて削除しますか？')) {
      RecordRoom.clearAll();
      RecordRoom.renderRecordRoom(state.recordFilter);
      RecordRoom.renderHomeSummary();
    }
  });

  // Keyboard shortcuts (1-4 to answer, Enter/Space to advance)
  document.addEventListener('keydown', function (ev) {
    if (state.activeScreen !== 'game') return;
    if (ev.key >= '1' && ev.key <= '4') {
      const idx = parseInt(ev.key, 10) - 1;
      const btn = document.querySelector('#choices-grid .choice-btn[data-choice="' + idx + '"]');
      if (btn && !btn.disabled) btn.click();
    } else if (ev.key === 'Enter' || ev.key === ' ') {
      const inter = document.getElementById('intermission-panel');
      const nextBtn = document.getElementById('btn-next-question');
      if (inter && !inter.classList.contains('hidden') && nextBtn && !nextBtn.disabled) {
        ev.preventDefault();
        nextBtn.click();
      }
    }
  });

  // Initial render
  RecordRoom.renderHomeSummary();
  refreshWaitingRooms();
})();
