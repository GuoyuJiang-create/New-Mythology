import { LunarUtil, Solar } from '../vendor/lunar-calendar.js';

const fieldNames = ['year', 'month', 'day', 'hour', 'minute'];
const countryEnglish = new Intl.DisplayNames('en', { type: 'region' });
const countryChinese = new Intl.DisplayNames('zh', { type: 'region' });
const formatters = new Map();
const indexed = new WeakMap();
const minYear = 1900;
const maxYear = 2100;
const hourMs = 3_600_000;
let cityPromise;

class BirthError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}

function nameKey(value) {
  return value.normalize('NFD').toLowerCase().replace(/\p{M}/gu, '').trim().replace(/市$/u, '').replace(/[\s\p{P}]/gu, '');
}

function cityText(city) {
  const [name, , country, region] = city;
  return [name, region, countryEnglish.of(country)].filter(Boolean).join(', ');
}

export function loadCities() {
  const url = new URL('./birth-cities.json', import.meta.url);
  cityPromise ??= fetch(url).then(response => {
    if (!response.ok) throw new Error('The local city index could not load.');
    return response.json();
  }).catch(error => {
    cityPromise = undefined;
    throw error;
  });
  return cityPromise;
}

function cityIndex(cities) {
  if (!indexed.has(cities)) {
    const exact = new Map();
    const rows = cities.map(city => {
      const names = [...new Set([city[0], ...city[5]].map(nameKey))];
      for (const name of names) {
        if (!exact.has(name)) exact.set(name, []);
        exact.get(name).push(city);
      }
      return { city, names };
    });
    indexed.set(cities, { exact, rows });
  }
  return indexed.get(cities);
}

export function citySuggestions(query, cities) {
  const [prefix] = query.split(/[,，]/u).map(nameKey);
  if (prefix.length < 2) return [];
  const { exact, rows } = cityIndex(cities);
  const matches = new Set((exact.get(prefix) ?? []).map(cityText));
  for (const { city, names } of rows) {
    if (matches.size >= 8) break;
    if (names.some(name => name.startsWith(prefix))) matches.add(cityText(city));
  }
  return [...matches].slice(0, 8);
}

export function findCity(value, cities) {
  const [name, ...qualifiers] = value.split(/[,，]/u).map(nameKey).filter(Boolean);
  const matches = (cityIndex(cities).exact.get(name) ?? []).filter(city => {
    const [, , country, region, , , regionName = ''] = city;
    const qualifiersForCity = [country, region, regionName, countryEnglish.of(country), countryChinese.of(country)].map(nameKey);
    if (country === 'GB') qualifiersForCity.push('uk', 'greatbritain');
    if (country === 'US') qualifiersForCity.push('usa');
    return qualifiers.every(part => qualifiersForCity.includes(part));
  });
  if (!matches.length) throw new BirthError('city', 'Choose a city from the suggestions, or enter its name and country.');
  if (new Set(matches.map(([, zone]) => zone)).size > 1) {
    throw new BirthError('city', 'Several cities share this name. Choose the city and country from the suggestions.');
  }
  return { city: cityText(matches[0]), zone: matches[0][1] };
}

function localParts(instant, zone) {
  if (!formatters.has(zone)) {
    formatters.set(zone, new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, calendar: 'gregory', numberingSystem: 'latn', hourCycle: 'h23',
      year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    }));
  }
  return Object.fromEntries(formatters.get(zone).formatToParts(instant)
    .filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]));
}

const wallTime = ({ year, month, day, hour, minute, second = 0 }) => Date.UTC(year, month - 1, day, hour, minute, second);

export function birthInstant(input, zone) {
  const nominal = wallTime(input);
  const offsets = new Set();
  for (const hours of [-36, -12, 0, 12, 36]) {
    const probe = nominal + hours * hourMs;
    offsets.add(wallTime(localParts(probe, zone)) - probe);
  }
  const matches = [...offsets].map(offset => nominal - offset)
    .filter(candidate => wallTime(localParts(candidate, zone)) === nominal);
  if (!matches.length) throw new BirthError('hour', 'This local time did not occur because the city changed its clocks.');
  if (matches.length !== 1) throw new BirthError('hour', 'This time occurred twice when the clocks changed. The birth record needs a UTC offset.');
  return matches[0];
}

export function readBirth(raw) {
  const limits = [[minYear, maxYear], [1, 12], [1, 31], [0, 23], [0, 59]];
  const input = Object.fromEntries(fieldNames.map((name, i) => {
    const text = String(raw[name] ?? '').trim();
    const [min, max] = limits[i];
    const number = Number(text);
    if (!/^\d+$/u.test(text) || number < min || number > max) {
      throw new BirthError(name, `Enter a whole number from ${min} to ${max}.`);
    }
    return [name, number];
  }));
  if (new Date(wallTime(input)).getUTCDate() !== input.day) {
    throw new BirthError('day', 'This date does not exist in the Gregorian calendar.');
  }
  const city = String(raw.city ?? '').trim();
  if (!city) throw new BirthError('city', 'Enter the birth city.');
  return { ...input, city };
}

function eightChar({ year, month, day, hour, minute, second = 0 }) {
  const chart = Solar.fromYmdHms(year, month, day, hour, minute, second).getLunar().getEightChar();
  chart.setSect(2);
  return chart;
}

const stems = '甲乙丙丁戊己庚辛壬癸';
const branches = '子丑寅卯辰巳午未申酉戌亥';
const triads = ['申子辰', '亥卯未', '寅午戌', '巳酉丑'];
const triadOf = branch => triads.findIndex(group => group.includes(branch));
const byStem = (table, stem) => table[stems.indexOf(stem)];
const opposite = (branch, step = 6) => branches[(branches.indexOf(branch) + step + 12) % 12];
const noble = ['丑未', '子申', '亥酉', '亥酉', '丑未', '子申', '丑未', '寅午', '卯巳', '卯巳'];
const taiji = ['子午', '子午', '卯酉', '卯酉', '辰戌丑未', '辰戌丑未', '寅亥', '寅亥', '巳申', '巳申'];
const scholar = '巳午申酉申酉亥子寅卯';
const fortune = ['子寅', '丑卯', '子寅', '亥', '申', '未', '午', '巳', '辰', '丑卯'];
const redCharm = '午申寅未辰辰戌酉子申';
const blade = '卯寅午巳午巳酉申子亥';
const monthlyVirtues = ['壬癸戊己丙辛甲', '甲乙丁壬', '丙丁戊癸', '庚辛乙'];
const majorDays = new Set(['甲辰', '乙巳', '丙申', '丁亥', '戊戌', '己丑', '庚辰', '辛巳', '壬申', '癸亥']);
const academy = { 木: '亥', 火: '寅', 土: '申', 金: '巳', 水: '申' };

function lifeStage(stem, branch) {
  const direction = stems.indexOf(stem) % 2 === 0 ? 1 : -1;
  const index = LunarUtil.CHANG_SHENG_OFFSET[stem] + direction * branches.indexOf(branch);
  return LunarUtil.CHANG_SHENG[(index + 12) % 12];
}

// Rule variants: use natal year/day anchors, the branch combination for 天德合,
// and the year pillar's Na Yin element for 学堂.
function symbolicStars(pillars, index) {
  const [year, month, day] = pillars;
  const [stem, branch] = pillars[index];
  const [yearStem, yearBranch] = year;
  const [dayStem, dayBranch] = day;
  const monthBranch = month[1];
  const monthGroup = triadOf(monthBranch);
  const anchoredStem = table => [yearStem, dayStem].some(anchor => byStem(table, anchor).includes(branch));
  const anchoredBranch = table => [yearBranch, dayBranch].some(anchor => table[triadOf(anchor)] === branch);
  const heavenCombination = '申乙壬巳丁丙寅己戊亥辛庚'[branches.indexOf(monthBranch)];
  const checks = [
    ['十恶大败', index === 2 && majorDays.has(day)],
    ['天乙贵人', anchoredStem(noble)],
    ['太极贵人', anchoredStem(taiji)],
    ['文昌贵人', anchoredStem(scholar)],
    ['德秀贵人', monthlyVirtues[monthGroup].includes(stem)],
    ['福星贵人', anchoredStem(fortune)],
    ['天德合', heavenCombination === stem || heavenCombination === branch],
    ['月德合', '丁己辛乙'[monthGroup] === stem],
    ['红艳煞', byStem(redCharm, dayStem) === branch],
    ['羊刃', byStem(blade, dayStem) === branch],
    ['飞刃', opposite(byStem(blade, dayStem)) === branch],
    ['空亡', [year, day].some(anchor => LunarUtil.getXunKong(anchor).includes(branch))],
    ['华盖', anchoredBranch('辰未戌丑')],
    ['灾煞', anchoredBranch('午酉子卯')],
    ['驿马', anchoredBranch('寅巳申亥')],
    ['学堂', academy[LunarUtil.NAYIN[year].slice(-1)] === branch],
    ['丧门', opposite(yearBranch, 2) === branch],
    ['吊客', opposite(yearBranch, -2) === branch],
  ];
  return checks.filter(([, matched]) => matched).map(([name]) => name);
}

export function describePillars(pillars) {
  const dayStem = pillars[2][0];
  return pillars.map(([stem, branch], index) => {
    const hidden = LunarUtil.ZHI_HIDE_GAN[branch];
    return {
      mainStar: index === 2 ? '日主' : LunarUtil.SHI_SHEN[dayStem + stem],
      stem, stemElement: LunarUtil.WU_XING_GAN[stem],
      branch, branchElement: LunarUtil.WU_XING_ZHI[branch],
      hiddenStems: hidden.map(gan => gan + LunarUtil.WU_XING_GAN[gan]),
      secondaryStars: hidden.map(gan => LunarUtil.SHI_SHEN[dayStem + gan]),
      lifeStage: lifeStage(dayStem, branch),
      ownStage: lifeStage(stem, branch),
      voidBranches: LunarUtil.getXunKong(pillars[index]),
      naYin: LunarUtil.NAYIN[pillars[index]],
      symbolicStars: symbolicStars(pillars, index),
    };
  });
}

export function calculateBirth(raw, cities, now = Date.now()) {
  const input = readBirth(raw);
  const location = findCity(input.city, cities);
  const instant = birthInstant(input, location.zone);
  if (instant > now) throw new BirthError('day', 'The birth date and time must be in the past.');
  // The calendar library's solar terms use UTC+08:00. Day and hour use the birthplace clock.
  const solarTerms = eightChar(localParts(instant, 'Etc/GMT-8'));
  const localChart = eightChar(input);
  const pillars = [solarTerms.getYear(), solarTerms.getMonth(), localChart.getDay(), localChart.getTime()];
  return { input, ...location, pillars, details: describePillars(pillars) };
}
