/* 계산 로직(Calc)과 화면 연결 도우미(UI). 각 도구 페이지의 인라인 스크립트가 이 둘을 사용한다. */
(function (global) {
  'use strict';

  const DAY = 86400000;
  const PYEONG = 400 / 121; // 1평 = 3.305785...㎡

  // ---------- 날짜 ----------
  function toUTC(d) { return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); }
  function parseDate(s) {
    if (!s) return null;
    const [y, m, d] = s.split('-').map(Number);
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d);
  }
  function daysBetween(a, b) { return Math.round((toUTC(b) - toUTC(a)) / DAY); }
  function addDays(d, n) { const r = new Date(d); r.setDate(r.getDate() + n); return r; }
  // 말일 보정: 1월 31일 + 1개월 = 2월 28(29)일
  function addMonths(d, n) {
    const y = d.getFullYear(), m = d.getMonth() + n;
    const last = new Date(y, m + 1, 0).getDate();
    return new Date(y, m, Math.min(d.getDate(), last));
  }
  function fullYears(from, to) {
    let y = to.getFullYear() - from.getFullYear();
    if (to.getMonth() < from.getMonth() || (to.getMonth() === from.getMonth() && to.getDate() < from.getDate())) y--;
    return y;
  }
  function fullMonths(from, to) {
    let m = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth();
    if (to.getDate() < from.getDate()) m--;
    return m;
  }
  function fmtDate(d) {
    const w = '일월화수목금토'[d.getDay()];
    return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${w})`;
  }

  // ---------- 직장·급여 ----------
  // end는 퇴사일(마지막 근무일의 다음 날)
  function severance(o) {
    const days = daysBetween(o.start, o.end);
    const days3m = daysBetween(addMonths(o.end, -3), o.end);
    const total3m = o.wage3m + (o.bonusYear || 0) * 3 / 12 + (o.leavePay || 0) * 3 / 12;
    const avgDaily = total3m / days3m;
    return { days, eligible: days >= 365, days3m, total3m, avgDaily, amount: avgDaily * 30 * days / 365 };
  }

  function annualLeave(start, ref) {
    const years = fullYears(start, ref);
    if (years < 1) {
      const months = Math.min(11, Math.max(0, fullMonths(start, ref)));
      return { years: 0, months, days: months, firstYear: true };
    }
    return { years, days: Math.min(25, 15 + Math.floor((years - 1) / 2)), firstYear: false };
  }

  // 주 15시간 이상이면 (주 소정근로시간 / 40) × 8시간, 40시간 초과분은 반영하지 않음
  function weeklyHolidayHours(h) { return h >= 15 ? Math.min(h, 40) / 40 * 8 : 0; }
  function monthlyHours(h) { return Math.round((h + weeklyHolidayHours(h)) * 365 / 7 / 12); }

  // 연도별 최저시급 (고용노동부 고시: 2026년 10,320원, 2027년 10,700원 — 2026-08-05 고시)
  const MIN_WAGE = { 2026: 10320, 2027: 10700 };
  // 그 해에 적용되는 최저시급. 아직 고시되지 않은 해는 마지막으로 알려진 값
  function minWage(year) {
    const ys = Object.keys(MIN_WAGE).map(Number).sort((a, b) => a - b);
    let v = MIN_WAGE[ys[0]];
    ys.forEach(y => { if (y <= year) v = MIN_WAGE[y]; });
    return v;
  }
  // 시급이 올해·내년 최저시급에 못 미치는지 알려 주는 안내문 (today: Date)
  function minWageNotes(hourly, today) {
    const y = today.getFullYear(), cur = minWage(y), next = MIN_WAGE[y + 1];
    const out = [];
    if (hourly < cur) out.push(y + '년 최저시급(' + comma(cur) + '원)보다 낮습니다.');
    else if (next && hourly < next) out.push(y + '년 기준으로는 괜찮지만, ' + (y + 1) + '년 1월 1일부터 적용되는 최저시급(' + comma(next) + '원)보다 낮습니다. 1월 근무분부터 올려야 합니다.');
    return out;
  }

  // 구직급여 (고용보험법 제45조④·제46조, 시행령 제68조 — law.go.kr 2026-12-08 확인)
  // 상한: 기초일액 상한 113,500원 × 60% = 68,100원 (2026-01-01 이후 이직자, 2027년분 개정 공포 전)
  // 하한: 이직일 당시 최저시급 × 1일 소정근로시간 × 80%. 제46조②에 따라 하한이 상한보다 높아도 하한을 줌
  const UI_RULES = {
    dailyCap: 68100,
    minWage: 10320,           // (예전 코드 호환용) 2026년 최저시급. 계산은 minWage(이직 연도)를 씀
    days: {                   // 소정급여일수 [1년 미만, 1~3년, 3~5년, 5~10년, 10년 이상]
      under50: [120, 150, 180, 210, 240],
      over50: [120, 180, 210, 240, 270],
    },
  };
  // insured: 0~4 (가입기간 구간 인덱스), end: 퇴사일(이직일 다음 날). 이직일 = 마지막 근무일 = end − 1일
  function unemployment(o) {
    const days3m = daysBetween(addMonths(o.end, -3), o.end);
    const avgDaily = o.wage3m / days3m;
    const hours = Math.min(8, Math.max(1, o.dailyHours || 8));
    const leaveYear = addDays(o.end, -1).getFullYear();
    const mw = minWage(leaveYear);
    const floor = Math.floor(mw * 0.8 * hours);
    const raw = avgDaily * 0.6;
    const daily = Math.max(floor, Math.min(raw, UI_RULES.dailyCap));
    const payDays = UI_RULES.days[o.over50 ? 'over50' : 'under50'][o.insured];
    return { days3m, avgDaily, raw, floor, cap: UI_RULES.dailyCap, daily, payDays, total: daily * payDays,
      leaveYear, minWage: mw, floorOverCap: floor > UI_RULES.dailyCap,
      capped: raw > UI_RULES.dailyCap, floored: raw < floor };
  }

  // 육아휴직 급여 (고용보험법 시행령 제95조, 제95조의3, 2025-01-01 시행 기준)
  function parentalLeave(monthlyWage, months, sixPlusSix) {
    const SIX = [2500000, 2500000, 3000000, 3500000, 4000000, 4500000];
    const rows = [];
    let total = 0;
    for (let m = 1; m <= months; m++) {
      let rate, cap;
      if (sixPlusSix && m <= 6) { rate = 1; cap = SIX[m - 1]; }
      else if (m <= 3) { rate = 1; cap = 2500000; }
      else if (m <= 6) { rate = 1; cap = 2000000; }
      else { rate = 0.8; cap = 1600000; }
      const amount = Math.max(700000, Math.min(monthlyWage * rate, cap));
      rows.push({ m, rate, cap, amount });
      total += amount;
    }
    return { rows, total };
  }

  // 주택 중개보수 상한 (공인중개사법 시행규칙 제20조, 2021-10-19 개정)
  const BROKER = {
    sale: [[5e7, 0.006, 250000], [2e8, 0.005, 800000], [9e8, 0.004, 0], [12e8, 0.005, 0], [15e8, 0.006, 0], [Infinity, 0.007, 0]],
    lease: [[5e7, 0.005, 200000], [1e8, 0.004, 300000], [6e8, 0.003, 0], [12e8, 0.004, 0], [15e8, 0.005, 0], [Infinity, 0.006, 0]],
  };
  function brokerage(kind, price, deposit, monthly) {
    let amount = kind === 'sale' ? price : deposit + monthly * 100;
    let rentBase = null;
    if (kind === 'lease' && monthly > 0) {
      rentBase = 100;
      if (amount < 5e7) { amount = deposit + monthly * 70; rentBase = 70; }
    }
    const [, rate, limit] = BROKER[kind].find(([upper]) => amount < upper);
    const raw = amount * rate;
    const fee = limit ? Math.min(raw, limit) : raw;
    return { amount, rate, limit, fee, rentBase };
  }

  // 전월세 전환율 상한 (주택임대차보호법 시행령 제9조) = min(10%, 기준금리 + 2%p)
  const BASE_RATE = { value: 3.25, asOf: '2026-11-26' };
  function legalConversionRate(base) {
    return Math.min(10, (base == null ? BASE_RATE.value : base) + 2);
  }

  // 군 복무기간(개월), 병무청 기준
  const SERVICE = {
    army: ['육군', 18], marine: ['해병대', 18], navy: ['해군', 20], airforce: ['공군', 21],
    reserve: ['상근예비역', 18], social: ['사회복무요원', 21], alternative: ['대체복무요원', 36],
  };
  // 입영일부터 기산: 입영일 + N개월의 전날. 해당 날짜가 없는 달이면 그 달 말일 (민법 제160조)
  function discharge(entry, months) {
    const y = entry.getFullYear(), m = entry.getMonth() + months;
    const last = new Date(y, m + 1, 0).getDate();
    if (entry.getDate() > last) return new Date(y, m, last);
    return addDays(new Date(y, m, entry.getDate()), -1);
  }

  // ---------- 연말정산 (2026년 귀속, 근로소득만 있는 경우) ----------
  // 근거: 소득세법 제47조·제50조·제51조·제55조·제59조~제59조의4, 조세특례제한법 제92조·제95조의2·제126조의2
  // (law.go.kr 2026-11-02 기준 시행 법령. 2026 세제개편안은 2027년 귀속부터라 반영하지 않음)
  const MAN = 10000;
  function earnedIncomeDeduction(g) {
    let d;
    if (g <= 500 * MAN) d = g * 0.7;
    else if (g <= 1500 * MAN) d = 350 * MAN + (g - 500 * MAN) * 0.4;
    else if (g <= 4500 * MAN) d = 750 * MAN + (g - 1500 * MAN) * 0.15;
    else if (g <= 10000 * MAN) d = 1200 * MAN + (g - 4500 * MAN) * 0.05;
    else d = 1475 * MAN + (g - 10000 * MAN) * 0.02;
    return Math.min(d, 2000 * MAN);
  }
  // 기본세율 [상한, 세율, 누적세액]
  const TAX_BRACKETS = [[1400, 0.06, 0], [5000, 0.15, 84], [8800, 0.24, 624], [15000, 0.35, 1536],
    [30000, 0.38, 3706], [50000, 0.40, 9406], [100000, 0.42, 17406], [Infinity, 0.45, 38406]];
  function incomeTax(base) {
    if (base <= 0) return 0;
    let lower = 0;
    for (const [upper, rate, acc] of TAX_BRACKETS) {
      if (base <= upper * MAN) return acc * MAN + (base - lower * MAN) * rate;
      lower = upper;
    }
  }
  function earnedTaxCredit(tax, g) {
    const raw = tax <= 130 * MAN ? tax * 0.55 : 71.5 * MAN + (tax - 130 * MAN) * 0.3;
    let cap;
    if (g <= 3300 * MAN) cap = 74 * MAN;
    else if (g <= 7000 * MAN) cap = Math.max(66 * MAN, 74 * MAN - (g - 3300 * MAN) * 0.008);
    else if (g <= 12000 * MAN) cap = Math.max(50 * MAN, 66 * MAN - (g - 7000 * MAN) / 2);
    else cap = Math.max(20 * MAN, 50 * MAN - (g - 12000 * MAN) / 2);
    return Math.min(raw, cap);
  }
  // 자녀세액공제(소득세법 제59조의2, 법률 제21548호 2026. 4. 21. 개정·부칙 제2조): 본칙 13세 이상, 2026년 9세·2027년 10세·2028년 11세·2029년 12세 이상,
  //   2017년생은 이 경과 규정에서 빠져 13세부터. 결국 2026~2029년에는 2016년생까지, 2030년부터 13세 이상 (2026-12-01 law.go.kr 원문 확인)
  // kids = 기본공제 대상이면서 childCreditAge를 만족하는 자녀·손자녀 수, birth = 올해 출산·입양한 자녀가 몇째인지(0이면 없음, 쌍둥이 등은 배열)
  function childCreditAge(birthYear, taxYear) {
    const y = taxYear || 2026, age = y - birthYear;
    if (y <= 2025) return age >= 8;
    if (y >= 2030 || birthYear === 2017) return age >= 13;
    return age >= 9 + (y - 2026);
  }
  function childTaxCredit(kids, birth) {
    let c = kids <= 0 ? 0 : kids === 1 ? 25 * MAN : 55 * MAN + Math.max(0, kids - 2) * 40 * MAN;
    [].concat(birth || 0).forEach((b) => { c += [0, 30, 50, 70][Math.min(3, b)] * MAN; });
    return c;
  }
  // 신용카드 등 소득공제 (조특법 제126조의2 ②⑩⑪, 2026년 사용분). kids = 20세 이하 자녀등 수
  // 총급여 7천만원 초과면 문화체육사용분은 결제수단에 따라 신용·체크에 들어가야 하므로 culture는 신용카드분으로 본다
  function cardDeduction(o) {
    const g = o.gross, low = g <= 7000 * MAN;
    const market = o.market || 0, transit = o.transit || 0, debit = o.debit || 0;
    const culture = low ? (o.culture || 0) : 0;
    const credit = (o.credit || 0) + (low ? 0 : (o.culture || 0));
    const min = g * 0.25;
    const gross = market * 0.4 + transit * 0.4 + culture * 0.3 + debit * 0.3 + credit * 0.15;
    let minus;
    if (min <= credit) minus = min * 0.15;
    else if (min <= credit + debit + culture) minus = credit * 0.15 + (min - credit) * 0.3;
    else minus = credit * 0.15 + (debit + culture) * 0.3 + (min - credit - debit - culture) * 0.4;
    const amount = Math.max(0, gross - minus);
    const kids = o.kids || 0;
    const limit = (low ? [300, 350, 400] : [250, 275, 300])[Math.min(2, kids)] * MAN;
    const special = Math.min(market * 0.4 + transit * 0.4 + culture * 0.3, (low ? 300 : 200) * MAN);
    const extra = amount > limit ? Math.min(amount - limit, special) : 0;
    return { min, used: o.credit + debit + market + transit + (o.culture || 0), gross, amount, limit, extra,
      deduction: Math.min(amount, limit) + extra };
  }
  // 카드 공제 연말 계획 (조특법 제126조의2 ②⑩⑪, 2026-11-15 law.go.kr 원문 재확인)
  // o: gross, kids, credit, debit, market, transit, culture(지금까지 사용액), plan(남은 기간 쓸 예정 금액)
  // fill(key): 그 결제수단만 더 쓸 때 기본 한도를 다 채우는 데 필요한 최소 추가 사용액(원)
  function cardPlan(o) {
    const base = { gross: o.gross, kids: o.kids || 0, credit: o.credit || 0, debit: o.debit || 0,
      market: o.market || 0, transit: o.transit || 0, culture: o.culture || 0 };
    const now = cardDeduction(base);
    const capped = (r) => Math.min(r.amount, r.limit);
    const fill = (key) => {
      if (now.amount >= now.limit) return 0;
      const amt = (x) => cardDeduction(Object.assign({}, base, { [key]: base[key] + x })).amount;
      let lo = 0, hi = 1;
      while (amt(hi) < now.limit && hi < 1e11) hi *= 2;
      if (amt(hi) < now.limit) return Infinity;
      while (hi - lo > 1) { const m = Math.floor((lo + hi) / 2); if (amt(m) >= now.limit) hi = m; else lo = m; }
      return hi;
    };
    const plan = Math.max(0, o.plan || 0);
    const ifCredit = cardDeduction(Object.assign({}, base, { credit: base.credit + plan }));
    const ifDebit = cardDeduction(Object.assign({}, base, { debit: base.debit + plan }));
    return { now, toMin: Math.max(0, now.min - now.used), room: Math.max(0, now.limit - capped(now)),
      needDebit: fill('debit'), needCredit: fill('credit'), plan, ifCredit, ifDebit };
  }
  // 소득공제 금액이 줄여 주는 세금 (한계세율 × 1.1, 지방소득세 포함). 구간이 바뀌는 경우는 무시한 어림값
  function deductionSaving(d, rate) { return Math.round(Math.max(0, d) * rate * 1.1); }
  // 의료비: 일반(700만원 한도) + 본인·65세 이상·6세 이하·장애인 등(한도 없음), 총급여 3% 초과분의 15%
  function medicalCredit(g, general, special) {
    const th = g * 0.03;
    const base = general >= th ? Math.min(general - th, 700 * MAN) + special : Math.max(0, special - (th - general));
    return base * 0.15;
  }
  // 의료비 세액공제 상세 (소득세법 제59조의4② 법률 제21221호 시행 2026. 7. 1., 시행령 제118조의5 시행 2026. 10. 1., 2026-11-16 law.go.kr 원문 확인)
  // o: gross(총급여), special(본인·6세 이하·65세 이상·장애인·중증질환자 등, 한도 없음), general(그 밖의 기본공제대상자, 700만원 한도),
  //    preemie(미숙아·선천성이상아 20%), ivf(난임시술 30%). 모두 실손보험금을 뺀 금액.
  // 총급여 3%에 모자라는 금액은 일반 → 특정 → 미숙아 → 난임 순으로 뺀다(②1호~4호 단서). taxCap(선택): 공제받을 수 있는 세액 상한
  const MEDICAL = { floorRate: 0.03, generalCap: 700 * MAN, rate: 0.15, preemieRate: 0.2, ivfRate: 0.3, glassesCap: 50 * MAN, postnatalCap: 200 * MAN };
  function medicalDetail(o) {
    const v = (k) => Math.max(0, o[k] || 0);
    const g = Math.max(0, o.gross || 0), floor = g * MEDICAL.floorRate;
    const general = v('general'), special = v('special'), preemie = v('preemie'), ivf = v('ivf');
    const t1 = Math.min(Math.max(0, general - floor), MEDICAL.generalCap);
    let short = Math.max(0, floor - general);
    const take = (x) => { const used = Math.min(x, short); short -= used; return x - used; };
    const t2 = take(special), t3 = take(preemie), t4 = take(ivf);
    const credit = (t1 + t2) * MEDICAL.rate + t3 * MEDICAL.preemieRate + t4 * MEDICAL.ivfRate;
    const total = general + special + preemie + ivf;
    const capped = o.taxCap != null && o.taxCap >= 0 && credit > o.taxCap;
    const national = Math.floor(capped ? o.taxCap : credit);
    const local = Math.floor(national * 0.1);
    return { floor, total, toFloor: Math.max(0, floor - total), overCap: Math.max(0, general - floor - MEDICAL.generalCap),
      t1, t2, t3, t4, credit, capped, national, local, refund: national + local };
  }
  // 맞벌이: 의료비를 실제로 낸 근로자가 공제받는다(시행령 제118조의5① '해당 근로자가 직접 부담'). 배우자 본인 의료비는
  // 상대방이 받으면 일반 의료비(배우자가 65세 이상·장애인·중증질환자 등이면 특정 의료비)가 된다.
  // o: me/sp {gross, self, taxCap, specialPerson}, special, general, preemie, ivf (가족 몫)
  function medicalCouple(o) {
    const fam = { special: o.special || 0, general: o.general || 0, preemie: o.preemie || 0, ivf: o.ivf || 0 };
    const zero = { special: 0, general: 0, preemie: 0, ivf: 0 };
    const claim = (who, other, ownSelf, otherSelf, f) => {
      const x = { gross: who.gross, taxCap: who.taxCap, special: f.special + ownSelf, general: f.general,
        preemie: f.preemie, ivf: f.ivf };
      if (other.specialPerson) x.special += otherSelf; else x.general += otherSelf;
      return medicalDetail(x);
    };
    const me = o.me, sp = o.sp;
    const allMe = claim(me, sp, me.self || 0, sp.self || 0, fam);
    const allSp = claim(sp, me, sp.self || 0, me.self || 0, fam);
    const splitA = [claim(me, sp, me.self || 0, 0, fam), claim(sp, me, sp.self || 0, 0, zero)];
    const splitB = [claim(me, sp, me.self || 0, 0, zero), claim(sp, me, sp.self || 0, 0, fam)];
    const sum = (a) => a[0].refund + a[1].refund;
    const split = sum(splitA) >= sum(splitB) ? { parts: splitA, familyTo: 'me' } : { parts: splitB, familyTo: 'sp' };
    split.refund = sum(split.parts);
    const options = [{ key: 'me', refund: allMe.refund }, { key: 'sp', refund: allSp.refund }, { key: 'split', refund: split.refund }];
    const best = options.reduce((a, b) => (b.refund > a.refund ? b : a));
    return { allMe, allSp, split, best: best.key };
  }
  // 교육비 세액공제 (소득세법 제59조의4③ 법률 제21221호 2025. 12. 23. 개정·부칙 제5조 2026. 1. 1. 이후 지급분,
  //   시행령 제118조의6 대통령령 제36737호 시행 2026. 10. 1. 판, 2026-11-18 law.go.kr 원문 확인)
  // kind: pre(취학 전) · elem · mid · high(1명당 300만원) · univ(대학생 900만원) · self(본인, 한도 없음, 대학원·직업훈련·학자금 상환 포함)
  //       · disabled(장애인 특수교육비, 한도 없음)
  // tuition: 수업료·입학금·급식비·교과서·방과후 등, uniform: 교복(중·고 1명당 50만원), trip: 현장체험학습(초·중·고 1명당 30만원),
  // arts: 9세 미만 또는 2학년 이하 초등학생의 예능 학원·체육시설 월 단위 주 1회 이상 수강료(2026년 지급분부터, lowGrade 필요)
  const EDU = { rate: 0.15, schoolCap: 300 * MAN, univCap: 900 * MAN, uniformCap: 50 * MAN, tripCap: 30 * MAN };
  function eduPerson(p) {
    const v = (k) => Math.max(0, p[k] || 0), k = p.kind;
    const school = k === 'elem' || k === 'mid' || k === 'high';
    const uniform = (k === 'mid' || k === 'high') ? Math.min(v('uniform'), EDU.uniformCap) : 0;
    const trip = school ? Math.min(v('trip'), EDU.tripCap) : 0;
    const arts = k === 'elem' && p.lowGrade ? v('arts') : 0;
    const sum = v('tuition') + uniform + trip + arts;
    const cap = k === 'univ' ? EDU.univCap : (k === 'pre' || school) ? EDU.schoolCap : Infinity;
    const base = Math.min(sum, cap);
    return { kind: k, sum, base, over: sum - base, cutUniform: v('uniform') - uniform, cutTrip: v('trip') - trip, cutArts: v('arts') - arts };
  }
  function eduCredit(o) {
    const persons = (o.people || []).map(eduPerson);
    const base = persons.reduce((a, x) => a + x.base, 0), credit = base * EDU.rate;
    const capped = o.taxCap != null && o.taxCap >= 0 && credit > o.taxCap;
    const national = Math.floor(capped ? o.taxCap : credit), local = Math.floor(national * 0.1);
    return { persons, base, credit, capped, national, local, refund: national + local };
  }
  function yearEndTax(o) {
    const g = o.gross;
    const n = (k) => Math.max(0, o[k] || 0);
    const eid = earnedIncomeDeduction(g);
    const income = Math.max(0, g - eid);
    let personal = 150 * MAN * Math.max(1, n('people')) + 100 * MAN * n('elderly') + 200 * MAN * n('disabled');
    if (o.singleParent) personal += 100 * MAN;
    else if (o.woman && income <= 3000 * MAN) personal += 50 * MAN;
    const pension = n('pension');
    const card = cardDeduction({ gross: g, credit: n('credit'), debit: n('debit'), market: n('market'), transit: n('transit'),
      culture: n('culture'), kids: n('kids20') });
    // 공통 세액공제
    const child = childTaxCredit(n('kids8'), o.birth);
    const pensionRate = g <= 5500 * MAN ? 0.15 : 0.12;
    const savings = Math.min(n('pensionSavings'), 600 * MAN);
    const pensionAcct = Math.min(savings + n('irp'), 900 * MAN) * pensionRate;
    const marriage = o.marriage ? 50 * MAN : 0;
    // 특별공제를 받는 경우(A)와 표준세액공제를 받는 경우(B) 중 세금이 적은 쪽
    function scenario(itemized) {
      const special = itemized ? n('insurance4') : 0;
      const base = Math.max(0, income - personal - pension - special - card.deduction);
      const tax = incomeTax(base);
      const credits = { earned: earnedTaxCredit(tax, g), child, pension: pensionAcct, marriage, insurance: 0, medical: 0,
        education: 0, donation: 0, rent: 0, standard: 0 };
      if (itemized) {
        credits.insurance = Math.min(n('insurance'), 100 * MAN) * 0.12;
        credits.medical = medicalCredit(g, n('medicalGeneral'), n('medicalSpecial'));
        credits.education = n('education') * 0.15;
        const d = n('donation');
        credits.donation = Math.min(d, 1000 * MAN) * 0.15 + Math.max(0, d - 1000 * MAN) * 0.3;
        if (o.rentEligible && g <= 8000 * MAN) credits.rent = Math.min(n('rent'), 1000 * MAN) * (g <= 5500 * MAN ? 0.17 : 0.15);
      } else credits.standard = 13 * MAN;
      const totalCredit = Object.values(credits).reduce((a, b) => a + b, 0);
      const decided = Math.floor(Math.max(0, tax - totalCredit));
      return { itemized, base, tax, credits, totalCredit, decided };
    }
    const A = scenario(true), B = scenario(false);
    const best = B.decided < A.decided ? B : A;
    const local = Math.floor(best.decided * 0.1);
    const r = { gross: g, eid, income, personal, pension, card, A, B, best, decided: best.decided, local };
    if (o.prepaid != null && o.prepaid > 0) {
      const prepaidLocal = o.prepaidLocal != null ? o.prepaidLocal : Math.floor(o.prepaid * 0.1);
      r.refund = o.prepaid - best.decided;
      r.refundLocal = prepaidLocal - local;
      r.refundTotal = r.refund + r.refundLocal;
    }
    return r;
  }

  // 맞벌이 부부: 부양가족을 누가 공제받을 때 두 사람 세금 합계가 가장 적은지 모든 조합을 비교 (2026년 귀속)
  // 소득세법 제50조①3호(거주자와 배우자의 직계존속·형제자매 포함)·③, 제51조, 제53조④⑤(나이는 과세기간 중 해당되는 날이 있으면 적용), 제59조의2, 제59조의4①~③, 시행령 제106조
  // 조특법 제126조의2③·시행령 제121조의2③(직계존비속 카드, 다른 거주자의 기본공제를 받은 자 제외, 형제자매 제외)⑱(카드 한도 자녀)
  // dep: { rel: 'child'|'parent'|'sibling', year(출생연도), disabled, lowIncome(소득금액 100만원 이하), birth(올해 출산·입양 몇째), medical, edu, credit, debit }
  function dependentInfo(d, taxYear) {
    const y = taxYear || 2026, age = y - d.year, low = d.lowIncome !== false, child = d.rel === 'child', parent = d.rel === 'parent';
    const ageOk = !!d.disabled || (child ? age <= 20 : parent ? age >= 60 : age <= 20 || age >= 60);
    const basic = low && ageOk;
    return { age, basic, elderly: basic && age >= 70, disabled: basic && !!d.disabled,
      childCredit: basic && child && childCreditAge(d.year, y), cardKid: basic && child,
      birth: basic && child ? (d.birth || 0) : 0,
      medicalSpecial: !!d.disabled || age >= 65 || age <= 7, // 과세기간 개시일 현재 6세 이하
      eduOk: !parent, cardOk: low && d.rel !== 'sibling' };
  }
  function coupleTax(who, deps, hasSpouse, taxYear) {
    const x = { gross: who.gross, pension: who.pension, insurance4: who.insurance4, irp: who.pensionAcct, woman: who.woman,
      people: 1 + (hasSpouse ? 1 : 0), elderly: 0, disabled: 0, kids20: 0, kids8: 0, birth: [], credit: who.credit || 0, debit: who.debit || 0,
      medicalGeneral: 0, medicalSpecial: who.medical || 0, education: 0, market: 0, transit: 0, culture: 0 };
    deps.forEach((d) => {
      const i = dependentInfo(d, taxYear);
      if (i.basic) x.people++;
      if (i.elderly) x.elderly++;
      if (i.disabled) x.disabled++;
      if (i.cardKid) x.kids20++;
      if (i.childCredit) x.kids8++;
      if (i.birth) x.birth.push(i.birth);
      x[i.medicalSpecial ? 'medicalSpecial' : 'medicalGeneral'] += d.medical || 0;
      if (i.eduOk) x.education += d.edu || 0;
      if (i.cardOk) { x.credit += d.credit || 0; x.debit += d.debit || 0; }
    });
    const r = yearEndTax(x);
    return { decided: r.decided, total: r.decided + r.local, detail: r };
  }
  function coupleDependents(o) {
    const deps = o.deps || [], n = deps.length, ty = o.taxYear;
    const meDep = o.me.gross <= 500 * MAN, spDep = o.sp.gross <= 500 * MAN;
    const run = (mask) => {
      const mine = deps.filter((d, i) => mask >> i & 1), theirs = deps.filter((d, i) => !(mask >> i & 1));
      const me = coupleTax(o.me, mine, spDep && !meDep, ty), sp = coupleTax(o.sp, theirs, meDep && !spDep, ty);
      return { mask, me, sp, total: me.total + sp.total };
    };
    const allMe = run((1 << n) - 1), allSp = run(0);
    let best = allSp.total < allMe.total ? allSp : allMe;
    for (let m = 1; m < (1 << n) - 1; m++) { const r = run(m); if (r.total < best.total) best = r; }
    return { allMe, allSp, best, who: deps.map((d, i) => (best.mask >> i & 1 ? 'me' : 'sp')), info: deps.map((d) => dependentInfo(d, ty)) };
  }
  // 부양가족 기본공제 소득·나이 요건 판단 (2026-12-04 law.go.kr 본문 + 국세상담센터 자주묻는Q&A 확인)
  // 소득세법 제50조①(소득금액 합계액 100만원 이하, 총급여 500만원 이하 근로소득만 있으면 포함, 직계존속 60세 이상·직계비속 20세 이하·형제자매 20세 이하 또는 60세 이상,
  //   장애인은 나이 제한 없음), 제51조①(70세 100만·장애인 200만), 제53조①~⑤(생계, 별거 부모, 나이는 과세기간 중 해당되는 날이 있으면),
  //   제14조③(분리과세: 일용근로, 금융소득 2천만원 이하, 주택임대 2천만원 이하 선택, 기타소득금액 300만원 이하 선택, 사적연금 1,500만원 이하 선택),
  //   제47조의2(연금소득공제), 제59조의4①~④(보험료는 나이·소득 요건 모두, 의료비는 나이·소득 무관, 교육비는 2026년 지급분부터 나이·소득 무관·직계존속 제외, 기부금은 나이 무관)
  //   조특법 제126조의2③(카드: 소득금액 100만원 이하 배우자·직계존비속, 형제자매 제외)
  // 국세상담센터 Q&A: 소득금액 = 종합 + 퇴직 + 양도소득금액, 비과세·분리과세 제외, 퇴직금은 전액이 소득금액, 양도소득금액은 기본공제 250만원 빼기 전,
  //   사적연금 1,500만원 초과라도 15% 분리과세를 고르면 제외(법규과-384, 2025. 2. 26.), 근로 외 소득이 있으면 근로소득금액(총급여 − 근로소득공제)으로 합산
  const DEP = { limit: 100 * MAN, wageOnly: 500 * MAN, finSep: 2000 * MAN, otherSep: 300 * MAN, privateSep: 1500 * MAN };
  // o: { wage(총급여, 일용직 제외), business(사업소득금액), fin(이자·배당 합계), otherPay(기타소득 받은 돈), otherCostRate(필요경비율 0~1),
  //      otherCombine(300만원 이하인데 종합과세로 신고), publicPension(과세 대상 공적연금), privatePension(사적연금 연금수령액), privateCombine(종합과세로 신고),
  //      retire(퇴직금 총액, 비과세 제외), transfer(양도소득금액) }
  function dependentIncome(o) {
    const n = (k) => Math.max(0, o[k] || 0);
    const wage = n('wage'), wageAmt = Math.max(0, wage - Math.round(earnedIncomeDeduction(wage)));
    const fin = n('fin') > DEP.finSep ? n('fin') : 0;
    const otherAmt = Math.round(n('otherPay') * (1 - Math.min(1, Math.max(0, o.otherCostRate || 0))));
    const other = otherAmt > DEP.otherSep || o.otherCombine ? otherAmt : 0;
    const pensionTotal = n('publicPension') + (o.privateCombine ? n('privatePension') : 0);
    const pension = Math.max(0, pensionTotal - Math.round(pensionIncomeDeduction(pensionTotal)));
    const parts = { wage: wageAmt, business: n('business'), fin, other, pension, retire: n('retire'), transfer: n('transfer') };
    const total = Object.values(parts).reduce((a, b) => a + b, 0);
    const nonWage = total - wageAmt, wageOnly = wage > 0 && nonWage === 0;
    const ok = total <= DEP.limit || (wageOnly && wage <= DEP.wageOnly);
    // 남은 여유: 근로소득만 있으면 총급여 기준, 아니면 소득금액 기준
    const room = wageOnly || total === 0 ? (total === 0 && wage === 0 ? DEP.wageOnly : DEP.wageOnly - wage) : DEP.limit - total;
    return { parts, total, wage, wageOnly, ok, room, otherAmt, pensionTotal, separated: { fin: n('fin') > 0 && !fin, other: otherAmt > 0 && !other,
      private: n('privatePension') > 0 && !o.privateCombine } };
  }
  // 관계·나이·생계 요건과 공제 항목. rel: 'spouse'|'child'|'parent'|'sibling', year(출생연도), disabled, together(형제자매가 함께 사는지), incomeOk
  function dependentCheck(o) {
    const y = o.taxYear || 2026, age = y - o.year, rel = o.rel, dis = !!o.disabled, incomeOk = o.incomeOk !== false;
    const ageNeed = rel === 'spouse' ? true : rel === 'child' ? age <= 20 : rel === 'parent' ? age >= 60 : age <= 20 || age >= 60;
    const ageOk = dis || ageNeed;
    const liveOk = rel !== 'sibling' || o.together !== false;
    const relOk = liveOk; // 관계·생계를 갖추면 의료비 공제 대상
    const basic = relOk && ageOk && incomeOk;
    return {
      age, ageOk, ageNeed, liveOk, incomeOk, basic,
      elderly: basic && age >= 70, disabled: basic && dis,
      childCredit: basic && rel === 'child' && childCreditAge(o.year, y),
      insurance: basic,
      medical: relOk,
      education: relOk && (rel !== 'parent' || dis), educationSpecialOnly: relOk && rel === 'parent' && dis,
      card: relOk && incomeOk && rel !== 'sibling',
      donation: relOk && incomeOk,
      amount: basic ? 150 * MAN + (age >= 70 ? 100 * MAN : 0) + (dis ? 200 * MAN : 0) : 0
    };
  }
  // 내 총급여로 이 가족을 올릴 때 줄어드는 세금(지방소득세 포함) 어림: 다른 공제 없이 본인 + 기존 기본공제 인원 기준
  function dependentSaving(gross, chk, base) {
    if (!gross || !chk.basic) return 0;
    const b = Object.assign({ gross, people: 1, elderly: 0, disabled: 0, kids8: 0 }, base || {});
    const w = Object.assign({}, b, { people: b.people + 1, elderly: b.elderly + (chk.elderly ? 1 : 0), disabled: b.disabled + (chk.disabled ? 1 : 0),
      kids8: b.kids8 + (chk.childCredit ? 1 : 0) });
    const r0 = yearEndTax(b), r1 = yearEndTax(w);
    return (r0.decided + r0.local) - (r1.decided + r1.local);
  }
  // 중소기업 취업자 소득세 감면 (2026-12-02 law.go.kr 본문 확인)
  // 조특법 제30조①(법률 제21467호 판): 2026-12-31까지 취업, 취업일부터 3년(청년 5년)이 되는 날이 속하는 달까지, 70%(청년 90%), 과세기간별 200만원 한도
  // 시행령 제27조①(청년 15~34세, 병역 6년까지 빼고 계산)②(임원·최대주주와 가족·일용근로자 등 제외)③(업종)⑧(감면세액 = 산출세액 × 근로/종합 × 감면급여/총급여 × 감면율)
  //   ⑨(근로소득세액공제 = 공제액 × (1 − 감면세액 ÷ 근로소득분 산출세액)). 농특세법 시행령 제4조⑦1호: 제30조 감면은 농특세 비과세
  const SME = { cap: 200 * MAN, youthRate: 0.9, otherRate: 0.7, youthYears: 5, otherYears: 3, lastHire: '2026-12-31', maxMilitaryMonths: 72 };
  function smeAge(birth, contract, militaryMonths) {
    const age = fullYears(birth, contract);
    const mil = Math.min(Math.max(0, militaryMonths || 0), SME.maxMilitaryMonths);
    const adjusted = fullYears(birth, addMonths(contract, -mil));
    return { age, adjusted, youth: age >= 15 && adjusted <= 34, senior: age >= 60 };
  }
  // 감면 마지막 달: 취업일부터 N년이 되는 날(취업일 + N년 − 1일)이 속하는 달의 말일
  function smePeriod(start, youth) {
    const years = youth ? SME.youthYears : SME.otherYears;
    const lastDay = addDays(addMonths(start, years * 12), -1);
    const end = new Date(lastDay.getFullYear(), lastDay.getMonth() + 1, 0);
    const monthsIn = (y) => {
      const a = Math.max(y * 12, start.getFullYear() * 12 + start.getMonth());
      const b = Math.min(y * 12 + 11, end.getFullYear() * 12 + end.getMonth());
      return Math.max(0, b - a + 1);
    };
    return { years, end, monthsIn };
  }
  // o: { gross(총급여), smePay(감면 대상 회사 총급여, 없으면 gross), rate, people(본인 포함 기본공제 인원), insurance(4대보험 등 소득공제 합계), other(근로소득세액공제 말고 다른 세액공제, 기본 13만), tax(산출세액을 알면) }
  function smeEmployee(o) {
    const g = Math.max(0, o.gross || 0);
    const pay = Math.min(g, o.smePay != null ? Math.max(0, o.smePay) : g);
    const eid = earnedIncomeDeduction(g), income = Math.max(0, g - eid);
    const base = Math.max(0, income - 150 * MAN * Math.max(1, o.people || 1) - Math.max(0, o.insurance || 0));
    const tax = o.tax != null && o.tax >= 0 ? o.tax : incomeTax(base);
    const other = o.other != null ? Math.max(0, o.other) : 13 * MAN;
    const raw = g > 0 ? tax * pay / g * o.rate : 0;
    const reduce = Math.min(raw, SME.cap);
    const earnedFull = earnedTaxCredit(tax, g);
    const earnedAfter = tax > 0 ? earnedFull * (tax - reduce) / tax : 0;
    const before = Math.floor(Math.max(0, tax - earnedFull - other));
    const after = Math.floor(Math.max(0, tax - reduce - earnedAfter - other));
    const saving = before - after;
    return { gross: g, pay, eid, income, base, tax, raw, reduce, capped: raw > SME.cap, earnedFull, earnedAfter, other,
      before, after, saving, savingTotal: saving + Math.floor(before * 0.1) - Math.floor(after * 0.1) };
  }

  // 연봉(총급여)에서 국민연금과 건강·장기요양·고용보험 연간 본인 부담액 어림 (매달 같은 금액, 상·하반기 국민연금 상한 다름)
  function yearInsurance(gross) {
    const half = (at) => socialInsurance({ pay: gross / 12, at: parseDate(at) });
    const a = half('2026-01-01'), b = half('2026-07-01');
    return { pension: 6 * (a.pension + b.pension), insurance4: 6 * (a.employee - a.pension + b.employee - b.pension) };
  }

  // ---------- 금융 ----------
  // method: 'annuity'(원리금균등) | 'principal'(원금균등) | 'bullet'(만기일시)
  function loan(P, ratePct, n, method) {
    const r = ratePct / 100 / 12;
    const pmt = r === 0 ? P / n : P * r / (1 - Math.pow(1 + r, -n));
    const rows = [];
    let bal = P, totalInterest = 0;
    for (let k = 1; k <= n; k++) {
      const interest = bal * r;
      let principal;
      if (k === n) principal = bal;
      else if (method === 'annuity') principal = pmt - interest;
      else if (method === 'principal') principal = P / n;
      else principal = 0;
      bal -= principal;
      totalInterest += interest;
      rows.push({ k, payment: principal + interest, principal, interest, balance: Math.max(0, bal) });
    }
    return { rows, totalInterest, totalPayment: P + totalInterest };
  }

  // kind: 'installment'(적금, 매월 amount 납입) | 'deposit'(예금, amount 일시 예치)
  function savings(o) {
    const r = o.ratePct / 100 / 12, n = o.months;
    let principal, interest;
    if (o.kind === 'installment') {
      principal = o.amount * n;
      if (o.compound) {
        interest = 0;
        for (let k = 1; k <= n; k++) interest += o.amount * (Math.pow(1 + r, k) - 1);
      } else {
        interest = o.amount * r * n * (n + 1) / 2;
      }
    } else {
      principal = o.amount;
      interest = o.compound ? o.amount * (Math.pow(1 + r, n) - 1) : o.amount * r * n;
    }
    const tax = Math.floor(interest * o.taxRate);
    return { principal, interest, tax, net: interest - tax, total: principal + interest - tax };
  }

  // ---------- 생활 ----------
  // 2월 29일생은 평년에 2월 28일로 본다
  function birthdayIn(year, birth) {
    const last = new Date(year, birth.getMonth() + 1, 0).getDate();
    return new Date(year, birth.getMonth(), Math.min(birth.getDate(), last));
  }
  function age(birth, ref) {
    let next = birthdayIn(ref.getFullYear(), birth);
    if (toUTC(next) < toUTC(ref)) next = birthdayIn(ref.getFullYear() + 1, birth);
    return {
      man: fullYears(birth, ref),
      year: ref.getFullYear() - birth.getFullYear(),
      counting: ref.getFullYear() - birth.getFullYear() + 1,
      daysLived: daysBetween(birth, ref),
      nextBirthday: next,
      untilBirthday: daysBetween(ref, next),
    };
  }

  // 한국 기준(대한비만학회)
  function bmi(cm, kg) {
    const v = kg / Math.pow(cm / 100, 2);
    let label;
    if (v < 18.5) label = '저체중';
    else if (v < 23) label = '정상';
    else if (v < 25) label = '비만 전단계(과체중)';
    else if (v < 30) label = '1단계 비만';
    else if (v < 35) label = '2단계 비만';
    else label = '3단계 비만(고도비만)';
    const m2 = Math.pow(cm / 100, 2);
    return { value: v, label, normalMin: 18.5 * m2, normalMax: 22.9 * m2 };
  }

  // ---------- 자동차세 (비영업용 승용) ----------
  // 근거: 지방세법 제127조·제128조·제151조, 시행령 제122조·제125조 (2026-11 기준)
  const CAR_TAX = { prepayRate: 0.05, eduRate: 0.3, otherCarTax: 100000 };
  function carCcRate(cc) { return cc <= 1000 ? 80 : cc <= 1600 ? 140 : 200; }
  // 차령: 기산일이 상반기면 과세연도-기산연도+1, 하반기면 1기분은 +0, 2기분은 +1
  function carAge(start, year, half) {
    const n = year - start.getFullYear() + (start.getMonth() < 6 || half === 2 ? 1 : 0);
    return Math.min(12, n);
  }
  // 기분세액 = A/2 - (A/2 × 5%)(n-2), 차령 3년 이상부터 적용
  function carHalfTax(A, n) { return A / 2 - A / 2 * 0.05 * Math.max(0, n - 2); }
  function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }

  // o: { kind: 'cc'|'other', cc, start(Date, 차령기산일), year, month(1|3|6|9) }
  function carTax(o) {
    const other = o.kind === 'other';
    const A = other ? CAR_TAX.otherCarTax : o.cc * carCcRate(o.cc);
    const n1 = other ? 0 : Math.max(0, carAge(o.start, o.year, 1));
    const n2 = other ? 0 : Math.max(0, carAge(o.start, o.year, 2));
    const h1 = other ? A / 2 : carHalfTax(A, n1), h2 = other ? A / 2 : carHalfTax(A, n2);
    const annual = h1 + h2;
    const days = isLeap(o.year) ? 366 : 365;
    const r = CAR_TAX.prepayRate;
    // 납부기한 다음 날~12월 31일 일수: 1월 납부는 2/1부터, 3월 납부는 4/1부터
    const rest = (m) => days - daysBetween(new Date(o.year, 0, 1), new Date(o.year, m, 1));
    let base, deduction;
    if (o.month === 1 || o.month === 3) { base = annual; deduction = annual * rest(o.month) / days * r; }
    else if (o.month === 6) { base = annual; deduction = h2 * r; }
    else if (o.month === 9) { base = h2; deduction = h2 * rest(9) / 184 * r; }
    const edu = (x) => x * CAR_TAX.eduRate;
    const res = { A, rate: other ? 0 : carCcRate(o.cc), n1, n2, h1, h2, annual, edu: edu(annual), total: annual + edu(annual) };
    if (base != null) {
      res.prepay = { base, deduction, tax: base - deduction, edu: edu(base - deduction), pay: (base - deduction) * (1 + CAR_TAX.eduRate),
        saving: deduction * (1 + CAR_TAX.eduRate), effRate: deduction / base };
    }
    return res;
  }

  // ---------- 주택청약 가점 (민영주택 가점제) ----------
  // 근거: 주택공급에 관한 규칙 별표 1 가점제 적용기준 (2024. 12. 18. 개정, 시행 2026. 6. 15. 판 기준)
  // 무주택기간: 만 30세가 되는 날(30세 전 혼인하면 혼인신고일)과 무주택이 된 날 중 늦은 날부터
  function homelessStart(o) {
    let base = addMonths(o.birth, 360);
    if (o.married && o.marriage && o.marriage < base) base = o.marriage;
    return o.homelessSince && o.homelessSince > base ? o.homelessSince : base;
  }
  // 1년 미만 2점, 1년마다 2점씩, 15년 이상 32점
  function homelessPoints(months) { return months < 0 ? 0 : Math.min(32, 2 + 2 * Math.floor(months / 12)); }
  // 0명 5점, 1명마다 5점씩, 6명 이상 35점
  function dependentPoints(n) { return Math.min(35, 5 + 5 * Math.max(0, Math.floor(n))); }
  // 6개월 미만 1점, 6개월~1년 2점, 이후 1년마다 1점, 15년 이상 17점
  function accountPoints(months) {
    if (months < 0) return 0;
    return months < 6 ? 1 : months < 12 ? 2 : Math.min(17, 2 + Math.floor(months / 12));
  }
  // 배우자 통장: 가입기간의 50%를 같은 표로 환산, 최대 3점 (비고 2)
  function spouseAccountPoints(months) { return months < 0 ? 0 : Math.min(3, accountPoints(months / 2)); }

  // o: { ref(공고일), birth, married, marriage, owns(현재 세대 주택 소유), homelessSince(처분 후 무주택이 된 날, 없으면 null),
  //      dependents, account(가입일), spouseAccount(배우자 가입일, 없으면 null) }
  function housingScore(o) {
    let start = null, hMonths = -1;
    if (!o.owns) {
      start = homelessStart(o);
      if (start <= o.ref) hMonths = fullMonths(start, o.ref);
    }
    const homeless = o.owns ? 0 : homelessPoints(hMonths);
    const dependents = dependentPoints(o.dependents);
    const aMonths = o.account ? fullMonths(o.account, o.ref) : -1;
    const own = accountPoints(aMonths);
    const sMonths = o.married && o.spouseAccount ? fullMonths(o.spouseAccount, o.ref) : -1;
    const spouse = spouseAccountPoints(sMonths);
    const account = Math.min(17, own + spouse);
    return { start, hMonths, homeless, dependents, aMonths, own, sMonths, spouse, account, total: homeless + dependents + account };
  }

  // ---------- 연금저축·IRP 세액공제 ----------
  // 근거: 소득세법 제59조의3(시행 2026. 1. 1.), 시행령 제118조의3(초과 납입액 전환)
  const PENSION = { savingsCap: 600 * MAN, totalCap: 900 * MAN, isaRate: 0.1, isaCap: 300 * MAN, local: 0.1 };
  // o: { incomeType: 'wage'(근로소득만, 총급여) | 'total'(종합소득금액), income, savings(연금저축), irp,
  //      isa(ISA 만기 전환금액), isaPrev(직전 연도에 적용된 ISA 추가 한도), taxCap(연금 공제 전 결정세액, 선택) }
  function pensionCredit(o) {
    const P = PENSION, v = (k) => Math.max(0, o[k] || 0);
    const low = o.incomeType === 'total' ? v('income') <= 4500 * MAN : v('income') <= 5500 * MAN;
    const rate = low ? 0.15 : 0.12;
    const sav = Math.min(v('savings'), P.savingsCap);
    const base = Math.min(sav + v('irp'), P.totalCap);
    const isaLimit = Math.max(0, P.isaCap - v('isaPrev'));
    const isaExtra = Math.min(v('isa') * P.isaRate, isaLimit, v('isa'));
    const eligible = base + isaExtra;
    const excess = v('savings') + v('irp') - base;
    let credit = eligible * rate, capped = false;
    if (o.taxCap != null && o.taxCap >= 0 && credit > o.taxCap) { credit = o.taxCap; capped = true; }
    const local = credit * P.local;
    const savingsRoom = Math.max(0, P.savingsCap - v('savings'));
    const totalRoom = P.totalCap - base;
    // 남은 한도를 다 채웠을 때 늘어나는 환급 (결정세액을 넣었으면 그 안에서만)
    let fullCredit = (eligible + totalRoom) * rate;
    if (o.taxCap != null && o.taxCap >= 0) fullCredit = Math.min(fullCredit, o.taxCap);
    return { rate, sav, base, isaLimit, isaExtra, eligible, excess, credit, local, refund: credit + local, capped,
      savingsRoom: Math.min(savingsRoom, totalRoom), totalRoom, roomRefund: Math.max(0, fullCredit - credit) * (1 + P.local),
      maxRefund: (P.totalCap + isaExtra) * rate * (1 + P.local) };
  }

  // ---------- 연금계좌(연금저축·IRP) 인출 세금 ----------
  // 근거: 소득세법 [법률 제21221호] 제14조③8호나목·9호(분리과세연금소득, 사적연금 연 1,500만원), 제20조의3, 제21조①21호,
  //   제47조의2(연금소득공제), 제64조의4(15% 분리과세 선택), 제129조①5의2(나이 5·4·3%, 종신계약 3%, 낮은 세율)·5의3(퇴직소득 70·60·50%)·6호나목(15%)
  //   (제129조① 2025. 12. 23. 개정, 2026. 1. 1. 이후 지급분), 시행령 제40조의2③④⑤(55세·5년·연금수령한도 = 평가액 ÷ (11 − 연차) × 120%),
  //   제40조의3①③(인출 순서: 과세제외 → 이연퇴직소득 → 세액공제분·운용수익, 한도 안 몫이 먼저), 제187조의2·3
  const PENSION_OUT = { limitRate: 1.2, sepCap: 1500 * MAN, sepRate: 0.15, otherRate: 0.15, lifetimeRate: 0.03, local: 0.1 };
  function pensionAgeRate(age) { return age >= 80 ? 0.03 : age >= 70 ? 0.04 : 0.05; }
  function pensionIncomeDeduction(total) {
    const t = Math.max(0, total);
    const d = t <= 350 * MAN ? t : t <= 700 * MAN ? 350 * MAN + (t - 350 * MAN) * 0.4
      : t <= 1400 * MAN ? 490 * MAN + (t - 700 * MAN) * 0.2 : 630 * MAN + (t - 1400 * MAN) * 0.1;
    return Math.min(d, 900 * MAN);
  }
  function retireRatio(y) { return y > 20 ? 0.5 : y > 10 ? 0.6 : 0.7; }
  // o: { age, lifetime(종신계약), exempt(세액공제 안 받은 납입액 잔액), retire(이연퇴직소득 잔액), taxed(세액공제 받은 납입액+운용수익 잔액),
  //      withdraw(올해 인출액), year(연금수령연차, 11 이상·없으면 한도 없음), retireRate(이연퇴직소득세 ÷ 이연퇴직소득, 0~1), retireYear(퇴직소득 실제 수령연차),
  //      qualified(55세·가입 5년 요건, 기본 age ≥ 55), otherPrivate(다른 계좌 사적연금 연금수령액), otherIncome(다른 종합소득금액), deductions(소득공제, 기본 150만원) }
  function pensionWithdraw(o) {
    const P = PENSION_OUT, v = (k) => Math.max(0, o[k] || 0);
    const E = v('exempt'), R = v('retire'), T = v('taxed'), value = E + R + T;
    const W = Math.min(v('withdraw'), value);
    const qualified = o.qualified != null ? !!o.qualified : (o.age || 0) >= 55;
    const yr = o.year || 0;
    const limit = !qualified ? 0 : yr >= 1 && yr <= 10 ? value / (11 - yr) * P.limitRate : Infinity;
    // 인출 순서대로 몫을 나누고, 앞에서부터 한도까지는 연금수령, 넘는 몫은 연금외수령
    let pos = 0;
    function take(amount) {
      const a = Math.min(amount, Math.max(0, W - pos));
      const inLimit = Math.max(0, Math.min(a, limit - pos));
      pos += a;
      return { total: a, pension: inLimit, other: a - inLimit };
    }
    const e = take(E), r = take(R), t = take(T);
    const ageRate = pensionAgeRate(o.age || 0);
    const rate = o.lifetime ? Math.min(ageRate, P.lifetimeRate) : ageRate;
    const rr = Math.max(0, o.retireRate || 0), ratio = retireRatio(o.retireYear || 1);
    const tax = {
      retirePension: Math.floor(r.pension * rr * ratio),
      retireOther: Math.floor(r.other * rr),
      pension: Math.floor(t.pension * rate),
      other: Math.floor(t.other * P.otherRate)
    };
    const withheld = tax.retirePension + tax.retireOther + tax.pension + tax.other;
    const withheldLocal = withheld + Math.floor(withheld * P.local);
    // 사적연금 1,500만원 판정 (퇴직소득 재원 연금수령분 제외)
    const privateTotal = t.pension + v('otherPrivate');
    const separate = privateTotal <= P.sepCap;
    const sepTax = Math.floor(privateTotal * P.sepRate);
    const ded = o.deductions != null ? Math.max(0, o.deductions) : 150 * MAN;
    const pd = pensionIncomeDeduction(privateTotal);
    const baseWithout = Math.max(0, v('otherIncome') - ded);
    const baseWith = Math.max(0, v('otherIncome') + privateTotal - pd - ded);
    const globalTax = Math.floor(incomeTax(baseWith) - incomeTax(baseWithout));
    const room = Math.max(0, P.sepCap - privateTotal);
    return { value, withdraw: W, qualified, limit, exempt: e, retire: r, taxed: t, ageRate, rate, retireRatio: ratio,
      tax, withheld, withheldLocal, net: W - withheldLocal, privateTotal, separate, sepTax, sepTaxLocal: Math.floor(sepTax * (1 + P.local)),
      pensionDeduction: pd, globalTax, globalTaxLocal: Math.floor(globalTax * (1 + P.local)), better: globalTax <= sepTax ? 'global' : 'separate', room };
  }

  // ---------- 중도상환수수료 ----------
  // 근거: 금융소비자보호법 제20조 제1항 제4호 나목(시행 2026. 1. 2.): 대출계약 성립일부터 3년 이내 상환할 때만 부과 가능.
  // 산식(여신거래약정서 일반형): 중도상환금액 × 수수료율 × 잔여일수 / 부과기간(대출기간, 3년 넘으면 3년)
  // o: { amount, ratePct, start(대출 실행일), repay(상환일), end(만기일, 선택), free(면제 금액, 선택), years(부과기간, 기본 3),
  //      loanRatePct(대출 금리, 선택: 면제일까지 기다릴 때 붙는 이자 비교용) }
  function prepaymentFee(o) {
    let windowEnd = addMonths(o.start, 12 * (o.years || 3));
    if (o.end && o.end < windowEnd) windowEnd = o.end;
    const windowDays = daysBetween(o.start, windowEnd);
    const remaining = Math.max(0, daysBetween(o.repay, windowEnd));
    const base = Math.max(0, o.amount - Math.max(0, o.free || 0));
    const fee = remaining > 0 && windowDays > 0 ? Math.floor(base * o.ratePct / 100 * remaining / windowDays) : 0;
    const waitInterest = o.loanRatePct ? o.amount * o.loanRatePct / 100 * remaining / 365 : null;
    return { windowEnd, windowDays, remaining, base, fee, exempt: remaining === 0, waitInterest };
  }

  // ---------- 대출 갈아타기(대환) ----------
  // 인지세: 인지세법 제3조①2호(금융기관과의 금전소비대차 증서, 1호 세액 준용), 제6조8호(기재금액 5천만원 이하 비과세)
  // (law.go.kr 2026-11-09 확인: 법률 제21065호 시행 2025. 10. 1.)
  function loanStampTax(amount) {
    if (amount <= 5000 * MAN) return 0;
    if (amount <= 10000 * MAN) return 7 * MAN;
    if (amount <= 100000 * MAN) return 15 * MAN;
    return 35 * MAN;
  }
  // o: { balance(남은 원금), months(남은 개월), curRatePct, newRatePct, newMonths(기본 = months), method, fee(중도상환수수료), costs(새 대출 부대비용) }
  // 새 대출은 남은 원금과 같은 금액으로 받고, 수수료·부대비용은 따로 낸다고 본다.
  function refinance(o) {
    const cur = loan(o.balance, o.curRatePct, o.months, o.method);
    const nw = loan(o.balance, o.newRatePct, o.newMonths || o.months, o.method);
    const upfront = (o.fee || 0) + (o.costs || 0);
    const saving = cur.totalInterest - nw.totalInterest - upfront;
    let cum = 0, breakeven = null;
    const n = Math.max(cur.rows.length, nw.rows.length);
    for (let k = 0; k < n; k++) {
      cum += (cur.rows[k] ? cur.rows[k].interest : 0) - (nw.rows[k] ? nw.rows[k].interest : 0);
      if (cum >= upfront - 1e-6 && breakeven == null && cum > 0) { breakeven = k + 1; break; }
    }
    if (upfront === 0 && saving <= 0) breakeven = null;
    return { cur, nw, upfront, saving, breakeven, curFirst: cur.rows[0].payment, newFirst: nw.rows[0].payment };
  }

  // ---------- 청년도약계좌 (기존 가입자) ----------
  // 근거: 금융위원회 2023-03-08(fsc.go.kr/no010101/79546) 기여금 기본 구간, 2024-12-26(fsc.go.kr/no010101/83729)
  // '25년 1월 납입분부터 기여금 지급 한도 70만원으로 확대(추가분 3.0%, 기존 가입자 포함), 조특법 제91조의22(연 840만원, 비과세)
  // 서민금융진흥원 상품 안내(월 70만원, 5년, 신규 가입 2025-12-31 종료). 2026-11-10 확인
  const YOUTH_LEAP = {
    maxMonthly: 70 * MAN, term: 60, maxOldMonths: 19, extraRate: 0.03, earlyShare: 0.6, tax: 0.154,
    brackets: {
      '2400': { limit: 40 * MAN, rate: 0.06 }, '3600': { limit: 50 * MAN, rate: 0.046 },
      '4800': { limit: 60 * MAN, rate: 0.037 }, '6000': { limit: 70 * MAN, rate: 0.03 }, '7500': null,
    },
  };
  // 한 달 기여금. old=true면 2024년 12월 이전 납입분(추가 구간 없음)
  function youthLeapContribution(monthly, bracket, old) {
    const b = YOUTH_LEAP.brackets[bracket];
    if (!b) return 0;
    const base = Math.min(monthly, b.limit) * b.rate;
    if (old) return base;
    return base + Math.max(0, Math.min(monthly, YOUTH_LEAP.maxMonthly) - b.limit) * YOUTH_LEAP.extraRate;
  }
  // o: { monthly, bracket, ratePct, oldMonths(2024년 12월 이전 납입 개월 수) }
  // 매달 같은 금액을 60개월 넣고, 기여금도 같은 달에 같은 금리로 단리 이자가 붙는다고 가정한 추정
  function youthLeap(o) {
    const Y = YOUTH_LEAP, n = Y.term;
    if (o.monthly > Y.maxMonthly) throw new Error('월 납입 한도는 70만원입니다.');
    const old = Math.max(0, Math.min(Y.maxOldMonths, Math.round(o.oldMonths || 0)));
    const r = (o.ratePct || 0) / 100 / 12;
    let contrib = 0, contribInterest = 0;
    for (let k = 1; k <= n; k++) {
      const c = youthLeapContribution(o.monthly, o.bracket, k <= old);
      contrib += c;
      contribInterest += c * r * (n - k + 1);
    }
    const principal = o.monthly * n;
    const interest = o.monthly * r * n * (n + 1) / 2;
    const total = principal + contrib + interest + contribInterest;
    const taxSaved = (interest + contribInterest) * Y.tax;
    const plainNet = principal + interest * (1 - Y.tax);
    return {
      principal, contrib, interest, contribInterest, total, taxSaved, plainNet, gain: total - plainNet,
      monthlyContribNow: youthLeapContribution(o.monthly, o.bracket, false),
      early3y: principal + contrib * Y.earlyShare, // 3년 이상 유지 후 해지: 원금 + 기여금 60% (이자는 은행 중도해지이율이라 제외)
    };
  }

  // ---------- 청년미래적금 ----------
  // 근거: 금융위원회 보도자료 2026-06-22(no010101/87158), 2026-09-30(po010101/87820: 3년 자유적립, 월 50만원, 기본 5% + 우대 2~3%,
  // 일반형 6%·우대형 12%, 납입금과 기여금에 이자, 이자소득세 면제), 2026-12-03(no010101/88308: 2027 예산 12.2. 국회 확정,
  // 일반형 소득요건 폐지, 우대형 12% → 15%(월 최대 7.5만원), 지방 중소기업 우대트랙 25%, 2026 가입자 소급 2027년 1분기, 88309)
  const YOUTH_FUTURE = {
    maxMonthly: 50 * MAN, term: 36, tax: 0.154, baseRatePct: 5,
    rates: { general: 0.06, preferred: 0.15, preferredOld: 0.12, regional: 0.25, none: 0 },
  };
  // o: { monthly, type, ratePct(적용 금리), baseRatePct(기여금에 붙는 금리, 기본 5%), months(납입 개월, 기본 36) }
  // 기여금은 납입한 다음 달에 쌓이고 기본금리로 단리 이자가 붙는다고 가정 (금융위 예시 '금리 7% 일반형 2,110만원'과 일치)
  function youthFuture(o) {
    const Y = YOUTH_FUTURE, n = Y.term;
    if (o.monthly > Y.maxMonthly) throw new Error('월 납입 한도는 50만원입니다.');
    const rate = Y.rates[o.type] != null ? Y.rates[o.type] : 0;
    const r = (o.ratePct || 0) / 100 / 12, rb = (o.baseRatePct == null ? Y.baseRatePct : o.baseRatePct) / 100 / 12;
    const monthlyContrib = Math.floor(o.monthly * rate);
    const principal = o.monthly * n;
    const contrib = monthlyContrib * n;
    const interest = o.monthly * r * n * (n + 1) / 2;
    const contribInterest = monthlyContrib * rb * n * (n - 1) / 2;
    const total = principal + contrib + interest + contribInterest;
    const taxSaved = (interest + contribInterest) * Y.tax;
    const plainNet = principal + interest * (1 - Y.tax);
    // 같은 만기 금액을 주는 과세(15.4%) 단리 적금의 연 금리 (금융위 '실질 가입효과'와 같은 방식)
    const factor = o.monthly * n * (n + 1) / 2 / 12;
    const equivRatePct = factor ? (total - principal) / (1 - Y.tax) / factor * 100 : 0;
    return { rate, monthlyContrib, principal, contrib, interest, contribInterest, total, taxSaved, plainNet,
      gain: total - plainNet, equivRatePct };
  }

  // ---------- 퇴직소득세 ----------
  // 근거: 소득세법 제48조(퇴직소득공제)·제55조제2항(퇴직소득 산출세액)·제129조제1항제5호의3, 시행령 제105조(근속연수)
  // (law.go.kr 2026-11-07 확인: 법률 제21221호 시행 2026. 1. 1., 시행령 시행 2026. 10. 1.)
  // 근속연수: 입사일부터 퇴직한 날(마지막 근무일)까지, 1년 미만 끝수는 1년
  function serviceYears(start, last) {
    const next = addDays(last, 1);
    let y = fullYears(start, next);
    if (addMonths(start, 12 * y) < next) y++;
    return Math.max(1, y);
  }
  function serviceDeduction(n) {
    if (n <= 5) return 100 * MAN * n;
    if (n <= 10) return 500 * MAN + 200 * MAN * (n - 5);
    if (n <= 20) return 1500 * MAN + 250 * MAN * (n - 10);
    return 4000 * MAN + 300 * MAN * (n - 20);
  }
  function convertedPayDeduction(c) {
    if (c <= 800 * MAN) return c;
    if (c <= 7000 * MAN) return 800 * MAN + (c - 800 * MAN) * 0.6;
    if (c <= 10000 * MAN) return 4520 * MAN + (c - 7000 * MAN) * 0.55;
    if (c <= 30000 * MAN) return 6170 * MAN + (c - 10000 * MAN) * 0.45;
    return 15170 * MAN + (c - 30000 * MAN) * 0.35;
  }
  // o: { pay(퇴직소득금액 = 과세대상 퇴직급여), years(근속연수) 또는 start·last(마지막 근무일) }
  function retirementTax(o) {
    const years = o.years || serviceYears(o.start, o.last);
    const pay = Math.max(0, o.pay);
    const svcDed = Math.min(pay, serviceDeduction(years));
    const converted = (pay - svcDed) * 12 / years;
    const convDed = convertedPayDeduction(converted);
    const base = Math.max(0, converted - convDed);
    const convTax = incomeTax(base);
    const tax = Math.floor(convTax / 12 * years);
    const local = Math.floor(tax * 0.1);
    return { years, pay, svcDed, converted, convDed, base, convTax, tax, local, total: tax + local,
      net: pay - tax - local, effRate: pay ? (tax + local) / pay : 0,
      pension10: Math.floor(tax * 0.7), pension20: Math.floor(tax * 0.6), pensionOver20: Math.floor(tax * 0.5) };
  }

  // ---------- 4대보험 (직장가입자 월 보험료) ----------
  // 근거 (2026-11-08 원문 확인):
  //  국민연금: 2026년 보험료율 9.5%(본인·사용자 각 4.75%, 2033년 13%까지 매년 0.5%p 인상), 기준소득월액은 신고 소득에서 천원 미만 절사,
  //            상·하한 2025.7~2026.6 40만~637만원, 2026.7~2027.6 41만~659만원 (국민연금공단 연금보험료 안내, 국민연금법 제88조·부칙)
  //  건강보험: 국민건강보험법 시행령 제44조 1만분의 719, 월 보수월액보험료 상한 9,183,480원·하한 20,160원(2026년 보건복지부 고시)
  //  장기요양: 노인장기요양보험법 제9조(건강보험료 × 장기요양보험료율 ÷ 건강보험료율), 시행령 제4조 100만분의 9,448
  //  고용보험: 보험료징수법 시행령 제12조 실업급여 1천분의 18(노사 반반), 고용안정·직업능력개발 1만분의 25/45/65/85(사업주만)
  //  산재보험: 사업주만 부담, 업종별 요율(2026년 평균 1.47%)
  const SOCIAL = {
    // 국민연금 전체 요율(1만분의): 국민연금법 부칙(2025. 4. 2.) 제4조 — 사업장가입자 각각 2026년 1만분의 475, 2027년 1만분의 500 …
    pensionRates: [{ from: '2026-01-01', rate: 950 }, { from: '2027-01-01', rate: 1000 }],
    pensionLimits: [{ from: '2025-07-01', min: 400000, max: 6370000 }, { from: '2026-07-01', min: 410000, max: 6590000 }],
    healthRate: 719, // 국민건강보험법 시행령 제44조 1만분의 719 (2027년 동결: 2026-09-08 건정심, 시행령 개정 없음)
    // 장기요양 소득 대비 요율(1만분의). 2027년 0.9994%는 시행령 제4조 개정안 입법예고(2026-12, 의견 마감 12-14) 값 → pending
    ltcRates: [{ from: '2026-01-01', rate: 9448 / 100 }, { from: '2027-01-01', rate: 9994 / 100, pending: true }],
    healthMin: 20160, healthMax: 9183480,
    empRate: 180, empStability: { small: 25, priority: 45, mid: 65, large: 85 },
  };
  const fl = (x) => Math.floor(x + 1e-7);
  // o: { pay(월 보수 = 세전 월급 - 비과세), at(기준일, 기본 2026-07-01), size('small'|'priority'|'mid'|'large'),
  //      accidentPct(산재 요율 %, 선택), noPension(만 60세 이상), lateHire(65세 이후 고용: 실업급여분 제외) }
  function socialInsurance(o) {
    const S = SOCIAL, pay = Math.max(0, Math.floor(o.pay || 0)), at = o.at || parseDate('2026-07-01');
    let lim = S.pensionLimits[0];
    S.pensionLimits.forEach((l) => { if (at >= parseDate(l.from)) lim = l; });
    const zero = pay === 0;
    const pensionBase = zero || o.noPension ? 0 : Math.min(lim.max, Math.max(lim.min, Math.floor(pay / 1000) * 1000));
    const pick = (list) => { let v = list[0]; list.forEach((x) => { if (at >= parseDate(x.from)) v = x; }); return v; };
    const pensionRate = pick(S.pensionRates).rate, ltcR = pick(S.ltcRates);
    const pension = fl(pensionBase * pensionRate / 20000);
    const healthTotal = zero ? 0 : Math.min(S.healthMax, Math.max(S.healthMin, fl(pay * S.healthRate / 10000)));
    const health = fl(healthTotal / 2);
    const ltc = fl(health * ltcR.rate / S.healthRate);
    const empEmployee = zero || o.lateHire ? 0 : fl(pay * S.empRate / 20000);
    const empEmployer = zero ? 0 : empEmployee + fl(pay * S.empStability[o.size || 'small'] / 10000);
    const accident = fl(pay * (o.accidentPct || 0) / 100);
    const employee = pension + health + ltc + empEmployee;
    const employer = pension + health + ltc + empEmployer + accident;
    return { pay, pensionRate, ltcRate: ltcR.rate, ltcPending: !!ltcR.pending, pensionBase, pensionLimit: lim, pension, healthTotal, health, ltc, empEmployee, empEmployer, accident,
      employee, employer, total: employee + employer, takeHome: pay - employee };
  }

  // ---------- 일용근로자 소득세 (일당 원천징수) ----------
  // 소득세법(시행 2026. 7. 1.) 제47조②(1일 15만원 공제)·③, 제129조①4(일용근로 100분의 6), 제59조③(산출세액의 55% 공제),
  // 제134조③(지급할 때 원천징수), 제86조1호(원천징수세액 1천원 미만 부징수), 제14조③2(분리과세). 시행령 제20조①(일용근로자 범위).
  // 지방세법 제103조의13①(소득세의 10% 특별징수). 국고금 관리법 제47조①(10원 미만 버림). 고용보험료 근로자분 = 보수 × 0.9%.
  const DAILY = { deduction: 150000, rate: 0.06, creditRate: 0.55, minTax: 1000, localRatio: 0.1 };
  // o: { daily(일당), days(이번에 받는 일수, 기본 1), perDay(true면 하루씩 따로 지급), employIns(고용보험 근로자분 포함) }
  function dailyWorkerTax(o) {
    const D = DAILY, daily = Math.max(0, Math.floor(o.daily || 0)), days = Math.max(1, Math.floor(o.days || 1));
    const taxable = Math.max(0, daily - D.deduction);
    const calc = taxable * D.rate, credit = calc * D.creditRate, dayRaw = calc - credit;
    const f10 = (x) => Math.floor(x / 10 + 1e-9) * 10;
    // 한 번에 지급하는 금액 기준으로 원천징수세액을 계산하고 1천원 미만이면 걷지 않음
    const one = (n) => { const raw = f10(dayRaw * n); return raw < D.minTax ? 0 : raw; };
    const payments = o.perDay ? days : 1, perPayDays = o.perDay ? 1 : days;
    const taxPer = one(perPayDays), localPer = f10(taxPer * D.localRatio);
    const insPer = o.employIns ? Math.floor(daily * perPayDays * SOCIAL.empRate / 20000 + 1e-7) : 0;
    const gross = daily * days, tax = taxPer * payments, local = localPer * payments, ins = insPer * payments;
    // 세금이 생기기 시작하는 일당 (하루씩 지급 기준): (일당-15만) × 2.7% ≥ 1,000
    const threshold = D.deduction + Math.ceil(D.minTax / (D.rate * (1 - D.creditRate)) - 1e-9);
    return { daily, days, taxable, calc, credit, dayRaw, payments, perPayDays, taxPer, localPer, insPer, gross, tax, local, ins,
      take: gross - tax - local - ins, effRate: gross ? (tax + local) / gross : 0, threshold, smallExempt: dayRaw * perPayDays > 0 && taxPer === 0 };
  }

  // ---------- 출산전후휴가 급여 · 배우자 출산전후휴가 급여 ----------
  // 근로기준법 제74조①④(90일·미숙아 100일·다태아 120일, 최초 60일(다태아 75일) 유급), 남녀고용평등법 제18조·제18조의2(배우자 20일 유급,
  // 출산예정일 50일 전 ~ 출산일부터 120일, 3회 분할. 2026. 9. 17. 시행), 고용보험법 제75조·제76조①(우선지원 대상기업은 전 기간,
  // 아니면 60일(75일) 초과분 30일(미숙아 40일·다태아 45일 한도), 배우자 휴가는 우선지원 대상기업만), 시행령 제101조(상한액은 매년 고시,
  // 하한은 휴가 시작일의 시간급 최저임금), 출산전후휴가 급여등 상한액 고시(고용노동부고시 제2026-78호, 2026-11-27 ~ 2026-12-31 유효).
  // 출산전후휴가 일수는 달력 일수(30일 = 월 통상임금 1개월분으로 비례), 배우자 휴가는 근로일 단위(일 통상임금 = 시급 × 1일 소정근로시간).
  const MATERNITY = {
    caps: { 2026: { single: 6600000, preterm: 7333330, multi: 8800000, spouse: 1684210 } },
    days: { single: 90, preterm: 100, multi: 120 },
    paidFirst: { single: 60, preterm: 60, multi: 75 },
    spouseDays: 20,
  };
  function maternityCaps(year) {
    const ys = Object.keys(MATERNITY.caps).map(Number).sort((a, b) => a - b);
    let y = ys[0];
    ys.forEach((k) => { if (k <= year) y = k; });
    return { year: y, caps: MATERNITY.caps[y], pending: year > ys[ys.length - 1] };
  }
  // o: { wage(월 통상임금), hours(월 소정근로시간, 기본 209), type('single'|'preterm'|'multi'), priority(우선지원 대상기업), start(Date) }
  function maternityLeave(o) {
    const type = MATERNITY.days[o.type] ? o.type : 'single';
    const total = MATERNITY.days[type], first = MATERNITY.paidFirst[type], rest = total - first;
    const hours = o.hours > 0 ? o.hours : 209, wage = Math.max(0, o.wage || 0);
    const start = o.start || new Date(), year = start.getFullYear();
    const cp = maternityCaps(year), capTotal = cp.caps[type];
    const mw = minWage(year), floorMonthly = mw * hours, floored = wage / hours < mw;
    const base = Math.max(wage, floorMonthly);                 // 급여 계산에 쓰는 월 통상임금 (하한 적용)
    const ord = (d) => Math.floor(wage * d / 30);              // 회사가 주어야 하는 통상임금 (실제 임금)
    const pay = (d) => Math.floor(base * d / 30);
    const cap = (d) => Math.floor(capTotal * d / total + 1e-6);
    const gov = (d) => Math.min(pay(d), cap(d));
    let govFirst = 0, empFirst, govRest = gov(rest);
    if (o.priority) { govFirst = gov(first); empFirst = Math.max(0, ord(first) - govFirst); }
    else empFirst = ord(first);
    const govTotal = govFirst + govRest, total$ = govFirst + empFirst + govRest;
    const end = addDays(start, total - 1);
    const applyFrom = addMonths(o.priority ? start : addDays(start, first), 1), applyTo = addMonths(end, 12);
    return { type, total, first, rest, wage, base, hours, minWage: mw, floored, floorMonthly, capYear: cp.year, capPending: cp.pending,
      capTotal, capMonthly: Math.floor(capTotal * 30 / total + 1e-6), govFirst, empFirst, govRest, govTotal, totalPay: total$,
      ordinaryTotal: ord(total), shortfall: Math.max(0, ord(rest) - govRest), end, applyFrom, applyTo };
  }
  // o: { wage(월 통상임금), hours(월 소정근로시간, 기본 209), dayHours(1일 소정근로시간, 기본 8), days(1~20), priority, start(Date) }
  function spouseLeave(o) {
    const days = Math.min(MATERNITY.spouseDays, Math.max(1, Math.floor(o.days || MATERNITY.spouseDays)));
    const hours = o.hours > 0 ? o.hours : 209, dayHours = o.dayHours > 0 ? o.dayHours : 8, wage = Math.max(0, o.wage || 0);
    const start = o.start || new Date(), year = start.getFullYear();
    const cp = maternityCaps(year), mw = minWage(year);
    const hourly = wage / hours, floored = hourly < mw;
    const daily = Math.floor(hourly * dayHours), baseDaily = Math.floor(Math.max(hourly, mw) * dayHours);
    const ordinary = daily * days, cap = Math.floor(cp.caps.spouse * days / MATERNITY.spouseDays + 1e-6);
    const gov = o.priority ? Math.min(baseDaily * days, cap) : 0, employer = Math.max(0, ordinary - gov);
    return { days, daily, baseDaily, hourly, floored, minWage: mw, ordinary, cap, gov, employer, totalPay: gov + employer,
      capYear: cp.year, capPending: cp.pending, capDaily: cp.caps.spouse / MATERNITY.spouseDays };
  }

  // ---------- 표시 ----------
  function comma(n, digits) {
    if (!isFinite(n)) return '-';
    return n.toLocaleString('ko-KR', { maximumFractionDigits: digits == null ? 0 : digits });
  }
  function won(n) { return comma(Math.round(n)) + '원'; }
  // 123456789 -> "1억 2,345만 6,789"
  function korean(n) {
    n = Math.round(n);
    if (Math.abs(n) < 10000) return comma(n);
    const sign = n < 0 ? '-' : '';
    n = Math.abs(n);
    const parts = [];
    const jo = Math.floor(n / 1e12), eok = Math.floor(n % 1e12 / 1e8), man = Math.floor(n % 1e8 / 1e4), rest = n % 1e4;
    if (jo) parts.push(comma(jo) + '조');
    if (eok) parts.push(comma(eok) + '억');
    if (man) parts.push(comma(man) + '만');
    if (rest) parts.push(comma(rest));
    return sign + parts.join(' ');
  }


  // ---------- 학점(평점평균) ----------
  // 등급별 평점: 4.5 만점 명지대 성적평가 안내, 4.3 만점 서울대(학칙 제76조)·연세대·KAIST 안내 (2026-11-11 확인)
  const GPA = {
    scales: {
      '4.5': { 'A+': 4.5, 'A0': 4.0, 'B+': 3.5, 'B0': 3.0, 'C+': 2.5, 'C0': 2.0, 'D+': 1.5, 'D0': 1.0, 'F': 0 },
      '4.3': { 'A+': 4.3, 'A0': 4.0, 'A-': 3.7, 'B+': 3.3, 'B0': 3.0, 'B-': 2.7, 'C+': 2.3, 'C0': 2.0, 'C-': 1.7,
        'D+': 1.3, 'D0': 1.0, 'D-': 0.7, 'F': 0 },
    },
    passGrades: ['P', 'S'],     // 평점평균에서 빼고 취득학점에는 넣음
    failNoGpa: ['NP', 'U'],     // 평점평균에서 빼고 취득학점도 아님
  };
  function round2(x) { return Math.round(x * 100 + (x >= 0 ? 1e-9 : -1e-9)) / 100; }
  // courses: [{credits, grade}] → Σ(학점×평점) ÷ 평점 대상 학점 (F 포함, P/S/NP/U 제외)
  function gpa(courses, scale) {
    const table = GPA.scales[scale];
    if (!table) throw new Error('만점 기준은 4.5 또는 4.3만 됩니다.');
    let points = 0, gradedCredits = 0, earnedCredits = 0, passCredits = 0;
    courses.forEach((c) => {
      const cr = Number(c.credits);
      if (!(cr > 0)) return;
      if (GPA.passGrades.indexOf(c.grade) >= 0) { earnedCredits += cr; passCredits += cr; return; }
      if (GPA.failNoGpa.indexOf(c.grade) >= 0) return;
      if (!(c.grade in table)) throw new Error(scale + ' 만점에 없는 등급입니다: ' + c.grade);
      points += cr * table[c.grade];
      gradedCredits += cr;
      if (c.grade !== 'F') earnedCredits += cr;
    });
    const raw = gradedCredits ? points / gradedCredits : null;
    return { points, gradedCredits, earnedCredits, passCredits, raw, gpa: raw === null ? null : round2(raw) };
  }
  // 단순 비례 환산 (학교별 환산표가 따로 있으면 그쪽이 우선)
  function gpaConvert(value, fromMax, toMax) {
    if (!(fromMax > 0) || !(toMax > 0)) throw new Error('만점은 0보다 커야 합니다.');
    if (value < 0 || value > fromMax) throw new Error('평점은 0 ~ ' + fromMax + ' 사이로 넣어 주세요.');
    return value / fromMax * toMax;
  }
  // 목표 평점까지 남은 학점에서 받아야 할 평균
  function gpaTarget(o) {
    if (!(o.remCredits > 0)) throw new Error('남은 학점을 넣어 주세요.');
    const need = (o.target * (o.doneCredits + o.remCredits) - o.current * o.doneCredits) / o.remCredits;
    return { need, possible: need <= o.max + 1e-9, already: need <= 0,
      bestCase: (o.current * o.doneCredits + o.max * o.remCredits) / (o.doneCredits + o.remCredits) };
  }


  // ---------- 주택용 전기요금 (누진제) ----------
  // 한전 전기요금표 주택용(2023-11-09 시행, 2026-11 현재 그대로), 공급약관 별표7 기후환경요금 9.0원/kWh(2023-01-01),
  // 연료비조정단가 +5원/kWh(2026년 4분기), 전기사업법 시행령 제36조 전력산업기반기금 1천분의 27.
  const ELEC = {
    low: { base: [910, 1600, 7300], rate: [120.0, 214.6, 307.3], superRate: 736.2 },
    high: { base: [730, 1260, 6060], rate: [105.0, 174.0, 242.3], superRate: 593.3 },
    summerTiers: [300, 450], otherTiers: [200, 400], superFrom: 1000,
    superMonths: [7, 8, 12, 1, 2], climate: 9.0, fuel: 5.0, vat: 0.1, fundPermil: 27,
  };
  function electricBill(o) {
    const t = ELEC[o.voltage === 'high' ? 'high' : 'low'];
    const kwh = Math.max(0, Math.round(o.kwh)), month = o.month;
    const tiers = month === 7 || month === 8 ? ELEC.summerTiers : ELEC.otherTiers;
    const climate = o.climate == null ? ELEC.climate : o.climate, fuel = o.fuel == null ? ELEC.fuel : o.fuel;
    const isSuper = ELEC.superMonths.includes(month) && kwh > ELEC.superFrom;
    const tier = kwh <= tiers[0] ? 0 : kwh <= tiers[1] ? 1 : 2;
    const t10 = (r) => Math.round(r * 10); // 0.1원 단위 정수로 계산해 소수 오차를 막음
    const parts = [];
    const seg = (from, to, r) => { const q = Math.max(0, Math.min(kwh, to) - from); if (q > 0) parts.push({ from, to: Math.min(kwh, to), kwh: q, rate: r, amount10: q * t10(r) }); };
    seg(0, tiers[0], t.rate[0]); seg(tiers[0], tiers[1], t.rate[1]);
    if (isSuper) { seg(tiers[1], ELEC.superFrom, t.rate[2]); seg(ELEC.superFrom, Infinity, t.superRate); }
    else seg(tiers[1], Infinity, t.rate[2]);
    const base = t.base[tier];
    const energy10 = parts.reduce((a, x) => a + x.amount10, 0);
    const climate10 = kwh * t10(climate), fuel10 = kwh * t10(fuel);
    const subtotal = Math.floor((base * 10 + energy10 + climate10 + fuel10) / 10);
    const vat = Math.round(subtotal * ELEC.vat);
    const fund = Math.floor(subtotal * ELEC.fundPermil / 10000) * 10;
    const total = Math.floor((subtotal + vat + fund) / 10) * 10;
    return { kwh, tier: tier + 1, tiers, isSuper, base, energy: energy10 / 10, climate: climate10 / 10, fuel: fuel10 / 10,
      parts: parts.map((x) => ({ from: x.from, to: x.to, kwh: x.kwh, rate: x.rate, amount: x.amount10 / 10 })),
      subtotal, vat, fund, total, perKwh: kwh ? total / kwh : 0 };
  }
  // 가전 사용량: 소비전력(W) × 하루 사용 시간 × 일수 / 1000
  const applianceKwh = (watt, hours, days) => watt * hours * days / 1000;

  // ---------- 종합부동산세 (주택분, 개인) ----------
  // 종합부동산세법 제8조·제9조·제10조(법률 제21224호, 시행 2026. 1. 1.), 시행령 제2조의4(공정시장가액비율 60%)·제4조의3·제5조
  // (대통령령 제36739호, 시행 2026. 10. 1.), 지방세법 제111조①3·제111조의2, 시행령 제109조①2(2026년 1세대1주택 43/44/45%),
  // 농어촌특별세법 제5조①8(20%), 국고금 관리법 제47조(10원 미만 버림). 공제 재산세 분자의 0.4%는 시행규칙 별지 서식 작성방법.
  const JONGBU = {
    deduction: { one: 1200000000, other: 900000000 }, fmv: 0.6,
    brackets: [[3e8, 0.005], [6e8, 0.007], [12e8, 0.01], [25e8, 0.013], [50e8, 0.015], [94e8, 0.02], [Infinity, 0.027]],
    heavy: [[3e8, 0.005], [6e8, 0.007], [12e8, 0.01], [25e8, 0.02], [50e8, 0.03], [94e8, 0.04], [Infinity, 0.05]],
    age: [[70, 0.4], [65, 0.3], [60, 0.2]], hold: [[15, 0.5], [10, 0.4], [5, 0.2]], creditCap: 0.8,
    propRate: 0.004, nongteuk: 0.2, burdenCap: 1.5, installmentOver: 2500000,
  };
  const PROP_TAX = {
    std: [[6e7, 0.001], [1.5e8, 0.0015], [3e8, 0.0025], [Infinity, 0.004]],
    special: [[6e7, 0.0005], [1.5e8, 0.001], [3e8, 0.002], [Infinity, 0.0035]],
    fmv: 0.6, oneFmv: [[3e8, 0.43], [6e8, 0.44], [Infinity, 0.45]], specialMax: 9e8,
  };
  function progressiveTax(x, br) {
    let tax = 0, prev = 0;
    for (const [top, r] of br) { if (x > prev) tax += (Math.min(x, top) - prev) * r; prev = top; }
    return tax;
  }
  const floor10 = (x) => Math.floor(x / 10 + 1e-9) * 10;
  const firstAtLeast = (tbl, v) => { for (const [min, r] of tbl) if (v >= min) return r; return 0; };
  // 주택 한 채의 재산세 본세(도시지역분·지방교육세 제외, 표준세율, 과세표준상한·세부담상한 미반영)
  function housePropertyTax(price, oneHouse) {
    const fmv = oneHouse ? PROP_TAX.oneFmv.find(([top]) => price <= top)[1] : PROP_TAX.fmv;
    const base = Math.floor(price * fmv);
    const special = !!oneHouse && price <= PROP_TAX.specialMax;
    return { price, fmv, base, special, tax: progressiveTax(base, special ? PROP_TAX.special : PROP_TAX.std),
      stdTax: progressiveTax(base, PROP_TAX.std) };
  }
  // o: { prices: [공시가격…], oneHouse, age, years, prevTotal(직전 연도 재산세+종부세 상당액, 선택) }
  function jongbu(o) {
    const prices = (o.prices || []).filter((p) => p > 0);
    const n = prices.length;
    if (!n) throw new Error('공시가격을 입력하세요.');
    const one = !!o.oneHouse && n === 1;
    const total = prices.reduce((a, b) => a + b, 0);
    const deduction = one ? JONGBU.deduction.one : JONGBU.deduction.other;
    const base = Math.floor(Math.max(0, total - deduction) * JONGBU.fmv);
    const heavy = n >= 3;
    const calc = progressiveTax(base, heavy ? JONGBU.heavy : JONGBU.brackets);
    const houses = prices.map((p) => housePropertyTax(p, one));
    const propTotal = houses.reduce((a, h) => a + h.tax, 0);
    const propStd = houses.reduce((a, h) => a + h.stdTax, 0);
    const numer = base * (one ? houses[0].fmv : PROP_TAX.fmv) * JONGBU.propRate;
    const propCredit = propStd > 0 ? Math.min(propTotal, propTotal * numer / propStd) : 0;
    const afterProp = Math.max(0, calc - propCredit);
    const ageRate = one ? firstAtLeast(JONGBU.age, o.age || 0) : 0;
    const holdRate = one ? firstAtLeast(JONGBU.hold, o.years || 0) : 0;
    const creditRate = Math.min(JONGBU.creditCap, ageRate + holdRate);
    const credit = afterProp * creditRate;
    let tax = afterProp - credit, capCut = 0;
    if (o.prevTotal > 0 && base > 0) {
      const limit = Math.max(0, o.prevTotal * JONGBU.burdenCap - propTotal);
      if (tax > limit) { capCut = tax - limit; tax = limit; }
    }
    tax = floor10(tax);
    const nong = floor10(tax * JONGBU.nongteuk);
    return { n, one, total, deduction, base, heavy, calc, houses, propTotal, propCredit, afterProp,
      ageRate, holdRate, creditRate, credit, capCut, tax, nong, pay: tax + nong,
      installment: tax > JONGBU.installmentOver, normalCalc: progressiveTax(base, JONGBU.brackets) };
  }

  // ---------- 고향사랑기부금 세액공제 ----------
  // 고향사랑e음 안내(ilovegohyang.go.kr/donation/guide1.html, guide3.html, 2026-11-14 확인), 행안부 보도자료 2025-12-16
  // (korea.kr newsId 148956582), 정책브리핑 2026-08-13(148969870: 현행 40%(지방세 포함 44%), 15%(16.5%)).
  // 소득세: 10만원 이하 110분의 100, 10만 초과 20만 이하 40%(2026년 기부분부터), 20만 초과 15%(특별재난지역 선포 후 3개월 내 30%).
  // 개인지방소득세는 소득세 공제액의 10%만큼 함께 줄어듦. 연간 2,000만원, 답례품(기부 포인트) 기부액의 30% 이내. 이월공제 없음.
  const HOMETOWN = { maxYear: 20000000, t1: 100000, t2: 200000, r1: 100 / 110, r2: 0.4, r3: 0.15, r3Disaster: 0.3,
    localRate: 0.1, giftRate: 0.3 };
  // o: { amount: 올해 기부 합계, disaster: 20만 초과분이 특별재난지역 기부인지, taxCap: 공제 전 결정세액(선택, 0이면 무시) }
  function hometownCredit(o) {
    const H = HOMETOWN;
    const amount = Math.max(0, o.amount || 0);
    const a = Math.min(amount, H.maxYear);
    const p1 = Math.min(a, H.t1), p2 = Math.max(0, Math.min(a, H.t2) - H.t1), p3 = Math.max(0, a - H.t2);
    const r3 = o.disaster ? H.r3Disaster : H.r3;
    const full = Math.floor(p1 * H.r1 + p2 * H.r2 + p3 * r3 + 1e-6);
    const capped = o.taxCap > 0 && full > o.taxCap;
    const national = capped ? Math.floor(o.taxCap) : full;
    const local = Math.floor(national * H.localRate + 1e-6);
    const credit = national + local;
    const gift = Math.floor(a * H.giftRate);
    return { amount, used: a, over: amount - a, p1, p2, p3, r3, full, capped, national, local, credit, gift,
      cost: a - credit, net: a - credit - gift, rate: a ? credit / a : 0 };
  }

  // ---------- 기부금 세액공제 (근로자 연말정산, 2026년 지급분) ----------
  // law.go.kr 2026-11-20 확인: 소득세법 제59조의4④(법률 제21221호 판) 특례·일반기부금 합계 15%, 1천만원 초과분 30%.
  //   ⑧의 3천만원 초과분 10%p 추가는 2024. 1. 1.~2024. 12. 31. 지급분만이라 반영하지 않음.
  // 한도: 시행령 제118조의7①이 제81조④를 준용 — 특례(정치자금·고향사랑과 함께) 소득금액 − 이월결손금,
  //   일반 = (소득금액 − 정치자금 − 고향사랑 − 특례) × 30%, 종교단체 기부가 있으면 × 10% + min(× 20%, 종교단체 외 일반).
  // 정치자금: 조특법 제76조① 10만원까지 110분의 100, 넘는 금액 15%(그 금액이 3천만원 넘으면 초과분 25%). 근로자 본인 기부분만(국세청 안내).
  // 제61조②: 산출세액을 넘거나 일반기부금 한도를 넘어 못 받은 기부금은 10년 이월. 정치자금·고향사랑은 이월 없음(국세청 안내).
  // 특례·일반 기부금 세액공제를 받으면 표준세액공제 13만원은 받을 수 없음(제59조의4⑨1). 정치자금(조특법)은 상관없음.
  const DONATION = { tier: 1000 * MAN, low: 0.15, high: 0.3, polT1: 10 * MAN, polT2: 3000 * MAN, polR1: 100 / 110,
    polR2: 0.15, polR3: 0.25, generalRate: 0.3, religiousRate: 0.1, religiousOtherRate: 0.2, standard: 13 * MAN, local: 0.1 };
  // o: { gross(총급여), other(근로 외 종합소득금액), political, hometown(고향사랑, 한도 계산에만 씀), special, general(종교단체 외),
  //      religious(종교단체), taxCap(선택: 기부금 공제 전 결정세액, 없으면 null), otherSpecial(보험료·의료비·교육비·월세 공제를 따로 받는지) }
  function donationCore(o) {
    const D = DONATION, z = (v) => Math.max(0, v || 0);
    const g = z(o.gross);
    const income = Math.max(0, g - earnedIncomeDeduction(g)) + z(o.other);
    const pol = z(o.political), sp = z(o.special), gen = z(o.general), rel = z(o.religious);
    let room = income;
    const polUsed = Math.min(pol, room); room -= polUsed;
    room -= Math.min(z(o.hometown), room);
    const spUsed = Math.min(sp, room); room -= spUsed;
    const base = room;
    const limit = rel > 0 ? base * D.religiousRate + Math.min(base * D.religiousOtherRate, gen) : base * D.generalRate;
    const genUsed = Math.min(gen, rel > 0 ? Math.min(limit, base * D.generalRate) : limit);
    const relUsed = Math.min(rel, Math.max(0, limit - genUsed));
    const amount = spUsed + genUsed + relUsed;
    const donFull = Math.floor(Math.min(amount, D.tier) * D.low + Math.max(0, amount - D.tier) * D.high + 1e-6);
    const p1 = Math.min(polUsed, D.polT1), over = Math.max(0, polUsed - D.polT1);
    const p2 = Math.min(over, D.polT2), p3 = Math.max(0, over - D.polT2);
    const polFull = Math.floor(p1 * D.polR1 + p2 * D.polR2 + p3 * D.polR3 + 1e-6);
    const hasCap = o.taxCap != null && o.taxCap >= 0;
    const polNat = hasCap ? Math.min(polFull, Math.floor(o.taxCap)) : polFull;
    const donNat = hasCap ? Math.min(donFull, Math.floor(o.taxCap) - polNat) : donFull;
    const national = polNat + donNat;
    const local = Math.floor(national * D.local + 1e-6);
    // 특례·일반 공제를 받으면 표준세액공제 13만원을 포기해야 하는 경우
    const standardLost = o.otherSpecial || donNat <= 0 ? 0
      : Math.min(D.standard, hasCap ? Math.max(0, Math.floor(o.taxCap) - polNat) : D.standard);
    return { income, pol, polUsed, polOver: pol - polUsed, p1, p2, p3, polFull, polNat, polLost: polFull - polNat,
      sp, spUsed, spOver: sp - spUsed, base, limit, gen, genUsed, genOver: gen - genUsed, rel, relUsed, relOver: rel - relUsed,
      amount, donFull, donNat, donLost: donFull - donNat, capped: hasCap && (polNat < polFull || donNat < donFull),
      national, local, refund: national + local, standardLost,
      betterStandard: standardLost > 0 && donNat < standardLost, toTier: Math.max(0, D.tier - amount) };
  }
  function donationCredit(o) {
    const r = donationCore(o);
    // 연말에 종교단체 외 일반기부금을 10만원 더 내면 돌려받는 세금이 얼마나 늘어나는지
    const next = donationCore(Object.assign({}, o, { general: Math.max(0, o.general || 0) + 10 * MAN }));
    r.next10 = next.refund - r.refund;
    return r;
  }

  // 월세 세액공제 (조특법 제95조의2, 법률 제21223호 2025. 12. 23. 개정·2026. 1. 1. 이후 지급분부터, 시행령 제95조 2026. 2. 27. 개정,
  // 2026-11-17 law.go.kr 원문 확인). 총급여 8천만원 이하(종합소득금액 7천만원 초과자 제외) 15%,
  // 총급여 5,500만원 이하(종합소득금액 4,500만원 초과자 제외) 17%, 월세액 연 1천만원 한도. 종합소득산출세액에서 공제.
  // ② 2026년부터: 세대주와 시·군·구를 달리하는 배우자도 요건을 갖추면 추가 공제, 두 사람 월세액 합계 1천만원 초과분은 배우자 몫에서 뺌
  const RENT = { cap: 1000 * MAN, grossMax: 8000 * MAN, incomeMax: 7000 * MAN, grossLow: 5500 * MAN, incomeLow: 4500 * MAN,
    rate: 0.15, lowRate: 0.17, standard: 13 * MAN };
  // 공제율: 0이면 대상 아님. other = 근로소득 외에 종합소득에 합산하는 소득금액(사업·이자·배당·연금·기타)
  function rentRate(gross, other) {
    const g = Math.max(0, gross || 0);
    const income = Math.max(0, g - earnedIncomeDeduction(g)) + Math.max(0, other || 0);
    if (g <= 0 || g > RENT.grossMax || income > RENT.incomeMax) return { rate: 0, income };
    return { rate: g <= RENT.grossLow && income <= RENT.incomeLow ? RENT.lowRate : RENT.rate, income };
  }
  // 시행령 제95조③: 계약서상 임차기간 월세 합계 ÷ 계약기간 일수 × 올해 임차일수
  // c: { start, end (Date, 계약서상 마지막 날), monthly, total(선택: 계약서상 월세 합계), moveOut(선택: 실제로 나간 날) }
  function rentYearAmount(c, year) {
    const end = c.moveOut && c.moveOut < c.end ? c.moveOut : c.end;
    const months = fullMonths(c.start, addDays(c.end, 1));
    const contractDays = daysBetween(c.start, c.end) + 1;
    const total = c.total > 0 ? c.total : (c.monthly || 0) * months;
    const from = c.start > new Date(year, 0, 1) ? c.start : new Date(year, 0, 1);
    const to = end < new Date(year, 11, 31) ? end : new Date(year, 11, 31);
    const days = to < from ? 0 : daysBetween(from, to) + 1;
    const even = addMonths(c.start, months).getTime() === addDays(c.end, 1).getTime();
    return { months, even, contractDays, total, days, amount: contractDays > 0 ? Math.floor(total * days / contractDays) : 0 };
  }
  // o: { gross, other, rent(올해 월세액), taxCap(선택: 공제 전 결정세액), otherSpecial(선택: 다른 특별세액공제 등이 있는지) }
  function rentCredit(o) {
    const r = rentRate(o.gross, o.other);
    const rent = Math.max(0, o.rent || 0);
    const base = Math.min(rent, RENT.cap);
    const credit = Math.floor(base * r.rate);
    const capped = o.taxCap != null && o.taxCap >= 0 && credit > o.taxCap;
    const national = capped ? Math.floor(o.taxCap) : credit;
    const local = Math.floor(national * 0.1);
    // 월세 공제를 신청하면 표준세액공제 13만원은 받을 수 없다(소득세법 제59조의4⑨)
    const standardLost = o.otherSpecial ? 0 : Math.min(RENT.standard, o.taxCap != null && o.taxCap >= 0 ? o.taxCap : RENT.standard);
    const gain = national + local - (standardLost + Math.floor(standardLost * 0.1));
    return { rate: r.rate, income: r.income, rent, base, overCap: Math.max(0, rent - RENT.cap), credit, capped, national, local,
      refund: national + local, standardLost, gain };
  }
  // ② 배우자 추가 공제: 세대주가 먼저 받고, 배우자 공제대상 = max(0, 배우자 월세 − max(0, 세대주 월세 + 배우자 월세 − 1천만원))
  function rentCouple(o) {
    const head = rentCredit(o.head);
    const over = Math.max(0, (o.head.rent || 0) + (o.sp.rent || 0) - RENT.cap);
    const spBase = Math.max(0, (o.sp.rent || 0) - over);
    const sp = rentCredit(Object.assign({}, o.sp, { rent: spBase }));
    return { head, sp, spBase, cut: Math.max(0, (o.sp.rent || 0) - spBase), refund: head.refund + sp.refund };
  }

  // 주택자금 소득공제 (2026년 귀속, 2026-11-21 law.go.kr 원문 확인)
  // 조특법 제87조②⑤ (법률 제21467호 판): 총급여 7천만원 이하, 해당 과세기간 중 무주택 세대의 세대주 또는 세대주의 배우자(2025년 납입분부터),
  //   주택청약종합저축 납입액 연 300만원 한도의 40%, 2028-12-31까지. ⑤ 청약 + 임차 원리금 공제 합계 400만원, 청약 + 임차 + 장기 이자 합계는 장기 한도
  // 소득세법 제52조④ (법률 제21221호 판): 과세기간 종료일 무주택 세대의 세대주(세대주가 ④⑤·87②를 안 받으면 세대원), 국민주택규모 주택,
  //   주택임차자금 차입금 원리금 상환액의 40%, 청약 공제와 합쳐 400만원 한도. 시행령 제112조④: 대출기관 차입(입주일·전입일 중 빠른 날 전후 3개월,
  //   임대인 계좌 직접 입금) 또는 개인 차입(총급여 5천만원 이하, 전후 1개월, 법정 이자율 이상)
  // 소득세법 제52조⑤⑥: 무주택 또는 1주택 세대의 세대주(세대주가 안 받으면 실제 거주하는 세대원), 취득 당시 기준시가 6억원 이하(2024-01-01 이후 취득,
  //   법률 제19933호 부칙 제16조① 그 전 취득은 종전 기준), 장기주택저당차입금 이자 상환액 전액. 한도: 상환기간 15년 이상 고정금리 + 비거치식 2천만원,
  //   15년 이상 고정 또는 비거치 1,800만원, 15년 이상 그 밖 800만원, 10년 이상 15년 미만 고정 또는 비거치 600만원
  //   (부칙 제16조②: 2024-01-01 이후 지급하는 이자부터 차입 시기와 관계없이 적용). ⑧ 공제액은 종합소득금액(근로소득금액)을 넘지 못함
  const HOUSING = { subGrossMax: 7000 * MAN, subCap: 300 * MAN, subRate: 0.4, rentRate: 0.4, rentPrivateGrossMax: 5000 * MAN,
    rentSubCap: 400 * MAN, mortgageCaps: { fixedAmort15: 2000 * MAN, either15: 1800 * MAN, other15: 800 * MAN, either10: 600 * MAN, none: 0 } };
  // o: { gross, status('head' 무주택 세대주 | 'spouse' 무주택 세대주의 배우자 | 'member' 무주택 세대의 다른 세대원 | 'oneHouse' 1주택 세대주 | 'multi' 2주택 이상),
  //      deposit(청약저축 올해 납입액), rentRepay(주택임차차입금 올해 원리금 상환액), rentPrivate(개인에게 빌렸으면 true),
  //      interest(장기주택저당차입금 올해 이자 상환액), loanType(mortgageCaps 키), liveIn(세대원이 그 집에 실제 거주, 기본 true) }
  function housingDeduction(o) {
    const g = Math.max(0, o.gross || 0), st = o.status || 'head';
    const earned = Math.max(0, g - earnedIncomeDeduction(g));
    const subOk = (st === 'head' || st === 'spouse') && g <= HOUSING.subGrossMax && g > 0;
    const rentOk = (st === 'head' || st === 'spouse' || st === 'member') && (!o.rentPrivate || g <= HOUSING.rentPrivateGrossMax);
    const mortOk = st !== 'multi' && (st === 'head' || st === 'oneHouse' || o.liveIn !== false);
    const loanCap = HOUSING.mortgageCaps[o.loanType] || 0;
    const deposit = Math.max(0, o.deposit || 0), rentRepay = Math.max(0, o.rentRepay || 0), interest = Math.max(0, o.interest || 0);
    const sub = subOk ? Math.floor(Math.min(deposit, HOUSING.subCap) * HOUSING.subRate) : 0;
    const rent = rentOk ? Math.floor(rentRepay * HOUSING.rentRate) : 0;
    const subRent = Math.min(sub + rent, HOUSING.rentSubCap);
    const mort = mortOk && loanCap > 0 ? interest : 0;
    const raw = subRent + mort;
    const cap = mort > 0 ? loanCap : HOUSING.rentSubCap;
    const capped = Math.min(raw, cap);
    const total = Math.min(capped, earned);
    return { earned, subOk, rentOk, mortOk, loanCap, sub, rent, subRent, subRentOver: Math.max(0, sub + rent - HOUSING.rentSubCap),
      mort, raw, cap, capOver: Math.max(0, raw - cap), incomeCapped: capped > earned, total };
  }
  // 청약저축을 12월 안에 더 넣으면 늘어나는 공제: 300만원 한도까지 채웠을 때와의 차이
  function housingSubRoom(o) {
    const now = housingDeduction(o);
    const more = now.subOk ? Math.max(0, HOUSING.subCap - Math.max(0, o.deposit || 0)) : 0;
    const after = more > 0 ? housingDeduction(Object.assign({}, o, { deposit: HOUSING.subCap })) : now;
    return { more, gain: after.total - now.total };
  }

  // ---------- 해외주식 양도소득세 ----------
  // 소득세법 제94조①3호다목(외국법인 발행·해외 상장 주식, 시행령 제157조의3), 제98조(양도시기 = 대금 청산일 → 결제일),
  //   제102조①2호(국내 과세 대상 주식과 하나의 소득으로 손익통산), 제103조①2호(기본공제 연 250만원 한 번), 제104조①12호(20%, 중소기업 10%),
  //   제105조①(제3호다목은 예정신고 없음), 제110조(확정신고 다음 해 5월), 제112조·시행령 제175조(1천만원 초과 분납: 2천만원 이하 1천만원 초과분, 초과 50% 이하),
  //   시행령 제162조⑤(취득시기 불분명하면 선입선출). 지방세법 제103조의3①12호(개인지방소득세 과세표준의 2%, 중소기업 1%).
  //   국세청 '2025년 신고안내 해외주식과 세금': 양도가액은 양도대금 입금일, 취득가액·수수료는 출금일의 기준환율·재정환율(서울외국환중개), 증권사 자료는 매수·매도 결제일 환율.
  //   국세기본법 제47조의2(무신고 20%), 제47조의4·시행령 제27조의4(납부지연 1일 10만분의 22). 국고금 관리법 제47조(10원 미만 버림).
  //   조특법 제91조의26·시행령 제93조의12(2026년 한시 국내시장복귀계좌: 2025-12-23 이전 보유 해외상장주식을 계좌(납입한도 5천만원)로 2026-12-31까지 양도,
  //   양도소득금액 × 1/1~5/31 100%, 6/1~7/31 80%, 8/1~12/31 50% × 조정비율(2026년 중 다른 해외주식·해외지수 ETF 취득 시 줄어듦, 여기서는 1로 가정),
  //   기본공제 뒤 금액 범위에서 공제).
  const FSTOCK = { deduction: 250 * MAN, rate: 0.2, smeRate: 0.1, localRatio: 0.1, splitMin: 1000 * MAN, riaCap: 5000 * MAN,
    riaRates: [['2026-01-01', '2026-05-31', 1], ['2026-06-01', '2026-07-31', 0.8], ['2026-08-01', '2026-12-31', 0.5]],
    noFilePenalty: 0.2, latePenaltyDaily: 0.00022 };
  function trunc10(n) { return Math.floor(Math.max(0, n) / 10) * 10; }
  // 한 종목(한 번의 매수·매도)의 원화 양도차익. o: { qty, buyPrice, sellPrice(외화 단가), buyRate, sellRate(각 결제일 환율), feePct(매수·매도 각 수수료율 %) }
  function foreignTrade(o) {
    const qty = Math.max(0, o.qty || 0), fee = Math.max(0, o.feePct || 0) / 100;
    const buyRate = o.buyRate || 0, sellRate = o.sellRate || buyRate;
    const proceeds = qty * (o.sellPrice || 0) * sellRate, cost = qty * (o.buyPrice || 0) * buyRate;
    const fees = proceeds * fee + cost * fee;
    const gain = proceeds - cost - fees;
    // 주가 효과(매수 환율로 환산한 외화 차익)와 환율 효과(매도 금액에 대한 환율 변동)로 나눠 보여 준다
    const priceGain = qty * ((o.sellPrice || 0) - (o.buyPrice || 0)) * buyRate;
    const fxGain = qty * (o.sellPrice || 0) * (sellRate - buyRate);
    return { proceeds, cost, fees, gain, priceGain, fxGain, foreignGain: qty * ((o.sellPrice || 0) - (o.buyPrice || 0)) };
  }
  // 올해 세금. o: { gain(해외주식 확정 차익 합계), loss(확정 손실 합계, 양수), domestic(과세 대상 국내주식 양도소득, 손실이면 음수),
  //               riaGain(국내시장복귀계좌로 판 종목의 양도소득금액), riaRate(공제율, 기본 0.5), sme(해외 상장 중소 내국법인 주식이면 true) }
  function foreignStockTax(o) {
    const gain = Math.max(0, o.gain || 0), loss = Math.max(0, o.loss || 0), domestic = o.domestic || 0;
    const stock = gain - loss;                       // 해외주식 양도소득금액(손실이면 음수)
    const total = stock + domestic;                  // 국내 과세 대상 주식과 통산
    const taxable = Math.max(0, total);
    const deductionUsed = Math.min(FSTOCK.deduction, taxable);
    const base0 = taxable - deductionUsed;
    const riaRate = o.riaRate == null ? 0.5 : o.riaRate;
    const riaDed = Math.min(Math.max(0, o.riaGain || 0) * riaRate, base0);
    const base = base0 - riaDed;
    const rate = o.sme ? FSTOCK.smeRate : FSTOCK.rate;
    const national = trunc10(base * rate), local = trunc10(base * rate * FSTOCK.localRatio);
    const tax = national + local;
    return { stock, total, taxable, deductionUsed, base0, riaDed, base, rate, national, local, tax,
      effective: total > 0 ? tax / total : 0,
      room: Math.max(0, FSTOCK.deduction - taxable),           // 세금 없이 더 실현할 수 있는 이익
      lossToZero: base > 0 ? base : 0,                          // 손실을 이만큼 실현하면 세금 0
      split: national > FSTOCK.splitMin, splitAmount: national > FSTOCK.splitMin ? (national <= 2 * FSTOCK.splitMin ? national - FSTOCK.splitMin : Math.floor(national / 2)) : 0,
      noFilePenalty: trunc10(national * FSTOCK.noFilePenalty), latePenalty30: trunc10(national * FSTOCK.latePenaltyDaily * 30) };
  }
  // 연말 전략: 아직 안 판 종목의 평가이익·평가손실을 얼마나 실현하면 좋은지
  function foreignStockPlan(o) {
    const now = foreignStockTax(o);
    const unrealGain = Math.max(0, o.unrealGain || 0), unrealLoss = Math.max(0, o.unrealLoss || 0);
    const sellGain = Math.min(unrealGain, now.room);                                  // 비과세 범위 안에서 익절
    const sellLoss = Math.min(unrealLoss, now.lossToZero);                             // 세금 0이 되게 손절
    const afterLoss = foreignStockTax(Object.assign({}, o, { loss: (o.loss || 0) + sellLoss }));
    const afterAll = foreignStockTax(Object.assign({}, o, { loss: (o.loss || 0) + unrealLoss, gain: (o.gain || 0) + unrealGain }));
    return { now, sellGain, sellLoss, saveByLoss: now.tax - afterLoss.tax, afterLoss, afterAll, per100: trunc10(100 * MAN * (o.sme ? FSTOCK.smeRate : FSTOCK.rate) * (1 + FSTOCK.localRatio)) };
  }

  // ---------- 증여세 ----------
  // 상속세 및 증여세법(법률 제21065호 판, 시행 2026. 1. 2.): 제47조(과세가액, 채무 인수액 차감, 10년 안 동일인 증여 합계 1천만원 이상 가산, 직계존속은 그 배우자 포함),
  //   제53조(증여재산공제 10년 합산: 배우자 6억, 직계존속 5천만·미성년 2천만, 직계비속 5천만, 4촌 이내 혈족·3촌 이내 인척 1천만), 제53조의2(혼인 전후 2년·출산 2년, 직계존속, 합계 1억),
  //   제55조②(과세표준 50만원 미만 부과 안 함), 제56조·제26조(세율, 국세청 세액계산 흐름도로 표 확인), 제57조(세대생략 30%, 미성년 + 20억 초과 40%, 최근친 사망 예외),
  //   제58조(납부세액공제, 가산 재산 과세표준 비율 한도), 제68조(달 말일부터 3개월), 제69조②(신고세액공제 3%), 제70조②·시행령 제66조②(1천만원 초과 분납), 제71조(2천만원 초과 연부연납).
  //   시행령 제46조①1호(먼저 받은 증여부터 공제), 제46조의3(할증 = 산출세액 × 비율 × 30/40% − 종전 할증, 증여재산가액에 10년 합산분 포함). 국세기본법 제47조의2(무신고 20%).
  const GIFT = { limits: { spouse: 60000 * MAN, parent: 5000 * MAN, grandparent: 5000 * MAN, grandparentDeceased: 5000 * MAN, child: 5000 * MAN, relative: 1000 * MAN, other: 0 },
    minorLimit: 2000 * MAN, marriageCap: 10000 * MAN, addMin: 1000 * MAN, minBase: 50 * MAN, reportRate: 0.03, surcharge: 0.3, surchargeMinor: 0.4, surchargeMinorOver: 200000 * MAN,
    splitMin: 1000 * MAN, installmentMin: 2000 * MAN, noFilePenalty: 0.2,
    brackets: [[10000 * MAN, 0.1, 0], [50000 * MAN, 0.2, 1000 * MAN], [100000 * MAN, 0.3, 6000 * MAN], [300000 * MAN, 0.4, 16000 * MAN], [Infinity, 0.5, 46000 * MAN]] };
  function giftRate(base) {
    const b = GIFT.brackets.find((x) => base <= x[0]);
    return { rate: b[1], quick: b[2], tax: Math.max(0, Math.floor(base * b[1] - b[2])) };
  }
  // o: { amount, debt, relation, minor, marriage(혼인·출산 공제 해당), marriageUsed(합산되지 않는 다른 증여에서 쓴 혼인·출산 공제),
  //      prior(10년 안 같은 분 증여), priorTax(그때 산출세액), priorSurcharge(그때 할증세액), otherUsed(합산되지 않는 같은 그룹 증여에서 쓴 공제) }
  function giftTax(o) {
    const amount = Math.max(0, o.amount || 0), debt = Math.min(amount, Math.max(0, o.debt || 0)), net = amount - debt;
    const relation = o.relation || 'parent';
    const isAscendant = relation === 'parent' || relation === 'grandparent' || relation === 'grandparentDeceased';
    const limit = isAscendant && o.minor ? GIFT.minorLimit : (GIFT.limits[relation] || 0);
    const prior = Math.max(0, o.prior || 0), added = prior >= GIFT.addMin ? prior : 0;
    const taxable = net + added;
    const usedOutside = Math.max(0, o.otherUsed || 0) + (added ? 0 : Math.min(prior, limit));
    const roomDed = Math.max(0, limit - usedOutside);
    const deduction = Math.min(taxable, roomDed);
    const roomMarriage = isAscendant && o.marriage ? Math.max(0, GIFT.marriageCap - Math.max(0, o.marriageUsed || 0)) : 0;
    const marriageDed = Math.min(taxable - deduction, roomMarriage);
    const rawBase = taxable - deduction - marriageDed;
    const belowMin = rawBase > 0 && rawBase < GIFT.minBase;
    const base = belowMin ? 0 : rawBase;
    const r = giftRate(base);
    const calc = r.tax;
    const skip = relation === 'grandparent';
    const surRate = skip ? (o.minor && amount + added > GIFT.surchargeMinorOver ? GIFT.surchargeMinor : GIFT.surcharge) : 0;
    const surcharge = skip ? Math.max(0, Math.floor(calc * surRate) - Math.max(0, o.priorSurcharge || 0)) : 0;
    const priorBase = Math.max(0, added - deduction);
    const creditCap = base > 0 ? Math.floor(calc * Math.min(priorBase, base) / base) : 0;
    const priorCredit = Math.min(Math.max(0, o.priorTax || 0), creditCap);
    const beforeReport = Math.max(0, calc + surcharge - priorCredit);
    const reportCredit = Math.floor(beforeReport * GIFT.reportRate);
    const payable = trunc10(beforeReport - reportCredit);
    const splitAmount = payable > GIFT.splitMin ? (payable <= 2 * GIFT.splitMin ? payable - GIFT.splitMin : Math.floor(payable / 2)) : 0;
    return { amount, debt, net, added, taxable, limit, deduction, marriageDed, base, belowMin, rate: r.rate, quick: r.quick, calc, surRate, surcharge,
      priorCredit, beforeReport, reportCredit, payable, splitAmount, installment: payable > GIFT.installmentMin,
      noFilePenalty: trunc10(beforeReport * GIFT.noFilePenalty), noFileTotal: trunc10(beforeReport) + trunc10(beforeReport * GIFT.noFilePenalty),
      room: Math.max(0, roomDed + roomMarriage - taxable),
      effective: amount > 0 ? payable / amount : 0 };
  }
  // 신고기한: 증여받은 날이 속하는 달의 말일부터 3개월
  function giftDeadline(d) { return new Date(d.getFullYear(), d.getMonth() + 4, 0); }

  // ---------- 상속세 ----------
  // law.go.kr 2026-12-15 확인: 상속세 및 증여세법(법률 제21065호, 시행 2026. 1. 2.) 제13조(과세가액: 상속재산 − 제14조 + 10년 안 상속인 증여 + 5년 안 그 밖의 사람 증여),
  //   제14조(공과금·장례비용·채무), 제18조(기초공제 2억), 제19조(배우자공제: 실제 상속액과 [(상속재산 − 공과금·채무 + 상속인 사전증여) × 법정상속분 − 배우자 사전증여 과세표준]·30억 중 작은 금액, 최소 5억),
  //   제20조(자녀 1명 5천만, 미성년자 1천만 × 19세까지 연수(1년 미만은 1년), 65세 이상 5천만, 중복 합산), 제21조(일괄공제 5억과 큰 금액, 무신고 5억, 배우자 단독상속은 일괄공제 없음),
  //   제22조(순금융재산 2천만 이하 전액, 초과 20%·최소 2천만, 2억 한도), 제23조의2(동거주택 100%, 6억 한도), 제24조(공제 한도: 과세가액 5억 초과 시 가산한 증여재산(증여재산공제 뺀 금액) 차감),
  //   제25조②(과세표준 50만원 미만 부과 안 함), 제26조(세율, 증여세와 같은 표), 제28조(증여세액공제: 과세가액 5억 이하면 없음, 산출세액 × 증여 과세표준 비율 한도), 제67조(달 말일부터 6개월, 외국 9개월), 제69조①(신고세액공제 3%).
  //   시행령(대통령령 제36741호, 시행 2026. 10. 1.) 제9조②(장례비 500만 미만은 500만, 1천만 한도 + 봉안시설·자연장지 500만 한도). 민법 제1009조(배우자는 자녀·직계존속 상속분의 5할 가산).
  const INHERIT = { basic: 20000 * MAN, child: 5000 * MAN, minorPerYear: 1000 * MAN, elder: 5000 * MAN, lump: 50000 * MAN, spouseMin: 50000 * MAN, spouseMax: 300000 * MAN,
    funeralMin: 500 * MAN, funeralMax: 1000 * MAN, columbariumMax: 500 * MAN, finAll: 2000 * MAN, finRate: 0.2, finMax: 20000 * MAN, houseMax: 60000 * MAN,
    priorLimitOver: 50000 * MAN, minBase: 50 * MAN, reportRate: 0.03 };
  // o: { estate(상속재산 총액), debts(공과금·채무), funeral, columbarium, fin(순금융재산), priorHeirs(10년 안 상속인 증여), priorOthers(5년 안 그 밖의 사람 증여),
  //      priorGiftDed(그 증여 때 받은 증여재산공제 합계), priorGiftTax(그 증여의 증여세 산출세액), spouse(bool), spouseActual(배우자가 실제 받는 순액, 없으면 법정상속분),
  //      spousePriorBase(10년 안 배우자 증여 과세표준), children, minorAges[], elders(65세 이상 상속인·동거가족, 배우자 제외), parents(자녀가 없을 때 상속인이 되는 부모 수), house(동거주택 순액), filed(기한 안 신고) }
  function inheritanceTax(o) {
    const estate = Math.max(0, o.estate || 0), debts = Math.max(0, o.debts || 0);
    const funeralDed = Math.min(INHERIT.funeralMax, Math.max(INHERIT.funeralMin, o.funeral || 0)) + Math.min(INHERIT.columbariumMax, Math.max(0, o.columbarium || 0));
    const netEstate = Math.max(0, estate - debts - funeralDed);
    const priorHeirs = Math.max(0, o.priorHeirs || 0), priorOthers = Math.max(0, o.priorOthers || 0), prior = priorHeirs + priorOthers;
    const taxable = netEstate + prior;
    const children = Math.max(0, Math.floor(o.children || 0)), minors = (o.minorAges || []).filter((a) => a >= 0 && a < 19);
    const elders = Math.max(0, Math.floor(o.elders || 0)), filed = o.filed !== false, spouse = !!o.spouse;
    const minorDed = minors.reduce((s, a) => s + INHERIT.minorPerYear * Math.max(1, Math.ceil(19 - a)), 0);
    const itemized = INHERIT.basic + INHERIT.child * children + minorDed + INHERIT.elder * elders;
    const others = children > 0 ? 0 : Math.max(0, Math.floor(o.parents || 0));
    const spouseOnly = spouse && children === 0 && others === 0;
    const lumpUsed = spouseOnly ? false : (!filed || INHERIT.lump > itemized);
    const personal = spouseOnly ? itemized : (filed ? Math.max(itemized, INHERIT.lump) : INHERIT.lump);
    // 배우자 법정상속분
    const share = !spouse ? 0 : spouseOnly ? 1 : 1.5 / (1.5 + (children > 0 ? children : others));
    const shareBase = Math.max(0, estate - debts + priorHeirs);
    const spouseLimit = spouse ? Math.max(0, Math.min(INHERIT.spouseMax, Math.floor(shareBase * share) - Math.max(0, o.spousePriorBase || 0))) : 0;
    const spouseActual = spouse ? (o.spouseActual == null || o.spouseActual === '' ? Math.floor(Math.max(0, estate - debts) * share) : Math.max(0, o.spouseActual)) : 0;
    const spouseDed = spouse ? Math.max(INHERIT.spouseMin, Math.min(spouseActual, spouseLimit)) : 0;
    const fin = Math.max(0, o.fin || 0);
    const finDed = fin <= INHERIT.finAll ? fin : Math.min(INHERIT.finMax, Math.max(INHERIT.finAll, Math.floor(fin * INHERIT.finRate)));
    const houseDed = Math.min(INHERIT.houseMax, Math.max(0, o.house || 0));
    const sum = personal + spouseDed + finDed + houseDed;
    const priorAddBack = taxable > INHERIT.priorLimitOver ? Math.max(0, prior - Math.max(0, o.priorGiftDed || 0)) : 0;
    const dedLimit = Math.max(0, taxable - priorAddBack);
    const deduction = Math.min(sum, dedLimit);
    const rawBase = Math.max(0, taxable - deduction);
    const belowMin = rawBase > 0 && rawBase < INHERIT.minBase, base = belowMin ? 0 : rawBase;
    const r = giftRate(base), calc = r.tax;
    const priorBase = Math.max(0, prior - Math.max(0, o.priorGiftDed || 0));
    const creditCap = taxable > INHERIT.priorLimitOver && base > 0 ? Math.floor(calc * Math.min(priorBase, base) / base) : 0;
    const giftCredit = Math.min(Math.max(0, o.priorGiftTax || 0), creditCap);
    const beforeReport = Math.max(0, calc - giftCredit);
    const reportCredit = filed ? Math.floor(beforeReport * INHERIT.reportRate) : 0;
    const payable = trunc10(beforeReport - reportCredit);
    return { estate, debts, funeralDed, netEstate, prior, taxable, itemized, minorDed, personal, lumpUsed, spouseOnly, share, spouseLimit, spouseActual, spouseDed,
      finDed, houseDed, sum, dedLimit, deduction, capped: sum > dedLimit, base, belowMin, rate: r.rate, quick: r.quick, calc, giftCredit, beforeReport, reportCredit, payable,
      splitAmount: payable > GIFT.splitMin ? (payable <= 2 * GIFT.splitMin ? payable - GIFT.splitMin : Math.floor(payable / 2)) : 0, installment: payable > GIFT.installmentMin,
      effective: estate > 0 ? payable / estate : 0 };
  }
  // 신고기한: 사망한 달의 말일부터 6개월 (상속인·피상속인이 외국에 주소를 두면 9개월)
  function inheritDeadline(d, abroad) { return new Date(d.getFullYear(), d.getMonth() + (abroad ? 10 : 7), 0); }

  // ---------- 부가가치세 (개인사업자 확정신고) ----------
  // law.go.kr 2026-11-25 확인: 부가가치세법(법률 제21065호, 시행 2026. 1. 2.) 제30조(10%), 제37조(매출세액 − 매입세액, 넘으면 환급),
  //   제46조①(신용카드매출전표·현금영수증 발급액 1.3%, 연 1천만원 — 2026-12-31까지, 그 뒤 1%·500만원. 대상: 시행령 제73조①② 업종(소매·음식·숙박·
  //   미용 등)을 하는 개인사업자(사업장 직전 연도 공급가액 10억원 이하, 시행령 제88조③)와 제36조①2호 간이과세자(직전 연도 공급대가 4,800만원 미만·신규)),
  //   제46조②(납부할 세액을 넘는 공제는 없는 것), 제48조③(개인 일반과세자 예정고지 = 직전 과세기간 납부세액 50%, 50만원 미만 미징수), 제49조(확정신고 25일),
  //   제61조·시행령 제109조①(간이 기준 1억 400만원), 제62조①(기준 넘은 해의 다음 해 7월 1일부터 유형 변경),
  //   제63조②(간이 납부세액 = 공급대가 × 업종별 부가가치율 × 10%), ③1호(세금계산서 등 받은 매입 공급대가 × 0.5%), ⑥(간이는 공제 합계가 납부세액을 못 넘음),
  //   제66조(간이 예정부과 50%), 제67조(간이 과세기간 1/1~12/31, 다음 해 1월 25일 신고), 제69조①④(간이 공급대가 4,800만원 미만 납부의무 면제, 자진 납부분 환급),
  //   시행령(대통령령 제36133호, 시행 2026. 4. 1.) 제111조② 부가가치율 표(소매·재생용 재료수집·음식점 15%, 제조·농림어업·소화물 운송 20%, 숙박 25%,
  //   건설·운수창고·정보통신 30%, 금융보험·전문과학기술·사업시설관리·부동산 관련 서비스·부동산임대 40%, 그 밖 서비스 30%).
  // 조특법 제104조의8② 직접 전자신고 세액공제(간이는 남은 납부세액 한도), 시행령 제104조의5③④: 확정신고(제49조·제67조)에 5천원
  //   (2026. 2. 27. 개정 전 1만원, 부칙(대통령령 제36127호) 제25조: 시행 이후 전자신고분부터).
  // 미반영: 의제매입세액공제(제42조), 전자세금계산서 발급세액공제(제47조), 대손세액, 겸영 안분, 가산세.
  const VAT = { rate: 0.1, simpleLimit: 104000000, exemptLimit: 48000000, receiptLimit: 48000000, bigLimit: 1000000000,
    sectors: { retail: 0.15, manufacture: 0.2, lodging: 0.25, construction: 0.3, service: 0.3, finance: 0.4 },
    simplePurchaseRate: 0.005, eFiling: 5000 };
  // 신용카드 등 발급세액공제: 2026-12-31까지 1.3%·연 1천만원, 그 뒤 1%·연 500만원 (제46조①3호)
  function vatCardRule(year) { return (year || 2026) <= 2026 ? { rate: 0.013, cap: 10000000 } : { rate: 0.01, cap: 5000000 }; }
  // 확정신고 기한: 다음 해 1월 25일, 토·일이면 다음 월요일 (국세기본법 제5조. 공휴일은 1월 25일 근처에 설날이 오는 해만 따로 확인)
  function vatDeadline(year) {
    const d = new Date(year + 1, 0, 25);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
    return d;
  }
  // 간이과세자 한 해 확정신고. o: { sales(1년 공급대가, 부가세 포함), sector, purchases(세금계산서·카드 등으로 받은 매입 공급대가),
  //   card(카드·현금영수증 매출, 부가세 포함), consumer(시행령 제73조① 소비자 대상 업종), prevSales(직전 연도 공급대가, 선택), smallPrev(직전 연도 4,800만원 미만이었거나 올해 개업한 간이),
  //   eFile(직접 전자신고), prepaid(7월 예정부과로 이미 낸 세액), year }
  function simpleVat(o) {
    const z = (v) => Math.max(0, v || 0);
    const year = o.year || 2026, rule = vatCardRule(year);
    const sales = z(o.sales), rate = VAT.sectors[o.sector] != null ? VAT.sectors[o.sector] : 0.3;
    const base = Math.floor(sales * rate * VAT.rate + 1e-6);
    const purchaseCredit = Math.floor(z(o.purchases) * VAT.simplePurchaseRate + 1e-6);
    const receiptOnly = !!o.smallPrev || (o.prevSales != null && o.prevSales > 0 && o.prevSales < VAT.receiptLimit);
    const cardOk = !!o.consumer || receiptOnly;
    const cardFull = cardOk ? Math.min(Math.floor(z(o.card) * rule.rate + 1e-6), rule.cap) : 0;
    const credits = Math.min(base, purchaseCredit + cardFull);
    const lost = purchaseCredit + cardFull - credits;
    const afterCredits = base - credits;
    const eFile = o.eFile ? Math.min(VAT.eFiling, afterCredits) : 0;
    const exempt = sales < VAT.exemptLimit;
    const tax = exempt ? 0 : afterCredits - eFile;
    const prepaid = z(o.prepaid);
    // 같은 숫자를 일반과세자로 계산하면 (1년 합계, 전자신고 공제 제외 — 일반과세자는 1·2기 두 번 신고)
    const outTax = Math.floor(sales * 10 / 110 + 1e-6), inTax = Math.floor(z(o.purchases) * 10 / 110 + 1e-6);
    const gNet = outTax - inTax;
    const gCard = o.consumer ? Math.min(Math.floor(z(o.card) * rule.rate + 1e-6), rule.cap, Math.max(0, gNet)) : 0;
    return { year, sales, rate, base, purchaseCredit, receiptOnly, cardOk, cardFull, credits, lost, afterCredits, eFile, exempt,
      exemptTax: exempt ? afterCredits - eFile : 0, tax, prepaid, due: tax - prepaid,
      becomesGeneral: sales >= VAT.simpleLimit, overExempt: exempt ? 0 : sales - VAT.exemptLimit,
      generalTax: gNet - gCard, generalOut: outTax, generalIn: inTax, generalCard: gCard,
      effective: sales ? tax / sales : 0, deadline: vatDeadline(year) };
  }
  // 일반과세자(개인) 한 과세기간 확정신고. o: { supply(매출 공급가액, 부가세 별도), purchases(공제받을 매입 공급가액, 부가세 별도),
  //   card(카드·현금영수증 매출, 부가세 포함), cardOk(소비자 대상 업종·직전 연도 공급가액 10억 이하), cardUsed(올해 앞 과세기간에 받은 카드 공제),
  //   eFile, prepaid(예정고지·예정신고로 낸 세액), year }
  function generalVat(o) {
    const z = (v) => Math.max(0, v || 0);
    const year = o.year || 2026, rule = vatCardRule(year);
    const outTax = Math.floor(z(o.supply) * VAT.rate + 1e-6), inTax = Math.floor(z(o.purchases) * VAT.rate + 1e-6);
    const net = outTax - inTax;
    const cardRoom = Math.max(0, rule.cap - z(o.cardUsed));
    const cardFull = o.cardOk ? Math.min(Math.floor(z(o.card) * rule.rate + 1e-6), cardRoom) : 0;
    const cardCredit = Math.min(cardFull, Math.max(0, net));
    const after = net - cardCredit;
    // 전자신고 공제: 납부세액에서 빼거나 환급세액에 더함, 매출·매입이 모두 없으면 없음 (조특법 제104조의8② 단서)
    const active = outTax > 0 || inTax > 0;
    const eFile = o.eFile && active ? (after > 0 ? Math.min(VAT.eFiling, after) : VAT.eFiling) : 0;
    const prepaid = z(o.prepaid);
    const result = after - eFile - prepaid;
    return { year, outTax, inTax, net, cardRoom, cardFull, cardCredit, cardLost: cardFull - cardCredit, after, eFile, prepaid, result,
      refund: result < 0 ? -result : 0, payable: result > 0 ? result : 0, deadline: vatDeadline(year) };
  }


  // ---------- 연장·야간·휴일 근로수당 ----------
  // 근로기준법 제56조(①연장 50%, ②휴일 8시간 이내 50%·초과 100%, ③야간(22시~06시) 50%), 제50조(1일 8시간·1주 40시간),
  // 기간제법 제6조③(단시간근로자 소정근로시간 초과 50%). 상시 4명 이하 사업장은 제56조 미적용(시행령 제7조·별표 1, 고용노동부 답변)
  const zn = (v) => (isFinite(v) ? Number(v) : 0);
  const OVERTIME = { otRate: 0.5, nightRate: 0.5, hol8Rate: 0.5, holOverRate: 1.0, dayLimit: 8, monthBase: 209, nightStart: 22 * 60, nightEnd: 6 * 60 };
  // 월 통상임금 → 통상시급 (주 40시간 + 주휴 8시간 기준 월 209시간)
  function hourlyFromMonthly(m, base) { return m / (base || OVERTIME.monthBase); }
  // 'HH:MM' → 분
  function hm(s) {
    if (typeof s === 'number') return s;
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim());
    if (!m) return NaN;
    return Number(m[1]) * 60 + Number(m[2]);
  }
  // 출근·퇴근 시각으로 근로시간과 야간 시간(22~06시)을 구한다. 퇴근이 출근보다 이르면 다음 날 퇴근.
  // breakMin: 휴게시간 전체(분), nightBreakMin: 그중 22~06시에 쉰 시간(분)
  function shiftHours(start, end, breakMin, nightBreakMin) {
    const a = hm(start); let b = hm(end);
    if (!isFinite(a) || !isFinite(b)) return null;
    if (b <= a) b += 1440;
    const span = b - a;
    let night = 0;
    // 출근일 기준 0~6시, 22~30시(다음 날 6시), 46~54시 구간과 겹치는 분
    [[0, 360], [1320, 1800], [2760, 3240]].forEach(([x, y]) => { night += Math.max(0, Math.min(b, y) - Math.max(a, x)); });
    const br = Math.min(Math.max(0, breakMin || 0), span);
    const nbr = Math.min(Math.max(0, nightBreakMin || 0), br, night);
    return { span: span / 60, work: (span - br) / 60, night: (night - nbr) / 60 };
  }
  // 하루 근무 수당. work·night는 시간. holiday: 휴일근로, daily: 1일 소정근로시간, partTime: 단시간근로자(기간제법 제6조), small: 상시 4명 이하
  function overtimeDay(o) {
    const R = OVERTIME, wage = zn(o.wage), work = Math.max(0, zn(o.work)), night = Math.min(Math.max(0, zn(o.night)), work);
    const small = !!o.small;
    const daily = Math.min(R.dayLimit, o.daily > 0 ? o.daily : R.dayLimit);
    let regular = 0, ot = 0, hol8 = 0, holOver = 0;
    if (o.holiday) { hol8 = Math.min(work, R.dayLimit); holOver = Math.max(0, work - R.dayLimit); }
    else {
      const limit = o.partTime && !small ? daily : R.dayLimit;
      regular = Math.min(work, limit); ot = Math.max(0, work - limit);
    }
    const p = small ? { ot: 0, night: 0, hol8: 0, holOver: 0 } : { ot: R.otRate, night: R.nightRate, hol8: R.hol8Rate, holOver: R.holOverRate };
    const basePay = work * wage;
    const otPrem = ot * wage * p.ot, nightPrem = night * wage * p.night, hol8Prem = hol8 * wage * p.hol8, holOverPrem = holOver * wage * p.holOver;
    const premium = otPrem + nightPrem + hol8Prem + holOverPrem;
    return { wage, work, night, regular, ot, hol8, holOver, small, basePay, otPrem, nightPrem, hol8Prem, holOverPrem, premium, total: basePay + premium };
  }
  // 한 달(또는 한 주) 합계로 계산: 연장 시간·야간 시간·휴일 근무 일수 × 하루 시간. 기본급에 들어 있지 않은 추가 근로에 대해 받을 돈
  function overtimeMonth(o) {
    const R = OVERTIME, wage = zn(o.wage), small = !!o.small;
    const ot = Math.max(0, zn(o.ot)), night = Math.max(0, zn(o.night));
    const days = Math.max(0, Math.floor(zn(o.holDays))), hh = Math.max(0, zn(o.holHours));
    const hol8 = days * Math.min(hh, R.dayLimit), holOver = days * Math.max(0, hh - R.dayLimit);
    const otPay = ot * wage * (1 + (small ? 0 : R.otRate));
    const nightPay = night * wage * (small ? 0 : R.nightRate);
    const hol8Pay = hol8 * wage * (1 + (small ? 0 : R.hol8Rate));
    const holOverPay = holOver * wage * (1 + (small ? 0 : R.holOverRate));
    const total = otPay + nightPay + hol8Pay + holOverPay;
    const plain = (ot + hol8 + holOver) * wage;
    return { wage, ot, night, hol8, holOver, small, otPay, nightPay, hol8Pay, holOverPay, total, plain, premium: total - plain };
  }

  // ---------- 미사용 연차수당 (근로기준법 제60조⑤⑦·제61조, 시행령 제6조, 고용노동부 빠른인터넷상담) ----------
  // 시간급 통상임금 × 1일 소정근로시간 × 남은 일수. kind: month(월 통상임금 ÷ base) / day(÷ daily) / hour
  // unit 'hour'면 unused를 시간으로 본다. promoted: 회사가 사용 촉진 절차를 모두 지킴 → 보상 의무 없음, small: 상시 4명 이하
  function unusedLeavePay(o) {
    const wage = Math.max(0, zn(o.wage)), daily = o.daily > 0 ? Math.min(8, o.daily) : 8, base = o.base > 0 ? o.base : 209;
    const unused = Math.max(0, zn(o.unused));
    const hourly = o.kind === 'hour' ? wage : o.kind === 'day' ? wage / daily : wage / base;
    const hours = o.unit === 'hour' ? unused : unused * daily;
    const full = hourly * hours;
    return { hourly, daily, hours, perDay: hourly * daily, full, pay: o.small || o.promoted ? 0 : full };
  }
  // 1년 이상 근로자의 사용 촉진 기한(제61조①): 만료 6개월 전을 기준으로 10일 이내 촉구, 만료 2개월 전까지 시기 지정 통보
  // 만료일 12-31 → 7-1~7-10, 10-31 (고용노동부 상담 답변의 회계연도 예시와 같음)
  function leavePromotion(end) {
    const next = addDays(end, 1), first = addMonths(next, -6);
    return { firstFrom: first, firstTo: addDays(first, 9), secondBy: addDays(addMonths(next, -2), -1), payFrom: next };
  }

  // ---------- 주택 취득세 (개인 유상거래) ----------
  // 지방세법(법률 제21308호, 시행 2026. 7. 1.) 제11조①8호: 6억 이하 1%, 6억 초과 9억 이하 (가액×2/3억원 − 3)×1/100
  // (소수점 이하 다섯째 자리 반올림), 9억 초과 3%. 제13조의2①: 조정 2주택·비조정 3주택 4%+2%×2=8%, 조정 3주택+·비조정 4주택+ 12%.
  // 제151조①1호: 지방교육세 = 일반 세율×50%×20%, 중과는 (4%−2%)×20% = 0.4%.
  // 농어촌특별세법(법률 제21611호) 제5조①6호: 표준세율을 2%로 적용한 취득세액의 10%(=가액의 0.2%), 제5조①1호: 감면세액의 20%,
  // 제4조9호·11호 + 시행령 제4조⑤: 국민주택규모 이하 서민주택은 취득세·감면분 농특세 비과세.
  // 지방세특례제한법(법률 제21738호) 제36조의3: 생애최초, 12억 이하, 200만원(소형 비아파트·인구감소지역 300만원) 공제, 2028-12-31까지.
  const ACQ = { firstMax: 1200000000, firstUntil: '2028-12-31', heavyEdu: 0.004 };
  function acqRate(price) {
    if (price <= 600000000) return 0.01;
    if (price > 900000000) return 0.03;
    const r = (price * 2 / 300000000 - 3) / 100;
    return Math.round(r * 10000 + 1e-9) / 10000;
  }
  function acqTax(o) {
    const price = Math.max(0, o.price || 0), big = !!o.big;
    const firstCap = o.first && price <= ACQ.firstMax ? o.first : 0;
    const mode = firstCap ? 'normal' : (o.mode || 'normal'); // 생애최초 감면 시 제13조의2 중과 미적용
    if (mode !== 'normal') {
      const rate = mode === 'heavy12' ? 0.12 : 0.08;
      const acq = Math.floor(price * rate), edu = Math.floor(price * ACQ.heavyEdu);
      return { price, mode, rate, acq, relief: 0, acqPay: acq, edu, farm: big ? null : 0, total: acq + edu, farmUnknown: big };
    }
    const rate = acqRate(price);
    const acq = Math.floor(price * rate);
    const relief = Math.min(acq, firstCap);
    const edu = Math.floor(price * rate * 0.5 * 0.2);
    const farm = big ? Math.floor(price * 0.02 * 0.1) + Math.floor(relief * 0.2) : 0;
    const acqPay = acq - relief;
    return { price, mode, rate, acq, relief, acqPay, edu, farm, total: acqPay + edu + farm, firstEligible: !!o.first && price <= ACQ.firstMax };
  }

  // ---------- 자동차 취득세 (지방세법 제10조의5·제12조①2호·제17조·제150조, 시행령 제18조·제20조③·제23조, 지특법 제22조의2·제66조④⑤·제67조·제177조의2·제180조) ----------
  const CARACQ = {
    rates: { car: 0.07, light: 0.04, van: 0.05, lightvan: 0.04, biz: 0.04, moto: 0.02 },
    exemptMax: 500000,          // 제17조 면세점 (취득가액 50만원 이하)
    lightCap: 750000, lightUntil: '2027-12-31',   // 지특법 제67조①
    evCap: 1400000, evUntil: '2026-12-31', h2Until: '2027-12-31', // 지특법 제66조④⑤
    kidsUntil: '2027-12-31', kidsCap: 1400000, kids2Cap: 700000,  // 지특법 제22조의2
    minTaxLine: 2000000, minTaxRate: 0.85,        // 지특법 제177조의2①
  };
  // o: { price, vatIncl, used, standard, type, fuel('', 'ev', 'h2'), kids(0|2|3), seats7, date('YYYY-MM-DD') }
  function carAcqTax(o) {
    const type = CARACQ.rates[o.type] != null ? o.type : 'car';
    const price = Math.max(0, o.price || 0);
    const date = o.date || '2026-12-31';
    let base;
    if (o.used) base = Math.max(price, Math.max(0, o.standard || 0)); // 제10조의5①2호: 신고가가 시가표준액보다 적으면 시가표준액
    else base = o.vatIncl ? Math.round(price / 1.1) : price;           // 시행령 제18조②4호: 부가가치세 제외
    const rate = CARACQ.rates[type];
    if (base <= CARACQ.exemptMax) return { base, rate, tax: 0, relief: 0, pay: 0, reason: 'exempt', options: [] };
    const tax = Math.floor(base * rate);
    const opts = [];
    if (type === 'light' && date <= CARACQ.lightUntil) opts.push({ key: 'light', relief: Math.min(tax, CARACQ.lightCap), full: tax <= CARACQ.lightCap });
    if (type === 'lightvan' && date <= CARACQ.lightUntil) opts.push({ key: 'lightvan', relief: tax, full: true });
    if (o.fuel === 'ev' && date <= CARACQ.evUntil) opts.push({ key: 'ev', relief: Math.min(tax, CARACQ.evCap), full: tax <= CARACQ.evCap, noMin: true });
    if (o.fuel === 'h2' && type !== 'van' && type !== 'lightvan' && date <= CARACQ.h2Until) opts.push({ key: 'h2', relief: Math.min(tax, CARACQ.evCap), full: tax <= CARACQ.evCap, noMin: true });
    if ((o.kids === 3 || o.kids === 2) && type !== 'biz' && date <= CARACQ.kidsUntil) {
      const fullKind = type === 'van' || type === 'lightvan' || type === 'moto' || ((type === 'car' || type === 'light') && o.seats7);
      let relief, full;
      if (o.kids === 3) {
        if (fullKind) { relief = tax; full = true; }
        else { relief = Math.min(tax, CARACQ.kidsCap); full = tax <= CARACQ.kidsCap; }
      } else {
        relief = fullKind || tax <= CARACQ.kidsCap ? Math.floor(tax * 0.5) : CARACQ.kids2Cap; full = false;
      }
      opts.push({ key: 'kids' + o.kids, relief, full });
    }
    // 제177조의2: 면제인데 산출세액이 200만원을 넘으면 85%만 감면 (제66조는 제외)
    opts.forEach((x) => { if (x.full && !x.noMin && tax > CARACQ.minTaxLine) { x.relief = Math.floor(tax * CARACQ.minTaxRate); x.minTax = true; } });
    // 제180조: 감면 세액이 큰 것 하나만
    const best = opts.reduce((a, b) => (b.relief > (a ? a.relief : -1) ? b : a), null);
    const relief = best ? best.relief : 0;
    return { base, rate, tax, relief, pay: tax - relief, reason: best ? best.key : '', minTax: !!(best && best.minTax), options: opts };
  }

  // ---------- 해외직구 관세·부가세 (관세법 제18조·제30조·제40조·제94조4호, 시행령 제37조, 시행규칙 제45조②1호, 특송물품 수입통관 사무처리에 관한 고시 제9조, 부가가치세법 제27조2호·6호·제29조②, 개별소비세법 가방·시계 200만원 초과분) ----------
  const DUTY = {
    limit: 150, usLimit: 200,     // 시행규칙 제45조②1호 / 특송고시 제9조①1호 (한미 FTA 특송 특례, 목록통관)
    minCollect: 10000,            // 관세법 제40조, 시행령 제37조① (관세·내국세 포함 납부세액 1만원 미만 미징수)
    vatRate: 0.1,
    luxuryLine: 2000000, luxuryRate: 0.2, luxuryEdu: 0.3, // 고급 가방·시계: (과세가격+관세−200만원)×20%, 교육세 30%
    // 기본관세율: 관세청 해외직구물품 예상세액 조회(customs.go.kr) 품목표, 2026-11-29 확인
    cats: {
      clothes: { rate: 13 }, cosmetics: { rate: 8 }, health: { rate: 8, noList: true }, food: { rate: 8, noList: true },
      bags: { rate: 8 }, toys: { rate: 8 }, living: { rate: 8 }, electronics: { rate: 8 }, hair: { rate: 5 },
      books: { rate: 0, vatFree: true }, luxury: { rate: 8, luxury: true }, custom: { rate: 0 },
    },
    // 관세청 예상세액 조회 화면의 과세환율 (2026-11-29 조회, 매주 바뀜)
    fx: { USD: 1342.82, EUR: 1471.44, JPY: 8.4409, CNY: 201.42, GBP: 1757.96 },
  };
  const dfl = (x) => Math.floor(x + 1e-7);
  // o: { items: [{ price, cat, rate }], shipping, fx, usdFx, fromUS, post, noList }
  function dutyTax(o) {
    const fx = o.fx > 0 ? o.fx : DUTY.fx.USD;
    const usdFx = o.usdFx > 0 ? o.usdFx : fx;
    const items = (o.items || []).filter((x) => x && x.price > 0).map((x) => {
      const c = DUTY.cats[x.cat] || DUTY.cats.custom;
      const rate = x.cat === 'custom' || !DUTY.cats[x.cat] ? Math.max(0, x.rate || 0) : c.rate;
      return { price: x.price, cat: DUTY.cats[x.cat] ? x.cat : 'custom', rate, noList: !!c.noList, vatFree: !!c.vatFree, luxury: !!c.luxury };
    });
    const goodsF = items.reduce((a, x) => a + x.price, 0);
    const goodsKrw = dfl(goodsF * fx);
    const goodsUsd = goodsF * fx / usdFx;
    const noList = !!o.noList || items.some((x) => x.noList);
    const limit = o.fromUS && !o.post && !noList ? DUTY.usLimit : DUTY.limit;
    const ship = Math.max(0, o.shipping || 0);
    const base = { goodsF, goodsKrw, goodsUsd, limit, noList, fx, usdFx };
    if (!items.length) return Object.assign(base, { exempt: true, lines: [], duty: 0, excise: 0, edu: 0, vat: 0, total: 0, pay: 0 });
    if (goodsUsd <= limit + 1e-9) {
      return Object.assign(base, { exempt: true, room: limit - goodsUsd, lines: [], duty: 0, excise: 0, edu: 0, vat: 0, total: 0, pay: 0 });
    }
    // 한도를 넘으면 공제 없이 (물품가격 + 국제운임)에 과세. 운임은 물건값 비율로 나눔
    const lines = items.map((x) => {
      const cv = dfl((x.price + ship * x.price / goodsF) * fx);
      const duty = dfl(cv * x.rate / 100);
      const excise = x.luxury ? dfl(Math.max(0, cv + duty - DUTY.luxuryLine) * DUTY.luxuryRate) : 0;
      const edu = dfl(excise * DUTY.luxuryEdu);
      const vat = x.vatFree ? 0 : dfl((cv + duty + excise + edu) * DUTY.vatRate);
      return { cat: x.cat, rate: x.rate, cv, duty, excise, edu, vat, tax: duty + excise + edu + vat };
    });
    const sum = (k) => lines.reduce((a, l) => a + l[k], 0);
    const total = sum('tax');
    return Object.assign(base, { exempt: false, over: goodsUsd - limit, lines, cv: sum('cv'), duty: sum('duty'), excise: sum('excise'), edu: sum('edu'), vat: sum('vat'),
      total, pay: total < DUTY.minCollect ? 0 : total, small: total > 0 && total < DUTY.minCollect });
  }

  // ---------- 주택 양도소득세 (소득세법 제89조①3호·제95조②③·제103조·제104조①⑦·제105조, 시행령 제154조①⑥·제159조의4·제160조·제167조의10①12의2, 지방세법 제103조의3) ----------
  const HOUSE_CGT = { highPrice: 1200000000, basic: 2500000, local: 0.1, graceUntil: '2026-05-09' };
  // 보유·거주 기간별 장기보유특별공제율. table2(1세대1주택, 거주 2년 이상): 보유 3년부터 해마다 4%(최대 40%) + 거주 2년 8%, 3년부터 해마다 4%(최대 40%)
  function houseLtcgRate(holdYears, residYears, table2) {
    if (holdYears < 3) return { hold: 0, resid: 0, rate: 0 };
    if (!table2) { const r = Math.min(0.3, 0.02 * holdYears); return { hold: r, resid: 0, rate: r }; }
    const hold = Math.min(0.4, 0.04 * holdYears);
    const resid = residYears >= 3 ? Math.min(0.4, 0.04 * residYears) : residYears >= 2 ? 0.08 : 0;
    return { hold, resid, rate: hold + resid };
  }
  // 양도일이 속하는 달의 말일부터 2개월 (예정신고·납부 기한)
  function houseCgtDeadline(sale) { return new Date(sale.getFullYear(), sale.getMonth() + 3, 0); }
  // o: { sale, acq, cost(필요경비), acqDate, saleDate, residMonths, houses(1|2|3), adjAcq(취득 당시 조정대상지역), adjSale(양도 당시 조정대상지역), heavyExempt, share(지분 0~1) }
  function houseCgt(o) {
    const sale = Math.max(0, o.sale || 0), acq = Math.max(0, o.acq || 0), cost = Math.max(0, o.cost || 0);
    const share = o.share > 0 && o.share <= 1 ? o.share : 1;
    const held = fullMonths(o.acqDate, o.saleDate), holdYears = Math.floor(held / 12);
    const residMonths = Math.max(0, Math.min(o.residMonths || 0, held)), residYears = Math.floor(residMonths / 12);
    const houses = o.houses || 1, oneHouse = houses === 1;
    const gain = sale - acq - cost;
    const deadline = houseCgtDeadline(o.saleDate);
    const base = { sale, gain, held, holdYears, residMonths, residYears, deadline, share };
    const exemptOk = oneHouse && held >= 24 && (!o.adjAcq || residMonths >= 24);
    const exemptWhy = !oneHouse ? 'houses' : held < 24 ? 'hold' : (o.adjAcq && residMonths < 24) ? 'resid' : '';
    if (gain <= 0) return Object.assign(base, { exemptOk, exemptWhy, loss: true, tax: 0, local: 0, total: 0 });
    if (exemptOk && sale <= HOUSE_CGT.highPrice) return Object.assign(base, { exemptOk, exempt: true, tax: 0, local: 0, total: 0 });
    const ratio = exemptOk ? (sale - HOUSE_CGT.highPrice) / sale : 1;
    const grace = held >= 24 && o.saleDate <= parseDate(HOUSE_CGT.graceUntil);
    const heavy = !oneHouse && !!o.adjSale && !o.heavyExempt && !grace;
    const surcharge = heavy ? (houses >= 3 ? 0.3 : 0.2) : 0;
    const table2 = oneHouse && residMonths >= 24;
    const lt = heavy ? { hold: 0, resid: 0, rate: 0 } : houseLtcgRate(holdYears, residYears, table2);
    const taxableGain = Math.floor(gain * ratio * share);
    const ltcg = Math.floor(taxableGain * lt.rate);
    const income = taxableGain - ltcg;
    const taxBase = Math.max(0, income - HOUSE_CGT.basic);
    const basicTax = incomeTax(taxBase) + taxBase * surcharge;
    const shortRate = held < 12 ? 0.7 : held < 24 ? 0.6 : 0;
    const shortTax = taxBase * shortRate;
    const tax = Math.floor(Math.max(basicTax, shortTax));
    const local = Math.floor(tax * HOUSE_CGT.local);
    return Object.assign(base, { exemptOk, exemptWhy, exempt: false, high: exemptOk, ratio, heavy, surcharge, grace: grace && !oneHouse && !!o.adjSale,
      table2: !heavy && table2 && holdYears >= 3, lt, taxableGain, ltcg, income, taxBase, basicTax, shortRate, shortTax,
      usedShort: shortTax > basicTax, tax, local, total: tax + local });
  }

  // 건강보험 피부양자 소득·재산 요건 (2026-12-11 law.go.kr 원문 확인)
  // 국민건강보험법 시행규칙(보건복지부령 제1202호, 시행 2026. 9. 28.) 제2조①(부양요건 + 소득·재산요건), 별표 1(부양요건, 10호 형제자매:
  //   30세 미만·65세 이상·장애인·상이 국가유공자·보훈보상대상자), 별표 1의2(<개정 2025. 4. 23.>: 1호 가목 소득 합계 연 2천만원 이하, 나목 사업소득 없을 것
  //   (사업자등록 없음(주택임대소득 있으면 제외)·장애인·상이자면 연 500만원 이하는 없는 것으로 봄), 라목 기혼이면 부부 모두,
  //   2호 가목 재산세 과세표준 합 5.4억 이하 또는 5.4억 초과 9억 이하이면서 소득 1천만원 이하, 나목 형제자매 1.8억 이하)
  //   제44조①(소득 산정: 이자·배당소득금액(소득세법 제14조③6호 금융소득 1천만원 이하면 합산 안 함), 사업소득금액, 근로소득은 총급여(제20조① 각 호 합계),
  //   연금소득은 총연금액, 기타소득금액)
  // 국민건강보험법 시행령(대통령령 제36867호, 시행 2026. 12. 1.) 제41조①(이자·배당·사업·근로·연금·기타 6가지, 비과세 제외, 공적연금은 소득세법 제20조의3② 미적용 = 전액)
  //   ③(반영 시기: 1~10월은 전전년도, 연금은 전년도 / 11~12월은 전년도)
  // 공단 정관 제43조의4②1(6월 1일 기준 재산세 자료를 그해 11월 ~ 다음 해 10월에 반영), 공단 웹진 2023-09(사적연금은 포함 안 됨)
  // 지방세법 시행령 제109조①(토지·건축물 70%, 주택 60%, 2026년 1세대1주택 43/44/45%)
  const HDEP = { income: 2000 * MAN, incomeMid: 1000 * MAN, bizSmall: 500 * MAN, fin: 1000 * MAN,
    prop: 54000 * MAN, propHigh: 90000 * MAN, propSibling: 18000 * MAN, landFmv: 0.7 };
  // 판단에 쓰는 자료 연도. d: 판단하는 날짜
  function healthDepYears(d) {
    const y = d.getFullYear(), m = d.getMonth() + 1, late = m >= 11;
    return { income: late ? y - 1 : y - 2, pension: y - 1, property: late ? y : y - 1,
      until: late ? new Date(y + 1, 9, 31) : new Date(y, 9, 31) };
  }
  // 한 사람의 소득 합계. o: { wage(총급여, 비과세 제외), publicPension(공적연금 연간 총액, 유족·장애연금 등 비과세 제외), fin(이자+배당),
  //   business(사업소득금액), other(기타소득금액), bizReg(사업자등록), rental(주택임대소득 있음), disabled(장애인·상이자) }
  function healthDepIncome(o) {
    const n = (k) => Math.max(0, o[k] || 0);
    const finIn = n('fin') > HDEP.fin ? n('fin') : 0;
    const parts = { wage: n('wage'), pension: n('publicPension'), fin: finIn, business: n('business'), other: n('other') };
    const total = Object.values(parts).reduce((a, b) => a + b, 0);
    const biz = parts.business;
    // 사업소득 허용: 0원이거나, (사업자등록 없고 주택임대소득 없음) 또는 장애인·상이자이면서 500만원 이하
    const bizEase = (!o.bizReg && !o.rental) || !!o.disabled;
    const bizOk = biz === 0 || (bizEase && biz <= HDEP.bizSmall);
    const bizWhy = bizOk ? '' : !bizEase ? (o.rental && !o.bizReg ? 'rental' : 'reg') : 'over500';
    return { parts, total, finSkipped: n('fin') > 0 && !finIn, bizOk, bizWhy, incomeOk: total <= HDEP.income, ok: bizOk && total <= HDEP.income };
  }
  // 재산세 과세표준 어림: 주택 공시가격(1세대1주택이면 2026년 특례 비율), 토지·건축물 시가표준액
  function healthDepPropBase(o) {
    const house = Math.max(0, o.house || 0), land = Math.max(0, o.land || 0);
    const fmv = house ? (o.oneHouse ? PROP_TAX.oneFmv.find(([top]) => house <= top)[1] : PROP_TAX.fmv) : 0;
    return { fmv, house: Math.floor(house * fmv), land: Math.floor(land * HDEP.landFmv), total: Math.floor(house * fmv) + Math.floor(land * HDEP.landFmv) };
  }
  // 전체 판단. o: { rel: 'spouse'|'parent'|'child'|'grand'|'inlaw'|'sibling', age(만 나이, 형제자매만), married(형제자매 미혼 여부 반대), disabled,
  //   me: healthDepIncome 입력, spouse: 같은 형식 또는 null(기혼이면 배우자도 판단), propBase(재산세 과세표준 합) }
  function healthDependent(o) {
    const me = healthDepIncome(o.me || {});
    const sp = o.spouse ? healthDepIncome(o.spouse) : null;
    const prop = Math.max(0, o.propBase || 0), sibling = o.rel === 'sibling';
    // 소득요건(부부 모두)
    const incomeOk = me.ok && (!sp || sp.ok);
    // 재산요건
    let propOk, propTier;
    if (sibling) { propOk = prop <= HDEP.propSibling; propTier = propOk ? 'sibling' : 'siblingOver'; }
    else if (prop <= HDEP.prop) { propOk = true; propTier = 'low'; }
    else if (prop <= HDEP.propHigh) { propOk = me.total <= HDEP.incomeMid; propTier = propOk ? 'mid' : 'midOver'; }
    else { propOk = false; propTier = 'high'; }
    // 형제자매 부양요건 중 나이·장애·미혼
    let relOk = true, relWhy = '';
    if (sibling) {
      const a = o.age == null ? -1 : o.age;
      if (!(o.disabled || a < 30 || a >= 65)) { relOk = false; relWhy = 'age'; }
      else if (o.married) { relOk = false; relWhy = 'married'; }
    }
    const ok = incomeOk && propOk && relOk;
    const roomIncome = HDEP.income - me.total;
    const roomMid = prop > HDEP.prop && prop <= HDEP.propHigh && !sibling ? HDEP.incomeMid - me.total : null;
    return { me, sp, prop, incomeOk, propOk, propTier, relOk, relWhy, ok, roomIncome, roomMid,
      pensionMonthly: Math.floor(HDEP.income / 12) };
  }

  // ---------- 지역가입자 건강보험료 + 임의계속가입 비교 (2026-12-13 law.go.kr 원문 확인) ----------
  // 국민건강보험법(법률 제21687호, 시행 2026. 11. 27.) 제69조⑤(소득 + 재산, 세대 단위)·⑥, 제71조①②, 제72조①, 제107조(10원 미만 끝수 버림), 제110조(임의계속가입)
  // 시행령(대통령령 제36867호, 시행 2026. 12. 1.) 제41조④(2천만원), 제42조①(주택이 없을 때만 전월세), 제42조의2②③(주택대출 제외), 제44조(1만분의 719, 211.5원),
  //   별표 4 <개정 2024. 5. 7.>(1억원 공제, 재산 60등급)
  // 시행규칙(보건복지부령 제1202호) 제44조(근로·연금 50%, 소득월액 28만원 이하는 하한액, 금융소득 1천만원 이하 제외), 별표 8((보증금 + 월세 × 40) × 30%)
  // 월별 건강보험료액의 상한과 하한에 관한 고시(제2025-222호) 20,160원 ~ 4,591,740원, 보험료 경감고시(제2025-221호) 제4조(농어촌 22%)·제9조(임의계속 50%)
  // 장기요양은 공단 모의계산과 같이 건강보험료 대비 비율을 소수 넷째 자리로 반올림해 곱함(0.9448 ÷ 7.19 = 13.14%)
  const REGION = { perPoint: 211.5, propDeduct: 10000 * MAN, min: 20160, max: 4591740, lowMonthly: 28 * MAN, pensionWage: 0.5,
    loanMax: 5000 * MAN, loanBaseMax: 26400 * MAN, rentRate: 0.3, rentMonths: 40, farm: 0.22, otherOver: 2000 * MAN,
    // [등급 상한(만원, 이하), 점수]
    grades: [[450, 22], [900, 44], [1350, 66], [1800, 97], [2250, 122], [2700, 146], [3150, 171], [3600, 195], [4050, 219], [4500, 244],
      [5020, 268], [5590, 294], [6220, 320], [6930, 344], [7710, 365], [8590, 386], [9570, 412], [10700, 439], [11900, 465], [13300, 490],
      [14800, 516], [16400, 535], [18300, 559], [20400, 586], [22700, 611], [25300, 637], [28100, 659], [31300, 681], [34900, 706], [38800, 731],
      [43200, 757], [48100, 785], [53600, 812], [59700, 841], [66500, 881], [74000, 921], [82400, 961], [91800, 1001], [103000, 1041], [114000, 1091],
      [127000, 1141], [142000, 1191], [158000, 1241], [176000, 1291], [196000, 1341], [218000, 1391], [242000, 1451], [270000, 1511], [300000, 1571], [330000, 1641],
      [363000, 1711], [399300, 1781], [439230, 1851], [483153, 1921], [531468, 1991], [584615, 2061], [643077, 2131], [707385, 2201], [778124, 2271], [Infinity, 2341]] };
  function regionGrade(amount) {
    if (amount <= 0) return { grade: 0, points: 0 };
    const i = REGION.grades.findIndex(([top]) => amount <= top * MAN);
    return { grade: i + 1, points: REGION.grades[i][1] };
  }
  const fl10 = (x) => Math.floor(x / 10 + 1e-7) * 10;
  function regionLtc(at) {
    let r = SOCIAL.ltcRates[0];
    SOCIAL.ltcRates.forEach((x) => { if (at >= parseDate(x.from)) r = x; });
    return { ratio: Math.round(r.rate / SOCIAL.healthRate * 1e4) / 1e4, pending: !!r.pending };
  }
  // o: { at(기준일), business(사업·기타소득금액), fin(이자+배당), pension(공적연금 총액), wage(총급여), propBase(재산세 과세표준 합), noHouse(주택 없음), deposit, rent,
  //      loan(공제 신청한 주택대출 잔액, 구입 또는 전월세), farm(농어촌 경감), lastPay(퇴직 전 12개월 평균 보수월액) }
  function regionalHealth(o) {
    const R = REGION, n = (k) => Math.max(0, o[k] || 0), at = o.at || parseDate('2026-12-01'), L = regionLtc(at);
    const fin = n('fin') > HDEP.fin ? n('fin') : 0;
    const raw = n('business') + fin + n('pension') + n('wage');
    const counted = n('business') + fin + (n('pension') + n('wage')) * R.pensionWage;
    const monthly = counted / 12, lowIncome = monthly <= R.lowMonthly;
    const incomePart = lowIncome ? R.min : Math.min(R.max, fl(monthly * SOCIAL.healthRate / 10000));
    const propBase = n('propBase');
    // 전월세는 주택이 없을 때만 넣음(시행령 제42조①2호). 주택 없이 토지만 있으면 둘을 합산(별표 4 제1호, 공단 모의계산으로 확인)
    const rentEval = o.noHouse ? Math.floor((n('deposit') + n('rent') * R.rentMonths) * R.rentRate) : 0;
    let loanCut = 0, loanWhy = '';
    if (n('loan')) {
      if (o.noHouse) loanCut = Math.min(n('loan') * R.rentRate, n('deposit') * R.rentRate);
      else if (propBase > R.loanBaseMax) loanWhy = 'base';
      // 1세대 1주택 공정시장가액비율: 공시가격 3억 이하(과표 1.29억 이하) 43%, 6억 이하(과표 2.64억 이하) 44%
      else loanCut = Math.min(n('loan') * (propBase <= 12900 * MAN ? 0.43 : 0.44), propBase, R.loanMax);
    }
    const propNet = Math.max(0, propBase + rentEval - R.propDeduct - loanCut);
    const g = regionGrade(propNet), propPart = fl(g.points * R.perPoint);
    const health = Math.min(R.max, Math.max(R.min, fl10(incomePart + propPart)));
    const farmCut = o.farm ? fl10(health * R.farm) : 0;
    const ltc = fl10((health - farmCut) * L.ratio);
    const r = { raw, counted, fin, finSkipped: n('fin') > 0 && !fin, monthly, lowIncome, incomePart, propBase, rentEval, loanCut, loanWhy, propNet, grade: g.grade, points: g.points, propPart,
      health, capped: health === R.max, farmCut, ltc, ltcRatio: L.ratio, ltcPending: L.pending, total: health - farmCut + ltc, keep: null };
    if (n('lastPay')) {
      const full = Math.min(SOCIAL.healthMax, Math.max(SOCIAL.healthMin, fl(n('lastPay') * SOCIAL.healthRate / 10000)));
      const base = fl10(full / 2), baseLtc = fl10(base * L.ratio);
      // 보수 외 소득이 연 2천만원을 넘으면 초과분에 따로 부과 (소득 종류 비율대로 근로·연금은 50%)
      const extra = raw > R.otherOver ? Math.min(R.max, fl10((raw - R.otherOver) / 12 * (counted / raw) * SOCIAL.healthRate / 10000)) : 0;
      const extraLtc = fl10(extra * L.ratio);
      r.keep = { base, baseLtc, extra, extraLtc, total: base + baseLtc + extra + extraLtc };
      r.keep.diff = r.total - r.keep.total;
    }
    return r;
  }

  // ---------- 금융소득종합과세 + 고배당기업 배당 분리과세 (2026-12-12 law.go.kr 원문 확인) ----------
  // 소득세법 제14조③5·6호(2천만원 이하 분리과세, 조특법 분리과세 소득은 2천만원 판정에서 제외)·④(가산액은 판정에서 제외), 제15조2호(산출세액 − 배당세액공제와 제62조2호 중 큰 금액),
  //   제17조③(배당가산율 10%, 2027. 1. 1. 이후 지급분 11%: 법률 제21221호 제17조제3항·부칙 제1조·제14조), 제56조, 제62조, 제129조①(14%), 시행령 제116조의2(이자 → 그 밖의 배당 → 고배당 → 가산 대상 배당 순으로 합산)
  // 조특법 제104조의27(고배당기업 배당: 14/20/25/30%, 2028. 12. 31.이 속하는 사업연도까지, 신고 때 합산배제 신청)
  const FIN = { base: 2000 * MAN, rate: 0.14, gross: (y) => (y >= 2027 ? 0.11 : 0.1),
    high: [[2000, 0.14, 0], [30000, 0.20, 280], [500000, 0.25, 5880], [Infinity, 0.30, 123380]] };
  function highDividendTax(h) {
    let lower = 0;
    if (h <= 0) return 0;
    for (const [upper, rate, acc] of FIN.high) {
      if (h <= upper * MAN) return acc * MAN + (h - lower * MAN) * rate;
      lower = upper;
    }
  }
  // interest 이자, divOther 가산 안 되는 배당(펀드·ETF·리츠·해외주식), divCorp 가산되는 국내 법인 배당, other 다른 종합소득금액, deductions 소득공제
  function finIncomeGlobal(o) {
    const F = o.interest + o.divOther + o.divCorp, otherBase = Math.max(0, o.other - o.deductions);
    const otherTax = incomeTax(otherBase), withheld = F * FIN.rate, floor = withheld + otherTax;
    if (F <= FIN.base) return { total: F, over: false, excess: 0, gross: 0, credit: 0, general: floor, compare: floor, tax: floor, otherTax, withheld, finTax: withheld, extra: 0 };
    const excess = F - FIN.base, gross = Math.min(o.divCorp, excess) * FIN.gross(o.year);
    const base = Math.max(0, excess + gross + o.other - o.deductions);
    const general = incomeTax(base) + FIN.base * FIN.rate;
    const calc = Math.max(general, floor), tax = Math.max(calc - gross, floor);
    return { total: F, over: true, excess, gross, base, credit: calc - tax, general, compare: floor, tax, otherTax, withheld, finTax: tax - otherTax, extra: tax - otherTax - withheld };
  }
  function financialIncomeTax(o) {
    const a = { year: o.year || 2026, interest: o.interest || 0, divOther: o.divOther || 0, divCorp: o.divCorp || 0, other: o.other || 0, deductions: o.deductions || 0 };
    const high = o.high || 0, all = finIncomeGlobal({ ...a, divCorp: a.divCorp + high });
    const r = { year: a.year, high, all, room: FIN.base - all.total };
    if (high > 0) {
      const rest = finIncomeGlobal(a), highTax = highDividendTax(high);
      r.sep = { rest, highTax, finTax: rest.finTax + highTax, extra: rest.extra + highTax - high * FIN.rate };
      r.diff = all.finTax - r.sep.finTax; // 양수면 분리과세가 유리
      r.better = r.diff > 0.5 ? 'sep' : r.diff < -0.5 ? 'all' : 'same';
    }
    r.best = r.better === 'sep' ? r.sep : all;
    r.extraLocal = Math.max(0, r.best.extra) * 1.1;
    return r;
  }

  // ---------- 스트레스 DSR 대출 한도 ----------
  // 근거: 금융위 2026-12-10 보도자료 표1·표2 (2026년 12월 현행과 2027년 상반기), 은행업감독규정 별표 6 제4호, 시행세칙 별표 18 표 3
  // 스트레스 금리는 매년 6월·12월 은행연합회 고시로 바뀐다. 지방 2단계는 2027-06-30까지.
  const DSR = {
    limit: { bank: 0.4, nonbank: 0.5 }, freeTotal: 1e8, // 총대출 1억원 이하면 차주단위 DSR 미적용
    stress: { capital: 3.0, local: 1.5 }, base: { capital: 1, local: 0.5 },
    // [고정기간(변동주기) ÷ 만기 하한, 적용비율]
    mixed: { capital: [[0.7, 0], [0.5, 0.4], [0.3, 0.6], [0, 0.8]], local: [[0.7, 0], [0.5, 0.2], [0.3, 0.4], [0, 0.6]] },
    periodic: { capital: [[0.7, 0], [0.5, 0.2], [0.3, 0.3], [0, 0.4]], local: [[0.7, 0], [0.5, 0.1], [0.3, 0.2], [0, 0.3]] },
    maxYears: { capital: 30, local: 40 }, creditYears: 5,
    ltv: { reg: 0.4, metro: 0.7, local: 0.7 }, ltvFirst: { reg: 0.7, metro: 0.7, local: 0.8 }, firstCap: 6e8,
    priceCap: [[15e8, 6e8], [25e8, 4e8], [Infinity, 2e8]], // 수도권·규제지역 주택구입목적
  };
  // region: 'reg'(규제지역) | 'metro'(수도권 비규제) | 'local'(그 밖의 지방), type: 'variable' | 'mixed' | 'periodic' | 'fixed'
  // 가산할 스트레스 금리(%p) = 스트레스 금리 × 기본 적용비율 × 대출유형별 적용비율
  function dsrStress(region, type, fixedYears, years) {
    const z = region === 'local' ? 'local' : 'capital';
    let typeRate = 1;
    if (type === 'fixed') typeRate = 0;
    else if (type !== 'variable' && fixedYears >= 5) typeRate = DSR[type][z].find((b) => fixedYears / years >= b[0] - 1e-9)[1];
    return { stress: DSR.stress[z], base: DSR.base[z], typeRate, add: Math.round(DSR.stress[z] * DSR.base[z] * typeRate * 1e6) / 1e6 };
  }
  // 원리금균등으로 매달 1원씩 갚을 때 빌릴 수 있는 원금
  function annuityFactor(ratePct, years) {
    const r = ratePct / 1200, n = years * 12;
    return r === 0 ? n : (1 - Math.pow(1 + r, -n)) / r;
  }
  // 신용대출 1년 원리금: 원금은 잔액(마이너스통장은 한도) ÷ 5년, 분할상환은 약정만기(5~10년), 이자는 잔액 × 금리
  function dsrCredit(balance, ratePct, installmentYears) {
    const y = installmentYears ? Math.min(10, Math.max(5, installmentYears)) : DSR.creditYears;
    return balance / y + balance * ratePct / 100;
  }
  // o: { income, sector('bank'|'nonbank'), region, ratePct, years, type, fixedYears, credit, creditRate, creditYears, otherYear(그 밖의 대출 1년 원리금), want, price, first }
  function dsrLimit(o) {
    const limit = DSR.limit[o.sector || 'bank'], s = dsrStress(o.region, o.type, o.fixedYears || 0, o.years);
    const creditYear = dsrCredit(o.credit || 0, o.creditRate || 0, o.creditYears), used = creditYear + (o.otherYear || 0);
    const room = Math.max(0, o.income * limit - used);
    const at = (add) => room / 12 * annuityFactor(o.ratePct + add, o.years);
    const r = { limit, stress: s, creditYear, used, room, usedRatio: used / o.income, max: at(s.add), noStress: at(0) };
    r.caps = [];
    if (o.price) {
      r.ltvRate = (o.first ? DSR.ltvFirst : DSR.ltv)[o.region];
      r.caps.push(['ltv', o.price * r.ltvRate]);
      if (o.region !== 'local') r.caps.push(['price', DSR.priceCap.find((b) => o.price <= b[0])[1]]);
      else if (o.first) r.caps.push(['first', DSR.firstCap]);
    }
    r.final = r.max; r.by = 'dsr';
    r.caps.forEach((c) => { if (c[1] < r.final) { r.final = c[1]; r.by = c[0]; } });
    if (o.want) {
      r.wantYear = o.want / annuityFactor(o.ratePct + s.add, o.years) * 12;
      r.wantPay = o.want / annuityFactor(o.ratePct, o.years);
      r.wantDsr = (used + r.wantYear) / o.income;
    }
    return r;
  }

  // ---------- 근로장려금·자녀장려금 (2026-12-16 law.go.kr 원문 확인, 2026년 소득 → 2027년 5월 신청분) ----------
  // 조세특례제한법(시행 2026. 9. 18.) 제100조의3①(총소득기준 2,200/3,200/4,400만원 미만, 재산 2억4천만원 미만)⑤(단독·홑벌이·맞벌이, 300만원),
  //   제100조의5①(산정식)④(재산 1억7천만원 이상 50%), 제100조의7②(기한 후 95%)③(1만5천원 미만 없음, 점증 10만원·점감 3만원 최소),
  //   제100조의28①(자녀장려금 총소득 7천만원 미만), 제100조의29①(산정식), 제100조의31②(3만원 최소)
  // 시행령(시행 2026. 12. 3.) 제100조의2④2(상용근로자 월평균 500만원 이상 제외), 제100조의3①(연간 총소득, 업종별 조정률), 제100조의31②(자녀세액공제 차감)
  // 2026-12-02 국회 의결된 인상안(맞벌이 5,200만원, 최대 360만원 등)은 2027. 1. 1. 이후 개시 과세기간(2027년 소득, 2028년 5월 신청)부터라 여기 넣지 않음
  // 실제 지급액은 시행령 별표 11·11의2 산정표(구간별 금액)로 정해져 이 산정식 값과 조금 다를 수 있음
  const EITC = {
    limit: { single: 2200 * MAN, one: 3200 * MAN, two: 4400 * MAN }, ctcLimit: 7000 * MAN,
    asset: 24000 * MAN, assetHalf: 17000 * MAN, earnerMin: 300 * MAN, late: 0.95,
    // [점증 끝, 최대액, 점감 끝] — 법 제100조의5① 표
    curve: { single: [400 * MAN, 165 * MAN, 900 * MAN, 2200 * MAN], one: [700 * MAN, 285 * MAN, 1400 * MAN, 3200 * MAN], two: [800 * MAN, 330 * MAN, 1700 * MAN, 4400 * MAN] },
    // 자녀 1명당 [감액 시작, 감액 폭(50만원이 줄어드는 구간 길이)] — 법 제100조의29① 표
    ctc: { one: [2100 * MAN, 4900 * MAN], two: [2500 * MAN, 4500 * MAN] }, ctcPer: 100 * MAN, ctcCut: 50 * MAN,
    // 시행령 제100조의3①4 업종별 조정률
    rates: [['wholesale', '도매업', 0.2], ['retail', '농업·임업·어업, 소매업', 0.25], ['etc', '광업, 자동차·부품 판매, 그 밖의 사업', 0.3],
      ['food', '제조업, 음식점업(주점 제외), 부동산매매업', 0.4], ['build', '전기·가스·수도, 건설업', 0.45],
      ['bar', '주점업, 숙박업, 운수업, 출판·영상·방송통신업 등', 0.55], ['it', '상품중개업, 컴퓨터·정보서비스업, 보험·금융 관련 서비스업', 0.6],
      ['repair', '금융업, 예술·스포츠·여가, 수리·기타 개인서비스업', 0.7], ['pro', '부동산 관련 서비스, 전문·과학·기술, 사업지원, 교육, 보건·복지', 0.75],
      ['person', '인적용역(프리랜서 3.3%), 임대업(부동산 제외), 가구 내 고용', 0.9]],
  };
  function eitcRate(key) { const r = EITC.rates.find((x) => x[0] === key); return r ? r[2] : 0; }
  // p: { wage(총급여), biz(사업 수입금액), bizType } → 총급여액 등
  function eitcEarned(p) { p = p || {}; return Math.max(0, p.wage || 0) + Math.max(0, p.biz || 0) * eitcRate(p.bizType); }
  function eitcCurve(type, e) {
    const [a, max, b, c] = EITC.curve[type];
    if (e < a) return { amount: e * max / a, seg: 'up' };
    if (e < b) return { amount: max, seg: 'flat' };
    if (e < c) return { amount: max - (e - b) * max / (c - b), seg: 'down' };
    return { amount: 0, seg: 'none' };
  }
  function ctcCurve(type, e, kids) {
    const [start, len] = EITC.ctc[type];
    if (e < start) return kids * EITC.ctcPer;
    if (e < EITC.ctcLimit) return kids * (EITC.ctcPer - (e - start) * EITC.ctcCut / len);
    return 0;
  }
  // o: { me:{wage,biz,bizType}, married, spouse:{...}, kids, parent70, other(이자·배당·연금·기타소득금액, 부부 합), assets, late, childCredit, highEarner }
  function eitc(o) {
    const me = eitcEarned(o.me), sp = o.married ? eitcEarned(o.spouse) : 0;
    const kids = Math.max(0, Math.floor(o.kids || 0)), earned = me + sp;
    const total = earned + Math.max(0, o.other || 0), assets = Math.max(0, o.assets || 0);
    let type;
    if (o.married) type = me >= EITC.earnerMin && sp >= EITC.earnerMin ? 'two' : 'one';
    else type = kids > 0 || o.parent70 ? 'one' : 'single';
    const factor = (assets >= EITC.assetHalf ? 0.5 : 1) * (o.late ? EITC.late : 1);
    const r = { me, sp, earned, total, type, kids, assets, factor, half: assets >= EITC.assetHalf, assetOk: assets < EITC.asset,
      limit: EITC.limit[type], eitc: 0, ctc: 0, eitcWhy: '', ctcWhy: '' };
    // 근로장려금
    const cv = eitcCurve(type, earned);
    r.seg = cv.seg; r.eitcRaw = cv.amount;
    if (earned <= 0) r.eitcWhy = 'noEarn';
    else if (!r.assetOk) r.eitcWhy = 'asset';
    else if (total >= r.limit) r.eitcWhy = 'income';
    else if (o.highEarner) r.eitcWhy = 'high';
    else {
      const a = cv.amount * factor;
      if (a < 15000) { r.eitc = 0; r.eitcWhy = 'small'; }
      else if (cv.seg === 'up' && a < 100000) { r.eitc = 100000; r.eitcMin = true; }
      else if (cv.seg === 'down' && a < 30000) { r.eitc = 30000; r.eitcMin = true; }
      else r.eitc = Math.floor(a + 1e-6);
    }
    // 자녀장려금 (단독가구는 자녀가 없으니 대상 아님, 자녀가 있으면 배우자 없어도 홑벌이)
    const ctype = type === 'two' ? 'two' : 'one';
    r.ctcType = ctype; r.ctcRaw = kids > 0 ? ctcCurve(ctype, earned, kids) : 0;
    r.childCredit = Math.max(0, o.childCredit || 0);
    if (kids <= 0) r.ctcWhy = 'noKid';
    else if (earned <= 0) r.ctcWhy = 'noEarn';
    else if (!r.assetOk) r.ctcWhy = 'asset';
    else if (total >= EITC.ctcLimit) r.ctcWhy = 'income';
    else {
      const a = r.ctcRaw * factor - r.childCredit;
      if (a <= 0) { r.ctc = 0; r.ctcWhy = 'credit'; }
      else if (a < 30000) { r.ctc = 30000; r.ctcMin = true; }
      else r.ctc = Math.floor(a + 1e-6);
    }
    r.sum = r.eitc + r.ctc;
    return r;
  }


  // ---------- 국민연금 조기·연기 수령 비교 ----------
  // 근거: 국민연금법(law.go.kr, 시행 2026. 10. 20.판) 제61조②(조기노령연금), 제62조(연기 1개월당 1천분의 6, 일부 연기 50~90%),
  // 제63조②(조기 70·76·82·88·94%, 1개월마다 1천분의 5 가산), 제63조의2(소득활동 감액: 초과소득월액 200만원 이상부터,
  // 감액은 연금액의 1/2 한도, 법률 제21203호 2025. 12. 16. 개정, 2026. 6. 17. 시행·2025. 1. 1. 소득부터),
  // 제66조(60세(수급연령) 전 소득이 있으면 조기노령연금 지급 정지), 부칙(법률 제8541호) 제8조(출생연도별 지급연령 +1~5세).
  // 국민연금공단 노령연금 안내(nps.or.kr getOHAF0100M0): 2026년 A값 3,193,511원, 연 6%/7.2%, 연기 최대 5년(66~70세 종료)
  const NPTIME = {
    aValue: { 2024: 2989237, 2026: 3193511 }, aYear: 2026,
    earlyPerMonth: 0.005, deferPerMonth: 0.006, maxMonths: 60,
    cutFrom: 200 * MAN, partials: [0.5, 0.6, 0.7, 0.8, 0.9],
  };
  function pensionStartAge(birthYear) {
    if (birthYear <= 1952) return 60;
    if (birthYear <= 1956) return 61;
    if (birthYear <= 1960) return 62;
    if (birthYear <= 1964) return 63;
    if (birthYear <= 1968) return 64;
    return 65;
  }
  // shiftMonths: 음수면 조기(최대 −60), 양수면 연기(최대 60) → 정상 연금액 대비 비율
  function pensionTimingRate(shiftMonths) {
    const m = Math.max(-NPTIME.maxMonths, Math.min(NPTIME.maxMonths, Math.round(shiftMonths)));
    return m < 0 ? 1 + NPTIME.earlyPerMonth * m : 1 + NPTIME.deferPerMonth * m;
  }
  // 제63조의2: 노령연금 수급 중 소득이 있을 때 빼는 금액 (수급연령부터 5년 동안 적용)
  function pensionWorkCut(pension, income, aValue) {
    const a = aValue == null ? NPTIME.aValue[NPTIME.aYear] : aValue;
    const ex = (income || 0) - a;
    let cut = 0;
    if (ex < 200 * MAN) cut = 0;
    else if (ex < 300 * MAN) cut = 15 * MAN + (ex - 200 * MAN) * 0.15;
    else if (ex < 400 * MAN) cut = 30 * MAN + (ex - 300 * MAN) * 0.2;
    else cut = 50 * MAN + (ex - 400 * MAN) * 0.25;
    return Math.floor(Math.min(cut, pension / 2));
  }
  // o: { birthYear, monthly(정상 수령 월액, 부양가족연금 제외), lifeAge(몇 세까지 받는다고 볼지), income(월 소득금액),
  //      workUntil(그 소득이 몇 세까지), aValue, partial(연기 비율 0.5~1, 기본 1 = 전부) }
  // 금액은 오늘 돈 가치 기준(매년 물가만큼 오르는 것은 모든 선택지에 똑같이 적용되므로 빼고 비교)
  function pensionTiming(o) {
    const s = pensionStartAge(o.birthYear);
    const a = o.aValue == null ? NPTIME.aValue[NPTIME.aYear] : o.aValue;
    const income = o.income || 0, workUntil = o.workUntil == null ? 0 : o.workUntil;
    const partial = o.partial == null ? 1 : o.partial;
    const life = o.lifeAge, base = o.monthly;
    const t0 = (s - 5) * 12, tEnd = Math.max(life, 100) * 12;
    function plan(k) {
      const start = s + k;
      const p = { years: k, startAge: start, rate: pensionTimingRate(k * 12), available: true, cutMonths: 0, cutTotal: 0 };
      if (k < 0) {
        p.monthly = Math.floor(base * p.rate);
        if (income > a && workUntil > start) p.available = false;
      } else if (k === 0) p.monthly = base;
      else {
        p.during = partial < 1 ? Math.floor(base * (1 - partial)) : 0;
        p.monthly = Math.floor(base * (1 - partial) + base * partial * (1 + NPTIME.deferPerMonth * 12 * k));
      }
      // 월별 지급액 (t: 태어난 뒤 개월 수)
      p.pay = function (t) {
        let amt;
        if (t < start * 12) amt = k > 0 && t >= s * 12 ? p.during : 0;
        else amt = p.monthly;
        if (!amt) return 0;
        if (t >= s * 12 && t < (s + 5) * 12 && t < workUntil * 12) return amt - pensionWorkCut(amt, income, a);
        return amt;
      };
      let cum = 0;
      p.cum = [];
      for (let t = t0; t < tEnd; t++) {
        const v = p.pay(t);
        const full = t < start * 12 ? (k > 0 && t >= s * 12 ? p.during : 0) : p.monthly;
        if (v < full) { p.cutMonths++; if (t < life * 12) p.cutTotal += full - v; }
        cum += v;
        p.cum.push(cum);
      }
      p.total = p.cum[life * 12 - t0 - 1] || 0;
      return p;
    }
    const plans = [];
    for (let k = -5; k <= 5; k++) plans.push(plan(k));
    const normal = plans[5];
    plans.forEach((p) => {
      p.breakEven = null;
      if (p.years === 0) return;
      // 조기: 정상 수령 누적액이 조기 누적액을 따라잡는 나이, 연기: 연기 누적액이 정상 누적액을 따라잡는 나이
      const startT = Math.max(p.startAge, s) * 12;
      for (let t = startT; t < tEnd; t++) {
        const i = t - t0, me = p.cum[i], nm = normal.cum[i];
        if (p.years < 0 ? nm >= me : me >= nm) { p.breakEven = (t + 1) / 12; break; }
      }
      p.diff = p.total - normal.total;
      delete p.pay;
    });
    delete normal.pay;
    plans.forEach((p) => { delete p.cum; });
    return { startAge: s, aValue: a, plans, normal };
  }

  global.Calc = {
    PYEONG, parseDate, daysBetween, addDays, addMonths, fullYears, fullMonths, fmtDate,
    severance, annualLeave, weeklyHolidayHours, monthlyHours, MIN_WAGE, minWage, minWageNotes, loan, savings, age, bmi,
    UNEMPLOYMENT: UI_RULES, unemployment, parentalLeave, brokerage, BASE_RATE, legalConversionRate, SERVICE, discharge,
    earnedIncomeDeduction, incomeTax, earnedTaxCredit, childTaxCredit, cardDeduction, cardPlan, deductionSaving, medicalCredit, MEDICAL, medicalDetail, medicalCouple, EDU, eduPerson, eduCredit, yearEndTax, childCreditAge, dependentInfo, coupleDependents, DEP, dependentIncome, dependentCheck, dependentSaving, yearInsurance, SME, smeAge, smePeriod, smeEmployee,
    CAR_TAX, carCcRate, carAge, carTax,
    homelessStart, homelessPoints, dependentPoints, accountPoints, spouseAccountPoints, housingScore,
    PENSION, pensionCredit, PENSION_OUT, pensionAgeRate, pensionIncomeDeduction, pensionWithdraw, prepaymentFee, loanStampTax, refinance,
    serviceYears, serviceDeduction, convertedPayDeduction, retirementTax,
    SOCIAL, socialInsurance,
    DAILY, dailyWorkerTax,
    MATERNITY, maternityCaps, maternityLeave, spouseLeave,
    YOUTH_LEAP, youthLeapContribution, youthLeap,
    YOUTH_FUTURE, youthFuture,
    GPA, gpa, gpaConvert, gpaTarget,
    ELEC, electricBill, applianceKwh,
    JONGBU, PROP_TAX, progressiveTax, housePropertyTax, jongbu,
    HOMETOWN, hometownCredit,
    DONATION, donationCredit,
    RENT, rentRate, rentYearAmount, rentCredit, rentCouple,
    HOUSING, housingDeduction, housingSubRoom,
    FSTOCK, foreignTrade, foreignStockTax, foreignStockPlan,
    GIFT, giftRate, giftTax, giftDeadline, INHERIT, inheritanceTax, inheritDeadline,
    VAT, vatCardRule, vatDeadline, simpleVat, generalVat,
    OVERTIME, hourlyFromMonthly, hm, shiftHours, overtimeDay, overtimeMonth, unusedLeavePay, leavePromotion,
    ACQ, acqRate, acqTax,
    CARACQ, carAcqTax,
    DUTY, dutyTax,
    HOUSE_CGT, houseLtcgRate, houseCgtDeadline, houseCgt,
    FIN, highDividendTax, finIncomeGlobal, financialIncomeTax,
    HDEP, healthDepYears, healthDepIncome, healthDepPropBase, healthDependent,
    REGION, regionGrade, regionalHealth,
    DSR, dsrStress, annuityFactor, dsrCredit, dsrLimit,
    NPTIME, pensionStartAge, pensionTimingRate, pensionWorkCut, pensionTiming,
    EITC, eitcRate, eitcEarned, eitcCurve, ctcCurve, eitc,
    comma, won, korean,
  };

  // ---------- 화면 연결 ----------
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function num(id) {
    const el = $(id);
    if (!el) return 0;
    const v = parseFloat(String(el.value).replace(/,/g, ''));
    return isFinite(v) ? v : 0;
  }
  function date(id) { return parseDate($(id).value); }
  function val(id) {
    const el = $(id);
    if (el) return el.value;
    const checked = document.querySelector(`input[name="${id}"]:checked`);
    return checked ? checked.value : '';
  }
  function today(id) {
    const d = new Date();
    $(id).value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  // 금액 입력칸에 천 단위 쉼표를 넣고, 커서 위치는 숫자 개수 기준으로 유지
  function formatMoneyInput(el) {
    const pos = el.selectionStart || 0;
    const digitsBefore = el.value.slice(0, pos).replace(/[^\d]/g, '').length;
    const raw = el.value.replace(/[^\d]/g, '');
    el.value = raw ? Number(raw).toLocaleString('ko-KR') : '';
    let i = 0, seen = 0;
    while (i < el.value.length && seen < digitsBefore) { if (/\d/.test(el.value[i])) seen++; i++; }
    try { el.setSelectionRange(i, i); } catch (e) { /* 포커스 없는 경우 */ }
    const hint = el.parentElement.querySelector('.unit-hint');
    if (hint) hint.textContent = raw && Number(raw) >= 10000 ? korean(Number(raw)) + '원' : '';
  }

  // headline: [라벨, 값], rows: [[라벨, 값], ...], notes: [문장, ...]
  function result(headline, rows, notes) {
    let h = '';
    if (headline) h += `<div class="headline"><span>${esc(headline[0])}</span><strong>${headline[1]}</strong></div>`;
    if (rows && rows.length) {
      h += '<dl class="rows">' + rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('') + '</dl>';
    }
    (notes || []).forEach((n) => { h += `<p class="note">${n}</p>`; });
    return h;
  }

  // compute()가 HTML을 돌려주면 표시, null이면 안내 문구, 예외면 오류 문구
  function bind(formId, outId, compute) {
    const form = $(formId), out = $(outId);
    const placeholder = '<p class="hint">값을 입력하면 바로 계산됩니다.</p>';
    function run() {
      try {
        const html = compute();
        out.innerHTML = html || placeholder;
        out.classList.toggle('filled', !!html);
      } catch (e) {
        out.innerHTML = `<p class="error">${esc(e.message)}</p>`;
        out.classList.remove('filled');
      }
    }
    form.querySelectorAll('input.money').forEach((el) => {
      if (!el.parentElement.querySelector('.unit-hint')) {
        const s = document.createElement('span');
        s.className = 'unit-hint';
        el.insertAdjacentElement('afterend', s);
      }
      el.addEventListener('input', () => formatMoneyInput(el));
      if (el.value) formatMoneyInput(el);
    });
    form.addEventListener('input', run);
    form.addEventListener('change', run);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      run();
      out.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    run();
  }

  global.UI = { $, esc, num, date, val, today, result, bind };
})(window);
