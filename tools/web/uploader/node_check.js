#!/usr/bin/env node
/*
 * 浏览器端 Parser 的 Node 命令行包装（供一致性对比测试使用）。
 *
 * 输入（stdin）二选一：
 *   1) 原始 .kicad_pcb 文本，板面由参数 --side F.Cu|B.Cu 或第一个位置参数给出，缺省 B.Cu；
 *   2) JSON 信封 {"text": "<pcb 文本>", "side": "F.Cu|B.Cu"}（首个非空白字符为 '{' 时按此处理）。
 * 输出（stdout）：Board_Data JSON（缩进 2 空格）。警告写入 stderr，不影响 stdout。
 * 退出码：0 成功；1 解析失败 / 无 Edge.Cuts / 输入异常；2 板面取值非法（与 Python 版一致）。
 */
'use strict';

var parser = require('./parser.js');

function readStdin() {
  var fs = require('fs');
  var chunks = [];
  var buf = Buffer.alloc(65536);
  for (;;) {
    var n;
    try {
      n = fs.readSync(0, buf, 0, buf.length, null);
    } catch (e) {
      if (e.code === 'EAGAIN') continue;
      if (e.code === 'EOF') break;
      throw e;
    }
    if (n === 0) break;
    chunks.push(Buffer.from(buf.subarray(0, n)));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseArgs(argv) {
  var side = null;
  for (var i = 0; i < argv.length; i++) {
    if (argv[i] === '--side' && i + 1 < argv.length) {
      side = argv[i + 1];
      i += 1;
    } else if (argv[i].indexOf('--side=') === 0) {
      side = argv[i].slice('--side='.length);
    } else if (argv[i].charAt(0) !== '-' && side === null) {
      side = argv[i];
    }
  }
  return side;
}

function main() {
  var input;
  try {
    input = readStdin();
  } catch (e) {
    process.stderr.write('错误：无法读取标准输入：' + e.message + '\n');
    return 1;
  }

  var text = input;
  var side = parseArgs(process.argv.slice(2));
  if (/^\s*\{/.test(input)) {
    try {
      var env = JSON.parse(input);
      if (typeof env.text !== 'string') throw new Error('缺少字符串字段 text');
      text = env.text;
      if (env.side !== undefined && env.side !== null) side = env.side;
    } catch (e) {
      process.stderr.write('错误：JSON 输入无效：' + e.message + '\n');
      return 1;
    }
  }

  try {
    var data = parser.parseBoard(text, side === null ? parser.DEFAULT_SIDE : side);
    process.stdout.write(JSON.stringify(data, null, 2) + '\n');
    parser.collectWarnings(data).forEach(function (w) {
      process.stderr.write('警告：' + w + '\n');
    });
    return 0;
  } catch (e) {
    if (e instanceof parser.SideError) {
      process.stderr.write('错误：' + e.message + '\n');
      return 2;
    }
    if (e instanceof parser.NoEdgeCutsError) {
      process.stderr.write('错误：PCB 不含任何 Edge.Cuts 图元，无法确定板框\n');
      return 1;
    }
    process.stderr.write('错误：无法解析 PCB：' + (e && e.message ? e.message : String(e)) + '\n');
    return 1;
  }
}

process.exitCode = main();
