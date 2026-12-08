window.SoundFX = (function () {
  let enabled = true;
  let ctx = null;

  function getCtx() {
    if (!enabled) return null;
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        ctx = new AudioCtx();
      }
    }
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(function () {});
    }
    return ctx;
  }

  function tone(freq, duration, type, delay, volume) {
    const c = getCtx();
    if (!c) return;
    const now = c.currentTime + (delay || 0);
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(volume || 0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  return {
    isEnabled: function () {
      return enabled;
    },
    toggle: function () {
      enabled = !enabled;
      return enabled;
    },
    departure: function () {
      tone(523.25, 0.14, 'triangle', 0, 0.13);
      tone(659.25, 0.14, 'triangle', 0.12, 0.13);
      tone(783.99, 0.28, 'triangle', 0.24, 0.15);
    },
    correct: function () {
      tone(659.25, 0.1, 'sine', 0, 0.14);
      tone(880.0, 0.24, 'sine', 0.09, 0.16);
    },
    wrong: function () {
      tone(190, 0.16, 'sawtooth', 0, 0.12);
      tone(145, 0.26, 'sawtooth', 0.14, 0.13);
    },
    assist: function () {
      tone(440, 0.12, 'square', 0, 0.08);
      tone(370, 0.12, 'square', 0.13, 0.08);
      tone(311, 0.28, 'square', 0.26, 0.09);
    },
    hint: function () {
      tone(740, 0.09, 'sine', 0, 0.08);
      tone(987, 0.16, 'sine', 0.08, 0.09);
    },
    tickWarn: function () {
      tone(880, 0.05, 'sine', 0, 0.05);
    },
    siren: function () {
      for (let i = 0; i < 4; i++) {
        tone(760, 0.22, 'sawtooth', i * 0.44, 0.09);
        tone(560, 0.22, 'sawtooth', i * 0.44 + 0.22, 0.09);
      }
    },
    passFanfare: function () {
      tone(523.25, 0.13, 'triangle', 0, 0.14);
      tone(659.25, 0.13, 'triangle', 0.12, 0.14);
      tone(783.99, 0.13, 'triangle', 0.24, 0.14);
      tone(1046.5, 0.4, 'triangle', 0.36, 0.16);
    }
  };
})();
