/**
 * Create/edit dialog for one proxy.
 *
 * The form is intentionally password-aware: on edit an empty password field
 * keeps the stored secret, a filled one rotates it, and the checkbox clears it.
 * Nothing here ever receives an existing password value.
 */
import React, { useEffect, useState } from 'react'
import { Button, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives'

import { PROTOCOL_OPTIONS } from './store.js'

/** @param {import('../registry.js').ProxyView | null} proxy - row being edited. */
function initialForm(proxy) {
  return {
    title: proxy?.title ?? '',
    protocol: proxy?.protocol ?? 'socks5',
    host: proxy?.host ?? '',
    port: proxy === null ? '' : String(proxy.port),
    username: proxy?.username ?? '',
    password: '',
    clearPassword: false,
    tags: proxy === null ? '' : proxy.tags.join(', '),
  }
}

/**
 * @param {{ open: boolean, mode: 'create' | 'edit', proxy: import('../registry.js').ProxyView | null, saving: boolean, error: string, onClose: () => void, onSubmit: (input: object) => void }} props - dialog inputs.
 * @returns {React.JSX.Element} the dialog.
 */
export function ProxyFormModal({ open, mode, proxy, saving, error, onClose, onSubmit }) {
  const [form, setForm] = useState(() => initialForm(proxy))
  const [localError, setLocalError] = useState('')

  useEffect(() => {
    if (!open) return
    setForm(initialForm(proxy))
    setLocalError('')
  }, [open, proxy?.id, mode])

  const editing = mode === 'edit'
  const hasStoredPassword = editing && proxy?.hasPassword === true

  const update = (patch) => {
    setForm(current => ({ ...current, ...patch }))
    if (localError !== '') setLocalError('')
  }

  const submit = (event) => {
    event.preventDefault()
    if (saving) return
    const title = form.title.trim()
    const host = form.host.trim()
    const port = Number(form.port)
    if (title === '') { setLocalError('Укажите название прокси'); return }
    if (host === '') { setLocalError('Укажите хост'); return }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setLocalError('Порт должен быть целым числом от 1 до 65535')
      return
    }
    /** @type {Record<string, unknown>} */
    const input = {
      title,
      protocol: form.protocol,
      host,
      port,
      username: form.username.trim() === '' ? null : form.username.trim(),
      tags: form.tags.split(',').map(tag => tag.trim()).filter(tag => tag !== ''),
    }
    if (form.clearPassword) input.password = null
    else if (form.password !== '') input.password = form.password
    onSubmit(input)
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Изменить прокси' : 'Новый прокси'}
      description={editing
        ? 'Пароль остаётся на сервере и не передаётся в браузер.'
        : 'Прокси станет доступен другим плагинам DSH сразу после сохранения.'}
      closeLabel="Закрыть"
      className="px-modal"
      contentClassName="px-modal-content"
    >
      <form className="px-form" onSubmit={submit}>
        <label className="px-field">
          <span className="px-field-label">Название</span>
          <Input
            value={form.title}
            maxLength={200}
            aria-label="Название прокси"
            placeholder="Например, Рабочий SOCKS5"
            onChange={event => update({ title: event.target.value })}
          />
        </label>

        <div className="px-form-row">
          <label className="px-field">
            <span className="px-field-label">Протокол</span>
            <select
              className="px-select"
              value={form.protocol}
              aria-label="Протокол"
              onChange={event => update({ protocol: event.target.value })}
            >
              {PROTOCOL_OPTIONS.map(option => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="px-field px-field-narrow">
            <span className="px-field-label">Порт</span>
            <Input
              value={form.port}
              inputMode="numeric"
              aria-label="Порт"
              placeholder="1080"
              onChange={event => update({ port: event.target.value.replace(/[^\d]/g, '') })}
            />
          </label>
        </div>

        <label className="px-field">
          <span className="px-field-label">Хост</span>
          <Input
            value={form.host}
            maxLength={255}
            aria-label="Хост"
            placeholder="proxy.example.com или 127.0.0.1"
            onChange={event => update({ host: event.target.value })}
          />
        </label>

        <div className="px-form-row">
          <label className="px-field">
            <span className="px-field-label">Логин <span className="px-optional">необязательно</span></span>
            <Input
              value={form.username}
              maxLength={256}
              aria-label="Логин"
              autoComplete="off"
              placeholder="Без авторизации"
              onChange={event => update({ username: event.target.value })}
            />
          </label>
          <label className="px-field">
            <span className="px-field-label">Пароль <span className="px-optional">необязательно</span></span>
            <Input
              value={form.password}
              type="password"
              maxLength={1024}
              aria-label="Пароль"
              autoComplete="new-password"
              disabled={form.clearPassword}
              placeholder={hasStoredPassword ? 'Оставьте пустым, чтобы сохранить' : 'Без пароля'}
              onChange={event => update({ password: event.target.value })}
            />
          </label>
        </div>

        {hasStoredPassword && (
          <label className="px-check">
            <input
              type="checkbox"
              checked={form.clearPassword}
              onChange={event => update({ clearPassword: event.target.checked, password: '' })}
            />
            <span>Удалить сохранённый пароль</span>
          </label>
        )}

        <label className="px-field">
          <span className="px-field-label">Теги <span className="px-optional">через запятую</span></span>
          <Input
            value={form.tags}
            maxLength={512}
            aria-label="Теги"
            placeholder="работа, резерв"
            onChange={event => update({ tags: event.target.value })}
          />
        </label>

        <p className="px-form-note">
          Пароль шифруется на сервере (AES-256-GCM) и никогда не возвращается в браузер.
        </p>

        {(localError !== '' || error !== '') && (
          <p className="px-form-error" role="alert">{localError !== '' ? localError : error}</p>
        )}

        <div className="px-form-actions">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>Отмена</Button>
          <Button variant="primary" size="sm" type="button" disabled={saving} onClick={submit}>
            {saving ? 'Сохранение…' : editing ? 'Сохранить' : 'Добавить'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
