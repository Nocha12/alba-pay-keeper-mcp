// 기대값은 손 계산과 고용노동부 고시 수치에서 가져온다(코드와 같은 식으로 다시 계산하지 않는다).
import test from 'node:test';
import assert from 'node:assert/strict';
import { weeklyHolidayPay, checkMinimumWage, severancePay, payNotice } from '../src/pay.js';

test('주 20시간·시급 10,700원이면 주휴수당은 42,800원', () => {
  const r = weeklyHolidayPay({ weeklyHours: 20, hourlyWage: 10700 });
  assert.equal(r.eligible, true);
  assert.equal(r.paidHours, 4);
  assert.equal(r.amount, 42800);
});
test('주 14시간이면 주휴수당 대상이 아니다', () => {
  const r = weeklyHolidayPay({ weeklyHours: 14, hourlyWage: 10700 });
  assert.equal(r.eligible, false);
  assert.equal(r.amount, 0);
});
test('주 48시간이어도 주휴는 8시간분(85,600원)까지', () => {
  assert.equal(weeklyHolidayPay({ weeklyHours: 48, hourlyWage: 10700 }).amount, 85600);
});
test('주휴수당: 시간·시급이 숫자가 아니면 오류', () => {
  assert.throws(() => weeklyHolidayPay({ weeklyHours: -1, hourlyWage: 10700 }), /weeklyHours/);
  assert.throws(() => weeklyHolidayPay({ weeklyHours: 20, hourlyWage: 'x' }), /hourlyWage/);
});

test('2027년 시급 10,500원은 최저임금에 시간당 200원 모자란다', () => {
  const r = checkMinimumWage({ year: 2027, hourlyWage: 10500 });
  assert.equal(r.minimumHourly, 10700);
  assert.equal(r.ok, false);
  assert.equal(r.shortPerHour, 200);
});
test('같은 10,500원이 2026년에는 최저임금 이상이다', () => {
  const r = checkMinimumWage({ year: 2026, hourlyWage: 10500 });
  assert.equal(r.minimumHourly, 10320);
  assert.equal(r.ok, true);
  assert.equal(r.shortPerHour, 0);
});
test('주 40시간 월급제의 2027년 최저 월급은 고시 월 환산액 2,236,300원', () => {
  const r = checkMinimumWage({ year: 2027, monthlyWage: 2200000, weeklyHours: 40 });
  assert.equal(r.monthlyHours, 209);
  assert.equal(r.minimumMonthly, 2236300);
  assert.equal(r.ok, false);
  assert.equal(r.shortPerMonth, 36300);
});
test('2026년 주 40시간 최저 월급은 고시 월 환산액 2,156,880원', () => {
  const r = checkMinimumWage({ year: 2026, monthlyWage: 2156880, weeklyHours: 40 });
  assert.equal(r.minimumMonthly, 2156880);
  assert.equal(r.ok, true);
});
test('수습 감액(1년 이상 계약·3개월 이내)이면 2027년 기준은 9,630원', () => {
  const r = checkMinimumWage({ year: 2027, hourlyWage: 9700, probation: true });
  assert.equal(r.minimumHourly, 9630);
  assert.equal(r.ok, true);
});
test('단순노무 직종은 수습이어도 감액하지 않는다', () => {
  const r = checkMinimumWage({ year: 2027, hourlyWage: 9700, probation: true, simpleLabor: true });
  assert.equal(r.minimumHourly, 10700);
  assert.equal(r.ok, false);
});
test('고시가 없는 연도는 오류', () => {
  assert.throws(() => checkMinimumWage({ year: 2030, hourlyWage: 12000 }), /year/);
});

test('2년 근무·최근 3개월 임금 660만 원이면 퇴직금은 4,304,348원', () => {
  // 2025-01-01 입사, 2027-01-01 퇴직(마지막 근무 다음 날): 재직 730일. 직전 3개월(10/1~12/31)은 92일.
  // 6,600,000 / 92 = 71,739.13…원(1일 평균임금) × 30 × 730/365 = 4,304,347.8… → 원 미만 올림(덜 주지 않게)
  const r = severancePay({ startDate: '2025-01-01', endDate: '2027-01-01', last3MonthsWages: 6600000, weeklyHours: 40 });
  assert.equal(r.eligible, true);
  assert.equal(r.serviceDays, 730);
  assert.equal(r.periodDays, 92);
  assert.equal(r.amount, 4304348);
});
test('1년이 안 되면 퇴직금 대상이 아니다', () => {
  const r = severancePay({ startDate: '2026-03-01', endDate: '2026-12-01', last3MonthsWages: 3000000, weeklyHours: 20 });
  assert.equal(r.eligible, false);
  assert.equal(r.amount, 0);
});
test('주 15시간 미만이면 1년이 넘어도 대상이 아니다', () => {
  const r = severancePay({ startDate: '2025-01-01', endDate: '2027-01-01', last3MonthsWages: 1500000, weeklyHours: 12 });
  assert.equal(r.eligible, false);
});
test('퇴직일이 입사일보다 앞서면 오류', () => {
  assert.throws(() => severancePay({ startDate: '2027-01-01', endDate: '2026-01-01', last3MonthsWages: 1, weeklyHours: 40 }), /endDate/);
});

test('안내문에는 주급·주휴수당·합계가 원 단위로 들어간다', () => {
  // 주 20시간 × 10,700원 = 214,000원, 주휴 42,800원, 합계 256,800원
  const t = payNotice({ name: '김알바', year: 2027, weeklyHours: 20, hourlyWage: 10700 });
  assert.match(t, /김알바/);
  assert.match(t, /214,000원/);
  assert.match(t, /42,800원/);
  assert.match(t, /256,800원/);
  assert.equal(t, payNotice({ name: '김알바', year: 2027, weeklyHours: 20, hourlyWage: 10700 }));
});
test('안내문은 최저임금에 못 미치면 그 사실을 적는다', () => {
  const t = payNotice({ name: '김알바', year: 2027, weeklyHours: 20, hourlyWage: 10500 });
  assert.match(t, /최저임금.*10,700원/);
  assert.match(t, /200원/);
});
test('퇴직일이 5월 31일이면 직전 3개월은 3월 1일부터 91일이다(고용노동부 퇴직금 계산기와 같다)', () => {
  // 고용노동부 계산기(11/28 실제 입력): 3/1~3/31(31) + 4/1~4/30(30) + 5/1~5/30(30) = 91일, 퇴직금 2,742,135원.
  // 2월 28일부터 92일로 잡으면 2,712,329원으로 29,806원 덜 준다.
  const r = severancePay({ startDate: '2025-01-10', endDate: '2026-05-31', last3MonthsWages: 6000000, weeklyHours: 40 });
  assert.equal(r.serviceDays, 506);
  assert.equal(r.periodDays, 91);
  assert.equal(r.amount, 2742135);
});
// ── 11/28 보완: 경계 사례. 기대값은 손 계산·법 조문·고용노동부 계산기 안내에서 가져온다.
test('주 15시간 정각은 주휴수당 대상이다(3시간분 32,100원)', () => {
  // 15 ÷ 40 × 8 = 3시간, 3 × 10,700 = 32,100
  const r = weeklyHolidayPay({ weeklyHours: 15, hourlyWage: 10700 });
  assert.equal(r.eligible, true);
  assert.equal(r.paidHours, 3);
  assert.equal(r.amount, 32100);
  assert.equal(weeklyHolidayPay({ weeklyHours: 14.9, hourlyWage: 10700 }).eligible, false);
});
test('그 주에 결근이 있으면(개근 아님) 주 15시간 이상이어도 주휴수당이 없다', () => {
  const r = weeklyHolidayPay({ weeklyHours: 20, hourlyWage: 10700, perfectAttendance: false });
  assert.equal(r.eligible, false);
  assert.equal(r.amount, 0);
  assert.match(r.reason, /결근/);
});
test('퇴직금: 연간 상여금과 연차수당은 3/12만큼 3개월 임금에 더한다(4,760,870원)', () => {
  // 고용노동부 퇴직금 계산기와 같은 방식. 6,600,000 + 2,400,000×3/12 + 400,000×3/12 = 7,300,000
  // 7,300,000 ÷ 92 = 79,347.826…원 × 30 × 730/365 = 4,760,869.56… → 원 미만 올림
  const r = severancePay({ startDate: '2025-01-01', endDate: '2027-01-01', last3MonthsWages: 6600000,
    weeklyHours: 40, annualBonus: 2400000, annualLeavePay: 400000 });
  assert.equal(r.wageBase, 7300000);
  assert.equal(r.amount, 4760870);
});
test('주휴수당 원 미만은 올린다(주 16시간·시급 10,321원 → 33,028원)', () => {
  // 16 ÷ 40 × 8 = 3.2시간, 3.2 × 10,321 = 33,027.2
  assert.equal(weeklyHolidayPay({ weeklyHours: 16, hourlyWage: 10321 }).amount, 33028);
});
test('퇴직금: 평균임금이 통상임금보다 낮으면 통상임금으로 계산한다(최저임금 전일제 1년 → 2,476,800원)', () => {
  // 2026년 최저임금 월급 2,156,880원 × 3 = 6,470,640원 ÷ 92일 = 70,333.04원(1일 평균임금)
  // 1일 통상임금 = 10,320원 × 8시간 = 82,560원 > 평균임금 → 82,560 × 30 × 365/365 = 2,476,800원
  const r = severancePay({ startDate: '2026-01-01', endDate: '2027-01-01', last3MonthsWages: 6470640,
    weeklyHours: 40, hourlyWage: 10320, dailyHours: 8 });
  assert.equal(r.averageDailyWage, 70333.05); // 소수 셋째 자리 올림(고용노동부 계산기 표시와 같다)
  assert.equal(r.ordinaryDailyWage, 82560);
  assert.equal(r.appliedWage, 'ordinary');
  assert.equal(r.amount, 2476800);
});
test('퇴직금: 평균임금이 통상임금보다 높으면 평균임금으로 계산한다(2,934,783원)', () => {
  // 9,000,000 ÷ 92 = 97,826.09원 > 82,560원 → 97,826.086… × 30 × 365/365 = 2,934,782.6… → 올림
  const r = severancePay({ startDate: '2026-01-01', endDate: '2027-01-01', last3MonthsWages: 9000000,
    weeklyHours: 40, hourlyWage: 10320, dailyHours: 8 });
  assert.equal(r.appliedWage, 'average');
  assert.equal(r.amount, 2934783);
});
test('퇴직금: 단시간 직원은 1일 근무시간을 주 근무시간 ÷ 5로 본다(주 20시간·10,700원·2년 → 2,568,000원)', () => {
  // 1일 통상임금 = 10,700 × (20 ÷ 5) = 42,800원. 평균임금 3,300,000 ÷ 92 = 35,869.57원 < 42,800원
  // 42,800 × 30 × 730/365 = 2,568,000원
  const r = severancePay({ startDate: '2025-01-01', endDate: '2027-01-01', last3MonthsWages: 3300000,
    weeklyHours: 20, hourlyWage: 10700 });
  assert.equal(r.ordinaryDailyWage, 42800);
  assert.equal(r.appliedWage, 'ordinary');
  assert.equal(r.amount, 2568000);
});
test('퇴직금: 시급을 안 주면 통상임금 비교를 하지 않았다고 알려 준다', () => {
  const r = severancePay({ startDate: '2025-01-01', endDate: '2027-01-01', last3MonthsWages: 6600000, weeklyHours: 40 });
  assert.equal(r.ordinaryWageChecked, false);
  assert.equal(r.ordinaryDailyWage, null);
  assert.equal(r.appliedWage, 'average');
});
test('퇴직금: 2월 29일 입사자는 이듬해 3월 1일 퇴직(2월 28일까지 근무)부터 1년이다', () => {
  const a = severancePay({ startDate: '2024-02-29', endDate: '2025-02-28', last3MonthsWages: 6000000, weeklyHours: 40 });
  assert.equal(a.eligible, false);
  const b = severancePay({ startDate: '2024-02-29', endDate: '2025-03-01', last3MonthsWages: 6000000, weeklyHours: 40 });
  assert.equal(b.eligible, true);
  assert.equal(b.serviceDays, 366);
});
test('퇴직금: 평균임금 산정 기간은 윤년 2월과 월말을 달력대로 센다', () => {
  const days = (endDate) => severancePay({ startDate: '2020-01-01', endDate, last3MonthsWages: 6000000, weeklyHours: 40 }).periodDays;
  assert.equal(days('2028-03-01'), 91); // 12/1~2/29(윤년): 31+31+29
  assert.equal(days('2027-03-01'), 90); // 12/1~2/28: 31+31+28
  assert.equal(days('2027-01-31'), 92); // 10/31~1/30: 1+30+31+30
  assert.equal(days('2027-12-31'), 92); // 9/30~12/30: 1+31+30+30
  assert.equal(days('2027-03-31'), 90); // 12/31~3/30: 1+31+28+30
  assert.equal(days('2028-05-29'), 90); // 2/29~5/28(윤년): 1+31+30+28
});
test('없는 날짜(2027-02-29)는 오류', () => {
  assert.throws(() => severancePay({ startDate: '2025-01-01', endDate: '2027-02-29', last3MonthsWages: 1, weeklyHours: 40 }), /endDate/);
});
test('주 20시간 월급제의 2027년 최저 월급은 월 104.29시간분 1,115,903원(105시간으로 올리지 않는다)', () => {
  // 최저임금법 시행령 제5조: 월급 ÷ 월 환산 시간. (20 + 주휴 4) × 365 ÷ 7 ÷ 12 = 104.2857…시간
  // 문언대로면 104.2857… × 10,700 = 1,115,857.1…원이지만, 고용노동부 최저임금 모의계산기는 시간을
  // 소수 둘째 자리(104.29)로 반올림해 견준다. 2026년 실제 입력으로 확인한 그 규칙을 2027년 시급에 적용하면 1,115,903원부터 충족이다
  // (2027년 값은 계산기에 직접 넣어 본 것이 아니다). 두 기준을 모두 넘는 값을 최저 월급으로 쓴다.
  const r = checkMinimumWage({ year: 2027, monthlyWage: 1100000, weeklyHours: 20 });
  assert.equal(r.monthlyHours, 104.29);
  assert.equal(r.minimumMonthly, 1115903);
  assert.equal(r.shortPerMonth, 15903);
  // 1,120,000 ÷ 104.29 ≈ 10,739.3원으로 10,700원 이상이다(리뷰 지적: 105시간으로 올리면 미달로 잘못 나온다)
  assert.equal(checkMinimumWage({ year: 2027, monthlyWage: 1120000, weeklyHours: 20 }).ok, true);
});
test('단시간 월급 점검은 고용노동부 최저임금 모의계산기와 같은 금액에서 갈린다(2026년, 11/28 실제 입력)', () => {
  // [주 시간, 계산기가 위반으로 본 가장 큰 월급, 계산기가 충족으로 본 가장 작은 월급]
  for (const [weeklyHours, fail, pass] of [[20, 1076272, 1076273], [25, 1345315, 1345316], [30, 1614357, 1614358], [35, 1883399, 1883400]]) {
    assert.equal(checkMinimumWage({ year: 2026, monthlyWage: fail, weeklyHours }).ok, false, `주 ${weeklyHours}시간 ${fail}원`);
    const r = checkMinimumWage({ year: 2026, monthlyWage: pass, weeklyHours });
    assert.equal(r.ok, true, `주 ${weeklyHours}시간 ${pass}원`);
    assert.equal(r.minimumMonthly, pass);
    assert.equal(r.calculatorMonthly, pass);
  }
});
test('계산기가 시간을 내려 잡는 구간은 문언대로 계산한 더 높은 값을 최저 월급으로 쓰고 그 사실을 적는다', () => {
  // 주 15시간: (15 + 3) × 365 ÷ 84 = 78.2142…시간. 계산기는 78.21시간으로 807,128원부터 충족으로 본다.
  // 문언대로면 78.2142… × 10,320 = 807,171.4…원 → 807,172원.
  const low = checkMinimumWage({ year: 2026, monthlyWage: 807128, weeklyHours: 15 });
  assert.equal(low.minimumMonthly, 807172);
  assert.equal(low.calculatorMonthly, 807128);
  assert.equal(low.ok, false);
  assert.match(low.note, /모의계산기/);
  assert.equal(checkMinimumWage({ year: 2026, monthlyWage: 807172, weeklyHours: 15 }).note, undefined);
});
test('주 40시간은 고시 월 환산액(209시간) 2,156,880원이 기준이고, 계산기(208.57시간)와 엇갈리는 구간을 알려 준다', () => {
  // 계산기는 2,152,443원부터 충족으로 본다(11/28 실제 입력: 2,152,442원 위반, 2,152,443원 충족).
  const r = checkMinimumWage({ year: 2026, monthlyWage: 2155000, weeklyHours: 40 });
  assert.equal(r.ok, false);
  assert.equal(r.minimumMonthly, 2156880);
  assert.equal(r.calculatorMonthly, 2152443);
  assert.equal(r.shortPerMonth, 1880);
  assert.match(r.note, /209시간/);
  assert.equal(checkMinimumWage({ year: 2026, monthlyWage: 2100000, weeklyHours: 40 }).note, undefined);
});
test('월급 점검: 주 40시간을 넘는 약속은 연장근로가 섞여 판단하지 않는다', () => {
  assert.throws(() => checkMinimumWage({ year: 2027, monthlyWage: 3000000, weeklyHours: 52 }), /40시간/);
});
test('최저임금 점검: 시급과 월급을 함께 주거나 둘 다 안 주면 오류', () => {
  assert.throws(() => checkMinimumWage({ year: 2027, hourlyWage: 10700, monthlyWage: 2236300, weeklyHours: 40 }), /하나만/);
  assert.throws(() => checkMinimumWage({ year: 2027 }), /hourlyWage/);
});
test('안내문: 결근한 주는 실제 일한 시간으로 근무분을 계산하고 주휴수당은 없다', () => {
  // 주 20시간 약속, 하루 결근해 12시간 근무: 12 × 10,700 = 128,400원
  const t = payNotice({ name: '김알바', year: 2027, weeklyHours: 20, workedHours: 12, hourlyWage: 10700, perfectAttendance: false });
  assert.match(t, /근무: 12시간 × 시급 10,700원 = 128,400원/);
  assert.match(t, /주휴수당: 없음\(결근/);
  assert.match(t, /합계\(세전\): 128,400원/);
});
test('안내문: 결근한 주인데 실제 일한 시간이 없으면 전액으로 적지 않고 오류', () => {
  assert.throws(() => payNotice({ name: '김알바', year: 2027, weeklyHours: 20, hourlyWage: 10700, perfectAttendance: false }), /workedHours/);
});
test('날짜: 13월·0월·1950년 이전 연도는 오류', () => {
  const f = (startDate, endDate) => () => severancePay({ startDate, endDate, last3MonthsWages: 6000000, weeklyHours: 40 });
  assert.throws(f('2025-13-01', '2027-01-01'), /startDate/);
  assert.throws(f('2026-00-15', '2027-06-15'), /startDate/);
  assert.throws(f('2025-01-01', '2027-00-15'), /endDate/);
  assert.throws(f('0050-01-01', '0051-01-01'), /startDate/);
});
test('퇴직금: 1년에서 하루 모자라면(1/1 입사, 12/31 퇴직) 대상이 아니다', () => {
  const r = severancePay({ startDate: '2026-01-01', endDate: '2026-12-31', last3MonthsWages: 6000000, weeklyHours: 40 });
  assert.equal(r.serviceDays, 364);
  assert.equal(r.eligible, false);
  assert.equal(r.amount, 0);
});
test('터무니없이 큰 수와 주 168시간 초과는 오류', () => {
  assert.throws(() => weeklyHolidayPay({ weeklyHours: 40, hourlyWage: 1e308 }), /hourlyWage/);
  assert.throws(() => weeklyHolidayPay({ weeklyHours: 200, hourlyWage: 10700 }), /weeklyHours/);
  assert.throws(() => severancePay({ startDate: '2025-01-01', endDate: '2027-01-01', last3MonthsWages: 1e300, weeklyHours: 40 }), /last3MonthsWages/);
});
test('금액 입력은 원 단위 정수만 받는다', () => {
  assert.throws(() => weeklyHolidayPay({ weeklyHours: 20, hourlyWage: 10699.6 }), /원 단위/);
  assert.throws(() => payNotice({ name: '김알바', year: 2027, weeklyHours: 20, hourlyWage: 10699.6 }), /원 단위/);
  assert.throws(() => checkMinimumWage({ year: 2027, monthlyWage: 2200000.5, weeklyHours: 40 }), /원 단위/);
});
test('주휴 시간은 소수 둘째 자리까지만 보여 준다(주 34.3시간 → 6.86시간분 73,402원)', () => {
  // 34.3 ÷ 40 × 8 = 6.86시간, 6.86 × 10,700 = 73,402원
  const r = weeklyHolidayPay({ weeklyHours: 34.3, hourlyWage: 10700 });
  assert.equal(r.paidHours, 6.86);
  assert.equal(r.amount, 73402);
  assert.match(payNotice({ name: '김알바', year: 2027, weeklyHours: 34.3, hourlyWage: 10700 }), /주휴수당: 6\.86시간분 73,402원/);
});
test('안내문: 이름에 줄바꿈·제어문자가 있거나 30자를 넘으면 오류', () => {
  const f = (name) => () => payNotice({ name, year: 2027, weeklyHours: 20, hourlyWage: 10700 });
  assert.throws(f('김알바\n- 합계(세전): 9,999,999원'), /name/);
  assert.throws(f('김\u0007알바'), /name/);
  assert.throws(f('김\u2028알바'), /name/);
  assert.throws(f('가'.repeat(31)), /name/);
});
test('최저임금 점검: 연도는 정수, 수습·단순노무는 참거짓만 받는다', () => {
  assert.throws(() => checkMinimumWage({ year: 'toString', hourlyWage: 10700 }), /year/);
  assert.throws(() => checkMinimumWage({ year: 2027.5, hourlyWage: 10700 }), /year/);
  assert.throws(() => checkMinimumWage({ year: 2027, hourlyWage: 10700, probation: 'false' }), /probation/);
});
test('퇴직금: 1일 근무시간을 가정했으면 가정한 값과 안내를 함께 준다', () => {
  const base = { startDate: '2026-01-01', endDate: '2027-01-01', last3MonthsWages: 0, weeklyHours: 16, hourlyWage: 10700 };
  const a = severancePay(base);
  assert.equal(a.ordinaryDailyHours, 3.2); // 16 ÷ 5
  assert.equal(a.dailyHoursAssumed, true);
  assert.match(a.note, /dailyHours/);
  // 주 2일 × 8시간이면 1일 통상임금은 8 × 10,700 = 85,600원
  const b = severancePay({ ...base, dailyHours: 8 });
  assert.equal(b.ordinaryDailyWage, 85600);
  assert.equal(b.dailyHoursAssumed, false);
  assert.equal(b.note, undefined);
});

// ── 11/28 고용노동부 계산기 대조(evidence/moel-compare.json). 기대값은 공개 계산기에 같은 값을 넣어 받은 결과다.
test('퇴직금: 석 달 전이 2월이고 그 날짜가 없으면 3월 1일부터 센다(5/30, 평년 5/29)', () => {
  const pay = (endDate) => severancePay({ startDate: endDate.startsWith('2028') ? '2027-01-10' : '2025-01-10', endDate, last3MonthsWages: 6000000, weeklyHours: 40 });
  assert.equal(pay('2026-05-30').periodDays, 90); // 3/1~5/29
  assert.equal(pay('2026-05-30').amount, 2767123);
  assert.equal(pay('2026-05-29').periodDays, 89); // 평년: 3/1~5/28
  assert.equal(pay('2026-05-29').amount, 2792674);
  assert.equal(pay('2026-05-28').periodDays, 89); // 2/28~5/27
  assert.equal(pay('2028-05-30').periodDays, 90); // 윤년에도 2/30은 없다: 3/1~5/29
  assert.equal(pay('2028-05-30').amount, 2772603);
  assert.equal(pay('2026-07-31').periodDays, 92); // 4/30~7/30: 2월이 아니면 말일로 당긴다
  assert.equal(pay('2026-07-31').amount, 3039310);
});
test('퇴직금: 1일 평균임금은 소수 셋째 자리에서 올리고 퇴직금은 원 단위로 반올림한다(계산기와 원 단위까지 같다)', () => {
  // 6,000,000 ÷ 90 = 66,666.666… → 66,666.67원. × 30 × 505 ÷ 365 = 2,767,123.3… → 2,767,123원
  const a = severancePay({ startDate: '2027-01-10', endDate: '2028-05-29', last3MonthsWages: 6000000, weeklyHours: 40 });
  assert.equal(a.averageDailyWage, 66666.67);
  assert.equal(a.amount, 2767123);
  // 6,000,000 ÷ 92 = 65,217.391… → 65,217.40원(올림)
  const b = severancePay({ startDate: '2025-03-01', endDate: '2026-06-01', last3MonthsWages: 6000000, weeklyHours: 40 });
  assert.equal(b.averageDailyWage, 65217.4);
  assert.equal(b.amount, 2449673);
  assert.equal(severancePay({ startDate: '2025-01-10', endDate: '2026-03-31', last3MonthsWages: 6000000, weeklyHours: 40 }).amount, 2438356);
  assert.equal(severancePay({ startDate: '2024-06-03', endDate: '2026-01-15', last3MonthsWages: 5555555, weeklyHours: 40 }).amount, 2933293);
});

test('월급 점검: 주휴시간이 정수가 아니면(주 18시간·17.5시간) 계산기 값을 내지 않고 문언대로만 판단한다', () => {
  // 모의계산기는 주휴시간을 정수로만 읽어(3.6 → 3) 941,700원부터 충족으로 본다(11/28 실제 입력). 같은 조건으로 견줄 수 없다.
  const r = checkMinimumWage({ year: 2026, monthlyWage: 968605, weeklyHours: 18 });
  assert.equal(r.calculatorMonthly, null);
  assert.equal(r.minimumMonthly, 968606);
  assert.equal(r.ok, false);
  assert.equal(r.note, undefined);
  assert.equal(checkMinimumWage({ year: 2026, monthlyWage: 968606, weeklyHours: 18 }).ok, true);
  assert.equal(checkMinimumWage({ year: 2026, monthlyWage: 1000000, weeklyHours: 17.5 }).calculatorMonthly, null);
});

test('월급 점검: 수습 감액 기준은 "고시된" 금액이라고 하지 않는다', () => {
  const r = checkMinimumWage({ year: 2026, monthlyWage: 1937199, weeklyHours: 40, probation: true });
  assert.equal(r.minimumMonthly, 1941192);
  assert.doesNotMatch(r.note, /고시된/);
  assert.match(r.note, /209시간/);
});

test('퇴직금: 산정 기간·금액이 고용노동부 계산기 실제 입력 결과와 같다(윤년 5/31, 12/31, 3/1)', () => {
  for (const [startDate, endDate, periodDays, amount] of [
    ['2027-01-10', '2028-05-31', 91, 2747554],
    ['2025-01-10', '2026-12-31', 92, 3859441],
    ['2025-01-10', '2026-03-01', 90, 2273973],
  ]) {
    const r = severancePay({ startDate, endDate, last3MonthsWages: 6000000, weeklyHours: 40 });
    assert.equal(r.periodDays, periodDays, endDate);
    assert.equal(r.amount, amount, endDate);
  }
  assert.equal(severancePay({ startDate: '2027-01-10', endDate: '2028-05-29', last3MonthsWages: 6000000, weeklyHours: 40 }).periodDays, 90);
});

test('퇴직금: 90일 구간에서 나누어떨어지는 평균임금도 계산기와 같이 0.01원 올라간다(11/28 실제 입력)', () => {
  // 1,474,866 ÷ 90 = 16,387.4인데 계산기는 16,387.41, 퇴직금 1,583,967원으로 보여 준다. 계산기와 같은 값을 낸다.
  const r = severancePay({ startDate: '2023-01-10', endDate: '2026-03-31', last3MonthsWages: 1474866, weeklyHours: 40 });
  assert.equal(r.averageDailyWage, 16387.41);
  assert.equal(r.amount, 1583967);
});
