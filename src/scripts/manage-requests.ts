import { MANAGE_REQUESTS as copy } from '../config/manage-requests';
import { REQUESTS } from '../config/requests.js';

type RequestStatus = 'pending' | 'replied';
type RequestFilter = RequestStatus | 'all';
type GameRequest = {
  id: string;
  game: string;
  contactType: 'qq' | 'wechat' | 'email';
  contact: string;
  notes: string;
  status: RequestStatus;
  createdAt: string;
  replyDueAt: string;
  repliedAt: string | null;
};
type RequestList = {
  items: GameRequest[];
  page: number;
  total: number;
  pageSize: number;
  pendingCount: number;
  overdueCount: number;
};

const manager = document.querySelector<HTMLElement>('[data-request-manager]');

if (manager) {
  const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  const filter = get<HTMLSelectElement>('requests-filter');
  const refresh = get<HTMLButtonElement>('requests-refresh');
  const previous = get<HTMLButtonElement>('requests-previous');
  const next = get<HTMLButtonElement>('requests-next');
  const retry = get<HTMLButtonElement>('requests-retry');
  const status = get('requests-status');
  const list = get('requests-list');
  const empty = get('requests-empty');
  const error = get('requests-error');
  const pagination = get('requests-pagination');
  const format = (template: string, values: Record<string, string | number>) => template.replace(/\{(\w+)\}/g, (match, key) => String(values[key] ?? match));
  const dateTime = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });
  const time = (value: string) => dateTime.format(new Date(value));
  const node = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  let page = 1;
  let totalPages = 1;
  let busy = false;

  function setBusy(value: boolean) {
    busy = value;
    manager!.setAttribute('aria-busy', String(value));
    for (const control of [filter, refresh, previous, next, retry]) control.disabled = value;
    if (!value) {
      previous.disabled = page <= 1;
      next.disabled = page >= totalPages;
    }
  }

  function clearList() {
    list.replaceChildren();
    list.hidden = true;
    empty.hidden = true;
    pagination.hidden = true;
    get('requests-pending').textContent = '—';
    get('requests-overdue').textContent = '—';
  }

  function showError(message: string) {
    clearList();
    get('requests-error-text').textContent = message;
    error.hidden = false;
    status.textContent = copy.failedStatus;
  }

  async function fetchJson(url: string, init: RequestInit = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(url, {
        ...init,
        credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
        headers: { Accept: 'application/json', ...init.headers },
      });
      if (response.status === 401) throw new Error(copy.unauthorized);
      if (!response.ok) {
        let message = copy.failed;
        try {
          const detail = await response.json();
          if (typeof detail.message === 'string') message = detail.message;
        } catch { /* Upstream may return HTML rather than JSON. */ }
        throw new Error(message);
      }
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  function isItem(item: unknown): item is GameRequest {
    if (!item || typeof item !== 'object') return false;
    const row = item as Record<string, unknown>;
    return typeof row.id === 'string' && typeof row.game === 'string' &&
      ['qq', 'wechat', 'email'].includes(String(row.contactType)) && typeof row.contact === 'string' &&
      typeof row.notes === 'string' && ['pending', 'replied'].includes(String(row.status)) &&
      typeof row.createdAt === 'string' && Number.isFinite(Date.parse(row.createdAt)) &&
      typeof row.replyDueAt === 'string' && Number.isFinite(Date.parse(row.replyDueAt)) &&
      (row.repliedAt === null || (typeof row.repliedAt === 'string' && Number.isFinite(Date.parse(row.repliedAt))));
  }

  function isList(data: unknown): data is RequestList {
    if (!data || typeof data !== 'object') return false;
    const value = data as Record<string, unknown>;
    return Array.isArray(value.items) && value.items.every(isItem) &&
      ['page', 'total', 'pageSize', 'pendingCount', 'overdueCount'].every((key) => Number.isSafeInteger(value[key]) && Number(value[key]) >= 0) &&
      Number(value.page) >= 1 && Number(value.pageSize) >= 1;
  }

  async function copyContact(contact: string) {
    try {
      await navigator.clipboard.writeText(contact);
      status.textContent = copy.copied;
    } catch {
      status.textContent = copy.copyFailed;
    }
  }

  function render(data: RequestList) {
    page = data.page;
    totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));
    get('requests-pending').textContent = String(data.pendingCount);
    get('requests-overdue').textContent = String(data.overdueCount);
    for (const item of data.items) {
      const card = node('li', 'request-card');
      const heading = node('div', 'request-card-heading');
      const overdue = item.status === 'pending' && Date.parse(item.replyDueAt) < Date.now();
      const badge = node('span', `request-card-badge${overdue ? ' is-overdue' : item.status === 'replied' ? ' is-replied' : ''}`,
        overdue ? copy.overdue : copy[item.status]);
      heading.append(node('h3', undefined, item.game), badge);
      card.append(heading);
      if (item.notes) card.append(node('p', 'request-card-notes', item.notes));
      const contact = node('div', 'request-card-contact');
      const label = copy.contactTypes[item.contactType];
      const copyButton = node('button', 'btn btn-ghost request-card-copy', copy.copy);
      copyButton.type = 'button';
      copyButton.setAttribute('aria-label', format(copy.copyLabel, { type: label }));
      copyButton.addEventListener('click', () => { void copyContact(item.contact); });
      contact.append(node('span', 'request-card-contact-label', label), node('span', 'request-card-contact-value', item.contact), copyButton);
      card.append(contact);
      const meta = node('div', 'request-card-meta');
      const submitted = node('time', undefined, format(copy.submittedAt, { time: time(item.createdAt) }));
      submitted.dateTime = item.createdAt;
      const due = node('time', overdue ? 'is-overdue' : undefined, format(copy.dueAt, { time: time(item.replyDueAt) }));
      due.dateTime = item.replyDueAt;
      meta.append(submitted, due);
      if (item.repliedAt) {
        const replied = node('time', undefined, format(copy.repliedAt, { time: time(item.repliedAt) }));
        replied.dateTime = item.repliedAt;
        meta.append(replied);
      }
      card.append(meta);
      const action = node('button', 'btn btn-ghost request-card-action', item.status === 'pending' ? copy.markReplied : copy.markPending);
      action.type = 'button';
      action.addEventListener('click', () => { void updateStatus(item, action); });
      card.append(action);
      list.append(card);
    }
    list.hidden = !data.items.length;
    if (!data.items.length) {
      empty.textContent = copy.empty[filter.value as RequestFilter];
      empty.hidden = false;
    }
    pagination.hidden = data.total === 0;
    get('requests-page').textContent = format(copy.page, { page, pages: totalPages, total: data.total });
  }

  async function refreshList(targetPage: number) {
    const params = new URLSearchParams({ status: filter.value, page: String(targetPage) });
    let data: unknown = await fetchJson(`${REQUESTS.adminEndpoint}?${params}`);
    if (!isList(data)) throw new Error(copy.invalidResponse);
    const lastPage = Math.max(1, Math.ceil(data.total / data.pageSize));
    if (data.page > lastPage) {
      params.set('page', String(lastPage));
      data = await fetchJson(`${REQUESTS.adminEndpoint}?${params}`);
      if (!isList(data)) throw new Error(copy.invalidResponse);
    }
    list.replaceChildren();
    render(data);
  }

  async function load(targetPage = page) {
    if (busy) return;
    setBusy(true);
    clearList();
    error.hidden = true;
    status.textContent = copy.loading;
    try {
      await refreshList(targetPage);
      status.textContent = format(copy.updated, { time: time(new Date().toISOString()) });
    } catch (cause) {
      showError(cause instanceof Error && cause.name === 'AbortError' ? copy.timeout : cause instanceof Error ? cause.message : copy.failed);
    } finally {
      setBusy(false);
    }
  }

  async function updateStatus(item: GameRequest, action: HTMLButtonElement) {
    if (busy) return;
    const nextStatus: RequestStatus = item.status === 'pending' ? 'replied' : 'pending';
    setBusy(true);
    for (const button of list.querySelectorAll<HTMLButtonElement>('button')) button.disabled = true;
    action.textContent = copy.marking;
    error.hidden = true;
    status.textContent = copy.updating;
    let saved = false;
    try {
      const data = await fetchJson(REQUESTS.adminEndpoint, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, status: nextStatus }),
      });
      if (!isItem(data.item) || data.item.id !== item.id || data.item.status !== nextStatus) throw new Error(copy.invalidResponse);
      saved = true;
      clearList();
      await refreshList(page);
      status.textContent = format(copy.marked, { status: copy[nextStatus] });
    } catch (cause) {
      const message = saved ? copy.reloadFailed : cause instanceof Error && cause.message === copy.unauthorized
        ? copy.unauthorized : copy.uncertainUpdate;
      showError(message);
    } finally {
      setBusy(false);
    }
  }

  filter.addEventListener('change', () => { void load(1); });
  refresh.addEventListener('click', () => { void load(); });
  retry.addEventListener('click', () => { void load(); });
  previous.addEventListener('click', () => { void load(page - 1); });
  next.addEventListener('click', () => { void load(page + 1); });
  void load(1);
}
