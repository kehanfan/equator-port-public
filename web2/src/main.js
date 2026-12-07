// Equator Port · new interface (web2) entry: start-up, routing.
import { setLang } from '../i18n.js';
import { S, api, onRoute, route, go, A } from './core.js';
import { setHandlers } from './compose.js';
import { landing, leaveLanding } from './landing.js';
import { openProject, startProject, send, leaveWork, humanModal, renderAll } from './work.js';
import { initTerms } from './terms.js';
import { initFeedback } from './feedback.js';   // Colleague testing: the "Testing" drawer on the right (feedback, generate test merchants)

const app = document.getElementById('app');

const leavePage = () => { try { S.leavePage?.(); } catch { } S.leavePage = null; };   // Tear down WebGL etc. on the page
onRoute('landing', () => { leavePage(); leaveWork(); S.pid = null; landing(app, startProject); });
onRoute('project', (id) => {
  if (id === S.pid && S.d && document.querySelector('.wsp')) { const t = new URLSearchParams(location.search).get('s'); if (t && t !== S.tab) S.goStage?.(t, null, null, null, true); return; }   // Back within the same project: only switch sections / close the room (room.js listens to popstate itself)
  leavePage(); leaveLanding(); openProject(app, id);
});
onRoute('order', (id, which) => { leavePage(); leaveWork(); leaveLanding(); S.pid = null; import('./orders.js').then(m => m.orderPage(app, id, which)); });   // Order file / my to-do / documents
// data-path anywhere: in-site navigation ("Open the order file" in the chat, the entry after a Deal Room closes ...)
document.addEventListener('click', (e) => { const a = e.target.closest?.('[data-path]'); if (!a) return; e.preventDefault(); go(a.dataset.path); });
onRoute('visit', (id) => { leavePage(); leaveWork(); leaveLanding(); S.pid = null; import('./visit.js').then(m => m.visitPage(app, id, (t, f) => { leavePage(); startProject(t, f, app, { track: 'visit' }); })); });   // Factory visits (12-04)
onRoute('samples', (id) => { leavePage(); leaveWork(); leaveLanding(); S.pid = null; import('./samples.js').then(m => m.samplesPage(app, id, (t, f) => { leavePage(); startProject(t, f, app, { track: 'samples' }); })); });   // Sample tenders (12-04)
onRoute('hub', () => { leavePage(); leaveWork(); leaveLanding(); S.pid = null; import('./hub.js').then(m => m.hubPage(app)); });   // Hub (12-04)
onRoute('bench', (id) => { leavePage(); leaveWork(); leaveLanding(); S.pid = null; import('./bench.js').then(m => m.benchPage(app, id)); });   // Workbench
onRoute('factory', () => { leavePage(); leaveWork(); leaveLanding(); S.pid = null; import('./factory.js').then(m => m.factoryPage(app)); });   // Factory page
onRoute('seller', () => { leavePage(); leaveWork(); leaveLanding(); S.pid = null; import('./seller.js').then(m => m.sellerPage(app)); });   // Seller onboarding and seller workspace
// Sign in, sign up, my projects, account, pricing, help, supplier guide, terms, privacy, 404 (pages.js, loaded on demand)
onRoute('page', (n) => { leavePage(); leaveWork(); leaveLanding(); S.pid = null; import('./pages.js').then(m => m.page(app, n)).catch(e => { app.innerHTML = '<div class="empty">' + (e.message || e) + '</div>'; }); });
setHandlers({ start: (t, f) => { leaveLanding(); startProject(t, f, app); }, send, human: () => humanModal() });

async function boot() {
  setLang();   // sets <html lang="en">
  try { [S.me, S.net] = await Promise.all([api('/api/me'), api('/api/network')]); } catch { S.me = { projects: [] }; S.net = []; }
  initTerms();
  initFeedback();
  document.title = 'Equator Port · Your agent for the physical world';
  route();
}
boot();
window.__eq = { S, go, A, getLang: () => 'en', render: () => renderAll() };   // For tests: redraw by hand after changing S.d
