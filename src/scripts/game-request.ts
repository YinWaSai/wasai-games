import { SITE } from '../config/site';
import { REQUESTS } from '../config/requests.js';

const copy = SITE.gameRequests;
const form = document.querySelector<HTMLFormElement>('#game-request-form');
const game = document.querySelector<HTMLInputElement>('#request-game');
const contactType = document.querySelector<HTMLSelectElement>('#request-contact-type');
const contact = document.querySelector<HTMLInputElement>('#request-contact');
const fields = document.querySelector<HTMLFieldSetElement>('#game-request-fields');
const submit = document.querySelector<HTMLButtonElement>('#request-submit');
const status = document.querySelector<HTMLElement>('#request-status');
const success = document.querySelector<HTMLElement>('#request-success');

if (form && game && contactType && contact && fields && submit && status && success) {
  let submitting = false;
  let lastPayload = '';
  let requestId = '';
  const patterns = { qq: /^[1-9]\d{4,11}$/, wechat: /^[a-zA-Z][-_a-zA-Z0-9]{5,19}$/, email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ };
  type ContactType = keyof typeof patterns;
  const selectedType = () => contactType.value as ContactType;

  function updateContact() {
    const type = selectedType();
    const hint = copy.contactHints[type];
    contact!.type = type === 'email' ? 'email' : 'text';
    contact!.inputMode = type === 'qq' ? 'numeric' : type === 'email' ? 'email' : 'text';
    contact!.maxLength = type === 'qq' ? 12 : type === 'wechat' ? 20 : 254;
    contact!.placeholder = hint.placeholder;
    contact!.setCustomValidity('');
    document.querySelector('#request-contact-hint')!.textContent = hint.hint;
  }
  contactType.addEventListener('change', updateContact);
  contact.addEventListener('input', () => contact.setCustomValidity(''));
  game.addEventListener('input', () => game.setCustomValidity(''));
  updateContact();
  submit.disabled = false;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submitting) return;
    game.setCustomValidity(game.value.trim() ? '' : copy.invalidGame);
    const type = selectedType();
    contact.setCustomValidity(patterns[type]?.test(contact.value.trim()) ? '' : copy.contactHints[type].invalid);
    if (!form.reportValidity()) return;
    const values = new FormData(form);
    const payload = { game: game.value.trim(), contactType: type, contact: contact.value.trim(), notes: String(values.get('notes') || '').trim(), website: String(values.get('website') || '') };
    const serialized = JSON.stringify(payload);
    if (serialized !== lastPayload || !requestId) {
      requestId = crypto.randomUUID();
      lastPayload = serialized;
    }
    submitting = true;
    fields.disabled = true;
    submit.textContent = copy.submitting;
    form.setAttribute('aria-busy', 'true');
    status.textContent = '';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const response = await fetch(REQUESTS.endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
        body: JSON.stringify({ id: requestId, ...payload }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof result?.message === 'string' ? result.message : copy.unavailable);
      if (result?.id !== requestId || !Number.isFinite(Date.parse(result?.replyDueAt)) || !Number.isFinite(Date.parse(result?.createdAt))) throw new Error(copy.networkError);
      document.querySelector('#request-deadline')!.textContent = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(result.replyDueAt));
      document.querySelector('#request-receipt')!.textContent = result.id;
      form.reset();
      form.hidden = true;
      success.hidden = false;
      document.querySelector<HTMLElement>('#request-success-title')!.focus();
      requestId = '';
      lastPayload = '';
    } catch (error) {
      status.textContent = error instanceof Error && error.name !== 'AbortError' && error.name !== 'TypeError' ? error.message : copy.networkError;
    } finally {
      clearTimeout(timer);
      submitting = false;
      fields.disabled = false;
      submit.textContent = copy.submit;
      form.removeAttribute('aria-busy');
    }
  });

  document.querySelector('#request-another')?.addEventListener('click', () => {
    success.hidden = true;
    form.hidden = false;
    status.textContent = '';
    updateContact();
    game.focus();
  });
}
