#!/usr/bin/env node
// 生成自签 CA 与服务器证书，供平板通过 HTTPS 安装 PWA。
// 用法：node scripts/gen-cert.mjs [--out <目录>]   默认写到 词典/userdata/tls/
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const outAt = argv.indexOf('--out');
const outDir = path.resolve(
  outAt >= 0 && argv[outAt + 1] ? argv[outAt + 1] : path.join(here, '..', '..', 'userdata', 'tls'),
);

/** 局域网 IPv4：平板要通过这些地址访问电脑 */
function lanAddresses() {
  const result = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list ?? []) {
      if (item.family === 'IPv4' && !item.internal) result.push(item.address);
    }
  }
  return result;
}

function openssl(args) {
  execFileSync('openssl', args, { stdio: ['ignore', 'pipe', 'pipe'] });
}

function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const addresses = lanAddresses();

  const extFile = path.join(outDir, 'server.ext');
  const san = [
    'DNS:localhost',
    'DNS:quickdict.local',
    'IP:127.0.0.1',
    ...addresses.map((ip) => `IP:${ip}`),
  ].join(',');
  fs.writeFileSync(
    extFile,
    [
      '[v3_req]',
      'basicConstraints = CA:FALSE',
      'keyUsage = digitalSignature, keyEncipherment',
      'extendedKeyUsage = serverAuth',
      `subjectAltName = ${san}`,
      '',
    ].join('\n'),
  );

  const caKey = path.join(outDir, 'ca.key');
  const caCrt = path.join(outDir, 'ca.crt');
  const serverKey = path.join(outDir, 'server.key');
  const serverCsr = path.join(outDir, 'server.csr');
  const serverCrt = path.join(outDir, 'server.crt');

  openssl([
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', caKey, '-out', caCrt,
    '-days', '3650', '-subj', '/CN=QuickDict Local CA',
  ]);
  openssl([
    'req', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', serverKey, '-out', serverCsr,
    '-subj', '/CN=quickdict.local',
  ]);
  // iOS 要求服务器证书有效期不超过 825 天
  openssl([
    'x509', '-req', '-in', serverCsr,
    '-CA', caCrt, '-CAkey', caKey, '-CAcreateserial',
    '-out', serverCrt, '-days', '825',
    '-extfile', extFile, '-extensions', 'v3_req',
  ]);

  fs.rmSync(serverCsr, { force: true });
  fs.rmSync(extFile, { force: true });
  fs.rmSync(path.join(outDir, 'ca.srl'), { force: true });

  console.log(`证书已写入 ${outDir}`);
  console.log(`  CA：${caCrt}`);
  console.log(`  服务器证书：${serverCrt}（SAN：${san}）`);
  for (const ip of addresses) console.log(`  平板访问地址：https://${ip}:8765`);
  console.log('把 ca.crt 传到平板并信任后，用上面的地址打开并安装 PWA。');
}

main();
