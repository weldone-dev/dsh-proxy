window.__ModuleLoader__.load({id:`dsh-proxy`,factory:require=>{var module={exports:{}};var exports=module.exports;
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/index.jsx
var index_exports = {};
__export(index_exports, {
  PANEL_ID: () => PANEL_ID,
  apply: () => apply,
  createProxyApi: () => createProxyApi,
  inject: () => inject,
  name: () => name
});
module.exports = __toCommonJS(index_exports);
var import_react4 = __toESM(require("react"), 1);

// node_modules/.pnpm/@deepseek-ai+dsh-typert-protocol@0.3.0-rc.4_@deepseek-ai+cordis@4.2.1_@deepseek-ai+dsh-_753bc55e35846aeb95840a51ccc6d8e8/node_modules/@deepseek-ai/dsh-typert-protocol/lib/types/remote-info.js
function createTypertRemoteInfo(spec, zod) {
  return new RemoteInfo(spec, zod);
}
var RemoteInfo = class {
  spec;
  zod;
  index;
  constructor(spec, zod) {
    this.spec = spec;
    this.zod = zod;
  }
  get package() {
    return this.spec.package;
  }
  get descriptors() {
    return this.resolve().descriptors;
  }
  get methods() {
    return this.resolve().methods;
  }
  resolve() {
    if (this.index !== void 0)
      return this.index;
    const zod = this.zod;
    const descriptors = [];
    const methods = /* @__PURE__ */ Object.create(null);
    for (const [endpoint, definition] of Object.entries(this.spec.methods)) {
      const separator = endpoint.indexOf("/");
      const namespace = endpoint.slice(0, separator);
      const method = endpoint.slice(separator + 1);
      const parameters = definition.parameters.map((parameter) => ({ ...parameter, wire: parameter.wire ?? parameter.name }));
      const descriptor = {
        ...definition,
        id: `${this.spec.package}#${endpoint}`,
        namespace,
        method,
        parameters,
        result: definition.result.description === void 0 ? definition.result : new ResultValue(definition.result)
      };
      if (definition.invocation.kind === "direct") {
        const inputs = [];
        const direct = Object.assign(descriptor, {
          input(options) {
            const strict = options?.strict === true;
            return inputs[strict ? 1 : 0] ??= new NamedInput(parameters, strict, zod);
          },
          invoke(remote, input, signal) {
            const named = input;
            const values = parameters.map((parameter) => named[parameter.wire]);
            if (definition.cancellation !== void 0)
              values.push(signal);
            const receiver = Reflect.get(remote, namespace);
            const call = Reflect.get(receiver, method);
            return call.apply(receiver, values);
          }
        });
        methods[endpoint] = direct;
      }
      descriptors.push(descriptor);
    }
    return this.index = { descriptors, methods };
  }
};
function optional(parameter) {
  return parameter.source === "json" && parameter.acceptsUndefined === true;
}
var NamedInput = class {
  parameters;
  strict;
  zod;
  schema;
  projection;
  constructor(parameters, strict, zod) {
    this.parameters = parameters;
    this.strict = strict;
    this.zod = zod;
  }
  codec(parameter) {
    return this.strict ? parameter.strictCodec : parameter.codec;
  }
  create = () => this.schema ??= this.zod.strictObject(Object.fromEntries(this.parameters.map((parameter) => {
    const value = this.codec(parameter).create();
    return [parameter.wire, optional(parameter) ? value.optional() : value.nonoptional()];
  })));
  get jsonSchema() {
    return this.project().jsonSchema;
  }
  get jsonSchemaError() {
    return this.project().jsonSchemaError;
  }
  project() {
    if (this.projection !== void 0)
      return this.projection;
    const unavailable = this.parameters.find((parameter) => this.codec(parameter).jsonSchema === void 0);
    if (unavailable !== void 0) {
      return this.projection = { jsonSchemaError: this.codec(unavailable).jsonSchemaError ?? `No JSON Schema for parameter ${unavailable.wire}` };
    }
    return this.projection = {
      jsonSchema: {
        type: "object",
        properties: Object.fromEntries(this.parameters.map((parameter) => [parameter.wire, {
          ...this.codec(parameter).jsonSchema,
          ...parameter.description === void 0 ? {} : { description: parameter.description }
        }])),
        required: this.parameters.filter((parameter) => !optional(parameter)).map((parameter) => parameter.wire),
        additionalProperties: false
      }
    };
  }
};
var ResultValue = class {
  spec;
  projection;
  constructor(spec) {
    this.spec = spec;
  }
  get mode() {
    return this.spec.mode;
  }
  get typeSymbol() {
    return this.spec.typeSymbol;
  }
  get create() {
    return this.spec.create;
  }
  get decode() {
    return this.spec.decode;
  }
  get encode() {
    return this.spec.encode;
  }
  get description() {
    return this.spec.description;
  }
  get jsonSchemaError() {
    return this.spec.jsonSchemaError;
  }
  get jsonSchema() {
    if (this.projection === void 0) {
      const schema = this.spec.jsonSchema;
      this.projection = { value: schema === void 0 ? void 0 : { ...schema, description: this.spec.description } };
    }
    return this.projection.value;
  }
};

// src/client/remote.js
var import_zod2 = require("zod");

// src/remote-contract.js
var import_zod = require("zod");
var PACKAGE = "dsh-proxy";
var SERVICE = "proxies";
var PROXY_PROTOCOLS = ["socks5", "socks5h", "http", "https"];
function codec(typeSymbol, create) {
  return { mode: "strict", typeSymbol, create };
}
function jsonParameter(name2, description, create) {
  const typeSymbol = `${PACKAGE}#${SERVICE}.${name2}:parameter`;
  return {
    name: name2,
    wire: name2,
    description,
    source: "json",
    codec: codec(typeSymbol, create),
    strictCodec: codec(typeSymbol, create)
  };
}
var proxyViewSchema = () => import_zod.z.object({
  id: import_zod.z.string(),
  title: import_zod.z.string(),
  protocol: import_zod.z.enum(PROXY_PROTOCOLS),
  host: import_zod.z.string(),
  port: import_zod.z.number().int(),
  username: import_zod.z.union([import_zod.z.null(), import_zod.z.string()]),
  tags: import_zod.z.array(import_zod.z.string()),
  hasPassword: import_zod.z.boolean(),
  createdAt: import_zod.z.string(),
  updatedAt: import_zod.z.string()
});
var proxyInputSchema = () => import_zod.z.strictObject({
  title: import_zod.z.string(),
  protocol: import_zod.z.enum(PROXY_PROTOCOLS),
  host: import_zod.z.string(),
  port: import_zod.z.number().int(),
  username: import_zod.z.union([import_zod.z.null(), import_zod.z.string()]).optional(),
  password: import_zod.z.union([import_zod.z.null(), import_zod.z.string()]).optional(),
  tags: import_zod.z.array(import_zod.z.string()).optional()
});
var proxyPatchSchema = () => proxyInputSchema().partial();
var proxyTestResultSchema = () => import_zod.z.object({
  ok: import_zod.z.boolean(),
  latencyMs: import_zod.z.number(),
  exitIp: import_zod.z.string().optional(),
  error: import_zod.z.string().optional()
});
var result = (name2, create) => codec(`${PACKAGE}#${SERVICE}/${name2}:result`, create);
var remoteSpec = {
  package: PACKAGE,
  methods: {
    "proxy/list": {
      service: SERVICE,
      description: "List every configured proxy. Passwords are never returned; hasPassword reports whether one is stored.",
      invocation: { kind: "direct" },
      parameters: [],
      result: result("list", () => import_zod.z.array(proxyViewSchema()))
    },
    "proxy/get": {
      service: SERVICE,
      description: "Return one proxy by id, or null when it does not exist.",
      invocation: { kind: "direct" },
      parameters: [jsonParameter("id", "Proxy id to read.", () => import_zod.z.string())],
      result: result("get", () => import_zod.z.union([import_zod.z.null(), proxyViewSchema()]))
    },
    "proxy/create": {
      service: SERVICE,
      description: "Create a proxy. The password is encrypted at rest and never echoed back.",
      invocation: { kind: "direct" },
      parameters: [jsonParameter("input", "Proxy fields to create.", proxyInputSchema)],
      result: result("create", proxyViewSchema)
    },
    "proxy/update": {
      service: SERVICE,
      description: "Update the supplied proxy fields. Omitted fields keep their value; null clears username or password.",
      invocation: { kind: "direct" },
      parameters: [
        jsonParameter("id", "Proxy id to update.", () => import_zod.z.string()),
        jsonParameter("input", "Fields to change.", proxyPatchSchema)
      ],
      result: result("update", proxyViewSchema)
    },
    "proxy/delete": {
      service: SERVICE,
      description: "Delete one proxy. Resolves null.",
      invocation: { kind: "direct" },
      parameters: [jsonParameter("id", "Proxy id to delete.", () => import_zod.z.string())],
      result: result("delete", () => import_zod.z.null())
    },
    "proxy/test": {
      service: SERVICE,
      description: "Check a proxy with a real CONNECT or SOCKS5 tunnel. Never fails for an unreachable proxy; inspect result.ok.",
      invocation: { kind: "direct" },
      parameters: [jsonParameter("id", "Proxy id to check.", () => import_zod.z.string())],
      result: result("test", proxyTestResultSchema)
    }
  }
};
var REMOTE_ENDPOINTS = Object.freeze(Object.keys(remoteSpec.methods));

// src/client/remote.js
var TYPERT_REMOTE = createTypertRemoteInfo(remoteSpec, import_zod2.z);
var remote_default = TYPERT_REMOTE;

// src/client/icons.jsx
var import_react = __toESM(require("react"), 1);
var import_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
function ProxyGlyph({ size, active }) {
  return /* @__PURE__ */ import_react.default.createElement("span", { className: "px-glyph", "data-active": active === true ? "true" : "false" }, /* @__PURE__ */ import_react.default.createElement(import_dsh_client_ui_primitives.IconGlobeOutlineRegular, { size: size ?? 16 }));
}

// src/client/ProxyPanel.jsx
var import_react3 = __toESM(require("react"), 1);
var import_dsh_client_ui_primitives3 = require("@deepseek-ai/dsh-client-ui-primitives");

// src/client/ProxyFormModal.jsx
var import_react2 = __toESM(require("react"), 1);
var import_dsh_client_ui_primitives2 = require("@deepseek-ai/dsh-client-ui-primitives");

// src/client/store.js
function failureText(error) {
  if (error === null || typeof error !== "object") return "Неизвестная ошибка";
  if (typeof error.message === "string" && error.message.length > 0) return error.message;
  if (typeof error.code === "string") return error.code;
  return "Неизвестная ошибка";
}
function initialState() {
  return {
    phase: "loading",
    error: "",
    proxies: [],
    tests: {},
    notice: "",
    modal: null,
    saving: false,
    formError: "",
    deleteTarget: null,
    deleting: false
  };
}
var ProxyClientStore = class {
  #api;
  #alive = true;
  /** @type {Set<() => void>} */
  #listeners = /* @__PURE__ */ new Set();
  /** @type {ProxyClientState} */
  #state;
  /**
   * @param {{ list: () => Promise<any>, create: (input: object) => Promise<any>, update: (id: string, input: object) => Promise<any>, delete: (id: string) => Promise<any>, test: (id: string) => Promise<any> }} api - Remote-bound methods.
   */
  constructor(api) {
    this.#api = api;
    this.#state = initialState();
    void this.refresh();
  }
  subscribe = (listener) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };
  getSnapshot = () => this.#state;
  /** Stop publishing updates; the panel's effect owns this lifetime. */
  dispose() {
    this.#alive = false;
    this.#listeners.clear();
  }
  /** @param {Partial<ProxyClientState>} patch - fields to replace. */
  #set(patch) {
    if (!this.#alive) return;
    this.#state = { ...this.#state, ...patch };
    for (const listener of [...this.#listeners]) listener();
  }
  async refresh() {
    const hasRows = this.#state.proxies.length > 0;
    this.#set({ phase: hasRows ? this.#state.phase : "loading", error: "" });
    const result2 = await this.#api.list();
    if (!this.#alive) return;
    if (!result2.ok) {
      this.#set({ phase: "error", error: failureText(result2.error) });
      return;
    }
    const proxies = Array.isArray(result2.value) ? result2.value : [];
    const tests = {};
    for (const proxy of proxies) {
      const known = this.#state.tests[proxy.id];
      if (known !== void 0) tests[proxy.id] = known;
    }
    this.#set({ phase: "ready", error: "", proxies, tests });
  }
  /** Open the empty form. */
  openCreate() {
    this.#set({ modal: { mode: "create", proxy: null }, formError: "" });
  }
  /**
   * Open the form prefilled from one view.
   * @param {import('../registry.js').ProxyView} proxy - row to edit.
   */
  openEdit(proxy) {
    this.#set({ modal: { mode: "edit", proxy }, formError: "" });
  }
  closeModal() {
    if (this.#state.saving) return;
    this.#set({ modal: null, formError: "" });
  }
  /**
   * Persist the form through `proxy/create` or `proxy/update`.
   * @param {object} input - normalized input/patch built by the form.
   * @returns {Promise<void>} resolution after the attempt.
   */
  async save(input) {
    const modal = this.#state.modal;
    if (modal === null || this.#state.saving) return;
    this.#set({ saving: true, formError: "" });
    const result2 = modal.mode === "create" ? await this.#api.create(input) : await this.#api.update(modal.proxy.id, input);
    if (!this.#alive) return;
    if (!result2.ok) {
      this.#set({ saving: false, formError: failureText(result2.error) });
      return;
    }
    const saved = result2.value;
    const proxies = modal.mode === "create" ? [...this.#state.proxies, saved] : this.#state.proxies.map((proxy) => proxy.id === saved.id ? saved : proxy);
    const tests = { ...this.#state.tests };
    if (modal.mode === "edit") delete tests[saved.id];
    this.#set({
      saving: false,
      modal: null,
      formError: "",
      proxies,
      tests,
      notice: modal.mode === "create" ? "Прокси добавлен" : "Изменения сохранены"
    });
  }
  /**
   * Ask for delete confirmation.
   * @param {import('../registry.js').ProxyView} proxy - row to remove.
   */
  openDelete(proxy) {
    this.#set({ deleteTarget: proxy });
  }
  closeDelete() {
    if (this.#state.deleting) return;
    this.#set({ deleteTarget: null });
  }
  /** Remove the confirmed row. */
  async removeConfirmed() {
    const target = this.#state.deleteTarget;
    if (target === null || this.#state.deleting) return;
    this.#set({ deleting: true });
    const result2 = await this.#api.delete(target.id);
    if (!this.#alive) return;
    if (!result2.ok) {
      this.#set({
        deleting: false,
        deleteTarget: null,
        notice: `Не удалось удалить: ${failureText(result2.error)}`
      });
      return;
    }
    this.#set({
      deleting: false,
      deleteTarget: null,
      proxies: this.#state.proxies.filter((proxy) => proxy.id !== target.id),
      tests: Object.fromEntries(Object.entries(this.#state.tests).filter(([id]) => id !== target.id)),
      notice: "Прокси удалён"
    });
  }
  /**
   * Run `proxy/test` for one row and keep its result.
   * @param {string} id - proxy id.
   * @returns {Promise<void>} resolution after the attempt.
   */
  async test(id) {
    if (this.#state.tests[id]?.status === "running") return;
    this.#set({ tests: { ...this.#state.tests, [id]: { status: "running" } } });
    const result2 = await this.#api.test(id);
    if (!this.#alive) return;
    const next = !result2.ok ? { status: "fail", result: { ok: false, latencyMs: 0, error: failureText(result2.error) } } : { status: result2.value.ok === true ? "ok" : "fail", result: result2.value };
    this.#set({ tests: { ...this.#state.tests, [id]: next } });
  }
  dismissNotice() {
    this.#set({ notice: "" });
  }
};
var PROTOCOL_LABELS = Object.freeze({
  http: "HTTP",
  https: "HTTPS",
  socks5: "SOCKS5",
  socks5h: "SOCKS5H"
});
var PROTOCOL_OPTIONS = Object.freeze([
  { value: "socks5", label: "SOCKS5 — локальный DNS" },
  { value: "socks5h", label: "SOCKS5H — DNS через прокси" },
  { value: "http", label: "HTTP — CONNECT" },
  { value: "https", label: "HTTPS — CONNECT + TLS" }
]);

// src/client/ProxyFormModal.jsx
function initialForm(proxy) {
  return {
    title: proxy?.title ?? "",
    protocol: proxy?.protocol ?? "socks5",
    host: proxy?.host ?? "",
    port: proxy === null ? "" : String(proxy.port),
    username: proxy?.username ?? "",
    password: "",
    clearPassword: false,
    tags: proxy === null ? "" : proxy.tags.join(", ")
  };
}
function ProxyFormModal({ open, mode, proxy, saving, error, onClose, onSubmit }) {
  const [form, setForm] = (0, import_react2.useState)(() => initialForm(proxy));
  const [localError, setLocalError] = (0, import_react2.useState)("");
  (0, import_react2.useEffect)(() => {
    if (!open) return;
    setForm(initialForm(proxy));
    setLocalError("");
  }, [open, proxy?.id, mode]);
  const editing = mode === "edit";
  const hasStoredPassword = editing && proxy?.hasPassword === true;
  const update = (patch) => {
    setForm((current) => ({ ...current, ...patch }));
    if (localError !== "") setLocalError("");
  };
  const submit = (event) => {
    event.preventDefault();
    if (saving) return;
    const title = form.title.trim();
    const host = form.host.trim();
    const port = Number(form.port);
    if (title === "") {
      setLocalError("Укажите название прокси");
      return;
    }
    if (host === "") {
      setLocalError("Укажите хост");
      return;
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setLocalError("Порт должен быть целым числом от 1 до 65535");
      return;
    }
    const input = {
      title,
      protocol: form.protocol,
      host,
      port,
      username: form.username.trim() === "" ? null : form.username.trim(),
      tags: form.tags.split(",").map((tag) => tag.trim()).filter((tag) => tag !== "")
    };
    if (form.clearPassword) input.password = null;
    else if (form.password !== "") input.password = form.password;
    onSubmit(input);
  };
  return /* @__PURE__ */ import_react2.default.createElement(
    import_dsh_client_ui_primitives2.Modal,
    {
      open,
      onClose,
      title: editing ? "Изменить прокси" : "Новый прокси",
      description: editing ? "Пароль остаётся на сервере и не передаётся в браузер." : "Прокси станет доступен другим плагинам DSH сразу после сохранения.",
      closeLabel: "Закрыть",
      className: "px-modal",
      contentClassName: "px-modal-content"
    },
    /* @__PURE__ */ import_react2.default.createElement("form", { className: "px-form", onSubmit: submit }, /* @__PURE__ */ import_react2.default.createElement("label", { className: "px-field" }, /* @__PURE__ */ import_react2.default.createElement("span", { className: "px-field-label" }, "Название"), /* @__PURE__ */ import_react2.default.createElement(
      import_dsh_client_ui_primitives2.Input,
      {
        value: form.title,
        maxLength: 200,
        "aria-label": "Название прокси",
        placeholder: "Например, Рабочий SOCKS5",
        onChange: (event) => update({ title: event.target.value })
      }
    )), /* @__PURE__ */ import_react2.default.createElement("div", { className: "px-form-row" }, /* @__PURE__ */ import_react2.default.createElement("label", { className: "px-field" }, /* @__PURE__ */ import_react2.default.createElement("span", { className: "px-field-label" }, "Протокол"), /* @__PURE__ */ import_react2.default.createElement(
      "select",
      {
        className: "px-select",
        value: form.protocol,
        "aria-label": "Протокол",
        onChange: (event) => update({ protocol: event.target.value })
      },
      PROTOCOL_OPTIONS.map((option) => /* @__PURE__ */ import_react2.default.createElement("option", { key: option.value, value: option.value }, option.label))
    )), /* @__PURE__ */ import_react2.default.createElement("label", { className: "px-field px-field-narrow" }, /* @__PURE__ */ import_react2.default.createElement("span", { className: "px-field-label" }, "Порт"), /* @__PURE__ */ import_react2.default.createElement(
      import_dsh_client_ui_primitives2.Input,
      {
        value: form.port,
        inputMode: "numeric",
        "aria-label": "Порт",
        placeholder: "1080",
        onChange: (event) => update({ port: event.target.value.replace(/[^\d]/g, "") })
      }
    ))), /* @__PURE__ */ import_react2.default.createElement("label", { className: "px-field" }, /* @__PURE__ */ import_react2.default.createElement("span", { className: "px-field-label" }, "Хост"), /* @__PURE__ */ import_react2.default.createElement(
      import_dsh_client_ui_primitives2.Input,
      {
        value: form.host,
        maxLength: 255,
        "aria-label": "Хост",
        placeholder: "proxy.example.com или 127.0.0.1",
        onChange: (event) => update({ host: event.target.value })
      }
    )), /* @__PURE__ */ import_react2.default.createElement("div", { className: "px-form-row" }, /* @__PURE__ */ import_react2.default.createElement("label", { className: "px-field" }, /* @__PURE__ */ import_react2.default.createElement("span", { className: "px-field-label" }, "Логин ", /* @__PURE__ */ import_react2.default.createElement("span", { className: "px-optional" }, "необязательно")), /* @__PURE__ */ import_react2.default.createElement(
      import_dsh_client_ui_primitives2.Input,
      {
        value: form.username,
        maxLength: 256,
        "aria-label": "Логин",
        autoComplete: "off",
        placeholder: "Без авторизации",
        onChange: (event) => update({ username: event.target.value })
      }
    )), /* @__PURE__ */ import_react2.default.createElement("label", { className: "px-field" }, /* @__PURE__ */ import_react2.default.createElement("span", { className: "px-field-label" }, "Пароль ", /* @__PURE__ */ import_react2.default.createElement("span", { className: "px-optional" }, "необязательно")), /* @__PURE__ */ import_react2.default.createElement(
      import_dsh_client_ui_primitives2.Input,
      {
        value: form.password,
        type: "password",
        maxLength: 1024,
        "aria-label": "Пароль",
        autoComplete: "new-password",
        disabled: form.clearPassword,
        placeholder: hasStoredPassword ? "Оставьте пустым, чтобы сохранить" : "Без пароля",
        onChange: (event) => update({ password: event.target.value })
      }
    ))), hasStoredPassword && /* @__PURE__ */ import_react2.default.createElement("label", { className: "px-check" }, /* @__PURE__ */ import_react2.default.createElement(
      "input",
      {
        type: "checkbox",
        checked: form.clearPassword,
        onChange: (event) => update({ clearPassword: event.target.checked, password: "" })
      }
    ), /* @__PURE__ */ import_react2.default.createElement("span", null, "Удалить сохранённый пароль")), /* @__PURE__ */ import_react2.default.createElement("label", { className: "px-field" }, /* @__PURE__ */ import_react2.default.createElement("span", { className: "px-field-label" }, "Теги ", /* @__PURE__ */ import_react2.default.createElement("span", { className: "px-optional" }, "через запятую")), /* @__PURE__ */ import_react2.default.createElement(
      import_dsh_client_ui_primitives2.Input,
      {
        value: form.tags,
        maxLength: 512,
        "aria-label": "Теги",
        placeholder: "работа, резерв",
        onChange: (event) => update({ tags: event.target.value })
      }
    )), /* @__PURE__ */ import_react2.default.createElement("p", { className: "px-form-note" }, "Пароль шифруется на сервере (AES-256-GCM) и никогда не возвращается в браузер."), (localError !== "" || error !== "") && /* @__PURE__ */ import_react2.default.createElement("p", { className: "px-form-error", role: "alert" }, localError !== "" ? localError : error), /* @__PURE__ */ import_react2.default.createElement("div", { className: "px-form-actions" }, /* @__PURE__ */ import_react2.default.createElement(import_dsh_client_ui_primitives2.Button, { variant: "ghost", size: "sm", onClick: onClose, disabled: saving }, "Отмена"), /* @__PURE__ */ import_react2.default.createElement(import_dsh_client_ui_primitives2.Button, { variant: "primary", size: "sm", type: "button", disabled: saving, onClick: submit }, saving ? "Сохранение…" : editing ? "Сохранить" : "Добавить")))
  );
}

// src/client/styles.css
var styles_default = "/* DSH-themed proxy panel. Colours, radii and type ramps come from the\n * --dsw-* design tokens; the shared Button/Input/Modal primitives supply the\n * control chrome. */\n\n.px-root {\n  display: flex;\n  flex-direction: column;\n  height: 100%;\n  min-height: 0;\n  background: var(--dsw-alias-bg-base);\n  color: var(--dsw-alias-label-primary);\n  font: var(--dsw-font-xs-13);\n}\n\n.px-root *,\n.px-root *::before,\n.px-root *::after {\n  box-sizing: border-box;\n}\n\n.px-glyph {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n}\n\n.px-glyph[data-active='true'] {\n  color: var(--dsw-alias-label-primary);\n}\n\n/* ── Header ───────────────────────────────────────────────────────────── */\n\n.px-header {\n  flex: 0 0 auto;\n  display: flex;\n  align-items: flex-start;\n  gap: 16px;\n  padding: 22px 26px 16px;\n  border-bottom: 1px solid var(--dsw-alias-border-l1);\n}\n\n.px-heading {\n  display: flex;\n  align-items: flex-start;\n  gap: 12px;\n  min-width: 0;\n}\n\n.px-heading-icon {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 38px;\n  height: 38px;\n  flex: 0 0 auto;\n  border-radius: var(--dsw-radius-md);\n  background: var(--dsw-alias-state-business-tertiary);\n  color: var(--dsw-alias-state-business-primary);\n}\n\n.px-heading-text {\n  min-width: 0;\n}\n\n.px-title {\n  margin: 0;\n  font: var(--dsw-font-s-14);\n  font-weight: 600;\n  line-height: 1.35;\n}\n\n.px-subtitle {\n  max-width: 620px;\n  margin: 3px 0 0;\n  color: var(--dsw-alias-label-tertiary);\n  font: var(--dsw-font-xxs-12);\n  line-height: 1.55;\n}\n\n.px-header-actions {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  margin-left: auto;\n  flex: 0 0 auto;\n}\n\n/* ── Body ─────────────────────────────────────────────────────────────── */\n\n.px-body {\n  flex: 1 1 auto;\n  min-height: 0;\n  overflow-y: auto;\n  padding: 18px 26px 40px;\n}\n\n/* The modal primitive renders its backdrop in a portal above the panel. Hide\n * the panel body while a dialog is open so no panel text can be composited\n * through the dialog surface (a Chromium layer-order quirk in this shell). */\n.px-body[data-dialog-open='true'] > * {\n  visibility: hidden;\n}\n\n.px-count {\n  margin: 0 auto 10px;\n  width: min(920px, 100%);\n  color: var(--dsw-alias-label-tertiary);\n  font: var(--dsw-font-xxs-12);\n}\n\n.px-list {\n  display: flex;\n  flex-direction: column;\n  gap: 10px;\n  width: min(920px, 100%);\n  margin: 0 auto;\n}\n\n.px-card {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  padding: 13px 15px;\n  border: 1px solid var(--dsw-alias-border-l1);\n  border-radius: var(--dsw-radius-lg);\n  background: var(--dsw-alias-card-fill);\n}\n\n.px-card:hover {\n  border-color: var(--dsw-alias-border-l2);\n  background: var(--dsw-alias-card-fill-hover);\n}\n\n.px-card-top {\n  display: flex;\n  align-items: center;\n  gap: 9px;\n  min-width: 0;\n}\n\n.px-badge {\n  flex: 0 0 auto;\n  padding: 2px 7px;\n  border-radius: 999px;\n  background: var(--dsw-alias-state-business-tertiary);\n  color: var(--dsw-alias-state-business-primary);\n  font: var(--dsw-font-xxxs-11);\n  font-weight: 700;\n  letter-spacing: 0.03em;\n}\n\n.px-badge-socks5,\n.px-badge-socks5h {\n  background: var(--dsw-alias-state-success-tertiary);\n  color: var(--dsw-alias-state-success-primary);\n}\n\n.px-card-title {\n  min-width: 0;\n  margin: 0;\n  overflow: hidden;\n  font: var(--dsw-font-xs-13);\n  font-weight: 600;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.px-card-actions {\n  display: flex;\n  align-items: center;\n  gap: 2px;\n  margin-left: auto;\n  flex: 0 0 auto;\n}\n\n.px-danger-slot svg {\n  color: var(--dsw-alias-state-error-primary);\n}\n\n.px-address {\n  margin: 0;\n  color: var(--dsw-alias-label-secondary);\n  font-family: var(--dsw-font-family-mono, ui-monospace, SFMono-Regular, Menlo, monospace);\n  font-size: 12px;\n  overflow-wrap: anywhere;\n}\n\n.px-meta {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 5px;\n}\n\n.px-chip {\n  padding: 2px 7px;\n  border-radius: 999px;\n  background: var(--dsw-alias-bg-multi-select);\n  color: var(--dsw-alias-label-tertiary);\n  font: var(--dsw-font-xxs-12);\n}\n\n.px-tag {\n  padding: 2px 7px;\n  border: 1px solid var(--dsw-alias-border-l1);\n  border-radius: 999px;\n  color: var(--dsw-alias-label-secondary);\n  font: var(--dsw-font-xxs-12);\n}\n\n.px-test {\n  display: flex;\n  align-items: center;\n  gap: 5px;\n  margin: 2px 0 0;\n  font: var(--dsw-font-xxs-12);\n  line-height: 1.45;\n}\n\n.px-test-running {\n  color: var(--dsw-alias-label-tertiary);\n}\n\n.px-test-ok {\n  color: var(--dsw-alias-state-success-primary);\n}\n\n.px-test-fail {\n  color: var(--dsw-alias-state-error-primary);\n  overflow-wrap: anywhere;\n}\n\n.px-exit-ip {\n  color: var(--dsw-alias-label-secondary);\n}\n\n/* ── Notice / states ──────────────────────────────────────────────────── */\n\n.px-notice {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  width: min(920px, calc(100% - 52px));\n  margin: 12px auto 0;\n  padding: 8px 12px;\n  border-radius: var(--dsw-radius-sm);\n  background: var(--dsw-alias-state-success-tertiary);\n  color: var(--dsw-alias-state-success-primary);\n  font: var(--dsw-font-xxs-12);\n}\n\n.px-notice-close {\n  margin-left: auto;\n  padding: 0 2px;\n  border: 0;\n  background: none;\n  color: inherit;\n  font-size: 16px;\n  line-height: 1;\n  cursor: pointer;\n}\n\n.px-state {\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  gap: 10px;\n  margin: 40px auto 0;\n  color: var(--dsw-alias-label-tertiary);\n  text-align: center;\n}\n\n.px-state-error {\n  color: var(--dsw-alias-state-error-primary);\n}\n\n.px-state-error p {\n  margin: 0;\n  overflow-wrap: anywhere;\n}\n\n.px-empty {\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  gap: 8px;\n  width: min(520px, 100%);\n  margin: 56px auto 0;\n  padding: 30px 24px;\n  border: 1px dashed var(--dsw-alias-border-l2);\n  border-radius: var(--dsw-radius-lg);\n  text-align: center;\n}\n\n.px-empty-icon {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 54px;\n  height: 54px;\n  border-radius: 50%;\n  background: var(--dsw-alias-state-business-tertiary);\n  color: var(--dsw-alias-state-business-primary);\n}\n\n.px-empty h2 {\n  margin: 4px 0 0;\n  font: var(--dsw-font-s-14);\n  font-weight: 600;\n}\n\n.px-empty p {\n  margin: 0 0 6px;\n  color: var(--dsw-alias-label-tertiary);\n  font: var(--dsw-font-xxs-12);\n  line-height: 1.55;\n}\n\n/* ── Form dialog ──────────────────────────────────────────────────────── */\n\n.px-modal {\n  width: min(560px, calc(100vw - 32px));\n  max-width: calc(100vw - 32px);\n}\n\n.px-modal-content {\n  min-width: 0;\n}\n\n.px-modal-confirm {\n  width: min(460px, calc(100vw - 32px));\n}\n\n.px-form {\n  display: flex;\n  flex-direction: column;\n  gap: 12px;\n  padding-top: 4px;\n}\n\n.px-form-row {\n  display: grid;\n  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);\n  gap: 10px;\n}\n\n.px-field {\n  display: flex;\n  flex-direction: column;\n  gap: 5px;\n  min-width: 0;\n}\n\n.px-field-narrow {\n  max-width: 150px;\n}\n\n.px-field-label {\n  display: flex;\n  align-items: baseline;\n  gap: 6px;\n  color: var(--dsw-alias-label-secondary);\n  font: var(--dsw-font-xxs-12);\n}\n\n.px-optional {\n  color: var(--dsw-alias-label-tertiary);\n  font: var(--dsw-font-xxxs-11);\n}\n\n.px-select {\n  width: 100%;\n  padding: 7px 8px;\n  border: 1px solid var(--dsw-alias-border-l2);\n  border-radius: var(--dsw-radius-sm);\n  background: var(--dsw-alias-bg-base);\n  color: var(--dsw-alias-label-primary);\n  font: var(--dsw-font-xs-13);\n}\n\n.px-select:focus {\n  border-color: var(--dsw-alias-border-selected);\n  outline: none;\n  box-shadow: 0 0 0 2px var(--dsw-focus-ring-color);\n}\n\n.px-check {\n  display: flex;\n  align-items: center;\n  gap: 7px;\n  color: var(--dsw-alias-label-secondary);\n  font: var(--dsw-font-xxs-12);\n  cursor: pointer;\n}\n\n.px-check input {\n  accent-color: var(--dsw-alias-state-business-primary);\n}\n\n.px-form-note {\n  margin: 0;\n  padding: 8px 9px;\n  border-radius: var(--dsw-radius-sm);\n  background: var(--dsw-alias-bg-multi-select);\n  color: var(--dsw-alias-label-tertiary);\n  font: var(--dsw-font-xxs-12);\n  line-height: 1.5;\n}\n\n.px-form-error {\n  margin: 0;\n  color: var(--dsw-alias-state-error-primary);\n  font: var(--dsw-font-xxs-12);\n  overflow-wrap: anywhere;\n}\n\n.px-form-actions {\n  display: flex;\n  justify-content: flex-end;\n  gap: 8px;\n  margin-top: 2px;\n}\n\n/* ── Delete confirmation ──────────────────────────────────────────────── */\n\n.px-danger-button {\n  color: var(--dsw-alias-state-error-primary);\n  border-color: var(--dsw-alias-state-error-primary);\n}\n\n.px-confirm {\n  display: flex;\n  flex-direction: column;\n  gap: 14px;\n  padding-top: 4px;\n}\n\n.px-confirm-text {\n  margin: 0;\n  color: var(--dsw-alias-label-secondary);\n  font: var(--dsw-font-xs-13);\n  line-height: 1.55;\n  overflow-wrap: anywhere;\n}\n";

// src/client/ProxyPanel.jsx
function useStyleTag() {
  (0, import_react3.useEffect)(() => {
    const element = document.createElement("style");
    element.setAttribute("data-dsh-proxy", "");
    element.textContent = styles_default;
    document.head.append(element);
    return () => {
      element.remove();
    };
  }, []);
}
function TestLine({ test }) {
  if (test === void 0) return null;
  if (test.status === "running") {
    return /* @__PURE__ */ import_react3.default.createElement("p", { className: "px-test px-test-running" }, "Проверка туннеля…");
  }
  if (test.status === "ok") {
    const result2 = test.result;
    return /* @__PURE__ */ import_react3.default.createElement("p", { className: "px-test px-test-ok" }, /* @__PURE__ */ import_react3.default.createElement(import_dsh_client_ui_primitives3.IconCheckOutlineRegular, { size: 13 }), /* @__PURE__ */ import_react3.default.createElement("span", null, "Доступен · ", result2?.latencyMs ?? 0, " мс"), result2?.exitIp !== void 0 && /* @__PURE__ */ import_react3.default.createElement("span", { className: "px-exit-ip" }, "IP ", result2.exitIp));
  }
  return /* @__PURE__ */ import_react3.default.createElement("p", { className: "px-test px-test-fail" }, /* @__PURE__ */ import_react3.default.createElement(import_dsh_client_ui_primitives3.IconWarningTriangleOutlineRegular, { size: 13 }), /* @__PURE__ */ import_react3.default.createElement("span", null, test.result?.error ?? "Проверка не удалась"));
}
function ProxyCard({ proxy, test, onTest, onEdit, onDelete }) {
  const auth = proxy.username === null ? "Без логина" : `Логин: ${proxy.username}`;
  const secret = proxy.hasPassword ? "Пароль сохранён" : "Без пароля";
  return /* @__PURE__ */ import_react3.default.createElement("article", { className: "px-card" }, /* @__PURE__ */ import_react3.default.createElement("div", { className: "px-card-top" }, /* @__PURE__ */ import_react3.default.createElement("span", { className: `px-badge px-badge-${proxy.protocol}` }, PROTOCOL_LABELS[proxy.protocol] ?? proxy.protocol), /* @__PURE__ */ import_react3.default.createElement("h3", { className: "px-card-title", title: proxy.title }, proxy.title), /* @__PURE__ */ import_react3.default.createElement("div", { className: "px-card-actions" }, /* @__PURE__ */ import_react3.default.createElement(
    import_dsh_client_ui_primitives3.Button,
    {
      variant: "ghost",
      size: "sm",
      icon: /* @__PURE__ */ import_react3.default.createElement(import_dsh_client_ui_primitives3.IconPlayOutlineRegular, { size: 15 }),
      "aria-label": `Проверить прокси ${proxy.title}`,
      title: "Проверить",
      onClick: onTest
    }
  ), /* @__PURE__ */ import_react3.default.createElement(
    import_dsh_client_ui_primitives3.Button,
    {
      variant: "ghost",
      size: "sm",
      icon: /* @__PURE__ */ import_react3.default.createElement(import_dsh_client_ui_primitives3.IconEditOutlineRegular, { size: 15 }),
      "aria-label": `Изменить прокси ${proxy.title}`,
      title: "Изменить",
      onClick: onEdit
    }
  ), /* @__PURE__ */ import_react3.default.createElement("span", { className: "px-danger-slot" }, /* @__PURE__ */ import_react3.default.createElement(
    import_dsh_client_ui_primitives3.Button,
    {
      variant: "ghost",
      size: "sm",
      icon: /* @__PURE__ */ import_react3.default.createElement(import_dsh_client_ui_primitives3.IconTrashOutlineRegular, { size: 15 }),
      "aria-label": `Удалить прокси ${proxy.title}`,
      title: "Удалить",
      onClick: onDelete
    }
  )))), /* @__PURE__ */ import_react3.default.createElement("p", { className: "px-address" }, proxy.host, ":", proxy.port), /* @__PURE__ */ import_react3.default.createElement("div", { className: "px-meta" }, /* @__PURE__ */ import_react3.default.createElement("span", { className: "px-chip" }, auth), /* @__PURE__ */ import_react3.default.createElement("span", { className: "px-chip" }, secret), proxy.tags.map((tag) => /* @__PURE__ */ import_react3.default.createElement("span", { key: tag, className: "px-tag" }, tag))), /* @__PURE__ */ import_react3.default.createElement(TestLine, { test }));
}
function ProxyPanel({ store }) {
  useStyleTag();
  const state = (0, import_react3.useSyncExternalStore)(store.subscribe, store.getSnapshot, store.getSnapshot);
  const modal = state.modal;
  const deleteTarget = state.deleteTarget;
  return /* @__PURE__ */ import_react3.default.createElement("div", { className: "px-root" }, /* @__PURE__ */ import_react3.default.createElement("header", { className: "px-header" }, /* @__PURE__ */ import_react3.default.createElement("div", { className: "px-heading" }, /* @__PURE__ */ import_react3.default.createElement("span", { className: "px-heading-icon" }, /* @__PURE__ */ import_react3.default.createElement(import_dsh_client_ui_primitives3.IconGlobeOutlineRegular, { size: 20 })), /* @__PURE__ */ import_react3.default.createElement("div", { className: "px-heading-text" }, /* @__PURE__ */ import_react3.default.createElement("h1", { className: "px-title" }, "Прокси"), /* @__PURE__ */ import_react3.default.createElement("p", { className: "px-subtitle" }, "Общий реестр для плагинов DSH. Пароли хранятся в зашифрованном виде и не покидают хост."))), /* @__PURE__ */ import_react3.default.createElement("div", { className: "px-header-actions" }, /* @__PURE__ */ import_react3.default.createElement(
    import_dsh_client_ui_primitives3.Button,
    {
      variant: "ghost",
      size: "sm",
      icon: /* @__PURE__ */ import_react3.default.createElement(import_dsh_client_ui_primitives3.IconRefreshOutlineRegular, { size: 15 }),
      "aria-label": "Обновить список прокси",
      title: "Обновить",
      disabled: state.phase === "loading",
      onClick: () => {
        void store.refresh();
      }
    }
  ), /* @__PURE__ */ import_react3.default.createElement(
    import_dsh_client_ui_primitives3.Button,
    {
      variant: "primary",
      size: "sm",
      icon: /* @__PURE__ */ import_react3.default.createElement(import_dsh_client_ui_primitives3.IconPlusOutlineRegular, { size: 15 }),
      onClick: () => {
        store.openCreate();
      }
    },
    "Добавить"
  ))), state.notice !== "" && /* @__PURE__ */ import_react3.default.createElement("div", { className: "px-notice", role: "status" }, /* @__PURE__ */ import_react3.default.createElement("span", null, state.notice), /* @__PURE__ */ import_react3.default.createElement("button", { type: "button", className: "px-notice-close", "aria-label": "Скрыть уведомление", onClick: () => {
    store.dismissNotice();
  } }, "×")), /* @__PURE__ */ import_react3.default.createElement("div", { className: "px-body", "data-dialog-open": modal !== null || deleteTarget !== null ? "true" : void 0 }, state.phase === "loading" && /* @__PURE__ */ import_react3.default.createElement("p", { className: "px-state" }, "Загрузка прокси…"), state.phase === "error" && /* @__PURE__ */ import_react3.default.createElement("div", { className: "px-state px-state-error", role: "alert" }, /* @__PURE__ */ import_react3.default.createElement(import_dsh_client_ui_primitives3.IconWarningTriangleOutlineRegular, { size: 18 }), /* @__PURE__ */ import_react3.default.createElement("p", null, "Не удалось загрузить прокси: ", state.error), /* @__PURE__ */ import_react3.default.createElement(import_dsh_client_ui_primitives3.Button, { variant: "ghost", size: "sm", onClick: () => {
    void store.refresh();
  } }, "Повторить")), state.phase === "ready" && state.proxies.length === 0 && /* @__PURE__ */ import_react3.default.createElement("div", { className: "px-empty" }, /* @__PURE__ */ import_react3.default.createElement("span", { className: "px-empty-icon" }, /* @__PURE__ */ import_react3.default.createElement(import_dsh_client_ui_primitives3.IconGlobeOutlineRegular, { size: 28 })), /* @__PURE__ */ import_react3.default.createElement("h2", null, "Прокси пока нет"), /* @__PURE__ */ import_react3.default.createElement("p", null, "Добавьте HTTP, HTTPS или SOCKS5-прокси — с логином и паролем или без них."), /* @__PURE__ */ import_react3.default.createElement(import_dsh_client_ui_primitives3.Button, { variant: "primary", size: "sm", icon: /* @__PURE__ */ import_react3.default.createElement(import_dsh_client_ui_primitives3.IconPlusOutlineRegular, { size: 15 }), onClick: () => {
    store.openCreate();
  } }, "Добавить прокси")), state.phase === "ready" && state.proxies.length > 0 && /* @__PURE__ */ import_react3.default.createElement(import_react3.default.Fragment, null, /* @__PURE__ */ import_react3.default.createElement("p", { className: "px-count" }, state.proxies.length, " ", state.proxies.length === 1 ? "прокси" : "прокси"), /* @__PURE__ */ import_react3.default.createElement("div", { className: "px-list" }, state.proxies.map((proxy) => /* @__PURE__ */ import_react3.default.createElement(
    ProxyCard,
    {
      key: proxy.id,
      proxy,
      test: state.tests[proxy.id],
      onTest: () => {
        void store.test(proxy.id);
      },
      onEdit: () => {
        store.openEdit(proxy);
      },
      onDelete: () => {
        store.openDelete(proxy);
      }
    }
  ))))), /* @__PURE__ */ import_react3.default.createElement(
    ProxyFormModal,
    {
      open: modal !== null,
      mode: modal?.mode ?? "create",
      proxy: modal?.proxy ?? null,
      saving: state.saving,
      error: state.formError,
      onClose: () => {
        store.closeModal();
      },
      onSubmit: (input) => {
        void store.save(input);
      }
    }
  ), /* @__PURE__ */ import_react3.default.createElement(
    import_dsh_client_ui_primitives3.Modal,
    {
      open: deleteTarget !== null,
      onClose: () => {
        store.closeDelete();
      },
      title: "Удалить прокси?",
      description: "Плагины, которые используют этот прокси, потеряют доступ к нему.",
      closeLabel: "Закрыть",
      className: "px-modal px-modal-confirm",
      contentClassName: "px-modal-content"
    },
    /* @__PURE__ */ import_react3.default.createElement("div", { className: "px-confirm" }, /* @__PURE__ */ import_react3.default.createElement("p", { className: "px-confirm-text" }, "Удалить ", /* @__PURE__ */ import_react3.default.createElement("b", null, deleteTarget?.title), " (", deleteTarget === null ? "" : `${deleteTarget.host}:${deleteTarget.port}`, ")? Это действие нельзя отменить."), /* @__PURE__ */ import_react3.default.createElement("div", { className: "px-form-actions" }, /* @__PURE__ */ import_react3.default.createElement(import_dsh_client_ui_primitives3.Button, { variant: "ghost", size: "sm", onClick: () => {
      store.closeDelete();
    }, disabled: state.deleting }, "Отмена"), /* @__PURE__ */ import_react3.default.createElement(import_dsh_client_ui_primitives3.Button, { variant: "outline", size: "sm", type: "button", className: "px-danger-button", disabled: state.deleting, onClick: () => {
      void store.removeConfirmed();
    } }, state.deleting ? "Удаление…" : "Удалить")))
  ));
}

// src/client/index.jsx
var name = "dsh-proxy-client";
var PANEL_ID = "proxy";
var inject = ["slots", "remote", "remoteAccess"];
function createProxyApi(ctx) {
  const call = (method, ...args) => {
    const namespace = ctx.get("remote.proxy");
    if (namespace === void 0 || namespace === null) {
      return Promise.resolve({
        ok: false,
        error: { code: "gateway/service-unavailable", message: 'Remote namespace "proxy" is not mounted' }
      });
    }
    return namespace[method](...args);
  };
  return {
    list: () => call("list"),
    create: (input) => call("create", input),
    update: (id, input) => call("update", id, input),
    delete: (id) => call("delete", id),
    test: (id) => call("test", id)
  };
}
async function apply(ctx) {
  await ctx.remote.$mount(remote_default);
  ctx.effect(() => ctx.remoteAccess.whenAccess("proxy/list", () => {
    const store = new ProxyClientStore(createProxyApi(ctx));
    const disposeMain = ctx.slots.inject("main", () => ctx.slots.register({
      name: "main",
      key: PANEL_ID,
      inject: () => ({ store })
    }, ProxyPanel));
    const disposeIcon = ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
      name: "sidebar.panellist",
      id: PANEL_ID,
      order: 21,
      label: () => "Прокси"
    }, ProxyPanelIcon));
    return () => {
      disposeIcon();
      disposeMain();
      store.dispose();
    };
  }), "dsh-proxy: proxy list panel and sidebar entry");
}
function ProxyPanelIcon({ size, active }) {
  return /* @__PURE__ */ import_react4.default.createElement(ProxyGlyph, { size, active });
}

return module.exports}});
//# sourceURL=dsh-proxy/client.js
