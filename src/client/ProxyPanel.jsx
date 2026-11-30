/**
 * The `Прокси` panel: a shared registry of outbound proxies.
 *
 * The panel is a plain consumer of the mounted `proxy` Remote namespace. It
 * lists password-free views, offers create/edit/delete, and can run a real
 * tunnel check per row. Passwords are only ever typed into the create/edit form
 * and sent to the Host; no response carries one back.
 */
import React, { useEffect, useSyncExternalStore } from 'react'
import {
  Button,
  IconCheckOutlineRegular,
  IconEditOutlineRegular,
  IconGlobeOutlineRegular,
  IconPlayOutlineRegular,
  IconPlusOutlineRegular,
  IconRefreshOutlineRegular,
  IconTrashOutlineRegular,
  IconWarningTriangleOutlineRegular,
  Modal,
} from '@deepseek-ai/dsh-client-ui-primitives'

import { ProxyFormModal } from './ProxyFormModal.jsx'
import { PROTOCOL_LABELS } from './store.js'
import styles from './styles.css'

/** Inject the panel stylesheet once per mount and remove it on unload. */
function useStyleTag() {
  useEffect(() => {
    const element = document.createElement('style')
    element.setAttribute('data-dsh-proxy', '')
    element.textContent = styles
    document.head.append(element)
    return () => { element.remove() }
  }, [])
}

/**
 * @param {{ test?: { status: 'running' | 'ok' | 'fail', result?: { ok: boolean, latencyMs: number, exitIp?: string, error?: string } } }} props - row inputs.
 * @returns {React.JSX.Element | null} the result line.
 */
function TestLine({ test }) {
  if (test === undefined) return null
  if (test.status === 'running') {
    return <p className="px-test px-test-running">Проверка туннеля…</p>
  }
  if (test.status === 'ok') {
    const result = test.result
    return (
      <p className="px-test px-test-ok">
        <IconCheckOutlineRegular size={13} />
        <span>Доступен · {result?.latencyMs ?? 0} мс</span>
        {result?.exitIp !== undefined && <span className="px-exit-ip">IP {result.exitIp}</span>}
      </p>
    )
  }
  return (
    <p className="px-test px-test-fail">
      <IconWarningTriangleOutlineRegular size={13} />
      <span>{test.result?.error ?? 'Проверка не удалась'}</span>
    </p>
  )
}

/**
 * @param {{ proxy: import('../registry.js').ProxyView, test?: any, onTest: () => void, onEdit: () => void, onDelete: () => void }} props - row inputs.
 * @returns {React.JSX.Element} one proxy card.
 */
function ProxyCard({ proxy, test, onTest, onEdit, onDelete }) {
  const auth = proxy.username === null
    ? 'Без логина'
    : `Логин: ${proxy.username}`
  const secret = proxy.hasPassword ? 'Пароль сохранён' : 'Без пароля'
  return (
    <article className="px-card">
      <div className="px-card-top">
        <span className={`px-badge px-badge-${proxy.protocol}`}>{PROTOCOL_LABELS[proxy.protocol] ?? proxy.protocol}</span>
        <h3 className="px-card-title" title={proxy.title}>{proxy.title}</h3>
        <div className="px-card-actions">
          <Button
            variant="ghost"
            size="sm"
            icon={<IconPlayOutlineRegular size={15} />}
            aria-label={`Проверить прокси ${proxy.title}`}
            title="Проверить"
            onClick={onTest}
          />
          <Button
            variant="ghost"
            size="sm"
            icon={<IconEditOutlineRegular size={15} />}
            aria-label={`Изменить прокси ${proxy.title}`}
            title="Изменить"
            onClick={onEdit}
          />
          <span className="px-danger-slot">
            <Button
              variant="ghost"
              size="sm"
              icon={<IconTrashOutlineRegular size={15} />}
              aria-label={`Удалить прокси ${proxy.title}`}
              title="Удалить"
              onClick={onDelete}
            />
          </span>
        </div>
      </div>
      <p className="px-address">{proxy.host}:{proxy.port}</p>
      <div className="px-meta">
        <span className="px-chip">{auth}</span>
        <span className="px-chip">{secret}</span>
        {proxy.tags.map(tag => <span key={tag} className="px-tag">{tag}</span>)}
      </div>
      <TestLine test={test} />
    </article>
  )
}

/**
 * @param {{ store: import('./store.js').ProxyClientStore }} props - slot inject face.
 * @returns {React.JSX.Element} the panel.
 */
export function ProxyPanel({ store }) {
  useStyleTag()
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const modal = state.modal
  const deleteTarget = state.deleteTarget

  return (
    <div className="px-root">
      <header className="px-header">
        <div className="px-heading">
          <span className="px-heading-icon"><IconGlobeOutlineRegular size={20} /></span>
          <div className="px-heading-text">
            <h1 className="px-title">Прокси</h1>
            <p className="px-subtitle">
              Общий реестр для плагинов DSH. Пароли хранятся в зашифрованном виде и не покидают хост.
            </p>
          </div>
        </div>
        <div className="px-header-actions">
          <Button
            variant="ghost"
            size="sm"
            icon={<IconRefreshOutlineRegular size={15} />}
            aria-label="Обновить список прокси"
            title="Обновить"
            disabled={state.phase === 'loading'}
            onClick={() => { void store.refresh() }}
          />
          <Button
            variant="primary"
            size="sm"
            icon={<IconPlusOutlineRegular size={15} />}
            onClick={() => { store.openCreate() }}
          >
            Добавить
          </Button>
        </div>
      </header>

      {state.notice !== '' && (
        <div className="px-notice" role="status">
          <span>{state.notice}</span>
          <button type="button" className="px-notice-close" aria-label="Скрыть уведомление" onClick={() => { store.dismissNotice() }}>×</button>
        </div>
      )}

      <div className="px-body" data-dialog-open={modal !== null || deleteTarget !== null ? 'true' : undefined}>
        {state.phase === 'loading' && (
          <p className="px-state">Загрузка прокси…</p>
        )}

        {state.phase === 'error' && (
          <div className="px-state px-state-error" role="alert">
            <IconWarningTriangleOutlineRegular size={18} />
            <p>Не удалось загрузить прокси: {state.error}</p>
            <Button variant="ghost" size="sm" onClick={() => { void store.refresh() }}>Повторить</Button>
          </div>
        )}

        {state.phase === 'ready' && state.proxies.length === 0 && (
          <div className="px-empty">
            <span className="px-empty-icon"><IconGlobeOutlineRegular size={28} /></span>
            <h2>Прокси пока нет</h2>
            <p>Добавьте HTTP, HTTPS или SOCKS5-прокси — с логином и паролем или без них.</p>
            <Button variant="primary" size="sm" icon={<IconPlusOutlineRegular size={15} />} onClick={() => { store.openCreate() }}>
              Добавить прокси
            </Button>
          </div>
        )}

        {state.phase === 'ready' && state.proxies.length > 0 && (
          <>
            <p className="px-count">{state.proxies.length} {state.proxies.length === 1 ? 'прокси' : 'прокси'}</p>
            <div className="px-list">
              {state.proxies.map(proxy => (
                <ProxyCard
                  key={proxy.id}
                  proxy={proxy}
                  test={state.tests[proxy.id]}
                  onTest={() => { void store.test(proxy.id) }}
                  onEdit={() => { store.openEdit(proxy) }}
                  onDelete={() => { store.openDelete(proxy) }}
                />
              ))}
            </div>
          </>
        )}
      </div>

      <ProxyFormModal
        open={modal !== null}
        mode={modal?.mode ?? 'create'}
        proxy={modal?.proxy ?? null}
        saving={state.saving}
        error={state.formError}
        onClose={() => { store.closeModal() }}
        onSubmit={input => { void store.save(input) }}
      />

      <Modal
        open={deleteTarget !== null}
        onClose={() => { store.closeDelete() }}
        title="Удалить прокси?"
        description="Плагины, которые используют этот прокси, потеряют доступ к нему."
        closeLabel="Закрыть"
        className="px-modal px-modal-confirm"
        contentClassName="px-modal-content"
      >
        <div className="px-confirm">
          <p className="px-confirm-text">
            Удалить <b>{deleteTarget?.title}</b> ({deleteTarget === null ? '' : `${deleteTarget.host}:${deleteTarget.port}`})?
            Это действие нельзя отменить.
          </p>
          <div className="px-form-actions">
            <Button variant="ghost" size="sm" onClick={() => { store.closeDelete() }} disabled={state.deleting}>Отмена</Button>
            <Button variant="outline" size="sm" type="button" className="px-danger-button" disabled={state.deleting} onClick={() => { void store.removeConfirmed() }}>
              {state.deleting ? 'Удаление…' : 'Удалить'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
