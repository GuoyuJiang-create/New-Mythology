const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const legacy = path.resolve(process.argv[2] ?? path.join(__dirname, 'source-archive'));
const oldLibrary = path.join(legacy, '素材库', '神话器物库', '2D');
const prints = path.join(oldLibrary, '81张透明器物');
const destination = __dirname;
const files = fs.readdirSync(path.join(prints, '透明PNG'));
const readJSON = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
const roles = readJSON(path.join(legacy, '最终定职', '职位库快照100条.json'));
const novel = readJSON(path.join(legacy, '素材库', '神话差事库', '封神演义 神仙职位与封号 100条.json'));
const novelEntries = new Map(novel.entries.map(row => [row.id, row]));
const motif = number => `study-${String(number).padStart(2, '0')}`;

const museum = {
  'imperial-robe': ['1915.622', '深色绣龙袍', '服饰类比'],
  'yellow-robe': ['1983.32', '明黄色吉服袍', '服饰类比'],
  'woman-robe': ['1995.20', '云凤纹女袍', '服饰类比'],
  'court-boot': ['1992.349.1', '织金官靴', '服饰类比'],
  'ruyi': ['1970.155', '黄杨木灵芝如意', '器物类比'],
  'jade-burner': ['1942.620', '绿玉双环香炉', '器物类比'],
  'boshan-burner': ['1986.46', '博山炉', '山岳与云雾意象'],
  'dragon-mirror': ['1995.377', '龙纹铜镜', '龙纹意象'],
  'moon-mirror': ['1995.375', '月宫纹葵花镜', '月宫意象'],
  'procession': ['2004.1.6', '道教神祇行列册第六叶', '神祇仪仗环境参考'],
  'armored-official': ['1962.216', '文吏俑', '人物与冠服类比'],
  'cloud-waves': ['2003.88', '青白釉云头水波纹枕', '云水纹样'],
};

// Each line follows the catalogue ID order. The first item is the primary icon.
const choices = [
  [33, 64, 'procession'], [73, 43, 'boshan-burner'], [70, 74, 'boshan-burner'],
  [73, 67, 'boshan-burner'], [74, 45, 'boshan-burner'], [71, 72, 'boshan-burner'], [46, 68, 'boshan-burner'],
  [44, 45, 'imperial-robe'], ['dragon-mirror', 47, 44], [65, 66, 'cloud-waves'],
  [58, 9, 'boshan-burner'], [73, 58, 9], [58, 79, 45],
  [9, 66, 58], [58, 72, 9], [58, 17, 'boshan-burner'],
  [14, 8, 'jade-burner'], [8, 14, 60], [14, 58, 8], [57, 14, 8],
  [20, 57, 14], [4, 13, 'procession'], [20, 8, 'ruyi'], [26, 33, 'procession'],
  [33, 64, 'imperial-robe'], [77, 43, 'court-boot'], [24, 65, 'court-boot'],
  [20, 14, 'jade-burner'], [31, 77, 54], [27, 61, 'court-boot'],
  [26, 60, 'imperial-robe'], [57, 60, 'armored-official'], [64, 65, 'court-boot'],
  [58, 28, 'night-watch'], [22, 20, 'ruyi'], [25, 24, 'moon-mirror'], [65, 66, 'court-boot'],
  [67, 51, 'court-boot'], [74, 67, 'procession'], ['ruyi', 2, 'zhao-print'],
  [1, 14, 'ruyi'], [23, 1, 'jade-burner'], [2, 'ruyi', 'jade-burner'], [54, 2, 'ruyi'],
  [46, 67, 'procession'], ['dragon-mirror', 50, 'procession'], [11, 12, 'procession'],
  [37, 36, 'procession'], [67, 43, 'procession'], [15, 'cloud-waves', 80],
  [64, 69, 'procession'], [64, 73, 'procession'], [26, 74, 'procession'], [41, 64, 'procession'],
  ['dragon-mirror', 50, 'jade-burner'], [73, 43, 'court-boot'], [49, 66, 'woman-robe'],
  [57, 72, 'moon-mirror'], [64, 71, 'yellow-robe'], ['moon-mirror', 72, 'woman-robe'],
  [59, 69, 'jade-burner'], [33, 59, 'imperial-robe'], ['dragon-mirror', 64, 'imperial-robe'],
  [49, 21, 'woman-robe'], [4, 18, 'imperial-robe'], ['moon-mirror', 21, 'woman-robe'],
  [4, 74, 'procession'], [2, 47, 'dragon-mirror'], ['ruyi', 19, 20], [15, 'cloud-waves', 'jade-burner'],
  [58, 9, 'yellow-robe'], [57, 38, 'boshan-burner'], [16, 3, 'woman-robe'], [4, 28, 'armored-official'],
  [46, 43, 'court-boot'], [4, 54, 'armored-official'], [27, 65, 'court-boot'], [12, 11, 'dragon-mirror'],
  ['moon-mirror', 57, 'woman-robe'], ['dragon-mirror', 50, 19], [43, 51, 'court-boot'],
  [52, 74, 'boshan-burner'], [75, 79, 'dragon-mirror'], [72, 77, 'boshan-burner'],
  [50, 'dragon-mirror', 69], [25, 24, 'moon-mirror'], [49, 48, 'woman-robe'], [53, 19, 'court-boot'],
  [27, 64, 'court-boot'], [26, 60, 'moon-mirror'], ['moon-mirror', 13, 72], [66, 'moon-mirror', 48],
  [48, 'moon-mirror', 21], [24, 'moon-mirror', 57], [53, 'moon-mirror', 20],
  [64, 60, 'procession'], ['moon-mirror', 64, 60], [64, 71, 60], [54, 60, 64],
  [75, 16, 'woman-robe'],
];

const readyCutouts = new Set(Object.keys(museum).filter(key => key !== 'procession').concat('court-hat'));
const catalogue = new Map();
const provenanceByFile = fs.readFileSync(path.join(prints, '出处清单.csv'), 'utf8').split(/\r?\n/u);
for (const file of files) {
  const number = Number(file.split('-')[0]);
  const key = motif(number);
  const provenance = provenanceByFile
    .find(line => line.includes(`"${file}"`))
    ?.match(/https?:[^"]+/u)?.[0];
  assert(provenance, `缺少器物出处 ${file}`);
  catalogue.set(key, {
    name: file.replace(/^\d+-|\.png$/gu, ''),
    sourceType: '古籍或图录器物线描',
    source: provenance,
    cutout: `cutout/${key}.png`,
    artwork: `patterns/${key}.png`,
    from: path.join(prints, '透明PNG', file),
  });
}
museum['court-hat'] = ['65716', '红缨孔雀翎夏朝冠', '帽饰类比', 'https://www.metmuseum.org/art/collection/search/65716'];
for (const [key, [id, name, sourceType, source]] of Object.entries(museum)) {
  const photo = path.join(destination, 'photo', `${key}.jpg`);
  if (!fs.existsSync(photo)) continue;
  catalogue.set(key, {
    name, sourceType, source: source ?? `https://www.clevelandart.org/art/${id}`, accession: id,
    photo: `original/${key}.jpg`,
    ...(readyCutouts.has(key) && fs.existsSync(path.join(destination, 'cutout', `${key}.png`)) ? {
      cutout: `cutout/${key}.png`,
      artwork: `patterns/${key}.svg`,
    } : {}),
  });
}
catalogue.set('night-watch', {
  name: '夜游神袍、帽、灯笼与巡夜令牌',
  sourceType: '旧版项目设计图',
  source: '狗狗神话/生辰输入页/night-patrol-regalia.webp',
  photo: 'original/night-watch.webp',
});
const zhao = 'https://commons.wikimedia.org/wiki/File:新刻鍾伯敬先生批評封神演義-041.jpg';
catalogue.set('zhao-print', {
  name: '赵公明辅佐闻太师 · 明刻本《封神演义》插图',
  sourceType: '题名人物场景',
  source: zhao,
  ...(fs.existsSync(path.join(destination, 'photo', 'zhao-print.jpg')) ? { photo: 'original/zhao-print.jpg' } : {}),
});

const portraitIndex = path.join(destination,'portraits.json');
const portraits = fs.existsSync(portraitIndex) ? readJSON(portraitIndex) : [];
for (const portrait of portraits) {
  catalogue.set(portrait.key, {
    name: portrait.name, sourceType:'题名人物造像',
    source: `https://commons.wikimedia.org/wiki/File:NCL-08649_封神真形圖.pdf#page=${portrait.page}`,
    photo:`original/${portrait.key}.jpg`, page:portrait.page,
  });
}

const accents = { 吏:'court-hat', 户:'ruyi', 礼:'jade-burner', 兵:'court-boot', 刑:'imperial-robe', 工:'jade-burner' };
assert.equal(choices.length, 100);
const roleIndex = roles.sort((a,b)=>a.id.localeCompare(b.id)).map((role, i) => {
  const entry = novelEntries.get(role.id);
  const references = choices[i].map(value => typeof value === 'number' ? motif(value) : value);
  if (['FS-001','FS-025','FS-034','FS-044','FS-062','FS-076'].includes(role.id)) references.push('court-hat');
  if (role.id === 'FS-008') references.push('zhao-print');
  const art = [...portraits.filter(portrait=>portrait.roles.includes(role.id)).map(portrait=>portrait.key),
    ...references.filter(key => catalogue.has(key))];
  assert(art.length > 1, role.id);
  const hasColorTrace = art.some(key=>catalogue.get(key).artwork?.endsWith('.svg'));
  const accent = accents[role.dept];
  if (!hasColorTrace && catalogue.get(accent)?.artwork && !art.includes(accent)) art.push(accent);
  const patterns = [...new Set(art.filter(key => catalogue.get(key).artwork))];
  assert(patterns.length, role.id);
  return { id:role.id, name:role.role, holder:entry.holder, group:entry.group, tier:role.tier, department:role.dept, assets:art, patterns };
});

const packageRoot = path.join(destination, 'package');
const packagePaths = ['original', 'cutout', 'patterns'];
for (const sub of packagePaths) fs.mkdirSync(path.join(packageRoot, sub), { recursive: true });
const selected = new Set(roleIndex.flatMap(row=>row.assets));
for (const key of selected) {
  const asset = catalogue.get(key);
  if (asset.from) {
    fs.copyFileSync(asset.from, path.join(packageRoot, asset.cutout));
    fs.copyFileSync(asset.from, path.join(packageRoot, asset.artwork));
    continue;
  }
  if (asset.photo) {
    const source = key === 'night-watch'
      ? path.join(legacy, '生辰输入页', 'night-patrol-regalia.webp')
      : path.join(destination, 'photo', `${key}.jpg`);
    fs.copyFileSync(source, path.join(packageRoot, asset.photo));
  }
  for (const file of [asset.cutout, asset.artwork].filter(Boolean)) {
    const ext = path.extname(file);
    const dir = ext === '.svg' ? 'lines' : 'cutout';
    fs.copyFileSync(path.join(destination, dir, path.basename(file)), path.join(packageRoot, file));
  }
}
const sources = Object.fromEntries([...catalogue].filter(([key])=>selected.has(key)).map(([key,{from,...item}])=>[key,item]));
fs.writeFileSync(path.join(packageRoot,'百官图像索引.json'), JSON.stringify({ originalCatalogue:novel.source.url, roles:roleIndex, assets:sources },null,2));
const cells = [['编号','官职','原著人物','主题','代表素材','图源','原图本地路径','透明素材','线纹文件']];
for (const entry of roleIndex) {
  for (const key of entry.assets) {
    const asset=sources[key];
    cells.push([entry.id,entry.name,entry.holder,asset.sourceType,asset.name,asset.source,asset.photo,asset.cutout,asset.artwork]);
  }
}
const csv = cells.map(row=>row.map(v=>`"${String(v??'').replaceAll('"','""')}"`).join(',')).join('\r\n');
fs.writeFileSync(path.join(packageRoot,'百官图像索引.csv'),'\uFEFF'+csv);
const byRole=Object.fromEntries(roleIndex.map(row=>[row.id,row.patterns.map(key=>path.basename(sources[key].artwork))]));
fs.writeFileSync(path.join(packageRoot,'office-art.js'), `export const officeArt = ${JSON.stringify(byRole,null,2)};\n`);
console.log(JSON.stringify({roles:roleIndex.length,assets:selected.size,links:cells.length-1,homepagePatterns:new Set(Object.values(byRole).flat()).size}));

