import express from 'express';
import https from 'node:https';
import http from 'node:http';
import { randomBytes, X509Certificate } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

// Keep pairing credentials outside the repository and all served directories.
export function homeIdentity(parent, host) {
  const folder = path.join(parent, host);
  if (!existsSync(folder)) {
    mkdirSync(parent, { recursive: true, mode: 0o700 });
    const cwd = mkdtempSync(path.join(parent, 'pair-'));
    const bundled = path.join(process.env.ProgramFiles || '', 'Git/usr/bin/openssl.exe');
    const openssl = existsSync(bundled) ? bundled : 'openssl';
    const password = randomBytes(16).toString('hex');
    function run(args) {
      const result = spawnSync(openssl, args, { cwd, env: { ...process.env, MPF_PAIR_PASS: password }, stdio: 'pipe' });
      if (result.error || result.status !== 0) throw new Error('Could not create phone certificates. Install OpenSSL or Git for Windows.');
    }
    try {
      writeFileSync(path.join(cwd, 'request.cnf'), '[req]\ndistinguished_name=dn\n[dn]\n');
      const request = ['req', '-config', 'request.cnf', '-newkey', 'rsa:2048', '-nodes', '-sha256'];
      run([...request, '-x509', '-days', '366', '-subj', '/CN=Momelo Home',
        '-keyout', 'issuer.key', '-out', 'home-ca.crt', '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0',
        '-addext', 'keyUsage=critical,keyCertSign']);
      run([...request, '-new', '-subj', '/CN=Momelo Home Server', '-keyout', 'server.key', '-out', 'server.csr']);
      writeFileSync(path.join(cwd, 'server.ext'), 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:' + host);
      run(['x509', '-req', '-in', 'server.csr', '-CA', 'home-ca.crt', '-CAkey', 'issuer.key', '-set_serial', '1',
        '-days', '365', '-sha256', '-extfile', 'server.ext', '-out', 'server.crt']);
      unlinkSync(path.join(cwd, 'issuer.key'));
      run([...request, '-x509', '-days', '365',
        '-subj', '/CN=Momelo-phone', '-keyout', 'phone.key', '-out', 'phone.crt',
        '-addext', 'basicConstraints=critical,CA:FALSE', '-addext', 'keyUsage=critical,digitalSignature,keyEncipherment',
        '-addext', 'extendedKeyUsage=clientAuth']);
      run(['pkcs12', '-export', '-inkey', 'phone.key', '-in', 'phone.crt', '-out', 'phone.p12',
        '-keypbe', 'AES-256-CBC', '-certpbe', 'AES-256-CBC', '-macalg', 'sha256', '-passout', 'env:MPF_PAIR_PASS']);
      unlinkSync(path.join(cwd, 'phone.key'));
      renameSync(cwd, folder);
    } finally {
      if (path.dirname(cwd) === path.resolve(parent) && path.basename(cwd).startsWith('pair-') && existsSync(cwd)) rmSync(cwd, { recursive: true });
    }
    console.log('Phone certificate import password (save now):', password);
  }
  console.log('Install home-ca.crt and phone.p12 on your phone from', folder);
  const read = name => readFileSync(path.join(folder, name));
  return { cert: read('server.crt'), key: read('server.key'), ca: read('phone.crt') };
}

export function homeServer(identity, authority, dist, upstreamPort = 6502) {
  const pin = new X509Certificate(identity.ca).fingerprint256;
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    const origin = 'https://' + authority;
    const pathname = req.url.split('?')[0];
    if (/%(?:2e|2f|5c|25)/i.test(pathname) || pathname.split('/').some(part => part === '.' || part === '..')) return res.sendStatus(400);
    if (req.socket.getPeerCertificate().fingerprint256 !== pin || req.headers.host !== authority ||
        (req.headers.origin && req.headers.origin !== origin) ||
        (req.headers.referer && !req.headers.referer.startsWith(origin + '/')) ||
        ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site']) ||
        (!['GET', 'HEAD'].includes(req.method) && req.headers.origin !== origin) ||
        !/^\/(?!\/)/.test(req.url) || req.url.includes('\\')) return res.sendStatus(403);
    next();
  });
  app.use(express.static(dist, { index: false }));
  app.use((req, res) => {
    if (!/^\/(api|assets|outputs|i18n)(\/|\?|$)/.test(req.url)) {
      if (req.method === 'GET' && req.accepts('html')) return res.sendFile(path.join(dist, 'index.html'));
      return res.sendStatus(404);
    }
    const headers = {};
    for (const name of ['accept', 'content-type', 'content-length', 'cookie', 'x-csrf-token', 'range', 'if-none-match', 'accept-language']) {
      if (req.headers[name] !== undefined) headers[name] = req.headers[name];
    }
    if (req.headers.origin) headers.origin = 'http://127.0.0.1:' + upstreamPort;
    const proxy = http.request({ hostname: '127.0.0.1', port: upstreamPort, path: req.url, method: req.method, headers }, reply => {
      res.writeHead(reply.statusCode, reply.headers);
      reply.on('error', () => res.destroy());
      reply.pipe(res);
    });
    res.on('close', () => proxy.destroy());
    proxy.on('error', () => res.headersSent ? res.destroy() : res.sendStatus(502));
    req.pipe(proxy);
  });
  return https.createServer({ ...identity, requestCert: true, rejectUnauthorized: true, minVersion: 'TLSv1.2' }, app);
}
