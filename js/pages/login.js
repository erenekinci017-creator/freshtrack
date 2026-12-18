/* FreshTrack — Sign in & Register page (Screen A) */
(async function () {
  // Already signed in → go straight to the dashboard
  try {
    const current = await FT.store.getCurrentUser();
    if (current && current.approved) {
      window.location.replace('dashboard.html');
      return;
    }
    if (current) await FT.store.signOut();     // signed in but still waiting for approval
  } catch (err) {
    document.getElementById('signinError').textContent = err.message;
    document.getElementById('signinError').classList.remove('d-none');
  }
  FT.ui.showFlash();

  const EMAIL_RE = FT.config.patterns.email;

  function setBusy(form, busy) {
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = busy;
    btn.querySelector('.spinner-border').classList.toggle('d-none', !busy);
  }

  function mark(input, ok) {
    input.classList.toggle('is-invalid', !ok);
    return ok;
  }

  function showError(box, message) {
    box.textContent = message;
    box.classList.toggle('d-none', !message);
  }

  /* ---------- sign in ---------- */
  const signinForm = document.getElementById('signinForm');
  const signinError = document.getElementById('signinError');

  signinForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = signinForm.email;
    const password = signinForm.password;
    const valid = [mark(email, EMAIL_RE.test(email.value.trim())), mark(password, password.value.length >= 6)].every(Boolean);
    showError(signinError, '');
    if (!valid) return;

    setBusy(signinForm, true);
    try {
      await FT.store.signIn(email.value, password.value);
      window.location.href = 'dashboard.html';
    } catch (err) {
      showError(signinError, err.message);
      setBusy(signinForm, false);
    }
  });

  /* ---------- register ---------- */
  const registerForm = document.getElementById('registerForm');
  const registerError = document.getElementById('registerError');

  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = registerForm;
    const valid = [
      mark(f.full_name, f.full_name.value.trim().length >= 3),
      mark(f.email, EMAIL_RE.test(f.email.value.trim())),
      mark(f.password, f.password.value.length >= 6),
      mark(f.password2, f.password2.value.length > 0 && f.password2.value === f.password.value)
    ].every(Boolean);
    showError(registerError, '');
    if (!valid) return;

    setBusy(f, true);
    try {
      const user = await FT.store.signUp({ full_name: f.full_name.value, email: f.email.value, password: f.password.value });
      if (!user) {
        // Supabase "Confirm email" is on: the user must click the link in the email first
        f.reset();
        setBusy(f, false);
        const ok = document.getElementById('registerSuccess');
        ok.textContent = 'Account created. Check your inbox and click the confirmation link, then sign in.';
        ok.classList.remove('d-none');
        return;
      }
      if (user.pending) {
        f.reset();
        setBusy(f, false);
        const ok = document.getElementById('registerSuccess');
        ok.textContent = 'Account created. A store manager must approve it before you can sign in. Ask your manager to open the Team page and press Approve.';
        ok.classList.remove('d-none');
        return;
      }
      FT.ui.flash('Account created. Welcome to FreshTrack!', 'success');
      window.location.href = 'dashboard.html';
    } catch (err) {
      showError(registerError, err.message);
      setBusy(f, false);
    }
  });

  // Clear the red state as soon as the user fixes a field
  document.querySelectorAll('#signinForm input, #registerForm input').forEach(input => {
    input.addEventListener('input', () => input.classList.remove('is-invalid'));
  });

  // Open the Register tab: header button, "Create a staff account" link or index.html#register
  function showRegister(e) {
    if (e) e.preventDefault();
    if (window.bootstrap) bootstrap.Tab.getOrCreateInstance(document.getElementById('register-tab')).show();
    document.getElementById('regName').focus({ preventScroll: true });
    document.querySelector('.ft-auth-card').scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
  }
  document.getElementById('openRegister').addEventListener('click', showRegister);
  document.getElementById('toRegister').addEventListener('click', showRegister);
  if (window.location.hash === '#register') showRegister();
})();
