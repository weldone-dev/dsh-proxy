/**
 * Observable state for the proxy panel.
 *
 * The store is deliberately tiny: it calls the mounted `proxy` Remote
 * namespace, keeps the last password-free views and per-row test results, and
 * notifies React through `useSyncExternalStore`. It never sees a password:
 * create/update send one, list/get/test responses never carry one.
 */

/** Human text from a Remote failure envelope. */
function failureText(error) {
  if (error === null || typeof error !== 'object') return 'Неизвестная ошибка'
  if (typeof error.message === 'string' && error.message.length > 0) return error.message
  if (typeof error.code === 'string') return error.code
  return 'Неизвестная ошибка'
}

/** @returns {ProxyClientState} the empty snapshot. */
function initialState() {
  return {
    phase: 'loading',
    error: '',
    proxies: [],
    tests: {},
    notice: '',
    modal: null,
    saving: false,
    formError: '',
    deleteTarget: null,
    deleting: false,
  }
}

/**
 * @typedef {object} ProxyClientState
 * @property {'loading' | 'ready' | 'error'} phase
 * @property {string} error
 * @property {import('../registry.js').ProxyView[]} proxies
 * @property {Record<string, { status: 'running' | 'ok' | 'fail', result?: import('../probe.js').ProxyTestResult }>} tests
 * @property {string} notice
 * @property {{ mode: 'create' | 'edit', proxy: import('../registry.js').ProxyView | null } | null} modal
 * @property {boolean} saving
 * @property {string} formError
 * @property {import('../registry.js').ProxyView | null} deleteTarget
 * @property {boolean} deleting
 */

export class ProxyClientStore {
  #api

  #alive = true

  /** @type {Set<() => void>} */
  #listeners = new Set()

  /** @type {ProxyClientState} */
  #state

  /**
   * @param {{ list: () => Promise<any>, create: (input: object) => Promise<any>, update: (id: string, input: object) => Promise<any>, delete: (id: string) => Promise<any>, test: (id: string) => Promise<any> }} api - Remote-bound methods.
   */
  constructor(api) {
    this.#api = api
    this.#state = initialState()
    void this.refresh()
  }

  subscribe = (listener) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  getSnapshot = () => this.#state

  /** Stop publishing updates; the panel's effect owns this lifetime. */
  dispose() {
    this.#alive = false
    this.#listeners.clear()
  }

  /** @param {Partial<ProxyClientState>} patch - fields to replace. */
  #set(patch) {
    if (!this.#alive) return
    this.#state = { ...this.#state, ...patch }
    for (const listener of [...this.#listeners]) listener()
  }

  async refresh() {
    const hasRows = this.#state.proxies.length > 0
    this.#set({ phase: hasRows ? this.#state.phase : 'loading', error: '' })
    const result = await this.#api.list()
    if (!this.#alive) return
    if (!result.ok) {
      this.#set({ phase: 'error', error: failureText(result.error) })
      return
    }
    const proxies = Array.isArray(result.value) ? result.value : []
    /** @type {ProxyClientState['tests']} */
    const tests = {}
    for (const proxy of proxies) {
      const known = this.#state.tests[proxy.id]
      if (known !== undefined) tests[proxy.id] = known
    }
    this.#set({ phase: 'ready', error: '', proxies, tests })
  }

  /** Open the empty form. */
  openCreate() {
    this.#set({ modal: { mode: 'create', proxy: null }, formError: '' })
  }

  /**
   * Open the form prefilled from one view.
   * @param {import('../registry.js').ProxyView} proxy - row to edit.
   */
  openEdit(proxy) {
    this.#set({ modal: { mode: 'edit', proxy }, formError: '' })
  }

  closeModal() {
    if (this.#state.saving) return
    this.#set({ modal: null, formError: '' })
  }

  /**
   * Persist the form through `proxy/create` or `proxy/update`.
   * @param {object} input - normalized input/patch built by the form.
   * @returns {Promise<void>} resolution after the attempt.
   */
  async save(input) {
    const modal = this.#state.modal
    if (modal === null || this.#state.saving) return
    this.#set({ saving: true, formError: '' })
    const result = modal.mode === 'create'
      ? await this.#api.create(input)
      : await this.#api.update(modal.proxy.id, input)
    if (!this.#alive) return
    if (!result.ok) {
      this.#set({ saving: false, formError: failureText(result.error) })
      return
    }
    const saved = result.value
    const proxies = modal.mode === 'create'
      ? [...this.#state.proxies, saved]
      : this.#state.proxies.map(proxy => proxy.id === saved.id ? saved : proxy)
    // A changed endpoint invalidates any earlier health result for this row.
    const tests = { ...this.#state.tests }
    if (modal.mode === 'edit') delete tests[saved.id]
    this.#set({
      saving: false,
      modal: null,
      formError: '',
      proxies,
      tests,
      notice: modal.mode === 'create' ? 'Прокси добавлен' : 'Изменения сохранены',
    })
  }

  /**
   * Ask for delete confirmation.
   * @param {import('../registry.js').ProxyView} proxy - row to remove.
   */
  openDelete(proxy) {
    this.#set({ deleteTarget: proxy })
  }

  closeDelete() {
    if (this.#state.deleting) return
    this.#set({ deleteTarget: null })
  }

  /** Remove the confirmed row. */
  async removeConfirmed() {
    const target = this.#state.deleteTarget
    if (target === null || this.#state.deleting) return
    this.#set({ deleting: true })
    const result = await this.#api.delete(target.id)
    if (!this.#alive) return
    if (!result.ok) {
      this.#set({
        deleting: false,
        deleteTarget: null,
        notice: `Не удалось удалить: ${failureText(result.error)}`,
      })
      return
    }
    this.#set({
      deleting: false,
      deleteTarget: null,
      proxies: this.#state.proxies.filter(proxy => proxy.id !== target.id),
      tests: Object.fromEntries(Object.entries(this.#state.tests).filter(([id]) => id !== target.id)),
      notice: 'Прокси удалён',
    })
  }

  /**
   * Run `proxy/test` for one row and keep its result.
   * @param {string} id - proxy id.
   * @returns {Promise<void>} resolution after the attempt.
   */
  async test(id) {
    if (this.#state.tests[id]?.status === 'running') return
    this.#set({ tests: { ...this.#state.tests, [id]: { status: 'running' } } })
    const result = await this.#api.test(id)
    if (!this.#alive) return
    const next = !result.ok
      ? { status: 'fail', result: { ok: false, latencyMs: 0, error: failureText(result.error) } }
      : { status: result.value.ok === true ? 'ok' : 'fail', result: result.value }
    this.#set({ tests: { ...this.#state.tests, [id]: next } })
  }

  dismissNotice() {
    this.#set({ notice: '' })
  }
}

/** Protocol badge text. */
export const PROTOCOL_LABELS = Object.freeze({
  http: 'HTTP',
  https: 'HTTPS',
  socks5: 'SOCKS5',
  socks5h: 'SOCKS5H',
})

/** Protocol select options, in display order. */
export const PROTOCOL_OPTIONS = Object.freeze([
  { value: 'socks5', label: 'SOCKS5 — локальный DNS' },
  { value: 'socks5h', label: 'SOCKS5H — DNS через прокси' },
  { value: 'http', label: 'HTTP — CONNECT' },
  { value: 'https', label: 'HTTPS — CONNECT + TLS' },
])
