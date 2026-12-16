/**
 * Dialog konfirmasi dan dialog masuk (login) bergaya neo-brutalist.
 */

export function confirmDialog({ title, message, confirmLabel = 'Ya, lanjutkan' }) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-box" role="dialog" aria-modal="true">
        <h3 class="card-title">${title}</h3>
        <p style="margin:12px 0;">${message}</p>
        <div class="modal-actions">
          <button id="mdl-cancel" class="btn btn-sm" type="button">Batal</button>
          <button id="mdl-ok" class="btn btn-sm active-btn" type="button">${confirmLabel}</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);

    function close(val) {
      backdrop.remove();
      resolve(val);
    }

    backdrop.querySelector('#mdl-cancel').addEventListener('click', () => close(false));
    backdrop.querySelector('#mdl-ok').addEventListener('click', () => close(true));
  });
}

export function openLoginDialog() {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-box" role="dialog" aria-modal="true">
        <h3 class="card-title">Masuk ke sistem HMI</h3>
        <form id="login-form" style="display:flex;flex-direction:column;gap:10px;margin-top:12px;">
          <label>
            <div class="meta-time">Nama pengguna</div>
            <input id="login-user" class="input-std" style="width:100%;" required autocomplete="username" />
          </label>
          <label>
            <div class="meta-time">Kata sandi</div>
            <input id="login-pass" class="input-std" style="width:100%;" type="password" required autocomplete="current-password" />
          </label>
          <div id="login-err" class="meta-time hidden" style="color:var(--red);font-weight:700;"></div>
          <div class="modal-actions">
            <button id="login-cancel" class="btn btn-sm" type="button">Batal</button>
            <button class="btn btn-sm active-btn" type="submit">Masuk</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(backdrop);

    const form = backdrop.querySelector('#login-form');
    const errEl = backdrop.querySelector('#login-err');
    backdrop.querySelector('#login-cancel').addEventListener('click', () => {
      backdrop.remove();
      resolve(null);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errEl.classList.add('hidden');
      const username = backdrop.querySelector('#login-user').value.trim();
      const password = backdrop.querySelector('#login-pass').value;

      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password }),
        });
        const data = await res.json();
        if (!res.ok) {
          errEl.textContent = data.error || 'Gagal masuk';
          errEl.classList.remove('hidden');
          return;
        }
        backdrop.remove();
        resolve(data.user);
      } catch {
        errEl.textContent = 'Kesalahan jaringan';
        errEl.classList.remove('hidden');
      }
    });
  });
}
