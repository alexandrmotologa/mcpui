import { MCPUI_BRIDGE_CHANNEL, MCPUI_PROTOCOL_VERSION } from '@mtlg/mcpui-protocol';

/**
 * Self-contained inline browser runtime embedded into single-file `ui://` HTML widgets.
 * Zero external network calls or module bundlers required inside the sandbox.
 */
export const INLINE_SDK_RUNTIME_SCRIPT = `
(function () {
  var CHANNEL = ${JSON.stringify(MCPUI_BRIDGE_CHANNEL)};
  var PROTOCOL_VERSION = ${JSON.stringify(MCPUI_PROTOCOL_VERSION)};

  function applyTokens(vars, theme) {
    var root = document.documentElement;
    if (theme) {
      root.dataset.theme = theme;
      root.style.colorScheme = theme;
    }
    if (!vars || typeof vars !== 'object') return;
    var keys = Object.keys(vars);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k.indexOf('--') === 0 && typeof vars[k] === 'string') {
        root.style.setProperty(k, vars[k]);
      }
    }
  }

  function runIsolationProbe() {
    var parentDomBlocked = false;
    try { void window.parent.document.cookie; } catch (e) { parentDomBlocked = true; }
    var cookiesIsolated = false;
    try { cookiesIsolated = document.cookie === ''; } catch (e) { cookiesIsolated = true; }
    var storageIsolated = false;
    try { void window.localStorage; } catch (e) { storageIsolated = true; }
    return {
      opaqueOrigin: window.location.origin,
      parentDomBlocked: parentDomBlocked,
      cookiesIsolated: cookiesIsolated,
      storageIsolated: storageIsolated,
      isTopWindow: window.top === window
    };
  }

  function createApp(appInfo, handlers) {
    handlers = handlers || {};
    var boot = window.__MCPUI_BOOTSTRAP__ || { nonce: 'uninitialized', resourceUri: 'ui://unknown' };
    applyTokens(boot.initialThemeCss);

    var seq = 0;
    var pending = {};
    var lastHeight = 0;
    var resizeTimer = null;

    function post(payload) {
      window.parent.postMessage({ channel: CHANNEL, nonce: boot.nonce, payload: payload }, '*');
    }

    function request(method, params) {
      seq += 1;
      var id = 'w-' + seq;
      return new Promise(function (resolve, reject) {
        pending[id] = { resolve: resolve, reject: reject };
        post({ jsonrpc: '2.0', id: id, method: method, params: params });
      });
    }

    function notify(method, params) {
      post({ jsonrpc: '2.0', method: method, params: params });
    }

    function measureAndEmitSize() {
      var h = Math.ceil(Math.max(document.body ? document.body.scrollHeight : 0, document.documentElement.scrollHeight || 0));
      var w = Math.ceil(document.documentElement.clientWidth || 0);
      if (h > 0 && Math.abs(h - lastHeight) >= 2) {
        lastHeight = h;
        notify('ui/size-change', { width: w, height: h });
      }
    }

    window.addEventListener('message', function (event) {
      var data = event.data;
      if (!data || data.channel !== CHANNEL || data.nonce !== boot.nonce) return;
      var payload = data.payload;
      if (!payload) return;

      if (payload.id !== undefined && !payload.method) {
        var waiter = pending[payload.id];
        if (!waiter) return;
        delete pending[payload.id];
        if (payload.error) {
          var err = new Error('[' + payload.error.code + '] ' + payload.error.message);
          err.code = payload.error.code;
          waiter.reject(err);
        } else {
          waiter.resolve(payload.result);
        }
        return;
      }

      var params = payload.params || {};
      if (payload.method === 'ui/notifications/tool-input') {
        if (handlers.onToolInput) handlers.onToolInput(params.arguments || {});
        setTimeout(measureAndEmitSize, 16);
      } else if (payload.method === 'ui/notifications/tool-result') {
        if (handlers.onToolResult) handlers.onToolResult(params);
        setTimeout(measureAndEmitSize, 16);
      } else if (payload.method === 'ui/notifications/tool-cancelled') {
        if (handlers.onToolCancelled) handlers.onToolCancelled(params.reason || 'Cancelled');
      } else if (payload.method === 'ui/notifications/host-context-changed') {
        applyTokens(params.styles && params.styles.variables, params.theme);
        if (handlers.onHostContextChanged) handlers.onHostContextChanged(params);
        setTimeout(measureAndEmitSize, 16);
      } else if (payload.method === 'ui/notifications/run-sandbox-probe') {
        if (handlers.onSandboxProbeResult) handlers.onSandboxProbeResult(runIsolationProbe());
      }
    });

    if (typeof ResizeObserver !== 'undefined' && document.body) {
      var ro = new ResizeObserver(function () {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(measureAndEmitSize, 16);
      });
      ro.observe(document.body);
    }

    return {
      connect: function () {
        return request('ui/initialize', {
          protocolVersion: PROTOCOL_VERSION,
          appInfo: appInfo,
          appCapabilities: {}
        }).then(function (res) {
          if (res && res.hostContext) {
            applyTokens(res.hostContext.styles && res.hostContext.styles.variables, res.hostContext.theme);
          }
          notify('ui/notifications/initialized', {});
          setTimeout(measureAndEmitSize, 20);
          return res;
        });
      },
      callTool: function (name, args, idempotencyKey) {
        return request('ui/call-tool', { name: name, arguments: args || {}, idempotencyKey: idempotencyKey });
      },
      sendMessage: function (text) {
        return request('ui/message', { role: 'user', content: [{ type: 'text', text: text }] });
      },
      updateModelContext: function (content) {
        return request('ui/update-model-context', { content: content });
      },
      openLink: function (url) {
        return request('ui/open-link', { url: url });
      },
      emitSize: measureAndEmitSize,
      runIsolationProbe: runIsolationProbe
    };
  }

  window.mcpui = {
    createApp: createApp,
    applyTokens: applyTokens,
    runIsolationProbe: runIsolationProbe
  };
})();
`;
