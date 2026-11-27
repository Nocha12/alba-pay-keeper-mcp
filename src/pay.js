// 알바 급여 지킴이 계산 모듈. 입력만으로 결과가 정해지는 순수 함수만 둔다.
// 근거: 근로기준법 제18조·제55조(주휴), 최저임금법 제5조·시행령 제3조(수습 감액),
//       근로자퇴직급여 보장법 제4조·제8조(퇴직금), 고용노동부 최저임금 고시.

/** 연도별 시간급 최저임금(원). 고시가 나온 연도만 넣는다. */
export const MINIMUM_WAGE = Object.freeze({ 2026: 10320, 2027: 10700 });

const won = (n) => `${Math.round(n).toLocaleString('ko-KR')}원`;
/** 원 미만은 올린다. 사장님이 덜 주는 일이 없게 하려는 선택이다(부동소수 오차는 무시). */
const ceilWon = (n) => Math.ceil(n - 1e-6) || 0; // -0 방지

function num(value, name, { min = 0 } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min) {
    throw new RangeError(`${name}: ${min} 이상의 숫자여야 합니다`);
  }
  return value;
}

function day(value, name) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  const t = m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
  if (!m || new Date(t).getUTCDate() !== +m[3]) throw new RangeError(`${name}: YYYY-MM-DD 날짜여야 합니다`);
  return { y: +m[1], mo: +m[2] - 1, d: +m[3], t };
}

/** 주휴로 유급 처리되는 시간. 주 15시간 미만은 0, 주 40시간 이상은 8시간. */
function holidayHours(weeklyHours) {
  if (weeklyHours < 15) return 0;
  return (Math.min(weeklyHours, 40) / 40) * 8;
}

function bool(value, name) {
  if (typeof value !== 'boolean') throw new RangeError(`${name}: true 또는 false여야 합니다`);
  return value;
}

/**
 * 주휴수당. weeklyHours는 약속한(소정) 주 근무시간이다.
 * perfectAttendance는 그 주 정해진 근무일을 모두 나왔는지다(지각·조퇴는 결근이 아니다). 기본값 true.
 */
export function weeklyHolidayPay({ weeklyHours, hourlyWage, perfectAttendance = true }) {
  num(weeklyHours, 'weeklyHours');
  num(hourlyWage, 'hourlyWage');
  bool(perfectAttendance, 'perfectAttendance');
  const hours = holidayHours(weeklyHours);
  const paidHours = perfectAttendance ? hours : 0;
  return {
    eligible: paidHours > 0,
    paidHours,
    amount: ceilWon(paidHours * hourlyWage),
    reason: hours === 0 ? '주 15시간 미만은 주휴수당 대상이 아닙니다.'
      : !perfectAttendance ? '그 주에 결근이 있어 주휴수당이 생기지 않습니다(지각·조퇴는 결근이 아닙니다).'
      : '주 15시간 이상 일하고 정해진 근무일을 모두 나와 주휴수당을 받습니다.',
  };
}

/** 최저임금 점검. hourlyWage(시급) 또는 monthlyWage+weeklyHours(월급) 가운데 하나를 준다. */
export function checkMinimumWage({ year, hourlyWage, monthlyWage, weeklyHours, probation = false, simpleLabor = false }) {
  const base = MINIMUM_WAGE[year];
  if (!base) throw new RangeError(`year: ${Object.keys(MINIMUM_WAGE).join(', ')}년만 지원합니다`);
  // 수습 감액은 1년 이상 계약의 첫 3개월에만, 단순노무 직종은 제외.
  const reduced = probation && !simpleLabor;
  const minimumHourly = reduced ? Math.floor(base * 0.9) : base;
  const out = { year, minimumHourly, reduced };

  if (monthlyWage !== undefined && hourlyWage !== undefined) {
    throw new RangeError('hourlyWage, monthlyWage: 시급과 월급 가운데 하나만 주세요');
  }
  if (monthlyWage !== undefined) {
    num(monthlyWage, 'monthlyWage');
    num(weeklyHours, 'weeklyHours', { min: 1 });
    // 월 환산 시간 = (주 근로시간 + 주휴시간) × 365 ÷ 7 ÷ 12, 올림(주 40시간이면 209시간).
    const monthlyHours = Math.ceil(((weeklyHours + holidayHours(weeklyHours)) * 365) / 7 / 12);
    const minimumMonthly = minimumHourly * monthlyHours;
    const shortPerMonth = Math.max(0, minimumMonthly - monthlyWage);
    return { ...out, monthlyHours, minimumMonthly, ok: shortPerMonth === 0, shortPerMonth };
  }
  num(hourlyWage, 'hourlyWage');
  const shortPerHour = Math.max(0, minimumHourly - hourlyWage);
  return { ...out, ok: shortPerHour === 0, shortPerHour };
}

/**
 * 퇴직금 = 1일 평균임금 × 30일 × 재직일수 ÷ 365.
 * endDate는 퇴직일(마지막 근무일 다음 날), last3MonthsWages는 퇴직 전 3개월 임금 총액(세전).
 * annualBonus는 퇴직 전 1년 동안 받은 상여금 총액, annualLeavePay는 퇴직 전 1년 안에 받은
 * 연차수당(전년도에 못 쓴 연차분)이다. 둘 다 3/12만큼 더한다(고용노동부 퇴직금 계산기와 같은 방식).
 * hourlyWage(시급)를 주면 1일 통상임금(시급 × 1일 근무시간)과 견주어, 평균임금이 더 낮을 때
 * 통상임금으로 계산한다(근로기준법 제2조제2항). dailyHours를 안 주면 주 근무시간 ÷ 5(최대 8)로 본다.
 */
export function severancePay({ startDate, endDate, last3MonthsWages, weeklyHours, annualBonus = 0, annualLeavePay = 0, hourlyWage, dailyHours }) {
  const s = day(startDate, 'startDate');
  const e = day(endDate, 'endDate');
  if (e.t <= s.t) throw new RangeError('endDate: 입사일보다 뒤여야 합니다');
  num(last3MonthsWages, 'last3MonthsWages');
  num(weeklyHours, 'weeklyHours');
  num(annualBonus, 'annualBonus');
  num(annualLeavePay, 'annualLeavePay');
  if (hourlyWage !== undefined) num(hourlyWage, 'hourlyWage');
  if (dailyHours !== undefined) {
    num(dailyHours, 'dailyHours');
    if (dailyHours > 8) throw new RangeError('dailyHours: 1일 근무시간은 8시간 이하여야 합니다');
    if (hourlyWage === undefined) throw new RangeError('hourlyWage: dailyHours를 주려면 시급도 필요합니다');
  }
  const wageBase = last3MonthsWages + ((annualBonus + annualLeavePay) * 3) / 12;
  const DAY = 86400000;
  const serviceDays = Math.round((e.t - s.t) / DAY);
  // 석 달 전 같은 날이 없으면(예: 5/31 → 2/31) 그 달 말일로 당긴다.
  const lastDay = new Date(Date.UTC(e.y, e.mo - 2, 0)).getUTCDate();
  const periodDays = Math.round((e.t - Date.UTC(e.y, e.mo - 3, Math.min(e.d, lastDay))) / DAY);
  const oneYear = e.t >= Date.UTC(s.y + 1, s.mo, s.d);
  const eligible = oneYear && weeklyHours >= 15;

  const average = wageBase / periodDays;
  const ordinaryChecked = hourlyWage !== undefined;
  const ordinary = ordinaryChecked ? hourlyWage * (dailyHours ?? Math.min(weeklyHours, 40) / 5) : null;
  const useOrdinary = ordinaryChecked && ordinary > average;
  // 평균임금 쪽은 나눗셈을 마지막에 한 번만 해서 오차를 줄인다.
  const raw = useOrdinary ? (ordinary * 30 * serviceDays) / 365 : (wageBase * 30 * serviceDays) / (periodDays * 365);
  return {
    eligible, serviceDays, periodDays, wageBase,
    averageDailyWage: Math.round(average * 100) / 100,
    ordinaryDailyWage: ordinary === null ? null : Math.round(ordinary * 100) / 100,
    ordinaryWageChecked: ordinaryChecked,
    appliedWage: useOrdinary ? 'ordinary' : 'average',
    amount: eligible ? ceilWon(raw) : 0,
    reason: eligible ? '1년 이상, 주 15시간 이상 일해 퇴직금 대상입니다.'
      : !oneYear ? '재직 기간이 1년이 안 되어 퇴직금 대상이 아닙니다.'
      : '주 15시간 미만이라 퇴직금 대상이 아닙니다.',
  };
}

/** 직원에게 그대로 보낼 수 있는 주급 안내문. 같은 입력이면 같은 글이 나온다. */
export function payNotice({ name, year, weeklyHours, hourlyWage, perfectAttendance = true }) {
  if (typeof name !== 'string' || !name.trim()) throw new RangeError('name: 직원 이름이 필요합니다');
  const holiday = weeklyHolidayPay({ weeklyHours, hourlyWage, perfectAttendance });
  const check = checkMinimumWage({ year, hourlyWage });
  const basePay = ceilWon(weeklyHours * hourlyWage);
  const lines = [
    `${name.trim()} 님, 이번 주 급여 안내드립니다.`,
    `- 근무: 주 ${weeklyHours}시간 × 시급 ${won(hourlyWage)} = ${won(basePay)}`,
    holiday.eligible ? `- 주휴수당: ${holiday.paidHours}시간분 ${won(holiday.amount)}`
      : weeklyHours < 15 ? '- 주휴수당: 없음(주 15시간 미만)'
      : '- 주휴수당: 없음(결근이 있는 주)',
    `- 합계(세전): ${won(basePay + holiday.amount)}`,
  ];
  if (!check.ok) {
    lines.push(`※ 확인 필요: ${year}년 최저임금은 시간당 ${won(check.minimumHourly)}입니다. 지금 시급은 ${won(check.shortPerHour)} 모자랍니다.`);
  }
  return lines.join('\n');
}
