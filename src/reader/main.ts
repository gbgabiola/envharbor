import { readBackup } from '../lib/backup';
const form = document.querySelector<HTMLFormElement>('#reader-form')!;
const file = document.querySelector<HTMLInputElement>('#backup-file')!;
const credential = document.querySelector<HTMLInputElement>('#credential')!;
const recovery = document.querySelector<HTMLInputElement>('#recovery')!;
const error = document.querySelector<HTMLElement>('#reader-error')!;
const output = document.querySelector<HTMLElement>('#reader-output')!;
const submit = document.querySelector<HTMLButtonElement>('#reader-submit')!;
const status = document.querySelector<HTMLElement>('#reader-status')!;
let epoch = 0,
  lastActivity = Date.now();
function lock() {
  epoch++;
  output.replaceChildren();
  output.hidden = true;
  form.reset();
  status.textContent = 'Locked. Select a backup to read it locally.';
  error.textContent = '';
  submit.disabled = false;
}
document.querySelector('#lock')!.addEventListener('click', lock);
function checkIdle() {
  if (Date.now() - lastActivity >= 300_000) {
    lock();
    lastActivity = Date.now();
  }
}
for (const event of ['pointerdown', 'keydown', 'scroll'])
  window.addEventListener(
    event,
    () => {
      checkIdle();
      lastActivity = Date.now();
    },
    { passive: true },
  );
window.setInterval(checkIdle, 1000);
window.addEventListener('focus', checkIdle);
window.addEventListener('pagehide', lock);
document.addEventListener('visibilitychange', checkIdle);
form.addEventListener('submit', (event) => {
  event.preventDefault();
  const current = ++epoch;
  output.replaceChildren();
  output.hidden = true;
  error.textContent = '';
  const selected = file.files?.[0];
  if (!selected || selected.size > 10_485_760) {
    error.textContent = 'Choose an encrypted backup smaller than 10 MB.';
    return;
  }
  submit.disabled = true;
  const password = credential.value,
    useRecovery = recovery.checked;
  credential.value = '';
  void (async () => {
    try {
      const bundle = await readBackup(await selected.text(), password, useRecovery);
      if (current !== epoch) return;
      const heading = document.createElement('h2');
      heading.textContent = 'Your backed-up variables';
      output.append(heading);
      const date = document.createElement('p');
      date.textContent = 'Backup created ' + new Date(bundle.createdAt).toLocaleString();
      output.append(date);
      for (const environment of bundle.environments) {
        const service = bundle.services.find((s) => s.id === environment.service_id)!;
        const project = bundle.projects.find((p) => p.id === service.project_id)!;
        const section = document.createElement('section');
        const title = document.createElement('h3');
        title.textContent = project.name + ' / ' + service.name + ' / ' + environment.name;
        section.append(title);
        for (const variable of environment.variables) {
          const row = document.createElement('div');
          row.className = 'reader-row';
          const name = document.createElement('code');
          name.textContent = variable.key;
          const value = document.createElement('pre');
          value.textContent = '••••••••••••';
          const reveal = document.createElement('button');
          reveal.type = 'button';
          reveal.textContent = 'Reveal';
          reveal.setAttribute('aria-label', 'Reveal ' + variable.key);
          let shown = false;
          let timer: ReturnType<typeof setTimeout> | undefined;
          const hide = () => {
            shown = false;
            value.textContent = '••••••••••••';
            reveal.textContent = 'Reveal';
          };
          reveal.addEventListener('click', () => {
            if (timer) clearTimeout(timer);
            shown = !shown;
            value.textContent = shown ? variable.value : '••••••••••••';
            reveal.textContent = shown ? 'Hide' : 'Reveal';
            if (shown) timer = setTimeout(hide, 15_000);
          });
          const copy = document.createElement('button');
          copy.type = 'button';
          copy.textContent = 'Copy';
          copy.setAttribute('aria-label', 'Copy ' + variable.key);
          copy.addEventListener('click', () => {
            void navigator.clipboard
              .writeText(variable.value)
              .then(() => {
                status.textContent = 'Copied. Your clipboard contains a secret.';
              })
              .catch(() => {
                status.textContent = 'Clipboard unavailable. Reveal the value to copy manually.';
              });
          });
          row.append(name, value, reveal, copy);
          section.append(row);
        }
        output.append(section);
      }
      output.hidden = false;
      status.textContent =
        'Backup unlocked locally. Automatic lock after five minutes of inactivity.';
    } catch {
      if (current === epoch)
        error.textContent =
          'Unable to read this backup. Check the credential, format, and file integrity.';
    } finally {
      if (current === epoch) submit.disabled = false;
    }
  })();
});
