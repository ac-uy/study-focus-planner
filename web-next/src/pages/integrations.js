import { h } from '../util.js';
import { t, getLang } from '../i18n.js';
import { icon } from '../icons.js';
import { net } from '../api.js';
import { haToken } from '../api.js';
import { register, refresh } from '../actions.js';

const st = { token: null, hasToken: false, show: false, busy: false, msg: '', copied: false, loaded: false };

export const integrations = {
  id: 'integrations',
  titleKey: 'nav.integrations',
  view() {
    const { token, hasToken, show, busy, msg, copied } = st;
    const cfg = net.cfg || {};
    const apiUrl = cfg.apiUrl || '';
    const yamlBlock = hasToken && token
      ? `# Study Planner — Home Assistant integration\n# Paste this in your configuration.yaml (or a packages/ file) and restart HA.\n# The data refreshes every 5 minutes.\n\nrest:\n  - resource: "${apiUrl}/api/ha/${token}/summary?lang=${getLang()}"\n    scan_interval: 300\n    sensor:\n      - name: "Study Planner"\n        unique_id: "study_planner_summary"\n        value_template: "{{value_json.updatedAt}}"\n        json_attributes:\n          - account\n          - timetable\n          - nextExam\n          - tasksDueSoon\n          - tasksOverdue\n          - studyThisWeek\n          - children\n          - lang\n          - updatedAt`
      : '';
    // One string with the address and the token, for the Home Assistant integration's setup screen.
    const code = hasToken && token ? btoa(JSON.stringify({ u: apiUrl, t: token })) : '';
    return h`
      <div class="page">
        <h2>${icon('plug')} ${t('ha.title')}</h2>
        <p class="sub">${t('ha.sub')}</p>
        ${busy ? h`<p>${t('ha.generating')}</p>` : ''}
        ${msg ? h`<p class="msg">${msg}</p>` : ''}
        ${!hasToken ? h`
          <button id="ha-gen" class="btn" data-act="integrations.gen">${t('ha.generate')}</button>
        ` : h`
          <div class="ha-token-row">
            <span class="ha-token-val">${show && token ? token : '\u2022'.repeat(8)}</span>
            <button id="ha-toggle" class="btn-sm" data-act="integrations.toggle">${show ? t('ha.hide') : t('ha.show')}</button>
            <button id="ha-copy" class="btn-sm" data-act="integrations.copy">${copied ? t('ha.copied') : t('ha.copy')}</button>
          </div>
          <div class="ha-actions">
            <button id="ha-rotate" class="btn-sm" data-act="integrations.rotate">${t('ha.rotate')}</button>
            <button id="ha-revoke" class="btn-sm btn-danger" data-act="integrations.revoke">${t('ha.revoke')}</button>
          </div>
          ${code ? h`<div class="ha-code"><h3>${t('ha.codeTitle')}</h3><p class="muted small">${t('ha.codeHelp')}</p>
            <pre id="ha-code">${show ? code : '\u2022'.repeat(24)}</pre>
            <button id="ha-copycode" class="btn-sm" data-act="integrations.copyCode">${st.copiedCode ? t('ha.copied') : t('ha.copyCode')}</button></div>` : h`<p class="muted small">${t('ha.codeOnce')}</p>`}
          ${yamlBlock ? h`
          <details id="ha-yaml-details">
            <summary>${t('ha.yamlTitle')}</summary>
            <pre id="ha-yaml">${yamlBlock}</pre>
          </details>` : ''}
          <div class="ha-guide">
            <h3>${t('ha.guideTitle')}</h3>
            <ol>
              <li>${t('ha.step1')}</li>
              <li>${t('ha.step2')}</li>
              <li>${t('ha.step3')}</li>
            </ol>
          </div>
        `}
      </div>`;
  },
  mount() {
    // Register action handlers (idempotent: register replaces the previous fn for each key).
    register('integrations', {
      async gen() {
        if (st.busy) return;
        st.busy = true; st.msg = ''; refresh();
        try {
          const res = await haToken('POST');
          st.token = res.token; st.hasToken = true; st.show = true; st.busy = false;
        } catch (e) { st.busy = false; st.msg = t('ha.err'); }
        refresh();
      },
      toggle() { st.show = !st.show; refresh(); },
      async copy() {
        if (!st.token) return;
        try {
          await navigator.clipboard.writeText(st.token);
          st.copied = true; refresh();
          setTimeout(() => { st.copied = false; refresh(); }, 2000);
        } catch (e) { /* ignore */ }
      },
      async copyCode() {
        if (!st.token) return;
        const code = btoa(JSON.stringify({ u: (net.cfg || {}).apiUrl || '', t: st.token }));
        try {
          await navigator.clipboard.writeText(code);
          st.copiedCode = true; refresh();
          setTimeout(() => { st.copiedCode = false; refresh(); }, 2000);
        } catch (e) { /* ignore */ }
      },
      async rotate() {
        if (!confirm(t('ha.rotateConfirm'))) return;
        st.busy = true; refresh();
        try {
          const res = await haToken('POST');
          st.token = res.token; st.hasToken = true; st.show = true; st.busy = false;
        } catch (e) { st.busy = false; st.msg = t('ha.err'); }
        refresh();
      },
      async revoke() {
        if (!confirm(t('ha.revokeConfirm'))) return;
        st.busy = true; refresh();
        try {
          await haToken('DELETE');
          st.token = null; st.hasToken = false; st.show = false; st.busy = false; st.loaded = false; st.msg = t('ha.revokeOk');
        } catch (e) { st.busy = false; st.msg = t('ha.err'); }
        refresh();
      },
    });

    // Load token status once per page visit (GET returns { hasToken, createdAt }, never the token value).
    // Guard against re-entry: only fetch on the first mount after the page is loaded.
    if (st.loaded) return;
    st.loaded = true;
    haToken('GET').then((res) => {
      if (!res) return;
      const changed = st.hasToken !== !!res.hasToken;
      st.hasToken = !!res.hasToken;
      // If the token was revoked externally, clear the local token value.
      if (!res.hasToken) { st.token = null; st.show = false; }
      if (changed) refresh();
    }).catch(() => { /* treat as no token */ });
  }
};
