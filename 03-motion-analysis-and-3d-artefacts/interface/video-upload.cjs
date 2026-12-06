const { randomUUID } = require('node:crypto');
const { createWriteStream } = require('node:fs');
const { mkdir, rename, rm, stat } = require('node:fs/promises');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const uploadDirectory = path.resolve(__dirname, '..', 'video-uploads');

function reply(res, status, body) {
  if (res.destroyed) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function identify(header, extension) {
  const word = offset => header.toString('ascii', offset, offset + 4);
  if (['ftyp', 'moov', 'mdat', 'wide'].includes(word(4))) {
    return ['.mp4', '.mov', '.m4v', '.3gp'].includes(extension) ? extension : '.mp4';
  }
  if (header.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) {
    return extension === '.webm' || header.includes('webm') ? '.webm' : '.mkv';
  }
  if (word(0) === 'RIFF' && word(8) === 'AVI ') return '.avi';
  if (word(0) === 'OggS' && extension === '.ogv') return '.ogv';
  if (header.toString('ascii', 0, 3) === 'FLV') return '.flv';
  if (header[0] === 0 && header[1] === 0 && header[2] === 1 && [0xba, 0xb3].includes(header[3])) return '.mpg';
  return undefined;
}

async function videoUpload(req, res, onSaved) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    reply(res, 405, { error: '请通过上传框选择视频。' });
    return;
  }
  if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) {
    req.resume();
    reply(res, 403, { error: '上传必须从本地预览发起。' });
    return;
  }
  let name;
  try {
    name = path.basename(decodeURIComponent(req.headers['x-video-name'] || '')).trim();
  } catch {
    name = '';
  }
  if (!name) {
    req.resume();
    reply(res, 400, { error: '缺少视频文件名。' });
    return;
  }

  let temporary;
  try {
    const incoming = req.iterator({ destroyOnReturn: false });
    const prefix = [];
    let length = 0;
    while (length < 32) {
      const part = await incoming.next();
      if (part.done) break;
      prefix.push(part.value);
      length += part.value.length;
    }
    const header = Buffer.concat(prefix, Math.min(length, 32));
    const originalExt = path.extname(name).toLowerCase();
    const extension = identify(header, originalExt);
    if (!extension) {
      await incoming.return();
      req.resume();
      reply(res, 415, { error: '无法识别这个视频格式，请试试 MP4、MOV 或 WebM。' });
      return;
    }

    const id = randomUUID();
    const stem = path.basename(name, path.extname(name)).replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 65) || 'video';
    const storedAs = `${id}_${stem}${extension}`;
    const destination = path.join(uploadDirectory, storedAs);
    await mkdir(uploadDirectory, { recursive: true });
    temporary = path.join(uploadDirectory, `.${id}.part`);
    const chunks = async function* () {
      yield* prefix;
      for await (const chunk of incoming) yield chunk;
    };
    await pipeline(Readable.from(chunks()), createWriteStream(temporary, { flags: 'wx' }));
    const { size } = await stat(temporary);
    await rename(temporary, destination);
    temporary = undefined;
    onSaved?.(id, destination);
    reply(res, 201, { id, name, storedAs, size });
  } catch (error) {
    req.resume();
    if (temporary) await rm(temporary, { force: true }).catch(() => {});
    console.warn('视频保存失败。', error.code || error.name);
    reply(res, 500, { error: '视频未能保存，请重试。' });
  }
}

module.exports = { videoUpload, uploadDirectory };
