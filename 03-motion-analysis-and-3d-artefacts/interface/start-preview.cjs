const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const types = {'/':'text/html; charset=utf-8','/waves.js':'text/javascript; charset=utf-8','/waves-poster.webp':'image/webp','/scroll-stage.js':'text/javascript; charset=utf-8','/vendor/scroll-three.js':'text/javascript; charset=utf-8','/rolled-scroll.glb':'model/gltf-binary','/rolled-scroll.png':'image/png','/scroll-art.png':'image/png','/paw-print.jpg':'image/jpeg','/paw-relief.js':'text/javascript; charset=utf-8','/appointment/birth-chart.js':'text/javascript; charset=utf-8','/appointment/chart-paper.js':'text/javascript; charset=utf-8','/appointment/chart-water.js':'text/javascript; charset=utf-8','/appointment/birth-cities.json':'application/json; charset=utf-8','/vendor/lunar-calendar.js':'text/javascript; charset=utf-8','/vendor/caveat-latin.woff2':'font/woff2','/vendor/la-belle-aurore.woff2':'font/woff2'};
types['/paper-fragments/orange.png']='image/png';
types['/paper-fragments/curl.png']='image/png';
types['/paper-fragments/blue.png']='image/png';
types['/paper-fragments/sliver.png']='image/png';
types['/paper-fragments/ochre.png']='image/png';
types['/paper-fragments/leaf.png']='image/png';
types['/paper-fragments/wine.png']='image/png';
types['/paper-fragments/table-grain.svg']='image/svg+xml';
types['/appointment/appointment-engine.js']='text/javascript; charset=utf-8';
types['/appointment/office-art.js']='text/javascript; charset=utf-8';
types['/office-patterns/boshan-burner.svg']='image/svg+xml';
types['/office-patterns/court-boot.svg']='image/svg+xml';
types['/office-patterns/court-hat.svg']='image/svg+xml';
types['/office-patterns/imperial-robe.svg']='image/svg+xml';
types['/office-patterns/jade-burner.svg']='image/svg+xml';
types['/office-patterns/moon-mirror.svg']='image/svg+xml';
types['/office-patterns/ruyi.svg']='image/svg+xml';
types['/office-patterns/study-01.png']='image/png';
types['/office-patterns/study-02.png']='image/png';
types['/office-patterns/study-03.png']='image/png';
types['/office-patterns/study-04.png']='image/png';
types['/office-patterns/study-08.png']='image/png';
types['/office-patterns/study-09.png']='image/png';
types['/office-patterns/study-11.png']='image/png';
types['/office-patterns/study-12.png']='image/png';
types['/office-patterns/study-13.png']='image/png';
types['/office-patterns/study-14.png']='image/png';
types['/office-patterns/study-15.png']='image/png';
types['/office-patterns/study-16.png']='image/png';
types['/office-patterns/study-17.png']='image/png';
types['/office-patterns/study-18.png']='image/png';
types['/office-patterns/study-19.png']='image/png';
types['/office-patterns/study-20.png']='image/png';
types['/office-patterns/study-21.png']='image/png';
types['/office-patterns/study-22.png']='image/png';
types['/office-patterns/study-23.png']='image/png';
types['/office-patterns/study-24.png']='image/png';
types['/office-patterns/study-25.png']='image/png';
types['/office-patterns/study-26.png']='image/png';
types['/office-patterns/study-27.png']='image/png';
types['/office-patterns/study-28.png']='image/png';
types['/office-patterns/study-31.png']='image/png';
types['/office-patterns/study-33.png']='image/png';
types['/office-patterns/study-36.png']='image/png';
types['/office-patterns/study-37.png']='image/png';
types['/office-patterns/study-38.png']='image/png';
types['/office-patterns/study-41.png']='image/png';
types['/office-patterns/study-43.png']='image/png';
types['/office-patterns/study-44.png']='image/png';
types['/office-patterns/study-45.png']='image/png';
types['/office-patterns/study-46.png']='image/png';
types['/office-patterns/study-47.png']='image/png';
types['/office-patterns/study-48.png']='image/png';
types['/office-patterns/study-49.png']='image/png';
types['/office-patterns/study-50.png']='image/png';
types['/office-patterns/study-51.png']='image/png';
types['/office-patterns/study-52.png']='image/png';
types['/office-patterns/study-53.png']='image/png';
types['/office-patterns/study-54.png']='image/png';
types['/office-patterns/study-57.png']='image/png';
types['/office-patterns/study-58.png']='image/png';
types['/office-patterns/study-59.png']='image/png';
types['/office-patterns/study-60.png']='image/png';
types['/office-patterns/study-61.png']='image/png';
types['/office-patterns/study-64.png']='image/png';
types['/office-patterns/study-65.png']='image/png';
types['/office-patterns/study-66.png']='image/png';
types['/office-patterns/study-67.png']='image/png';
types['/office-patterns/study-68.png']='image/png';
types['/office-patterns/study-69.png']='image/png';
types['/office-patterns/study-70.png']='image/png';
types['/office-patterns/study-71.png']='image/png';
types['/office-patterns/study-72.png']='image/png';
types['/office-patterns/study-73.png']='image/png';
types['/office-patterns/study-74.png']='image/png';
types['/office-patterns/study-75.png']='image/png';
types['/office-patterns/study-77.png']='image/png';
types['/office-patterns/study-79.png']='image/png';
types['/office-patterns/study-80.png']='image/png';
types['/office-patterns/yellow-robe.svg']='image/svg+xml';
types['/office-patterns/woman-robe.svg']='image/svg+xml';
types['/office-patterns/dragon-mirror.svg']='image/svg+xml';
types['/office-patterns/cloud-waves.svg']='image/svg+xml';
types['/office-patterns/armored-official.svg']='image/svg+xml';
types['/jade-display.js']='text/javascript; charset=utf-8';
types['/jade-casket.glb']='model/gltf-binary';
types['/jade-casket-display.webp']='image/webp';
types['/jade-casket-interior.webp']='image/webp';
types['/motion/video-analysis.css']='text/css; charset=utf-8';
types['/motion/video-analysis.js']='text/javascript; charset=utf-8';
types['/dog-motion-sample.mp4']='video/mp4';
types['/motion/head-growth-display.js']='text/javascript; charset=utf-8';
types['/motion/growth-rules/head-growth.mjs']='text/javascript; charset=utf-8';
types['/motion/growth-rules/video-time.mjs']='text/javascript; charset=utf-8';
types['/head-growth-sample.json']='application/json; charset=utf-8';
types['/motion/growth-rules/tail-growth.mjs']='text/javascript; charset=utf-8';
types['/tail-growth-sample.json']='application/json; charset=utf-8';
types['/motion/growth-rules/leg-growth.mjs']='text/javascript; charset=utf-8';
types['/leg-growth-sample.json']='application/json; charset=utf-8';
types['/motion/growth-rules/waist-growth.mjs']='text/javascript; charset=utf-8';
types['/waist-growth-sample.json']='application/json; charset=utf-8';
types['/motion/growth-rules/paw-growth.mjs']='text/javascript; charset=utf-8';
types['/paw-growth-sample.json']='application/json; charset=utf-8';
const { videoUpload } = require(path.join(__dirname, 'video-upload.cjs'));
const { queueAnalysis, routeAnalysis } = require(path.join(__dirname, 'video-analysis-server.cjs'));
http.createServer((req,res)=>{
  if (req.url.startsWith('/api/video-analysis/')) {
    void routeAnalysis(req, res);
    return;
  }
  if (req.url === '/api/video-upload') {
    void videoUpload(req, res, queueAnalysis);
    return;
  }
  const type=types[req.url];
  if(typeof type!=='string') return res.writeHead(404).end();
  fs.readFile(path.join(__dirname,req.url==='/'?'index.html':req.url.slice(1)),(err,data)=>{
    if(err) return res.writeHead(404).end();
    res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'}).end(data);
  });
}).listen(8768,'127.0.0.1', () => console.log('http://127.0.0.1:8768/'));







