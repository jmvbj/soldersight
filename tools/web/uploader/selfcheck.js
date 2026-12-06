#!/usr/bin/env node
/*
 * uploader.js 自检（Node，无第三方依赖）。用法：
 *   node selfcheck.js [额外的 .kicad_pcb 路径 ...]
 * 额外文件可在仓库外（如真实 esp.kicad_pcb），只读取、不复制。
 * 使用 mock fetch，不会连接任何网络。
 */
'use strict';
var fs = require('fs');
var path = require('path');
var crypto = require('crypto');
var U = require('./uploader.js');

var failed = 0;
function check(name, cond, extra) {
  if (cond) console.log('通过  ' + name);
  else { failed++; console.log('失败  ' + name + (extra ? '  -> ' + extra : '')); }
}
function rnd(n) { return crypto.randomBytes(n); }

// 1. 短码
(function () {
  var allOk = true, set = {};
  for (var i = 0; i < 2000; i++) {
    var c = U.generateShortCode(rnd);
    if (!U.isValidShortCode(c)) allOk = false;
    set[c] = 1;
  }
  check('生成 2000 个短码均合法（长度 6、字符集内）', allOk);
  check('短码不含 O/I/0/1', !Object.keys(set).some(function (c) { return /[OI01]/.test(c); }));
  check('短码有足够随机性（2000 个中不同值 > 1990）', Object.keys(set).length > 1990);
  check('字节全 0xFF 映射为末位字符 9', U.generateShortCode(function () { return [255, 255, 255, 255, 255, 255]; }) === '999999');
  check('DEMK23 合法', U.isValidShortCode('DEMK23'));
  check('DEMO23 非法（含 O）', !U.isValidShortCode('DEMO23'));
  check('normalize 去空白并转大写', U.normalizeShortCode(' demk 23\n') === 'DEMK23');
})();

// 2. 解析 + 校验
function checkPcb(file, side, expectId) {
  var text = fs.readFileSync(file, 'utf8');
  var board = U.boardFromPcbText(text, side);
  var v = U.validateBoardData(board);
  var tag = path.basename(file) + ' ' + side;
  check(tag + ' 校验通过', v.ok, v.reason);
  if (v.ok) {
    console.log('      board_id=' + v.stats.boardId + ' 元件=' + v.stats.components + ' 焊盘=' + v.stats.pads +
      ' 大小=' + v.stats.bytes + 'B 板框=' + v.stats.widthMm + 'x' + v.stats.heightMm);
  }
  if (expectId) check(tag + ' board_id=' + expectId, board.board_id === expectId, board.board_id);
  return board;
}
var fixture = path.join(__dirname, '..', '..', 'fixtures', 'demo_small.kicad_pcb');
var demo = checkPcb(fixture, 'B.Cu', null);
extraFiles().forEach(function (f) {
  var b = checkPcb(f, 'B.Cu', /esp\.kicad_pcb$/i.test(f) ? '252aca63' : null);
  void b;
});
function extraFiles() { return process.argv.slice(2); }

// 3. 校验拒绝场景
(function () {
  var clone = function () { return JSON.parse(JSON.stringify(demo)); };
  var b = clone(); b.components[0].net = 'GND';
  check('含 net 字段被拒绝', !U.validateBoardData(b).ok);
  b = clone(); b.components[0].pads[0].net_name = 'VCC';
  check('含 net_name（焊盘内）被拒绝', !U.validateBoardData(b).ok);
  b = clone(); while (b.components.length <= 500) b.components.push(JSON.parse(JSON.stringify(b.components[0])));
  b.component_count = b.components.length;
  check('元件数 > 500 被拒绝', !U.validateBoardData(b).ok);
  b = clone(); b.components[0].pads = []; for (var i = 0; i < 4001; i++) b.components[0].pads.push({ id: String(i + 1), u: 0.5, v: 0.5, w_mm: 1, h_mm: 1 });
  check('焊盘 > 4000 被拒绝', !U.validateBoardData(b).ok);
  b = clone(); b.components[0].footprint = new Array(2100000).join('x');
  check('大小 > 2,000,000 字节被拒绝', !U.validateBoardData(b).ok);
  b = clone(); b.side = 'X';
  check('非法 side 被拒绝', !U.validateBoardData(b).ok);
  b = clone(); b.components[0].type = 'bogus';
  check('非法类型被拒绝', !U.validateBoardData(b).ok);
  check('null / 数组 / 字符串不抛出且被拒绝', !U.validateBoardData(null).ok && !U.validateBoardData([]).ok && !U.validateBoardData('x').ok);
  check('BOM 被去除', U.stripBom('\ufeffabc') === 'abc');
})();

// 4. 上传流程（mock fetch）
function run(statuses, calls) {
  var i = 0;
  return U.uploadBoard({ baseUrl: 'https://example.invalid/', anonKey: 'TEST_KEY' }, demo, {
    randomBytes: rnd,
    fetch: function (url, init) {
      calls.push({ url: url, init: init });
      var s = statuses[Math.min(i++, statuses.length - 1)];
      if (s === 'throw') return Promise.reject(new Error('boom'));
      return Promise.resolve({ status: s });
    }
  });
}
Promise.resolve().then(function () {
  var calls = [];
  return run([201], calls).then(function (r) {
    check('首次 201 成功并返回合法短码', r.ok && U.isValidShortCode(r.code) && r.attempts === 1);
    var req = calls[0];
    var body = JSON.parse(req.init.body);
    check('请求地址为 /rest/v1/boards 且去掉了末尾斜杠', req.url === 'https://example.invalid/rest/v1/boards');
    check('请求只带 apikey 与 Bearer 头', req.init.headers.apikey === 'TEST_KEY' && req.init.headers.Authorization === 'Bearer TEST_KEY');
    check('请求体仅含 code 与 board_json，且无网络名', Object.keys(body).sort().join() === 'board_json,code' && !/"net/i.test(req.init.body));
  });
}).then(function () {
  var calls = [];
  return run([409, 409, 201], calls).then(function (r) {
    check('409 两次后重试成功（3 次尝试）', r.ok && r.attempts === 3 && calls.length === 3);
    check('重试使用了不同短码', new Set(calls.map(function (c) { return JSON.parse(c.init.body).code; })).size === 3);
  });
}).then(function () {
  var calls = [];
  return run([409], calls).then(function (r) {
    check('连续 409 共 5 次后失败，不再继续', !r.ok && r.attempts === 5 && calls.length === 5, JSON.stringify(r));
  });
}).then(function () {
  var calls = [];
  return run([401], calls).then(function (r) {
    check('401 立即失败并给出提示，不重试', !r.ok && calls.length === 1 && /RLS|密钥/.test(r.reason));
  });
}).then(function () {
  return run(['throw'], []).then(function (r) { check('网络异常返回 ok:false 不抛出', !r.ok && /网络错误/.test(r.reason)); });
}).then(function () {
  return U.uploadBoard({ baseUrl: 'http://x', anonKey: 'k' }, demo, { fetch: function () { return Promise.resolve({ status: 201 }); } })
    .then(function (r) { check('非 https 地址被拒绝', !r.ok); });
}).then(function () {
  var bad = JSON.parse(JSON.stringify(demo)); bad.components[0].net = 'GND';
  var called = 0;
  return U.uploadBoard({ baseUrl: 'https://example.invalid', anonKey: 'k' }, bad, { fetch: function () { called++; return Promise.resolve({ status: 201 }); } })
    .then(function (r) { check('校验失败时不发请求', !r.ok && called === 0); });
}).then(function () {
  console.log(failed === 0 ? '\n全部通过' : '\n失败 ' + failed + ' 项');
  process.exitCode = failed === 0 ? 0 : 1;
});
