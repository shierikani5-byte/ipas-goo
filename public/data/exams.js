window.EXAM_CONFIGS = {
  it_passport: {
    id: 'it_passport',
    name: 'ITパスポート試験',
    shortName: 'ITパスポート',
    lineName: 'ITパスポート本線',
    badgeText: '72s EXPRESS',
    totalMinutes: 120,
    fullQuestionCount: 100,
    quickQuestionCount: 10,
    secondsPerQuestion: 72,
    passRate: 60,
    choicesCount: 4,
    description: '120分・全100問（四肢択一）。合格基準60%以上。IT社会のパスポートとなる基礎知識を問う国家試験。',
    categories: {
      strategy: 'ストラテジ系',
      management: 'マネジメント系',
      technology: 'テクノロジ系'
    }
  },
  kanken_pre2: {
    id: 'kanken_pre2',
    name: '日本漢字能力検定 準2級',
    shortName: '漢検準2級',
    lineName: '漢検準2級 Rapid Line',
    badgeText: '30s RAPID',
    totalMinutes: 60,
    fullQuestionCount: 120,
    quickQuestionCount: 10,
    secondsPerQuestion: 30,
    passRate: 70,
    choicesCount: 4,
    description: '60分・約120問（1問30秒の高速運転！）。合格基準は厳しめの70%程度（140/200点）。高校在学程度の漢字力。',
    categories: {
      kanken_read: '読み・音訓',
      kanken_idiom: '四字熟語・熟語',
      kanken_meaning: '対義語・類義語・同音',
      kanken_structure: '部首・画数・送り仮名'
    }
  },
  otsu4: {
    id: 'otsu4',
    name: '危険物取扱者 乙種第4類',
    shortName: '危険物乙4',
    lineName: '危険物乙4 特急ライン',
    badgeText: '205s HAZARD',
    totalMinutes: 120,
    fullQuestionCount: 35,
    quickQuestionCount: 10,
    secondsPerQuestion: 205,
    passRate: 60,
    choicesCount: 5,
    description: '120分・全35問（五肢択一）。1問205秒でじっくり見極めろ！合格基準は全体・各科目とも60%以上。',
    categories: {
      otsu4_law: '危険物に関する法令',
      otsu4_phys: '基礎的な物理・化学',
      otsu4_prop: '性質・火災予防・消火'
    }
  },
  denki1: {
    id: 'denki1',
    name: '第一種電気工事士（学科）',
    shortName: '第一種電工',
    lineName: '第一種電工 高圧線',
    badgeText: '168s HIGH-V',
    totalMinutes: 140,
    fullQuestionCount: 50,
    quickQuestionCount: 10,
    secondsPerQuestion: 168,
    passRate: 60,
    choicesCount: 4,
    description: '140分・全50問（四肢択一）。1問168秒。高圧受電設備や工場・ビル電気工事の知識を問う国家資格。',
    categories: {
      denki_theory: '電気理論・計算',
      denki_equip: '高圧機器・配電・施工',
      denki_law: '法規・検査',
      denki_wiring: '配線図・制御'
    }
  },
  denki2: {
    id: 'denki2',
    name: '第二種電気工事士（学科）',
    shortName: '第二種電工',
    lineName: '第二種電工 低圧線',
    badgeText: '144s LOW-V',
    totalMinutes: 120,
    fullQuestionCount: 50,
    quickQuestionCount: 10,
    secondsPerQuestion: 144,
    passRate: 60,
    choicesCount: 4,
    description: '120分・全50問（四肢択一）。1問144秒。一般住宅や小規模店舗（600V以下）の電気工事の基礎知識。',
    categories: {
      denki_theory: '電気の基礎理論',
      denki_equip: '配電・機器・施工方法',
      denki_law: '電気関係法規・検査',
      denki_wiring: '配線図・複線図'
    }
  }
};

window.EXAM_ORDER = ['it_passport', 'kanken_pre2', 'otsu4', 'denki1', 'denki2'];
window.EXAM_QUESTION_BANKS = window.EXAM_QUESTION_BANKS || {};
