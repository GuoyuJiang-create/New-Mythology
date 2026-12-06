const { spawn } = require('node:child_process');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { uploadDirectory } = require('./video-upload.cjs');

const folder = path.resolve(__dirname, '..', 'video-analysis');
const configFile = path.join(folder, 'video-analysis-runtime.json');
const files = path.join(folder, 'generated-results');
const jobs = new Map();
const pending = [];
let running = false;

function outputFor(id) {
  return path.join(files, `${id}.mp4`);
}

function queueAnalysis(id, source) {
  if (jobs.has(id)) return jobs.get(id);
  const job = { state: 'queued', progress: 0 };
  jobs.set(id, job);
  pending.push({ id, source, job });
  void processQueue();
  return job;
}

async function runAnalysis(id, source, job) {
  const config = JSON.parse((await fsp.readFile(configFile, 'utf8')).replace(/^\uFEFF/, ''));
  await fsp.mkdir(files, { recursive: true });
  const output = outputFor(id);
  const log = fs.createWriteStream(path.join(files, `${id}.log`), { flags: 'w' });
  log.on('error', (error) => console.warn('Video analysis log unavailable:', error.code));
  const child = spawn(config.python, [path.join(folder, 'analyze_uploaded_video.py'), source, output, configFile], {
    cwd: folder,
    env: { ...process.env, PYTHONUTF8: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  child.stderr.pipe(log);
  let result;
  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    if (!line.startsWith('{')) return;
    try {
      const update = JSON.parse(line);
      if (update.state === 'ready' || update.state === 'no-dog') result = update;
      else if (update.state) Object.assign(job, update);
    } catch {}
  });
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => code === 0 && result ? resolve() : reject(new Error(`Analysis exited (${code})`)));
  });
  if (result.state === 'ready') {
    await fsp.writeFile(path.join(files, `${id}.json`), JSON.stringify(result));
  }
  Object.assign(job, result);
}

async function processQueue() {
  if (running) return;
  running = true;
  try {
    while (pending.length) {
      const { id, source, job } = pending.shift();
      try {
        await runAnalysis(id, source, job);
      } catch (error) {
        console.warn('Video analysis failed:', error.message);
        Object.assign(job, { state: 'error', progress: 100 });
      }
    }
  } finally {
    running = false;
  }
}

function json(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function streamVideo(req, res, file, size) {
  const headers = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=3600' };
  const range = req.headers.range;
  let start = 0;
  let end = size - 1;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2])) return res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
    if (!match[1]) start = Math.max(0, size - Number(match[2]));
    else start = Number(match[1]);
    if (match[1] && match[2]) end = Math.min(end, Number(match[2]));
    if (start > end) return res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length'] = end - start + 1;
  res.writeHead(range ? 206 : 200, headers);
  if (req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(file, { start, end });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

async function routeAnalysis(req, res) {
  const match = /^\/api\/video-analysis\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/(video|head|tail|legs|waist|paws))?$/.exec(req.url);
  if (!match || !['GET', 'HEAD'].includes(req.method)) return res.writeHead(404).end();
  const [, id, asset] = match;
  const output = outputFor(id);
  try {
    const stats = await fsp.stat(output).catch(() => null);
    const motionFiles = Object.fromEntries(['head', 'tail', 'legs', 'waist', 'paws'].map(part => [
      part, path.join(files, `${id}.${part}.json`),
    ]));
    if (asset === 'video') {
      if (!stats?.size) return res.writeHead(404).end();
      return streamVideo(req, res, output, stats.size);
    }
    if (asset) {
      if (!stats?.size) return res.writeHead(404).end();
      const motion = await fsp.readFile(motionFiles[asset], 'utf8').catch(() => null);
      return motion ? json(res, 200, JSON.parse(motion)) : res.writeHead(404).end();
    }
    let job = jobs.get(id);
    if (!job && stats?.size) {
      const parts = await Promise.all(Object.values(motionFiles).map(file => fsp.stat(file).catch(() => null)));
      if (parts.every(Boolean)) {
        job = JSON.parse(await fsp.readFile(path.join(files, `${id}.json`), 'utf8').catch(() => '{"state":"ready","progress":100}'));
      }
    }
    if (!job) {
      const entries = await fsp.readdir(uploadDirectory, { withFileTypes: true }).catch(() => []);
      const source = entries.find((entry) => entry.isFile() && entry.name.startsWith(`${id}_`));
      if (!source) return json(res, 404, { state: 'missing' });
      job = queueAnalysis(id, path.join(uploadDirectory, source.name));
    }
    const base = `/api/video-analysis/${id}`;
    return json(res, 200, {
      ...job,
      url: job.state === 'ready' ? `${base}/video` : undefined,
      headUrl: job.state === 'ready' ? `${base}/head` : undefined,
      tailUrl: job.state === 'ready' ? `${base}/tail` : undefined,
      legsUrl: job.state === 'ready' ? `${base}/legs` : undefined,
      waistUrl: job.state === 'ready' ? `${base}/waist` : undefined,
      pawsUrl: job.state === 'ready' ? `${base}/paws` : undefined,
    });
  } catch {
    return json(res, 500, { state: 'error' });
  }
}

module.exports = { queueAnalysis, routeAnalysis };
