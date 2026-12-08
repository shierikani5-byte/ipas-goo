window.RecordRoom = (function () {
  const STORAGE_KEY = 'it_passport_go_conductor_records_v1';

  function loadData() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.mistakes) && Array.isArray(parsed.runs)) {
          return parsed;
        }
      }
    } catch (e) {
      // ignore parse errors
    }
    return {
      runs: [],
      mistakes: [],
      categoryStats: {
        strategy: { attempts: 0, correct: 0, totalTimeMs: 0 },
        management: { attempts: 0, correct: 0, totalTimeMs: 0 },
        technology: { attempts: 0, correct: 0, totalTimeMs: 0 }
      }
    };
  }

  function saveData(data) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      // ignore storage quota errors
    }
  }

  function formatDuration(ms) {
    const totalSec = Math.max(0, Math.round(ms / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    if (mins === 0) return secs + '秒';
    return mins + '分' + (secs < 10 ? '0' : '') + secs + '秒';
  }

  function formatDateTime(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    const m = d.getMonth() + 1;
    const day = d.getDate();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return m + '/' + day + ' ' + hh + ':' + mm;
  }

  function catLabel(cat) {
    if (cat === 'strategy') return 'ストラテジ系';
    if (cat === 'management') return 'マネジメント系';
    if (cat === 'technology') return 'テクノロジ系';
    return cat;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function recordQuestionAttempt(category, isCorrect, elapsedMs) {
    const data = loadData();
    if (!data.categoryStats[category]) {
      data.categoryStats[category] = { attempts: 0, correct: 0, totalTimeMs: 0 };
    }
    data.categoryStats[category].attempts += 1;
    if (isCorrect) data.categoryStats[category].correct += 1;
    data.categoryStats[category].totalTimeMs += Math.max(0, elapsedMs || 0);
    saveData(data);
  }

  function recordMistake(entry) {
    const data = loadData();
    data.mistakes.unshift({
      recordedAt: new Date().toISOString(),
      questionId: entry.questionId,
      category: entry.category,
      subcategory: entry.subcategory,
      question: entry.question,
      choices: entry.choices,
      chosenIndex: entry.chosenIndex,
      correctIndex: entry.correctIndex,
      elapsedMs: entry.elapsedMs,
      totalRunMs: entry.totalRunMs || entry.elapsedMs,
      outcome: entry.outcome, // 'wrong' | 'timeout'
      mode: entry.mode, // 'solo' | 'multi' | 'revenge'
      courseSize: entry.courseSize,
      roast: entry.roast || '',
      briefExplanation: entry.briefExplanation || '',
      detailedExplanation: entry.detailedExplanation || ''
    });
    if (data.mistakes.length > 500) {
      data.mistakes = data.mistakes.slice(0, 500);
    }
    saveData(data);
  }

  function recordRun(run) {
    const data = loadData();
    data.runs.unshift({
      finishedAt: new Date().toISOString(),
      mode: run.mode,
      courseSize: run.courseSize,
      totalQuestions: run.totalQuestions,
      correctCount: run.correctCount,
      accuracy: run.accuracy,
      arrested: run.arrested,
      totalTimeMs: run.totalTimeMs,
      score: run.score || 0
    });
    if (data.runs.length > 200) {
      data.runs = data.runs.slice(0, 200);
    }
    saveData(data);
  }

  function clearAll() {
    localStorage.removeItem(STORAGE_KEY);
  }

  function getSummary() {
    const data = loadData();
    let totalAttempts = 0;
    let totalCorrect = 0;
    let totalTimeMs = 0;
    Object.keys(data.categoryStats).forEach(function (k) {
      const st = data.categoryStats[k];
      totalAttempts += st.attempts || 0;
      totalCorrect += st.correct || 0;
      totalTimeMs += st.totalTimeMs || 0;
    });
    const totalPlayMs = data.runs.reduce(function (acc, r) {
      return acc + (r.totalTimeMs || 0);
    }, 0);
    const avgSec = totalAttempts > 0 ? (totalTimeMs / totalAttempts / 1000).toFixed(1) : '0.0';
    const accuracy = totalAttempts > 0 ? ((totalCorrect / totalAttempts) * 100).toFixed(1) : '--';
    return {
      runCount: data.runs.length,
      mistakeCount: data.mistakes.length,
      totalAttempts: totalAttempts,
      totalCorrect: totalCorrect,
      accuracy: accuracy,
      avgSec: avgSec,
      totalPlayMs: totalPlayMs,
      categoryStats: data.categoryStats,
      mistakes: data.mistakes
    };
  }

  function getUniqueMistakeQuestionIds() {
    const data = loadData();
    const seen = {};
    const ids = [];
    data.mistakes.forEach(function (m) {
      if (m.questionId && !seen[m.questionId]) {
        seen[m.questionId] = true;
        ids.push(m.questionId);
      }
    });
    return ids;
  }

  function renderHomeSummary() {
    const s = getSummary();
    const badge = document.getElementById('top-mistake-badge');
    if (badge) badge.textContent = String(s.mistakeCount);

    const box = document.getElementById('home-record-summary');
    if (!box) return;
    box.innerHTML =
      '<div class="summary-mini-stat"><strong>' + s.mistakeCount + '件</strong><span>保存されたミス・時間切れ</span></div>' +
      '<div class="summary-mini-stat"><strong>' + (s.totalPlayMs > 0 ? formatDuration(s.totalPlayMs) : '0秒') + '</strong><span>累計運転（学習）時間</span></div>' +
      '<div class="summary-mini-stat"><strong>' + (s.accuracy === '--' ? '--' : s.accuracy + '%') + '</strong><span>通算正答率（目標60%↑）</span></div>' +
      '<div class="summary-mini-stat"><strong>' + s.avgSec + '秒</strong><span>平均解答時間 / 72秒基準</span></div>';
  }

  function renderRecordRoom(activeFilter) {
    const s = getSummary();
    const overviewEl = document.getElementById('records-overview');
    const barsEl = document.getElementById('records-category-bars');
    const adviceEl = document.getElementById('records-conductor-advice');
    const listEl = document.getElementById('records-mistake-list');
    const revengeBtn = document.getElementById('btn-revenge-drive');

    if (revengeBtn) {
      const uniqueCount = getUniqueMistakeQuestionIds().length;
      revengeBtn.disabled = uniqueCount === 0;
      revengeBtn.textContent = uniqueCount > 0
        ? '🔥 苦手問題だけで復習運転（' + uniqueCount + '問）'
        : '🔥 復習対象の苦手問題なし';
    }

    overviewEl.innerHTML =
      '<div class="stat-box"><span>累計運転回数</span><strong>' + s.runCount + '回</strong></div>' +
      '<div class="stat-box"><span>累計プレイ時間</span><strong>' + formatDuration(s.totalPlayMs) + '</strong></div>' +
      '<div class="stat-box"><span>通算正答率</span><strong>' + (s.accuracy === '--' ? '--' : s.accuracy + '%') + '</strong></div>' +
      '<div class="stat-box"><span>平均解答時間 (基準72秒)</span><strong>' + s.avgSec + '秒</strong></div>';

    let weakestCat = null;
    let weakestRate = 999;
    let barsHtml = '';
    ['strategy', 'management', 'technology'].forEach(function (cat) {
      const st = s.categoryStats[cat] || { attempts: 0, correct: 0, totalTimeMs: 0 };
      const rate = st.attempts > 0 ? Math.round((st.correct / st.attempts) * 1000) / 10 : 0;
      const avg = st.attempts > 0 ? (st.totalTimeMs / st.attempts / 1000).toFixed(1) : '--';
      if (st.attempts > 0 && rate < weakestRate) {
        weakestRate = rate;
        weakestCat = cat;
      }
      const barColor = st.attempts === 0 ? '#334155' : (rate >= 60 ? '#10b981' : '#ef4444');
      barsHtml +=
        '<div class="cat-bar-row">' +
          '<div class="cat-bar-meta">' +
            '<span>' + catLabel(cat) + '（' + st.correct + '/' + st.attempts + '問正解）</span>' +
            '<span>正答率 ' + (st.attempts > 0 ? rate + '%' : '--') + ' ／ 平均 ' + avg + '秒</span>' +
          '</div>' +
          '<div class="cat-bar-track">' +
            '<div class="cat-bar-fill" style="width:' + (st.attempts > 0 ? rate : 0) + '%; background:' + barColor + ';"></div>' +
          '</div>' +
        '</div>';
    });
    barsEl.innerHTML = barsHtml;

    if (s.totalAttempts === 0) {
      adviceEl.textContent = '車掌「まだ走行記録がないな。まずは10問コースに出発して、お前の実力を見せてみろ！」';
    } else if (parseFloat(s.avgSec) > 55) {
      adviceEl.textContent = '車掌「1問あたり平均 ' + s.avgSec + ' 秒はギリギリすぎるぞ！本番は72秒だ、迷う用語をここで叩き込め！」';
    } else if (weakestCat && weakestRate < 60) {
      adviceEl.textContent = '車掌「おい運転士、『' + catLabel(weakestCat) + '』が正答率 ' + weakestRate + '% で赤点（逮捕レベル）だぞ！下の解説を読んで復習運転しろ！」';
    } else {
      adviceEl.textContent = '車掌「悪くない運転ペース（平均 ' + s.avgSec + ' 秒）だ。だが油断して誤答ゼロを怠るなよ。記録したミスを潰せば合格確実だ！」';
    }

    const filtered = s.mistakes.filter(function (m) {
      if (activeFilter === 'wrong') return m.outcome === 'wrong';
      if (activeFilter === 'timeout') return m.outcome === 'timeout';
      if (activeFilter === 'strategy' || activeFilter === 'management' || activeFilter === 'technology') {
        return m.category === activeFilter;
      }
      return true;
    });

    if (filtered.length === 0) {
      listEl.innerHTML = '<div class="mistake-card"><p class="muted">該当するミス・時間切れ記録はありません。</p></div>';
      return;
    }

    listEl.innerHTML = filtered.map(function (m) {
      const sec = (m.elapsedMs / 1000).toFixed(1);
      const isTimeout = m.outcome === 'timeout';
      const chosenText = isTimeout
        ? '時間切れ（車掌が無免許代打）'
        : (m.choices && m.choices[m.chosenIndex] ? m.choices[m.chosenIndex] : '不明');
      const correctText = m.choices && m.choices[m.correctIndex] ? m.choices[m.correctIndex] : '';
      const modeText = m.mode === 'multi' ? 'オンライン対戦' : (m.mode === 'revenge' ? '復習運転' : '1人プレイ');

      return (
        '<article class="mistake-card">' +
          '<div class="mistake-meta">' +
            '<span class="mistake-type-badge ' + (isTimeout ? 'timeout' : '') + '">' + (isTimeout ? '⏱ 72秒タイムオーバー' : '❌ 誤答') + '</span>' +
            '<span class="q-cat-badge cat-' + escapeHtml(m.category) + '">' + catLabel(m.category) + '</span>' +
            '<span class="muted">' + escapeHtml(m.subcategory) + '</span>' +
            '<span class="muted">｜ 解答時間: <strong>' + sec + '秒</strong></span>' +
            '<span class="muted">｜ ' + modeText + '(' + m.courseSize + '問)</span>' +
            '<span class="muted" style="margin-left:auto;">' + formatDateTime(m.recordedAt) + '</span>' +
          '</div>' +
          '<h4>' + escapeHtml(m.question) + '</h4>' +
          '<div class="mistake-compare">' +
            '<div class="compare-box wrong"><strong>あなたの操作：</strong>' + escapeHtml(chosenText) + '</div>' +
            '<div class="compare-box correct"><strong>正解：</strong>' + escapeHtml(correctText) + '</div>' +
          '</div>' +
          '<div class="mistake-explanation">' +
            '<strong>👮‍♂️ 車掌の記録メモ：</strong>' + escapeHtml(m.roast) + '<br />' +
            '<strong>📘 詳しい解説：</strong>' + escapeHtml(m.detailedExplanation || m.briefExplanation) +
          '</div>' +
        '</article>'
      );
    }).join('');
  }

  return {
    recordQuestionAttempt: recordQuestionAttempt,
    recordMistake: recordMistake,
    recordRun: recordRun,
    clearAll: clearAll,
    getSummary: getSummary,
    getUniqueMistakeQuestionIds: getUniqueMistakeQuestionIds,
    renderHomeSummary: renderHomeSummary,
    renderRecordRoom: renderRecordRoom,
    formatDuration: formatDuration,
    catLabel: catLabel,
    escapeHtml: escapeHtml
  };
})();
