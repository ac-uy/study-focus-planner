import { h } from '../util.js';
import { t } from '../i18n.js';
import { icon } from '../icons.js';
import { net } from '../api.js';
import { haToken } from '../api.js';
import { register } from '../actions.js';

const st = { token: null, show: false, busy: false, msg: '', copied: false };

export const integrations = {
  id: 'integrations',
  titleKey: 'nav.integrations',
  view() {
    const { token, show, busy, msg, copied } = st;
    const hasToken = !!token;
    const cfg = net.cfg || {};
    const apiUrl = cfg.apiUrl || '';
    const yamlBlock = hasToken
      ? `# Study Planner — Home Assistant integration\n# Paste this in your configuration.yaml (or a packages/ file) and restart HA.\n# The data refreshes every 5 minutes.\n\nrest:\n  - resource: "${apiUrl}/api/ha/${token}/summary?lang=es"\n    scan_interval: 300\n    sensor:\n      - name: "Study Planner"\n        unique_id: "study_planner_summary"\n        value_template: "{{value_json.updatedAt}}"\n        json_attributes:\n          - account\n          - timetable\n          - nextExam\n          - tasksDueSoon\n          - studyThisWeek\n          - children\n          - lang\n          - updatedAt`
      : '';
    return h`
      <div class="page">
        <h2>${icon('plug')} ${t('ha.title')}</h2>
        <p class="sub">${t('ha.sub')}</p>
        ${busy ? h`<p>${t('ha.generating')}</p>` : ''}
        ${msg ? h`<p class="msg">${msg}</p>` : ''}
        ${!hasToken ? h`
          <button id="ha-gen" class="btn">${t('ha.generate')}</button>
        ` : h`
          <div class="ha-token-row">
            <span class="ha-token-val">${show ? token : '\u2022'.repeat(8)}</span>
            <button id="ha-toggle" class="btn-sm">${show ? t('ha.hide') : t('ha.show')}</button>
            <button id="ha-copy" class="btn-sm">${copied ? t('ha.copied') : t('ha.copy')}</button>
          </div>
          <div class="ha-actions">
            <button id="ha-rotate" class="btn-sm">${t('ha.rotate')}</button>
            <button id="ha-revoke" class="btn-sm btn-danger">${t('ha.revoke')}</button>
          </div>
          <details id="ha-yaml-details">
            <summary>${t('ha.yamlTitle')}</summary>
            <pre id="ha-yaml">${yamlBlock}</pre>
          </details>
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
  async mount() {
    // Load existing token on mount
    try {
      const res = await haToken('GET').catch(() => null);
      if (res && res.token) { st.token = res.token; st.show = false; }
    } catch (e) { /* no token yet */ }

    register('ha-gen', async () => {
      if (st.busy) return;
      st.busy = true; st.msg = ''; render();
      try {
        const res = await haToken('POST');
        st.token = res.token; st.show = true; st.busy = false;
      } catch (e) { st.busy = false; st.msg = t('ha.err'); }
      render();
    });
    register('ha-toggle', () => { st.show = !st.show; render(); });
    register('ha-copy', async () => {
      if (!st.token) return;
      try { await navigator.clipboard.writeText(st.token); st.copied = true; render(); setTimeout(() => { st.copied = false; render(); }, 2000); } catch (e) { /* ignore */ }
    });
    register('ha-rotate', async () => {
      if (!confirm(t('ha.rotateConfirm'))) return;
      st.busy = true; render();
      try { const res = await haToken('POST'); st.token = res.token; st.show = true; st.busy = false; } catch (e) { st.busy = false; st.msg = t('ha.err'); }
      render();
    });
    register('ha-revoke', async () => {
      if (!confirm(t('ha.revokeConfirm'))) return;
      st.busy = true; render();
      try { await haToken('DELETE'); st.token = null; st.show = false; st.busy = false; st.msg = t('ha.revokeOk'); } catch (e) { st.busy = false; st.msg = t('ha.err'); }
      render();
    });

    function render() {
      const el = document.getElementById('view');
      if (el) { const html = integrations.view(); el.innerHTML = html.s || html; integrations.mount(); }
    }
  }
};
