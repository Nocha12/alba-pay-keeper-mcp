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
test('퇴직일이 5월 31일이면 직전 3개월은 2월 28일부터 92일이다(없는 날짜로 넘어가지 않는다)', () => {
  // 2/28(1일) + 3월 31일 + 4월 30일 + 5/1~5/30(30일) = 92일
  const r = severancePay({ startDate: '2024-05-31', endDate: '2026-05-31', last3MonthsWages: 6000000, weeklyHours: 40 });
  assert.equal(r.periodDays, 92);
  assert.equal(r.serviceDays, 730);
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
  assert.equal(r.averageDailyWage, 70333.04);
  assert.equal(r.ordinaryDailyWage, 82560);
  assert.equal(r.appliedWage, 'ordinary');
  assert.equal(r.amount, 2476800);
});
