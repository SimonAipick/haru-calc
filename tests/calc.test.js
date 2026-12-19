// 계산 로직 회귀 테스트. 실행: ./test.sh (macOS 내장 jsc) 또는 node tests/calc.test.js
var isNode = typeof require === 'function' && typeof process === 'object';
var window = this;
if (isNode) {
  window = globalThis.window = globalThis;
  require('vm').runInThisContext(require('fs').readFileSync(require('path').join(__dirname, '../assets/calc.js'), 'utf8'));
} else {
  load(arguments[0] || 'assets/calc.js');
}
var log = isNode ? console.log : print;
var fails = 0, total = 0;
function eq(name, got, want, tol) {
  tol = tol == null ? 0.5 : tol;
  total++;
  var ok = typeof want === 'number' ? Math.abs(got - want) <= tol : got === want;
  if (!ok) { fails++; log('FAIL ' + name + ' got=' + got + ' want=' + want); }
}
var C = window.Calc, D = C.parseDate;

// 퇴직금: 2년(731일), 3개월 900만원, 3개월 총일수 92일
var s = C.severance({ start: D('2023-01-01'), end: D('2025-01-01'), wage3m: 9000000 });
eq('sev days', s.days, 731); eq('sev days3m', s.days3m, 92); eq('sev amount', s.amount, 9000000 / 92 * 30 * 731 / 365, 0.01);
// 연차
eq('leave 6mo', C.annualLeave(D('2025-01-15'), D('2025-07-15')).days, 6);
eq('leave 11mo cap', C.annualLeave(D('2025-01-01'), D('2025-12-31')).days, 11);
eq('leave 1y', C.annualLeave(D('2024-01-01'), D('2025-01-01')).days, 15);
eq('leave 3y', C.annualLeave(D('2022-01-01'), D('2025-01-01')).days, 16);
eq('leave 21y', C.annualLeave(D('2000-01-01'), D('2021-01-01')).days, 25);
eq('leave 30y', C.annualLeave(D('1990-01-01'), D('2020-01-01')).days, 25);
// 주휴·월 환산
eq('hh 40', C.weeklyHolidayHours(40), 8); eq('hh 20', C.weeklyHolidayHours(20), 4);
eq('hh 14', C.weeklyHolidayHours(14), 0); eq('hh 50', C.weeklyHolidayHours(50), 8);
eq('mh 40', C.monthlyHours(40), 209); eq('mh 20', C.monthlyHours(20), 104);
// 대출: 1억, 4.5%, 360개월 원리금균등 월 506,685원
var L = C.loan(1e8, 4.5, 360, 'annuity');
eq('annuity pmt', L.rows[0].payment, 506685, 1); eq('annuity end', L.rows[359].balance, 0, 0.01);
var Lp = C.loan(12e6, 6, 12, 'principal');
eq('principal first', Lp.rows[0].payment, 1060000); eq('principal int', Lp.totalInterest, 390000, 0.01);
var Lb = C.loan(1e7, 6, 12, 'bullet');
eq('bullet int', Lb.totalInterest, 600000, 0.01); eq('bullet last', Lb.rows[11].payment, 10050000, 0.01);
eq('zero rate', C.loan(1200, 0, 12, 'annuity').rows[0].payment, 100, 0.001);
// 적금: 월 100만, 5%, 12개월 단리 → 이자 325,000
var sv = C.savings({ kind: 'installment', amount: 1e6, ratePct: 5, months: 12, compound: false, taxRate: 0.154 });
eq('inst int', sv.interest, 325000, 0.01); eq('inst tax', sv.tax, 50050);
eq('deposit', C.savings({ kind: 'deposit', amount: 1e7, ratePct: 3, months: 12, compound: false, taxRate: 0 }).interest, 300000, 0.01);
// 나이·날짜
var a = C.age(D('2000-11-01'), D('2026-10-31'));
eq('age man', a.man, 25); eq('age year', a.year, 26); eq('until bday', a.untilBirthday, 1);
var a2 = C.age(D('2000-02-29'), D('2027-03-01'));
eq('leap next', a2.nextBirthday.getFullYear(), 2028); eq('leap man', a2.man, 27);
eq('addMonths eom', C.addMonths(D('2025-03-31'), -1).getDate(), 28);
eq('100th day', C.daysBetween(D('2026-01-01'), C.addDays(D('2026-01-01'), 99)), 99);
eq('bmi', C.bmi(170, 65).value, 22.49, 0.01);
eq('korean', C.korean(123456789), '1억 2,345만 6,789');

// 실업급여 (2026): 3개월 92일
var u = C.unemployment({ end: D('2026-10-01'), wage3m: 9000000, over50: false, insured: 1, dailyHours: 8 });
eq('ue days3m', u.days3m, 92); eq('ue floor daily', u.daily, 66048); eq('ue days', u.payDays, 150); eq('ue total', u.total, 9907200);
var u2 = C.unemployment({ end: D('2026-10-01'), wage3m: 15000000, over50: true, insured: 4, dailyHours: 8 });
eq('ue cap daily', u2.daily, 68100); eq('ue cap total', u2.total, 18387000);
eq('ue 4h floor', C.unemployment({ end: D('2026-10-01'), wage3m: 3000000, over50: false, insured: 0, dailyHours: 4 }).daily, 33024);
// 실업급여 2027 이직자: 최저시급 10,700원 → 하한 68,480원(8시간)이 상한 68,100원보다 높아 하한 적용 (고용보험법 제46조②)
var u3 = C.unemployment({ end: D('2027-02-01'), wage3m: 9000000, over50: false, insured: 1, dailyHours: 8 });
eq('ue27 floor', u3.daily, 68480); eq('ue27 total', u3.total, 10272000); eq('ue27 over cap', u3.floorOverCap, true);
var u4 = C.unemployment({ end: D('2027-02-01'), wage3m: 15000000, over50: true, insured: 4, dailyHours: 8 });
eq('ue27 high wage still floor', u4.daily, 68480); eq('ue27 high total', u4.total, 18489600);
// 퇴사일 2027-01-01 = 이직일 2026-12-31 → 2026년 최저시급
var u5 = C.unemployment({ end: D('2027-01-01'), wage3m: 3000000, over50: false, insured: 0, dailyHours: 8 });
eq('ue leave 12-31 uses 2026', u5.daily, 66048); eq('ue leave year', u5.leaveYear, 2026);
eq('ue27 4h floor', C.unemployment({ end: D('2027-03-01'), wage3m: 3000000, over50: false, insured: 0, dailyHours: 4 }).daily, 34240);
eq('ue27 6.5h floor', C.unemployment({ end: D('2027-03-01'), wage3m: 3000000, over50: false, insured: 0, dailyHours: 6.5 }).daily, 55640);
// 육아휴직
eq('pl 12m', C.parentalLeave(3000000, 12, false).total, 23100000);
eq('pl floor', C.parentalLeave(800000, 7, false).total, 5500000);
eq('pl 6+6 max', C.parentalLeave(5000000, 6, true).total, 20000000);
eq('pl 6+6 mid', C.parentalLeave(3200000, 6, true).total, 17600000);
// 중개보수
eq('br sale 5억', C.brokerage('sale', 5e8).fee, 2000000);
eq('br sale 1억', C.brokerage('sale', 1e8).fee, 500000);
eq('br sale 1.8억 cap', C.brokerage('sale', 1.8e8).fee, 800000);
eq('br sale 2억 boundary', C.brokerage('sale', 2e8).fee, 800000);
eq('br sale 10억', C.brokerage('sale', 1e9).fee, 5000000);
eq('br jeonse 3억', C.brokerage('lease', 0, 3e8, 0).fee, 900000);
eq('br monthly x100', C.brokerage('lease', 0, 1e7, 5e5).fee, 240000);
var bm = C.brokerage('lease', 0, 5e6, 3e5);
eq('br monthly x70 amount', bm.amount, 26000000); eq('br monthly x70 fee', bm.fee, 130000);
// 전월세 전환율
eq('conv legal', C.legalConversionRate(), 5.25); eq('conv legal old', C.legalConversionRate(3.0), 5); eq('conv cap 10', C.legalConversionRate(9), 10);
// 전역일
function ymd(d) { return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
eq('dc army', ymd(C.discharge(D('2026-01-05'), 18)), '2027-7-4');
eq('dc eom', ymd(C.discharge(D('2025-08-31'), 18)), '2027-2-28');
eq('dc social', ymd(C.discharge(D('2026-03-01'), 21)), '2027-11-30');
eq('dc 30th', ymd(C.discharge(D('2024-05-30'), 18)), '2025-11-29');
eq('dc 31st', ymd(C.discharge(D('2024-05-31'), 18)), '2025-11-30');

// 연말정산 2026 귀속 (손으로 계산한 값)
eq('eid 5천', C.earnedIncomeDeduction(5e7), 12250000); eq('eid 4천', C.earnedIncomeDeduction(4e7), 11250000); eq('eid 2억', C.earnedIncomeDeduction(2e8), 16750000);
eq('eid cap', C.earnedIncomeDeduction(4e8), 2e7);
eq('tax 1400', C.incomeTax(1.4e7), 840000); eq('tax 1억', C.incomeTax(1e8), 19560000); eq('tax 12억', C.incomeTax(1.2e9), 474060000);
eq('etc 1억 floor', C.earnedTaxCredit(19560000, 1e8), 500000); eq('etc 5천', C.earnedTaxCredit(3465000, 5e7), 660000);
eq('etc small', C.earnedTaxCredit(1000000, 3e7), 550000);
eq('child 3', C.childTaxCredit(3, 0), 950000); eq('child 1 + 둘째 출산', C.childTaxCredit(1, 2), 750000);
var cd = C.cardDeduction({ gross: 4e7, credit: 1.5e7, debit: 6e6, market: 1e6, transit: 5e5, culture: 0, kids: 0 });
eq('card amount', cd.amount, 3150000); eq('card extra', cd.extra, 150000); eq('card ded', cd.deduction, 3150000);
eq('card min in debit', C.cardDeduction({ gross: 6e7, credit: 1e7, debit: 1e7 }).deduction, 1500000);
eq('card min in market', C.cardDeduction({ gross: 4e7, credit: 0, debit: 2e6, market: 1e7 }).deduction, 800000);
eq('card 8천 kids2', C.cardDeduction({ gross: 8e7, credit: 5e7, market: 3e6, kids: 2 }).deduction, 4200000);
eq('medical', C.medicalCredit(5e7, 1e6, 3e6), 375000);
var ye = C.yearEndTax({ gross: 5e7, people: 1, pension: 2250000, insurance4: 2e6, prepaid: 3e6 });
eq('ye A', ye.A.decided, 2880000); eq('ye B', ye.B.decided, 3050000); eq('ye best', ye.decided, 2880000);
eq('ye refund', ye.refund, 120000); var ys = C.yearEndTax({ gross: 3e7, people: 1, pension: 1350000 }); eq('ye std wins', ys.decided, 490000); eq('ye std flag', ys.best.itemized, false); eq('ye rent', C.yearEndTax({ gross: 3e7, people: 1, pension: 1350000, rentEligible: true, rent: 6e6 }).decided, 0); eq('ye refund total', ye.refundTotal, 132000);

// 자동차세 (손으로 계산한 값)
var ct = C.carTax({ kind: 'cc', cc: 1998, start: D('2025-03-10'), year: 2027, month: 1 });
eq('car age 3', ct.n1, 3); eq('car half', ct.h1, 189810); eq('car annual', ct.annual, 379620); eq('car total', ct.total, 493506);
eq('car jan ded', ct.prepay.deduction, 17368.92, 0.01); eq('car jan pay', ct.prepay.pay, 470926.41, 0.01);
var co = C.carTax({ kind: 'cc', cc: 999, start: D('2010-05-01'), year: 2027 });
eq('car old cap12', co.n2, 12); eq('car old annual', co.annual, 39960); eq('car old total', co.total, 51948); eq('car no prepay', co.prepay, undefined);
eq('car 1600', C.carTax({ kind: 'cc', cc: 1600, start: D('2027-01-05'), year: 2027 }).annual, 224000);
eq('car 1601', C.carTax({ kind: 'cc', cc: 1601, start: D('2027-01-05'), year: 2027 }).annual, 320200);
var ch = C.carTax({ kind: 'cc', cc: 2000, start: D('2026-09-01'), year: 2028, month: 9 });
eq('car 2H n1', ch.n1, 2); eq('car 2H n2', ch.n2, 3); eq('car 2H annual', ch.annual, 390000); eq('car sep ded', ch.prepay.deduction, 4750);
eq('car jun ded', C.carTax({ kind: 'cc', cc: 2000, start: D('2026-09-01'), year: 2028, month: 6 }).prepay.deduction, 9500);
eq('car leap jan', C.carTax({ kind: 'cc', cc: 2000, start: D('2026-09-01'), year: 2028, month: 1 }).prepay.deduction, 17848.36, 0.01);
var ce = C.carTax({ kind: 'other', year: 2027, month: 3 });
eq('car ev total', ce.total, 130000); eq('car ev mar ded', ce.prepay.deduction, 3767.12, 0.01);

// 주택청약 가점 (주택공급에 관한 규칙 별표 1, 손으로 계산한 값)
var R = D('2026-11-04');
var h1 = C.housingScore({ ref: R, birth: D('1990-03-15'), married: false, owns: false, dependents: 0, account: D('2015-01-10') });
eq('hs single hMonths', h1.hMonths, 79); eq('hs single homeless', h1.homeless, 14); eq('hs single dep', h1.dependents, 5);
eq('hs single acct', h1.account, 13); eq('hs single total', h1.total, 32);
var h2 = C.housingScore({ ref: R, birth: D('1995-06-01'), married: true, marriage: D('2022-05-20'), owns: false, dependents: 2, account: D('2020-01-01'), spouseAccount: D('2023-01-01') });
eq('hs marriage start', ymd(h2.start), '2022-5-20'); eq('hs marriage homeless', h2.homeless, 10); eq('hs own acct', h2.own, 8);
eq('hs spouse 3', h2.spouse, 3); eq('hs marriage total', h2.total, 36);
eq('hs spouse 10m', C.spouseAccountPoints(10), 1); eq('hs spouse 18m', C.spouseAccountPoints(18), 2); eq('hs spouse 24m', C.spouseAccountPoints(24), 3);
var h3 = C.housingScore({ ref: R, birth: D('1980-01-01'), married: true, marriage: D('2008-10-10'), owns: false, homelessSince: D('2018-03-01'), dependents: 3, account: D('2005-01-01'), spouseAccount: D('2005-01-01') });
eq('hs disposal homeless', h3.homeless, 18); eq('hs acct cap 17', h3.account, 17); eq('hs disposal total', h3.total, 55);
var h4 = C.housingScore({ ref: R, birth: D('2000-05-05'), married: false, owns: false, dependents: 0, account: D('2026-07-01') });
eq('hs under30 homeless', h4.homeless, 0); eq('hs 4m acct', h4.account, 1); eq('hs under30 total', h4.total, 6);
eq('hs max', C.housingScore({ ref: R, birth: D('1970-01-01'), married: false, owns: false, dependents: 6, account: D('2000-01-01') }).total, 84);
eq('hs owns', C.housingScore({ ref: R, birth: D('1970-01-01'), married: false, owns: true, dependents: 1, account: D('2000-01-01') }).homeless, 0);
eq('hs 1y boundary', C.homelessPoints(C.fullMonths(D('2025-11-04'), R)), 4); eq('hs 11m', C.homelessPoints(11), 2);
eq('hs acct 6m boundary', C.accountPoints(C.fullMonths(D('2026-05-04'), R)), 2); eq('hs acct 15y', C.accountPoints(180), 17); eq('hs acct 14y11m', C.accountPoints(179), 16);
eq('hs dep 7', C.dependentPoints(7), 35);

// 연금저축·IRP 세액공제 (소득세법 제59조의3, 손으로 계산한 값)
var MAN = 10000;
var p1 = C.pensionCredit({ incomeType: 'wage', income: 5000 * MAN, savings: 600 * MAN, irp: 300 * MAN });
eq('pc 15% credit', p1.credit, 1350000); eq('pc 15% refund', p1.refund, 1485000); eq('pc full room', p1.totalRoom, 0);
var p2 = C.pensionCredit({ incomeType: 'wage', income: 5500 * MAN + 1, savings: 800 * MAN, irp: 200 * MAN });
eq('pc 12% sav cap', p2.base, 800 * MAN); eq('pc 12% credit', p2.credit, 960000); eq('pc excess', p2.excess, 200 * MAN);
eq('pc 5500 boundary', C.pensionCredit({ incomeType: 'wage', income: 5500 * MAN, irp: 100 * MAN }).rate, 0.15);
var p3 = C.pensionCredit({ incomeType: 'total', income: 5000 * MAN, savings: 300 * MAN, irp: 100 * MAN });
eq('pc total 12%', p3.rate, 0.12); eq('pc room', p3.totalRoom, 500 * MAN); eq('pc sav room', p3.savingsRoom, 300 * MAN);
eq('pc room refund', p3.roomRefund, 660000);
var p4 = C.pensionCredit({ incomeType: 'wage', income: 4000 * MAN, savings: 600 * MAN, irp: 300 * MAN, isa: 2500 * MAN });
eq('pc isa extra', p4.isaExtra, 250 * MAN); eq('pc isa credit', p4.credit, 1725000);
eq('pc isa cap 300', C.pensionCredit({ incomeType: 'wage', income: 4000 * MAN, isa: 5000 * MAN }).isaExtra, 300 * MAN);
eq('pc isa prev', C.pensionCredit({ incomeType: 'wage', income: 4000 * MAN, isa: 5000 * MAN, isaPrev: 200 * MAN }).isaExtra, 100 * MAN);
var p5 = C.pensionCredit({ incomeType: 'wage', income: 3000 * MAN, savings: 600 * MAN, taxCap: 500000 });
eq('pc tax cap', p5.credit, 500000); eq('pc tax cap flag', p5.capped, true); eq('pc tax cap local', p5.local, 50000);
eq('pc tax cap room 0', p5.roomRefund, 0);
eq('pc partial cap room', C.pensionCredit({ incomeType: 'wage', income: 4000 * MAN, savings: 400 * MAN, taxCap: 1000000 }).roomRefund, 440000);

// 중도상환수수료 (금소법 제20조 3년 규칙, 손으로 계산한 값)
var pf = C.prepaymentFee({ amount: 1e8, ratePct: 0.6, start: D('2025-03-01'), repay: D('2026-11-06') });
eq('pf window days', pf.windowDays, 1096); eq('pf remaining', pf.remaining, 481); eq('pf fee', pf.fee, 263321, 0);
eq('pf window end', ymd(pf.windowEnd), '2028-3-1');
eq('pf after 3y', C.prepaymentFee({ amount: 1e8, ratePct: 0.6, start: D('2023-01-10'), repay: D('2026-01-10') }).fee, 0);
eq('pf after 3y flag', C.prepaymentFee({ amount: 1e8, ratePct: 0.6, start: D('2023-01-10'), repay: D('2026-02-01') }).exempt, true);
var ps = C.prepaymentFee({ amount: 2e7, ratePct: 0.11, start: D('2024-06-01'), end: D('2026-06-01'), repay: D('2025-06-01') });
eq('pf short term days', ps.windowDays, 730); eq('pf short term fee', ps.fee, 11000, 0);
eq('pf free amount', C.prepaymentFee({ amount: 5e7, free: 1e7, ratePct: 0.5, start: D('2026-01-01'), repay: D('2026-01-01') }).fee, 200000, 0);
eq('pf free covers all', C.prepaymentFee({ amount: 5e6, free: 1e7, ratePct: 0.5, start: D('2026-01-01'), repay: D('2026-05-01') }).fee, 0);
eq('pf wait interest', C.prepaymentFee({ amount: 1e8, ratePct: 0.6, loanRatePct: 4, start: D('2025-03-01'), repay: D('2026-11-06') }).waitInterest, 5271232.88, 0.01);

// 퇴직소득세 (소득세법 제48조·제55조②, 손으로 계산한 값)
var rt = C.retirementTax({ pay: 1e8, years: 20 });
eq('rt 20y svc', rt.svcDed, 4000 * MAN); eq('rt 20y conv', rt.converted, 3600 * MAN); eq('rt 20y convded', rt.convDed, 2480 * MAN);
eq('rt 20y base', rt.base, 1120 * MAN); eq('rt 20y tax', rt.tax, 1120000, 0); eq('rt 20y local', rt.local, 112000, 0);
eq('rt 20y pension', rt.pension10, 784000, 0);
var r5 = C.retirementTax({ pay: 1e8, years: 5 });
eq('rt 5y conv', r5.converted, 22800 * MAN); eq('rt 5y convded', r5.convDed, 11930 * MAN); eq('rt 5y tax', r5.tax, 9418750, 0);
eq('rt 10y 3000', C.retirementTax({ pay: 3000 * MAN, years: 10 }).tax, 200000, 0);
eq('rt 2y 1000', C.retirementTax({ pay: 1000 * MAN, years: 2 }).tax, 190000, 0);
eq('rt conv under 800', C.retirementTax({ pay: 500 * MAN, years: 3 }).tax, 0);
eq('rt pay under svc', C.retirementTax({ pay: 200 * MAN, years: 3 }).svcDed, 200 * MAN);
eq('rt 25y svc', C.serviceDeduction(25), 5500 * MAN); eq('rt conv 3.5e', C.convertedPayDeduction(35000 * MAN), 16920 * MAN);
eq('rt years exact', C.serviceYears(D('2016-03-02'), D('2026-03-01')), 10);
eq('rt years +1day', C.serviceYears(D('2016-03-02'), D('2026-03-02')), 11);
eq('rt years short', C.serviceYears(D('2025-01-01'), D('2025-06-30')), 1);
eq('rt dates', C.retirementTax({ pay: 1e8, start: D('2006-01-02'), last: D('2025-12-31') }).tax, 1120000, 0);

// 4대보험 (2026년 요율, 손으로 계산한 값)
var si = C.socialInsurance({ pay: 3000000 });
eq('si pension', si.pension, 142500, 0); eq('si health', si.health, 107850, 0); eq('si ltc', si.ltc, 14172, 0);
eq('si emp', si.empEmployee, 27000, 0); eq('si employer emp', si.empEmployer, 34500, 0); eq('si employee', si.employee, 291522, 0);
eq('si employer', si.employer, 299022, 0);
var sh = C.socialInsurance({ pay: 8000000 });
eq('si cap pension', sh.pension, 313025, 0); eq('si high health', sh.health, 287600, 0); eq('si high ltc', sh.ltc, 37792, 0);
var sl = C.socialInsurance({ pay: 300000 });
eq('si min pension', sl.pension, 19475, 0); eq('si low health', sl.health, 10785, 0); eq('si low ltc', sl.ltc, 1417, 0);
eq('si health floor', C.socialInsurance({ pay: 200000 }).health, 10080, 0);
eq('si before july', C.socialInsurance({ pay: 2555555, at: D('2026-03-01') }).pension, 121362, 0);
eq('si before july cap', C.socialInsurance({ pay: 7000000, at: D('2026-03-01') }).pension, 302575, 0);
eq('si large employer', C.socialInsurance({ pay: 5000000, size: 'large' }).empEmployer, 87500, 0);
eq('si accident', C.socialInsurance({ pay: 3000000, accidentPct: 1.47 }).accident, 44100, 0);
// 2027년 1월~: 국민연금 10%(국민연금법 부칙 2025. 4. 2. 제4조①: 각각 1만분의 500), 장기요양 0.9994%(입법예고안)
var s27 = C.socialInsurance({ pay: 3000000, at: D('2027-01-01') });
eq('si27 pension', s27.pension, 150000, 0); eq('si27 health', s27.health, 107850, 0);
eq('si27 ltc', s27.ltc, 14991, 0); eq('si27 employee', s27.employee, 299841, 0); eq('si27 pending', s27.ltcPending, true);
eq('si26 dec pension', C.socialInsurance({ pay: 3000000, at: D('2026-12-31') }).pension, 142500, 0);
eq('si27 cap pension', C.socialInsurance({ pay: 8000000, at: D('2027-03-01') }).pension, 329500, 0);
eq('si27 odd base', C.socialInsurance({ pay: 2555555, at: D('2027-06-30') }).pension, 127750, 0);
var s60 = C.socialInsurance({ pay: 3000000, noPension: true, lateHire: true });
eq('si 60 pension', s60.pension, 0); eq('si late emp', s60.empEmployee, 0); eq('si late employer', s60.empEmployer, 7500, 0);

// 대출 갈아타기: 인지세(인지세법 제3조①2호·제6조8호)
eq('stamp 1e7', C.loanStampTax(1e7), 0); eq('stamp 5e7', C.loanStampTax(5e7), 0); eq('stamp 5e7+1', C.loanStampTax(50000001), 70000);
eq('stamp 1e8', C.loanStampTax(1e8), 70000); eq('stamp 1.5e8', C.loanStampTax(1.5e8), 150000); eq('stamp 1e9', C.loanStampTax(1e9), 150000); eq('stamp 1.2e9', C.loanStampTax(1.2e9), 350000);
// 원금균등 1,200만원 12개월 6% → 3%: 이자 390,000 → 195,000. 월 이자 차이 2,500×(13-k), 누적 30,000·57,500·82,500·105,000 → 비용 10만원은 4개월째 회수
var rf = C.refinance({ balance: 12e6, months: 12, curRatePct: 6, newRatePct: 3, method: 'principal', fee: 0, costs: 100000 });
eq('rf principal saving', rf.saving, 95000, 0.01); eq('rf principal breakeven', rf.breakeven, 4);
// 만기일시 1억 12개월 5% → 4%: 이자 차이 100만원, 수수료 30만 + 인지세 절반 7.5만 → 62.5만원 이득, 월 83,333원씩 → 5개월째 37.5만원 회수
var rb = C.refinance({ balance: 1e8, months: 12, curRatePct: 5, newRatePct: 4, method: 'bullet', fee: 300000, costs: 75000 });
eq('rf bullet saving', rb.saving, 625000, 0.01); eq('rf bullet breakeven', rb.breakeven, 5);
// 원리금균등 1억 360개월 4.5% → 3.5%: 월 506,685.31 → 449,044.69, 총이자 차이 (506,685.31-449,044.69)×360 = 20,750,623.93
var ra = C.refinance({ balance: 1e8, months: 360, curRatePct: 4.5, newRatePct: 3.5, method: 'annuity', fee: 300000, costs: 75000 });
eq('rf annuity cur pmt', ra.curFirst, 506685.31, 0.01); eq('rf annuity new pmt', ra.newFirst, 449044.69, 0.01); eq('rf annuity saving', ra.saving, 20375623.93, 0.05);
// 금리가 같으면 비용만큼 손해, 회수 시점 없음
var rs = C.refinance({ balance: 5e7, months: 60, curRatePct: 4, newRatePct: 4, method: 'annuity', fee: 100000, costs: 0 });
eq('rf same saving', rs.saving, -100000, 0.01); eq('rf same breakeven', rs.breakeven, null);

// 청년도약계좌: 금융위 2024-12-26 기여금 확대(월 최대 3.3만/2.9만/2.5만/2.1만), 손계산
eq('yl c2400', C.youthLeapContribution(700000, '2400', false), 33000);
eq('yl c3600', C.youthLeapContribution(700000, '3600', false), 29000);
eq('yl c4800', C.youthLeapContribution(700000, '4800', false), 25200);
eq('yl c6000', C.youthLeapContribution(700000, '6000', false), 21000);
eq('yl c7500', C.youthLeapContribution(700000, '7500', false), 0);
eq('yl c2400 old', C.youthLeapContribution(700000, '2400', true), 24000);
eq('yl c300k', C.youthLeapContribution(300000, '2400', false), 18000);
// 청년미래적금: 금융위 예시(금리 7%, 월 50만원, 36개월) 일반형 2,110만원·환산 13.2%, 우대형(12%) 환산 18.2%
var yf = C.youthFuture({ monthly: 500000, type: 'general', ratePct: 7 });
eq('yf principal', yf.principal, 18000000); eq('yf contrib', yf.contrib, 1080000);
eq('yf interest', yf.interest, 1942500); eq('yf contrib int', yf.contribInterest, 78750);
eq('yf total', yf.total, 21101250); eq('yf equiv', Math.round(yf.equivRatePct * 10) / 10, 13.2);
var yfo = C.youthFuture({ monthly: 500000, type: 'preferredOld', ratePct: 7 });
eq('yf pref12 total', yfo.total, 22260000); eq('yf pref12 equiv', Math.round(yfo.equivRatePct * 10) / 10, 18.2);
eq('yf gen 8% equiv', Math.round(C.youthFuture({ monthly: 500000, type: 'general', ratePct: 8 }).equivRatePct * 10) / 10, 14.4);
eq('yf pref15 monthly', C.youthFuture({ monthly: 500000, type: 'preferred', ratePct: 7 }).monthlyContrib, 75000);
eq('yf regional monthly', C.youthFuture({ monthly: 500000, type: 'regional', ratePct: 7 }).monthlyContrib, 125000);
eq('yf none contrib', C.youthFuture({ monthly: 300000, type: 'none', ratePct: 6 }).contrib, 0);
eq('yf 30만 6% plainNet', C.youthFuture({ monthly: 300000, type: 'none', ratePct: 6 }).plainNet, 10800000 + 300000 * 0.005 * 666 * 0.846, 0.01);
var yl = C.youthLeap({ monthly: 700000, bracket: '2400', ratePct: 4.5, oldMonths: 0 });
eq('yl principal', yl.principal, 42000000); eq('yl contrib', yl.contrib, 1980000);
eq('yl interest', yl.interest, 4803750); eq('yl cint', yl.contribInterest, 226462.5);
eq('yl total', yl.total, 49010212.5); eq('yl taxSaved', yl.taxSaved, 774652.725, 0.01);
eq('yl early3y', yl.early3y, 42000000 + 1188000);
var yl2 = C.youthLeap({ monthly: 700000, bracket: '2400', ratePct: 4.5, oldMonths: 12 });
eq('yl old contrib', yl2.contrib, 1872000); eq('yl old cint', yl2.contribInterest, 204390);
eq('yl 7500 contrib', C.youthLeap({ monthly: 500000, bracket: '7500', ratePct: 4.5 }).contrib, 0);
var ylErr = null; try { C.youthLeap({ monthly: 800000, bracket: '2400', ratePct: 4 }); } catch (e) { ylErr = e.message; }
eq('yl over limit', ylErr, '월 납입 한도는 70만원입니다.');


// 학점: 손계산 (4.5 만점 명지대, 4.3 만점 서울대 등급표)
var g1 = C.gpa([{ credits: 3, grade: 'A+' }, { credits: 3, grade: 'B0' }, { credits: 2, grade: 'F' }, { credits: 2, grade: 'P' }], '4.5');
eq('gpa45 raw', g1.raw, 2.8125, 1e-9); eq('gpa45 round', g1.gpa, 2.81); eq('gpa45 graded', g1.gradedCredits, 8); eq('gpa45 earned', g1.earnedCredits, 8);
var g2 = C.gpa([{ credits: 3, grade: 'A-' }, { credits: 3, grade: 'B+' }, { credits: 1, grade: 'A+' }, { credits: 2, grade: 'U' }], '4.3');
eq('gpa43 raw', g2.raw, 25.3 / 7, 1e-9); eq('gpa43 round', g2.gpa, 3.61); eq('gpa43 earned', g2.earnedCredits, 7);
eq('gpa round half', C.gpa([{ credits: 1, grade: 'A+' }, { credits: 1, grade: 'C+' }, { credits: 2, grade: 'B+' }, { credits: 4, grade: 'A0' }], '4.5').gpa, 3.75);
eq('gpa only P', C.gpa([{ credits: 3, grade: 'P' }], '4.5').gpa, null);
var gErr = null; try { C.gpa([{ credits: 3, grade: 'A-' }], '4.5'); } catch (e) { gErr = e.message; }
eq('gpa bad grade', gErr, '4.5 만점에 없는 등급입니다: A-');
eq('gpa conv 45-43', C.gpaConvert(3.8, 4.5, 4.3), 3.6311111, 1e-6); eq('gpa conv pct', C.gpaConvert(3.8, 4.5, 100), 84.4444444, 1e-6);
eq('gpa conv 43-45', C.gpaConvert(4.0, 4.3, 4.5), 4.1860465, 1e-6);
var gt = C.gpaTarget({ current: 3.2, doneCredits: 90, remCredits: 30, target: 3.5, max: 4.5 });
eq('gpa target need', gt.need, 4.4, 1e-9); eq('gpa target possible', gt.possible, true);
var gt2 = C.gpaTarget({ current: 3.2, doneCredits: 90, remCredits: 30, target: 3.6, max: 4.5 });
eq('gpa target impossible', gt2.possible, false); eq('gpa target best', gt2.bestCase, 3.525, 1e-9);


// 주택용 전기요금 (저압, 기후 9.0, 연료비 +5, 기금 2.7%) — 손계산
var eb = C.electricBill({ kwh: 350, month: 11 });
eq('elec 350 nov base', eb.base, 1600); eq('elec 350 nov energy', eb.energy, 56190); eq('elec 350 nov subtotal', eb.subtotal, 62690);
eq('elec 350 nov vat', eb.vat, 6269); eq('elec 350 nov fund', eb.fund, 1690); eq('elec 350 nov total', eb.total, 70640);
eq('elec 350 aug total', C.electricBill({ kwh: 350, month: 8 }).total, 59980);
eq('elec 150 nov total', C.electricBill({ kwh: 150, month: 11 }).total, 23670);
var eb5 = C.electricBill({ kwh: 500, month: 11 }); eq('elec 500 energy', eb5.energy, 97650); eq('elec 500 total', eb5.total, 126160);
var ebs = C.electricBill({ kwh: 1200, month: 1 }); eq('elec 1200 jan super', ebs.isSuper, true); eq('elec 1200 jan energy', ebs.energy, 398540); eq('elec 1200 jan total', ebs.total, 476310);
var ebn = C.electricBill({ kwh: 1200, month: 11 }); eq('elec 1200 nov no super', ebn.isSuper, false); eq('elec 1200 nov total', ebn.total, 379630);
eq('elec high 350 nov total', C.electricBill({ kwh: 350, month: 11, voltage: 'high' }).total, 60010);
eq('elec 200 boundary tier', C.electricBill({ kwh: 200, month: 11 }).tier, 1); eq('elec 201 boundary tier', C.electricBill({ kwh: 201, month: 11 }).tier, 2);
eq('appliance kwh', C.applianceKwh(1000, 4, 30), 120);

// 종합부동산세 (주택분, 개인) — 손계산
var j1 = C.jongbu({ prices: [2000000000], oneHouse: true, age: 50, years: 3 });
eq('jb one base', j1.base, 480000000); eq('jb one calc', j1.calc, 2760000); eq('jb one prop', j1.houses[0].tax, 2970000);
eq('jb one propCredit', j1.propCredit, 864000); eq('jb one tax', j1.tax, 1896000); eq('jb one nong', j1.nong, 379200); eq('jb one pay', j1.pay, 2275200);
var j2 = C.jongbu({ prices: [2000000000], oneHouse: true, age: 66, years: 12 });
eq('jb credit 70%', j2.creditRate, 0.7, 1e-9); eq('jb credit tax', j2.tax, 568800); eq('jb credit nong', j2.nong, 113760);
var j3 = C.jongbu({ prices: [2000000000], oneHouse: true, age: 72, years: 16 });
eq('jb credit cap 80%', j3.creditRate, 0.8, 1e-9); eq('jb cap tax', j3.tax, 379200);
var j4 = C.jongbu({ prices: [1000000000, 800000000], oneHouse: true, age: 70, years: 20 });
eq('jb two not one', j4.one, false); eq('jb two base', j4.base, 540000000); eq('jb two calc', j4.calc, 3180000);
eq('jb two propTotal', j4.propTotal, 3060000); eq('jb two propCredit', j4.propCredit, 1296000); eq('jb two tax', j4.tax, 1884000); eq('jb two pay', j4.pay, 2260800);
var j5 = C.jongbu({ prices: [1500000000, 1200000000, 1000000000] });
eq('jb three heavy', j5.heavy, true); eq('jb three base', j5.base, 1680000000); eq('jb three calc', j5.calc, 19200000);
eq('jb three normal calc', j5.normalCalc, 15840000); eq('jb three tax', j5.tax, 15168000); eq('jb three nong', j5.nong, 3033600);
eq('jb below line', C.jongbu({ prices: [1100000000], oneHouse: true }).tax, 0);
var j6 = C.jongbu({ prices: [1000000000, 800000000], prevTotal: 3000000 });
eq('jb burden cap tax', j6.tax, 1440000); eq('jb burden cap cut', j6.capCut, 444000);
eq('jb prop 5억 다주택', C.housePropertyTax(500000000, false).tax, 570000);
eq('jb prop 5억 1주택', C.housePropertyTax(500000000, true).tax, 0.0005 * 6e7 + 0.001 * 9e7 + 0.002 * 7e7);

// 고향사랑기부금 — 손계산 (고향사랑e음 예시: 10만원 → 소득세 90,909원 + 지방소득세 9,090원)
var h1 = C.hometownCredit({ amount: 100000 }); eq('ht 10만 national', h1.national, 90909); eq('ht 10만 local', h1.local, 9090);
eq('ht 10만 credit', h1.credit, 99999); eq('ht 10만 gift', h1.gift, 30000); eq('ht 10만 net', h1.net, -29999);
var h2 = C.hometownCredit({ amount: 200000 }); eq('ht 20만 national', h2.national, 130909); eq('ht 20만 credit', h2.credit, 143999);
var h3 = C.hometownCredit({ amount: 500000 }); eq('ht 50만 national', h3.national, 175909); eq('ht 50만 local', h3.local, 17590); eq('ht 50만 credit', h3.credit, 193499);
var h4 = C.hometownCredit({ amount: 1000000, disaster: true }); eq('ht disaster 100만 national', h4.national, 370909); eq('ht disaster 100만 credit', h4.credit, 407999);
var h5 = C.hometownCredit({ amount: 25000000 }); eq('ht over cap used', h5.used, 20000000); eq('ht over', h5.over, 5000000);
eq('ht 2000만 national', h5.national, 3100909); eq('ht 2000만 credit', h5.credit, 3410999); eq('ht 2000만 gift', h5.gift, 6000000);
var h6 = C.hometownCredit({ amount: 300000, taxCap: 50000 }); eq('ht taxcap capped', h6.capped, true); eq('ht taxcap national', h6.national, 50000); eq('ht taxcap credit', h6.credit, 55000);
var h7 = C.hometownCredit({ amount: 50000 }); eq('ht 5만 national', h7.national, 45454); eq('ht 5만 credit', h7.credit, 49999);
eq('ht 0', C.hometownCredit({ amount: 0 }).credit, 0);

// 카드 공제 연말 계획 — 손계산 (조특법 제126조의2)
// A: 총급여 4천만, 신용 1,500만 → 최저 1,000만, 공제 (1500−1000)×15% = 75만, 한도 300만까지 225만 남음
var cpA = C.cardPlan({ gross: 4e7, credit: 1.5e7 });
eq('cp A now', cpA.now.deduction, 750000); eq('cp A room', cpA.room, 2250000); eq('cp A toMin', cpA.toMin, 0);
eq('cp A needDebit', cpA.needDebit, 7500000, 1); eq('cp A needCredit', cpA.needCredit, 15000000, 1);
// B: 총급여 6천만, 신용 1,000만·체크 200만 → 최저 1,500만에 300만 모자람, 공제 0
var cpB = C.cardPlan({ gross: 6e7, credit: 1e7, debit: 2e6, plan: 1e7 });
eq('cp B now', cpB.now.deduction, 0); eq('cp B toMin', cpB.toMin, 3000000);
eq('cp B needDebit', cpB.needDebit, 13000000, 1); eq('cp B needCredit', cpB.needCredit, 21000000, 1);
// 남은 1,000만원: 체크면 0.3×1000만 − 90만 = 210만, 신용이면 0.15×1000만 − 15만 = 135만
eq('cp B ifDebit', cpB.ifDebit.deduction, 2100000); eq('cp B ifCredit', cpB.ifCredit.deduction, 1350000);
var cpB5 = C.cardPlan({ gross: 6e7, credit: 1e7, debit: 2e6, plan: 5e6 });
eq('cp B 500 same', cpB5.ifDebit.deduction - cpB5.ifCredit.deduction, 0);
// C: 이미 한도 초과(총급여 8천만, 자녀 2, 신용 5천만, 전통시장 300만) → 420만, 더 쓸 필요 없음
var cpC = C.cardPlan({ gross: 8e7, kids: 2, credit: 5e7, market: 3e6 });
eq('cp C now', cpC.now.deduction, 4200000); eq('cp C room', cpC.room, 0); eq('cp C needDebit', cpC.needDebit, 0);
// D: 총급여 3천만, 체크 900만·대중교통 100만 → 최저 750만, 270+40−225 = 85만
var cpD = C.cardPlan({ gross: 3e7, debit: 9e6, transit: 1e6 });
eq('cp D now', cpD.now.deduction, 850000); eq('cp D needDebit', cpD.needDebit, 7166667, 1);
eq('saving 15%', C.deductionSaving(1000000, 0.15), 165000); eq('saving 24%', C.deductionSaving(750000, 0.24), 198000);

// 의료비 세액공제 상세 — 손계산 (소득세법 제59조의4②)
// 1: 총급여 5천만(3% = 150만), 일반 300만 → 150만 × 15% = 22만 5천, 지방 2만 2,500
var m1 = C.medicalDetail({ gross: 5e7, general: 3e6 });
eq('med1 floor', m1.floor, 1500000); eq('med1 national', m1.national, 225000); eq('med1 refund', m1.refund, 247500);
// 2: 일반 100만이 문턱에 50만 모자람 → 본인 200만에서 50만 빼고 150만 × 15%, 기존 medicalCredit과 같아야 함
var m2 = C.medicalDetail({ gross: 5e7, general: 1e6, special: 2e6 });
eq('med2 t2', m2.t2, 1500000); eq('med2 national', m2.national, 225000); eq('med2 = old', m2.credit, C.medicalCredit(5e7, 1e6, 2e6));
// 3: 총급여 4천만(120만), 난임시술 500만만 → (500 − 120) × 30% = 114만
var m3 = C.medicalDetail({ gross: 4e7, ivf: 5e6 });
eq('med3 t4', m3.t4, 3800000); eq('med3 national', m3.national, 1140000);
// 4: 총급여 1억(300만), 일반 1,500만 → 1,200만이지만 700만 한도 → 105만, 한도 넘은 500만
var m4 = C.medicalDetail({ gross: 1e8, general: 1.5e7 });
eq('med4 t1', m4.t1, 7000000); eq('med4 national', m4.national, 1050000); eq('med4 overCap', m4.overCap, 5000000);
// 5: 총급여 3천만(90만), 일반 50·특정 20·미숙아 300 → 모자란 40만을 특정 20, 미숙아 20 순으로 빼고 280만 × 20% = 56만
var m5 = C.medicalDetail({ gross: 3e7, general: 5e5, special: 2e5, preemie: 3e6 });
eq('med5 t2', m5.t2, 0); eq('med5 t3', m5.t3, 2800000); eq('med5 national', m5.national, 560000);
// 6: 문턱 미달 → 공제 0, 남은 금액 / 세액 상한
var m6 = C.medicalDetail({ gross: 5e7, general: 1e6 });
eq('med6 national', m6.national, 0); eq('med6 toFloor', m6.toFloor, 500000);
var m7 = C.medicalDetail({ gross: 5e7, general: 3e6, taxCap: 100000 });
eq('med7 capped', m7.capped, true); eq('med7 national', m7.national, 100000); eq('med7 local', m7.local, 10000);
// 7: 맞벌이 — 나 6천만·본인 100만, 배우자 2천만·본인 100만
// 모두 나: 특정 100 + 일반(배우자) 100, 문턱 180 → 20만 × 15% = 3만(+지방 3천) / 모두 배우자: 일반 100 − 60 = 40 + 특정 100 = 140 × 15% = 21만(+2.1만)
// 각자: 나 0, 배우자 (100 − 60) × 15% = 6만(+6천)
var mc = C.medicalCouple({ me: { gross: 6e7, self: 1e6 }, sp: { gross: 2e7, self: 1e6 } });
eq('mc allMe', mc.allMe.refund, 33000); eq('mc allSp', mc.allSp.refund, 231000); eq('mc split', mc.split.refund, 66000); eq('mc best', mc.best, 'sp');
// 배우자 결정세액이 5만원뿐이면 몰아줘도 5만 5천만 돌려받음 → 나에게 모으는 쪽(3만 3천)보다 여전히 큼
var mc2 = C.medicalCouple({ me: { gross: 6e7, self: 1e6 }, sp: { gross: 2e7, self: 1e6, taxCap: 50000 } });
eq('mc2 allSp', mc2.allSp.refund, 55000); eq('mc2 best', mc2.best, 'sp');

// 월세 세액공제 (조특법 제95조의2, 2026년 지급분)
// 1: 총급여 5천만 → 근로소득금액 5,000 − (1,200 + 500×5%) = 3,775만 ≤ 4,500만 → 17%. 600만 × 17% = 102만, 지방 10.2만, 표준공제 14.3만 포기
var r1 = C.rentCredit({ gross: 5e7, rent: 6e6 });
eq('rent1 rate', r1.rate, 0.17); eq('rent1 national', r1.national, 1020000); eq('rent1 refund', r1.refund, 1122000); eq('rent1 gain', r1.gain, 979000);
// 2: 같은 사람에 다른 종합소득 1천만 → 4,775만 > 4,500만 → 15%
eq('rent2 national', C.rentCredit({ gross: 5e7, other: 1e7, rent: 6e6 }).national, 900000);
// 3: 총급여 7천만, 월세 1,200만 → 1천만 한도 × 15% = 150만, 초과 200만
var r3 = C.rentCredit({ gross: 7e7, rent: 1.2e7 });
eq('rent3 national', r3.national, 1500000); eq('rent3 over', r3.overCap, 2000000);
// 4: 총급여 8,100만 → 대상 아님 / 총급여 7천만 + 다른 소득 1,500만 → 5,675 + 1,500 = 7,175만 > 7천만 → 대상 아님
eq('rent4 gross over', C.rentCredit({ gross: 8.1e7, rent: 6e6 }).national, 0);
eq('rent4 income over', C.rentCredit({ gross: 7e7, other: 1.5e7, rent: 6e6 }).national, 0);
// 5: 결정세액 50만원이면 50만원까지만
var r5 = C.rentCredit({ gross: 5e7, rent: 6e6, taxCap: 500000 });
eq('rent5 capped', r5.capped, true); eq('rent5 national', r5.national, 500000); eq('rent5 local', r5.local, 50000);
// 6: 배우자 추가 공제 — 세대주 700만(5천만, 17%) + 배우자 500만(4천만 → 근로소득금액 2,875만, 17%) → 합계 1,200만, 초과 200만을 배우자 몫에서 빼 300만
var rc = C.rentCouple({ head: { gross: 5e7, rent: 7e6 }, sp: { gross: 4e7, rent: 5e6 } });
eq('rentC spBase', rc.spBase, 3000000); eq('rentC head', rc.head.refund, 1309000); eq('rentC sp', rc.sp.refund, 561000); eq('rentC total', rc.refund, 1870000);
// 7: 시행령 제95조③ 일할 계산. 2025-03-01~2027-02-28 월 50만 → 24개월 1,200만 ÷ 730일 × 2026년 365일 = 600만
var ry = C.rentYearAmount({ start: D('2025-03-01'), end: D('2027-02-28'), monthly: 500000 }, 2026);
eq('rentY months', ry.months, 24); eq('rentY days', ry.contractDays, 730); eq('rentY amount', ry.amount, 6000000); eq('rentY even', ry.even, true);
// 8: 2026-07-01 입주, 2028-06-30까지 월 60만 → 1,440만 ÷ 731일(2028년 윤일) × 184일 = 3,624,623
var ry2 = C.rentYearAmount({ start: D('2026-07-01'), end: D('2028-06-30'), monthly: 600000 }, 2026);
eq('rentY2 days', ry2.days, 184); eq('rentY2 contractDays', ry2.contractDays, 731); eq('rentY2 amount', ry2.amount, 3624623);
// 9: 같은 계약(7번)에서 2026-06-30에 이사 → 181일, 1,200만 ÷ 730 × 181 = 2,975,342
eq('rentY3 amount', C.rentYearAmount({ start: D('2025-03-01'), end: D('2027-02-28'), monthly: 500000, moveOut: D('2026-06-30') }, 2026).amount, 2975342);


// 교육비 세액공제 — 손계산 (소득세법 제59조의4③, 시행령 제118조의6)
// 1: 초등 2학년 방과후 50만 + 체험학습 40만(30만 한도) + 예능학원 300만 = 380만 → 300만 한도 → 45만, 지방 4만 5천
var e1 = C.eduCredit({ people: [{ kind: 'elem', lowGrade: true, tuition: 5e5, trip: 4e5, arts: 3e6 }] });
eq('edu1 sum', e1.persons[0].sum, 3800000); eq('edu1 base', e1.base, 3000000); eq('edu1 national', e1.national, 450000); eq('edu1 refund', e1.refund, 495000);
// 2: 고등학생 수업료 등 100만 + 교복 60만(50만 한도) + 체험학습 20만 = 170만 → 25만 5천
var e2 = C.eduCredit({ people: [{ kind: 'high', tuition: 1e6, uniform: 6e5, trip: 2e5 }] });
eq('edu2 base', e2.base, 1700000); eq('edu2 cutUniform', e2.persons[0].cutUniform, 100000); eq('edu2 national', e2.national, 255000);
// 3: 대학생 등록금 1,000만 → 900만 한도 → 135만 / 본인 대학원 1,200만 → 한도 없음 → 180만
eq('edu3 univ', C.eduCredit({ people: [{ kind: 'univ', tuition: 1e7 }] }).national, 1350000);
eq('edu3 self', C.eduCredit({ people: [{ kind: 'self', tuition: 1.2e7 }] }).national, 1800000);
// 4: 초등 4학년(3학년 이상, 9세 이상) 예능학원 200만은 공제 안 됨 → 0, 중학생은 예능학원 칸 무시
var e4 = C.eduCredit({ people: [{ kind: 'elem', lowGrade: false, arts: 2e6 }, { kind: 'mid', arts: 1e6 }] });
eq('edu4 national', e4.national, 0); eq('edu4 cutArts', e4.persons[0].cutArts, 2000000);
// 5: 취학 전 400만(300만 한도) + 위 고등학생 170만 = 470만 → 70만 5천, 지방 7만 500
var e5 = C.eduCredit({ people: [{ kind: 'pre', tuition: 4e6 }, { kind: 'high', tuition: 1e6, uniform: 6e5, trip: 2e5 }] });
eq('edu5 national', e5.national, 705000); eq('edu5 local', e5.local, 70500);
// 6: 결정세액 50만에서 막힘 (대학생 900만 → 135만이지만 50만까지만)
var e6 = C.eduCredit({ people: [{ kind: 'univ', tuition: 9e6 }], taxCap: 500000 });
eq('edu6 capped', e6.capped, true); eq('edu6 national', e6.national, 500000); eq('edu6 refund', e6.refund, 550000);
// 7: 장애인 특수교육비 1,000만 한도 없음 → 150만
eq('edu7 disabled', C.eduCredit({ people: [{ kind: 'disabled', tuition: 1e7 }] }).national, 1500000);

// 기부금 세액공제 (2026-11-20, 손으로 계산)
// 1: 총급여 5,000만 → 근로소득공제 1,225만 → 소득금액 3,775만. 일반 120만 → 한도 1,132.5만 안 → 18만, 지방 1만 8천
var dn1 = C.donationCredit({ gross: 5e7, general: 1200000 });
eq('don1 income', dn1.income, 37750000); eq('don1 national', dn1.national, 180000); eq('don1 local', dn1.local, 18000);
eq('don1 next10', dn1.next10, 16500);
// 2: 정치자금 10만 → 90,909 / 30만 → 90,909.09 + 30,000 = 120,909
eq('don2 pol10', C.donationCredit({ gross: 5e7, political: 100000 }).national, 90909);
eq('don2 pol30', C.donationCredit({ gross: 5e7, political: 300000 }).national, 120909);
// 3: 총급여 3,000만 → 공제 975만 → 소득금액 2,025만. 종교단체만 300만 → 한도 202.5만, 97.5만 이월 → 303,750
var dn3 = C.donationCredit({ gross: 3e7, religious: 3e6 });
eq('don3 relUsed', dn3.relUsed, 2025000); eq('don3 relOver', dn3.relOver, 975000); eq('don3 national', dn3.national, 303750);
// 4: 같은 소득에 종교 300만 + 종교 외 100만 → 한도 202.5만 + min(405만, 100만) = 302.5만 → 453,750
var dn4 = C.donationCredit({ gross: 3e7, religious: 3e6, general: 1e6 });
eq('don4 genUsed', dn4.genUsed, 1000000); eq('don4 relUsed', dn4.relUsed, 2025000); eq('don4 national', dn4.national, 453750);
// 5: 총급여 1억 → 소득금액 8,525만. 일반 1,500만 → 1,000만×15% + 500만×30% = 300만, 지방 30만
var dn5 = C.donationCredit({ gross: 1e8, general: 1.5e7 });
eq('don5 national', dn5.national, 3000000); eq('don5 refund', dn5.refund, 3300000); eq('don5 next10', dn5.next10, 33000);
// 6: 특례 500만 + 일반 700만 = 1,200만 → 150만 + 60만 = 210만
eq('don6 national', C.donationCredit({ gross: 1e8, special: 5e6, general: 7e6 }).national, 2100000);
// 7: 결정세액 100만에서 막힘: 일반 1,000만(150만) → 100만만, 50만 이월
var dn7 = C.donationCredit({ gross: 5e7, general: 1e7, taxCap: 1000000, otherSpecial: true });
eq('don7 capped', dn7.capped, true); eq('don7 donNat', dn7.donNat, 1000000); eq('don7 donLost', dn7.donLost, 500000);
// 8: 정치자금이 먼저: 정치 10만 + 일반 100만, 결정세액 10만 → 정치 90,909 + 일반 9,091
var dn8 = C.donationCredit({ gross: 5e7, political: 100000, general: 1e6, taxCap: 100000, otherSpecial: true });
eq('don8 polNat', dn8.polNat, 90909); eq('don8 donNat', dn8.donNat, 9091);
// 9: 일반 50만뿐이고 다른 특별공제 없음 → 7만 5천 < 표준세액공제 13만 → 표준이 유리
var dn9 = C.donationCredit({ gross: 5e7, general: 500000 });
eq('don9 standardLost', dn9.standardLost, 130000); eq('don9 betterStandard', dn9.betterStandard, true);
// 10: 정치자금만이면 표준세액공제와 같이 받음
eq('don10 pol standard', C.donationCredit({ gross: 5e7, political: 100000 }).standardLost, 0);

// 주택자금 소득공제 (조특법 제87조②⑤, 소득세법 제52조④⑤⑥, 2026년 귀속)
// 1: 총급여 5천만 무주택 세대주, 청약 240만·전세대출 원리금 600만·주담대 이자 900만(15년 이상 고정+비거치)
//    청약 96만 + 임차 240만 = 336만(≤400만), 이자 900만 → 1,236만 ≤ 한도 2천만. 근로소득금액 3,775만 안
var hd1 = C.housingDeduction({ gross: 5e7, status: 'head', deposit: 2.4e6, rentRepay: 6e6, interest: 9e6, loanType: 'fixedAmort15' });
eq('hd1 sub', hd1.sub, 960000); eq('hd1 rent', hd1.rent, 2400000); eq('hd1 mort', hd1.mort, 9000000); eq('hd1 total', hd1.total, 12360000); eq('hd1 earned', hd1.earned, 37750000);
// 2: 청약 300만(120만) + 임차 1천만(400만) = 520만 → 400만 한도, 초과 120만. 주담대 없음
var hd2 = C.housingDeduction({ gross: 6e7, status: 'head', deposit: 3e6, rentRepay: 1e7 });
eq('hd2 subRent', hd2.subRent, 4000000); eq('hd2 over', hd2.subRentOver, 1200000); eq('hd2 total', hd2.total, 4000000);
// 3: 총급여 8천만이면 청약 공제 없음. 10년 이상 15년 미만 고정금리 이자 700만 → 한도 600만
var hd3 = C.housingDeduction({ gross: 8e7, status: 'head', deposit: 3e6, interest: 7e6, loanType: 'either10' });
eq('hd3 subOk', hd3.subOk, false); eq('hd3 sub', hd3.sub, 0); eq('hd3 cap', hd3.cap, 6000000); eq('hd3 total', hd3.total, 6000000); eq('hd3 capOver', hd3.capOver, 1000000);
// 4: 1주택 세대주는 주담대 이자만. 1,900만 → 15년 이상 고정 또는 비거치 1,800만 한도
var hd4 = C.housingDeduction({ gross: 5e7, status: 'oneHouse', deposit: 3e6, rentRepay: 5e6, interest: 1.9e7, loanType: 'either15' });
eq('hd4 sub', hd4.sub, 0); eq('hd4 rent', hd4.rent, 0); eq('hd4 total', hd4.total, 18000000);
// 5: 세대원(세대주가 안 받음): 청약 불가, 개인 차입 원리금 300만(총급여 4천만 ≤ 5천만) 120만 + 이자 500만(15년 이상 그 밖, 800만) = 620만. 실거주 아니면 이자 빠짐
var hd5 = C.housingDeduction({ gross: 4e7, status: 'member', deposit: 3e6, rentRepay: 3e6, rentPrivate: true, interest: 5e6, loanType: 'other15' });
eq('hd5 sub', hd5.sub, 0); eq('hd5 rent', hd5.rent, 1200000); eq('hd5 total', hd5.total, 6200000);
eq('hd5 noLiveIn', C.housingDeduction({ gross: 4e7, status: 'member', rentRepay: 3e6, rentPrivate: true, interest: 5e6, loanType: 'other15', liveIn: false }).total, 1200000);
eq('hd5 private over', C.housingDeduction({ gross: 5.5e7, status: 'head', rentRepay: 3e6, rentPrivate: true }).rent, 0);
// 6: 총급여 600만 → 근로소득금액 600 − 390 = 210만. 이자 500만이라도 210만까지만 (제52조⑧)
var hd6 = C.housingDeduction({ gross: 6e6, status: 'head', interest: 5e6, loanType: 'fixedAmort15' });
eq('hd6 earned', hd6.earned, 2100000); eq('hd6 total', hd6.total, 2100000); eq('hd6 incomeCapped', hd6.incomeCapped, true);
// 7: 청약 100만 넣은 사람이 200만 더 넣으면 공제 40만 → 120만, +80만. 임차 원리금 1천만이 있으면 이미 400만 한도라 +0
var hr1 = C.housingSubRoom({ gross: 5e7, status: 'head', deposit: 1e6 });
eq('hr1 more', hr1.more, 2000000); eq('hr1 gain', hr1.gain, 800000);
eq('hr2 gain', C.housingSubRoom({ gross: 5e7, status: 'head', deposit: 1e6, rentRepay: 1e7 }).gain, 0);
// 8: 2주택 이상 세대는 모두 0
eq('hd8 multi', C.housingDeduction({ gross: 5e7, status: 'multi', deposit: 3e6, rentRepay: 5e6, interest: 1e7, loanType: 'fixedAmort15' }).total, 0);

// 해외주식 양도소득세 (소득세법 제94조①3호다목·제102조·제103조·제104조①12호, 지방세법 제103조의3①12호, 조특법 제91조의26)
// 1: 10주, $100→$150, 환율 1,300→1,400, 수수료 0.25%: 양도가액 2,100,000 − 취득가액 1,300,000 − 수수료 (2,100,000+1,300,000)×0.25% = 8,500 → 791,500
//    주가 효과 10×50×1,300 = 650,000, 환율 효과 10×150×100 = 150,000 (합 800,000 = 양도가액 − 취득가액)
var ft1 = C.foreignTrade({ qty: 10, buyPrice: 100, sellPrice: 150, buyRate: 1300, sellRate: 1400, feePct: 0.25 });
eq('ft1 proceeds', ft1.proceeds, 2100000); eq('ft1 cost', ft1.cost, 1300000); eq('ft1 fees', ft1.fees, 8500); eq('ft1 gain', ft1.gain, 791500);
eq('ft1 priceGain', ft1.priceGain, 650000); eq('ft1 fxGain', ft1.fxGain, 150000);
// 2: 10주 $200→$300, 1,350→1,400, 0.25%: 4,200,000 − 2,700,000 − 17,250 = 1,482,750 (250만원 안이라 세금 0)
eq('ft2 gain', C.foreignTrade({ qty: 10, buyPrice: 200, sellPrice: 300, buyRate: 1350, sellRate: 1400, feePct: 0.25 }).gain, 1482750);
eq('ft2 tax', C.foreignStockTax({ gain: 1482750 }).tax, 0);
// 3: 차익 800만 → 과세표준 550만 → 110만 + 지방 11만 = 121만. 손실 550만 실현하면 0
var fs1 = C.foreignStockTax({ gain: 8e6 });
eq('fs1 base', fs1.base, 5500000); eq('fs1 national', fs1.national, 1100000); eq('fs1 local', fs1.local, 110000); eq('fs1 tax', fs1.tax, 1210000);
eq('fs1 room', fs1.room, 0); eq('fs1 lossToZero', fs1.lossToZero, 5500000); eq('fs1 noFile', fs1.noFilePenalty, 220000); eq('fs1 late30', fs1.latePenalty30, 7260);
// 4: 이익 1,000만 − 손실 300만 = 700만 → 450만 × 22% = 99만
eq('fs2 tax', C.foreignStockTax({ gain: 1e7, loss: 3e6 }).tax, 990000);
// 5: 국세청 안내 사례: 국내주식 손실 400만 + 해외주식 이익 300만 = −100만 → 세금 0, 250만원 공제 여유 그대로
var fs3 = C.foreignStockTax({ gain: 3e6, domestic: -4e6 });
eq('fs3 total', fs3.total, -1000000); eq('fs3 tax', fs3.tax, 0); eq('fs3 room', fs3.room, 2500000);
// 6: 차익 200만 → 공제 안에서 50만 더 실현 가능
eq('fs4 room', C.foreignStockTax({ gain: 2e6 }).room, 500000);
// 7: 국내시장복귀계좌(8~12월 50%): 차익 600만 중 RIA 400만 → 기본공제 뒤 350만, RIA 공제 200만 → 150만 × 22% = 33만. RIA 400만뿐이면 공제가 150만에서 막혀 0
var fs5 = C.foreignStockTax({ gain: 6e6, riaGain: 4e6 });
eq('fs5 base0', fs5.base0, 3500000); eq('fs5 riaDed', fs5.riaDed, 2000000); eq('fs5 national', fs5.national, 300000); eq('fs5 local', fs5.local, 30000);
eq('fs5b riaDed', C.foreignStockTax({ gain: 4e6, riaGain: 4e6 }).riaDed, 1500000); eq('fs5b tax', C.foreignStockTax({ gain: 4e6, riaGain: 4e6 }).tax, 0);
// 8: 분납(시행령 제175조): 차익 6,000만 → 산출세액 1,150만 → 1천만 초과분 150만. 1억 3천만 → 2,550만 → 50%인 1,275만. 3,000만 → 550만은 분납 없음
var fs6 = C.foreignStockTax({ gain: 6e7 });
eq('fs6 split', fs6.split, true); eq('fs6 splitAmount', fs6.splitAmount, 1500000);
eq('fs6b splitAmount', C.foreignStockTax({ gain: 1.3e8 }).splitAmount, 12750000);
eq('fs6c split', C.foreignStockTax({ gain: 3e7 }).split, false);
// 9: 10원 미만 버림: 과세표준 1,234,567 → 246,913.4 → 246,910 / 24,691.3 → 24,690
var fs7 = C.foreignStockTax({ gain: 3734567 });
eq('fs7 national', fs7.national, 246910); eq('fs7 local', fs7.local, 24690);
// 10: 중소기업 주식 10%: 800만 → 550만 × 10% = 55만 + 5.5만
eq('fs8 sme', C.foreignStockTax({ gain: 8e6, sme: true }).tax, 605000);
// 11: 연말 전략: 이익 1,000만·손실 300만에 평가손실 600만 → 450만만 손절하면 세금 99만 → 0
var fp1 = C.foreignStockPlan({ gain: 1e7, loss: 3e6, unrealLoss: 6e6 });
eq('fp1 sellLoss', fp1.sellLoss, 4500000); eq('fp1 save', fp1.saveByLoss, 990000); eq('fp1 after', fp1.afterLoss.tax, 0);
//     이익 100만에 평가이익 200만 → 150만까지 익절해도 세금 0, 전부 팔면 300만 → 50만 × 22% = 11만
var fp2 = C.foreignStockPlan({ gain: 1e6, unrealGain: 2e6 });
eq('fp2 sellGain', fp2.sellGain, 1500000); eq('fp2 afterAll', fp2.afterAll.tax, 110000); eq('fp2 per100', fp2.per100, 220000);

// ---------- 증여세 (손계산) ----------
// 성년 자녀 1억: 1억 − 5천 = 5천 × 10% = 500만, 신고공제 15만, 납부 485만
var g1 = C.giftTax({ amount: 1e8, relation: 'parent' });
eq('g1 base', g1.base, 5e7); eq('g1 calc', g1.calc, 5e6); eq('g1 report', g1.reportCredit, 150000); eq('g1 pay', g1.payable, 4850000);
// 미성년 3천: 공제 2천 → 1천 × 10% = 100만 − 3만 = 97만
eq('g2 pay', C.giftTax({ amount: 3e7, relation: 'parent', minor: true }).payable, 970000);
// 배우자 7억: 7억 − 6억 = 1억 → 1천만 − 30만 = 970만
eq('g3 pay', C.giftTax({ amount: 7e8, relation: 'spouse' }).payable, 9700000);
// 혼인 공제: 1.5억 = 5천 + 1억 → 세금 0
var g4 = C.giftTax({ amount: 1.5e8, relation: 'parent', marriage: true });
eq('g4 marriage', g4.marriageDed, 1e8); eq('g4 pay', g4.payable, 0); eq('g4 room', g4.room, 0);
// 5억: 4.5억 × 20% − 1천만 = 8천만, 3% 240만, 납부 7,760만, 분납 절반 3,880만
var g5 = C.giftTax({ amount: 5e8, relation: 'parent' });
eq('g5 calc', g5.calc, 8e7); eq('g5 pay', g5.payable, 77600000); eq('g5 split', g5.splitAmount, 38800000); eq('g5 inst', g5.installment, true);
// 성년 손주 1억: 500만 + 할증 150만 = 650만, 3% 19.5만, 납부 630.5만
var g6 = C.giftTax({ amount: 1e8, relation: 'grandparent' });
eq('g6 sur', g6.surcharge, 1500000); eq('g6 pay', g6.payable, 6305000);
// 자녀 사망으로 손주가 받으면 할증 없음
eq('g6b sur', C.giftTax({ amount: 1e8, relation: 'grandparentDeceased' }).surcharge, 0);
// 미성년 손주 30억: 29.8억 × 40% − 1.6억 = 10.32억, 할증 40% 4.128억, 합계 14.448억, 3% 43,344,000, 납부 1,401,456,000
var g7 = C.giftTax({ amount: 3e9, relation: 'grandparent', minor: true });
eq('g7 calc', g7.calc, 1032000000); eq('g7 sur', g7.surcharge, 412800000); eq('g7 pay', g7.payable, 1401456000);
// 10년 합산: 전에 5천(세금 0) + 이번 5천 → 1억 − 5천 = 5천 → 500만 − 15만 = 485만
eq('g8 pay', C.giftTax({ amount: 5e7, relation: 'parent', prior: 5e7 }).payable, 4850000);
// 전에 1억(산출 500만) + 이번 1억: 2억 − 5천 = 1.5억 → 2천만, 납부세액공제 한도 2천만 × 5천/1.5억 = 666만 → 500만, (2천만 − 500만) × 97% = 1,455만, 분납 455만
var g9 = C.giftTax({ amount: 1e8, relation: 'parent', prior: 1e8, priorTax: 5e6 });
eq('g9 calc', g9.calc, 2e7); eq('g9 credit', g9.priorCredit, 5e6); eq('g9 pay', g9.payable, 14550000); eq('g9 split', g9.splitAmount, 4550000);
// 과세최저한: 기타친족 1,040만 → 과세표준 40만 → 0 / 1,050만 → 50만 × 10% = 5만 − 1,500 = 48,500
eq('g10 pay', C.giftTax({ amount: 10400000, relation: 'relative' }).payable, 0);
eq('g10b pay', C.giftTax({ amount: 10500000, relation: 'relative' }).payable, 48500);
// 부담부증여: 3억 − 채무 1억 = 2억 − 5천 = 1.5억 → 2천만
eq('g11 calc', C.giftTax({ amount: 3e8, debt: 1e8, relation: 'parent' }).calc, 2e7);
// 타인 1천만: 공제 없음 → 100만
eq('g12 calc', C.giftTax({ amount: 1e7, relation: 'other' }).calc, 1e6);
// 1천만원 미만 과거 증여는 합산 안 하지만 공제는 소진: 900만 + 이번 5천 → 공제 4,100만 → 900만 × 10% = 90만
var g13 = C.giftTax({ amount: 5e7, relation: 'parent', prior: 9e6 });
eq('g13 added', g13.added, 0); eq('g13 ded', g13.deduction, 41000000); eq('g13 calc', g13.calc, 900000);
// 공제 안에서 더 받을 수 있는 금액: 3천만 → 2천만 남음
eq('g14 room', C.giftTax({ amount: 3e7, relation: 'parent' }).room, 2e7);
// 신고기한
var gd = C.giftDeadline(new Date(2026, 10, 30)); eq('gd m', gd.getMonth(), 1); eq('gd d', gd.getDate(), 28); eq('gd y', gd.getFullYear(), 2027);
var gd2 = C.giftDeadline(new Date(2026, 11, 15)); eq('gd2 m', gd2.getMonth(), 2); eq('gd2 d', gd2.getDate(), 31);

// 부가가치세 — 간이: 음식점 6천만 × 15% × 10% = 90만, 매입 2천만 × 0.5% = 10만, 카드 4천만 × 1.3% = 52만, 전자신고 5천 → 275,000
var v1 = C.simpleVat({ sales: 6e7, sector: 'retail', purchases: 2e7, card: 4e7, consumer: true, eFile: true });
eq('v1 base', v1.base, 900000); eq('v1 pc', v1.purchaseCredit, 100000); eq('v1 card', v1.cardFull, 520000); eq('v1 tax', v1.tax, 275000);
eq('v1 exempt', v1.exempt, false); eq('v1 over', v1.overExempt, 12000000);
// 같은 숫자를 일반과세로: 60,000,000 × 10/110 = 5,454,545 − 1,818,181 = 3,636,364 − 카드 520,000 = 3,116,364
eq('v1 general', v1.generalTax, 3116364);
// 4,500만 → 납부의무 면제 (계산상 세액 675,000 − 카드 585,000 = 90,000 − 5천 = 85,000이지만 0)
var v2 = C.simpleVat({ sales: 4.5e7, sector: 'retail', card: 4.5e7, consumer: true, eFile: true, prepaid: 300000 });
eq('v2 exempt', v2.exempt, true); eq('v2 tax', v2.tax, 0); eq('v2 would', v2.exemptTax, 85000); eq('v2 due', v2.due, -300000);
// 공제가 납부세액을 넘으면 납부세액까지만: 소매 5천만 × 15% × 10% = 75만, 매입 15만 + 카드 65만 = 80만 → 75만까지, 전자신고 공제 0
var v3 = C.simpleVat({ sales: 5e7, sector: 'retail', purchases: 3e7, card: 5e7, consumer: true, eFile: true });
eq('v3 base', v3.base, 750000); eq('v3 credits', v3.credits, 750000); eq('v3 lost', v3.lost, 50000); eq('v3 efile', v3.eFile, 0); eq('v3 tax', v3.tax, 0);
// 소비자 업종이 아니고 직전 연도 4,800만 이상인 간이(제조 20%)는 카드 공제 없음; 직전 4,800만 미만이면 있음
var v4 = C.simpleVat({ sales: 8e7, sector: 'manufacture', card: 1e7, prevSales: 6e7 });
eq('v4 base', v4.base, 1600000); eq('v4 card', v4.cardFull, 0); eq('v4 tax', v4.tax, 1600000);
eq('v4b card', C.simpleVat({ sales: 8e7, sector: 'manufacture', card: 1e7, prevSales: 4e7 }).cardFull, 130000);
// 1억 400만 이상이면 다음 해 7월부터 일반과세
eq('v5 general', C.simpleVat({ sales: 1.1e8, sector: 'retail' }).becomesGeneral, true);
eq('v5b general', C.simpleVat({ sales: 103999999, sector: 'retail' }).becomesGeneral, false);
// 일반: 매출 1억 → 1천만, 매입 6천만 → 600만, 카드 5,500만 × 1.3% = 715,000, 전자신고 5천, 예정고지 150만 → 1,780,000
var g1v = C.generalVat({ supply: 1e8, purchases: 6e7, card: 5.5e7, cardOk: true, eFile: true, prepaid: 1500000 });
eq('gv1 net', g1v.net, 4000000); eq('gv1 card', g1v.cardCredit, 715000); eq('gv1 result', g1v.result, 1780000);
// 일반 환급: 매출세액 100만 − 매입세액 300만 = −200만, 카드 공제는 0, 전자신고 5천 더해 2,005,000 환급
var g2v = C.generalVat({ supply: 1e7, purchases: 3e7, card: 1e7, cardOk: true, eFile: true });
eq('gv2 card', g2v.cardCredit, 0); eq('gv2 refund', g2v.refund, 2005000);
// 카드 공제 연 1천만원 한도: 9억 × 1.3% = 1,170만, 1기에 300만 받았으면 700만까지
eq('gv3 card', C.generalVat({ supply: 9e8, card: 9e8, cardOk: true }).cardCredit, 10000000);
eq('gv3b card', C.generalVat({ supply: 9e8, card: 9e8, cardOk: true, cardUsed: 3e6 }).cardCredit, 7000000);
// 2027년부터 1%·500만원
eq('gv4 card', C.generalVat({ supply: 1e8, card: 1e8, cardOk: true, year: 2027 }).cardCredit, 1000000);
eq('gv4b cap', C.vatCardRule(2027).cap, 5000000);
// 신고기한: 2027-01-25(월), 2032-01-25(일) → 26일
var vd = C.vatDeadline(2026); eq('vd y', vd.getFullYear(), 2027); eq('vd d', vd.getDate(), 25); eq('vd w', vd.getDay(), 1);
eq('vd2 d', C.vatDeadline(2031).getDate(), 26);

// 연장·야간·휴일 근로수당 (근로기준법 제56조)
// 합계 방식: 시급 1만원, 연장 10h → 15만, 야간 4h 가산 → 2만, 휴일 1일 10h → 8h×1.5만 + 2h×2만 = 16만 → 33만, 가산분 13만
var om = C.overtimeMonth({ wage: 10000, ot: 10, night: 4, holDays: 1, holHours: 10 });
eq('om ot', om.otPay, 150000); eq('om night', om.nightPay, 20000); eq('om hol8', om.hol8Pay, 120000); eq('om holOver', om.holOverPay, 40000);
eq('om total', om.total, 330000); eq('om premium', om.premium, 130000);
// 상시 4명 이하: 가산 없이 일한 시간 × 시급만 (연장 10 + 휴일 10 = 20h × 1만), 야간 가산 0
var oms = C.overtimeMonth({ wage: 10000, ot: 10, night: 4, holDays: 1, holHours: 10, small: true });
eq('oms total', oms.total, 200000); eq('oms night', oms.nightPay, 0); eq('oms premium', oms.premium, 0);
// 출퇴근: 18:00~03:00, 휴게 60분(그중 야간 60분) → 근로 8h, 야간 22~03시 5h − 1h = 4h
var sh = C.shiftHours('18:00', '03:00', 60, 60); eq('sh work', sh.work, 8); eq('sh night', sh.night, 4);
var sh2 = C.shiftHours('09:00', '18:00', 60, 0); eq('sh2 work', sh2.work, 8); eq('sh2 night', sh2.night, 0);
var sh3 = C.shiftHours('22:00', '06:00', 0, 0); eq('sh3 work', sh3.work, 8); eq('sh3 night', sh3.night, 8);
var sh4 = C.shiftHours('04:00', '13:00', 60, 0); eq('sh4 night', sh4.night, 2); eq('sh4 work', sh4.work, 8);
eq('hm', C.hm('7:30'), 450);
// 하루: 시급 10,320원, 11시간(야간 1시간) 평일 → 8h 82,560 + 연장 3h×15,480 = 46,440 + 야간 가산 5,160 = 134,160
var od = C.overtimeDay({ wage: 10320, work: 11, night: 1 });
eq('od ot', od.ot, 3); eq('od otPrem', od.otPrem, 15480); eq('od nightPrem', od.nightPrem, 5160); eq('od total', od.total, 134160);
// 휴일 10시간 → 8h×15,480 = 123,840 + 2h×20,640 = 41,280 → 165,120
var oh = C.overtimeDay({ wage: 10320, work: 10, holiday: true });
eq('oh hol8', oh.hol8, 8); eq('oh holOver', oh.holOver, 2); eq('oh total', oh.total, 165120);
// 단시간근로자(1일 소정 5시간)가 7시간 → 2시간 초과근로 50% 가산(기간제법 제6조③): 72,240 + 10,320 = 82,560
eq('opt total', C.overtimeDay({ wage: 10320, work: 7, daily: 5, partTime: true }).total, 82560);
// 통상근로자 소정 5시간(법내 초과)·4명 이하 단시간은 가산 없음
eq('opt2 total', C.overtimeDay({ wage: 10320, work: 7, daily: 5 }).total, 72240);
eq('opt3 premium', C.overtimeDay({ wage: 10320, work: 7, daily: 5, partTime: true, small: true }).premium, 0);
// 월 통상임금 2,156,880원 ÷ 209시간 = 10,320원
eq('hourly', C.hourlyFromMonthly(2156880), 10320, 0.001);

// 주택 취득세 (지방세법 제11조①8호·제13조의2·제151조, 농특세법 제4·5조, 지특법 제36조의3) — 손 계산
eq('acq rate 7억', C.acqRate(700000000), 0.0167, 1e-9); eq('acq rate 9억', C.acqRate(900000000), 0.03, 1e-9); eq('acq rate 6억', C.acqRate(600000000), 0.01, 1e-9);
var a1 = C.acqTax({ price: 500000000 }); eq('acq 5억 tax', a1.acq, 5000000, 0); eq('acq 5억 edu', a1.edu, 500000, 0); eq('acq 5억 total', a1.total, 5500000, 0);
var a2 = C.acqTax({ price: 700000000, big: true }); eq('acq 7억 tax', a2.acq, 11690000, 0); eq('acq 7억 edu', a2.edu, 1169000, 0); eq('acq 7억 farm', a2.farm, 1400000, 0); eq('acq 7억 total', a2.total, 14259000, 0);
eq('acq 10억 big total', C.acqTax({ price: 1000000000, big: true }).total, 35000000, 0);
var a4 = C.acqTax({ price: 400000000, first: 2000000 }); eq('acq first 4억', a4.acqPay, 2000000, 0); eq('acq first 4억 total', a4.total, 2400000, 0);
eq('acq first 300 exempt', C.acqTax({ price: 300000000, first: 3000000 }).total, 300000, 0);
var a6 = C.acqTax({ price: 800000000, big: true, first: 2000000 }); eq('acq first 8억 rate', a6.rate, 0.0233, 1e-9); eq('acq first 8억 farm', a6.farm, 2000000, 0); eq('acq first 8억 total', a6.total, 20504000, 0);
eq('acq first over 12억', C.acqTax({ price: 1300000000, first: 2000000 }).relief, 0, 0);
var a8 = C.acqTax({ price: 600000000, mode: 'heavy8' }); eq('acq heavy8', a8.acq, 48000000, 0); eq('acq heavy8 edu', a8.edu, 2400000, 0);
eq('acq heavy12', C.acqTax({ price: 600000000, mode: 'heavy12' }).acq, 72000000, 0);
eq('acq first blocks heavy', C.acqTax({ price: 500000000, mode: 'heavy8', first: 2000000 }).rate, 0.01, 1e-9);

// 자동차 취득세 (지방세법 제10조의5·제12조·제17조, 시행령 제18조②4호, 지특법 제22조의2·제66조④·제67조·제177조의2·제180조) — 손 계산
var ca1 = C.carAcqTax({ price: 33000000, vatIncl: true, type: 'car' }); eq('car acq base', ca1.base, 30000000, 0); eq('car acq 7%', ca1.pay, 2100000, 0);
var ca2 = C.carAcqTax({ price: 55000000, vatIncl: true, type: 'car', fuel: 'ev', date: '2026-12-20' }); eq('ev tax', ca2.tax, 3500000, 0); eq('ev relief', ca2.relief, 1400000, 0); eq('ev pay', ca2.pay, 2100000, 0);
eq('ev 2027 no relief', C.carAcqTax({ price: 55000000, vatIncl: true, type: 'car', fuel: 'ev', date: '2027-01-05' }).pay, 3500000, 0);
eq('light full', C.carAcqTax({ price: 16500000, vatIncl: true, type: 'light', date: '2026-12-01' }).pay, 0, 0);
eq('light over 75', C.carAcqTax({ price: 22000000, vatIncl: true, type: 'light', date: '2026-12-01' }).pay, 50000, 0);
var ca5 = C.carAcqTax({ used: true, price: 8000000, standard: 10000000, type: 'car' }); eq('used std base', ca5.base, 10000000, 0); eq('used std tax', ca5.pay, 700000, 0);
eq('used price above std', C.carAcqTax({ used: true, price: 12000000, standard: 10000000, type: 'car' }).pay, 840000, 0);
var ca6 = C.carAcqTax({ price: 44000000, vatIncl: true, type: 'car', kids: 3, seats7: true, date: '2026-12-01' }); eq('kids3 7seat min tax', ca6.pay, 420000, 0); eq('kids3 minTax flag', ca6.minTax, true);
eq('kids3 sedan cap', C.carAcqTax({ price: 30000000, type: 'car', kids: 3, date: '2026-12-01' }).pay, 700000, 0);
eq('kids2 sedan over', C.carAcqTax({ price: 30000000, type: 'car', kids: 2, date: '2026-12-01' }).pay, 1400000, 0);
eq('kids2 sedan half', C.carAcqTax({ price: 15000000, type: 'car', kids: 2, date: '2026-12-01' }).pay, 525000, 0);
eq('kids3+ev 7seat best', C.carAcqTax({ price: 50000000, type: 'car', fuel: 'ev', kids: 3, seats7: true, date: '2026-12-01' }).pay, 525000, 0);
eq('kids3+ev sedan', C.carAcqTax({ price: 50000000, type: 'car', fuel: 'ev', kids: 3, date: '2026-12-01' }).pay, 2100000, 0);
eq('exempt 50만', C.carAcqTax({ used: true, price: 500000, type: 'car' }).pay, 0, 0);
eq('moto 2%', C.carAcqTax({ price: 3000000, type: 'moto' }).pay, 60000, 0);
eq('van 5%', C.carAcqTax({ price: 20000000, type: 'van' }).pay, 1000000, 0);
eq('biz 4% no kids', C.carAcqTax({ price: 20000000, type: 'biz', kids: 3, date: '2026-12-01' }).pay, 800000, 0);

// 해외직구 관세·부가세 (시행규칙 제45조②1호, 특송고시 제9조, 관세법 제40조, 부가세법 제27조·제29조②, 관세청 예상세액 조회 계산식) — 손 계산
var FX = 1342.82;
eq('duty US 180 exempt', C.dutyTax({ items: [{ price: 180, cat: 'clothes' }], shipping: 20, fx: FX, fromUS: true }).pay, 0, 0);
var dt2 = C.dutyTax({ items: [{ price: 180, cat: 'clothes' }], shipping: 20, fx: FX });
eq('duty non-US 180 cv', dt2.cv, 268564, 0); eq('duty 13%', dt2.duty, 34913, 0); eq('duty vat', dt2.vat, 30347, 0); eq('duty total', dt2.pay, 65260, 0);
var dt3 = C.dutyTax({ items: [{ price: 180, cat: 'health' }], fx: FX, fromUS: true });
eq('US health 150 limit', dt3.limit, 150, 0); eq('US health tax', dt3.pay, 45440, 0);
eq('US post 150 limit', C.dutyTax({ items: [{ price: 180, cat: 'toys' }], fx: FX, fromUS: true, post: true }).exempt, false);
eq('exact 150 exempt', C.dutyTax({ items: [{ price: 150, cat: 'clothes' }], shipping: 30, fx: FX }).exempt, true);
var dt5 = C.dutyTax({ items: [{ price: 2000, cat: 'luxury' }], fx: 1471.44, usdFx: FX });
eq('lux duty', dt5.duty, 235430, 0); eq('lux excise', dt5.excise, 235662, 0); eq('lux edu', dt5.edu, 70698, 0); eq('lux vat', dt5.vat, 348467, 0); eq('lux total', dt5.pay, 890257, 0);
var dt6 = C.dutyTax({ items: [{ price: 100, cat: 'clothes' }, { price: 60, cat: 'cosmetics' }], shipping: 16, fx: 1300 });
eq('mixed cv1', dt6.lines[0].cv, 143000, 0); eq('mixed cv2', dt6.lines[1].cv, 85800, 0); eq('mixed total', dt6.pay, 50879, 0);
eq('books 0 & vat free', C.dutyTax({ items: [{ price: 300, cat: 'books' }], fx: FX }).pay, 0, 0);
eq('custom rate 0 vat only', C.dutyTax({ items: [{ price: 200, cat: 'custom', rate: 0 }], fx: 1000 }).pay, 20000, 0);

// 미사용 연차수당: 월 통상임금 3,135,000 ÷ 209 = 15,000원 × 8h = 하루 120,000원 × 5일 = 600,000원
var ul = C.unusedLeavePay({ wage: 3135000, kind: 'month', unused: 5 });
eq('ul hourly', ul.hourly, 15000, 0.001); eq('ul perDay', ul.perDay, 120000, 0.001); eq('ul pay', ul.pay, 600000, 0.001);
// 시급 10,320원, 반차 포함 3.5일 → 28h × 10,320 = 288,960원
eq('ul hour 3.5d', C.unusedLeavePay({ wage: 10320, kind: 'hour', unused: 3.5 }).pay, 288960, 0.001);
// 일급 100,000원, 하루 8시간 → 시급 12,500원, 2일 200,000원 / 시간 단위 20h → 250,000원
eq('ul day 2d', C.unusedLeavePay({ wage: 100000, kind: 'day', unused: 2 }).pay, 200000, 0.001);
eq('ul 20h', C.unusedLeavePay({ wage: 100000, kind: 'day', unit: 'hour', unused: 20 }).pay, 250000, 0.001);
// 하루 4시간 계약, 시급 12,000원, 3일 → 12h × 12,000 = 144,000원. 월 기준시간 226: 2,260,000 ÷ 226 = 10,000원 × 8h × 1일
eq('ul 4h', C.unusedLeavePay({ wage: 12000, kind: 'hour', daily: 4, unused: 3 }).pay, 144000, 0.001);
eq('ul base 226', C.unusedLeavePay({ wage: 2260000, kind: 'month', base: 226, unused: 1 }).pay, 80000, 0.001);
// 사용 촉진 완료·4명 이하 → 법정 수당 0 (원래 금액은 full)
var ulp = C.unusedLeavePay({ wage: 3135000, kind: 'month', unused: 5, promoted: true });
eq('ul promoted', ulp.pay, 0, 0); eq('ul promoted full', ulp.full, 600000, 0.001);
eq('ul small', C.unusedLeavePay({ wage: 3135000, kind: 'month', unused: 5, small: true }).pay, 0, 0);
// 촉진 기한: 2026-12-31 만료 → 7/1~7/10, 10/31, 수당 발생 2027-01-01 / 2027-03-14 만료 → 9/15~9/24, 1/14
var lp = C.leavePromotion(D('2026-12-31'));
eq('lp from', C.fmtDate(lp.firstFrom), '2026년 7월 1일 (수)'); eq('lp to', C.fmtDate(lp.firstTo), '2026년 7월 10일 (금)');
eq('lp second', C.fmtDate(lp.secondBy), '2026년 10월 31일 (토)'); eq('lp pay', C.fmtDate(lp.payFrom), '2027년 1월 1일 (금)');
var lp2 = C.leavePromotion(D('2027-03-14'));
eq('lp2 from', C.fmtDate(lp2.firstFrom), '2026년 9월 15일 (화)'); eq('lp2 second', C.fmtDate(lp2.secondBy), '2027년 1월 14일 (목)');

// 자녀세액공제 나이 (소득세법 부칙 법률 제21548호): 2016년생까지 2026~2029년 대상, 2017년생은 2030년(13세)부터
eq('cc 2016', C.childCreditAge(2016, 2026), true); eq('cc 2017', C.childCreditAge(2017, 2026), false); eq('cc 2018/26', C.childCreditAge(2018, 2026), false);
eq('cc 2017/27', C.childCreditAge(2017, 2027), false); eq('cc 2016/29', C.childCreditAge(2016, 2029), true); eq('cc 2018/29', C.childCreditAge(2018, 2029), false);
eq('cc 2017/30', C.childCreditAge(2017, 2030), true); eq('cc 2018/30', C.childCreditAge(2018, 2030), false); eq('cc 2017/25', C.childCreditAge(2017, 2025), true);
eq('twins birth', C.childTaxCredit(0, [1, 2]), 800000);
// 부양가족 요건
var di = function (rel, year, x) { return C.dependentInfo(Object.assign({ rel: rel, year: year }, x || {})); };
eq('di child 2006', di('child', 2006).basic, true); eq('di child 2005', di('child', 2005).basic, false); eq('di child 2005 dis', di('child', 2005, { disabled: true }).basic, true);
eq('di parent 1966', di('parent', 1966).basic, true); eq('di parent 1967', di('parent', 1967).basic, false);
eq('di elderly 1956', di('parent', 1956).elderly, true); eq('di elderly 1957', di('parent', 1957).elderly, false);
eq('di income', di('parent', 1950, { lowIncome: false }).basic, false); eq('di sib card', di('sibling', 2010).cardOk, false);
eq('di med 2019', di('child', 2019).medicalSpecial, true); eq('di med 2018', di('child', 2018).medicalSpecial, false); eq('di med 1961', di('parent', 1961).medicalSpecial, true);
// 총급여 5천만(본인)·1억(배우자), 2010년생 자녀 1명, 4대보험 0으로 계산
// 5천: 과표 3,625만 → 산출 417.75만 − 66 − 13 = 338.75만 / 자녀 올리면 과표 3,475만 → 395.25 − 66 − 25 − 13 = 291.25만
// 1억: 과표 8,375만 → 1,434 − 50 − 13 = 1,371만 / 자녀 올리면 과표 8,225만 → 1,398 − 50 − 25 − 13 = 1,310만
var P = { gross: 5e7 }, H = { gross: 1e8 }, kid = { rel: 'child', year: 2010 };
var cp = C.coupleDependents({ me: P, sp: H, deps: [kid] });
eq('cp allMe me', cp.allMe.me.decided, 2912500); eq('cp allMe sp', cp.allMe.sp.decided, 13710000);
eq('cp allSp me', cp.allSp.me.decided, 3387500); eq('cp allSp sp', cp.allSp.sp.decided, 13100000);
eq('cp best total', cp.best.total, 18136250); eq('cp who', cp.who[0], 'sp'); eq('cp gain', cp.allMe.total - cp.best.total, 148500);
// 같은 급여 5천만, 자녀 2명: 한 사람에게 모으면 과표 3,325만 → 372.75 − 66 − 55 − 13 = 238.75만, 합 577.5만 ×1.1
var c2 = C.coupleDependents({ me: P, sp: P, deps: [kid, { rel: 'child', year: 2012 }] });
eq('c2 together', c2.best.total, 6352500); eq('c2 same', c2.who[0] === c2.who[1], true);
// 총급여 2천만씩, 70세 이상 장애인 부모 2명: 나누면 각자 과표 575만 → 34.5 − 18.975 − 13 = 25,250원 (+지방세 2,525원)
var gp = { rel: 'parent', year: 1950, disabled: true };
var c3 = C.coupleDependents({ me: { gross: 2e7 }, sp: { gross: 2e7 }, deps: [gp, gp] });
eq('c3 split', c3.best.total, 55550); eq('c3 who', c3.who[0] !== c3.who[1], true);
eq('c3 all', c3.allMe.total, 146750 + 14675);
// 자녀 의료비 250만: 총급여 3%(150만) 초과 100만 × 15% = 15만(표준 13만보다 유리) → 289.25만
eq('cp medical', C.coupleDependents({ me: P, sp: H, deps: [Object.assign({ medical: 2500000 }, kid)] }).allMe.me.decided, 2892500);
// 배우자 총급여 0 → 배우자 기본공제: 과표 3,475만 → 395.25 − 66 − 13 = 316.25만
eq('cp single income', C.coupleDependents({ me: P, sp: { gross: 0 }, deps: [] }).best.me.decided, 3162500);
// 부녀자 50만(소득금액 1,175만): 과표 975만 → 58.5 − 32.175 − 13 = 13.325만
eq('cp woman', C.coupleDependents({ me: { gross: 2e7, woman: true }, sp: H, deps: [] }).best.me.decided, 133250);
// 4대보험 어림: 월 300만 → 국민연금 142,500×12, 건강 107,850+장기요양 14,172+고용 27,000 = 149,022×12
var yi = C.yearInsurance(36e6);
eq('yi pension', yi.pension, 1710000); eq('yi ins', yi.insurance4, 149022 * 12, 60);

// 중소기업 취업자 소득세 감면 (조특법 제30조, 시행령 제27조⑧⑨), 4대보험 0·본인만·다른 세액공제 13만원
// 총급여 3천만: 과표 1,875만 → 산출 155.25만, 근로공제 74만(한도) → 감면 전 68.25만 / 감면 90% 139.725만, 근로공제 74만 × 10% = 7.4만 → 0원
var se = C.smeEmployee({ gross: 3e7, rate: 0.9, people: 1, insurance: 0 });
eq('sme tax', se.tax, 1552500); eq('sme reduce', se.reduce, 1397250); eq('sme earnedAfter', se.earnedAfter, 74000);
eq('sme before', se.before, 682500); eq('sme after', se.after, 0); eq('sme saving local', se.savingTotal, 750750);
// 같은 급여 70%: 감면 108.675만, 근로공제 22.2만 → 11.375만
eq('sme 70', C.smeEmployee({ gross: 3e7, rate: 0.7, people: 1, insurance: 0 }).after, 113750);
// 총급여 5천만 90%: 산출 417.75만 × 90% = 375.975만 → 200만 한도, 근로공제 66만 × 217.75/417.75 = 344,021.5 → 1,703,478원
var s5 = C.smeEmployee({ gross: 5e7, rate: 0.9, people: 1, insurance: 0 });
eq('sme cap', s5.reduce, 2000000); eq('sme capped', s5.capped, true); eq('sme 5k before', s5.before, 3387500); eq('sme 5k after', s5.after, 1703478);
// 감면 회사 급여가 절반(2,500만): 417.75만 × 0.5 × 0.9 = 1,879,875, 근로공제 66만 × 55% = 36.3만 → 1,804,625원
eq('sme half', C.smeEmployee({ gross: 5e7, smePay: 2.5e7, rate: 0.9, people: 1, insurance: 0 }).after, 1804625);
// 산출세액 직접 입력
eq('sme tax input', C.smeEmployee({ gross: 3e7, rate: 0.9, tax: 1000000 }).reduce, 900000);
// 나이: 근로계약일 현재 만 나이, 병역(최대 6년) 빼고 34세 이하
eq('sme age 33', C.smeAge(D('1992-05-10'), D('2026-03-02'), 0).youth, true);
eq('sme age 35', C.smeAge(D('1991-03-01'), D('2026-03-02'), 0).youth, false);
eq('sme age mil', C.smeAge(D('1991-03-01'), D('2026-03-02'), 21).adjusted, 33);
eq('sme age mil cap', C.smeAge(D('1984-01-01'), D('2026-03-02'), 120).adjusted, 36);
eq('sme senior', C.smeAge(D('1966-03-01'), D('2026-03-02'), 0).senior, true);
// 기간: 2022-03-15 취업 청년 → 2027-03-14가 5년 되는 날 → 2027년 3월까지, 2022년 10개월·2027년 3개월
var sp = C.smePeriod(D('2022-03-15'), true);
eq('sme end', C.fmtDate(sp.end).slice(0, 12), '2027년 3월 31일'); eq('sme m2022', sp.monthsIn(2022), 10); eq('sme m2027', sp.monthsIn(2027), 3); eq('sme m2028', sp.monthsIn(2028), 0);
eq('sme end 3y', C.smePeriod(D('2024-04-02'), false).end.getMonth(), 3);

// 연금계좌 인출 세금 (소득세법 제129조①5의2·5의3·6호나목, 시행령 제40조의2③ 연금수령한도, 제40조의3 인출 순서)
// 63세, 세액공제분+수익 1억, 연금수령 1년차 → 한도 1억 ÷ 10 × 120% = 1,200만. 1,000만 인출 → 5% 50만 + 지방세 5만
var pw = function (x) { return C.pensionWithdraw(x); };
var w1 = pw({ age: 63, taxed: 1e8, year: 1, withdraw: 1e7 });
eq('pw limit', w1.limit, 12e6); eq('pw tax', w1.tax.pension, 5e5); eq('pw local', w1.withheldLocal, 55e4); eq('pw separate', w1.separate, true); eq('pw room', w1.room, 5e6);
// 1,500만 인출 → 1,200만은 5%(60만), 넘는 300만은 연금외수령 15%(45만) → 105만 + 10.5만
var w2 = pw({ age: 63, taxed: 1e8, year: 1, withdraw: 15e6 });
eq('pw over pension', w2.taxed.pension, 12e6); eq('pw over other', w2.tax.other, 45e4); eq('pw over total', w2.withheldLocal, 1155000);
// 과세제외 1,000만이 먼저 인출돼 한도를 먼저 씀: 1,000만(0원) + 200만 × 5% + 300만 × 15% = 55만
eq('pw exempt first', pw({ age: 63, exempt: 1e7, taxed: 9e7, year: 1, withdraw: 15e6 }).withheld, 55e4);
// 72세, 11년차(한도 없음), 과세제외 2,000만 + 세액공제분 1,000만 → 1,000만 × 4% = 40만 + 4만
eq('pw 72', pw({ age: 72, exempt: 2e7, taxed: 8e7, year: 11, withdraw: 3e7 }).withheldLocal, 44e4);
eq('pw 80', C.pensionAgeRate(80), 0.03); eq('pw 79', C.pensionAgeRate(79), 0.04); eq('pw 69', C.pensionAgeRate(69), 0.05);
eq('pw lifetime', pw({ age: 65, lifetime: true, taxed: 1e8, year: 11, withdraw: 1e7 }).tax.pension, 3e5);
// 이연퇴직소득 3억, 퇴직소득세율 6%, 실제 수령 11년차 → 60%: 2,000만 × 3.6% = 72만, 지방세 포함 79.2만 / 3년차 70% → 84만
eq('pw retire 60', pw({ age: 60, retire: 3e8, retireRate: 0.06, retireYear: 11, year: 11, withdraw: 2e7 }).withheldLocal, 792000);
eq('pw retire 70', pw({ age: 60, retire: 3e8, retireRate: 0.06, retireYear: 3, year: 11, withdraw: 2e7 }).tax.retirePension, 84e4);
eq('pw retire 50', C.pensionWithdraw({ age: 60, retire: 3e8, retireRate: 0.06, retireYear: 21, year: 11, withdraw: 2e7 }).tax.retirePension, 6e5);
eq('pw retire not private', pw({ age: 60, retire: 3e8, retireRate: 0.06, retireYear: 11, year: 11, withdraw: 2e7 }).privateTotal, 0);
// 55세 전 인출은 전부 연금외수령 15%
eq('pw under55', pw({ age: 54, taxed: 1e8, year: 1, withdraw: 1e7 }).tax.other, 15e5);
// 연금소득공제: 2,000만 → 630 + 60 = 690만, 1억 → 900만 한도
eq('pw pd', C.pensionIncomeDeduction(2e7), 69e5); eq('pw pd cap', C.pensionIncomeDeduction(1e8), 9e6); eq('pw pd 500', C.pensionIncomeDeduction(5e6), 41e5);
// 66세 2,000만, 다른 소득 없음: 과표 2,000 − 690 − 150 = 1,160만 × 6% = 69.6만 < 15% 300만 → 종합과세 유리
var w6 = pw({ age: 66, taxed: 1e8, year: 11, withdraw: 2e7 });
eq('pw global', w6.globalTax, 696000); eq('pw sep', w6.sepTax, 3e6); eq('pw better g', w6.better, 'global'); eq('pw not sep', w6.separate, false);
// 다른 종합소득금액 5,150만: 과표 5,000만(624만) → 6,310만(938.4만), 늘어난 314.4만 > 300만 → 15% 분리과세 유리
var w7 = pw({ age: 66, taxed: 1e8, year: 11, withdraw: 2e7, otherIncome: 515e5 });
eq('pw global2', w7.globalTax, 3144000); eq('pw better s', w7.better, 'separate');

// 부양가족 소득 요건 (소득세법 제50조①, 제14조③, 국세상담센터 Q&A 사례)
var di = function (x) { return C.dependentIncome(x); };
// 근로소득만 총급여 500만 → 소득금액 150만이어도 공제 가능, 501만이면 소득금액 150.6만 → 불가
eq('dep wage500', di({ wage: 5e6 }).ok, true); eq('dep wage500 amt', di({ wage: 5e6 }).total, 15e5);
eq('dep wage501', di({ wage: 501e4 }).ok, false); eq('dep wage room', di({ wage: 3e6 }).room, 2e6);
// Q&A: 1월 퇴사, 급여 50만 + 퇴직금 50만 → 15만 + 50만 = 65만 → 가능 / 급여 200만 + 퇴직금 200만 → 260만 → 불가
eq('dep retire ok', di({ wage: 5e5, retire: 5e5 }).total, 65e4); eq('dep retire ok2', di({ wage: 5e5, retire: 5e5 }).ok, true);
eq('dep retire no', di({ wage: 2e6, retire: 2e6 }).ok, false); eq('dep retire no amt', di({ wage: 2e6, retire: 2e6 }).total, 26e5);
// Q&A: 공적연금 5,166,667원 → 연금소득공제 4,166,667원 → 100만원 → 가능 / 800만 → 290만 → 불가
eq('dep pension 516', di({ publicPension: 5166667 }).ok, true); eq('dep pension 516 amt', di({ publicPension: 5166667 }).total, 1e6, 1);
eq('dep pension 800', di({ publicPension: 8e6 }).total, 29e5); eq('dep pension 800 no', di({ publicPension: 8e6 }).ok, false);
// Q&A: 사적연금 700만 종합과세 → 210만 불가, 분리과세 → 가능 / 1,700만 종합 → 1,040만, 15% 분리과세 → 가능
eq('dep private comb', di({ privatePension: 7e6, privateCombine: true }).total, 21e5);
eq('dep private sep', di({ privatePension: 7e6 }).ok, true); eq('dep private 1700', di({ privatePension: 17e6, privateCombine: true }).total, 104e5);
// Q&A: 연구용역비 500만(경비 60%) → 기타소득금액 200만, 분리과세면 가능·종합과세면 불가 / 2천만 → 800만 무조건 종합 / 200만 → 80만
eq('dep other sep', di({ otherPay: 5e6, otherCostRate: 0.6 }).ok, true);
eq('dep other comb', di({ otherPay: 5e6, otherCostRate: 0.6, otherCombine: true }).total, 2e6);
eq('dep other 2000', di({ otherPay: 2e7, otherCostRate: 0.6 }).total, 8e6); eq('dep other 200', di({ otherPay: 2e6, otherCostRate: 0.6, otherCombine: true }).ok, true);
// Q&A: 이자 1,900만 → 분리과세라 가능, 2,100만 → 전액 종합 → 불가
eq('dep fin 1900', di({ fin: 19e6 }).ok, true); eq('dep fin 2100', di({ fin: 21e6 }).total, 21e6);
// Q&A: 총급여 400만 + 다른 소득 → 근로소득금액 120만으로 합산 → 불가 (근로소득만이면 가능)
eq('dep wage+biz', di({ wage: 4e6, business: 1e5 }).total, 13e5); eq('dep wage+biz no', di({ wage: 4e6, business: 1e5 }).ok, false);
eq('dep wage only 400', di({ wage: 4e6 }).ok, true);
// 나이·관계 (2026년 귀속): 자녀 2006년생까지, 부모 1966년생부터, 장애인은 나이 무관, 70세 이상 경로우대
var dc = function (x) { return C.dependentCheck(x); };
eq('dep child 2006', dc({ rel: 'child', year: 2006 }).basic, true); eq('dep child 2005', dc({ rel: 'child', year: 2005 }).basic, false);
eq('dep child dis', dc({ rel: 'child', year: 2000, disabled: true }).amount, 35e5);
eq('dep parent 1966', dc({ rel: 'parent', year: 1966 }).basic, true); eq('dep parent 1967', dc({ rel: 'parent', year: 1967 }).basic, false);
eq('dep parent 1956', dc({ rel: 'parent', year: 1956 }).amount, 25e5); eq('dep spouse', dc({ rel: 'spouse', year: 1990 }).basic, true);
eq('dep sibling apart', dc({ rel: 'sibling', year: 2010, together: false }).medical, false);
// 소득 초과 부모: 기본공제·카드 불가, 의료비 가능, 교육비 불가(장애인 특수교육만) / 소득 있는 대학생 자녀: 교육비 가능(2026년 지급분), 보험료 불가
var dpx = dc({ rel: 'parent', year: 1950, incomeOk: false });
eq('dep parent inc basic', dpx.basic, false); eq('dep parent inc med', dpx.medical, true); eq('dep parent inc card', dpx.card, false); eq('dep parent inc edu', dpx.education, false);
var dcx = dc({ rel: 'child', year: 2004, incomeOk: false });
eq('dep child inc edu', dcx.education, true); eq('dep child inc ins', dcx.insurance, false);
// 자녀세액공제: 2026년은 2016년생까지 / 2017년생 제외
eq('dep child credit 2016', dc({ rel: 'child', year: 2016 }).childCredit, true); eq('dep child credit 2017', dc({ rel: 'child', year: 2017 }).childCredit, false);
// 세금 효과: 총급여 5천만, 본인만 → 결정세액 338.75만(표준세액공제). 76세 부모 추가 → 과표 250만 줄어 15% → 37.5만 + 지방세 = 412,500원
eq('dep saving parent', C.dependentSaving(5e7, dc({ rel: 'parent', year: 1950 })), 412500);
// 11세 자녀 → 150만 × 15% = 22.5만 + 자녀세액공제 25만 = 47.5만 + 지방세 = 522,500원
eq('dep saving child', C.dependentSaving(5e7, dc({ rel: 'child', year: 2015 })), 522500);
eq('dep saving none', C.dependentSaving(5e7, dc({ rel: 'child', year: 2004 })), 0);

// 연도별 최저시급 (2027년 10,700원 고시, 월 209시간 2,236,300원)
eq('mw 2026', C.minWage(2026), 10320); eq('mw 2027', C.minWage(2027), 10700); eq('mw 2028 fallback', C.minWage(2028), 10700);
eq('mw 2027 month', C.minWage(2027) * C.monthlyHours(40), 2236300);
// 2027년 주 15·20·30시간: 주휴 3·4·6시간 → 32,100 / 42,800 / 64,200원, 월 78·104·156시간
eq('mw27 15h hol', C.weeklyHolidayHours(15) * 10700, 32100); eq('mw27 20h month', C.monthlyHours(20) * 10700, 1112800);
eq('mw27 30h month', C.monthlyHours(30) * 10700, 1669200);
eq('mwn below 2026', C.minWageNotes(10000, D('2026-12-07')).length, 1);
eq('mwn between', C.minWageNotes(10500, D('2026-12-07'))[0].indexOf('2027년 1월 1일부터') > 0, true);
eq('mwn ok', C.minWageNotes(10700, D('2026-12-07')).length, 0);
eq('mwn 2027 below', C.minWageNotes(10500, D('2027-01-02'))[0].indexOf('2027년 최저시급(10,700원)') === 0, true);

// 주택 양도소득세 (손으로 계산한 값)
var hg = function (o) { return C.houseCgt(Object.assign({ cost: 0, residMonths: 0, houses: 1, share: 1 }, o)); };
// 1) 1주택, 12억 이하, 5년 보유, 취득 당시 비조정 → 비과세
var h1 = hg({ sale: 1e9, acq: 5e8, acqDate: D('2022-01-10'), saleDate: D('2027-01-10') });
eq('hcgt exempt', h1.exempt, true); eq('hcgt exempt tax', h1.total, 0);
// 2) 고가 1주택 20억/10억, 10년 보유·10년 거주: 과세 양도차익 10억×8/20=4억, 장특공 80% 3.2억, 과표 7,750만 → 624만+2,750만×24% = 1,284만
var h2 = hg({ sale: 2e9, acq: 1e9, acqDate: D('2017-01-10'), saleDate: D('2027-01-10'), residMonths: 120 });
eq('hcgt high ratio', h2.taxableGain, 4e8); eq('hcgt high ltcg', h2.ltcg, 3.2e8); eq('hcgt high base', h2.taxBase, 77500000);
eq('hcgt high tax', h2.tax, 12840000, 0); eq('hcgt high local', h2.local, 1284000, 0); eq('hcgt high total', h2.total, 14124000, 0);
eq('hcgt deadline', C.fmtDate(h2.deadline).indexOf('2027년 3월 31일') === 0, true);
// 3) 공동명의 50%: 과세 차익 2억, 장특공 1.6억, 과표 3,750만 → 84만+2,350만×15% = 436만 5천원
eq('hcgt share tax', hg({ sale: 2e9, acq: 1e9, acqDate: D('2017-01-10'), saleDate: D('2027-01-10'), residMonths: 120, share: 0.5 }).tax, 4365000, 0);
// 4) 고가 1주택 15억/9억, 10년 보유·거주 없음(비조정 취득): 표1 20%, 과세 차익 1.2억, 과표 9,350만 → 1,536만+550만×35% = 1,728만 5천원
var h4 = hg({ sale: 15e8, acq: 9e8, acqDate: D('2017-01-10'), saleDate: D('2027-01-10') });
eq('hcgt t1 rate', h4.lt.rate, 0.2, 1e-9); eq('hcgt t1 tax', h4.tax, 17285000, 0);
// 5) 보유 2년 6개월·거주 2년 6개월(표2 아님: 보유 3년 미만) / 보유 5년·거주 2년 6개월 → 20% + 8% = 28%
eq('hcgt t2 28', C.houseLtcgRate(5, 2, true).rate, 0.28, 1e-9); eq('hcgt t2 cap', C.houseLtcgRate(12, 11, true).rate, 0.8, 1e-9); eq('hcgt t1 cap', C.houseLtcgRate(20, 0, false).rate, 0.3, 1e-9);
// 6) 조정대상지역 2주택 중과(2027 양도), 8억/5억, 필요경비 1천만, 5년: 장특공 없음, 과표 2억 8,750만 → 3,706만+1억 3,750만×38% + 20% = 1억 4,681만
var h6 = hg({ sale: 8e8, acq: 5e8, cost: 1e7, houses: 2, adjSale: true, acqDate: D('2022-03-02'), saleDate: D('2027-03-02') });
eq('hcgt heavy', h6.heavy, true); eq('hcgt heavy tax', h6.tax, 146810000, 0);
// 같은 집이 비조정: 표1 10%, 과표 2억 5,850만 → 3,706만+1억 850만×38% = 7,829만
eq('hcgt 2house normal', hg({ sale: 8e8, acq: 5e8, cost: 1e7, houses: 2, acqDate: D('2022-03-02'), saleDate: D('2027-03-02') }).tax, 78290000, 0);
// 2026-05-09까지 판 2년 이상 보유 주택은 중과 유예
eq('hcgt grace', hg({ sale: 8e8, acq: 5e8, cost: 1e7, houses: 2, adjSale: true, acqDate: D('2021-03-02'), saleDate: D('2026-04-01') }).heavy, false);
// 7) 1주택 18개월 보유(비과세 안 됨), 6억/5억: 과표 9,750만 × 60% = 5,850만 (기본세율 1,868만 5천원보다 큼)
var h7 = hg({ sale: 6e8, acq: 5e8, acqDate: D('2025-07-01'), saleDate: D('2027-01-01') });
eq('hcgt short exempt', h7.exemptOk, false); eq('hcgt short tax', h7.tax, 58500000, 0); eq('hcgt short used', h7.usedShort, true);
// 8) 취득 당시 조정대상지역인데 거주 1년 → 비과세 안 됨(거주 요건), 손실이면 0
eq('hcgt resid req', hg({ sale: 1e9, acq: 5e8, adjAcq: true, residMonths: 12, acqDate: D('2020-01-10'), saleDate: D('2027-01-10') }).exemptWhy, 'resid');
eq('hcgt loss', hg({ sale: 4e8, acq: 5e8, acqDate: D('2020-01-10'), saleDate: D('2027-01-10'), houses: 2 }).total, 0);

// 건강보험 피부양자 (시행규칙 별표 1의2, 제44조①, 시행령 제41조①③)
var hd = C.healthDependent;
// 1) 부모님: 국민연금 1,800만 + 이자 800만(1천만 이하라 제외), 재산 과표 3억 → 소득 1,800만, 가능
var hd1 = hd({ rel: 'parent', me: { publicPension: 18e6, fin: 8e6 }, propBase: 3e8 });
eq('hdep fin skip', hd1.me.total, 18e6); eq('hdep fin flag', hd1.me.finSkipped, true); eq('hdep ok', hd1.ok, true); eq('hdep room', hd1.roomIncome, 2e6);
// 2) 연금 1,500만 + 이자 1,200만(1천만 넘어 전액) = 2,700만 → 소득요건 탈락
var hd2 = hd({ rel: 'parent', me: { publicPension: 15e6, fin: 12e6 }, propBase: 1e8 });
eq('hdep fin all', hd2.me.total, 27e6); eq('hdep income fail', hd2.incomeOk, false); eq('hdep fail', hd2.ok, false);
// 경계: 정확히 2천만원은 가능, 1원 넘으면 불가
eq('hdep edge ok', hd({ rel: 'parent', me: { wage: 2e7 }, propBase: 0 }).ok, true);
eq('hdep edge over', hd({ rel: 'parent', me: { wage: 20000001 }, propBase: 0 }).ok, false);
// 3) 과표 6억(5.4억 초과 9억 이하) + 연금 1,200만 → 1천만 초과라 재산요건 탈락 / 연금 900만이면 가능
var hd3 = hd({ rel: 'parent', me: { publicPension: 12e6 }, propBase: 6e8 });
eq('hdep mid over', hd3.propTier, 'midOver'); eq('hdep mid over ok', hd3.ok, false); eq('hdep mid room', hd3.roomMid, -2e6);
eq('hdep mid ok', hd({ rel: 'parent', me: { publicPension: 9e6 }, propBase: 8e8 }).ok, true);
eq('hdep high', hd({ rel: 'parent', me: {}, propBase: 9.5e8 }).propTier, 'high');
eq('hdep 9eok edge', hd({ rel: 'parent', me: { publicPension: 1e7 }, propBase: 9e8 }).ok, true);
// 4) 사업소득: 등록 없이 300만 가능, 사업자등록 있으면 1원이라도 불가, 주택임대는 등록 없어도 불가, 장애인은 등록 있어도 500만까지, 등록 없이 600만 불가
eq('hdep biz noreg', C.healthDepIncome({ business: 3e6 }).ok, true);
eq('hdep biz reg', C.healthDepIncome({ business: 1, bizReg: true }).bizWhy, 'reg');
eq('hdep biz rental', C.healthDepIncome({ business: 2e6, rental: true }).bizWhy, 'rental');
eq('hdep biz disabled', C.healthDepIncome({ business: 4e6, bizReg: true, disabled: true }).ok, true);
eq('hdep biz over', C.healthDepIncome({ business: 6e6 }).bizWhy, 'over500');
// 5) 형제자매: 40세 비장애 불가, 25세 미혼·과표 2억이면 재산 1.8억 초과로 불가, 1.5억이면 가능, 70세 기혼 불가
eq('hdep sib age', hd({ rel: 'sibling', age: 40, me: {}, propBase: 0 }).relWhy, 'age');
eq('hdep sib prop', hd({ rel: 'sibling', age: 25, me: {}, propBase: 2e8 }).propTier, 'siblingOver');
eq('hdep sib ok', hd({ rel: 'sibling', age: 25, me: { wage: 1e7 }, propBase: 1.5e8 }).ok, true);
eq('hdep sib married', hd({ rel: 'sibling', age: 70, married: true, me: {}, propBase: 0 }).relWhy, 'married');
// 6) 기혼 부모: 본인 가능해도 배우자 공적연금 2,100만이면 둘 다 불가
eq('hdep spouse', hd({ rel: 'parent', me: { publicPension: 6e6 }, spouse: { publicPension: 21e6 }, propBase: 2e8 }).incomeOk, false);
// 7) 재산세 과표 어림: 1세대1주택 공시 5억 × 44% = 2.2억 + 토지 1억 × 70% = 7천만 → 2.9억, 다주택 공시 10억 × 60% = 6억
eq('hdep base one', C.healthDepPropBase({ house: 5e8, oneHouse: true, land: 1e8 }).total, 2.9e8);
eq('hdep base multi', C.healthDepPropBase({ house: 1e9 }).total, 6e8);
// 8) 자료 연도: 2026-12-11 → 소득 2025·재산 2026 / 2027-03-01 → 소득 2025·연금 2026 / 2027-11-01 → 소득 2026·재산 2027
var y1 = C.healthDepYears(D('2026-12-11')), y2 = C.healthDepYears(D('2027-03-01')), y3 = C.healthDepYears(D('2027-11-01'));
eq('hdep y1', y1.income + '/' + y1.pension + '/' + y1.property, '2025/2025/2026');
eq('hdep y2', y2.income + '/' + y2.pension + '/' + y2.property, '2025/2026/2026');
eq('hdep y3', y3.income + '/' + y3.pension + '/' + y3.property, '2026/2026/2027');

// 금융소득종합과세 (소득세법 제14·17·56·62조, 시행령 제116조의2, 조특법 제104조의27)
var W = 1e4, fin = C.financialIncomeTax;
// 1) 이자 2,000만: 분리과세 끝 / 이자 3,000만, 다른 소득 없음: 일반 850만×6%+280만=331만 < 비교 420만 → 추가 0
eq('fin under', fin({ interest: 2000 * W }).all.over, false); eq('fin under tax', fin({ interest: 2000 * W }).all.finTax, 280 * W);
var f1 = fin({ interest: 3000 * W, deductions: 150 * W });
eq('fin gen', f1.all.general, 331 * W); eq('fin cmp', f1.all.tax, 420 * W); eq('fin noextra', f1.all.extra, 0);
// 2) 이자 5,000만 + 소득금액 6,000만 − 공제 1,000만: 과표 8,000만 1,344만+280만 = 1,624만, 다른 소득만 624만 → 추가 300만, 지방세 포함 330만
var f2 = fin({ interest: 5000 * W, other: 6000 * W, deductions: 1000 * W });
eq('fin int tax', f2.all.tax, 1624 * W); eq('fin int extra', f2.all.extra, 300 * W); eq('fin int local', f2.extraLocal, 330 * W);
// 3) 같은 조건 국내 법인 배당: 2026 가산 300만 → 1,416만+280만−300만 = 1,396만, 추가 72만 / 2027 가산 330만 → 1,423.2만+280만−330만 = 1,373.2만, 추가 49.2만
var f3 = fin({ divCorp: 5000 * W, other: 6000 * W, deductions: 1000 * W });
eq('fin div gross', f3.all.gross, 300 * W); eq('fin div tax', f3.all.tax, 1396 * W); eq('fin div extra', f3.all.extra, 72 * W);
eq('fin div 2027', fin({ year: 2027, divCorp: 5000 * W, other: 6000 * W, deductions: 1000 * W }).all.extra, 49.2 * W);
// 4) 고배당 5,000만 + 소득금액 1.5억 − 1,000만: 종합 4,580만+280만−300만 = 4,560만(금융분 1,204만), 분리 280만+3,000만×20% = 880만 → 324만 유리
var f4 = fin({ high: 5000 * W, other: 15000 * W, deductions: 1000 * W });
eq('fin high all', f4.all.finTax, 1204 * W); eq('fin high sep', f4.sep.finTax, 880 * W); eq('fin high diff', f4.diff, 324 * W); eq('fin high better', f4.better, 'sep'); eq('fin high extra', f4.sep.extra, 180 * W);
// 5) 이자 1,500만 + 고배당 1,500만, 소득금액 6,000만 − 1,000만: 종합 888만+280만−100만 = 1,068만(444만) / 분리하면 나머지 1,500만은 2천만 이하 → 420만
var f5 = fin({ interest: 1500 * W, high: 1500 * W, other: 6000 * W, deductions: 1000 * W });
eq('fin mix all', f5.all.finTax, 444 * W); eq('fin mix sep', f5.sep.finTax, 420 * W); eq('fin mix rest', f5.sep.rest.over, false);
// 6) 다른 소득 없이 고배당 5,000만: 종합은 비교세액 700만, 분리는 880만 → 신청하지 않는 쪽이 180만 유리
var f6 = fin({ high: 5000 * W, deductions: 150 * W });
eq('fin low all', f6.all.finTax, 700 * W); eq('fin low better', f6.better, 'all'); eq('fin low diff', f6.diff, -180 * W); eq('fin low extra', f6.extraLocal, 0);
// 7) 고배당 세율표 경계: 2천만 280만, 3억 5,880만, 50억 12억 3,380만, 60억 15억 3,380만
eq('fin hd 1', C.highDividendTax(2000 * W), 280 * W); eq('fin hd 2', C.highDividendTax(3e8), 5880 * W); eq('fin hd 3', C.highDividendTax(5e9), 123380 * W); eq('fin hd 4', C.highDividendTax(6e9), 153380 * W);
// 8) 합산 순서: 이자 1,000만 + 펀드 500만 + 법인 배당 1,000만 → 초과 500만이 모두 법인 배당 → 가산 50만 / 이자만, 다른 소득 없음: 8,120만까지 추가 세금 0
eq('fin order', fin({ interest: 1000 * W, divOther: 500 * W, divCorp: 1000 * W }).all.gross, 50 * W);
eq('fin edge 0', fin({ interest: 8120 * W, deductions: 150 * W }).all.extra, 0); eq('fin edge 1', fin({ interest: 8220 * W, deductions: 150 * W }).all.extra, 10 * W);

// 지역가입자 건강보험료: 기대값은 국민건강보험공단 '지역보험료 모의계산'(2026년 기준, 2026-12-13 실행) 결과
// 손 계산 예: 사업 3,000만·과표 3억 → 250만 × 7.19% = 179,750 / 2억 = 24등급 586점 × 211.5 = 123,939 → 303,689 → 303,680, × 13.14% = 39,903 → 39,900
var rh = function (o, at) { ['business', 'pension', 'wage', 'propBase', 'deposit', 'rent', 'loan', 'fin'].forEach(function (k) { if (o[k]) o[k] *= W; }); if (at) o.at = D(at); return C.regionalHealth(o); };
[ // [이름, 입력(만원), 점수, 건강보험료, 장기요양, 합계]
  ['base', { business: 3000, propBase: 30000 }, 586, 303680, 39900, 343580],
  ['336', { business: 336 }, 0, 20160, 2640, 22800],
  ['337', { business: 337 }, 0, 20190, 2650, 22840],
  ['pension', { pension: 2400, propBase: 22000 }, 490, 175530, 23060, 198590],
  ['low pension', { pension: 600, propBase: 15000 }, 268, 76840, 10090, 86930],
  ['wage', { wage: 3000, business: 500 }, 0, 119830, 15740, 135570],
  ['jeonse 2eok', { noHouse: true, deposit: 20000 }, 0, 20160, 2640, 22800],
  ['rent', { noHouse: true, deposit: 50000, rent: 100 }, 320, 87840, 11540, 99380],
  ['house loan', { business: 3000, propBase: 22000, loan: 5000 }, 439, 272590, 35810, 308400],
  ['house loan 1eok', { business: 3000, propBase: 22000, loan: 10000 }, 365, 256940, 33760, 290700],
  ['house loan cap', { propBase: 24000, loan: 30000 }, 412, 107290, 14090, 121380],
  ['jeonse loan', { business: 2000, noHouse: true, deposit: 50000, loan: 10000 }, 122, 145630, 19130, 164760],
  ['farm', { business: 400, propBase: 20000, farm: true }, 439, 116810, 11970, 103090],
  ['max', { business: 90000, propBase: 100000 }, 1001, 4591740, 603350, 5195090],
  ['grade1', { propBase: 10450 }, 22, 24810, 3260, 28070],
  ['grade2', { propBase: 10451 }, 44, 29460, 3870, 33330],
  ['1eok', { pension: 2400, propBase: 10000 }, 0, 71900, 9440, 81340],
  ['land + jeonse', { noHouse: true, propBase: 15000, deposit: 50000 }, 586, 144090, 18930, 163020],
  ['2eok', { propBase: 20000 }, 439, 113000, 14840, 127840],
  ['mixed low', { business: 100, pension: 300, propBase: 30000 }, 586, 144090, 18930, 163020],
].forEach(function (c) {
  var r = rh(c[1]);
  eq('region pt ' + c[0], r.points, c[2]); eq('region health ' + c[0], r.health, c[3]); eq('region ltc ' + c[0], r.ltc, c[4]); eq('region total ' + c[0], r.total, c[5]);
});
eq('region loan 5460', rh({ propBase: 22000, loan: 5460 }).points, 439); eq('region loan 5580', rh({ propBase: 22000, loan: 5580 }).points, 412);
eq('region loan 575', rh({ propBase: 12500, loan: 575 }).points, 146); eq('region loan 590', rh({ propBase: 12500, loan: 590 }).points, 122);
eq('region loan over', rh({ propBase: 27000, loan: 10000 }).loanWhy, 'base'); eq('region loan jeonse full', rh({ noHouse: true, deposit: 50000, loan: 60000 }).points, 0);
// 임의계속보험료: 공단 '임의계속보험료 모의계산' 결과 (보수월액 300만 → 107,850 + 14,170)
var k1 = rh({ lastPay: 3000000 }).keep; eq('keep base', k1.base, 107850); eq('keep ltc', k1.baseLtc, 14170); eq('keep total', k1.total, 122020);
var k2 = rh({ lastPay: 3000000, business: 3000 }).keep; eq('keep extra', k2.extra, 59910); eq('keep2 total', k2.total, 189800);
var k3 = rh({ lastPay: 3333333, business: 1000, pension: 3000 }).keep; eq('keep3 extra', k3.extra, 74890); eq('keep3 total', k3.total, 220300);
eq('keep low', rh({ lastPay: 500000 }).keep.total, 20330);
// 금융소득 1,000만 이하 제외 / 1원 초과면 전액, 2027년 장기요양(예정) 13.90%, 등급표 60개·오름차순
eq('region fin skip', rh({ fin: 1000 }).counted, 0); eq('region fin all', rh({ fin: 1200 }).counted, 12000000);
eq('region 2027 ltc', rh({ business: 3000, propBase: 30000 }, '2027-01-01').ltc, 42210); eq('region 2027 pend', rh({}, '2027-01-01').ltcPending, true);
eq('region grades', C.REGION.grades.length, 60);
eq('region grades asc', C.REGION.grades.every(function (g, i, a) { return !i || (g[0] > a[i - 1][0] && g[1] > a[i - 1][1]); }), true);

// 스트레스 DSR: 한도는 월별 상환표를 이분법으로 돌려 따로 구한 값과 비교 (금융위 2026-12-10 표1·표2)
function ds(o) { return C.dsrLimit(Object.assign({ income: 6e7, region: 'metro', ratePct: 4.5, years: 30, type: 'variable' }, o)); }
eq('dsr capital variable', ds({}).max, 286035254.64, 1); eq('dsr no stress', ds({}).noStress, 394722318.02, 1);
eq('dsr local variable', ds({ region: 'local' }).max, 362185184.97, 1);
eq('dsr capital mixed5', ds({ type: 'mixed', fixedYears: 5 }).max, 303674399.84, 1);
eq('dsr capital periodic5', ds({ type: 'periodic', fixedYears: 5 }).max, 344589684.12, 1);
var dc = ds({ type: 'periodic', fixedYears: 5, credit: 3e7, creditRate: 6 }); eq('dsr credit year', dc.creditYear, 7800000); eq('dsr credit max', dc.max, 232598036.78, 1);
eq('dsr nonbank local 40y', ds({ income: 1e8, sector: 'nonbank', region: 'local', years: 40, type: 'periodic', fixedYears: 5 }).max, 897742319.58, 1);
// 더하는 금리: 구간 경계(9·15·21년 ÷ 30년 = 30·50·70%), 5년 미만은 변동과 같음
[['reg', 'variable', 0, 3], ['reg', 'mixed', 3, 3], ['reg', 'mixed', 5, 2.4], ['reg', 'mixed', 9, 1.8], ['reg', 'mixed', 15, 1.2], ['reg', 'mixed', 21, 0],
  ['metro', 'periodic', 5, 1.2], ['metro', 'periodic', 9, 0.9], ['metro', 'periodic', 15, 0.6], ['metro', 'fixed', 0, 0],
  ['local', 'variable', 0, 0.75], ['local', 'mixed', 5, 0.45], ['local', 'mixed', 9, 0.3], ['local', 'mixed', 15, 0.15], ['local', 'mixed', 21, 0],
  ['local', 'periodic', 5, 0.225], ['local', 'periodic', 9, 0.15], ['local', 'periodic', 15, 0.075]].forEach(function (c) {
  eq('dsr stress ' + c.join(' '), C.dsrStress(c[0], c[1], c[2], 30).add, c[3], 1e-9);
});
eq('dsr stress 5/10', C.dsrStress('reg', 'mixed', 5, 10).add, 1.2, 1e-9);
// 분할상환 신용대출은 5~10년으로 나눔, 기존 원리금이 한도를 넘으면 0원
eq('dsr credit 3y', C.dsrCredit(3e7, 0, 3), 6e6); eq('dsr credit 7y', C.dsrCredit(3.5e7, 0, 7), 5e6); eq('dsr credit 12y', C.dsrCredit(3e7, 0, 12), 3e6);
eq('dsr full', ds({ otherYear: 2.5e7 }).final, 0);
// LTV·집값별 한도: 15억 이하 6억, 15억 초과 4억, 25억 초과 2억, 생애최초 70%(수도권)·80%+6억(지방)
eq('dsr reg ltv', ds({ region: 'reg', price: 6e8 }).final, 2.4e8); eq('dsr reg ltv by', ds({ region: 'reg', price: 6e8 }).by, 'ltv');
eq('dsr reg first by', ds({ region: 'reg', price: 6e8, first: true }).by, 'dsr');
eq('dsr cap 15', ds({ income: 3e8, price: 15e8 }).final, 6e8); eq('dsr cap 15+', ds({ income: 3e8, price: 15e8 + 1 }).final, 4e8);
eq('dsr cap 25', ds({ income: 3e8, price: 25e8 }).final, 4e8); eq('dsr cap 25+', ds({ income: 3e8, price: 25e8 + 1 }).final, 2e8);
eq('dsr local no cap', ds({ income: 3e8, region: 'local', price: 10e8 }).final, 7e8);
eq('dsr local first', ds({ income: 3e8, region: 'local', price: 10e8, first: true }).final, 6e8);
// 한도만큼 빌리면 DSR이 딱 40%
eq('dsr roundtrip', ds({ want: ds({ credit: 2e7, creditRate: 5 }).max, credit: 2e7, creditRate: 5 }).wantDsr, 0.4, 1e-9);

// 상속세 (손 계산, 상증법 제13·14·18~26·28·69조, 시행령 제9조)
var ih = C.inheritanceTax;
// 배우자 + 자녀 2, 10억(예금 2억): 장례 500만, 배우자 법정분 3/7 = 4.29억 → 최소 5억, 일괄 5억, 금융 4천만 → 과세가액 9.95억 전부 공제
var i1 = ih({ estate: 1e9, fin: 2e8, spouse: true, children: 2 });
eq('ih1 taxable', i1.taxable, 995000000); eq('ih1 spouse', i1.spouseDed, 5e8); eq('ih1 fin', i1.finDed, 4e7); eq('ih1 pay', i1.payable, 0);
// 자녀 2, 10억, 채무 1억, 장례 800만: 과세가액 8.92억 − 일괄 5억 = 3.92억 → 6,840만 − 3% 205.2만
var i2 = ih({ estate: 1e9, debts: 1e8, funeral: 8e6, children: 2 });
eq('ih2 base', i2.base, 392000000); eq('ih2 calc', i2.calc, 68400000); eq('ih2 pay', i2.payable, 66348000);
// 배우자 + 자녀 1, 40억을 배우자가 모두 받음: 한도 40억 × 3/5 = 24억, 과세표준 39.95 − 29 = 10.95억 → 2.78억 − 3%
var i3 = ih({ estate: 4e9, spouse: true, spouseActual: 4e9, children: 1 });
eq('ih3 spouse', i3.spouseDed, 2.4e9); eq('ih3 base', i3.base, 1095000000); eq('ih3 calc', i3.calc, 278000000); eq('ih3 pay', i3.payable, 269660000);
// 미성년 자녀 1명(10세), 7억, 금융 1,500만: 인적 2억+5천+9천 < 일괄 5억, 금융 전액 → 과세표준 1.8억 → 2,600만 − 78만
var i4 = ih({ estate: 7e8, fin: 1.5e7, children: 1, minorAges: [10] });
eq('ih4 minor', i4.minorDed, 9e7); eq('ih4 base', i4.base, 1.8e8); eq('ih4 pay', i4.payable, 25220000);
// 자녀 4명 중 2명 5세: 2억 + 2억 + 1.4억×2 = 6.8억 > 5억. 신고하면 6.8억, 무신고면 5억·신고공제 없음
var i5 = ih({ estate: 1e9, children: 4, minorAges: [5, 5] });
eq('ih5 personal', i5.personal, 6.8e8); eq('ih5 pay', i5.payable, 51410000);
var i5n = ih({ estate: 1e9, children: 4, minorAges: [5, 5], filed: false });
eq('ih5n personal', i5n.personal, 5e8); eq('ih5n pay', i5n.payable, 89000000);
// 사전증여 3억(공제 5천, 증여세 4천만) + 8억: 과세가액 10.95억, 공제 한도 8.45억(일괄 5억은 그 안), 과세표준 5.95억 → 1.185억, 증여세액공제 4천만, 3%
var i6 = ih({ estate: 8e8, children: 1, priorHeirs: 3e8, priorGiftDed: 5e7, priorGiftTax: 4e7 });
eq('ih6 taxable', i6.taxable, 1095000000); eq('ih6 limit', i6.dedLimit, 845000000); eq('ih6 calc', i6.calc, 118500000); eq('ih6 credit', i6.giftCredit, 4e7); eq('ih6 pay', i6.payable, 76145000);
// 공제 한도(제24조)가 걸리는 경우: 2억 + 사전증여 6억(공제 5천) → 한도 2.45억, 과세표준 5.5억
var i7 = ih({ estate: 2e8, children: 1, priorHeirs: 6e8, priorGiftDed: 5e7, priorGiftTax: 1.05e8 });
eq('ih7 ded', i7.deduction, 245000000); eq('ih7 calc', i7.calc, 105000000); eq('ih7 pay', i7.payable, 0); eq('ih7 capped', i7.capped, true);
// 배우자 단독 상속(자녀·부모 없음): 일괄공제 없이 기초 2억 + 배우자공제
var i8 = ih({ estate: 1.2e9, spouse: true });
eq('ih8 personal', i8.personal, 2e8); eq('ih8 spouse', i8.spouseDed, 1.2e9); eq('ih8 pay', i8.payable, 0);
// 금융재산 공제: 1억 → 2천만(20%가 2천만), 15억 → 2억 한도
eq('ih fin 1e8', ih({ estate: 1e8, fin: 1e8, children: 1 }).finDed, 2e7); eq('ih fin cap', ih({ estate: 2e9, fin: 1.5e9, children: 1 }).finDed, 2e8);
// 장례비: 200만 → 500만, 1,500만 → 1천만, 봉안 700만 → 500만
eq('ih funeral', ih({ estate: 1e9, funeral: 2e6 }).funeralDed, 5e6); eq('ih funeral2', ih({ estate: 1e9, funeral: 1.5e7, columbarium: 7e6 }).funeralDed, 1.5e7);
// 신고기한: 2026-12-15 사망 → 2027-06-30, 외국 주소 → 2027-09-30
eq('ih deadline', C.fmtDate(C.inheritDeadline(D('2026-12-15'))), C.fmtDate(D('2027-06-30')));
eq('ih deadline abroad', C.fmtDate(C.inheritDeadline(D('2026-12-15'), true)), C.fmtDate(D('2027-09-30')));

// 근로·자녀장려금 (조특법 제100조의5①·제100조의29① 산정식, 손 계산)
var et = C.eitc;
eq('eitc single flat', et({ me: { wage: 6e6 }, assets: 1e8 }).eitc, 1650000);
eq('eitc single up', et({ me: { wage: 3e6 } }).eitc, 1237500);
// 165만 − 600만 × 165/1300 = 888,461.5
eq('eitc single down', et({ me: { wage: 1.5e7 } }).eitc, 888461);
eq('eitc single type', et({ me: { wage: 1.5e7 } }).type, 'single');
// 홑벌이(배우자 소득 없음, 자녀 2): 285만 − 600만 × 285/1800 = 190만, 자녀 2 × 100만
var e4 = et({ me: { wage: 2e7 }, married: true, spouse: {}, kids: 2 });
eq('eitc one type', e4.type, 'one'); eq('eitc one', e4.eitc, 1900000); eq('ctc one', e4.ctc, 2000000); eq('eitc sum', e4.sum, 3900000);
// 맞벌이 2,000만 + 1,000만, 자녀 1, 재산 2억(50%): (330만 − 1300만 × 330/2700) × 0.5 = 855,555, 자녀 (100만 − 500만 × 50/4500) × 0.5 = 472,222
var e5 = et({ me: { wage: 2e7 }, married: true, spouse: { wage: 1e7 }, kids: 1, assets: 2e8 });
eq('eitc two type', e5.type, 'two'); eq('eitc two half', e5.eitc, 855555); eq('ctc two half', e5.ctc, 472222);
// 기한 후 95%: 2,150만 → (165만 − 1250만 × 165/1300) × 0.95 = 60,288
eq('eitc late', et({ me: { wage: 2.15e7 }, late: true }).eitc, 60288);
// 최소 지급: 점감 2,180만 → 25,385 → 3만원, 2,190만 → 12,692 → 없음, 점증 20만 → 82,500 → 10만원, 3만 → 12,375 → 없음
eq('eitc min down', et({ me: { wage: 2.18e7 } }).eitc, 30000);
eq('eitc none down', et({ me: { wage: 2.19e7 } }).eitc, 0);
eq('eitc min up', et({ me: { wage: 2e5 } }).eitc, 100000);
eq('eitc none up', et({ me: { wage: 3e4 } }).eitc, 0);
// 총소득 기준: 단독 2,000만 + 이자 300만 = 2,300만 → 대상 아님
eq('eitc income over', et({ me: { wage: 2e7 }, other: 3e6 }).eitcWhy, 'income');
// 소매업 매출 8,000만 × 25% = 2,000만 → 165만 − 1100만 × 165/1300 = 253,846
eq('eitc retail', et({ me: { biz: 8e7, bizType: 'retail' } }).eitc, 253846);
eq('eitc person rate', C.eitcEarned({ biz: 1e7, bizType: 'person' }), 9e6);
// 재산 2.4억 이상 → 둘 다 없음
var e10 = et({ me: { wage: 1e7 }, kids: 1, assets: 2.4e8 });
eq('eitc asset', e10.eitcWhy, 'asset'); eq('ctc asset', e10.ctc, 0);
// 자녀세액공제 25만원 받음: 100만 − 25만 = 75만, 한 부모 자녀 1명은 홑벌이
var e11 = et({ me: { wage: 2e7 }, kids: 1, childCredit: 250000 });
eq('ctc credit', e11.ctc, 750000); eq('single parent type', e11.type, 'one');
// 맞벌이 기준 300만: 배우자 299만이면 홑벌이, 300만이면 맞벌이
eq('earner 299', et({ me: { wage: 2e7 }, married: true, spouse: { wage: 2.99e6 } }).type, 'one');
eq('earner 300', et({ me: { wage: 2e7 }, married: true, spouse: { wage: 3e6 } }).type, 'two');
// 월평균 500만원 이상 상용근로자: 근로장려금 제외, 자녀장려금은 가능
var e12 = et({ me: { wage: 1.5e7 }, kids: 1, highEarner: true });
eq('eitc high', e12.eitc, 0); eq('ctc high ok', e12.ctc > 0, true);
// 자녀장려금 7천만원 직전: 홑벌이 6,999만 → 100만 − 4899만 × 50/4900 = 500,102
eq('ctc near limit', et({ me: { wage: 6.999e7 }, kids: 1 }).ctc, 500102);
eq('ctc over limit', et({ me: { wage: 7e7 }, kids: 1 }).ctcWhy, 'income');


// 국민연금 조기·연기: 출생연도별 수급 개시 연령 (부칙 제8조)
eq('np age 1952', C.pensionStartAge(1952), 60); eq('np age 1957', C.pensionStartAge(1957), 62);
eq('np age 1965', C.pensionStartAge(1965), 64); eq('np age 1969', C.pensionStartAge(1969), 65); eq('np age 1990', C.pensionStartAge(1990), 65);
// 비율: 조기 1년 94%, 5년 70% (제63조②), 연기 1년 107.2%, 5년 136% (제62조②), 61개월은 60개월로 제한
eq('np rate -12', C.pensionTimingRate(-12), 0.94, 1e-9); eq('np rate -60', C.pensionTimingRate(-60), 0.70, 1e-9);
eq('np rate +12', C.pensionTimingRate(12), 1.072, 1e-9); eq('np rate +61', C.pensionTimingRate(61), 1.36, 1e-9);
// 소득활동 감액 (제63조의2, A값 3,193,511원): 초과 2,806,489 → 15만 + 806,489 × 15% = 270,973
eq('np cut 600', C.pensionWorkCut(1e6, 6e6), 270973); eq('np cut 500', C.pensionWorkCut(1e6, 5e6), 0);
// 초과 3,806,489 → 30만 + 806,489 × 20% = 461,297 / 초과 4,806,489 → 701,622 이지만 연금 1/2(50만) 한도
eq('np cut 700', C.pensionWorkCut(1e6, 7e6), 461297); eq('np cut cap', C.pensionWorkCut(1e6, 8e6), 500000);
// 1970년생, 정상 월 100만원, 85세까지: 정상 2.4억, 5년 조기 70만 × 300 = 2.1억, 5년 연기 136만 × 180 = 2.448억
var np = C.pensionTiming({ birthYear: 1970, monthly: 1e6, lifeAge: 85 });
eq('np normal total', np.normal.total, 2.4e8); eq('np early5 total', np.plans[0].total, 2.1e8);
eq('np defer5 total', np.plans[10].total, 2.448e8); eq('np defer5 monthly', np.plans[10].monthly, 1360000);
// 손익분기: 5년 조기는 60 + 200개월 = 76세 8개월, 5년 연기는 70세 + 167개월 = 83세 11개월
eq('np early5 be', np.plans[0].breakEven, 76 + 8 / 12, 1e-9); eq('np defer5 be', np.plans[10].breakEven, 83 + 11 / 12, 1e-9);
// 1년 조기: 64세 시작 94만, 정상 대비 손익분기 65 − 1 + 16.67 = 80세 8개월
eq('np early1 be', np.plans[4].breakEven, 80 + 8 / 12, 1e-9);
// 일부 연기 50%·5년: 연기 중 50만, 70세부터 50만 + 50만 × 1.36 = 118만
var npp = C.pensionTiming({ birthYear: 1970, monthly: 1e6, lifeAge: 85, partial: 0.5 });
eq('np partial during', npp.plans[10].during, 500000); eq('np partial after', npp.plans[10].monthly, 1180000);
eq('np partial total', npp.plans[10].total, 5e5 * 60 + 1.18e6 * 180);
// 월 소득 600만원이 67세까지: 정상 수령 65~67세 24개월 × 270,973 감액 → 2.4억 − 6,503,352
var npw = C.pensionTiming({ birthYear: 1970, monthly: 1e6, lifeAge: 85, income: 6e6, workUntil: 67 });
eq('np work total', npw.normal.total, 2.4e8 - 24 * 270973); eq('np work months', npw.normal.cutMonths, 24);
// 같은 조건 5년 연기: 70세 전에는 받는 돈이 없어 감액도 없음 → 2.448억 그대로
eq('np work defer', npw.plans[10].total, 2.448e8);
// 소득이 A값 초과로 63세까지 이어지면 60~62세 조기 수령 불가, 64세(1년 조기)는 가능
var npe = C.pensionTiming({ birthYear: 1970, monthly: 1e6, lifeAge: 85, income: 4e6, workUntil: 63 });
eq('np early blocked', npe.plans[0].available, false); eq('np early ok', npe.plans[4].available, true);

// 일용근로자 소득세: 국세청 예시(일당 20만원, 5일 한 번에 지급 → 소득세 6,750원, 지방소득세 670원)
var dw = C.dailyWorkerTax;
eq('daily 1day tax', dw({ daily: 200000 }).tax, 1350); eq('daily 1day local', dw({ daily: 200000 }).local, 130);
eq('daily 5day lump tax', dw({ daily: 200000, days: 5 }).tax, 6750); eq('daily 5day lump local', dw({ daily: 200000, days: 5 }).local, 670);
// 하루씩 따로 받으면 지방소득세는 날마다 10원 미만 버림 → 130 × 5
eq('daily 5day perDay local', dw({ daily: 200000, days: 5, perDay: true }).local, 650);
// 일당 187,000원: 하루 999원 → 1천원 미만이라 0원, 5일 한 번에 받으면 4,995 → 4,990원 / 지방 490원
eq('daily 187k small', dw({ daily: 187000 }).tax, 0); eq('daily 187k flag', dw({ daily: 187000 }).smallExempt, true);
eq('daily 187k lump', dw({ daily: 187000, days: 5 }).tax, 4990); eq('daily 187k lump local', dw({ daily: 187000, days: 5 }).local, 490);
eq('daily 15만 이하', dw({ daily: 150000, days: 3 }).tax, 0);
eq('daily threshold', dw({ daily: 1 }).threshold, 187038); eq('daily 187037', dw({ daily: 187037 }).tax, 0); eq('daily 187038', dw({ daily: 187038 }).tax, 1000);
// 고용보험 0.9%: 20만원 → 1,800원, 실수령 200,000 − 1,350 − 130 − 1,800
eq('daily ins', dw({ daily: 200000, employIns: true }).ins, 1800); eq('daily take', dw({ daily: 200000, employIns: true }).take, 196720);

// 출산전후휴가 급여 (고시 제2026-78호: 90일 660만, 미숙아 100일 7,333,330, 다태아 120일 880만, 배우자 20일 1,684,210)
var ml = C.maternityLeave;
// 우선지원 대상기업, 월 300만원: 최초 60일 600만 중 정부 440만·회사 160만, 마지막 30일 정부 220만 (300만 중 80만은 못 받음)
var m1 = ml({ wage: 3000000, type: 'single', priority: true, start: D('2026-12-21') });
eq('mat p gov60', m1.govFirst, 4400000); eq('mat p emp60', m1.empFirst, 1600000); eq('mat p gov30', m1.govRest, 2200000);
eq('mat p govTotal', m1.govTotal, 6600000); eq('mat p total', m1.totalPay, 8200000); eq('mat p short', m1.shortfall, 800000);
eq('mat p end', C.fmtDate(m1.end), '2027년 3월 20일 (토)'); eq('mat p apply', C.fmtDate(m1.applyFrom), '2027년 1월 21일 (목)');
eq('mat p capMonthly', m1.capMonthly, 2200000);
// 대규모기업, 월 200만원(시급 9,569원 < 10,320원): 최초 60일 회사 400만, 마지막 30일 하한 10,320 × 209 = 2,156,880원
var m2 = ml({ wage: 2000000, type: 'single', priority: false, start: D('2026-06-01') });
eq('mat big emp60', m2.empFirst, 4000000); eq('mat big floored', m2.floored, true); eq('mat big gov30', m2.govRest, 2156880);
eq('mat big apply', C.fmtDate(m2.applyFrom), '2026년 8월 31일 (월)');
// 다태아·우선지원, 월 400만원: 75일 1,000만 중 정부 550만·회사 450만, 45일 600만 중 정부 330만
var m3 = ml({ wage: 4000000, type: 'multi', priority: true, start: D('2026-12-01') });
eq('mat multi gov75', m3.govFirst, 5500000); eq('mat multi emp75', m3.empFirst, 4500000); eq('mat multi gov45', m3.govRest, 3300000);
eq('mat multi govTotal', m3.govTotal, 8800000);
// 미숙아·대규모기업, 월 500만원: 60일 회사 1,000만, 40일 정부 상한 7,333,330 × 40/100 = 2,933,332원
var m4 = ml({ wage: 5000000, type: 'preterm', priority: false, start: D('2026-12-01') });
eq('mat preterm emp60', m4.empFirst, 10000000); eq('mat preterm gov40', m4.govRest, 2933332); eq('mat preterm days', m4.total, 100);
// 2027년 시작: 상한 고시 전 → 2026 상한으로 계산, 하한은 2027 최저시급 10,700원
var m5 = ml({ wage: 2000000, type: 'single', priority: false, start: D('2027-01-05') });
eq('mat 2027 pending', m5.capPending, true); eq('mat 2027 gov30', m5.govRest, 2200000); eq('mat 2027 mw', m5.minWage, 10700);
// 배우자 출산전후휴가: 월 300만원 → 일 114,832원 × 20일 = 2,296,640원, 정부 1,684,210원, 회사 612,430원
var sl = C.spouseLeave;
var s1 = sl({ wage: 3000000, days: 20, priority: true, start: D('2026-12-21') });
eq('spouse daily', s1.daily, 114832); eq('spouse gov', s1.gov, 1684210); eq('spouse emp', s1.employer, 612430);
eq('spouse big', sl({ wage: 3000000, days: 20, priority: false, start: D('2026-12-21') }).employer, 2296640);
// 월 209만원(시급 1만원 < 10,320원) 10일: 하한 82,560 × 10 = 825,600원 < 상한 842,105원 → 정부 825,600, 회사 0
var s2 = sl({ wage: 2090000, days: 10, priority: true, start: D('2026-12-21') });
eq('spouse floor gov', s2.gov, 825600); eq('spouse floor cap', s2.cap, 842105); eq('spouse floor emp', s2.employer, 0);

if (typeof window.extraTests === 'function') window.extraTests(eq, C, D);
log((fails ? 'FAILED ' : 'OK ') + (total - fails) + '/' + total);
if (fails) { if (isNode) process.exit(1); else throw new Error('tests failed'); }
