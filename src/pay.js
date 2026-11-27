// 알바 급여 지킴이 계산 모듈. 입력만으로 결과가 정해지는 순수 함수만 둔다.
// 근거: 근로기준법 제18조·제55조(주휴), 최저임금법 제5조·시행령 제3조(수습 감액),
//       근로자퇴직급여 보장법 제4조·제8조(퇴직금), 고용노동부 최저임금 고시.

/** 연도별 시간급 최저임금(원). 고시가 나온 연도만 넣는다. */
export const MINIMUM_WAGE = Object.freeze({ 2026: 10320, 2027: 10700 });

const won = (n) => `${Math.round(n).toLocaleString('ko-KR')}원`;
/** 원 미만은 올린다. 사장님이 덜 주는 일이 없게 하려는 선택이다(부동소수 오차는 무시). */
const ceilWon = (n) => Math.ceil(n - 1e-6) || 0; // -0 방지

const MAX_WON = 1e10; // 100억 원. 이보다 큰 금액은 잘못 넣은 값으로 본다.
const MAX_WEEK_HOURS = 168;
const round2 = (n) => Math.round(n * 100) / 100;

function num(value, name, { min = 0, max = Infinity } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`${name}: ${min} 이상${max === Infinity ? '' : ` ${max} 이하`}의 숫자여야 합니다`);
  }
  return value;
}
/** 금액(원). 원 단위 정수만 받는다. 소수 금액은 표시와 판정이 어긋나므로 받지 않는다. */
function money(value, name) {
  num(value, name, { max: MAX_WON });
  if (!Number.isInteger(value)) throw new RangeError(`${name}: 원 단위 정수여야 합니다`);
  return value;
}
const hours = (value, name, min = 0) => num(value, name, { min, max: MAX_WEEK_HOURS });

function day(value, name) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  const t = m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
  const d = new Date(t);
  const valid = m && +m[1] >= 1950 && +m[1] <= 2100
    && d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
  if (!valid) throw new RangeError(`${name}: YYYY-MM-DD 날짜여야 합니다(1950~2100년)`);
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
  hours(weeklyHours, 'weeklyHours');
  money(hourlyWage, 'hourlyWage');
  bool(perfectAttendance, 'perfectAttendance');
  const full = holidayHours(weeklyHours);
  const paidHours = perfectAttendance ? full : 0;
  return {
    eligible: paidHours > 0,
    paidHours: round2(paidHours), // 표시용. 금액은 반올림 전 시간으로 계산한다.
    amount: ceilWon(paidHours * hourlyWage),
    reason: full === 0 ? '주 15시간 미만은 주휴수당 대상이 아닙니다.'
      : !perfectAttendance ? '그 주에 결근이 있어 주휴수당이 생기지 않습니다(지각·조퇴는 결근이 아닙니다).'
      : '주 15시간 이상 일하고 정해진 근무일을 모두 나와 주휴수당을 받습니다.',
  };
}

/** 최저임금 점검. hourlyWage(시급) 또는 monthlyWage+weeklyHours(월급) 가운데 하나를 준다. */
export function checkMinimumWage({ year, hourlyWage, monthlyWage, weeklyHours, probation = false, simpleLabor = false }) {
  const base = Number.isInteger(year) && Object.hasOwn(MINIMUM_WAGE, year) ? MINIMUM_WAGE[year] : undefined;
  bool(probation, 'probation');
  bool(simpleLabor, 'simpleLabor');
  if (!base) throw new RangeError(`year: ${Object.keys(MINIMUM_WAGE).join(', ')}년만 지원합니다`);
  // 수습 감액은 1년 이상 계약의 첫 3개월에만, 단순노무 직종은 제외.
  const reduced = probation && !simpleLabor;
  const minimumHourly = reduced ? Math.floor(base * 0.9) : base;
  const out = { year, minimumHourly, reduced };

  if (monthlyWage !== undefined && hourlyWage !== undefined) {
    throw new RangeError('hourlyWage, monthlyWage: 시급과 월급 가운데 하나만 주세요');
  }
  if (monthlyWage !== undefined) {
    money(monthlyWage, 'monthlyWage');
    hours(weeklyHours, 'weeklyHours', 1);
    if (weeklyHours > 40) {
      throw new RangeError('weeklyHours: 주 40시간을 넘는 약속은 연장근로수당이 섞여 있어 월급만으로 판단하지 않습니다. 40시간 이하 소정근로시간을 넣어 주세요');
    }
    // 월 환산 시간 = (주 근로시간 + 주휴시간) × 365 ÷ 7 ÷ 12 (최저임금법 시행령 제5조).
    // 주 40시간은 고시 값 209시간을 쓰고, 단시간은 정수 시간으로 올리지 않는다(올리면 합법 월급을 미달로 판정한다).
    const raw = ((weeklyHours + holidayHours(weeklyHours)) * 365) / 84;
    const exact = weeklyHours === 40 ? 209 : raw;
    const monthlyHours = round2(exact);
    // 고용노동부 최저임금 모의계산기는 월 환산 시간을 소수 둘째 자리로 반올림한 뒤 월급 ÷ 시간을 시급과 견준다.
    // 그 계산기가 충족으로 보는 가장 작은 월급을 구해, 문언대로 계산한 값과 견주어 큰 쪽을 최저 월급으로 쓴다.
    // 계산기는 시간을 정수로만 읽는다(주휴 3.6시간 → 3시간). 주 근로시간이나 주휴시간이 정수가 아니면
    // 같은 조건으로 견줄 수 없으므로 계산기 값은 내지 않고(null) 문언대로만 판단한다.
    const comparable = Number.isInteger(weeklyHours) && Number.isInteger(holidayHours(weeklyHours));
    const calculatorHours = Number(raw.toFixed(2));
    let calculatorMonthly = null;
    if (comparable) {
      calculatorMonthly = Math.max(0, Math.ceil(minimumHourly * calculatorHours - 1e-6) - 1);
      while (calculatorMonthly / calculatorHours < minimumHourly) calculatorMonthly += 1;
    }
    const lawMonthly = ceilWon(minimumHourly * exact);
    const minimumMonthly = comparable ? Math.max(lawMonthly, calculatorMonthly) : lawMonthly;
    const shortPerMonth = Math.max(0, minimumMonthly - monthlyWage);
    const between = comparable && monthlyWage >= Math.min(lawMonthly, calculatorMonthly) && monthlyWage < minimumMonthly;
    // 수습 감액 기준은 고시된 금액이 아니라 고시 시급의 90%로 계산한 값이다.
    const basis = !reduced ? '고시된 월 환산액(209시간)' : '209시간으로 계산한 월 환산액';
    const note = !between ? undefined
      : weeklyHours === 40
        ? `고용노동부 최저임금 모의계산기(월 ${calculatorHours}시간)로는 ${won(calculatorMonthly)}부터 충족으로 나오지만, ${basis} ${won(minimumMonthly)}에는 못 미칩니다. ${won(minimumMonthly)} 이상으로 맞추세요.`
        : `고용노동부 최저임금 모의계산기(월 ${calculatorHours}시간)와 법령 문언대로 계산한 값이 원 단위에서 엇갈리는 구간입니다. 두 기준을 모두 넘는 ${won(minimumMonthly)} 이상으로 맞추세요.`;
    return { ...out, monthlyHours, minimumMonthly, calculatorMonthly, ok: shortPerMonth === 0, shortPerMonth, ...(note ? { note } : {}) };
  }
  money(hourlyWage, 'hourlyWage');
  const shortPerHour = Math.max(0, minimumHourly - hourlyWage);
  return { ...out, ok: shortPerHour === 0, shortPerHour };
}

/**
 * 퇴직금 = 1일 평균임금 × 30일 × 재직일수 ÷ 365.
 * endDate는 퇴직일(마지막 근무일 다음 날), last3MonthsWages는 퇴직 전 3개월 임금 총액(세전).
 * annualBonus는 퇴직 전 1년 동안 받은 상여금 총액, annualLeavePay는 퇴직 전 1년 안에 받은
 * 연차수당(전년도에 못 쓴 연차분)이다. 둘 다 3/12만큼 더한다(고용노동부 퇴직금 계산기와 같은 방식).
 * 산정 기간·평균임금 올림·원 단위 반올림도 그 계산기와 맞췄다(2026-11-28 대조, 20건 일치).
 * hourlyWage(시급)를 주면 1일 통상임금(시급 × 1일 근무시간)과 견주어, 평균임금이 더 낮을 때
 * 통상임금으로 계산한다(근로기준법 제2조제2항). dailyHours를 안 주면 주 근무시간 ÷ 5(최대 8)로 본다.
 */
export function severancePay({ startDate, endDate, last3MonthsWages, weeklyHours, annualBonus = 0, annualLeavePay = 0, hourlyWage, dailyHours }) {
  const s = day(startDate, 'startDate');
  const e = day(endDate, 'endDate');
  if (e.t <= s.t) throw new RangeError('endDate: 입사일보다 뒤여야 합니다');
  money(last3MonthsWages, 'last3MonthsWages');
  hours(weeklyHours, 'weeklyHours');
  money(annualBonus, 'annualBonus');
  money(annualLeavePay, 'annualLeavePay');
  if (hourlyWage !== undefined) money(hourlyWage, 'hourlyWage');
  if (dailyHours !== undefined) {
    num(dailyHours, 'dailyHours', { min: 0.1 });
    if (dailyHours > 8) throw new RangeError('dailyHours: 1일 근무시간은 8시간 이하여야 합니다');
    if (hourlyWage === undefined) throw new RangeError('hourlyWage: dailyHours를 주려면 시급도 필요합니다');
  }
  const wageBase = last3MonthsWages + ((annualBonus + annualLeavePay) * 3) / 12;
  const DAY = 86400000;
  const serviceDays = Math.round((e.t - s.t) / DAY);
  // 석 달 전 같은 날이 없으면 그 달 말일로 당긴다(예: 7/31 → 4/30).
  // 다만 석 달 전이 2월이고 그 날짜가 없으면(5/30, 5/31, 평년 5/29) 3월 1일부터 센다.
  // 고용노동부 퇴직금 계산기가 이렇게 잡는다. 기간이 하루 짧아져 직원에게 유리하다.
  const lastDay = new Date(Date.UTC(e.y, e.mo - 2, 0)).getUTCDate();
  const periodStart = e.mo === 4 && e.d > lastDay ? Date.UTC(e.y, 2, 1) : Date.UTC(e.y, e.mo - 3, Math.min(e.d, lastDay));
  const periodDays = Math.round((e.t - periodStart) / DAY);
  const oneYear = e.t >= Date.UTC(s.y + 1, s.mo, s.d);
  const eligible = oneYear && weeklyHours >= 15;

  // 고용노동부 퇴직금 계산기와 같은 순서: 1일 평균임금을 소수 셋째 자리에서 올리고, 퇴직금은 원 단위로 반올림한다.
  // 계산기와 같은 식(÷ 일수 × 100 뒤 올림)을 그대로 쓴다. 90일 구간에서 나누어떨어지는 값이 0.01원 더 올라가는 것도 계산기와 같다(실제 입력으로 확인).
  const average = Math.ceil((wageBase / periodDays) * 100) / 100;
  const ordinaryChecked = hourlyWage !== undefined;
  const dailyHoursAssumed = ordinaryChecked && dailyHours === undefined;
  const ordinaryHours = ordinaryChecked ? dailyHours ?? Math.min(weeklyHours, 40) / 5 : null;
  const ordinary = ordinaryChecked ? hourlyWage * ordinaryHours : null;
  const useOrdinary = ordinaryChecked && ordinary > average;
  const raw = ((useOrdinary ? ordinary : average) * 30 * serviceDays) / 365;
  return {
    eligible, serviceDays, periodDays, wageBase,
    averageDailyWage: average,
    ordinaryDailyWage: ordinary === null ? null : Math.round(ordinary * 100) / 100,
    ordinaryDailyHours: ordinaryHours === null ? null : round2(ordinaryHours),
    dailyHoursAssumed,
    ordinaryWageChecked: ordinaryChecked,
    appliedWage: useOrdinary ? 'ordinary' : 'average',
    amount: eligible ? Math.round(raw) : 0,
    reason: eligible ? '1년 이상, 주 15시간 이상 일해 퇴직금 대상입니다.'
      : !oneYear ? '재직 기간이 1년이 안 되어 퇴직금 대상이 아닙니다.'
      : '주 15시간 미만이라 퇴직금 대상이 아닙니다.',
    ...(dailyHoursAssumed ? { note: `1일 근무시간을 주 근무시간 ÷ 5(${round2(ordinaryHours)}시간)로 가정했습니다. 하루 근무시간이 다르면(예: 주 2일 × 8시간) dailyHours를 넣어 다시 계산하세요. 통상임금이 더 커질 수 있습니다.` } : {}),
  };
}

/**
 * 직원에게 그대로 보낼 수 있는 주급 안내문. 같은 입력이면 같은 글이 나온다.
 * workedHours는 그 주에 실제 일한 시간이다. 안 주면 약속한 시간(weeklyHours)을 다 일한 것으로 본다.
 * 결근한 주(perfectAttendance=false)에는 workedHours가 꼭 있어야 한다.
 */
export function payNotice({ name, year, weeklyHours, hourlyWage, perfectAttendance = true, workedHours }) {
  if (typeof name !== 'string' || !name.trim()) throw new RangeError('name: 직원 이름이 필요합니다');
  const who = name.trim();
  if (who.length > 30 || /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(who)) {
    throw new RangeError('name: 이름은 30자 이하이고 줄바꿈·제어문자가 없어야 합니다');
  }
  const holiday = weeklyHolidayPay({ weeklyHours, hourlyWage, perfectAttendance });
  const check = checkMinimumWage({ year, hourlyWage });
  if (workedHours !== undefined) hours(workedHours, 'workedHours');
  else if (!perfectAttendance) throw new RangeError('workedHours: 결근한 주는 실제 일한 시간을 넣어 주세요');
  const basePay = ceilWon((workedHours ?? weeklyHours) * hourlyWage);
  const lines = [
    `${who} 님, 이번 주 급여 안내드립니다.`,
    `- 근무: ${workedHours === undefined ? `주 ${weeklyHours}` : workedHours}시간 × 시급 ${won(hourlyWage)} = ${won(basePay)}`,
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
