import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

console.log('--- Testing Visit Section & Tracking Implementation ---');

// 1. Check HTML elements in dolphinadmin.html
const adminHtml = fs.readFileSync(path.join(root, 'dolphinadmin.html'), 'utf8');

const tabMatch = adminHtml.includes('data-tab="visit"');
console.log('✓ Visit tab in dolphinadmin.html:', tabMatch ? 'FOUND' : 'MISSING');

const panelMatch = adminHtml.includes('data-panel="visit"');
console.log('✓ Visit panel in dolphinadmin.html:', panelMatch ? 'FOUND' : 'MISSING');

const kpiMatch = adminHtml.includes('id="visitTotalVisits"') &&
                 adminHtml.includes('id="visitUniqueIps"') &&
                 adminHtml.includes('id="visitActiveToday"') &&
                 adminHtml.includes('id="visitTotalActions"');
console.log('✓ Visit KPI cards in dolphinadmin.html:', kpiMatch ? 'FOUND' : 'MISSING');

const toolbarMatch = adminHtml.includes('id="visitSearch"') &&
                     adminHtml.includes('id="visitDate"') &&
                     adminHtml.includes('id="visitType"') &&
                     adminHtml.includes('id="visitActivity"') &&
                     adminHtml.includes('id="visitSort"');
console.log('✓ Visit Filters and Search in dolphinadmin.html:', toolbarMatch ? 'FOUND' : 'MISSING');

const modalMatch = adminHtml.includes('id="visitModal"') &&
                   adminHtml.includes('id="visitModalTitle"') &&
                   adminHtml.includes('id="visitModalBody"') &&
                   adminHtml.includes('id="visitModalPager"');
console.log('✓ Visit Activity Timeline Modal & Pager in dolphinadmin.html:', modalMatch ? 'FOUND' : 'MISSING');

// 2. Check CSS rules in css/admin.css
const adminCss = fs.readFileSync(path.join(root, 'css/admin.css'), 'utf8');
const cssMatch = adminCss.includes('.visit-kpis') &&
                 adminCss.includes('.v-row') &&
                 adminCss.includes('.v-timeline') &&
                 adminCss.includes('.v-t-item');
console.log('✓ Visit and Timeline CSS classes in css/admin.css:', cssMatch ? 'FOUND' : 'MISSING');

// 3. Check tracking in js/app.js
const appJs = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
const appTrackingMatch = appJs.includes('initVisitorTracking') &&
                         appJs.includes('trackNavigation') &&
                         appJs.includes('logVisitorActivity');
console.log('✓ Storefront Visitor Tracking in js/app.js:', appTrackingMatch ? 'FOUND' : 'MISSING');

// 4. Check backend methods in js/backend.js
const backendJs = fs.readFileSync(path.join(root, 'js/backend.js'), 'utf8');
const backendMatch = backendJs.includes('listVisits') &&
                     backendJs.includes('recordVisitorSession') &&
                     backendJs.includes('logVisitorActivity') &&
                     backendJs.includes('getVisitorIpInfo');
console.log('✓ Backend API methods in js/backend.js:', backendMatch ? 'FOUND' : 'MISSING');

// 5. Check schema.sql
const schemaSql = fs.readFileSync(path.join(root, 'supabase/schema.sql'), 'utf8');
const schemaMatch = schemaSql.includes('create table if not exists public.visits') &&
                    schemaSql.includes('create policy "visits_all" on public.visits');
console.log('✓ Database table & RLS in supabase/schema.sql:', schemaMatch ? 'FOUND' : 'MISSING');

// 6. Check admin controller in js/admin.js
const adminJs = fs.readFileSync(path.join(root, 'js/admin.js'), 'utf8');
const adminJsMatch = adminJs.includes('bindVisits') &&
                     adminJs.includes('refreshVisits') &&
                     adminJs.includes('renderVisits') &&
                     adminJs.includes('openVisitModal') &&
                     adminJs.includes('visitModalPager') &&
                     adminJs.includes('data-vm-page') &&
                     adminJs.includes('data-vm-size') &&
                     adminJs.includes('visitModal.page');
console.log('✓ Admin controller & Timeline pagination in js/admin.js:', adminJsMatch ? 'FOUND' : 'MISSING');

if (tabMatch && panelMatch && kpiMatch && toolbarMatch && modalMatch && cssMatch && appTrackingMatch && backendMatch && schemaMatch && adminJsMatch) {
  console.log('\n>>> ALL 7 VERIFICATION CHECKS PASSED SUCCESSFULLY! <<<');
} else {
  console.error('\n>>> SOME CHECKS FAILED! <<<');
  process.exit(1);
}
