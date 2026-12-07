/**
 * 自动生成，请勿手改 —— 源码在 client/，用 `npm run build` 重新生成。
 * 改完记得把本文件一起提交：`dsh plugin add dsh-ppt-maker` 只安装、不构建。
 */
window.__ModuleLoader__.load({
  id: "dsh-ppt-maker",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
      "use strict";
      var __create = Object.create;
      var __defProp = Object.defineProperty;
      var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
      var __getOwnPropNames = Object.getOwnPropertyNames;
      var __getProtoOf = Object.getPrototypeOf;
      var __hasOwnProp = Object.prototype.hasOwnProperty;
      var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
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
      var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

      // client/index.tsx
      var index_exports = {};
      __export(index_exports, {
        apply: () => apply,
        inject: () => inject,
        name: () => name
      });
      module.exports = __toCommonJS(index_exports);
      var React13 = __toESM(require("react"), 1);

      // client/panel.tsx
      var React12 = __toESM(require("react"), 1);

      // client/api.ts
      var ConflictError = class extends Error {
        constructor(revision, message) {
          super(
            message || (revision === void 0 ? "revision 冲突：服务端没给出版本号" : `revision 冲突：服务端是 ${revision}`)
          );
          __publicField(this, "revision", revision);
          this.name = "ConflictError";
        }
      };
      var PreviewRenderError = class extends Error {
        constructor(code, status, message = code) {
          super(message);
          __publicField(this, "code", code);
          __publicField(this, "status", status);
          this.name = "PreviewRenderError";
        }
      };
      var PREFIX = "/ppt-maker/api";
      var REQUEST_TIMEOUT_MS = 3e4;
      var EXPORT_TIMEOUT_MS = 18e4;
      function timeoutSignal(ms) {
        return typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : void 0;
      }
      function isTimeout(error) {
        const name2 = error?.name;
        return name2 === "TimeoutError" || name2 === "AbortError";
      }
      async function call(path, init, timeoutMs = REQUEST_TIMEOUT_MS) {
        let res;
        try {
          res = await fetch(`${PREFIX}${path}`, {
            signal: timeoutSignal(timeoutMs),
            ...init,
            headers: init?.body ? { "content-type": "application/json", ...init?.headers || {} } : init?.headers
          });
        } catch (error) {
          if (isTimeout(error)) {
            throw new Error(`宿主 ${Math.round(timeoutMs / 1e3)} 秒无响应，已停止等待；未保存的改动仍在本地，可重试或查看宿主日志`);
          }
          throw new Error(`网络不通：连不上宿主路由（${error.message}）`);
        }
        let payload = null;
        try {
          payload = await res.json();
        } catch {
          payload = null;
        }
        if (res.status === 409) {
          const info = payload?.conflict;
          const raw = info?.revision ?? payload?.revision;
          const revision = typeof raw === "number" && Number.isFinite(raw) ? raw : void 0;
          throw new ConflictError(revision, String(payload?.error ?? ""));
        }
        if (!res.ok || !payload || payload.ok === false) {
          throw new Error(String(payload && payload.error || `请求失败（HTTP ${res.status}）`));
        }
        return payload;
      }
      var q = (params) => Object.entries(params).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
      async function failExport(res) {
        if (res.status === 409) {
          const payload = await res.json().catch(() => null);
          const raw = payload?.conflict?.revision;
          const revision = typeof raw === "number" && Number.isFinite(raw) ? raw : void 0;
          throw new ConflictError(revision, payload?.error || "");
        }
        let message = `导出失败（HTTP ${res.status}）`;
        try {
          const payload = await res.json();
          if (payload?.error) message = payload.error;
        } catch {
        }
        throw new Error(message);
      }
      var PREVIEW_TIMEOUT_MS = 12e4;
      var api = {
        async renderPreview(sessionId, key, page, revision, signal) {
          const controller = new AbortController();
          const abort = () => controller.abort();
          signal?.addEventListener("abort", abort, { once: true });
          if (signal?.aborted) abort();
          let timedOut = false;
          const timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, PREVIEW_TIMEOUT_MS);
          try {
            const res = await fetch(`${PREFIX}/render`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ sessionId, key, page, revision }),
              signal: controller.signal
            });
            const payload = await res.json().catch(() => null);
            if (!res.ok || !payload || payload.ok !== true) {
              const code = String(payload?.error || `HTTP ${res.status}`);
              throw new PreviewRenderError(code, res.status, String(payload?.message || code));
            }
            return payload;
          } catch (error) {
            if (timedOut) throw new PreviewRenderError("Timeout", 0, "成品预览生成超过 120 秒，可重试");
            throw error;
          } finally {
            clearTimeout(timer);
            signal?.removeEventListener("abort", abort);
          }
        },
        state: (sessionId) => call(`/state?${q({ sessionId })}`),
        tabOpened: (sessionId, key, requestId) => call(`/tab-opened`, { method: "POST", body: JSON.stringify({ sessionId, key, requestId }) }),
        setActive: (sessionId, key) => call(`/active`, { method: "POST", body: JSON.stringify({ sessionId, key }) }),
        project: (sessionId, key) => call(`/project?${q({ sessionId, key })}`),
        page: (sessionId, key, page) => call(`/page?${q({ sessionId, key, page })}`),
        edit: (sessionId, key, baseRevision, ops) => call(`/edit`, {
          method: "POST",
          body: JSON.stringify({ sessionId, key, baseRevision, ops })
        }),
        undo: (sessionId, key, baseRevision, steps = 1) => call(`/undo`, {
          method: "POST",
          body: JSON.stringify({ sessionId, key, baseRevision, steps })
        }),
        redo: (sessionId, key, baseRevision, steps = 1) => call(`/redo`, {
          method: "POST",
          body: JSON.stringify({ sessionId, key, baseRevision, steps })
        }),
        uploadMedia: (sessionId, key, payload) => call(`/media/upload`, {
          method: "POST",
          body: JSON.stringify({ sessionId, key, ...payload })
        }),
        mediaUrl: (sessionId, key, src) => `${PREFIX}/media?${q({ sessionId, key, src })}`,
        /**
         * 面板导出口径：宿主把 pptx 落到工程目录 `export/` 下，只回相对路径与字节数——
         * 桌面外壳的下载没有可回读的落点，落盘 + 可见路径才是「点了就有反应」的确定性结果。
         */
        async exportPptxToProject(sessionId, key) {
          let res;
          try {
            res = await fetch(`${PREFIX}/export`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ sessionId, key, save: true }),
              signal: timeoutSignal(EXPORT_TIMEOUT_MS)
            });
          } catch (error) {
            if (isTimeout(error)) throw new Error(`导出 ${EXPORT_TIMEOUT_MS / 1e3} 秒未完成，已停止等待；可查看宿主日志后重试`);
            throw new Error(`网络不通：连不上宿主路由（${error.message}）`);
          }
          if (!res.ok) await failExport(res);
          const payload = await res.json().catch(() => ({}));
          return {
            relativePath: String(payload?.relativePath || ""),
            absolutePath: String(payload?.absolutePath || ""),
            filename: String(payload?.filename || "deck.pptx"),
            revision: Number(payload?.revision || 0),
            historyCursor: Number(payload?.historyCursor),
            bytes: Number(payload?.bytes || 0)
          };
        },
        /**
         * 导出产物的主机侧「打开方式」：枚举系统关联应用（与 DSH「已编辑」文件菜单同一套
         * dsh-native-command 原语）。canOpen=false 或查询失败时 applications 为空数组——
         * 菜单降级为只剩「显示文件位置」。
         */
        async exportOpenMenu(sessionId, key, file) {
          const params = `sessionId=${encodeURIComponent(sessionId)}&key=${encodeURIComponent(key)}&file=${encodeURIComponent(file)}`;
          const payload = await call(`/export/open-menu?${params}`);
          return { canOpen: Boolean(payload?.canOpen), applications: Array.isArray(payload?.applications) ? payload.applications : [] };
        },
        /** 打开导出文件：默认关联应用 / 指定 application(id) / action:'reveal' 显示文件位置。 */
        async exportOpen(sessionId, key, file, opts) {
          await call(`/export/open`, {
            method: "POST",
            body: JSON.stringify({ sessionId, key, file, application: opts?.application, action: opts?.action })
          });
        },
        /** 版本历史列表：游标位置 + 全部快照元数据（升序）。 */
        async listHistory(sessionId, key) {
          const params = `sessionId=${encodeURIComponent(sessionId)}&key=${encodeURIComponent(key)}`;
          return call(`/history?${params}`);
        },
        /** 读一份历史快照（已按 PPTD 解析，面板画布直渲预览用；只读，不动工程）。 */
        async getHistoryPages(sessionId, key, revision) {
          const params = `sessionId=${encodeURIComponent(sessionId)}&key=${encodeURIComponent(key)}&revision=${revision}`;
          return call(`/history/pages?${params}`);
        },
        /** 恢复到指定历史版本；baseRevision 过期 → 409 ConflictError。 */
        async restoreHistory(sessionId, key, revision, baseRevision) {
          return call(`/history/restore`, {
            method: "POST",
            body: JSON.stringify({ sessionId, key, revision, baseRevision })
          });
        }
      };

      // client/icons.tsx
      var React = __toESM(require("react"), 1);
      var import_jsx_runtime = require("react/jsx-runtime");
      function PptMark({ size = 16, className, style }) {
        const uid = React.useId().replace(/:/g, "");
        const back = `ppt-mark-back-${uid}`;
        const front = `ppt-mark-front-${uid}`;
        return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { width: size, height: size, viewBox: "0 0 36 36", fill: "none", "aria-hidden": "true", className, style, children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("defs", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("linearGradient", { id: back, x1: "13", y1: "8", x2: "28", y2: "20", gradientUnits: "userSpaceOnUse", children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("stop", { stopColor: "#FF9E66" }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("stop", { offset: "1", stopColor: "#FA541C" })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("linearGradient", { id: front, x1: "7", y1: "13", x2: "25", y2: "27", gradientUnits: "userSpaceOnUse", children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("stop", { stopColor: "#69B9FF" }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("stop", { offset: "1", stopColor: "#324DE2" })
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("g", { transform: "translate(18 18) scale(1.3) translate(-18 -18)", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "13.5", y: "8", width: "14", height: "11", rx: "2.5", fill: `url(#${back})` }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "8", y: "13.5", width: "17", height: "13", rx: "2.5", fill: `url(#${front})` }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "11.5", y: "17", width: "10", height: "2", rx: "1", fill: "#FFFFFF" }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "11.5", y: "21", width: "6.5", height: "2", rx: "1", fill: "#FFFFFF", fillOpacity: "0.85" })
          ] })
        ] });
      }
      function GlyphSvg({ size = 14, className, style, children, viewBox = "0 0 16 16" }) {
        return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { width: size, height: size, viewBox, fill: "currentColor", "aria-hidden": "true", className, style, children });
      }
      function UndoGlyph(props) {
        return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(GlyphSvg, { ...props, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M3.34 6.47 5.47 4.34a.5.5 0 0 0-.7-.7L2.58 5.8a.6.6 0 0 0 0 .85l2.19 2.18a.5.5 0 0 0 .7-.7L3.35 6h5.15a3.25 3.25 0 0 1 0 6.5H6.4a.5.5 0 0 0 0 1h2.1a4.25 4.25 0 0 0 0-8.5H3.34Z" }) });
      }
      function RedoGlyph(props) {
        return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(GlyphSvg, { ...props, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M12.66 6.47 10.53 4.34a.5.5 0 0 1 .7-.7l2.19 2.16a.6.6 0 0 1 0 .85l-2.19 2.18a.5.5 0 0 1-.7-.7L12.65 6H7.5a3.25 3.25 0 0 0 0 6.5h2.1a.5.5 0 0 1 0 1H7.5a4.25 4.25 0 0 1 0-8.5h5.16Z" }) });
      }
      function ExportGlyph(props) {
        return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(GlyphSvg, { ...props, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M8 1.5a.5.5 0 0 1 .5.5v6.8l2.15-2.15a.5.5 0 0 1 .7.7l-3 3a.5.5 0 0 1-.7 0l-3-3a.5.5 0 0 1 .7-.7L7.5 8.8V2a.5.5 0 0 1 .5-.5ZM2.5 10a.5.5 0 0 1 .5.5V13a.5.5 0 0 0 .5.5h9a.5.5 0 0 0 .5-.5v-2.5a.5.5 0 0 1 1 0V13a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 13v-2.5a.5.5 0 0 1 .5-.5Z" }) });
      }
      function NewPageGlyph(props) {
        return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(GlyphSvg, { ...props, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M3.5 1A1.5 1.5 0 0 0 2 2.5v11A1.5 1.5 0 0 0 3.5 15h9a1.5 1.5 0 0 0 1.5-1.5v-11A1.5 1.5 0 0 0 12.5 1h-9ZM3 2.5A.5.5 0 0 1 3.5 2h9a.5.5 0 0 1 .5.5v11a.5.5 0 0 1-.5.5h-9a.5.5 0 0 1-.5-.5v-11Zm5 2a.5.5 0 0 1 .5.5v2h2a.5.5 0 0 1 0 1h-2v2a.5.5 0 0 1-1 0V8h-2a.5.5 0 0 1 0-1h2V5a.5.5 0 0 1 .5-.5Z" }) });
      }
      function ImportGlyph(props) {
        return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(GlyphSvg, { ...props, children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M8 1.5a.5.5 0 0 1 .5.5v4.8l1.4-1.4a.5.5 0 0 1 .7.7L8 8.7 5.4 6.1a.5.5 0 0 1 .7-.7l1.4 1.4V2a.5.5 0 0 1 .5-.5Z" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M2.5 8.5h3V10h-3v3.5A.5.5 0 0 0 3 14h10a.5.5 0 0 0 .5-.5V10h-3V8.5h3A1.5 1.5 0 0 1 15 10v3.5A1.5 1.5 0 0 1 13.5 15h-11A1.5 1.5 0 0 1 1 13.5V10a1.5 1.5 0 0 1 1.5-1.5Z" })
        ] });
      }
      function HistoryGlyph(props) {
        return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(GlyphSvg, { ...props, children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M4.5 2A1.5 1.5 0 0 0 3 3.5v8A1.5 1.5 0 0 0 4.5 13H5v-1h-.5a.5.5 0 0 1-.5-.5v-8a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 .5.5V5h1V3.5A1.5 1.5 0 0 0 12 2H4.5Z", opacity: "0.45" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M6.5 4A1.5 1.5 0 0 0 5 5.5v7A1.5 1.5 0 0 0 6.5 14h7a1.5 1.5 0 0 0 1.5-1.5v-7A1.5 1.5 0 0 0 13.5 4h-7ZM6 5.5a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-.5.5h-7a.5.5 0 0 1-.5-.5v-7Z" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M7.6 8.6a.5.5 0 0 1 .7-.7l.7.7V6.5a.5.5 0 0 1 1 0v1.9l.7-.7a.5.5 0 0 1 .7.7l-1.5 1.5a.5.5 0 0 1-.7 0l-1.6-1.3Z" })
        ] });
      }
      function FolderGlyph(props) {
        return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(GlyphSvg, { ...props, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M1.75 3.5A1.75 1.75 0 0 1 3.5 1.75h2.2c.55 0 1.06.26 1.4.7l.9 1.2h4.25A1.75 1.75 0 0 1 14 5.42v5.83a1.75 1.75 0 0 1-1.75 1.75H3.5A1.75 1.75 0 0 1 1.75 11.25V3.5Zm1.75-.25a.25.25 0 0 0-.25.25v7.75c0 .14.11.25.25.25h8.75a.25.25 0 0 0 .25-.25V5.42a.25.25 0 0 0-.25-.25H7.94a.75.75 0 0 1-.6-.3l-.99-1.32a.25.25 0 0 0-.2-.1H3.5Z" }) });
      }

      // client/components/ProjectList.tsx
      var React2 = __toESM(require("react"), 1);

      // client/project-name.ts
      function projectName(dir) {
        return dir.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
      }

      // client/components/ProjectList.tsx
      var import_jsx_runtime2 = require("react/jsx-runtime");
      function ProjectList({ store }) {
        const state = React2.useSyncExternalStore(store.subscribe, store.getSnapshot);
        if (!state.projects.length) {
          return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "ppt-blank", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "ppt-blank-card", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "ppt-brand", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(PptMark, { size: 20 }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: "PPT 创客" })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: "本会话还没有登记过任何演示文稿工程。" })
          ] }) });
        }
        return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "ppt-blank", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "ppt-blank-card", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "ppt-brand", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(PptMark, { size: 20 }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: "PPT 创客" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("p", { children: [
            "点一份继续编辑；或者让模型 ",
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { children: "ppt_open" }),
            "。"
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "ppt-projlist", role: "list", children: state.projects.map((proj) => {
            const active = proj.key === state.activeKey;
            return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
              "button",
              {
                type: "button",
                className: "ppt-projrow",
                "data-active": active ? "true" : "false",
                onClick: () => void store.actions.openProject(proj.key),
                "aria-pressed": active,
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "ppt-projrow-title", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(PptMark, { size: 14 }),
                    projectName(proj.dir)
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "ppt-projrow-meta", children: [
                    "key ",
                    proj.key
                  ] })
                ]
              },
              proj.key
            );
          }) }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("p", { style: { fontSize: 11, color: "var(--dsw-alias-label-secondary)", marginTop: 10 }, children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(ImportGlyph, { size: 11, style: { verticalAlign: -1 } }),
            " 导入 .pptx → 走模型工具（ppt_import / ppt_open）"
          ] })
        ] }) });
      }

      // client/components/ThumbStrip.tsx
      var React5 = __toESM(require("react"), 1);

      // client/components/PptdView.tsx
      var React4 = __toESM(require("react"), 1);

      // client/render/media.ts
      function canvasMediaUrl(ref, resolve) {
        if (typeof ref !== "string") return "";
        const relative = ref.replaceAll("\\", "/");
        const parts = relative.split("/");
        if (parts.length < 2 || parts[0] !== "media" || relative.includes(":") || parts.some((p) => !p || p === "." || p === "..")) return "";
        return resolve ? resolve(relative) : parts.map(encodeURIComponent).join("/");
      }

      // client/render/image-resource.ts
      var resources = /* @__PURE__ */ new Map();
      function acquireImage(src, svg = false) {
        const key = `${svg ? "svg" : "image"}:${src}`;
        let entry = resources.get(key);
        if (!entry) {
          const controller = new AbortController();
          const created = { users: 0, controller, promise: Promise.resolve({ failure: { kind: "network" } }) };
          created.promise = (async () => {
            try {
              const response = await fetch(src, { signal: controller.signal });
              if (!response.ok) return { failure: { kind: response.status === 404 ? "missing" : "http", status: response.status } };
              const bytes = await response.blob();
              if (controller.signal.aborted) return { failure: { kind: "network" } };
              created.url = URL.createObjectURL(svg ? new Blob([bytes], { type: "image/svg+xml" }) : bytes);
              return { url: created.url };
            } catch {
              return { failure: { kind: "network" } };
            }
          })();
          resources.set(key, created);
          void created.promise.then((result) => {
            if (result.failure && resources.get(key) === created) resources.delete(key);
          });
          entry = created;
        }
        entry.users++;
        const current = entry;
        let released = false;
        return {
          result: current.promise,
          release() {
            if (released) return;
            released = true;
            current.users--;
            queueMicrotask(() => {
              if (current.users) return;
              if (resources.get(key) === current) resources.delete(key);
              current.controller.abort();
              if (current.url) URL.revokeObjectURL(current.url);
            });
          }
        };
      }
      function invalidateDecodedImage(src, svg, url) {
        const key = `${svg ? "svg" : "image"}:${src}`;
        if (resources.get(key)?.url === url) resources.delete(key);
      }
      function imageFailureText(failure) {
        switch (failure.kind) {
          case "missing":
            return "图片文件不存在（HTTP 404）";
          case "http":
            return `图片 HTTP 访问失败（${failure.status}）`;
          case "network":
            return "图片网络访问失败";
          case "decode":
            return "图片解码失败";
          case "source":
            return "图片缺少有效的工程媒体 src";
        }
      }

      // client/render/sanitize.ts
      var ALLOWED_TAGS = /* @__PURE__ */ new Set([
        "p",
        "ul",
        "ol",
        "li",
        "br",
        "span",
        "strong",
        "em",
        "u",
        "s",
        "sup",
        "sub",
        "b",
        "i",
        "a"
      ]);
      var DROP_WITH_CONTENT = /* @__PURE__ */ new Set([
        "script",
        "style",
        "template",
        "noscript",
        "iframe",
        "object",
        "embed",
        "svg",
        "math",
        "title",
        "textarea",
        "select",
        "head"
      ]);
      var SAFE_HREF = /^(https?:\/\/|mailto:)/i;
      function linkAttrs(href) {
        const value = (href ?? "").trim();
        if (!SAFE_HREF.test(value)) return "";
        return ` href="${escapeAttr(value)}" target="_blank" rel="noopener noreferrer"`;
      }
      var ALLOWED_CSS = /* @__PURE__ */ new Set([
        "text-align",
        "line-height",
        "margin-top",
        "margin-left",
        "margin-right",
        "color",
        "background-color",
        "font-size",
        "font-family",
        "font-weight",
        "font-style",
        "text-decoration"
      ]);
      var CSS_VALUE_DENY = /(url\s*\(|expression\s*\(|javascript:|vbscript:|@import|<|>)/i;
      function sanitizeStyle(style) {
        const out = [];
        for (const decl of style.split(";")) {
          const idx = decl.indexOf(":");
          if (idx < 0) continue;
          const prop = decl.slice(0, idx).trim().toLowerCase();
          const value = decl.slice(idx + 1).trim();
          if (!ALLOWED_CSS.has(prop)) continue;
          if (!value || CSS_VALUE_DENY.test(value)) continue;
          if (prop === "text-align" && value.toLowerCase() === "distributed") {
            out.push("text-align:justify", "text-align-last:justify");
            continue;
          }
          out.push(`${prop}:${value}`);
        }
        return out.join(";");
      }
      function sanitizeHtml(html) {
        if (typeof DOMParser === "undefined") return sanitizeHtmlString(html);
        const doc = new DOMParser().parseFromString(html, "text/html");
        if (!doc.body) return "";
        return cleanChildren(doc.body);
      }
      function cleanChildren(node) {
        let out = "";
        for (const child of Array.from(node.childNodes)) {
          if (child.nodeType === 3) {
            out += escapeHtml(child.textContent ?? "");
          } else if (child.nodeType === 1) {
            out += cleanElement(child);
          }
        }
        return out;
      }
      function cleanElement(el) {
        const tag = el.tagName.toLowerCase();
        if (DROP_WITH_CONTENT.has(tag)) return "";
        if (!ALLOWED_TAGS.has(tag)) {
          return cleanChildren(el);
        }
        if (tag === "br") return "<br>";
        let style = "";
        const raw = el.getAttribute("style");
        if (raw) {
          const cleaned = sanitizeStyle(raw);
          if (cleaned) style = ` style="${escapeAttr(cleaned)}"`;
        }
        const link = tag === "a" ? linkAttrs(el.getAttribute("href")) : "";
        return `<${tag}${link}${style}>${cleanChildren(el)}</${tag}>`;
      }
      function sanitizeHtmlString(html) {
        let out = String(html);
        out = out.replace(/<(script|style|iframe|object|embed|form|link|meta)[\s\S]*?<\/\1>/gi, "");
        out = out.replace(/<(script|style|iframe|object|embed|form|link|meta)[^>]*\/?>/gi, "");
        out = out.replace(/\son\w+\s*=\s*"[^"]*"/gi, "");
        out = out.replace(/\son\w+\s*=\s*'[^']*'/gi, "");
        out = out.replace(/\son\w+\s*=\s*[^\s>]+/gi, "");
        out = out.replace(/(href|src)\s*=\s*(["']?)\s*(javascript|vbscript):[^"'>]*\2/gi, "");
        out = out.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)((?:\s+(?:"[^"]*"|'[^']*'|[^'">])*)?)\s*\/?>/g, (m, tag) => {
          const t = tag.toLowerCase();
          if (!ALLOWED_TAGS.has(t)) return "";
          if (t === "br") return "<br>";
          return m.startsWith("</") ? `</${t}>` : cleanOpenTag(m, t);
        });
        return out;
      }
      function cleanOpenTag(tagText, tag) {
        const styleMatch = tagText.match(/\sstyle\s*=\s*"([^"]*)"/i) || tagText.match(/\sstyle\s*=\s*'([^']*)'/i);
        const cleaned = styleMatch ? sanitizeStyle(styleMatch[1]) : "";
        const hrefMatch = tag === "a" ? tagText.match(/\shref\s*=\s*"([^"]*)"/i) || tagText.match(/\shref\s*=\s*'([^']*)'/i) : null;
        const link = hrefMatch ? linkAttrs(hrefMatch[1].replace(/&amp;/g, "&")) : "";
        return cleaned ? `<${tag}${link} style="${escapeAttr(cleaned)}">` : `<${tag}${link}>`;
      }
      function escapeHtml(s) {
        return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      }
      function escapeAttr(s) {
        return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      }

      // client/render/resolve.ts
      function resolveColor(value, theme) {
        if (typeof value !== "string" || !value) return void 0;
        if (value.startsWith("$")) {
          const key = value.slice(1);
          const hit = theme?.colors?.[key];
          return typeof hit === "string" ? hit : void 0;
        }
        return value;
      }
      var COLOR_PICKER_FALLBACK = "#1f2937";
      function normalizeHex(value) {
        if (typeof value !== "string") return null;
        const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(value.trim());
        if (!m) return null;
        let h = m[1].toLowerCase();
        if (h.length === 3) h = h.split("").map((c) => c + c).join("");
        return `#${h}`;
      }
      function colorFieldModel(value, theme) {
        const raw = typeof value === "string" ? value.trim() : "";
        if (!raw) return { ref: null, swatch: null, picker: COLOR_PICKER_FALLBACK };
        if (raw.startsWith("$")) {
          const resolved = theme?.colors?.[raw.slice(1)];
          const hex2 = normalizeHex(resolved);
          return { ref: raw, swatch: hex2, picker: hex2 ?? COLOR_PICKER_FALLBACK };
        }
        const hex = normalizeHex(raw);
        return { ref: null, swatch: hex, picker: hex ?? COLOR_PICKER_FALLBACK };
      }
      function deckTheme(deck) {
        const theme = deck?.theme;
        return theme && typeof theme === "object" ? theme : null;
      }
      function resolveTextStyle(content, theme) {
        const out = {};
        const ref = content.style;
        if (typeof ref === "string" && ref.startsWith("$")) {
          const base = theme?.textStyles?.[ref.slice(1)];
          if (base && typeof base === "object") Object.assign(out, base);
        }
        for (const [k, v] of Object.entries(content)) {
          if (k === "style" || k === "text" || k === "align" || k === "wrap") continue;
          out[k] = v;
        }
        if (typeof out.color === "string") out.color = resolveColor(out.color, theme) ?? out.color;
        if (typeof out.backgroundColor === "string")
          out.backgroundColor = resolveColor(out.backgroundColor, theme) ?? out.backgroundColor;
        return out;
      }
      function fillToCss(fill, theme, resolveMedia) {
        if (!fill || typeof fill !== "object") return void 0;
        const f = fill;
        const type = f.type;
        if (type === "solid") {
          return resolveColor(f.color, theme);
        }
        if (type === "gradient") {
          const stops = Array.isArray(f.stops) ? f.stops : [];
          const parts = stops.map((s) => {
            const st = s;
            const c = resolveColor(st.color, theme);
            if (!c) return null;
            const pos = typeof st.position === "number" ? st.position : typeof st.offset === "number" ? st.offset : 0;
            return `${c} ${Math.round(pos * 100)}%`;
          }).filter((x) => Boolean(x));
          if (!parts.length) return void 0;
          if (f.gradientType === "radial") return `radial-gradient(circle, ${parts.join(", ")})`;
          const pptdAngle = typeof f.angle === "number" ? f.angle : 0;
          return `linear-gradient(${pptdAngle + 90}deg, ${parts.join(", ")})`;
        }
        if (type === "pattern") {
          const fg = resolveColor(f.foreground, theme);
          const bg = resolveColor(f.background, theme);
          if (!fg || !bg) return fg ?? bg;
          return patternToCss(typeof f.preset === "string" ? f.preset : "pct50", fg, bg);
        }
        if (type === "image") {
          const src = canvasMediaUrl(f.src, resolveMedia);
          if (!src) return void 0;
          return `url("${escapeAttr(src)}") center/cover no-repeat`;
        }
        return void 0;
      }
      function borderToCss(border, theme) {
        if (!border || typeof border !== "object") return void 0;
        const b = border;
        const color = resolveColor(b.color, theme);
        if (!color) return void 0;
        const width = typeof b.width === "number" ? b.width : 1;
        const style = typeof b.style === "string" ? b.style : "solid";
        return `${width}px ${style} ${color}`;
      }
      function backgroundToCss(background, theme, resolveMedia) {
        if (typeof background === "string") return resolveColor(background, theme);
        if (background && typeof background === "object") {
          const b = background;
          if (typeof b.color === "string" && !b.type) return resolveColor(b.color, theme);
          return fillToCss(b, theme, resolveMedia);
        }
        return void 0;
      }
      function patternToCss(preset, fg, bg) {
        const heavy = /^dk|^wd/.test(preset);
        const light = /^lt|^nar|^dash/.test(preset);
        const line = heavy ? 3 : light ? 1 : 2;
        const step = /^nar/.test(preset) ? 4 : /^wd/.test(preset) ? 10 : 8;
        const stripes = (angle) => `repeating-linear-gradient(${angle}deg, ${fg} 0 ${line}px, transparent ${line}px ${step}px)`;
        const base = /Horz$|^horz$/.test(preset) ? [stripes(0)] : /Vert$|^vert$/.test(preset) ? [stripes(90)] : /UpDiag$|^upDiag$/.test(preset) ? [stripes(45)] : /DnDiag$|^dnDiag$/.test(preset) ? [stripes(-45)] : preset === "cross" || /Grid$/.test(preset) ? [stripes(0), stripes(90)] : preset === "diagCross" ? [stripes(45), stripes(-45)] : null;
        if (base) return `${base.join(", ")}, ${bg}`;
        const pct = /^pct(\d+)$/.exec(preset);
        const ink = pct ? Number(pct[1]) / 100 : 0.25;
        return blendCss(fg, bg, ink);
      }
      function blendCss(fg, bg, t) {
        const rgb = (hex) => {
          const m = /^#([0-9a-f]{6})/i.exec(hex);
          return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null;
        };
        const a = rgb(fg);
        const b = rgb(bg);
        if (!a || !b) return bg;
        const mix = a.map((v, i) => Math.round(v * t + b[i] * (1 - t)));
        return `#${mix.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
      }
      function shadowToCss(shadow, theme) {
        if (!shadow || typeof shadow !== "object") return void 0;
        const s = shadow;
        const color = resolveColor(s.color, theme) ?? "#00000080";
        const blur = typeof s.blur === "number" ? s.blur : 0;
        const offset = Array.isArray(s.offset) ? s.offset : [0, 0];
        const ox = typeof offset[0] === "number" ? offset[0] : 0;
        const oy = typeof offset[1] === "number" ? offset[1] : 0;
        return `${ox}px ${oy}px ${blur}px ${color}`;
      }

      // client/render/points.ts
      function pathFromPoints(pts, curve) {
        const [x0, y0] = pts[0];
        if (curve === "sharp" || pts.length === 2) {
          return `M${x0},${y0} ` + pts.slice(1).map(([x, y]) => `L${x},${y}`).join(" ");
        }
        let d = `M${x0},${y0}`;
        let i = 1;
        while (i < pts.length - 1) {
          const c1 = pts[i];
          if (i + 1 === pts.length - 1) {
            const end2 = pts[i + 1];
            d += ` Q${c1[0]},${c1[1]} ${end2[0]},${end2[1]}`;
            break;
          }
          const c2 = pts[i + 1];
          const end = pts[i + 2];
          d += ` C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${end[0]},${end[1]}`;
          i += 2;
        }
        return d;
      }

      // client/render/canvas-fit.ts
      function gcd(a, b) {
        let p = Math.abs(Math.round(a));
        let q2 = Math.abs(Math.round(b));
        while (q2) [p, q2] = [q2, p % q2];
        return p || 1;
      }
      function fitCanvas(cw, ch, w, h, dpr) {
        if (!(cw > 0) || !(w > 0) || !(h > 0)) return null;
        const ratio = dpr > 0 ? dpr : 1;
        const raw = Math.min(cw / w, ch > 0 ? ch / h : cw / w);
        const unit = gcd(w, h) * ratio;
        const steps = Math.floor(raw * unit + 1e-6);
        const scale = steps > 0 ? steps / unit : raw;
        const snap = (v) => Math.round(v * ratio) / ratio;
        return { scale, x: snap((cw - w * scale) / 2), y: snap((ch - h * scale) / 2) };
      }

      // client/render/table-rows.ts
      function normTableRows(rows) {
        if (!Array.isArray(rows)) return [];
        return rows.map(
          (r) => Array.isArray(r) ? r.map((c) => c && typeof c === "object" ? c : { text: c ?? "" }) : []
        );
      }
      function equalRatios(n) {
        return n > 0 ? Array.from({ length: n }, () => 1 / n) : [];
      }

      // client/render/table-model.ts
      function ratioList(value, count) {
        const nums = Array.isArray(value) ? value.filter((n) => typeof n === "number" && Number.isFinite(n) && n > 0) : [];
        if (nums.length === count && count > 0) {
          const sum = nums.reduce((a, b) => a + b, 0);
          return nums.map((n) => n / sum);
        }
        return Array.from({ length: Math.max(count, 1) }, () => 1 / Math.max(count, 1));
      }
      function tableStyleOf(content, theme) {
        const style = content.style;
        if (style && typeof style === "object" && !Array.isArray(style)) return style;
        if (typeof style === "string" && style.startsWith("$")) {
          const hit = theme?.tableStyles?.[style.slice(1)];
          if (hit && typeof hit === "object") return hit;
        }
        return {};
      }
      function tableCategoryStyleOf(style, r, c, lastRow, lastCol) {
        const bodyStyles = Array.isArray(style.bodyStyles) ? style.bodyStyles : [];
        const rowStyle = r === 0 ? style.firstRowStyle : r === lastRow ? style.lastRowStyle : bodyStyles.length ? bodyStyles[(r - 1) % bodyStyles.length] : void 0;
        const colStyle = c === 0 ? style.firstColumnStyle : c === lastCol ? style.lastColumnStyle : void 0;
        const row = rowStyle && typeof rowStyle === "object" ? rowStyle : {};
        const col = colStyle && typeof colStyle === "object" ? colStyle : {};
        return style.rowOverColumn === false ? { ...row, ...col } : { ...col, ...row };
      }
      var DEFAULT_CELL_BORDER = "1px solid #000000";
      function sideCss(side, theme) {
        if (side === null) return "none";
        if (side && typeof side === "object") return borderToCss(side, theme) ?? DEFAULT_CELL_BORDER;
        return DEFAULT_CELL_BORDER;
      }
      function cellBorderStyle(border, theme) {
        let sides;
        if (Array.isArray(border) && border.length === 2) sides = [border[0], border[1], border[0], border[1]];
        else if (Array.isArray(border) && border.length === 4) sides = [border[0], border[1], border[2], border[3]];
        else sides = [border, border, border, border];
        const [top, right, bottom, left] = sides.map((side) => sideCss(side, theme));
        return { borderTop: top, borderRight: right, borderBottom: bottom, borderLeft: left };
      }
      function tableCellViewModel(cell, base, theme) {
        const merged = { ...base, ...cell };
        const textStyle = resolveTextStyle({ ...merged, style: cell.textStyle }, theme);
        const align = Array.isArray(merged.align) ? merged.align : ["center", "middle"];
        const fontFamily = typeof textStyle.fontFamily === "string" ? textStyle.fontFamily : void 0;
        const fontSize = typeof textStyle.fontSize === "number" ? textStyle.fontSize : 14;
        return {
          html: sanitizeHtml(String(cell.text ?? "")),
          background: fillToCss(merged.fill, theme),
          color: resolveColor(textStyle.color, theme) ?? "#1f2937",
          fontFamily: fontFamily ? `'${fontFamily}', sans-serif` : void 0,
          fontSize,
          fontWeight: textStyle.bold ? 700 : 400,
          fontStyle: textStyle.italic ? "italic" : "normal",
          lineHeight: typeof textStyle.lineHeight === "number" ? textStyle.lineHeight : 1.25,
          textAlign: align[0] === "center" ? "center" : align[0] === "right" ? "right" : "left",
          justifyContent: align[0] === "center" ? "center" : align[0] === "right" ? "flex-end" : "flex-start",
          alignItems: align[1] === "top" ? "flex-start" : align[1] === "bottom" ? "flex-end" : "center",
          ...cellBorderStyle(merged.border, theme)
        };
      }
      function tableModelOf(content) {
        const rows = normTableRows(content.rows);
        const widestRow = Math.max(
          0,
          ...rows.map((row) => row.reduce((sum, cell) => sum + Math.max(1, Number(cell.colSpan) || 1), 0))
        );
        const columns = Array.isArray(content.columnWidths) && content.columnWidths.length > 0 ? content.columnWidths.length : widestRow;
        const occupied = rows.map(() => new Array(columns).fill(false));
        const cells = [];
        rows.forEach((row, r) => {
          let c = 0;
          for (const cell of row) {
            while (c < columns && occupied[r][c]) c += 1;
            if (c >= columns) break;
            const rowSpan = Math.max(1, Math.min(Number(cell.rowSpan) || 1, rows.length - r));
            const colSpan = Math.max(1, Math.min(Number(cell.colSpan) || 1, columns - c));
            for (let dr = 0; dr < rowSpan; dr++) for (let dc = 0; dc < colSpan; dc++) occupied[r + dr][c + dc] = true;
            cells.push({ r, c, rowSpan, colSpan, cell });
            c += colSpan;
          }
        });
        return {
          rows,
          cells,
          columns,
          columnWidths: ratioList(content.columnWidths, columns),
          rowHeights: ratioList(content.rowHeights, rows.length)
        };
      }

      // client/components/TableView.tsx
      var import_jsx_runtime3 = require("react/jsx-runtime");
      function TableView({ content, theme }) {
        const model = tableModelOf(content);
        if (!model.rows.length || !model.columns) {
          return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { style: { fontSize: 12, color: "#6b7280", padding: 8 }, children: "空表格" });
        }
        const tableStyle = tableStyleOf(content, theme);
        const baseStyle = tableStyle.cellStyle && typeof tableStyle.cellStyle === "object" ? tableStyle.cellStyle : {};
        return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
          "div",
          {
            className: "pptd-table-grid",
            style: {
              display: "grid",
              gridTemplateColumns: model.columnWidths.map((r) => `${r}fr`).join(" "),
              gridTemplateRows: model.rowHeights.map((r) => `${r}fr`).join(" "),
              width: "100%",
              height: "100%",
              overflow: "hidden",
              borderCollapse: "collapse"
            },
            children: model.cells.map(({ r, c, rowSpan, colSpan, cell }) => {
              const category = tableCategoryStyleOf(tableStyle, r, c, model.rows.length - 1, model.columns - 1);
              const { html, ...style } = tableCellViewModel(cell, { ...baseStyle, ...category }, theme);
              return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                "div",
                {
                  className: "pptd-table-cell",
                  style: {
                    ...style,
                    gridRow: `${r + 1} / span ${rowSpan}`,
                    gridColumn: `${c + 1} / span ${colSpan}`,
                    boxSizing: "border-box",
                    minWidth: 0,
                    minHeight: 0,
                    overflow: "hidden",
                    padding: "0 8px",
                    display: "flex"
                  },
                  dangerouslySetInnerHTML: { __html: html }
                },
                `${r}:${c}`
              );
            })
          }
        );
      }

      // client/components/ChartView.tsx
      var React3 = __toESM(require("react"), 1);

      // client/render/chart-model.ts
      var CHART_PALETTE = ["#2456c4", "#c8102e", "#f2b705", "#2e7d5b", "#7a4ca3", "#d56a2d"];
      function patternOf(fill, theme) {
        if (!fill || typeof fill !== "object") return void 0;
        const rec = fill;
        if (rec.type !== "pattern" || typeof rec.preset !== "string") return void 0;
        const foreground = resolveColor(rec.foreground, theme);
        const background = resolveColor(rec.background, theme);
        if (!foreground || !background) return void 0;
        return { preset: rec.preset, foreground, background };
      }
      function paintOf(fill, index, theme) {
        const first = Array.isArray(fill) ? fill[0] : fill;
        const pattern = patternOf(first, theme);
        if (pattern) return { color: pattern.foreground, pattern };
        if (typeof first === "string") {
          return { color: resolveColor(first, theme) ?? CHART_PALETTE[index % CHART_PALETTE.length] };
        }
        if (first && typeof first === "object") {
          const rec = first;
          const solid = resolveColor(rec.color, theme);
          if (solid) return { color: solid };
          const stops = Array.isArray(rec.stops) ? rec.stops : [];
          const stop = stops[0];
          const gradient = resolveColor(stop?.color, theme);
          if (gradient) return { color: gradient };
        }
        return { color: CHART_PALETTE[index % CHART_PALETTE.length] };
      }
      function columnIndex(cols, name2, fallback) {
        if (typeof name2 === "number" && Number.isInteger(name2)) return name2;
        if (typeof name2 === "string") {
          const index = cols.findIndex((col) => String(col) === name2);
          if (index >= 0) return index;
        }
        return fallback;
      }
      function labelPointOf(value, theme) {
        if (!value || typeof value !== "object") return null;
        const rec = value;
        const offset = rec.offset && typeof rec.offset === "object" ? rec.offset : {};
        const out = { show: rec.show !== false };
        if (typeof offset.x === "number" && typeof offset.y === "number") out.offset = { x: offset.x, y: offset.y };
        if (typeof rec.fontSize === "number") out.fontSize = rec.fontSize;
        if (rec.bold === true) out.bold = true;
        const color = resolveColor(rec.color, theme);
        if (color) out.color = color;
        return out;
      }
      function dataLabelModelOf(chartValue, seriesValue, theme) {
        const chart = chartValue && typeof chartValue === "object" ? chartValue : {};
        const series = seriesValue && typeof seriesValue === "object" ? seriesValue : {};
        if (!Object.keys(chart).length && !Object.keys(series).length) return void 0;
        const merged = { ...chart, ...series };
        const rawPoints = Array.isArray(merged.points) ? merged.points : void 0;
        return {
          show: merged.show === true,
          ...typeof merged.fontSize === "number" ? { fontSize: merged.fontSize } : {},
          ...typeof merged.fontFamily === "string" ? { fontFamily: merged.fontFamily } : {},
          ...typeof merged.numberFormat === "string" ? { numberFormat: merged.numberFormat } : {},
          ...resolveColor(merged.color, theme) ? { color: resolveColor(merged.color, theme) } : {},
          ...rawPoints ? { points: rawPoints.map((point) => labelPointOf(point, theme)) } : {}
        };
      }
      function chartModelOf(content, theme) {
        const data = content.data && typeof content.data === "object" ? content.data : {};
        const cols = Array.isArray(data.cols) ? data.cols : [];
        const rows = Array.isArray(data.rows) ? data.rows.filter(Array.isArray) : [];
        const specs = Array.isArray(content.series) ? content.series : [];
        const first = specs.find((raw) => raw && typeof raw === "object");
        const yAxis = content.yAxis && typeof content.yAxis === "object" ? content.yAxis : {};
        const horizontal = first?.type === "bar" && yAxis.type === "category";
        return specs.flatMap((raw, seriesIndex) => {
          if (!raw || typeof raw !== "object") return [];
          const spec = raw;
          const encode = spec.encode && typeof spec.encode === "object" ? spec.encode : {};
          const categoryIndex = columnIndex(cols, horizontal ? encode.y : encode.x, horizontal ? 1 : 0);
          const valueIndex = columnIndex(cols, horizontal ? encode.x : encode.y, horizontal ? 0 : 1);
          const categories = rows.map((row) => String(row[categoryIndex] ?? ""));
          const fills = Array.isArray(spec.fill) ? spec.fill : void 0;
          const paint = paintOf(spec.fill, seriesIndex, theme);
          const hasLine = spec.type === "line" || spec.type === "area";
          const lineColor = hasLine ? resolveColor(spec.lineColor, theme) : void 0;
          const lineWidth = hasLine && typeof spec.width === "number" && Number.isFinite(spec.width) && spec.width > 0 ? spec.width : void 0;
          const points = rows.flatMap((row, rowIndex) => {
            const rawValue = row[valueIndex];
            if (rawValue === null || rawValue === void 0 || typeof rawValue === "string" && rawValue.trim() === "") return [];
            const value = Number(rawValue);
            if (!Number.isFinite(value)) return [];
            const slice = fills && fills.length > 0 ? paintOf(fills[rowIndex % fills.length], rowIndex, theme) : void 0;
            return [{
              category: String(row[categoryIndex] ?? ""),
              value,
              ...slice ? { paint: slice } : {}
            }];
          });
          if (!points.length) return [];
          const dataLabels = dataLabelModelOf(content.dataLabels, spec.dataLabels, theme);
          const innerRadius = typeof spec.innerRadius === "number" && Number.isFinite(spec.innerRadius) ? Math.max(0, Math.min(0.9, spec.innerRadius)) : 0;
          return [{
            kind: typeof spec.type === "string" ? spec.type : "bar",
            name: typeof spec.name === "string" ? spec.name : `系列 ${seriesIndex + 1}`,
            color: paint.color,
            ...lineColor ? { lineColor } : {},
            ...lineWidth !== void 0 ? { lineWidth } : {},
            ...paint.pattern ? { pattern: paint.pattern } : {},
            categories,
            points,
            ...typeof spec.stack === "string" ? { stack: spec.stack } : {},
            ...innerRadius > 0 ? { innerRadius } : {},
            ...typeof spec.startAngle === "number" ? { startAngle: spec.startAngle } : {},
            ...dataLabels ? { dataLabels } : {}
          }];
        });
      }
      function round10(value) {
        return Number(value.toFixed(10));
      }
      function niceScale(values, minOverride, maxOverride, adaptive = false) {
        let min = minOverride ?? (adaptive ? Math.min(...values) : Math.min(0, ...values));
        let max = maxOverride ?? (adaptive ? Math.max(...values) : Math.max(0, ...values));
        if (!Number.isFinite(min)) min = 0;
        if (!Number.isFinite(max)) max = min + 1;
        if (adaptive && max <= min) {
          const pad = Math.abs(min) * 0.1 || 1;
          if (minOverride === void 0) min -= pad;
          if (maxOverride === void 0) max += pad;
          if (max <= min) max = min + 1;
        }
        const span = adaptive ? Math.max(Number.EPSILON, max - min) : Math.max(1, max - min);
        const rough = span / 4;
        const power = 10 ** Math.floor(Math.log10(rough));
        const ratio = rough / power;
        const step = (ratio <= 1 ? 1 : ratio <= 2 ? 2 : ratio <= 5 ? 5 : 10) * power;
        const low = minOverride ?? round10(Math.floor(min / step) * step);
        const high = maxOverride ?? round10(Math.ceil(max / step) * step);
        const ticks = [];
        for (let value = low; value <= high + step * 1e-3; value += step) ticks.push(round10(value));
        return { min: low, max: high, ticks };
      }
      function numberOf(raw) {
        if (raw === null || raw === void 0 || typeof raw === "string" && raw.trim() === "") return void 0;
        const value = Number(raw);
        return Number.isFinite(value) ? value : void 0;
      }

      // client/render/chart-xy-model.ts
      function recOf(value) {
        return value && typeof value === "object" && !Array.isArray(value) ? value : {};
      }
      function chartKindOf(content) {
        const specs = Array.isArray(content.series) ? content.series : [];
        const types = /* @__PURE__ */ new Set();
        for (const raw of specs) {
          if (raw && typeof raw === "object") types.add(typeof raw.type === "string" ? raw.type : "bar");
        }
        const special = ["scatter", "bubble", "radar", "candlestick"].filter((type) => types.has(type));
        if (!special.length) return "classic";
        return types.size === 1 ? special[0] : "mixed";
      }
      function lineOf(value, theme, fallbackColor) {
        if (!value || typeof value !== "object" || Array.isArray(value)) return void 0;
        const rec = value;
        const stops = recOf(rec.gradient).stops;
        const color = resolveColor(rec.color, theme) ?? resolveColor(recOf(Array.isArray(stops) ? stops[0] : void 0).color, theme) ?? fallbackColor;
        return {
          ...color ? { color } : {},
          ...typeof rec.width === "number" && rec.width > 0 ? { width: rec.width } : {},
          ...rec.style === "dash" ? { dash: "4 3" } : rec.style === "dot" ? { dash: "1.5 2.5" } : {}
        };
      }
      function textWidthOf(text, fontSize) {
        let width = 0;
        for (const ch of text) width += (ch.codePointAt(0) ?? 0) > 255 ? fontSize : fontSize * 0.56;
        return width;
      }
      var LEGEND_ROW = 18;
      var LEGEND_GAP = 14;
      var LEGEND_SWATCH = 14;
      function chartFrameOf(content, size, items, insets, theme) {
        const { width, height } = size;
        let { left, right, top, bottom } = insets;
        const titleRaw = content.title;
        const titleCfg = recOf(titleRaw);
        const titleText = typeof titleRaw === "string" ? titleRaw : typeof titleCfg.text === "string" ? titleCfg.text : "";
        let title;
        if (titleText) {
          const fontSize = typeof titleCfg.fontSize === "number" ? titleCfg.fontSize : 14;
          const color = resolveColor(titleCfg.color, theme);
          title = {
            text: titleText,
            x: width / 2,
            y: 6 + fontSize,
            fontSize,
            ...color ? { color } : {},
            ...typeof titleCfg.fontFamily === "string" ? { fontFamily: titleCfg.fontFamily } : {}
          };
          top += fontSize + 12;
        }
        const legendRaw = content.legend;
        const legendCfg = recOf(legendRaw);
        const showLegend = legendRaw !== false && legendCfg.show !== false && items.length > 0;
        let legend;
        if (showLegend) {
          const position = ["top", "bottom", "left", "right"].find((p) => p === legendCfg.position) ?? "bottom";
          const fontSize = typeof legendCfg.fontSize === "number" ? legendCfg.fontSize : 10;
          const widths = items.map((item) => LEGEND_SWATCH + textWidthOf(item.name, fontSize));
          const place = (name2, color2, x, y) => ({
            name: name2,
            color: color2,
            swatchX: x,
            swatchY: y + 4,
            textX: x + LEGEND_SWATCH,
            textY: y + 4 + fontSize * 0.85
          });
          const placed = [];
          if (position === "top" || position === "bottom") {
            const maxRow = Math.max(40, width - 16);
            const rows = [[]];
            let used = 0;
            widths.forEach((w, index) => {
              const row = rows[rows.length - 1];
              if (row.length && used + LEGEND_GAP + w > maxRow) {
                rows.push([index]);
                used = w;
              } else {
                used += (row.length ? LEGEND_GAP : 0) + w;
                row.push(index);
              }
            });
            const blockH = rows.length * LEGEND_ROW + 6;
            const y0 = position === "bottom" ? height - blockH + 3 : top + 2;
            rows.forEach((row, rowIndex) => {
              const total = row.reduce((sum, index) => sum + widths[index], 0) + LEGEND_GAP * (row.length - 1);
              let x = (width - total) / 2;
              for (const index of row) {
                placed.push(place(items[index].name, items[index].color, x, y0 + rowIndex * LEGEND_ROW));
                x += widths[index] + LEGEND_GAP;
              }
            });
            if (position === "bottom") bottom += blockH;
            else top += blockH;
          } else {
            const colW = Math.max(...widths) + 8;
            const blockH = items.length * LEGEND_ROW;
            const x0 = position === "left" ? 8 : width - colW - 4;
            const y0 = top + Math.max(0, (height - top - bottom - blockH) / 2);
            items.forEach((item, index) => placed.push(place(item.name, item.color, x0, y0 + index * LEGEND_ROW)));
            if (position === "left") left += colW + 8;
            else right += colW + 8;
          }
          const color = resolveColor(legendCfg.color, theme);
          legend = {
            position,
            fontSize,
            ...color ? { color } : {},
            ...typeof legendCfg.fontFamily === "string" ? { fontFamily: legendCfg.fontFamily } : {},
            items: placed
          };
        }
        return {
          ...title ? { title } : {},
          ...legend ? { legend } : {},
          plot: {
            left,
            top,
            width: Math.max(10, width - left - right),
            height: Math.max(10, height - top - bottom)
          }
        };
      }
      function tableOf(content) {
        const data = recOf(content.data);
        return {
          cols: Array.isArray(data.cols) ? data.cols : [],
          rows: Array.isArray(data.rows) ? data.rows.filter(Array.isArray) : []
        };
      }
      function withDefaults(content, spec) {
        const type = typeof spec.type === "string" ? spec.type : "";
        const defaults = recOf(recOf(content.seriesDefaults)[type]);
        const merged = { ...defaults, ...spec };
        for (const key of Object.keys(defaults)) {
          const base = defaults[key];
          const own = spec[key];
          if (base && own && typeof base === "object" && typeof own === "object" && !Array.isArray(base) && !Array.isArray(own)) {
            merged[key] = { ...base, ...own };
          }
        }
        return merged;
      }
      function filteredRows(table, spec) {
        const filter = recOf(spec.dataFilter);
        if (typeof filter.col !== "string" || filter.value === void 0) return table.rows;
        const index = table.cols.findIndex((col) => String(col) === filter.col);
        if (index < 0) return table.rows;
        return table.rows.filter((row) => String(row[index]) === String(filter.value));
      }
      function axisOf(value) {
        return Array.isArray(value) ? recOf(value[0]) : recOf(value);
      }
      function markerGeometry(shape, cx, cy, size) {
        const h = size / 2;
        const fmt = (pairs) => pairs.map(([x, y]) => `${x},${y}`).join(" ");
        if (shape === "rect") return { type: "polygon", points: fmt([[cx - h, cy - h], [cx + h, cy - h], [cx + h, cy + h], [cx - h, cy + h]]) };
        if (shape === "diamond") return { type: "polygon", points: fmt([[cx, cy - h], [cx + h, cy], [cx, cy + h], [cx - h, cy]]) };
        if (shape === "triangle") return { type: "polygon", points: fmt([[cx, cy - h], [cx + h, cy + h], [cx - h, cy + h]]) };
        return { type: "circle", cx, cy, r: h };
      }
      function bubbleRadius(size, maxSize, scale, range) {
        const s = Math.max(0, size);
        const m = Math.max(0, maxSize);
        if (m <= 0) return range[0];
        const t = scale === "linear" ? s / m : scale === "log" ? Math.log1p(s) / Math.log1p(m) : Math.sqrt(s / m);
        return range[0] + (range[1] - range[0]) * Math.min(1, t);
      }
      function sizeRangeOf(value) {
        if (!Array.isArray(value) || value.length < 2) return void 0;
        const a = numberOf(value[0]);
        const b = numberOf(value[1]);
        if (a === void 0 || b === void 0 || a < 0 || b < 0) return void 0;
        return [Math.min(a, b), Math.max(a, b)];
      }
      function axisModelOf(axis, scale, position, theme) {
        const show = axis.show !== false;
        const label = recOf(axis.label);
        const color = resolveColor(label.color, theme);
        const gridStyle = lineOf(axis.gridLine, theme);
        const axisStyle = lineOf(axis.axisLine, theme);
        return {
          show,
          gridLine: show && axis.gridLine !== false,
          label: show && axis.label !== false,
          axisLine: show && axis.axisLine !== false,
          ...gridStyle ? { gridStyle } : {},
          ...axisStyle ? { axisStyle } : {},
          ...typeof label.fontSize === "number" ? { fontSize: label.fontSize } : {},
          ...color ? { color } : {},
          ...typeof label.fontFamily === "string" ? { fontFamily: label.fontFamily } : {},
          ...typeof label.numberFormat === "string" ? { numberFormat: label.numberFormat } : {},
          min: scale.min,
          max: scale.max,
          reverse: axis.reverse === true,
          ticks: scale.ticks.map((value) => ({ value, pos: position(value) }))
        };
      }
      function xyModelOf(content, theme, size, kind) {
        if (chartKindOf(content) !== kind) return null;
        const table = tableOf(content);
        const specs = Array.isArray(content.series) ? content.series : [];
        const raws = [];
        specs.forEach((rawSpec, seriesIndex) => {
          if (!rawSpec || typeof rawSpec !== "object") return;
          const spec = withDefaults(content, rawSpec);
          if (spec.type !== kind) return;
          const encode = recOf(spec.encode);
          const xi = columnIndex(table.cols, encode.x, 0);
          const yi = columnIndex(table.cols, encode.y, 1);
          const si = columnIndex(table.cols, encode.size, 2);
          const rows = filteredRows(table, spec).flatMap((row) => {
            const x = numberOf(row[xi]);
            const y = numberOf(row[yi]);
            if (x === void 0 || y === void 0) return [];
            if (kind === "bubble") {
              const s = numberOf(row[si]);
              if (s === void 0) return [];
              return [{ x, y, size: Math.max(0, s) }];
            }
            return [{ x, y }];
          });
          if (!rows.length) return;
          const marker = recOf(spec.marker);
          const paint = paintOf(kind === "scatter" && marker.fill !== void 0 ? marker.fill : spec.fill, seriesIndex, theme);
          raws.push({
            spec,
            seriesIndex,
            name: typeof spec.name === "string" ? spec.name : String(table.cols[yi] ?? `系列 ${seriesIndex + 1}`),
            color: paint.color,
            rows
          });
        });
        if (!raws.length) return null;
        const frame = chartFrameOf(
          content,
          size,
          raws.map((raw) => ({ name: raw.name, color: raw.color })),
          { left: 44, right: 14, top: 14, bottom: 30 },
          theme
        );
        const { plot } = frame;
        const short = Math.min(plot.width, plot.height);
        const maxSize = Math.max(0, ...raws.flatMap((raw) => raw.rows.map((row) => row.size ?? 0)));
        const defaultRange = [0, Math.max(8, Math.round(short * 0.12))];
        const ranges = raws.map((raw) => sizeRangeOf(raw.spec.sizeRange) ?? defaultRange);
        const markerMax = Math.max(0, ...raws.map((raw) => {
          const s = recOf(raw.spec.marker).size;
          return typeof s === "number" && s > 0 ? s : Math.max(6, Math.min(12, Math.round(short * 0.03)));
        }));
        const rMax = kind === "bubble" ? Math.max(0, ...ranges.map((range) => range[1])) : markerMax / 2 + 1;
        const xAxisRaw = axisOf(content.xAxis);
        const yAxisRaw = axisOf(content.yAxis);
        const scaleOf = (values, axis, plotPx) => {
          const min = numberOf(axis.min);
          const max = numberOf(axis.max);
          let padded = values;
          if (rMax > 0 && values.length) {
            const lo = Math.min(...values);
            const hi = Math.max(...values);
            const pad = (hi - lo) * rMax / Math.max(1, plotPx - 2 * rMax);
            if (pad > 0) padded = [lo - pad, hi + pad];
          }
          if (min === void 0 && max === void 0 && values.length > 1) {
            const u = [...new Set(values)].sort((a, b) => a - b);
            if (u.every((v, i) => Number.isInteger(v) && (i === 0 || v - u[i - 1] === 1))) {
              padded = [Math.min(padded[0], u[0] - 0.5), Math.max(padded[padded.length - 1], u[u.length - 1] + 0.5)];
            }
          }
          return niceScale(padded, min, max, true);
        };
        const xScale = scaleOf(raws.flatMap((raw) => raw.rows.map((row) => row.x)), xAxisRaw, plot.width);
        const yScale = scaleOf(raws.flatMap((raw) => raw.rows.map((row) => row.y)), yAxisRaw, plot.height);
        const xReverse = xAxisRaw.reverse === true;
        const yReverse = yAxisRaw.reverse === true;
        const frac = (value, scale, reverse) => {
          const span = scale.max - scale.min || 1;
          return reverse ? (scale.max - value) / span : (value - scale.min) / span;
        };
        const xPos = (value) => plot.left + frac(value, xScale, xReverse) * plot.width;
        const yPos = (value) => plot.top + plot.height - frac(value, yScale, yReverse) * plot.height;
        const defaultMarker = Math.max(6, Math.min(12, Math.round(short * 0.03)));
        const series = raws.map((raw, index) => {
          const { spec } = raw;
          const marker = recOf(spec.marker);
          const shape = ["circle", "rect", "diamond", "triangle"].find((s) => s === marker.shape) ?? "circle";
          const markerSize = typeof marker.size === "number" && marker.size > 0 ? marker.size : defaultMarker;
          const scale = ["linear", "sqrt", "log"].find((s) => s === spec.sizeScale) ?? "sqrt";
          const border = lineOf(kind === "scatter" && marker.border !== void 0 ? marker.border : spec.border, theme, "#000000");
          const dataLabels = dataLabelModelOf(content.dataLabels, spec.dataLabels, theme);
          return {
            kind,
            name: raw.name,
            color: raw.color,
            opacity: kind === "bubble" ? 0.7 : 1,
            ...kind === "scatter" ? { marker: { shape, size: markerSize } } : {},
            ...border ? { border } : {},
            labelPlacement: kind === "scatter" ? "above" : "center",
            points: raw.rows.map((row) => {
              const px = xPos(row.x);
              const py = yPos(row.y);
              const r = kind === "bubble" ? bubbleRadius(row.size ?? 0, maxSize, scale, ranges[index]) : void 0;
              return {
                x: row.x,
                y: row.y,
                px,
                py,
                ...kind === "bubble" ? { size: row.size ?? 0, r } : {},
                value: row.y,
                labelX: px,
                labelY: kind === "scatter" ? py - markerSize / 2 - 4 : py
              };
            }),
            ...dataLabels ? { dataLabels } : {}
          };
        });
        return {
          kind,
          width: size.width,
          height: size.height,
          plot,
          xAxis: axisModelOf(xAxisRaw, xScale, xPos, theme),
          yAxis: axisModelOf(yAxisRaw, yScale, yPos, theme),
          series,
          ...frame.title ? { title: frame.title } : {},
          ...frame.legend ? { legend: frame.legend } : {}
        };
      }
      function scatterModelOf(content, theme, size) {
        return xyModelOf(content, theme, size, "scatter");
      }
      function bubbleModelOf(content, theme, size) {
        return xyModelOf(content, theme, size, "bubble");
      }
      function nullHandlingOf(value) {
        return value === "zero" || value === "gap" || value === "connect" ? value : void 0;
      }
      function polyPath(points, closed) {
        const body = points.map(([x, y], index) => `${index ? "L" : "M"}${round2(x)},${round2(y)}`).join(" ");
        return closed ? `${body} Z` : body;
      }
      function round2(value) {
        return Math.round(value * 100) / 100;
      }
      function smoothPath(points, closed) {
        const n = points.length;
        if (n < 3) return polyPath(points, closed && n > 1);
        const at = (i) => closed ? points[(i + n) % n] : points[Math.max(0, Math.min(n - 1, i))];
        let d = `M${round2(points[0][0])},${round2(points[0][1])}`;
        const segments = closed ? n : n - 1;
        for (let i = 0; i < segments; i += 1) {
          const p0 = at(i - 1);
          const p1 = at(i);
          const p2 = at(i + 1);
          const p3 = at(i + 2);
          const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
          const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
          d += ` C${round2(c1[0])},${round2(c1[1])} ${round2(c2[0])},${round2(c2[1])} ${round2(p2[0])},${round2(p2[1])}`;
        }
        return closed ? `${d} Z` : d;
      }
      function runsOf(points, handling) {
        const valid = points.filter((p) => p !== null);
        if (!valid.length) return [];
        if (handling !== "gap" || valid.length === points.length) return [{ pts: valid, closed: valid.length >= 3 }];
        const runs = [];
        let current = [];
        for (const point of points) {
          if (point) current.push(point);
          else if (current.length) {
            runs.push(current);
            current = [];
          }
        }
        if (current.length) runs.push(current);
        if (runs.length > 1 && points[0] && points[points.length - 1]) {
          const last = runs.pop();
          runs[0] = [...last, ...runs[0]];
        }
        return runs.map((pts) => ({ pts, closed: false }));
      }
      function radarModelOf(content, theme, size) {
        if (chartKindOf(content) !== "radar") return null;
        const table = tableOf(content);
        const specs = Array.isArray(content.series) ? content.series : [];
        const merged = [];
        specs.forEach((raw, seriesIndex) => {
          if (raw && typeof raw === "object") merged.push({ spec: withDefaults(content, raw), seriesIndex });
        });
        if (!merged.length || !table.rows.length) return null;
        const categoryIndex = columnIndex(table.cols, recOf(merged[0].spec.encode).category, 0);
        const labels = table.rows.map((row) => String(row[categoryIndex] ?? ""));
        const n = labels.length;
        const handling = merged.map(({ spec }) => nullHandlingOf(spec.nullHandling)).find((value) => value !== void 0) ?? "connect";
        const raws = merged.flatMap(({ spec, seriesIndex }) => {
          const yi = columnIndex(table.cols, recOf(spec.encode).y, 1);
          const values = table.rows.map((row) => {
            const value = numberOf(row[yi]);
            return value === void 0 ? handling === "zero" ? 0 : null : value;
          });
          if (values.every((value) => value === null)) return [];
          return [{
            spec,
            name: typeof spec.name === "string" ? spec.name : String(table.cols[yi] ?? `系列 ${seriesIndex + 1}`),
            color: paintOf(spec.lineColor, seriesIndex, theme).color,
            values
          }];
        });
        if (!raws.length) return null;
        const frame = chartFrameOf(
          content,
          size,
          raws.map((raw) => ({ name: raw.name, color: raw.color })),
          { left: 12, right: 12, top: 12, bottom: 12 },
          theme
        );
        const { plot } = frame;
        const cx = plot.left + plot.width / 2;
        const cy = plot.top + plot.height / 2;
        const labelW = Math.min(Math.max(...labels.map((text) => textWidthOf(text, 10))) + 8, plot.width * 0.3);
        const radius = Math.max(10, Math.min(plot.width / 2 - labelW, plot.height / 2 - 22));
        const spokeCfg = recOf(content.spokeAxis);
        const scale = niceScale(
          raws.flatMap((raw) => raw.values.filter((value) => value !== null)),
          numberOf(spokeCfg.min) ?? 0,
          numberOf(spokeCfg.max),
          true
        );
        const span = scale.max - scale.min || 1;
        const radiusOf = (value) => Math.max(0, Math.min(1, (value - scale.min) / span)) * radius;
        const direction = (index) => {
          const angle = 360 * index / n;
          const rad = angle * Math.PI / 180;
          return { angle, dx: Math.sin(rad), dy: -Math.cos(rad) };
        };
        const spokes = labels.map((label, index) => {
          const { angle, dx, dy } = direction(index);
          const labelR = radius + 10;
          return {
            index,
            label,
            angle,
            x: cx + dx * radius,
            y: cy + dy * radius,
            labelX: cx + dx * labelR,
            labelY: cy + dy * labelR + (dy > 0.2 ? 8 : dy < -0.2 ? -2 : 4),
            anchor: dx > 0.2 ? "start" : dx < -0.2 ? "end" : "middle"
          };
        });
        const rings = scale.ticks.filter((tick) => tick > scale.min + span * 1e-9).map((value) => {
          const r = radiusOf(value);
          return {
            value,
            radius: r,
            points: labels.map((_, index) => {
              const { dx, dy } = direction(index);
              return `${round2(cx + dx * r)},${round2(cy + dy * r)}`;
            }).join(" "),
            labelX: cx + 4,
            labelY: cy - r + 11
          };
        });
        const axisLabel = recOf(spokeCfg.label);
        const show = spokeCfg.show !== false;
        const axisColor = resolveColor(axisLabel.color, theme);
        const axisStyle = lineOf(spokeCfg.axisLine, theme);
        const gridStyle = lineOf(spokeCfg.gridLine, theme);
        const axis = {
          show,
          axisLine: show && spokeCfg.axisLine !== false,
          gridLine: show && spokeCfg.gridLine !== false,
          label: show && spokeCfg.label !== false,
          ...axisStyle ? { axisStyle } : {},
          ...gridStyle ? { gridStyle } : {},
          ...typeof axisLabel.fontSize === "number" ? { fontSize: axisLabel.fontSize } : {},
          ...axisColor ? { color: axisColor } : {},
          ...typeof axisLabel.fontFamily === "string" ? { fontFamily: axisLabel.fontFamily } : {},
          ...typeof axisLabel.numberFormat === "string" ? { numberFormat: axisLabel.numberFormat } : {}
        };
        const series = raws.map((raw) => {
          const { spec } = raw;
          const points = raw.values.map((value, index) => {
            if (value === null) return null;
            const { dx, dy } = direction(index);
            const r = radiusOf(value);
            return { x: cx + dx * r, y: cy + dy * r, value, labelX: cx + dx * (r + 9), labelY: cy + dy * (r + 9) };
          });
          const smooth = spec.smooth === true;
          const runs = runsOf(points, handling);
          const toPath = (pts, closed) => {
            const coords = pts.map((p) => [p.x, p.y]);
            return smooth ? smoothPath(coords, closed) : polyPath(coords, closed);
          };
          let area;
          if (spec.areaColor === false) area = false;
          else if (spec.areaColor === void 0 || spec.areaColor === null) area = { color: raw.color, opacity: 0.25 };
          else area = { color: paintOf(spec.areaColor, 0, theme).color, opacity: 1 };
          const markerRaw = spec.marker;
          let marker;
          if (markerRaw === true || markerRaw && typeof markerRaw === "object" && !Array.isArray(markerRaw)) {
            const cfg = recOf(markerRaw);
            const fillColor = cfg.fill !== void 0 ? paintOf(cfg.fill, 0, theme).color : raw.color;
            const border = lineOf(cfg.border, theme, "#000000");
            marker = {
              shape: ["circle", "rect", "diamond", "triangle"].find((s) => s === cfg.shape) ?? "circle",
              size: typeof cfg.size === "number" && cfg.size > 0 ? cfg.size : 6,
              color: fillColor,
              ...border ? { border } : {}
            };
          }
          const lineStyle = spec.lineStyle === "dash" ? "6 4" : spec.lineStyle === "dot" ? "2 3" : void 0;
          const dataLabels = dataLabelModelOf(content.dataLabels, spec.dataLabels, theme);
          return {
            name: raw.name,
            color: raw.color,
            width: typeof spec.width === "number" && spec.width > 0 ? spec.width : 2,
            ...lineStyle ? { dash: lineStyle } : {},
            smooth,
            nullHandling: handling,
            ...marker ? { marker } : {},
            area,
            points,
            outlines: runs.map((run) => toPath(run.pts, run.closed)),
            fills: area === false ? [] : runs.filter((run) => run.pts.length >= 3).map((run) => toPath(run.pts, true)),
            ...dataLabels ? { dataLabels } : {}
          };
        });
        return {
          width: size.width,
          height: size.height,
          plot,
          cx,
          cy,
          radius,
          spokes,
          rings,
          scale,
          axis,
          series,
          ...frame.title ? { title: frame.title } : {},
          ...frame.legend ? { legend: frame.legend } : {}
        };
      }
      function candlestickModelOf(content, theme, size) {
        if (chartKindOf(content) !== "candlestick") return null;
        const table = tableOf(content);
        const specs = Array.isArray(content.series) ? content.series : [];
        const raw = specs.find((s) => s && typeof s === "object");
        if (!raw) return null;
        const spec = withDefaults(content, raw);
        const encode = recOf(spec.encode);
        const xi = columnIndex(table.cols, encode.x, 0);
        const hi = columnIndex(table.cols, encode.high, 1);
        const li = columnIndex(table.cols, encode.low, 2);
        const ci = columnIndex(table.cols, encode.close, 3);
        const ohlc = encode.open !== void 0;
        const oi = ohlc ? columnIndex(table.cols, encode.open, 4) : -1;
        const rows = filteredRows(table, spec).flatMap((row) => {
          const high = numberOf(row[hi]);
          const low = numberOf(row[li]);
          const close = numberOf(row[ci]);
          const open = ohlc ? numberOf(row[oi]) : void 0;
          if (high === void 0 || low === void 0 || close === void 0 || ohlc && open === void 0) return [];
          return [{ label: String(row[xi] ?? ""), high, low, close, open }];
        });
        if (!rows.length) return null;
        const upFill = resolveColor(recOf(spec.upBars).fill, theme) ?? "#d93a2b";
        const downFill = resolveColor(recOf(spec.downBars).fill, theme) ?? "#2a9d5c";
        const frame = chartFrameOf(content, size, [], { left: 44, right: 14, top: 14, bottom: 30 }, theme);
        const { plot } = frame;
        const axis = axisOf(content.yAxis);
        const scale = niceScale(rows.flatMap((r) => [r.high, r.low]), numberOf(axis.min), numberOf(axis.max), true);
        const span = scale.max - scale.min || 1;
        const yPos = (v) => plot.top + plot.height - (v - scale.min) / span * plot.height;
        const slot = plot.width / rows.length;
        const bodyW = slot * 0.5;
        const bars = rows.map((r, i) => {
          const cx = plot.left + slot * (i + 0.5);
          const up = ohlc ? r.close > r.open : true;
          const color = ohlc ? up ? upFill : downFill : resolveColor(recOf(spec.wickStyle).color, theme) ?? "#555555";
          const base = { label: r.label, cx, highY: yPos(r.high), lowY: yPos(r.low), closeY: yPos(r.close), up, color };
          if (!ohlc) return { ...base, dotR: 3 };
          const top = yPos(Math.max(r.open, r.close));
          const bottom = yPos(Math.min(r.open, r.close));
          return { ...base, openY: yPos(r.open), body: { x: cx - bodyW / 2, y: top, width: bodyW, height: Math.max(1, bottom - top) } };
        });
        const step = Math.max(1, Math.ceil(rows.length / Math.max(1, Math.floor(plot.width / 48))));
        return {
          width: size.width,
          height: size.height,
          plot,
          ohlc,
          xLabels: bars.filter((_, i) => i % step === 0).map((b) => ({ text: b.label, x: b.cx })),
          yAxis: { min: scale.min, max: scale.max, ticks: scale.ticks.map((value) => ({ value, pos: yPos(value) })) },
          bars,
          wick: lineOf(spec.wickStyle, theme, "#555555") ?? { color: "#555555" },
          ...lineOf(recOf(spec.upBars).border, theme) ? { upBorder: lineOf(recOf(spec.upBars).border, theme) } : {},
          ...lineOf(recOf(spec.downBars).border, theme) ? { downBorder: lineOf(recOf(spec.downBars).border, theme) } : {},
          ...frame.title ? { title: frame.title } : {},
          ...frame.legend ? { legend: frame.legend } : {}
        };
      }

      // client/render/pattern-svg.ts
      function strokeOf(preset) {
        const heavy = /^(dk|wd)/.test(preset);
        const light = /^(lt|nar|dash)/.test(preset);
        const width = heavy ? 3 : light ? 1 : 2;
        const step = /^(nar|lt|dk|dash)/.test(preset) ? 4 : /^wd/.test(preset) ? 8 : 8;
        return { width, step };
      }
      function patternTileOf(preset) {
        const { width, step } = strokeOf(preset);
        const tile = step * 2;
        const diag = (up) => {
          const lines = [];
          for (let offset = -tile; offset <= tile; offset += step) {
            lines.push(
              up ? { x1: offset, y1: tile, x2: offset + tile, y2: 0, width } : { x1: offset, y1: 0, x2: offset + tile, y2: tile, width }
            );
          }
          return lines;
        };
        const horiz = () => Array.from({ length: Math.floor(tile / step) }, (_v, i) => ({
          x1: 0,
          y1: i * step + step / 2,
          x2: tile,
          y2: i * step + step / 2,
          width
        }));
        const vert = () => Array.from({ length: Math.floor(tile / step) }, (_v, i) => ({
          x1: i * step + step / 2,
          y1: 0,
          x2: i * step + step / 2,
          y2: tile,
          width
        }));
        const dots = (radius, spacing) => {
          const out = [];
          for (let y = spacing / 2; y < tile; y += spacing) {
            for (let x = spacing / 2; x < tile; x += spacing) out.push({ cx: x, cy: y, r: radius });
          }
          return out;
        };
        if (/Horz$/.test(preset)) return { size: tile, lines: horiz(), dots: [] };
        if (/Vert$/.test(preset)) return { size: tile, lines: vert(), dots: [] };
        if (/UpDiag$/.test(preset)) return { size: tile, lines: diag(true), dots: [] };
        if (/DnDiag$/.test(preset)) return { size: tile, lines: diag(false), dots: [] };
        if (preset === "cross" || /Grid$/.test(preset)) {
          return { size: tile, lines: [...horiz(), ...vert()], dots: [] };
        }
        if (preset === "diagCross") return { size: tile, lines: [...diag(true), ...diag(false)], dots: [] };
        if (/^(smCheck|lgCheck)/.test(preset)) {
          return { size: tile, lines: [...diag(true), ...diag(false)], dots: [] };
        }
        const pct = /^pct(\d+)$/.exec(preset);
        if (pct) {
          const share = Number(pct[1]) / 100;
          const spacing = share >= 0.5 ? 4 : share >= 0.2 ? 7 : 10;
          return { size: tile, lines: [], dots: dots(Math.max(0.8, spacing * share * 0.5), spacing) };
        }
        return { size: tile, lines: [], dots: dots(2, 8) };
      }

      // client/components/ChartView.tsx
      var import_jsx_runtime4 = require("react/jsx-runtime");
      var GRID = "rgba(60,60,60,0.16)";
      var LABEL = "#5c5c5c";
      function usePatternDefs(paints) {
        return React3.useMemo(() => {
          const ids = /* @__PURE__ */ new Map();
          const defs = [];
          for (const paint of paints) {
            if (!paint) continue;
            const key = `${paint.preset}|${paint.foreground}|${paint.background}`;
            if (ids.has(key)) continue;
            const id = `pptd-pat-${ids.size}`;
            ids.set(key, id);
            defs.push({ id, pattern: paint });
          }
          return { idOf: (paint) => ids.get(`${paint.preset}|${paint.foreground}|${paint.background}`), defs };
        }, [paints]);
      }
      function PatternDefs({ defs }) {
        if (!defs.length) return null;
        return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("defs", { children: defs.map(({ id, pattern }) => {
          const tile = patternTileOf(pattern.preset);
          return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("pattern", { id, width: tile.size, height: tile.size, patternUnits: "userSpaceOnUse", children: [
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("rect", { width: tile.size, height: tile.size, fill: pattern.background }),
            tile.lines.map((line, index) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
              "line",
              {
                x1: line.x1,
                y1: line.y1,
                x2: line.x2,
                y2: line.y2,
                stroke: pattern.foreground,
                strokeWidth: line.width
              },
              index
            )),
            tile.dots.map((dot, index) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("circle", { cx: dot.cx, cy: dot.cy, r: dot.r, fill: pattern.foreground }, index))
          ] }, id);
        }) });
      }
      function tickText(value) {
        return Math.abs(value) >= 1e3 ? value.toLocaleString("zh-CN") : String(value);
      }
      function recordOf(value) {
        return value && typeof value === "object" && !Array.isArray(value) ? value : {};
      }
      function axisTextStyle(axis, defaultSize) {
        const label = recordOf(axis.label);
        return {
          fontSize: typeof label.fontSize === "number" ? label.fontSize : defaultSize,
          fill: typeof label.color === "string" ? label.color : LABEL,
          ...typeof label.fontFamily === "string" ? { fontFamily: label.fontFamily } : {}
        };
      }
      function CartesianChart({
        model,
        content,
        width,
        height,
        fillOf,
        defs
      }) {
        const categories = Array.from(new Set(model.flatMap((series) => series.categories)));
        const horizontal = model[0]?.kind === "bar" && recordOf(content.yAxis).type === "category";
        const categoryAxis = recordOf(horizontal ? content.yAxis : content.xAxis);
        const valueAxis = recordOf(horizontal ? content.xAxis : content.yAxis);
        const bars = model.flatMap((series, seriesIndex) => series.kind === "bar" ? [{
          series,
          key: series.stack ? `stack:${series.stack}` : `series:${seriesIndex}`
        }] : []);
        const slotKeys = Array.from(new Set(bars.map((bar) => bar.key)));
        const stackKeys = Array.from(new Set(bars.filter((bar) => bar.series.stack).map((bar) => bar.key)));
        const scaleValues = model.flatMap((series) => series.points.map((point) => point.value));
        for (const category of categories) {
          for (const key of stackKeys) {
            let positive = 0;
            let negative = 0;
            for (const bar of bars.filter((item) => item.key === key)) {
              const value = bar.series.points.find((point) => point.category === category)?.value;
              if (value === void 0) continue;
              if (value >= 0) positive += value;
              else negative += value;
            }
            scaleValues.push(positive, negative);
          }
        }
        const minOverride = typeof valueAxis.min === "number" && Number.isFinite(valueAxis.min) ? valueAxis.min : void 0;
        const maxOverride = typeof valueAxis.max === "number" && Number.isFinite(valueAxis.max) ? valueAxis.max : void 0;
        const scale = niceScale(scaleValues, minOverride, maxOverride);
        const left = horizontal ? 76 : 38;
        const right = 12;
        const top = 14;
        const bottom = 30;
        const plotW = Math.max(10, width - left - right);
        const plotH = Math.max(10, height - top - bottom);
        const valueSpan = Math.max(1, scale.max - scale.min);
        const valuePosition = (value) => horizontal ? left + (value - scale.min) / valueSpan * plotW : top + plotH - (value - scale.min) / valueSpan * plotH;
        const zero = valuePosition(Math.max(scale.min, Math.min(0, scale.max)));
        const labelEvery = Math.max(1, Math.ceil(categories.length / 8));
        const valueGrid = valueAxis.show !== false && valueAxis.gridLine !== false;
        const valueLabels = valueAxis.show !== false && valueAxis.label !== false;
        const categoryLabels = categoryAxis.show !== false && categoryAxis.label !== false;
        const categoryAxisLine = categoryAxis.show !== false && categoryAxis.axisLine !== false;
        const valueLabelStyle = axisTextStyle(valueAxis, 9);
        const categoryLabelStyle = axisTextStyle(categoryAxis, 10);
        const requestedBarWidth = Number(content.barWidth);
        const barWidth = Number.isFinite(requestedBarWidth) && requestedBarWidth > 0 && requestedBarWidth <= 1 ? requestedBarWidth : 0.62;
        return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("svg", { width, height, viewBox: `0 0 ${width} ${height}`, style: { display: "block" }, children: [
          defs,
          scale.ticks.map((tick) => {
            if (!valueGrid && !valueLabels) return null;
            const pos = valuePosition(tick);
            return horizontal ? /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("g", { children: [
              valueGrid && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("line", { x1: pos, y1: top, x2: pos, y2: top + plotH, stroke: GRID, strokeWidth: 1 }),
              valueLabels && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("text", { x: pos, y: height - 10, textAnchor: "middle", ...valueLabelStyle, children: tickText(tick) })
            ] }, tick) : /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("g", { children: [
              valueGrid && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("line", { x1: left, y1: pos, x2: left + plotW, y2: pos, stroke: GRID, strokeWidth: 1 }),
              valueLabels && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("text", { x: left - 5, y: pos + 3, textAnchor: "end", ...valueLabelStyle, children: tickText(tick) })
            ] }, tick);
          }),
          categoryAxisLine && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
            "line",
            {
              x1: horizontal ? zero : left,
              y1: horizontal ? top : zero,
              x2: horizontal ? zero : left + plotW,
              y2: horizontal ? top + plotH : zero,
              stroke: "rgba(0,0,0,0.45)"
            }
          ),
          categories.map((category, categoryIndex) => {
            const slot = (horizontal ? plotH : plotW) / Math.max(1, categories.length);
            const center = (horizontal ? top : left) + slot * (categoryIndex + 0.5);
            const groupSize = slot * barWidth;
            const offsets = {};
            return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("g", { children: [
              model.map((series, seriesIndex) => {
                const point = series.points.find((item) => item.category === category);
                if (!point) return null;
                if (series.kind === "bar") {
                  const bar = bars.find((item) => item.series === series);
                  const barIndex = slotKeys.indexOf(bar.key);
                  const thickness = groupSize / Math.max(1, slotKeys.length);
                  const start = center - groupSize / 2 + barIndex * thickness + 1;
                  const band = Math.max(1, thickness - 2);
                  const offset = offsets[bar.key] ?? { positive: 0, negative: 0 };
                  const base = series.stack ? point.value >= 0 ? offset.positive : offset.negative : 0;
                  const end = base + point.value;
                  if (series.stack) {
                    if (point.value >= 0) offset.positive = end;
                    else offset.negative = end;
                    offsets[bar.key] = offset;
                  }
                  const valuePos = valuePosition(end);
                  const basePos = valuePosition(base);
                  const labels = series.dataLabels;
                  const dataLabel = labels?.show ? horizontal ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
                    "text",
                    {
                      x: series.stack ? (basePos + valuePos) / 2 : valuePos + (point.value >= 0 ? 5 : -5),
                      y: start + band / 2 + (labels.fontSize ?? 10) / 3,
                      textAnchor: series.stack ? "middle" : point.value >= 0 ? "start" : "end",
                      fontSize: labels.fontSize ?? 10,
                      fill: labels.color ?? LABEL,
                      ...labels.fontFamily ? { fontFamily: labels.fontFamily } : {},
                      children: point.value
                    }
                  ) : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
                    "text",
                    {
                      x: start + band / 2,
                      y: valuePos + (point.value >= 0 ? -5 : 12),
                      textAnchor: "middle",
                      fontSize: labels.fontSize ?? 10,
                      fill: labels.color ?? LABEL,
                      ...labels.fontFamily ? { fontFamily: labels.fontFamily } : {},
                      children: point.value
                    }
                  ) : null;
                  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("g", { children: [
                    horizontal ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
                      "rect",
                      {
                        x: Math.min(basePos, valuePos),
                        y: start,
                        width: Math.max(1, Math.abs(valuePos - basePos)),
                        height: band,
                        rx: 2,
                        fill: fillOf(series.pattern, series.color)
                      }
                    ) : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
                      "rect",
                      {
                        x: start,
                        y: Math.min(basePos, valuePos),
                        width: band,
                        height: Math.max(1, Math.abs(valuePos - basePos)),
                        rx: 2,
                        fill: fillOf(series.pattern, series.color)
                      }
                    ),
                    dataLabel
                  ] }, `${series.name}:${seriesIndex}`);
                }
                return null;
              }),
              categoryLabels && categoryIndex % labelEvery === 0 && (horizontal ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("text", { x: left - 7, y: center + 3, textAnchor: "end", ...categoryLabelStyle, children: category }) : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("text", { x: center, y: height - 10, textAnchor: "middle", ...categoryLabelStyle, children: category }))
            ] }, `${category}:${categoryIndex}`);
          }),
          model.filter((series) => series.kind === "line" || series.kind === "area").map((series) => {
            const slot = (horizontal ? plotH : plotW) / Math.max(1, categories.length);
            const points = categories.map((category, index) => {
              const point = series.points.find((item) => item.category === category);
              if (!point) return null;
              const categoryPos = (horizontal ? top : left) + slot * (index + 0.5);
              const valuePos = valuePosition(point.value);
              return horizontal ? [valuePos, categoryPos] : [categoryPos, valuePos];
            });
            const valid = points.filter((point) => point !== null);
            if (!valid.length) return null;
            const path = valid.map((point, index) => `${index ? "L" : "M"}${point[0]},${point[1]}`).join(" ");
            return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("g", { children: [
              series.kind === "area" && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
                "path",
                {
                  d: `${path} L${valid[valid.length - 1][0]},${horizontal ? top + plotH : zero} L${valid[0][0]},${horizontal ? top : zero} Z`,
                  fill: series.color,
                  opacity: 0.25
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: path, fill: "none", stroke: series.lineColor ?? series.color, strokeWidth: series.lineWidth ?? 2.5, strokeLinejoin: "round", strokeLinecap: "round" }),
              valid.map((point, index) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("circle", { cx: point[0], cy: point[1], r: 3, fill: series.lineColor ?? series.color }, index))
            ] }, series.name);
          })
        ] });
      }
      function formatLabel(value, format) {
        if (!format) return String(Math.round(value * 100) / 100);
        const decimals = /\.(0+)/.exec(format)?.[1].length ?? 0;
        if (format.includes("%")) return `${(value * 100).toFixed(decimals)}%`;
        if (format.includes("E+")) return value.toExponential(decimals).toUpperCase();
        return value.toFixed(decimals).replace(/\B(?=(\d{3})+(?!\d))/g, format.includes("#,##0") ? "," : "");
      }
      function PieChart({
        series,
        width,
        height,
        fillOf,
        defs
      }) {
        const total = series.points.reduce((sum, point) => sum + Math.max(0, point.value), 0) || 1;
        const cx = width / 2;
        const cy = Math.max(35, (height - 24) / 2);
        const radius = Math.max(12, Math.min(width / 3, height / 3));
        const hole = Math.max(0, Math.min(0.9, series.innerRadius ?? 0));
        let angle = -Math.PI / 2 + (series.startAngle ?? 0) * Math.PI / 180;
        const labels = series.dataLabels;
        return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("svg", { width, height, viewBox: `0 0 ${width} ${height}`, style: { display: "block" }, children: [
          defs,
          series.points.map((point, index) => {
            const next = angle + Math.max(0, point.value) / total * Math.PI * 2;
            const x1 = cx + radius * Math.cos(angle);
            const y1 = cy + radius * Math.sin(angle);
            const x2 = cx + radius * Math.cos(next);
            const y2 = cy + radius * Math.sin(next);
            const large = next - angle > Math.PI ? 1 : 0;
            const slice = `M${cx},${cy} L${x1},${y1} A${radius},${radius} 0 ${large} 1 ${x2},${y2} Z`;
            angle = next;
            const paletteColor = index === 0 ? series.color : CHART_PALETTE[index % CHART_PALETTE.length];
            const paint = point.paint;
            return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
              "path",
              {
                d: slice,
                fill: fillOf(paint?.pattern, paint?.color ?? paletteColor),
                stroke: "#fff",
                strokeWidth: 1.5
              },
              `${point.category}:${index}`
            );
          }),
          hole > 0 && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("circle", { cx, cy, r: radius * hole, fill: "#fff" }),
          labels?.show && series.points.map((point, index) => {
            const override = labels.points?.[index] ?? null;
            if (override && override.show === false) return null;
            const offset = override?.offset;
            const x = cx + (offset ? offset.x * width : 0);
            const y = cy + (offset ? offset.y * height : 0) + (override?.fontSize ?? labels.fontSize ?? 10) / 3;
            return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
              "text",
              {
                x,
                y,
                textAnchor: "middle",
                fontSize: override?.fontSize ?? labels.fontSize ?? 10,
                fontWeight: override?.bold ? 600 : void 0,
                fill: override?.color ?? labels.color ?? LABEL,
                ...labels.fontFamily ? { fontFamily: labels.fontFamily } : {},
                children: formatLabel(point.value, labels.numberFormat)
              },
              `label:${index}`
            );
          }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("text", { x: cx, y: height - 8, textAnchor: "middle", fontSize: 10, fill: LABEL, children: series.points.map((point) => point.category).join(" · ") })
        ] });
      }
      function lineProps(style, color, width = 1) {
        return {
          stroke: style?.color ?? color,
          strokeWidth: style?.width ?? width,
          ...style?.dash ? { strokeDasharray: style.dash } : {}
        };
      }
      function ChartTitleAndLegend({ title, legend }) {
        return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(import_jsx_runtime4.Fragment, { children: [
          title && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
            "text",
            {
              x: title.x,
              y: title.y,
              textAnchor: "middle",
              fontSize: title.fontSize,
              fontWeight: 600,
              fill: title.color ?? "#333",
              ...title.fontFamily ? { fontFamily: title.fontFamily } : {},
              children: title.text
            }
          ),
          legend?.items.map((item, index) => /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("g", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("rect", { x: item.swatchX, y: item.swatchY, width: 10, height: 10, rx: 2, fill: item.color }),
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
              "text",
              {
                x: item.textX,
                y: item.textY,
                fontSize: legend.fontSize,
                fill: legend.color ?? LABEL,
                ...legend.fontFamily ? { fontFamily: legend.fontFamily } : {},
                children: item.name
              }
            )
          ] }, `legend:${index}`))
        ] });
      }
      function XYChart({ model }) {
        const clipId = `pptd-xy-clip-${React3.useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
        const { plot, xAxis, yAxis } = model;
        const xText = { fontSize: xAxis.fontSize ?? 9, fill: xAxis.color ?? LABEL, ...xAxis.fontFamily ? { fontFamily: xAxis.fontFamily } : {} };
        const yText = { fontSize: yAxis.fontSize ?? 9, fill: yAxis.color ?? LABEL, ...yAxis.fontFamily ? { fontFamily: yAxis.fontFamily } : {} };
        const tickLabel = (value, format) => format ? formatLabel(value, format) : tickText(value);
        return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("svg", { width: model.width, height: model.height, viewBox: `0 0 ${model.width} ${model.height}`, style: { display: "block" }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("defs", { children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("clipPath", { id: clipId, children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("rect", { x: plot.left, y: plot.top, width: plot.width, height: plot.height }) }) }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(ChartTitleAndLegend, { title: model.title, legend: model.legend }),
          xAxis.ticks.map((tick) => /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("g", { children: [
            xAxis.gridLine && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("line", { x1: tick.pos, y1: plot.top, x2: tick.pos, y2: plot.top + plot.height, ...lineProps(xAxis.gridStyle, GRID) }),
            xAxis.label && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("text", { x: tick.pos, y: plot.top + plot.height + 14, textAnchor: "middle", ...xText, children: tickLabel(tick.value, xAxis.numberFormat) })
          ] }, `x:${tick.value}`)),
          yAxis.ticks.map((tick) => /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("g", { children: [
            yAxis.gridLine && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("line", { x1: plot.left, y1: tick.pos, x2: plot.left + plot.width, y2: tick.pos, ...lineProps(yAxis.gridStyle, GRID) }),
            yAxis.label && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("text", { x: plot.left - 5, y: tick.pos + 3, textAnchor: "end", ...yText, children: tickLabel(tick.value, yAxis.numberFormat) })
          ] }, `y:${tick.value}`)),
          xAxis.axisLine && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("line", { x1: plot.left, y1: plot.top + plot.height, x2: plot.left + plot.width, y2: plot.top + plot.height, ...lineProps(xAxis.axisStyle, "rgba(0,0,0,0.45)") }),
          yAxis.axisLine && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("line", { x1: plot.left, y1: plot.top, x2: plot.left, y2: plot.top + plot.height, ...lineProps(yAxis.axisStyle, "rgba(0,0,0,0.45)") }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("g", { clipPath: `url(#${clipId})`, children: model.series.map((series, seriesIndex) => {
            const points = series.kind === "bubble" ? [...series.points].sort((a, b) => (b.r ?? 0) - (a.r ?? 0)) : series.points;
            return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("g", { children: points.map((point, index) => {
              const common = {
                fill: series.color,
                fillOpacity: series.opacity,
                ...series.border ? lineProps(series.border, "#000") : {}
              };
              if (series.kind === "bubble") {
                return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("circle", { cx: point.px, cy: point.py, r: point.r ?? 0, ...common }, index);
              }
              const geo = markerGeometry(series.marker.shape, point.px, point.py, series.marker.size);
              return geo.type === "circle" ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("circle", { cx: geo.cx, cy: geo.cy, r: geo.r, ...common }, index) : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("polygon", { points: geo.points, ...common }, index);
            }) }, `${series.name}:${seriesIndex}`);
          }) }),
          model.series.map((series, seriesIndex) => {
            const labels = series.dataLabels;
            if (!labels?.show) return null;
            const fontSize = labels.fontSize ?? 10;
            return series.points.map((point, index) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
              "text",
              {
                x: point.labelX,
                y: series.labelPlacement === "center" ? point.labelY + fontSize / 3 : point.labelY,
                textAnchor: "middle",
                fontSize,
                fill: labels.color ?? LABEL,
                ...labels.fontFamily ? { fontFamily: labels.fontFamily } : {},
                children: formatLabel(point.value, labels.numberFormat)
              },
              `label:${seriesIndex}:${index}`
            ));
          })
        ] });
      }
      function RadarChart({ model }) {
        const { axis } = model;
        const ringText = { fontSize: axis.fontSize ?? 9, fill: axis.color ?? LABEL, ...axis.fontFamily ? { fontFamily: axis.fontFamily } : {} };
        return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("svg", { width: model.width, height: model.height, viewBox: `0 0 ${model.width} ${model.height}`, style: { display: "block" }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(ChartTitleAndLegend, { title: model.title, legend: model.legend }),
          axis.gridLine && model.rings.map((ring) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("polygon", { points: ring.points, fill: "none", ...lineProps(axis.gridStyle, GRID) }, `ring:${ring.value}`)),
          axis.axisLine && model.spokes.map((spoke) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("line", { x1: model.cx, y1: model.cy, x2: spoke.x, y2: spoke.y, ...lineProps(axis.axisStyle, GRID) }, `spoke:${spoke.index}`)),
          model.spokes.map((spoke) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("text", { x: spoke.labelX, y: spoke.labelY, textAnchor: spoke.anchor, fontSize: 10, fill: LABEL, children: spoke.label }, `label:${spoke.index}`)),
          axis.label && model.rings.map((ring) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("text", { x: ring.labelX, y: ring.labelY, ...ringText, children: axis.numberFormat ? formatLabel(ring.value, axis.numberFormat) : tickText(ring.value) }, `tick:${ring.value}`)),
          model.series.map((series, seriesIndex) => /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("g", { children: [
            series.area !== false && series.fills.map((d, index) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d, fill: series.area ? series.area.color : "none", fillOpacity: series.area ? series.area.opacity : 0, stroke: "none" }, `fill:${index}`)),
            series.outlines.map((d, index) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
              "path",
              {
                d,
                fill: "none",
                stroke: series.color,
                strokeWidth: series.width,
                strokeLinejoin: "round",
                strokeLinecap: "round",
                ...series.dash ? { strokeDasharray: series.dash } : {}
              },
              `line:${index}`
            )),
            series.marker && series.points.map((point, index) => {
              if (!point) return null;
              const geo = markerGeometry(series.marker.shape, point.x, point.y, series.marker.size);
              const common = { fill: series.marker.color, ...series.marker.border ? lineProps(series.marker.border, "#000") : {} };
              return geo.type === "circle" ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("circle", { cx: geo.cx, cy: geo.cy, r: geo.r, ...common }, `m:${index}`) : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("polygon", { points: geo.points, ...common }, `m:${index}`);
            }),
            series.dataLabels?.show && series.points.map((point, index) => point && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
              "text",
              {
                x: point.labelX,
                y: point.labelY + (series.dataLabels.fontSize ?? 10) / 3,
                textAnchor: "middle",
                fontSize: series.dataLabels.fontSize ?? 10,
                fill: series.dataLabels.color ?? LABEL,
                ...series.dataLabels.fontFamily ? { fontFamily: series.dataLabels.fontFamily } : {},
                children: formatLabel(point.value, series.dataLabels.numberFormat)
              },
              `v:${index}`
            ))
          ] }, `${series.name}:${seriesIndex}`))
        ] });
      }
      function CandlestickChart({ model }) {
        const { plot } = model;
        const w = (l, c) => ({ stroke: l?.color ?? c, strokeWidth: l?.width ?? 1, ...l?.dash ? { strokeDasharray: l.dash } : {} });
        return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("svg", { width: model.width, height: model.height, viewBox: `0 0 ${model.width} ${model.height}`, style: { display: "block" }, children: [
          model.title && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("text", { x: model.title.x, y: model.title.y, textAnchor: "middle", fontSize: model.title.fontSize, fontWeight: 600, fill: model.title.color ?? "#333", children: model.title.text }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(ChartTitleAndLegend, { legend: model.legend }),
          model.yAxis.ticks.map((t) => /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("g", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("line", { x1: plot.left, y1: t.pos, x2: plot.left + plot.width, y2: t.pos, stroke: GRID, strokeWidth: 1 }),
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("text", { x: plot.left - 5, y: t.pos + 3, textAnchor: "end", fontSize: 9, fill: LABEL, children: tickText(t.value) })
          ] }, `y:${t.value}`)),
          model.xLabels.map((l, i) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("text", { x: l.x, y: plot.top + plot.height + 14, textAnchor: "middle", fontSize: 9, fill: LABEL, children: l.text }, `x:${i}`)),
          model.bars.map((b, i) => /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("g", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("line", { x1: b.cx, y1: b.highY, x2: b.cx, y2: b.lowY, ...w(model.wick, b.color) }),
            b.body ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("rect", { x: b.body.x, y: b.body.y, width: b.body.width, height: b.body.height, fill: b.color, ...b.up ? model.upBorder ? w(model.upBorder, b.color) : {} : model.downBorder ? w(model.downBorder, b.color) : {} }) : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("circle", { cx: b.cx, cy: b.closeY, r: b.dotR ?? 3, fill: model.wick.color ?? b.color })
          ] }, i))
        ] });
      }
      function useElementSize() {
        const ref = React3.useRef(null);
        const [size, setSize] = React3.useState({ width: 400, height: 240 });
        React3.useEffect(() => {
          const element = ref.current;
          if (!element) return;
          const update = () => {
            const width = element.clientWidth;
            const height = element.clientHeight;
            if (width > 0 && height > 0) setSize({ width, height });
          };
          update();
          if (typeof ResizeObserver === "undefined") return;
          const observer = new ResizeObserver(update);
          observer.observe(element);
          return () => observer.disconnect();
        }, []);
        return { ref, ...size };
      }
      function ChartView({ content, theme }) {
        const kind = chartKindOf(content);
        const { ref, width, height } = useElementSize();
        const model = React3.useMemo(
          () => kind === "classic" || kind === "mixed" ? chartModelOf(content, theme) : [],
          [content, theme, kind]
        );
        const paints = React3.useMemo(
          () => model.flatMap((series) => [series.pattern, ...series.points.map((point) => point.paint?.pattern)]),
          [model]
        );
        const patterns = usePatternDefs(paints);
        const note = (text) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { style: { fontSize: 12, color: "#6b7280", padding: 8 }, children: text });
        const wrap = (body) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { ref, style: { width: "100%", height: "100%", overflow: "hidden" }, children: body });
        if (kind === "scatter" || kind === "bubble") {
          const xy = (kind === "scatter" ? scatterModelOf : bubbleModelOf)(content, theme, { width, height });
          return wrap(xy ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(XYChart, { model: xy }) : note("图表无有效数据"));
        }
        if (kind === "candlestick") {
          const k = candlestickModelOf(content, theme, { width, height });
          return wrap(k ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(CandlestickChart, { model: k }) : note("图表无有效数据"));
        }
        if (kind === "radar") {
          const radar = radarModelOf(content, theme, { width, height });
          return wrap(radar ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(RadarChart, { model: radar }) : note("图表无有效数据"));
        }
        if (!model.length) return note("图表无有效数据");
        const first = model[0].kind;
        const isPie = first === "pie" || first === "doughnut";
        const supported = isPie || model.every((series) => ["bar", "line", "area"].includes(series.kind));
        const fillOf = (paint, color) => {
          const id = paint ? patterns.idOf(paint) : void 0;
          return id ? `url(#${id})` : color;
        };
        return wrap(
          isPie ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(PieChart, { series: model[0], width, height, fillOf, defs: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(PatternDefs, { defs: patterns.defs }) }) : supported ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(CartesianChart, { model, content, width, height, fillOf, defs: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(PatternDefs, { defs: patterns.defs }) }) : note(`${first} 图请在导出后查看精确外观`)
        );
      }

      // client/components/PptdView.tsx
      var import_jsx_runtime5 = require("react/jsx-runtime");
      function PptdView({ page, pageNumber, size, theme, resolveMedia, overlay, className }) {
        const wrapRef = React4.useRef(null);
        const [fit, setFit] = React4.useState({ scale: 1, x: 0, y: 0 });
        const scale = fit.scale;
        React4.useLayoutEffect(() => {
          const el = wrapRef.current;
          if (!el) return;
          const update = () => {
            const next = fitCanvas(el.clientWidth, el.clientHeight, size[0], size[1], window.devicePixelRatio || 1);
            if (next) setFit(next);
          };
          update();
          if (typeof ResizeObserver === "undefined") {
            window.addEventListener("resize", update);
            return () => window.removeEventListener("resize", update);
          }
          const ro = new ResizeObserver(update);
          ro.observe(el);
          return () => ro.disconnect();
        }, [size[0], size[1]]);
        const [w, h] = size;
        const bgCss = backgroundToCss(page?.background, theme, resolveMedia);
        const elements = Array.isArray(page?.elements) ? page.elements : [];
        const isSvgPage = page?.pageType === "svg";
        const svgRef = isSvgPage && page?.svgSource?.ref ? page.svgSource.ref : null;
        const svgUrl = canvasMediaUrl(svgRef, resolveMedia);
        return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { ref: wrapRef, className: `pptd-viewport${className ? ` ${className}` : ""}`, children: /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
          "div",
          {
            className: "pptd-canvas",
            style: {
              width: w,
              height: h,
              transform: `translate(${fit.x}px, ${fit.y}px) scale(${scale})`,
              background: bgCss ?? "#FFFFFF"
            },
            children: [
              isSvgPage ? svgUrl ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(SvgPageView, { src: svgUrl, raw: svgRef, pageNumber, width: w, height: h }) : /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { style: { position: "absolute", inset: 0, ...placeholderBox() }, children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { style: placeholderLabel(), children: "SVG 页：缺少 svgSource.ref" }) }) : elements.map((el, i) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(ElementView, { el, pageNumber, theme, resolveMedia }, el.elementId ?? i)),
              overlay
            ]
          }
        ) });
      }
      function useImageResource(src, svg = false) {
        const [loaded, setLoaded] = React4.useState(null);
        React4.useEffect(() => {
          if (!src) return;
          let active = true;
          const resource2 = acquireImage(src, svg);
          void resource2.result.then((value) => {
            if (active) setLoaded({ src, value });
          });
          return () => {
            active = false;
            resource2.release();
          };
        }, [src, svg]);
        const resource = loaded?.src === src ? loaded.value : null;
        return { resource, decodeFailed: () => {
          if (resource?.url) invalidateDecodedImage(src, svg, resource.url);
          setLoaded({ src, value: { failure: { kind: "decode" } } });
        } };
      }
      function ImageFailureView({ failure, raw, pageNumber, elementId, style }) {
        const relative = canvasMediaUrl(raw, (path) => path);
        const details = `${imageFailureText(failure)}
      页面：${pageNumber ?? "未标注"} · elementId：${elementId ?? "（整页 SVG）"}
      src：${relative || "（无有效工程相对路径）"}`;
        return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          "div",
          {
            style: { ...style, ...placeholderBox() },
            role: "img",
            "aria-label": details,
            title: details,
            "data-image-error": failure.kind,
            "data-element-id": elementId,
            children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { style: { ...placeholderLabel(), whiteSpace: "pre-wrap", overflowWrap: "anywhere" }, children: details })
          }
        );
      }
      function SvgPageView({ src, raw, pageNumber, width, height }) {
        const { resource, decodeFailed } = useImageResource(src, true);
        if (resource?.failure) return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          ImageFailureView,
          {
            failure: resource.failure,
            raw,
            pageNumber,
            style: { position: "absolute", inset: 0 }
          }
        );
        return resource?.url ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          "img",
          {
            src: resource.url,
            alt: "",
            draggable: false,
            style: { position: "absolute", inset: 0, width, height, display: "block" },
            className: "pptd-svg-page",
            onError: decodeFailed
          }
        ) : null;
      }
      function ElementView({
        el,
        pageNumber,
        theme,
        resolveMedia
      }) {
        const b = el.bounds;
        if (!b || b.length !== 4) return null;
        const [x, y, w, h] = b;
        const transforms = [];
        if (el.rotation) transforms.push(`rotate(${el.rotation}deg)`);
        if (el.flip?.[0]) transforms.push("scaleX(-1)");
        if (el.flip?.[1]) transforms.push("scaleY(-1)");
        const style = {
          position: "absolute",
          left: x,
          top: y,
          width: w,
          height: h,
          transform: transforms.length ? transforms.join(" ") : void 0,
          opacity: typeof el.opacity === "number" ? el.opacity : void 0
        };
        const dropShadow = shadowToCss(el.shadow, theme);
        if (dropShadow) style.filter = `drop-shadow(${dropShadow})`;
        const type = el.elementType ?? "text";
        switch (type) {
          case "text":
            return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(TextView, { el, style, theme });
          case "shape":
            return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(ShapeView, { el, style, theme, resolveMedia });
          case "line":
            return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(LineView, { el, style, theme });
          case "image":
            return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
              ImageView,
              {
                el,
                pageNumber,
                style,
                resolveMedia,
                fit: el.fit === "fill" || el.fit === "contain" ? el.fit : "cover"
              }
            );
          case "table":
            return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { style, "data-element-type": type, children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(TableView, { content: el, theme }) });
          case "chart":
            return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { style, "data-element-type": type, children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(ChartView, { content: el, theme }) });
          case "placeholder":
            if (typeof el.preview === "string" && el.preview !== "") {
              return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(ImageView, { el: { ...el, src: el.preview }, style, resolveMedia, fit: "fill" });
            }
            return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { style: { ...style, ...placeholderBox() }, "data-element-type": type, children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { style: placeholderLabel(), children: typeof el.label === "string" ? el.label : placeholderText(type) }) });
          default:
            return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { style: { ...style, ...placeholderBox() }, "data-element-type": type, children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { style: placeholderLabel(), children: placeholderText(type) }) });
        }
      }
      function TextView({
        el,
        style,
        theme
      }) {
        const content = el.content ?? {};
        const st = resolveTextStyle(content, theme);
        const html = typeof content.text === "string" ? sanitizeHtml(content.text) : "";
        const align = Array.isArray(content.align) ? content.align : [];
        const wrap = typeof content.wrap === "boolean" ? content.wrap : void 0;
        const css = textStyleToCss(st, align, wrap);
        const textShadow = shadowToCss(content.shadow, theme);
        if (textShadow) css.textShadow = textShadow;
        const outline = content.outline;
        const outlineColor = outline ? resolveColor(outline.color, theme) : void 0;
        if (outline && typeof outline.width === "number" && outline.width > 0 && outlineColor) {
          css.WebkitTextStroke = `${outline.width}px ${outlineColor}`;
        }
        const gradient = content.gradient ? fillToCss(content.gradient, theme) : void 0;
        const inner = gradient ? { backgroundImage: gradient, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" } : void 0;
        return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { style: { ...style, ...css }, className: "pptd-text", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { style: inner, className: gradient ? "pptd-text-gradient" : void 0, dangerouslySetInnerHTML: { __html: html } }) });
      }
      var PRESET_POLYGONS = {
        triangle: "polygon(50% 0, 100% 100%, 0 100%)",
        rtTriangle: "polygon(0 0, 100% 100%, 0 100%)",
        diamond: "polygon(50% 0, 100% 50%, 50% 100%, 0 50%)",
        parallelogram: "polygon(25% 0, 100% 0, 75% 100%, 0 100%)",
        pentagon: "polygon(50% 0, 100% 38%, 82% 100%, 18% 100%, 0 38%)",
        hexagon: "polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%)"
      };
      function customGeometryOf(el) {
        const vb = el.viewBox;
        const d = el.path;
        if (!Array.isArray(vb) || vb.length < 2 || typeof d !== "string" || d.trim() === "") return null;
        const w = Number(vb[0]);
        const h = Number(vb[1]);
        if (!(w > 0) || !(h > 0)) return null;
        return { w, h, d };
      }
      function ShapeView({
        el,
        style,
        theme,
        resolveMedia
      }) {
        const shapeName = el.shapeName ?? "rect";
        const clipId = `pptd-clip-${React4.useId().replace(/[^A-Za-z0-9_-]/g, "")}`;
        const fillCss = fillToCss(el.fill, theme, resolveMedia);
        const borderCss = borderToCss(el.border, theme);
        const custom = shapeName === "custom" ? customGeometryOf(el) : null;
        const polygon = PRESET_POLYGONS[shapeName];
        const css = {
          background: fillCss,
          // 裁切后的形状边框无法沿轮廓描出，只给矩形与椭圆画 CSS 边框。
          border: custom || polygon ? void 0 : borderCss,
          borderRadius: shapeName === "ellipse" ? "50%" : void 0,
          clipPath: custom ? `url(#${clipId})` : polygon
        };
        const content = el.content ?? {};
        const hasText = typeof content.text === "string" && content.text.length > 0;
        const align = Array.isArray(content.align) ? content.align : [];
        const wrap = typeof content.wrap === "boolean" ? content.wrap : void 0;
        const textCss = hasText ? { ...shapeTextWrap(), ...textStyleToCss(resolveTextStyle(content, theme), align, wrap, "center") } : void 0;
        return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { style: { ...style, ...css }, className: "pptd-shape", "data-shape": shapeName, children: [
          custom ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("svg", { width: "0", height: "0", style: { position: "absolute" }, "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("clipPath", { id: clipId, clipPathUnits: "objectBoundingBox", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("path", { d: custom.d, clipRule: "evenodd", transform: `scale(${1 / custom.w} ${1 / custom.h})` }) }) }) : null,
          hasText ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { style: textCss, className: "pptd-text", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { dangerouslySetInnerHTML: { __html: sanitizeHtml(String(content.text)) } }) }) : null
        ] });
      }
      function LineView({
        el,
        style,
        theme
      }) {
        const viewBox = Array.isArray(el.viewBox) && el.viewBox.length === 2 ? el.viewBox : null;
        const pointsRaw = typeof el.points === "string" ? el.points : "";
        const pts = pointsRaw.trim().split(/\s+/).map((pair) => {
          const [x, y] = pair.split(",").map(Number);
          return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
        }).filter((p) => p !== null);
        if (!viewBox || pts.length < 2) {
          return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { style: { ...style, borderTop: `2px solid #1A1A1A`, height: 0 }, className: "pptd-line" });
        }
        const curve = typeof el.curve === "string" ? el.curve : "round";
        const d = pathFromPoints(pts, curve);
        const borderCss = borderToCss(el.border, theme) ?? "1px solid #1A1A1A";
        const borderMatch = borderCss.match(/^([\d.]+)px\s+(\S+)\s+(.+)$/);
        const gradientId = `pptd-stroke-${React4.useId().replace(/[^A-Za-z0-9_-]/g, "")}`;
        const gradient = strokeGradientOf(el.border, viewBox, theme);
        return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
          "svg",
          {
            className: "pptd-line",
            style,
            viewBox: `0 0 ${viewBox[0]} ${viewBox[1]}`,
            preserveAspectRatio: "none",
            fill: "none",
            children: [
              gradient ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("defs", { children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("linearGradient", { id: gradientId, gradientUnits: "userSpaceOnUse", x1: gradient.x1, y1: gradient.y1, x2: gradient.x2, y2: gradient.y2, children: gradient.stops.map((s, i) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("stop", { offset: s.offset, stopColor: s.color }, i)) }) }) : null,
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
                "path",
                {
                  d,
                  stroke: gradient ? `url(#${gradientId})` : borderMatch ? borderMatch[3] : "#1A1A1A",
                  strokeWidth: borderMatch ? Number(borderMatch[1]) : 1
                }
              )
            ]
          }
        );
      }
      function strokeGradientOf(border, viewBox, theme) {
        if (!border || typeof border !== "object") return null;
        const g = border.gradient;
        if (!g || !Array.isArray(g.stops)) return null;
        const stops = g.stops.map((s) => {
          const st = s;
          const color = resolveColor(st.color, theme);
          return color && typeof st.position === "number" ? { offset: st.position, color } : null;
        }).filter((s) => s !== null);
        if (stops.length < 2) return null;
        const rad = (typeof g.angle === "number" ? g.angle : 0) * Math.PI / 180;
        const [w, h] = viewBox;
        const dx = Math.cos(rad) * w / 2;
        const dy = Math.sin(rad) * h / 2;
        return { x1: w / 2 - dx, y1: h / 2 - dy, x2: w / 2 + dx, y2: h / 2 + dy, stops };
      }
      function croppedImageLayout(iw, ih, w, h, crop, fit) {
        const { left = 0, right = 0, top = 0, bottom = 0 } = crop;
        const cw = iw * (1 - left - right), ch = ih * (1 - top - bottom);
        if (!(cw > 0 && ch > 0 && w > 0 && h > 0)) return null;
        const scale = fit === "contain" ? Math.min(w / cw, h / ch) : Math.max(w / cw, h / ch);
        const sx = fit === "fill" ? w / cw : scale, sy = fit === "fill" ? h / ch : scale;
        return {
          viewport: { left: (w - cw * sx) / 2, top: (h - ch * sy) / 2, width: cw * sx, height: ch * sy },
          image: { left: -iw * left * sx, top: -ih * top * sy, width: iw * sx, height: ih * sy }
        };
      }
      function ImageView({
        el,
        pageNumber,
        style,
        resolveMedia,
        fit = "cover"
      }) {
        const raw = el.src ?? el.content?.src;
        const src = canvasMediaUrl(raw, resolveMedia);
        const cropShape = el.cropShape;
        const custom = cropShape?.shapeName === "custom" ? customGeometryOf(cropShape) : null;
        const clipId = `pptd-image-clip-${React4.useId().replace(/[^A-Za-z0-9_-]/g, "")}`;
        const { resource, decodeFailed } = useImageResource(src, typeof raw === "string" && raw.toLowerCase().endsWith(".svg"));
        const [size, setSize] = React4.useState(null);
        const crop = el.crop;
        const layout = crop && size && size.src === src ? croppedImageLayout(size.w, size.h, Number(style.width), Number(style.height), crop, fit) : null;
        const shapeName = String(cropShape?.shapeName ?? "rect");
        const mask = custom ? `url(#${clipId})` : shapeName === "ellipse" ? "ellipse(50% 50% at 50% 50%)" : PRESET_POLYGONS[shapeName];
        if (!src || resource?.failure) return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          ImageFailureView,
          {
            failure: resource?.failure ?? { kind: "source" },
            raw,
            pageNumber,
            elementId: el.elementId ?? "（未标注）",
            style
          }
        );
        return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(import_jsx_runtime5.Fragment, { children: [
          custom ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("svg", { width: "0", height: "0", style: { position: "absolute" }, "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("clipPath", { id: clipId, clipPathUnits: "objectBoundingBox", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("path", { d: custom.d, clipRule: "evenodd", transform: `scale(${1 / custom.w} ${1 / custom.h})` }) }) }) : null,
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { style: { ...style, overflow: "hidden", clipPath: mask }, children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { style: { position: "absolute", overflow: "hidden", ...layout?.viewport ?? { inset: 0 } }, children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            "img",
            {
              src: resource?.url,
              alt: "",
              draggable: false,
              className: "pptd-image",
              style: {
                position: "absolute",
                display: "block",
                maxWidth: "none",
                visibility: crop && !layout ? "hidden" : void 0,
                ...layout ? layout.image : { width: "100%", height: "100%", objectFit: fit }
              },
              onLoad: (e) => setSize({ src, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight }),
              onError: resource?.url ? decodeFailed : void 0
            }
          ) }) })
        ] });
      }
      function textStyleToCss(st, align, wrap, defaultV = "flex-start") {
        const css = {
          fontSize: typeof st.fontSize === "number" ? st.fontSize : void 0,
          color: typeof st.color === "string" ? st.color : void 0,
          fontFamily: typeof st.fontFamily === "string" ? st.fontFamily : void 0,
          lineHeight: typeof st.lineHeight === "number" ? st.lineHeight : void 0,
          fontWeight: st.bold ? 700 : void 0,
          fontStyle: st.italic ? "italic" : void 0,
          letterSpacing: typeof st.letterSpacing === "number" ? st.letterSpacing : void 0,
          background: typeof st.backgroundColor === "string" ? st.backgroundColor : void 0,
          // 宽高由外层 style（bounds）给定，这里绝不能 100%——会把元素撑成整个画布。
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          whiteSpace: wrap === false ? "nowrap" : "pre-wrap",
          wordBreak: "break-word",
          // 与 PPTX 文本框内边距一致：未写 padding 取 Office 默认 [3.6, 7.2, 3.6, 7.2]。
          padding: (Array.isArray(st.padding) && st.padding.length === 4 ? st.padding : [3.6, 7.2, 3.6, 7.2]).map((v2) => `${v2}px`).join(" ")
        };
        const v = align[1];
        if (v === "middle") css.justifyContent = "center";
        else if (v === "bottom") css.justifyContent = "flex-end";
        else css.justifyContent = defaultV;
        const h = align[0];
        if (h === "center" || h === "right" || h === "left" || h === "justify") css.textAlign = h;
        else if (h === "distributed") {
          css.textAlign = "justify";
          css.textAlignLast = "justify";
        }
        return css;
      }
      function placeholderBox() {
        return {
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "repeating-linear-gradient(45deg,#e5e7eb,#e5e7eb 8px,#f3f4f6 8px,#f3f4f6 16px)",
          border: "1px dashed #9ca3af",
          color: "#6b7280",
          fontSize: 12,
          overflow: "hidden"
        };
      }
      function placeholderLabel() {
        return { padding: "2px 6px", background: "rgba(255,255,255,.7)", borderRadius: 3 };
      }
      function placeholderText(type) {
        const map = {
          table: "表格",
          chart: "图表",
          icon: "图标",
          smartArt: "SmartArt 图示",
          group: "组合",
          media: "媒体",
          placeholder: "占位内容"
        };
        return map[type] ?? `${type}（暂不支持渲染）`;
      }
      function shapeTextWrap() {
        return {
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          padding: 4,
          boxSizing: "border-box"
        };
      }

      // client/components/ThumbStrip.tsx
      var import_jsx_runtime6 = require("react/jsx-runtime");
      function ThumbStrip({ store, headerAction }) {
        const state = React5.useSyncExternalStore(store.subscribe, store.getSnapshot);
        const [drag, setDrag] = React5.useState({ fromPath: null, overIndex: null });
        const pages = state.deckPages;
        const size = state.deck?.size ?? [960, 540];
        const theme = deckTheme(state.deck);
        if (!pages.length) {
          return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "ppt-thumbs", children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "ppt-thumbs-head", children: [
              /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(
                "button",
                {
                  type: "button",
                  className: "ppt-btn",
                  onClick: () => void store.actions.addPage(),
                  title: "在末尾新建一页空白页",
                  children: [
                    /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(NewPageGlyph, { size: 13 }),
                    " 新页"
                  ]
                }
              ),
              headerAction
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("p", { style: { fontSize: 11, color: "var(--dsw-alias-label-secondary)", padding: "4px 2px" }, children: "还没有页面；先点上面加一张。" })
          ] });
        }
        const dropAt = (toIndex) => {
          if (!drag.fromPath) return;
          void store.actions.movePage(drag.fromPath, toIndex);
          setDrag({ fromPath: null, overIndex: null });
        };
        const renderGap = (index) => {
          const over = drag.overIndex === index;
          return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
            "div",
            {
              className: `ppt-thumb-gap${over ? " ppt-thumb-gap-over" : ""}`,
              onDragOver: (e) => {
                if (!drag.fromPath) return;
                e.preventDefault();
                setDrag((d) => d.overIndex === index ? d : { ...d, overIndex: index });
              },
              onDrop: (e) => {
                e.preventDefault();
                dropAt(index);
              },
              "aria-hidden": true
            },
            `gap-${index}`
          );
        };
        return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "ppt-thumbs", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "ppt-thumbs-head", children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(
              "button",
              {
                type: "button",
                className: "ppt-btn",
                onClick: () => void store.actions.addPage(),
                title: "在末尾新建一页空白页",
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(NewPageGlyph, { size: 13 }),
                  " 新页"
                ]
              }
            ),
            headerAction
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "ppt-thumblist", role: "list", children: pages.map((pagePath, index) => {
            const ast = state.pagesAst[index];
            const pageNo = index + 1;
            const active = index === state.currentPage;
            return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(React5.Fragment, { children: [
              index === 0 ? renderGap(0) : null,
              /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(
                "div",
                {
                  role: "listitem",
                  className: `ppt-thumbrow${active ? " ppt-thumbrow-on" : ""}${drag.fromPath === pagePath ? " ppt-thumbrow-dragging" : ""}`,
                  draggable: true,
                  onDragStart: (e) => {
                    e.dataTransfer.setData("text/ppt-page-path", pagePath);
                    e.dataTransfer.effectAllowed = "move";
                    setDrag({ fromPath: pagePath, overIndex: null });
                  },
                  onDragEnd: () => setDrag({ fromPath: null, overIndex: null }),
                  children: [
                    /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
                      "button",
                      {
                        type: "button",
                        className: "ppt-thumb",
                        onClick: () => store.actions.setPage(index),
                        title: `第 ${pageNo} 页（${pagePath}）`,
                        "aria-pressed": active,
                        children: ast ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
                          PptdView,
                          {
                            page: ast.page,
                            pageNumber: pageNo,
                            size,
                            theme,
                            resolveMedia: (src) => store.actions.mediaUrl(src),
                            className: "ppt-thumb-pptd"
                          }
                        ) : /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(ThumbAstLoader, { pageIndex: index, store, label: `第 ${pageNo} 页` })
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "ppt-thumb-actions", children: [
                      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
                        "button",
                        {
                          type: "button",
                          className: "ppt-btn ppt-thumb-action",
                          onClick: () => void store.actions.duplicatePage(pagePath),
                          title: "复制这一页",
                          children: "复制"
                        }
                      ),
                      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
                        "button",
                        {
                          type: "button",
                          className: "ppt-btn ppt-thumb-action",
                          disabled: pages.length <= 1,
                          onClick: () => {
                            if (window.confirm(`删除第 ${pageNo} 页？可在「版本历史」里恢复。`)) {
                              void store.actions.removePage(pagePath);
                            }
                          },
                          title: pages.length <= 1 ? "仅剩一页" : "删除这一页",
                          children: "删除"
                        }
                      )
                    ] })
                  ]
                }
              ),
              renderGap(index + 1)
            ] }, pagePath);
          }) })
        ] });
      }
      function ThumbAstLoader({
        pageIndex,
        store,
        label
      }) {
        const ref = React5.useRef(null);
        React5.useEffect(() => {
          const el = ref.current;
          if (!el) return;
          const load = () => void store.actions.ensurePageAst(pageIndex);
          if (typeof IntersectionObserver === "undefined") {
            load();
            return;
          }
          const io = new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting)) {
              io.disconnect();
              load();
            }
          });
          io.observe(el);
          return () => io.disconnect();
        }, [pageIndex, store]);
        return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { ref, className: "ppt-thumb-preview-placeholder", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "ppt-thumb-skeleton", "aria-hidden": "true" }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "ppt-thumb-num", children: label })
        ] });
      }

      // client/components/Stage.tsx
      var React8 = __toESM(require("react"), 1);

      // client/components/TextEditor.tsx
      var React6 = __toESM(require("react"), 1);

      // client/render/text-markup.ts
      function hasRichMarkup(text) {
        const re = /<\/?([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g;
        let m;
        while ((m = re.exec(text)) !== null) {
          if (!/^(p|br)$/i.test(m[1])) return true;
          if (m[2].replace(/\//g, "").trim() !== "") return true;
        }
        return false;
      }
      function markupToPlain(text) {
        return text.replace(/\r\n?/g, "\n").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p\s*>\s*<p[^>]*>/gi, "\n").replace(/<\/?p[^>]*>/gi, "").replace(/<[^>]*>/g, "").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&");
      }
      function plainToMarkup(text) {
        const lines = text.replace(/\r\n?/g, "\n").split("\n");
        while (lines.length > 1 && lines[lines.length - 1].trim() === "") lines.pop();
        return lines.map((line) => `<p>${escapeHtml2(line)}</p>`).join("");
      }
      function textEditorModel(raw) {
        const rich = hasRichMarkup(raw);
        return {
          display: rich ? raw : markupToPlain(raw),
          rich,
          commit: (typed) => rich ? typed : plainToMarkup(typed)
        };
      }
      function escapeHtml2(s) {
        return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      }

      // client/components/TextEditor.tsx
      var import_jsx_runtime7 = require("react/jsx-runtime");
      function TextEditor({
        store,
        elementId,
        onDone,
        onCancel
      }) {
        const state = React6.useSyncExternalStore(store.subscribe, store.getSnapshot);
        const page = state.currentPageData ?? null;
        const target = Array.isArray(page?.elements) ? page.elements.find((e) => e.elementId === elementId) : void 0;
        const rawText = String(target?.content?.text ?? "");
        const editor = textEditorModel(rawText);
        const ref = React6.useRef(null);
        const committed = React6.useRef(false);
        React6.useEffect(() => {
          const el = ref.current;
          if (!el) return;
          el.focus();
          const range = document.createRange();
          range.selectNodeContents(el);
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(range);
        }, []);
        if (!target || !target.bounds) return null;
        const [x, y, w, h] = target.bounds;
        const align = target.content?.align;
        const justifyContent = align?.[0] === "center" ? "center" : align?.[0] === "right" ? "flex-end" : "flex-start";
        const alignItems = align?.[1] === "middle" ? "center" : align?.[1] === "bottom" ? "flex-end" : "flex-start";
        const fontSize = typeof target.content?.fontSize === "number" ? target.content.fontSize : void 0;
        const commit = async (text) => {
          if (committed.current) return;
          if (text === editor.display) {
            onDone();
            return;
          }
          committed.current = true;
          const nextValue = editor.commit(text);
          if (nextValue === rawText) {
            onDone();
            return;
          }
          const ok = await store.actions.updateElement(elementId, { content: { ...target.content ?? {}, text: nextValue } });
          if (ok) onDone();
          else committed.current = false;
        };
        return /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "div",
          {
            ref,
            role: "textbox",
            "aria-multiline": "true",
            "aria-label": `编辑 ${elementId}`,
            contentEditable: true,
            suppressContentEditableWarning: true,
            className: "ppt-textedit",
            style: { left: x, top: y, width: w, height: h, justifyContent, alignItems, fontSize },
            onBlur: () => {
              const el = ref.current;
              if (el) void commit(el.innerText);
            },
            onKeyDown: (e) => {
              if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                e.stopPropagation();
                committed.current = true;
                onCancel();
                return;
              }
              if ((e.key === "Enter" || e.key === "NumpadEnter") && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                const el = ref.current;
                if (el) void commit(el.innerText);
              }
            },
            children: editor.display
          }
        );
      }

      // client/components/PreviewImage.ts
      var React7 = __toESM(require("react"), 1);
      function PreviewImage({ src, hidden, page, onError }) {
        const [loaded, setLoaded] = React7.useState(null);
        return React7.createElement(
          React7.Fragment,
          null,
          loaded && loaded !== src ? React7.createElement("img", {
            className: "ppt-final-preview",
            src: loaded,
            alt: "",
            draggable: false,
            style: { visibility: hidden ? "hidden" : "visible" }
          }) : null,
          React7.createElement("img", {
            key: src,
            className: "ppt-final-preview",
            src,
            alt: `第 ${page} 页成品预览`,
            draggable: false,
            style: { visibility: !hidden && loaded === src ? "visible" : "hidden" },
            onLoad: () => setLoaded(src),
            onError
          })
        );
      }

      // client/components/Stage.tsx
      var import_jsx_runtime8 = require("react/jsx-runtime");
      function Stage({ store, previewUrl }) {
        const state = React8.useSyncExternalStore(store.subscribe, store.getSnapshot);
        const [textId, setTextId] = React8.useState(null);
        const stage = React8.useRef(null);
        const overlay = React8.useRef(null);
        const page = state.currentPageData;
        const editable = Boolean(page && page.pageType !== "svg");
        const active = editable && state.selection !== null;
        const selectedId = active ? state.selection?.ids[0] : void 0;
        React8.useEffect(() => {
          void store.actions.ensurePageLoaded();
        }, [store, state.activeKey, state.currentPage]);
        React8.useEffect(() => {
          if (!active) return;
          const root = stage.current?.closest(".ppt-root");
          function outside(e) {
            const target = e.target;
            if (!(target instanceof Element) || overlay.current?.parentElement?.contains(target) || root?.querySelector(".ppt-rail-right")?.contains(target)) return;
            if (document.activeElement instanceof HTMLElement && root?.contains(document.activeElement)) document.activeElement.blur();
            setTextId(null);
            store.actions.exitCanvasEdit();
          }
          function escape(e) {
            if (e.key !== "Escape" || e.isComposing || !root?.contains(e.target)) return;
            e.preventDefault();
            e.stopPropagation();
            overlay.current?.focus({ preventScroll: true });
            setTextId(null);
            store.actions.exitCanvasEdit();
          }
          document.addEventListener("pointerdown", outside, true);
          document.addEventListener("keydown", escape);
          return () => {
            document.removeEventListener("pointerdown", outside, true);
            document.removeEventListener("keydown", escape);
          };
        }, [active, store]);
        return /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { ref: stage, className: "ppt-stage", "data-page": state.currentPage + 1, children: /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
          PptdView,
          {
            page,
            pageNumber: state.currentPage + 1,
            size: state.deck?.size ?? [960, 540],
            theme: deckTheme(state.deck),
            resolveMedia: (src) => store.actions.mediaUrl(src),
            className: "ppt-stage-pptd",
            overlay: /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(import_jsx_runtime8.Fragment, { children: [
              page && previewUrl && !state.draft && !state.saving && !state.conflict && !state.externalChange && /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                PreviewImage,
                {
                  src: previewUrl,
                  hidden: Boolean(textId && selectedId === textId),
                  page: state.currentPage + 1,
                  onError: () => store.actions.previewImageFailed(previewUrl)
                },
                `${state.activeKey}:${state.currentPage}:${state.contentGeneration}`
              ),
              editable && /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                "div",
                {
                  ref: overlay,
                  className: "ppt-overlay",
                  "data-editing": active,
                  role: "group",
                  tabIndex: 0,
                  "aria-label": `第 ${state.currentPage + 1} 页画布，按 Enter 编辑`,
                  onClick: (e) => {
                    if (e.target === e.currentTarget) store.actions.setSelection([]);
                  },
                  onKeyDown: (e) => {
                    if (e.target === e.currentTarget && ["Enter", " "].includes(e.key)) {
                      e.preventDefault();
                      store.actions.setSelection([]);
                    }
                  },
                  children: page?.elements?.map((el) => {
                    const id = el.elementId;
                    if (!id || !el.bounds) return null;
                    const [x, y, w, h] = el.bounds;
                    const text = el.elementType === "text";
                    return /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                      "div",
                      {
                        role: "button",
                        tabIndex: active ? 0 : -1,
                        "aria-pressed": selectedId === id,
                        "data-element-id": id,
                        "data-element-type": el.elementType,
                        "aria-label": elementLabel(el),
                        className: `ppt-element${selectedId === id ? " ppt-element-on" : ""}${text ? " ppt-element-text" : ""}`,
                        style: { left: x, top: y, width: Math.max(1, w), height: Math.max(1, h), transform: el.rotation ? `rotate(${el.rotation}deg)` : void 0 },
                        title: active && text ? "双击、Enter 或 F2 改字" : void 0,
                        onClick: () => store.actions.setSelection([id]),
                        onDoubleClick: () => {
                          if (text) setTextId(id);
                        },
                        onKeyDown: (e) => {
                          if (!["Enter", "F2", " "].includes(e.key)) return;
                          e.preventDefault();
                          store.actions.setSelection([id]);
                          if (text && e.key !== " ") setTextId(id);
                        }
                      },
                      id
                    );
                  })
                }
              ),
              textId && selectedId === textId && /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                TextEditor,
                {
                  store,
                  elementId: textId,
                  onCancel: () => {
                    setTextId(null);
                    store.actions.exitCanvasEdit();
                    overlay.current?.focus({ preventScroll: true });
                  },
                  onDone: () => {
                    if (document.activeElement?.classList.contains("ppt-textedit")) overlay.current?.focus({ preventScroll: true });
                    setTextId(null);
                  }
                }
              )
            ] })
          }
        ) });
      }
      var TYPE_NAMES = {
        text: "文本",
        shape: "形状",
        line: "线条",
        image: "图片",
        icon: "图标",
        table: "表格",
        chart: "图表"
      };
      function elementLabel(el) {
        const kind = TYPE_NAMES[el.elementType ?? ""] ?? "元素";
        const raw = el.content?.text;
        const text = typeof raw === "string" ? raw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() : "";
        if (text) return `${kind}：${text.length > 20 ? `${text.slice(0, 20)}…` : text}`;
        return `${kind} ${el.elementId ?? ""}`.trim();
      }

      // client/components/Inspector.tsx
      var React9 = __toESM(require("react"), 1);
      var import_jsx_runtime9 = require("react/jsx-runtime");
      async function fileToBase64(file) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = "";
        const CHUNK = 32768;
        for (let i = 0; i < bytes.length; i += CHUNK) {
          binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)));
        }
        return btoa(binary);
      }
      function fillColorOf(fill) {
        if (typeof fill === "string") return fill;
        if (fill && typeof fill === "object") return fill.color;
        return void 0;
      }
      function Inspector({ store, onCollapse }) {
        const state = React9.useSyncExternalStore(store.subscribe, store.getSnapshot);
        const selection = state.selection;
        const page = state.currentPageData ?? null;
        const [textMode, setTextMode] = React9.useState("plain");
        const [textDraft, setTextDraft] = React9.useState(null);
        const [fontDraft, setFontDraft] = React9.useState(null);
        if (!selection || !selection.ids.length) {
          return /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "ppt-inspector", children: /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("p", { className: "ppt-inspector-empty", children: "点一个元素开始编辑它的属性。" }) });
        }
        const elementId = selection.ids[0];
        const target = Array.isArray(page?.elements) ? page.elements.find((e) => e.elementId === elementId) : void 0;
        if (!target) {
          return /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "ppt-inspector", children: /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("p", { className: "ppt-inspector-empty", children: "选中的元素已不在磁盘上（可能被外部删除了）。" }) });
        }
        const content = target.content ?? {};
        const [hx, hv] = content.align ?? ["left", "top"];
        const [bx, by, bw, bh] = target.bounds ?? [0, 0, 0, 0];
        const setField = (patch) => {
          void store.actions.updateElement(elementId, patch);
        };
        const setContentField = (kv) => {
          setField({ content: { ...content, ...kv } });
        };
        const rawText = String(content.text ?? "");
        const richText = hasRichMarkup(rawText);
        const elementType = String(target.elementType ?? "text");
        const isTextLike = elementType === "text" || elementType === "shape";
        const usesFillColor = elementType === "shape" || elementType === "icon";
        const hasColorRow = isTextLike || elementType === "icon";
        const colorSource = usesFillColor ? fillColorOf(target.fill) : content.color;
        const commitColor = (color) => {
          if (usesFillColor) setField({ fill: { type: "solid", color } });
          else setContentField({ color });
        };
        const theme = deckTheme(state.deck);
        const colorModel = colorFieldModel(colorSource, theme);
        const themeColors = Object.entries(theme?.colors ?? {}).map(([key, raw]) => ({
          key,
          ref: `$${key}`,
          hex: normalizeHex(raw)
        }));
        const textKey = `${state.activeKey ?? ""}#${state.currentPage}#${elementId}#${textMode}`;
        const textValue = textDraft && textDraft.key === textKey ? textDraft.value : textMode === "plain" ? markupToPlain(rawText) : rawText;
        const commitText = (next) => {
          setTextDraft({ key: textKey, value: next });
          setContentField({ text: textMode === "plain" ? plainToMarkup(next) : next });
        };
        const fontKey = `${state.activeKey ?? ""}#${state.currentPage}#${elementId}#fontSize`;
        const fontSizeOnDisk = typeof content.fontSize === "number" ? content.fontSize : 16;
        const fontValue = fontDraft && fontDraft.key === fontKey ? fontDraft.value : String(fontSizeOnDisk);
        const commitFontSize = (raw) => {
          setFontDraft(null);
          const trimmed = raw.trim();
          if (!trimmed) return;
          const parsed = Number(trimmed);
          if (!Number.isFinite(parsed)) return;
          const clamped = Math.min(200, Math.max(6, Math.round(parsed)));
          if (clamped !== fontSizeOnDisk) setContentField({ fontSize: clamped });
        };
        return /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "ppt-inspector", children: [
          /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "ppt-inspector-head", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("strong", { children: target.elementId }),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "ppt-inspector-tag", children: target.elementType }),
            onCollapse ? /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
              "button",
              {
                type: "button",
                className: "ppt-btn ppt-inspector-collapse",
                onClick: onCollapse,
                title: "收起属性面板",
                "aria-label": "收起属性面板",
                children: "›"
              }
            ) : null
          ] }),
          elementType === "icon" ? /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("label", { className: "ppt-inspector-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { children: "iconName（Font Awesome 免费集）" }),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
              "input",
              {
                type: "text",
                value: String(target.iconName ?? ""),
                placeholder: "fas:house",
                onChange: (e) => setField({ iconName: e.target.value })
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "ppt-inspector-hint", children: "画布暂不渲染 icon（显示占位框）；这里改的 iconName 会照常写进 .page。" })
          ] }) : null,
          isTextLike ? /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "ppt-inspector-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("span", { className: "ppt-inspector-labelrow", children: [
              "文字",
              /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("span", { className: "ppt-inspector-modes", role: "group", "aria-label": "文字编辑模式", children: [
                /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
                  "button",
                  {
                    type: "button",
                    className: `ppt-btn ppt-btn-mode${textMode === "plain" ? " ppt-btn-on" : ""}`,
                    "aria-pressed": textMode === "plain",
                    onClick: () => setTextMode("plain"),
                    title: "按纯文字编辑；保存时按行包回 <p>",
                    children: "纯文字"
                  }
                ),
                /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
                  "button",
                  {
                    type: "button",
                    className: `ppt-btn ppt-btn-mode${textMode === "markup" ? " ppt-btn-on" : ""}`,
                    "aria-pressed": textMode === "markup",
                    onClick: () => setTextMode("markup"),
                    title: "直接编辑原始标记（<p> = 段落）",
                    children: "标记"
                  }
                )
              ] })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
              "textarea",
              {
                rows: 3,
                value: textValue,
                onChange: (e) => commitText(e.target.value),
                onBlur: () => setTextDraft(null)
              }
            ),
            richText && textMode === "plain" ? /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "ppt-inspector-hint", children: "原文含行内格式（<strong> 等），纯文字模式保存会丢弃；要保留请切「标记」。" }) : null
          ] }) : null,
          isTextLike ? /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "ppt-inspector-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { children: "字号" }),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
              "input",
              {
                type: "number",
                min: 6,
                max: 200,
                value: fontValue,
                onChange: (e) => setFontDraft({ key: fontKey, value: e.target.value }),
                onBlur: (e) => commitFontSize(e.target.value)
              }
            )
          ] }) : null,
          hasColorRow ? /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "ppt-inspector-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "ppt-inspector-labelrow", children: [
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { children: usesFillColor ? "填充色" : "颜色" }),
              colorModel.ref ? /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("code", { className: "ppt-inspector-ref", children: colorModel.ref }) : null
            ] }),
            themeColors.length ? /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "ppt-inspector-swatches", role: "group", "aria-label": "主题色", children: themeColors.map(({ key, ref, hex }) => /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
              "button",
              {
                type: "button",
                className: `ppt-inspector-swatch${colorModel.ref === ref ? " ppt-inspector-swatch-on" : ""}`,
                style: hex ? { background: hex } : void 0,
                title: `${ref}${hex ? `（${hex}）` : ""}`,
                "aria-label": `主题色 ${ref}`,
                "aria-pressed": colorModel.ref === ref,
                onClick: () => commitColor(ref)
              },
              key
            )) }) : null,
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
              "input",
              {
                type: "color",
                "aria-label": "自定义颜色（字面量）",
                value: colorModel.picker,
                onChange: (e) => commitColor(e.target.value)
              }
            )
          ] }) : null,
          isTextLike ? /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "ppt-inspector-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { children: "对齐（横向 / 纵向）" }),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "ppt-inspector-pair", children: [
              /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("select", { value: hx, onChange: (e) => setContentField({ align: [e.target.value, hv] }), children: [
                /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("option", { value: "left", children: "左" }),
                /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("option", { value: "center", children: "中" }),
                /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("option", { value: "right", children: "右" }),
                /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("option", { value: "justify", children: "两端" })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("select", { value: hv, onChange: (e) => setContentField({ align: [hx, e.target.value] }), children: [
                /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("option", { value: "top", children: "顶" }),
                /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("option", { value: "middle", children: "中" }),
                /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("option", { value: "bottom", children: "底" })
              ] })
            ] })
          ] }) : null,
          elementType === "table" ? /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(TableGrid, { rows: target.rows, onPatch: setField }) : null,
          elementType === "placeholder" ? /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "ppt-inspector-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { children: "占位元素（逆向方言）" }),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("span", { className: "ppt-inspector-hint", children: [
              "原类型 ",
              String(target.originalType ?? "unknown"),
              "；源部件数据不进工程，画布显示斜纹占位框，位置大小可调。"
            ] })
          ] }) : null,
          elementType === "chart" ? /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "ppt-inspector-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { children: "图表" }),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "ppt-inspector-hint", children: "data / series / title 等字段请在 .page 里直改，ppt_render 复核成品。" })
          ] }) : null,
          /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "ppt-inspector-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { children: "bounds [x, y, w, h]" }),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "ppt-inspector-bounds", children: ["x", "y", "w", "h"].map((label, i) => /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("label", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { children: label }),
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
                "input",
                {
                  type: "number",
                  value: [bx, by, bw, bh][i],
                  onChange: (e) => {
                    const v = Number(e.target.value);
                    if (!Number.isFinite(v)) return;
                    if (i >= 2 && v <= 0) return;
                    const next = [bx, by, bw, bh];
                    next[i] = v;
                    setField({ bounds: next });
                  }
                }
              )
            ] }, label)) }),
            outOfCanvas(target.bounds, state.deck?.size) ? /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "ppt-inspector-hint", children: "超出画布：导出时越界部分会被裁切。" }) : null
          ] }),
          target.elementType === "image" && /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("label", { className: "ppt-inspector-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { children: "替换图片" }),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
              "input",
              {
                type: "file",
                accept: "image/png,image/jpeg,image/gif,image/webp,image/bmp",
                onChange: (e) => {
                  const file = e.currentTarget.files?.[0];
                  if (!file) return;
                  (async () => {
                    if (!state.activeKey) return;
                    try {
                      const data = await fileToBase64(file);
                      const res = await store.actions.uploadMedia({ name: file.name, mime: file.type, data });
                      setField({ src: res.src });
                    } catch (error) {
                      store.actions.toast(`图片替换失败：${error.message}`, "error");
                    }
                  })();
                  e.currentTarget.value = "";
                }
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("span", { className: "ppt-inspector-hint", children: [
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(ImportGlyph, { size: 11 }),
              " 上传落到工程 media/ 下（宿主生成文件名），然后 update_element set src。"
            ] })
          ] })
        ] });
      }
      function TableGrid({ rows, onPatch }) {
        const grid = normTableRows(rows);
        const colCount = grid.reduce((m, r) => Math.max(m, r.length), 0);
        if (!grid.length || !colCount) {
          return /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "ppt-inspector-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { children: "表格内容" }),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
              "button",
              {
                type: "button",
                className: "ppt-btn",
                onClick: () => onPatch({
                  rows: [
                    [{ text: "" }, { text: "" }],
                    [{ text: "" }, { text: "" }]
                  ],
                  columnWidths: [0.5, 0.5],
                  rowHeights: [0.5, 0.5]
                }),
                children: "+ 初始化 2×2 表格"
              }
            )
          ] });
        }
        const setCell = (ri, ci, text) => {
          onPatch({
            rows: grid.map((row, r) => row.map((cell, c) => r === ri && c === ci ? { ...cell, text } : cell))
          });
        };
        return /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "ppt-inspector-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("span", { className: "ppt-inspector-labelrow", children: [
            "表格内容（",
            grid.length,
            " 行 × ",
            colCount,
            " 列）",
            /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("span", { className: "ppt-inspector-modes", role: "group", "aria-label": "表格结构", children: [
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
                "button",
                {
                  type: "button",
                  className: "ppt-btn ppt-btn-mode",
                  onClick: () => onPatch({
                    rows: [...grid, Array.from({ length: colCount }, () => ({ text: "" }))],
                    rowHeights: equalRatios(grid.length + 1)
                  }),
                  children: "+行"
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
                "button",
                {
                  type: "button",
                  className: "ppt-btn ppt-btn-mode",
                  disabled: grid.length <= 1,
                  onClick: () => onPatch({ rows: grid.slice(0, -1), rowHeights: equalRatios(grid.length - 1) }),
                  children: "−行"
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
                "button",
                {
                  type: "button",
                  className: "ppt-btn ppt-btn-mode",
                  onClick: () => onPatch({
                    rows: grid.map((row) => [...row, { text: "" }]),
                    columnWidths: equalRatios(colCount + 1)
                  }),
                  children: "+列"
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
                "button",
                {
                  type: "button",
                  className: "ppt-btn ppt-btn-mode",
                  disabled: colCount <= 1,
                  onClick: () => onPatch({
                    rows: grid.map((row) => row.slice(0, -1)),
                    columnWidths: equalRatios(colCount - 1)
                  }),
                  children: "−列"
                }
              )
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "ppt-inspector-table", style: { gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))` }, children: grid.map(
            (row, ri) => row.map((cell, ci) => /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
              "input",
              {
                type: "text",
                value: String(cell.text ?? ""),
                "aria-label": `单元格 ${ri + 1}-${ci + 1}`,
                onChange: (e) => setCell(ri, ci, e.target.value)
              },
              `${ri}-${ci}`
            ))
          ) }),
          /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "ppt-inspector-hint", children: "增删行列后列宽/行高均分；合并单元格的 rowSpan/colSpan 随单元格保留。画布显示占位框，成品以 ppt_render 为准。" })
        ] });
      }
      function outOfCanvas(bounds, size) {
        if (!Array.isArray(bounds) || bounds.length !== 4) return false;
        const [x, y, w, h] = bounds;
        if (x < 0 || y < 0) return true;
        if (!size) return false;
        return x + w > size[0] || y + h > size[1];
      }

      // client/components/HistoryDrawer.tsx
      var React10 = __toESM(require("react"), 1);

      // client/render/op-label.ts
      var OP_NAMES = {
        create: "创建工程",
        add_page: "新增页面",
        remove_page: "删除页面",
        move_page: "调整页序",
        update_page: "修改页面",
        page_duplicate: "复制页面",
        add_element: "新增元素",
        update_element: "修改元素",
        remove_element: "删除元素",
        update_svg_source: "更新 SVG 源"
      };
      function pageLabel(path) {
        const match = /(?:^|\/)(\d+)\.page$/.exec(path);
        return match ? `第 ${Number(match[1])} 页` : path;
      }
      function opLabel(record) {
        const space = record.indexOf(" ");
        const name2 = space < 0 ? record : record.slice(0, space);
        const rest = space < 0 ? "" : record.slice(space + 1);
        const verb = OP_NAMES[name2];
        if (!verb) return record;
        if (!rest) return verb;
        const hash = rest.indexOf("#");
        if (hash >= 0) return `${verb} · ${pageLabel(rest.slice(0, hash))} · ${rest.slice(hash + 1)}`;
        const move = /^(\S+) (\d+)→(\d+)$/.exec(rest);
        if (move) return `${verb} · ${pageLabel(move[1])}：${Number(move[2]) + 1} → ${Number(move[3]) + 1}`;
        const arrow = rest.indexOf("→");
        if (arrow >= 0) {
          const from = rest.slice(0, arrow);
          const to = rest.slice(arrow + 1);
          return name2 === "update_svg_source" ? `${verb} · ${pageLabel(from)} · ${to}` : `${verb} · ${pageLabel(from)} → ${pageLabel(to)}`;
        }
        const at = /^(.+)@(\d+)$/.exec(rest);
        if (at) return `${verb} · ${pageLabel(at[1])}（位置 ${Number(at[2]) + 1}）`;
        return `${verb} · ${pageLabel(rest)}`;
      }
      function opsSummaryOf(ops, mergedCount) {
        const counts = /* @__PURE__ */ new Map();
        for (const record of ops) {
          const label = opLabel(record);
          counts.set(label, (counts.get(label) ?? 0) + 1);
        }
        const labels = [...counts.entries()].map(([label, n]) => n > 1 ? `${label} ×${n}` : label);
        const head = labels.slice(0, 3).join("；");
        const more = labels.length > 3 ? `；另有 ${labels.length - 3} 类` : "";
        const merged = mergedCount > 0 ? `（合并 ${mergedCount} 次编辑）` : "";
        return `${head || "创建工程"}${more}${merged}`;
      }

      // client/components/HistoryDrawer.tsx
      var import_jsx_runtime10 = require("react/jsx-runtime");
      function formatTime(iso) {
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return iso;
        const pad = (n) => String(n).padStart(2, "0");
        return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
      }
      function opsSummary(entry) {
        return opsSummaryOf(entry.ops, entry.mergedCount);
      }
      function HistoryDrawer({ store, onClose }) {
        const state = React10.useSyncExternalStore(store.subscribe, store.getSnapshot);
        const [entries, setEntries] = React10.useState(null);
        const cursor = state.historyCursor;
        const [selected, setSelected] = React10.useState(null);
        const [preview, setPreview] = React10.useState(null);
        const [previewPage, setPreviewPage] = React10.useState(0);
        const [busy, setBusy] = React10.useState(false);
        const [error, setError] = React10.useState(null);
        const previewSeq = React10.useRef(0);
        const rootRef = React10.useRef(null);
        const key = state.activeKey;
        const sessionId = state.sessionId;
        React10.useEffect(() => {
          let cancelled = false;
          if (!key) return;
          api.listHistory(sessionId, key).then((res) => {
            if (cancelled) return;
            setEntries([...res.entries].sort((a, b) => b.revision - a.revision));
          }).catch((err) => {
            if (!cancelled) setError(`历史列表拉取失败：${err.message}`);
          });
          return () => {
            cancelled = true;
          };
        }, [key, sessionId, state.lastSeenRevision]);
        React10.useEffect(() => {
          const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          rootRef.current?.focus();
          return () => opener?.focus();
        }, []);
        const pick2 = (revision) => {
          if (!key || revision === selected) return;
          const seq = ++previewSeq.current;
          setSelected(revision);
          setPreview(null);
          setPreviewPage(0);
          setError(null);
          api.getHistoryPages(sessionId, key, revision).then((snap) => {
            if (seq !== previewSeq.current) return;
            setPreview({
              revision,
              size: snap.deck?.size ?? [960, 540],
              pages: snap.pages.map((p) => p.page ?? {}),
              warnings: snap.warnings
            });
          }).catch((err) => {
            if (seq === previewSeq.current) setError(`快照读取失败：${err.message}`);
          });
        };
        const restore = async () => {
          if (selected === null || busy || selected === cursor) return;
          setBusy(true);
          try {
            const ok = await store.actions.restoreRevision(selected);
            if (ok) onClose();
          } finally {
            setBusy(false);
          }
        };
        const pageCount = preview?.pages.length ?? 0;
        return /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(
          "div",
          {
            ref: rootRef,
            className: "ppt-history",
            role: "dialog",
            "aria-modal": "true",
            "aria-label": "版本历史",
            tabIndex: -1,
            onKeyDown: (e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                onClose();
              }
            },
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "ppt-history-head", children: [
                /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("strong", { children: "版本历史" }),
                /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: "ppt-history-head-meta", children: cursor === null ? "读取版本中…" : `当前第 ${cursor} 版` }),
                /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: "ppt-spacer" }),
                /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
                  "button",
                  {
                    type: "button",
                    className: "ppt-history-close",
                    onClick: onClose,
                    "aria-label": "关闭版本历史",
                    title: "关闭",
                    children: "×"
                  }
                )
              ] }),
              error ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { className: "ppt-history-error", children: error }) : null,
              selected !== null ? /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "ppt-history-preview", children: [
                preview && preview.revision === selected ? /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(import_jsx_runtime10.Fragment, { children: [
                  /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "ppt-history-preview-label", children: [
                    "正在预览第 ",
                    preview.revision,
                    " 版"
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
                    PptdView,
                    {
                      page: preview.pages[previewPage] ?? null,
                      pageNumber: previewPage + 1,
                      size: preview.size,
                      resolveMedia: (src) => store.actions.mediaUrl(src),
                      className: "ppt-history-pptd"
                    }
                  ),
                  pageCount > 1 ? /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "ppt-history-pager", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
                      "button",
                      {
                        type: "button",
                        className: "ppt-btn",
                        disabled: previewPage <= 0,
                        onClick: () => setPreviewPage((p) => Math.max(0, p - 1)),
                        children: "‹"
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("span", { children: [
                      previewPage + 1,
                      " / ",
                      pageCount
                    ] }),
                    /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
                      "button",
                      {
                        type: "button",
                        className: "ppt-btn",
                        disabled: previewPage >= pageCount - 1,
                        onClick: () => setPreviewPage((p) => Math.min(pageCount - 1, p + 1)),
                        children: "›"
                      }
                    )
                  ] }) : null,
                  preview.warnings.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "ppt-history-warn", title: preview.warnings.join("\n"), children: [
                    "快照含 ",
                    preview.warnings.length,
                    " 条解析警告"
                  ] }) : null
                ] }) : /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "ppt-history-loading", children: [
                  "正在读取第 ",
                  selected,
                  " 版…"
                ] }),
                /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { className: "ppt-history-actions", children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
                  "button",
                  {
                    type: "button",
                    className: "ppt-btn ppt-btn-primary",
                    disabled: busy || selected === cursor,
                    onClick: () => void restore(),
                    title: selected === cursor ? "当前版本" : "恢复到这个版本",
                    children: busy ? "恢复中…" : `恢复到第 ${selected} 版`
                  }
                ) })
              ] }) : /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { className: "ppt-history-hint", children: "点下面的版本号看预览。" }),
              /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { className: "ppt-history-list", children: entries === null ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { className: "ppt-history-loading", children: "正在读取历史…" }) : entries.map((entry) => /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(
                "button",
                {
                  type: "button",
                  className: `ppt-history-row${selected === entry.revision ? " ppt-history-row-on" : ""}`,
                  onClick: () => pick2(entry.revision),
                  children: [
                    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("span", { className: "ppt-history-rev", children: [
                      "第 ",
                      entry.revision,
                      " 版",
                      entry.anchor ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("em", { className: "ppt-history-tag", children: "锚点" }) : null,
                      entry.revision === cursor ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("em", { className: "ppt-history-tag ppt-history-tag-on", children: "当前" }) : null
                    ] }),
                    /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: "ppt-history-ops", children: opsSummary(entry) }),
                    /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: "ppt-history-time", children: formatTime(entry.createdAt) })
                  ]
                },
                entry.revision
              )) })
            ]
          }
        );
      }

      // client/components/Toolbar.tsx
      var React11 = __toESM(require("react"), 1);
      var import_jsx_runtime11 = require("react/jsx-runtime");
      function Toolbar({
        store,
        historyOpen,
        onShowHistory,
        previewStale
      }) {
        const state = React11.useSyncExternalStore(store.subscribe, store.getSnapshot);
        const activeProject = state.projects.find((project) => project.key === state.activeKey);
        const disabled = !state.activeKey || state.saving;
        const inConflict = Boolean(state.conflict || state.externalChange);
        const onExport = async () => {
          await store.actions.exportDeck();
        };
        return /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(import_jsx_runtime11.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "ppt-toolbar", children: [
            state.activeKey ? /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("span", { className: "ppt-toolbar-project", children: [
              /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("strong", { children: activeProject ? projectName(activeProject.dir) : "" }),
              state.deckPages.length ? /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("span", { className: "ppt-toolbar-meta", children: [
                state.deckPages.length,
                " 页"
              ] }) : null,
              state.historyCursor !== null ? /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("span", { className: "ppt-toolbar-meta", children: [
                "第 ",
                state.historyCursor,
                " 版"
              ] }) : null,
              previewStale ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "ppt-toolbar-meta ppt-preview-stale", children: "有未渲染更改" }) : null,
              state.draft?.ops.length ? /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("span", { className: "ppt-toolbar-meta", children: [
                "草稿 ",
                state.draft.ops.length
              ] }) : null
            ] }) : null,
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "ppt-spacer" }),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
              "button",
              {
                type: "button",
                className: `ppt-btn${historyOpen ? " ppt-btn-on" : ""}`,
                disabled,
                onClick: () => onShowHistory?.(),
                title: "版本历史：预览并恢复到任意历史版本",
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(HistoryGlyph, { size: 13 }),
                  " 历史"
                ]
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
              "button",
              {
                type: "button",
                className: "ppt-btn",
                disabled: disabled || !state.canUndo,
                onClick: () => void store.actions.undo(),
                title: "撤销上一步修改",
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(UndoGlyph, { size: 13 }),
                  " 撤销"
                ]
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
              "button",
              {
                type: "button",
                className: "ppt-btn",
                disabled: disabled || !state.canRedo,
                onClick: () => void store.actions.redo(),
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(RedoGlyph, { size: 13 }),
                  " 重做"
                ]
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
              "button",
              {
                type: "button",
                className: "ppt-btn",
                disabled: disabled || inConflict,
                onClick: () => void onExport(),
                title: "导出 .pptx 到工程目录的 export/ 下",
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(ExportGlyph, { size: 13 }),
                  " 导出 .pptx"
                ]
              }
            )
          ] }),
          state.conflict ? /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "ppt-banner", "data-kind": "error", children: [
            "和服务端冲突了。 采用服务端版本会丢弃本地草稿。",
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("button", { type: "button", className: "ppt-btn ppt-btn-primary", onClick: () => void store.actions.resolveConflictTheirs(), children: "采用服务端版本" })
          ] }) : null,
          state.externalChange ? /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "ppt-banner", children: [
            "工程已被外部修改。",
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("button", { type: "button", className: "ppt-btn", onClick: () => void store.actions.acceptExternal(), children: "拉取服务端版本（丢弃本地草稿）" })
          ] }) : null,
          state.error && state.status === "ready" ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "ppt-banner", "data-kind": "error", children: state.error }) : null
        ] });
      }

      // client/render/preview.ts
      function previewImageUrl(sessionId, key, page, revision, fingerprint, generatedAt) {
        return `/ppt-maker/api/preview?sessionId=${encodeURIComponent(sessionId)}&key=${encodeURIComponent(key)}&page=${page}&v=${revision}&fp=${encodeURIComponent(fingerprint)}&t=${encodeURIComponent(generatedAt)}`;
      }
      function previewViewOf(sessionId, project, revision, pageIndex) {
        const preview = project?.preview;
        const stale = Boolean(preview && preview.revision !== revision);
        const image = !stale && preview?.images.find((item) => item.page === pageIndex + 1);
        return {
          stale,
          imageUrl: image && project && preview ? previewImageUrl(sessionId, project.key, image.page, revision, preview.fingerprint, preview.generatedAt) : null
        };
      }

      // client/panel.tsx
      var import_jsx_runtime12 = require("react/jsx-runtime");
      function Title() {
        return /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("span", { className: "ppt-title-label", children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(PptMark, { size: 14, className: "ppt-title-glyph" }),
          "PPT 工作台"
        ] });
      }
      function BlankLoading({ hint }) {
        return /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "ppt-blank", children: /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "ppt-blank-card", children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "ppt-brand", children: [
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(PptMark, { size: 20 }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { children: "PPT 创客" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "ppt-sweep", "aria-hidden": "true" }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("p", { children: hint || "正在打开工作台…" })
        ] }) });
      }
      function BlankError({ error, onRetry }) {
        return /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "ppt-blank", children: /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "ppt-blank-card", children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "ppt-brand", children: [
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(PptMark, { size: 20 }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { children: "PPT 创客" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("p", { children: error }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "ppt-actions-row", children: /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("button", { type: "button", className: "ppt-btn", onClick: onRetry, children: "重试" }) })
        ] }) });
      }
      function BlankEmpty() {
        return /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "ppt-blank", children: /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "ppt-blank-card", children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "ppt-brand", children: [
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(PptMark, { size: 20 }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { children: "PPT 创客" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("p", { children: "还没有打开的演示文稿。" })
        ] }) });
      }
      function StatusBar({ store }) {
        const state = React12.useSyncExternalStore(store.subscribe, store.getSnapshot);
        const toast = state.toast;
        const previewText = state.previewStatus === "rendering" ? "编辑预览 · 成品预览生成中…" : state.previewStatus === "error" ? `成品预览生成失败：${state.previewError}` : state.previewStatus === "ready" ? "成品预览就绪" : "编辑预览";
        const text = state.saving ? "正在保存…" : toast ? toast.text : previewText;
        const kind = !state.saving && toast?.kind === "error" ? "error" : "info";
        const file = !state.saving && toast?.kind !== "error" ? toast?.file : void 0;
        return /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "ppt-statusbar", "data-kind": kind, role: "status", "aria-live": "polite", children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "ppt-statusbar-text", children: text }),
          state.previewStatus === "error" && !state.saving && !state.draft && /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
            "button",
            {
              type: "button",
              className: "ppt-btn ppt-btn-mode",
              onClick: () => store.actions.retryPreview(),
              children: "重试成品预览"
            }
          ),
          file && state.activeKey ? /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(ExportOpenMenu, { file, sessionId: state.sessionId, sessionKey: state.activeKey }) : null
        ] });
      }
      function ExportOpenMenu({
        file,
        sessionId,
        sessionKey
      }) {
        const [open, setOpen] = React12.useState(false);
        const [apps, setApps] = React12.useState(null);
        const [busy, setBusy] = React12.useState(false);
        const [error, setError] = React12.useState(null);
        const rootRef = React12.useRef(null);
        const queriedFor = React12.useRef(null);
        const load = React12.useCallback(() => {
          queriedFor.current = file;
          setError(null);
          api.exportOpenMenu(sessionId, sessionKey, file).then((res) => setApps(res.applications)).catch((err) => setError(err.message));
        }, [sessionId, sessionKey, file]);
        React12.useEffect(() => {
          if (!open || apps !== null) return;
          if (queriedFor.current === file) return;
          load();
        }, [open, apps, file, load]);
        React12.useEffect(() => {
          if (!open) return;
          const onDown = (e) => {
            if (rootRef.current && e.target instanceof Node && !rootRef.current.contains(e.target)) setOpen(false);
          };
          const onKey = (e) => {
            if (e.key === "Escape") setOpen(false);
          };
          document.addEventListener("mousedown", onDown);
          document.addEventListener("keydown", onKey);
          return () => {
            document.removeEventListener("mousedown", onDown);
            document.removeEventListener("keydown", onKey);
          };
        }, [open]);
        const fire = async (opts) => {
          if (busy) return;
          setBusy(true);
          setError(null);
          try {
            await api.exportOpen(sessionId, sessionKey, file, opts);
            setOpen(false);
          } catch (err) {
            setError(err.message);
          } finally {
            setBusy(false);
          }
        };
        const fallback = apps !== null && apps.length === 0 && !error;
        return /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("span", { className: "ppt-openwith", ref: rootRef, children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
            "button",
            {
              type: "button",
              className: "ppt-openwith-btn",
              disabled: busy,
              onClick: () => fallback ? void fire({ action: "reveal" }) : setOpen((v) => !v),
              title: fallback ? "没有关联应用，点击在文件夹中显示" : "选择用哪个应用打开导出的 .pptx",
              children: fallback ? "显示文件位置" : /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)(import_jsx_runtime12.Fragment, { children: [
                "打开 ",
                open ? "▴" : "▾"
              ] })
            }
          ),
          open ? /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "ppt-openwith-menu", role: "menu", children: [
            error ? /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "ppt-openwith-note", children: [
              error,
              /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("button", { type: "button", className: "ppt-btn ppt-btn-mode", disabled: busy, onClick: () => load(), children: "重试" })
            ] }) : null,
            !error && apps === null ? /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "ppt-openwith-note", children: "正在读取关联应用…" }) : null,
            !error && apps ? apps.map((app) => /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)(
              "button",
              {
                type: "button",
                role: "menuitem",
                className: "ppt-openwith-item",
                disabled: busy,
                onClick: () => void fire({ application: app.id }),
                children: [
                  app.icon ? /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("img", { className: "ppt-openwith-icon", src: app.icon, alt: "" }) : /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "ppt-openwith-icon" }),
                  /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("span", { className: "ppt-openwith-name", children: [
                    app.name,
                    app.default ? /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("em", { className: "ppt-openwith-default", children: "（默认）" }) : null
                  ] })
                ]
              },
              app.id
            )) : null,
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "ppt-openwith-sep" }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)(
              "button",
              {
                type: "button",
                role: "menuitem",
                className: "ppt-openwith-item",
                disabled: busy,
                onClick: () => void fire({ action: "reveal" }),
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "ppt-openwith-icon", children: /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(FolderGlyph, { size: 16 }) }),
                  /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "ppt-openwith-name", children: "显示文件位置" })
                ]
              }
            )
          ] }) : null
        ] });
      }
      function SkeletonPanel({ store, autoPreview = true }) {
        const state = React12.useSyncExternalStore(store.subscribe, store.getSnapshot);
        const root = React12.useRef(null);
        React12.useEffect(() => {
          if (state.status !== "ready" || !state.activeKey || !state.deck) return;
          const key = state.activeKey;
          let busy = false;
          let acknowledged = false;
          let intersecting = false;
          const beat = async () => {
            const node = root.current;
            if (busy || !intersecting || !node?.isConnected || document.visibilityState !== "visible") return;
            const rect = node.getBoundingClientRect();
            if (!rect.width || !rect.height || rect.right <= 0 || rect.bottom <= 0 || rect.left >= window.innerWidth || rect.top >= window.innerHeight || !node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return;
            busy = true;
            try {
              await api.tabOpened(state.sessionId, key, acknowledged ? void 0 : state.openRequestId);
              acknowledged = true;
            } catch (err) {
              console.warn("[dsh-ppt-maker] 面板心跳失败：", err);
            } finally {
              busy = false;
            }
          };
          const observer = new IntersectionObserver(([entry]) => {
            intersecting = Boolean(entry?.isIntersecting && entry.intersectionRatio > 0);
            if (intersecting) void beat();
          });
          if (root.current) observer.observe(root.current);
          const timer = setInterval(() => void beat(), 3e3);
          return () => {
            observer.disconnect();
            clearInterval(timer);
          };
        }, [state.sessionId, state.activeKey, state.openRequestId, state.status, Boolean(state.deck)]);
        React12.useEffect(() => {
          store.actions.setPreviewEnabled(autoPreview);
          void store.actions.init();
          return () => store.actions.setPreviewEnabled(false);
        }, [store, autoPreview]);
        const [leftOpen, setLeftOpen] = React12.useState(true);
        const [historyOpen, setHistoryOpen] = React12.useState(false);
        const selectedId = state.selection?.ids[0];
        const [dismissedSelection, dismissSelection] = React12.useState(null);
        const activeProject = state.projects.find((project) => project.key === state.activeKey) ?? null;
        const manifestRevision = state.externalChange?.revision ?? state.conflict?.revision ?? state.lastSeenRevision;
        const preview = previewViewOf(state.sessionId, activeProject, manifestRevision, state.currentPage);
        return /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "ppt-root", ref: root, children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
            Toolbar,
            {
              store,
              historyOpen,
              onShowHistory: () => setHistoryOpen((v) => !v),
              previewStale: preview.stale
            }
          ),
          state.status === "loading" && /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(BlankLoading, { hint: state.loadingHint }),
          state.status === "error" && /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(BlankError, { error: state.error || "面板载入失败", onRetry: () => void store.actions.init() }),
          state.status === "empty" && /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(BlankEmpty, {}),
          state.status === "ready" && !state.activeKey && /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(ProjectList, { store }),
          state.status === "ready" && state.activeKey && /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "ppt-workbench", children: [
            leftOpen ? /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "ppt-rail ppt-rail-left", children: /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
              ThumbStrip,
              {
                store,
                headerAction: /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
                  "button",
                  {
                    type: "button",
                    className: "ppt-rail-collapse",
                    onClick: () => setLeftOpen(false),
                    title: "收起页列表",
                    "aria-label": "收起页列表",
                    children: "‹"
                  }
                )
              }
            ) }) : /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
              "button",
              {
                type: "button",
                className: "ppt-rail-handle ppt-rail-handle-left",
                onClick: () => setLeftOpen(true),
                title: "展开页列表",
                "aria-label": "展开页列表",
                children: /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "ppt-rail-handle-glyph", children: "›" })
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
              Stage,
              {
                store,
                previewUrl: state.draft || state.saving || state.conflict || state.externalChange ? null : preview.imageUrl
              },
              `${state.activeKey}:${state.deckPages[state.currentPage]}`
            ),
            selectedId && state.selection !== dismissedSelection ? /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "ppt-rail ppt-rail-right", children: /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Inspector, { store, onCollapse: () => dismissSelection(state.selection) }) }) : null,
            historyOpen ? /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(HistoryDrawer, { store, onClose: () => setHistoryOpen(false) }) : null
          ] }),
          state.status === "ready" ? /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(StatusBar, { store }) : null
        ] });
      }

      // client/store.ts
      function initialState(sessionId) {
        return {
          status: "loading",
          error: null,
          loadingHint: null,
          sessionId,
          projects: [],
          activeKey: null,
          manifest: null,
          deck: null,
          deckPages: [],
          currentPageData: null,
          currentPageRevision: -1,
          lastSeenRevision: -1,
          historyCursor: null,
          pagesAst: {},
          currentPage: 0,
          selection: null,
          draft: null,
          canUndo: false,
          canRedo: false,
          saving: false,
          conflict: null,
          externalChange: null,
          toast: null,
          previewStatus: "editing",
          previewError: null,
          contentGeneration: 0
        };
      }
      function createPptStore(sessionId) {
        let state = initialState(sessionId);
        const listeners = /* @__PURE__ */ new Set();
        const invalidPreview = /* @__PURE__ */ new Map();
        const previewStamp = (p) => `${p.fingerprint}:${p.generatedAt}`;
        let disposed = false;
        let previewEnabled = true;
        let projectRequest = 0;
        let switchingProject = false;
        let lastFingerprint;
        let previewTimer = null;
        let pendingPreview = null;
        let renderingPreview = null;
        const failedPreviews = /* @__PURE__ */ new Map();
        let pageRequest = 0;
        let toastSeq = 0;
        const toastTimers = /* @__PURE__ */ new Set();
        const STAGE_DEBOUNCE_MS = 400;
        const STRUCTURAL_OPS = /* @__PURE__ */ new Set([
          "add_page",
          "remove_page",
          "page_add",
          "page_delete",
          "move_page",
          "page_duplicate"
        ]);
        let stageTimer = null;
        let flushPending = false;
        const astInflight = /* @__PURE__ */ new Set();
        const SESSION_RACE_BUDGET_MS = 15e3;
        const SESSION_RACE_RETRY_MS = 800;
        let sessionRaceSince = -1;
        let sessionRaceTimer = null;
        function scheduleFlush() {
          if (stageTimer) clearTimeout(stageTimer);
          stageTimer = setTimeout(() => {
            stageTimer = null;
            void flush();
          }, STAGE_DEBOUNCE_MS);
        }
        async function flushNow() {
          if (stageTimer) {
            clearTimeout(stageTimer);
            stageTimer = null;
          }
          return flush();
        }
        const emit = () => {
          for (const fn of listeners) fn();
        };
        const patch = (next) => {
          let changed = false;
          for (const key of Object.keys(next)) {
            if (!Object.is(state[key], next[key])) {
              changed = true;
              break;
            }
          }
          if (!changed) return;
          state = { ...state, ...next };
          reconcilePreview();
          emit();
        };
        function previewTarget() {
          if (disposed || !previewEnabled || switchingProject || state.status !== "ready" || !state.activeKey || state.draft || state.saving || state.conflict || state.externalChange || !state.deckPages[state.currentPage]) return null;
          const { activeKey: key, currentPage: page, lastSeenRevision: revision, contentGeneration: generation } = state;
          return { key, page, revision, generation, id: JSON.stringify([key, page, revision, generation]) };
        }
        function cancelPreview() {
          if (previewTimer) clearTimeout(previewTimer);
          previewTimer = null;
          pendingPreview = null;
          renderingPreview?.controller.abort();
        }
        function invalidateContent() {
          const key = state.activeKey;
          const preview = state.projects.find((p) => p.key === key)?.preview;
          if (key && preview) invalidPreview.set(key, previewStamp(preview));
          failedPreviews.clear();
          state = {
            ...state,
            contentGeneration: state.contentGeneration + 1,
            projects: state.projects.map((p) => p.key === key ? { ...p, preview: null } : p)
          };
        }
        function reconcilePreview() {
          const target = previewTarget();
          const project = state.projects.find((p) => p.key === state.activeKey);
          const ready = target && previewViewOf(state.sessionId, project, target.revision, target.page).imageUrl;
          const error = target && failedPreviews.get(target.id);
          const desired = target && !ready && !error ? target : null;
          if (pendingPreview?.id !== desired?.id) {
            if (previewTimer) clearTimeout(previewTimer);
            previewTimer = null;
            pendingPreview = desired;
            if (desired && renderingPreview?.target.id !== desired.id) {
              previewTimer = setTimeout(() => {
                previewTimer = null;
                void runPreview();
              }, 600);
            }
          }
          state = { ...state, previewStatus: !target ? "editing" : error ? "error" : ready ? "ready" : renderingPreview?.target.id === target.id ? "rendering" : "waiting", previewError: error || null };
        }
        async function runPreview() {
          if (renderingPreview || !pendingPreview || previewTimer) return;
          const target = pendingPreview;
          if (previewTarget()?.id !== target.id) return;
          const controller = new AbortController();
          const request = { target, controller };
          renderingPreview = request;
          state = { ...state, previewStatus: "rendering", previewError: null };
          emit();
          try {
            const result = await api.renderPreview(state.sessionId, target.key, target.page + 1, target.revision, controller.signal);
            if (controller.signal.aborted || previewTarget()?.id !== target.id) return;
            if (result.revision !== target.revision || result.preview.revision !== target.revision || lastFingerprint && result.preview.fingerprint !== lastFingerprint || !result.preview.images.some((image) => image.page === target.page + 1)) throw new Error("成品预览与当前页版本不一致");
            lastFingerprint = result.preview.fingerprint;
            patch({ projects: state.projects.map((p) => p.key === target.key ? { ...p, preview: result.preview } : p) });
          } catch (error) {
            if (controller.signal.aborted || previewTarget()?.id !== target.id) return;
            failedPreviews.set(target.id, error.message || "成品预览生成失败");
          } finally {
            if (renderingPreview === request) renderingPreview = null;
            reconcilePreview();
            emit();
            if (pendingPreview && !previewTimer) void runPreview();
          }
        }
        const toast = (text, kind = "info", opts) => {
          if (disposed) return;
          toastSeq += 1;
          const id = toastSeq;
          patch({ toast: { id, text, kind, file: opts?.file } });
          const timer = setTimeout(
            () => {
              toastTimers.delete(timer);
              if (state.toast && state.toast.id === id) patch({ toast: null });
            },
            opts?.lingerMs ?? (kind === "error" ? 5e3 : 2600)
          );
          toastTimers.add(timer);
        };
        async function switchProject(key, options = {}) {
          if (!key) return true;
          const reload = key === state.activeKey;
          if (reload && !options.force) return true;
          const request = ++projectRequest;
          switchingProject = true;
          cancelPreview();
          state = { ...state, contentGeneration: state.contentGeneration + 1 };
          try {
            const res = await api.project(state.sessionId, key);
            if (disposed || request !== projectRequest) return false;
            switchingProject = false;
            lastFingerprint = void 0;
            patch({
              status: "ready",
              activeKey: key,
              projects: state.projects.some((p) => p.key === key) ? state.projects : [...state.projects, { key, dir: res.dir, preview: null }],
              manifest: res.manifest,
              historyCursor: res.manifest.historyCursor,
              deck: res.deck,
              deckPages: Array.isArray(res.deck?.pages) ? res.deck.pages : [],
              currentPageData: null,
              currentPageRevision: -1,
              lastSeenRevision: res.revision,
              currentPage: reload ? Math.max(0, Math.min(state.currentPage, (Array.isArray(res.deck?.pages) ? res.deck.pages.length : 1) - 1)) : 0,
              selection: null,
              draft: null,
              conflict: null,
              externalChange: null,
              pagesAst: {}
            });
            return true;
          } catch (error) {
            if (disposed || request !== projectRequest) return false;
            switchingProject = false;
            const message = `打开工程失败：${error.message}`;
            patch({ status: "error", error: message });
            toast(message, "error");
            return false;
          }
        }
        async function applyPoll(st, generation = state.contentGeneration) {
          if (disposed || switchingProject || generation !== state.contentGeneration) return;
          const projects = Array.isArray(st.projects) ? st.projects : [];
          const nextKey = st.activeKey ?? null;
          const nextRevision = nextKey && st.manifest ? st.manifest.revision : -1;
          if (state.saving || nextKey === state.activeKey && nextRevision < state.lastSeenRevision) return;
          const patchBase = {
            // 不保留 error：applyPoll 只在 /state 成功时被调用（失败走 init/轮询的 catch，根本到不了这里），
            // 一次成功的轮询就是「宿主恢复」的信号——重启竞态里 init 撞 400 后，这里负责把人救回面板，
            // 否则错误屏会一直挂到用户手动点「重试」。
            status: projects.length || nextKey ? "ready" : "empty",
            error: null,
            projects: projects.map((p) => {
              const preview = p.preview;
              if (preview && (invalidPreview.get(p.key) === previewStamp(preview) || p.key === nextKey && st.manifest?.fingerprint && preview.fingerprint !== st.manifest.fingerprint)) return { ...p, preview: null };
              const local = state.projects.find((item) => item.key === p.key)?.preview;
              if (!preview && local && p.key === nextKey && local.fingerprint === st.manifest?.fingerprint && local.revision === nextRevision) return { ...p, preview: local };
              return p;
            }),
            openRequestId: st.openRequests?.find((r) => r.key === nextKey && !(state.activeKey !== nextKey && (state.draft || state.conflict)))?.requestId,
            // canUndo/canRedo 由宿主 /state 的 manifest 轮廓给出（activeKey 工程才有意义）。
            canUndo: Boolean(st.manifest?.canUndo),
            canRedo: Boolean(st.manifest?.canRedo)
          };
          if (nextKey !== null && st.manifestError) {
            patch({ ...patchBase, status: "error", error: `工程读取失败：${st.manifestError}` });
            return;
          }
          if (nextKey === null) {
            if (state.activeKey) {
              patch({ ...patchBase, externalChange: { revision: state.lastSeenRevision } });
              return;
            }
            patch(patchBase);
            return;
          }
          const switched = state.activeKey !== nextKey;
          if (switched) {
            if (state.activeKey && (state.draft || state.conflict)) {
              patch({ ...patchBase, externalChange: { revision: nextRevision } });
              return;
            }
            if (!await switchProject(nextKey)) return;
            lastFingerprint = st.manifest?.fingerprint;
            patch(patchBase);
            return;
          }
          const fingerprint = st.manifest?.fingerprint;
          const contentChanged = Boolean(fingerprint && lastFingerprint && fingerprint !== lastFingerprint);
          if (nextRevision > state.lastSeenRevision || contentChanged) {
            if (state.draft || state.conflict) {
              patch({ ...patchBase, externalChange: { revision: nextRevision } });
              return;
            }
            invalidateContent();
            lastFingerprint = fingerprint;
            patch({
              ...patchBase,
              lastSeenRevision: nextRevision,
              historyCursor: st.manifest.historyCursor,
              currentPageData: null,
              currentPageRevision: -1,
              pagesAst: {}
            });
            void actions.ensurePageLoaded();
            void actions.syncProjectPages();
            return;
          }
          if (!state.draft && !state.saving && fingerprint) lastFingerprint = fingerprint;
          patch({ ...patchBase, ...st.manifest && !state.externalChange && !state.conflict ? { historyCursor: st.manifest.historyCursor } : {} });
        }
        async function flush() {
          if (!state.activeKey || !state.draft || !state.draft.ops.length) return false;
          if (state.conflict) return false;
          if (state.externalChange) return false;
          if (state.saving) {
            flushPending = true;
            return false;
          }
          const key = state.activeKey;
          const base = state.draft.baseRevision;
          const ops = state.draft.ops;
          const sent = ops.length;
          patch({ saving: true });
          try {
            const res = await api.edit(state.sessionId, key, base, ops);
            const morePending = flushPending;
            flushPending = false;
            if (state.activeKey !== key) {
              patch({ saving: false });
              return false;
            }
            const preview = state.projects.find((p) => p.key === key)?.preview;
            invalidateContent();
            lastFingerprint = void 0;
            const rest = state.draft && state.draft.ops.length > sent ? state.draft.ops.slice(sent) : [];
            patch({
              saving: false,
              projects: preview ? state.projects.map((p) => p.key === key ? { ...p, preview: null } : p) : state.projects,
              lastSeenRevision: res.revision,
              historyCursor: res.historyCursor,
              // 残余（在飞期间新 stage 的 op）换到新基线继续挂着；没有残余才清空草稿。
              draft: rest.length ? { baseRevision: res.revision, ops: rest } : null,
              conflict: null,
              externalChange: null
            });
            const warnings = res.warnings ?? [];
            if (warnings.length) {
              toast(
                warnings.length > 1 ? `已保存，但有 ${warnings.length} 条提示，首条：${warnings[0]}` : `已保存，但有提示：${warnings[0]}`,
                "info"
              );
            }
            const structural = ops.some(
              (op) => op && typeof op === "object" && STRUCTURAL_OPS.has(String(op.op ?? ""))
            );
            if (structural) {
              patch({ currentPageData: null, currentPageRevision: -1, pagesAst: {} });
              void actions.ensurePageLoaded(true);
            } else {
              void actions.ensurePageLoaded(true);
              void actions.ensurePageAst(state.currentPage, true);
              void actions.ensureAllPages();
            }
            void actions.syncProjectPages();
            if (morePending && rest.length) {
              if (disposed) void flush();
              else scheduleFlush();
            }
            return true;
          } catch (error) {
            flushPending = false;
            if (error instanceof ConflictError) {
              patch({ saving: false, conflict: { revision: error.revision } });
              return false;
            }
            patch({ saving: false });
            toast(`保存失败：${error.message}`, "error");
            return false;
          }
        }
        async function refreshState() {
          const generation = state.contentGeneration;
          try {
            const st = await api.state(state.sessionId);
            await applyPoll(st, generation);
          } catch {
          }
        }
        async function reloadActive() {
          const key = state.activeKey;
          if (!key) return;
          if (!await switchProject(key, { force: true })) return;
          void actions.ensurePageLoaded(true);
          void actions.syncProjectPages();
        }
        const actions = {
          /**
           * 让正在 edit 的动作之前来一次：把 draft 刷成已提交（undo/redo 之前一笔 op 得先进 .history，
           * 不然 .history 看到的是「draft 不在历史里」时的旧游标；操作然后就会变成把还没提交的东西撤回）。
           */
          async applyDraft() {
            if (stageTimer) {
              clearTimeout(stageTimer);
              stageTimer = null;
            }
            if (!state.draft) return true;
            return flush();
          },
          /** 面板挂载时初始化：拉一次 /state，把 projects 与 active 排进 store。 */
          async init() {
            if (disposed) return;
            try {
              patch({ status: "loading", error: null, loadingHint: null });
              const st = await api.state(state.sessionId);
              sessionRaceSince = -1;
              await applyPoll(st);
            } catch (error) {
              if (disposed) return;
              const message = error.message;
              if (message.includes("无法解析会话工作目录")) {
                const now = Date.now();
                if (sessionRaceSince < 0) sessionRaceSince = now;
                if (now - sessionRaceSince <= SESSION_RACE_BUDGET_MS) {
                  const waited = now - sessionRaceSince;
                  patch({
                    status: "loading",
                    error: null,
                    loadingHint: waited >= 3e3 ? "宿主正在就绪，请稍候…" : null
                  });
                  if (sessionRaceTimer) clearTimeout(sessionRaceTimer);
                  sessionRaceTimer = setTimeout(() => {
                    sessionRaceTimer = null;
                    void actions.init();
                  }, SESSION_RACE_RETRY_MS);
                  return;
                }
              }
              patch({ status: "error", error: message, loadingHint: null });
            }
          },
          /** 轮询入口（index.tsx 的定时器调它）。 */
          applyPoll,
          /**
           * Inspector 换图按钮：POST /media/upload（宿主给文件名与白名单），response 的 src 拿来
           * 发 update_element set src（op 入队 = 同一杆）。
           */
          async uploadMedia(payload) {
            if (!state.activeKey) throw new Error("还没有打开工程");
            return api.uploadMedia(state.sessionId, state.activeKey, payload);
          },
          /** Stage 元素翻索引：updateElement(id,patch) 的便捷版，直接 stage。 */
          async updateElement(elementId, patch2) {
            if (!state.activeKey) return false;
            const page = state.currentPage;
            if (page < 0) return false;
            const pagePath = state.deckPages[page];
            if (!pagePath) return false;
            return actions.stage({ op: "update_element", page: pagePath, elementId, patch: patch2 });
          },
          /** ThumbStrip 拖拽页序 → move_page op。 */
          async movePage(pagePath, toIndex) {
            return actions.stage({ op: "move_page", page: pagePath, toIndex });
          },
          /** ThumbStrip 复制按钮 → page_duplicate op。 */
          async duplicatePage(pagePath) {
            return actions.stage({ op: "page_duplicate", page: pagePath });
          },
          /** ThumbStrip 删除按钮 → remove_page op。 */
          async removePage(pagePath) {
            return actions.stage({ op: "remove_page", page: pagePath });
          },
          /** ThumbStrip 顶上的 「+ 新页」 → add_page op。 */
          async addPage() {
            return actions.stage({ op: "add_page", content: { elements: [] } });
          },
          /** 「最近仓库」点一条项目：等保存 flush 了再切，免得丢 op。 */
          async openProject(key) {
            if (!key || key === state.activeKey) return;
            if (state.draft || state.conflict) {
              toast("先处理上方的冲突/外部修改，再切工程", "error");
              return;
            }
            await switchProject(key);
          },
          /**
           * ThumbStrip 的点选走这里：翻页不动磁盘、也不动 revision，
           * 只更新屏上的 currentPage（草稿是 per 工程、不是 per 页，不用清）。
           * 顺带把页缓存打上过期标记——面板想看就得重新拉（翻页 → GET /page）。
           */
          setPage(page) {
            if (page === state.currentPage) return;
            const cached = state.pagesAst[page];
            const valid = cached?.revision === state.lastSeenRevision;
            patch({
              currentPage: page,
              selection: null,
              currentPageData: valid ? cached.page : null,
              currentPageRevision: valid ? cached.revision : -1
            });
            void actions.ensurePageLoaded();
          },
          /**
           * Stage/ElementOverlay/TextEditor 都需要页上的元素清单：
           * 走这里拉（已经有就复用，revision 过了就重拉）。
           * `force`：保存成功后按服务器页面重新加载。
           */
          async ensurePageLoaded(force = false) {
            if (!state.activeKey) return;
            const page = state.currentPage;
            if (page < 0 || page >= state.deckPages.length) {
              patch({ currentPageData: null, currentPageRevision: -1 });
              return;
            }
            if (!force && state.currentPageData !== null && state.currentPageRevision === state.lastSeenRevision) return;
            const key = state.activeKey;
            const path = state.deckPages[page];
            const request = ++pageRequest;
            const generation = state.contentGeneration;
            const current = () => !disposed && generation === state.contentGeneration && request === pageRequest && state.currentPage === page && state.activeKey === key && state.deckPages[page] === path;
            try {
              const res = await api.page(state.sessionId, key, path);
              if (!current() || res.revision < state.lastSeenRevision) return;
              patch({ currentPageData: res.page, currentPageRevision: res.revision });
            } catch (error) {
              if (!current()) return;
              patch({ currentPageData: null, currentPageRevision: -1 });
              toast(`第 ${page + 1} 页载入失败：${error.message}`, "error");
            }
          },
          /** 空数组表示编辑画布上的空白。 */
          setSelection(ids) {
            patch({ selection: { page: state.currentPage, ids } });
          },
          exitCanvasEdit() {
            patch({ selection: null });
          },
          /** 工作台的媒体地址由活动工程的宿主路由提供。 */
          mediaUrl(src) {
            const key = state.activeKey;
            return key ? canvasMediaUrl(src, (path) => api.mediaUrl(state.sessionId, key, path)) : "";
          },
          /**
           * 拉某一页的 AST 进 pagesAst 缓存（ThumbStrip 的 DOM 缩略图按页渲染用）。
           * 已有缓存且 revision 未变则复用；失败静默（缩略图退化为占位）。
           * 竞态守卫：捕获请求时的 activeKey，响应回来比对——切了工程就把旧响应丢掉。
           * 并发守卫：同一页同时被滚动与选中触发时只发一次（in-flight 集合，force 与普通请求分开记）。
           */
          async ensurePageAst(pageIndex, force = false) {
            if (!state.activeKey) return;
            if (pageIndex < 0 || pageIndex >= state.deckPages.length) return;
            const hit = state.pagesAst[pageIndex];
            if (!force && hit && hit.revision === state.lastSeenRevision) return;
            const key = state.activeKey;
            const path = state.deckPages[pageIndex];
            const generation = state.contentGeneration;
            const inflightKey = `${force ? "force" : "auto"}:${key}#${pageIndex}:${generation}`;
            if (astInflight.has(inflightKey)) return;
            astInflight.add(inflightKey);
            try {
              const res = await api.page(state.sessionId, key, path);
              if (disposed || state.activeKey !== key || state.contentGeneration !== generation || state.deckPages[pageIndex] !== path) return;
              patch({
                pagesAst: { ...state.pagesAst, [pageIndex]: { page: res.page, revision: res.revision } }
              });
            } catch {
            } finally {
              astInflight.delete(inflightKey);
            }
          },
          /** 并行拉齐所有页 AST（打开工程 / revision 变化后，ThumbStrip 一次性渲染整列）。 */
          async ensureAllPages(force = false) {
            if (!state.activeKey) return;
            await Promise.all(state.deckPages.map((_, i) => actions.ensurePageAst(i, force)));
          },
          /**
           * 重拉 /project 同步页清单：add/remove/move_page 之后 deck.pages 会变。
           * 只刷新 deck/deckPages——lastSeenRevision 的权威是 /edit 响应（flush 已推进），
           * 这里不覆盖（否则一个迟到的旧 project 响应会把 revision 拽回去）。
           * 失败静默：轮询只在 revision 前进的分支里顺带调用本函数，所以这里失败就是静默丢一次，
           * 要等下一次有人写盘（或下一次 save 成功）才会再拉。
           */
          async syncProjectPages() {
            const key = state.activeKey;
            if (!key || disposed) return;
            const generation = state.contentGeneration;
            try {
              const res = await api.project(state.sessionId, key);
              if (disposed || state.activeKey !== key || state.contentGeneration !== generation) return;
              patch({
                deck: res.deck,
                deckPages: Array.isArray(res.deck?.pages) ? res.deck.pages : []
              });
            } catch {
            }
          },
          /**
           * 累积一杆 op（TextEditor 提交、ThumbStrip 页操作都走这里）：
           * 只是先记入草稿 + 亮「save」，不立即 flush。草稿落地有三条路：
           * ①防抖窗口到期（scheduleFlush，见 STAGE_DEBOUNCE_MS）；②撤销/重做/导出前
           * 主动调 applyDraft；③面板卸载时 dispose 里的 flushNow 兜底。
           */
          async stage(op) {
            if (!state.activeKey) {
              toast("还没有打开工程", "error");
              return false;
            }
            if (state.conflict) {
              toast("先处理上方的冲突再改", "error");
              return false;
            }
            invalidateContent();
            patch(
              state.draft ? { draft: { ...state.draft, ops: [...state.draft.ops, op] } } : { draft: { baseRevision: state.lastSeenRevision, ops: [op] } }
            );
            scheduleFlush();
            return true;
          },
          /** 「撤回」：先刷 draft（撤回只追加，不清空），再调 POST /undo。 */
          async undo() {
            if (!state.activeKey) return;
            if (!await actions.applyDraft()) return;
            if (!state.canUndo) return;
            const key = state.activeKey;
            try {
              const res = await api.undo(state.sessionId, key, state.lastSeenRevision);
              if (disposed || state.activeKey !== key) return;
              invalidateContent();
              lastFingerprint = void 0;
              patch({
                lastSeenRevision: res.revision,
                historyCursor: res.historyCursor,
                conflict: null,
                externalChange: null,
                currentPageData: null,
                currentPageRevision: -1,
                pagesAst: {},
                // 乐观更新按钮态：undo 成功后游标下降，前方必有快照可重做
                canUndo: false,
                canRedo: true
              });
              void actions.ensurePageLoaded();
              void actions.syncProjectPages();
              void refreshState();
              toast("已撤销", "info");
            } catch (error) {
              if (error instanceof ConflictError) {
                patch({ conflict: { revision: error.revision } });
                return;
              }
              toast(`撤销失败：${error.message}`, "error");
            }
          },
          async redo() {
            if (!state.activeKey) return;
            if (!await actions.applyDraft()) return;
            if (!state.canRedo) return;
            const key = state.activeKey;
            try {
              const res = await api.redo(state.sessionId, key, state.lastSeenRevision);
              if (disposed || state.activeKey !== key) return;
              invalidateContent();
              lastFingerprint = void 0;
              patch({
                lastSeenRevision: res.revision,
                historyCursor: res.historyCursor,
                conflict: null,
                externalChange: null,
                currentPageData: null,
                currentPageRevision: -1,
                pagesAst: {},
                // redo 成功后游标必 > 0；是否还能继续重做以宿主 /state 为准，立即拉一次校准按钮态
                canUndo: true,
                canRedo: false
              });
              void actions.ensurePageLoaded();
              void actions.syncProjectPages();
              void refreshState();
              toast("已重做", "info");
            } catch (error) {
              if (error instanceof ConflictError) {
                patch({ conflict: { revision: error.revision } });
                return;
              }
              toast(`重做失败：${error.message}`, "error");
            }
          },
          /**
           * 「恢复到历史版本」：与 undo/redo 同为游标移动，只是目标显式（版本历史抽屉用）。
           * baseRevision 取 lastSeenRevision——和编辑同一条修订基线；409 时亮冲突横幅。
           */
          async restoreRevision(revision) {
            if (!state.activeKey) return false;
            if (!await actions.applyDraft()) return false;
            const key = state.activeKey;
            try {
              const res = await api.restoreHistory(state.sessionId, key, revision, state.lastSeenRevision);
              if (disposed || state.activeKey !== key) return false;
              invalidateContent();
              lastFingerprint = void 0;
              patch({
                lastSeenRevision: res.revision,
                historyCursor: res.historyCursor,
                conflict: null,
                externalChange: null,
                currentPageData: null,
                currentPageRevision: -1,
                pagesAst: {},
                selection: null,
                canUndo: revision > 0,
                canRedo: true
              });
              void actions.ensurePageLoaded();
              void actions.syncProjectPages();
              void refreshState();
              toast(`已恢复到第 ${res.historyCursor} 版`, "info");
              return true;
            } catch (error) {
              if (error instanceof ConflictError) {
                patch({ conflict: { revision: error.revision } });
              }
              toast(`恢复失败：${error.message}`, "error");
              return false;
            }
          },
          /**
           * 「导出 .pptx」：宿主把 pptx 落到工程目录 `export/` 下，回相对路径 + 字节数。
           * 不走浏览器下载——桌面外壳的下载没有可回读的落点，磁盘上的文件才是确定的结果，
           * 所以这里只报告落点（store 不碰 DOM）。
           */
          async exportDeck() {
            if (!state.activeKey) return null;
            try {
              const saved = await api.exportPptxToProject(state.sessionId, state.activeKey);
              const kb = Math.max(1, Math.round(saved.bytes / 1024));
              toast(`已导出 ${saved.relativePath || saved.filename}（${kb} KB）`, "info", {
                file: saved.absolutePath || void 0,
                lingerMs: 1e4
              });
              return saved;
            } catch (error) {
              toast(`导出失败：${error.message}`, "error");
              return null;
            }
          },
          /**
           * 「重载」横幅上的确认：用户点头把外部修订拉进来，**丢掉本地 draft**。
           * 只在「外部已修改」横幅上出现——那是它唯一存在的意义。
           */
          async acceptExternal() {
            patch({ externalChange: null, draft: null, conflict: null });
            await reloadActive();
          },
          /** 「冲突」横幅上的「采用服务端版本」：清冲突 + 清草稿，重载磁盘上的样子。 */
          async resolveConflictTheirs() {
            patch({ conflict: null, draft: null });
            await reloadActive();
          },
          /** 面板挂载态只控制成品预览，保留工程与未提交草稿。 */
          setPreviewEnabled(enabled) {
            if (disposed) return;
            previewEnabled = enabled;
            if (!enabled) cancelPreview();
            reconcilePreview();
            emit();
          },
          retryPreview() {
            const target = previewTarget();
            if (!target) return;
            failedPreviews.delete(target.id);
            reconcilePreview();
            emit();
          },
          previewImageFailed(url) {
            const target = previewTarget();
            if (!target) return;
            const project = state.projects.find((p) => p.key === target.key);
            if (url && previewViewOf(state.sessionId, project, target.revision, target.page).imageUrl !== url) return;
            failedPreviews.set(target.id, "成品预览图片载入失败");
            const preview = project?.preview;
            if (preview) invalidPreview.set(target.key, previewStamp(preview));
            patch({ projects: state.projects.map((p) => p.key === target.key ? { ...p, preview: null } : p) });
          },
          flush,
          toast
        };
        return {
          getSnapshot: () => state,
          subscribe: (fn) => {
            listeners.add(fn);
            return () => listeners.delete(fn);
          },
          actions,
          dispose() {
            if (disposed) return;
            disposed = true;
            projectRequest += 1;
            cancelPreview();
            if (state.draft && state.draft.ops.length && !state.conflict) void flushNow();
            for (const timer of toastTimers) clearTimeout(timer);
            toastTimers.clear();
            if (stageTimer) {
              clearTimeout(stageTimer);
              stageTimer = null;
            }
            if (sessionRaceTimer) {
              clearTimeout(sessionRaceTimer);
              sessionRaceTimer = null;
            }
            listeners.clear();
          }
        };
      }

      // client/styles.ts
      var STYLE_TAG_ID = "dsh-ppt-maker/panel.css";
      var CSS = `
      .ppt-root{
        display:flex;flex-direction:column;height:100%;min-height:0;
        color:var(--dsw-alias-label-primary);
        /* 内容区底色对齐宿主面板（浏览器/日程等）的 --dsw-alias-bg-base：
           深色 #151517 / 浅色 #fff，与别的面板内容区同底；标签栏仍由宿主负责。 */
        background:var(--dsw-alias-bg-base);
        font-size:12px;line-height:1.6;
      }
      .ppt-root *{box-sizing:border-box}

      /* ── 顶栏：品牌行与工具按钮 ── */
      .ppt-toolbar{
        display:flex;align-items:center;gap:6px;
        padding:6px 8px;flex:none;border-bottom:1px solid var(--dsw-alias-border-l2);
        /* toolbar 透明继承 root（bg-base），与浏览器面板的地址栏区域同底 */
      }
      .ppt-toolbar .ppt-spacer{flex:1 1 auto}
      /* 工程信息：标题主色加粗，元信息（页数/版次/草稿）弱化、大间隔分隔（对齐 DSH 状态栏风格）。
         空间分配：标题先收缩（ellipsis），元信息保持完整；空间极端不足时 project 整体裁切，
         绝不溢出盖住右侧按钮。 */
      .ppt-toolbar-project{display:inline-flex;align-items:baseline;gap:10px;min-width:0;flex:0 1 auto;overflow:hidden}
      .ppt-toolbar-project strong{font-weight:600;color:var(--dsw-alias-label-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:0 1 auto;min-width:0}
      .ppt-toolbar-meta{color:var(--dsw-alias-label-secondary);white-space:nowrap;flex:none}
      .ppt-preview-stale{color:var(--dsw-alias-label-primary)}

      /* ── 主区（ThumbStrip | Stage | Inspector，左右栏可收缩）───────── */
      .ppt-workbench{display:flex;flex:1 1 auto;min-height:0;position:relative}
      .ppt-thumbs{
        width:96px;flex:none;overflow-y:auto;
        border-right:1px solid var(--dsw-alias-border-l2);
        /* 透明继承 .ppt-root（sidebar-fill），与标签栏同底；分层交给边框线 */
        padding:6px;display:flex;flex-direction:column;gap:6px;
      }
      .ppt-stage{flex:1 1 auto;min-width:0;display:flex;align-items:center;justify-content:center;padding:10px;min-height:0}
      .ppt-final-preview{position:absolute;inset:0;display:block;width:100%;height:100%;pointer-events:none}
      .ppt-inspector{
        width:180px;flex:none;overflow-y:auto;
        border-left:1px solid var(--dsw-alias-border-l2);
        padding:8px;
      }

      /* 左右栏容器（收起时不渲染内部组件，只留边缘把手） */
      .ppt-rail{display:flex;flex:none;min-height:0;position:relative}
      .ppt-rail-left{border-right:1px solid var(--dsw-alias-border-l2)}
      .ppt-rail-right{position:absolute;inset:0 0 0 auto;z-index:2;background:var(--dsw-alias-bg-base);border-left:1px solid var(--dsw-alias-border-l2)}
      .ppt-rail .ppt-thumbs,.ppt-rail .ppt-inspector{border:none}
      /* 栏内收起小按钮（与「新页」同处 .ppt-thumbs-head 一行，flex 居中对齐） */
      .ppt-rail-collapse{
        flex:none;width:16px;height:20px;padding:0;
        border:1px solid var(--dsw-alias-border-l2);background-color:var(--dsw-alias-bg-layer-1);
        color:var(--dsw-alias-label-secondary);cursor:pointer;border-radius:4px;
        font-size:12px;line-height:1;display:flex;align-items:center;justify-content:center;
      }
      /* 同 .ppt-thumb-action：不透明底 + 叠加高亮，别把底换成带 alpha 的色 */
      .ppt-rail-collapse:hover{
        color:var(--dsw-alias-label-primary);
        background-image:linear-gradient(var(--dsw-alias-interactive-bg-hover),var(--dsw-alias-interactive-bg-hover));
        border-color:var(--dsw-alias-border-l1);
      }
      /* 缩略图条头部行：新页按钮占据弹性宽度，收起按钮固定 16px，保持几何分离 */
      .ppt-thumbs-head{display:flex;align-items:center;gap:4px}
      .ppt-thumbs-head>.ppt-btn{flex:1;min-width:0}
      .ppt-rail-right .ppt-inspector{position:relative}
      .ppt-inspector-collapse{position:absolute;top:2px;right:2px;width:18px;height:18px;padding:0;font-size:12px;line-height:1}
      /* 收起后的边缘把手（细条，点击展开）：自身一律透明，与宿主同底。
         button 不写 background 会吃到 UA 的 ButtonFace，满高的灰条在深色下像多出一栏；
         悬停也只给 glyph 一颗小药丸，不铺满整条。
         仅左栏使用——右栏收起即完全消失，不留把手（展开的唯一入口是点选元素）。 */
      .ppt-rail-handle{
        flex:none;width:16px;border:none;padding:0;cursor:pointer;
        background:transparent;
        color:var(--dsw-alias-label-secondary);
        display:flex;align-items:center;justify-content:center;font-size:12px;
        border-right:1px solid var(--dsw-alias-border-l2);
      }
      .ppt-rail-handle-glyph{
        display:flex;align-items:center;justify-content:center;
        width:14px;height:40px;border-radius:7px;
        transition:background-color .15s ease;
      }
      .ppt-rail-handle:hover{color:var(--dsw-alias-label-primary)}
      .ppt-rail-handle:hover .ppt-rail-handle-glyph{background:var(--dsw-alias-interactive-bg-hover)}

      /* ── 空面板 / 载入中 / 错误 三态共用一张卡片 ────────────────── */
      .ppt-blank{
        flex:1 1 auto;display:flex;align-items:center;justify-content:center;
        min-height:0;padding:16px;
      }
      .ppt-blank-card{
        display:flex;flex-direction:column;align-items:center;gap:8px;
        max-width:320px;padding:20px 18px;text-align:center;
      }
      .ppt-brand{display:flex;align-items:center;gap:6px;color:var(--dsw-alias-label-secondary)}
      .ppt-blank p{margin:0;color:var(--dsw-alias-label-secondary)}
      .ppt-actions-row{display:flex;gap:6px;flex-wrap:wrap;justify-content:center;margin-top:4px}

      /* ── 通用按钮 ──────────────────────────────────────────────── */
      .ppt-btn{
        font:inherit;color:var(--dsw-alias-label-secondary);background:transparent;
        border:1px solid transparent;border-radius:6px;padding:2px 7px;cursor:pointer;
        transition:color .15s ease,background-color .15s ease,border-color .15s ease;
        white-space:nowrap;display:inline-flex;align-items:center;gap:4px;
      }
      .ppt-btn:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}
      /* 开关型按钮的「开着」态（如历史抽屉） */
      .ppt-btn-on,.ppt-btn-on:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}
      .ppt-btn:focus-visible{
        outline:none;color:var(--dsw-alias-label-primary);
        border-color:var(--dsw-alias-border-l1);background:var(--dsw-alias-interactive-bg-hover);
      }
      .ppt-btn[disabled]{opacity:.5;cursor:default}
      .ppt-btn[disabled]:hover{color:var(--dsw-alias-label-secondary);background:transparent}
      .ppt-btn-primary{
        color:var(--dsw-alias-label-primary-foreground);
        background:var(--dsw-alias-button-primary-fill);border-color:transparent;
      }
      .ppt-btn-primary:hover{color:var(--dsw-alias-label-primary-foreground);filter:brightness(1.06)}

      /* ── 工程卡片列表（ProjectList）── */
      .ppt-projlist{display:flex;flex-direction:column;width:100%;gap:8px;margin-top:10px}
      .ppt-projrow{
        display:flex;flex-direction:column;gap:2px;align-items:stretch;
        padding:6px 8px;border-radius:7px;cursor:pointer;
        border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);
        color:var(--dsw-alias-label-primary);text-align:left;font:inherit;
        transition:border-color .15s ease,background-color .15s ease,box-shadow .15s ease;
      }
      .ppt-projrow:hover{
        border-color:var(--dsw-alias-border-l1);background:var(--dsw-alias-interactive-bg-hover);
      }
      .ppt-projrow:focus-visible{
        outline:none;border-color:var(--dsw-alias-border-l1);
        box-shadow:0 0 0 2px var(--dsw-alias-interactive-bg-hover);
      }
      .ppt-projrow-title{
        display:flex;align-items:center;gap:6px;min-width:0;
        font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
      }
      .ppt-projrow-meta{
        display:flex;align-items:center;gap:6px;font-size:11px;
        color:var(--dsw-alias-label-secondary);
      }

      /* ── 提示横幅（冲突 / 外部已修改 / 错误）──────────────────── */
      .ppt-banner{
        display:flex;align-items:center;gap:6px;flex:none;
        padding:5px 8px;font-size:11.5px;
        color:var(--dsw-alias-label-secondary);
        border-bottom:1px solid var(--dsw-alias-border-l2);
        background:var(--dsw-alias-bg-layer-2);
      }
      .ppt-banner[data-kind="error"]{color:var(--dsw-alias-label-status-error, var(--dsw-alias-label-primary))}
      .ppt-banner .ppt-btn{padding:1px 6px;font-size:11.5px}

      /* ── 页脚状态条（保存态 / toast 文本）──────────────────────── */
      /* 常驻固定高度：只换文字，不参与「有则出现」的高度变化——
         保存状态位于页脚，编辑时顶栏与画布保持几何稳定。 */
      .ppt-statusbar{
        position:relative;
        display:flex;align-items:center;gap:6px;flex:none;
        height:22px;padding:0 10px;
        font-size:11px;line-height:22px;
        color:var(--dsw-alias-label-secondary);
        border-top:1px solid var(--dsw-alias-border-l2);
        background:var(--dsw-alias-bg-base);
      }
      .ppt-statusbar-text{flex:1 1 auto;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
      .ppt-statusbar[data-kind="error"]{color:var(--dsw-alias-label-status-error, var(--dsw-alias-label-primary))}

      /* ── 导出 toast 的「打开方式」菜单（结构与 DSH 文件菜单同：应用列表 + 固定底部的定位项）── */
      .ppt-openwith{position:relative;flex:none;display:inline-flex}
      .ppt-openwith-btn{
        font:inherit;font-size:11px;line-height:1;padding:1px 6px;
        color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover);
        border:1px solid var(--dsw-alias-border-l2);border-radius:4px;cursor:pointer;
      }
      .ppt-openwith-btn:hover{background:var(--dsw-alias-interactive-bg-active, var(--dsw-alias-interactive-bg-hover))}
      .ppt-openwith-btn:disabled{opacity:.6;cursor:default}
      .ppt-openwith-menu{
        position:absolute;right:0;bottom:calc(100% + 4px);z-index:40;
        min-width:220px;max-height:320px;overflow-y:auto;
        display:flex;flex-direction:column;
        background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-radius:8px;
        box-shadow:0 -4px 16px rgba(0,0,0,0.18);padding:4px;
      }
      .ppt-openwith-item{
        display:flex;align-items:center;gap:8px;padding:5px 8px;
        font:inherit;font-size:11.5px;color:var(--dsw-alias-label-primary);
        background:transparent;border:none;border-radius:5px;cursor:pointer;text-align:left;
      }
      .ppt-openwith-item:hover{background:var(--dsw-alias-interactive-bg-hover)}
      .ppt-openwith-item:disabled{opacity:.6;cursor:default}
      .ppt-openwith-icon{width:16px;height:16px;flex:none;object-fit:contain}
      .ppt-openwith-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .ppt-openwith-default{font-style:normal;color:var(--dsw-alias-label-secondary)}
      .ppt-openwith-sep{height:1px;margin:4px 6px;background:var(--dsw-alias-border-l2)}
      .ppt-openwith-note{padding:5px 8px;font-size:11px;color:var(--dsw-alias-label-secondary)}

      /* ── 载入中扫光（占位面板「正在打开…」用）──────────────────── */
      .ppt-sweep{
        width:120px;height:2px;border-radius:1px;overflow:hidden;
        background:var(--dsw-alias-bg-layer-2);
      }
      .ppt-sweep::before{
        content:'';display:block;height:100%;width:40%;
        background:var(--dsw-alias-interactive-bg-hover);
        animation:ppt-sweep 1.2s ease-in-out infinite;
      }
      @keyframes ppt-sweep{
        0%{transform:translateX(-100%)}
        100%{transform:translateX(300%)}
      }

      /* ── 标签页 chip 的品牌标 ──────────────────────────────────── */
      .ppt-title-label{display:inline-flex;align-items:center;gap:5px}
      .ppt-title-glyph{flex:none}

      /* ── ThumbStrip（页缩略图竖条）────────────────────────────── */
      .ppt-thumblist{display:flex;flex-direction:column;gap:2px}
      .ppt-thumbrow{position:relative;display:flex;flex-direction:column;gap:0}
      .ppt-thumbrow-on .ppt-thumb{border-color:var(--dsw-alias-border-l1);box-shadow:var(--dsw-shadow-lv1)}
      .ppt-thumbrow-dragging{opacity:.4}
      .ppt-thumb{
        display:block;width:100%;padding:0;border:1px solid var(--dsw-alias-border-l2);
        border-radius:4px;overflow:hidden;background:var(--dsw-alias-bg-layer-1);
        cursor:pointer;transition:border-color .15s ease,box-shadow .15s ease;position:relative;
        aspect-ratio:16/9;
      }
      .ppt-thumb:focus-visible{outline:none;border-color:var(--dsw-alias-border-l1);box-shadow:0 0 0 2px var(--dsw-alias-interactive-bg-hover)}
      .ppt-thumb-preview-placeholder{
        width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;
        color:var(--dsw-alias-label-secondary);font-size:10px;
      }
      .ppt-thumb-skeleton{position:absolute;inset:0;animation:ppt-sweep 1.2s ease-in-out infinite;background:var(--dsw-alias-bg-layer-2)}
      .ppt-thumb-num{position:relative;z-index:1}
      .ppt-thumb-actions{
        position:absolute;top:2px;right:2px;display:flex;gap:2px;opacity:0;
        transition:opacity .12s ease;
      }
      .ppt-thumbrow:hover .ppt-thumb-actions,
      .ppt-thumbrow:focus-within .ppt-thumb-actions{opacity:1}
      .ppt-thumb-action{
        padding:1px 4px;font-size:10px;
        background-color:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);
        border-radius:3px;color:var(--dsw-alias-label-secondary);
        box-shadow:var(--dsw-shadow-lv1);
      }
      /* hover：不透明底色叠加半透明 interactive-bg-hover，保持按钮底不透明并遮住缩略图。 */
      .ppt-thumb-action:hover{
        color:var(--dsw-alias-label-primary);
        background-image:linear-gradient(var(--dsw-alias-interactive-bg-hover),var(--dsw-alias-interactive-bg-hover));
        border-color:var(--dsw-alias-border-l1);
      }
      .ppt-thumb-gap{height:3px;margin:0 -2px;border-radius:1px;transition:background-color .1s ease}
      .ppt-thumb-gap-over{background:var(--dsw-alias-interactive-bg-hover)}

      /* ── PptdView（DOM 直渲画布）────────────────── */
      /* 外层容器：决定可用空间；画布由 PptdView 按设备像素对齐的偏移与缩放放置 */
      .pptd-viewport{position:relative;width:100%;height:100%;overflow:hidden}
      /* 逻辑画布：固定 pt 尺寸，以左上角为原点 translate + scale */
      .pptd-canvas{
        position:absolute;left:0;top:0;transform-origin:0 0;
        box-sizing:border-box;
        /* 描边用 outline 而非 border：border 在 border-box 下会往内挤内容盒（0.67px @dpr1.5），
           全幅贴边元素（bottom-bar）四边被缩进 0.45px，露出画布米色页底，在深色界面下形成
           一条「白条」。outline 不占用布局，内容盒保持完整 960pt，贴边元素真正顶到画布边缘。 */
        box-shadow:var(--dsw-shadow-lv2);outline:1px solid var(--dsw-alias-border-l2);
        /* 排版基线 reset：规格默认 18pt/MiSans/单倍行距。不 reset 会继承工作台 UI 的
           12px/1.6/UI 字体族，未显式设字号的元素整体渲小。 */
        font-size:18px;line-height:1.2;font-family:MiSans,sans-serif;color:#1A1A1A;
        /* 其余可继承的排版属性也归位到规格默认（左对齐、常规字重）：缩略图把画布放在 <button>
           里，按钮的 UA 样式默认居中，不归位时缩略图里未显式对齐的文字会整体居中。 */
        text-align:left;font-weight:normal;font-style:normal;letter-spacing:normal;
        text-transform:none;text-indent:0;white-space:normal;word-spacing:normal;
      }
      /* Stage 里的 PptdView 占满并居中 */
      .ppt-stage-pptd{width:100%;height:100%}
      /* 缩略图里的 PptdView：小尺寸 contain，文字随 scale 自动缩小（矢量清晰） */
      .ppt-thumb-pptd{width:100%;height:100%;pointer-events:none}

      /* Stage 画布内元素（PptdView 渲染） */
      .pptd-text{overflow:hidden;box-sizing:border-box}
      .pptd-text p{margin:0}
      .pptd-shape{box-sizing:border-box}
      .pptd-image{box-sizing:border-box}
      .pptd-line{box-sizing:border-box}

      /* Stage 画布 + 透明选择框 + 就地编辑器（overlay 在逻辑坐标系内，随 canvas scale） */
      .ppt-stage-pptd .pptd-canvas{overflow:hidden}
      .ppt-overlay{position:absolute;inset:0;cursor:pointer}
      .ppt-overlay:focus-visible{outline:2px solid var(--dsw-alias-label-primary);outline-offset:-2px}
      .ppt-overlay[data-editing=true]{cursor:default}
      .ppt-element{position:absolute;cursor:pointer;border:1px dashed transparent;box-sizing:border-box}
      .ppt-overlay[data-editing=true] .ppt-element:hover{border-color:var(--dsw-alias-border-l1);background:var(--dsw-alias-interactive-bg-hover)}
      .ppt-element-on{border-color:var(--dsw-alias-label-primary);border-style:solid}
      .ppt-element:focus-visible{outline:2px solid var(--dsw-alias-label-primary);outline-offset:-2px}
      .ppt-overlay[data-editing=true] .ppt-element-text{cursor:text}

      /* ── 就地编辑器（盖在 Stage 上，bounds 与元素对齐）────────── */
      .ppt-textedit{
        position:absolute;z-index:10;display:flex;
        padding:2px;margin:0;border:1px solid var(--dsw-alias-border-l1);
        border-radius:2px;background:var(--dsw-alias-bg-layer-1);
        color:var(--dsw-alias-label-primary);font:inherit;outline:none;
        box-shadow:var(--dsw-shadow-lv2);white-space:pre-wrap;overflow:hidden;
      }

      /* ── Inspector（属性面板）────────────────────────────────── */
      .ppt-inspector-head{
        display:flex;align-items:center;gap:6px;
        padding-bottom:6px;margin-bottom:8px;border-bottom:1px solid var(--dsw-alias-border-l2);
      }
      .ppt-inspector-tag{
        font-size:10px;padding:0 5px;border-radius:3px;
        background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);
        color:var(--dsw-alias-label-secondary);
      }
      .ppt-inspector-empty{font-size:11px;color:var(--dsw-alias-label-secondary);margin:0 0 8px}
      .ppt-inspector-row{display:flex;flex-direction:column;gap:3px;margin:0 0 10px;font-size:11px}
      .ppt-inspector-row > span{color:var(--dsw-alias-label-secondary)}
      .ppt-inspector-labelrow{display:flex;align-items:center;justify-content:space-between;gap:8px}
      .ppt-inspector-modes{
        display:inline-flex;gap:2px;padding:1px;border-radius:6px;
        background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);
      }
      .ppt-btn-mode{padding:0 6px;font-size:10.5px;line-height:16px;border-radius:4px}
      .ppt-btn-on{
        color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover);
        border-color:var(--dsw-alias-border-l1);
      }
      .ppt-inspector-row textarea,
      .ppt-inspector-row input[type='number'],
      .ppt-inspector-row input[type='text'],
      .ppt-inspector-row select{
        font:inherit;font-size:12px;color:var(--dsw-alias-label-primary);
        background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);
        border-radius:4px;padding:3px 6px;resize:vertical;
      }
      .ppt-inspector-row textarea:focus-visible,
      .ppt-inspector-row input:focus-visible,
      .ppt-inspector-row select:focus-visible{
        outline:none;border-color:var(--dsw-alias-border-l1);box-shadow:0 0 0 2px var(--dsw-alias-interactive-bg-hover);
      }
      .ppt-inspector-row input[type='color']{
        width:32px;height:22px;padding:0;border:1px solid var(--dsw-alias-border-l2);
        border-radius:3px;background:var(--dsw-alias-bg-layer-1);cursor:pointer;
      }
      .ppt-inspector-ref{
        font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
        font-size:10px;color:var(--dsw-alias-label-secondary);
      }
      .ppt-inspector-swatches{display:flex;flex-wrap:wrap;gap:4px}
      .ppt-inspector-swatch{
        width:20px;height:20px;padding:0;border-radius:4px;
        border:1px solid var(--dsw-alias-border-l2);cursor:pointer;
      }
      .ppt-inspector-swatch:hover{border-color:var(--dsw-alias-border-l1)}
      .ppt-inspector-swatch-on{border-color:var(--dsw-alias-label-primary);box-shadow:0 0 0 2px var(--dsw-alias-border-l1)}
      .ppt-inspector-row input[type='file']{font-size:11px;color:var(--dsw-alias-label-secondary)}
      .ppt-inspector-pair{display:flex;gap:4px}
      .ppt-inspector-pair select{flex:1 1 0;min-width:0}
      .ppt-inspector-bounds{display:grid;grid-template-columns:1fr 1fr;gap:4px}
      .ppt-inspector-bounds label{display:flex;align-items:center;gap:4px;font-size:11px}
      .ppt-inspector-bounds input{flex:1 1 auto;min-width:0;width:100%}
      .ppt-inspector-table{display:grid;gap:3px}
      .ppt-inspector-table input{
        font:inherit;font-size:11px;color:var(--dsw-alias-label-primary);min-width:0;
        background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);
        border-radius:3px;padding:2px 4px;
      }
      .ppt-inspector-table input:focus-visible{
        outline:none;border-color:var(--dsw-alias-border-l1);
        box-shadow:0 0 0 2px var(--dsw-alias-interactive-bg-hover);
      }
      .ppt-inspector-hint{
        display:flex;align-items:center;gap:4px;font-size:10px;
        color:var(--dsw-alias-label-secondary);
      }
      /* ── 版本历史抽屉（覆盖在画布上，右对齐；列表 + 直渲预览 + 恢复） ── */
      .ppt-history{
        position:absolute;top:0;right:0;bottom:0;width:300px;z-index:20;
        display:flex;flex-direction:column;min-height:0;
        background:var(--dsw-alias-bg-base);
        border-left:1px solid var(--dsw-alias-border-l2);
        box-shadow:-6px 0 16px rgba(0,0,0,0.12);
      }
      .ppt-history-head{
        display:flex;align-items:center;gap:8px;padding:8px 10px;flex:none;
        border-bottom:1px solid var(--dsw-alias-border-l2);font-size:12px;
      }
      .ppt-history-head-meta{font-size:10.5px;color:var(--dsw-alias-label-secondary)}
      .ppt-history-head .ppt-spacer{flex:1 1 auto}
      .ppt-history-close{
        flex:none;width:20px;height:20px;padding:0;
        border:1px solid transparent;border-radius:4px;background:transparent;
        color:var(--dsw-alias-label-secondary);cursor:pointer;
        font-size:14px;line-height:1;display:flex;align-items:center;justify-content:center;
      }
      .ppt-history-close:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}
      .ppt-history-error{
        flex:none;padding:6px 10px;font-size:11px;
        color:var(--dsw-alias-label-primary);
        background:var(--dsw-alias-interactive-bg-hover);
      }
      .ppt-history-hint{flex:none;padding:8px 10px;font-size:11px;color:var(--dsw-alias-label-secondary)}
      .ppt-history-preview{
        flex:none;display:flex;flex-direction:column;gap:6px;padding:8px 10px;
        border-bottom:1px solid var(--dsw-alias-border-l2);
      }
      .ppt-history-pptd{
        width:100%;aspect-ratio:16/9;border:1px solid var(--dsw-alias-border-l2);
        border-radius:4px;overflow:hidden;background:#fff;
      }
      .ppt-history-pager{
        display:flex;align-items:center;justify-content:center;gap:8px;
        font-size:11px;color:var(--dsw-alias-label-secondary);
      }
      .pptd-text a{color:#0563C1;text-decoration:underline}
      .pptd-text-gradient *{color:transparent !important}
      .ppt-history-preview-label{
        font-size:12px;color:var(--dsw-alias-label-secondary);margin:0 0 6px;
      }
      .ppt-history:focus{outline:none}
      .ppt-history-warn,.ppt-history-loading{
        font-size:10.5px;color:var(--dsw-alias-label-secondary);
      }
      .ppt-history-actions{display:flex;justify-content:center}
      .ppt-history-list{flex:1 1 auto;overflow-y:auto;padding:6px;display:flex;flex-direction:column;gap:3px}
      .ppt-history-row{
        display:flex;flex-direction:column;gap:2px;text-align:left;
        padding:6px 8px;border-radius:5px;border:1px solid transparent;cursor:pointer;
        font-size:11px;color:var(--dsw-alias-label-primary);
        background:transparent;
      }
      .ppt-history-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
      .ppt-history-row-on{border-color:var(--dsw-alias-border-l1);background:var(--dsw-alias-interactive-bg-hover)}
      .ppt-history-rev{display:flex;align-items:center;gap:6px;font-weight:600}
      .ppt-history-tag{
        font-style:normal;font-size:9.5px;font-weight:400;line-height:14px;padding:0 4px;
        border-radius:3px;border:1px solid var(--dsw-alias-border-l2);
        color:var(--dsw-alias-label-secondary);
      }
      .ppt-history-tag-on{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l1)}
      .ppt-history-ops{
        font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
        font-size:10px;color:var(--dsw-alias-label-secondary);
        overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
      }
      .ppt-history-time{font-size:10px;color:var(--dsw-alias-label-secondary)}
      `;
      function ensureStyles(doc = document) {
        const selector = `style[data-plugin-css=${JSON.stringify(STYLE_TAG_ID)}]`;
        if (doc.querySelector(selector)) return () => {
        };
        const tag = doc.createElement("style");
        tag.dataset.plugin = "dsh-ppt-maker";
        tag.dataset.pluginCss = STYLE_TAG_ID;
        tag.textContent = CSS;
        doc.head.appendChild(tag);
        return () => tag.remove();
      }

      // client/index.tsx
      var name = "dsh-ppt-maker";
      var inject = ["slots", "sessions"];
      var TAB_ID = "dsh-ppt-maker";
      var TAB_KIND = "ppt";
      var POLL_MS = 3e3;
      function pick(injected, key) {
        if (!injected) return void 0;
        try {
          if (typeof injected.get === "function") {
            const value = injected.get(key);
            if (value !== void 0) return value;
          }
        } catch {
        }
        return injected[key];
      }
      function service(ctx, key) {
        try {
          return typeof ctx.get === "function" ? ctx.get(key) : void 0;
        } catch {
          return void 0;
        }
      }
      function currentSessionId(ctx, readMounted) {
        try {
          const sessions = service(ctx, "sessions");
          const snapshot = sessions?.list?.getSnapshot?.();
          if (snapshot?.current) return snapshot.current;
          const mounted = readMounted?.() || null;
          if (mounted) return mounted;
          if (Array.isArray(snapshot?.ids) && snapshot.ids.length === 1) return snapshot.ids[0];
          return null;
        } catch {
          return null;
        }
      }
      function apply(ctx) {
        const stores = /* @__PURE__ */ new Map();
        const disposeStyles = ensureStyles();
        ctx.effect(() => () => disposeStyles(), "ppt-maker: 面板样式");
        let getMountedSession = null;
        const readMounted = () => {
          try {
            return getMountedSession ? getMountedSession() : null;
          } catch {
            return null;
          }
        };
        const storeFor = (sessionId) => {
          let store = stores.get(sessionId);
          if (!store) {
            store = createPptStore(sessionId);
            stores.set(sessionId, store);
          }
          return store;
        };
        function PanelHost(props) {
          const sessionId = props?.sessionId || currentSessionId(ctx, readMounted);
          const store = React13.useMemo(() => sessionId ? storeFor(sessionId) : null, [sessionId]);
          if (!sessionId || !store) {
            return React13.createElement("div", { className: "ppt-root" }, "PPT 创客：拿不到当前会话，请在一个会话里打开。");
          }
          return React13.createElement(SkeletonPanel, { store });
        }
        let openOfficial = null;
        const openPanel = () => {
          if (!openOfficial) throw new Error("官方右侧栏尚未就绪");
          openOfficial();
        };
        let seatHandle = null;
        try {
          seatHandle = ctx.inject(["sidebarRightTabs", "sidebarRight"], (injected) => {
            const tabs = pick(injected, "sidebarRightTabs");
            const sidebarRight = pick(injected, "sidebarRight");
            getMountedSession = () => {
              try {
                return sidebarRight?.mounted?.getSnapshot?.() || null;
              } catch {
                return null;
              }
            };
            if (!tabs || typeof tabs.register !== "function") return;
            const disposers = [];
            disposers.push(
              tabs.register({
                id: TAB_ID,
                kind: TAB_KIND,
                priority: "extension",
                title: () => "PPT 工作台",
                guide: [
                  {
                    // guide 条目契约要求稳定 id：注册时的唯一性检查与渲染 key 都按它走。
                    id: "workbench",
                    order: 40,
                    title: () => "PPT 工作台",
                    description: () => "逆向导入 / 编辑 / 导出 .pptx；所见即所得",
                    // 不给 icon 的话，新标签页的引导列表画一个默认的立方体占位。
                    icon: PptMark
                  }
                ]
              })
            );
            const slots = ctx.slots;
            if (slots && typeof slots.inject === "function") {
              disposers.push(
                slots.inject(
                  "sidebar.right.pane.tab",
                  () => slots.register({ name: "sidebar.right.pane.tab", key: TAB_ID }, PanelHost)
                )
              );
              disposers.push(
                slots.inject(
                  "sidebar.right.pane.tab.title",
                  () => slots.register({ name: "sidebar.right.pane.tab.title", key: TAB_ID }, Title)
                )
              );
            }
            if (sidebarRight && typeof sidebarRight.openTab === "function") {
              openOfficial = () => sidebarRight.openTab(TAB_KIND);
            }
            const dispose = () => {
              for (const off of disposers.reverse()) {
                try {
                  off();
                } catch {
                }
              }
              openOfficial = null;
              getMountedSession = null;
            };
            return dispose;
          });
        } catch (error) {
          console.warn("[dsh-ppt-maker] 官方右侧栏席位注入失败：", error);
        }
        ctx.effect(() => {
          let stopped = false;
          let warned = false;
          let polling = false;
          let lastOpened;
          const tick = async () => {
            if (polling || stopped || typeof document !== "undefined" && document.visibilityState === "hidden") return;
            const sessionId = currentSessionId(ctx, readMounted);
            if (!sessionId) return;
            polling = true;
            const store = stores.get(sessionId);
            const generation = store?.getSnapshot().contentGeneration;
            try {
              const st = await api.state(sessionId);
              warned = false;
              if (stopped || currentSessionId(ctx, readMounted) !== sessionId || document.visibilityState === "hidden") return;
              const req = st.openRequests?.find((r) => r.key === st.activeKey);
              if (req && req.requestId !== lastOpened) {
                openPanel();
                lastOpened = req.requestId;
              }
              if (store === stores.get(sessionId)) await store?.actions.applyPoll(st, generation);
            } catch (error) {
              if (!warned) {
                warned = true;
                console.warn("[dsh-ppt-maker] 轮询失败（宿主路由可能尚未就绪）：", error);
              }
            } finally {
              polling = false;
            }
          };
          const timer = setInterval(() => void tick(), POLL_MS);
          void tick();
          return async () => {
            stopped = true;
            clearInterval(timer);
            try {
              await seatHandle?.dispose?.();
            } catch {
            }
            for (const store of stores.values()) store.dispose();
            stores.clear();
          };
        }, "ppt-maker: 轮询与生命周期");
      }

    return module.exports;
  },
});
