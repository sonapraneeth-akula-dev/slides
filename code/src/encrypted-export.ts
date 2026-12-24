export const PBKDF2_ITERATIONS = 210_000;

export interface EncryptedExportEnvelope {
  readonly v: 1;
  readonly alg: 'AES-256-GCM';
  readonly kdf: 'PBKDF2-SHA256';
  readonly iterations: number;
  readonly salt: string;
  readonly iv: string;
  readonly ciphertext: string;
}

export interface EncryptedHtmlPayload {
  readonly title: string;
  readonly fullCss: string;
  readonly renderedInnerHtml: string;
  readonly loop: boolean;
}

export function normalizeExportPassphrase(raw: unknown): string | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') {
    throw new Error('Passphrase must be text.');
  }
  if (raw.length < 4 || raw.length > 256) {
    throw new Error('Passphrase must be between 4 and 256 characters.');
  }
  return raw;
}

function bytesToBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const buf = Buffer.from(b64, 'base64');
  const out = new Uint8Array(new ArrayBuffer(buf.byteLength));
  out.set(buf);
  return out;
}

async function deriveAesGcmKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
  usage: 'encrypt' | 'decrypt',
): Promise<CryptoKey> {
  const rawPass = new TextEncoder().encode(passphrase);
  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    rawPass,
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return globalThis.crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

export async function encryptHtmlPayload(
  payload: EncryptedHtmlPayload,
  passphrase: string,
): Promise<EncryptedExportEnvelope> {
  const validPass = normalizeExportPassphrase(passphrase);
  if (!validPass) {
    throw new Error('Passphrase must be between 4 and 256 characters.');
  }
  const salt = new Uint8Array(new ArrayBuffer(16));
  const iv = new Uint8Array(new ArrayBuffer(12));
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const key = await deriveAesGcmKey(validPass, salt, PBKDF2_ITERATIONS, 'encrypt');
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encryptedBuffer = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plaintext,
  );

  return {
    v: 1,
    alg: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
  };
}

export async function decryptHtmlPayload(
  envelope: EncryptedExportEnvelope,
  passphrase: string,
): Promise<EncryptedHtmlPayload> {
  if (
    envelope.v !== 1 ||
    envelope.alg !== 'AES-256-GCM' ||
    envelope.kdf !== 'PBKDF2-SHA256' ||
    !Number.isInteger(envelope.iterations) ||
    envelope.iterations < 10_000
  ) {
    throw new Error('Unsupported encrypted export envelope.');
  }
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);
  const key = await deriveAesGcmKey(passphrase, salt, envelope.iterations, 'decrypt');
  const plainBuffer = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertext,
  );
  const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plainBuffer)) as EncryptedHtmlPayload;
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    typeof parsed.title !== 'string' ||
    typeof parsed.fullCss !== 'string' ||
    typeof parsed.renderedInnerHtml !== 'string'
  ) {
    throw new Error('Decrypted payload is malformed.');
  }
  return parsed;
}

export function buildEncryptedExportHtml(
  envelope: EncryptedExportEnvelope,
  viewerControlScript: string,
  inlineFaviconHref: string,
): string {
  const safeEnvelope = JSON.stringify(envelope).replace(/</g, '\\u003c');
  const safeViewerFn = viewerControlScript.replace(/<\/script/gi, '<\\/script');
  return `<!doctype html>
<html lang="en" data-encrypted="true">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; media-src data:; font-src data:; frame-src 'self' data: about:; style-src 'unsafe-inline'; script-src 'unsafe-inline'" />
  <link rel="icon" type="image/svg+xml" href="${inlineFaviconHref}" />
  <title>Protected Presentation</title>
  <style id="unlock-shell-style">
    * { box-sizing: border-box; }
    body.unlock-shell { margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 24px; background: #0b111c; color: #f8fafc; font-family: system-ui, -apple-system, sans-serif; }
    .unlock-card { width: min(100%, 420px); padding: 28px; border: 1px solid #334155; background: #0f172a; box-shadow: 0 20px 50px rgba(0,0,0,0.45); }
    .unlock-card h1 { margin: 0 0 8px; font-size: 20px; }
    .unlock-card p { margin: 0 0 18px; color: #94a3b8; font-size: 14px; line-height: 1.5; }
    .unlock-card label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 6px; color: #cbd5e1; }
    .unlock-card input { width: 100%; min-height: 38px; padding: 8px 10px; border: 1px solid #475569; background: #020617; color: #f8fafc; font-size: 14px; }
    .unlock-card button { margin-top: 14px; width: 100%; min-height: 38px; border: 1px solid #2563eb; background: #2563eb; color: #fff; font-weight: 600; font-size: 14px; cursor: pointer; }
    .unlock-card button:disabled { opacity: 0.6; cursor: default; }
    .unlock-error { margin-top: 12px; color: #fca5a5; font-size: 13px; min-height: 18px; }
  </style>
</head>
<body class="unlock-shell">
  <form id="unlock-form" class="unlock-card" autocomplete="off">
    <h1>Protected presentation</h1>
    <p>Enter the passphrase to decrypt this presentation locally in your browser. Nothing leaves your device.</p>
    <label for="unlock-passphrase">Passphrase</label>
    <input id="unlock-passphrase" type="password" required autocomplete="current-password" autofocus />
    <button id="unlock-submit" type="submit">Unlock presentation</button>
    <div id="unlock-error" class="unlock-error" role="alert" aria-live="polite"></div>
  </form>
  <script id="slides-encrypted-envelope" type="application/json">${safeEnvelope}</script>
  <script>
    (() => {
      const activateViewer = () => ${safeViewerFn};
      const form = document.getElementById('unlock-form');
      const input = document.getElementById('unlock-passphrase');
      const submitBtn = document.getElementById('unlock-submit');
      const errEl = document.getElementById('unlock-error');
      const rawJson = document.getElementById('slides-encrypted-envelope')?.textContent || '';
      const fromB64 = b64 => {
        const bin = atob(b64);
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        return arr;
      };
      if (!globalThis.crypto || !globalThis.crypto.subtle) {
        errEl.textContent = 'WebCrypto unavailable: open this file directly on disk or over HTTPS/localhost.';
        submitBtn.disabled = true;
        return;
      }
      form.addEventListener('submit', async ev => {
        ev.preventDefault();
        const pass = input.value;
        if (!pass) return;
        submitBtn.disabled = true;
        errEl.textContent = '';
        try {
          const env = JSON.parse(rawJson);
          const baseKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
          const aesKey = await crypto.subtle.deriveKey(
            { name: 'PBKDF2', salt: fromB64(env.salt), iterations: env.iterations, hash: 'SHA-256' },
            baseKey,
            { name: 'AES-GCM', length: 256 },
            false,
            ['decrypt']
          );
          const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(env.iv) }, aesKey, fromB64(env.ciphertext));
          const payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plainBuf));
          document.title = payload.title || 'Presentation';
          document.documentElement.removeAttribute('data-encrypted');
          document.getElementById('unlock-shell-style')?.remove();
          const styleEl = document.createElement('style');
          styleEl.textContent = payload.fullCss;
          document.head.appendChild(styleEl);
          document.body.className = 'export-body';
          document.body.replaceChildren();
          const header = document.createElement('header');
          header.className = 'export-toolbar';
          const titleStrong = document.createElement('strong');
          titleStrong.textContent = payload.title || 'Presentation';
          const counter = document.createElement('span');
          counter.id = 'export-counter';
          const mkBtn = (id, label, pressed) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.id = id;
            b.textContent = label;
            if (pressed !== undefined) b.setAttribute('aria-pressed', pressed);
            return b;
          };
          header.append(
            titleStrong,
            counter,
            mkBtn('export-prev', 'Previous'),
            mkBtn('export-next', 'Next'),
            mkBtn('export-autoplay', 'Auto-play', 'false'),
            mkBtn('export-mode', 'Continuous view')
          );
          const main = document.createElement('main');
          main.id = 'export-deck';
          main.className = 'export-deck';
          if (payload.loop) main.setAttribute('data-loop', 'true');
          main.innerHTML = payload.renderedInnerHtml;
          document.body.append(header, main);
          activateViewer();
        } catch {
          errEl.textContent = 'Incorrect passphrase. Please try again.';
          submitBtn.disabled = false;
          input.select();
        }
      });
    })();
  </script>
</body>
</html>`;
}
